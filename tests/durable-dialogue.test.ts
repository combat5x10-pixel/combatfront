import test from 'node:test'
import assert from 'node:assert/strict'
import {sendDialogue} from '../src/game/durableDialogue'
import {consumeDialogue} from '../src/game/dialogueStream'
import {dialogueDraft,readAIResponse} from '../server/ai-stream.mjs'
import {withRequestDeadline} from '../src/game/requestDeadline'

function openEnded(text:string){let cancelled=false;const response=new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(text))},cancel(){cancelled=true;return new Promise(()=>{})}}),{headers:{'content-type':'text/event-stream'}});return {response,cancelled:()=>cancelled}}
test('client completes on its terminal receipt even when EOF and cancel never finish',async()=>{
 const stream=openEnded('{"type":"result","result":{"ok":true}}\n')
 const result=await withRequestDeadline(()=>consumeDialogue(stream.response,()=>{}),200)
 assert.deepEqual(result,{ok:true});assert.ok(stream.cancelled())
})
test('provider parser completes on response.completed without awaiting EOF or cancel',async()=>{
 const expected={status:'completed',output:[]},stream=openEnded('data: '+JSON.stringify({type:'response.completed',response:expected})+'\n\n')
 assert.deepEqual(await withRequestDeadline(()=>readAIResponse(stream.response),200),expected);assert.ok(stream.cancelled())
})
test('authentication and response body share a real deadline, even if the operation never resolves',async()=>{
 let signal:AbortSignal|undefined
 await assert.rejects(()=>withRequestDeadline(s=>{signal=s;return new Promise(()=>{})},20),/вовремя/)
 assert.equal(signal?.aborted,true)
})
test('explicit authentication, validation and budget errors do not enter recovery polling',async()=>{
 for(const status of [400,401,403,413,422,429]){
  let calls=0
  await assert.rejects(()=>sendDialogue('advisor',{thread:'group',archive:{requestId:'request-123'}},()=>{},()=>{},async()=>{calls++;throw Object.assign(new Error('Exact error'),{status})}),/Exact error/)
  assert.equal(calls,1)
 }
})
test('receipt watchdog recovers a completed answer when the POST stays open and loses its terminal packet',async()=>{
 let posts=0,reads=0,aborted=false;const statuses:string[]=[]
 const result=await sendDialogue('advisor',{thread:'group',archive:{requestId:'request-123'}},()=>{},s=>statuses.push(s),async(_path,body,_timeout,_draft,signal)=>{
  if(body){posts++;return new Promise((_,reject)=>signal!.addEventListener('abort',()=>{aborted=true;reject(signal!.reason)}))}
  reads++;return {state:'complete',draft:[],result:{recovered:true}}
 })
 assert.deepEqual(result,{recovered:true});assert.equal(posts,1);assert.equal(reads,1);assert.ok(aborted)
 await Promise.resolve();assert.deepEqual(statuses,[],'A cancelled loser cannot replace completed UI status')
})

test('a dropped result reconnects by receipt without a second paid POST or duplicated order',async()=>{
 let posts=0,reads=0;const drafts:any[]=[],saved={accepted:['План сохранён'],archive:{messages:[]}}
 const result=await sendDialogue('advisor',{thread:'group',archive:{requestId:'request-123'}},d=>drafts.push(d),()=>{},async(path,body,timeout,onDraft)=>{
  if(body){posts++;return consumeDialogue(new Response('{"type":"draft","replies":[{"officer":"Кедр","text":"Прикрою фланг"}]}\n'),onDraft!)}
  reads++;assert.match(path,/requestId=request-123/);return {state:'complete',result:saved,draft:[{officer:'Кедр',text:'Прикрою фланг'}]}
 })
 assert.deepEqual(result,saved);assert.equal(posts,1);assert.equal(reads,1);assert.equal(drafts[0][0].text,'Прикрою фланг')
})
test('failed generation preserves received text and never reports unvalidated orders as applied',async()=>{
 let posts=0;const drafts:any[]=[]
 await assert.rejects(()=>sendDialogue('enemy-chat',{mode:'brigade',difficulty:'exam',officer:-1,archive:{requestId:'request-123'}},d=>drafts.push(d),()=>{},async(_p,body)=>{
  if(body){posts++;throw new Error('connection lost')}
  return {state:'failed',draft:[{officer:'Кедр',text:'Первая часть'}],result:null,error:'Полученная часть сохранена'}
 }),(error:any)=>error.saved===true&&/сохранена/.test(error.message))
 assert.equal(posts,1);assert.equal(drafts[0][0].text,'Первая часть')
})
test('long partial staff responses are parsed linearly and do not leak order strings into chat',()=>{
 const replies=Array.from({length:9},(_,i)=>({officer:'Комбат '+i,text:'Сначала прикрою фланг. '.repeat(300)}))
 const text=JSON.stringify({replies,orders:[{text:'not dialogue'}]})
 for(let i=1000;i<text.length;i+=2000)assert.ok(dialogueDraft(text.slice(0,i)).length<=9)
 assert.deepEqual(dialogueDraft(text),replies)
})


test('a rejected initial archive write stays in the editor without polling a nonexistent receipt',async()=>{
 let calls=0
 await assert.rejects(()=>sendDialogue('advisor',{thread:'group',archive:{requestId:'request-123'}},()=>{},()=>{},async()=>{
  calls++
  return consumeDialogue(new Response(JSON.stringify({type:'error',status:503,accepted:false,error:'Текст остаётся в редакторе'})+'\n'),()=>{})
 }),(error:any)=>error.accepted===false&&!error.saved&&!error.uncertain)
 assert.equal(calls,1,'no recovery polling or repeated paid POST after definite pre-acceptance failure')
})
