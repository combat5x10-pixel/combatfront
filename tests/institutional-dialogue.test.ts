import test from 'node:test'
import assert from 'node:assert/strict'
import {institutionalDialogue} from '../server/institutional-dialogue.mjs'
function fixture(result:any){
 const calls:any[]=[],writes:any[]=[]
 const env={OPENAI_API_KEY:'mock-key',AI_DAILY_BUDGET_USD:1,DB:{prepare(sql:string){
  return {bind(...values:any[]){return {async first(){return null},async run(){writes.push({sql,values});return {meta:{changes:1}}}}}}
 }}}
 const fetcher=async(_url:any,init:any)=>{calls.push(JSON.parse(init.body));return Response.json({status:'completed',usage:{input_tokens:120,output_tokens:50},output:[{content:[{type:'output_text',text:JSON.stringify(result)}]}]})}
 return {env,fetcher,calls,writes}
}
test('three independent institutional dialogues reuse the bounded router without mutating game policies',async()=>{
 for(const institution of ['staff','service','academy']){
  const f=fixture({text:'В материале боя B-1 нет события, подтверждающего эту причину.',proposedAction:null})
  const reply=await institutionalDialogue({...f,uid:'owner',institution,text:'Почему это произошло?',history:[{role:'user',text:`history-${institution}`}],context:{id:'B-1',frames:[{secret:'not part of prompt'}],evidenceIds:['e-1']},now:1800000000000})
  assert.match(reply.text,/B-1/);assert.equal(reply.proposedAction,undefined);assert.equal(f.calls.length,1)
  const request=f.calls[0];assert.equal(request.store,false);assert.ok(request.max_output_tokens<=1600)
  const payload=JSON.stringify(request.input);assert.ok(payload.includes(`history-${institution}`));assert.equal(payload.includes('not part of prompt'),false)
  assert.ok(f.writes.some(w=>w.sql.includes('ai_daily_budget')))
  assert.ok(f.writes.every(w=>w.sql.includes('ai_daily_budget')||w.sql.includes('brigade_advisor_usage')))
 }
})
test('law/order cannot turn a model proposal into a new accusation or behavior edit',async()=>{
 const f=fixture({text:'Предлагаю новое действие.',proposedAction:{type:'propose',commander:'enemy:0',lessonId:null,kind:'rear'}})
 await assert.rejects(()=>institutionalDialogue({...f,uid:'owner',institution:'service',text:'Исправь командира',now:1800000000000}),(e:any)=>e.status===502)
 const schema=f.calls[0].text.format.schema;assert.deepEqual(schema.properties.proposedAction.anyOf[1].properties.type.enum,['review','refer','assign','configure'])
})
test('academy returns only a typed candidate proposal and exact usage, not an accepted lesson',async()=>{
 const f=fixture({text:'Предлагаю проверить защиту тыла.',proposedAction:{type:'propose',commander:'friendly:3',lessonId:null,kind:'rear'}})
 const reply=await institutionalDialogue({...f,uid:'owner',institution:'academy',text:'Проверь защиту тыла у Бури',context:{commander:'friendly:3'},now:1800000000000})
 assert.deepEqual(reply.proposedAction,{type:'propose',commander:'friendly:3',kind:'rear'});assert.equal(reply.ai.inputTokens,120)
 assert.equal(f.writes.some(w=>w.sql.includes('academy_accounts')),false)
})
test('unavailable AI and bad action identity fail without a fabricated response',async()=>{
 const f=fixture({text:'Предложение.',proposedAction:{type:'train',commander:'enemy:99',lessonId:'lesson-1',kind:null}})
 await assert.rejects(()=>institutionalDialogue({...f,uid:'owner',institution:'academy',text:'Проверь урок',now:1800000000000}),(e:any)=>e.status===502)
 await assert.rejects(()=>institutionalDialogue({...f,env:{...f.env,OPENAI_API_KEY:''},uid:'owner',institution:'staff',text:'Разбор'}),(e:any)=>e.status===503)
 assert.equal(f.calls.length,1)
})
test('academy director owns the championship and can propose its validated runner action',async()=>{
 const f=fixture({text:'Передаю запуск личного чемпионата на выполнение.',proposedAction:{type:'tournament',commander:null,lessonId:null,kind:null}})
 const reply=await institutionalDialogue({...f,uid:'owner',institution:'academy',text:'Запусти чемпионат',context:{institutionState:{tournament:{status:'running',completed:3,total:306,nextMatchAt:1800000300000}}},now:1800000000000})
 assert.deepEqual(reply.proposedAction,{type:'tournament'})
 assert.match(f.calls[0].input[0].content,/Ты организатор и ответственный руководитель/)
 assert.match(f.calls[0].input[1].content,/nextMatchAt/)
 assert.ok(f.calls[0].text.format.schema.properties.proposedAction.anyOf[1].properties.type.enum.includes('benchmark'))
})
test('staff can refer the attached battle without inventing a lesson identity',async()=>{
 const f=fixture({text:'Передаю материалы прикреплённого боя на проверку.',proposedAction:{type:'refer',commander:null,lessonId:null,kind:null}})
 const reply=await institutionalDialogue({...f,uid:'owner',institution:'staff',text:'Передай этот бой Академии',context:{attachedReportId:'brigade-evidence',reports:[{id:'brigade-evidence'}]},now:1800000000000})
 assert.deepEqual(reply.proposedAction,{type:'refer'})
 await assert.rejects(()=>institutionalDialogue({...f,uid:'owner',institution:'staff',text:'Передай материал',context:{},now:1800000002000}),(error:any)=>error.status===502)
})

 test('staff and service can assign a specific corrective exercise without claiming it already changed behavior',async()=>{
 for(const institution of ['staff','service']){
  const f=fixture({text:'Назначаю Лису отработку смены позиции орудия.',proposedAction:{type:'assign',commander:'friendly:2',lessonId:null,kind:'rear'}})
  const result=await institutionalDialogue({...f,uid:'owner',institution,text:'Лису отработать уход орудия',context:{commanders:[{id:'friendly:2'}]},now:1800000000000})
  assert.deepEqual(result.proposedAction,{type:'assign',commander:'friendly:2',kind:'rear'})
  assert.equal(f.writes.some(w=>w.sql.includes('academy_accounts')),false)
 }
})
