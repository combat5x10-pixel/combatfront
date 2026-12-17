import assert from 'node:assert/strict'
import { test } from 'node:test'
import '../src/game/brigade/terrain'
import { getMapDefinition, registerBrigadeMap } from '../src/core/maps/catalog'
import type { MapDefinition } from '../src/core/maps/types'
import { createMatchConfig, fieldRulesChoice, isSupportedMatchConfig, withFieldRules } from '../src/core/match'
import type { FieldRulesChoice, GameMove } from '../src/core/types'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { canSideObserveCell, deployTroops, updateGameState } from '../src/core/mechanics/mechanic1/update'
import { applyRemoteMove } from '../src/core/mechanics/mechanic1/remote-move'
import { knownForce } from '../src/core/mechanics/mechanic1/terrain-experiment'
import { FIELD_WORKS_CONFIG, fortificationAt, fortificationProtection, fortifiedCover, jammers, shellHitsFortification } from '../src/core/mechanics/mechanic1/fortification'
import { createGameSnapshot, hydrateGameSnapshot, isValidGameSnapshot } from '../src/core/mechanics/mechanic1/snapshot'
import type { GameState, Outpost } from '../src/core/mechanics/mechanic1/game-types'
import { parseOnlineMatchConfig } from '../src/firebase/roomValidation'
import { normalizeBattleRecord } from '../src/game/runtimeValidation'
import { ACADEMY_RULES, academyRatingRules } from '../src/game/academy/domain'
import { enemyBattleReportTitle } from '../src/game/enemy/battle-report'

const C = FIELD_WORKS_CONFIG
const DT = 0.05

function fixture(construction = 1): MapDefinition {
  const map = structuredClone(getMapDefinition('brigade-8'))
  for (const cell of map.cells) {
    cell.elevationM = 100
    cell.layers = {surface:'firm',vegetation:'none',structures:'none',road:'none',water:'none',passable:true,cover:'none',concealment:'none',observation:'normal',communications:'normal'}
    cell.effects = {movement:1,directDamage:1,artilleryDamage:1,obstructionM:0,construction}
    delete cell.visual; delete cell.composition; delete cell.terrain; delete cell.road
  }
  map.edges = []
  return map
}
function withMap(run: (map: MapDefinition) => void, construction = 1): void {
  const original = getMapDefinition('brigade-8')
  try { registerBrigadeMap(fixture(construction)); run(getMapDefinition('brigade-8')) } finally { registerBrigadeMap(original) }
}
const post = (id: string, side: 'blue' | 'red', x: number, y: number, troops = 22): Outpost => {
  const level = troops >= 75 ? 4 : troops >= 50 ? 3 : troops >= 20 ? 2 : 1
  return {id, side, x, y, troops, ready: true, level, size: level, range: level, buildTimer: 0, buildDuration: 0, connected: true, withdrawalLocked: false}
}
function game(mode: FieldRulesChoice, revision?: 1 | 2): GameState {
  const g = initGameState('blue', {match: withFieldRules({...createMatchConfig('brigade-8', 'blue', 700), terrainRules: 2, logisticsRules: undefined}, mode)})
  g.stats.gameStartTime = 0
  if (revision && g.fieldWorks) g.fieldWorks.revision = revision
  return g
}
const step = (g: GameState, seconds: number) => { for (let i = 0; i < Math.round(seconds / DT); i++) updateGameState(g, DT) }

