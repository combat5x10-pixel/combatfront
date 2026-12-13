import assert from 'node:assert/strict'
import test, {type TestContext} from 'node:test'
import {auth} from '../src/firebase/config'
import {applyTool,createMap,setTileOverrides} from '../src/core/maps/mapWorkshop'
import {artworkOverrides} from '../src/core/maps/workshopRecipeSchema'
import {acceptedMapArt,createMapArt,findMapArtAttempt,mapArtKey,MapArtJobError,MapArtReviewError,refreshMapArt,reviewMapArtwork,waitForMapArt,type MapArtProgress} from '../src/game/mapArt'
import {mapArtTimingHistory} from '../src/game/mapArtTiming'

const owner='art-test'
const key='a'.repeat(64)
const webpBytes=Uint8Array.from([82,73,70,70,8,0,0,0,87,69,66,80,0,1,2,3])
const ready=()=>new Response(webpBytes,{headers:{'Content-Type':'image/webp','Content-Length':String(webpBytes.length)}})

function fixture(t:TestContext) {
  const user=auth.currentUser
  Object.assign(auth,{currentUser:{uid:owner,getIdToken:async()=>'test-token'}})
  t.after(()=>Object.assign(auth,{currentUser:user}))
  const values=new Map<string,string>()
  const window=new EventTarget()
  const document=Object.assign(new EventTarget(),{visibilityState:'visible',createElement:()=>{
    const canvas={width:1,height:1,toDataURL:()=>'data:image/jpeg;base64,dGVzdA==',getContext:()=>ctx}
    const ctx=new Proxy({canvas,createImageData:(w:number,h:number)=>({data:new Uint8ClampedArray(w*h*4)})},{get:(o,k)=>Reflect.get(o,k)??(()=>{})})
    return canvas
  }})
  for(const [name,value] of Object.entries({
    window,document,Image:class {naturalWidth=887;naturalHeight=1774;async decode(){}},
    localStorage:{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v)},
  })){
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>old?Object.defineProperty(globalThis,name,old):Reflect.deleteProperty(globalThis,name))
  }
  return {window,document}
}

test('network loss, real preview and foreground wake all follow the original job',async t=>{
  const {window,document}=fixture(t)
  const requests:string[]=[],progress:MapArtProgress[]=[]
  const data=[
    ()=>{throw new TypeError('network offline')},
    ()=>Response.json({pending:true,stage:'rendering',startedAt:1000,previewVersion:1},{status:202}),
    ready,
    ()=>new Response(webpBytes.slice(0,13),{headers:{'Content-Type':'image/webp'}}),
    ready,
  ]
  t.mock.method(globalThis,'fetch',async(url:string,init:RequestInit)=>{
    requests.push(url);assert.equal(init.method,'GET')
    return data.shift()!()
  })
  const result=await waitForMapArt(owner,key,new AbortController().signal,p=>{
    progress.push(p)
    if(p.stage==='reconnecting')window.dispatchEvent(new Event('online'))
    if(p.partialIndex && p.stage==='rendering')document.dispatchEvent(new Event('visibilitychange'))
  })
  assert.equal(result.blob.size,webpBytes.length)
  assert.deepEqual(requests.map(s=>s.replace('/api/map-art/'+key,'')),['','','?preview=1','',''])
  assert.equal(progress.filter(p=>p.stage==='reconnecting').length,2)
  assert.ok(progress.some(p=>p.partialIndex===1 && p.preview?.size===16 && p.startedAt===1000))
  assert.ok(progress.some(p=>p.stage==='downloading' && p.receivedBytes===16 && p.totalBytes===16))
  assert.equal(progress.at(-1)?.stage,'ready')
})

test('app contact, provider confirmation and changes on the map use separate timestamps',async t=>{
  fixture(t)
  const history:MapArtProgress[]=[]
  const checks=[
    {stage:'rendering',checkedAt:1001},
    {stage:'rendering',providerState:'processing',registeredAt:1000,providerStartedAt:1000,providerCheckedAt:1100,lastProgressAt:1050},
    {stage:'rendering',providerState:'processing',registeredAt:1000,providerStartedAt:1000,providerCheckedAt:1200,lastProgressAt:1050},
    {stage:'rendering',providerState:'drawing',providerCheckedAt:1400,lastProgressAt:1350,previewVersion:1,previewAt:1380},
    {stage:'rendering',providerState:'drawing',providerCheckedAt:1500,lastProgressAt:1350,previewVersion:1,previewAt:1380},
  ]
  let previews=0
  t.mock.method(globalThis,'fetch',async(url:string,init:RequestInit)=>{
    assert.equal(init.method,'GET')
    if(url.endsWith('?preview=1'))return ++previews===1
      ? new Response(webpBytes.slice(0,12),{headers:{'content-type':'image/webp'}}) : ready()
    if(checks.length)return Response.json({...checks.shift(),startedAt:999,pending:true},{status:202})
    const res=ready()
    res.headers.set('x-map-art-timing-profile','flare-2.6-high-1024x2048-v181-refined-v1')
    res.headers.set('x-map-art-duration-ms','145000')
    return res
  })
  await waitForMapArt(owner,key,new AbortController().signal,p=>{
    history.push(p)
    if(p.stage==='rendering')refreshMapArt(owner,key)
  })
  assert.ok(history[0].lastContactAt)
  assert.equal(history[0].providerCheckedAt,undefined)
  assert.equal(history[0].lastProgressAt,undefined)
  assert.deepEqual(history[0].events,[])
  const second=history.find(p=>p.providerCheckedAt===1200)!
  assert.equal(second.lastProgressAt,1050)
  assert.deepEqual(second.events?.map(e=>e.at),[1000,1050])
  assert.equal(history.find(p=>p.providerCheckedAt===1400)?.partialIndex,undefined)
  assert.equal(previews,2)
  const final=history.at(-1)!
  assert.equal(final.providerCheckedAt,1500)
  assert.equal(final.previewAt,1380)
  assert.equal(final.partialIndex,1)
  assert.equal(final.events?.filter(e=>e.label.includes('кадр')).length,1)
  assert.ok(final.downloadStartedAt)
  assert.deepEqual(mapArtTimingHistory(owner),[145000])
})

