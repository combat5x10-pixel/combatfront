import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {ACADEMY_RULES} from '../src/game/academy/domain'
import {defaultTactic} from '../src/game/tactics/domain'
import {observeDevelopmentReport,readDevelopmentTasks,type DevelopmentTask} from '../server/development-registry'
import {backfillTacticalExecutionReceipts,enqueueTacticalReview,inspectTacticalEvidence,processTacticalReviews,tacticalTables} from '../server/tactics'

function fixture(){
 const sql=new DatabaseSync(':memory:')
 for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+f,'utf8'))
 const statement=(query:string,args:any[]=[]):any=>({bind(...values:any[]){return statement(query,values)},async first(){return sql.prepare(query).get(...args)??null},async all(){return{results:sql.prepare(query).all(...args)}},async run(){return{meta:{changes:Number(sql.prepare(query).run(...args).changes)}}}})
 const db:any={prepare:statement,async batch(statements:any[]){sql.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}}
 return {sql,db}
}

// This fixture represents an existing assignment. It does not manufacture or
// test an acceptance verdict; these tests exercise persistence of battle proof.
function assignedTask():DevelopmentTask{
 return {taskId:'tactic-candidate:verified-plan',sourceInstitution:'academy',sourceMatchId:'source-battle',sourceReplayRef:'source-replay',sourceMode:'battalion',commanderId:'friendly:7',problemType:'tactical-plan',evidenceRefs:['source-order'],proposedChange:{planId:'candidate:verified-plan',version:2},status:'applied',assignedInstitution:'academy',createdAt:1,updatedAt:2,blockReason:null,candidateVersionId:'verified-plan',verificationResult:{defenseRules:2,accepted:true,pairs:8,reason:'Existing fixture verification',rulesVersion:ACADEMY_RULES},appliedVersionId:'candidate:verified-plan',objective:'Проверенная схема',requiredAction:'',successCriterion:'',attempts:1,revision:1,sourceLessonId:'',baselineVersionId:'base-plan',engineVersion:ACADEMY_RULES}
}
function execution(task=assignedTask()){
 const event={seconds:12.5,planId:task.appliedVersionId,version:2,commander:task.commanderId,branch:'counterbattery',condition:'observed_shell',status:'ordered',reason:'Saved engine command',action:{type:'artillery',payload:{x:4,y:0}}}
 return {side:'blue',planId:task.appliedVersionId,version:2,dropped:0,events:[event]}
}
function saveTask(f:ReturnType<typeof fixture>,task=assignedTask()){
 f.sql.prepare('INSERT INTO development_tasks(uid,id,revision,status,commander,source_institution,updated_at,payload) VALUES(?,?,?,?,?,?,?,?)').run('owner',task.taskId,task.revision,task.status,task.commanderId,task.sourceInstitution,task.updatedAt,JSON.stringify(task))
}
const request=()=>new Request('https://game.test/api/brigade/development?taskId='+encodeURIComponent(assignedTask().taskId))

test('championship review rejoins persisted execution and records the exact battle command without claiming improvement',async()=>{
 const f=fixture()
 try{
  const task=assignedTask(),trace=execution(task),plan={...defaultTactic('friendly:7','battalion','flat-v1'),id:task.appliedVersionId!,version:2}
  saveTask(f,task);await tacticalTables(f.db)
  f.sql.prepare('INSERT INTO tactical_plans VALUES(?,?,?,?,?,?)').run('owner',plan.mode,plan.commander,plan.mapId,plan.version,JSON.stringify(plan))
  const evidence={source:'championship',title:'Saved championship match',mapId:'flat-v1',result:{completedAt:40,seconds:30,rulesVersion:ACADEMY_RULES,endReason:'captured',fixture:{index:4,mapId:'flat-v1',blue:task.commanderId,red:'enemy:0'}},traces:{[task.commanderId]:trace},visual:{ref:'saved-battle-replay',chunks:0,frames:[{seconds:0},{seconds:30}],orders:[]}}
  await enqueueTacticalReview(f.db,'owner','actual-championship-match','battalion',evidence)
  assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].observation,undefined,'assignment alone does not prove execution')
  const inspected=await inspectTacticalEvidence(f.db,{},'owner',{battleId:'actual-championship-match',kind:'report',path:'tacticalExecution.friendly:7.events'})
  assert.deepEqual(inspected.value,trace.events)
  await assert.rejects(inspectTacticalEvidence(f.db,{},'other',{battleId:'actual-championship-match',kind:'report',path:'tacticalExecution.friendly:7.events'}),{status:404})
  await processTacticalReviews(f.db,'owner')
  const detail=await readDevelopmentTasks(f.db,'owner',request()),saved=detail.tasks[0]
  assert.equal(saved.status,'applied')
  assert.deepEqual(saved.observation,{matchId:'actual-championship-match',replayRef:'saved-battle-replay',reportSource:'championship',eventId:'candidate:verified-plan:counterbattery:12.5',at:saved.observation.at,versionId:task.appliedVersionId,tactic:{version:2,branch:'counterbattery',seconds:12.5,action:trace.events[0].action}})
  assert.equal(detail.events.find((e:any)=>e.eventId===saved.observation.eventId)?.correctionObserved,false)
  assert.equal(detail.events.some((e:any)=>e.eventType==='CORRECTION_OBSERVED'),false)
  await processTacticalReviews(f.db,'owner')
  assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].revision,saved.revision)
  const stored=JSON.parse((f.sql.prepare('SELECT payload FROM tactical_reviews WHERE id=?').get('actual-championship-match') as any).payload).evidence
  assert.deepEqual(stored,evidence,'saved result and trace remain unchanged')
 }finally{f.sql.close()}
})

