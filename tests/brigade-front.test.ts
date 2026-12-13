import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frontToSector, sectorToFront, rearPoint, frontGeometry, frontRowIndex } from '../src/game/brigade/front'
import { brigadeMapId } from '../src/game/brigade/terrain'
import { getMapDefinition } from '../src/core/maps/catalog'
import { createBrigade, borderEntry, sectorTroopChoices, brigadeReserveChoices, basesOf } from '../src/game/brigade/model'
import { findPath } from '../src/core/maps/pathfinding'

test('overview coordinates round-trip every tactical cell for either side and all front sizes',()=>{
 for(const n of [3,5,7,9])for(const side of ['blue','red'] as const)for(let i=0;i<n;i++)for(let row=0;row<20;row++)for(let col=0;col<10;col++){
  const p=sectorToFront(i,n,side,{x:col,y:row},390,844)
  assert.deepEqual(frontToSector(i,n,side,p,390,844),{col,row})
 }
})

test('each mining district has meaningful terrain and accessible bases and transfer gates',()=>{
 const state=createBrigade({count:9,seed:42,difficulty:'basic',officers:'ai'})
 for(const [i,sector] of state.sectors.entries()){
  const g=sector.game,map=getMapDefinition(g.match.mapId),elevations=map.cells.map(c=>c.elevationM)
  assert.ok(Math.max(...elevations)-Math.min(...elevations)>=20,`relief in RO ${i+1}`)
  assert.ok(map.cells.some(c=>c.layers.structures!=='none'),`buildings in RO ${i+1}`)
  assert.ok(map.cells.some(c=>c.layers.vegetation!=='none'),`vegetation in RO ${i+1}`)
  if(i!==4){
   assert.ok(map.cells.some(c=>c.effects!.movement>1),`usable roads in RO ${i+1}`)
   assert.ok(map.cells.some(c=>c.layers.passable&&c.effects!.movement<.85),`slow terrain in RO ${i+1}`)
   assert.ok(map.cells.some(c=>c.effects!.directDamage<.85),`defensive cover in RO ${i+1}`)
  }
  for(const side of ['blue','red'] as const)for(const base of side==='blue'?g.blueBases:g.redBases){
   assert.ok(map.cells[base.y*10+base.x].layers.passable,`base ${base.id} RO ${i+1}`)
   for(const col of [0,9]){const entry=borderEntry(g,side,col);assert.ok(entry,`gate RO ${i+1}`);assert.ok(findPath(g.match.mapId,{col:base.x,row:base.y},entry!),`base-to-gate route RO ${i+1}`)}
  }
 }
})
test('all districts are adjacent crops of one world and the ordinary mine remains independent',()=>{
 const urls=new Set<string>()
 for(let i=0;i<9;i++){const map=getMapDefinition(brigadeMapId(i,9));assert.deepEqual(map.backgroundCrop,{x:.54,y:i/9,width:1-.54,height:1/9});assert.equal(map.cells.length,200);urls.add(map.backgroundUrl)}
 assert.equal(urls.size,1);assert.ok(!urls.has(getMapDefinition('mining-v1').backgroundUrl));assert.ok(getMapDefinition('mining-v1').cells.some(c=>!c.layers.passable))
})

test('all nine starting force combinations apply to every district and the reserve of both sides',()=>{
 for(const startingSectorTroops of sectorTroopChoices)for(const startingReserve of brigadeReserveChoices){
  const state=createBrigade({count:9,seed:42,difficulty:'basic',officers:'ai',startingSectorTroops,startingReserve})
  for(const side of ['red','blue'] as const){
   assert.deepEqual(state.reserve[side],[0,0,0,0,startingReserve,0,0,0,0])
   for(const district of state.sectors)assert.deepEqual(basesOf(district.game,side).map(b=>b.troops),Array(4).fill(startingSectorTroops/4))
  }
 }
})
test('blue sees its west rear on the left and red sees its east rear on the right, with matching district rows',()=>{
 for(const count of [3,5,7,9])for(const side of ['red','blue'] as const){
  const front=frontGeometry(count,390,780,side)
  for(let i=0;i<count;i++){
   const rear=rearPoint(i,count,390,780,side,2)
   assert.ok(side==='blue'?rear.x<front.left:rear.x>front.right)
   const p=sectorToFront(i,count,side,{x:4,y:9},390,780)
   assert.equal(Math.floor((p.y-front.top)*count/front.height),frontRowIndex(i,count,side))
  }
 }
})
