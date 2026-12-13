import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// Exercise the deployed module boundaries and actual baked fixture. Every
// provider request is intercepted; this verifies the pipeline, not image quality.
export async function verifyMapPhotorealismWorker(worker) {
  const fixture=(await import(pathToFileURL(resolve('dist/server/map-test-fixture.js')).href)).default;
  const authoredDescription=JSON.parse(fixture.description);
  assert.equal(authoredDescription.landscapeIntent,'natural-terrain-v1','the emitted fixture must use the current natural-landscape contract');
  assert.equal(fixture.guideRole,'composition-reference-v2');
  assert.equal(fixture.generationRecipe,'natural-v181-refined-v1');
  assert.equal(authoredDescription.spatialAnchors.regions.length,15,'the emitted regression must retain every authored region');
  assert.equal(authoredDescription.spatialAnchors.routes.length,14,'the emitted regression must retain every authored route');
  const uid='photorealism-worker-check',email='photorealism-worker@example.test';
  const activeRevision='landscape-photo-v5-v181-refined-2026-11-23',naturalCompositionRevision='landscape-photo-v5-natural-composition-2026-11-23',compositionRevision='landscape-photo-v5-composition-2026-11-23',orientationRevision='landscape-photo-v5-orientation-2026-11-23',passagesRevision='landscape-photo-v5-passages-2026-11-23',semanticRevision='landscape-photo-v5-semantic-2026-11-23',naturalRevision='landscape-photo-v5-natural-2026-11-23',routesRevision='landscape-photo-v5-routes-2026-11-23',reliefRevision='landscape-photo-v5-relief-2026-11-23',previousRevision='landscape-photo-v5-plateau-2026-11-23';
  const records=new Map(),touched=new Set();let sequence=0,edits=0,reviews=0,reviewPolls=0,models=0;
  const conditionMatches=(previous,condition)=>condition instanceof Headers?
    !(condition.get('if-none-match')==='*'&&previous):
    !condition?.etagMatches||previous?.etag===condition.etagMatches;
  const bucket={
    async get(key){
      touched.add(key);const saved=records.get(key);if(!saved)return null;
      const response=new Response(saved.bytes);
      return {...saved,body:response.body,text:()=>response.text(),arrayBuffer:()=>response.arrayBuffer()};
    },
    async put(key,value,options={}){
      touched.add(key);
      if(!conditionMatches(records.get(key),options.onlyIf))return null;
      const bytes=new Uint8Array(await new Response(value).arrayBuffer());
      if(!conditionMatches(records.get(key),options.onlyIf))return null;
      const record={key,bytes,size:bytes.byteLength,etag:String(++sequence),uploaded:new Date(),
        customMetadata:{...options.customMetadata},httpMetadata:{...options.httpMetadata}};
      records.set(key,record);return {...record};
    },
    async list({prefix}){return {objects:[...records.values()].filter(record=>record.key.startsWith(prefix)),truncated:false};},
  };
  const webp='UklGRjYAAABXRUJQVlA4ICoAAACwAQCdASoCAAQAAUAmJaACdLoABGaAAP7udn+LYpD0P/52D+zf3o8AAAA=';
  const verdict={rows:Array(20).fill('ODN'.repeat(10)),reliefRows:Array(20).fill('P'.repeat(10)),crossingCenters:[],
    layoutReview:{status:'matches',issues:[]},photoReview:{status:'photographic',issues:[]},projection:'orthographic'};
  let entered,release,submittedPlan;
  const editEntered=new Promise(resolve=>{entered=resolve}),editGate=new Promise(resolve=>{release=resolve});
  const originalFetch=globalThis.fetch;let firstCall;
  globalThis.fetch=async(address,init={})=>{
    assert.equal(typeof address,'string');
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer mock-worker-key','non-enumerable runtime key must survive the scoped storage adapter');
    if(address==='https://api.openai.com/v1/models'){
      models++;assert.equal(init.method,'GET');return Response.json({data:[{id:'gpt-image-2.6-sunburst'},{id:'gpt-image-2.6-flare'}]});
    }
    if(address==='https://api.openai.com/v1/images/edits'){
      edits++;assert.equal(init.method,'POST');const body=JSON.parse(init.body);
      assert.equal(body.model,'gpt-image-2.6-flare');
      assert.equal(fixture.guideRole,'composition-reference-v2');
      assert.deepEqual(body.images,[{image_url:fixture.style}],'v181 sends only the material atlas to generation; the guide remains review-only');
      assert.ok(body.prompt.includes('SEMANTIC LANDSCAPE PLAN:'));
      assert.ok(body.prompt.length<=32000,'the production request must obey the Images API prompt limit');
      assert.equal(body.prompt.split('SEMANTIC LANDSCAPE PLAN:\n').length,2,'submit the complete plan exactly once');
      submittedPlan=JSON.parse(body.prompt.split('SEMANTIC LANDSCAPE PLAN:\n')[1].split('\n')[0]);
      assert.equal(submittedPlan.geographyPolicy,undefined,'v181 retains its broad semantic plan without numeric bounded-geography controls');
      assert.equal(submittedPlan.regions.length,15);assert.equal(submittedPlan.routeNetwork.edges.length,14);
      assert.equal(body.prompt.includes(fixture.description),false,'dense editor JSON must not dictate photographic geometry');
      for(const region of JSON.parse(fixture.description).spatialAnchors.regions)assert.ok(body.prompt.includes(region.id),'every authored major feature must survive semantic compilation');
      assert.equal(body.size,'1024x2048');assert.equal(body.output_format,'webp');
      entered();await editGate;
      return new Response(['image_edit.partial_image','image_edit.completed'].map(type=>
        'data: '+JSON.stringify({type,b64_json:webp})+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}});
    }
    if(address==='https://api.openai.com/v1/responses'){
      reviews++;assert.equal(init.method,'POST');const body=JSON.parse(init.body),content=body.input[0].content;
      assert.equal(body.background,true);assert.equal(body.store,true);
      assert.deepEqual(content.filter(part=>part.type==='input_image').map(part=>part.image_url),
        [fixture.guide,'data:image/webp;base64,'+webp,fixture.style]);
      assert.ok(content.some(part=>part.type==='input_text'&&part.text.includes(fixture.description)));
      assert.ok(body.text.format.schema.required.includes('photoReview'));
      return Response.json({id:'resp_worker_photorealism_review',status:'queued'},{status:202});
    }
    if(address==='https://api.openai.com/v1/responses/resp_worker_photorealism_review'){
      reviewPolls++;assert.equal(init.method,'GET');
      return Response.json({id:'resp_worker_photorealism_review',status:'completed',output_text:JSON.stringify(verdict)});
    }
    assert.fail('Unexpected external request in emitted photorealism check: '+address);
  };
  const env={DB:{},REPLAYS:bucket,INSTITUTION_OWNER_EMAIL:email,INSTITUTION_ACCOUNT_UID:uid};
  Object.defineProperty(env,'OPENAI_API_KEY',{value:'mock-worker-key',enumerable:false});
  const readEnv={...env};
  const rpc=async(method,params,bindings=env)=>{
    const request=new Request('https://fixture.test/mcp',{method:'POST',headers:{'content-type':'application/json','oai-authenticated-user-email':email},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
    const response=await worker.fetch(request,bindings,{waitUntil:()=>{}});
    assert.equal(response.status,200);return response.json();
  };
  const call=()=>rpc('tools/call',{name:'test_map_generation',arguments:{}});
  const read=()=>rpc('tools/call',{name:'check_map_photorealism',arguments:{}},readEnv);
  const counters=()=>({edits,reviews,reviewPolls,models,writes:sequence});
  const assertReady=(result,revision,expectedVerdict=verdict)=>{
    assert.equal(result.result.isError,false);
    const info=result.result.structuredContent,image=result.result.content.find(part=>part.type==='image');
    assert.equal(info.status,'ready');assert.equal(info.source,'photorealism-regression');assert.equal(info.originalUserMap,false);
    assert.equal(info.revision,revision);
    assert.equal(info.fixture,[activeRevision,naturalCompositionRevision,compositionRevision].includes(revision)?'authored-plateau-before-settlements-snapshot':'plateau-two-bypasses-central-footpath');
    assert.equal(info.fixtureOrigin,[activeRevision,naturalCompositionRevision,compositionRevision].includes(revision)?'authored-map-snapshot':'synthetic-regression-fixture');
    assert.equal(info.inputSha256,createHash('sha256').update(JSON.stringify(fixture)).digest('hex'));
    assert.equal(info.width,2);assert.equal(info.height,4);assert.equal(info.imageBytes,Buffer.from(webp,'base64').length);
    assert.deepEqual(info.verification,expectedVerdict===null?{status:'pending',retryAfterMs:2000}:
      {status:'ready',layoutReview:expectedVerdict.layoutReview,photoReview:expectedVerdict.photoReview,projection:expectedVerdict.projection});
    assert.equal(image.mimeType,'image/webp');assert.equal(image.data,webp);
  };
  try{
    const listed=await rpc('tools/list',{},readEnv),readTool=listed.result.tools.find(tool=>tool.name==='check_map_photorealism');
    assert.ok(readTool);assert.equal(readTool.annotations.readOnlyHint,true);assert.equal(readTool.annotations.openWorldHint,false);
    const ownerReadTool=listed.result.tools.find(tool=>tool.name==='check_map_generation');
    assert.equal(ownerReadTool.annotations.readOnlyHint,true);assert.equal(ownerReadTool.annotations.openWorldHint,false);
    assert.deepEqual(readTool.inputSchema.properties,{});assert.equal(readTool.inputSchema.additionalProperties,false);
    const probeTool=listed.result.tools.find(tool=>tool.name==='test_map_generation');
    assert.deepEqual(probeTool.inputSchema.properties,{});assert.equal(probeTool.inputSchema.additionalProperties,false);
    assert.match(probeTool.description,/fixed snapshot copy/);assert.match(probeTool.description,/15 regions and 14 routes/);
    const absent=await read();assert.equal(absent.result.structuredContent.status,'missing');
    assert.deepEqual(counters(),{edits:0,reviews:0,reviewPolls:0,models:0,writes:0},'checking a missing regression must not claim or start it');
    const previousKey='69198177cd79fa76001943fbce24dcac7800ee03d0ea8daba792bc6c3ee4858f';
    const previousPrefix='workshop-art-probes/v1/'+uid+'/'+previousRevision+'/',previousPath=previousPrefix+previousKey;
    const previousAttempt='520c6329-971a-4a96-a326-b6850f794721';
    await bucket.put(previousPrefix+'claim',JSON.stringify({source:'photorealism-regression',revision:previousRevision,
      fixture:'plateau-two-bypasses-central-footpath',originalUserMap:false,startedAt:Date.now()-600000,generatorKey:previousKey,
      inputSha256:createHash('sha256').update(JSON.stringify(fixture)).digest('hex')}));
    await bucket.put(previousPath,Buffer.from(webp,'base64'),{httpMetadata:{contentType:'image/webp'},
      customMetadata:{layout:'landscape-photo-v5',attempt:previousAttempt,startedAt:String(Date.now()-600000)}});
    await bucket.put(previousPath+'.blueprint-v5',JSON.stringify(fixture),{customMetadata:{layout:fixture.layout,attempt:previousAttempt}});
    await bucket.put(previousPath+'.terrain-v5',JSON.stringify({schema:1,...verdict}),{customMetadata:{state:'ready',attempt:previousAttempt}});
    const archivedCounts=counters();
    assertReady(await read(),previousRevision);assertReady(await read(),previousRevision);
    assert.deepEqual(counters(),archivedCounts,'archived fallback reads only saved image and review without provider access');
    const reliefKey='1bf7e7823d0ebd887f9ed80bad48ceb810aff08a025436fedb4778fb6cd75ccb';
    const reliefPrefix='workshop-art-probes/v1/'+uid+'/'+reliefRevision+'/',reliefPath=reliefPrefix+reliefKey;
    const reliefAttempt='c0847156-9a28-4924-9e43-187d36dc3b82';
    await bucket.put(reliefPrefix+'claim',JSON.stringify({source:'photorealism-regression',revision:reliefRevision,
      fixture:'plateau-two-bypasses-central-footpath',originalUserMap:false,startedAt:Date.now()-300000,generatorKey:reliefKey,
      inputSha256:createHash('sha256').update(JSON.stringify(fixture)).digest('hex')}));
    await bucket.put(reliefPath,Buffer.from(webp,'base64'),{httpMetadata:{contentType:'image/webp'},
      customMetadata:{layout:'landscape-photo-v5',attempt:reliefAttempt,startedAt:String(Date.now()-300000)}});
    await bucket.put(reliefPath+'.blueprint-v5',JSON.stringify(fixture),{customMetadata:{layout:fixture.layout,attempt:reliefAttempt}});
    await bucket.put(reliefPath+'.terrain-v5',JSON.stringify({schema:1,...verdict}),{customMetadata:{state:'ready',attempt:reliefAttempt}});
    const reliefCounts=counters();
    assertReady(await read(),reliefRevision);assertReady(await read(),reliefRevision);
    assert.deepEqual(counters(),reliefCounts,'the latest archived relief result takes precedence without starting the current composition revision');
    const routesKey='265532ddf59b2a5bc656d47a29251b4cb942843604b44fc4255e3674254cd0d9';
    const routesPrefix='workshop-art-probes/v1/'+uid+'/'+routesRevision+'/',routesPath=routesPrefix+routesKey;
    const routesAttempt='797428f4-4a22-4ca6-bc8f-99dd93e70899';
    await bucket.put(routesPrefix+'claim',JSON.stringify({source:'photorealism-regression',revision:routesRevision,
      fixture:'plateau-two-bypasses-central-footpath',originalUserMap:false,startedAt:Date.now()-200000,generatorKey:routesKey,
      inputSha256:createHash('sha256').update(JSON.stringify(fixture)).digest('hex')}));
    await bucket.put(routesPath,Buffer.from(webp,'base64'),{httpMetadata:{contentType:'image/webp'},
      customMetadata:{layout:'landscape-photo-v5',attempt:routesAttempt,startedAt:String(Date.now()-200000)}});
    await bucket.put(routesPath+'.terrain-v5',JSON.stringify({schema:1,...verdict}),{customMetadata:{state:'ready',attempt:routesAttempt}});
    const routesCounts=counters();
    assertReady(await read(),routesRevision);assertReady(await read(),routesRevision);
    assert.deepEqual(counters(),routesCounts,'historical routes take precedence without writing or starting the composition revision');
    const naturalKey='be87e68173aa743addcd8d92f479648e1e975ee3525d9cdaf093687581428346';
    const naturalPrefix='workshop-art-probes/v1/'+uid+'/'+naturalRevision+'/',naturalPath=naturalPrefix+naturalKey;
    const naturalAttempt='4c2ac38e-62dc-46ef-88da-26372e44b764';
    await bucket.put(naturalPrefix+'claim',JSON.stringify({source:'photorealism-regression',revision:naturalRevision,
      fixture:'plateau-two-bypasses-central-footpath',originalUserMap:false,startedAt:Date.now()-100000,generatorKey:naturalKey,
      inputSha256:createHash('sha256').update(JSON.stringify(fixture)).digest('hex')}));
    await bucket.put(naturalPath,Buffer.from(webp,'base64'),{httpMetadata:{contentType:'image/webp'},
      customMetadata:{layout:'landscape-photo-v5',attempt:naturalAttempt,startedAt:String(Date.now()-100000)}});
    await bucket.put(naturalPath+'.terrain-v5',JSON.stringify({schema:1,...verdict}),{customMetadata:{state:'ready',attempt:naturalAttempt}});
    const naturalCounts=counters();
    assertReady(await read(),naturalRevision);assertReady(await read(),naturalRevision);
    assert.deepEqual(counters(),naturalCounts,'natural-landscape image remains historical and cannot start composition generation');
    const semanticKey='2a8e6572c9a8a5c3a522307898d76b984482a1ed9ceeeaf674d0c6936166bce7';
    const semanticPrefix='workshop-art-probes/v1/'+uid+'/'+semanticRevision+'/',semanticPath=semanticPrefix+semanticKey;
    const semanticAttempt='46b984d5-a939-4165-bd01-e56b99fb2aac';
    const semanticVerdict={...verdict,layoutReview:{status:'mismatch',issues:['Нет центрального прохода и поперечных соединений.']},projection:'directional'};
    await bucket.put(semanticPrefix+'claim',JSON.stringify({source:'photorealism-regression',revision:semanticRevision,
      fixture:'plateau-two-bypasses-central-footpath',originalUserMap:false,startedAt:Date.now()-50000,generatorKey:semanticKey,
      inputSha256:createHash('sha256').update(JSON.stringify(fixture)).digest('hex')}));
    await bucket.put(semanticPath,Buffer.from(webp,'base64'),{httpMetadata:{contentType:'image/webp'},
      customMetadata:{layout:'landscape-photo-v5',attempt:semanticAttempt,startedAt:String(Date.now()-50000),renderMode:'semantic-plan-v1'}});
    await bucket.put(semanticPath+'.terrain-v5',JSON.stringify({schema:1,...semanticVerdict}),{customMetadata:{state:'ready',attempt:semanticAttempt}});
    const semanticCounts=counters();
    assertReady(await read(),semanticRevision,semanticVerdict);assertReady(await read(),semanticRevision,semanticVerdict);
    assert.deepEqual(counters(),semanticCounts,'semantic image and its rejected layout remain historical without starting a composition correction');
    const passagesKey='39745e98b8f9091756cdd46863bbcbd0e937fb922b78f28c657457041b82eeac';
    const passagesPrefix='workshop-art-probes/v1/'+uid+'/'+passagesRevision+'/',passagesPath=passagesPrefix+passagesKey;
    const passagesAttempt='83362d73-e3ff-4c6b-b32b-e59accf7eab7';
    await bucket.put(passagesPrefix+'claim',JSON.stringify({source:'photorealism-regression',revision:passagesRevision,
      fixture:'plateau-two-bypasses-central-footpath',originalUserMap:false,startedAt:Date.now()-25000,generatorKey:passagesKey,
      inputSha256:createHash('sha256').update(JSON.stringify(fixture)).digest('hex')}));
    await bucket.put(passagesPath,Buffer.from(webp,'base64'),{httpMetadata:{contentType:'image/webp'},
      customMetadata:{layout:'landscape-photo-v5',attempt:passagesAttempt,startedAt:String(Date.now()-25000),renderMode:'semantic-plan-v1'}});
    await bucket.put(passagesPath+'.terrain-v5',JSON.stringify({schema:1,...semanticVerdict}),{customMetadata:{state:'ready',attempt:passagesAttempt}});
    const passagesCounts=counters(),passagesRead=await read();
    assertReady(passagesRead,passagesRevision,semanticVerdict);
    assert.equal(passagesRead.result.structuredContent.isCurrentRevision,false);
    assert.equal(passagesRead.result.structuredContent.currentRevision,activeRevision);
    assert.deepEqual(counters(),passagesCounts,'the old passages result must not claim to verify new composition inputs or start them');
    const orientationKey='18c944479443e126aad6f1fedf34c94ad619e7762d71dc4c6ec4e4b16d76f7f0';
    const orientationPrefix='workshop-art-probes/v1/'+uid+'/'+orientationRevision+'/',orientationPath=orientationPrefix+orientationKey;
    const orientationAttempt='6af8134f-8f6d-4e9c-8988-45b98e2b13c0';
    await bucket.put(orientationPrefix+'claim',JSON.stringify({source:'photorealism-regression',revision:orientationRevision,
      fixture:'plateau-two-bypasses-central-footpath',originalUserMap:false,startedAt:Date.now()-20000,generatorKey:orientationKey,
      inputSha256:createHash('sha256').update(JSON.stringify(fixture)).digest('hex')}));
    await bucket.put(orientationPath,Buffer.from(webp,'base64'),{httpMetadata:{contentType:'image/webp'},
      customMetadata:{layout:'landscape-photo-v5',attempt:orientationAttempt,startedAt:String(Date.now()-20000),renderMode:'semantic-plan-v1'}});
    await bucket.put(orientationPath+'.terrain-v5',JSON.stringify({schema:1,...semanticVerdict}),{customMetadata:{state:'ready',attempt:orientationAttempt}});
    const orientationCounts=counters(),orientationRead=await read();
    assertReady(orientationRead,orientationRevision,semanticVerdict);assertReady(await read(),orientationRevision,semanticVerdict);
    assert.equal(orientationRead.result.structuredContent.isCurrentRevision,false);
    assert.equal(orientationRead.result.structuredContent.currentRevision,activeRevision);
    assert.deepEqual(counters(),orientationCounts,'orientation history retains its synthetic identity and saved verdict without starting the authored snapshot');
    const compositionKey='463042e2c0b2732512d82c1173991678fd6d727866ddf01f19c62552857424c2';
    const compositionPrefix='workshop-art-probes/v1/'+uid+'/'+compositionRevision+'/',compositionPath=compositionPrefix+compositionKey;
    const compositionAttempt='7de11806-8a71-45da-9c41-e07dada98e38';
    await bucket.put(compositionPrefix+'claim',JSON.stringify({source:'photorealism-regression',revision:compositionRevision,
      fixture:'authored-plateau-before-settlements-snapshot',fixtureOrigin:'authored-map-snapshot',originalUserMap:false,
      startedAt:Date.now()-15000,generatorKey:compositionKey,inputSha256:createHash('sha256').update(JSON.stringify(fixture)).digest('hex')}));
    await bucket.put(compositionPath,Buffer.from(webp,'base64'),{httpMetadata:{contentType:'image/webp'},
      customMetadata:{layout:'landscape-photo-v5',attempt:compositionAttempt,startedAt:String(Date.now()-15000),renderMode:'spatial-reference-v1'}});
    await bucket.put(compositionPath+'.terrain-v5',JSON.stringify({schema:1,...semanticVerdict}),{customMetadata:{state:'ready',attempt:compositionAttempt}});
    const compositionCounts=counters(),compositionRead=await read();
    assertReady(compositionRead,compositionRevision,semanticVerdict);assertReady(await read(),compositionRevision,semanticVerdict);
    assert.equal(compositionRead.result.structuredContent.isCurrentRevision,false);
    assert.equal(compositionRead.result.structuredContent.currentRevision,activeRevision);
    assert.deepEqual(counters(),compositionCounts,'v183 composition remains an authored snapshot archive; reading does not start v2');
    const naturalCompositionKey='8d7399c52f8a9de0b8a43f121870d3f1d61599047393b7fc5f8efb7b61dbb12d';
    const naturalCompositionPrefix='workshop-art-probes/v1/'+uid+'/'+naturalCompositionRevision+'/',naturalCompositionPath=naturalCompositionPrefix+naturalCompositionKey;
    const naturalCompositionAttempt='e6338a09-55dc-4b45-8e5b-bdd6aeb51a28';
    await bucket.put(naturalCompositionPrefix+'claim',JSON.stringify({source:'photorealism-regression',revision:naturalCompositionRevision,
      fixture:'authored-plateau-before-settlements-snapshot',fixtureOrigin:'authored-map-snapshot',originalUserMap:false,
      startedAt:Date.now()-10000,generatorKey:naturalCompositionKey,inputSha256:createHash('sha256').update(JSON.stringify(fixture)).digest('hex')}));
    await bucket.put(naturalCompositionPath,Buffer.from(webp,'base64'),{httpMetadata:{contentType:'image/webp'},
      customMetadata:{layout:'landscape-photo-v5',attempt:naturalCompositionAttempt,startedAt:String(Date.now()-10000),renderMode:'spatial-reference-v1'}});
    await bucket.put(naturalCompositionPath+'.terrain-v5',JSON.stringify({schema:1,...semanticVerdict}),{customMetadata:{state:'ready',attempt:naturalCompositionAttempt}});
    const naturalCompositionCounts=counters(),naturalCompositionRead=await read();
    assertReady(naturalCompositionRead,naturalCompositionRevision,semanticVerdict);assertReady(await read(),naturalCompositionRevision,semanticVerdict);
    assert.equal(naturalCompositionRead.result.structuredContent.isCurrentRevision,false);
    assert.equal(naturalCompositionRead.result.structuredContent.currentRevision,activeRevision);
    assert.deepEqual(counters(),naturalCompositionCounts,'v184 remains an authored snapshot archive; reading does not start the v181-refined recipe');
    assert.ok(!records.has('workshop-art-probes/v1/'+uid+'/'+activeRevision+'/claim'));
    const first=firstCall=call();
    await Promise.race([editEntered,first.then(result=>assert.fail('Emitted MCP did not reach image submission: '+JSON.stringify(result)))]);
    const concurrent=await call();
    assert.equal(concurrent.result.structuredContent.status,'pending');assert.equal(edits,1);
    release();
    assertReady(await first,activeRevision,null);
    const pendingCounts=counters(),pendingRead=await read();
    assert.deepEqual(pendingRead.result.structuredContent.verification,{status:'pending',stage:'queued',resumable:true});
    assert.deepEqual(counters(),pendingCounts,'storage-only diagnostics must not poll the durable review');
    for(const result of [await call(),await call()])assertReady(result,activeRevision);
    assert.equal(edits,1);assert.equal(reviews,1,'later MCP calls must retrieve the same saved background review without a second POST');
    assert.equal(reviewPolls,1);assert.equal(models,1);
    const completedCounts=counters();
    assertReady(await read(),activeRevision);assertReady(await read(),activeRevision);
    assert.deepEqual(counters(),completedCounts,'read-only status must never generate, review, poll the provider or write storage');
    const prefix='workshop-art-probes/v1/'+uid+'/';
    assert.ok([...touched].every(key=>key.startsWith(prefix)),'no editor map namespace may be read or written');
    const images=[...records.values()].filter(record=>record.httpMetadata.contentType==='image/webp');
    const final=images.find(record=>record.key.startsWith(prefix+activeRevision+'/')&&/\/[a-f0-9]{64}$/.test(record.key));
    assert.ok(final,'the production generator must accept a 64-character key and save its image');
    const plan=records.get(final.key+'.blueprint-v5'),review=records.get(final.key+'.terrain-v5');
    assert.deepEqual(JSON.parse(new TextDecoder().decode(plan.bytes)),{...fixture,renderMode:'semantic-plan-v1',generationPlan:submittedPlan});
    assert.equal(plan.customMetadata.renderMode,'semantic-plan-v1');
    assert.equal(final.customMetadata.renderMode,'semantic-plan-v1');
    assert.equal(plan.customMetadata.attempt,final.customMetadata.attempt);
    assert.equal(review.customMetadata.attempt,final.customMetadata.attempt);
    assert.equal(review.customMetadata.state,'ready');
    // Exercise the existing tool on the real owner's namespace without a key.
    // Preparation writes are test setup; the following diagnostics must not
    // inspect/poll a provider, recover a job or create a review.
    const ownerPath='workshop-art/v1/'+uid+'/'+'e'.repeat(64);
    const ownerAttempt='173ac2e8-53c2-4dc2-8e45-c64e658db4ee';
    const ownerSource={...fixture,renderMode:'semantic-plan-v1',generationPlan:submittedPlan};
    await bucket.put(ownerPath,Buffer.from(webp,'base64'),{httpMetadata:{contentType:'image/webp'},
      customMetadata:{attempt:ownerAttempt,layout:fixture.layout,renderMode:'semantic-plan-v1',startedAt:'4000',model:'stored-test-model'}});
    await bucket.put(ownerPath+'.blueprint-v5',JSON.stringify(ownerSource),{customMetadata:{attempt:ownerAttempt,layout:fixture.layout,renderMode:'semantic-plan-v1'}});
    await bucket.put(ownerPath+'.terrain-v5',JSON.stringify({schema:1,...semanticVerdict}),{customMetadata:{attempt:ownerAttempt,state:'ready'}});
    const ownerCounts=counters();
    const ownerResult=await rpc('tools/call',{name:'check_map_generation',arguments:{}},readEnv),ownerInfo=ownerResult.result.structuredContent;
    assert.equal(ownerResult.result.isError,false);assert.equal(ownerInfo.status,'ready');assert.equal(ownerInfo.source,'original-user-map');assert.equal(ownerInfo.observedFrom,'storage');
    assert.equal(ownerInfo.sourceSummary.status,'ready');assert.equal(ownerInfo.sourceSummary.renderMode,'semantic-plan-v1');
    assert.equal(ownerInfo.sourceSummary.generationRecipe,'natural-v181-refined-v1');
    assert.deepEqual(ownerInfo.sourceSummary.description,JSON.parse(fixture.description));assert.deepEqual(ownerInfo.sourceSummary.generationPlan,submittedPlan);
    assert.equal(ownerInfo.sourceSummary.guideRole,'composition-reference-v2');
    const ownerHashInput={layout:fixture.layout,guide:fixture.guide,style:fixture.style,description:fixture.description};
    assert.equal(ownerInfo.sourceSummary.inputSha256,createHash('sha256').update(JSON.stringify(ownerHashInput)).digest('hex'));
    assert.equal(ownerInfo.sourceSummary.inputSha256Basis,'Exact stored layout, guide, style and description in that order.');
    assert.equal(ownerInfo.verification.projection,'directional');assert.deepEqual(ownerInfo.verification.layoutReview,semanticVerdict.layoutReview);
    assert.equal(ownerResult.result.content.find(part=>part.type==='image').data,webp);
    assert.doesNotMatch(JSON.stringify(ownerInfo),/data:image|workshop-art|photorealism-worker-check/);
    assert.deepEqual(counters(),ownerCounts,'actual owner diagnostics read stored data only, without key, provider calls or writes');
    // Older failed submissions saved the exact blueprint but omitted layout on
    // the job itself. Diagnostic reads must recover that matching source too.
    await bucket.put(ownerPath,'Генератор отклонил запрос (HTTP 400).',{customMetadata:{
      state:'failed',attempt:ownerAttempt,startedAt:'4000',model:'stored-test-model',providerCode:'INVALID_ARGUMENT',providerHttpStatus:'400'}});
    const failedCounts=counters();
    const failedOwner=(await rpc('tools/call',{name:'check_map_generation',arguments:{}},readEnv)).result.structuredContent;
    assert.equal(failedOwner.status,'failed');assert.equal(failedOwner.sourceSummary.status,'ready');
    assert.deepEqual(failedOwner.sourceSummary.description,JSON.parse(fixture.description));
    assert.deepEqual(failedOwner.sourceSummary.generationPlan,submittedPlan);
    assert.deepEqual(counters(),failedCounts,'reading the original failed job must not retry or write');
    return {mockImageEdits:edits,mockReviews:reviews,savedReviewGetPolls:reviewPolls,isolatedStorage:true,actualFixture:true,nonEnumerableKey:true,
      readOnlyMissing:true,readOnlyActive:true,readOnlyArchivedFallback:true,readOnlyReliefPreference:true,readOnlyRoutesPreference:true,readOnlyNaturalPreference:true,readOnlySemanticVerdict:true,readOnlyPassagesHistorical:true,readOnlyOrientationHistorical:true,readOnlyCompositionHistorical:true,readOnlyNaturalCompositionHistorical:true,authoredSnapshotIdentity:true,v181StyleOnly:true,durableReviewResume:true,actualOwnerSourceReadOnly:true,failedOwnerSourceReadOnly:true,promptWithinProviderLimit:true};
  }finally{
    release();
    // A failed assertion can leave the first request inside its gated mock edit.
    // Keep interception installed until its continuation and review have settled.
    await firstCall?.catch(()=>{});
    globalThis.fetch=originalFetch;
  }
}
