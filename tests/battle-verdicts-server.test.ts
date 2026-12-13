import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {advanceBattleVerdicts,handleBattleVerdicts,readBattleVerdictReport,readBattleVerdicts,submitBattleVerdict,BATTLE_VERDICT_DEADLINE_MS,type RoomReader} from '../server/battle-verdicts'
import {claimBackgroundWork,releaseBackgroundWork} from '../server/work-scheduling.mjs'
import {listPlayerRegistry} from '../server/player-registry.mjs'
import {CONFIRMED_BATTLE_VERDICTS_ONLY} from '../shared/battle-verdict-policy.mjs'
import {session,type Session} from './battle-session-fixture'

const NOW=Date.UTC(2026,11,13,12)
function fixture(){
 const sql=new DatabaseSync(':memory:')
 for(const name of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+name,'utf8'))
 const statement=(query:string,args:unknown[]=[])=>({bind(...values:unknown[]){return statement(query,values)},
  async first(){return sql.prepare(query).get(...(args as any[]))??null},async all(){return {results:sql.prepare(query).all(...(args as any[]))}},
  async run(){return {meta:{changes:Number(sql.prepare(query).run(...(args as any[])).changes)}}}})
 const db:any={prepare:statement,async batch(list:any[]){sql.exec('BEGIN');try{const out=[];for(const s of list)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}}
 return {sql,db,row:(code:string)=>sql.prepare('SELECT * FROM battle_verdicts WHERE room_code=?').get(code) as any}
}
/** The Realtime Database as the Worker reads it: finished room, closed log. */
function roomReader(s:Session,code:string,overrides:Record<string,unknown>={}):RoomReader{
 const room:Record<string,unknown>={status:'finished',players:{blue:{uid:'u-blue'},red:{uid:'u-red'}},config:s.frozen.config,createdAt:1,moves:s.frozen.moves,journal:s.frozen.journal,result:s.frozen.claim,...overrides}
 return async path=>{const key=path.slice(`rooms/${code}/`.length);return structuredClone(room[key]??null)}
}
let decisive:Session|null=null
async function decisiveSession(){for(let seed=1;!decisive&&seed<300;seed++){const s=await session(seed,{ticks:2500});if(s.hostState.winner==='blue'||s.hostState.winner==='red')decisive=s}return decisive!}
const drain=async(db:any,code:string,now=NOW,chunk=700)=>{let r;for(let i=0;i<200;i++){r=await advanceBattleVerdicts(db,now,{},{code,chunk,budgetMs:0});if(!['queued','running'].includes(r.status))break}return r!}

test('a finished room is frozen once, re-simulated twice in leased portions and confirmed into standings',async()=>{
 const f=fixture(),s=await decisiveSession(),code='K7QZ'
 assert.deepEqual(await submitBattleVerdict(f.db,'u-red',code,roomReader(s,code),NOW),{status:'queued'})
 // A later change to the room cannot alter the frozen conditions.
 await submitBattleVerdict(f.db,'u-blue',code,roomReader(s,code,{moves:{}}),NOW+1)
 const frozen=JSON.parse(f.row(code).frozen);assert.deepEqual(frozen.moves,s.frozen.moves)
 assert.equal(f.row(code).queued_at,NOW);assert.equal(f.row(code).deadline_at,NOW+BATTLE_VERDICT_DEADLINE_MS)
 const first=await advanceBattleVerdicts(f.db,NOW,{},{code,chunk:700,budgetMs:0})
 assert.equal(first.status,'queued');assert.equal(first.portions,1);assert.ok(f.row(code).checkpoint,'portion checkpoint persisted')
 const done=await drain(f.db,code)
 assert.equal(done.status,'confirmed')
 const row=f.row(code)
 assert.equal(row.winner,s.hostState.winner);assert.equal(row.end_tick,s.hostState.tick);assert.equal(row.state_hash,s.hostHash)
 assert.equal(row.checkpoint,null);assert.ok(row.portions>=2*Math.ceil(s.hostState.tick/700)-1,'both runs were chunked');assert.ok(row.finished_at>=NOW)
 assert.ok(row.blue_orders>0&&row.red_orders>0);assert.match(row.rules_version,/"log":1/)
 const registry=f.sql.prepare("SELECT uid,outcome,verification,source_kind FROM player_registry_battles WHERE id=? ORDER BY uid").all(code) as any[]
 assert.deepEqual(registry.map(r=>[r.uid,r.outcome,r.verification]),[['u-blue',s.hostState.winner==='blue'?'victory':'defeat','server_verified'],['u-red',s.hostState.winner==='red'?'victory':'defeat','server_verified']])
 const mine=await readBattleVerdicts(f.db,'u-red',[code,'ZZZZ']);assert.equal(mine.length,1);assert.equal(mine[0].status,'confirmed');assert.equal(mine[0].differs,false)
 assert.deepEqual(await readBattleVerdicts(f.db,'intruder',[code]),[])
 f.sql.close()
})

