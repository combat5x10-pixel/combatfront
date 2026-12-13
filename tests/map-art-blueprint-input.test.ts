import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {buildMapPhotoPrompt,handleMapArt,MAP_ART_PROMPT_MAX_CHARS} from '../server/map-art.mjs'
import {buildMapSemanticPlan} from '../server/map-art-semantic-plan.mjs'

const guide="data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAEAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDBooor0D5g/9k="
const image='UklGRjYAAABXRUJQVlA4ICoAAACwAQCdASoCAAQAAUAmJaACdLoABGaAAP7udn+LYpD0P/52D+zf3o8AAAA='
// A local photo stands in for the independently constructed client crop atlas.
const style='data:image/jpeg;base64,'+readFileSync('qa/map-edit/mining-camera.jpg').toString('base64')
const attempt='7bdac346-1c1d-4ae5-97e1-034ae7b8b599'
const key='b'.repeat(64), path='workshop-art/v1/designer/'+key
const emptyAnchors={coordinates:'Normalized [0,1], origin top-left; x increases east, y increases south; bounds are [west,north,east,south].',regions:[],northToSouth:[],elevationOrder:[],routes:[]}
const input={layout:'landscape-photo-v5',guideRole:'composition-reference-v2',generationRecipe:'natural-v181-refined-v1',guide,style,description:JSON.stringify({
  landscapeIntent:'natural-terrain-v1',
  spatialAnchors:emptyAnchors,
  landscape:'plateau',places:[{kind:'plateau',areas:['C11–H15']},{kind:'cliff',areas:['C15–D15','G15–H15']}],
  corridors:[{kind:'road',networks:[{through:'A1–A20'},{through:'J1–J20'}]},{kind:'trail',networks:[{through:'E1–E20'}]}],
  constraints:{blocked:['C15','D15','G15','H15'],passable:['E15','F15']},
})}
function fixture(){
  const objects=new Map<string,any>()
  const bucket={
    async get(key:string){
      const item=objects.get(key)
      return item?{...item,key,size:item.blob.size,body:item.blob.stream(),text:()=>item.blob.text()}:null
    },
    async put(key:string,data:BlobPart|ReadableStream,options:any={}){
      const prior=objects.get(key),condition=options.onlyIf
      if(condition instanceof Headers ? prior&&condition.get('If-None-Match')==='*' : condition&&prior?.etag!==condition.etagMatches)return null
      const item={etag:crypto.randomUUID(),blob:data instanceof ReadableStream?await new Response(data).blob():new Blob([data]),...options}
      objects.set(key,item)
      return item
    },
  }
  const env={OPENAI_API_KEY:'synthetic-only',REPLAYS:bucket}
  const verifyPlayer=async()=>({uid:'designer'})
  return {objects,bucket,env,verifyPlayer}
}
function post(body:unknown){return new Request('https://game.test/api/map-art/'+key,{method:'POST',headers:{'x-map-art-attempt':attempt},body:JSON.stringify(body)})}
function submittedPlan(prompt:string){
  const marker='SEMANTIC LANDSCAPE PLAN:\n'
  assert.equal(prompt.split(marker).length,2,'Exactly one complete semantic plan is submitted')
  return JSON.parse(prompt.split(marker)[1].split('\n')[0])
}
function descriptionAtPromptLength(length:number){
  const source={landscapeIntent:'natural-terrain-v1',spatialAnchors:emptyAnchors,regionalArtNotes:[{near:'A1',detail:''}]}
  source.regionalArtNotes[0].detail='x'.repeat(length-buildMapPhotoPrompt(JSON.stringify(source)).length)
  return JSON.stringify(source)
}

async function priorRejection(f:ReturnType<typeof fixture>,description:string,issues:string[]){
  const previousKey='c'.repeat(64),previousPath='workshop-art/v1/designer/'+previousKey;
  const priorAttempt='stored-rejected-attempt';
  await f.bucket.put(previousPath,Buffer.from(image,'base64'),{httpMetadata:{contentType:'image/webp'},customMetadata:{layout:'landscape-photo-v5',attempt:priorAttempt}});
  await f.bucket.put(previousPath+'.blueprint-v5',JSON.stringify({...input,description}),{customMetadata:{layout:'landscape-photo-v5',attempt:priorAttempt}});
  await f.bucket.put(previousPath+'.terrain-v5',JSON.stringify({layoutReview:{status:'mismatch',issues},photoReview:{status:'photographic',issues:[]},projection:'directional'}),{customMetadata:{state:'ready',attempt:priorAttempt}});
  return previousKey;
}

