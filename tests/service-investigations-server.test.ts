import {respondToCommanderInquiry,acceptCommanderReply} from '../shared/commander-inquiry.mjs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {handleServiceInvestigations,maintainServiceReadModels,ensureServiceInvestigations,syncServiceInvestigations,advanceServiceInvestigations,acknowledgeServiceCorrectiveTask,attachArchivedCommanderStatements} from '../server/service-investigations.mjs'
import {buildServiceCase,addServiceExplanation,advanceServiceCase} from '../shared/service-investigations.mjs'

const NOW=Date.UTC(2026,9,15),UID='owner',TOKEN='valid-token'
function database(){
 const sqlite=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+file,'utf8'))
 const reads:Array<{sql:string,bytes:number}>=[]
 let beforeUpdate:((sql:string,values:unknown[])=>void)|undefined
 const statement=(sql:string,values:unknown[]=[])=>({
  bind(...next:unknown[]){return statement(sql,next)},
  async first(){return sqlite.prepare(sql).get(...values)??null},
  async all(){const results=sqlite.prepare(sql).all(...values);reads.push({sql,bytes:JSON.stringify(results).length});return {results}},
  async run(){if(sql.startsWith('UPDATE service_investigations SET'))beforeUpdate?.(sql,values);return {meta:{changes:Number(sqlite.prepare(sql).run(...values).changes)}}},
 })
 return {sqlite,reads,DB:{prepare:statement,batch:async(statements:ReturnType<typeof statement>[])=>Promise.all(statements.map(s=>s.run()))},race(callback:typeof beforeUpdate){beforeUpdate=callback}}
}
const subject=(id='artillery-1')=>({id,kind:'artillery_loss',title:'Потеря артиллерии после повторного обстрела',summary:'Орудие уничтожено на прежней позиции.',
 action:'Позиция не менялась после попадания.',consequence:'Орудие уничтожено.',opportunity:'Перемещение было доступно.',question:'Почему орудие не сменило позицию?',
 startSeconds:20,endSeconds:40,evidence:[{id:'e1',kind:'artillery_hit',seconds:20,endSeconds:40,entityIds:['gun-blue'],eventIds:['hit-1','hit-2'],description:'Два попадания на одной позиции.',scope:'artillery'}],checks:['Какую огневую задачу выполняло орудие?']})
const report=(id='TRAIN-one',extra:Record<string,unknown>={})=>({id,battleMode:'battalion',count:1,title:'Проверяемый бой',finishedAt:NOW-1000,
 battle:{id,mode:'training',outcome:'defeat',ownLosses:900,enemyLosses:0},
 tactical:{reviewSubjectsRevision:2,reviewSubjects:[subject()],investigation:{revision:3,headline:'Проверяем концентрацию сил',hypotheses:[],evidence:[],limitations:[]}},...extra})
