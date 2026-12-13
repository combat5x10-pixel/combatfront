import assert from 'node:assert/strict'
import test from 'node:test'
import {applyTool,createMap} from '../src/core/maps/mapWorkshop'
import {assessMapArtwork} from '../src/core/maps/mapBlueprintCheck'
import {validArtworkTerrain,validPhotoReview,type ArtworkTerrain} from '../src/core/maps/workshopArtworkTerrain'
import {reviewStoredArtwork} from '../server/map-art-review.mjs'

const path='workshop-art/v1/author/'+'5'.repeat(64),attempt='landscape-photo-attempt'
const plan={layout:'landscape-photo-v5',guide:'data:image/jpeg;base64,Z2VvbWV0cnk=',
  style:'data:image/jpeg;base64,bWF0ZXJpYWxz',description:'Плато, два обхода, центральная тропа и обрывы.'}
const fields={schema:1 as const,rows:Array<string>(20).fill('ODN'.repeat(10)),reliefRows:Array<string>(20).fill('P'.repeat(10)),
  projection:'orthographic' as const,crossingCenters:[],layoutReview:{status:'matches' as const,issues:[]}}
const photographic={status:'photographic' as const,issues:[]}
const diagrammatic={status:'diagrammatic' as const,issues:['Весь ландшафт разбит на одинаковые клетки; дороги повторяют ступени сетки.']}
const uncertain={status:'uncertain' as const,issues:['Недостаточно деталей, чтобы подтвердить вид настоящей аэрофотосъёмки.']}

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
  const source=(value:any=plan,metadata:any={attempt})=>bucket.put(path+'.blueprint-v5',JSON.stringify(value),{customMetadata:metadata})
  return {stored,bucket,image,env,source}
}
const provider=(photoReview:unknown)=>async()=>Response.json({status:'completed',output_text:JSON.stringify({...fields,photoReview})})

test('a textured diagram fails the photo review even when its two bypasses, central trail and cliffs exactly match the plan',()=>{
  const bypasses=Array.from({length:18},(_,n)=>[(n+1)*10+1,(n+1)*10+8]).flat()
  const trail=Array.from({length:10},(_,n)=>(n+6)*10+5)
  const cliffs=[112,113,114,116,117,122,123,124,126,127]
  let map=applyTool(createMap('plateau',83),'road',bypasses)
  map=applyTool(map,'footpath',trail)
  map=applyTool(map,'cliff',cliffs)
  const cells=Array<string>(200).fill('ODN')
  for(const i of [...bypasses,...trail])cells[i]='ODT'
  for(const i of cliffs)cells[i]='CDN'
  const terrain:ArtworkTerrain={schema:1,rows:Array.from({length:20},(_,row)=>cells.slice(row*10,row*10+10).join('')),
    layoutReview:{status:'matches',issues:[]},photoReview:photographic}
  assert.equal(assessMapArtwork(map,terrain).reviewPassed,true,'The exact same geography passes independently')
  terrain.photoReview=diagrammatic
  const review=assessMapArtwork(map,terrain)
  assert.equal(review.reviewPassed,false)
  assert.equal(review.photoRejected,true)
  assert.deepEqual(review.differences,[{reason:diagrammatic.issues[0],cells:[]}])
})

test('uncertain realism remains flagged after manual edits, and photographic appearance cannot override a layout failure',()=>{
  const map=createMap('steppe',4)
  const terrain:ArtworkTerrain={...fields,photoReview:uncertain,source:'project',edits:{112:{layers:{passable:true}}}}
  assert.equal(assessMapArtwork(map,terrain).reviewPassed,false)
  assert.equal(assessMapArtwork(map,terrain).photoRejected,true)
  terrain.photoReview=photographic
  terrain.layoutReview={status:'mismatch',issues:['На снимке нет центрального прохода.']}
  assert.equal(assessMapArtwork(map,terrain).reviewPassed,false)
  assert.equal(assessMapArtwork(map,terrain).photoRejected,false)
})

test('saved realism verdicts have bounded issues consistent with the status, while historical terrain remains readable',()=>{
  assert.equal(validArtworkTerrain(fields),true)
  for(const photoReview of [photographic,diagrammatic,uncertain])assert.equal(validArtworkTerrain({...fields,photoReview}),true)
  for(const photoReview of [null,{status:'approved',issues:[]},{status:'photographic',issues:['Сетка']},
    {status:'diagrammatic',issues:[]},{status:'uncertain',issues:[' ']},{status:'uncertain',issues:['x'.repeat(501)]},
    {status:'diagrammatic',issues:Array(21).fill('Сетка')}]){
    assert.equal(validPhotoReview(photoReview),false)
    assert.equal(validArtworkTerrain({...fields,photoReview}),false)
  }
})

