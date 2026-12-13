import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {defaultTactic} from '../src/game/tactics/domain'
import {emptyAcademy} from '../src/game/academy/domain'
import {tacticVerificationResult} from '../src/game/tactics/verification'
import {battalionTacticalObservations,brigadeTacticalObservations} from '../src/game/tactics/observations'
import {archiveAcademyState,readAcademyState} from '../server/academy-history.mjs'
import {submitTacticalCandidate,processTacticalCandidates,readTacticalCandidates} from '../server/tactical-candidates'
import {readTacticalPlans,tacticalTables} from '../server/tactics'
import {observeTacticalReport,processTacticalObservations} from '../server/tactical-observations'

function fixture(){
 const sql=new DatabaseSync(':memory:');for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+file,'utf8'))
 let beforeRun:((query:string,args:any[])=>void)|undefined
 const statement=(query:string,args:any[]=[]):any=>({bind(...v:any[]){return statement(query,v)},async first(){return sql.prepare(query).get(...args)??null},async all(){return {results:sql.prepare(query).all(...args)}},async run(){beforeRun?.(query,args);return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}}}})
 const db:any={prepare:statement,async batch(statements:any[]){sql.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}}
 return {db,sql,setBeforeRun(fn:typeof beforeRun){beforeRun=fn}}
}
// Synthetic paired facts test persistence/atomicity. Engine behavior and the
// critical regression criterion have independent actual-engine/pure tests.
function complete(input:any,losses:number){const cp=structuredClone(input),metric={score:50,losses:10,won:1,defeats:0,gunLost:0,gunHp:9,actions:1,errors:0,scenarios:1};delete cp.active;delete cp.pendingBefore;cp.rows=cp.fixtures.map((f:any)=>({...f,before:{...metric},after:{...metric,losses},beforeSeconds:100,afterSeconds:100,beforeEnd:'captured',afterEnd:'captured',afterExecution:{planId:cp.candidate.id,version:cp.candidate.version,events:[{planId:cp.candidate.id,version:cp.candidate.version,commander:cp.candidate.commander,status:'ordered',action:{type:'move'}}]}}));cp.result=tacticVerificationResult(cp);return cp}
async function ready(f:ReturnType<typeof fixture>){
 const state=emptyAcademy();state.background=true;await archiveAcademyState(f.db,'owner',state,1);await tacticalTables(f.db)
 const plan=defaultTactic('friendly:0','battalion');plan.branches[0].percent=60
 await submitTacticalCandidate(f.db,'owner',{requestId:'accepted-plan-001',commander:plan.commander,mode:plan.mode,plan,expected:1},10)
 const row:any=f.sql.prepare('SELECT payload FROM tactical_candidates').get(),p=JSON.parse(row.payload);p.checkpoint=complete(p.checkpoint,5);f.sql.prepare('UPDATE tactical_candidates SET payload=?').run(JSON.stringify(p))
 assert.equal((await processTacticalCandidates(f.db,'owner',20)).status,'applied')
 return (await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='friendly:0'&&p.mode==='battalion')!
}
function report(plan:any,id:string){return {id,tacticalObservations:{'friendly:0':{revision:1,complete:true,planId:plan.id,version:plan.version,mapId:'flat-v1',concern:'terminal_gun_loss',evidenceIds:['frame:42']}},tacticalExecution:{'friendly:0':{planId:plan.id,version:plan.version,side:'red',dropped:0,events:[{planId:plan.id,version:plan.version,commander:'friendly:0',status:'ordered',action:{type:'move'}}]}}}}
async function observations(f:ReturnType<typeof fixture>,plan:any){await observeTacticalReport(f.db,'owner','battle-a','battalion',report(plan,'battle-a'),30);await observeTacticalReport(f.db,'owner','battle-b','battalion',report(plan,'battle-b'),31)}
test('only complete authoritative terminal records create concerns; recovered, mixed and missing traces do not',()=>{
 const memory={planId:'p',version:2,side:'red',dropped:0,events:[{planId:'p',version:2,status:'ordered',action:{type:'move'}}]},record:any={reason:'destroyed',mapId:'flat-v1',durationSeconds:10},recording:any={authoritative:true,tacticalExecution:{'friendly:0':memory},frames:[{seconds:0,tick:0,artillery:[{side:'red',hp:9}]},{seconds:10,tick:100,artillery:[{side:'red',hp:0}]}]}
 assert.equal(battalionTacticalObservations(record,recording)['friendly:0'].concern,'terminal_gun_loss')
 for(const change of [{authoritative:false},{recoveredFromSeconds:8},{frames:[]},{tacticalExecution:{'friendly:0':{...memory,dropped:1}}},{tacticalExecution:{'friendly:0':{...memory,events:[{...memory.events[0],version:1}]}}}])assert.deepEqual(battalionTacticalObservations(record,{...recording,...change}),{})
 const brigade:any={winner:'blue',startSeconds:0,droppedFrames:0,droppedEvents:0,droppedCommands:0,mapIds:['flat-v1'],sectors:{red:[{gunLostAt:10,lastGunHp:0}]},tacticalExecution:{'friendly:0':{...memory,sector:0}}}
 assert.equal(brigadeTacticalObservations(brigade)['friendly:0'].mapId,'flat-v1');assert.deepEqual(brigadeTacticalObservations({...brigade,droppedEvents:1}),{})
})
test('distinct delivered reports queue one immutable recheck; duplicate, other-account and later reports cannot redraw it',async()=>{
 const f=fixture();try{const plan=await ready(f);await observeTacticalReport(f.db,'owner','battle-a','battalion',report(plan,'battle-a'),30);await observeTacticalReport(f.db,'owner','battle-a','battalion',report(plan,'battle-a'),31);assert.equal((f.sql.prepare('SELECT count(*) n FROM tactical_rechecks').get() as any).n,0)
 await observeTacticalReport(f.db,'other','battle-b','battalion',report(plan,'battle-b'),31);assert.equal((f.sql.prepare('SELECT count(*) n FROM tactical_observations').get() as any).n,1)
 await observeTacticalReport(f.db,'owner','battle-b','battalion',report(plan,'battle-b'),32);const before=(f.sql.prepare('SELECT payload FROM tactical_rechecks').get() as any).payload
 await observeTacticalReport(f.db,'owner','battle-c','battalion',report(plan,'battle-c'),33);assert.equal((f.sql.prepare('SELECT payload FROM tactical_rechecks').get() as any).payload,before);assert.equal((f.sql.prepare('SELECT count(*) n FROM tactical_observations').get() as any).n,3)
 assert.equal((await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='friendly:0'&&p.mode==='battalion')?.version,2)
 }finally{f.sql.close()}
})
test('recheck continues after restart with shared budget and at most one new scenario per step',async()=>{
 const f=fixture();try{const plan=await ready(f);await observations(f,plan);let options:any;await processTacticalObservations(f.db,'owner',40,{advance:(cp:any,o:any)=>{options=o;return {...cp,startedScenarios:cp.startedScenarios+1,active:{testOnly:true}}}})
 assert.equal(options.maxNewScenarios,1);assert.equal(options.maxTicks,1200);assert.equal((await readAcademyState(f.db,'owner')).computeBudget.used,2)
 await processTacticalObservations(f.db,'owner',50,{advance:(cp:any)=>cp});assert.equal((await readAcademyState(f.db,'owner')).computeBudget.used,2)
 const p=JSON.parse((f.sql.prepare('SELECT payload FROM tactical_rechecks').get() as any).payload);assert.equal(p.credits,1);assert.equal(p.checkpoint.startedScenarios,1)
 }finally{f.sql.close()}
})
test('confirmed paired regression restores baseline as a new assignment, retaining initial proof, observations and journal',async()=>{
 const f=fixture();try{const plan=await ready(f),original=(f.sql.prepare('SELECT payload FROM tactical_candidates').get() as any).payload;await observations(f,plan)
 const result=await processTacticalObservations(f.db,'owner',40,{advance:(cp:any)=>complete(cp,11)});assert.equal(result.status,'rolled_back')
 const current=(await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='friendly:0'&&p.mode==='battalion')!;assert.equal(current.version,3);assert.equal(current.verification,undefined);assert.equal(current.branches[0].percent,defaultTactic('friendly:0','battalion').branches[0].percent)
 assert.equal((f.sql.prepare('SELECT payload FROM tactical_candidates').get() as any).payload,original);assert.equal((f.sql.prepare('SELECT count(*) n FROM tactical_plans').get() as any).n,2);assert.equal((f.sql.prepare('SELECT count(*) n FROM tactical_observations').get() as any).n,2)
 const task=JSON.parse((f.sql.prepare('SELECT payload FROM development_tasks').get() as any).payload);assert.equal(task.status,'blocked');assert.equal(task.verificationResult.accepted,true);assert.equal(task.appliedVersionId,null)
 const dossier=(await readTacticalCandidates(f.db,'owner','friendly:0','battalion'))[0];assert.equal(dossier.status,'applied');assert.equal(dossier.recheckStatus,'rolled_back');assert.match(dossier.recheckReason,/Исходная схема восстановлена/)
 assert.equal((f.sql.prepare("SELECT count(*) n FROM institutional_events WHERE event_type='TACTIC_ROLLED_BACK'").get() as any).n,1);assert.equal((await processTacticalObservations(f.db,'owner',50)).reason,'empty')
 }finally{f.sql.close()}
})
test('lack of a new improvement retains the version and never rewrites its original acceptance',async()=>{
 const f=fixture();try{const plan=await ready(f);await observations(f,plan);assert.equal((await processTacticalObservations(f.db,'owner',40,{advance:(cp:any)=>complete(cp,10)})).status,'retained');assert.equal((await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='friendly:0'&&p.mode==='battalion')?.version,2);assert.equal((f.sql.prepare("SELECT count(*) n FROM institutional_events WHERE event_type='TACTIC_ROLLED_BACK'").get() as any).n,0)
 }finally{f.sql.close()}
})
test('profile edits at the atomic rollback boundary prevent automatic reassignment',async()=>{
 const f=fixture();try{const plan=await ready(f);await observations(f,plan);let injected=false;f.setBeforeRun(query=>{if(!injected&&query.startsWith('INSERT INTO tactical_plans')){injected=true;f.sql.prepare('INSERT INTO enemy_profiles(uid,payload,version,updated_at) VALUES(?,?,1,1)').run('owner','{}')}})
 assert.equal((await processTacticalObservations(f.db,'owner',40,{advance:(cp:any)=>complete(cp,11)})).reason,'state_conflict');assert.equal((await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='friendly:0'&&p.mode==='battalion')?.version,2);assert.equal((f.sql.prepare("SELECT count(*) n FROM institutional_events WHERE event_type='TACTIC_ROLLED_BACK'").get() as any).n,0)
 }finally{f.sql.close()}
})
test('player pause preserves pending recheck without starting a simulation',async()=>{
 const f=fixture();try{const plan=await ready(f);await observations(f,plan);const state=await readAcademyState(f.db,'owner');state.background=false;await archiveAcademyState(f.db,'owner',state,35)
 assert.equal((await processTacticalObservations(f.db,'owner',40,{advance:()=>{throw new Error('must not run')}})).reason,'paused');assert.equal((f.sql.prepare('SELECT status FROM tactical_rechecks').get() as any).status,'queued')
 }finally{f.sql.close()}
})
test('an explicit concurrent plan edit wins over a completed automatic rollback',async()=>{
 const f=fixture();try{const plan=await ready(f);await observations(f,plan);let injected=false
 f.setBeforeRun(query=>{if(!injected&&query.startsWith('INSERT INTO tactical_plans')){injected=true;const manual={...plan,id:'explicit-player-plan',version:3,source:'player',name:'Explicit player order'};delete manual.verification;f.sql.prepare('INSERT INTO tactical_plans(uid,mode,commander,map_id,version,payload) VALUES(?,?,?,?,?,?)').run('owner',manual.mode,manual.commander,manual.mapId,3,JSON.stringify(manual))}})
 assert.equal((await processTacticalObservations(f.db,'owner',40,{advance:(cp:any)=>complete(cp,11)})).reason,'state_conflict')
 assert.equal((await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='friendly:0'&&p.mode==='battalion')?.id,'explicit-player-plan');assert.equal((f.sql.prepare("SELECT count(*) n FROM institutional_events WHERE event_type='TACTIC_ROLLED_BACK'").get() as any).n,0)
 }finally{f.sql.close()}
})
test('a changed baseline outside the frozen checkpoint cannot be restored as verified evidence',async()=>{
 const f=fixture();try{const plan=await ready(f);await observations(f,plan);const saved:any=f.sql.prepare('SELECT payload FROM tactical_rechecks').get(),p=JSON.parse(saved.payload);p.base.branches[0].percent=99;f.sql.prepare('UPDATE tactical_rechecks SET payload=?').run(JSON.stringify(p))
 assert.equal((await processTacticalObservations(f.db,'owner',40,{advance:()=>{throw new Error('must not run')}})).status,'blocked');assert.equal((await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='friendly:0'&&p.mode==='battalion')?.version,2)
 }finally{f.sql.close()}
})
