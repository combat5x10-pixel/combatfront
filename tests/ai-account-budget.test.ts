import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {aiReserve,aiSettle,callGameAI,withAiAccount} from '../server/ai-router.mjs'
import {handleBrigadeRequest} from '../server/brigade.mjs'

import {decodeMapBase64,handleMapArt,generateDirectMapArt,storeMapWebP,inspectExistingMapArt} from '../server/map-art.mjs'

const DAY=20765
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync('drizzle/0008_ai_budget.sql','utf8'))
 sql.prepare('INSERT INTO ai_daily_budget VALUES(?,0,20,2,10,5)').run(DAY-1)
 sql.exec(readFileSync('drizzle/0020_ai_account_budget.sql','utf8'))
 sql.exec(readFileSync('drizzle/0029_player_language_preferences.sql','utf8'))
 sql.exec(readFileSync('drizzle/0031_ai_trial_budget.sql','utf8'))
 let fail:string|null=null
 const prepare=(query:string,args:unknown[]=[])=>({
  bind(...values:unknown[]){return prepare(query,values)},
  async first(){return sql.prepare(query).get(...args)??null},
  execute(){if(fail&&query.includes(fail)){fail=null;throw new Error('simulated interrupted D1 batch')}return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}}},
  async run(){return this.execute()},
 })
 const DB={prepare,async batch(statements:ReturnType<typeof prepare>[]){sql.exec('BEGIN');try{const results=statements.map(s=>s.execute());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}}
 const env={DB,AI_DAILY_BUDGET_USD:.001,AI_ACCOUNT_DAILY_BUDGET_USD:.0006,OPENAI_API_KEY:'synthetic-test-key'}
 return {sql,env,account:(uid:string)=>withAiAccount(env,uid),failOnce:(pattern:string)=>{fail=pattern},global:()=>sql.prepare('SELECT * FROM ai_daily_budget WHERE day=?').get(DAY) as any,accountRow:(uid:string)=>sql.prepare('SELECT * FROM ai_account_daily_budget WHERE uid=? AND day=?').get(uid,DAY) as any}
}

test('additive migration preserves global ledger and bounds each account independently',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 assert.deepEqual({...f.sql.prepare('SELECT * FROM ai_daily_budget WHERE day=?').get(DAY-1)!},{day:DAY-1,reserved:0,spent:20,requests:2,input_tokens:10,output_tokens:5})
 await aiReserve(f.account('alice'),DAY,600,'alice-first')
 await assert.rejects(()=>aiReserve(f.account('alice'),DAY,1,'alice-exhausted'),{status:429})
 await aiReserve(f.account('bob'),DAY,400,'bob-first')
 assert.equal(f.global().reserved,1000);assert.equal(f.global().requests,2)
 assert.equal(f.accountRow('alice').reserved,600);assert.equal(f.accountRow('bob').reserved,400)
 await assert.rejects(()=>aiReserve(f.account('bob'),DAY,1,'global-exhausted'),{status:429})
 assert.equal(f.global().reserved,1000,'Failed reserve charges neither account nor global budget')
})

test('reservation and settlement retries do not double charge or release another account',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const alice=f.account('alice'),bob=f.account('bob'),reservation=await aiReserve(alice,DAY,400,'repeated')
 assert.equal(reservation.acquired,true)
 assert.deepEqual(await aiReserve(alice,DAY,400,'repeated'),{id:'repeated',acquired:false})
 await assert.rejects(()=>aiReserve(bob,DAY,400,'repeated'),{status:409})
 await aiSettle(bob,DAY,400,30,{input_tokens:10,output_tokens:4},reservation)
 assert.equal(f.global().reserved,400)
 await aiSettle(alice,DAY,400,30,{input_tokens:10,output_tokens:4},reservation)
 await aiSettle(alice,DAY,400,30,{input_tokens:10,output_tokens:4},reservation)
 assert.equal(f.global().reserved,0);assert.equal(f.global().spent,30);assert.equal(f.global().requests,1)
 assert.equal(f.global().input_tokens,10);assert.equal(f.accountRow('alice').spent,30)
 await assert.rejects(()=>aiReserve(alice,DAY,400,'repeated'),{status:409})
})

