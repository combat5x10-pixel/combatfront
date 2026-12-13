import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {developmentStatements,readDevelopmentTasks,observeDevelopmentReport} from '../server/development-registry'
import {emptyAcademy,ACADEMY_RULES,proposeLesson} from '../src/game/academy/domain'
function fixture(){const sql=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+f,'utf8'));const statement=(query:string,args:any[]=[]):any=>({bind(...v:any[]){return statement(query,v)},async first(){return sql.prepare(query).get(...args)??null},async all(){return{results:sql.prepare(query).all(...args)}},async run(){return{meta:{changes:Number(sql.prepare(query).run(...args).changes)}}}});const db:any={prepare:statement,async batch(ss:any[]){sql.exec('BEGIN');try{const out=[];for(const s of ss)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};return{sql,db}}
function state(){const s=emptyAcademy();proposeLesson(s,{id:'rear-case',kind:'rear',summary:'Проверить защиту орудия',source:{type:'battle',id:'battle-1',mode:'brigade',commander:'friendly:0'},evidenceIds:['gun-hit:3'],at:10});s.lessons[0].assignment={issuer:'service',objective:'Защитить орудие',requiredAction:'Отработать смену позиции',successCriterion:'Подтверждённое улучшение',assignedAt:10};s.jobs=[{id:'candidate-1',commander:'friendly:0',difficulty:'exam',lessonId:'rear-case',state:'pending',at:11,leaseUntil:0}];return s}
const request=(query='')=>new Request('https://game.test/api/brigade/development'+query)
test('saved assignment and attempts have an idempotent event history independent of a closed investigation',async()=>{const f=fixture();try{const s=state();await f.db.batch(await developmentStatements(f.db,'owner',s,0,20));const first=await readDevelopmentTasks(f.db,'owner',request());assert.equal(first.tasks.length,1);assert.equal(first.tasks[0].status,'analyzing');assert.equal(first.tasks[0].sourceInstitution,'service');const events=(f.sql.prepare('SELECT COUNT(*) n FROM institutional_events').get() as any).n;await f.db.batch(await developmentStatements(f.db,'owner',s,0,30));assert.equal((f.sql.prepare('SELECT COUNT(*) n FROM institutional_events').get() as any).n,events);assert.deepEqual((await readDevelopmentTasks(f.db,'other',request())).tasks,[]);s.jobs[0].state='failed';s.jobs[0].error='Профиль изменился';await f.db.batch(await developmentStatements(f.db,'owner',s,0,40));const failed=(await readDevelopmentTasks(f.db,'owner',request())).tasks[0];assert.equal(failed.status,'blocked');assert.equal(failed.blockReason,'Профиль изменился');s.jobs.push({...s.jobs[0],id:'candidate-2',state:'pending',at:41,error:undefined});await f.db.batch(await developmentStatements(f.db,'owner',s,0,50));const task=(await readDevelopmentTasks(f.db,'owner',request())).tasks[0],detail=await readDevelopmentTasks(f.db,'owner',request('?taskId='+encodeURIComponent(task.taskId)));assert.equal(task.status,'analyzing');assert.equal(detail.attempts.length,2);assert.equal(detail.attempts.find((a:any)=>a.candidateVersionId==='candidate-1').error,'Профиль изменился');}finally{f.sql.close()}})
test('a stale academy snapshot cannot write tasks or events and an aborted batch leaves neither',async()=>{const f=fixture();try{const s=state();f.sql.prepare('INSERT INTO academy_accounts VALUES(?,?,?,?)').run('owner','{}',2,1);await f.db.batch(await developmentStatements(f.db,'owner',s,1,20));assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks.length,0);const ss=await developmentStatements(f.db,'owner',s,2,30);ss.push({run(){throw new Error('injected failure before source commit')}});await assert.rejects(f.db.batch(ss),/injected/);assert.equal((f.sql.prepare('SELECT COUNT(*) n FROM institutional_events').get() as any).n,0);}finally{f.sql.close()}})
test('accepted proof alone is not execution; only matching persisted battle evidence observes correction',async()=>{const f=fixture();try{const s=state(),proof:any={defenseRules:2,accepted:true,pairs:20,reason:'Synthetic acceptance for storage test',rulesVersion:ACADEMY_RULES};s.jobs[0].state='done';s.jobs[0].checkpoint={result:proof,rows:[],rulesVersion:ACADEMY_RULES} as any;s.commanders['friendly:0'].versions.exam=[{version:1,lessonIds:['rear-case'],baseline:'base',patch:{},verification:proof,rulesVersion:ACADEMY_RULES,at:12}];await f.db.batch(await developmentStatements(f.db,'owner',s,0,20));const saved=(await readDevelopmentTasks(f.db,'owner',request())).tasks[0];assert.equal(saved.status,'verified');const report:any={behaviorProvenance:{'friendly:0':{revision:1,commander:'friendly:0',version:1,at:30,rulesVersion:ACADEMY_RULES,difficulty:'exam',trainedDifficulty:'exam',baselineFingerprint:'base',policyFingerprint:'policy',lessonIds:['rear-case'],projected:true}},skillChecks:{'friendly:0':[{kind:'rear',eligible:true,recurrence:false,evidenceIds:['gun-saved:8'],reason:'Орудие сохранено'}]}};await observeDevelopmentReport(f.db,'owner',report,'battle-2','replay-2',40);assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].status,'verified');report.behaviorProvenance['friendly:0'].projected=false;await observeDevelopmentReport(f.db,'owner',report,'battle-2','replay-2',40);const observed=(await readDevelopmentTasks(f.db,'owner',request())).tasks[0];assert.equal(observed.status,'observed');assert.equal(observed.observation.eventId,'gun-saved:8');await observeDevelopmentReport(f.db,'owner',report,'battle-2','replay-2',50);assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].revision,observed.revision);}finally{f.sql.close()}})
test('bounded historical import retains attempts and original acceptance without claiming current application',async()=>{const {backfillDevelopmentHistory}=await import('../server/development-registry'),f=fixture();try{const s=state();f.sql.prepare('INSERT INTO academy_accounts VALUES(?,?,?,?)').run('owner',JSON.stringify(s),1,1);const jobs=[{...s.jobs[0],id:'archive-a',state:'done',finishedAt:20,checkpoint:{rows:[],rulesVersion:'old-rules',result:{accepted:true,pairs:20,reason:'Accepted under old rules',rulesVersion:'old-rules'}}},{...s.jobs[0],id:'archive-b',state:'failed',at:30,finishedAt:40,error:'New candidate rejected by context'}];for(const job of jobs)f.sql.prepare("INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,'job',?,?,?,?)").run('owner',job.id,JSON.stringify(job),job.at,50);const first=await backfillDevelopmentHistory(f.db,'owner',60,1);assert.equal(first.scanned,1);let task=(await readDevelopmentTasks(f.db,'owner',request())).tasks[0];assert.equal(task.status,'blocked');assert.equal(task.verificationResult.accepted,true);assert.equal(task.appliedVersionId,null);await backfillDevelopmentHistory(f.db,'owner',70,1);task=(await readDevelopmentTasks(f.db,'owner',request())).tasks[0];assert.equal(task.candidateVersionId,'archive-b');assert.equal(task.blockReason,'New candidate rejected by context');assert.equal((await readDevelopmentTasks(f.db,'owner',request('?taskId='+encodeURIComponent(task.taskId)))).attempts.length,2);assert.equal((await backfillDevelopmentHistory(f.db,'owner',80,1)).scanned,0);assert.equal((f.sql.prepare("SELECT COUNT(*) n FROM institutional_events WHERE event_type='TACTIC_APPLIED'").get() as any).n,0);assert.equal((f.sql.prepare("SELECT COUNT(*) n FROM academy_history WHERE kind='job'").get() as any).n,2)}finally{f.sql.close()}})
test('historical import cannot overwrite a newer live task and source cursor commits with the batch',async()=>{const {backfillDevelopmentHistory}=await import('../server/development-registry'),f=fixture();try{const s=state();await f.db.batch(await developmentStatements(f.db,'owner',s,0,20));f.sql.prepare('INSERT INTO academy_accounts VALUES(?,?,?,?)').run('owner',JSON.stringify(s),1,1);const job={...s.jobs[0],id:'old-job',state:'failed',error:'old failure',at:1};f.sql.prepare("INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,'job',?,?,?,?)").run('owner',job.id,JSON.stringify(job),1,10);const db={...f.db,async batch(_:any[]){throw new Error('interrupted import')}};await assert.rejects(backfillDevelopmentHistory(db,'owner',30),/interrupted/);assert.equal((f.sql.prepare("SELECT COUNT(*) n FROM institutional_events WHERE event_type='REGISTRY_BACKFILL_PROGRESS'").get() as any).n,0);await backfillDevelopmentHistory(f.db,'owner',40);assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].status,'analyzing');assert.equal((f.sql.prepare('SELECT COUNT(*) n FROM development_attempts').get() as any).n,2)}finally{f.sql.close()}})
test('real report inbox and ready/completed events commit together and deduplicate',async()=>{const {enqueueTacticalReview,tacticalTables}=await import('../server/tactics'),f=fixture();try{await tacticalTables(f.db);const evidence={source:'reports',report:{id:'finished-report'},title:'Сохранённый бой',finishedAt:100};await enqueueTacticalReview(f.db,'owner','finished-report','brigade',evidence);await enqueueTacticalReview(f.db,'owner','finished-report','brigade',evidence);const rows=f.sql.prepare('SELECT event_type FROM institutional_events ORDER BY seq').all() as any[];assert.deepEqual(rows.map(r=>r.event_type),['MATCH_COMPLETED','REPORT_READY']);const broken={...f.db,async batch(statements:any[]){return f.db.batch([...statements,{run(){throw new Error('crash before commit')}}])}};await assert.rejects(enqueueTacticalReview(broken,'owner','interrupted-report','brigade',{...evidence,report:{id:'interrupted-report'}}),/crash/);assert.equal(f.sql.prepare('SELECT id FROM tactical_reviews WHERE id=?').get('interrupted-report'),undefined);assert.equal((f.sql.prepare('SELECT COUNT(*) n FROM institutional_events').get() as any).n,2);await enqueueTacticalReview(f.db,'owner','unproven-end','brigade',{source:'reports',report:{id:'unproven-end'}});assert.equal((f.sql.prepare("SELECT COUNT(*) n FROM institutional_events WHERE event_type='MATCH_COMPLETED'").get() as any).n,1)}finally{f.sql.close()}})
test('active saves read only current identities and batch the first registry import independently of archived history',async()=>{const f=fixture();try{
 const s=state(),lesson=s.lessons[0],job=s.jobs[0];s.lessons=[];s.jobs=[]
 for(let i=0;i<103;i++){s.lessons.push({...lesson,id:`active-lesson-${i}`});s.jobs.push({...job,id:`active-attempt-${i}`,lessonId:`active-lesson-${i}`})}
 // These records are valid opaque stored history, deliberately not task JSON.
 // An unbounded read would parse them and block saving the active match.
 const addTask=f.sql.prepare('INSERT INTO development_tasks(uid,id,revision,status,commander,source_institution,updated_at,payload) VALUES(?,?,1,?,?,?,?,?)'),addAttempt=f.sql.prepare('INSERT INTO development_attempts(uid,task_id,id,revision,updated_at,payload) VALUES(?,?,?,1,?,?)')
 for(let i=0;i<1000;i++){addTask.run('owner',`archived-task-${i}`,'completed','friendly:0','academy',1,'archived opaque task');addAttempt.run('owner',`archived-task-${i}`,`archived-attempt-${i}`,1,'archived opaque attempt')}
 const reads:{query:string;args:any[];count:number}[]=[],prepare=f.db.prepare
 f.db.prepare=(query:string)=>{const original=prepare(query);return{...original,bind(...args:any[]){const bound=original.bind(...args);return{...bound,async all(){const result=await bound.all();reads.push({query,args,count:result.results.length});return result}}}}}
 const first=await developmentStatements(f.db,'owner',s,0,20)
 assert.equal(first.length,12,'103 tasks, 206 initial events and 103 attempts use 12 grouped statements')
 await f.db.batch(first)
 assert.equal((f.sql.prepare('SELECT COUNT(*) n FROM development_tasks').get() as any).n,1103)
 assert.equal((f.sql.prepare('SELECT COUNT(*) n FROM development_attempts').get() as any).n,1103)
 assert.equal((f.sql.prepare('SELECT COUNT(*) n FROM institutional_events').get() as any).n,206)
 assert.equal((await developmentStatements(f.db,'owner',s,0,30)).length,0,'unchanged source produces no registry writes')
 const sourceReads=reads.filter(r=>r.query.includes('FROM development_'))
 assert.equal(sourceReads.length,4)
 for(const r of sourceReads){assert.match(r.query,/id IN \(SELECT value FROM json_each\(\?\)\)/);assert.ok(r.count<=103);assert.equal(JSON.parse(r.args[1]).length,103)}
 assert.equal((f.sql.prepare("SELECT COUNT(*) n FROM development_tasks WHERE payload='archived opaque task'").get() as any).n,1000)
 assert.equal((f.sql.prepare("SELECT COUNT(*) n FROM development_attempts WHERE payload='archived opaque attempt'").get() as any).n,1000)
}finally{f.sql.close()}})
test('batched registry writes retain task revision conflicts and archive/account transaction rollback',async()=>{const f=fixture();try{
 const s=state();await f.db.batch(await developmentStatements(f.db,'owner',s,0,20));const old=(await readDevelopmentTasks(f.db,'owner',request())).tasks[0]
 s.jobs[0].state='failed';s.jobs[0].error='Changed source';const pending=await developmentStatements(f.db,'owner',s,0,30)
 const concurrent={...old,revision:old.revision+1,status:'observed',updatedAt:25}
 f.sql.prepare('UPDATE development_tasks SET revision=?,status=?,updated_at=?,payload=? WHERE uid=? AND id=?').run(concurrent.revision,concurrent.status,25,JSON.stringify(concurrent),'owner',old.taskId)
 await f.db.batch(pending)
 assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].status,'observed')
 assert.equal((f.sql.prepare("SELECT COUNT(*) n FROM institutional_events WHERE event_type='TASK_BLOCKED'").get() as any).n,0,'conflicting task cannot publish its transition')
 s.jobs.push({...s.jobs[0],id:'interrupted-new-attempt',state:'pending',error:undefined})
 const interrupted=await developmentStatements(f.db,'owner',s,0,40);interrupted.push({run(){throw new Error('interrupted grouped transaction')}})
 await assert.rejects(f.db.batch(interrupted),/interrupted grouped/)
 assert.equal(f.sql.prepare('SELECT id FROM development_attempts WHERE id=?').get('interrupted-new-attempt'),undefined)
 assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].status,'observed')
}finally{f.sql.close()}})
test('mode-filtered registry includes shared lessons and excludes another explicit game mode',async()=>{const f=fixture();try{
 const s=state();s.lessons.push({...s.lessons[0],id:'shared-case',source:{...s.lessons[0].source,mode:undefined}},{...s.lessons[0],id:'battalion-case',source:{...s.lessons[0].source,mode:'battalion'}})
 await f.db.batch(await developmentStatements(f.db,'owner',s,0,20))
 assert.deepEqual((await readDevelopmentTasks(f.db,'owner',request('?mode=brigade'))).tasks.map((t:any)=>t.sourceLessonId).sort(),['rear-case','shared-case'])
 assert.deepEqual((await readDevelopmentTasks(f.db,'owner',request('?mode=battalion'))).tasks.map((t:any)=>t.sourceLessonId).sort(),['battalion-case','shared-case'])
}finally{f.sql.close()}})


