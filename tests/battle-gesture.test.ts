import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { createMatchConfig } from '../src/core/match'
import { getMapDefinition } from '../src/core/maps/catalog'
import { battleCellAt, battleCellCenter, battleCellRect, battleGestureDragged,
  beginBattleGesture, moveBattleGesture, resolveCapturedSource, capturedSourceReady,
  type BattleViewport } from '../src/core/battleGesture'
import { handleCapturedDrag, onCapturedDragMove, rejectedMoveReason } from '../src/core/mechanics/mechanic1/input'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'

const viewport: BattleViewport = { x: 0, y: 72, width: 360, height: 720, side: 'blue' }
const outpost = (id: string, x: number, y: number): Outpost => ({ id, side: 'blue', x, y, troops: 25,
  level: 1, range: 1, size: 1, ready: true, buildTimer: 0, buildDuration: 0, connected: true, withdrawalLocked: false })

test('all cell transforms agree at phone, tablet and zoom scales, including red orientation and viewport offsets', () => {
  for (const side of ['blue', 'red'] as const) for (const width of [240, 320, 390, 768, 1080]) {
    const view = { x: 19, y: 93, width, height: width * 2, side }
    for (let row = 0; row < 20; row++) for (let col = 0; col < 10; col++) {
      const cell = { col, row }, center = battleCellCenter(cell, view), rect = battleCellRect(cell, view)
      assert.deepEqual(battleCellAt(center, view), cell)
      assert.deepEqual(battleCellAt({ x: rect.x + .01, y: rect.y + .01 }, view), cell)
      assert.deepEqual(battleCellAt({ x: rect.x + rect.width - .01, y: rect.y + rect.height - .01 }, view), cell)
    }
    for (const point of [{x:18,y:100},{x:20,y:92},{x:19+width,y:100},{x:20,y:93+width*2}]) assert.equal(battleCellAt(point, view), null)
  }
})

test('overlap resolution is stable, respects occupied cells and never captures enemy units', () => {
  const state = initGameState('blue')
  const view = { ...viewport, width: 240, height: 480 }
  state.outposts = [outpost('b', 4, 10), outpost('a', 5, 10)]
  const boundary = { x: 120, y: view.y + 10.5 * 24 }
  assert.equal(beginBattleGesture(state, 1, boundary, view)?.source.id, 'a')
  state.outposts.reverse()
  assert.equal(beginBattleGesture(state, 1, boundary, view)?.source.id, 'a')
  state.outposts[0].side = 'red'
  assert.notEqual(beginBattleGesture(state, 1, boundary, view)?.source.id, 'a')
  state.outposts = [outpost('only', 4, 10)]
  const point = { x: 4.5 * 24 + 20, y: view.y + 10.5 * 24 }
  assert.equal(battleCellAt(point, view)?.col, 5)
  assert.equal(beginBattleGesture(state, 1, point, view)?.source.id, 'only', '44 CSS pixel minimum catches a near miss beyond the visible cell')
})

test('drag is latched at a map-cell boundary without a pixel delay and remains when returning', () => {
  const state = initGameState('blue')
  state.outposts = [outpost('source', 4, 10)]
  const start = { x: 5 * 36 - .1, y: viewport.y + 10.5 * 36 }
  const gesture = beginBattleGesture(state, 4, start, viewport)!
  assert.equal(gesture.leftOriginCell, false)
  moveBattleGesture(gesture, { ...start, x: start.x + .2 }, viewport)
  assert.equal(gesture.leftOriginCell, true)
  assert.equal(battleGestureDragged(gesture), true)
  moveBattleGesture(gesture, start, viewport)
  assert.equal(gesture.leftOriginCell, true)
  assert.deepEqual(gesture.targetCell, gesture.originCell)
})

test('expanded capture measures drag exit from the touched cell, not the source cell', () => {
  const state = initGameState('blue'), view = { ...viewport, width: 240, height: 480 }
  state.outposts = [outpost('source', 4, 10)]
  const point = { x: 128, y: view.y + 252 }
  const gesture = beginBattleGesture(state, 5, point, view)!
  assert.equal(gesture.originCell.col, 5)
  moveBattleGesture(gesture, { ...point, x: 129 }, view)
  assert.equal(gesture.leftOriginCell, false)
  moveBattleGesture(gesture, { ...point, x: 119 }, view)
  assert.equal(gesture.leftOriginCell, true)
})

test('captured artillery keeps identity when moving; destroyed/replaced sources do not switch to a neighbour', () => {
  const state = initGameState('blue')
  const art = state.blueArt, cell = { col: art.x, row: art.y }
  const gesture = beginBattleGesture(state, 6, battleCellCenter(cell, viewport), viewport)!
  art.x = (art.x + 1) % 10
  assert.deepEqual(resolveCapturedSource(state, gesture.source), { col: art.x, row: art.y })
  art.id = 'replacement'
  assert.equal(resolveCapturedSource(state, gesture.source), null)
  assert.equal(handleCapturedDrag(state, gesture.source, {col:3,row:3}), null)
  assert.equal(state.projectiles.length, 0)
})