test('accrual grows with the garrison up to the cap and with the terrain construction multiplier', () => {
  withMap(() => {
    const full = game('entrench'), half = game('entrench'), large = game('entrench')
    full.outposts = [post('b', 'blue', 1, 9, 22)]
    half.outposts = [post('b', 'blue', 1, 9, 11)]
    large.outposts = [post('b', 'blue', 1, 9, 80)]
    for (const g of [full, half, large]) step(g, 10)
    assert.ok(Math.abs(fortificationAt(full, 1, 9)!.value - 10 * C.accrualPerSecond) < 0.2)
    assert.ok(Math.abs(fortificationAt(half, 1, 9)!.value - 5 * C.accrualPerSecond) < 0.2)
    assert.ok(Math.abs(fortificationAt(large, 1, 9)!.value - fortificationAt(full, 1, 9)!.value) < 1e-9, 'no gain above the troop cap')
    assert.equal(fortificationAt(full, 1, 9)!.side, 'blue')
    step(full, 120)
    assert.equal(fortificationAt(full, 1, 9)!.value, C.max)
  })
  withMap(() => {
    const slow = game('entrench')
    slow.outposts = [post('b', 'blue', 1, 9, 22)]
    step(slow, 10)
    assert.ok(Math.abs(fortificationAt(slow, 1, 9)!.value - 10 * C.accrualPerSecond / 2) < 0.2, 'construction multiplier 2 halves the rate')
  }, 2)
})

test('an empty cell decays ~1 point/s and the returning owner continues from what is left', () => {
  withMap(() => {
    const g = game('entrench')
    g.outposts = [post('b', 'blue', 1, 9, 22)]
    step(g, 10)
    const built = fortificationAt(g, 1, 9)!.value
    g.outposts = []
    step(g, 5)
    assert.ok(Math.abs(fortificationAt(g, 1, 9)!.value - (built - 5 * C.decayPerSecond)) < 0.1)
    g.outposts = [post('b2', 'blue', 1, 9, 22)]
    step(g, 1)
    assert.ok(Math.abs(fortificationAt(g, 1, 9)!.value - (built - 5 * C.decayPerSecond + C.accrualPerSecond)) < 0.2)
    g.outposts = []
    step(g, built)
    assert.equal(fortificationAt(g, 1, 9), undefined, 'fully decayed works disappear')
  })
})

test('stages, enemy occupier gets half the protection, and the works decay under him', () => {
  withMap(() => {
    const g = game('entrench')
    g.fieldWorks!.cells = [{col: 1, row: 9, side: 'blue', value: 70}]
    // Revision 2 concealment: half a cell / one cell (revision 1: one / two).
    assert.deepEqual(fortificationProtection(g, 'blue', 1, 9), {directDamage: 0.70, concealment: 1})
    const enemy = fortificationProtection(g, 'red', 1, 9)
    assert.ok(Math.abs(enemy.directDamage - 0.85) < 1e-12)
    assert.equal(enemy.concealment, 0.5)
    g.fieldWorks!.revision = 1
    assert.deepEqual(fortificationProtection(g, 'blue', 1, 9), {directDamage: 0.70, concealment: 2})
    assert.equal(fortificationProtection(g, 'red', 1, 9).concealment, 1)
    g.fieldWorks!.revision = 2
    g.fieldWorks!.cells[0].value = 40
    assert.deepEqual(fortificationProtection(g, 'blue', 1, 9), {directDamage: 0.85, concealment: 0.5})
    g.fieldWorks!.cells[0].value = 10
    assert.deepEqual(fortificationProtection(g, 'blue', 1, 9), {directDamage: 1, concealment: 0})
    g.fieldWorks!.cells[0].value = 70
    g.outposts = [post('r', 'red', 1, 9, 22)]
    step(g, 1)
    assert.ok(Math.abs(fortificationAt(g, 1, 9)!.value - 69) < 0.1)
    assert.equal(fortificationAt(g, 1, 9)!.side, 'blue')
  })
})

test('terrain cover × fortification is floored at ×0.5; weaker cover is never raised', () => {
  withMap(() => {
    const g = game('entrench')
    g.fieldWorks!.cells = [{col: 1, row: 9, side: 'blue', value: 70}]
    const at = {side: 'blue' as const, x: 1, y: 9}
    assert.ok(Math.abs(fortifiedCover(g, at, 1) - 0.70) < 1e-12)
    assert.equal(fortifiedCover(g, at, 0.70), C.coverFloor)
    assert.equal(fortifiedCover(g, at, 0.45), 0.45)
    assert.equal(fortifiedCover(game('classic'), at, 0.7), 0.7)
  })
})

