import assert from 'node:assert/strict'
import {test} from 'node:test'
import {MAP_CATALOG,getMapDefinition,validateMapDefinition} from '../src/core/maps/catalog'
import {getCellBriefing} from '../src/core/maps/cellBriefing'
import {getTraversalInfo,getCellMovementMultiplier,getDirectDamageTakenMultiplier,getArtilleryDamageTakenMultiplier} from '../src/core/maps/terrain'
import {findPath} from '../src/core/maps/pathfinding'
import {createMatchConfig,isSupportedMatchConfig} from '../src/core/match'
import {parseOnlineMatchConfig} from '../src/firebase/roomValidation'
import {mechanic1} from '../src/core/mechanics/mechanic1'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {isArtilleryMoveCell,moveArtillery} from '../src/core/mechanics/mechanic1/update'
const maps=['ravines-v1','mining-v1','floodplain-v1'] as const

test('five selectable maps retain the first two and archive old terrain without invalidating recordings',()=>{
 assert.deepEqual(MAP_CATALOG.map(m=>m.id),['flat-v1','valley-v1',...maps])
 assert.equal(getMapDefinition('highlands-v1').retired,true)
 assert.ok(isSupportedMatchConfig(createMatchConfig('highlands-v1','blue',731)))
 for(const id of maps) {
  const map=getMapDefinition(id);validateMapDefinition(map)
  const config=createMatchConfig(id,'blue',731)
  assert.deepEqual(parseOnlineMatchConfig(config),config)
  assert.equal(parseOnlineMatchConfig({...config,mapRevision:3}),null)
 }
})

test('every new map retains three disjoint broad routes, including both flanks',()=>{
 for(const id of maps) {
  for(const col of [2,5,8]) {
   const blocked=new Set<string>()
   for(let y=0;y<20;y++) for(let x=0;x<10;x++) if(x<col-1||x>col+1) blocked.add(`${x},${y}`)
   const path=findPath(id,{col,row:16},{col,row:3},blocked)
   assert.ok(path,`${id}: corridor ${col} closed`)
   for(let i=1;i<path.length;i++) assert.ok(getTraversalInfo(id,path[i-1],path[i]).passable)
  }
  for(const col of [4,5,6]) for(const row of [2,17]) assert.ok(getMapDefinition(id).cells[row*10+col].layers.passable)
 }
})

test('mixed cells and inspector use the same area-weighted runtime properties',()=>{
 for(const id of maps) {
  const map=getMapDefinition(id)
  assert.ok(map.cells.some(c=>c.composition!.forest>0&&c.composition!.forest<.2))
  map.cells.forEach((c,i)=>{
   const col=i%10,row=Math.floor(i/10),detail=getCellBriefing(id,col,row)
   assert.equal(detail.movementPercent,Math.round(getCellMovementMultiplier(id,col,row)*100))
   assert.equal(detail.directProtection,Math.round((1-getDirectDamageTakenMultiplier(id,col,row))*100))
   assert.equal(detail.artilleryProtection,Math.round((1-getArtilleryDamageTakenMultiplier(id,col,row))*100))
   if(c.composition!.forest<.1) assert.notEqual(c.layers.vegetation,'forest')
  })
 }
})

test('river crossings are blocked without closing the dry artillery flank; contact still pins the gun',()=>{
 const map=getMapDefinition('floodplain-v1')
 assert.ok(map.edges.length>0)
 for(const e of map.edges) assert.equal(getTraversalInfo(map.id,e.a,e.b).passable,false)
 assert.equal(isArtilleryMoveCell('blue',0,17,map.id),false)
 assert.equal(isArtilleryMoveCell('blue',2,17,map.id),false)
 assert.equal(isArtilleryMoveCell('blue',4,17,map.id),true)
 const state=mechanic1.init('blue',{match:createMatchConfig(map.id,'blue',731)})
 assert.ok(moveArtillery(state,'blue',4,17))
 state.blueArt.moving=false
 state.redBases[0].x=state.blueArt.x+1;state.redBases[0].y=state.blueArt.y
 assert.equal(moveArtillery(state,'blue',9,19),false)
 assert.equal(state.blueArt.suppressed,true)
})

for(const id of maps) test(`${id}: maximum AI reaches and finishes the battle`,()=>{
 const state=mechanic1.init('blue',{match:createMatchConfig(id,'blue',731)})
 const bot=createBotCtx('exam')
 for(let tick=0;tick<12000&&state.phase==='playing';tick++){mechanic1.update(state,.05);updateBot(state,bot)}
 console.log(JSON.stringify({map:id,seconds:state.time,phase:state.phase,winner:state.winner}))
 assert.equal(state.phase,'ended')
})
