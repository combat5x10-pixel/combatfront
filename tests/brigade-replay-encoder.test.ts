import test from 'node:test'
import assert from 'node:assert/strict'
import {BrigadeReplayEncoder} from '../src/game/brigade/replay-encoder'
import {packBrigadeFrames,unpackBrigadeFrames} from '../src/game/brigade/replay-wire'

test('background encoder correlates results, preserves frames and cancels abandoned scene work',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const original=Object.getOwnPropertyDescriptor(globalThis,'Worker'),workers:FakeWorker[]=[]
 class FakeWorker{
  onmessage:((event:any)=>void)|null=null;onerror:(()=>void)|null=null;terminated=false;messages:any[]=[]
  constructor(){workers.push(this)}
  postMessage(value:any){this.messages.push(structuredClone(value))}
  terminate(){this.terminated=true}
  complete(index:number){const {id,frames}=this.messages[index];this.onmessage?.({data:{id,frames:packBrigadeFrames(frames)}})}
 }
 Object.defineProperty(globalThis,'Worker',{configurable:true,value:FakeWorker})
 t.after(()=>{if(original)Object.defineProperty(globalThis,'Worker',original);else delete (globalThis as any).Worker})
 const encoder=new BrigadeReplayEncoder(),frames:any[]=[{seconds:0,forces:[],notes:'complete'.repeat(30)},{seconds:1,forces:[],notes:'complete'.repeat(30)}],signal=new AbortController()
 let completed=false
 const first=encoder.pack(frames,signal.signal).then(result=>{completed=true;return result}),second=encoder.pack(frames)
 assert.equal(completed,false);assert.equal(workers.length,1)
 workers[0].complete(1);assert.deepEqual(unpackBrigadeFrames(await second),frames)
 assert.equal(completed,false,'out-of-order response cannot complete a different snapshot')
 signal.abort();await assert.rejects(first,{name:'AbortError'})
 workers[0].complete(0)
 const abandoned=encoder.pack(frames);encoder.dispose();await assert.rejects(abandoned,{name:'AbortError'})
 assert.equal(workers[0].terminated,true)
 const next=encoder.pack(frames);assert.equal(workers.length,2);workers[1].complete(0)
 assert.deepEqual(unpackBrigadeFrames(await next),frames)
 const stalled=encoder.pack(frames);t.mock.timers.tick(8000)
 assert.equal(await stalled,frames,'watchdog keeps complete frames when compression stops responding')
 assert.equal(workers[1].terminated,true)
 assert.equal(await encoder.pack(frames),frames,'a failed worker cannot move compression onto the main thread')
 assert.equal(workers.length,2)
 encoder.dispose()
})


test('browsers without Workers keep complete legacy frames without synchronous compression',async t=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'Worker')
 Object.defineProperty(globalThis,'Worker',{configurable:true,value:undefined})
 t.after(()=>{if(original)Object.defineProperty(globalThis,'Worker',original);else delete (globalThis as any).Worker})
 const frames:any[]=[{seconds:0,forces:[]},{seconds:1,forces:[]}],encoder=new BrigadeReplayEncoder()
 assert.equal(await encoder.pack(frames),frames);encoder.dispose()
})
