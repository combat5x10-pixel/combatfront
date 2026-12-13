import type {GameMove,MatchConfig,MatchEndReason,MatchWinner,Side} from '@core/types'
import type {GameState} from '../core/mechanics/mechanic1/game-types'
import {initGameState} from '../core/mechanics/mechanic1/init'
import {updateGameState} from '../core/mechanics/mechanic1/update'
import {applyHostOrder,applyRemoteMove} from '../core/mechanics/mechanic1/remote-move'
import {createGameSnapshot} from '../core/mechanics/mechanic1/snapshot'
import {hydrateOnlineBattleSnapshot} from './onlineBattleLimits'
import {checkpointFirebasePayload} from '../firebase/checkpointPayload'
import {parseGameCheckpoint} from '../firebase/syncValidation'
import {parseGameMove} from '../firebase/moveValidation'
import {parseOnlineMatchConfig,parseRoomResult} from '../firebase/roomValidation'

/** Honest network battle (ТЗ 13.12.2026). The order log is `rooms/{code}/moves`
 * (unchanged format) plus the host's application schedule `rooms/{code}/journal`:
 * the host applies guest orders when they arrive, not at `issuedTick`, so the
 * schedule is the only reproducible record of when each order took effect.
 * Epoch = one host activation. Header h:{v,t,b,r,x,k,a,at}; entries e/{000000}:{m,t};
 * optional final f:{t,h}. The server re-simulates with this exact code. */
export const BATTLE_LOG_REVISION=1
export const BATTLE_ORDER_LIMIT_PER_SIDE=500
export const BATTLE_VERDICT_CHUNK_STEPS=2000
/** A guest order may take effect at most this long after its issue tick (30 s). */
export const GUEST_ORDER_MAX_DELAY_TICKS=600
/** The guest clock may run slightly ahead of the host after a checkpoint (10 s). */
export const GUEST_ORDER_MAX_LEAD_TICKS=200
export const BATTLE_JOURNAL_MAX_EPOCHS=64
export const BATTLE_JOURNAL_MAX_ENTRIES=4000
const MAX_TICK=10_000_000,KEY=/^[A-Za-z0-9_-]{1,128}$/,ENTRY=/^\d{6}$/,HASH=/^[0-9a-f]{64}$/

export interface JournalHeader{v:1;t:number;b:number;r:number;x:0|1;k:0|1;a:0|1;at:number}
export interface JournalEntry{m:string;t:number}
export interface JournalFinal{t:number;h:string}
export type VerdictStatus='queued'|'running'|'confirmed'|'disputed'|'failed'
export interface ClaimedResult{winner:MatchWinner;reason:MatchEndReason;tick:number;finishedAt:number}
export interface FrozenBattle{revision:1;code:string;createdAt:number;config:unknown;players:{blue:string;red:string};moves:unknown;journal:unknown;claim:unknown}
export type PlanOp={t:number;k:'o';host:boolean;move:GameMove}|{t:number;k:'r';x:boolean;a:boolean;hydrate:boolean}
export interface VerdictPlan{config:MatchConfig;hostSide:Side;ops:PlanOp[];horizon:number;orders:{blue:number;red:number};rewinds:number;claim:ClaimedResult|null;hostHash:string|null;x:boolean}
export type PlanResult={ok:true;plan:VerdictPlan}|{ok:false;status:'disputed'|'failed';reason:string;orders?:{blue:number;red:number}}

const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const int=(v:unknown,max=MAX_TICK):v is number=>Number.isSafeInteger(v)&&(v as number)>=0&&(v as number)<=max
export function parseJournalHeader(v:unknown):JournalHeader|null{
 if(!record(v)||v.v!==BATTLE_LOG_REVISION||!int(v.t)||!int(v.b)||!int(v.r)||![0,1].includes(v.x as number)||![0,1].includes(v.k as number)||![0,1].includes(v.a as number)||!int(v.at,8.64e15))return null
 return {v:1,t:v.t,b:v.b,r:v.r,x:v.x as 0|1,k:v.k as 0|1,a:v.a as 0|1,at:v.at}
}
export function parseJournalEntry(v:unknown):JournalEntry|null{return record(v)&&typeof v.m==='string'&&KEY.test(v.m)&&int(v.t)?{m:v.m,t:v.t}:null}
export function journalEntryKey(index:number):string{return String(index).padStart(6,'0')}

/** A host order as written to `moves`: a moving gun's fractional origin is not part of
 * the wire schema (and is ignored by the engine), so it is rounded to its cell. */
