import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {handleMapGenerationSmoke} from '../server/map-generation-smoke.mjs'
import {generateDirectMapArt,inspectExistingMapArt} from '../server/map-art.mjs'

const url='https://example.test/api/workshop-smoke/map-edit',now=1_797_000_000
const secret=(expires:number)=>expires+'.'+'t'.repeat(64)
const token=secret(now+100)
function req(method='POST',tokenValue=token,overrides:RequestInit={},address=url) {
  return new Request(address,{method,...overrides,headers:{authorization:'Bearer '+tokenValue,...overrides.headers}})
}
test('disabled, expired, incorrect and long-lived smoke credentials cannot reach either storage or generation',async()=>{
  const loaders={loadArt:()=>assert.fail('No access'),loadFixture:()=>assert.fail('No fixture')}
  for(const [configured,received] of [[undefined,token],[token,''],[token,token.replace('t','u')],[secret(now),secret(now)],[secret(now+3601),secret(now+3601)],['weak','weak']]){
    for(const method of ['GET','POST'])assert.equal((await handleMapGenerationSmoke(req(method,received),{MAP_ART_SMOKE_TOKEN:configured},loaders,now)).status,404)
  }
  for(const [input,expected] of [[req('POST',token,{headers:{origin:'https://other.test'}}),403],
    [req('POST',token,{headers:{'sec-fetch-site':'cross-site'}}),403],[req('POST',token,{body:'{}'}),400],
    [req('GET',token,{},url+'?key=123'),400],[req('HEAD'),405],[req('GET',token,{},url.replace('https:','http:')),404]] as const){
    assert.equal((await handleMapGenerationSmoke(input,{MAP_ART_SMOKE_TOKEN:token},loaders,now)).status,expected)
  }
})
test('smoke returns stored WebP bytes from a single paid edit in its own R2 namespace',async()=>{
  const store=new Map<string,any>()
  const physicalPaths=new Set<string>()
  const bucket={
    async get(path:string){physicalPaths.add(path);const value=store.get(path);return value?{...value,size:value.blob.size,body:value.blob.stream(),text:()=>value.blob.text()}:null},
    async put(path:string,body:BlobPart,options:any={}){
      physicalPaths.add(path)
      const prior=store.get(path),condition=options.onlyIf
      if(condition instanceof Headers?prior&&condition.get('If-None-Match')==='*':condition&&prior?.etag!==condition.etagMatches)return null
      const object={etag:crypto.randomUUID(),blob:new Blob([body]),httpMetadata:options.httpMetadata,customMetadata:options.customMetadata}
      store.set(path,object);return object
    },
  }
  let submissions=0
  const webp='UklGRjYAAABXRUJQVlA4ICoAAACwAQCdASoCAAQAAUAmJaACdLoABGaAAP7udn+LYpD0P/52D+zf3o8AAAA='
  const loaders={loadArt:async()=>({inspectExistingMapArt,generateDirectMapArt:async(env:any,uid:string,key:string,input:any,deps:any)=>generateDirectMapArt(env,uid,key,input,{...deps,fetcher:async(address:string,init:any)=>{
    if(address==='https://api.openai.com/v1/models')return Response.json({data:[{id:'gpt-image-2.6-flare'}]})
    submissions++;assert.equal(address,'https://api.openai.com/v1/images/edits')
    const edit=JSON.parse(init.body)
    const file=(name:string)=>'data:image/jpeg;base64,'+readFileSync('qa/map-edit/'+name).toString('base64')
    assert.deepEqual(edit.images,[{image_url:file('style-atlas-v5.jpg')}])
    assert.match(edit.prompt,/photorealistic satellite orthophoto/)
    assert.match(edit.prompt,/SEMANTIC LANDSCAPE PLAN:/)
    const events=['image_edit.partial_image','image_edit.completed'].map(type=>'data: '+JSON.stringify({type,b64_json:webp})+'\n\n')
    return new Response(events.join(''),{headers:{'content-type':'text/event-stream'}})
  }})}),loadFixture:async()=>{
    const image=(name:string)=>'data:image/jpeg;base64,'+readFileSync('qa/map-edit/'+name).toString('base64')
    return {layout:'landscape-photo-v5',guideRole:'composition-reference-v2',generationRecipe:'natural-v181-refined-v1',guide:image('landscape-guide-v5.jpg'),style:image('style-atlas-v5.jpg'),description:JSON.parse(readFileSync('qa/map-edit/photo-fixture-v5.json','utf8')).description}
  }}
  const env={MAP_ART_SMOKE_TOKEN:token,OPENAI_API_KEY:'test',REPLAYS:bucket}
  const run=(method:string)=>handleMapGenerationSmoke(req(method),env,loaders,now)
  assert.equal((await run('GET')).status,404)
  const forwardedEmpty=req('POST',token,{body:new Uint8Array(0)})
  const start=await Promise.all([handleMapGenerationSmoke(forwardedEmpty,env,loaders,now),run('POST')])
  assert.ok(start.every(response=>response.status===200||response.status===202))
  assert.ok(start.some(response=>response.status===200))
  for(const method of ['GET','POST']){
    const response=await run(method)
    assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/webp')
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),Buffer.from(webp,'base64'))
  }
  assert.equal(submissions,1);assert.equal(physicalPaths.size,3)
  assert.ok([...store.values()].some(object=>object.customMetadata?.layout==='landscape-photo-v5'))
  assert.ok([...physicalPaths].every(path=>path.startsWith('workshop-smoke/v1/direct-edit/')))
})
