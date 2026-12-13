import {readAcademyState} from '../server/academy-history.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {emptyAcademy,COMMANDERS,ACADEMY_RULES,type AcademyState} from '../src/game/academy/domain'
import {archiveAcademyState} from '../server/academy-history.mjs'
import {ingestAcademyReports,ensureAcademyCoverage,drainPendingChatActions,handleAcademy,runAcademyQueue,runAcademyWork} from '../server/academy'
import {nextTrainingJob,markTrainingTurn} from '../server/institution-assignments'
import {MAX_TRAINING_FOCUS_SLICES} from '../src/game/academy/scheduling'
import {startVerification,advanceVerification} from '../src/game/academy/training'
import {enemyDefaults} from '../src/core/enemy-ai'
import {tuningFingerprint,currentBehavior} from '../src/game/academy/domain'
import {PREVIOUS_ACADEMY_LEARNING_RULES} from '../src/game/academy/tournament-compatibility'

const NOW=Date.UTC(2026,9,21,10),UID='owner'
function fixture(){
 const sqlite=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+file,'utf8'))
 let interruptReceipt=false,conflictOnce=false,failViewOnce=false
 const operations:string[]=[]
 const statement=(sql:string,args:any[]=[])=>({bind(...values:any[]){return statement(sql,values)},
  async first(){operations.push(sql);if(failViewOnce&&sql.includes('SELECT payload FROM enemy_profiles')){failViewOnce=false;throw new Error('presentation transport failed')};return sqlite.prepare(sql).get(...args)??null},
  async all(){operations.push(sql);return {results:sqlite.prepare(sql).all(...args)}},
  async run(){operations.push(sql)
   if(interruptReceipt&&sql.startsWith('INSERT OR IGNORE INTO academy_report_receipts')){interruptReceipt=false;throw new Error('receipt interrupted')}
   if(conflictOnce&&sql.startsWith('UPDATE academy_accounts')){conflictOnce=false;const current=await read();current.chats.academy.push({id:'concurrent',at:NOW,role:'user',text:'Concurrent message'});sqlite.prepare('UPDATE academy_accounts SET payload=?,version=version+1 WHERE uid=?').run(JSON.stringify(current),UID);return {meta:{changes:0}}}
   return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}
 })
 const db={prepare:statement,async batch(statements:ReturnType<typeof statement>[]){sqlite.exec('BEGIN');try{const rows=[];for(const query of statements)rows.push(await query.run());sqlite.exec('COMMIT');return rows}catch(error){sqlite.exec('ROLLBACK');throw error}}}
 const read=async():Promise<AcademyState>=>(await readAcademyState(db,UID))??emptyAcademy()
 const report=(id:string,at:number,uid=UID)=>{const episode={id,mode:'brigade',finishedAt:at,difficulty:'exam',rulesVersion:ACADEMY_RULES,sides:{enemy:{4:{known:true,outcome:'defeat',pressure:{rear:1},lessons:[{fact:'Орудие потеряно'}]}}}};sqlite.prepare('INSERT INTO commander_experience(uid,id,mode,payload,finished_at) VALUES(?,?,?,?,?)').run(uid,id,'brigade',JSON.stringify(episode),at)}
 return {db,sqlite,read,report,operations,save:(state:AcademyState)=>archiveAcademyState(db,UID,state,NOW),interruptReceipt:()=>{interruptReceipt=true},conflict:()=>{conflictOnce=true},failView:()=>{failViewOnce=true}}
}