test('interrupted reservation and settlement roll back both counters and safely resume',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const env=f.account('alice')
 f.failOnce('UPDATE ai_account_daily_budget')
 await assert.rejects(()=>aiReserve(env,DAY,400,'interrupted'),/interrupted/)
 assert.equal(f.global(),undefined);assert.equal(f.accountRow('alice'),undefined)
 assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM ai_budget_reservations').get()!.n,0)
 const reservation=await aiReserve(env,DAY,400,'interrupted')
 f.failOnce('UPDATE ai_account_daily_budget')
 await assert.rejects(()=>aiSettle(env,DAY,400,20,{},reservation),/interrupted/)
 assert.equal(f.global().reserved,400);assert.equal(f.global().spent,0)
 assert.equal(f.accountRow('alice').reserved,400)
 await aiSettle(env,DAY,400,20,{},reservation)
 assert.equal(f.global().reserved,0);assert.equal(f.global().spent,20)
 assert.equal(f.sql.prepare('SELECT status FROM ai_budget_reservations WHERE id=?').get('interrupted')!.status,'settled')
})

test('authenticated dispatch overrides forged account names in request and environment',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const response=await handleBrigadeRequest(new Request('https://game.test/api/brigade/tactics',{method:'POST',headers:{authorization:'Bearer account-budget-scope-test'},body:JSON.stringify({uid:'victim',AI_ACCOUNT_UID:'victim'})}),{...f.env,AI_ACCOUNT_UID:'victim'},{verifyPlayer:async()=>({uid:'verified-player'}),tactics:async({env}:any)=>{await aiReserve(env,DAY,100,'trusted-scope');return {ok:true}}})
 assert.equal(response.status,200)
 assert.equal(f.accountRow('verified-player').reserved,100);assert.equal(f.accountRow('victim'),undefined)
})

test('paid model calls use both budgets, settle exact usage and retain uncertain costs',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const options={env:f.account('alice'),input:[{role:'user',content:'hello'}],schema:{type:'object',properties:{ok:{type:'boolean'}}},name:'account_budget_test',maxTokens:100,now:DAY*86400000}
 let calls=0
 const result=await callGameAI({...options,fetcher:async()=>{calls++;return Response.json({status:'completed',usage:{input_tokens:100,output_tokens:20},output_text:'{"ok":true}'})}})
 assert.equal(calls,1);assert.equal(result.result.ok,true);assert.equal(f.global().reserved,0);assert.equal(f.accountRow('alice').spent,20)
 await assert.rejects(()=>callGameAI({...options,fetcher:async()=>{calls++;throw new Error('connection interrupted')}}),{status:503})
 assert.equal(calls,2);assert.equal(f.global().reserved,0);assert.ok(f.accountRow('alice').spent>20)
 const spent=f.accountRow('alice').spent
 await assert.rejects(()=>callGameAI({...options,env:withAiAccount({...f.env,AI_ACCOUNT_DAILY_BUDGET_USD:0},'alice'),fetcher:async()=>{calls++;throw new Error('must not call provider')}}),{status:429})
 assert.equal(calls,2);assert.equal(f.accountRow('alice').spent,spent)
})