function save(db:ReturnType<typeof database>,payload=report(),uid=UID,table='enemy_battle_reports'){
 const timeColumn=table==='enemy_battle_reports'?'finished_at':'updated_at'
 db.sqlite.prepare(`INSERT INTO ${table}(uid,id,payload,${timeColumn}) VALUES (?,?,?,?)`).run(uid,payload.id,JSON.stringify(payload),payload.finishedAt)
}
const deps=(uid=UID,now=NOW)=>({now:()=>now,verifyPlayer:async(token:string)=>{
 if(token!==TOKEN)throw Object.assign(new Error('Войдите в аккаунт'),{status:401})
 return {uid}
}})
const request=(body?:unknown,headers:Record<string,string>={})=>new Request('https://game.test/api/service-investigations',{
 method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer ${TOKEN}`,...headers},
 ...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)}),
})
const open=(battleId='TRAIN-one',mode='battalion',subjectId='artillery-1')=>({action:'open',battleId,mode,subjectId})
async function call(db:ReturnType<typeof database>,body?:unknown,uid=UID,now=NOW){
 const response=await handleServiceInvestigations(request(body),db,deps(uid,now))
 return {status:response.status,...await response.json()}
}

test('owner isolation applies to report lookup, case listing, explanation and closure',async t=>{
 const db=database();t.after(()=>db.sqlite.close())
 save(db);save(db,report('TRAIN-other'),'other')
 const opened=await call(db,open());assert.equal(opened.status,200)
 assert.equal((await call(db,open('TRAIN-other'))).status,404)
 await maintainServiceReadModels(db.DB,'other',{now:NOW})
 const other=await call(db,undefined,'other')
 assert.equal(other.total,1);assert.deepEqual(other.cases.map((item:any)=>item.battleId),['TRAIN-other'])
 assert.deepEqual(other.reports.map((r:any)=>r.id),['TRAIN-other'])
 for(const action of ['explain'])assert.equal((await call(db,{action,id:opened.case.id,version:1,...(action==='explain'?{text:'Чужое пояснение'}:{})},'other')).status,404)
 assert.equal((await call(db,{...open('TRAIN-other'),uid:'other'})).status,400)
 assert.equal((await call(db)).cases[0].explanations.length,0)
})

test('repeat open preserves explanations, version, timestamps and closure even after source removal',async t=>{
 const db=database();t.after(()=>db.sqlite.close());save(db)
 const first=await call(db,open())
 const explained=await call(db,{action:'explain',id:first.case.id,version:first.case.version,text:'Сохранял резерв для другого направления.'},UID,NOW+10)
 const repeated=await call(db,open(),UID,NOW+20)
 assert.deepEqual(repeated.case,explained.case)
 assert.equal(repeated.case.openedAt,NOW);assert.equal(repeated.case.version,2)
 const closed=repeated
 assert.equal(closed.case.correctiveTasks[0].status,'pending')
 db.sqlite.prepare('DELETE FROM enemy_battle_reports WHERE uid=?').run(UID)
 const afterDeletion=await call(db,open(),UID,NOW+40)
 assert.deepEqual(afterDeletion.case,closed.case)
 assert.equal(afterDeletion.case.status,'closed_training_required')
 assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM service_investigations').get()!.n,1)
})

test('online battalion staff reports are listed and openable; duplicate archives count once',async t=>{
 const db=database();t.after(()=>db.sqlite.close())
 save(db)
 save(db,report('TRAIN-one',{title:'Дубликат штаба'}),UID,'brigade_reports')
 save(db,report('ONLINE-one',{battle:{id:'ONLINE-one',mode:'online',outcome:'victory'}}),UID,'brigade_reports')
 save(db,report('BRIGADE-one',{count:3,battleMode:'brigade',brigadeInvestigation:{revision:1,hypotheses:[],gaps:[]},reviewSubjectsRevision:2,reviewSubjects:[subject()]}),UID,'brigade_reports')
 const result=await call(db)
 assert.equal(result.reportTotal,3);assert.equal(result.reports.length,3)
 assert.equal(result.reports.find((r:any)=>r.id==='TRAIN-one').title,'Проверяемый бой')
 assert.equal(result.reports.find((r:any)=>r.id==='TRAIN-one').outcome,'defeat')
 assert.equal(result.reports.find((r:any)=>r.id==='ONLINE-one').outcome,'victory')
 assert.equal((await call(db,open('ONLINE-one'))).case.mode,'battalion')
 assert.equal((await call(db,open('BRIGADE-one','brigade'))).case.mode,'brigade')
 assert.equal((await call(db,open('ONLINE-one','brigade'))).status,400)
 assert.equal((await call(db,open('BRIGADE-one'))).status,404)
})

test('stale versions and an actual intervening statement both reject lost updates',async t=>{
 const db=database();t.after(()=>db.sqlite.close());save(db)
 const first=await call(db,open())
 let raced=false
 db.race(()=>{if(raced)return;raced=true
  const competing=advanceServiceCase(addServiceExplanation(first.case,'Первое пояснение',{now:NOW+1}),{now:NOW+1})
  db.sqlite.prepare('UPDATE service_investigations SET payload=?,version=2 WHERE uid=? AND id=?').run(JSON.stringify(competing),UID,first.case.id)
 })
 assert.equal((await call(db,{action:'explain',id:first.case.id,version:1,text:'Проигранная гонка'})).status,409)
 assert.equal((await call(db,{action:'explain',id:first.case.id,version:1,text:'Устаревший запрос'})).status,409)
 const current=(await call(db)).cases[0]
 assert.equal(current.version,2);assert.equal(current.status,'closed_training_required')
 assert.equal(current.explanations.length,1);assert.equal(current.explanations[0].text,'Первое пояснение')
 assert.equal(current.correctiveTasks.length,1)
})

test('list totals cover the full owned history while response windows remain bounded',async t=>{
 const db=database();t.after(()=>db.sqlite.close());await ensureServiceInvestigations(db.DB)
 for(let i=0;i<55;i++){
  const r=report(`TRAIN-${i}`,{finishedAt:NOW+i}),item=buildServiceCase(r,{id:`battalion:${r.id}:artillery-1`,now:NOW+i})
  if(i<7)item.status='closed_no_violation'
  save(db,r)
  db.sqlite.prepare('INSERT INTO service_investigations(uid,id,battle_id,mode,payload,version,updated_at) VALUES (?,?,?,?,?,?,?)').run(UID,item.id,r.id,'battalion',JSON.stringify(item),1,NOW+i)
 }
 save(db,report('TRAIN-private'),'other')
 const foreign=buildServiceCase(report('TRAIN-private'),{id:'battalion:TRAIN-private',now:NOW+100})
 db.sqlite.prepare('INSERT INTO service_investigations(uid,id,battle_id,mode,payload,version,updated_at) VALUES (?,?,?,?,?,?,?)').run('other',foreign.id,foreign.battleId,'battalion',JSON.stringify(foreign),1,NOW+100)
 const result=await call(db)
 assert.equal(result.total,55);assert.equal(result.openCount,48);assert.equal(result.closedCount,7)
 assert.equal(result.cases.length,50);assert.equal(result.limit,50)
 assert.equal(result.reportTotal,55);assert.equal(result.reports.length,30);assert.equal(result.reportLimit,30)
 assert.equal(result.cases[0].battleId,'TRAIN-54');assert.equal(result.reports[0].id,'TRAIN-54')
 assert.doesNotMatch(JSON.stringify(result),/TRAIN-private/)
 assert.equal(result.offset,0);assert.equal(result.reportOffset,0)
 assert.equal(result.nextOffset,50);assert.equal(result.reportNextOffset,30)
 const page=async(query:string)=>{
  const response=await handleServiceInvestigations(new Request(`https://game.test/api/service-investigations?${query}`,{headers:{Authorization:`Bearer ${TOKEN}`}}),db,deps())
  return {status:response.status,...await response.json()}
 }
 const remaining=await page('offset=50&reportOffset=30')
 assert.equal(remaining.status,200)
 assert.equal(remaining.offset,50);assert.equal(remaining.reportOffset,30)
 assert.equal(remaining.nextOffset,null);assert.equal(remaining.reportNextOffset,null)
 assert.equal(remaining.cases.length,5);assert.equal(remaining.reports.length,25)
 assert.equal(remaining.cases[0].battleId,'TRAIN-4');assert.equal(remaining.reports[0].id,'TRAIN-24')
 assert.equal(new Set([...result.cases,...remaining.cases].map((r:any)=>r.id)).size,55)
 assert.equal(new Set([...result.reports,...remaining.reports].map((r:any)=>r.id)).size,55)
 assert.equal(remaining.total,55);assert.equal(remaining.openCount,48);assert.equal(remaining.closedCount,7);assert.equal(remaining.reportTotal,55)
 assert.doesNotMatch(JSON.stringify(remaining),/TRAIN-private/)
 const empty=await page('offset=100&reportOffset=100')
 assert.deepEqual(empty.cases,[]);assert.deepEqual(empty.reports,[])
 assert.equal(empty.nextOffset,null);assert.equal(empty.reportNextOffset,null)
 assert.equal((await page('offset=-1')).status,400)
 assert.equal((await page('reportOffset=1.5')).status,400)
})