test('PNG and JPEG intermediate frames are shown even when the final format is WebP',async t=>{
  fixture(t)
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mNISckDAAJmATd0piUxAAAAAElFTkSuQmCC','base64')
  const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAQP/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCIAoH/2Q==','base64')
  const frames:Blob[]=[]
  let statuses=0
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    if(url.endsWith('?preview=1'))return new Response(png,{headers:{'content-type':'image/png'}})
    if(url.endsWith('?preview=2'))return new Response(jpeg,{headers:{'content-type':'image/jpeg'}})
    return ++statuses<=2 ? Response.json({stage:'rendering',previewVersion:statuses},{status:202}) : ready()
  })
  const result=await waitForMapArt(owner,key,new AbortController().signal,p=>{
    if(p.preview && frames.at(-1)!==p.preview){frames.push(p.preview);refreshMapArt(owner,key)}
  })
  assert.deepEqual(frames.map(blob=>[blob.type,blob.size]),[['image/png',png.byteLength],['image/jpeg',jpeg.byteLength]])
  assert.equal(result.blob.type,'image/webp')
})

test('a lost submission response is recovered by GET and survives reopening without another paid POST',async t=>{
  fixture(t)
  const requests:[string,string][]=[]
  let n=0
  t.mock.method(globalThis,'fetch',async(url:string,init:RequestInit)=>{
    requests.push([url,init.method!])
    if(init.method==='POST')throw new TypeError('lost response')
    if(n++===0)return Response.json({stage:'rendering'},{status:202})
    return ready()
  })
  const map=createMap('steppe',45)
  const result=await createMapArt(owner,map,false,new AbortController().signal,p=>{
    if(p.stage==='rendering')refreshMapArt(owner,p.key)
  })
  assert.equal(result.key,await mapArtKey(map))
  assert.equal(await findMapArtAttempt(owner,map),result.key)
  const restored=await waitForMapArt(owner,result.key,new AbortController().signal)
  assert.equal(restored.key,result.key)
  assert.deepEqual(requests.map(r=>r[1]),['POST','GET','GET','GET'])
  assert.equal(new Set(requests.map(r=>r[0])).size,1)
})

test('lost direct submission never silently creates a second image, even if its status is missing',async t=>{
  fixture(t)
  const methods:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,init:RequestInit)=>{
    methods.push(init.method!)
    if(init.method==='POST')throw new TypeError('lost')
    return Response.json({missing:true},{status:404})
  })
  await assert.rejects(createMapArt(owner,createMap('steppe',46),false,new AbortController().signal,p=>{
    if(p.stage==='reconnecting')refreshMapArt(owner,p.key)
  }), (error:unknown)=>error instanceof MapArtJobError && error.canRestart)
  assert.deepEqual(methods,['POST','GET','GET'])
})

test('direct POST stays open while GET delivers real frames; an old failure cannot preempt the submission',async t=>{
  fixture(t)
  let finish!:(response:Response)=>void
  let polls=0,posts=0
  const hold=new Promise<Response>(resolve=>{finish=resolve})
  const frames:number[]=[]
  t.mock.method(globalThis,'fetch',async(url:string,init:RequestInit)=>{
    if(init.method==='POST'){
      posts++
      assert.match(new Headers(init.headers).get('x-map-art-attempt')??'',/^[a-f0-9-]{36}$/)
      return hold
    }
    if(url.includes('?preview='))return ready()
    if(++polls===1)return Response.json({failed:true,error:'Old attempt failed.'},{status:422})
    return Response.json({stage:'rendering',previewVersion:1,providerState:'drawing',providerCheckedAt:Date.now()},{status:202})
  })
  const result=await createMapArt(owner,createMap('steppe',47),false,new AbortController().signal,p=>{
    if(p.preview && p.stage==='rendering'){frames.push(p.partialIndex!);finish(ready())}
  })
  assert.equal(result.blob.size,16)
  assert.equal(posts,1)
  assert.deepEqual(frames,[1])
})

test('closing the editor releases UI polling but keeps the attached paid request alive in the open app',async t=>{
  fixture(t)
  const a=new AbortController()
  let finish!:(res:Response)=>void, attachedSignal:AbortSignal|null=null
  const hold=new Promise<Response>(resolve=>{finish=resolve})
  const seen:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,init:RequestInit)=>{
    if(init.method==='POST'){
      attachedSignal=init.signal!
      queueMicrotask(()=>a.abort())
      return hold
    }
    throw new Error('Unexpected request')
  })
  await assert.rejects(createMapArt(owner,createMap('steppe',48),false,a.signal,p=>seen.push(p.stage)),{name:'AbortError'})
  assert.equal((attachedSignal as AbortSignal|null)?.aborted,false)
  finish(ready())
  await new Promise(r=>setImmediate(r))
  assert.ok(!seen.includes('downloading'))
})

