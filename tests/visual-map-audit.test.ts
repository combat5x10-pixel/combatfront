import assert from 'node:assert/strict'
import {test} from 'node:test'
import {MAP_CATALOG,getMapDefinition,validateMapDefinition} from '../src/core/maps/catalog'
import {getMapCell,getTraversalInfo,getCellMovementMultiplier} from '../src/core/maps/terrain'
import {getCellBriefing} from '../src/core/maps/cellBriefing'
import {createMatchConfig,isSupportedMatchConfig} from '../src/core/match'
import {mechanic1} from '../src/core/mechanics/mechanic1'
import {isArtilleryMoveCell,moveArtillery} from '../src/core/mechanics/mechanic1/update'
import {findPath} from '../src/core/maps/pathfinding'

test('all 1000 cells have correctly aligned individual visual inventories and consistent properties',()=>{
  assert.equal(MAP_CATALOG.length,5)
  for(const map of MAP_CATALOG) {
    validateMapDefinition(map)
    assert.equal(map.cells.length,200)
    map.cells.forEach((cell,i)=>{
      assert.ok(cell.visual,`${map.id}:${i}`)
      assert.equal(cell.visual.col,i%10);assert.equal(cell.visual.row,Math.floor(i/10))
      assert.equal(getCellBriefing(map.id,i%10,Math.floor(i/10)).title,cell.visual.label)
      const has=(feature:string)=>cell.visual!.features.includes(feature)
      if(cell.layers.structures!=='none') assert.ok(has('buildings')||has('ruins'),`${map.id}:${i}: invented structures`)
      if(cell.layers.structures==='ruins') assert.ok(has('ruins'))
      if(cell.layers.vegetation==='forest') assert.ok(has('forest'),`${map.id}:${i}: trees promoted to full forest`)
      if(!cell.layers.passable) assert.ok(has('water'),`${map.id}:${i}: blocked dry cell`)
      assert.ok(Number.isFinite(getCellMovementMultiplier(map.id,i%10,Math.floor(i/10))))
    })
  }
})

test('mining tips stay tips with no imaginary buildings; lower slopes do not overtop them',()=>{
  const main=getMapCell('mining-v1',5,7),other=getMapCell('mining-v1',6,6)
  for(const tip of [main,other]) {
    assert.match(tip.label!,/террикон/i)
    assert.equal(tip.visual!.relief,'spoil-tip')
    assert.equal(tip.layers.structures,'none')
    assert.equal(tip.composition!.buildings,0)
    assert.equal(tip.layers.communications,'advantaged')
  }
  assert.ok(getMapCell('mining-v1',7,9).elevationM<getMapCell('mining-v1',7,8).elevationM)
  assert.ok(getMapCell('mining-v1',4,9).elevationM<getMapCell('mining-v1',5,9).elevationM)
  assert.equal(getMapCell('mining-v1',7,5).visual!.relief,'gully')
  assert.ok(getMapCell('mining-v1',7,5).elevationM<getMapCell('mining-v1',7,6).elevationM)
})

test('ponds, clearings, houses and the shifted eastern ford follow the artwork',()=>{
  for(const [col,row] of [[2,2],[8,8],[7,15],[7,16]]) assert.equal(getMapCell('ravines-v1',col,row).layers.water,'pond')
  for(const row of [8,17]) assert.notEqual(getMapCell('floodplain-v1',5,row).layers.vegetation,'forest')
  assert.equal(getMapCell('floodplain-v1',1,19).layers.passable,true)
  assert.equal(getMapCell('mining-v1',6,0).layers.structures,'buildings')
  assert.equal(getMapCell('valley-v1',4,4).layers.structures,'ruins')
  assert.equal(getMapCell('valley-v1',5,8).layers.structures,'none')
  for(const col of [1,8]) assert.equal(getTraversalInfo('valley-v1',{col,row:8},{col,row:9}).crossing,'ford')
  assert.equal(getTraversalInfo('valley-v1',{col:9,row:8},{col:9,row:9}).passable,false)
})

test('every base remains on dry land with an attack route, and both artillery flanks remain reachable',()=>{
  for(const map of MAP_CATALOG) for(const side of ['blue','red'] as const) {
    const game=mechanic1.init(side,{match:createMatchConfig(map.id,side,731)})
    for(const base of [...game.blueBases,...game.redBases])assert.ok(getMapCell(map.id,base.x,base.y).layers.passable,`${map.id}: flooded base`)
    const own=(side==='blue'?game.blueBases:game.redBases)[0],target=(side==='blue'?game.redBases:game.blueBases)[0]
    assert.ok(findPath(map.id,{col:own.x,row:own.y},{col:target.x,row:target.y}),`${map.id}: isolated armies`)
    for(const col of map.artilleryFlankCols??[0,9]) {
      const row=side==='blue'?16:3
      assert.ok(isArtilleryMoveCell(side,col,row,map.id),`${map.id}/${side}: invalid flank`)
      assert.ok(moveArtillery(game,side,col,row),`${map.id}/${side}: water blocks flank ${col}`)
      const art=side==='blue'?game.blueArt:game.redArt
      art.moving=false;art.targetX=null;art.targetY=null
    }
  }
})

test('new matches reject the old map rules instead of silently mixing terrain revisions online',()=>{
  for(const map of MAP_CATALOG) {
    const current=createMatchConfig(map.id,'blue',731)
    assert.ok(isSupportedMatchConfig(current))
    assert.equal(isSupportedMatchConfig({...current,mapRevision:map.id==='flat-v1'||map.id==='valley-v1'?2:4}),false)
  }
})
