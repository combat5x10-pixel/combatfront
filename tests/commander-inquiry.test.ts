import assert from 'node:assert/strict'
import {test} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {buildServiceCase,addServiceExplanation,advanceServiceCase} from '../shared/service-investigations.mjs'
import {respondToCommanderInquiry,acceptCommanderReply} from '../shared/commander-inquiry.mjs'
import {syncServiceInvestigations,advanceServiceInvestigations,advanceCommanderInquiry} from '../server/service-investigations.mjs'

const subject={id:'gun-loss',kind:'artillery_loss',title:'РО-04: потеря орудия',summary:'Орудие получило повторные попадания.',action:'Принято 7 команд комбата; приказов на смену позиции: 0.',consequence:'Орудие потеряно в 1:35.',opportunity:'Доступность выхода не записана.',question:'Почему позиция не менялась после первого попадания?',startSeconds:60,endSeconds:95,evidence:[{id:'gun-damage',kind:'artillery_damage_sequence',seconds:60,endSeconds:95,entityIds:['brigade-0-blue-artillery'],eventIds:['loss-1'],description:'Повторное попадание уничтожило орудие.',scope:'own-side-episode'}],checks:['Был ли выход проходим в момент первого повреждения?']}
const report={id:'BR-inquiry',count:3,battleMode:'brigade',side:'blue',difficulty:'exam',reviewSubjectsRevision:2,reviewSubjects:[subject]}
function database(){
 const sqlite=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync(`drizzle/${file}`,'utf8'))
 const db={prepare(sql:string){let values:any[]=[];return {bind(...v:any[]){values=v;return this},async first(){return sqlite.prepare(sql).get(...values)??null},async all(){return {results:sqlite.prepare(sql).all(...values)}},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...values).changes)}}}}}}
 const read=()=>{const r=sqlite.prepare('SELECT payload FROM service_investigations WHERE uid=?').get('owner');return r?JSON.parse(String(r.payload)):null}
 return {sqlite,db,read}
}

test('addressed controller request must receive a real handler response before conclusion',async t=>{
 const {sqlite,db,read}=database();t.after(()=>sqlite.close())
 await syncServiceInvestigations(db,'owner',report,{now:100})
 let calls=0
 const first=read();assert.equal(first.commanderInquiry.state,'pending');assert.equal(first.commanderInquiry.commanderId,'friendly:3')
 const result=await advanceServiceInvestigations(db,'owner',{now:101,force:true,responder:async(input:any)=>{
  calls++;assert.equal(read().commanderInquiry.state,'delivering');assert.equal(read().resolution,null)
  return respondToCommanderInquiry(input)
 }})
 const saved=read();assert.equal(calls,1);assert.equal(saved.commanderInquiry.state,'answered');assert.equal(saved.status,'closed_training_required')
 assert.equal(saved.commanderInquiry.response.source,'controller_audit')
 assert.equal(saved.commanderInquiry.response.answers.find((a:any)=>a.questionId==='decision').status,'unknown')
 assert.equal(saved.commanderAccount.actualStatementAvailable,false)
 assert.equal(result.pendingTasks[0].obligation.commanderId,'friendly:3')
 assert.equal(result.pendingTasks[0].obligation.difficulty,'exam')
 assert.equal(result.pendingTasks[0].obligation.acknowledgedAt,101)
 assert.equal(saved.correctiveTasks[0].status,'pending')
 await advanceServiceInvestigations(db,'owner',{now:102,force:true,responder:async()=>{throw new Error('must not repeat')}})
 assert.deepEqual(read(),saved)
})