test('server-confirmed failure is actionable; reconnect and force-check do not launch replacements',async t=>{
  fixture(t)
  const methods:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,init:RequestInit)=>{
    methods.push(init.method!)
    if(methods.length===1)return Response.json({stage:'queued'},{status:202})
    return Response.json({failed:true,error:'Сервис остановил эту задачу.'},{status:422})
  })
  await assert.rejects(waitForMapArt(owner,key,new AbortController().signal,p=>{if(p.stage==='queued')refreshMapArt(owner,key)}),
    (e:unknown)=>e instanceof MapArtJobError && e.canRestart && /остановил/.test(e.message))
  assert.deepEqual(methods,['GET','GET'])
})

test('leaving the editor stops local polling without cancelling the registered job',async t=>{
  fixture(t)
  let calls=0
  const a=new AbortController()
  t.mock.method(globalThis,'fetch',async(_url:string,init:RequestInit)=>{
    calls++;assert.equal(init.method,'GET')
    return Response.json({stage:'rendering'},{status:202})
  })
  await assert.rejects(waitForMapArt(owner,key,a.signal,p=>{if(p.stage==='rendering')a.abort()}),{name:'AbortError'})
  assert.equal(calls,1)
})


test('photo input separates clean landscape geometry from disconnected photographic material crops', async t=>{
  fixture(t)
  const {buildMapArtInput}=await import('../src/ui/mapArtGuide')
  const river=Array.from({length:10},(_,col)=>90+col),bridges=[91,94,98]
  let map=applyTool(createMap('steppe',123),'hill',[34,35,164,165])
  map=applyTool(applyTool(map,'river',river),'bridge',bridges)
  map=applyTool(map,'road',bridges.flatMap(i=>[i-10,i+10]))
  const before=JSON.stringify(map),original=document.createElement.bind(document)
  type CanvasRecord={draws:unknown[][];pixels?:Uint8ClampedArray;size?:number[];marks:string[];backgrounds:unknown[][];fills:number;strokes:number}
  const canvases:CanvasRecord[]=[]
  t.mock.method(document,'createElement',()=>{
    const canvas=original('canvas'),ctx=canvas.getContext('2d')!
    const record:CanvasRecord={draws:[],marks:[],backgrounds:[],fills:0,strokes:0}
    const index=canvases.push(record)-1
    ctx.drawImage=(...args:unknown[])=>{record.draws.push(args)}
    ctx.putImageData=(data:ImageData)=>{record.pixels=data.data}
    ctx.fillRect=(...args:unknown[])=>{record.backgrounds.push(args)}
    ctx.fill=()=>{record.fills++}
    ctx.stroke=()=>{record.strokes++}
    for(const method of ['fillText','strokeText','strokeRect','setLineDash'] as const){
      Reflect.set(ctx,method,()=>{record.marks.push(method)})
    }
    canvas.toDataURL=()=>{
      record.size=[canvas.width,canvas.height]
      return 'data:image/jpeg;base64,'+Buffer.from(index?'style atlas':'semantic geometry').toString('base64')
    }
    return canvas
  })
  const input=await buildMapArtInput(map)
  assert.equal(input.layout,'landscape-photo-v5')
  assert.equal(input.guideRole,'composition-reference-v2')
  assert.equal(input.generationRecipe,'natural-v181-refined-v1')
  assert.notEqual(input.guide,input.style)
  assert.equal(canvases.length,2,'no editor surface or hidden compositing canvas is rendered')
  const [guide,style]=canvases
  assert.deepEqual(guide.size,[1000,2000])
  assert.deepEqual(guide.draws,[],'geometry contains no photographic or editor-surface pixels')
  assert.deepEqual(guide.backgrounds,[[0,0,1000,2000]],'only the complete canvas background is rectangular')
  assert.equal(guide.pixels,undefined,'the composition does not reuse the warped editor cell raster')
  assert.ok(guide.fills>0&&guide.strokes>0,'the layout reference contains both geographic regions and connecting routes')
  assert.deepEqual(guide.marks,[],'no labels, building rectangles, grid rectangles or dashed schematic marks')
  assert.deepEqual(style.size,[496,992])
  assert.equal(style.draws.length,6)
  for(const [source,sx,sy,sw,sh,dx,dy,dw,dh]of style.draws as [HTMLImageElement,...number[]][]){
    assert.ok(!source.src.includes('mining'))
    assert.equal(sw,887*.25);assert.equal(sh,1774*.125)
    assert.ok(sx>=0&&sy>=0&&sx+sw<=887&&sy+sh<=1774)
    assert.equal(dw,224);assert.equal(dh,224)
    assert.ok(dx>=16&&dy>=16)
  }
  assert.equal(JSON.stringify(map),before,'art inputs do not change the authored or playable map')
  const plan=JSON.parse(input.description)
  assert.deepEqual(plan.places.find((p:{kind:string})=>p.kind==='hill').areas,['E4–F4','E17–F17'])
  assert.deepEqual(plan.corridors.find((p:{kind:string})=>p.kind==='river').networks,[
    {through:'A10–J10',frameContacts:{west:'A10',east:'J10'}},
  ])
  assert.deepEqual(plan.corridors.find((p:{kind:string})=>p.kind==='road').networks.map((n:{through:string})=>n.through),
    ['B9, B10, B11','E9, E10, E11','I9, I10, I11'])
  assert.deepEqual(plan.crossings,[{kind:'bridge',at:'B10'},{kind:'bridge',at:'E10'},{kind:'bridge',at:'I10'}])
  assert.ok(plan.elevationSamplesMetres[3][4]>plan.elevationSamplesMetres[2][4])
  assert.ok(plan.elevationSamplesMetres[16][4]>plan.elevationSamplesMetres[15][4])
})