test('v5 review separately judges source geometry, generated photo and style atlas and caches every realism verdict',async()=>{
  for(const photoReview of [photographic,diagrammatic,uncertain]){
    const f=fixture();await f.source();let calls=0
    const inspect=async(_url:string,options:RequestInit)=>{
      calls++
      const request=JSON.parse(String(options.body)),content=request.input[0].content
      assert.deepEqual(content.filter((c:any)=>c.type==='input_image').map((c:any)=>c.image_url),[
        plan.guide,'data:image/webp;base64,AAAAAAAAAAA=',plan.style,
      ])
      assert.ok(content[0].text.includes(plan.description))
      assert.match(content[4].text,/MATERIAL ATLAS/)
      assert.match(request.instructions,/SECOND image only/)
      assert.match(request.instructions,/geometry guide, NOT the target visual style/)
      assert.match(request.instructions,/checkerboard/)
      assert.match(request.instructions,/stair-step/)
      assert.match(request.instructions,/orthogonal urban streets/)
      assert.match(request.instructions,/miniature\/tabletop\/tilted/)
      assert.match(request.instructions,/layout matches must never imply photographic/)
      const schema=request.text.format.schema
      assert.ok(schema.required.includes('layoutReview'))
      assert.ok(schema.required.includes('photoReview'))
      assert.deepEqual(schema.properties.photoReview.properties.status.enum,['photographic','diagrammatic','uncertain'])
      return provider(photoReview)()
    }
    for(let count=0;count<2;count++){
      const response=await reviewStoredArtwork(f.env,path,f.image,inspect)
      assert.equal(response.status,200)
      assert.deepEqual(await response.json(),{...fields,routeRows:Array(20).fill('N'.repeat(10)),photoReview})
    }
    assert.equal(calls,1,'Reopening the verdict does not charge another verification')
    assert.equal(f.stored.get(path+'.terrain-v5').customMetadata.attempt,attempt)
    assert.equal(f.stored.has(path+'.terrain-v4'),false)
  }
})

test('v5 missing or mismatched source and missing style cannot reuse even a successful review',async()=>{
  for(const source of ['missing','other-attempt','invalid-json','old-layout','no-style','wrong-style','oversized']){
    const f=fixture();let calls=0
    if(source==='other-attempt')await f.source(plan,{attempt:'another-attempt'})
    if(source==='invalid-json')await f.bucket.put(path+'.blueprint-v5','{',{customMetadata:{attempt}})
    if(source==='old-layout')await f.source({...plan,layout:'blueprint-layout-v4'})
    if(source==='no-style')await f.source({...plan,style:undefined})
    if(source==='wrong-style')await f.source({...plan,style:'https://unrelated.example/style.jpg'})
    if(source==='oversized'){await f.source();f.stored.get(path+'.blueprint-v5').size=1400001}
    await f.bucket.put(path+'.terrain-v5',JSON.stringify({...fields,photoReview:photographic}),{customMetadata:{state:'ready',attempt}})
    const response=await reviewStoredArtwork(f.env,path,f.image,async()=>{calls++;throw Error('must not call provider')})
    assert.equal(response.status,409,source)
    assert.equal(calls,0)
  }
})

test('v5 missing or contradictory provider realism verdicts fail closed',async()=>{
  for(const photoReview of [undefined,{status:'photographic',issues:['На снимке видна сетка.']},
    {status:'uncertain',issues:[]},{status:'diagrammatic',issues:[]},{status:'matches',issues:[]}]){
    const f=fixture();await f.source()
    const response=await reviewStoredArtwork(f.env,path,f.image,provider(photoReview))
    assert.equal(response.status,502)
    assert.match((await response.json()).error,/фотореализм/)
    assert.equal(f.stored.get(path+'.terrain-v5').customMetadata.state,'failed')
  }
})