export function loggedHostPayload(type:string,payload:Record<string,unknown>):Record<string,unknown>{
 return type==='artillery'?{...payload,fromX:Math.max(0,Math.min(9,Math.round(Number(payload.fromX)))),fromY:Math.max(0,Math.min(19,Math.round(Number(payload.fromY))))}:{...payload}
}

/** The host-side acceptance filter for a guest order, mirrored by the server.
 * issuedTick must not decrease within a side (ТЗ п.1); sideSeq is strictly increasing. */
export function guestOrderAcceptable(move:GameMove,last:{seq:number;issued:number}):boolean{
 return move.type!=='upgrade'&&move.sideSeq>last.seq&&move.issuedTick>=last.issued
}

/** Presentation-only fields differ between the host tab and any re-simulation. */
export function canonicalBattleState(state:GameState):unknown{
 const {troopPercent:_p,dragFrom:_a,dragTo:_b,dragPath:_c,dragPathBlocked:_d,selectedBaseId:_e,lastTap:_f,damageNumbers:_g,combatFlashes:_h,...rest}=state
 const out:Record<string,unknown>={...rest,stats:{...state.stats,gameStartTime:0}}
 if(state.fieldIntel)out.fieldIntel={...state.fieldIntel,selectedId:null}
 return out
}
export async function battleStateHash(state:GameState):Promise<string>{
 const bytes=new TextEncoder().encode(JSON.stringify(canonicalBattleState(state)))
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('')
}

/** Firebase stores neither null nor empty containers. */
export function firebaseNormalized(v:unknown):unknown{
 if(Array.isArray(v))return v.map(firebaseNormalized)
 if(!record(v))return v
 const out:Record<string,unknown>={}
 for(const [k,c] of Object.entries(v)){const n=firebaseNormalized(c);if(n===null||n===undefined||Array.isArray(n)&&!n.length||record(n)&&!Object.keys(n).length)continue;out[k]=n}
 return out
}

export function onlineBattleConfig(raw:unknown):MatchConfig|null{const c=parseOnlineMatchConfig(raw);return c?{...c,battleLimits:1}:null}