test('plateau barriers, flanking roads and a narrow central trail survive in the generation constraints',async()=>{
  const {describeMapLandscape}=await import('../src/ui/mapArtGuide')
  let map=createMap('plateau',76)
  const barrier=[111,112,113,114,116,117,118]
  const bypasses=Array.from({length:20},(_,row)=>[row*10,row*10+9]).flat()
  const passage=Array.from({length:9},(_,row)=>(row+7)*10+5)
  map=applyTool(map,'cliff',barrier)
  map=applyTool(map,'road',bypasses)
  map=applyTool(map,'footpath',passage)
  map=setTileOverrides(map,[115],{label:'Узкий проход между обрывами',relief:'plain',elevationM:210,layers:{passable:true}})
  map=setTileOverrides(map,[114],{label:'Непроходимый западный обрыв',layers:{passable:false}})
  const plan=JSON.parse(describeMapLandscape(map))
  assert.equal(plan.landscape,'plateau')
  assert.equal(plan.passabilityRows.length,20)
  assert.ok(plan.passabilityRows.every((row:string)=>/^[PX]{10}$/.test(row)))
  for(const i of barrier)assert.equal(plan.passabilityRows[Math.floor(i/10)][i%10],'X')
  assert.equal(plan.passabilityRows[11][5],'P')
  assert.equal(plan.elevationSamplesMetres[11][5],210)
  assert.deepEqual(plan.authoredLabels,[{at:'E12',label:'Непроходимый западный обрыв'},{at:'F12',label:'Узкий проход между обрывами'}])
  assert.match(plan.reliefAreas.find((area:{kind:string})=>area.kind==='plain').at,/F12/)
  assert.equal(plan.corridors.find((route:{kind:string})=>route.kind==='road').networks.length,2)
  assert.equal(plan.corridors.find((route:{kind:string})=>route.kind==='footpath').networks.length,1)
  assert.deepEqual(plan.places.find((place:{kind:string})=>place.kind==='cliff').areas,['B12–E12','G12–I12'])
})

test('a long bridge across a wide river is one crossing and parallel neighbouring bridges remain independent',async()=>{
  const {workshopCrossings}=await import('../src/core/maps/workshopCrossings')
  let map=applyTool(createMap('steppe',12),'river',Array.from({length:20},(_,i)=>90+i))
  map=applyTool(map,'bridge',[93,94,103,104,98,108])
  assert.deepEqual(workshopCrossings(map),[
    {kind:'bridge',cells:[93,103]},{kind:'bridge',cells:[94,104]},{kind:'bridge',cells:[98,108]},
  ])
})

test('physical project changes have independent keys and accepted v1 artwork still opens',async t=>{
  fixture(t)
  const blueprint=createMap('steppe',83)
  const hills=setTileOverrides(blueprint,[31],{elevationM:310})
  const water=setTileOverrides(blueprint,[31],{layers:{water:'river'}})
  const blocked=setTileOverrides(blueprint,[31],{layers:{passable:false}})
  const passable=setTileOverrides(blueprint,[31],{layers:{passable:true}})
  const named=setTileOverrides(blueprint,[31],{label:'Узкий проход'})
  assert.equal(new Set(await Promise.all([blueprint,hills,water,blocked,passable,named].map(mapArtKey))).size,6)
  const oldRecipe=JSON.stringify(['art-v1',blueprint.schema,blueprint.seed,blueprint.baseId,blueprint.cells.map(()=>[undefined,undefined,undefined]),[]])
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(oldRecipe))
  const v1=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
  t.mock.method(globalThis,'fetch',async(_u:string,init:RequestInit)=>{assert.equal(init.method,'GET');return ready()})
  const art=await acceptedMapArt(owner,{...blueprint,acceptedArt:{recipe:v1,key:v1}})
  assert.equal(art?.key,v1)
  assert.equal(art?.blob.size,webpBytes.length)
})

test('a stored v2 project-rendered revision opens its original WebP; a v4 variant and old attempt retain distinct keys', async t => {
  fixture(t)
  const map = createMap('hills', 202)
  // v2 encoded three object slots followed by its seven physical override slots.
  const cells = map.cells.map(() => Array(10).fill(null))
  const payload = JSON.stringify(['art-v2', map.schema, map.seed, map.baseId, cells, []])
  const v2 = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))).toString('hex')
  const key = '7'.repeat(64)
  localStorage.setItem('/__workshop-art/'+owner+'/attempt/'+v2, key)
  const v4 = await mapArtKey(map)
  assert.notEqual(v4, v2)
  assert.equal(await findMapArtAttempt(owner, map), key)
  const terrain = {schema:1 as const,source:'project' as const,rows:Array(20).fill('ODN'.repeat(10))}
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (url:string, options:RequestInit) => {
    requests++
    assert.equal(options.method, 'GET')
    assert.equal(url, '/api/map-art/'+key)
    return ready()
  })
  const art = await acceptedMapArt(owner, {...map, acceptedArt:{key, recipe:v2, terrain}})
  assert.ok(art)
  assert.equal(art.blob.type, 'image/webp')
  assert.deepEqual(new Uint8Array(await art.blob.arrayBuffer()), webpBytes)
  assert.equal(requests, 1)
  const newKey = '8'.repeat(64)
  localStorage.setItem('/__workshop-art/'+owner+'/attempt/'+v4, newKey)
  assert.equal(await findMapArtAttempt(owner, map), newKey)
})

