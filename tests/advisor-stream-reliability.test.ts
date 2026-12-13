import test from 'node:test'
import assert from 'node:assert/strict'
import {readAIResponse} from '../server/ai-stream.mjs'
import {callGameAI} from '../server/ai-router.mjs'
import {callCommanderArchiveAI} from '../server/commander-archive-dialogue.mjs'

const env={OPENAI_API_KEY:'fixture',DB:{prepare:()=>({bind(){return this},async run(){return {meta:{changes:1}}}})}}
const schema={type:'object',additionalProperties:false,required:['replies','orders'],properties:{replies:{type:'array'},orders:{type:'array'}}}
const ref={source:'reports',id:'RF6Y'}
const reader={describe:async()=>({ref}),inspect:async(s:any)=>({kind:s.kind,available:true,orders:[],coverage:{fullyScanned:true}})}
const final={inspect:null,replies:[{officer:'Верес',text:'В 2:10 на левом фланге два отряда остались на прежних клетках.'}],orders:[]}
const sse=(events:any[])=>new Response(events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
const event=(text:string)=>({type:'response.output_text.delta',delta:text})
const receipt={type:'response.completed',response:{status:'completed',output:[],usage:{input_tokens:200,output_tokens:100}}}

test('a completed SSE receipt retains the exact full JSON when the gateway omits repeated message bodies',async()=>{
 const result=await callGameAI({env,input:[],schema,name:'fixture',onDraft:()=>{},fetcher:async()=>sse([event(JSON.stringify(final)),receipt])})
 assert.deepEqual(result.result,final)
 assert.equal(result.meta.inputTokens,200)
 const minimal=await readAIResponse(sse([event(JSON.stringify(final)),{type:'response.completed',response:{output:[]}}]))
 assert.equal(minimal.status,'completed');assert.equal(minimal.output[0].content[0].text,JSON.stringify(final))
})

test('missing or incomplete terminal receipt never authorizes the same seemingly complete JSON',async()=>{
 const text=JSON.stringify({...final,orders:[{kind:'clear',district:-1}]})
 await assert.rejects(()=>readAIResponse(sse([event(text)])),/до завершения/)
 await assert.rejects(()=>readAIResponse(sse([event(text),{type:'response.incomplete',response:{status:'incomplete'}}])),/прерван/)
})

test('archive final replies stream before completion while intermediate lookup replies stay hidden',async()=>{
 let calls=0,finished=false,release!:()=>void,draftSeen!:()=>void
 const seen=new Promise<void>(r=>draftSeen=r),drafts:any[]=[]
 const pending=callCommanderArchiveAI({env,ref,reader,input:[],schema,name:'fixture',text:'Покажи прорыв на 2:10',onDraft:async(value:any)=>{drafts.push(value);draftSeen()},fetcher:async(_url:any,init:any)=>{
  calls++;const payload=JSON.parse(init.body)
  assert.equal(payload.stream,true)
  assert.equal(Object.keys(payload.text.format.schema.properties)[0],'inspect')
  if(calls===1){
   const lookup={inspect:JSON.stringify({kind:'situation',seconds:130}),replies:[{officer:'Верес',text:'THIS LOOKUP IS NOT AN ANSWER'}],orders:[{kind:'clear',district:-1}]}
   return sse([event(JSON.stringify(lookup)),receipt])
  }
  const text=JSON.stringify(final),encoder=new TextEncoder()
  return new Response(new ReadableStream({start(controller){
   controller.enqueue(encoder.encode('data: '+JSON.stringify(event(text))+'\n\n'))
   release=()=>{controller.enqueue(encoder.encode('data: '+JSON.stringify(receipt)+'\n\n'));controller.close()}
  }}),{headers:{'content-type':'text/event-stream'}})
 }}).then(result=>{finished=true;return result})
 await seen
 assert.equal(finished,false,'the player receives readable text before the completed receipt')
 assert.equal(drafts.length,1);assert.deepEqual(drafts[0],final.replies)
 release();const result=await pending
 assert.deepEqual(result.result,final);assert.equal(result.meta.calls,2)
 assert.equal(drafts.some(d=>JSON.stringify(d).includes('THIS LOOKUP')),false)
})

test('prefetched situation uses the asked time and generic positional questions choose a recorded incident',async()=>{
 for(const [text,seconds] of [['Что было на 2:10?',130],['Посмотри прорыв и неподвижный фланг',undefined]] as const){
  const calls:any[]=[]
  await callCommanderArchiveAI({env,ref,reader:{describe:reader.describe,inspect:async(s:any)=>{calls.push(s);return {available:true}}},input:[],schema,name:'fixture',text,fetcher:async()=>Response.json({status:'completed',output_text:JSON.stringify(final)})})
  const situation=calls.find(c=>c.kind==='situation')
  assert.equal(situation.seconds,seconds);assert.equal(situation.query,text);assert.equal(situation.id,ref.id)
 }
})

test('unavailable-model fallback cannot restart an already exhausted response deadline',async()=>{
 const actualNow=Date.now;let time=actualNow(),calls=0
 Date.now=()=>time
 try{
  await assert.rejects(()=>callGameAI({env,input:[],schema,name:'fixture',text:'Почему?',timeoutMs:40,fetcher:async()=>{calls++;time+=50;return Response.json({error:{code:'model_not_found'}},{status:404})}}),/вовремя/)
  assert.equal(calls,1)
 }finally{Date.now=actualNow}
})