test('v5 invalid, incomplete or different-attempt cache cannot supply a photographic pass',async()=>{
  for(const cached of ['invalid','no-photo','invalid-photo','no-schema','other-attempt','v4-only']){
    const f=fixture();await f.source();let calls=0
    const value=cached==='invalid'?'{':JSON.stringify({...fields,
      ...(cached==='no-schema'?{schema:undefined}:{}),
      ...(cached==='no-photo'?{}:{photoReview:cached==='invalid-photo'?{status:'photographic',issues:['Сетка']}:photographic})})
    await f.bucket.put(path+(cached==='v4-only'?'.terrain-v4':'.terrain-v5'),value,
      {customMetadata:{state:'ready',attempt:cached==='other-attempt'?'old-attempt':attempt}})
    const inspect=async()=>{calls++;return provider(diagrammatic)()}
    if(!['other-attempt','v4-only'].includes(cached)){
      const blocked=await reviewStoredArtwork(f.env,path,f.image,inspect)
      assert.equal(blocked.status,422,'A damaged cached result cannot automatically buy another review')
      assert.equal(calls,0)
    }
    const response=await reviewStoredArtwork(f.env,path,f.image,inspect,{retryAttempt:crypto.randomUUID()})
    assert.equal(response.status,200,cached)
    assert.deepEqual((await response.json()).photoReview,diagrammatic,cached)
    assert.equal(calls,1,cached)
  }
})

test('v5 only shares a pending review within the exact source attempt',async()=>{
  for(const sameAttempt of [true,false]){
    const f=fixture();await f.source();let calls=0
    await f.bucket.put(path+'.terrain-v5','pending',{customMetadata:{state:'reviewing',until:String(Date.now()+60000),attempt:sameAttempt?attempt:'old-attempt'}})
    const response=await reviewStoredArtwork(f.env,path,f.image,async()=>{calls++;return provider(photographic)()})
    assert.equal(response.status,sameAttempt?202:200)
    assert.equal(calls,sameAttempt?0:1)
  }
})

test('v5 source accepts two full-size images and a bounded Unicode description',async()=>{
  const f=fixture()
  await f.source({...plan,guide:'data:image/jpeg;base64,'+'A'.repeat(499970),style:'data:image/jpeg;base64,'+'B'.repeat(499970),description:'地'.repeat(64000)})
  assert.ok(f.stored.get(path+'.blueprint-v5').size>1080000,'The v4 single-image cap cannot hold the new source')
  const response=await reviewStoredArtwork(f.env,path,f.image,provider(photographic))
  assert.equal(response.status,200)
})

test('v5 review disambiguates saved generation image numbers and requires only authored landforms',async()=>{
  const f=fixture()
  const description=JSON.stringify({landscape:'steppe',photographicReference:'Image 2 contains disconnected photographic style samples.',
    places:[{kind:'village',areas:['B17, B18']}]})
  await f.source({...plan,description})
  const response=await reviewStoredArtwork(f.env,path,f.image,async(_url:string,options:RequestInit)=>{
    const request=JSON.parse(String(options.body)),source=request.input[0].content[0].text
    assert.ok(source.includes(description),'Keep the exact saved spatial specification')
    assert.match(source,/generation inputs: its Image 1 is the geometry guide and its Image 2 is the material atlas/)
    assert.match(source,/THIS REVIEW the FIRST image is the geometry guide, the SECOND is the generated photograph being judged, and the THIRD is the material atlas/)
    assert.match(request.instructions,/only the terrain features actually authored/)
    assert.match(request.instructions,/Do not require a plateau, hill, basin or enclosing cliffs when the author did not specify them/)
    assert.match(request.instructions,/A single surviving fragment cannot satisfy a whole authored region/)
    return provider(photographic)()
  })
  assert.equal(response.status,200)
})

