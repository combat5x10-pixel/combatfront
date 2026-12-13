import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import { getMapBriefing } from '../src/core/maps/briefing'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import { CONFIG, GRID } from '../src/core/mechanics/mechanic1/config'
import type { GameState, Outpost, Side } from '../src/core/mechanics/mechanic1/game-types'
import {
  deployTroops,
  fireArtillery,
  isArtilleryMoveCell,
  moveArtillery,
} from '../src/core/mechanics/mechanic1/update'

function advance(state: GameState, seconds: number, inspect?: () => void): void {
  for (let tick = 0; tick < Math.ceil(seconds / 0.05); tick++) {
    mechanic1.update(state, 0.05)
    inspect?.()
  }
}

function outpost(side: Side, x: number, y: number, troops = 100): Outpost {
  return {
    id: `${side}-${x}-${y}`,
    side,
    x,
    y,
    troops,
    level: 4,
    range: 4,
    size: 4,
    ready: true,
    buildTimer: 0,
    buildDuration: 0,
    connected: true,
    withdrawalLocked: false,
  }
}

function engagedState(side: Side = 'blue'): GameState {
  const state = mechanic1.init(side, {
    match: createMatchConfig('flat-v1', 'blue', 90125),
  })
  state.outposts.push(outpost('blue', 4, 10), outpost('red', 5, 10))
  return state
}

test('a fully engaged position cannot withdraw 100 percent', () => {
  const state = engagedState()
  const before = structuredClone(state)
  assert.equal(deployTroops(state, 4, 10, 4, 12, 'blue', 100), null)
  assert.deepEqual(state, before)
})

for (const [percentage, moving, remaining] of [
  [25, 25, 75],
  [50, 50, 50],
  [75, 75, 25],
] as const) {
  test(`engaged ${percentage}% withdrawal leaves a rear guard and actually moves`, () => {
    const state = engagedState()
    const result = deployTroops(state, 4, 10, 4, 12, 'blue', percentage)
    assert.ok(result)
    assert.equal(result.troops, moving)
    assert.equal(result.retainedTroops, remaining)
    assert.equal(result.disengaging, true)
    assert.equal(state.outposts.find(item => item.id === 'blue-4-10')?.troops, remaining)
    assert.equal(state.outposts.find(item => item.id === 'blue-4-10')?.withdrawalLocked, true)
    assert.equal(state.columns[0]?.troops, moving)
    assert.equal(state.stats.casualties.blue, 0)
    assert.equal(remaining + moving, 100)

    mechanic1.update(state, 0.05)
    assert.equal(state.columns.length, 1, 'withdrawal must not merge back on the next tick')
    assert.ok(state.columns[0].y > 10, 'withdrawing column must leave its starting position')
    const rearGuard = state.outposts.find(item => item.id === 'blue-4-10')
    assert.ok(rearGuard && rearGuard.troops < remaining, 'rear guard must keep fighting after the split')
    assert.ok(rearGuard.troops > remaining - 0.1)
  })
}

test('a position outside contact withdraws without a penalty', () => {
  const state = mechanic1.init('blue')
  state.outposts.push(outpost('blue', 4, 10))
  const result = deployTroops(state, 4, 10, 4, 12, 'blue', 50)
  assert.ok(result)
  assert.equal(result.troops, 50)
  assert.equal(result.disengaging, false)
  assert.equal(state.stats.casualties.blue, 0)
})

test('a rear guard cannot chain withdrawals until its contact ends', () => {
  const state = engagedState()
  assert.ok(deployTroops(state, 4, 10, 4, 12, 'blue', 75))
  const before = structuredClone(state)
  assert.equal(deployTroops(state, 4, 10, 3, 12, 'blue', 75), null)
  assert.deepEqual(state, before)

  state.outposts = state.outposts.filter(item => item.side !== 'red')
  mechanic1.update(state, 0.05)
  assert.equal(state.outposts.find(item => item.id === 'blue-4-10')?.withdrawalLocked, false)
  assert.ok(deployTroops(state, 4, 10, 3, 12, 'blue', 50))
})

test('partial withdrawal works when enemy and rear guard occupy the same cell', () => {
  const state = mechanic1.init('blue')
  state.outposts.push(outpost('blue', 4, 10), outpost('red', 4, 10))
  const result = deployTroops(state, 4, 10, 4, 12, 'blue', 50)
  assert.ok(result)
  assert.equal(result.troops, 50)
  assert.equal(result.retainedTroops, 50)
  mechanic1.update(state, 0.05)
  assert.equal(state.columns.length, 1)
  assert.ok(state.columns[0].y > 10)
})

