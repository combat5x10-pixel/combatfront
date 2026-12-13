import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import { CONFIG } from '../src/core/mechanics/mechanic1/config'
import type { Column, GameState, Outpost, Side } from '../src/core/mechanics/mechanic1/game-types'
import { isArtilleryRouteClear, moveArtillery } from '../src/core/mechanics/mechanic1/update'
import { createMatchConfig } from '../src/core/match'

// Contact regressions use a dry rear row; the audited plain has a river at J20.
const initContactState = (side: Side) => mechanic1.init(side, {match:createMatchConfig('mining-v1',side,731)})

const outpost = (id: string, side: Side, x: number, y: number): Outpost => ({
  id, side, x, y, troops: 100, level: 4, range: 4, size: 4, ready: true,
  connected: false, buildTimer: 0, buildDuration: 0, withdrawalLocked: false,
})
const column = (side: Side, x: number, y: number, tx: number, ty: number): Column => ({
  id: `${side}-raider`, side, x, y, tx, ty, troops: 100, arrived: false,
  path: Array.from({ length: Math.max(Math.abs(tx - x), Math.abs(ty - y)) + 1 }, (_, i) => ({
    col: x + Math.sign(tx - x) * i, row: y + Math.sign(ty - y) * i,
  })),
  pathIndex: 1, terrainExposure: 1, connected: false, engagement: null,
  disengagingFromContactIds: [],
})
function advance(state: GameState, seconds: number): void {
  for (let tick = 0; tick < Math.ceil(seconds / .05); tick++) mechanic1.update(state, .05)
}

