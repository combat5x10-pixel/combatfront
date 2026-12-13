import assert from 'node:assert/strict'
import {test} from 'node:test'
import {handleTrainingReplayArchive,shouldPromoteTrainingReplay} from '../server/training-replays.mjs'
import {auth} from '../src/firebase/config'
import {saveTrainingReplayCloud,trainingReplayDeliveryFailure} from '../src/game/trainingReplayCloud'
import {handleBrigadeRequest} from '../server/brigade.mjs'
import {splitReplayChunks,replayContentChecksum} from '../src/game/replayChunks'
import type {ReplayRecording} from '../src/types'
class Bucket {
 objects=new Map<string,{body:string;etag:string;customMetadata?:Record<string,string>}>()
 sequence=0
 conflict=false
 async head(key:string){return this.objects.get(key)??null}
 async get(key:string){const o=this.objects.get(key);return o?{...o,json:async()=>JSON.parse(o.body)}:null}
 async put(key:string,body:string,options:any={}){
  const previous=this.objects.get(key)
  if(this.conflict||options.onlyIf?.etagMatches&&previous?.etag!==options.onlyIf.etagMatches||options.onlyIf?.etagDoesNotMatch==='*'&&previous)return null
  const value={body,etag:String(++this.sequence),customMetadata:options.customMetadata}
  this.objects.set(key,value);return value
 }
}
const recording:ReplayRecording={revision:2,authoritative:true,terrainRules:2,logisticsRules:1,academyCommanderId:'friendly:3',mapId:'flat-v1',tickMs:50,durationSeconds:2,blueNickname:'B',redNickname:'R',frames:[{terrainRules:2,tick:0,seconds:0,forces:[],artillery:[]},{terrainRules:2,tick:40,seconds:2,forces:[],artillery:[]}],events:[]}
const generation='cafebabe-2-0',id='TRAIN-test',chunks=splitReplayChunks(recording,1,generation)
const manifest={...recording,frames:[],events:[],chunkCount:chunks.length,frameCount:2,eventCount:0,checksum:replayContentChecksum(recording)}
function run(bucket:Bucket,uid:string,body?:any,query=''){
 const url=new URL('https://example.test/api/brigade/training-replays'+query)
 return handleTrainingReplayArchive({request:new Request(url,{method:body?'POST':'GET'}),env:{REPLAYS:bucket},uid,body:body??{},url})
}
test('private R2 training archive only publishes after all bounded chunks are delivered',async()=>{
 const b=new Bucket()
 await assert.rejects(run(b,'one',{id,kind:'manifest',generation,manifest}),{status:409})
 assert.deepEqual(await run(b,'one',undefined,'?id='+id),{found:false})
 for(const chunk of chunks)assert.deepEqual(await run(b,'one',{id,kind:'chunk',generation,chunk}),{saved:true})
 assert.equal((await run(b,'one',{id,kind:'manifest',generation,manifest})).saved,true)
 const stored=await run(b,'one',undefined,'?id='+id);assert.equal(stored.found,true);assert.equal(stored.value.terrainRules,2)
 assert.equal(stored.value.logisticsRules,1);assert.equal(stored.value.academyCommanderId,'friendly:3')
 assert.deepEqual(await run(b,'two',undefined,'?id='+id),{found:false})
 assert.equal((await run(b,'one',undefined,`?id=${id}&generation=${generation}&index=1`)).value.frames[0].tick,40)
})
test('archive rejects traversal, divergent duplicate chunks and inconsistent cumulative sizes',async()=>{
 const b=new Bucket()
 await assert.rejects(run(b,'one',undefined,'?id=TRAIN-x/../../other'),{status:400})
 await assert.rejects(run(b,'one',undefined,`?id=${id}&generation=../other&index=0`),{status:400})
 await run(b,'one',{id,kind:'chunk',generation,chunk:chunks[0]})
 await assert.rejects(run(b,'one',{id,kind:'chunk',generation,chunk:{...chunks[0],checksum:'deadbeef'}}),{status:409})
 await run(b,'one',{id,kind:'chunk',generation,chunk:chunks[1]})
 await assert.rejects(run(b,'one',{id,kind:'manifest',generation,manifest:{...manifest,frameCount:3}}),{status:400})
 await assert.rejects(run(b,'one',{id,kind:'manifest',generation,manifest:{...manifest,chunkCount:513}}),{status:400})
 await assert.rejects(run(b,'one',{id,kind:'manifest',generation,manifest:{...manifest,academyCommanderId:'unknown:3'}}),{status:400})
 b.conflict=true
 await assert.rejects(run(b,'one',{id,kind:'manifest',generation,manifest}),{status:409})
 assert.deepEqual(await run(b,'one',undefined,'?id='+id),{found:false})
})
test('training archive route enforces authentication and origin before accepting full-sized chunks',async()=>{
 const url='https://example.test/api/brigade/training-replays',b=new Bucket(),env={DB:{},REPLAYS:b}
 const dependencies={verifyPlayer:async()=>({uid:'verified-owner'})}
 assert.equal((await handleBrigadeRequest(new Request(url),env,dependencies)).status,401)
 assert.equal((await handleBrigadeRequest(new Request(url,{headers:{authorization:'Bearer archive-route-test',origin:'https://elsewhere.test'}}),env,dependencies)).status,403)
 const payload=JSON.stringify({id,kind:'chunk',generation,chunk:chunks[0],padding:'x'.repeat(5000),uid:'forged-owner'})
 const response=await handleBrigadeRequest(new Request(url,{method:'POST',headers:{authorization:'Bearer archive-route-test',origin:'https://example.test'},body:payload}),env,dependencies)
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{saved:true})
 assert.ok([...b.objects.keys()].every(key=>key.startsWith('training-v2/verified-owner/')))
})
test('R2 generation selection preserves the established full-history precedence',()=>{
 const full={...manifest,complete:true,generationId:generation}
 const recovered={...full,recoveredFromSeconds:1,durationSeconds:10,frameCount:4,eventCount:10}
 assert.equal(shouldPromoteTrainingReplay(full,recovered),false)
 assert.equal(shouldPromoteTrainingReplay(recovered,full),true)
 assert.equal(shouldPromoteTrainingReplay(full,{...full,durationSeconds:1}),false)
 assert.equal(shouldPromoteTrainingReplay(full,{...full,durationSeconds:3}),true)
 assert.equal(shouldPromoteTrainingReplay(full,full),false)
})