test('a later execution without correction cannot replace the battle that proved an observed correction',async()=>{
 const f=fixture()
 try{
  const s=state(),proof:any={defenseRules:2,accepted:true,pairs:20,reason:'Synthetic acceptance for receipt regression',rulesVersion:ACADEMY_RULES}
  s.jobs[0].state='done';s.jobs[0].checkpoint={result:proof,rows:[],rulesVersion:ACADEMY_RULES} as any
  s.commanders['friendly:0'].versions.exam=[{version:1,lessonIds:['rear-case'],baseline:'base',patch:{},verification:proof,rulesVersion:ACADEMY_RULES,at:12}]
  await f.db.batch(await developmentStatements(f.db,'owner',s,0,20))
  const report:any={behaviorProvenance:{'friendly:0':{revision:1,commander:'friendly:0',version:1,at:30,rulesVersion:ACADEMY_RULES,difficulty:'exam',trainedDifficulty:'exam',baselineFingerprint:'base',policyFingerprint:'policy',lessonIds:['rear-case'],projected:false}},skillChecks:{'friendly:0':[{kind:'rear',eligible:true,recurrence:false,evidenceIds:['gun-saved:8'],reason:'Орудие сохранено'}]}}
  await observeDevelopmentReport(f.db,'owner',report,'proof-battle','proof-replay',40,'brigade','reports')
  const observed=(await readDevelopmentTasks(f.db,'owner',request())).tasks[0]
  report.skillChecks['friendly:0'][0].recurrence=true
  await observeDevelopmentReport(f.db,'owner',report,'later-battle','later-replay',50,'brigade','reports')
  const after=(await readDevelopmentTasks(f.db,'owner',request())).tasks[0]
  assert.equal(after.status,'observed');assert.deepEqual(after.observation,observed.observation)
  assert.equal(after.revision,observed.revision)
 }finally{f.sql.close()}
})

test('legacy task links resolve only exact owner archives and leave ambiguous sources and stored history intact',async()=>{
 const f=fixture()
 try{
  await f.db.batch(await developmentStatements(f.db,'owner',state(),0,20))
  const original=(f.sql.prepare('SELECT payload FROM development_tasks').get() as any).payload
  f.sql.prepare('INSERT INTO enemy_battle_reports(uid,id,payload,finished_at) VALUES(?,?,?,?)').run('other','battle-1','{}',1)
  assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].sourceReportSource,undefined)
  f.sql.prepare('INSERT INTO brigade_reports(uid,id,payload,updated_at) VALUES(?,?,?,?)').run('owner','battle-1','{}',1)
  assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].sourceReportSource,'reports')
  f.sql.prepare('INSERT INTO enemy_battle_reports(uid,id,payload,finished_at) VALUES(?,?,?,?)').run('owner','battle-1','{}',1)
  assert.equal((await readDevelopmentTasks(f.db,'owner',request())).tasks[0].sourceReportSource,undefined,'a collision never chooses a collection by mode')
  assert.equal((f.sql.prepare('SELECT payload FROM development_tasks').get() as any).payload,original)
 }finally{f.sql.close()}
})
