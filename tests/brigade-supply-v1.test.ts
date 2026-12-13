import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createBrigade } from '../src/game/brigade/model'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { createMatchConfig } from '../src/core/match'
import { MAP_CATALOG } from '../src/core/maps/catalog'
import { advanceBaseSupply, baseSupplyStatus } from '../src/core/mechanics/mechanic1/base-supply'
import { updateGameState } from '../src/core/mechanics/mechanic1/update'
import type { GameState, Outpost } from '../src/core/mechanics/mechanic1/game-types'
import { convoyPoint, rerouteConvoy, rerouteTransfer, supplyQueueStatus, tickLogistics,
  type LogisticsState, type LogisticsOptions, type RoadConvoy } from '../src/game/brigade/logistics'

function game(): GameState {
  const g = initGameState('blue', { match: createMatchConfig('flat-v1', 'blue', 3) })
  Object.assign(g.match, { logisticsRules: 1 })
  for (const base of g.blueBases) base.troops = 0
  g.blueArtReload = 1e6; g.redArtReload = 1e6
  return g
}
function make(): LogisticsState {
  const s = createBrigade({ count: 3, seed: 3, difficulty: 'basic', officers: 'ai' }) as LogisticsState
  s.config.logisticsRules = 1
  delete s.config.reserveIntakeRules
  s.reserve.blue.fill(0)
  for (const sec of s.sectors) sec.game = game()
  return s
}
function enemy(id: string, x: number, y: number, troops: number): Outpost {
  return { id, x, y, troops, side: 'red', level: 1, range: 1, size: 1, ready: true,
    buildTimer: 0, buildDuration: 3, connected: true, withdrawalLocked: false }
}
function total(s: LogisticsState): number {
  return s.reserve.blue.reduce((a, b) => a + b, 0)
    + s.convoys.filter(c => c.side === 'blue').reduce((n, c) => n + c.amount, 0)
    + s.sectors.reduce((sum, sec) => sum + sec.game.blueBases.reduce((n, b) => n + b.troops, 0)
      + sec.game.outposts.filter(o => o.side === 'blue').reduce((n, o) => n + o.troops, 0)
      + sec.game.columns.filter(o => o.side === 'blue' && !o.arrived).reduce((n, o) => n + o.troops, 0), 0)
}
function cargo(amount = 80, extra: Partial<RoadConvoy> = {}): RoadConvoy {
  return { id: 500, side: 'blue', from: 0, to: 1, kind: 'reinforce', amount,
    elapsed: 0, duration: 2, route: [{ x: 0, y: 0 }, { x: 1, y: 1 }], ...extra }
}
function run(s: LogisticsState, seconds: number, opt: LogisticsOptions = {}): void {
  for (let i = 0; i < Math.round(seconds / .05); i++) {
    s.time += .05
    for (const sec of s.sectors) sec.game.time += .05
    tickLogistics(s, .05, opt)
  }
}
function blockRear(g: GameState): void {
  for (let col = 0; col < 10; col++) g.outposts.push(enemy(`rear-${col}`, col, 19, 10))
}

test('all existing brigade maps have measurable open base supply on both sides before combat', () => {
  const s = createBrigade({ count: 9, seed: 3, difficulty: 'basic', officers: 'ai' })
  for (const [index, sec] of s.sectors.entries()) for (const side of ['blue', 'red'] as const) {
    const status = baseSupplyStatus(sec.game, side)
    assert.ok(status.total > 0, `${index}/${side}: no real entry channels`)
    assert.equal(status.status, 'normal', `${index}/${side}`)
    assert.ok(status.bases.every(base => base.open > 0), `${index}/${side}: unreachable base`)
  }
})

test('every standalone map has reachable baseline supply for all base cells on both sides', () => {
  for (const map of MAP_CATALOG) {
    const g = initGameState('blue', { match: createMatchConfig(map.id, 'blue', 3) })
    for (const side of ['blue', 'red'] as const) {
      const status = baseSupplyStatus(g, side)
      assert.ok(status.bases.every(base => base.open > 0), `${map.id}/${side}`)
      assert.equal(status.status, 'normal')
    }
  }
})

test('base firing threat alone does not close a rear supply route; partial and full ground blockade are distinct', () => {
  const g = game(), baseline = baseSupplyStatus(g, 'blue')
  g.outposts.push(enemy('front-attack', 5, 14, 30))
  assert.equal(baseSupplyStatus(g, 'blue').open, baseline.open)
  g.outposts.push(enemy('one-route', g.blueBases[0].x, g.blueBases[0].y, 10))
  const partial = baseSupplyStatus(g, 'blue')
  assert.equal(partial.status, 'restricted')
  assert.ok(partial.open > 0 && partial.open < partial.total)
  assert.ok(partial.channels.some(channel => !channel.open && channel.blockedBy.includes('one-route')))
  blockRear(g)
  assert.equal(baseSupplyStatus(g, 'blue').status, 'blocked')
})