test('stale, mismatched and unexecuted tactical traces cannot become execution receipts',async()=>{
 const changes:Array<[string,(report:any)=>void,string?]>=[
  ['trace revision',r=>r.tacticalExecution['friendly:7'].version=1],
  ['event revision',r=>r.tacticalExecution['friendly:7'].events[0].version=1],
  ['wrong commander',r=>r.tacticalExecution['friendly:7'].events[0].commander='friendly:6'],
  ['wrong plan',r=>r.tacticalExecution['friendly:7'].planId='older-plan'],
  ['branch attempted',r=>r.tacticalExecution['friendly:7'].events[0].status='applied'],
  ['no command',r=>delete r.tacticalExecution['friendly:7'].events[0].action],
  ['wrong rules',r=>r.rulesVersion='old-rules'],
  ['wrong mode',()=>{},'brigade'],
 ]
 for(const [label,change,mode] of changes){const f=fixture();try{
  saveTask(f);const report={rulesVersion:ACADEMY_RULES,tacticalExecution:{'friendly:7':execution()}}
  change(report)
  await observeDevelopmentReport(f.db,'owner',report,'battle','replay',40,(mode??'battalion') as any)
  assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].observation,undefined,label)
  assert.equal((f.sql.prepare('SELECT COUNT(*) AS n FROM institutional_events').get() as any).n,0,label)
 }finally{f.sql.close()}}
})

test('a retained exact command in a truncated journal proves only that command and remains idempotent',async()=>{
 const f=fixture()
 try{
  saveTask(f);const trace=execution();trace.dropped=10
  const report={rulesVersion:ACADEMY_RULES,tacticalExecution:{'friendly:7':trace}}
  await observeDevelopmentReport(f.db,'other',report,'battle','replay',40,'battalion')
  assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].observation,undefined)
  await observeDevelopmentReport(f.db,'owner',report,'battle','replay',40,'battalion')
  const saved=(await readDevelopmentTasks(f.db,'owner',request())).tasks[0]
  assert.equal(saved.observation.tactic.seconds,12.5)
  await observeDevelopmentReport(f.db,'owner',report,'battle','replay',50,'battalion')
  assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].revision,saved.revision)
 }finally{f.sql.close()}
})

async function doneReview(f:ReturnType<typeof fixture>,id:string,traces:any={'friendly:7':execution()}){
 const evidence={source:'championship',result:{completedAt:40,rulesVersion:ACADEMY_RULES},...(traces?{traces}:{}),visual:{ref:'historical-replay',chunks:0,frames:[],orders:[]}}
 await enqueueTacticalReview(f.db,'owner',id,'battalion',evidence)
 f.sql.prepare("UPDATE tactical_reviews SET status='done',at=50 WHERE uid='owner' AND id=?").run(id)
 return evidence
}

test('bounded historic receipt repair preserves completed status and source evidence and upgrades a legacy same-match receipt once',async()=>{
 const f=fixture()
 try{
  const task=assignedTask();task.observation={matchId:'historic-match',replayRef:'historical-replay',eventId:'legacy-unchecked',at:50,versionId:task.appliedVersionId!}
  saveTask(f,task);const evidence=await doneReview(f,'historic-match')
  assert.deepEqual(await backfillTacticalExecutionReceipts(f.db,'owner',100),{checked:1,waiting:0})
  const saved=(await readDevelopmentTasks(f.db,'owner',request())).tasks[0]
  assert.equal(saved.observation.tactic.version,2);assert.equal(saved.observation.tactic.branch,'counterbattery')
  const review=f.sql.prepare("SELECT at,status,payload FROM tactical_reviews WHERE id='historic-match'").get() as any,work=JSON.parse(review.payload)
  assert.equal(review.at,50);assert.equal(review.status,'done');assert.deepEqual(work.evidence,evidence)
  assert.deepEqual(work.executionReceipt,{revision:1,state:'checked',firstCheckedAt:100,checkedAt:100})
  assert.deepEqual(await backfillTacticalExecutionReceipts(f.db,'owner',200),{checked:0,waiting:0})
  assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].revision,saved.revision)
 }finally{f.sql.close()}
})