test('direct fire on a dug-in post is reduced by its stage', () => {
  withMap(() => {
    const loss = (value: number): number => {
      const g = game('entrench')
      g.outposts = [post('b', 'blue', 1, 9, 60), post('r', 'red', 2, 9, 60)]
      if (value) g.fieldWorks!.cells = [{col: 1, row: 9, side: 'blue', value}]
      updateGameState(g, DT)
      return 60 - g.outposts.find(p => p.id === 'b')!.troops
    }
    const open = loss(0)
    assert.ok(open > 0)
    assert.ok(Math.abs(loss(70) / open - 0.70) < 1e-9)
    assert.ok(Math.abs(loss(40) / open - 0.85) < 1e-9)
  })
})

test('every shell landing on the cell removes part of the works', () => {
  withMap(() => {
    const g = game('entrench')
    g.fieldWorks!.cells = [{col: 1, row: 9, side: 'blue', value: 50}]
    shellHitsFortification(g, 1, 9)
    assert.equal(fortificationAt(g, 1, 9)!.value, 50 - C.shellRemoval)
    g.fieldWorks!.cells[0].value = 10
    shellHitsFortification(g, 1, 9)
    assert.equal(fortificationAt(g, 1, 9), undefined)
    // Through the engine: an incoming shell hits an occupied, fortified cell.
    const live = game('entrench')
    live.outposts = [post('b', 'blue', 1, 9, 22)]
    live.fieldWorks!.cells = [{col: 1, row: 9, side: 'blue', value: 60}]
    live.projectiles.push({id: 'red:projectile:1', side: 'red', x: 1, y: 8.95, tx: 1, ty: 9, targetType: 'outpost', arrived: false, damage: 3})
    updateGameState(live, DT)
    assert.equal(live.projectiles.length, 0)
    const value = fortificationAt(live, 1, 9)!.value, garrison = live.outposts[0].troops
    assert.ok(garrison < 22, 'the shell also hit the post')
    assert.ok(Math.abs(value - (60 - C.shellRemoval + C.accrualPerSecond * garrison / C.troopCap * DT)) < 1e-9, String(value))
  })
})

test('revision 1 concealment: the enemy sees a dug-in post only from 1/2 cells closer', () => {
  withMap(() => {
    const seen = (value: number, distance: number, mode: FieldRulesChoice = 'entrench'): boolean => {
      const g = game(mode, 1)
      // A small post (fire range 1): a post that fires gives itself away.
      const target = post('b', 'blue', 1, 9, 15)
      g.outposts = [target, post('r', 'red', 1, 9 - distance, 22)]
      if (value && g.fieldWorks) g.fieldWorks.cells = [{col: 1, row: 9, side: 'blue', value}]
      return knownForce(g, 'red', target)
    }
    assert.equal(seen(0, 3), true)
    assert.equal(seen(40, 3), false)
    assert.equal(seen(40, 2), true)
    assert.equal(seen(70, 2), false)
    assert.equal(seen(70, 1), true, 'adjacent cells are always seen')
    assert.equal(seen(70, 3, 'classic'), true, 'classic has no works')
  })
})

test('links: orders from/to an unlinked post wait ~2 s, humans and the remote path alike', () => {
  withMap(() => {
    const g = game('entrench-links')
    g.outposts = [post('far', 'blue', 0, 8, 40)]
    updateGameState(g, DT)
    assert.equal(g.outposts[0].connected, false)
    const result = deployTroops(g, 0, 8, 0, 7, 'blue', 50)
    assert.ok(result)
    assert.equal(g.columns.length, 0)
    assert.equal(g.fieldWorks!.orders.length, 1)
    assert.equal(g.outposts[0].troops, 40, 'the post keeps its last order until the new one arrives')
    step(g, C.linkDelaySeconds - 0.1)
    assert.equal(g.columns.length, 0)
    step(g, 0.15)
    assert.equal(g.columns.length, 1)
    assert.equal(g.fieldWorks!.orders.length, 0)
    const move: GameMove = {id: 'm1', type: 'deploy', side: 'blue', payload: {fromX: 0, fromY: 8, toX: 1, toY: 8, percentage: 50}, timestamp: 0} as GameMove
    assert.equal(applyRemoteMove(g, move), true)
    assert.equal(g.columns.some(c => c.id === 'm1:column'), false)
    step(g, C.linkDelaySeconds + 0.1)
    assert.ok(g.columns.some(c => c.id === 'm1:column') || g.outposts.some(p => p.id === 'm1:column:outpost'))
    // A linked post and the classic mode execute immediately.
    const near = game('entrench-links')
    near.outposts = [post('near', 'blue', 5, 13, 40)]
    updateGameState(near, DT)
    assert.equal(near.outposts[0].connected, true)
    deployTroops(near, 5, 13, 5, 12, 'blue', 50)
    assert.equal(near.columns.length, 1)
    const classic = game('classic')
    classic.outposts = [post('far', 'blue', 0, 8, 40)]
    updateGameState(classic, DT)
    deployTroops(classic, 0, 8, 0, 7, 'blue', 50)
    assert.equal(classic.columns.length, 1)
    assert.equal(classic.fieldWorks, undefined)
  })
})