test('failed delivery is visible, cannot close a case, and retries same request after backoff',async t=>{
 const {sqlite,db,read}=database();t.after(()=>sqlite.close())
 await syncServiceInvestigations(db,'owner',report,{now:100})
 let calls=0
 await advanceServiceInvestigations(db,'owner',{now:101,force:true,responder:async()=>{calls++;throw new Error('Controller unavailable')}})
 const failed=read();assert.equal(failed.commanderInquiry.state,'error');assert.equal(failed.resolution,null)
 assert.equal(failed.commanderInquiry.error,'Controller unavailable')
 await advanceServiceInvestigations(db,'owner',{now:102,force:true,responder:async()=>{calls++;throw new Error('too early')}})
 assert.equal(calls,1)
 await advanceServiceInvestigations(db,'owner',{now:60102,force:true})
 const saved=read();assert.equal(saved.commanderInquiry.state,'answered');assert.equal(saved.commanderInquiry.id,failed.commanderInquiry.id)
 assert.equal(saved.commanderInquiry.attempts,2);assert.equal(saved.correctiveTasks[0].status,'pending')
})

test('old closed case receives inquiry supplement without rewriting verdict or player statement',async t=>{
 const {sqlite,db,read}=database();t.after(()=>sqlite.close())
 await syncServiceInvestigations(db,'owner',report,{now:100})
 const old=read();delete old.commanderInquiry
 const closed=advanceServiceCase(addServiceExplanation(old,'Не заметил попадания.',{now:200}),{now:201})
 sqlite.prepare('UPDATE service_investigations SET payload=? WHERE uid=?').run(JSON.stringify(closed),'owner')
 await advanceServiceInvestigations(db,'owner',{now:300})
 const saved=read();assert.deepEqual(saved.resolution,closed.resolution);assert.deepEqual(saved.explanations,closed.explanations)
 assert.equal(saved.supplementalReview.at,300);assert.equal(saved.commanderInquiry.response.commanderId,'friendly:3')
 assert.equal(saved.correctiveTasks[0].obligation.acknowledgedAt,300)
})

test('paused VSP and another account cannot invoke or attach a reply',async t=>{
 const {sqlite,db,read}=database();t.after(()=>sqlite.close())
 await syncServiceInvestigations(db,'owner',report,{now:100});const initial=read()
 assert.equal((await advanceServiceInvestigations(db,'owner',{now:101,enabled:false,responder:async()=>{throw new Error('must not run')}})).paused,true)
 assert.equal((await advanceCommanderInquiry(db,'other',initial.id,{now:101})).changed,false)
 assert.deepEqual(read(),initial)
})

test('responder rejects another recipient and acceptance refuses cross-case results',async()=>{
 const item=buildServiceCase(report,{id:'brigade:BR-inquiry:gun-loss',now:100})
 const request=item.commanderInquiry!
 await assert.rejects(respondToCommanderInquiry({request:{...request,commanderId:'friendly:4'},serviceCase:item,now:101}),/Адресат/)
 const response=await respondToCommanderInquiry({request,serviceCase:item,now:101})
 assert.throws(()=>acceptCommanderReply(request,{...response,battleId:'other'},item),/не соответствует/)
 assert.throws(()=>acceptCommanderReply(request,{...response,answers:response.answers.map(a=>a.questionId==='actions'?{...a,evidenceIds:['invented']}:a)},item),/неподтверждённая/)
 assert.equal(advanceServiceCase(addServiceExplanation(item,'Видел удар.',{now:101}),{force:true,now:102}).resolution,null)
})