test('missing historic execution waits, does not block other reviews, and resumes from restored saved evidence',async()=>{
 const f=fixture()
 try{
  saveTask(f);await doneReview(f,'missing-trace',null)
  assert.deepEqual(await backfillTacticalExecutionReceipts(f.db,'owner',100),{checked:1,waiting:1})
  let row=f.sql.prepare("SELECT payload FROM tactical_reviews WHERE id='missing-trace'").get() as any,work=JSON.parse(row.payload)
  assert.equal(work.executionReceipt.firstCheckedAt,100);assert.equal(work.executionReceipt.retryAt,60100)
  assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].observation,undefined)
  assert.deepEqual(await backfillTacticalExecutionReceipts(f.db,'owner',200),{checked:0,waiting:0})
  await doneReview(f,'unrelated-trace',{'enemy:0':execution()})
  assert.deepEqual(await backfillTacticalExecutionReceipts(f.db,'owner',300),{checked:1,waiting:0})
  work.evidence.traces={'friendly:7':execution()}
  f.sql.prepare("UPDATE tactical_reviews SET payload=? WHERE id='missing-trace'").run(JSON.stringify(work))
  assert.deepEqual(await backfillTacticalExecutionReceipts(f.db,'owner',60100),{checked:1,waiting:0})
  row=f.sql.prepare("SELECT payload FROM tactical_reviews WHERE id='missing-trace'").get() as any
  assert.equal(JSON.parse(row.payload).executionReceipt.firstCheckedAt,100)
  assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].observation.matchId,'missing-trace')
 }finally{f.sql.close()}
})

test('historic repair honors its deadline and two-review cap and ignores reports with no eligible assignment',async()=>{
 const f=fixture()
 try{
  await doneReview(f,'missing-without-task',null)
  assert.deepEqual(await backfillTacticalExecutionReceipts(f.db,'owner',100),{checked:0,waiting:0})
  saveTask(f)
  await doneReview(f,'missing-second',null);await doneReview(f,'missing-third',null)
  assert.deepEqual(await backfillTacticalExecutionReceipts(f.db,'owner',100,Date.now()-1),{checked:0,waiting:0})
  assert.deepEqual(await backfillTacticalExecutionReceipts(f.db,'owner',100),{checked:2,waiting:2})
  assert.equal((f.sql.prepare("SELECT COUNT(*) AS n FROM tactical_reviews WHERE json_extract(payload,'$.executionReceipt.firstCheckedAt')=100").get() as any).n,2)
  // An assignment event is the immutable lower bound, even if a restored task
  // carries an earlier mutable timestamp. Earlier battles cannot prove it.
  f.sql.prepare("INSERT INTO institutional_events(uid,id,task_id,event_type,at,payload) VALUES('owner','assignment',?,'TACTIC_APPLIED',1000,'{}')").run(assignedTask().taskId)
  assert.deepEqual(await backfillTacticalExecutionReceipts(f.db,'owner',100000),{checked:0,waiting:0})
 }finally{f.sql.close()}
})


test('execution receipts retain the exact report collection and brigade sector for replay navigation',async()=>{
 const f=fixture()
 try{
  const task=assignedTask();task.sourceMode='brigade';saveTask(f,task)
  const trace={...execution(task),sector:4}
  const report={rulesVersion:ACADEMY_RULES,tacticalExecution:{[task.commanderId]:trace}}
  await observeDevelopmentReport(f.db,'owner',report,'brigade-battle','brigade-replay',40,'brigade','reports')
  const detail=await readDevelopmentTasks(f.db,'owner',request()),saved=detail.tasks[0]
  assert.equal(saved.observation.reportSource,'reports');assert.equal(saved.observation.sector,4)
  assert.equal(saved.observation.tactic.seconds,12.5)
  assert.equal(detail.events[0].reportSource,'reports');assert.equal(detail.events[0].sector,4)
  trace.sector=99
  await observeDevelopmentReport(f.db,'owner',report,'another-battle','another-replay',50,'brigade','reports')
  assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].observation.sector,undefined,'invalid sector never becomes a navigable location')
 }finally{f.sql.close()}
})