test('explicit new variant submits stored same-map rejection feedback and preserves its provenance without automatic rerolls',async()=>{
  const f=fixture(),issues=['Отсутствует восточная обходная дорога.','Два обрыва слиты в один.'];
  const previousKey=await priorRejection(f,input.description,issues);let edits=0;
  const fetcher=async(_url:string,options:RequestInit)=>{
    if(options.method==='GET')return Response.json({data:[{id:'gpt-image-2.6-flare'}]});
    edits++;const body=JSON.parse(String(options.body));
    assert.ok(body.prompt.length<=32000);
    for(const issue of issues)assert.ok(body.prompt.includes(issue));
    assert.match(body.prompt,/Keep the current semantic plan authoritative/);
    assert.deepEqual(submittedPlan(body.prompt),buildMapSemanticPlan(input.description));
    return Response.json({data:[{b64_json:image}]});
  };
  for(let i=0;i<2;i++)assert.equal((await handleMapArt(post({...input,previousKey}),f.env,{verifyPlayer:f.verifyPlayer,fetcher})).status,200);
  assert.equal(edits,1,'Recovery of the new variant must reuse it, not submit another correction');
  const source=JSON.parse(await (await f.bucket.get(path+'.blueprint-v5')).text());
  assert.deepEqual(source.retryCorrection,{sourceKey:previousKey,sourceAttempt:'stored-rejected-attempt',layoutStatus:'mismatch',photoStatus:'photographic',projection:'directional',issues});
});

test('feedback cannot push the final request over the API limit or buy a retry',async()=>{
  const f=fixture(),description=descriptionAtPromptLength(31900);
  const previousKey=await priorRejection(f,description,Array.from({length:6},(_,i)=>String(i)+'x'.repeat(299)));
  let calls=0;const before=f.objects.size;
  const response=await handleMapArt(post({...input,description,previousKey}),f.env,{verifyPlayer:f.verifyPlayer,fetcher:async()=>{calls++;throw Error('No provider request');}});
  assert.equal(response.status,413);assert.equal(calls,0);assert.equal(f.objects.size,before);
  assert.equal(await f.bucket.get(path),null,'An oversized retry must not create a job or replace the rejected image');
});


test('the renderer receives a semantic plan without survey geometry and requires true nadir natural terrain',()=>{
  const spatialAnchors={
    coordinates:'normalized [0,1], origin top-left; x east, y south',
    regions:[
      {id:'lake-west',kind:'lake',bounds:[.1,.5,.5,.55],center:[.3,.525],areaFraction:.02,elevationMetres:[60,60],mustBeVisible:true},
      {id:'cliff-west',kind:'cliff',bounds:[.1,.55,.5,.65],center:[.3,.6],areaFraction:.04,elevationMetres:[100,220],mustBeVisible:true},
      {id:'plateau',kind:'plateau',bounds:[0,.65,1,1],center:[.5,.825],areaFraction:.35,elevationMetres:[300,312],mustBeVisible:true},
      {id:'village-southwest',kind:'village',bounds:[.1,.8,.2,.9],center:[.15,.85],areaFraction:.01,elevationMetres:[306,308],mustBeVisible:true},
    ],
    northToSouth:[{north:'lake-west',south:'cliff-west'},{north:'cliff-west',south:'plateau'}],
    elevationOrder:[{lower:'lake-west',higher:'cliff-west'},{lower:'cliff-west',higher:'plateau'}],
    routes:[],
  }
  const description=JSON.stringify({spatialAnchors,elevationSamplesMetres:Array.from({length:20},()=>Array(10).fill(60))})
  const prompt=buildMapPhotoPrompt(description)
  const plan=buildMapSemanticPlan(description)
  assert.deepEqual(submittedPlan(prompt),plan)
  assert.ok(!prompt.includes(description),'Raw cell geometry must not reach the image model')
  for(const region of spatialAnchors.regions)assert.ok(prompt.includes(region.id),'Required feature identity survives compilation')
  for(const field of ['bounds','center','areaFraction','elevationSamplesMetres','passabilityRows','spatialAnchors'])
    assert.ok(!prompt.includes('"'+field+'"'),'No source geometry field '+field)
  assert.match(prompt,/IMAGE 1 — PHOTOGRAPHIC MATERIAL SAMPLES ONLY/)
  assert.doesNotMatch(prompt,/IMAGE 3|LANDSCAPE SCHEME ONLY/)
  assert.match(prompt,/Vertical cliff faces cannot be seen front-on from directly overhead/)
  assert.match(prompt,/without a front-facing rock façade or cinematic rock wall/)
  assert.match(prompt,/only horizontal projected widths/)
  assert.match(prompt,/diffuse overcast light with nearly shadowless ground/)
  assert.match(prompt,/Retain cliff elevation and impassability without a front-facing rock façade/)
  assert.match(prompt,/There is no foreground, horizon, perspective convergence, camera tilt or scale gradient/)
  assert.match(prompt,/Preserve inventory and relative north\/south and east\/west relationships/)
  assert.match(prompt,/one broad continuous area of high ground/)
  assert.match(prompt,/each lake, hill, cliff section and settlement its own physically plausible asymmetric shape/)
  assert.match(prompt,/Photographic grass on artificial geometric landforms is a failed result/)
  assert.match(prompt,/Vary coves, banks, cliff setbacks, eroded spurs and drainage cuts at large scale/)

})