test('new learning rules preserve old verdicts and frozen evidence while scheduling only one fresh trial per old assignment',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());const state=emptyAcademy();state.background=false
 const base=enemyDefaults('exam'),cp=startVerification(base,{...base,recon:Math.min(100,base.recon+1)},'exam','skill-13',99)
 cp.rulesVersion=PREVIOUS_ACADEMY_LEARNING_RULES
 cp.planFingerprint=JSON.stringify([cp.revision,cp.rulesVersion,cp.horizonSeconds,cp.difficulty,cp.kind,cp.seeds,cp.priorKinds,tuningFingerprint(cp.base),tuningFingerprint(cp.candidate),tuningFingerprint(cp.control)])
 const lesson={id:'old-assignment',kind:'skill-13' as const,summary:'Собрать группу',source:{type:'exercise' as const,id:`curriculum:${PREVIOUS_ACADEMY_LEARNING_RULES}`,commander:'enemy:4' as const},evidenceIds:[],at:NOW-1,status:'candidate' as const,rulesVersion:PREVIOUS_ACADEMY_LEARNING_RULES,verifiedBy:[]}
 state.lessons.push(lesson)
 const metric={score:100,losses:0,gunHp:9,actions:0,errors:0,won:0,defeats:0,gunLost:0,scenarios:8}
 const verdict={accepted:false,rulesVersion:PREVIOUS_ACADEMY_LEARNING_RULES,suiteVersion:4 as const,metricVersion:4 as const,pairs:20,training:{before:metric,after:metric},holdout:{before:metric,after:metric},improvement:0,reason:'Original preserved rejection fixture',durationMs:1,seeds:cp.seeds}
 state.jobs.push({id:'old-done',commander:'enemy:4',difficulty:'exam',lessonId:lesson.id,state:'done',at:NOW-2,leaseUntil:0,checkpoint:{...structuredClone(cp),result:verdict},requestedByPlayer:true},{id:'old-partial',commander:'enemy:4',difficulty:'exam',lessonId:lesson.id,state:'pending',at:NOW-1,leaseUntil:0,checkpoint:structuredClone(cp)})
 state.commanders['enemy:4'].rejected.push({lessonId:lesson.id,at:NOW-1,reason:verdict.reason,verification:verdict})
 state.commanders['enemy:4'].versions.exam=[{version:1,at:NOW-3,lessonIds:[lesson.id],rulesVersion:PREVIOUS_ACADEMY_LEARNING_RULES,baseline:tuningFingerprint(base),patch:{recon:base.recon+1},verification:{...verdict,accepted:true}}]
 await f.save(state)
 const before=(await f.read()),originalEvidence=JSON.stringify(before.jobs.map(j=>j.checkpoint)),originalRejections=JSON.stringify(before.commanders['enemy:4'].rejected),originalVersions=JSON.stringify(before.commanders['enemy:4'].versions)
 const request=(requestId:string)=>handleAcademy({db:f.db,uid:UID,now:NOW,request:new Request('https://game.test/api/brigade/academy',{method:'POST'}),body:{institution:'academy',action:'select',commander:'enemy:4',requestId}})
 await request('new-rules-migration-1');await request('new-rules-migration-2')
 const after=(await f.read()),fresh=after.jobs.filter(j=>!['old-done','old-partial'].includes(j.id))
 assert.equal(fresh.length,1);assert.equal(fresh[0].state,'pending');assert.equal(fresh[0].checkpoint,undefined);assert.equal(fresh[0].requestedByPlayer,true)
 assert.equal(after.jobs.find(j=>j.id==='old-partial')!.state,'failed');assert.equal(after.jobs.find(j=>j.id==='old-done')!.state,'done')
 assert.equal(JSON.stringify(after.jobs.filter(j=>['old-done','old-partial'].includes(j.id)).map(j=>j.checkpoint)),originalEvidence)
 assert.equal(JSON.stringify(after.commanders['enemy:4'].rejected),originalRejections);assert.equal(JSON.stringify(after.commanders['enemy:4'].versions),originalVersions)
 assert.equal(currentBehavior(after.commanders['enemy:4'].versions.exam),undefined);assert.equal(after.lessons[0].rulesVersion,PREVIOUS_ACADEMY_LEARNING_RULES);assert.equal(after.simulations,0);assert.equal(after.cycles,0)
})

