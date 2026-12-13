import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { matchTools } from '../src/core/maps/workshopCatalog'
import { battalionMapChoices, getMapDefinition, isMapId, mountWorkshopPreview, validateMapDefinition } from '../src/core/maps/catalog'
import { getCellBriefing } from '../src/core/maps/cellBriefing'
import { getCellMovementMultiplier, getTraversalInfo } from '../src/core/maps/terrain'
import { applyTool, changeBase, createMap, isEditorMap, toMapDefinition } from '../src/core/maps/mapWorkshop'
import { createMapStorage } from '../src/game/mapEditorStorage'
import { cellAt, enclosedCells, strokeCells } from '../src/ui/mapEditorGesture'
import { fieldCellBriefing } from '../src/ui/fieldCellBriefing'

test('lifting the finger closes an open concave lasso and leaves its notch unchanged', () => {
  const path = [
    { x: 1, y: 1 }, { x: 4, y: 1 }, { x: 4, y: 2 },
    { x: 2, y: 2 }, { x: 2, y: 4 }, { x: 1, y: 4 },
  ]
  const cells = [11, 12, 13, 21, 31]
  assert.deepEqual(enclosedCells(path), cells)
  assert.deepEqual(enclosedCells([...path].reverse()), cells)
  assert.deepEqual(enclosedCells([...path, path[0]]), cells)
})

test('rapid brush movements cover intermediate cells and respect district boundaries', () => {
  assert.deepEqual(strokeCells([{ x: 0.5, y: 3.5 }, { x: 5.1, y: 3.5 }]), [30, 31, 32, 33, 34, 35])
  assert.deepEqual(enclosedCells([{ x: 3.5, y: 5.5 }]), [53])
  assert.equal(cellAt({ x: -1, y: -1 }), 0)
  assert.equal(cellAt({ x: 10, y: 20 }), 199)
})

test('a Russian selection comment resolves specific objects before generic nouns', () => {
  assert.deepEqual(matchTools('Провести железную дорогу, построить железнодорожную станцию'), ['railway', 'station'])
  assert.deepEqual(matchTools('Здесь большой город и просёлочная дорога'), ['large-city', 'dirt-road'])
  assert.deepEqual(matchTools('Укрась это место'), [])
})

test('a lake closes the native cell and a bridge opens a crossing in the same briefing', () => {
  const base = createMap('steppe', 42)
  const lake = applyTool(base, 'lake', [104])
  const lakeMap = toMapDefinition(lake, 'workshop-preview', 'Озеро')
  validateMapDefinition(lakeMap)
  assert.deepEqual([lakeMap.cols, lakeMap.rows, lakeMap.cells.length], [10, 20, 200])
  assert.equal(lakeMap.cells[104].layers.passable, false)
  assert.equal(toMapDefinition(base, 'workshop-preview', 'Степь').cells[104].layers.passable, true)
  assert.deepEqual(applyTool(lake, 'road', [104]), lake)
  const first = new AbortController()
  mountWorkshopPreview(lakeMap, first.signal)
  assert.equal(getCellMovementMultiplier(lakeMap.id, 4, 10), 0)
  assert.equal(getCellBriefing(lakeMap.id, 4, 10).movementPercent, 0)
  assert.equal(fieldCellBriefing(4, 10, lakeMap.id).normal, 'Входов нет')

  const bridge = applyTool(lake, 'bridge', [104])
  const bridgeMap = toMapDefinition(bridge, 'workshop-preview', 'Мост')
  validateMapDefinition(bridgeMap)
  assert.equal(bridgeMap.cells[104].layers.passable, true)
  const crossing = bridgeMap.edges.find(edge => edge.crossing === 'bridge')
  assert.ok(crossing)
  const second = new AbortController()
  try {
    mountWorkshopPreview(bridgeMap, second.signal)
    first.abort()
    assert.equal(getMapDefinition(bridgeMap.id), bridgeMap)
    const traversal = getTraversalInfo(bridgeMap.id, crossing.a, crossing.b)
    assert.equal(traversal.passable, true)
    assert.equal(traversal.crossing, 'bridge')
    assert.ok(getCellBriefing(bridgeMap.id, 4, 10).movementPercent > 0)
    assert.match(fieldCellBriefing(4, 10, bridgeMap.id).normal, /с на вход/)
    assert.equal(isMapId(bridgeMap.id), false)
  } finally {
    first.abort()
    second.abort()
  }
  assert.throws(() => getMapDefinition(bridgeMap.id))
})