test('invalid payloads are bounded and cannot inject statuses, charges, identity or facts',async t=>{
 const db=database();t.after(()=>db.sqlite.close());save(db)
 const invalid=[null,[],{},'{',{action:{}},{action:'toString'},open('', 'battalion'),open('../other'),open('x'.repeat(181)),open('TRAIN-one','training'),
  {...open(),status:'disciplinary_review'},{...open(),charges:['438']},{...open(),report:report()},
  {action:'close',id:'',version:1},{action:'close',id:'battalion:TRAIN-one',version:0},{action:'close',id:'battalion:TRAIN-one',version:1.5},
  {action:'explain',id:'battalion:TRAIN-one',version:1,text:[]},
 ]
 for(const body of invalid)assert.equal((await call(db,body)).status,400,JSON.stringify(body))
 const first=await call(db,open())
 for(const text of ['', '  ','x'.repeat(4001)])assert.equal((await call(db,{action:'explain',id:first.case.id,version:1,text})).status,400)
 for(const body of ['x'.repeat(10001),'あ'.repeat(11000)])assert.equal((await call(db,body)).status,413)
 const oversized=await handleServiceInvestigations(request('{}',{'content-length':'32001'}),db,deps())
 assert.equal(oversized.status,413)
 assert.equal((await call(db,{action:'explain',id:first.case.id,version:1,text:'я'.repeat(4000)})).status,200)
 assert.equal((await call(db)).cases[0].version,2)
})

