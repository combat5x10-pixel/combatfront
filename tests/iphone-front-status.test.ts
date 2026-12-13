import test from 'node:test'
import assert from 'node:assert/strict'
import {brigadeFrontBars,brigadeDistrictLayout} from '../src/game/brigade/layout'
import {frontGeometry} from '../src/game/brigade/front'
import {fitCombatViewport} from '../src/engine/viewport'
import {FRONT_SIZES} from '../src/game/brigade/model'

test('front counters and both footer rows remain visible across phone sizes without changing the map frame',()=>{
 for(let width=320;width<=440;width+=10)for(let height=400;height<=960;height+=12){
  const frameWidth=Math.min(width,760,height*.52)
  for(const safe of [{top:0,right:0,bottom:0,left:0},{top:20,right:0,bottom:0,left:0},{top:47,right:0,bottom:34,left:0},{top:62,right:0,bottom:34,left:0}]){
   for(const count of FRONT_SIZES)for(const side of ['blue','red'] as const){
    const gap=frontGeometry(count,frameWidth,height-58-safe.bottom,side).top
    const bars=brigadeFrontBars(gap,safe.top)
    assert.ok(bars.summaryHeight>=23&&bars.summaryHeight<=44)
    assert.ok(bars.modeHeight>=29&&bars.percentHeight>=29)
    assert.ok(bars.modeHeight+bars.percentHeight<=58+gap+1e-6)
   }
   const original=fitCombatViewport(width,height,safe),actual=brigadeDistrictLayout(width,height,safe)
   for(const key of ['width','height','top','left','scale'] as const)assert.equal(actual[key],original[key])
  }
 }
})
test('both rows share the existing footer on short screens and grow when there is room',()=>{
 assert.deepEqual(brigadeFrontBars(0),{summaryHeight:23,modeHeight:29,percentHeight:29})
 assert.deepEqual(brigadeFrontBars(74,47),{summaryHeight:27,modeHeight:44,percentHeight:46})
})