test('durable report outbox recovers CAS and receipt interruption, including reports older than latest twelve',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());await f.save(emptyAcademy())
 for(let i=0;i<17;i++)f.report(`battle-${String(i).padStart(2,'0')}`,NOW+i)
 f.report('foreign-battle',NOW-100,'foreign')
 f.conflict();f.interruptReceipt()
 await assert.rejects(ingestAcademyReports(f.db,UID,NOW,2),/receipt interrupted/)
 assert.ok((await f.read()).processedBattles.includes('brigade:battle-00'))
 assert.equal((await f.read()).careerEvents?.length,1)
 assert.ok((await f.read()).chats.academy.some(m=>m.id==='concurrent'))
 for(let i=0;i<10;i++)await ingestAcademyReports(f.db,UID,NOW+i,2)
 const state=(await f.read())
 assert.equal(state.processedBattles.length,17);assert.equal(state.careerEvents?.length,17)
 assert.equal(new Set(state.careerEvents?.map(e=>e.id)).size,17)
 assert.equal(state.jobs.length,1,'repeated evidence reinforces one active personal skill assignment')
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM academy_report_receipts WHERE uid='owner' AND status='processed'").get()!.n,17)
 assert.ok(!JSON.stringify(state).includes('foreign-battle'))
 const before=structuredClone(state);await ingestAcademyReports(f.db,UID,NOW+100,2);assert.deepEqual((await f.read()),before)
})

test('a paused Academy battle review still records individual careers while malformed source is quarantined without blocking others',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());const state=emptyAcademy();state.institutionPolicies={academy:{enabled:false}};await f.save(state)
 f.sqlite.prepare('INSERT INTO commander_experience(uid,id,mode,payload,finished_at) VALUES(?,?,?,?,?)').run(UID,'broken','brigade','{',NOW-1)
 f.report('valid-battle',NOW)
 await ingestAcademyReports(f.db,UID,NOW,2)
 assert.equal((await f.read()).careerEvents?.length,1);assert.equal((await f.read()).jobs.length,0);assert.equal((await f.read()).chats.academy.filter(m=>m.id.startsWith('battle-review')).length,0);assert.equal((await f.read()).chats.staff,undefined)
 assert.equal(f.sqlite.prepare("SELECT status FROM academy_report_receipts WHERE battle_id='broken'").get()!.status,'invalid')
})

test('all eighteen commanders receive maximum-difficulty diagnostics and bounded proof turns prevent monopolizing the queue',()=>{
 const state=emptyAcademy();assert.equal(ensureAcademyCoverage(state,NOW),true)
 assert.equal(state.jobs.length,18);assert.ok(state.jobs.every(j=>j.difficulty==='exam'))
 assert.equal(ensureAcademyCoverage(state,NOW+1),false)
 const served:string[]=[]
 for(let i=0;i<18;i++){
  const job=nextTrainingJob(state,NOW)!;served.push(job.commander);markTrainingTurn(state,job)
  // Every previously served commander keeps demanding a high-priority slot.
  state.lessons.find(l=>l.id===job.lessonId)!.assignment!.issuer='service'
  // An unfinished full battle keeps its exact turn for bounded CPU slices.
  for(let slice=1;slice<MAX_TRAINING_FOCUS_SLICES;slice++){
   assert.equal(nextTrainingJob(state,NOW)!.id,job.id)
   markTrainingTurn(state,job)
  }
 }
 assert.equal(new Set(served).size,18);assert.deepEqual(new Set(served),new Set(COMMANDERS.map(c=>c.id)))
 assert.equal(nextTrainingJob(state,NOW)!.commander,served[0])
 assert.equal(state.simulations,0);assert.equal(state.cycles,0)
})

