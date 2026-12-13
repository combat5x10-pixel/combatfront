import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStoredArtwork} from '../server/map-art-review.mjs'
import {applyTool,createMap,isEditorMap,materializeWorkshopTerrain,toMapDefinition} from '../src/core/maps/mapWorkshop'
import {validArtworkTerrain,type ArtworkTerrain} from '../src/core/maps/workshopArtworkTerrain'
import {isWorkshopRoomRecipe} from '../src/core/maps/workshopRecipeSchema'

const rows=()=>Array.from({length:20},()=>Array(10).fill('ODN'))
const image={size:8,httpMetadata:{contentType:'image/webp'},customMetadata:{},arrayBuffer:async()=>new Uint8Array(8).buffer}
function storage(){
  const entries=new Map<string,any>()
  return {
    async get(key:string){return entries.get(key)},
    async put(key:string,text:string,options:any){
      const prior=entries.get(key), condition=options.onlyIf
      if(condition instanceof Headers?prior:prior?.etag!==condition.etagMatches)return null
      const obj={etag:crypto.randomUUID(),customMetadata:options.customMetadata,text:async()=>text}
      entries.set(key,obj);return obj
    }
  }
}
test('review moves impassability to the rendered lake while preserving sketch, artwork key and manual game properties',()=>{
  const map=applyTool(createMap('steppe',3),'lake',[94,95,104,105])
  const cells=rows()
  cells[8][5]='OLN';cells[9][5]='OBT';cells[7][4]='ORX';cells[7][5]='ORX'
  const terrain:ArtworkTerrain={schema:1,rows:cells.map(r=>r.join('')),edits:{85:{layers:{passable:true},label:'Брод игрока'}}}
  const saved={...map,acceptedArt:{recipe:'unchanged',key:'same-image',terrain}}
  const snapshot=materializeWorkshopTerrain(saved)
  assert.ok(isEditorMap(snapshot));assert.ok(!('acceptedArt'in snapshot))
  const def=toMapDefinition(saved,'workshop-preview','Проверка')
  assert.deepEqual(toMapDefinition(snapshot,'workshop-preview','Проверка'),def)
  assert.equal(def.cells[94].layers.passable,true)
  assert.equal(def.cells[85].layers.water,'pond')
  assert.equal(def.cells[85].layers.passable,true)
  assert.equal(def.cells[85].label,'Брод игрока')
  assert.equal(def.cells[95].layers.road,'road')
  assert.equal(def.edges.some(e=>e.crossing==='bridge'),true)
  const original=toMapDefinition(map,'workshop-preview','Эскиз')
  assert.equal(original.cells[94].layers.passable,false)
  assert.equal(original.cells[85].elevationM,def.cells[85].elevationM)
  assert.equal(validArtworkTerrain({...terrain,rows:terrain.rows.slice(1)}),false)
})

test('natural landscape uses shifted observed ground instead of schematic overrides, with post-generation edits preserved',()=>{
  const map=createMap('steppe',47)
  map.cells[94]={feature:'lake',overrides:{elevationM:123,relief:'water',label:'Озеро на схеме',
    layers:{water:'pond',surface:'waterlogged',passable:false,road:'none'}}}
  map.cells[85]={overrides:{elevationM:145,relief:'plain',layers:{water:'none',surface:'firm',passable:true}}}
  map.cells[105]={overrides:{relief:'plain',layers:{passable:true,road:'road'}}}
  const observed=rows();observed[9][4]='ODT';observed[8][5]='OLN';observed[10][5]='CDN'
  const terrain:ArtworkTerrain={schema:1,rows:observed.map(row=>row.join('')),landscapeIntent:'natural-terrain-v1',
    layoutReview:{status:'matches',issues:[]},photoReview:{status:'photographic',issues:[]}}
  const before=structuredClone(map)
  const actual=toMapDefinition({...map,acceptedArt:{terrain}},'workshop-preview','Естественная местность')
  assert.equal(actual.cells[94].layers.water,'none')
  assert.equal(actual.cells[94].layers.surface,'firm')
  assert.equal(actual.cells[94].layers.passable,true)
  assert.equal(actual.cells[94].layers.road,'road')
  assert.equal(actual.cells[94].visual?.relief,'plain')
  assert.notEqual(actual.cells[94].label,'Озеро на схеме')
  assert.equal(actual.cells[85].layers.water,'pond')
  assert.equal(actual.cells[85].layers.passable,false)
  assert.equal(actual.cells[105].layers.passable,false)
  assert.equal(actual.cells[105].layers.road,'none')
  assert.equal(actual.cells[94].elevationM,123,'Authored coarse heights remain estimates, not invented photo measurements')
  assert.equal(actual.cells[85].elevationM,145)
  assert.deepEqual(map,before,'The editable source sketch and its labels remain intact')
  const edited=toMapDefinition({...map,acceptedArt:{terrain:{...terrain,
    edits:{85:{layers:{passable:true},label:'Брод после проверки'}}}}},'workshop-preview','Ручная правка')
  assert.equal(edited.cells[85].layers.water,'pond')
  assert.equal(edited.cells[85].layers.passable,true)
  assert.equal(edited.cells[85].label,'Брод после проверки')
  const {landscapeIntent:_intent,...legacy}=terrain
  const prior=toMapDefinition({...map,acceptedArt:{terrain:legacy}},'workshop-preview','Старый контракт')
  assert.equal(prior.cells[94].layers.water,'pond','Legacy accepted maps keep their published override behavior')
  assert.equal(prior.cells[94].layers.passable,false)
})