test('a position in contact with a base cannot withdraw fully', () => {
  const state = mechanic1.init('blue')
  state.outposts.push(outpost('blue', 4, 3))
  assert.equal(deployTroops(state, 4, 3, 3, 5, 'blue', 100), null)
})

for (const percentage of [25, 50, 75] as const) {
  test(`a position in contact with a base can withdraw ${percentage}%`, () => {
    const state = mechanic1.init('blue')
    state.outposts.push(outpost('blue', 4, 3))
    const result = deployTroops(state, 4, 3, 3, 5, 'blue', percentage)
    assert.ok(result?.disengaging)
    assert.equal(result.troops, percentage)
    assert.equal(result.retainedTroops, 100 - percentage)
    assert.equal(state.stats.casualties.blue, 0)
    assert.deepEqual(state.columns[0].disengagingFromContactIds, [
      'base:red-base-0', 'base:red-base-1', 'base:red-base-3',
    ])
    mechanic1.update(state, 0.05)
    assert.ok(state.columns[0] && (state.columns[0].x < 4 || state.columns[0].y > 3))
  })
}

test('a position in contact with artillery cannot withdraw fully', () => {
  const state = mechanic1.init('blue')
  state.redArt.x = 0
  state.outposts.push(outpost('blue', 0, 1))
  assert.equal(deployTroops(state, 0, 1, 0, 4, 'blue', 100), null)
})

for (const percentage of [25, 50, 75] as const) {
  test(`a position in contact with artillery can withdraw ${percentage}%`, () => {
    const state = mechanic1.init('blue')
    state.redArt.x = 0
    state.outposts.push(outpost('blue', 0, 1))
    const result = deployTroops(state, 0, 1, 0, 4, 'blue', percentage)
    assert.ok(result?.disengaging)
    assert.equal(result.troops, percentage)
    assert.equal(result.retainedTroops, 100 - percentage)
    assert.equal(state.stats.casualties.blue, 0)
    assert.deepEqual(state.columns[0].disengagingFromContactIds, ['artillery:red-art'])
    mechanic1.update(state, 0.05)
    assert.ok(state.columns[0]?.y > 1)
  })
}

test('a base group under ground contact leaves a rear guard', () => {
  const state = mechanic1.init('blue')
  const base = state.blueBases[0]
  state.outposts.push(outpost('red', base.x - 1, base.y - 1))
  assert.equal(deployTroops(state, base.x, base.y, base.x + 2, base.y + 1, 'blue', 100), null)
  const result = deployTroops(state, base.x, base.y, base.x + 2, base.y + 1, 'blue', 75)
  assert.ok(result?.disengaging)
  assert.equal(base.withdrawalLocked, true)
  assert.equal(result.retainedTroops + result.troops, 25)
  mechanic1.update(state, 0.05)
  assert.equal(state.columns.length, 1)
})

test('withdrawal immunity ends after the column clears its original contact', () => {
  const state = engagedState()
  assert.ok(deployTroops(state, 4, 10, 4, 14, 'blue', 50))
  const column = state.columns[0]
  assert.deepEqual(column.disengagingFromContactIds, ['outpost:red-5-10'])
  advance(state, 0.55)
  assert.ok(state.columns.length > 0)
  assert.deepEqual(state.columns[0].disengagingFromContactIds, [])
})

test('a rear guard can be destroyed by combat but is never charged as a withdrawal cost', () => {
  const state = mechanic1.init('blue')
  state.outposts.push(outpost('blue', 4, 10, 8), outpost('red', 5, 10, 100))
  const result = deployTroops(state, 4, 10, 0, 15, 'blue', 75)
  assert.ok(result)
  assert.equal(result.troops, 6)
  assert.equal(result.retainedTroops, 2)
  assert.equal(state.stats.casualties.blue, 0)

  advance(state, 3)
  assert.equal(state.outposts.some(item => item.id === 'blue-4-10'), false)
  assert.ok(state.stats.casualties.blue >= 2)
})

test('a withdrawing column can contact the same enemy again after clearing it', () => {
  const state = engagedState()
  assert.ok(deployTroops(state, 4, 10, 4, 14, 'blue', 50))
  advance(state, 0.55)
  const column = state.columns[0]
  assert.ok(column)
  assert.deepEqual(column.disengagingFromContactIds, [])

  state.outposts = state.outposts.filter(item => item.id !== 'blue-4-10')
  column.tx = 4
  column.ty = 9
  column.path = [{ col: 4, row: 11 }, { col: 4, row: 10 }, { col: 4, row: 9 }]
  column.pathIndex = 1
  advance(state, 0.5)

  assert.equal(state.columns.some(item => item.id === column.id), false)
  assert.ok(state.outposts.some(item => item.side === 'blue' && item.x === 4 && item.y === 11))
})