test('the central footpath remains one 1–2 metre worn line and both authored transverse roads are explicit early constraints',()=>{
  const routes=[
    {id:'path-centre',kind:'footpath',points:[[.55,.275],[.55,.475],[.55,.725]],widthMetres:[1,2],surface:'single-file footpath; one worn line, no paired wheel ruts'},
    {id:'road-row6',kind:'road',points:[[.05,.275],[.55,.275],[.95,.275]],widthMetres:[5,8],surface:'vehicle road'},
    {id:'road-row10',kind:'road',points:[[.05,.475],[.55,.475],[.95,.475]],widthMetres:[5,8],surface:'vehicle road'},
  ]
  const description=JSON.stringify({spatialAnchors:{...emptyAnchors,routes}})
  const prompt=buildMapPhotoPrompt(description)
  assert.ok(!prompt.includes(JSON.stringify(routes)),'Provider sees connectivity, not coordinate polylines')
  assert.ok(!prompt.includes('"points"'))
  for(const route of routes)assert.ok(prompt.includes(route.id),'All authored connections survive compilation')
  assert.match(prompt,/every graph edge is a required connection/)
  assert.match(prompt,/every shared node is the same physical junction/)
  assert.match(prompt,/including every transverse road and central trail through a passage/)
  assert.match(prompt,/1–2 metre SINGLE-FILE walking path/)
  assert.match(prompt,/one thin worn line, no paired wheel ruts/)
  assert.match(prompt,/Do not widen a footpath to make it easier to see/)
  assert.match(prompt,/route alignments naturally to contours, valley floors, saddles/)
  assert.match(prompt,/straight engineered segment on flat ground/)
  assert.match(prompt,/Do not add an unplanned through route/)
  assert.deepEqual(submittedPlan(prompt),buildMapSemanticPlan(description))

})

test('actual required passages and connecting roads take priority before photographic appearance',()=>{
  const {description}=JSON.parse(readFileSync('qa/map-edit/photo-fixture-v5.json','utf8'))
  const plan=buildMapSemanticPlan(description)
  assert.ok(plan.criticalTerrainRequirements.length>0,'The plateau plan must explicitly identify its essential openings and road connections')
  const prompt=buildMapPhotoPrompt(description)
  const appearance=prompt.indexOf('IMAGE 1 — PHOTOGRAPHIC MATERIAL SAMPLES ONLY')
  for(const requirement of plan.criticalTerrainRequirements){
    const at=prompt.indexOf(requirement)
    assert.ok(at>=0&&at<appearance,'Critical topology must be explained before style and the dense graph')
  }
  assert.match(prompt,/never close a required gap, merge obstacles across it, drop a connection/)
  assert.match(prompt,/dry traversable ground from its entrance to its exit/)
  assert.match(prompt,/Vehicle-road connections stay vehicle roads through their junctions/)
  assert.deepEqual(submittedPlan(prompt),plan,'The exact full semantic plan remains recorded without a second incompatible recipe')
})

test('screen axes and the left-right lake and cliff pairs are explicit before passages or style',()=>{
  const {description}=JSON.parse(readFileSync('qa/map-edit/photo-fixture-v5.json','utf8'))
  const plan=buildMapSemanticPlan(description),contract=plan.screenOrientationContract
  assert.deepEqual(contract.axes,{top:'north',bottom:'south',left:'west',right:'east'})
  assert.ok(contract.leftToRight.some((pair:any)=>pair.left==='lake-1'&&pair.right==='lake-2'))
  assert.ok(contract.leftToRight.some((pair:any)=>pair.left==='cliff-barrier-1'&&pair.right==='cliff-barrier-2'))
  const prompt=buildMapPhotoPrompt(description),explicit=JSON.stringify(contract)
  const contractAt=prompt.indexOf(explicit)
  assert.ok(contractAt>=0&&contractAt<prompt.indexOf('"criticalTerrainRequirements":'))
  assert.ok(contractAt<prompt.indexOf('IMAGE 1 — PHOTOGRAPHIC MATERIAL SAMPLES ONLY'))
  assert.match(prompt,/TOP is NORTH, BOTTOM is SOUTH, LEFT is WEST, RIGHT is EAST/)
  assert.match(prompt,/A pair specified side by side must remain side by side; never stack it top to bottom/)
  assert.match(prompt,/Do not rotate, mirror, transpose or globally rearrange the plan/)
  assert.match(prompt,/Approximate centers locate features/)
  assert.match(prompt,/they do not constrain its exact shoreline, ridge silhouette or footprint/)
  assert.doesNotMatch(explicit,/"bounds"|"points"|"elevationSamplesMetres"|"passabilityRows"/)
  assert.deepEqual(submittedPlan(prompt),plan,'Prioritized orientation is also part of the exact persisted generation plan')
})

