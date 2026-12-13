import test from 'node:test'
import assert from 'node:assert/strict'
import {matureAccount} from '../scripts/ai-fixture.mjs'
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'
import {handleEnemyAdvisor} from '../server/enemy-advisor.mjs'
import {callCommanderArchiveAI,commanderArchiveWindow,commanderArchiveSector} from '../server/commander-archive-dialogue.mjs'

const answer=(result:any)=>Response.json({status:'completed',usage:{input_tokens:100,output_tokens:50},output:[{content:[{type:'output_text',text:JSON.stringify(result)}]}]})
const evidence=(input:any[],key:string)=>input.flatMap(m=>{try{const value=JSON.parse(m.content);return value[key]?[value[key]]:[]}catch{return []}}).at(-1)
const final={replies:[{officer:'Верес',text:'В начале боя отправлены половины отрядов; следующий приказ сохранил точные клетки.',cells:[]}],orders:[],changes:[],battleOrders:[],inspect:null}

test('staff and enemy chats read exact opening commands and the next archive page before a final answer',async t=>{
 const f=await matureAccount();t.after(()=>f.sqlite.close());const id='RF6Y',report={...f.report,id,events:[{seconds:80,type:'command',side:'red',action:'late-summary-only'}]}
 f.sqlite.prepare('INSERT INTO brigade_reports(uid,id,payload,notes,updated_at) VALUES(?,?,?,?,?)').run(f.uid,id,JSON.stringify(report),'[]',1)
 f.sqlite.prepare('INSERT INTO enemy_battle_reports(uid,id,payload,finished_at) VALUES(?,?,?,?)').run(f.uid,id,JSON.stringify({...report,count:1,battleMode:'battalion'}),1)
 const commands=Array.from({length:65},(_,i)=>({id:`exact-order-${i}`,seconds:i/10,type:'command',side:'red',sector:0,action:'deploy',percentage:50,from:{col:i%10,row:0},to:{col:i%10,row:2}}))
 const objects=new Map<string,any>(),bucket={async get(key:string){return objects.has(key)?{json:async()=>structuredClone(objects.get(key))}:null}}
 for(const prefix of [`tactics/${f.uid}/${id}/`,`academy-replays/${f.uid}/enemy-reports/${id}/`]){
  objects.set(prefix+'manifest',{generation:'complete',chunks:1,start:0,metadata:{authoritative:true}})
  objects.set(prefix+'complete/0',{frames:[{seconds:0},{seconds:10}],events:commands})
 }
 for(const [i,kind] of ['staff','enemy-brigade','enemy-battalion'].entries()){
  let calls=0;const drafts:any[]=[]
  const fetcher=async(_url:any,init:any)=>{
   calls++;const body=JSON.parse(init.body),archive=evidence(body.input,'attachedBattleArchive')
   assert.ok(JSON.stringify(body.input).includes('Не проси видео или скриншоты'))
   assert.equal(archive.ref.id,id);assert.equal(archive.ref.source,kind==='enemy-battalion'?'enemy-reports':'reports')
   assert.equal(archive.opening.orders[0].percentage,50);assert.deepEqual(archive.opening.orders[0].to,{col:0,row:2})
   assert.equal(archive.opening.orders[0].id,'exact-order-0');assert.ok(archive.opening.next)
   if(calls===1)return answer({...final,inspect:JSON.stringify({kind:'orders',...archive.selection,...archive.opening.next}),orders:[{kind:'clear',district:-1}],changes:[{field:'aggression',value:0}]})
   const page=evidence(body.input,'archivePage');assert.ok(page.orders.some((e:any)=>e.id==='exact-order-45'))
   assert.equal(JSON.stringify(body.input).includes('"kind":"clear"'),false,'intermediate proposal is never repeated as authority')
   return answer(final)
  }
  const env={DB:f.DB,REPLAYS:bucket,OPENAI_API_KEY:'fixture'},now=1800000000000+i*5000
  const request=new Request('https://game.test/api/brigade/advisor',{method:'POST'}),common={request,env,uid:f.uid,now,fetcher,onDraft:async(value:any)=>drafts.push(value)}
  const result=kind==='staff'?await handleBrigadeAdvisor({...common,body:{thread:'group',version:1,history:[],text:'Разберите первые приказы красных. Не меняй настройки.',replyTo:{id:'quote-123',speaker:'Верес',text:'Этот бой',reportId:id}},code:'advisor',url:new URL(request.url),context:f.context}):await handleEnemyAdvisor({...common,body:{mode:kind==='enemy-brigade'?'brigade':'battalion',difficulty:'exam',officer:-1,version:0,apply:false,history:[],text:'Разберите первые приказы красных.',reportId:id},code:'enemy-chat'})
  assert.equal(calls,2);assert.equal(result.ai.calls,2);assert.equal(result.accepted.length,0);assert.equal(result.version,kind==='staff'?1:0)
  assert.equal(drafts.length,1);assert.deepEqual(drafts[0],final.replies)
 }
 assert.equal(f.sqlite.prepare('SELECT version FROM brigade_briefings WHERE uid=?').get(f.uid).version,1)
})

