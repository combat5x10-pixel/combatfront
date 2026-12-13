import test from 'node:test'
import assert from 'node:assert/strict'
import {applyTool,createMap,setTileOverrides} from '../src/core/maps/mapWorkshop'
import {compareMapBlueprint} from '../src/core/maps/mapBlueprintCheck'
import {reviewStoredArtwork} from '../server/map-art-review.mjs'

function twoMountains(){
  const upper=[33,34,43,44],lower=[153,154,163,164]
  const river=Array.from({length:10},(_,i)=>90+i)
  const bridges=[91,94,98]
  let map=applyTool(createMap('steppe',27),'hill',[...upper,...lower])
  map=applyTool(map,'river',river)
  map=applyTool(map,'bridge',bridges)
  const grid=Array<string>(200).fill('ODN')
  for(const i of [...upper,...lower])grid[i]='HDN'
  for(const i of river)grid[i]='ORN'
  for(const i of bridges)grid[i]='ORX'
  return {map,grid,river,bridges}
}
const observed=(grid:string[])=>({schema:1 as const,rows:Array.from({length:20},(_,y)=>grid.slice(y*10,y*10+10).join(''))})

test('two mountains, a river across the central row and exactly three assigned bridges match the blueprint',()=>{
  const {map,grid}=twoMountains()
  assert.deepEqual(compareMapBlueprint(map,observed(grid)),[])
})

test('turning the river north/south is reported even if the new channel contains three crossings',()=>{
  const {map,grid,river,bridges}=twoMountains()
  for(const i of river)grid[i]='ODN'
  for(let i=5;i<200;i+=10)grid[i]='ORN'
  for(const i of [35,95,155])grid[i]='ORX'
  const result=compareMapBlueprint(map,observed(grid))
  assert.ok(result.some(group=>group.reason==='Русло проходит в другом месте'))
  assert.ok(result.some(group=>group.reason==='Русло вне проектного коридора'))
  // The middle crossing moves one square, the outer two move to a different
  // part of the map. Each missed segment produces a single local remark.
  assert.deepEqual(result.find(group=>group.reason==='Не видна запланированная переправа')?.cells,[bridges[0],bridges[2]])
  assert.deepEqual(result.find(group=>group.reason==='Дополнительная переправа')?.cells,[35,155])
  assert.ok(result.flatMap(group=>group.cells).length<=8)
})

test('a missing single bridge or an extra crossing on the correct river is visible at its exact square',()=>{
  const {map,grid}=twoMountains()
  grid[94]='ORN'
  assert.deepEqual(compareMapBlueprint(map,observed(grid)),[{reason:'Не видна запланированная переправа',cells:[94]}])
  grid[94]='ORX';grid[97]='ORX'
  assert.deepEqual(compareMapBlueprint(map,observed(grid)),[{reason:'Дополнительная переправа',cells:[97]}])
})

test('guided review checks view direction from the image and caches both decisions',async()=>{
  const rows=observed(Array<string>(200).fill('ODN')).rows,reliefRows=Array<string>(20).fill('?'.repeat(10))
  for(const projection of ['orthographic','directional']){
    const stored=new Map<string,any>()
    const env={OPENAI_API_KEY:'test',REPLAYS:{
      async get(path:string){return stored.get(path)},
      async put(path:string,data:string,options:any){
        const obj={etag:crypto.randomUUID(),customMetadata:options.customMetadata,text:async()=>data}
        stored.set(path,obj);return obj
      }
    }}
    const image={size:8,httpMetadata:{contentType:'image/webp'},customMetadata:{layout:'blueprint-v1'},arrayBuffer:async()=>new Uint8Array(8).buffer}
    let calls=0
    const inspect=async(_url:string,options:RequestInit)=>{
      calls++
      const input=JSON.parse(String(options.body))
      assert.deepEqual(input.text.format.schema.required,['rows','routeRows','projection','reliefRows'])
      assert.deepEqual(input.text.format.schema.properties.projection.enum,['orthographic','directional'])
      return Response.json({status:'completed',output_text:JSON.stringify({rows,projection,reliefRows})})
    }
    for(let i=0;i<2;i++){
      const response=await reviewStoredArtwork(env,'stored-art',image,inspect)
      assert.deepEqual(await response.json(),{schema:1,rows,routeRows:Array(20).fill('N'.repeat(10)),projection,reliefRows})
    }
    assert.equal(calls,1)
  }
})

test('height-only peaks and basins are compared by local shape and location, with uncertain and wooded terrain exempt',()=>{
  const upper=44,lower=154,basin=91
  let map=setTileOverrides(createMap('steppe',3),[upper,lower],{elevationM:350})
  map=setTileOverrides(map,[basin],{elevationM:5})
  const codes=Array<string>(200).fill('ODN'),observations=Array<string>(200).fill('P')
  const inspect=()=>compareMapBlueprint(map,{...observed(codes),projection:'orthographic',
    reliefRows:Array.from({length:20},(_,y)=>observations.slice(10*y,10*y+10).join(''))})
  // A crest may fall on one side of the planned summit cell. The lower
  // mountain, displaced by four cells, and the missing depression are distinct.
  observations[upper+1]='H';observations[lower+4]='H'
  assert.deepEqual(inspect(),[{reason:'Не подтверждена впадина по сетке высот',cells:[basin]},
    {reason:'Не подтверждена вершина по сетке высот',cells:[lower]}])
  observations[basin]='L';observations[lower]='?'
  assert.deepEqual(inspect(),[])
  observations[lower]='P';codes[lower]='FDN'
  assert.deepEqual(inspect(),[])
})
test('mountain-base relief is checked even without feature stamps or manual edits',()=>{
  const map=createMap('mountains',19)
  const check=compareMapBlueprint(map,{...observed(Array<string>(200).fill('HDN')),projection:'orthographic',
    reliefRows:Array<string>(20).fill('P'.repeat(10))})
  assert.ok(check.some(issue=>issue.reason.includes('вершина') && issue.cells.length>0))
})