test('a broad painted southern hill on a steppe base remains mandatory high ground and keeps its authored plateau meaning',()=>{
  const southernArea=Array.from({length:7},(_,r)=>`A${r+14}–J${r+14}`).join(', ')
  const description=JSON.stringify({
    landscape:'steppe',landscapeIntent:'natural-terrain-v1',spatialAnchors:emptyAnchors,
    places:[{kind:'hill',areas:[southernArea]}],
    reliefAreas:[{kind:'ridge',at:southernArea}],
    elevationSamplesMetres:Array.from({length:20},(_,r)=>Array(10).fill(r>=13?121+(r-13)*2:60)),
    regionalArtNotes:[{near:southernArea,detail:'Гора, плоскогорье, большая возвышенность внизу карты.'}],
  })
  const plan=buildMapSemanticPlan(description)
  const landmass=plan.regions.find((region:any)=>region.kind==='elevated-landmass')
  assert.ok(landmass,'The highland must not depend on the base-map id being plateau or the relief label being plain')
  const prompt=buildMapPhotoPrompt(description)
  assert.ok(prompt.indexOf('Each elevated-landmass')<prompt.indexOf('IMAGE 1 — PHOTOGRAPHIC MATERIAL SAMPLES ONLY'))
  assert.match(prompt,/one broad continuous area of high ground/)
  assert.match(prompt,/do not rotate it into the perpendicular axis or move it to the center/)
  assert.match(prompt,/Follow its notes: plateau or плоскогорье/)
  assert.match(prompt,/broad comparatively level upland interior/)
  assert.ok(prompt.includes('Гора, плоскогорье, большая возвышенность внизу карты.'))
  assert.ok(prompt.includes(landmass.id))
  assert.ok(!prompt.includes(southernArea),'Paint samples are compiled into a region rather than traced into the photograph')
  assert.deepEqual(submittedPlan(prompt),plan)
})

test('the exact authored steppe/highland regression fits the provider limit with every semantic field intact',async()=>{
  const description=readFileSync('qa/map-edit/owner-highland-regression.json','utf8')
  const source=JSON.parse(description),plan=buildMapSemanticPlan(description),prompt=buildMapPhotoPrompt(description)
  assert.equal(source.landscape,'steppe')
  assert.equal(plan.regions.length,15,'All fourteen authored regions plus the previously omitted highland remain')
  assert.ok(plan.regions.some((region:any)=>region.kind==='elevated-landmass'))
  assert.ok(plan.screenOrientationContract.leftToRight.some((pair:any)=>pair.left==='lake-1'&&pair.right==='lake-2'))
  assert.ok(plan.screenOrientationContract.leftToRight.some((pair:any)=>pair.left==='cliff-barrier-1'&&pair.right==='cliff-barrier-2'))
  assert.ok(prompt.length<=MAP_ART_PROMPT_MAX_CHARS,`Actual authored map prompt is ${prompt.length} characters`)
  assert.deepEqual(submittedPlan(prompt),plan,'No orientation, region, route, passage, note or other plan field is dropped')
  assert.equal(prompt.split(JSON.stringify(plan.screenOrientationContract)).length-1,1,'Orientation data is serialized once')
  assert.equal(prompt.split(JSON.stringify(plan.criticalTerrainRequirements)).length-1,1,'Critical topology is serialized once')
  const f=fixture();let edits=0
  const response=await handleMapArt(post({...input,description}),f.env,{verifyPlayer:f.verifyPlayer,fetcher:async(_url:string,options:RequestInit)=>{
    if(options.method==='GET')return Response.json({data:[{id:'gpt-image-2.6-flare'}]})
    const body=JSON.parse(String(options.body));edits++
    assert.ok(body.prompt.length<=32000,'Mock enforces the real endpoint contract')
    assert.deepEqual(submittedPlan(body.prompt),plan)
    return Response.json({data:[{b64_json:image}]})
  }})
  assert.equal(response.status,200)
  assert.equal(edits,1)
})