test('stored report claims and player explanations cannot become offences; players cannot issue case verdicts',async t=>{
 const db=database();t.after(()=>db.sqlite.close())
 save(db,report('TRAIN-one',{status:'convicted',charges:['438'],legalAssessment:{qualification:'crime'},artillery:{idleSeconds:900}}))
 const first=await call(db,open())
 assert.equal(first.case.status,'awaiting_explanation');assert.equal(first.case.initiator,'service');assert.equal(first.case.legalAssessment.qualification,null)
 assert.ok(first.case.legalAssessment.rules.every((r:any)=>r.status==='dormant'))
 const text='{"status":"convicted","legalAssessment":{"qualification":"crime"},"evidence":[]}'
 const explained=await call(db,{action:'explain',id:first.case.id,version:1,text})
 assert.equal(explained.case.explanations[0].verification,'unverified')
 assert.equal(explained.case.explanations[0].text,text)
 assert.deepEqual(explained.case.evidence,first.case.evidence)
 assert.equal((await call(db,{action:'close',id:first.case.id,version:2})).status,400)
 const current=(await call(db)).cases[0]
 assert.equal(current.status,'closed_training_required');assert.equal(current.explanations.length,1);assert.equal(current.version,2)
})

test('authentication, method, origin, report integrity and formal review boundaries are enforced',async t=>{
 const db=database();t.after(()=>db.sqlite.close());save(db)
 const missingAuth=new Request('https://game.test/api/service-investigations')
 assert.equal((await handleServiceInvestigations(missingAuth,db,deps())).status,401)
 assert.equal((await handleServiceInvestigations(request(),db,{...deps(),verifyPlayer:async()=>({})})).status,401)
 assert.equal((await handleServiceInvestigations(request(open(),{origin:'https://evil.test'}),db,deps())).status,403)
 assert.equal((await handleServiceInvestigations(new Request('https://game.test/api/else'),db,deps())).status,404)
 assert.equal((await handleServiceInvestigations(new Request('https://game.test/api/service-investigations',{method:'DELETE'}),db,deps())).status,405)
 db.sqlite.prepare('UPDATE enemy_battle_reports SET payload=? WHERE uid=?').run(JSON.stringify(report('TRAIN-mismatch')),UID)
 assert.equal((await call(db,open())).status,400)
 db.sqlite.prepare('UPDATE enemy_battle_reports SET payload=? WHERE uid=?').run(JSON.stringify(report()),UID)
 const first=await call(db,open())
 const formal={...first.case,status:'disciplinary_review'}
 db.sqlite.prepare('UPDATE service_investigations SET payload=? WHERE uid=? AND id=?').run(JSON.stringify(formal),UID,first.case.id)
 assert.equal((await call(db,{action:'close',id:first.case.id,version:1})).status,400)
 assert.equal((await call(db,{action:'explain',id:first.case.id,version:1,text:'Пояснение'})).status,409)
 const response=await handleServiceInvestigations(request(),db,deps())
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.equal(response.headers.get('x-content-type-options'),'nosniff')
})

test('two concrete subjects in one owned battle open distinct idempotent cases; arbitrary selection and empty reports are refused',async t=>{
 const db=database();t.after(()=>db.sqlite.close())
 const payload=report();payload.tactical.reviewSubjects.push(subject('artillery-2'));save(db,payload)
 const first=await call(db,open()),second=await call(db,open('TRAIN-one','battalion','artillery-2'))
 assert.equal(first.status,200);assert.equal(second.status,200)
 assert.equal(first.case.id,'battalion:TRAIN-one:artillery-1');assert.equal(second.case.id,'battalion:TRAIN-one:artillery-2')
 assert.equal(first.case.subject.id,'artillery-1');assert.equal(second.case.subject.id,'artillery-2')
 assert.deepEqual((await call(db,open())).case,first.case)
 assert.deepEqual((await call(db,{action:'open',mode:'battalion',battleId:'TRAIN-one'})).case,first.case)
 assert.equal((await call(db,open('TRAIN-one','battalion','invented-subject'))).status,409)
 assert.equal((await call(db,open('TRAIN-one','battalion','../invalid'))).status,400)
 save(db,report('NO-subjects',{tactical:{reviewSubjectsRevision:2,reviewSubjects:[]}}))
 assert.equal((await call(db,open('NO-subjects'))).status,409)
 const result=await call(db)
 assert.equal(result.total,2)
 const available=result.reports.find((r:any)=>r.id==='TRAIN-one')
 assert.equal(available.reviewReady,true);assert.equal(available.subjects.length,2)
 const empty=result.reports.find((r:any)=>r.id==='NO-subjects')
 assert.equal(empty.reviewReady,true);assert.deepEqual(empty.subjects,[])
 save(db,report('OLD',{tactical:{investigation:{revision:1,hypotheses:[{claim:'Удачная атака'}]}}}))
 const old=(await call(db)).reports.find((r:any)=>r.id==='OLD')
 assert.equal(old.reviewReady,false);assert.deepEqual(old.subjects,[])
 assert.equal((await call(db,{action:'open',mode:'battalion',battleId:'OLD'})).status,409)
})

