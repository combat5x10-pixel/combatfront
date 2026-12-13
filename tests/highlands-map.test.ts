import assert from 'node:assert/strict'
import {test} from 'node:test'
import {getMapDefinition,isMapId,validateMapDefinition} from '../src/core/maps/catalog'
import {getCellBriefing} from '../src/core/maps/cellBriefing'
import {getCellMovementMultiplier,getTraversalInfo,getDirectDamageTakenMultiplier,getArtilleryDamageTakenMultiplier} from '../src/core/maps/terrain'
import {findPath} from '../src/core/maps/pathfinding'
import {createMatchConfig,isSupportedMatchConfig} from '../src/core/match'
import {mechanic1} from '../src/core/mechanics/mechanic1'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import type {MapId} from '../src/core/maps/types'

function routeCost(mapId:MapId,from={col:5,row:16},to={col:5,row:3}) {
  const path=findPath(mapId,from,to)
  assert.ok(path,`${mapId}: both bases must be connected`)
  return path.slice(1).reduce((n,cell,i)=>n+Math.hypot(cell.col-path[i].col,cell.row-path[i].row)/getTraversalInfo(mapId,path[i],cell).speedMultiplier,0)
}

test('new map is valid, mirrored, compatible with matches and every traversable square remains reachable',()=>{
  const map=getMapDefinition('highlands-v1');validateMapDefinition(map)
  assert.ok(isMapId(map.id));assert.ok(isSupportedMatchConfig(createMatchConfig(map.id,'blue',123)))
  assert.equal(map.cells.filter(c=>!c.layers.passable).length,12)
  for(let row=0;row<20;row++) for(let col=0;col<10;col++) {
    assert.deepEqual(map.cells[row*10+col],map.cells[(19-row)*10+col])
    if(map.cells[row*10+col].layers.passable) assert.ok(findPath(map.id,{col:5,row:17},{col,row}),`${col},${row} isolated`)
  }
  assert.ok(Math.abs(routeCost(map.id)-routeCost(map.id,{col:5,row:3},{col:5,row:16}))<1e-9)
})

test('study characteristics are exactly the coefficients used by the simulation, including composite cells',()=>{
  for(const mapId of ['flat-v1','valley-v1','highlands-v1'] as const) for(let row=0;row<20;row++) for(let col=0;col<10;col++) {
    const detail=getCellBriefing(mapId,col,row)
    assert.equal(detail.movementPercent,Math.round(getCellMovementMultiplier(mapId,col,row)*100))
    assert.equal(detail.directProtection,Math.round((1-getDirectDamageTakenMultiplier(mapId,col,row))*100))
    assert.equal(detail.artilleryProtection,Math.round((1-getArtilleryDamageTakenMultiplier(mapId,col,row))*100))
  }
  assert.match(getCellBriefing('highlands-v1',3,7).title,/руины.*лес.*мягкий грунт/)
  assert.match(getCellBriefing('highlands-v1',1,5).rows[0].value,/Непроходим/)
  assert.match(getCellBriefing('highlands-v1',4,10).approaches,/север: мост/)
  assert.match(getCellBriefing('highlands-v1',2,5).approaches,/запад: закрыт/)
})

test('ridge and ravine cannot be skipped diagonally; both intended passes and bridges remain usable',()=>{
  for(const row of [5,13]) {
    assert.equal(getTraversalInfo('highlands-v1',{col:4,row},{col:4,row:row+1}).passable,false)
    assert.equal(getTraversalInfo('highlands-v1',{col:4,row},{col:5,row:row+1}).passable,false)
    for(const col of [2,7]) assert.equal(getTraversalInfo('highlands-v1',{col,row},{col,row:row+1}).passable,true)
  }
  for(const col of [4,5]) assert.equal(getTraversalInfo('highlands-v1',{col,row:9},{col,row:10}).crossing,'bridge')
  assert.equal(getTraversalInfo('highlands-v1',{col:0,row:9},{col:1,row:10}).passable,false)
})

test('sector-crossing cost measures the requested increase in terrain difficulty',()=>{
  const flat=routeCost('flat-v1'),valley=routeCost('valley-v1'),highlands=routeCost('highlands-v1')
  console.log(JSON.stringify({crossingCost:{flat,valley,highlands},relativeToValley:highlands/valley}))
  assert.ok(highlands/flat>=2 && highlands/flat<=2.5)
})

for(const version of ['historical-v1','current-v2'] as const)test(`maximum AI completes the mountain battle against an idle defender (${version})`,()=>{
  const current=createMatchConfig('highlands-v1','blue',731)
  const match=version==='historical-v1'?{...current,terrainRules:1 as const,logisticsRules:undefined}:current
  const state=mechanic1.init('blue',{match}),bot=createBotCtx('exam')
  // V2 keeps physically open rear routes supplying a base under fire. Seed 731
  // progresses to victory at 1001.4s; the former 600s assumed total fire blockade.
  // Retain that old budget for V1, and a bounded 20min siege test for V2.
  const budgetSeconds=version==='historical-v1'?600:1200
  for(let tick=0;tick<budgetSeconds/.05&&state.phase==='playing';tick++) {mechanic1.update(state,.05);updateBot(state,bot)}
  console.log(JSON.stringify({highlandsBattle:{version,budgetSeconds,seconds:state.time,phase:state.phase,winner:state.winner}}))
  assert.equal(state.phase,'ended');assert.equal(state.winner,'red')
})