test('compiled prompt boundary is checked before storage or provider access without truncating the plan',async()=>{
  assert.equal(MAP_ART_PROMPT_MAX_CHARS,32000,'Published Images edits API limit')
  for(const length of [32000,32001]){
    const description=descriptionAtPromptLength(length),f=fixture();let calls=0,edits=0
    assert.ok(description.length<64000,'The authored source is allowed; only its compiled prompt is oversized')
    assert.equal(buildMapPhotoPrompt(description).length,length)
    const response=await handleMapArt(post({...input,description}),f.env,{verifyPlayer:f.verifyPlayer,fetcher:async(_url:string,options:RequestInit)=>{
      calls++
      if(options.method==='GET')return Response.json({data:[{id:'gpt-image-2.6-flare'}]})
      edits++
      const body=JSON.parse(String(options.body))
      assert.equal(body.prompt.length,32000)
      assert.deepEqual(submittedPlan(body.prompt),buildMapSemanticPlan(description),'The complete plan is retained at the boundary')
      return Response.json({data:[{b64_json:image}]})
    }})
    if(length===32000){assert.equal(response.status,200);assert.equal(edits,1)}
    else{
      assert.equal(response.status,413)
      assert.match((await response.json()).error,/32 000.*Платный запрос не отправлен/)
      assert.equal(calls,0,'Even model discovery must not be contacted')
      assert.equal(f.objects.size,0,'Rejected inputs never replace source, jobs or paid results')
    }
  }
})

test('prompt size guard does not interfere with recovery of a completed or active paid attempt',async()=>{
  const description=descriptionAtPromptLength(32001)
  for(const active of [false,true]){
    const f=fixture();let calls=0
    await f.bucket.put(path,active?'':Buffer.from(image,'base64'),{
      httpMetadata:{contentType:active?'text/plain':'image/webp'},
      customMetadata:{layout:'landscape-photo-v5',attempt,...(active?{state:'direct',until:String(Date.now()+60000),stage:'rendering'}:{})},
    })
    const response=await handleMapArt(post({...input,description}),f.env,{verifyPlayer:f.verifyPlayer,fetcher:async()=>{calls++;throw Error('must not contact provider')}})
    assert.equal(response.status,active?202:200)
    assert.equal(calls,0)
    assert.equal(f.objects.size,1)
  }
})

test('outdated photograph-only or ambiguous requests cannot start a paid generation',async()=>{
  for(const body of [
    {...input,generationRecipe:undefined},
    {...input,generationRecipe:'spatial-reference-v1'},
    {...input,guideRole:undefined},
    {...input,guideRole:'warped-guide'},
    {...input,guideRole:'composition-reference-v1'},
    {layout:'photo-layout-v3',style:guide,description:input.description},
    {layout:'blueprint-layout-v4',guide,description:input.description},
    {guide,style:guide,description:input.description},
    {...input,guide:undefined},
    {...input,style:undefined},
  ]){
    const f=fixture();let calls=0
    const response=await handleMapArt(post(body),f.env,{verifyPlayer:f.verifyPlayer,fetcher:async()=>{calls++;throw Error('must not contact provider')}})
    assert.equal(response.status,409)
    assert.match((await response.json()).error,/Обновите игру/)
    assert.equal(calls,0)
    assert.equal(f.objects.size,0,'Invalid requests must not replace plans, jobs or results')
  }
})

test('stale v5 exact-tracing recipes and malformed natural-landscape plans cannot buy a generation',async()=>{
  for(const description of [
    'Two separate lakes',
    JSON.stringify({places:[{kind:'plateau'}]}),
    JSON.stringify({spatialAnchors:{}}),
    JSON.stringify({spatialAnchors:{...emptyAnchors,coordinates:undefined}}),
    JSON.stringify({spatialAnchors:{...emptyAnchors,routes:undefined}}),
    JSON.stringify({spatialAnchors:{...emptyAnchors,regions:[{id:'cliff'}]}}),
    JSON.stringify({spatialAnchors:{...emptyAnchors,northToSouth:[{north:'absent-lake',south:'absent-cliff'}]}}),
    JSON.stringify({...JSON.parse(input.description),landscapeIntent:undefined}),
    JSON.stringify({...JSON.parse(input.description),landscapeIntent:'literal-tracing-v1'}),
    JSON.stringify({landscapeIntent:'natural-terrain-v1',spatialAnchors:{...emptyAnchors,routes:undefined}}),
    JSON.stringify({landscapeIntent:'natural-terrain-v1',spatialAnchors:{...emptyAnchors,regions:[{id:'cliff'}]}}),
  ]){
    const f=fixture();let calls=0
    const response=await handleMapArt(post({...input,description}),f.env,{verifyPlayer:f.verifyPlayer,fetcher:async()=>{calls++;throw Error('must not contact provider')}})
    assert.equal(response.status,409)
    assert.match((await response.json()).error,/Обновите игру.*Платный запрос не отправлен/)
    assert.equal(calls,0)
    assert.equal(f.objects.size,0)
  }
})