for (const side of ['blue', 'red'] as const) {
  const enemy = side === 'blue' ? 'red' : 'blue'
  const y = side === 'blue' ? 19 : 0
  test(`${side}: a moving gun stops before crossing an enemy occupied rear cell`, () => {
    const state = initContactState(side)
    const art = side === 'blue' ? state.blueArt : state.redArt
    Object.assign(art, { x: 2, y })
    state.outposts = [outpost('raider', enemy, 5, y)]
    assert.equal(moveArtillery(state, side, 9, y), true)
    advance(state, 2)
    assert.ok(art.x <= 5 - CONFIG.artilleryContactRange + .05 + 1e-8,
      `gun crossed into raider's square: x=${art.x}`)
    assert.equal(art.suppressed, true)
    assert.ok(art.hp < 9, 'stopped gun must remain in actual ground combat')
  })

  test(`${side}: a long movement frame cannot jump a gun across enemy contact`, () => {
    const state = initContactState(side)
    const art = side === 'blue' ? state.blueArt : state.redArt
    Object.assign(art, { x: 2, y })
    state.outposts = [outpost('raider', enemy, 5, y)]
    assert.equal(moveArtillery(state, side, 9, y), true)
    mechanic1.update(state, 5)
    assert.ok(art.x <= 5 - CONFIG.artilleryContactRange + .05 + 1e-8,
      `long step tunneled through raider: x=${art.x}`)
    assert.equal(art.suppressed, true, 'ground contact must suppress immediately')
  })

  test(`${side}: a gun and an approaching column cannot pass each other`, () => {
    const state = initContactState(side)
    const art = side === 'blue' ? state.blueArt : state.redArt
    Object.assign(art, { x: 2, y })
    state.columns = [column(enemy, 5, y, 0, y)]
    assert.equal(moveArtillery(state, side, 9, y), true)
    advance(state, 2)
    const force = [...state.outposts, ...state.columns].find(item => item.side === enemy)
    assert.ok(force, 'raiding group survives the short exchange')
    assert.ok(art.x < force.x, `gun and raiders crossed: gun=${art.x}, raider=${force.x}`)
    assert.equal(art.suppressed, true)
    assert.ok(art.hp < 9, 'intercepted column must be able to capture the gun')
  })

  test(`${side}: contact with a gun partway along its flank creates only integer positions`, () => {
    const state = initContactState(side)
    const art = side === 'blue' ? state.blueArt : state.redArt
    const artY = side === 'blue' ? 17.4 : 1.6
    const raiderY = side === 'blue' ? 16 : 3
    Object.assign(art, { x: 0, y: artY })
    state.columns = [column(enemy, 0, raiderY, 0, y)]
    advance(state, .3)
    assert.ok(state.outposts.some(item => item.side === enemy), 'column settles into a fighting position')
    assert.ok(state.outposts.every(item => Number.isInteger(item.x) && Number.isInteger(item.y)),
      'a floating gun coordinate must not become an outpost grid coordinate')
    assert.ok(art.suppressed && art.hp < 9, 'integer fighting position must remain in real contact')
  })

  test(`${side}: gun contact after the infantry movement step suppresses immediately`, () => {
    const state = initContactState(side)
    const art = side === 'blue' ? state.blueArt : state.redArt
    Object.assign(art, { x: 6.95, y })
    const direction = side === 'blue' ? -1 : 1
    const raider = column(enemy, 8.1, y + direction * 1.1, 8, y + direction)
    raider.path = [{ col: 9, row: y + direction * 2 }, { col: 8, row: y + direction }]
    raider.pathIndex = 1
    state.columns = [raider]
    assert.equal(moveArtillery(state, side, 9, y), true)
    mechanic1.update(state, .05)
    assert.equal(raider.arrived, false, 'infantry has already moved before gun reaches it')
    assert.equal(art.suppressed, true)
    assert.equal(art.moving, false)
    assert.ok(art.x < raider.x)
    advance(state, .2)
    assert.ok(art.hp < 9, 'contact must develop into capture, never an invulnerable standstill')
  })

  test(`${side}: enemy contact cancels an existing escape order and keeps both cells fixed`, () => {
    const state = initContactState(side)
    const art = side === 'blue' ? state.blueArt : state.redArt
    Object.assign(art, { x: 5, y })
    assert.equal(moveArtillery(state, side, 9, y), true)
    state.outposts = [outpost('pursuer', enemy, 4, y)]
    mechanic1.update(state, .05)
    assert.equal(art.suppressed, true)
    assert.ok(art.hp < 9)
    assert.equal(art.x, 5)
    assert.equal(art.moving, false)
    assert.equal(art.targetX, null)
    assert.equal(art.targetY, null)
    advance(state, 4)
    assert.equal(art.x, 5)
    assert.equal(art.moving, false)
    assert.deepEqual(state.outposts.map(p => [p.x, p.y]), [[4, y]])
  })

  test(`${side}: adjacent and diagonal enemies block new orders even before suppression refreshes`, () => {
    for (const offset of [0, side === 'blue' ? -1 : 1]) {
      const state = initContactState(side)
      const art = side === 'blue' ? state.blueArt : state.redArt
      Object.assign(art, { x: 5, y, suppressed: false })
      const enemyPosition = outpost('raider', enemy, 4, y + offset)
      state.outposts = [enemyPosition]
      for (const targetX of [0, 9]) {
        assert.equal(moveArtillery(state, side, targetX, y), false)
        assert.equal(isArtilleryRouteClear(art, targetX, y, [enemyPosition]), false)
      }
      assert.equal(art.moving, false)
    }
  })

  test(`${side}: incoming infantry pins a departing gun in the same tick`, () => {
    const state = initContactState(side)
    const art = side === 'blue' ? state.blueArt : state.redArt
    Object.assign(art, { x: 5, y })
    assert.equal(moveArtillery(state, side, 9, y), true)
    state.columns = [column(enemy, 3.94, y, 5, y)]
    mechanic1.update(state, .05)
    assert.equal(art.x, 5)
    assert.equal(art.suppressed, true)
    assert.equal(art.moving, false)
    const positions = state.outposts.map(p => [p.x, p.y])
    advance(state, .5)
    assert.deepEqual(state.outposts.map(p => [p.x, p.y]), positions)
    assert.ok(art.hp < 9)
  })

  test(`${side}: meeting a gun between cells keeps infantry on its ordered row`, () => {
    const state = initContactState(side)
    const art = side === 'blue' ? state.blueArt : state.redArt
    Object.assign(art, { x: 1.8, y })
    assert.equal(moveArtillery(state, side, 9, y), true)
    state.columns = [column(enemy, 2.86, y, 0, y)]
    mechanic1.update(state, .05)
    assert.equal(art.moving, false)
    assert.equal(art.suppressed, true)
    assert.deepEqual(state.outposts.map(p => [p.x, p.y]), [[3, y]],
      'meeting on the rear row must not displace infantry sideways')
    const stopped = { x: art.x, y: art.y }
    advance(state, 1)
    assert.deepEqual({ x: art.x, y: art.y }, stopped)
    assert.deepEqual(state.outposts.map(p => [p.x, p.y]), [[3, y]])
    assert.ok(art.hp < 9)
  })

  test(`${side}: withdrawing infantry still physically blocks a gun until contact clears`, () => {
    const state = initContactState(side)
    const art = side === 'blue' ? state.blueArt : state.redArt
    Object.assign(art, { x: 5, y })
    assert.equal(moveArtillery(state, side, 9, y), true)
    const retreat = column(enemy, 4, y, 0, y)
    retreat.disengagingFromContactIds = [`artillery:${art.id}`]
    state.columns = [retreat]
    assert.equal(moveArtillery(state, side, 0, y), false)
    mechanic1.update(state, .05)
    assert.equal(art.x, 5)
    assert.equal(art.moving, false)
    assert.ok(retreat.x < 4, 'infantry retains its authorized partial withdrawal')
  })

  test(`${side}: cleared contact requires a fresh order after redeployment`, () => {
    const state = initContactState(side)
    const art = side === 'blue' ? state.blueArt : state.redArt
    Object.assign(art, { x: 5, y })
    assert.equal(moveArtillery(state, side, 9, y), true)
    state.outposts = [outpost('raider', enemy, 4, y)]
    advance(state, .1)
    state.outposts = []
    advance(state, CONFIG.artilleryRedeployTime + .2)
    assert.equal(art.suppressed, false)
    assert.equal(art.x, 5, 'cleared contact must not revive the cancelled escape')
    assert.equal(art.moving, false)
    assert.equal(moveArtillery(state, side, 9, y), true)
    advance(state, .1)
    assert.ok(art.x > 5)
  })

  test(`${side}: friendly and defeated troops do not block a gun`, () => {
    const state = initContactState(side)
    const art = side === 'blue' ? state.blueArt : state.redArt
    Object.assign(art, { x: 2, y })
    state.outposts = [outpost('friendly', side, 5, y), { ...outpost('defeated', enemy, 6, y), troops: 0 }]
    assert.equal(moveArtillery(state, side, 9, y), true)
    advance(state, 5)
    assert.equal(art.x, 9)
    assert.equal(art.suppressed, false)
  })
}
