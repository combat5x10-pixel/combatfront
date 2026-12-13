import assert from 'node:assert/strict'
import test from 'node:test'
import {reviewStoredArtwork} from '../server/map-art-review.mjs'
import {handleMapArt} from '../server/map-art.mjs'

const key='d'.repeat(64),path='workshop-art/v1/owner/'+key,reviewKey=path+'.terrain-v5',attempt='image-attempt'
const source={layout:'landscape-photo-v5',guide:'data:image/jpeg;base64,Z3VpZGU=',style:'data:image/jpeg;base64,c3R5bGU=',description:'original scheme'}
const verdict={schema:1,rows:Array(20).fill('ODN'.repeat(10)),reliefRows:Array(20).fill('P'.repeat(10)),projection:'orthographic',crossingCenters:[],
  layoutReview:{status:'matches',issues:[]},photoReview:{status:'photographic',issues:[]}}
function fixture(){
 const records=new Map<string,any>(),bucket={
  async get(key:string){return records.get(key)},
  async put(key:string,text:string,options:any={}){
   const previous=records.get(key),condition=options.onlyIf
   if(condition instanceof Headers?previous&&condition.get('If-None-Match')==='*':condition&&previous?.etag!==condition.etagMatches)return null
   const object={key,etag:crypto.randomUUID(),size:text.length,customMetadata:options.customMetadata,text:async()=>text}
   records.set(key,object);return object
  },
 }
 const image={key:path,size:8,httpMetadata:{contentType:'image/webp'},customMetadata:{layout:source.layout,attempt},arrayBuffer:async()=>new Uint8Array(8).buffer}
 records.set(path,image)
 records.set(path+'.blueprint-v5',{size:100,customMetadata:{attempt},text:async()=>JSON.stringify(source)})
 const env={REPLAYS:bucket,OPENAI_API_KEY:'test-only'}
 const unthrottle=()=>{const meta=records.get(reviewKey)?.customMetadata;if(meta){meta.nextPollAt='0';meta.readUntil='0';meta.until='0'}}
 return{records,bucket,image,env,unthrottle}
}
const completed=(id='resp_saved')=>Response.json({id,status:'completed',output_text:JSON.stringify(verdict)})

test('GET review status is owner scoped and never creates a missing review',async()=>{
 const f=fixture(),before=[...f.records]
 const response=await handleMapArt(new Request('https://combat.test/api/map-art/'+key+'?terrain-review=1'),f.env,
  {verifyPlayer:async()=>({uid:'owner'}),fetcher:async()=>assert.fail('A missing GET cannot submit to a provider')})
 assert.equal(response.status,404);assert.deepEqual(await response.json(),{missing:true});assert.deepEqual([...f.records],before)
})

test('one background submission survives reopening and an expired lease using only its durable response ID',async()=>{
 const f=fixture(),calls:string[]=[]
 const provider=async(url:string,init:RequestInit)=>{
  calls.push(init.method+' '+url)
  if(init.method==='POST'){
   const body=JSON.parse(String(init.body))
   assert.equal(body.background,true);assert.equal(body.store,true)
   assert.deepEqual(body.input[0].content.filter((part:any)=>part.type==='input_image').map((part:any)=>part.image_url),
    [source.guide,'data:image/webp;base64,AAAAAAAAAAA=',source.style])
   return Response.json({id:'resp_saved',status:'queued'})
  }
  return calls.length===2?Response.json({id:'resp_saved',status:'in_progress'}):completed()
 }
 assert.equal((await reviewStoredArtwork(f.env,path,f.image,provider)).status,202)
 assert.equal(f.records.get(reviewKey).customMetadata.providerId,'resp_saved')
 f.unthrottle()
 assert.equal((await reviewStoredArtwork(f.env,path,f.image,provider,{start:false})).status,202)
 f.unthrottle()
 const ready=await reviewStoredArtwork(f.env,path,f.image,provider,{start:false})
 assert.equal(ready.status,200);assert.deepEqual(await ready.json(),{...verdict,routeRows:Array(20).fill('N'.repeat(10))})
 assert.equal((await reviewStoredArtwork(f.env,path,f.image,provider)).status,200)
 assert.equal(calls.filter(call=>call.startsWith('POST')).length,1)
 assert.deepEqual(calls.slice(1),Array(2).fill('GET https://api.openai.com/v1/responses/resp_saved'))
})