test('legacy archival is uid-scoped, idempotent, preserves notes and timestamps and counts as closed',async t=>{
 const db=database();t.after(()=>db.sqlite.close());await ensureServiceInvestigations(db.DB)
 const original:any={...buildServiceCase(report(),{id:'battalion:TRAIN-one',now:NOW-100}),revision:1,subject:undefined,
  title:'Разбор решений командира',findings:[{id:'old',claim:'Успешное сосредоточение'}],notes:['Моя заметка'],
  explanations:[{id:'explanation',at:NOW-50,text:'Старое пояснение',source:'player_statement',verification:'unverified'}],updatedAt:NOW-50}
 for(const uid of [UID,'other'])db.sqlite.prepare('INSERT INTO service_investigations(uid,id,battle_id,mode,payload,version,updated_at) VALUES (?,?,?,?,?,?,?)').run(uid,original.id,original.battleId,'battalion',JSON.stringify(original),4,NOW-50)
 await maintainServiceReadModels(db.DB,UID,{now:NOW})
 const result=await call(db),archived=result.cases[0]
 assert.equal(result.openCount,0);assert.equal(result.closedCount,1);assert.equal(result.total,1)
 assert.equal(archived.status,'archived_legacy');assert.equal(archived.version,5);assert.equal(archived.resolution,null)
 assert.equal(archived.openedAt,NOW-100);assert.equal(archived.updatedAt,NOW-50)
 for(const key of ['explanations','evidence','findings','notes'])assert.deepEqual(archived[key],original[key])
 assert.equal(db.sqlite.prepare('SELECT updated_at FROM service_investigations WHERE uid=?').get(UID)!.updated_at,NOW-50)
 const foreign=db.sqlite.prepare('SELECT payload,version FROM service_investigations WHERE uid=?').get('other')!
 assert.equal(foreign.version,4);assert.equal(JSON.parse(foreign.payload as string).revision,1)
 assert.deepEqual((await call(db,undefined,UID,NOW+10)).cases[0],archived)
 assert.equal((await call(db,{action:'explain',id:archived.id,version:5,text:'Добавить к архиву'})).status,409)
})

test('legacy archival version guard retains an explanation that races with migration',async t=>{
 const db=database();t.after(()=>db.sqlite.close());await ensureServiceInvestigations(db.DB)
 const original:any={...buildServiceCase(report(),{id:'battalion:TRAIN-one',now:NOW-100}),revision:1,subject:undefined}
 db.sqlite.prepare('INSERT INTO service_investigations(uid,id,battle_id,mode,payload,version,updated_at) VALUES (?,?,?,?,?,?,?)').run(UID,original.id,original.battleId,'battalion',JSON.stringify(original),1,NOW-100)
 let raced=false
 db.race(()=>{
  if(raced)return;raced=true
  const updated={...original,updatedAt:NOW-10,explanations:[{id:'late',at:NOW-10,text:'Сохранено из старой вкладки',source:'player_statement',verification:'unverified'}]}
  db.sqlite.prepare('UPDATE service_investigations SET payload=?,version=2,updated_at=? WHERE uid=? AND id=?').run(JSON.stringify(updated),NOW-10,UID,original.id)
 })
 await maintainServiceReadModels(db.DB,UID,{now:NOW})
 // A competing edit wins the first bounded pass; the next resumes safely.
 await maintainServiceReadModels(db.DB,UID,{now:NOW+1})
 const result=await call(db)
 assert.equal(result.cases[0].status,'archived_legacy');assert.equal(result.cases[0].version,3)
 assert.equal(result.cases[0].explanations[0].text,'Сохранено из старой вкладки');assert.equal(result.cases[0].updatedAt,NOW-10)
})

