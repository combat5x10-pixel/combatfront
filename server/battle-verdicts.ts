import {verifyPlayer} from './access'
import {claimBackgroundWork,releaseBackgroundWork,BATTLE_WORK_KIND} from './work-scheduling.mjs'
import {CONFIRMED_BATTLE_VERDICTS_ONLY} from '../shared/battle-verdict-policy.mjs'
import firebasePublic from '../deployment/firebase.public.json'
import {sweepBattleVerdicts} from './battle-verdict-report'
export {sweepBattleVerdicts,readBattleVerdictReport} from './battle-verdict-report'
import {
 BATTLE_LOG_REVISION,BATTLE_VERDICT_CHUNK_STEPS,advanceResim,battleStateHash,buildVerdictPlan,decideVerdict,resimOutcome,startResim,
 type FrozenBattle,type ResimCheckpoint,type VerdictPlan,
} from '../src/game/battleJournal'

/** Honest network battle, server side (ТЗ 13.12.2026). A participant's client
 * submits a finished room with its Firebase ID token; the Worker reads the room
 * from the Realtime Database REST API under that token (rules guarantee that each
 * move was written by its side's owner and that moves/journal are immutable and
 * closed once the room is finished), freezes config + log in D1 and re-simulates
 * it in leased ~2000-step portions, twice, before recording a verdict. */
export const BATTLE_VERDICT_LEASE_MS=60_000
export const BATTLE_VERDICT_DEADLINE_MS=24*3600_000
export const BATTLE_VERDICT_MAX_FROZEN_BYTES=1_500_000
/** Two full runs: a determinism mismatch fails the verdict and is reported. */
export const BATTLE_VERDICT_DOUBLE_RUN=true
const CODE=/^[A-HJ-KM-NP-Z2-9]{4}$/
type Stmt={first():Promise<any>;all():Promise<{results?:any[]}>;run():Promise<{meta?:{changes?:number}}>}
type Db={prepare(q:string):Stmt&{bind(...v:unknown[]):Stmt};batch(s:unknown[]):Promise<unknown[]>}
type Env={DB?:Db;ACADEMY_GLOBAL_WORK_LIMIT?:string}
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}})
function fail(status:number,message:string):never{throw Object.assign(Error(message),{status})}

export interface RoomReader{(path:string):Promise<unknown>}
export function firebaseRoomReader(token:string,fetcher:typeof fetch=fetch):RoomReader{
 return async path=>{
  const res=await fetcher(`${firebasePublic.databaseURL}/${path}.json?auth=${encodeURIComponent(token)}`,{signal:AbortSignal.timeout(10000)})
  if(!res.ok)fail(res.status===401||res.status===403?403:503,'Не удалось прочитать запись боя.')
  const text=await res.text();if(text.length>BATTLE_VERDICT_MAX_FROZEN_BYTES)return {__tooLarge:true}
  try{return JSON.parse(text)}catch{fail(503,'Не удалось прочитать запись боя.')}
 }
}

const rulesVersion=(config:any)=>JSON.stringify({log:BATTLE_LOG_REVISION,protocol:config?.protocolRevision??null,rules:config?.rulesRevision??null,map:config?.mapRevision??null,terrain:config?.terrainRules??null,logistics:config?.logisticsRules??null,...(config?.fieldRules?{field:config.fieldRules}:{}),...(config?.forces?{forces:[config.forces.baseTroops,config.forces.reserve]}:{})})