test('open ground covering a visible grassy hill is compatible with the authored hill',()=>{
  const map=applyTool(createMap('steppe',2),'hill',[44])
  const reliefRows=Array<string>(20).fill('P'.repeat(10))
  reliefRows[4]='PPPPHPPPPP'
  assert.deepEqual(compareMapBlueprint(map,{...observed(Array<string>(200).fill('ODN')),projection:'orthographic',reliefRows}),[])
})

test('natural bends, relocated roofs and small shifts of individual bridges keep the intended geography',()=>{
  const {map,grid,river}=twoMountains()
  const village=applyTool(map,'village',[44,45,54,55])
  river.forEach(i=>grid[i]='ODN')
  for(const i of [90,91,102,103,104,95,86,87,98,99])grid[i]='ORN'
  for(const i of [102,104,87])grid[i]='ORX'
  for(const i of [46,56])grid[i]='VDN'
  assert.deepEqual(compareMapBlueprint(village,{...observed(grid),crossingCenters:[102,104,87]}),[])
})

test('one continuous river through its corridor cannot be replaced by two disconnected half-rivers',()=>{
  const {map,grid}=twoMountains()
  grid[96]='ODN'
  assert.ok(compareMapBlueprint(map,observed(grid)).some(issue=>issue.reason==='Русло прерывается'))
})

test('road curves can follow the terrain and reach a shifted bridge approach, a disconnected route is noted',()=>{
  const road=applyTool(createMap('steppe',4),'road',Array.from({length:10},(_,i)=>50+i))
  const grid=Array<string>(200).fill('ODN')
  for(const i of [50,51,62,63,64,55,46,47,58,59])grid[i]='ODT'
  assert.deepEqual(compareMapBlueprint(road,observed(grid)),[])
  grid[64]='ODN'
  assert.ok(compareMapBlueprint(road,observed(grid)).some(issue=>issue.reason==='Участки дороги не связаны'))
})

test('crossing count uses visible deck centres independently of the number of X cells used by the battle grid',()=>{
  const {map,grid}=twoMountains()
  grid[101]='ORX'
  const photo={...observed(grid),crossingCenters:[91,94,98]}
  assert.deepEqual(compareMapBlueprint(map,photo),[])
  assert.deepEqual(compareMapBlueprint(map,{...photo,crossingCenters:[91,98]}),[{reason:'Не видна запланированная переправа',cells:[94]}])
})

test('a new photo keeps crossing centres in its independent stored review; opening it again does not bill another review',async()=>{
  const fields={rows:observed(Array<string>(200).fill('ODN')).rows,reliefRows:Array<string>(20).fill('?'.repeat(10)),
    projection:'orthographic',crossingCenters:[81,84,88]}
  const stored=new Map<string,any>()
  const env={OPENAI_API_KEY:'test',REPLAYS:{
    async get(path:string){return stored.get(path)},
    async put(path:string,data:string,options:any){
      const obj={etag:crypto.randomUUID(),customMetadata:options.customMetadata,text:async()=>data}
      stored.set(path,obj);return obj
    },
  }}
  const photo={size:8,httpMetadata:{contentType:'image/webp'},customMetadata:{layout:'photo-layout-v3'},
    arrayBuffer:async()=>new Uint8Array(8).buffer}
  let calls=0
  const inspect=async(_url:string,options:RequestInit)=>{
    calls++
    assert.deepEqual(JSON.parse(String(options.body)).text.format.schema.required,['rows','routeRows','projection','reliefRows','crossingCenters'])
    return Response.json({status:'completed',output_text:JSON.stringify(fields)})
  }
  for(let i=0;i<2;i++){
    const response=await reviewStoredArtwork(env,'photo',photo,inspect)
    assert.deepEqual(await response.json(),{schema:1,...fields,routeRows:Array(20).fill('N'.repeat(10))})
  }
  assert.equal(calls,1)
})

test('a single channel or road midway between parallel corridors cannot satisfy both placements',()=>{
  const indexes=(start:number)=>Array.from({length:10},(_,i)=>start+i)
  for(const tool of ['river','road']){
    const map=applyTool(createMap('steppe',11),tool,[...indexes(50),...indexes(70)])
    const grid=Array<string>(200).fill('ODN')
    for(const i of indexes(60))grid[i]=tool==='road'?'ODT':'ORN'
    assert.ok(compareMapBlueprint(map,observed(grid)).some(issue=>issue.reason.includes('отдельн')))
  }
})