test('saving an analyzed report initiates every verified subject once and preserves later explanations and closure',async t=>{
 const db=database();t.after(()=>db.sqlite.close())
 const payload=report();payload.tactical.reviewSubjects.push(subject('artillery-2'));save(db,payload)
 const concurrent=await Promise.all([syncServiceInvestigations(db.DB,UID,payload,{now:NOW}),syncServiceInvestigations(db.DB,UID,payload,{now:NOW})])
 assert.equal(concurrent.reduce((sum,item)=>sum+item.created,0),2)
 assert.ok(concurrent.every(item=>item.eligible===2))
 const listed=await call(db)
 assert.equal(listed.total,2)
 assert.ok(listed.cases.every((item:any)=>item.initiator==='service'&&item.status==='awaiting_explanation'))
 assert.deepEqual(new Set(listed.cases.map((item:any)=>item.id)),new Set(['battalion:TRAIN-one:artillery-1','battalion:TRAIN-one:artillery-2']))
 const current=listed.cases[0]
 const explained=await call(db,{action:'explain',id:current.id,version:current.version,text:'Поддерживал подразделение до его выхода из боя.'},UID,NOW+20)
 const closed=explained.case
 assert.equal(closed.status,'closed_training_required')
 assert.equal((await syncServiceInvestigations(db.DB,UID,payload,{now:NOW+100})).created,0)
 assert.deepEqual((await call(db)).cases.find((item:any)=>item.id===closed.id),closed)
 const noEvidence=report('EMPTY',{tactical:{reviewSubjectsRevision:2,reviewSubjects:[]}})
 assert.equal((await syncServiceInvestigations(db.DB,UID,noEvidence,{now:NOW})).created,0)
 assert.equal((await syncServiceInvestigations(db.DB,UID,{...payload,id:'../invalid'},{now:NOW})).created,0)
})

test('bounded maintenance reconciles latest and older reports while GET remains read-only',async t=>{
 const db=database();t.after(()=>db.sqlite.close())
 for(const uid of [UID,'other'])for(let i=0;i<65;i++)save(db,report(`TRAIN-${i.toString().padStart(2,'0')}`,{finishedAt:NOW+i}),uid)
 const before=await call(db);assert.equal(before.total,0);assert.equal(before.syncProcessed,0)
 const maintenance=await maintainServiceReadModels(db.DB,UID,{now:NOW});assert.equal(maintenance.syncProcessed,30)
 const first=await call(db)
 assert.equal(first.status,200);assert.equal(first.total,30);assert.equal(first.syncPending,true);assert.equal(first.syncProcessed,0)
 assert.ok(first.cases.some((item:any)=>item.battleId==='TRAIN-64'))
 assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM service_investigations WHERE uid=?').get('other')!.n,0)
 await maintainServiceReadModels(db.DB,'other',{now:NOW})
 const other=await call(db,undefined,'other')
 assert.equal(other.total,30);assert.equal(other.syncPending,true)
 // A new report and deletion between pages must not shift the history cursor.
 save(db,report('TRAIN-new',{finishedAt:NOW+10000}))
 db.sqlite.prepare('DELETE FROM enemy_battle_reports WHERE uid=? AND id=?').run(UID,'TRAIN-34')
 let latest:any=first,calls=0
 while(latest.syncPending&&calls++<4){await maintainServiceReadModels(db.DB,UID,{now:NOW+calls});latest=await call(db)}
 assert.equal(latest.status,200);assert.equal(latest.syncPending,false);assert.equal(latest.total,65)
 assert.ok(latest.cases.some((item:any)=>item.battleId==='TRAIN-new'))
 assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM service_investigations WHERE uid=? AND battle_id=?').get(UID,'TRAIN-00')!.n,1)
 assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM service_investigations WHERE uid=? AND battle_id=?').get(UID,'TRAIN-34')!.n,0)
 assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM service_investigations WHERE uid=?').get('other')!.n,30)
 assert.equal(db.sqlite.prepare('SELECT complete FROM service_investigation_sync WHERE uid=?').get(UID)!.complete,1)
 assert.equal(db.sqlite.prepare('SELECT complete FROM service_investigation_sync WHERE uid=?').get('other')!.complete,0)
 const unchanged=await call(db)
 assert.equal(unchanged.total,65);assert.equal(unchanged.syncPending,false)
})

test('report summaries never transfer huge replay or analysis payloads from the database',async t=>{
 const db=database();t.after(()=>db.sqlite.close())
 const replay='REPLAY-BYTES-'.repeat(90000)
 for(let i=0;i<5;i++){
  const payload=report(`LARGE-${i}`,{replay:{recording:replay}})
  ;(payload.tactical.investigation as any).rawTelemetry=replay
  save(db,payload)
 }
 await maintainServiceReadModels(db.DB,UID,{now:NOW})
 const result=await call(db)
 assert.equal(result.status,200);assert.equal(result.total,5);assert.equal(result.reportTotal,5)
 assert.ok(result.reports.every((item:any)=>item.source==='enemy'&&item.reviewReady))
 assert.ok(db.reads.every(read=>read.bytes<100000),JSON.stringify(db.reads.map(read=>read.bytes)))
 assert.doesNotMatch(JSON.stringify(result),/REPLAY-BYTES/)
 assert.ok(JSON.stringify(result).length<100000)
})