test('workshop generation bypasses game budgets, isolates owners and fences concurrent or stale requests',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 type ArtObject={etag:string,blob:Blob,customMetadata:Record<string,string>,httpMetadata?:{contentType:string}}
 type Options={onlyIf?:Headers|{etagMatches:string},customMetadata?:Record<string,string>,httpMetadata?:{contentType:string}}
 const objects=new Map<string,ArtObject>()
 const bucket={
  async get(key:string){
   const item=objects.get(key)
   return item?{...item,key,size:item.blob.size,body:item.blob.stream(),text:()=>item.blob.text()}:null
  },
  async put(key:string,data:BlobPart|ReadableStream,options:Options={}){
   const prior=objects.get(key)
   const condition=options.onlyIf
   if(condition instanceof Headers){
    if(prior&&condition.get('If-None-Match')==='*')return null
   }else if(condition&&prior?.etag!==condition.etagMatches)return null
   const item={etag:crypto.randomUUID(),blob:data instanceof ReadableStream?await new Response(data).blob():new Blob([data]),customMetadata:options.customMetadata??{},httpMetadata:options.httpMetadata}
   objects.set(key,item)
   return item
  }
 }
 const env={...f.env,AI_DAILY_BUDGET_USD:0,AI_ACCOUNT_DAILY_BUDGET_USD:0,REPLAYS:bucket}
 const jpeg='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAEAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDBooor0D5g/9k='
 const style='data:image/jpeg;base64,'+readFileSync('qa/map-edit/mining-camera.jpg').toString('base64')
 const input={layout:'landscape-photo-v5',generationRecipe:'natural-v181-refined-v1',guideRole:'composition-reference-v2',guide:jpeg,style,description:JSON.stringify({landscape:'open',landscapeIntent:'natural-terrain-v1',
   spatialAnchors:{coordinates:'Normalized [0,1], origin top-left; x increases east, y increases south.',regions:[],northToSouth:[],elevationOrder:[],routes:[]}})}
 const uri=(k:string)=>'https://example.invalid/api/map-art/'+k.repeat(64)
 const post=(k:string,body=input,attempt=crypto.randomUUID())=>new Request(uri(k),{method:'POST',body:JSON.stringify(body),headers:{'x-map-art-attempt':attempt}})
 const image='UklGRjYAAABXRUJQVlA4ICoAAACwAQCdASoCAAQAAUAmJaACdLoABGaAAP7udn+LYpD0P/52D+zf3o8AAAA='
 let calls=0
 const bytes=Buffer.from(image,'base64')
 const frame=(type:string)=>new TextEncoder().encode('data: '+JSON.stringify({type,b64_json:image})+'\n\n')
 let stream!:ReadableStreamDefaultController<Uint8Array>
 const deps={createPipe:()=>new TransformStream(),verifyPlayer:async()=>({uid:'artist'}),fetcher:async(url:string,options:RequestInit)=>{
   if(options.method==='GET'&&url.endsWith('/models'))return Response.json({data:[{id:'gpt-image-2.5-sunburst'},{id:'gpt-image-2.6-sunburst'},{id:'gpt-image-2.6-flare'}]})
   calls++
   assert.equal(options.method,'POST')
   assert.equal(url,'https://api.openai.com/v1/images/edits')
   const body=JSON.parse(String(options.body))
   assert.equal(body.model,'gpt-image-2.6-flare','The restored v181 renderer takes priority over catalogue order');assert.equal(body.quality,'high')
   assert.equal(body.size,'1024x2048');assert.equal(body.complexity,'high')
   assert.equal(body.stream,true);assert.equal(body.partial_images,1);assert.equal(body.output_format,'webp')
   assert.deepEqual(body.images,[{image_url:input.style}],'The composition reference remains available for review without conditioning the generated photograph')
   for(const field of ['input_fidelity','strength','controlnet','seed'])assert.equal(body[field],undefined,'Only documented image edit parameters are submitted')
   if(calls!==1)return Response.json({data:[{b64_json:image}]})
   return new Response(new ReadableStream({start(controller){stream=controller;stream.enqueue(frame('image_edit.partial_image'))}}),{headers:{'content-type':'text/event-stream'}})
 }}
 const get=(k:string,query='')=>handleMapArt(new Request(uri(k)+query),env,deps)
 const path=(k:string)=>'workshop-art/v1/artist/'+k.repeat(64)
 assert.equal((await handleMapArt(post('a',{...input,guide:'bad'}),env,deps)).status,400)
 assert.equal((await handleMapArt(post('a'),env)).status,401)
 const attempt=crypto.randomUUID()
 const requests=[handleMapArt(post('a',input,attempt),env,deps),handleMapArt(post('a',input,attempt),env,deps)]
 const duplicate=await Promise.race(requests)
 assert.equal(duplicate.status,202)
 for(let i=0;i<50&&!objects.get(path('a'))?.customMetadata.previewVersion;i++) await new Promise(resolve=>setTimeout(resolve,5))
 const partial=await (await get('a')).json()
 assert.equal(partial.providerState,'drawing');assert.equal(partial.stage,'rendering')
 assert.equal(partial.previewVersion,1);assert.ok(partial.lastProgressAt>=partial.registeredAt)
 assert.deepEqual(Buffer.from(await (await get('a','?preview=1')).arrayBuffer()),bytes)
 const second={...deps,verifyPlayer:async()=>({uid:'second'})}
 assert.equal((await handleMapArt(new Request(uri('a')+'?preview=1'),env,second)).status,404)
 assert.equal((await handleMapArt(new Request(uri('a')),env,second)).status,404)
 stream.enqueue(frame('image_edit.completed'));stream.close()
 const delivered=(await Promise.all(requests)).find(response=>response.status===200)!
 assert.equal(delivered.headers.get('content-type'),'image/webp')
 assert.equal(delivered.headers.get('x-map-art-timing-profile'),'flare-2.6-high-1024x2048-v181-refined-v1')
 assert.equal(objects.get(path('a'))?.customMetadata.model,'gpt-image-2.6-flare')
 assert.deepEqual(Buffer.from(await delivered.arrayBuffer()),bytes)
 assert.equal((await handleMapArt(post('a'),env,deps)).headers.get('content-type'),'image/webp')
 assert.equal(calls,1)
 await bucket.put(path('b')+'.error','Failure from prior deployment')
 assert.equal((await get('b')).status,422)
 assert.equal((await handleMapArt(post('b'),env,deps)).status,200)
 await bucket.put(path('c'),'expired lease',{customMetadata:{state:'direct',attempt,until:'1'}})
 assert.equal((await get('c')).status,422)
 assert.equal((await handleMapArt(post('c',input,attempt),env,deps)).status,422)
 assert.equal((await handleMapArt(post('c'),env,deps)).status,200)
 const rejected={...deps,fetcher:async()=>new Response(null,{status:429})}
 assert.equal((await handleMapArt(post('d',input,attempt),env,rejected)).status,422)
 assert.equal((await get('d')).status,422)
 assert.equal((await handleMapArt(post('d',input,attempt),env,deps)).status,422)
 assert.equal((await handleMapArt(post('d'),env,deps)).status,200)
 // The owner can diagnose an old v169 refusal against the live catalogue with GET only.
 await bucket.put(path('6'),'У проекта генератора нет доступа к модели изображений.',{customMetadata:{state:'failed',attempt}})
 const fallbackReads:string[]=[]
 const fallbackFetcher=async(url:string,options:RequestInit)=>{
   fallbackReads.push(options.method+' '+url)
   if(options.method==='GET')return Response.json({data:[{id:'gpt-image-2.6-flare'},{id:'gpt-image-2'},{id:'unrelated-image-model'}]})
   const body=JSON.parse(String(options.body))
   assert.equal(body.model,'gpt-image-2');assert.equal(body.size,'1024x2048')
   assert.equal(body.complexity,undefined);assert.equal(body.output_format,'webp')
   return Response.json({data:[{b64_json:image}]})
 }
 const inspectFallback={fetcher:fallbackFetcher,checkModelAccess:true}
 const legacyReport=await (await inspectExistingMapArt(env,await bucket.get(path('6')),inspectFallback)).json()
 assert.equal(legacyReport.modelAccess.status,'listed');assert.equal(legacyReport.modelAccess.selected,'gpt-image-2')
 assert.equal(legacyReport.providerCode,undefined);assert.equal(fallbackReads.length,1)
 assert.equal((await handleMapArt(post('6'),env,{...deps,fetcher:fallbackFetcher})).status,200)
 assert.equal(objects.get(path('6'))?.customMetadata.model,'gpt-image-2')
 assert.equal(fallbackReads.filter(entry=>entry.startsWith('POST')).length,1)
 assert.equal(fallbackReads.filter(entry=>entry==='GET https://api.openai.com/v1/models').length,2)
 // No compatible model means no billable request. A restricted models.read scope
 // alone cannot prevent a previously working images.write-only key from editing.
 let deniedPosts=0
 const excluded={...deps,fetcher:async(_url:string,options:RequestInit)=>{
   if(options.method==='GET')return Response.json({data:[{id:'unrelated-image-model'}]})
   deniedPosts++;return new Response(null,{status:403})
 }}
 assert.equal((await handleMapArt(post('5'),env,excluded)).status,422);assert.equal(deniedPosts,0)
 const scoped={...deps,fetcher:async(_url:string,options:RequestInit)=>{
   if(options.method==='GET')return Response.json({error:{code:'insufficient_permissions'}},{status:403})
   deniedPosts++;assert.equal(JSON.parse(String(options.body)).model,'gpt-image-2.6-flare','Unverified catalogue access still attempts the preferred renderer first')
   return Response.json({error:{code:'unsupported_country_region_territory'}},{status:403})
 }}
 const forbidden=await (await handleMapArt(post('5'),env,scoped)).json()
 assert.match(forbidden.error,/регион/);assert.equal(deniedPosts,1)
 const rejection=await (await inspectExistingMapArt(env,await bucket.get(path('5')),{...scoped,checkModelAccess:true})).json()
 assert.equal(rejection.providerHttpStatus,403);assert.equal(rejection.providerCode,'unsupported_country_region_territory')
 assert.equal(rejection.modelAccess.status,'unverified');assert.equal(deniedPosts,1)
 const candidates=['gpt-image-2.6-flare','gpt-image-2.5-flare','gpt-image-2.5-flare-2026-09-08',
   'gpt-image-2','gpt-image-2-2026-04-21','gpt-image-2.6-sunburst','gpt-image-2.5-sunburst','gpt-image-2.5-sunburst-2026-09-08']
 const resolved:string[]=[]
 let lastAllowed=true,accepted=0
 const chain={...deps,fetcher:async(_url:string,options:RequestInit)=>{
   if(options.method==='GET')return Response.json({data:candidates.map(id=>({id}))})
   const body=JSON.parse(String(options.body));resolved.push(body.model)
   if(lastAllowed&&body.model===candidates.at(-1)){
     accepted++;assert.equal(body.complexity,undefined)
     return Response.json({data:[{b64_json:image}]})
   }
   return Response.json({error:{code:'model_not_found'}},{status:404})
 }}
 assert.equal((await handleMapArt(post('4'),env,chain)).status,200)
 assert.deepEqual(resolved,candidates);assert.equal(accepted,1)
 assert.equal(objects.get(path('4'))?.customMetadata.model,candidates.at(-1),'Fallback metadata names the actual renderer')
 assert.equal(objects.get(path('4'))?.customMetadata.timingProfile,candidates.at(-1)+'-high-1024x2048')
 lastAllowed=false;resolved.length=0
 const exhausted=await (await handleMapArt(post('3'),env,chain)).json()
 assert.match(exhausted.error,/5 минут/);assert.deepEqual(resolved,candidates)
 assert.equal((await handleMapArt(post('3'),env,chain)).status,422)
 assert.deepEqual(resolved,candidates)
 const held=objects.get(path('3'))!.customMetadata
 held.deniedModelTimes=JSON.stringify(Object.fromEntries(candidates.map(name=>[name,Date.now()-301000])))
 lastAllowed=true
 assert.equal((await handleMapArt(post('3'),env,chain)).status,200)
 assert.equal(accepted,2);assert.deepEqual(resolved,[...candidates,...candidates])
 // Even a model_not_found frame after HTTP acceptance might belong to a billed edit.
 let started=0
 const acceptedError={...deps,fetcher:async(_url:string,options:RequestInit)=>{
   if(options.method==='GET')return Response.json({data:candidates.map(id=>({id}))})
   started++
   return new Response('data: '+JSON.stringify({type:'error',code:'model_not_found'})+'\n\n',{headers:{'content-type':'text/event-stream'}})
 }}
 assert.equal((await handleMapArt(post('2'),env,acceptedError)).status,422);assert.equal(started,1)
 const unknown={...deps,fetcher:async()=>{throw Error('lost direct connection')}}
 assert.equal((await handleMapArt(post('e'),env,unknown)).status,422)
 assert.equal((await get('e')).status,422)
 await bucket.put(path('f'),'known background job',{customMetadata:{state:'job',attempt:'test',startedAt:'1',stage:'rendering',providerId:'resp_fixture',sequence:'1'}})
 const replayUnavailable={...deps,fetcher:async()=>Response.json({status:'in_progress',output:[{type:'image_generation_call',result:null}]})}
 assert.equal((await handleMapArt(new Request(uri('f')),env,replayUnavailable)).status,422)
 assert.equal(objects.get(path('f'))?.customMetadata.providerId,'resp_fixture')
 assert.equal((await generateDirectMapArt(env,'artist','f'.repeat(64),input,{...deps,attempt})).status,200)
 // A newer client or the owner's read-only recovery can finish a v160 job even
 // if nobody polled for hours and its SSE still claims it is drawing.
 await bucket.put(path('9'),'from v160',{customMetadata:{state:'job',attempt:'old',providerId:'resp_fixture',stage:'rendering',startedAt:'1',sequence:'0'}})
 let recoveredReads=0
 const inspection={...deps,fetcher:async(url:string,options:RequestInit)=>{
   recoveredReads++;assert.equal(options.method,'GET');assert.ok(!url.includes('?'))
   return Response.json({created_at:1700000000,completed_at:1700000127,status:'completed',output:[{type:'image_generation_call',result:image}]})
 }}
 const stored=await bucket.get(path('9'))
 const recovered=await inspectExistingMapArt(env,{...stored,key:path('9')},inspection)
 assert.equal(recovered.status,200);assert.equal(recovered.headers.get('x-map-art-duration-ms'),'127000')
 assert.equal(recovered.headers.get('x-map-art-timing-profile'),'sunburst-2.6-max-1024x2048-v1')
 assert.deepEqual(Buffer.from(await recovered.arrayBuffer()),Buffer.from(image,'base64'))
 assert.equal((await get('9')).headers.get('x-map-art-duration-ms'),'127000');assert.equal(recoveredReads,1)
 // The provider may repeat an unchanged state. Fresh provider contact is recorded
 // without inventing a more recent transition or resetting its elapsed time.
 await bucket.put(path('8'),'same job',{customMetadata:{state:'job',attempt:'active',providerId:'resp_fixture',stage:'rendering',providerState:'drawing',startedAt:String(Date.now()-20000),providerCheckedAt:'1000',lastProgressAt:'1000'}})
 const repeat={...deps,fetcher:async()=>Response.json({status:'in_progress',output:[{type:'image_generation_call',status:'generating',result:null}]})}
 const repeated=await (await handleMapArt(new Request(uri('8')),env,repeat)).json()
 assert.equal(repeated.providerState,'drawing');assert.ok(repeated.providerCheckedAt>1000);assert.equal(repeated.lastProgressAt,1000)
 const rows=f.sql.prepare("SELECT status FROM ai_budget_reservations WHERE id LIKE 'map-art:%'").all()
 assert.equal(rows.length,0)
 assert.equal(calls,5)
})