test('links: what only an unlinked post sees is not refreshed on the commander map', () => {
  withMap(() => {
    for (const mode of ['entrench', 'entrench-links'] as const) {
      const g = game(mode)
      const relay = post('relay', 'blue', 3, 14, 75), observer = post('obs', 'blue', 0, 10, 22), enemy = post('r', 'red', 0, 7, 22)
      g.outposts = [relay, observer, enemy]
      updateGameState(g, DT)
      assert.equal(knownForce(g, 'blue', enemy), true)
      const reported = g.fieldIntel!.contacts.find(c => c.side === 'blue' && c.key === 'r')!
      assert.ok(reported)
      g.outposts = g.outposts.filter(p => p !== relay)
      step(g, 1)
      assert.equal(knownForce(g, 'blue', enemy), mode === 'entrench', mode)
      const report = g.fieldIntel!.contacts.find(c => c.side === 'blue' && c.key === 'r')!
      if (mode === 'entrench-links') assert.ok(g.time - report.observedAt > 0.9, 'the last report ages')
      else assert.equal(report.observedAt, g.time)
    }
  })
})

test('revision 1 EW: posts above stage 2 jam radius 1 — enemy links through the zone break, observation −1', () => {
  withMap(() => {
    const chain = (value: number): boolean => {
      const g = game('entrench-links', 1)
      // Base (5,16) → b0 (5,13) → b1 (5,11, relay 5 cells) → b2 (5,6): the last hop crosses rows 8–10.
      g.outposts = [post('r', 'red', 5, 9, 22), post('b0', 'blue', 5, 13, 22), post('b1', 'blue', 5, 11, 75), post('b2', 'blue', 5, 6, 22)]
      g.fieldWorks!.cells = [{col: 5, row: 9, side: 'red', value}]
      updateGameState(g, DT)
      assert.equal(jammers(g, 'red').length, value > C.jamThreshold ? 1 : 0)
      assert.equal(g.outposts.find(p => p.id === 'b1')!.connected, true)
      return g.outposts.find(p => p.id === 'b2')!.connected
    }
    assert.equal(chain(80), true)
    assert.equal(chain(95), false)
    const observes = (value: number): boolean => {
      const g = game('entrench-links', 1)
      g.outposts = [post('r', 'red', 5, 15, 22)]
      g.fieldWorks!.cells = [{col: 5, row: 15, side: 'red', value}]
      return canSideObserveCell(g, 'blue', 5, 13)
    }
    // Base (5,16) sees 3 cells; inside the jammed zone only 2.
    assert.equal(observes(80), true)
    assert.equal(observes(95), false)
    // Only the links mode has EW.
    const entrench = game('entrench')
    entrench.outposts = [post('r', 'red', 5, 15, 22)]
    entrench.fieldWorks!.cells = [{col: 5, row: 15, side: 'red', value: 95}]
    assert.equal(jammers(entrench, 'red').length, 0)
  })
})