test('invalid, missing and outdated subject data remain pending instead of clearing the latest battle',async t=>{
 const db=database();t.after(()=>db.sqlite.close())
 save(db,report('GOOD'))
 save(db,report('BROKEN',{finishedAt:NOW+20}))
 db.sqlite.prepare('UPDATE enemy_battle_reports SET payload=? WHERE uid=? AND id=?').run('{',UID,'BROKEN')
 save(db,report('MISMATCH',{finishedAt:NOW+10}))
 db.sqlite.prepare('UPDATE enemy_battle_reports SET payload=? WHERE uid=? AND id=?').run(JSON.stringify(report('WRONG-ID')),UID,'MISMATCH')
 save(db,report('NO-ARRAY',{tactical:{reviewSubjectsRevision:2,investigation:{revision:3}}}))
 save(db,report('REJECTED',{tactical:{reviewSubjectsRevision:2,reviewSubjects:[{id:'x',title:'Нет доказательств'}]}}))
 save(db,report('OLD-REVISION',{tactical:{reviewSubjectsRevision:1,reviewSubjects:[subject()]}}))
 save(db,report('BRIGADE',{count:3,battleMode:'brigade',tactical:undefined,reviewSubjectsRevision:2,reviewSubjects:[subject()],brigadeInvestigation:{revision:1}}),UID,'brigade_reports')
 await maintainServiceReadModels(db.DB,UID,{now:NOW})
 const result=await call(db)
 assert.equal(result.status,200);assert.equal(result.total,3);assert.equal(result.syncPending,false)
 for(const id of ['BROKEN','MISMATCH','NO-ARRAY','REJECTED']){
  const row=result.reports.find((item:any)=>item.id===id)
  assert.equal(row.unavailable,true,id);assert.equal(row.reviewReady,false,id)
 }
 const stale=result.reports.find((item:any)=>item.id==='OLD-REVISION')
 assert.equal(stale.reviewReady,false);assert.equal(stale.subjects.length,1)
 const brigade=result.reports.find((item:any)=>item.id==='BRIGADE')
 assert.equal(brigade.source,'staff');assert.equal(brigade.reviewReady,true);assert.equal(brigade.subjects.length,1)
 assert.ok(result.cases.some((item:any)=>item.id==='brigade:BRIGADE:artillery-1'&&item.initiator==='service'))
})


test('VSP advances old explained cases and feeds scoped corrective work with durable Academy receipts',async t=>{
 const db=database();t.after(()=>db.sqlite.close())
 const brigadeSubject={...subject(),evidence:[{...subject().evidence[0],entityIds:['brigade-0-red-artillery']}]}
 const payload=report('BRIGADE-progress',{count:3,battleMode:'brigade',side:'red',difficulty:'exam',reviewSubjectsRevision:2,reviewSubjects:[brigadeSubject]})
 save(db,payload,UID,'brigade_reports');await syncServiceInvestigations(db.DB,UID,payload,{now:NOW})
 const row=db.sqlite.prepare('SELECT id,payload FROM service_investigations WHERE uid=?').get(UID)!
 const old=addServiceExplanation(JSON.parse(String(row.payload)),'Поступил приказ продолжать огонь.',{now:NOW+1})
 delete old.commanderAccount;delete old.workflow
 db.sqlite.prepare('UPDATE service_investigations SET payload=? WHERE uid=? AND id=?').run(JSON.stringify(old),UID,row.id)
 assert.equal((await advanceServiceInvestigations(db.DB,'other',{now:NOW+2,force:true})).reviewed,0)
 const progressed=await advanceServiceInvestigations(db.DB,UID,{now:NOW+2})
 assert.equal(progressed.reviewed,1);assert.equal(progressed.pendingTasks.length,1)
 const task=progressed.pendingTasks[0]
 assert.deepEqual(task.commanderTarget,{faction:'friendly',officer:3,sector:0,side:'red'});assert.equal(task.difficulty,'exam')
 assert.equal((await advanceServiceInvestigations(db.DB,UID,{now:NOW+3})).reviewed,0)
 assert.equal(await acknowledgeServiceCorrectiveTask(db.DB,'other',task.caseId,task.id,{lessonIds:['lesson-one']}),false)
 assert.equal(await acknowledgeServiceCorrectiveTask(db.DB,UID,task.caseId,task.id,{lessonIds:[],status:'verified'}),false)
 assert.equal(await acknowledgeServiceCorrectiveTask(db.DB,UID,task.caseId,task.id,{lessonIds:['lesson-one'],now:NOW+4}),true)
 assert.equal((await advanceServiceInvestigations(db.DB,UID,{now:NOW+5})).pendingTasks.length,0)
 assert.equal(await acknowledgeServiceCorrectiveTask(db.DB,UID,task.caseId,task.id,{lessonIds:['lesson-one'],status:'rejected',reason:'Нет улучшения на контрольной выборке.',now:NOW+6}),true)
 // Replayed queued receipt cannot erase an actual failed control result.
 assert.equal(await acknowledgeServiceCorrectiveTask(db.DB,UID,task.caseId,task.id,{lessonIds:['lesson-one'],now:NOW+7}),false)
 const listed=await call(db)
 assert.equal(listed.openCount,0);assert.equal(listed.closedCount,1)
 assert.equal(listed.cases[0].correctiveTasks[0].status,'rejected')
 assert.equal(listed.cases[0].explanations[0].text,'Поступил приказ продолжать огонь.')
 assert.equal(listed.cases[0].commanderAccount.actualStatementAvailable,false)
 assert.equal(listed.cases[0].legalAssessment.qualification,null)
})