test('a persisted model action saved by the retired General Staff resumes once in the Academy without a new model call or duplicate task',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());const state=emptyAcademy()
 state.actions.push({id:'chat-parent-0001',at:NOW-500000,institution:'staff',type:'chat',status:'pending',detail:'Поручение принято'})
 state.pendingChatActions=[{id:'chat-parent-0001-action',parentId:'chat-parent-0001',institution:'staff',at:NOW-500000,state:'pending',action:'assign',commander:'friendly:3',kind:'rear',text:'Отработать сохранение орудия'}]
 await f.save(state)
 await drainPendingChatActions(f.db,UID,NOW)
 const first=(await f.read());assert.equal(first.pendingChatActions![0].state,'done');assert.equal(first.actions.find(a=>a.id==='chat-parent-0001')!.status,'executed')
 assert.equal(first.jobs.length,1);assert.equal(first.jobs[0].commander,'friendly:3');assert.equal(first.jobs[0].difficulty,'exam');assert.equal(first.modelCalls,0)
 await drainPendingChatActions(f.db,UID,NOW+1);assert.deepEqual((await f.read()),first)
})

test('a simple all-commander message durably creates a bounded program and resumes remaining children',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 const input={db:f.db,uid:UID,now:NOW,request:new Request('https://game.test/api/brigade/academy',{method:'POST'}),body:{institution:'academy',action:'chat',requestId:'all-commanders-0001',text:'Отработай у всех 18 комбатов сохранение артиллерии'}}
 await handleAcademy(input)
 let state=(await f.read());assert.equal(state.programs!.length,1);assert.equal(state.programs![0].children.length,18)
 assert.equal(state.jobs.length,12);assert.equal(state.actions[0].status,'pending');assert.equal(state.modelCalls,0)
 // Resubmission cannot create a second fan-out or silently spend model credits.
 await handleAcademy(input);assert.equal((await f.read()).jobs.length,12)
 const second={...input,body:{...input.body,requestId:'all-commanders-0002',text:'Отработай у всех 18 комбатов прикрытие флангов'}}
 await handleAcademy(second);state=(await f.read())
 assert.equal(state.programs!.length,2);assert.equal(state.programs![0].children.filter(c=>c.jobId).length,18)
 assert.equal(state.actions.find(a=>a.id==='all-commanders-0001')!.status,'executed')
 assert.ok(state.jobs.every(j=>j.difficulty==='exam'))
})

test('observe-only chat reads neither enqueue work nor reconcile pending records',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());const state=emptyAcademy();state.actions.push({id:'old-pending-0001',at:NOW-500000,institution:'staff',type:'chat',status:'pending',detail:'Pending'});await f.save(state)
 const before=(await f.read());f.operations.length=0;let work=0
 await handleAcademy({db:f.db,uid:UID,now:NOW,body:{},request:new Request('https://game.test/api/brigade/academy?observe=1'),waitUntil:()=>{work++}})
 assert.equal(work,0);assert.deepEqual((await f.read()),before)
 assert.equal(f.operations.some(sql=>/^(CREATE|INSERT|UPDATE|DELETE)/.test(sql)),false)
})