test('conclusion distinguishes executed evacuation, objective constraints and absent historical reasons',async()=>{
 for(const [reason,decision,expected] of [
  ['evacuate_exposed','move','evacuation_started'],['suppressed','blocked','command_unavailable'],
  ['no_observed_route','blocked','observed_route_unavailable'],['engine_rejected','blocked','command_rejected'],
  ['relieve_contact','cover','cover_dispatched'],
 ] as const){
  const trace={...subject.evidence[0],id:'decision-70',kind:'controller_artillery_decision',seconds:70,endSeconds:70,description:`Решение контроллера: ${reason}.`,controllerDecision:{seconds:70,decision,reason,hp:4,suppressed:reason==='suppressed',moving:decision==='move',redeploySeconds:0}}
  const item=buildServiceCase({...report,reviewSubjects:[{...subject,evidence:[...subject.evidence,trace]}]},{id:'brigade:BR-inquiry:gun-loss',now:100})
  item.commanderInquiry=acceptCommanderReply(item.commanderInquiry!,await respondToCommanderInquiry({request:item.commanderInquiry!,serviceCase:item,now:101}),item)
  const resolved=advanceServiceCase(item,{now:102,force:true})
  assert.ok(resolved.resolution!.controllerAssessment!.findings.some(f=>f.kind===expected))
  assert.ok(resolved.findings.some(f=>f.evidenceIds.includes('decision-70')&&f.status==='supported'))
  assert.ok(resolved.plan.some(p=>p.status==='available'&&p.evidenceIds.includes('decision-70')))
  assert.equal(resolved.correctiveTasks![0].status,'pending')
  assert.match(resolved.resolution!.reason,/личная вина не установлены/)
 }
 const historical=buildServiceCase(report,{now:100});historical.commanderInquiry=acceptCommanderReply(historical.commanderInquiry!,await respondToCommanderInquiry({request:historical.commanderInquiry!,serviceCase:historical,now:101}),historical)
 const resolved=advanceServiceCase(historical,{now:102,force:true})
 assert.equal(resolved.resolution!.controllerAssessment!.findings.length,0)
 assert.match(resolved.resolution!.controllerAssessment!.summary,/нет причин решений/)
 assert.equal(resolved.resolution!.factualConclusion,'insufficient_evidence')
})

test('factual conclusion separates executable order breach, proven compliance and insufficient order evidence',async()=>{
 for(const [execution,feasibility,coverage,constraints,expected] of [
  ['not_executed','available','complete',[],'order_breach_supported'],
  ['executed','available','complete',[],'no_violation'],
  ['not_executed','blocked','complete',['Орудие подавлено весь доступный интервал.'],'no_violation'],
  ['not_executed','unknown','complete',[],'insufficient_evidence'],
  ['not_executed','available','partial',[],'insufficient_evidence'],
  ['not_executed','available','complete',['Записано ограничение, требующее проверки.'],'insufficient_evidence'],
 ] as const){
  const order={...subject.evidence[0],id:'order-audit',kind:'order_execution_audit',orderExecution:{source:'engine_order_audit',issuedBy:'brigade',orderId:'move-1',commanderId:'friendly:3',issuedAt:61,acknowledgedAt:62,deadlineAt:90,action:'artillery_relocate',feasibility,execution,coverage,constraints:[...constraints]}}
  const item=buildServiceCase({...report,reviewSubjects:[{...subject,evidence:[...subject.evidence,order]}]},{now:100})
  item.commanderInquiry=acceptCommanderReply(item.commanderInquiry!,await respondToCommanderInquiry({request:item.commanderInquiry!,serviceCase:item,now:101}),item)
  const resolved=advanceServiceCase(item,{now:102,force:true})
  assert.equal(resolved.resolution!.factualConclusion,expected)
  assert.equal(resolved.correctiveTasks!.length,expected==='no_violation'?0:1)
  assert.equal(resolved.legalAssessment.automaticSanctions,false)
  assert.match(item.commanderInquiry.response!.limitation,/не личное пояснение/)
 }
})

test('an unacknowledged or other commander order cannot establish a personal breach',async()=>{
 for(const override of [{commanderId:'friendly:4'},{acknowledgedAt:null},{source:'player_claim'},{deadlineAt:200},{constraints:null}]){
  const order={...subject.evidence[0],id:'order-audit',kind:'order_execution_audit',orderExecution:{source:'engine_order_audit',issuedBy:'brigade',orderId:'move-1',commanderId:'friendly:3',issuedAt:61,acknowledgedAt:62,deadlineAt:90,action:'artillery_relocate',feasibility:'available',execution:'not_executed',coverage:'complete',constraints:[],...override}}
  const item=buildServiceCase({...report,reviewSubjects:[{...subject,evidence:[...subject.evidence,order]}]},{now:100})
  item.commanderInquiry=acceptCommanderReply(item.commanderInquiry!,await respondToCommanderInquiry({request:item.commanderInquiry!,serviceCase:item,now:101}),item)
  const resolved=advanceServiceCase(item,{now:102,force:true});assert.equal(resolved.resolution!.factualConclusion,'insufficient_evidence')
 }
})