test('snapshot preserves an active rear guard and disengaging column', () => {
  const match = createMatchConfig('flat-v1', 'blue', 18372)
  const host = mechanic1.init('blue', { match })
  const guest = mechanic1.init('red', { match })
  host.outposts.push(outpost('blue', 4, 10), outpost('red', 5, 10))
  assert.ok(deployTroops(host, 4, 10, 4, 14, 'blue', 75))
  mechanic1.hydrateSnapshot!(guest, mechanic1.createSnapshot!(host), 'red')
  assert.equal(guest.outposts.find(item => item.id === 'blue-4-10')?.withdrawalLocked, true)
  assert.deepEqual(guest.columns[0].disengagingFromContactIds, ['outpost:red-5-10'])
})

test('withdrawal remains deterministic for subsequent ticks after snapshot hydration', () => {
  const match = createMatchConfig('flat-v1', 'blue', 18373)
  const host = mechanic1.init('blue', { match })
  const guest = mechanic1.init('red', { match })
  host.outposts.push(outpost('blue', 4, 10), outpost('red', 5, 10))
  assert.ok(deployTroops(host, 4, 10, 4, 14, 'blue', 75))
  advance(host, 0.2)
  mechanic1.hydrateSnapshot!(guest, mechanic1.createSnapshot!(host), 'red')

  advance(host, 1)
  advance(guest, 1)
  assert.deepEqual(mechanic1.createSnapshot!(guest), mechanic1.createSnapshot!(host))
})

test('old snapshot defaults new withdrawal fields safely', () => {
  const state = engagedState()
  assert.ok(deployTroops(state, 4, 10, 4, 14, 'blue', 50))
  const legacy = structuredClone(mechanic1.createSnapshot!(state)) as {
    outposts: Array<{ withdrawalLocked?: boolean }>
    blueBases: Array<{ withdrawalLocked?: boolean }>
    redBases: Array<{ withdrawalLocked?: boolean }>
    columns: Array<{ disengagingFromOutpostIds?: string[]; disengagingFromContactIds?: string[]; connected?: boolean }>
  }
  for (const item of [...legacy.blueBases, ...legacy.redBases]) delete item.withdrawalLocked
  for (const item of legacy.outposts) delete item.withdrawalLocked
  for (const item of legacy.columns) {
    item.disengagingFromOutpostIds = ['legacy-contact']
    delete item.disengagingFromContactIds
    delete item.connected
  }
  const restored = mechanic1.init('red', { match: state.match })
  mechanic1.hydrateSnapshot!(restored, legacy, 'red')
  assert.ok(restored.outposts.every(item => item.withdrawalLocked === false))
  assert.ok([...restored.blueBases, ...restored.redBases].every(item => item.withdrawalLocked === false))
  assert.ok(restored.columns.every(item => item.disengagingFromContactIds[0] === 'outpost:legacy-contact'))
  assert.ok(restored.columns.every(item => item.connected === false))
})

test('engaged withdrawal stays deterministic across an online command', () => {
  const sender = engagedState('blue')
  const receiver = engagedState('red')
  sender.troopPercent = 50
  const action = mechanic1.handleDrag(sender, { col: 4, row: 10 }, { col: 4, row: 12 })
  assert.equal(action?.type, 'deploy')
  const move = mechanic1.encodeMove(action!, 'blue', { sideSeq: 1, issuedTick: 0 })
  mechanic1.applyOpponentMove(receiver, move)
  mechanic1.update(sender, 0.05)
  mechanic1.update(receiver, 0.05)
  assert.deepEqual(receiver.outposts, sender.outposts)
  assert.deepEqual(receiver.columns, sender.columns)
  assert.deepEqual(receiver.stats.casualties, sender.stats.casualties)
})

test('artillery ground capture takes three times the former duration', () => {
  const state = mechanic1.init('blue', {
    match: createMatchConfig('flat-v1', 'blue', 7123),
  })
  const art = state.blueArt
  state.outposts.push(outpost('red', Math.round(art.x), art.y - 1))
  advance(state, 8.85)
  assert.ok(art.hp > 0, 'artillery still holds just before nine seconds')
  assert.equal(state.phase, 'playing')
  advance(state, 0.25)
  assert.equal(art.hp, 0)
  assert.equal(art.neutralizedBy, 'capture')
  assert.equal(art.suppressed, true)
  assert.equal(art.moving, false)
})