/** Freeze a finished room. Old rooms without a journal stay unconfirmed and are not queued. */
export async function submitBattleVerdict(db:Db,uid:string,code:string,read:RoomReader,now:number):Promise<{status:string}>{
 if(!CODE.test(code))fail(400,'Неверный код боя.')
 const existing=await db.prepare('SELECT status FROM battle_verdicts WHERE room_code=?').bind(code).first()
 if(existing){await refreshClaim(db,code,read);return {status:existing.status}}
 const base=`rooms/${code}`
 const [status,players,config,createdAt]=await Promise.all([read(base+'/status'),read(base+'/players'),read(base+'/config'),read(base+'/createdAt')])
 const blue=(players as any)?.blue?.uid,red=(players as any)?.red?.uid
 if(status!=='finished')fail(409,'Бой ещё не завершён.')
 if(uid!==blue&&uid!==red)fail(403,'Проверка доступна участникам боя.')
 const [moves,journal,claim]=await Promise.all([read(base+'/moves'),read(base+'/journal'),read(base+'/result')])
 if(!journal||typeof journal!=='object')return {status:'unverifiable'}
 const frozen:FrozenBattle={revision:1,code,createdAt:Number(createdAt)||0,config,players:{blue,red},moves,journal,claim}
 const text=JSON.stringify(frozen),tooLarge=text.length>BATTLE_VERDICT_MAX_FROZEN_BYTES||[moves,journal].some(v=>(v as any)?.__tooLarge)
 const c=claim as any,cfg=config as any
 await db.prepare(`INSERT INTO battle_verdicts(room_code,status,seed,map_id,rules_version,host_side,blue_uid,red_uid,detail,frozen,claimed_winner,claimed_reason,claimed_tick,claimed_at,submitted_by,queued_at,deadline_at,finished_at)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(room_code) DO NOTHING`)
  .bind(code,tooLarge?'disputed':'queued',Number(cfg?.seed)||0,String(cfg?.mapId??''),rulesVersion(cfg),String(cfg?.hostSide??''),String(blue),String(red),tooLarge?'log_too_large':null,
   tooLarge?JSON.stringify({...frozen,moves:null,journal:null}):text,c?.winner??null,c?.reason??null,Number.isSafeInteger(c?.tick)?c.tick:null,Number.isFinite(c?.finishedAt)?c.finishedAt:null,uid,now,now+BATTLE_VERDICT_DEADLINE_MS,tooLarge?now:null).run()
 const row=await db.prepare('SELECT status FROM battle_verdicts WHERE room_code=?').bind(code).first()
 return {status:row?.status??'queued'}
}
/** A host may upgrade an abandonment claim after finishing; the claim is only compared. */
async function refreshClaim(db:Db,code:string,read:RoomReader):Promise<void>{
 const row=await db.prepare("SELECT frozen FROM battle_verdicts WHERE room_code=? AND status IN ('queued','running')").bind(code).first()
 if(!row)return
 const claim=await read(`rooms/${code}/result`) as any,frozen=JSON.parse(row.frozen)
 if(!claim||JSON.stringify(claim)===JSON.stringify(frozen.claim))return
 frozen.claim=claim
 await db.prepare("UPDATE battle_verdicts SET frozen=?,claimed_winner=?,claimed_reason=?,claimed_tick=?,claimed_at=? WHERE room_code=? AND status IN ('queued','running')")
  .bind(JSON.stringify(frozen),claim.winner??null,claim.reason??null,Number.isSafeInteger(claim.tick)?claim.tick:null,Number.isFinite(claim.finishedAt)?claim.finishedAt:null,code).run()
}

async function finish(db:Db,code:string,token:string,now:number,fields:{status:'confirmed'|'disputed'|'failed';detail:string;winner?:string|null;reason?:string|null;tick?:number|null;hash?:string|null;hostHashMatch?:number|null;orders?:{blue:number;red:number}},stats:{portions:number;steps:number;ms:number}){
 const r=await db.prepare(`UPDATE battle_verdicts SET status=?,detail=?,winner=?,reason=?,end_tick=?,state_hash=?,host_hash_match=?,blue_orders=COALESCE(?,blue_orders),red_orders=COALESCE(?,red_orders),
  checkpoint=NULL,lease_until=0,lease_token='',finished_at=?,portions=portions+?,steps=steps+?,compute_ms=compute_ms+? WHERE room_code=? AND lease_token=?`)
  .bind(fields.status,fields.detail,fields.winner??null,fields.reason??null,fields.tick??null,fields.hash??null,fields.hostHashMatch??null,fields.orders?.blue??null,fields.orders?.red??null,now,stats.portions,stats.steps,stats.ms,code,token).run()
 return !!r.meta?.changes
}

/** Server-confirmed standings rows. Losses come from the server's own final state. */
async function recordConfirmed(db:Db,row:any,plan:VerdictPlan,cp:ResimCheckpoint,winner:string|null,now:number){
 const finishedAt=Math.min(now,Number(row.claimed_at)||now)
 const statements=(['blue','red'] as const).map(side=>{
  const uid=side==='blue'?row.blue_uid:row.red_uid,other=side==='blue'?'red':'blue'
  const outcome=winner==='draw'?'draw':winner===side?'victory':'defeat'
  return [db.prepare("INSERT INTO player_registry(uid,display_name,updated_at) VALUES(?,'',?) ON CONFLICT(uid) DO NOTHING").bind(uid,now),
   db.prepare(`INSERT INTO player_registry_battles(uid,mode,id,outcome,finished_at,own_losses,enemy_losses,artillery_measured,artillery_shots,artillery_casualties,enemy_guns_neutralized,source_priority,source_kind,verification)
    VALUES(?,'online',?,?,?,?,?,0,NULL,NULL,?,4,'server_verdict','server_verified') ON CONFLICT(uid,mode,id) DO UPDATE SET outcome=excluded.outcome,finished_at=excluded.finished_at,own_losses=excluded.own_losses,
    enemy_losses=excluded.enemy_losses,enemy_guns_neutralized=excluded.enemy_guns_neutralized,source_priority=MAX(player_registry_battles.source_priority,4),source_kind='server_verdict',verification='server_verified'`)
    .bind(uid,row.room_code,outcome,finishedAt,Math.round(cp.state.stats.casualties[side]??0),Math.round(cp.state.stats.casualties[other]??0),
     ['captured','destroyed'].includes(String(cp.state.endReason))&&outcome!=='draw'?(outcome==='victory'?1:0):null)]
 }).flat()
 if(plan)await db.batch(statements)
}

