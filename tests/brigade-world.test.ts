import test from 'node:test'
import assert from 'node:assert/strict'
import * as w from '../src/game/brigade/world'
import maps from '../src/game/brigade/terrain-world.json'
import spawns from '../src/game/brigade/world-spawns.json'
import audit from '../src/game/brigade/world-terrain-audit.json'

test('every rear and district access reaches every other access using existing roads',()=>{
 for(let i=0;i<9;i++)for(let j=0;j<9;j++)for(const side of ['blue','red']){
  const route=w.routeAlongRoads({kind:'rear',index:i},{kind:'district',index:j,side})
  assert.ok(route.length>1);assert.ok(w.routeLength(route)>0)
  for(const p of route)assert.ok(w.projectOntoRoad(p).distance<1e-7)
  for(let k=0;k<=40;k++)assert.ok(w.projectOntoRoad(w.pointAlongRoute(route,k/40)).distance<1e-7)
 }
})
test('cropped front sizes retain the same geography and tactical cell mapping',()=>{
 for(const count of [3,5,7,9])for(let i=0;i<count;i++){
  const canonical=w.canonicalIndex(i,count)
  assert.deepEqual(w.rearAnchor(i,count),w.rearAnchor(canonical,9));assert.deepEqual(w.districtAccess(i,'blue',count),w.districtAccess(canonical,'blue',9))
  for(let col=0;col<10;col++)for(let row=0;row<20;row++)assert.deepEqual(w.worldToTactical(i,w.tacticalToWorld(i,col,row,count),count),{col,row})
 }
})
test('each common boundary has a paired road gate on exactly the same world point',()=>{
 for(const count of [3,5,7,9])for(let boundary=1;boundary<count;boundary++){
  const gates=w.pairedGates(boundary,count);assert.ok(gates.length)
  for(const gate of gates){assert.equal(gate.from.row,gate.to.row);assert.equal(gate.from.col,9);assert.equal(gate.to.col,0);assert.equal(gate.point.y,w.canonicalIndex(boundary,count)/9);assert.ok(w.projectOntoRoad(gate.point).distance<1e-7)}
 }
})
test('all road gates, bases and artillery share a navigable dry component per district',()=>{
 for(let i=0;i<9;i++){
  const map=maps[i],barriers=new Set(map.edges.filter(e=>!e.crossing).map(e=>[e.a.col+e.a.row*10,e.b.col+e.b.row*10].sort((a,b)=>a-b).join(':')))
  const start=spawns[i].blue.bases[0],reached=new Set([start.col+start.row*10]),queue=[...reached]
  while(queue.length){const from=queue.pop(),col=from%10,row=Math.floor(from/10);for(const [dc,dr] of [[1,0],[-1,0],[0,1],[0,-1]]){const x=col+dc,y=row+dr,to=x+y*10;if(x<0||x>9||y<0||y>19||!map.cells[to].layers.passable||barriers.has([from,to].sort((a,b)=>a-b).join(':'))||reached.has(to))continue;reached.add(to);queue.push(to)}}
  for(const side of ['blue','red'])for(const p of [...spawns[i][side].bases,spawns[i][side].artillery]){assert.ok(reached.has(p.col+p.row*10));assert.ok(map.cells[p.col+p.row*10].composition.wet<.1)}
  for(const gate of audit[i].gateAccess){const col=gate.direction==='north'?0:9;assert.ok(reached.has(col+gate.row*10),`RO ${i+1} gate ${gate.direction}/${gate.row}`)}
 }
})
test('terrain retains actual water obstacles, crossings, elevation and different cell effects',()=>{
 assert.equal(maps.length,9)
 for(const map of maps){assert.equal(map.cells.length,200);assert.ok(Math.abs(map.backgroundCrop.width-.46)<1e-9);assert.ok(new Set(map.cells.map(c=>c.elevationM)).size>15);assert.ok(map.cells.some(c=>c.effects.movement<.8));assert.ok(map.cells.some(c=>c.effects.movement>1));assert.ok(map.cells.some(c=>c.layers.vegetation==='forest'))}
 assert.ok(maps[5].cells.filter(c=>!c.layers.passable).length>=20);assert.ok(maps[5].edges.some(e=>e.crossing==='bridge'));assert.ok(maps[4].edges.some(e=>e.crossing==='bridge'))
})
