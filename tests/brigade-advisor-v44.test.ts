import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {applyAdvisorOrders,handleBrigadeAdvisor,persistentBriefing,validateAdvisorPlans} from '../server/brigade-advisor.mjs'
import {emptyBriefing} from '../src/game/brigade/briefing'
const maps=JSON.parse(readFileSync('server/advisor-context.json','utf8'))
const synthetic=()=>Array.from({length:9},(_,district)=>({district,name:'test',spawns:{blue:{bases:[{col:4,row:17}]},red:{bases:[{col:4,row:2}]}},cells:Array.from({length:200},(_,index)=>({index,passable:true})),adjacency:Array.from({length:200},(_,i)=>[i%10<9?i+1:-1,i%10>0?i-1:-1,i+10,i-10].filter(j=>j>=0&&j<200))}))
const order=(kind:string,to={col:5,row:14})=>({district:0,kind,from:{col:1,row:12},to,path:[],shape:'line',radius:null,amount:null,summary:'Приказ',reservePercent:null,attackPercent:null})
test('advisor rejects final merged attack outside a later defense boundary atomically',()=>{
 const p=emptyBriefing(),before=structuredClone(p)
 assert.throws(()=>applyAdvisorOrders(p,[order('attack',{col:5,row:5}),{...order('defend',{col:8,row:12}),path:[{col:1,row:12},{col:8,row:12}]}],'0',synthetic(),1),/красный/)
 assert.deepEqual(p,before)
})
test('advisor validates traversable route rather than destination alone',()=>{
 const context=synthetic();context[0].adjacency=context[0].adjacency.map((ns:number[],i:number)=>i>=100&&i<110?[]:ns.filter(j=>j<100||j>=110));const p=emptyBriefing()
 assert.throws(()=>applyAdvisorOrders(p,[order('attack',{col:5,row:5})],'0',context,1),/маршрута/)
 const good=applyAdvisorOrders(p,[order('attack')],'0',context,1);assert.deepEqual(good.profile.plans['0'].attack.to,{col:5,row:14});validateAdvisorPlans(good.profile,context)
})
test('durable briefing strips conversations and unknown top-level fields',()=>{
 const p={...emptyBriefing(),chats:{group:[{text:'private discussion'}]},unknownHistory:'private'}
 const saved=persistentBriefing(p);assert.deepEqual(saved.chats,{});assert.ok(!('unknownHistory'in saved));assert.doesNotMatch(JSON.stringify(saved),/private/)
})
function database(){
 const calls:any[]=[]
 return {calls,prepare(sql:string){
  let args:any[]=[]
  return {
   bind(...values:any[]){args=values;return this},
   async all(){return {results:[]}},async first(){calls.push({sql,args});if(sql.includes('brigade_briefings'))return {payload:JSON.stringify(emptyBriefing()),version:1};return null},
   async run(){calls.push({sql,args});return {meta:{changes:1}}}
  }
 }}
}
const request=new Request('https://game.test/api/brigade/advisor',{method:'POST'})
test('completed prose survives invalid spatial commands without applying any part of the proposal',async()=>{
 const db=database()
 const r=await handleBrigadeAdvisor({request,env:{DB:db,OPENAI_API_KEY:'test'},uid:'owner',body:{thread:'group',text:'Всем понятен приказ по резервам?',history:[],version:1},code:'advisor',url:new URL(request.url),now:5000,context:maps,fetcher:async()=>Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Кедр',text:'Сначала усилим позиции собранным резервом.',cells:[]}],orders:[{...order('reserve'),district:-1,from:null,to:null}]})}]}]})})
 assert.equal(r.replies[0].text,'Сначала усилим позиции собранным резервом.');assert.deepEqual(r.accepted,[]);assert.ok(r.rejected.length)
 assert.equal(db.calls.filter(c=>/INSERT|UPDATE/.test(c.sql)&&c.sql.includes('brigade_briefings')).length,0)
})
test('unconfigured advisor never fabricates an officer or contacts provider',async()=>{
 let fetched=false;await assert.rejects(()=>handleBrigadeAdvisor({request,env:{DB:database()},uid:'owner',body:{thread:'group',text:'Обсудим тактику',history:[],version:1},code:'advisor',url:new URL(request.url),now:1,context:maps,fetcher:async()=>{fetched=true}}),/ещё не подключён/);assert.equal(fetched,false)
})
test('discussion passes terrain, selected identity and history without persisting model orders',async()=>{
 const db=database();let input:any
 const response=await handleBrigadeAdvisor({request,env:{DB:db,OPENAI_API_KEY:'test-secret'},uid:'owner',body:{thread:'group',text:'Только обсудим рисунок, не меняй настройки',history:[{role:'user',text:'Почему не соседняя клетка?'}],map:{district:-1,extent:1.54,strokes:[{kind:'defend',points:[{x:.5,y:.5}]}]},asOrder:false,version:1},code:'advisor',url:new URL(request.url),now:5000,context:maps,fetcher:async(_url:string,init:any)=>{input=JSON.parse(init.body);return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Кедр',text:'Сравним укрытия и маршрут.',cells:['F14']}],orders:[{...order('doctrine'),district:-1,reservePercent:50}]})}]}]})}})
 assert.equal(input.store,false);assert.equal(input.text.format.strict,true);const ctx=JSON.parse(input.input[0].content.split('AuthoritativeContext:\n')[1]);assert.equal(ctx.maps[4].cells.length,200);assert.ok(ctx.maps.every((m:any)=>m.cells.length>0));assert.equal(ctx.discussionOnly,true);assert.equal(input.input[1].content,'Почему не соседняя клетка?');assert.equal(response.profile.group.reservePercent,25);assert.deepEqual(response.accepted,[]);assert.equal(db.calls.filter(c=>/INSERT|UPDATE/.test(c.sql)&&c.sql.includes('brigade_briefings')).length,0);assert.doesNotMatch(JSON.stringify(response),/test-secret/)
})
test('missing report is owner-scoped and cannot be sent to provider',async()=>{
 const db=database();let fetched=false;await assert.rejects(()=>handleBrigadeAdvisor({request,env:{DB:db,OPENAI_API_KEY:'test'},uid:'owner',body:{thread:'0',text:'Разбери бой',history:[],version:1,reportId:'other-report'},code:'advisor',url:new URL(request.url),now:5000,context:maps,fetcher:async()=>{fetched=true}}),/не найден/);assert.equal(fetched,false);const query=db.calls.find(c=>c.sql.includes('brigade_reports'));assert.deepEqual(query.args,['owner','other-report'])
})