test('changing a base preserves authored objects, while a serialized draft reproduces its native terrain', () => {
  const initial = createMap('steppe', 137)
  const withRoad = applyTool(initial, 'road', [21, 22, 23])
  const changed = changeBase(withRoad, 'hills')
  assert.equal(changed.baseId, 'hills')
  assert.equal(initial.baseId, 'steppe')
  assert.equal(changed.cells[22].infrastructure, 'road')
  const restored = JSON.parse(JSON.stringify(changed))
  assert.ok(isEditorMap(restored))
  assert.equal(isEditorMap({ ...restored, cells: [] }), false)
  const map = toMapDefinition(changed, 'workshop-preview', 'Холмы')
  assert.deepEqual(toMapDefinition(restored, 'workshop-preview', 'Холмы'), map)
  validateMapDefinition(map)
  assert.notDeepEqual(map.cells.map(cell => cell.elevationM),
    toMapDefinition(withRoad, 'workshop-preview', 'Степь').cells.map(cell => cell.elevationM))
})

// Exercise the browser store's public API with asynchronous, structured-clone
// records. A fresh store handle sees the same rows after the editor closes.
function installTestDatabase(t: TestContext) {
  type Row = Record<string, unknown>
  type Table = { keys: string[]; rows: Map<string, Row> }
  const tables = new Map<string, Table>()
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
  const db = {
    close() {},
    createObjectStore(name: string, options?: { keyPath: string[] }) {
      tables.set(name, { keys: options?.keyPath ?? [], rows: new Map() })
      return { createIndex() {} }
    },
    transaction() {
      let pending = 0
      let finished = false
      const tx = {
        oncomplete: () => {},
        abort() { finished = true },
        objectStore(name: string) {
          const { keys, rows } = tables.get(name)!
          function request<T>(read: () => T) {
            pending++
            const req = { result: undefined as T | undefined, onsuccess: () => {} }
            queueMicrotask(() => {
              if (finished) return
              req.result = structuredClone(read())
              req.onsuccess()
              if (--pending === 0 && !finished) { finished = true; tx.oncomplete() }
            })
            return req
          }
          function put(row: Row, key?: unknown) {
            return request(() => {
              rows.set(JSON.stringify(key ?? keys.map(k => row[k])), structuredClone(row))
            })
          }
          return {
            get: (key: unknown) => request(() => rows.get(JSON.stringify(key))),
            put, add: put,
            delete: (key: unknown) => request(() => rows.delete(JSON.stringify(key))),
            index: (indexName: string) => ({
              getAll: (owner: string) => request(() => [...rows.values()].filter(row => row[indexName] === owner)),
              get: ([owner, token]: string[]) => request(() => [...rows.values()].find(row => row.owner === owner && row.requestId === token)),
            }),
          }
        },
      }
      return tx
    },
  }
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open() {
    const req = { result: db, onupgradeneeded: () => {}, onsuccess: () => {} }
    queueMicrotask(() => { req.onupgradeneeded(); req.onsuccess() })
    return req
  } } })
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'indexedDB', descriptor)
    else Reflect.deleteProperty(globalThis, 'indexedDB')
  })
}

