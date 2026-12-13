import test from 'node:test'
import assert from 'node:assert/strict'
import {redPhotoGains} from '../src/core/maps/workshopPhotoLight'
import {createMap,tileInfo} from '../src/core/maps/mapWorkshop'

const terrain=createMap('steppe',8)
const cells=terrain.cells.map((_,i)=>({
  ...tileInfo(terrain,i).cell,
  elevationM:100+40*Math.cos(i%10/1.5)+60*Math.cos(Math.floor(i/10)/2),
}))
function lightFromSlopes(fromNorth:number,fromEast:number){
  return cells.map((_,i)=>{
    const x=i%10,y=Math.floor(i/10)
    const dx=(cells[y*10+Math.min(9,x+1)].elevationM-cells[y*10+Math.max(0,x-1)].elevationM)/2
    const dy=(cells[Math.min(19,y+1)*10+x].elevationM-cells[Math.max(0,y-1)*10+x].elevationM)/2
    return 110*Math.exp(fromNorth*dy+fromEast*dx)
  })
}
test('red photo reverses only measured north/south illumination, keeping lateral light and coordinates',()=>{
  const blue=lightFromSlopes(.006,.002),target=lightFromSlopes(-.006,.002)
  const gain=redPhotoGains(cells,blue,10,20)
  assert.ok(gain)
  blue.forEach((value,i)=>assert.ok(Math.abs(value*gain[i]-target[i])<.01))
})
test('flat lighting, unknown slopes, lateral light, unsuitable water, and already screen-lit slopes keep original pixels',()=>{
  const neutral=Array(200).fill(110)
  for(const luma of [neutral,lightFromSlopes(0,.004),lightFromSlopes(-.006,.002)]){
    assert.equal(redPhotoGains(cells,luma,10,20),null)
  }
  const flat=cells.map(cell=>({...cell,elevationM:100}))
  const lake=cells.map(cell=>({...cell,layers:{...cell.layers,water:'pond' as const}}))
  assert.equal(redPhotoGains(flat,lightFromSlopes(.006,.002),10,20),null)
  assert.equal(redPhotoGains(lake,lightFromSlopes(.006,.002),10,20),null)
})