/** Freeze-time parse of everything the verdict depends on. Deterministic. */
export function buildVerdictPlan(frozen:FrozenBattle):PlanResult{
 const config=onlineBattleConfig(frozen.config)
 if(!config)return {ok:false,status:'failed',reason:'unsupported_rules'}
 const hostSide=config.hostSide,guestSide:Side=hostSide==='blue'?'red':'blue'
 const moves=new Map<string,GameMove>(),orders={blue:0,red:0}
 if(record(frozen.moves))for(const [key,raw] of Object.entries(frozen.moves)){const m=parseGameMove(raw,key);if(m?.id){moves.set(key,m);orders[m.side]++}}
 const claimRaw=parseRoomResult(frozen.claim,config.mapId,0)
 const claim=claimRaw?{winner:claimRaw.winner,reason:claimRaw.reason,tick:claimRaw.tick,finishedAt:claimRaw.finishedAt}:null
 if(orders.blue>BATTLE_ORDER_LIMIT_PER_SIDE||orders.red>BATTLE_ORDER_LIMIT_PER_SIDE)return {ok:false,status:'disputed',reason:'order_limit',orders}
 if(!record(frozen.journal))return {ok:false,status:'failed',reason:'journal_missing',orders}
 const epochs:{id:string;h:JournalHeader;e:JournalEntry[];f:JournalFinal|null}[]=[]
 let total=0
 for(const [id,raw] of Object.entries(frozen.journal)){
  if(!record(raw)||!KEY.test(id))return {ok:false,status:'disputed',reason:'journal_invalid',orders}
  const h=parseJournalHeader(raw.h);if(!h)return {ok:false,status:'disputed',reason:'journal_invalid',orders}
  const e:JournalEntry[]=[]
  const rows=record(raw.e)?Object.entries(raw.e).sort(([a],[b])=>a<b?-1:a>b?1:0):[]
  for(const [n,row] of rows){const entry=parseJournalEntry(row);if(!ENTRY.test(n)||!entry)return {ok:false,status:'disputed',reason:'journal_invalid',orders};e.push(entry)}
  // Entries must be gapless 000000…: a missing write means an unknown schedule.
  if(rows.some(([n],i)=>Number(n)!==i))return {ok:false,status:'failed',reason:'journal_incomplete',orders}
  const f=record(raw.f)&&int(raw.f.t)&&typeof raw.f.h==='string'&&HASH.test(raw.f.h)?{t:raw.f.t,h:raw.f.h}:null
  epochs.push({id,h,e,f});total+=e.length
 }
 if(!epochs.length)return {ok:false,status:'failed',reason:'journal_missing',orders}
 if(epochs.length>BATTLE_JOURNAL_MAX_EPOCHS||total>BATTLE_JOURNAL_MAX_ENTRIES)return {ok:false,status:'disputed',reason:'journal_limit',orders}
 epochs.sort((a,b)=>a.h.at-b.h.at||(a.id<b.id?-1:1))
 if(epochs[0].h.t!==0||epochs[0].h.k!==0)return {ok:false,status:'failed',reason:'journal_incomplete',orders}
 // The checkpoint restored by epoch i contains exactly the orders with sideSeq <= its
 // cursor; applied orders of each side are seq-ordered, so the lost timeline is a suffix.
 const ops:PlanOp[]=[];let rewinds=0
 for(const [i,epoch] of epochs.entries()){
  if(i>0){
   const cursor={blue:epoch.h.b,red:epoch.h.r}
   let cut=ops.findIndex(o=>o.k==='o'&&o.move.sideSeq>cursor[o.move.side]);if(cut<0)cut=ops.length
   if(ops.slice(0,cut).some(o=>o.t>epoch.h.t)||ops.slice(cut).some(o=>o.k==='o'&&o.move.sideSeq<=cursor[o.move.side]))return {ok:false,status:'disputed',reason:'journal_inconsistent',orders}
   ops.length=cut;ops.push({t:epoch.h.t,k:'r',x:epoch.h.x===1,a:epoch.h.a===1,hydrate:epoch.h.k===1});rewinds++
  }
  for(const entry of epoch.e){
   const move=moves.get(entry.m)
   if(!move||entry.t<epoch.h.t||ops.length&&entry.t<ops[ops.length-1].t)return {ok:false,status:'disputed',reason:'journal_inconsistent',orders}
   ops.push({t:entry.t,k:'o',host:move.side===hostSide,move})
  }
 }
 // Host may only schedule authentic guest orders, once, in order, within the delay bound.
 const seen=new Set<string>(),last={seq:0,issued:0}
 for(const o of ops){
  // A reloaded host restarts its issuedTick watermark; the sequence cursor survives.
  if(o.k==='r'){last.issued=0;continue}
  const a={t:o.t,move:o.move}
  if(seen.has(a.move.id!))return {ok:false,status:'disputed',reason:'order_repeated',orders}
  seen.add(a.move.id!)
  if(a.move.side!==guestSide)continue
  if(!guestOrderAcceptable(a.move,last))return {ok:false,status:'disputed',reason:'order_sequence',orders}
  last.seq=a.move.sideSeq;last.issued=a.move.issuedTick
  if(a.t-a.move.issuedTick>GUEST_ORDER_MAX_DELAY_TICKS||a.move.issuedTick-a.t>GUEST_ORDER_MAX_LEAD_TICKS)return {ok:false,status:'disputed',reason:'order_delay',orders}
 }
 const horizon=Math.max(ops.length?ops[ops.length-1].t:0,claim?.tick??0,...epochs.map(e=>e.h.t))
 // Every acceptable guest order issued well before the end must have taken effect.
 const guest=[...moves.values()].filter(m=>m.side===guestSide).sort((a,b)=>a.sideSeq-b.sideSeq),expect={seq:0,issued:0}
 for(const m of guest){if(!guestOrderAcceptable(m,expect))continue;expect.seq=m.sideSeq;expect.issued=m.issuedTick
  if(!seen.has(m.id!)&&m.issuedTick+GUEST_ORDER_MAX_DELAY_TICKS<horizon)return {ok:false,status:'disputed',reason:'order_not_applied',orders}}
 const last2=epochs[epochs.length-1]
 return {ok:true,plan:{config,hostSide,ops,horizon,orders,rewinds,claim,hostHash:last2.f?.h??null,x:epochs[0].h.x===1}}
}