test('partial scenarios retain frozen compute credits and resume after an expired lease at the daily limit',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());const state=emptyAcademy();ensureAcademyCoverage(state,NOW);state.jobs=state.jobs.filter(j=>j.commander==='enemy:4');state.computeBudget={day:Math.floor(NOW/86400000),used:316};await f.save(state)
 // A real 1 ms deadline can expire before the first scenario starts under
 // parallel test load. Exercise the real engine with a deterministic partial
 // slice; only its synchronous clock is replaced, not queue/storage timing.
 const partialAdvance:typeof advanceVerification=(...args)=>{
  let reads=0
  const clock=t.mock.method(Date,'now',()=>NOW+(reads++<4?0:reads*2))
  try{return advanceVerification(...args)}finally{clock.mock.restore()}
 }
 await runAcademyQueue(f.db,UID,NOW,{budgetMs:1,advance:partialAdvance})
 const first=(await f.read()),job=first.jobs[0];assert.equal(job.state,'pending',job.error);assert.equal(first.computeBudget!.used,320);assert.ok(job.checkpoint!.active)
 assert.equal(job.checkpoint!.startedScenarios,1);assert.equal(job.checkpoint!.workCredits,3)
 const firstTicks=job.checkpoint!.active!.scenario!.ticks;assert.ok(firstTicks>0)
 const frozen=structuredClone(job.checkpoint),resuming=(await f.read());resuming.jobs[0].state='running';resuming.jobs[0].leaseUntil=NOW-1;resuming.jobs[0].leaseToken='dead-worker';await f.save(resuming)
 await runAcademyQueue(f.db,UID,NOW+1,{budgetMs:1,advance:partialAdvance})
 const next=(await f.read());assert.equal(next.computeBudget!.used,320);assert.deepEqual(next.jobs[0].checkpoint!.seeds,frozen!.seeds)
 assert.equal(next.jobs[0].checkpoint!.startedScenarios,frozen!.startedScenarios,'resumption does not start or charge the scenario twice')
 assert.equal(next.jobs[0].checkpoint!.workCredits,frozen!.workCredits)
 assert.ok(next.jobs[0].checkpoint!.active!.scenario!.ticks>firstTicks,'the persisted partial scenario advances after its lease expires')
 assert.equal(next.cycles,0);assert.equal(next.commanders['enemy:4'].versions.exam,undefined)
})


test('post-commit presentation failure cannot discard a durable executed chat action',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());const state=emptyAcademy()
 state.actions.push({id:'saved-chat-0001',at:NOW,institution:'staff',type:'chat',status:'pending',detail:'Pending execution'})
 state.pendingChatActions=[{id:'saved-chat-0001-action',parentId:'saved-chat-0001',at:NOW,institution:'staff',state:'pending',action:'assign',commander:'friendly:2',kind:'flank'}]
 await f.save(state);f.failView();await drainPendingChatActions(f.db,UID,NOW)
 assert.equal((await f.read()).jobs.length,1);assert.equal((await f.read()).pendingChatActions![0].state,'done')
 assert.equal((await f.read()).actions.find(a=>a.id==='saved-chat-0001')!.status,'executed')
})

test('visible-chat continuation has a durable minimum interval and never bypasses the daily compute budget',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());const state=emptyAcademy();state.computeBudget={day:Math.floor(NOW/86400000),used:320};await f.save(state)
 const request=(now:number)=>handleAcademy({db:f.db,uid:UID,now,body:{institution:'academy',action:'work'},request:new Request('https://game.test/api/brigade/academy',{method:'POST'})})
 await Promise.all([request(NOW),request(NOW)])
 const first=(await f.read());assert.equal(first.jobs.length,18);assert.equal(first.computeBudget!.used,320);assert.equal(first.simulations,0)
 assert.equal(f.sqlite.prepare('SELECT lease_until FROM academy_foreground_work WHERE uid=?').get(UID)!.lease_until,0)
 await request(NOW+5000);assert.deepEqual((await f.read()),first)
 await request(NOW+10001);assert.ok((await f.read()).version>first.version);assert.equal((await f.read()).computeBudget!.used,320);assert.equal((await f.read()).simulations,0)
})