test('v5 review includes authored transverse roads while independently checking central footpath width and every footprint',async()=>{
  const f=fixture()
  const routes=[
    {id:'route-1',kind:'road',points:[[.05,0],[.05,1]],widthMetres:[5,8],surface:'vehicle road'},
    {id:'route-2',kind:'road',points:[[.95,0],[.95,1]],widthMetres:[5,8],surface:'vehicle road'},
    {id:'route-3',kind:'road',points:[[.05,.275],[.55,.275]],widthMetres:[5,8],surface:'vehicle road'},
    {id:'route-4',kind:'road',points:[[.55,.275],[.95,.275]],widthMetres:[5,8],surface:'vehicle road'},
    {id:'route-5',kind:'road',points:[[.05,.475],[.55,.475]],widthMetres:[5,8],surface:'vehicle road'},
    {id:'route-6',kind:'road',points:[[.55,.475],[.95,.475]],widthMetres:[5,8],surface:'vehicle road'},
    {id:'route-7',kind:'footpath',points:[[.55,.275],[.55,.475],[.55,.725]],widthMetres:[1,2],surface:'single-file footpath; one worn line, no paired wheel ruts'},
  ]
  const description=JSON.stringify({spatialAnchors:{coordinates:'Normalized [0,1] from top-left',routes,
    regions:[{id:'settlement-south-west',kind:'settlement',bounds:[.1,.8,.2,.9],center:[.15,.85],mustBeVisible:true}]},
    regionalArtNotes:[{detail:'Две дороги в обход по краям и узкая тропа посередине.'}]})
  await f.source({...plan,description})
  const layoutReview={status:'mismatch',issues:['На центральном маршруте route-7 вместо узкой тропы видна широкая автомобильная колея.']}
  const response=await reviewStoredArtwork(f.env,path,f.image,async(_url:string,options:RequestInit)=>{
    const request=JSON.parse(String(options.body))
    assert.ok(request.input[0].content[0].text.includes(description),'The full graph, including both transverse roads, reaches the reviewer')
    assert.match(request.instructions,/Inspect every spatialAnchors.routes entry/)
    assert.match(request.instructions,/Shared polyline endpoints encode junctions/)
    assert.match(request.instructions,/a transverse road explicitly present in the saved routes or corridors is planned and must be preserved/)
    assert.match(request.instructions,/Never infer that only edge roads are permitted/)
    assert.match(request.instructions,/a broad vehicle track, paired wheel ruts or road surface along that corridor is a layout mismatch/)
    assert.match(request.instructions,/not an exact metre measurement or the schematic guide stroke thickness/)
    assert.match(request.instructions,/require every mustBeVisible footprint/)
    assert.match(request.instructions,/identify its authored location or route id and the visible contradiction/)
    return Response.json({status:'completed',output_text:JSON.stringify({...fields,layoutReview,photoReview:photographic})})
  })
  assert.equal(response.status,200)
  assert.deepEqual((await response.json()).layoutReview,layoutReview,'A photographic but wrongly widened path remains rejected')
})

test('natural terrain review evaluates whole-landscape plausibility and semantic districts instead of tracing masks',async()=>{
  const f=fixture()
  const description=JSON.stringify({landscapeIntent:'natural-terrain-v1',landscape:'plateau',
    spatialAnchors:{regions:[{id:'lake-west',kind:'lake',bounds:[.1,.5,.4,.6]}],routes:[]}})
  await f.source({...plan,description})
  let calls=0
  const inspect=async(_url:string,options:RequestInit)=>{
    calls++
    const request=JSON.parse(String(options.body))
    assert.match(request.instructions,/evaluate semantic geography and topology, NOT pointwise agreement/)
    assert.match(request.instructions,/No fixed one-cell displacement or footprint-containment rule applies/)
    assert.match(request.instructions,/separate obstacle regions and all distinct passage choices/)
    assert.match(request.instructions,/classify the actual photograph, never change its observations/)
    assert.match(request.instructions,/three independent levels/)
    assert.match(request.instructions,/mirror-image or near-identical paired lakes with matching cliff strips/)
    assert.match(request.instructions,/Natural asymmetry must be structural/)
    assert.match(request.instructions,/Do not require every road to bend/)
    assert.match(request.instructions,/Use diagrammatic for visible failures of any level even if the textures themselves are photographic/)
    return provider(photographic)()
  }
  for(let i=0;i<2;i++){
    const response=await reviewStoredArtwork(f.env,path,f.image,inspect)
    assert.equal(response.status,200)
    assert.deepEqual(await response.json(),{...fields,routeRows:Array(20).fill('N'.repeat(10)),photoReview:photographic,landscapeIntent:'natural-terrain-v1'})
  }
  assert.equal(calls,1,'A saved semantic review remains read-only on reopening')
})

test('semantic acceptance marker comes only from immutable source and cannot be borrowed from model output or a stale cache',async()=>{
  for(const semantic of [false,true]){
    const f=fixture()
    await f.source(semantic?{...plan,description:JSON.stringify({landscapeIntent:'natural-terrain-v1'})}:plan)
    await f.bucket.put(path+'.terrain-v5',JSON.stringify({...fields,photoReview:photographic,
      ...(!semantic&&{landscapeIntent:'natural-terrain-v1'})}),{customMetadata:{state:'ready',attempt}})
    let calls=0
    const response=await reviewStoredArtwork(f.env,path,f.image,async()=>{
      calls++
      return Response.json({status:'completed',output_text:JSON.stringify({...fields,photoReview:photographic,
        landscapeIntent:semantic?'invented-policy':'natural-terrain-v1'})})
    },{retryAttempt:crypto.randomUUID()})
    assert.equal(response.status,200)
    assert.equal((await response.json()).landscapeIntent,semantic?'natural-terrain-v1':undefined)
    assert.equal(calls,1,'A policy inconsistent with the saved source cannot supply a cached pass')
  }
})