test('mode is recorded in the config, snapshots, battle records, reports and academy keys', () => {
  const base = createMatchConfig('flat-v1', 'blue', 5)
  assert.deepEqual(withFieldRules(base, 'classic'), base)
  assert.equal(JSON.stringify(withFieldRules(base, 'classic')), JSON.stringify(base))
  assert.equal(withFieldRules(base, 'entrench').fieldRules, 'entrench')
  assert.equal(isSupportedMatchConfig({...base, fieldRules: 'entrench-links'}), true)
  assert.equal(isSupportedMatchConfig({...base, fieldRules: 'bunker'}), false)
  assert.equal(parseOnlineMatchConfig({...base, fieldRules: 'entrench-links'})?.fieldRules, 'entrench-links')
  assert.equal('fieldRules' in parseOnlineMatchConfig(base)!, false)
  assert.equal(fieldRulesChoice(undefined), 'classic')
  assert.equal(fieldRulesChoice({fieldRules: 'entrench'}), 'entrench')
  const record = {id: 'TRAIN-1', roomCode: 'LOCAL', side: 'blue', opponentName: 'x', mapId: 'flat-v1', outcome: 'victory', reason: 'captured', ownLosses: 1, enemyLosses: 2, durationSeconds: 60, finishedAt: 1, replayAvailable: false, mode: 'training'}
  assert.equal(normalizeBattleRecord({...record, fieldRules: 'entrench'})?.fieldRules, 'entrench')
  assert.equal(normalizeBattleRecord(record)?.fieldRules, undefined)
  assert.equal(normalizeBattleRecord({...record, fieldRules: 'bunker'}), null)
  assert.equal(enemyBattleReportTitle({mapId: 'flat-v1', outcome: 'victory'}), enemyBattleReportTitle({mapId: 'flat-v1', outcome: 'victory', fieldRules: undefined}))
  assert.match(enemyBattleReportTitle({mapId: 'flat-v1', outcome: 'victory', fieldRules: 'entrench'}), /Окопы$/)
  assert.equal(academyRatingRules('classic'), ACADEMY_RULES)
  assert.equal(academyRatingRules(undefined), ACADEMY_RULES)
  assert.notEqual(academyRatingRules('entrench'), academyRatingRules('entrench-links'))
  // Snapshots carry the field-works state and reject it in classic.
  withMap(() => {
    const g = game('entrench-links')
    g.outposts = [post('far', 'blue', 0, 8, 40)]
    step(g, 3)
    deployTroops(g, 0, 8, 0, 7, 'blue', 50)
    const snapshot = createGameSnapshot(g)
    assert.equal(isValidGameSnapshot(snapshot), true)
    const wire = JSON.parse(JSON.stringify(snapshot))
    delete wire.fieldWorks.orders
    const restored = game('entrench-links')
    assert.equal(hydrateGameSnapshot(restored, JSON.parse(JSON.stringify(snapshot)), 'blue'), true)
    assert.deepEqual(restored.fieldWorks, g.fieldWorks)
    assert.equal(isValidGameSnapshot(wire), true, 'Realtime Database may omit empty arrays')
    const classic = createGameSnapshot(game('classic'))
    assert.equal(isValidGameSnapshot(classic), true)
    assert.equal(isValidGameSnapshot({...classic, fieldWorks: {revision: 1, cells: [], orders: []}}), false)
    assert.equal(isValidGameSnapshot({...snapshot, fieldWorks: {revision: 1, cells: [{col: 0, row: 0, side: 'blue', value: 101}], orders: []}}), false)
  })
})

test('classic is untouched: no field state, identical simulation with or without the classic choice', () => {
  withMap(() => {
    const a = game('classic'), b = initGameState('blue', {match: {...createMatchConfig('brigade-8', 'blue', 700), terrainRules: 2, logisticsRules: undefined}})
    b.stats.gameStartTime = 0
    for (const g of [a, b]) {
      g.outposts = [post('b', 'blue', 1, 9, 30), post('r', 'red', 2, 8, 30)]
      step(g, 5)
    }
    assert.equal('fieldWorks' in a, false)
    assert.equal(JSON.stringify(a), JSON.stringify(b))
  })
})