test('saved edits reopen by player and revision while copies and interrupted edits remain independent', async t => {
  installTestDatabase(t)
  const owner = 'map-editor-player'
  const firstHandle = createMapStorage<{ objects: string[] }>(owner)
  const input = { objects: ['road'] }
  const first = await firstHandle.save({ name: 'Долина', map: input, requestId: 'first-save' })
  input.objects.push('bridge')
  const reopened = createMapStorage<typeof input>(owner)
  assert.deepEqual((await reopened.load(first.id)).map.objects, ['road'])
  const edit = { id: first.id, expectedRevision: first.revision, name: first.name, map: input, requestId: 'edit' }
  const second = await reopened.save(edit)
  assert.equal(second.revision, 2)
  assert.deepEqual(await reopened.save(edit), second)
  assert.deepEqual((await reopened.load(first.id, 1)).map.objects, ['road'])
  assert.deepEqual((await reopened.load(first.id)).map.objects, ['road', 'bridge'])
  await assert.rejects(reopened.save({ ...edit, requestId: 'stale' }))
  const copy = await reopened.save({ name: 'Копия', map: input })
  assert.notEqual(copy.id, first.id)
  assert.equal(copy.revision, 1)
  assert.equal((await reopened.list()).length, 2)
  const other = createMapStorage<typeof input>('different-player')
  assert.deepEqual(await other.list(), [])
  await assert.rejects(other.load(first.id))
  await reopened.writeDraft({ name: first.name, revision: second.revision, id: first.id, map: input })
  assert.deepEqual((await firstHandle.readDraft())?.map, input)
  assert.equal(await other.readDraft(), null)
  await firstHandle.writeDraft({ name: 'Новее', map: { objects: ['plant'] } })
  await reopened.clearDraft()
  assert.equal((await firstHandle.readDraft())?.name, 'Новее')
  await firstHandle.clearDraft()
  assert.equal(await firstHandle.readDraft(), null)
})

test('local practice retains recipe and accepted art independently for each replay', async t => {
  installTestDatabase(t)
  const values = new Map<string,string>()
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{setItem:(k:string,v:string)=>values.set(k,v)}})
  t.after(()=>{
    if(oldStorage) Object.defineProperty(globalThis,'localStorage',oldStorage)
    else Reflect.deleteProperty(globalThis,'localStorage')
  })
  const {publishForPractice,restoreWorkshopMaps}=await import('../src/game/workshopPlay')
  const {getOperationalBriefing}=await import('../src/core/maps/operationalBriefing')
  const {createMatchConfig}=await import('../src/core/match')
  const owner='workshop-practice-player'
  const record=await createMapStorage<ReturnType<typeof createMap>>(owner).save({name:'Долина',map:createMap('river-valley',53)})
  const first={key:'variant1',blob:new Blob(['first'],{type:'image/webp'})}
  const second={key:'variant2',blob:new Blob(['second'],{type:'image/webp'})}
  const a=await publishForPractice(owner,record,first)
  const b=await publishForPractice(owner,record,second)
  assert.notEqual(a.id,b.id)
  assert.equal((await publishForPractice(owner,record,first)).id,a.id)
  assert.equal(createMatchConfig(a.id,'blue').mapId,a.id)
  assert.equal(a.availability,'training')
  assert.ok(a.backgroundUrl.startsWith('blob:'))
  assert.deepEqual(a.cells,b.cells)
  await restoreWorkshopMaps(owner)
  assert.equal(getMapDefinition(a.id).backgroundUrl,a.backgroundUrl)
  const updated=await createMapStorage<ReturnType<typeof createMap>>(owner).save({id:record.id,name:'Изменённая карта',map:applyTool(record.map,'hill',[37]),expectedRevision:record.revision})
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{setItem:()=>{throw new Error('quota')}}})
  const latest=await publishForPractice(owner,updated,first)
  assert.notEqual(latest.id,a.id)
  await restoreWorkshopMaps(owner)
  assert.ok(battalionMapChoices().some(map=>map.id===latest.id))
  assert.ok(!battalionMapChoices().some(map=>map.id===a.id || map.id===b.id))
  assert.equal(getMapDefinition(a.id).cells[37].elevationM,a.cells[37].elevationM)
  assert.equal(getOperationalBriefing(latest.id).allPoints.length,200)
})