test('weak contact beside a defended base preserves other approaches; surrounding every approach stops that base', () => {
  const g = game(), base = g.blueBases[0]
  g.outposts.push(enemy('weak-contact', base.x, base.y + 1, 1))
  const partial = baseSupplyStatus(g, 'blue'), supplied = partial.bases.find(p => p.id === base.id)!
  assert.ok(supplied.open > 0)
  assert.equal(partial.status, 'normal', 'this map retains a route from its rear road entry')
  for (const [dx, dy] of [[-1, -1], [1, 1]])
    g.outposts.push(enemy(`surround-${dx}-${dy}`, base.x + dx, base.y + dy, 1))
  const surrounded = baseSupplyStatus(g, 'blue').bases.find(p => p.id === base.id)!
  assert.equal(surrounded.open, 0, 'actual closure of every approach stops this base even with small groups')
})

test('historical brigade arrivals wait and use exactly the same four-base 4/6/10 rate as battalion replenishment', () => {
  const s = make(), solo = game()
  s.convoys.push(cargo(200, { elapsed: 2 }))
  for (let i = 0; i < 1200; i++) {
    solo.time += .05; advanceBaseSupply(solo, 'blue', .05)
    run(s, .05)
    assert.deepEqual(s.sectors[1].game.blueBases.map(b => b.troops), solo.blueBases.map(b => b.troops))
    assert.equal(total(s), 200)
  }
  assert.equal(solo.blueBases.reduce((n, b) => n + b.troops, 0), 60)
  assert.equal(s.convoys[0].amount, 140)
})

test('travelling time is not unloading credit and a blocked arrival survives reload without a catch-up burst', () => {
  let s = make(); s.convoys.push(cargo(80)); blockRear(s.sectors[1].game)
  run(s, 60)
  assert.equal(total(s), 80)
  assert.equal(s.convoys[0].amount, 80)
  assert.equal(s.convoys[0].waiting, 'entry')
  s = JSON.parse(JSON.stringify(s)) as LogisticsState
  s.sectors[1].game.outposts = []
  run(s, 3.95)
  assert.equal(s.convoys[0].amount, 80)
  run(s, .05)
  assert.equal(s.convoys[0].amount, 76)
  assert.equal(total(s), 80)
  const after = JSON.stringify(s.sectors[1].game.blueBases)
  tickLogistics(s, .05)
  assert.equal(JSON.stringify(s.sectors[1].game.blueBases), after, 'same saved timestamp must not deliver twice')
})

test('empty/full channels do not bank delivery and convoys share one FIFO throughput budget', () => {
  const s = make()
  for (const b of s.sectors[1].game.blueBases) b.troops = 50
  s.convoys.push(cargo(10, { id: 501, elapsed: 2 }), cargo(10, { id: 502, elapsed: 2 }))
  run(s, 120)
  assert.deepEqual(s.convoys.map(c => c.amount), [10, 10])
  assert.equal(s.convoys[0].waiting, 'capacity')
  s.sectors[1].game.blueBases[0].troops--
  run(s, 9.95)
  assert.deepEqual(s.convoys.map(c => c.amount), [10, 10])
  run(s, .05)
  assert.deepEqual(s.convoys.map(c => c.amount), [9, 10])
  assert.equal(supplyQueueStatus(s, 1, 'blue').waiting, 19)
  assert.equal(supplyQueueStatus(s, 1, 'blue').travelling, 0)
})

test('a slow or repeated frame cannot unload a backlog or speed delivery by splitting a convoy', () => {
  const a = make(), b = make()
  a.convoys.push(cargo(80, { elapsed: 2 }))
  b.convoys.push(cargo(40, { id: 501, elapsed: 2 }), cargo(40, { id: 502, elapsed: 2 }))
  for (let i = 0; i < 200; i++) {
    run(a, .05); run(b, .05)
    assert.equal(a.sectors[1].game.blueBases.reduce((n, p) => n + p.troops, 0), b.sectors[1].game.blueBases.reduce((n, p) => n + p.troops, 0))
  }
  const before = a.convoys[0].amount
  a.time += 500; a.sectors.forEach(sec => sec.game.time += 500)
  tickLogistics(a, 500)
  assert.equal(a.convoys[0].amount, before)
})

