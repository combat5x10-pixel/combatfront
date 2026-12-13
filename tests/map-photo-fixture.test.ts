import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import {tileInfo} from '../src/core/maps/mapWorkshop'
import {mapArtGuidePoint} from '../src/ui/mapArtStructure'
import {photoRegressionMap,createMapArtStructure,mapArtStructurePixels,mapArtRouteWidth,describeMapLandscape} from '../qa/map-photo-fixture'

const lakes=[101,102,103,104,106,107,108]
const cliffs=[111,112,113,114,116,117,118,121,122,123,124,126,127,128]
const pass=Array.from({length:10},(_,r)=>(r+5)*10+5)

test('photographic regression fixture really has two blocked lakes, two cliffs and three dry passages',()=>{
  const map=photoRegressionMap(),tiles=map.cells.map((_,i)=>tileInfo(map,i))
  for(const i of lakes){
    assert.equal(map.cells[i].feature,'lake')
    assert.equal(tiles[i].cell.layers.water,'pond')
    assert.equal(tiles[i].blocked,true)
    assert.equal(tiles[i].elevationM,60)
  }
  for(const i of cliffs){
    assert.equal(map.cells[i].feature,'cliff')
    assert.equal(tiles[i].blocked,true)
    assert.equal(tiles[i].cell.layers.water,'none')
  }
  for(const i of pass){
    assert.equal(tiles[i].infrastructure,'footpath')
    assert.equal(tiles[i].blocked,false)
    assert.equal(tiles[i].cell.layers.water,'none')
  }
  for(let row=0;row<20;row++)for(const col of[0,9]){
    const tile=tiles[row*10+col]
    assert.equal(tile.infrastructure,'road')
    assert.equal(tile.blocked,false)
  }
  assert.equal(map.cells[42].feature,'crop','the field tool must be a real catalog feature')
  const plan=JSON.parse(describeMapLandscape(map))
  assert.equal(plan.landscapeIntent,'natural-terrain-v1')
  assert.deepEqual(plan.places.find((p:{kind:string})=>p.kind==='lake').areas,['B11–E11','G11–I11'])
  assert.deepEqual(plan.places.find((p:{kind:string})=>p.kind==='cliff').areas,['B12–E12, B13–E13','G12–I12, G13–I13'])
  assert.deepEqual(plan.passabilityRows.slice(10,13),['PXXXXPXXXP','PXXXXPXXXP','PXXXXPXXXP'])
  assert.ok(plan.elevationSamplesMetres[17][4]-plan.elevationSamplesMetres[5][4]>200)
})

test('fixture raster and text describe the same water, land, settlements and route roles',()=>{
  const map=photoRegressionMap(),structure=createMapArtStructure(map)
  const image=mapArtStructurePixels(structure,200,400)
  const sample=(index:number)=>{
    const point=mapArtGuidePoint({x:index%10+.5,y:Math.floor(index/10)+.5},structure.seed)
    const x=Math.floor(point.x*20),y=Math.floor(point.y*20),at=(y*200+x)*4
    return[...image.slice(at,at+3)]
  }
  for(const i of lakes){const[r,,b]=sample(i);assert.ok(b>r,'authored water is blue in the geometry plate')}
  for(const i of pass){const[r,,b]=sample(i);assert.ok(r>b,'the pass is dry land, not a lake or connecting water channel')}
  assert.equal(structure.footprints.filter(p=>p.kind==='settlement').length,4)
  assert.equal(structure.footprints.reduce((n,p)=>n+p.cells.length,0),12)
  assert.ok(structure.routes.some(r=>r.kind==='footpath'&&r.sourcePoints.some(p=>p.x===5.5&&p.y>10&&p.y<13)))
  const description=JSON.parse(describeMapLandscape(map))
  assert.equal(description.places.find((p:{kind:string})=>p.kind==='village').areas.length,4)
  assert.equal(description.crossings.length,0,'there is no invented bridge over either lake')
})

test('cliffs, southern settlements and the high plateau cannot share an ambiguous guide color',()=>{
  const structure=createMapArtStructure(photoRegressionMap()),image=mapArtStructurePixels(structure,200,400)
  const sample=(index:number)=>{
    const point=mapArtGuidePoint({x:index%10+.5,y:Math.floor(index/10)+.5},structure.seed)
    const x=Math.floor(point.x*20),y=Math.floor(point.y*20),at=(y*200+x)*4
    return[...image.slice(at,at+3)]
  }
  assert.deepEqual(structure.barrierCells,cliffs)
  for(const i of cliffs){
    const[r,g,b]=sample(i)
    assert.ok(b>r+10&&r>g+15,'purple explicitly identifies the actual southern cliff barrier')
  }
  for(const i of[161,171,168,178]){
    const[r,g,b]=sample(i)
    assert.ok(r>g+50&&r>b+70,'small southern settlements have the same clear semantic class as northern villages')
  }
  const low=sample(45),plateau=sample(174)
  assert.ok(plateau[0]>low[0]+30&&plateau[1]>low[1]+30,'high plateau is a broad clear elevation signal')
})