test('manual tile settings survive serialization, preview and per-cell reset',async () => {
  const { setTileOverrides,tileParameters,tileInfo } = await import('../src/core/maps/mapWorkshop')
  const { getConstructionTimeMultiplier } = await import('../src/core/maps/terrain')
  const initial = createMap('fields', 390)
  const area = [65,66]
  const edited = setTileOverrides(initial, area, {
    label: 'Эталон', elevationM: 140.5, relief:'gully',
    layers:{surface:'rough', vegetation:'forest', structures:'industrial', water:'river',
      road:'road', passable:true, cover:'light', concealment:'none', observation:'extended', communications:'advantaged'},
    effects:{movement:.42, construction:1.75, obstructionM:11.5, directDamage:.52, artilleryDamage:.82},
    composition:{forest:.25, buildings:.15, road:.1, wet:.22, rough:.26}, knowledge:{surface:'entered',elevation:'debrief'},
  })
  const recovered = JSON.parse(JSON.stringify(edited))
  assert.ok(isEditorMap(recovered))
  assert.equal(initial.cells[65].overrides,undefined)
  assert.equal(edited.cells[64],initial.cells[64])
  assert.deepEqual(tileParameters(recovered,66),tileParameters(edited,65))
  assert.equal(tileInfo(edited,65).movementPercent,42)
  assert.equal(tileInfo(edited,65).label,'Эталон')
  const definition = toMapDefinition(recovered,'workshop-preview','Проверка')
  validateMapDefinition(definition)
  const signal = new AbortController()
  try {
    mountWorkshopPreview(definition,signal.signal)
    assert.equal(getConstructionTimeMultiplier(definition.id,5,6),1.75)
    const summary = getCellBriefing(definition.id,5,6)
    assert.equal(summary.directProtection,48)
    assert.equal(summary.artilleryProtection,18)
    assert.equal(definition.cells[65].knowledge.elevation,'debrief')
    assert.equal(definition.cells[65].composition?.forest,.25)
  } finally {signal.abort()}
  const reset = setTileOverrides(edited,[65],{})
  assert.deepEqual(tileParameters(reset,65),tileParameters(initial,65))
  assert.deepEqual(tileParameters(reset,66),tileParameters(edited,66))
  const partial = setTileOverrides(initial,[65],{layers:{vegetation:'forest'},effects:{directDamage:.65}})
  assert.equal(tileParameters(partial,65).layers.concealment,'strong')
  assert.equal(tileParameters(partial,65).effects.obstructionM,12)
  assert.equal(tileParameters(partial,65).effects.artilleryDamage,.9)
  const denied = setTileOverrides(initial,[64],{layers:{passable:false},effects:{movement:.9}})
  assert.equal(tileInfo(denied,64).movementPercent,0)
  assert.equal(tileInfo(denied,64).blocked,true)
  for (const overrides of [{effects:{artilleryDamage:2}}, {composition:{forest:-1}},
    {layers:{passable:'false'}},{label:' '},{surprise:false},{effects:{unknown:100}}]) {
    const invalid = {...initial, cells:initial.cells.map((tile,i)=>i===65?{...tile,overrides}:tile)}
    assert.equal(isEditorMap(invalid),false)
  }
})

