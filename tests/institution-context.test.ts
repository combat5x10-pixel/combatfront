import test from 'node:test'
import assert from 'node:assert/strict'
import {institutionReportEvidence,institutionContext} from '../server/institution-context.mjs'
import {institutionalDialogue} from '../server/institutional-dialogue.mjs'
import {aiEvidence} from '../server/ai-router'

const size=(value:any)=>Buffer.byteLength(JSON.stringify(value))
function report(id='brigade-single'){
 const samples=Array.from({length:900},(_,seconds)=>({seconds,blue:seconds===445?350:190,red:seconds>450?40:220,blueLosses:0,redLosses:seconds>450?180:0}))
 return {id,battleMode:'brigade',count:9,side:'blue',title:'Поражение бригады',finishedAt:1800000000000,durationSeconds:899,
  conclusion:'Потеря артиллерии в РО-05 открыла противнику путь к базе.',
  sectors:Array.from({length:9},(_,sector)=>({sector,live:20+sector,casualties:sector*3,received:10,commands:14,artilleryLost:sector===4})),
  strengthTimeline:{revision:1,scope:'total-troops',samples,startSeconds:0,endSeconds:899,coverage:{complete:true,notes:[],gaps:[]},moments:[]},
  brigadeInvestigation:{revision:3,mainHypothesisId:'artillery-main',hypotheses:[{id:'artillery-main',status:'supported',claim:'Орудие осталось под повторными ударами',evidenceIds:['hit-proof'],counterEvidenceIds:['escape-blocked'],missingEvidence:['Причина отсутствия приказа неизвестна']}],evidence:[{id:'hit-proof',description:'Два попадания по неподвижному орудию',eventIds:['hit-1','hit-2']},{id:'escape-blocked',description:'Свободный маршрут отхода не подтверждён',eventIds:['route-1']}],episodes:[]},
  reviewSubjectsRevision:2,reviewSubjects:[{id:'gun-review',kind:'artillery_loss',title:'Орудие оставлено под огнём',startSeconds:120,endSeconds:145,evidence:[{id:'gun-hit',eventIds:['hit-1'],description:'Попадание в прежнюю позицию'}]}],
  insights:Array.from({length:120},(_,i)=>({id:'insight-'+i,sector:i%9,observation:'Наблюдение по журналу: огонь, движение, потери. '.repeat(100)})),
  operationAnalysis:{operations:Array.from({length:32},(_,i)=>({id:'operation-'+i,sector:i%9,timeline:Array.from({length:32},(_,second)=>({seconds:second,label:'Подробности перемещения отдельной группы. '.repeat(80)}))}))},
  replay:{frames:[{private:'RAW_REPLAY_MUST_NOT_APPEAR'}]}}
}
function mock(){
 const calls:any[]=[]
 const env={OPENAI_API_KEY:'mock-key',AI_DAILY_BUDGET_USD:1,DB:{prepare(){return{bind(){return{async first(){return null},async run(){return{meta:{changes:1}}}}}}}}}
 const fetcher=async(_url:any,init:any)=>{calls.push(JSON.parse(init.body));return Response.json({status:'completed',usage:{input_tokens:120,output_tokens:50},output:[{content:[{type:'output_text',text:JSON.stringify({text:'Проверю повторные попадания и возможность отхода.',proposedAction:null})}]}]})}
 return{calls,env,fetcher}
}
test('one deeply nested brigade report keeps its outcome, linked counterevidence and troop peak within its byte budget',()=>{
 const original=report(),raw=JSON.stringify(original)
 assert.ok(size(aiEvidence(original))>220000,'fixture reproduces the selected-report 413')
 const compact=institutionReportEvidence(original)
 assert.ok(size(compact)<=32000)
 assert.equal(compact.id,original.id);assert.equal(compact.side,'blue');assert.equal(compact.conclusion,original.conclusion)
 assert.equal(compact.reviewSubjects[0].id,'gun-review')
 assert.deepEqual(compact.sectors,original.sectors)
 const hypothesis=compact.causalAnalysis.hypotheses[0]
 for(const id of [...hypothesis.evidenceIds,...hypothesis.counterEvidenceIds])assert.ok(compact.causalAnalysis.evidence.some((item:any)=>item.id===id))
 assert.ok(compact.strengthTimeline.samples.some((sample:number[])=>sample[0]===445&&sample[1]===350))
 assert.equal(JSON.stringify(compact).includes('RAW_REPLAY_MUST_NOT_APPEAR'),false)
 assert.equal(JSON.stringify(original),raw)
 assert.deepEqual(institutionReportEvidence(compact),compact,'already-budgeted linked evidence must not be sampled again')
})
test('battle review sends four large reports and long Cyrillic history without the request-size rejection',async()=>{
 const f=mock(),reports=Array.from({length:4},(_,i)=>report('report-'+i)),history=Array.from({length:20},()=>({role:'user',text:'Поясни последствия приказа. '.repeat(160)}))
 await institutionalDialogue({...f,uid:'owner',institution:'academy',text:'Почему комбат не увёл обнаруженную артиллерию?',history,context:{reports,attachedReportId:null},now:1800000000000})
 assert.equal(f.calls.length,1)
 const request=f.calls[0]
 assert.ok(size({input:request.input,schema:request.text.format.schema})+1024<220000)
 const material=request.input[1].content,context=JSON.parse(material.slice(material.indexOf('{')))
 assert.deepEqual(context.reports.map((value:any)=>value.id),reports.map(value=>value.id))
 assert.ok(context.reports.every((value:any)=>value.strengthTimeline.samples.some((sample:number[])=>sample[0]===445)))
 assert.match(request.input[0].content,/Раздел «Разбор боя»: ты разбираешь боевые отчёты/)
 assert.match(request.input[0].content,/Вы потерпели поражение потому что/)
})
test('service context keeps collected explanations, reconstruction provenance and reasoned disposition',()=>{
 const value={id:'case-1',battleId:'battle-1',status:'closed_training_required',title:'Артиллерия',
  explanations:[{id:'explanation-1',source:'player_statement',verification:'unverified',text:'Я приказал отвести орудие.'}],
  commanderAccount:{source:'record_reconstruction',actualStatementAvailable:false,summary:'Приказ отхода в журнале не найден.'},
  resolution:{kind:'training_required',reason:'Нужна проверка реакции на повторные удары.'},correctiveTasks:[{id:'task-1',status:'queued',lessonId:'lesson-1'}],
  evidence:Array.from({length:90},(_,i)=>({id:'event-'+i,description:'Подробности события. '.repeat(100)}))}
 const context=institutionContext({reports:[value]})
 assert.ok(size(context)<18000)
 const selected=context.reports[0]
 assert.equal(selected.explanations[0].text,'Я приказал отвести орудие.')
 assert.equal(selected.commanderAccount.source,'record_reconstruction');assert.equal(selected.commanderAccount.actualStatementAvailable,false)
 assert.equal(selected.resolution.kind,'training_required');assert.equal(selected.correctiveTasks[0].lessonId,'lesson-1')
 const attached=institutionContext({reports:[report()],cases:[value],attachedReportId:'brigade-single'})
 assert.equal(attached.reports[0].id,'brigade-single');assert.equal(attached.cases[0].explanations[0].text,'Я приказал отвести орудие.')
 assert.equal(attached.cases[0].resolution.kind,'training_required')
})