test('organic road detours and asymmetric water outlines retain actual cell observations after a semantic match',()=>{
  let map=applyTool(createMap('steppe',31),'road',Array.from({length:10},(_,i)=>50+i))
  map=applyTool(map,'lake',[111,112,121,122])
  const cells=Array<string>(200).fill('ODN')
  // A connected broad bend follows the fictional slope instead of tracing the
  // sketched horizontal route; both original ends still connect.
  for(const i of [50,61,72,83,84,85,76,67,58,59])cells[i]='ODT'
  for(const i of [111,112,123,133,134])cells[i]='OLN'
  const terrain:ArtworkTerrain={schema:1,rows:Array.from({length:20},(_,row)=>cells.slice(row*10,row*10+10).join('')),
    layoutReview:{status:'matches',issues:[]},photoReview:photographic,landscapeIntent:'natural-terrain-v1'}
  const original=structuredClone(terrain)
  const result=assessMapArtwork(map,terrain)
  assert.ok(result.localDifferences.length>0,'The cell trace deliberately deviates beyond the historical narrow corridor')
  assert.deepEqual(result.differences,[])
  assert.equal(result.reviewPassed,true,'A verified semantic match does not require ruler geometry')
  assert.deepEqual(terrain,original,'Do not realign the actual gameplay grid to the sketch')
  assert.equal(assessMapArtwork(map,{...terrain,landscapeIntent:undefined}).reviewPassed,false,'Historical review semantics stay intact')
  assert.equal(assessMapArtwork(map,{...terrain,layoutReview:undefined}).reviewPassed,false,'A marker alone does not pass the review')
  assert.equal(assessMapArtwork(map,{...terrain,photoReview:undefined}).reviewPassed,false)
  assert.equal(assessMapArtwork(map,{...terrain,layoutReview:{status:'mismatch',issues:['Вместо двух обходов остался один.']}}).reviewPassed,false)
})

test('photographic textures with twin artificial ridges remain flagged even after semantic geography and manual edits pass',()=>{
  const terrain:ArtworkTerrain={...fields,landscapeIntent:'natural-terrain-v1',source:'project',edits:{0:{layers:{passable:true}}},
    photoReview:{status:'diagrammatic',issues:['Два одинаковых озера и параллельные ровные обрывы повторяют геометрию схемы; фактура фотографическая, но рельеф искусственный.']}}
  const result=assessMapArtwork(createMap('steppe',12),terrain)
  assert.equal(result.reviewPassed,false)
  assert.equal(result.photoRejected,true)
  assert.deepEqual(result.differences,[{reason:terrain.photoReview!.issues[0],cells:[]}])
  assert.equal(validArtworkTerrain({...terrain,landscapeIntent:'unknown'}),false)
  assert.equal(validArtworkTerrain({...terrain,photoReview:undefined}),false)
  assert.equal(validArtworkTerrain({...terrain,layoutReview:undefined}),false)
  assert.equal(validArtworkTerrain(terrain),true)
})

test('directional projection independently flags a natural map despite contradictory photographic and layout passes',()=>{
  const map=createMap('steppe',12)
  const terrain:ArtworkTerrain={...fields,landscapeIntent:'natural-terrain-v1',photoReview:photographic,
    projection:'directional',source:'project',edits:{0:{layers:{passable:true}}}}
  const result=assessMapArtwork(map,terrain)
  assert.deepEqual(result.localDifferences,[],'No grid discrepancy can account for this rejection')
  assert.equal(result.photoRejected,false,'Preserve the independent photographic verdict rather than rewriting it')
  assert.equal(result.reviewPassed,false,'Directional view still fails the advisory review when the other model verdicts pass')
  assert.deepEqual(result.differences,[{reason:'Ракурс или направленное освещение искажают рельеф при перевороте карты.',cells:[]}])
  assert.equal(assessMapArtwork(map,{...terrain,projection:'orthographic'}).reviewPassed,true)
})