test('scenarios remain scoped to their owner, map and publication revision, with one active choice', async t => {
  installTestDatabase(t)
  const {loadAssignedScenario, loadScenarioShelf, saveScenario} = await import('../src/game/scenarioStorage')
  const {registerWorkshopMap} = await import('../src/core/maps/catalog')
  const owner = 'scenario-owner'
  const base = getMapDefinition('flat-v1')
  const firstMap = ('workshop-map-' + 'a'.repeat(64)) as `workshop-map-${string}`
  const renamedMap = ('workshop-map-' + 'c'.repeat(64)) as `workshop-map-${string}`
  const nextMap = ('workshop-map-' + 'b'.repeat(64)) as `workshop-map-${string}`
  for (const [i,id] of [firstMap,nextMap,renamedMap].entries()) {
    registerWorkshopMap({...base,id,availability:'training'}, {sourceId:'source-one',sourceRevision:i+1,publishedAt:i,scenarioLayout:id===nextMap?'other-layout':'same-layout'})
  }
  const scenario = {version:1 as const,mapId:firstMap,placements:[{cell:12,side:'blue' as const,troops:12}],reserves:{blue:10,red:9},objective:'capture' as const}
  const one = await saveScenario(owner,'Первая',scenario)
  assert.equal(await loadAssignedScenario(owner,firstMap),null)
  const active = await saveScenario(owner,'Первая',scenario,one,true)
  const second = await saveScenario(owner,'Вторая',{...scenario,reserves:{blue:20,red:0}},undefined,true)
  assert.equal((await loadAssignedScenario(owner,firstMap))?.id,second.id)
  await assert.rejects(saveScenario(owner,'Устаревшая правка',scenario,one))
  const saved=await saveScenario(owner,'Новая редакция',scenario,active)
  assert.equal(saved.revision,3)
  assert.equal((await loadScenarioShelf(owner,nextMap)).records.length,2)
  assert.equal(await loadAssignedScenario(owner,nextMap),null)
  const inherited=await loadAssignedScenario(owner,renamedMap)
  assert.equal(inherited?.id,second.id)
  assert.equal(inherited?.scenario.mapId,renamedMap)
  const renamedEdit=await saveScenario(owner,'После переименования',{...scenario,mapId:renamedMap},inherited!)
  assert.equal(renamedEdit.id,second.id)
  assert.equal((await loadAssignedScenario(owner,firstMap))?.scenario.mapId,firstMap)
  assert.equal(await loadAssignedScenario('different-player',firstMap),null)
  await assert.rejects(saveScenario(owner,'Чужая версия',{...scenario,mapId:nextMap},second))
  const copy=await saveScenario(owner,'Копия для новой карты',{...scenario,mapId:nextMap},undefined,true)
  assert.equal((await loadAssignedScenario(owner,nextMap))?.id,copy.id)
  assert.equal((await loadAssignedScenario(owner,firstMap))?.id,second.id)
})

test('historical projects share their original WebP and preserve three crossings, heights and gameplay edits in the room recipe', async t=>{
  installTestDatabase(t)
  const {projectArtworkTerrain}=await import('../src/core/maps/projectArtwork')
  const {setTileOverrides}=await import('../src/core/maps/mapWorkshop')
  const {isWorkshopRoomRecipe}=await import('../src/core/maps/workshopRecipeSchema')
  const {publishForPractice,workshopRoomSource}=await import('../src/game/workshopPlay')
  const owner='repair-author',key='1'.repeat(64)
  let plan=createMap('steppe',182)
  plan=applyTool(plan,'ridge',[34,35,44,45,153,154,163,164])
  const river=Array.from({length:10},(_,x)=>100+x)
  plan=applyTool(plan,'river',river)
  plan=applyTool(plan,'bridge',[101,104,108])
  plan=setTileOverrides(plan,[44],{elevationM:450})
  const terrain=projectArtworkTerrain(plan,{104:{label:'Каменный мост',effects:{movement:.74}}})
  assert.equal(terrain.rows[10].match(/.RX/g)?.length,3)
  assert.equal(terrain.rows[10].match(/.R./g)?.length,10)
  const source={...plan,acceptedArt:{key,recipe:'author-recipe',terrain}}
  const record=await createMapStorage<typeof source>(owner).save({name:'Две горы',map:source})
  await assert.rejects(publishForPractice(owner,record,{key,blob:new Blob(['project rendering'],{type:'image/jpeg'})}),/исходный снимок/)
  const local=await publishForPractice(owner,record,{key,blob:new Blob(['original photo'],{type:'image/webp'})})
  const room=await workshopRoomSource(owner,local.id as `workshop-map-${string}`)
  assert.equal(room.artKey,key)
  assert.ok(isWorkshopRoomRecipe(room.recipe))
  assert.equal('projectArtEdits' in room.recipe,false)
  assert.ok(!isWorkshopRoomRecipe({...room.recipe,projectArtEdits:{200:{elevationM:10}}}))
  assert.ok(!isWorkshopRoomRecipe({...room.recipe,projectArtEdits:null}))
  assert.ok(!isWorkshopRoomRecipe({...room.recipe,projectArtEdits:{104:{effects:{movement:999}}}}))
  assert.deepEqual(toMapDefinition(room.recipe,local.id,local.name).cells,local.cells)
  assert.equal(local.cells[44].elevationM,450)
  assert.equal(local.cells[104].effects?.movement,.74)
  assert.equal(local.cells[104].label,'Каменный мост')
  assert.deepEqual(river.filter(i=>local.cells[i].layers.passable),[101,104,108])
})


