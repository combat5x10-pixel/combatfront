import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {evaluateServiceAccountability} from '../shared/service-accountability.mjs'
import {reconcileServiceAccountability,acknowledgeServiceCorrectiveTask} from '../server/service-investigations.mjs'

const rulesVersion='current-rules'
function fixture(){
 const task:any={id:'task',kind:'rear',status:'queued',lessonIds:['lesson'],difficulty:'basic',trainingDifficulty:'exam',commanderTarget:{faction:'friendly',officer:2},obligation:{mode:'brigade'}}
 const version:any={version:3,at:100,applicable:true,baseline:'aggression:50|caution:50',patch:{caution:60},rulesVersion,verification:{accepted:true,rulesVersion},lessonIds:['lesson']}
 const academy:any={commanders:{'friendly:2':{versions:{exam:[version]}}},jobs:[{id:'job',commander:'friendly:2',difficulty:'exam',lessonId:'lesson',state:'done',at:90,finishedAt:100,checkpoint:{rulesVersion,result:{accepted:true,rulesVersion}}}],lessons:[{id:'lesson',kind:'rear',source:{commander:'friendly:2'},serviceTask:{caseId:'case',taskId:'task'}}],careerEvents:[]}
 const event=(n:number,recurrence=false):any=>({id:`event-${n}`,reportId:`battle-${n}`,at:100+n,commander:'friendly:2',kind:'battle',mode:'brigade',difficulty:'exam',outcome:'defeat',behaviorProvenance:{revision:1,commander:'friendly:2',version:3,at:100,rulesVersion,difficulty:'exam',trainedDifficulty:'exam',baselineFingerprint:version.baseline,policyFingerprint:'aggression:50|caution:60',lessonIds:['lesson'],projected:false},skillChecks:[{kind:'rear',eligible:true,recurrence,evidenceIds:[`decision-${n}`],reason:'Под огнём записан нужный ответ контроллера.'}]})
 const evaluate=()=>evaluateServiceAccountability(task,'case',academy,{rulesVersion,now:1000})
 return {task,academy,version,event,evaluate}
}

test('accepted personal Academy receipt enters monitoring and two eligible later battles fulfill the condition',()=>{
 const f=fixture();let result=f.evaluate()
 assert.equal(result.status,'monitoring');assert.equal(result.academyReport.issuer,'academy');assert.equal(result.academyReport.commander,'friendly:2');assert.deepEqual(result.academyReport.jobIds,['job'])
 f.academy.careerEvents=[f.event(1)];result=f.evaluate();assert.equal(result.status,'monitoring');assert.equal(result.monitoring.observations.length,1)
 f.academy.careerEvents.push(f.event(2));result=f.evaluate();assert.equal(result.status,'verified')
 assert.ok(f.academy.careerEvents.every((e:any)=>e.outcome==='defeat'),'a brigade loss is not personal recurrence when correct action is recorded')
 Object.assign(f.task,result);f.academy.careerEvents.push(f.event(3,true));result=f.evaluate()
 assert.equal(result.status,'rejected');assert.equal(result.monitoring.state,'recurrence');assert.equal(result.revalidationKey,'recurrence:event-3')
})

test('old success, incompatible baseline, revoked policy, missing lesson and another Academy report never discharge responsibility',()=>{
 const alterations=[
  (f:any)=>{f.version.rulesVersion='old'},(f:any)=>{f.version.applicable=false},(f:any)=>{delete f.version.applicable},
  (f:any)=>{f.version.revokedAt=200},(f:any)=>{f.version.lessonIds=[]},(f:any)=>{f.academy.jobs[0].checkpoint.result.rulesVersion='old'},
  (f:any)=>{f.academy.lessons[0].serviceTask.caseId='another-case'},(f:any)=>{f.academy.lessons[0].source.commander='friendly:3'},
  (f:any)=>{f.academy.lessons[0].kind='recon'},(f:any)=>{f.academy.jobs[0].state='pending'},
 ]
 for(const change of alterations){const f=fixture();f.task.status='verified';f.academy.careerEvents=[f.event(1),f.event(2)];change(f);assert.equal(f.evaluate().status,'queued')}
 const f=fixture();f.academy.jobs[0].checkpoint.result.accepted=false;assert.equal(f.evaluate().status,'rejected')
})