for(const review of [
  {name:'geography mismatch',layoutReview:{status:'mismatch',issues:['Озеро смещено относительно схемы.']},photoReview:{status:'photographic',issues:[]},projection:'orthographic'},
  {name:'diagrammatic directional image',layoutReview:{status:'matches',issues:[]},photoReview:{status:'diagrammatic',issues:['Берега выглядят нарисованными.']},projection:'directional'},
  {name:'uncertain review',layoutReview:{status:'uncertain',issues:['Проход не различим.']},photoReview:{status:'uncertain',issues:['Мало деталей для оценки.']},projection:'directional'},
] as const)test(`an author-selected ${review.name} preserves review facts and remains playable with observed terrain and manual edits`,()=>{
  const map=applyTool(createMap('steppe',73),'lake',[94])
  const observed=rows();observed[9][4]='ODT';observed[8][5]='OLN'
  const terrain:ArtworkTerrain={schema:1,landscapeIntent:'natural-terrain-v1',rows:observed.map(row=>row.join('')),
    layoutReview:{status:review.layoutReview.status,issues:[...review.layoutReview.issues]},
    photoReview:{status:review.photoReview.status,issues:[...review.photoReview.issues]},projection:review.projection,
    edits:{85:{layers:{passable:true},label:'Брод автора'}}}
  const saved=JSON.parse(JSON.stringify({...map,acceptedArt:{recipe:'kept-recipe',key:'kept-photo',terrain}}))
  assert.equal(validArtworkTerrain(saved.acceptedArt.terrain),true)
  assert.deepEqual(saved.acceptedArt.terrain,terrain,'Storage retains the original adverse verdicts and observations')
  const room=materializeWorkshopTerrain(saved)
  assert.equal(isWorkshopRoomRecipe(room),true)
  assert.equal('acceptedArt'in room,false,'The room contains gameplay cells without review metadata')
  assert.equal(room.projection,review.projection==='orthographic'?'orthographic':undefined)
  const playable=toMapDefinition(room,'workshop-preview','Выбор автора')
  assert.equal(playable.cells.length,200)
  assert.equal(playable.cells[94].layers.water,'none','The schematic lake does not overwrite the observed road')
  assert.equal(playable.cells[94].layers.road,'road')
  assert.equal(playable.cells[85].layers.water,'pond')
  assert.equal(playable.cells[85].layers.passable,true)
  assert.equal(playable.cells[85].label,'Брод автора')
  assert.deepEqual(saved.acceptedArt.terrain,terrain,'Publication does not rewrite the review into a positive verdict')
})

test('analysis uses stored image; concurrent reads do not duplicate review and malformed grids require explicit retry',async()=>{
  const env={REPLAYS:storage(),OPENAI_API_KEY:'testing'}
  let count=0,release!:()=>void
  const wait=new Promise<void>(resolve=>{release=resolve})
  const fetcher=async (_url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body))
    assert.ok(body.input[0].content[1].image_url.startsWith('data:image/webp;base64,'))
    await wait;count++
    return Response.json({status:'completed',output_text:JSON.stringify({rows:count===1?['bad']:rows().map(r=>r.join(''))})})
  }
  const first=reviewStoredArtwork(env,'own-game-art',image,fetcher)
  await new Promise(resolve=>setTimeout(resolve,0))
  assert.equal((await reviewStoredArtwork(env,'own-game-art',image,fetcher)).status,202)
  release()
  assert.equal((await first).status,502)
  for(const start of [false,true]){
    const stopped=await reviewStoredArtwork(env,'own-game-art',image,fetcher,{start})
    assert.equal(stopped.status,422)
    assert.equal((await stopped.json()).reviewFailed,true)
  }
  assert.equal(count,1,'Reloading a failed review cannot silently pay for another model call')
  const retryAttempt=crypto.randomUUID()
  const good=await reviewStoredArtwork(env,'own-game-art',image,fetcher,{retryAttempt})
  assert.equal(good.status,200);assert.equal((await good.json()).rows.length,20)
  assert.equal((await reviewStoredArtwork(env,'own-game-art',image,fetcher,{retryAttempt})).status,200)
  assert.equal((await reviewStoredArtwork(env,'own-game-art',image,fetcher)).status,200)
  assert.equal(count,2)
})