test('restoring a v168 rebuilt shelf entry replaces only the photograph, including room snapshots without an editor key',async t=>{
  installTestDatabase(t)
  const {auth}=await import('../src/firebase/config')
  const {restoreWorkshopMaps,installWorkshopRoomMap}=await import('../src/game/workshopPlay')
  await auth.authStateReady()
  const owner='archived-photo-player', previous=auth.currentUser
  Object.assign(auth,{currentUser:{uid:owner,getIdToken:async()=>'fixture'}})
  t.after(()=>Object.assign(auth,{currentUser:previous}))
  const photo=new Blob(['original photo'],{type:'image/webp'})
  const oldImage=new Blob(['procedural terrain'],{type:'image/jpeg'})
  const roomId=('workshop-map-'+'e'.repeat(64)) as `workshop-map-${string}`
  const practiceId=('workshop-map-'+'f'.repeat(64)) as `workshop-map-${string}`
  const artKey='1'.repeat(64)
  const plan=applyTool(createMap('steppe',97),'hill',[44])
  const recipe={...plan,acceptedArt:{key:artKey,terrain:{schema:1 as const,source:'project' as const,rows:Array(20).fill('ODN'.repeat(10))}}}
  const store=createMapStorage<any>('workshop-play:'+owner)
  const first=await store.save({name:'Практика',map:{id:practiceId,recipe,image:oldImage,sourceId:'source',sourceRevision:2,scenarioLayout:'old-layout'},requestId:practiceId})
  const room=await store.save({name:'Комната',map:{id:roomId,recipe:plan,image:oldImage,roomOnly:true},requestId:roomId})
  let connected=false
  const oldCache=Object.getOwnPropertyDescriptor(globalThis,'caches')
  Object.defineProperty(globalThis,'caches',{configurable:true,value:{open:async()=>({match:async(path:string)=>connected && path.endsWith(artKey)?new Response(photo):undefined})}})
  t.after(()=>oldCache?Object.defineProperty(globalThis,'caches',oldCache):Reflect.deleteProperty(globalThis,'caches'))
  const paths:string[]=[]
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    paths.push(url)
    if(connected && url==='/api/workshop-rooms/'+roomId+'/art')return new Response(photo)
    return new Response(null,{status:404})
  })
  await restoreWorkshopMaps(owner)
  for(const id of [practiceId,roomId])assert.equal(getMapDefinition(id).backgroundUrl,'')
  connected=true
  await Promise.all([restoreWorkshopMaps(owner),restoreWorkshopMaps(owner)])
  for(const [id,entry] of [[practiceId,first],[roomId,room]] as const){
    const saved=await store.load(entry.id), historical=await store.load(entry.id,1)
    assert.equal(saved.revision,2)
    assert.equal(saved.map.id,id)
    assert.equal(saved.map.publishedAt,entry.updatedAt)
    assert.equal(await saved.map.image.text(),'original photo')
    assert.equal(await historical.map.image.text(),'procedural terrain')
    assert.ok(getMapDefinition(id).backgroundUrl.startsWith('blob:'))
  }
  assert.equal((await store.load(first.id)).map.scenarioLayout,'old-layout')
  assert.ok(paths.includes('/api/workshop-rooms/'+roomId+'/art'))
  // Reopening the same room may retrieve the old request receipt.
  await installWorkshopRoomMap(owner,roomId,'Комната',plan,photo)
  assert.equal((await store.load(room.id)).revision,2)
})