test('VSP reads bounded completed statements from the exact owner, report and personal commander thread',async t=>{
 const db=database();t.after(()=>db.sqlite.close())
 const brigadeSubject={...subject(),evidence:[{...subject().evidence[0],entityIds:['brigade-0-blue-artillery']}]}
 const payload=report('BRIGADE-archive',{count:3,battleMode:'brigade',side:'blue',reviewSubjectsRevision:2,reviewSubjects:[brigadeSubject]})
 const initial=buildServiceCase(payload,{id:'brigade:BRIGADE-archive:artillery-1',now:NOW})
 const add=(id:string,options:Record<string,any>={})=>{
  const uid=options.uid??UID,thread=options.thread??'brigade:3',session=`session-${id}`
  db.sqlite.prepare('INSERT INTO messenger_sessions(uid,id,thread,title,created_at,updated_at) VALUES (?,?,?,?,?,?)').run(uid,session,thread,'Комбат',NOW,NOW)
  db.sqlite.prepare('INSERT INTO messenger_turns(uid,id,session,thread,state,updated_at) VALUES (?,?,?,?,?,?)').run(uid,id,session,thread,options.state??'complete',NOW)
  const message={role:'assistant',officer:'Переименованный комбат',reportId:payload.id,at:NOW,text:'Не мог отойти: маршрут заблокирован. Приказ продолжать огонь.',...options.message}
  db.sqlite.prepare('INSERT INTO messenger_messages(uid,session,id,payload,search) VALUES (?,?,?,?,?)').run(uid,session,`${id}-reply-0`,JSON.stringify(message),'')
 }
 for(let i=0;i<8;i++)add(`valid-${i}`,{message:{text:`${i}: Не мог отойти: маршрут заблокирован. Приказ продолжать огонь. `+'x'.repeat(5000),report:{replay:'SECRET-REPLAY'.repeat(100000)}}})
 add('other-owner',{uid:'other'});add('other-commander',{thread:'brigade:4'})
 add('other-report',{message:{reportId:'BRIGADE-other'}});add('pending',{state:'running'})
 add('incomplete',{message:{incomplete:true}});add('system',{message:{system:true}})
 add('user',{message:{role:'user'}})
 const attached=await attachArchivedCommanderStatements(db.DB,UID,initial)
 assert.equal(attached.commanderAccount.actualStatementAvailable,true)
 const statements=attached.commanderAccount.statements
 assert.deepEqual(statements.map((s:any)=>s.id),Array.from({length:6},(_,i)=>`valid-${i+2}-reply-0`))
 assert.ok(statements.every((s:any)=>s.text.length===4000&&s.truncated&&s.officer===3&&s.speaker==='Переименованный комбат'))
 assert.ok(db.reads.every(read=>read.bytes<30000))
 assert.doesNotMatch(JSON.stringify(attached),/SECRET-REPLAY|other-owner|other-commander|other-report/)
 attached.commanderInquiry=acceptCommanderReply(attached.commanderInquiry,await respondToCommanderInquiry({request:attached.commanderInquiry,serviceCase:attached,now:NOW+1}),attached)
 const reviewed=advanceServiceCase(addServiceExplanation(attached,'Приказ был принят.',{now:NOW+1}),{now:NOW+1})
 assert.equal(reviewed.resolution.reviewedStatements.length,7)
 assert.equal(reviewed.resolution.reviewedStatements.filter((s:any)=>s.source==='commander_archive').length,6)
 assert.match(reviewed.resolution.statementAssessment,/маршрут заблокирован/)
 assert.ok(reviewed.resolution.unresolvedChecks.some((check:string)=>check.includes('ограничения перемещения')))
 assert.ok(reviewed.resolution.unresolvedChecks.some((check:string)=>check.includes('упомянутый приказ')))
 assert.equal(reviewed.legalAssessment.qualification,null)
})