test('replay conflicts distinguish missing chunks from divergent immutable data and include request diagnostics',async()=>{
 const b=new Bucket(),url='https://example.test/api/brigade/training-replays',dependencies={verifyPlayer:async()=>({uid:'diagnostic-owner'})}
 const call=(body:any)=>handleBrigadeRequest(new Request(url,{method:'POST',headers:{authorization:'Bearer diagnostic-replay-token'},body:JSON.stringify(body)}),{DB:{},REPLAYS:b},dependencies)
 const missing=await call({id,kind:'manifest',generation,manifest}),missingBody:any=await missing.json()
 assert.equal(missing.status,409);assert.equal(missingBody.code,'REPLAY_CHUNKS_MISSING');assert.equal(missingBody.retryable,true)
 assert.equal(typeof missingBody.requestId,'string');assert.equal(missingBody.field,'manifest.chunkCount')
 await call({id,kind:'chunk',generation,chunk:chunks[0]})
 const conflict=await call({id,kind:'chunk',generation,chunk:{...chunks[0],checksum:'deadbeef'}}),body:any=await conflict.json()
 assert.equal(conflict.status,409);assert.equal(body.code,'REPLAY_CHUNK_CONFLICT');assert.equal(body.retryable,false)
 assert.notEqual(body.requestId,missingBody.requestId)
 const original:any=await run(b,'diagnostic-owner',undefined,`?id=${id}&generation=${generation}&index=0`)
 assert.deepEqual(original.value,chunks[0])
})


test('interrupted replay upload resumes the same generation without duplicate blocks',async()=>{
 const b=new Bucket(),previousUser=auth.currentUser,previousFetch=globalThis.fetch
 ;(auth as any).currentUser={uid:'resume-owner',getIdToken:async()=> 'synthetic-resume-token'}
 let stopManifest=true
 globalThis.fetch=async(path,init)=>{
  const body=JSON.parse(init!.body as string)
  assert.match(body.generation,/^v2-[0-9a-f]{8}-2-0-100$/)
  if(body.kind==='manifest'&&stopManifest)return Response.json({error:'Interrupted',retryable:true},{status:503})
  return handleBrigadeRequest(new Request(new URL(String(path),'https://example.test'),init),{DB:{},REPLAYS:b},{verifyPlayer:async()=>({uid:'resume-owner'})})
 }
 try{
  await assert.rejects(()=>saveTrainingReplayCloud(id,recording),(e:any)=>e.status===503)
  assert.equal(b.objects.size,1)
  stopManifest=false
  assert.equal(await saveTrainingReplayCloud(id,recording),true)
  assert.equal(b.objects.size,2)
  assert.equal(await saveTrainingReplayCloud(id,recording),true)
  assert.equal(b.objects.size,2,'idempotent retries retain one chunk and one published manifest')
 }finally{(auth as any).currentUser=previousUser;globalThis.fetch=previousFetch}
})

test('a permanent replay conflict is retained and not sent again until content changes',async()=>{
 const previousUser=auth.currentUser,previousFetch=globalThis.fetch,previousStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),values=new Map<string,string>()
 ;(auth as any).currentUser={uid:'blocked-replay-owner',getIdToken:async()=> 'synthetic-blocked-token'}
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value),removeItem:(key:string)=>values.delete(key)}})
 let calls=0
 globalThis.fetch=async()=>{calls++;return Response.json({error:'Different immutable chunk',code:'REPLAY_CHUNK_CONFLICT',field:'chunk.checksum',retryable:false},{status:409})}
 try{
  await assert.rejects(()=>saveTrainingReplayCloud(id,recording),(e:any)=>e.status===409)
  await assert.rejects(()=>saveTrainingReplayCloud(id,recording),(e:any)=>e.status===409)
  assert.equal(calls,1);assert.equal(trainingReplayDeliveryFailure('blocked-replay-owner',id)?.retryable,false)
  globalThis.fetch=async()=>{calls++;return Response.json({saved:true})}
  assert.equal(await saveTrainingReplayCloud(id,{...recording,durationSeconds:3}),true)
  assert.equal(trainingReplayDeliveryFailure('blocked-replay-owner',id),null)
 }finally{(auth as any).currentUser=previousUser;globalThis.fetch=previousFetch;if(previousStorage)Object.defineProperty(globalThis,'localStorage',previousStorage);else Reflect.deleteProperty(globalThis,'localStorage')}
})

test('simultaneous commits of the exact training generation acknowledge the winner without another write',async()=>{
 const b=new Bucket()
 for(const chunk of chunks)await run(b,'same-owner',{id,kind:'chunk',generation,chunk})
 const results=await Promise.all([1,2].map(()=>run(b,'same-owner',{id,kind:'manifest',generation,manifest})))
 assert.ok(results.every(result=>result.saved&&result.generation===generation))
 assert.equal(b.sequence,3)
})