test('a historical v3 photograph remains readable while a new submission uses the v5 photographic key',async t=>{
  fixture(t)
  let map=createMap('plateau',4134)
  map=applyTool(map,'cliff',[111,112])
  map=setTileOverrides(map,[115],{elevationM:210,relief:'plain',label:'Проход',layers:{passable:true}})
  // Reproduce the published v3 wire recipe independently of the current helper:
  // it had three painted slots and seven physical slots, no label/passability.
  const cells=map.cells.map((_,i)=>[
    [111,112].includes(i)?'cliff':null,null,null,
    i===115?210:null,i===115?'plain':null,null,null,null,null,null,
  ])
  const payload=JSON.stringify(['art-v3',1,4134,'plateau',cells,[]])
  const v3=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload))).toString('hex')
  const oldKey='c'.repeat(64)
  localStorage.setItem('/__workshop-art/'+owner+'/attempt/'+v3,oldKey)
  const v4=await mapArtKey(map)
  assert.notEqual(v4,v3)
  const savedMap={...map,acceptedArt:{recipe:v3,key:oldKey}}
  assert.equal(await findMapArtAttempt(owner,savedMap),oldKey)
  const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[]
  t.mock.method(globalThis,'fetch',async(url:string,options:RequestInit)=>{
    calls.push({url,method:options.method!,...(options.body&&{body:JSON.parse(String(options.body))})})
    return ready()
  })
  const old=await acceptedMapArt(owner,savedMap)
  assert.equal(old?.key,oldKey)
  assert.deepEqual(calls,[{url:'/api/map-art/'+oldKey,method:'GET'}])
  const next=await createMapArt(owner,map,false,new AbortController().signal)
  assert.equal(next.key,v4)
  const posts=calls.filter(call=>call.method==='POST')
  assert.equal(posts.length,1)
  assert.equal(posts[0].url,'/api/map-art/'+v4)
  assert.equal(posts[0].body?.layout,'landscape-photo-v5')
  assert.ok(posts[0].body?.guide)
  assert.ok(posts[0].body?.style)
  assert.equal(await findMapArtAttempt(owner,map),v4)
})

for(const version of [3,2])test(`v${version} completed work cannot attach to newly labelled or blocked cells, while saved and pending work remains recoverable`,async t=>{
  fixture(t)
  const base=createMap('steppe',8200+version)
  const payload=JSON.stringify(['art-v'+version,1,base.seed,'steppe',base.cells.map(()=>Array(10).fill(null)),[]])
  const oldRecipe=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload))).toString('hex')
  const completedKey=String(version).repeat(64),pendingKey=String(version+4).repeat(64)
  const slot='/__workshop-art/'+owner+'/attempt/'+oldRecipe
  const calls:{url:string;method:string}[]=[]
  t.mock.method(globalThis,'fetch',async(url:string,options:RequestInit)=>{
    calls.push({url,method:options.method!})
    if(url==='/api/map-art/'+completedKey)return ready()
    assert.equal(url,'/api/map-art/'+pendingKey)
    return Response.json({pending:true,stage:'rendering',startedAt:1000},{status:202})
  })
  const maps=[
    setTileOverrides(base,[115],{label:'Новый проход'}),
    setTileOverrides(base,[115],{layers:{passable:false}}),
    setTileOverrides(base,[115],{layers:{passable:true}}),
  ]
  localStorage.setItem(slot,completedKey)
  for(const map of maps){
    assert.equal(await findMapArtAttempt(owner,map),undefined)
    const reads=calls.length
    assert.equal(await findMapArtAttempt(owner,{...map,acceptedArt:{recipe:oldRecipe,key:completedKey}}),completedKey)
    assert.equal(await findMapArtAttempt(owner,{...map,reviewedArt:{key:completedKey}}),completedKey)
    assert.equal(calls.length,reads,'saved artwork bindings need no new request')
  }
  localStorage.setItem(slot,pendingKey)
  for(const map of maps)assert.equal(await findMapArtAttempt(owner,map),pendingKey)
  assert.equal(calls.length,6)
  assert.ok(calls.every(call=>call.method==='GET'))
})

test('map review preserves matches, mismatch and uncertain layout verdicts without launching image generation',async t=>{
  fixture(t)
  const rows=Array(20).fill('ODN'.repeat(10)),reliefRows=Array(20).fill('P'.repeat(10))
  const reviews=[
    {status:'matches',issues:[]},
    {status:'mismatch',issues:['Вместо плато изображены терриконы.']},
    {status:'uncertain',issues:['Центральная тропа не различима.']},
  ]
  let calls=0
  t.mock.method(globalThis,'fetch',async(url:string,options:RequestInit)=>{
    assert.equal(url,'/api/map-art/'+key+'?terrain-review=1')
    assert.equal(options.method,'GET')
    assert.equal(options.body,undefined)
    return Response.json({rows,reliefRows,projection:'orthographic',crossingCenters:[],layoutReview:reviews[calls++]})
  })
  for(const review of reviews){
    const terrain=await reviewMapArtwork(owner,key,new AbortController().signal)
    assert.deepEqual(terrain.layoutReview,review)
    assert.deepEqual(terrain.rows,rows)
    assert.deepEqual(terrain.reliefRows,reliefRows)
    assert.deepEqual(terrain.crossingCenters,[])
  }
  assert.equal(calls,3)
})