test('semantic review uses the exact saved screen orientation contract and rejects sideways or mirrored landmark composition',async()=>{
  // Stored source is intentionally a self-contained historical contract: the
  // reviewer must forward these facts, not regenerate them from current code.
  const screenOrientationContract={
    frame:{top:'north',right:'east',bottom:'south',left:'west',longAxis:'north-south'},
    pairs:[{west:'lake-west',east:'lake-east',axis:'west-east'},
      {north:'lake-west',south:'cliff-west',axis:'north-south'}],
    landformSide:{region:'plateau-south',relativeTo:['lake-west','lake-east'],side:'south'},
  }
  const description=JSON.stringify({landscapeIntent:'natural-terrain-v1',landscape:'plateau'})
  const regions=[{id:'plateau-south',kind:'elevated-landmass',neighborhood:'southern middle part',required:true}]
  for(const issue of [
    'Озёра lake-west и lake-east расположены сверху и снизу вместо пары слева и справа: композиция повёрнута на 90°.',
    'Плато plateau-south находится севернее озёр, хотя должно быть южнее: перепутаны стороны местности.',
    'Западное озеро lake-west оказалось справа от lake-east: расположение ориентиров зеркально отражено.',
  ]){
    const f=fixture()
    await f.source({...plan,description,renderMode:'semantic-plan-v1',generationPlan:{screenOrientationContract,regions}})
    let calls=0
    const layoutReview={status:'mismatch' as const,issues:[issue]}
    const inspect=async(_url:string,options:RequestInit)=>{
      calls++
      const request=JSON.parse(String(options.body)),source=request.input[0].content[0].text
      assert.ok(source.includes(JSON.stringify(screenOrientationContract)),'The saved contract reaches review without recompilation')
      assert.ok(source.includes(JSON.stringify(regions)),'Derived painted landmasses retain their exact saved identities and meanings in review')
      assert.match(source,/generator received ONLY the photographic material atlas as its Image 1/)
      assert.match(source,/editor geometry guide was retained for review, not sent as a generation image/)
      assert.match(request.instructions,/GEOGRAPHIC SCREEN ORIENTATION before assigning layoutReview/)
      assert.match(request.instructions,/Camera projection and geographic orientation are different/)
      assert.match(request.instructions,/Do not rotate, transpose or mirror the generated image/)
      assert.match(request.instructions,/side-by-side regions must remain on the horizontal west–east axis rather than become a north\/south stacked pair/)
      assert.match(request.instructions,/Unequal shapes, diagonal offsets and natural asymmetry are allowed/)
      assert.match(request.instructions,/plateau stays on its authored world side/)
      assert.match(request.instructions,/composition rotated by 90 or 180 degrees, transposed or mirrored/)
      assert.match(request.instructions,/never rotate the observations to fit the source/)
      assert.deepEqual(request.text.format.schema.properties.layoutReview.properties.status.enum,['matches','mismatch','uncertain'])
      return Response.json({status:'completed',output_text:JSON.stringify({...fields,layoutReview,photoReview:photographic})})
    }
    for(let count=0;count<2;count++){
      const response=await reviewStoredArtwork(f.env,path,f.image,inspect)
      const data=await response.json()
      assert.equal(response.status,200)
      assert.equal(data.projection,'orthographic','A valid overhead camera does not correct geographic rotation')
      assert.equal(data.photoReview.status,'photographic')
      assert.deepEqual(data.layoutReview,layoutReview)
      assert.deepEqual(data.rows,fields.rows,'Observed cell order stays in the untransformed image frame')
      assert.equal(assessMapArtwork(createMap('steppe',12),data).reviewPassed,false)
    }
    assert.equal(calls,1,'Reopening the same rejected orientation uses the saved verdict')
  }
})

test('a legacy saved source does not acquire a fabricated semantic render history or newly compiled orientation contract',async()=>{
  const f=fixture()
  await f.source({...plan,generationPlan:{screenOrientationContract:{unexpected:'not a declared semantic attempt'}}})
  const response=await reviewStoredArtwork(f.env,path,f.image,async(_url:string,options:RequestInit)=>{
    const request=JSON.parse(String(options.body)),source=request.input[0].content[0].text
    assert.match(source,/generation inputs: its Image 1 is the geometry guide and its Image 2 is the material atlas/)
    assert.doesNotMatch(source,/generator received ONLY|EXACT SAVED GENERATION SCREEN ORIENTATION CONTRACT|not a declared semantic attempt/)
    return provider(photographic)()
  })
  assert.equal(response.status,200)
})