test('both battle views draw the same generated photograph, with the usual red-side row reflection',async t=>{
  const {registerWorkshopMap}=await import('../src/core/maps/catalog')
  const {drawMapSurface}=await import('../src/core/maps/render')
  const id=('workshop-map-'+'b7'.repeat(32)) as `workshop-map-${string}`
  const map=toMapDefinition(createMap('steppe',28),id,'Снимок')
  map.backgroundUrl='blob:generated-vertical-aerial'
  registerWorkshopMap(map,undefined,true)
  const previous=Object.getOwnPropertyDescriptor(globalThis,'Image')
  class Photo {src='';naturalWidth=1024;naturalHeight=2048}
  Object.defineProperty(globalThis,'Image',{configurable:true,value:Photo})
  t.after(()=>previous?Object.defineProperty(globalThis,'Image',previous):Reflect.deleteProperty(globalThis,'Image'))
  const draws:Photo[]=[],transforms:string[]=[]
  const ctx=new Proxy({drawImage:(image:Photo)=>draws.push(image),scale:(x:number,y:number)=>transforms.push('scale '+x+' '+y),translate:(x:number,y:number)=>transforms.push('translate '+x+' '+y)},
    {get:(obj,key)=>Reflect.get(obj,key)??(()=>{})}) as unknown as CanvasRenderingContext2D
  drawMapSurface(ctx,id,300,600,false)
  assert.deepEqual(transforms,[])
  drawMapSurface(ctx,id,300,600,true)
  assert.deepEqual(transforms,['translate 0 600','scale 1 -1'])
  assert.equal(draws.length,2)
  assert.ok(draws[0] instanceof Photo)
  assert.equal(draws[0].src,map.backgroundUrl)
  assert.equal(draws[1],draws[0])
})

test('portable project media is durable and owner scoped; cloud response loss reuses the saved request before new edits',async t=>{
 installTestDatabase(t)
 const api=await import('../src/game/workshopProjects'),{auth}=await import('../src/firebase/config')
 const {readFile}=await import('node:fs/promises'),{mapArtKey,readMapArt}=await import('../src/game/mapArt')
 const owner='portable-project-owner',key='c'.repeat(64),base=createMap('steppe',1)
 const bytes=await readFile('src/assets/campaign/awards/thumbnails/iron@1x.webp'),blob=new Blob([bytes],{type:'image/webp'})
 const map={...base,acceptedArt:{key,recipe:await mapArtKey(base),terrain:{schema:1 as const,rows:Array(20).fill('ODN'.repeat(10))}}}
 const project=await api.exportWorkshopProject('Portable',map,async()=>blob)
 await api.installProjectMedia(owner,project)
 assert.deepEqual(new Uint8Array(await (await api.readImportedMapPhoto(owner,key))!.arrayBuffer()),new Uint8Array(bytes))
 assert.equal(await api.readImportedMapPhoto('other-portable-owner',key),null)
 const original=Object.getOwnPropertyDescriptor(auth,'currentUser')
 Object.defineProperty(auth,'currentUser',{configurable:true,value:{uid:owner,getIdToken:async()=> 'test-token'}})
 t.after(()=>{if(original)Object.defineProperty(auth,'currentUser',original);else Reflect.deleteProperty(auth,'currentUser')})
 assert.equal((await readMapArt(owner,key))!.size,bytes.length)
 const requests:any[]=[];let lost=true,revision=0
 t.mock.method(globalThis,'fetch',async(_url,init)=>{
  const body=JSON.parse(String(init?.body));requests.push(body)
  if(lost){lost=false;revision++;throw Error('response lost after commit')}
  if(requests.length>2){assert.equal(body.expectedRevision,revision);revision++}
  return Response.json({id:'cloud',revision,updatedAt:10,sha256:body.project.sha256})
 })
 await assert.rejects(api.backupWorkshopProject(owner,'local-project',project),/lost/)
 const newer=await api.exportWorkshopProject('New title',map,async()=>blob)
 await api.backupWorkshopProject(owner,'local-project',newer)
 assert.equal(requests.length,3)
 assert.equal(requests[0].requestId,requests[1].requestId)
 assert.deepEqual(requests[0],requests[1])
 assert.notEqual(requests[1].requestId,requests[2].requestId)
 assert.equal(requests[2].project.name,'New title')
 assert.equal((await api.readCloudProjectLink(owner,'local-project'))!.revision,2)
})