test('map review rejects an invalid verifier status or contradictory verdict instead of silently dropping it',async t=>{
  fixture(t)
  const invalid=[
    {status:'approved',issues:[]},
    {status:'matches',issues:['Отсутствует плато.']},
    {status:'mismatch',issues:[]},
    {status:'uncertain',issues:[]},
  ]
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>Response.json({rows:Array(20).fill('ODN'.repeat(10)),layoutReview:invalid[calls++]}))
  for(const _ of invalid)await assert.rejects(reviewMapArtwork(owner,key,new AbortController().signal),/соответствие исходной схеме/)
  assert.equal(calls,invalid.length)
})

test('a lost review submission follows the same registered review with GET after reconnection',async t=>{
  const {window}=fixture(t),reviewKey='b'.repeat(64)
  const methods:string[]=[],states:string[]=[]
  const rows=Array(20).fill('ODN'.repeat(10))
  t.mock.method(globalThis,'fetch',async(url:string,options:RequestInit)=>{
    assert.equal(url,'/api/map-art/'+reviewKey+'?terrain-review=1')
    methods.push(options.method!)
    if(methods.length===1)return Response.json({missing:true},{status:404})
    if(methods.length===2)throw new TypeError('Load failed')
    if(methods.length===3)return Response.json({pending:true,retryAfterMs:2000},{status:202})
    return Response.json({rows,layoutReview:{status:'matches',issues:[]},photoReview:{status:'photographic',issues:[]}})
  })
  const terrain=await reviewMapArtwork(owner,reviewKey,new AbortController().signal,progress=>{
    states.push(progress.state)
    if(progress.state==='reconnecting')window.dispatchEvent(new Event('online'))
    else refreshMapArt(owner,reviewKey)
  })
  assert.deepEqual(methods,['GET','POST','GET','GET'])
  assert.ok(states.includes('reconnecting'))
  assert.deepEqual(terrain.rows,rows)
  assert.equal(localStorage.getItem('/__workshop-art/'+owner+'/'+reviewKey+'/review-submitted'),'1')
})

test('review status and response-body network losses recover only by reading the cached result',async t=>{
  fixture(t)
  const reviewKey='c'.repeat(64),methods:string[]=[],rows=Array(20).fill('ODN'.repeat(10))
  t.mock.method(globalThis,'fetch',async(_url:string,options:RequestInit)=>{
    methods.push(options.method!)
    if(methods.length===1)throw new TypeError('Load failed')
    if(methods.length===2)return new Response(new ReadableStream({start(controller){controller.error(new TypeError('Load failed'))}}),{headers:{'content-type':'application/json'}})
    return Response.json({rows})
  })
  assert.deepEqual((await reviewMapArtwork(owner,reviewKey,new AbortController().signal,()=>refreshMapArt(owner,reviewKey))).rows,rows)
  assert.deepEqual(methods,['GET','GET','GET'])
})

test('closing and reopening a pending review never starts another paid review',async t=>{
  fixture(t)
  const reviewKey='d'.repeat(64),methods:string[]=[],first=new AbortController(),rows=Array(20).fill('ODN'.repeat(10))
  t.mock.method(globalThis,'fetch',async(_url:string,options:RequestInit)=>{
    methods.push(options.method!)
    return methods.length<3?Response.json({pending:true},{status:202}):Response.json({rows})
  })
  await assert.rejects(reviewMapArtwork(owner,reviewKey,first.signal,progress=>{
    if(progress.message.includes('Сервер проверяет'))first.abort()
  }),{name:'AbortError'})
  assert.deepEqual((await reviewMapArtwork(owner,reviewKey,new AbortController().signal,()=>refreshMapArt(owner,reviewKey))).rows,rows)
  assert.deepEqual(methods,['GET','GET','GET'])
})

test('an unconfirmed review submission is not resubmitted when its status is missing or the view reopens',async t=>{
  fixture(t)
  const reviewKey='e'.repeat(64),methods:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,options:RequestInit)=>{
    methods.push(options.method!)
    if(options.method==='POST')throw new TypeError('Load failed')
    return Response.json({missing:true},{status:404})
  })
  const run=()=>reviewMapArtwork(owner,reviewKey,new AbortController().signal,()=>refreshMapArt(owner,reviewKey))
  for(let i=0;i<2;i++)await assert.rejects(run(),error=>
    error instanceof MapArtReviewError&&error.canRetryReview&&error.message.includes('Повторный платный запрос не отправлен'))
  assert.deepEqual(methods,['GET','POST','GET','GET','GET','GET'])
})

test('a user can explicitly retry a confirmed missing review after the first POST never reached its server claim',async t=>{
  fixture(t)
  const reviewKey='4'.repeat(64),attempt=crypto.randomUUID(),methods:string[]=[],rows=Array(20).fill('ODN'.repeat(10))
  let deliberateRetry=false
  t.mock.method(globalThis,'fetch',async(_url:string,options:RequestInit)=>{
    methods.push(options.method!)
    if(!deliberateRetry){
      if(options.method==='POST')throw new TypeError('Load failed')
      return Response.json({missing:true},{status:404})
    }
    if(methods.length===5)return Response.json({missing:true},{status:404})
    if(options.method==='POST'){
      assert.equal(new Headers(options.headers).get('x-map-review-attempt'),attempt)
      return Response.json({pending:true},{status:202})
    }
    return Response.json({rows})
  })
  const progress=()=>refreshMapArt(owner,reviewKey)
  await assert.rejects(reviewMapArtwork(owner,reviewKey,new AbortController().signal,progress),error=>
    error instanceof MapArtReviewError&&error.canRetryReview)
  assert.deepEqual(methods,['GET','POST','GET','GET'],'Confirmed absence never automatically resubmits')
  deliberateRetry=true
  assert.deepEqual((await reviewMapArtwork(owner,reviewKey,new AbortController().signal,progress,attempt)).rows,rows)
  assert.deepEqual(methods,['GET','POST','GET','GET','GET','POST','GET'])
})