export interface RunOutcome{winner:MatchWinner|null;reason:MatchEndReason|null;tick:number;hash:string}
export interface ResimCheckpoint{revision:1;run:1|2;op:number;x:boolean;state:GameState;boundaries:Record<string,string>;first:RunOutcome|null;steps:number}
export function startResim(plan:VerdictPlan,run:1|2=1,carry?:Pick<ResimCheckpoint,'boundaries'|'first'|'steps'>):ResimCheckpoint{
 return {revision:1,run,op:0,x:plan.x,state:initGameState(plan.hostSide,{match:plan.config}),boundaries:carry?.boundaries??{},first:carry?.first??null,steps:carry?.steps??0}
}
function rewind(state:GameState,plan:VerdictPlan,op:Extract<PlanOp,{k:'r'}>):GameState{
 const fresh=initGameState(plan.hostSide,{match:plan.config})
 if(!op.hydrate)return fresh
 // Mirror the host reload: Firebase wire copy of its checkpoint, then the client hydrate.
 const wire=checkpointFirebasePayload({tick:state.tick,lastMoveKey:null,lastSideSeq:{blue:0,red:0},state:createGameSnapshot(state),updatedAt:0},op.a)
 const parsed=parseGameCheckpoint(firebaseNormalized(wire))
 if(!parsed||!hydrateOnlineBattleSnapshot(fresh,parsed.state,plan.hostSide))throw Object.assign(Error('rewind_failed'),{verdict:'failed'})
 return fresh
}
/** Advance at most `budget` engine steps; returns the outcome when the run ends.
 * Ticks: orders scheduled at tick T are applied before the step T→T+1, in log order. */
export function advanceResim(cp:ResimCheckpoint,plan:VerdictPlan,budget=BATTLE_VERDICT_CHUNK_STEPS):{done:boolean;steps:number}{
 const dt=plan.config.tickMs/1000;let steps=0
 while(true){
  const state=cp.state
  while(cp.op<plan.ops.length&&plan.ops[cp.op].t<=state.tick){
   const op=plan.ops[cp.op++]
   if(op.k==='r'){cp.state=rewind(cp.state,plan,op);cp.x=op.x;continue}
   if(cp.state.phase!=='playing')continue
   // An impossible order is simply not executed (ТЗ п.3).
   if(op.host)applyHostOrder(cp.state,op.move);else applyRemoteMove(cp.state,op.move)
  }
  if(cp.state.phase!=='playing'||cp.state.winner!=null)return {done:true,steps}
  if(cp.state.tick>=plan.horizon&&cp.op>=plan.ops.length)return {done:true,steps}
  if(steps>=budget)return {done:false,steps}
  updateGameState(cp.state,dt,{exhaustionDraw:cp.x});steps++;cp.steps++
 }
}
export async function resimOutcome(cp:ResimCheckpoint):Promise<RunOutcome>{
 const s=cp.state;return {winner:s.winner??null,reason:s.winner!=null?(s.endReason??'destroyed'):null,tick:s.tick,hash:await battleStateHash(s)}
}

export interface VerdictDecision{status:'confirmed'|'disputed';winner:MatchWinner|null;reason:MatchEndReason|null;tick:number;detail:string}
/** Server result is the truth. An unfinished log confirms only an abandonment claim. */
export function decideVerdict(plan:VerdictPlan,out:RunOutcome):VerdictDecision{
 const c=plan.claim
 if(out.winner===null){
  if(c?.reason==='abandoned')return {status:'confirmed',winner:c.winner,reason:'abandoned',tick:c.tick,detail:'abandoned'}
  return {status:'disputed',winner:null,reason:null,tick:out.tick,detail:c?'unfinished':'no_claim'}
 }
 if(!c)return {status:'disputed',winner:out.winner,reason:out.reason,tick:out.tick,detail:'no_claim'}
 const same=c.winner===out.winner&&c.reason===out.reason&&c.tick===out.tick
 return {status:same?'confirmed':'disputed',winner:out.winner,reason:out.reason,tick:out.tick,detail:same?'match':'outcome_differs'}
}

/** Complete in-memory verification (tests, owner diagnostics). The Worker uses chunks. */
export async function verifyBattleInMemory(frozen:FrozenBattle,chunk=BATTLE_VERDICT_CHUNK_STEPS,roundTrip=true):Promise<{status:VerdictStatus;reason:string;outcome?:RunOutcome;decision?:VerdictDecision}>{
 const built=buildVerdictPlan(frozen);if(!built.ok)return {status:built.status,reason:built.reason}
 let cp=startResim(built.plan)
 for(;;){const r=advanceResim(cp,built.plan,chunk);if(r.done)break;if(roundTrip)cp=JSON.parse(JSON.stringify(cp))}
 const outcome=await resimOutcome(cp),decision=decideVerdict(built.plan,outcome)
 return {status:decision.status,reason:decision.detail,outcome,decision}
}