test('project-rendered terrain keeps both mountains, the river and exactly three playable bridges in the room snapshot', () => {
  const river = Array.from({length:10}, (_, col) => 90 + col)
  const bridges = [91, 94, 98]
  let project = applyTool(createMap('steppe', 137), 'ridge', [34, 35, 44, 45, 154, 155, 164, 165])
  project = applyTool(project, 'river', river)
  project = applyTool(project, 'bridge', bridges)
  project = applyTool(project, 'tunnel', [34])
  project.cells[154] = {...project.cells[154], overrides:{elevationM:340, layers:{cover:'strong'}}}
  const terrain:ArtworkTerrain = {
    source:'project', schema:1, rows:rows().map(row => row.join('')),
    edits:{154:{label:'Южная вершина',layers:{observation:'extended'}}},
  }
  const accepted = {...project, acceptedArt:{terrain}}
  const room = materializeWorkshopTerrain(accepted)
  assert.ok(isEditorMap(room))
  const map = toMapDefinition(room,'workshop-preview','Две горы')
  assert.deepEqual(toMapDefinition(accepted,'workshop-preview','Две горы'), map)
  assert.deepEqual(map.cells.flatMap((cell, i) => cell.layers.water === 'river' ? [i] : []), river)
  assert.deepEqual(river.filter(i => map.cells[i].layers.passable), bridges)
  assert.equal(room.cells[34].infrastructure,'tunnel')
  assert.equal(room.cells[154].feature,'ridge')
  assert.deepEqual(room.cells[154].overrides,{elevationM:340,label:'Южная вершина',layers:{cover:'strong',observation:'extended'}})
  assert.equal(project.cells[154].overrides?.label,undefined)
})

test('a lake prediction displaced onto a dry square is anchored against pixels, with disjoint dark roofs ignored', async()=>{
  const {registerLakeShore}=await import('../src/ui/workshopLakeShore')
  const annotations=rows()
  annotations[9][5]='OLN';annotations[8][5]='OBN'
  const data=new Uint8ClampedArray(100*200*4)
  for(let y=0;y<200;y++)for(let x=0;x<100;x++){
    const i=Math.floor(y/10)*10+Math.floor(x/10)
    data.set(i===85||i===15?[48,85,96,255]:[133,123,78,255],4*(y*100+x))
  }
  const reviewed=registerLakeShore({schema:1,rows:annotations.map(r=>r.join(''))},data,100,200)
  const code=(i:number)=>reviewed.rows[Math.floor(i/10)].slice(i%10*3,i%10*3+3)
  assert.equal(code(85),'OLN');assert.equal(code(95),'ODN');assert.equal(code(15),'ODN')
})

test('lake review rejects canopy texture without an anchor and retains smooth turbid, green and neutral water',async()=>{
  const {registerLakeShore}=await import('../src/ui/workshopLakeShore')
  const annotations=rows()
  annotations[7][6]='FLT';annotations[7][7]='OLN';annotations[8][6]='OLN';annotations[8][7]='OLN'
  const data=new Uint8ClampedArray(100*200*4)
  for(let y=0;y<200;y++)for(let x=0;x<100;x++){
    const i=Math.floor(y/10)*10+Math.floor(x/10),light=(x+y)%2===0
    const color=i===76?(light?[100,120,53]:[39,54,24]):i===77?[110,88,49]:i===86?[72,100,57]:[85,85,85]
    data.set([...color,255],4*(y*100+x))
  }
  const terrain:ArtworkTerrain={schema:1,rows:annotations.map(r=>r.join('')),edits:{76:{label:'Ручная правка'}}}
  const fixed=registerLakeShore(terrain,data,100,200)
  const code=(i:number)=>fixed.rows[Math.floor(i/10)].slice(i%10*3,i%10*3+3)
  assert.equal(code(76),'FDT');assert.equal(code(77),'OLN');assert.equal(code(86),'OLN');assert.equal(code(87),'OLN')
  assert.deepEqual(fixed.edits,terrain.edits)
  assert.equal(registerLakeShore(fixed,data,100,200),fixed)
})