test('a saved terminal review failure remains a failure on status refresh without resubmission',async t=>{
  fixture(t)
  const reviewKey='f'.repeat(64),methods:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,options:RequestInit)=>{
    methods.push(options.method!)
    return Response.json({reviewFailed:true,canRetry:true,error:'Проверка завершилась без результата.'},{status:422})
  })
  for(let i=0;i<2;i++)await assert.rejects(reviewMapArtwork(owner,reviewKey,new AbortController().signal),error=>
    error instanceof MapArtReviewError&&error.canRetryReview&&error.message.includes('без результата'))
  assert.deepEqual(methods,['GET','GET'])
})

test('one deliberate paid review retry sends its UUID once and recovers a lost acknowledgement by GET',async t=>{
  fixture(t)
  const reviewKey='1'.repeat(64),attempt=crypto.randomUUID(),methods:string[]=[],rows=Array(20).fill('ODN'.repeat(10))
  t.mock.method(globalThis,'fetch',async(_url:string,options:RequestInit)=>{
    methods.push(options.method!)
    if(methods.length===1)return Response.json({reviewFailed:true,canRetry:true,error:'Старая проверка прервалась.'},{status:409})
    if(options.method==='POST'){
      assert.equal(new Headers(options.headers).get('x-map-review-attempt'),attempt)
      assert.equal(options.body,undefined,'Retry reviews the saved photograph without generating an image')
      throw new TypeError('Load failed')
    }
    if(methods.length===3)return Response.json({pending:true},{status:202})
    return Response.json({rows})
  })
  assert.deepEqual((await reviewMapArtwork(owner,reviewKey,new AbortController().signal,()=>refreshMapArt(owner,reviewKey),attempt)).rows,rows)
  assert.deepEqual(methods,['GET','POST','GET','GET'])
})

test('a stale retry action only reads an already active or completed review',async t=>{
  fixture(t)
  const reviewKey='2'.repeat(64),methods:string[]=[],rows=Array(20).fill('ODN'.repeat(10))
  t.mock.method(globalThis,'fetch',async(_url:string,options:RequestInit)=>{
    methods.push(options.method!)
    return methods.length===1?Response.json({pending:true},{status:202}):Response.json({rows})
  })
  assert.deepEqual((await reviewMapArtwork(owner,reviewKey,new AbortController().signal,()=>refreshMapArt(owner,reviewKey),crypto.randomUUID())).rows,rows)
  assert.deepEqual(methods,['GET','GET'])
})

test('an explicit retry cannot resubmit without a matching terminal server allowance',async t=>{
  fixture(t)
  const reviewKey='3'.repeat(64),methods:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,options:RequestInit)=>{
    methods.push(options.method!)
    return Response.json({reviewFailed:true,canRetry:false,error:'Нет исходной схемы.'},{status:409})
  })
  await assert.rejects(reviewMapArtwork(owner,reviewKey,new AbortController().signal,undefined,crypto.randomUUID()),error=>
    error instanceof MapArtReviewError&&!error.canRetryReview)
  assert.deepEqual(methods,['GET'])
})

for(const priorVersion of [4,5,6,7,8,9,10,11,12,13,14,15] as const)test(`published v${priorVersion} recipes recover their ready image while a fresh request uses the separate v16 key and review/style inputs`,async t=>{
  fixture(t)
  let authored=applyTool(createMap('plateau',7144+priorVersion),'road',[1,11,21,31])
  authored=setTileOverrides(authored,[115],{elevationM:210,relief:'plain',label:'Центральный проход',layers:{passable:true}})
  const map={...authored,notes:[{text:'Два обхода и центральная тропа',cells:[115,105]}]}
  // All these published revisions used every physical override, including labels.
  const cells=map.cells.map(tile=>[tile.feature,tile.infrastructure,tile.settlement,...artworkOverrides(tile)])
  const notes=map.notes.map(note=>[note.text,[...note.cells].sort((a,b)=>a-b)])
  const fingerprint=async(version:4|5|6|7|8|9|10|11|12|13|14|15|16)=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(
    JSON.stringify(['art-v'+version,map.schema,map.seed,map.baseId,cells,notes]),
  ))).toString('hex')
  const previous=await fingerprint(priorVersion),current=await fingerprint(16),oldKey='d'.repeat(64)
  assert.equal(await mapArtKey(map),current)
  assert.notEqual(previous,current)
  localStorage.setItem('/__workshop-art/'+owner+'/attempt/'+previous,oldKey)
  assert.equal(await findMapArtAttempt(owner,map),oldKey)
  const calls:{url:string;method:string;body?:Record<string,unknown>}[]=[]
  t.mock.method(globalThis,'fetch',async(url:string,options:RequestInit)=>{
    calls.push({url,method:options.method!,...(options.body&&{body:JSON.parse(String(options.body))})})
    return ready()
  })
  const old=await acceptedMapArt(owner,{...map,acceptedArt:{recipe:previous,key:oldKey}})
  assert.equal(old?.key,oldKey)
  assert.deepEqual(new Uint8Array(await old!.blob.arrayBuffer()),webpBytes)
  assert.deepEqual(calls,[{url:'/api/map-art/'+oldKey,method:'GET'}])
  const original=document.createElement.bind(document)
  let inputs=0
  t.mock.method(document,'createElement',()=>{
    const canvas=original('canvas'),role=++inputs
    canvas.toDataURL=()=>'data:image/jpeg;base64,'+Buffer.from('image-role-'+role).toString('base64')
    return canvas
  })
  const next=await createMapArt(owner,map,false,new AbortController().signal)
  assert.equal(next.key,current)
  const posts=calls.filter(call=>call.method==='POST')
  assert.equal(posts.length,1)
  assert.equal(posts[0].url,'/api/map-art/'+current)
  assert.equal(posts[0].body?.layout,'landscape-photo-v5')
  assert.equal(posts[0].body?.guideRole,'composition-reference-v2')
  assert.equal(posts[0].body?.generationRecipe,'natural-v181-refined-v1')
  assert.match(String(posts[0].body?.guide),/^data:image\/jpeg;base64,/)
  assert.match(String(posts[0].body?.style),/^data:image\/jpeg;base64,/)
  assert.notEqual(posts[0].body?.guide,posts[0].body?.style)
  assert.equal(posts[0].body?.previousKey,undefined,'Ordinary generation never requests a correction of an old result')
  assert.equal(await findMapArtAttempt(owner,map),current)
  assert.equal(localStorage.getItem('/__workshop-art/'+owner+'/attempt/'+previous),oldKey,'The previous paid result remains bound to its original recipe')
})