test('large map art preserves bytes across base64 block and final padding boundaries',()=>{
 const source=Buffer.alloc(8*1024*1024+1)
 for(let i=0;i<source.length;i++)source[i]=i%251
 for(const length of [32767,32768,32769,source.length]){
  const sample=source.subarray(0,length)
  assert.equal(Buffer.compare(decodeMapBase64(sample.toString('base64')),sample),0)
 }
})

test('WebP response streams across split JSON fields, quartets and escaped slashes',async()=>{
 const image=Buffer.alloc(73,255)
 image.write('RIFF',0);image.writeUInt32LE(image.length-8,4);image.write('WEBP',8)
 const json=JSON.stringify({data:[{b64_json:image.toString('base64')}]}).replaceAll('/',String.fromCharCode(92)+'/')
 const response=new Response(new ReadableStream({start(controller){
  for(const byte of Buffer.from(json))controller.enqueue(Uint8Array.of(byte))
  controller.close()
 }}))
 const createPipe=(size:number)=>{assert.equal(size,image.length);return new TransformStream()}
 let stored:Buffer|null=null
 const bucket={put:async(_path:string,stream:ReadableStream)=>{stored=Buffer.from(await new Response(stream).arrayBuffer());return {}}}
 assert.equal(await storeMapWebP(response,bucket,'test',{},createPipe),image.length)
 assert.deepEqual(stored,image)
 await assert.rejects(storeMapWebP(Response.json({data:[{b64_json:image.subarray(0,20).toString('base64')}]}),bucket,'test',{},createPipe))
 const lostFence={put:async()=>null}
 assert.equal(await storeMapWebP(Response.json({data:[{b64_json:image.toString('base64')}]}),lostFence,'test',{},createPipe),null)
 await assert.rejects(storeMapWebP(Response.json({data:[{b64_json:image.toString('base64')}]}),{put:async()=>{throw new Error('store unavailable')}},'test',{},createPipe),/store unavailable/)
})