test('artillery capture is visible while unavailable and keeps all engine readiness restrictions', () => {
  for (const condition of ['reload', 'moving', 'suppressed', 'redeploy'] as const) {
    const state = initGameState('blue'), art = state.blueArt
    const gesture = beginBattleGesture(state, 7, battleCellCenter({col:art.x,row:art.y}, viewport), viewport)!
    assert.equal(gesture.source.kind, 'artillery')
    if (condition === 'reload') state.blueArtReload = 1
    if (condition === 'moving') art.moving = true
    if (condition === 'suppressed') art.suppressed = true
    if (condition === 'redeploy') art.redeployTimer = 1
    assert.equal(capturedSourceReady(state, gesture.source), false)
    assert.equal(handleCapturedDrag(state, gesture.source, {col:3,row:3}), null)
    assert.equal(state.projectiles.length, 0)
  }
})

test('fast down/up uses final cell; outside release and removed source issue no substitute command', () => {
  const state = initGameState('blue'), source = state.blueBases[0]
  const gesture = beginBattleGesture(state, 8, battleCellCenter({col:source.x,row:source.y}, viewport), viewport)!
  const to = { col: 2, row: 12 }
  moveBattleGesture(gesture, battleCellCenter(to, viewport), viewport)
  assert.equal(battleGestureDragged(gesture), true)
  onCapturedDragMove(state, gesture.source, gesture.targetCell)
  assert.deepEqual(state.dragTo, to)
  const action = handleCapturedDrag(state, gesture.source, gesture.targetCell)!
  assert.equal(action.type, 'deploy')
  assert.equal(action.payload.toX, to.col)
  assert.equal(action.payload.toY, to.row)
  const count = state.columns.length
  moveBattleGesture(gesture, {x:-1,y:300}, viewport)
  assert.equal(gesture.targetCell, null)
  assert.equal(handleCapturedDrag(state, gesture.source, gesture.targetCell), null)
  assert.equal(state.columns.length, count)
})

test('impassable target is visibly invalid and never replaced by a neighbouring cell', () => {
  const state = initGameState('blue', {match:createMatchConfig('floodplain-v1','blue',12345)})
  const source = state.blueBases[0]
  const gesture = beginBattleGesture(state, 8, battleCellCenter({col:source.x,row:source.y}, viewport), viewport)!
  const map = getMapDefinition(state.match.mapId), index = map.cells.findIndex(cell => !cell.layers.passable)
  assert.ok(index >= 0)
  const target = { col: index % 10, row: Math.floor(index / 10) }
  onCapturedDragMove(state, gesture.source, target)
  assert.deepEqual(state.dragTo, target)
  assert.equal(state.dragPathBlocked, true)
  assert.equal(handleCapturedDrag(state, gesture.source, target), null)
  assert.equal(state.columns.length, 0)
})

test('dragging to the top corner preserves the captured source, drag and exact release target', () => {
  const state = initGameState('blue'), source = state.blueBases[0]
  const gesture = beginBattleGesture(state, 9, battleCellCenter({col:source.x,row:source.y}, viewport), viewport)!
  const target = { col: 8, row: 1 }, point = battleCellCenter(target, viewport)
  moveBattleGesture(gesture, point, viewport)
  assert.equal(battleGestureDragged(gesture), true)
  assert.deepEqual(gesture.targetCell, target)
  assert.equal(gesture.source.id, source.id)
  onCapturedDragMove(state, gesture.source, gesture.targetCell)
  assert.deepEqual(state.dragTo, target)
})

test('red workshop north-up keeps ownership and resolves the same map cells for drawing, taps and orders',async()=>{
  const {flipWorkshopView,setWorkshopNorthUp,workshopNorthUp}=await import('../src/core/maps/workshopOrientation')
  const {worldToGrid,TOP_BAR_H}=await import('../src/core/mechanics/mechanic1/input')
  const original=workshopNorthUp()
  const mapId=`workshop-map-${'e1'.repeat(32)}` as const
  const state=initGameState('red'),art=state.redArt
  try{
    for(const northUp of [false,true]){
      setWorkshopNorthUp(northUp)
      const view={...viewport,side:'red' as const,flipRows:flipWorkshopView(mapId,'red')}
      assert.equal(view.flipRows,!northUp)
      const origin={col:art.x,row:art.y},point=battleCellCenter(origin,view)
      assert.equal(point.y,view.y+(northUp?art.y+.5:19.5-art.y)*view.height/20)
      assert.deepEqual(beginBattleGesture(state,5,point,view)?.source,{kind:'artillery',id:art.id,side:'red'})
      for(let row=0;row<20;row++){
        const target={col:4,row},center=battleCellCenter(target,view)
        assert.deepEqual(battleCellAt(center,view),target)
        assert.deepEqual(worldToGrid(center.x,center.y-view.y+TOP_BAR_H,view.width,view.height+TOP_BAR_H,'red',mapId),target)
      }
      assert.equal(flipWorkshopView('mining-v1','red'),true)
      assert.equal(flipWorkshopView(mapId,'blue'),false)
    }
  }finally{setWorkshopNorthUp(original)}
})

test('a refused move records a diagnostics reason without changing the order or simulation',()=>{
  const state=initGameState('blue'),base=state.blueBases[0],source={kind:'base' as const,id:base.id,side:'blue' as const}
  const dest={col:base.x,row:base.y-1},before=JSON.stringify(state)
  assert.match(rejectedMoveReason(state,source,{col:base.x,row:base.y},false),/база/)
  assert.match(rejectedMoveReason(state,source,dest,true),/маршрута/)
  assert.match(rejectedMoveReason(state,{...source,id:'departed'},dest,false),/покинуло/)
  assert.equal(JSON.stringify(state),before)
})