test('an explicit new variant references the last same-map attempt without sending client-authored review text',async t=>{
  fixture(t)
  const map={...createMap('steppe',918721),reviewedArt:{key:'f'.repeat(64)}}
  const recipe=await mapArtKey(map),previous='e'.repeat(64)
  localStorage.setItem('/__workshop-art/'+owner+'/attempt/'+recipe,previous)
  const posts:{url:string;body:any}[]=[]
  t.mock.method(globalThis,'fetch',async(url:string,options:RequestInit)=>{
    if(options.method==='POST')posts.push({url,body:JSON.parse(String(options.body))})
    return ready()
  })
  const next=await createMapArt(owner,map,true,new AbortController().signal)
  assert.equal(posts.length,1,'One explicit tap submits only one generation')
  assert.equal(posts[0].body.previousKey,previous,'The latest attempt pointer takes precedence over an older saved review')
  assert.notEqual(next.key,previous)
  assert.equal(posts[0].body.retryCorrection,undefined,'The server supplies trusted saved feedback')
  assert.equal(posts[0].body.issues,undefined)
  const following=await createMapArt(owner,map,true,new AbortController().signal)
  assert.equal(posts.length,2)
  assert.equal(posts[1].body.previousKey,next.key,'A later explicit variant follows the last attempt, never a fixed original result')
  assert.notEqual(following.key,next.key)
})

test('natural landscape review retains the semantic contract only with complete valid evidence',async t=>{
  fixture(t)
  const rows=Array(20).fill('ODN'.repeat(10)),layoutReview={status:'matches',issues:[]},photoReview={status:'photographic',issues:[]}
  const valid={rows,layoutReview,photoReview,landscapeIntent:'natural-terrain-v1'}
  const responses=[valid,{...valid,landscapeIntent:'unverified'},
    {...valid,layoutReview:undefined},{...valid,photoReview:undefined}]
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>Response.json(responses[calls++]))
  const terrain=await reviewMapArtwork(owner,key,new AbortController().signal)
  assert.equal(terrain.landscapeIntent,'natural-terrain-v1')
  assert.deepEqual(terrain.rows,rows,'Actual observed cells survive semantic acceptance unchanged')
  for(let i=1;i<responses.length;i++)await assert.rejects(reviewMapArtwork(owner,key,new AbortController().signal),/естественность ландшафта/)
})

test('map review retains every valid photo verdict and rejects malformed realism evidence without dropping it',async t=>{
  fixture(t)
  const valid=[
    {status:'photographic',issues:[]},
    {status:'diagrammatic',issues:['Одинаковые клетки и ступенчатые дороги выдают схему.']},
    {status:'uncertain',issues:['Деталей недостаточно для подтверждения фотореализма.']},
  ]
  const invalid=[null,{status:'approved',issues:[]},{status:'photographic',issues:['Видна сетка.']},
    {status:'diagrammatic',issues:[]},{status:'uncertain',issues:[]},{status:'uncertain',issues:[' ']},
    {status:'diagrammatic',issues:['x'.repeat(501)]}]
  const responses=[...valid,...invalid]
  const rows=Array(20).fill('ODN'.repeat(10)),layoutReview={status:'matches',issues:[]}
  let calls=0
  t.mock.method(globalThis,'fetch',async(url:string,options:RequestInit)=>{
    assert.equal(url,'/api/map-art/'+key+'?terrain-review=1')
    assert.equal(options.method,'GET')
    assert.equal(options.body,undefined,'Reading a review must not create another image or review')
    return Response.json({rows,layoutReview,photoReview:responses[calls++]})
  })
  for(const photoReview of valid){
    const terrain=await reviewMapArtwork(owner,key,new AbortController().signal)
    assert.deepEqual(terrain.photoReview,photoReview)
    assert.deepEqual(terrain.layoutReview,layoutReview)
  }
  for(const _ of invalid)await assert.rejects(reviewMapArtwork(owner,key,new AbortController().signal),/фотореализм/)
  assert.equal(calls,responses.length)
})