test('a single assignment saved at queue capacity is dispatched after a slot becomes available',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());const state=emptyAcademy();ensureAcademyCoverage(state,NOW);const seed=state.jobs.find(j=>j.commander==='friendly:0')!
 state.jobs=Array.from({length:200},(_,i)=>({...seed,id:`existing-${i}`}));state.background=false;state.computeBudget={day:Math.floor(NOW/86400000),used:320};await f.save(state)
 await handleAcademy({db:f.db,uid:UID,now:NOW,body:{institution:'academy',action:'assign',requestId:'queued-capacity-0001',commander:'enemy:8',kind:'flank'},request:new Request('https://game.test/api/brigade/academy',{method:'POST'})})
 let saved=(await f.read());const lesson=saved.lessons.find(l=>l.id==='assignment:queued-capacity-0001')!;assert.equal(lesson.queueRequested,true);assert.equal(saved.jobs.filter(j=>j.lessonId===lesson.id).length,0)
 saved.jobs[0].state='done';saved.jobs[0].finishedAt=NOW;await f.save(saved);await runAcademyWork(f.db,UID,NOW)
 saved=(await f.read());assert.equal(saved.jobs.filter(j=>j.lessonId===lesson.id).length,1);assert.equal(saved.jobs.find(j=>j.lessonId===lesson.id)!.difficulty,'exam');assert.equal(saved.lessons.find(l=>l.id===lesson.id)!.queueRequested,false)
 // Compaction later removes the completed job, but the consumed outbox flag stays false.
 const dispatched=saved.jobs.find(j=>j.lessonId===lesson.id)!;saved.jobs=saved.jobs.filter(j=>j.id!==dispatched.id);await f.save(saved);await runAcademyWork(f.db,UID,NOW+1);assert.equal((await f.read()).jobs.filter(j=>j.lessonId===lesson.id).length,0)
 assert.equal(saved.simulations,0);assert.equal(saved.computeBudget!.used,320)
})

test('the public work endpoint commits a complete rejected diagnostic with zero remaining credits',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());const state=emptyAcademy();state.background=false
 state.computeBudget={day:Math.floor(NOW/86400000),used:316}
 state.lessons.push({id:'finished-proof',kind:'rear',summary:'Защита орудия',source:{type:'exercise',id:'fixture',commander:'enemy:4'},evidenceIds:[],at:NOW,status:'candidate',rulesVersion:ACADEMY_RULES,verifiedBy:[]})
 state.jobs.push({id:'finished-job',lessonId:'finished-proof',commander:'enemy:4',difficulty:'exam',state:'pending',at:NOW,leaseUntil:0})
 await f.save(state);await runAcademyQueue(f.db,UID,NOW,{budgetMs:1})
 const pending=(await f.read()),job=pending.jobs[0]
 // Racing narrows several methods first; promote its first entry as the finalist.
 if(job.race&&!job.checkpoint){const entry=job.race.entries[0];job.checkpoint=entry.checkpoint;job.patch=entry.patch;job.candidateIndex=entry.index;job.race.stage=2;job.race.finalists=[entry.index]}
 const cp=job.checkpoint!
 assert.ok(cp)
 cp.rows=cp.seeds.map((_,i)=>{const metric={score:60,losses:4,gunHp:9,actions:4,errors:0,won:0,defeats:0,gunLost:0,scenarios:1,task:{kind:'rear' as const,mode:i%2?'brigade' as const:'battalion' as const,objective:'fixture',seconds:60,gunMoves:1,successfulEvasions:1,incomingShells:1,breachSeconds:0,enemyLosses:1,forwardTroops:0,observedCells:1}};return {holdout:i>=12,before:metric,after:structuredClone(metric)}})
 delete cp.active;delete cp.pendingBefore;delete cp.result
 cp.workCredits=0;cp.startedScenarios=40;cp.completedScenarios=40;pending.simulations=40
 pending.computeBudget={day:Math.floor(NOW/86400000),used:320};pending.background=true;await f.save(pending)
 await handleAcademy({db:f.db,uid:UID,now:NOW+1,body:{institution:'academy',action:'work'},request:new Request('https://game.test/api/brigade/academy',{method:'POST'})})
 const completed=(await f.read())
 assert.equal(completed.jobs[0].state,'done',completed.jobs[0].error)
 assert.equal(completed.jobs[0].checkpoint!.result!.accepted,false)
 assert.equal(completed.cycles,1);assert.equal(completed.simulations,40);assert.equal(completed.computeBudget!.used,320)
 assert.equal(completed.commanders['enemy:4'].versions.exam,undefined)
})