test('spatial anchors locate each lake north of its cliff and require both southern villages on the high plateau',()=>{
  const {spatialAnchors:anchors}=JSON.parse(describeMapLandscape(photoRegressionMap()))
  assert.match(anchors.interpretation,/approximate placement and scale hints/)
  assert.match(anchors.interpretation,/beyond the schematic bounds/)
  assert.match(anchors.interpretation,/reposition junctions/)
  const lake=anchors.regions.find((a:{id:string})=>a.id==='lake-1')
  const cliff=anchors.regions.find((a:{id:string})=>a.id==='cliff-barrier-1')
  const plateau=anchors.regions.find((a:{kind:string})=>a.kind==='plateau')
  assert.deepEqual(lake.bounds,[.1,.5,.5,.55])
  assert.deepEqual(cliff.bounds,[.1,.55,.5,.65])
  assert.deepEqual(plateau.bounds,[0,.65,1,1])
  assert.deepEqual(plateau.elevationMetres,[300,312])
  assert.ok(anchors.northToSouth.some((r:{north:string;south:string})=>r.north===lake.id&&r.south===cliff.id))
  assert.ok(anchors.westToEast.some((r:{west:string;east:string})=>r.west==='lake-1'&&r.east==='lake-2'))
  assert.ok(anchors.westToEast.some((r:{west:string;east:string})=>r.west==='cliff-barrier-1'&&r.east==='cliff-barrier-2'))
  assert.ok(anchors.northToSouth.some((r:{north:string;south:string})=>r.north===cliff.id&&r.south===plateau.id))
  assert.ok(anchors.elevationOrder.some((r:{lower:string;higher:string})=>r.lower===lake.id&&r.higher===plateau.id))
  const southern=anchors.regions.filter((a:{kind:string;bounds:number[]})=>a.kind==='settlement'&&a.bounds[1]>.7)
  assert.equal(southern.length,2)
  assert.deepEqual(southern.map((a:{bounds:number[]})=>a.bounds),[[.1,.8,.2,.9],[.8,.8,.9,.9]])
  assert.ok(southern.every((a:{mustBeVisible:boolean})=>a.mustBeVisible))
})

test('route anchors retain the authored transverse roads while the middle path remains single-file',()=>{
  const {spatialAnchors:{routes}}=JSON.parse(describeMapLandscape(photoRegressionMap())) as {spatialAnchors:{routes:{id:string;kind:string;points:number[][];widthMetres:number[];surface:string}[]}}
  const roads=routes.filter(r=>r.kind==='road'),paths=routes.filter(r=>r.kind==='footpath')
  assert.ok(roads.length&&paths.length)
  assert.equal(new Set(routes.map(r=>r.id)).size,routes.length)
  for(const route of roads)assert.deepEqual(route.widthMetres,[5,8])
  for(const route of paths){
    assert.deepEqual(route.widthMetres,[1,2])
    assert.ok(route.surface.includes('single-file')&&route.surface.includes('no paired wheel ruts'))
  }
  assert.ok(mapArtRouteWidth('footpath')*50<=.5,'the geometry guide must not invite a wide central vehicle stripe')
  for(const y of[.275,.475]){
    const transverse=roads.filter(r=>r.points.every(p=>p[1]===y))
    assert.equal(transverse.length,2,'both halves of each authored cross-road are explicit; the map is not edge-roads only')
    assert.ok(transverse.some(r=>Math.min(...r.points.map(p=>p[0]))===.05))
    assert.ok(transverse.some(r=>Math.max(...r.points.map(p=>p[0]))===.95))
    const endpointCount=paths.filter(r=>[r.points[0],r.points.at(-1)!].some(p=>p[0]===.55&&p[1]===y)).length
    assert.ok(endpointCount>=1,'the walking branch connects at the vehicle road junction')
    assert.ok(transverse.every(r=>r.points.some(p=>p[0]===.55&&p[1]===y)),'both vehicle-road halves reach the junction without a footpath-width break')
  }
  assert.ok(paths.every(r=>r.points.every(p=>p[0]===.55)),'overwriting the single junction slot must not turn horizontal vehicle-road segments into footpaths')
  assert.ok(paths.some(r=>r.points.some(p=>p[0]===.55&&p[1]>.55&&p[1]<.65)))
  assert.ok(!roads.some(r=>r.points.some(p=>p[0]===.55&&p[1]>.55&&p[1]<.65)),'the cliff gap contains a footpath, not a car road')
})

test('stored paid-test fixture and description exactly match the current deterministic recipe',async()=>{
  const stored=JSON.parse(await readFile('qa/map-edit/photo-fixture-v5.json','utf8'))
  const map=photoRegressionMap()
  assert.equal(stored.layout,'landscape-photo-v5')
  assert.deepEqual(stored.map,map)
  assert.equal(stored.description,describeMapLandscape(map))
})