test('the actual plateau fixture passes while invalid regions, route widths or references fail before billing',async()=>{
  const {description}=JSON.parse(readFileSync('qa/map-edit/photo-fixture-v5.json','utf8'))
  const source=JSON.parse(description)
  assert.ok(source.spatialAnchors.regions.length>=5,'Use the real multi-region authored fixture')
  assert.ok(source.spatialAnchors.routes.some((route:any)=>route.kind==='footpath'),'The fixture must include the real narrow central route')
  const f=fixture();let edits=0
  const response=await handleMapArt(post({...input,description}),f.env,{verifyPlayer:f.verifyPlayer,fetcher:async(_url:string,options:RequestInit)=>{
    if(options.method==='GET')return Response.json({data:[{id:'gpt-image-2.6-flare'}]})
    edits++;return Response.json({data:[{b64_json:image}]})
  }})
  assert.equal(response.status,200)
  assert.equal(edits,1)
  for(const mutate of [
    (anchors:any)=>{anchors.regions[0].bounds[0]=-1},
    (anchors:any)=>{anchors.regions[0].center[0]=2},
    (anchors:any)=>{anchors.regions[0].mustBeVisible=false},
    (anchors:any)=>{anchors.regions[1].id=anchors.regions[0].id},
    (anchors:any)=>{anchors.elevationOrder.push({lower:'missing',higher:anchors.regions[0].id})},
    (anchors:any)=>{anchors.westToEast=[{west:'missing',east:anchors.regions[0].id}]},
    (anchors:any)=>{anchors.westToEast={west:anchors.regions[0].id}},
    (anchors:any)=>{delete anchors.routes},
    (anchors:any)=>{anchors.routes.find((route:any)=>route.kind==='footpath').widthMetres=[5,8]},
    (anchors:any)=>{anchors.routes[0].points[0]=[-1,.5]},
    (anchors:any)=>{anchors.routes[0].points=[]},
    (anchors:any)=>{anchors.routes[1].id=anchors.routes[0].id},
    (anchors:any)=>{anchors.routes[0].kind='vehicle-footpath'},
    (anchors:any)=>{anchors.routes[0].surface=''},
  ]){
    const corrupt=structuredClone(source);mutate(corrupt.spatialAnchors)
    const rejected=fixture()
    const result=await handleMapArt(post({...input,description:JSON.stringify(corrupt)}),rejected.env,{verifyPlayer:rejected.verifyPlayer,fetcher:async()=>{throw Error('must not contact provider')}})
    assert.equal(result.status,409)
    assert.equal(rejected.objects.size,0)
  }
})

test('completed images and active jobs from v4 or pre-natural v5 remain recoverable without another generation',async()=>{
  for(const layout of ['blueprint-layout-v4','landscape-photo-v5'])for(const active of [false,true]){
    const f=fixture();let calls=0
    await f.bucket.put(path,active?'':Buffer.from(image,'base64'),{
      httpMetadata:{contentType:active?'text/plain':'image/webp'},
      customMetadata:{layout,attempt,...(active?{state:'direct',until:String(Date.now()+60000),stage:'rendering'}:{})},
    })
    const deps={verifyPlayer:f.verifyPlayer,fetcher:async()=>{calls++;throw Error('must not contact provider')}}
    for(const request of [new Request('https://game.test/api/map-art/'+key),post({layout,guide,style,description:JSON.stringify({spatialAnchors:emptyAnchors})})]){
      const response=await handleMapArt(request,f.env,deps)
      assert.equal(response.status,active?202:200)
      if(!active)assert.deepEqual(Buffer.from(await response.arrayBuffer()),Buffer.from(image,'base64'))
    }
    assert.equal(calls,0)
    assert.equal(f.objects.size,1)
  }
})