test('one intent splits moving cargo at its actual point and remains idempotent after restoration', () => {
  let s = make(); s.convoys.push(cargo(40, { kind: 'rear', elapsed: 4, duration: 12,
    route: [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }] }))
  const point = convoyPoint(s.convoys[0]), originalRoute = structuredClone(s.convoys[0].route)
  const selection = { percent: 25, requestId: 'split-request-0001' }
  assert.equal(rerouteConvoy(s, 'blue', 500, 'reinforce', 2, {}, selection), null)
  assert.equal(s.convoys[0].amount, 30)
  assert.deepEqual(s.convoys[0].route, originalRoute)
  assert.deepEqual(convoyPoint(s.convoys[0]), point)
  assert.equal(s.convoys[1].amount, 10)
  assert.deepEqual(convoyPoint(s.convoys[1]), point)
  assert.equal(total(s), 40)
  s = JSON.parse(JSON.stringify(s)) as LogisticsState
  assert.equal(rerouteConvoy(s, 'blue', 500, 'reinforce', 2, {}, selection), null)
  assert.equal(s.convoys.length, 2)
  assert.equal(total(s), 40)
  assert.ok(rerouteConvoy(s, 'blue', 500, 'reinforce', 0, {}, selection))
  assert.ok(rerouteConvoy(s, 'red', 500, 'reinforce', 0, {}, { percent: 25 }))
})

test('splitting a neighboring transit keeps both cohorts at the same physical point and finishes its current crossing', () => {
  const s = make(), c = cargo(40, { kind: 'neighbor', elapsed: 1, duration: 4, from: 0, to: 1,
    entry: { col: 0, row: 16 }, exit: { col: 9, row: 16 }, taskId: 400, final: 2 })
  s.convoys.push(c)
  s.transfers = [{ id: 400, side: 'blue', sector: 0, kind: 'transfer', target: 2, amount: 40, cohort: {}, convoyId: 500 }]
  const position = convoyPoint(c)
  assert.equal(rerouteTransfer(s, 'blue', 400, 'withdraw', 0, {}, { amount: 10 }), null)
  assert.deepEqual(s.convoys.map(convoyPoint), [position, position])
  assert.deepEqual(s.convoys.map(c => c.amount), [30, 10])
  assert.equal(s.convoys[1].to, 1)
  assert.equal(s.transfers[1].target, 0)
  assert.equal(total(s), 40)
})

test('closed base supply does not close a valid lateral channel and <=7 defenders enter ordinary combat without automatic victory', () => {
  const s = make(), g = s.sectors[1].game
  blockRear(g); g.outposts.push(enemy('small-defense', 0, 16, 7))
  s.convoys.push(cargo(20, { kind: 'neighbor', elapsed: 2, entry: { col: 0, row: 16 }, exit: { col: 9, row: 16 } }))
  run(s, .05)
  assert.equal(baseSupplyStatus(g, 'blue').status, 'blocked')
  assert.equal(s.convoys.length, 0)
  assert.equal(g.outposts.find(o => o.id === 'small-defense')?.troops, 7)
  assert.equal(g.outposts.filter(o => o.side === 'blue').reduce((n, o) => n + o.troops, 0), 20)
  assert.equal(g.phase, 'playing')
  updateGameState(g, .05, { baseRegeneration: false })
  assert.ok(g.outposts.find(o => o.id === 'small-defense')!.troops > 0)
})

test('larger lateral defenders require a reachable alternate linked gate; blocked graph never teleports', () => {
  const s = make(), g = s.sectors[1].game
  g.outposts.push(enemy('large-defense', 0, 16, 8))
  const c = cargo(20, { kind: 'neighbor', elapsed: 2, entry: { col: 0, row: 16 }, exit: { col: 9, row: 16 } })
  s.convoys.push(c)
  const position = convoyPoint(c)
  const opt: LogisticsOptions = { pairedGate: () => ({ exit: { col: 9, row: 18 }, entry: { col: 0, row: 18 } }), route: () => [] }
  run(s, 10, opt)
  assert.equal(c.amount, 20)
  assert.equal(c.waiting, 'entry')
  assert.deepEqual(convoyPoint(c), position)
  assert.equal(g.outposts.filter(o => o.side === 'blue').length, 0)
  assert.equal(total(s), 20)
  assert.ok(rerouteConvoy(s, 'blue', c.id, 'rear', 0, opt))
  assert.deepEqual(convoyPoint(c), position)
})

test('legacy logistics snapshots retain immediate arrival semantics and are not silently upgraded', () => {
  const s = make(); delete s.config.logisticsRules
  s.convoys.push(cargo(80, { elapsed: 2 }))
  run(s, .05)
  assert.equal(s.convoys.length, 0)
  assert.deepEqual(s.sectors[1].game.blueBases.map(b => b.troops), [20, 20, 20, 20])
})