test('R2 starts consuming a large image before provider finishes, with bounded output chunks',async()=>{
 const length=12*1024*1024, stride=24*1024
 let generated=0,reading=false
 const response=new Response(new ReadableStream({pull(controller){
  if(!generated){
   const header=Buffer.alloc(12);header.write('RIFF');header.writeUInt32LE(length-8,4);header.write('WEBP',8)
   controller.enqueue(Buffer.from('{"data":[{"b64_json":"'+header.toString('base64')))
   generated=12
  }else if(generated<length){
   const n=Math.min(stride,length-generated)
   controller.enqueue(Buffer.from(Buffer.alloc(n,33).toString('base64')))
   generated+=n
  }else{controller.enqueue(Buffer.from('"}]}'));controller.close()}
 }},{highWaterMark:0}))
 let consumed=0
 const bucket={put:async(_key:string,body:ReadableStream<Uint8Array>)=>{
  assert.ok(generated<length);reading=true
  const reader=body.getReader()
  for(;;){
   const {value,done}=await reader.read();if(done)break
   assert.ok(value.length<=stride)
   assert.ok(generated-consumed<=stride*4)
   consumed+=value.length
  }
  return {}
 }}
 assert.equal(await storeMapWebP(response,bucket,'map',{},(size:number)=>{
  assert.equal(size,length);return new TransformStream()
 }),length)
 assert.equal(reading,true);assert.equal(consumed,length)
})