export interface AdvanceResult{code:string|null;status:string;waiting?:boolean;portions:number;steps:number;ms:number}
/** One leased quantum: at most `budgetMs` of portions for a single battle. */
export async function advanceBattleVerdicts(db:Db,now:number,env:Env={},options:{code?:string;budgetMs?:number;clock?:()=>number;chunk?:number}={}):Promise<AdvanceResult>{
 const clock=options.clock??Date.now,chunk=options.chunk??BATTLE_VERDICT_CHUNK_STEPS,budget=options.budgetMs??4000
 await sweepBattleVerdicts(db,now)
 const row0=options.code
  ?await db.prepare("SELECT room_code FROM battle_verdicts WHERE room_code=? AND status='queued'").bind(options.code).first()
  :await db.prepare("SELECT room_code FROM battle_verdicts WHERE status='queued' ORDER BY queued_at,room_code LIMIT 1").first()
 if(!row0){const s=options.code?await db.prepare('SELECT status FROM battle_verdicts WHERE room_code=?').bind(options.code).first():null;return {code:options.code??null,status:s?.status??'idle',portions:0,steps:0,ms:0}}
 const code=String(row0.room_code)
 const slot=await claimBackgroundWork(db,code,now,env,BATTLE_WORK_KIND)
 if(slot.enabled&&!slot.token)return {code,status:'queued',waiting:true,portions:0,steps:0,ms:0}
 const token=crypto.randomUUID()
 const stats={portions:0,steps:0,ms:0}
 try{
  const leased=await db.prepare("UPDATE battle_verdicts SET status='running',lease_until=?,lease_token=?,attempts=attempts+1,started_at=COALESCE(started_at,?) WHERE room_code=? AND status='queued'")
   .bind(now+BATTLE_VERDICT_LEASE_MS,token,now,code).run()
  if(!leased.meta?.changes)return {code,status:'running',portions:0,steps:0,ms:0}
  const row=await db.prepare('SELECT * FROM battle_verdicts WHERE room_code=?').bind(code).first()
  const built=buildVerdictPlan(JSON.parse(row.frozen))
  if(!built.ok){await finish(db,code,token,clock(),{status:built.status,detail:built.reason,orders:built.orders},stats);return {code,status:built.status,...stats}}
  const plan=built.plan
  let cp:ResimCheckpoint=row.checkpoint?JSON.parse(row.checkpoint):startResim(plan)
  const started=clock()
  for(;;){
   const t0=clock()
   let r
   try{r=advanceResim(cp,plan,chunk)}catch(error){
    await finish(db,code,token,clock(),{status:'failed',detail:(error as {verdict?:string}).verdict?String((error as Error).message):'engine_error',orders:plan.orders},stats);return {code,status:'failed',...stats}
   }
   stats.portions++;stats.steps+=r.steps;stats.ms+=Math.round(clock()-t0)
   const hash=await battleStateHash(cp.state),at=String(cp.state.tick)
   if(cp.run===1)cp.boundaries[at]=hash
   else if(cp.boundaries[at]!==undefined&&cp.boundaries[at]!==hash){
    await finish(db,code,token,clock(),{status:'failed',detail:'determinism',orders:plan.orders,tick:cp.state.tick},stats);return {code,status:'failed',...stats}
   }
   if(r.done){
    const outcome=await resimOutcome(cp)
    if(cp.run===1&&BATTLE_VERDICT_DOUBLE_RUN){cp=startResim(plan,2,{boundaries:cp.boundaries,first:outcome,steps:cp.steps})}
    else{
     if(cp.first&&(cp.first.hash!==outcome.hash||cp.first.tick!==outcome.tick)){
      await finish(db,code,token,clock(),{status:'failed',detail:'determinism',orders:plan.orders,tick:outcome.tick,hash:outcome.hash},stats);return {code,status:'failed',...stats}
     }
     const decision=decideVerdict(plan,outcome)
     const done=await finish(db,code,token,clock(),{status:decision.status,detail:decision.detail,winner:decision.winner,reason:decision.reason,tick:decision.tick,hash:outcome.hash,
      hostHashMatch:plan.hostHash?Number(plan.hostHash===outcome.hash):null,orders:plan.orders},stats)
     if(done&&decision.status==='confirmed')await recordConfirmed(db,row,plan,cp,decision.winner,now)
     return {code,status:decision.status,...stats}
    }
   }
   if(clock()-started>=budget)break
  }
  // Persist the checkpoint and hand the battle back to the queue for the next quantum.
  await db.prepare("UPDATE battle_verdicts SET status='queued',checkpoint=?,lease_until=0,lease_token='',portions=portions+?,steps=steps+?,compute_ms=compute_ms+? WHERE room_code=? AND lease_token=?")
   .bind(JSON.stringify(cp),stats.portions,stats.steps,stats.ms,code,token).run()
  return {code,status:'queued',...stats}
 }finally{await releaseBackgroundWork(db,code,slot.token,BATTLE_WORK_KIND)}
}