test('simultaneous review readers share a short read lease without another submission',async()=>{
 const f=fixture();await f.bucket.put(reviewKey,'pending',{customMetadata:{state:'reviewing',attempt,providerId:'resp_saved'}})
 let release!:(value:Response)=>void,entered!:()=>void,gets=0
 const waiting=new Promise<void>(resolve=>entered=resolve),result=new Promise<Response>(resolve=>release=resolve)
 const provider=async(_url:string,init:RequestInit)=>{assert.equal(init.method,'GET');gets++;entered();return result}
 const first=reviewStoredArtwork(f.env,path,f.image,provider,{start:false});await waiting
 assert.equal((await reviewStoredArtwork(f.env,path,f.image,provider,{start:false})).status,202)
 release(completed());assert.equal((await first).status,200);assert.equal(gets,1)
})

test('orphaned legacy and failed reviews never silently resubmit after lease expiry or reopening',async()=>{
 for(const state of ['reviewing','failed','ready']){
  const f=fixture();await f.bucket.put(reviewKey,'incomplete',{customMetadata:{state,attempt,until:'1'}})
  const before=[...f.records]
  for(const start of [false,true]){
   const result=await reviewStoredArtwork(f.env,path,f.image,async()=>assert.fail('No automatic billable repeat'),{start})
   assert.equal(result.status,state==='reviewing'?409:422)
   assert.equal((await result.json()).reviewFailed,true)
  }
  assert.deepEqual([...f.records],before)
 }
})

test('an ambiguous submission remains blocked; one explicit retry identity can purchase at most one review',async()=>{
 const f=fixture();let posts=0
 const provider=async(_url:string,init:RequestInit)=>{assert.equal(init.method,'POST');posts++;throw Error('SECRET network body')}
 const first=await reviewStoredArtwork(f.env,path,f.image,provider)
 assert.equal(first.status,502);assert.doesNotMatch(JSON.stringify(await first.json()),/SECRET/)
 for(const start of [false,true])assert.equal((await reviewStoredArtwork(f.env,path,f.image,provider,{start})).status,422)
 assert.equal(posts,1)
 const retryAttempt=crypto.randomUUID()
 assert.equal((await reviewStoredArtwork(f.env,path,f.image,provider,{retryAttempt})).status,502)
 assert.equal((await reviewStoredArtwork(f.env,path,f.image,provider,{retryAttempt})).status,422)
 assert.equal(posts,2)
})

test('transient retrieval errors retain the registered review and recover without resubmitting',async()=>{
 for(const failure of ['network','400','401','403','503','bad-json','early404']){
  const f=fixture();await f.bucket.put(reviewKey,'pending',{customMetadata:{state:'reviewing',attempt,providerId:'resp_saved',providerRegisteredAt:String(Date.now())}})
  let gets=0
  const provider=async(_url:string,init:RequestInit)=>{
   assert.equal(init.method,'GET');gets++
   if(gets>1)return completed()
   if(failure==='network')throw Error('offline')
   return failure==='bad-json'?new Response('{'):new Response('unavailable',{status:failure==='early404'?404:Number(failure)})
  }
  assert.equal((await reviewStoredArtwork(f.env,path,f.image,provider,{start:false})).status,202)
  assert.equal(f.records.get(reviewKey).customMetadata.providerId,'resp_saved')
  assert.equal(f.records.get(reviewKey).customMetadata.state,'reviewing','Access failures do not prove the paid job stopped')
  f.unthrottle()
  assert.equal((await reviewStoredArtwork(f.env,path,f.image,provider,{retryAttempt:crypto.randomUUID()})).status,200,'Even a retry gesture must recover the registered job instead of buying another one')
  assert.equal(gets,2)
 }
})

test('terminal provider failure and incomplete results stop polling without starting another review',async()=>{
 for(const result of [{id:'resp_saved',status:'failed'},{id:'resp_saved',status:'incomplete'},
  {id:'resp_saved',status:'completed',output_text:JSON.stringify({...verdict,photoReview:undefined})}]){
  const f=fixture();await f.bucket.put(reviewKey,'pending',{customMetadata:{state:'reviewing',attempt,providerId:'resp_saved'}})
  let calls=0
  const provider=async(_url:string,init:RequestInit)=>{calls++;assert.equal(init.method,'GET');return Response.json(result)}
  assert.equal((await reviewStoredArtwork(f.env,path,f.image,provider,{start:false})).status,422)
  const again=await reviewStoredArtwork(f.env,path,f.image,provider)
  assert.equal(again.status,422)
  assert.doesNotMatch((await again.json()).error,/без сохранённого результата/,'A known terminal failure is not reported as an orphaned submission')
  assert.equal(calls,1);assert.equal(f.records.get(reviewKey).customMetadata.state,'failed')
 }
})