test('bounded geography reviews this exact saved placement and every complete route without unrestricted detours',async()=>{
 for(const renderMode of ['semantic-plan-v1','spatial-reference-v1']){
  const f=fixture()
  const geographyPolicy={id:'bounded-geography-v1',coordinates:'[x,y] percentages, top-left origin',
    regionCenterDriftMetres:137,regionSpanScaleRange:[.7,1.3],outlineMarginMetres:240,junctionDriftMetres:119}
  const generationPlan={geographyPolicy,extentKilometres:{westEast:5,northSouth:10},
    regions:[{id:'lake-west',kind:'lake',required:true,placement:{atPercent:[30,52.5],spanMetres:[2000,500]}}],
    routeNetwork:{nodes:[{id:'junction-west',atPercent:[5,27.5]}],edges:[
      {id:'road-west',kind:'road',from:'junction-west',to:'exit-west',widthMetres:[5,8],
        corridor:{waypointsPercent:[[5,27.5],[5,47.5],[5,97.5]],maxDeviationMetres:141}},
      {id:'rail-north',kind:'railway',from:'rail-start',to:'rail-end',widthMetres:[3,5],
        corridor:{waypointsPercent:[[42,17.5],[52,17.5]],maxDeviationMetres:123}},
    ]},featureAnnotations:[{kind:'silo',areas:[{placement:{atPercent:[15,17.5],spanMetres:[500,500]}}]}],
    groundCover:[{kind:'marsh',areas:[{placement:{atPercent:[30,57.5],spanMetres:[2000,500]}}]}],
    crossings:[],requiredPassages:[{route:'trail-center',between:['cliff-west','cliff-east'],axis:'north-south'}],
  }
  const description=JSON.stringify({landscapeIntent:'natural-terrain-v1',landscape:'steppe',spatialAnchors:{regions:[],routes:[]}})
  await f.source({...plan,description,renderMode,generationPlan,
    ...(renderMode==='spatial-reference-v1'?{guideRole:'composition-reference-v1'}:{})})
  const layoutReview={status:'mismatch',issues:['Западная обходная дорога road-west уходит далеко за заданный коридор; rail-north отсутствует.']}
  let calls=0
  const inspect=async(_url:string,options:RequestInit)=>{
    calls++
    const request=JSON.parse(String(options.body)),source=request.input[0].content[0].text
    const images=request.input[0].content.filter((item:any)=>item.type==='input_image')
    assert.deepEqual(images.map((item:any)=>item.image_url),[plan.guide,'data:image/webp;base64,AAAAAAAAAAA=',plan.style])
    if(renderMode==='spatial-reference-v1'){
      assert.match(source,/generator received this unrotated composition reference as its Image 1/)
      assert.match(source,/flat layout swatches for water, settlements, objects and broad high ground/)
      assert.match(source,/narrow cliff-rim stroke marks the escarpment location/)
      assert.match(source,/line thickness does not specify road or trail width/)
      assert.doesNotMatch(source,/received ONLY|retained for review, not sent/)
    }
    assert.ok(source.includes('EXACT SAVED BOUNDED GEOGRAPHY'))
    const payload=JSON.parse(source.split('EXACT SAVED BOUNDED GEOGRAPHY (this attempt’s allowed placement and shape variation, not a grid to trace):\n')[1])
    assert.deepEqual(payload,generationPlan,'Never rebuild or replace the limits stored for this actual generation')
    assert.match(request.instructions,/take precedence over older broad-neighborhood wording/)
    assert.match(request.instructions,/Region centers must remain within regionCenterDriftMetres/)
    assert.match(request.instructions,/follow the entire visible route in the order of its saved corridor.waypointsPercent/)
    assert.match(request.instructions,/an absent railway, a missing junction, or merged cliff barriers cannot satisfy the plan/)
    assert.match(request.instructions,/Corridor tolerance is geographic placement freedom, never the rendered width/)
    assert.match(request.instructions,/Allow asymmetric coves, eroded cliffs and terrain-aware bends within these allowances/)
    assert.doesNotMatch(request.instructions,/A natural bend may leave a drawn corridor|No fixed one-cell displacement|Do not penalize shoreline details, precise coordinates/)
    assert.match(request.instructions,/classify the actual photograph, never change its observations/)
    assert.match(request.instructions,/three independent levels/,'Stricter placement must not relax the photographic check')
    return Response.json({status:'completed',output_text:JSON.stringify({...fields,layoutReview,photoReview:photographic})})
  }
  for(let i=0;i<2;i++){
    const result=await reviewStoredArtwork(f.env,path,f.image,inspect)
    assert.equal(result.status,200)
    assert.deepEqual((await result.json()).layoutReview,layoutReview)
  }
  assert.equal(calls,1,'A completed bounded rejection is read without billing another review')
 }
})