test('generation restores the v181 photo-only image input and retains the guide only for review',async()=>{
  const f=fixture();let calls=0,edits=0
  const fetcher=async(url:string,options:RequestInit)=>{
    calls++
    const saved=f.objects.get(path+'.blueprint-v5')
    assert.ok(saved,'Original plan must exist before any provider request')
    assert.equal(saved.customMetadata.attempt,attempt)
    assert.equal(saved.customMetadata.layout,input.layout)
    assert.deepEqual(JSON.parse(await saved.blob.text()),{...input,renderMode:'semantic-plan-v1',generationPlan:buildMapSemanticPlan(input.description)})
    assert.equal(saved.customMetadata.renderMode,'semantic-plan-v1')
    if(options.method==='GET')return Response.json({data:[{id:'gpt-image-2.6-flare'}]})
    edits++
    assert.equal(url,'https://api.openai.com/v1/images/edits')
    const body=JSON.parse(String(options.body))
    assert.deepEqual(body.images,[{image_url:style}],'Only photographic materials are supplied to the v181 renderer')
    assert.equal(body.images.filter((item:any)=>item.image_url===guide).length,0,'The review guide must not dictate photograph silhouettes')
    assert.ok(!body.prompt.includes(input.description),'The raw spatial JSON must never reach image generation')
    const savedSource=JSON.parse(await saved.blob.text())
    assert.deepEqual(submittedPlan(body.prompt),savedSource.generationPlan,'Saved plan equals the actual provider plan')
    assert.match(body.prompt,/IMAGE 1 — PHOTOGRAPHIC MATERIAL SAMPLES ONLY/)
    assert.match(body.prompt,/disconnected SAME-SCALE CROPS/)
    assert.match(body.prompt,/TRUE VERTICAL SATELLITE CAMERA/)
    assert.match(body.prompt,/narrow footpath visibly narrower than a vehicle road/)
    assert.match(body.prompt,/not a cone, spoil heap, quarry/)
    assert.match(body.prompt,/photorealistic/)
    assert.match(body.prompt,/central trail through a passage/)
    assert.doesNotMatch(body.prompt,/IMAGE 3|Mining Outskirts|mining-v1|LANDSCAPE SCHEME ONLY/)
    return Response.json({data:[{b64_json:image}]})
  }
  const response=await handleMapArt(post(input),f.env,{verifyPlayer:f.verifyPlayer,fetcher})
  assert.equal(response.status,200)
  assert.equal(response.headers.get('content-type'),'image/webp')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),Buffer.from(image,'base64'))
  assert.equal(f.objects.get(path).customMetadata.layout,input.layout)
  assert.equal(f.objects.get(path).customMetadata.attempt,attempt)
  assert.equal(f.objects.get(path).customMetadata.renderMode,'semantic-plan-v1')
  assert.equal(edits,1)
  // Reconnecting old clients may read an already finished job, never pay again.
  const stored=await handleMapArt(post({layout:'photo-layout-v3',style:guide}),f.env,{verifyPlayer:f.verifyPlayer,fetcher})
  assert.equal(stored.status,200)
  assert.equal(calls,2)
  assert.equal(edits,1)
})

test('failure to preserve the spatial source prevents the billable request',async()=>{
  const f=fixture();let calls=0
  const put=f.bucket.put
  f.bucket.put=async(key,data,options)=>{
    if(key.endsWith('.blueprint-v5'))throw Error('simulated plan storage failure')
    return put(key,data,options)
  }
  const response=await handleMapArt(post(input),f.env,{verifyPlayer:f.verifyPlayer,fetcher:async()=>{calls++;throw Error('must not contact provider')}})
  assert.equal(response.status,422)
  assert.match((await response.json()).error,/Платный запрос не отправлен/)
  assert.equal(calls,0)
  assert.equal(f.objects.get(path).customMetadata.state,'failed')
})

test('provider rejection preserves the source identity and safe cause without a new automatic attempt',async()=>{
  const f=fixture();let edits=0
  const fetcher=async(_url:string,options:RequestInit)=>{
    if(options.method==='GET')return Response.json({data:[{id:'gpt-image-2.6-flare'}]})
    edits++
    return Response.json({error:{code:'INVALID_ARGUMENT',type:'invalid_request_error',param:'prompt',message:'Prompt is too long. Maximum length is 32000 characters. SECRET data:image/jpeg;base64,AAA'}},{status:400,headers:{'x-request-id':'req_rejected'}})
  }
  const response=await handleMapArt(post(input),f.env,{verifyPlayer:f.verifyPlayer,fetcher})
  assert.equal(response.status,422)
  const body=await response.json()
  assert.match(body.error,/описание для генератора превысило допустимую длину/)
  assert.doesNotMatch(body.error,/SECRET|data:image/)
  const meta=f.objects.get(path).customMetadata
  assert.equal(meta.state,'failed');assert.equal(meta.layout,input.layout);assert.equal(meta.renderMode,'semantic-plan-v1')
  assert.equal(meta.attempt,attempt);assert.equal(meta.providerCode,'INVALID_ARGUMENT')
  assert.equal(meta.providerParam,'prompt');assert.equal(meta.providerReason,'prompt_too_long');assert.equal(meta.providerPromptLimit,'32000')
  assert.equal(meta.providerRequestId,'req_rejected');assert.equal(meta.providerHttpStatus,'400')
  assert.equal(meta.promptCharacters,String(buildMapPhotoPrompt(input.description).length))
  assert.doesNotMatch(JSON.stringify(meta),/SECRET|data:image/)
  assert.equal(f.objects.get(path+'.blueprint-v5').customMetadata.attempt,attempt)
  assert.equal((await handleMapArt(post(input),f.env,{verifyPlayer:f.verifyPlayer,fetcher})).status,422)
  assert.equal(edits,1,'Same attempt must not submit another image after a definite invalid argument')
})

test('invalid or oversized descriptions fail without replacing stored source or contacting provider',async()=>{
  for(const description of ['', 'x'.repeat(64001)]){
    const f=fixture();let calls=0
    const response=await handleMapArt(post({...input,description}),f.env,{verifyPlayer:f.verifyPlayer,fetcher:async()=>{calls++;throw Error('must not contact provider')}})
    assert.equal(response.status,400)
    assert.equal(calls,0)
    assert.equal(f.objects.size,0)
  }
})