/** Participant-visible verdicts only. */
export async function readBattleVerdicts(db:Db,uid:string,codes:string[]){
 const valid=[...new Set(codes)].filter(c=>CODE.test(c)).slice(0,50)
 if(!valid.length)return []
 const rows=(await db.prepare(`SELECT room_code,status,winner,reason,end_tick,claimed_winner,claimed_reason,claimed_tick,blue_uid,red_uid,finished_at FROM battle_verdicts
  WHERE room_code IN (${valid.map(()=>'?').join(',')}) AND (blue_uid=? OR red_uid=?)`).bind(...valid,uid,uid).all()).results??[]
 return rows.map(r=>({code:r.room_code,status:r.status,winner:r.winner,reason:r.reason,tick:r.end_tick,claimedWinner:r.claimed_winner,claimedReason:r.claimed_reason,claimedTick:r.claimed_tick,
  side:r.blue_uid===uid?'blue':'red',finishedAt:r.finished_at,differs:['confirmed','disputed'].includes(r.status)&&(r.winner!==r.claimed_winner||r.status==='disputed')}))
}

export async function handleBattleVerdicts(request:Request,env:Env,dependencies:{verifyPlayer?:typeof verifyPlayer;fetcher?:typeof fetch;now?:()=>number;reader?:(token:string)=>RoomReader}={}):Promise<Response>{
 const url=new URL(request.url),path=url.pathname
 if(request.headers.get('origin')&&request.headers.get('origin')!==url.origin)return json({error:'Недопустимый источник запроса'},403)
 try{
  const now=dependencies.now?.()??Date.now(),db=env.DB;if(!db)fail(503,'Проверка боёв временно недоступна.')
  const token=request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
  const player=await (dependencies.verifyPlayer??verifyPlayer)(token,now,dependencies.fetcher)
  const body=async()=>{const t=await request.text();if(t.length>512)fail(400,'Слишком большой запрос.');try{const v=JSON.parse(t||'{}');if(!v||typeof v!=='object'||Array.isArray(v))throw 0;return v}catch{fail(400,'Некорректный запрос.')}}
  if(path==='/api/battle-verdicts'&&request.method==='GET')return json({confirmedOnly:CONFIRMED_BATTLE_VERDICTS_ONLY,verdicts:await readBattleVerdicts(db,player.uid,(url.searchParams.get('codes')??'').split(','))})
  if(path==='/api/battle-verdicts/submit'&&request.method==='POST'){
   const {code}=await body(),reader=(dependencies.reader??(t=>firebaseRoomReader(t,dependencies.fetcher)))(token!)
   const submitted=await submitBattleVerdict(db,player.uid,String(code),reader,now)
   const advanced=submitted.status==='queued'?await advanceBattleVerdicts(db,now,env,{code:String(code),budgetMs:2500}):null
   return json({code,status:advanced?.status??submitted.status})
  }
  if(path==='/api/battle-verdicts/advance'&&request.method==='POST'){
   const {code}=await body()
   if(code!==undefined){const own=await readBattleVerdicts(db,player.uid,[String(code)]);if(!own.length)fail(404,'Бой не найден.')}
   const result=await advanceBattleVerdicts(db,now,env,{...(code!==undefined?{code:String(code)}:{}),budgetMs:4000})
   return json({code:result.code,status:result.status,waiting:!!result.waiting})
  }
  return json({error:'Не найдено'},404)
 }catch(error){
  const status=(error as {status?:number}).status
  return json({error:status?(error as Error).message:'Проверка боя временно недоступна. Повторите позже.'},status||503)
 }
}
