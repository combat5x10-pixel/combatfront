import test from 'node:test'
import assert from 'node:assert/strict'
import {dialogueDraft,readAIResponse,streamDialogue} from '../server/ai-stream.mjs'
import {consumeDialogue} from '../src/game/dialogueStream'
import {timelineWindow} from '../src/game/brigade/replay-window'
import {createBrigade} from '../src/game/brigade/model'
import {ensureBrigadeRecording,recordBrigadeStep,brigadeFrameAt,brigadeReplayField} from '../src/game/brigade/debrief'

const chunked=(text:string,type:string)=>{
 const bytes=new TextEncoder().encode(text);let i=0
 return new Response(new ReadableStream({pull(c){if(i>=bytes.length){c.close();return}c.enqueue(bytes.slice(i,i+=3))}}),{headers:{'content-type':type}})
}
test('streaming keeps split UTF-8 and only commits after the final result',async()=>{
 const seen:unknown[]=[]
 const result=await consumeDialogue(chunked('{"type":"draft","replies":[{"officer":"Кедр","text":"Привет"}]}\n{"type":"result","result":{"accepted":[],"saved":true}}\n','application/x-ndjson'),r=>seen.push(r))
 assert.deepEqual(seen,[[{officer:'Кедр',text:'Привет'}]])
 assert.deepEqual(result,{accepted:[],saved:true})
 await assert.rejects(()=>consumeDialogue(chunked('{"type":"draft","replies":[]}\n','application/x-ndjson'),()=>{}),/прервался/)
})
test('partial JSON strings and escaped quotes become display text, never orders',()=>{
 const text='Клетка "F14" хороша\nЗащита \\ резерв'
 const draft=dialogueDraft('{"replies":['+JSON.stringify({officer:'Кедр',text})+'],"orders":[')
 // A normal partial string must also be usable before the closing JSON object.
 assert.deepEqual(dialogueDraft('{"replies":[{"officer":"Кедр","text":"Клетка F14'),[{officer:'Кедр',text:'Клетка F14'}])
 assert.deepEqual(draft,[{officer:'Кедр',text}])
})
test('provider SSE requires response.completed and forwards readable drafts',async()=>{
 const answer={output:[{content:[{type:'output_text',text:'{"replies":[],"orders":[]}'}]}]},seen:unknown[]=[]
 const sse=[{type:'response.output_text.delta',delta:'{"replies":[{"officer":"Кедр","text":"На связи"}'},{type:'response.completed',response:answer}].map(e=>'data: '+JSON.stringify(e)+'\r\n\r\n').join('')
 assert.deepEqual(await readAIResponse(chunked(sse,'text/event-stream'),(v:unknown)=>seen.push(v)),answer)
 assert.ok(seen.length)
 await assert.rejects(()=>readAIResponse(chunked('data: {"type":"response.incomplete"}\n\n','text/event-stream')),/прерван/)
})
test('closing the response stream does not abandon archive completion',async()=>{
 let release!:()=>void,task!:Promise<void>,saved=false
 const response=streamDialogue(async(onDraft:any)=>{onDraft([{officer:'Кедр',text:'Думаю'}]);await new Promise<void>(r=>release=r);saved=true;return {accepted:[]}},(p:Promise<void>)=>task=p)
 const reader=response.body!.getReader();await reader.read();await reader.cancel();release();await task;assert.equal(saved,true)
})
test('model or archive failure never becomes a successful streamed result',async()=>{
 const response=streamDialogue(async()=>{throw Object.assign(new Error('Архив недоступен'),{status:503})})
 await assert.rejects(()=>consumeDialogue(response,()=>{}),/Архив недоступен/)
})
test('late replay blocks retain their boundary without scanning the entire battle',()=>{
 let reads=0;const items=Array.from({length:50000},(_,i)=>({get seconds(){reads++;return i/10},id:i}))
 const result=timelineWindow(items,4999.5,4999.9)
 assert.deepEqual(result.map(x=>x.id),[49995,49996,49997,49998,49999]);assert.ok(reads<40,`${reads} timeline reads`)
})
test('replay seeking leaves recorded data and previous restored fields intact',()=>{
 const s=createBrigade({count:3,seed:52,difficulty:'basic',officers:'ai'}),r=ensureBrigadeRecording(s)
 const before=brigadeReplayField(r,1,0,'blue')!,original=JSON.stringify(r.frames)
 s.time=1;s.sectors[1].game.blueArt.x=6;recordBrigadeStep(s)
 const a=brigadeFrameAt(r,.5)!,b=brigadeFrameAt(r,.5)!
 assert.equal(a,b)
 const middle=brigadeReplayField(r,1,.5,'blue')!,after=brigadeReplayField(r,1,1,'red')!
 assert.notEqual(middle.blueArt,after.blueArt);assert.equal(before.mySide,'blue');assert.equal(after.blueArt.x,6)
 assert.equal(JSON.stringify(r.frames.slice(0,1)),original)
 const cached=brigadeFrameAt(r,.5);r.frames[1]={...r.frames[1],guns:r.frames[1].guns.map(g=>g.map(a=>[...a] as typeof a))}
 assert.notEqual(brigadeFrameAt(r,.5),cached)
})