test('missing, identical or malformed image roles cannot buy a generation',async()=>{
  for(const body of [
    {...input,style:guide},
    {...input,style:'bad'},
    {...input,guide:'bad'},
    {...input,style:'data:image/jpeg;base64,'+'A'.repeat(500000)},
  ]){
    const f=fixture();let calls=0
    const response=await handleMapArt(post(body),f.env,{verifyPlayer:f.verifyPlayer,fetcher:async()=>{calls++;throw Error('must not contact provider')}})
    assert.equal(response.status,400)
    assert.equal(calls,0)
    assert.equal(f.objects.size,0)
  }
})

function jpegSize(value:string,width:number,height:number){
  const bytes=Buffer.from(value.split(',')[1],'base64')
  for(let i=2;i+9<bytes.length&&bytes[i]===255;){
    const length=bytes.readUInt16BE(i+2)
    if([192,193,194].includes(bytes[i+1])){
      bytes.writeUInt16BE(height,i+5);bytes.writeUInt16BE(width,i+7)
      return 'data:image/jpeg;base64,'+bytes.toString('base64')
    }
    i+=length+2
  }
  throw Error('Missing JPEG frame')
}

function jpegWithComments(value:string){
  const bytes=Buffer.from(value.split(',')[1],'base64'),parts=[bytes.subarray(0,2)]
  let remaining=360000-bytes.length
  while(remaining>0){
    let size=Math.min(60000,remaining)
    if(remaining-size>0&&remaining-size<4)size-=4
    const comment=Buffer.alloc(size,32)
    comment[0]=255;comment[1]=254;comment.writeUInt16BE(size-2,2)
    parts.push(comment);remaining-=size
  }
  parts.push(bytes.subarray(2))
  return 'data:image/jpeg;base64,'+Buffer.concat(parts).toString('base64')
}

test('bounded image pair plus a full Unicode description fits the request budget',async()=>{
  const f=fixture();let edits=0
  const fullSource={landscapeIntent:'natural-terrain-v1',spatialAnchors:emptyAnchors,notes:''}
  fullSource.notes='地'.repeat(64000-JSON.stringify(fullSource).length)
  const large={...input,guide:jpegWithComments(guide),style:jpegWithComments(style),description:JSON.stringify(fullSource)}
  assert.ok(large.guide.length<500000&&large.style.length<500000)
  assert.ok(Buffer.byteLength(JSON.stringify(large))>1080000,'This legitimate pair exceeded the old request limit')
  const response=await handleMapArt(post(large),f.env,{verifyPlayer:f.verifyPlayer,fetcher:async(_url:string,options:RequestInit)=>{
    if(options.method==='GET')return Response.json({data:[{id:'gpt-image-2.6-flare'}]})
    edits++
    assert.deepEqual(JSON.parse(await f.objects.get(path+'.blueprint-v5').blob.text()),{...large,renderMode:'semantic-plan-v1',generationPlan:buildMapSemanticPlan(large.description)})
    assert.ok(!JSON.parse(String(options.body)).prompt.includes(large.description),'Even a full source stays out of the renderer input')
    return Response.json({data:[{b64_json:image}]})
  }})
  assert.equal(response.status,200)
  assert.equal(edits,1)
  const rejected=fixture()
  const oversized=await handleMapArt(post({...input,padding:'x'.repeat(1400000)}),rejected.env,{verifyPlayer:rejected.verifyPlayer,fetcher:async()=>{throw Error('must not contact provider')}})
  assert.equal(oversized.status,413)
  assert.equal(rejected.objects.size,0)
})

test('a landscape crop atlas is allowed while oversized image dimensions are rejected before billing',async()=>{
  const f=fixture();let edits=0
  const fetcher=async(_url:string,options:RequestInit)=>{
    if(options.method==='GET')return Response.json({data:[{id:'gpt-image-2.6-flare'}]})
    edits++;return Response.json({data:[{b64_json:image}]})
  }
  // The dimensions test changes only JPEG frame metadata; no real image API is used.
  assert.equal((await handleMapArt(post({...input,guide:jpegSize(guide,1000,2000),style:jpegSize(guide,736,496)}),f.env,{verifyPlayer:f.verifyPlayer,fetcher})).status,200)
  assert.equal(edits,1)
  for(const body of [
    {...input,style:jpegSize(guide,1025,496)},
    {...input,style:jpegSize(guide,736,1025)},
    {...input,guide:jpegSize(guide,1025,2000)},
    {...input,guide:jpegSize(guide,1000,2049)},
  ]){
    const rejected=fixture()
    assert.equal((await handleMapArt(post(body),rejected.env,{verifyPlayer:rejected.verifyPlayer,fetcher})).status,400)
    assert.equal(rejected.objects.size,0)
    assert.equal(edits,1)
  }
})
