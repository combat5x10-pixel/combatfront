import assert from 'node:assert/strict'
import test from 'node:test'
import {readMapArtRetryFeedback} from '../server/map-art-retry-feedback.mjs'

const key='c'.repeat(64),uid='designer/one',path='workshop-art/v1/designer%2Fone/'+key
const description=JSON.stringify({landscape:'steppe',notes:['two flank roads']})
const review={layoutReview:{status:'mismatch',issues:['Отсутствует западная дорога.','Обрывы слились.']},photoReview:{status:'photographic',issues:[]},projection:'directional'}
function fixture(){
  const records=new Map<string,any>(),reads:string[]=[]
  const put=(key:string,data:any,customMetadata:any)=>{const text=JSON.stringify(data);records.set(key,{size:Buffer.byteLength(text),customMetadata,text:async()=>text})}
  put(path,{}, {attempt:'saved-attempt',layout:'landscape-photo-v5'})
  put(path+'.blueprint-v5',{layout:'landscape-photo-v5',description},{attempt:'saved-attempt',layout:'landscape-photo-v5'})
  put(path+'.terrain-v5',review,{attempt:'saved-attempt',state:'ready'})
  const bucket={async get(key:string){reads.push(key);return records.get(key)},put(){assert.fail('Feedback must not write or start work')}}
  return {records,reads,put,bucket,read:()=>readMapArtRetryFeedback(bucket,uid,key,description)}
}

test('explicit variant feedback is drawn from the exact owned source and matching saved rejected review',async()=>{
  const f=fixture()
  assert.deepEqual(await f.read(),{sourceKey:key,sourceAttempt:'saved-attempt',layoutStatus:'mismatch',photoStatus:'photographic',projection:'directional',issues:review.layoutReview.issues})
  assert.deepEqual(f.reads,[path,path+'.blueprint-v5',path+'.terrain-v5'])
})

test('feedback never crosses owners or authored revisions and ignores incomplete or foreign review attempts',async()=>{
  const invalid=[
    (f:ReturnType<typeof fixture>)=>f.records.get(path).customMetadata.state='direct',
    (f:ReturnType<typeof fixture>)=>f.records.get(path).customMetadata.attempt=undefined,
    (f:ReturnType<typeof fixture>)=>f.records.get(path+'.blueprint-v5').customMetadata.attempt='foreign',
    (f:ReturnType<typeof fixture>)=>f.put(path+'.blueprint-v5',{layout:'landscape-photo-v5',description:description+' '},{attempt:'saved-attempt',layout:'landscape-photo-v5'}),
    (f:ReturnType<typeof fixture>)=>f.records.get(path+'.terrain-v5').customMetadata.attempt='foreign',
    (f:ReturnType<typeof fixture>)=>f.records.get(path+'.terrain-v5').customMetadata.state='reviewing',
    (f:ReturnType<typeof fixture>)=>f.records.delete(path+'.terrain-v5'),
    (f:ReturnType<typeof fixture>)=>f.put(path+'.terrain-v5',{...review,photoReview:undefined},{attempt:'saved-attempt',state:'ready'}),
  ]
  for(const alter of invalid){const f=fixture();alter(f);assert.equal(await f.read(),undefined)}
  const f=fixture()
  assert.equal(await readMapArtRetryFeedback(f.bucket,'other-owner',key,description),undefined)
  assert.equal(f.reads.length,1)
  assert.ok(f.reads[0].startsWith('workshop-art/v1/other-owner/'))
  for(const value of [undefined,'../'+key,key+'0','x'.repeat(64)])assert.equal(await readMapArtRetryFeedback(f.bucket,uid,value,description),undefined)
  assert.equal(f.reads.length,1,'Malformed references never reach storage')
})

test('a valid matching photo needs no correction, while projection failure alone remains actionable',async()=>{
  const f=fixture(),matching={...review,layoutReview:{status:'matches',issues:[]},projection:'orthographic'}
  f.put(path+'.terrain-v5',matching,{attempt:'saved-attempt',state:'ready'})
  assert.equal(await f.read(),undefined)
  f.put(path+'.terrain-v5',{...matching,projection:'directional'},{attempt:'saved-attempt',state:'ready'})
  const feedback=await f.read()
  assert.equal(feedback.projection,'directional');assert.deepEqual(feedback.issues,[])
})

test('feedback deduplicates and bounds correction text without forwarding a review image or grid',async()=>{
  const f=fixture(),issues=Array.from({length:12},(_,i)=>String(i)+'-'+('т'.repeat(450)))
  f.put(path+'.terrain-v5',{...review,rows:['private grid'],layoutReview:{status:'mismatch',issues},photoReview:{status:'diagrammatic',issues:[issues[0],'Симметричные склоны.']}},{attempt:'saved-attempt',state:'ready'})
  const feedback=await f.read()
  assert.equal(feedback.issues.length,6)
  assert.ok(feedback.issues.every((issue:string)=>issue.length===300))
  assert.doesNotMatch(JSON.stringify(feedback),/private grid|rows/)
})

test('oversized or malformed saved reviews are ignored and storage failures stop before buying a blind retry',async()=>{
  const f=fixture()
  f.records.get(path+'.terrain-v5').size=250001
  assert.equal(await f.read(),undefined)
  const broken={async get(){throw new Error('storage unavailable')}}
  await assert.rejects(readMapArtRetryFeedback(broken,uid,key,description),/storage unavailable/)
})
