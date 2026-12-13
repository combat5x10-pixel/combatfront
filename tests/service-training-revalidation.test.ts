import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {acknowledgeServiceCorrectiveTask} from '../server/service-investigations.mjs'

function fixture(){
 const sqlite=new DatabaseSync(':memory:')
 sqlite.exec('CREATE TABLE service_investigations(uid TEXT,id TEXT,payload TEXT,version INTEGER,updated_at INTEGER);CREATE TABLE academy_accounts(uid TEXT,payload TEXT,version INTEGER NOT NULL DEFAULT 1)')
 const original={id:'case',status:'closed_training_required',resolution:{at:1,reason:'Original findings'},correctiveTasks:[{id:'task',status:'rejected',lessonIds:['lesson'],difficulty:'exam',commanderTarget:{faction:'friendly',officer:2},resultReason:'Old control did not prove improvement'}]}
 const academy={jobs:[{id:'new-job',commander:'friendly:2',difficulty:'exam',lessonId:'lesson',state:'pending'}],lessons:[{id:'lesson',source:{commander:'friendly:2'},serviceTask:{caseId:'case',taskId:'task'}}]}
 sqlite.prepare('INSERT INTO service_investigations VALUES(?,?,?,?,?)').run('owner','case',JSON.stringify(original),1,1)
 sqlite.prepare('INSERT INTO academy_accounts(uid,payload) VALUES(?,?)').run('owner',JSON.stringify(academy))
 const db={prepare(sql:string){
  const statement=sqlite.prepare(sql);let args:any[]=[]
  return {bind(...values:any[]){args=values;return this},async first(){return statement.get(...args)??null},async run(){return {meta:{changes:Number(statement.run(...args).changes)}}}}
 }}
 const read=()=>JSON.parse(String(sqlite.prepare('SELECT payload FROM service_investigations WHERE uid=?').get('owner')!.payload))
 const updateAcademy=(update:(a:any)=>void)=>{update(academy);sqlite.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(academy),'owner')}
 return {sqlite,db,original,read,updateAcademy}
}
const metadata={rulesVersion:'rules:current:academy:4',jobIds:['new-job']}
test('VSP revalidation requires a persisted owner-scoped new Academy job and preserves the previous result',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 assert.equal(await acknowledgeServiceCorrectiveTask(f.db,'owner','case','task',{lessonIds:['lesson'],status:'queued',now:2}),false)
 assert.equal(await acknowledgeServiceCorrectiveTask(f.db,'other','case','task',{lessonIds:['lesson'],revalidation:metadata,now:3}),false)
 assert.equal(await acknowledgeServiceCorrectiveTask(f.db,'owner','case','task',{lessonIds:['lesson'],revalidation:{...metadata,jobIds:['missing']},now:3}),false)
 assert.deepEqual(f.read(),f.original)
 assert.equal(await acknowledgeServiceCorrectiveTask(f.db,'owner','case','task',{lessonIds:['lesson'],revalidation:metadata,now:4}),true)
 const stored=f.read(),task=stored.correctiveTasks[0]
 assert.equal(task.status,'queued');assert.deepEqual(stored.resolution,f.original.resolution)
 assert.equal(task.revalidations[0].previousStatus,'rejected');assert.equal(task.revalidations[0].previousReason,f.original.correctiveTasks[0].resultReason)
 assert.deepEqual(task.validation,{...metadata,at:4})
 assert.equal(await acknowledgeServiceCorrectiveTask(f.db,'owner','case','task',{lessonIds:['lesson'],revalidation:metadata,now:5}),true)
 assert.equal(f.read().correctiveTasks[0].revalidations.length,1)
 assert.equal(await acknowledgeServiceCorrectiveTask(f.db,'owner','case','task',{lessonIds:['lesson'],status:'verified',now:6,reason:'New trial passed'}),false,'a pending job cannot be declared verified by its caller')
 f.updateAcademy(a=>{a.jobs[0].state='done';a.jobs[0].checkpoint={rulesVersion:metadata.rulesVersion,result:{accepted:true,rulesVersion:metadata.rulesVersion}}})
 assert.equal(await acknowledgeServiceCorrectiveTask(f.db,'owner','case','task',{lessonIds:['lesson'],status:'verified',now:6,reason:'New trial passed'}),true)
 assert.equal(await acknowledgeServiceCorrectiveTask(f.db,'owner','case','task',{lessonIds:['lesson'],revalidation:metadata,now:7}),true)
 assert.equal(f.read().correctiveTasks[0].status,'queued','a trial receipt awaits current-policy and subsequent-battle checks; replay must not fabricate completion')
})

test('another commander, skill receipt, completed job or incompatible checkpoint cannot reopen a VSP task',async t=>{
 const alterations=[
  (a:any)=>a.jobs[0].commander='friendly:3',
  (a:any)=>a.jobs[0].difficulty='basic',
  (a:any)=>a.jobs[0].state='done',
  (a:any)=>a.jobs[0].checkpoint={rulesVersion:'old'},
  (a:any)=>a.lessons[0].serviceTask.caseId='other-case',
 ]
 for(const change of alterations){const f=fixture();try{
  f.updateAcademy(change)
  assert.equal(await acknowledgeServiceCorrectiveTask(f.db,'owner','case','task',{lessonIds:['lesson'],revalidation:metadata,now:2}),false)
  assert.deepEqual(f.read(),f.original)
 }finally{f.sqlite.close()}}
})

test('VSP accepts Academy maximum-level revalidation while preserving the original incident difficulty',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 const original=f.read();original.correctiveTasks[0].difficulty='basic'
 f.sqlite.prepare('UPDATE service_investigations SET payload=? WHERE uid=?').run(JSON.stringify(original),'owner')
 f.updateAcademy(a=>a.lessons[0].serviceTask.difficulties=['exam'])
 assert.equal(await acknowledgeServiceCorrectiveTask(f.db,'owner','case','task',{lessonIds:['lesson'],revalidation:metadata,trainingDifficulty:'exam',now:2}),true)
 const task=f.read().correctiveTasks[0]
 assert.equal(task.difficulty,'basic');assert.equal(task.trainingDifficulty,'exam');assert.equal(task.status,'queued')
 assert.equal(task.revalidations[0].previousStatus,'rejected')
})
