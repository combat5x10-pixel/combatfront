import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {reviewStoredArtwork} from '../server/map-art-review.mjs'

const path='workshop-art/v1/author/'+'a'.repeat(64),attempt='same-paid-attempt'
const plan={layout:'blueprint-layout-v4',guide:'data:image/jpeg;base64,'+readFileSync('qa/map-edit/hills-guide.jpg').toString('base64'),
  description:JSON.stringify({landscape:'plateau',corridors:[{kind:'road',networks:[{through:'A1–A20'},{through:'J1–J20'}]}]})}
const fields={schema:1,rows:Array(20).fill('ODN'.repeat(10)),reliefRows:Array(20).fill('P'.repeat(10)),projection:'orthographic',crossingCenters:[]}
function fixture(){
  const stored=new Map<string,any>()
  const bucket={
    async get(key:string){return stored.get(key)},
    async put(key:string,text:string,options:any={}){
      const prior=stored.get(key),condition=options.onlyIf
      if(condition instanceof Headers?prior&&condition.get('If-None-Match')==='*':condition&&prior?.etag!==condition.etagMatches)return null
      const value={etag:crypto.randomUUID(),size:new TextEncoder().encode(text).length,customMetadata:options.customMetadata,text:async()=>text}
      stored.set(key,value);return value
    },
  }
  const image={size:8,httpMetadata:{contentType:'image/webp'},customMetadata:{layout:plan.layout,attempt},arrayBuffer:async()=>new Uint8Array(8).buffer}
  const env={OPENAI_API_KEY:'test-only',REPLAYS:bucket}
  const source=(value:any=plan,metadata:any={attempt})=>bucket.put(path+'.blueprint-v4',JSON.stringify(value),{customMetadata:metadata})
  return {stored,bucket,image,env,source}
}

test('a completed grid is compared to the exact source before acceptance, and all verdicts are cached',async()=>{
  for(const layoutReview of [{status:'matches',issues:[]},{status:'mismatch',issues:['Нет центрального прохода между обрывами']},
    {status:'uncertain',issues:['Высота плато на снимке не подтверждается']}]){
    const f=fixture();await f.source();let calls=0
    const inspect=async(_url:string,options:RequestInit)=>{
      calls++
      const request=JSON.parse(String(options.body)),content=request.input[0].content
      assert.match(content[0].text,/AUTHOR BLUEPRINT/)
      assert.ok(content[0].text.includes(plan.description))
      assert.deepEqual(content.filter((c:any)=>c.type==='input_image').map((c:any)=>c.image_url),[
        plan.guide,'data:image/webp;base64,AAAAAAAAAAA=',
      ])
      assert.match(request.instructions,/SECOND image/)
      assert.match(request.instructions,/bypass routes on both flanks/)
      assert.ok(request.text.format.schema.required.includes('layoutReview'))
      return Response.json({status:'completed',output_text:JSON.stringify({...fields,layoutReview})})
    }
    for(let count=0;count<2;count++){
      const response=await reviewStoredArtwork(f.env,path,f.image,inspect)
      assert.equal(response.status,200)
      assert.deepEqual(await response.json(),{...fields,routeRows:Array(20).fill('N'.repeat(10)),layoutReview})
    }
    assert.equal(calls,1,'Reopening the same reviewed image does not bill another model request')
    assert.equal(f.stored.get(path+'.terrain-v4').customMetadata.attempt,attempt)
  }
})

test('missing, damaged or unrelated original blueprint prevents a paid review and cannot produce a pass',async()=>{
  for(const source of ['missing','other-attempt','invalid-json','old-layout']){
    const f=fixture();let calls=0
    if(source==='other-attempt')await f.source(plan,{attempt:'different-paid-attempt'})
    if(source==='invalid-json')await f.bucket.put(path+'.blueprint-v4','{',{customMetadata:{attempt}})
    if(source==='old-layout')await f.source({...plan,layout:'photo-layout-v3'})
    const response=await reviewStoredArtwork(f.env,path,f.image,async()=>{calls++;throw Error('must not call provider')})
    assert.equal(response.status,409)
    assert.equal(calls,0)
  }
})

test('incomplete or contradictory verification responses are never cached as accepted',async()=>{
  for(const layoutReview of [undefined,{status:'matches',issues:['Missing plateau']},{status:'uncertain',issues:[]},{status:'approved',issues:[]}]){
    const f=fixture();await f.source()
    const response=await reviewStoredArtwork(f.env,path,f.image,async()=>Response.json({status:'completed',output_text:JSON.stringify({...fields,layoutReview})}))
    assert.equal(response.status,502)
    assert.equal(f.stored.get(path+'.terrain-v4').customMetadata.state,'failed')
  }
})

test('a valid Unicode source and partial or corrupt review cache are handled without a false pass',async()=>{
  for(const cache of ['{',JSON.stringify({rows:fields.rows,crossingCenters:[],layoutReview:{status:'matches',issues:[]}})]){
    const f=fixture()
    await f.source({...plan,guide:'data:image/jpeg;base64,'+'A'.repeat(499970),description:'П'.repeat(64000)})
    assert.ok(f.stored.get(path+'.blueprint-v4').size>600000)
    await f.bucket.put(path+'.terrain-v4',cache,{customMetadata:{state:'ready',attempt}})
    let calls=0
    const layoutReview={status:'mismatch',issues:['Нет плато']}
    const response=await reviewStoredArtwork(f.env,path,f.image,async()=>{
      calls++;return Response.json({status:'completed',output_text:JSON.stringify({...fields,layoutReview})})
    },{retryAttempt:crypto.randomUUID()})
    assert.equal(response.status,200)
    assert.equal((await response.json()).layoutReview.status,'mismatch')
    assert.equal(calls,1)
  }
})

test('new review preserves distinct route classes; cached historical observations are not silently migrated',async()=>{
 const f=fixture();await f.source()
 const routeRows=Array(20).fill('N'.repeat(10));routeRows[9]='NRTPLBFVDU'
 const terrain={...fields,routeRows,layoutReview:{status:'matches',issues:[]}}
 const response=await reviewStoredArtwork(f.env,path,f.image,async(_url:string,options:RequestInit)=>{
  const request=JSON.parse(String(options.body))
  assert.ok(request.text.format.schema.required.includes('routeRows'))
  assert.match(request.instructions,/Never turn a ford into a bridge/)
  return Response.json({status:'completed',output_text:JSON.stringify(terrain)})
 })
 assert.deepEqual((await response.json()).routeRows,routeRows)
 const legacy={...fields,layoutReview:{status:'matches',issues:[]}}
 await f.bucket.put(path+'.terrain-v4',JSON.stringify(legacy),{customMetadata:{state:'ready',attempt}})
 const cached=await reviewStoredArtwork(f.env,path,f.image,()=>{throw Error('must not resubmit')})
 assert.deepEqual(await cached.json(),legacy)
})