test('no opportunity, old policy, another commander or standalone match cannot substitute for following the duty under brigade orders',()=>{
 const variants=[
  (e:any)=>e.at=99,(e:any)=>e.commander='friendly:3',(e:any)=>e.mode='battalion',(e:any)=>e.kind='tournament',
  (e:any)=>e.skillChecks=[],(e:any)=>e.skillChecks[0].evidenceIds=[],(e:any)=>e.skillChecks[0].eligible=false,
  (e:any)=>e.outcome='unknown',(e:any)=>e.behaviorProvenance.version=2,(e:any)=>e.behaviorProvenance.mixed=true,
  (e:any)=>e.behaviorProvenance.projected=true,(e:any)=>e.behaviorProvenance.policyFingerprint='different',
  (e:any)=>e.behaviorProvenance.baselineFingerprint='different',(e:any)=>e.behaviorProvenance.lessonIds=[],
 ]
 for(const change of variants){const f=fixture();const e=f.event(2);change(e);f.academy.careerEvents=[f.event(1),e];const result=f.evaluate();assert.equal(result.status,'monitoring');assert.equal(result.monitoring.observations.length,1)}
 const f=fixture();f.academy.careerEvents=[f.event(1),f.event(1)];assert.equal(f.evaluate().status,'monitoring','duplicates never count twice')
 f.academy.careerEvents=[f.event(1),{...f.event(1),id:'other-archive-event'}];assert.equal(f.evaluate().status,'monitoring','two archive event ids for the same battle remain one observation')
})

test('new training generation replaces only current proof while retaining prior lesson and battle history',()=>{
 const f=fixture();Object.assign(f.task,f.evaluate());f.academy.careerEvents=[f.event(1,true)];Object.assign(f.task,f.evaluate());assert.equal(f.task.status,'rejected')
 f.task.activeLessonIds=['new-lesson'];f.task.lessonIds.push('new-lesson');f.academy.lessons.push({...f.academy.lessons[0],id:'new-lesson'});f.academy.jobs.push({...f.academy.jobs[0],id:'new-job',lessonId:'new-lesson',at:200});f.version.at=210;f.version.version=4;f.version.lessonIds=['new-lesson'];
 const result=f.evaluate();assert.equal(result.status,'monitoring');assert.deepEqual(result.academyReport.lessonIds,['new-lesson']);assert.equal(result.monitoring.observations.length,0)
})

test('persisted reconciliation reopens stale verified task, preserves original verdict and is idempotent and owner scoped',async t=>{
 const f=fixture(),sqlite=new DatabaseSync(':memory:');t.after(()=>sqlite.close())
 sqlite.exec('CREATE TABLE service_investigations(uid TEXT,id TEXT,battle_id TEXT,mode TEXT,payload TEXT,version INTEGER,updated_at INTEGER,PRIMARY KEY(uid,id));CREATE TABLE academy_accounts(uid TEXT,payload TEXT,version INTEGER NOT NULL DEFAULT 1)')
 f.task.status='verified';const original={id:'case',status:'closed_training_required',resolution:{at:1,reason:'Original findings'},correctiveTasks:[f.task]}
 sqlite.prepare('INSERT INTO service_investigations VALUES(?,?,?,?,?,?,?)').run('owner','case','battle','brigade',JSON.stringify(original),1,1)
 sqlite.prepare('INSERT INTO academy_accounts(uid,payload) VALUES(?,?)').run('owner',JSON.stringify(f.academy))
 const db={prepare(sql:string){let args:any[]=[];return {bind(...values:any[]){args=values;return this},async first(){return sqlite.prepare(sql).get(...args)??null},async all(){return {results:sqlite.prepare(sql).all(...args)}},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}}}}
 const read=()=>sqlite.prepare('SELECT payload,version FROM service_investigations WHERE uid=?').get('owner')!
 f.version.applicable=false
 assert.equal((await reconcileServiceAccountability(db,'other',{academy:f.academy,rulesVersion,now:200})).checked,0)
 assert.equal((await reconcileServiceAccountability(db,'owner',{academy:f.academy,rulesVersion,now:200})).changed,1)
 const first=read(),saved=JSON.parse(String(first.payload));assert.equal(saved.correctiveTasks[0].status,'queued');assert.deepEqual(saved.resolution,original.resolution);assert.equal(saved.correctiveTasks[0].accountabilityHistory[0].status,'verified')
 assert.equal((await reconcileServiceAccountability(db,'owner',{academy:f.academy,rulesVersion,now:201})).changed,0);assert.deepEqual(read(),first)
 assert.equal(await acknowledgeServiceCorrectiveTask(db,'owner','case','task',{lessonIds:['lesson'],status:'verified',reason:'caller says complete',now:202}),true)
 assert.equal(JSON.parse(String(read().payload)).correctiveTasks[0].status,'queued')
})