test('artillery move cells form mirrored rear-and-flank corridors', () => {
  for (let col = 0; col < GRID.cols; col++) {
    assert.equal(isArtilleryMoveCell('blue', col, 19, 'mining-v1'), true)
    assert.equal(isArtilleryMoveCell('red', col, 0, 'mining-v1'), true)
  }
  for (const row of [16, 17, 18, 19]) {
    assert.equal(isArtilleryMoveCell('blue', 0, row, 'mining-v1'), true)
    assert.equal(isArtilleryMoveCell('blue', 9, row, 'mining-v1'), true)
  }
  for (const row of [0, 1, 2, 3]) {
    assert.equal(isArtilleryMoveCell('red', 0, row, 'mining-v1'), true)
    assert.equal(isArtilleryMoveCell('red', 9, row, 'mining-v1'), true)
  }
  for (const [side, x, y] of [
    ['blue', 1, 18], ['blue', 0, 15], ['blue', 5, 16],
    ['red', 1, 1], ['red', 0, 4], ['red', 5, 3],
  ] as const) assert.equal(isArtilleryMoveCell(side, x, y), false)
})

test('opposite-flank artillery move stays on the U-shaped perimeter', () => {
  const state = mechanic1.init('blue', {match:createMatchConfig('mining-v1','blue',731)})
  state.blueArt.x = 0
  state.blueArt.y = 16
  assert.equal(moveArtillery(state, 'blue', 9, 16), true)
  let elapsed = 0
  while (state.blueArt.moving && elapsed < 15) {
    advance(state, 0.05, () => {
      const art = state.blueArt
      const onRear = Math.abs(art.y - 19) < 0.081
      const onFlank = Math.abs(art.x) < 0.081 || Math.abs(art.x - 9) < 0.081
      assert.ok(onRear || onFlank, `off corridor at ${art.x},${art.y}`)
    })
    elapsed += 0.05
  }
  assert.equal(state.blueArt.moving, false)
  assert.equal(state.blueArt.x, 9)
  assert.equal(state.blueArt.y, 16)
})

test('a flank move survives snapshot hydration and keeps target Y online', () => {
  const match = createMatchConfig('flat-v1', 'blue', 8721)
  const host = mechanic1.init('blue', { match })
  const guest = mechanic1.init('red', { match })
  const action = mechanic1.handleTap(host, { col: 0, row: 16 })
  assert.equal(action?.type, 'art_move')
  const move = mechanic1.encodeMove(action!, 'blue', { sideSeq: 1, issuedTick: 0 })
  mechanic1.applyOpponentMove(guest, move)
  assert.equal(guest.blueArt.targetY, 16)
  advance(host, 1.2)
  mechanic1.hydrateSnapshot!(guest, mechanic1.createSnapshot!(host), 'red')
  advance(host, 8)
  advance(guest, 8)
  assert.deepEqual(guest.blueArt, host.blueArt)
})

test('artillery fire must start from the actual gun cell', () => {
  const state = mechanic1.init('blue')
  const art = state.blueArt
  const falseCol = Math.round(art.x) === 0 ? 1 : 0
  const target = state.redBases[0]
  assert.equal(
    mechanic1.handleDrag(state, { col: falseCol, row: Math.round(art.y) }, { col: target.x, row: target.y }),
    null,
  )
  assert.equal(state.projectiles.length, 0)
  assert.equal(
    mechanic1.handleDrag(state, { col: Math.round(art.x), row: Math.round(art.y) }, { col: target.x, row: target.y })?.type,
    'artillery',
  )
})

test('map briefings stay aligned with implemented map geometry', () => {
  const flat = getMapBriefing('flat-v1')
  assert.equal(Object.values(flat.terrainCounts).reduce((sum,count)=>sum+count,0), 200)
  assert.ok(flat.terrainCounts.open < 200)
  assert.ok(flat.terrainCounts.forest > 0)
  assert.ok(flat.elevationMax > flat.elevationMin)
  assert.ok(flat.riverEdges > 0)

  const valley = getMapBriefing('valley-v1')
  assert.equal(Object.values(valley.terrainCounts).reduce((sum, count) => sum + count, 0), 200)
  assert.equal(valley.riverEdges, 10)
  assert.equal(valley.bridges, 1)
  assert.equal(valley.fords, 2)
  assert.equal(valley.blockedCrossings, 7)
  assert.equal(valley.heightThresholdM, 20)
  assert.equal(valley.heightFirePercent, 115)
  assert.equal(valley.heightObservationCells, 1)
  assert.equal(CONFIG.artilleryCaptureSpeedMultiplier, 1 / 3)
})
