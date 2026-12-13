import { test } from 'node:test'
import assert from 'node:assert/strict'
import { brigadeDistrictLayout, brigadeDistrictSignalStack } from '../src/game/brigade/layout'
import { COMBAT_VIEW, fitCombatViewport } from '../src/engine/viewport'

const epsilon = 1e-6
const sizes = [[320,568],[360,640],[390,844],[430,932],[390,1000],[844,390],[390,240],[1024,768],[1440,900]]
const safeAreas = [{ top:0,right:0,bottom:0,left:0 }, { top:47,right:0,bottom:34,left:0 }, { top:20,right:8,bottom:20,left:12 }]

test('reference phone shows eight compact circles above the next-district arrow in the existing right gutter', () => {
  for (const [width,height] of [[390,844],[414,896],[430,932]]) {
    const fit=brigadeDistrictLayout(width,height,{top:47,right:0,bottom:34,left:0})
    const stack=brigadeDistrictSignalStack(fit.fieldHeight,fit.panel.width,8)
    assert.equal(stack.visible,true)
    assert.equal(stack.size,26)
    assert.equal(stack.step,36)
    assert.equal(stack.height,288)
    assert.equal(fit.fieldTop+stack.top+stack.step/2,fit.fieldTop,'first circle aligns with the top field edge')
    assert.equal(stack.top+7*stack.step+stack.step/2,252,'eight circles form one compact upper column')
    assert.ok(fit.fieldTop+stack.top+stack.height<=fit.nav.centerY-46-4,'both arrow hitboxes remain clear')
  }
})

test('short screens scroll the compact stack above arrows without shrinking circles or changing the field', () => {
  const fit=brigadeDistrictLayout(320,568,{top:0,right:0,bottom:0,left:0})
  const stack=brigadeDistrictSignalStack(fit.fieldHeight,fit.panel.width,8)
  assert.equal(stack.visible,true)
  assert.equal(stack.size,26)
  assert.ok(stack.height<8*stack.step)
  assert.ok(fit.fieldTop+stack.top+stack.height<=fit.nav.centerY-46-4)
  assert.equal(brigadeDistrictSignalStack(fit.fieldHeight,25,8).visible,false,'a narrow gutter uses the existing menu')
  assert.equal(brigadeDistrictSignalStack(fit.fieldHeight,fit.panel.width,0).visible,false)
})

test('district controls never alter the v82 full-viewport field fit for either commander role', () => {
  for (const [width, height] of sizes) for (const safe of safeAreas) {
    const baseline = fitCombatViewport(width, height, safe)
    for (const commander of [false, true]) for (const offset of [{ left:0,top:0 }, { left:11.5,top:23.25 }]) {
      const layout = brigadeDistrictLayout(width, height, safe, commander, offset)
      assert.deepEqual({ scale:layout.scale, width:layout.width, height:layout.height, left:layout.left, top:layout.top },
        { ...baseline, left:baseline.left + offset.left, top:baseline.top + offset.top })
      assert.equal(layout.headerHeight, COMBAT_VIEW.topHeight * baseline.scale)
      assert.equal(layout.fieldTop, baseline.top + offset.top + COMBAT_VIEW.topHeight * baseline.scale)
      assert.equal(layout.fieldHeight, COMBAT_VIEW.fieldHeight * baseline.scale)
      assert.ok(Math.abs(layout.fieldHeight / layout.width - 2) < epsilon, '10×20 field retains square cells')
    }
  }
})

test('the district panel occupies only the actual right black gutter and never a safe inset or field cell', () => {
  for (const [width, height] of sizes) for (const safe of safeAreas) {
    const offset = { left:7,top:19 }, layout = brigadeDistrictLayout(width, height, safe, true, offset)
    const fieldRight = layout.left + layout.width, safeRight = offset.left + width - safe.right
    assert.ok(layout.panel.width >= 0 && layout.panel.width <= 56)
    assert.ok(layout.panel.left >= fieldRight - epsilon)
    assert.ok(layout.panel.left + layout.panel.width <= safeRight + epsilon)
    assert.ok(Math.abs((layout.panel.left - fieldRight) - (safeRight - layout.panel.left - layout.panel.width)) < epsilon, 'panel is centered in available black space')
    assert.equal(layout.panel.top, layout.fieldTop)
    assert.equal(layout.panel.height, layout.fieldHeight)
    assert.equal(brigadeDistrictLayout(width, height, safe, false, offset).panel.width, 0)
  }
})

test('known v82 phone field dimensions remain exact even when the panel needs a narrow or zero-width fallback', () => {
  const zero = { top:0,right:0,bottom:0,left:0 }
  const phone = brigadeDistrictLayout(390,844,zero)
  assert.ok(Math.abs(phone.width - 357.27272727272725) < epsilon)
  assert.ok(Math.abs(phone.fieldHeight - 714.5454545454545) < epsilon)
  assert.ok(Math.abs(phone.panel.width - 16.363636363636374) < epsilon)
  const tall = brigadeDistrictLayout(390,1000,zero)
  assert.equal(tall.width, 390); assert.equal(tall.fieldHeight, 780)
  assert.equal(tall.panel.width, 0); assert.equal(tall.panel.left, 390)
  assert.equal(brigadeDistrictLayout(1440,900,zero).panel.width, 56)
})

test('historical arrow widths and centers survive; visual viewport offsets only translate coordinates', () => {
  for (const [width, height] of sizes) for (const safe of safeAreas) {
    const a = brigadeDistrictLayout(width,height,safe), b = brigadeDistrictLayout(width,height,safe,true,{left:11,top:23})
    assert.equal(a.nav.width, Math.max(12,Math.min(40,(width-a.width-safe.left-safe.right)/2)))
    assert.equal(a.nav.left, safe.left)
    assert.ok(Math.abs(a.nav.right + a.nav.width - (width-safe.right)) < epsilon)
    assert.equal(a.nav.centerY, a.fieldTop+a.fieldHeight/2)
    assert.equal(a.scale,b.scale); assert.equal(a.width,b.width); assert.equal(a.height,b.height)
    assert.ok(Math.abs(b.left-a.left-11)<epsilon); assert.ok(Math.abs(b.top-a.top-23)<epsilon)
    assert.ok(Math.abs(b.panel.left-a.panel.left-11)<epsilon); assert.ok(Math.abs(b.panel.top-a.panel.top-23)<epsilon)
    assert.ok(Math.abs(b.nav.left-a.nav.left-11)<epsilon); assert.ok(Math.abs(b.nav.right-a.nav.right-11)<epsilon)
    assert.ok(Math.abs(b.nav.centerY-a.nav.centerY-23)<epsilon)
  }
})
