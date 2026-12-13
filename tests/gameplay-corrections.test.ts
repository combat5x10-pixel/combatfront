import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import { createMatchConfig } from '../src/core/match'
import { createBotCtx, updateBot } from '../src/core/mechanics/mechanic1/bot'
import { fireArtillery, isGroundPositionInContact } from '../src/core/mechanics/mechanic1/update'
import { calcVisibleCells } from '../src/core/mechanics/mechanic1/render'
import type { Column, Outpost } from '../src/core/mechanics/mechanic1/game-types'
import { captureReplayVisibility } from '../src/game/replayFrame'
import { createReplayTracker, observeReplayState } from '../src/game/replayRecorder'
import { getArtilleryDamageTakenMultiplier } from '../src/core/maps/terrain'

const position = (id: string, side: 'blue' | 'red', x: number, y: number, troops = 15): Outpost => ({
  id, side, x, y, troops, level: 1, range: 1, size: 1, ready: true, connected: false,
  buildTimer: 0, buildDuration: 0, withdrawalLocked: false,
})
const column = (id: string, side: 'blue' | 'red', x: number, y: number, ty: number): Column => ({
  id, side, x, y, tx: x, ty, troops: 20, arrived: false,
  path: Array.from({ length: Math.abs(ty - y) + 1 }, (_, n) => ({ col: x, row: y + n * Math.sign(ty - y) })),
  pathIndex: 1, terrainExposure: 1, connected: false, engagement: null, disengagingFromContactIds: [],
})

test('opposing columns stop each other and enter combat before passing, including diagonal approaches', () => {
  for (const offset of [0, 1]) for (const reverse of [false, true]) {
    const game = mechanic1.init('blue', {match:createMatchConfig('mining-v1','blue',731)})
    const a = column('a', 'blue', 4, 12, 5)
    const b = column('b', 'red', 4 + offset, 8, 15)
    game.columns = reverse ? [b, a] : [a, b]
    for (let tick = 0; tick < 100; tick++) mechanic1.update(game, .05)
    assert.equal(game.columns.length, 0)
    assert.equal(game.outposts.length, 2)
    const [left, right] = game.outposts
    assert.ok(Math.max(Math.abs(left.x - right.x), Math.abs(left.y - right.y)) <= 1)
    assert.ok(game.outposts.every(p => isGroundPositionInContact(game, p)))
    assert.ok(game.stats.casualties.blue > 0 && game.stats.casualties.red > 0)
  }
})

test('small diagonal groups exchange fire instead of remaining in an endless inactive contact', () => {
  const game = mechanic1.init('blue')
  game.outposts = [position('blue', 'blue', 4, 10), position('red', 'red', 5, 9)]
  for (let tick = 0; tick < 20; tick++) mechanic1.update(game, .05)
  assert.ok(game.outposts.every(p => p.troops < 15))
})

test('tactical flanking retains a locked covering group instead of draining contact', () => {
  for (const difficulty of ['basic', 'tactical', 'adaptive', 'exam'] as const) {
    const game = mechanic1.init('blue')
    for (const base of game.redBases) base.troops = 0
    const red = position('red', 'red', 4, 10, 60)
    game.outposts = [red, position('blue', 'blue', 5, 9, 25)]
    game.redArtReload = 100
    const bot = createBotCtx(difficulty)
    for (let second = 1; second <= 20; second++) {
      game.time = second
      game.tick = second * 20
      const orders = updateBot(game, bot)
      for(const order of orders.filter(o=>o.type==='deploy')){assert.ok(Number(order.payload.percentage)>=25&&Number(order.payload.percentage)<=75);assert.ok(red.troops>=15&&red.troops<=45);assert.equal(red.withdrawalLocked,true)}
    }
    assert.ok(red.troops>=15);if(difficulty==='basic'||difficulty==='tactical')assert.equal(red.troops,60)
  }
})

test('one shell has one damage budget even when several groups share a square', () => {
  const game = mechanic1.init('blue')
  game.blueArt.x = 4; game.blueArt.y = 12
  game.outposts = [position('red-a', 'red', 4, 10, 40), position('red-b', 'red', 4, 10, 40)]
  assert.ok(fireArtillery(game, 'blue', 4, 10))
  const shell = game.projectiles[0]
  assert.ok(shell.damage >= 3 && shell.damage <= 5)
  shell.x = 4; shell.y = 10
  mechanic1.update(game, .05)
  assert.ok(Math.abs(game.stats.casualties.red - shell.damage * getArtilleryDamageTakenMultiplier(game.match.mapId,4,10)) < 1e-7)
  assert.ok(game.blueArtReload > 7)
})

test('a healthy gun survives one direct shell, leaving time to move', () => {
  const game = mechanic1.init('blue')
  assert.ok(fireArtillery(game, 'blue', game.redArt.x, game.redArt.y))
  Object.assign(game.projectiles[0], { x: game.redArt.x, y: game.redArt.y })
  mechanic1.update(game, .05)
  assert.ok(game.redArt.hp >= 4)
  assert.equal(game.phase, 'playing')
})

test('cached visibility refreshes for movement, same-tick commands and death', () => {
  const game = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
  const scout = position('scout', 'blue', 0, 8)
  game.outposts = [scout]
  const first = calcVisibleCells(game)
  assert.strictEqual(calcVisibleCells(game), first)
  scout.y = 5
  assert.notStrictEqual(calcVisibleCells(game), first)
  assert.ok(calcVisibleCells(game).has('0,5'))
  scout.troops = 0
  assert.equal(calcVisibleCells(game).has('0,5'), false)
})

test('lightweight tick recording preserves events and computes visibility for saved frames only', () => {
  const game = mechanic1.init('blue')
  const full = createReplayTracker(), light = createReplayTracker()
  for (let tick = 0; tick < 40; tick++) {
    mechanic1.update(game, .05)
    const a = observeReplayState(full, game)
    const b = observeReplayState(light, game, false)
    assert.equal(b.visibleCells, undefined)
    b.visibleCells = captureReplayVisibility(game)
    assert.deepEqual(a, b)
  }
  assert.deepEqual(full.events, light.events)
})