test('a false host claim is disputed with the server result and never enters standings',async()=>{
 const f=fixture(),s=await decisiveSession(),code='M3PX',claim={...(s.frozen.claim as any),winner:s.hostState.winner==='blue'?'red':'blue'}
 await submitBattleVerdict(f.db,'u-blue',code,roomReader(s,code,{result:claim}),NOW)
 assert.equal((await drain(f.db,code)).status,'disputed')
 assert.equal(f.row(code).winner,s.hostState.winner);assert.equal(f.row(code).claimed_winner,claim.winner)
 assert.equal((f.sql.prepare('SELECT COUNT(*) AS n FROM player_registry_battles WHERE id=?').get(code) as any).n,0)
 assert.equal((await readBattleVerdicts(f.db,'u-blue',[code]))[0].differs,true)
 f.sql.close()
})

test('expired leases requeue, 24h overdue checks fail, determinism mismatch fails and is reported',async()=>{
 const f=fixture(),s=await session(4,{ticks:1200}),code='P2RS'
 await submitBattleVerdict(f.db,'u-blue',code,roomReader(s,code),NOW)
 // A crashed Worker leaves a running lease; it returns to the queue after expiry.
 f.sql.prepare("UPDATE battle_verdicts SET status='running',lease_until=?,lease_token='dead' WHERE room_code=?").run(NOW+5000,code)
 assert.equal((await advanceBattleVerdicts(f.db,NOW,{},{code})).status,'running')
 assert.equal((await advanceBattleVerdicts(f.db,NOW+6000,{},{code,chunk:500,budgetMs:0})).status,'queued')
 // A recorded boundary hash that a repeated portion cannot reproduce is a determinism failure.
 const cp=JSON.parse(f.row(code).checkpoint);cp.run=2;cp.boundaries=Object.fromEntries(Array.from({length:600},(_,i)=>[String(cp.state.tick+i+1),'0'.repeat(64)]))
 f.sql.prepare('UPDATE battle_verdicts SET checkpoint=? WHERE room_code=?').run(JSON.stringify(cp),code)
 assert.equal((await advanceBattleVerdicts(f.db,NOW+7000,{},{code,chunk:500,budgetMs:0})).status,'failed');assert.equal(f.row(code).detail,'determinism')
 const late='Q4TU';await submitBattleVerdict(f.db,'u-red',late,roomReader(s,late),NOW)
 const report=await readBattleVerdictReport(f.db,NOW+BATTLE_VERDICT_DEADLINE_MS+1) as any
 assert.equal(f.row(late).status,'failed');assert.equal(f.row(late).detail,'deadline')
 assert.equal(report.daily[0].battles,2);assert.equal(report.daily[0].failed,2);assert.equal(report.daily[0].failedPct,100);assert.equal(report.determinismFailures,1)
 assert.ok(report.recentFailures.some((r:any)=>r.code===code&&r.detail==='determinism'))
 f.sql.close()
})