test('archive dialogue pins ownership source and report, caps extra reads and discards all unfinished proposals',async()=>{
 const reads:any[]=[],ref={source:'reports',id:'RF6Y'},reader={describe:async()=>({ref}),inspect:async(s:any)=>{reads.push(s);return {orders:[],next:null,coverage:{fullyScanned:true}}}}
 const env={OPENAI_API_KEY:'fixture',DB:{prepare:()=>({bind(){return this},async run(){return {meta:{changes:1}}}})}}
 let calls=0
 await assert.rejects(()=>callCommanderArchiveAI({env,ref,reader,text:'Бой',input:[],name:'fixture',schema:{type:'object',required:['replies','orders'],properties:{replies:{type:'array'},orders:{type:'array'}}},fetcher:async(_url:any,init:any)=>{
  const body=JSON.parse(init.body);calls++
  if(calls===2)assert.match(JSON.stringify(evidence(body.input,'archivePage')),/приложенному бою/)
  return answer({...final,orders:[{kind:'clear',district:-1}],inspect:JSON.stringify({kind:'report',id:'foreign',source:'enemy-reports'})})}}),/после разрешённых чтений/)
 assert.equal(calls,4);assert.equal(reads.length,2);assert.equal(reads[0].id,'RF6Y');assert.equal(reads[1].kind,'situation')
})

test('opening and explicitly requested times preserve side and requested interval',()=>{
 assert.deepEqual(commanderArchiveWindow('первые приказы красных'),{seconds:0,untilSeconds:60,side:'red'})
 assert.deepEqual(commanderArchiveWindow('первые 2 минуты синих'),{seconds:0,untilSeconds:120,side:'blue'})
 assert.deepEqual(commanderArchiveWindow('что произошло на 7:26'),{seconds:446,untilSeconds:506})
 assert.deepEqual(commanderArchiveWindow('До победы не хватило буквально 2 секунды'),{seconds:0,untilSeconds:60})
 assert.deepEqual(commanderArchiveWindow('Что было на 125-й секунде?'),{seconds:125,untilSeconds:185})
 assert.equal(commanderArchiveSector('Враг прорвал в ро-05 только часть наших редутов'),5)
 assert.equal(commanderArchiveSector('Сравните РО-05 и РО-06'),undefined)
})

test('large Cyrillic archive pages use a bounded view and still deliver the fourth final reply',async()=>{
 const ref={source:'reports',id:'RF6Y'},calls:any[]=[],reads:any[]=[],originals:any[]=[];
 const exact=(index:number)=>({available:true,ref,chunk:index,coverage:{wholeBattle:false,fromSeconds:index*30,toSeconds:index*30+30},orders:Array.from({length:20},(_,i)=>({id:`order-${index}-${i}`,seconds:index*30+i,description:'Точное движение бойцов через оборонительный рубеж. '.repeat(14)})),next:{chunk:index+1,offset:0}});
 const reader={describe:async()=>({ref,title:'Сохранённый бой'}),inspect:async(s:any)=>{reads.push(structuredClone(s));const value=exact(s.chunk??0);originals.push(structuredClone(value));return value}};
 const text='Враг прорвал в ро-05. Нам до победы не хватило буквально 2 секунды. Проанализируйте это.';
 const input=[{role:'developer',content:'Сохранённые действующие настройки. '+ 'т'.repeat(47000)},{role:'user',content:text}];
 const schema={type:'object',required:['replies','orders'],properties:{replies:{type:'array'},orders:{type:'array'}}};
 const env={OPENAI_API_KEY:'fixture',AI_DAILY_BUDGET_USD:100,DB:{prepare:()=>({bind(){return this},async run(){return {meta:{changes:1}}}})}};
 const result=await callCommanderArchiveAI({env,ref,reader,input,text,schema,name:'bounded_archive',fetcher:async(_url:any,init:any)=>{
  const body=JSON.parse(init.body);calls.push(body);
  assert.ok(new TextEncoder().encode(JSON.stringify({input:body.input,schema:body.text.format.schema})).length+1024<=200000);
  assert.ok(body.input.some((m:any)=>m.role==='user'&&m.content===text),'latest user request remains exact');
  const page=evidence(body.input,'archivePage');
  if(calls.length>1)assert.deepEqual(page,exact(calls.length-1),'the newest requested exact page survives unchanged');
  if(calls.length<4)return answer({...final,inspect:JSON.stringify({kind:'orders',chunk:calls.length,offset:0}),orders:[{kind:'clear',district:-1}]});
  assert.equal(body.text.format.schema.properties.inspect.type,'null');
  const window=evidence(body.input,'archiveWindow');assert.ok(window.omitted.length,'large old pages are explicitly addressed instead of accumulating');
  assert.ok(window.omitted.every((p:any)=>p.viewOmitted&&p.selection));
  assert.equal(JSON.stringify(body.input).includes('"kind":"clear"'),false);
  return answer(final);
 }});
 assert.equal(calls.length,4);assert.equal(result.meta.calls,4);assert.deepEqual(result.result.replies,final.replies);
 const unbounded=[...calls[0].input,...[1,2,3].map(i=>({role:'developer',content:JSON.stringify({archivePage:exact(i)})}))];
 assert.ok(new TextEncoder().encode(JSON.stringify({input:unbounded,schema})).length+1024>220000,'the former append-only loop exceeds the real router guard with this fixture');
 assert.equal(reads[1].kind,'situation');assert.equal(reads[1].sector,5);assert.equal(reads[1].seconds,undefined,'relative outcome gap is not a battle timestamp');
 assert.deepEqual(originals.at(-1),exact(3),'model view compaction never mutates archive values');
});