test('spatial reference review reads the exact saved orientation and landmasses without upgrading older geography',async()=>{
  const f=fixture(),screenOrientationContract={frame:{top:'north'},pairs:[{west:'historic-lake-left',east:'historic-lake-right'}]},
    regions=[{id:'historic-upland',kind:'elevated-landmass',placement:{atPercent:[45,82]}}]
  await f.source({...plan,description:JSON.stringify({landscapeIntent:'natural-terrain-v1'}),
    renderMode:'spatial-reference-v1',guideRole:'composition-reference-v1',generationPlan:{screenOrientationContract,regions}})
  const response=await reviewStoredArtwork(f.env,path,f.image,async(_url:string,options:RequestInit)=>{
    const request=JSON.parse(String(options.body)),source=request.input[0].content[0].text
    assert.ok(source.includes(JSON.stringify(screenOrientationContract)))
    assert.ok(source.includes(JSON.stringify(regions)))
    assert.doesNotMatch(source,/EXACT SAVED BOUNDED GEOGRAPHY/,'A render mode cannot invent a geography policy absent from this source')
    assert.match(request.instructions,/three independent levels/)
    assert.match(request.instructions,/mirror-image or near-identical paired lakes/)
    assert.match(request.instructions,/Do not rotate, transpose or mirror the generated image/)
    assert.match(request.instructions,/A natural bend may leave a drawn corridor and return/)
    return provider(photographic)()
  })
  assert.equal(response.status,200)
})

test('bounded policy cannot be inferred from historical source prose or current compiler defaults',async()=>{
  for(const generationPlan of [undefined,{geographyPolicy:{id:'different-policy'}}]){
    const f=fixture(),description=JSON.stringify({landscapeIntent:'natural-terrain-v1',
      geographyPolicy:{id:'bounded-geography-v1',regionCenterDriftMetres:1},notes:'bounded-geography-v1'})
    await f.source({...plan,description,renderMode:'semantic-plan-v1',...(generationPlan?{generationPlan}:{})})
    const result=await reviewStoredArtwork(f.env,path,f.image,async(_url:string,options:RequestInit)=>{
      const request=JSON.parse(String(options.body))
      assert.doesNotMatch(request.input[0].content[0].text,/EXACT SAVED BOUNDED GEOGRAPHY/)
      assert.match(request.instructions,/A natural bend may leave a drawn corridor and return/)
      assert.doesNotMatch(request.instructions,/Region centers must remain within regionCenterDriftMetres/)
      return provider(photographic)()
    })
    assert.equal(result.status,200)
  }
})

test('v2 review uses the stored realized corridors while v1 keeps its historical brush-based contract',async()=>{
 for(const guideRole of ['composition-reference-v1','composition-reference-v2']){
  const f=fixture(),macro=guideRole==='composition-reference-v2'
  const generationPlan={geographyPolicy:{id:'bounded-geography-v1',...(macro?{routeRealization:'macro-geometry-v1',brushRealignmentMetres:300}:{})},
   routeNetwork:{edges:[{id:'road-west',corridor:{waypointsPercent:[[5,30],[9,40],[5,80]],maxDeviationMetres:137}}]}}
  await f.source({...plan,guideRole,renderMode:'spatial-reference-v1',generationPlan,
   description:JSON.stringify({landscapeIntent:'natural-terrain-v1',spatialAnchors:{routes:[{id:'road-west',points:[[.05,.3],[.05,.4],[.05,.8]]}]}})})
  const response=await reviewStoredArtwork(f.env,path,f.image,async(_url:string,options:RequestInit)=>{
   const request=JSON.parse(String(options.body)),sourceText=request.input[0].content[0].text
   assert.ok(sourceText.includes('with guideRole '+guideRole))
   assert.ok(sourceText.includes(JSON.stringify(generationPlan.routeNetwork)))
   if(macro){
    assert.match(request.instructions,/canonical realized route geometry/)
    assert.match(request.instructions,/do not assess placement against its old normalized brush points/)
    assert.match(request.instructions,/not additional displacement permitted after the canonical corridor was saved/)
    assert.doesNotMatch(request.instructions,/including its kind, normalized points, widthMetres and surface, alongside/)
   }else assert.doesNotMatch(request.instructions,/canonical realized route geometry|routeRealization macro-geometry/)
   return provider(photographic)()
  })
  assert.equal(response.status,200)
 }
})