test('old rooms without a journal stay unconfirmed; non-participants and unfinished rooms are refused',async()=>{
 const f=fixture(),s=await session(6,{ticks:200})
 assert.deepEqual(await submitBattleVerdict(f.db,'u-blue','AAAA',roomReader(s,'AAAA',{journal:null}),NOW),{status:'unverifiable'})
 assert.equal(f.row('AAAA'),undefined)
 await assert.rejects(submitBattleVerdict(f.db,'stranger','BBBB',roomReader(s,'BBBB'),NOW),/участникам/)
 await assert.rejects(submitBattleVerdict(f.db,'u-blue','CCCC',roomReader(s,'CCCC',{status:'playing'}),NOW),/не завершён/)
 const many:Record<string,unknown>={};for(let i=0;i<501;i++)many['-x'+i]={side:'red',type:'art_move',payload:{toX:1,toY:0},sideSeq:i+1,issuedTick:1,protocolRevision:2,timestamp:1}
 await submitBattleVerdict(f.db,'u-blue','DDDD',roomReader(s,'DDDD',{moves:many}),NOW)
 assert.equal((await drain(f.db,'DDDD')).status,'disputed');assert.equal(f.row('DDDD').detail,'order_limit');assert.equal(f.row('DDDD').red_orders,501)
 f.sql.close()
})

test('battles are admitted to the shared background slots before Academy work',async()=>{
 const f=fixture(),env={ACADEMY_GLOBAL_WORK_LIMIT:'1'}
 const holder=await claimBackgroundWork(f.db,'academy-a',NOW,env);assert.ok(holder.token)
 assert.equal((await claimBackgroundWork(f.db,'academy-b',NOW+1,env)).token,null)
 assert.equal((await claimBackgroundWork(f.db,'K7QZ',NOW+2,env,'battle')).token,null)
 await releaseBackgroundWork(f.db,'academy-a',holder.token)
 assert.equal((await claimBackgroundWork(f.db,'academy-b',NOW+3,env)).token,null,'the waiting battle goes first')
 const battle=await claimBackgroundWork(f.db,'K7QZ',NOW+4,env,'battle');assert.ok(battle.token)
 await releaseBackgroundWork(f.db,'K7QZ',battle.token,'battle')
 assert.ok((await claimBackgroundWork(f.db,'academy-b',NOW+5,env)).token)
 f.sql.close()
})

test('online standings read only server-confirmed verdicts while the stage-3 switch is on',async()=>{
 assert.equal(CONFIRMED_BATTLE_VERDICTS_ONLY,true)
 const f=fixture()
 f.sql.exec("INSERT INTO player_registry(uid,display_name,updated_at,online_synced_at) VALUES('a','A',1,1),('b','B',1,1)")
 f.sql.exec("INSERT INTO player_registry_battles(uid,mode,id,outcome,finished_at,source_priority,source_kind,verification) VALUES('a','online','X1','victory',1,3,'firebase_history','unverified'),('b','online','X2','victory',1,4,'server_verdict','server_verified')")
 const list=await listPlayerRegistry(f.db,new URLSearchParams('mode=online'))
 assert.equal(list.coverage,'server-verified');assert.deepEqual(list.rows.map((r:any)=>[r.uid,r.victories]),[['b',1]])
 f.sql.close()
})

test('HTTP: participant submit/advance/list with a verified token and origin checks',async()=>{
 const f=fixture(),s=await session(2,{ticks:300}),code='R9WX'
 const deps={verifyPlayer:async(token:string)=>{if(token!=='good')throw Object.assign(Error('Войдите снова.'),{status:401});return {uid:'u-blue',premium:false}},now:()=>NOW,reader:()=>roomReader(s,code)}
 const call=(path:string,init:RequestInit={})=>handleBattleVerdicts(new Request('https://game.test'+path,{...init,headers:{authorization:'Bearer good',...(init.headers??{})}}),{DB:f.db},deps as any)
 assert.equal((await handleBattleVerdicts(new Request('https://game.test/api/battle-verdicts?codes='+code),{DB:f.db},deps as any)).status,401)
 assert.equal((await call('/api/battle-verdicts/submit',{method:'POST',body:JSON.stringify({code}),headers:{origin:'https://evil.test'}})).status,403)
 const submitted=await (await call('/api/battle-verdicts/submit',{method:'POST',body:JSON.stringify({code})})).json()
 assert.ok(['queued','confirmed'].includes(submitted.status))
 for(let i=0;i<40&&f.row(code).status==='queued';i++)await call('/api/battle-verdicts/advance',{method:'POST',body:JSON.stringify({code})})
 const listed=await (await call('/api/battle-verdicts?codes='+code)).json()
 assert.equal(listed.confirmedOnly,true);assert.equal(listed.verdicts[0].status,'confirmed')
 f.sql.close()
})
