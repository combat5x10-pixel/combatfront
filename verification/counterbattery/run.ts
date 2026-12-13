import assert from 'node:assert/strict'
import {readFileSync,readdirSync,writeFileSync,mkdtempSync,mkdirSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {emptyAcademy,tuningFingerprint} from '../../src/game/academy/domain'
import {archiveAcademyState,readAcademyState} from '../../server/academy-history.mjs'
import {currentTuning,hydrateCandidatePayload,processTacticalCandidates,readTacticalCandidateEvidence,submitTacticalCandidate} from '../../server/tactical-candidates'
import {readTacticalPlans,tacticalTables,enqueueTacticalReview,processTacticalReviews,inspectTacticalEvidence} from '../../server/tactics'
import {readDevelopmentTasks} from '../../server/development-registry'
import {tacticTuning} from '../../src/game/tactics/domain'
import {startTournamentBout,advanceTournamentBout} from '../../src/game/academy/benchmarks'
import {enemyDefaults} from '../../src/core/enemy-ai'

async function run(){
 const frozen=JSON.parse(readFileSync('verification/counterbattery/frozen.json','utf8')),uid='isolated-experiment'
 const target=process.argv[2]??'verification/counterbattery/result.json'
 const resume=process.argv[3],dir=resume??mkdtempSync(join(tmpdir(),'combat-counterbattery-')),sqlite=new DatabaseSync(join(dir,'queue.sqlite'))
 if(!resume)for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+file,'utf8'))
 const prepare=(sql:string,bindings:any[]=[]):any=>({
  bind:(...values:any[])=>prepare(sql,values),first:async()=>sqlite.prepare(sql).get(...bindings)??null,
  all:async()=>({results:sqlite.prepare(sql).all(...bindings)}),run:async()=>({meta:{changes:Number(sqlite.prepare(sql).run(...bindings).changes)}})
 })
 const db={prepare,async batch(statements:any[]){sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sqlite.exec('COMMIT');return results}catch(err){sqlite.exec('ROLLBACK');throw err}}}
 const env={REPLAYS:{put:async(key:string,data:string)=>{const path=join(dir,key);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,data)},get:async(key:string)=>{const path=join(dir,key);if(!existsSync(path))return null;return{text:async()=>readFileSync(path,'utf8'),json:async()=>JSON.parse(readFileSync(path,'utf8'))}}}}
 const state=emptyAcademy();state.background=true
 if(!resume)await archiveAcademyState(db,uid,state,1000);await tacticalTables(db)
 if(!resume)sqlite.prepare('INSERT INTO brigade_briefings(uid,payload,version,updated_at) VALUES(?,?,1,?)').run(uid,JSON.stringify({group:frozen.tuning,personal:{}}),1000)
 const tuning=await currentTuning(db,uid,'friendly:7');assert.equal(tuningFingerprint(tuning),frozen.baselineFingerprint)
 const id='counter-fire-origin-v1',general=(await readTacticalPlans(db,uid)).find(p=>p.commander==='friendly:7'&&p.mapId==='any'&&p.mode==='battalion')!
 // Normal submit creates the checkpoint and obtains its baseline from this account.
 if(!resume)await submitTacticalCandidate(db,uid,{requestId:id,commander:'friendly:7',mode:'battalion',expected:1,inheritedBase:{id:general.id,version:general.version},plan:frozen.candidate,reportId:'tournament:exam:1592478308:20:84'},1000)
 const stored=sqlite.prepare('SELECT payload,status,revision FROM tactical_candidates WHERE uid=? AND id=?').get(uid,id) as any
 const initial=await hydrateCandidatePayload(stored.payload,uid,id,env)
 assert.deepEqual(initial.checkpoint.fixtures,frozen.fixtures)
 const started=Date.now();let status=stored.status,calls=stored.revision-1
 while(!['rejected','blocked','applied'].includes(status)&&Date.now()-started<480000&&calls<1200){
  calls++
  const next=await processTacticalCandidates(db,uid,1000+calls*121000,{env})
  assert.ok(next.advanced,JSON.stringify(next))
  status=next.status!
  if(calls%20===0)console.log(JSON.stringify({calls,status,elapsedSeconds:resume?undefined:(Date.now()-started)/1000}))
 }
 const saved=await hydrateCandidatePayload((sqlite.prepare('SELECT payload FROM tactical_candidates WHERE uid=? AND id=?').get(uid,id) as any).payload,uid,id,env)
 if(status!=='applied')throw Error(JSON.stringify({calls,status,reason:saved.reason,result:saved.checkpoint?.result}))
 const plans=await readTacticalPlans(db,uid),assigned=plans.find(p=>p.commander==='friendly:7'&&p.mode==='battalion'&&p.mapId==='flat-v1')!
 assert.equal(assigned.verification?.candidateId,id)
 const evidence=await readTacticalCandidateEvidence(db,uid,'friendly:7','battalion',id,4,env)
 const sample=evidence.afterExecution.events.find((e:any)=>e.counterBattery)
 const fixture={index:0,pair:0,leg:0 as const,seed:14307191,mapId:'flat-v1' as const,blue:'friendly:7' as const,red:'enemy:0' as const}
 assert.ok(!frozen.fixtures.some((f:any)=>f.seed===fixture.seed))
 const follow=(planList:typeof plans)=>{
  const policy=tacticTuning(tuning,planList,'friendly:7','battalion')
  let checkpoint=startTournamentBout(fixture,{'friendly:7':policy,'enemy:0':enemyDefaults('exam')},'exam')
  while(checkpoint.ticks<1200*4){const step=advanceTournamentBout(checkpoint,1200,1500);checkpoint=step.checkpoint;if(step.result||checkpoint.bots.blue.tactics?.events.some((e:any)=>e.counterBattery))break}
  return {checkpoint,planId:checkpoint.bots.blue.tactics?.planId,steps:checkpoint.ticks,events:checkpoint.bots.blue.tactics?.events??[],orders:checkpoint.visual?.orders.filter(o=>o.side==='blue')??[]}
 }
 const control=follow(plans.filter(p=>p.id!==assigned.id)),observed=follow(plans)
 const shot=observed.events.find((e:any)=>e.counterBattery)
 assert.ok(shot,'separate control game must execute the assigned branch')
 const beforeOrder=control.orders.find(o=>Math.abs(o.seconds-shot.seconds)<.02)??null
 assert.ok(!beforeOrder||beforeOrder.type!=='artillery'||beforeOrder.to[0]!==shot.target?.x||beforeOrder.to[1]!==shot.target?.y)
 assert.ok(observed.orders.some(o=>Math.abs(o.seconds-shot.seconds)<.02&&o.type==='artillery'&&o.to[0]===shot.target?.x&&o.to[1]===shot.target?.y))
 // Finish this independent control battle and hand its actual saved trace to
 // the same review/receipt path used by completed championship matches. This
 // isolated SQLite account never writes a synthetic observation into production.
 let controlCheckpoint=observed.checkpoint,completed:ReturnType<typeof advanceTournamentBout>['result']
 for(let i=0;i<100&&!completed;i++){const next=advanceTournamentBout(controlCheckpoint,1200,1500);controlCheckpoint=next.checkpoint;completed=next.result}
 assert.ok(completed,'the independent control game must reach a normal terminal condition')
 const matchId='control:'+id+':'+fixture.seed,replayRef='isolated-control-replay:'+fixture.seed
 const trace=structuredClone(controlCheckpoint.bots.blue.tactics)
 assert.ok(trace?.events.some(e=>e.counterBattery),'saved completed trace retains the actual changed order')
 const evidenceSource={source:'championship',title:'Изолированный контроль назначенной тактики',mapId:fixture.mapId,result:{...completed,completedAt:20000000},traces:{'friendly:7':trace},visual:{...completed.visual,ref:replayRef,chunks:0}}
 await enqueueTacticalReview(db,uid,matchId,'battalion',evidenceSource)
 await processTacticalReviews(db,uid,env)
 const detail=await readDevelopmentTasks(db,uid,new Request('https://control.test/api/brigade/development?taskId='+encodeURIComponent('tactic-candidate:'+id)))
 const receipt=detail.tasks[0].observation
 assert.equal(receipt?.matchId,matchId);assert.equal(receipt?.versionId,assigned.id)
 assert.equal(receipt?.tactic.version,assigned.version);assert.equal(receipt?.reportSource,'championship')
 assert.equal(detail.tasks[0].status,'applied','execution is not by itself proof of improvement in this later match')
 const inspected=await inspectTacticalEvidence(db,env,uid,{battleId:matchId,kind:'report',path:'tacticalExecution.friendly:7.events'})
 assert.ok(Array.isArray(inspected.value),'the persisted order list is available to the report inspector')
 const events=(sqlite.prepare('SELECT event_type FROM institutional_events WHERE uid=? AND task_id=? ORDER BY seq').all(uid,'tactic-candidate:'+id) as any[]).map(r=>r.event_type)
 const result={source:'isolated standard server queue, frozen Vector profile',candidate:id,baselineFingerprint:frozen.baselineFingerprint,fixtureHash:createHash('sha256').update(JSON.stringify(initial.checkpoint.fixtures)).digest('hex'),calls,status,accepted:assigned.verification,engine:saved.checkpoint.result.engineRules,
  pairs:saved.checkpoint.rows.map((r:any)=>({i:r.index,side:r.side,holdout:r.holdout,seed:r.seed,win:[r.before.won,r.after.won],losses:[r.before.losses,r.after.losses],seconds:[r.beforeSeconds,r.afterSeconds],termination:[r.beforeEnd,r.afterEnd],evidenceSha256:r.evidenceRef.sha256})),
  checks:saved.checkpoint.result.checks,improvedHoldout:saved.checkpoint.result.improvedPairs,sample,recordedEvents:[...new Set(events)],sharedCredits:(await readAcademyState(db,uid)).computeBudget,followup:{seed:fixture.seed,oldPlan:control.planId,assignedPlan:observed.planId,oldOrder:beforeOrder,newOrder:shot,terminal:{seconds:completed.seconds,endReason:completed.endReason},receipt},elapsedSeconds:resume?undefined:(Date.now()-started)/1000}
 writeFileSync(target,JSON.stringify(result,null,2)+'\n')
 console.log(JSON.stringify({calls,status,pairs:result.pairs.length,improved:result.improvedHoldout,followup:result.followup,elapsed:result.elapsedSeconds}))
 sqlite.close()
}
run().catch(error=>{console.error(error);process.exitCode=1})
