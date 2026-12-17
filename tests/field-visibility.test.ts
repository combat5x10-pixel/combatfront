// Field rules revision 2 (17.12.2026): the commander is not blind in the field
// modes. Owner report: enemies vanished from the map, own posts lost troops to
// unseen shooters, attacks ran into "empty" cells. Revision 1 stays for states
// created under it; classic is untouched (tests/field-works.test.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import '../src/game/brigade/terrain'
import { getMapDefinition, registerBrigadeMap } from '../src/core/maps/catalog'
import type { MapDefinition } from '../src/core/maps/types'
import { createMatchConfig, withFieldRules } from '../src/core/match'
import type { FieldRulesChoice } from '../src/core/types'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { canSideObserveCell, deployTroops, updateGameState } from '../src/core/mechanics/mechanic1/update'
import { knownForce, staleReportAge } from '../src/core/mechanics/mechanic1/terrain-experiment'
import { FIELD_WORKS_CONFIG, FIELD_WORKS_REVISION, detectionRange, jammers } from '../src/core/mechanics/mechanic1/fortification'
import type { GameState, Outpost } from '../src/core/mechanics/mechanic1/game-types'
import { playVisibilityBattle } from '../scripts/field-visibility-core'

const DT = 0.05

function fixture(): MapDefinition {
  const map = structuredClone(getMapDefinition('brigade-8'))
  for (const cell of map.cells) {
    cell.elevationM = 100
    cell.layers = {surface:'firm',vegetation:'none',structures:'none',road:'none',water:'none',passable:true,cover:'none',concealment:'none',observation:'normal',communications:'normal'}
    cell.effects = {movement:1,directDamage:1,artilleryDamage:1,obstructionM:0,construction:1}
    delete cell.visual; delete cell.composition; delete cell.terrain; delete cell.road
  }
  map.edges = []
  return map
}
function withMap(run: () => void): void {
  const original = getMapDefinition('brigade-8')
  try { registerBrigadeMap(fixture()); run() } finally { registerBrigadeMap(original) }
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

test('new field battles get revision 2; classic gets no field state', () => {
  assert.equal(FIELD_WORKS_REVISION, 2)
  assert.equal(game('entrench').fieldWorks!.revision, 2)
  assert.equal(game('entrench-links').fieldWorks!.revision, 2)
  assert.equal(game('classic').fieldWorks, undefined)
})

test('firing reveals the shooter to the side it hits, whatever concealment, links and EW', () => {
  withMap(() => {
    const shot = (revision: 1 | 2) => {
      const g = game('entrench-links', revision)
      // An unlinked blue post far from the bases; a dug-in red post (stage 2,
      // EW) hits it from 2 cells with its fire range 3.
      const own = post('b', 'blue', 0, 8, 15), shooter = post('r', 'red', 0, 6, 55)
      g.outposts = [own, shooter]
      g.fieldWorks!.cells = [{col: 0, row: 6, side: 'red', value: 100}]
      step(g, 1)
      assert.equal(own.connected, false)
      assert.ok(own.troops < 15, 'the post is under fire')
      assert.equal(jammers(g, 'red').length, 1)
      return {map: knownForce(g, 'blue', shooter), cell: canSideObserveCell(g, 'blue', 0, 6)}
    }
    assert.deepEqual(shot(2), {map: true, cell: true})
    // Revision 1 (kept for its states) left this shooter invisible: the blindness.
    assert.deepEqual(shot(1), {map: false, cell: false})
  })
  withMap(() => {
    // An enemy in contact (adjacent) with an unlinked unit, even still building.
    const g = game('entrench-links')
    const own = post('b', 'blue', 0, 8, 15), enemy = {...post('r', 'red', 1, 7, 30), ready: false, buildTimer: 5, buildDuration: 5}
    g.outposts = [own, enemy]
    step(g, DT)
    assert.equal(own.connected, false)
    assert.equal(knownForce(g, 'blue', enemy), true)
  })
})

test('a dug-in post is still seen one cell closer and never closer than its own fire range', () => {
  assert.equal(detectionRange(3, 1, 1.5), 2)
  assert.equal(detectionRange(3, 1, 3), 3, 'a post is seen from where it can hit')
  assert.equal(detectionRange(2, 2, 1.5), 1.5, 'adjacent cells, diagonals included')
  assert.equal(detectionRange(1, 1, 3), 1, 'the floor never extends an observer')
  assert.equal(detectionRange(3, 0, 3), 3)
  withMap(() => {
    const seen = (value: number, dx: number, dy: number, mode: FieldRulesChoice = 'entrench'): boolean => {
      const g = game(mode)
      // A small dug-in blue post (fire range 1) and a red observer of 22 (sees 3).
      const target = post('b', 'blue', 2, 10, 15)
      g.outposts = [target, post('r', 'red', 2 + dx, 10 - dy, 22)]
      if (value) g.fieldWorks!.cells = [{col: 2, row: 10, side: 'blue', value}]
      return knownForce(g, 'red', target)
    }
    assert.equal(seen(0, 0, 3), true)
    assert.equal(seen(40, 0, 2), true, 'stage 1: half a cell')
    assert.equal(seen(40, 0, 3), false)
    assert.equal(seen(70, 0, 2), true, 'stage 2: at range − 1')
    assert.equal(seen(70, 0, 3), false)
    assert.equal(seen(70, 1, 1), true)
    assert.equal(seen(0, 2, 2), true)
    assert.equal(seen(40, 2, 2), false)
    assert.equal(FIELD_WORKS_CONFIG.revision2.concealment[1], 1, 'at most one cell')
  })
})

test('the last report stays on the map while the enemy may be there; cleared when seen empty', () => {
  withMap(() => {
    // Links: the observer loses its relay; the report ages but does not vanish.
    const g = game('entrench-links')
    const relay = post('relay', 'blue', 3, 14, 75), observer = post('obs', 'blue', 0, 10, 22), enemy = post('r', 'red', 0, 7, 22)
    g.outposts = [relay, observer, enemy]
    step(g, DT)
    assert.equal(knownForce(g, 'blue', enemy), true)
    g.outposts = g.outposts.filter(p => p !== relay)
    step(g, 40)
    assert.equal(observer.connected, false)
    assert.equal(knownForce(g, 'blue', enemy), false)
    assert.ok(staleReportAge(g, 'blue', 'r')! > 39, 'older than the 16 s of revision 1')
    // The enemy leaves; nobody linked looks there: the report stays.
    g.outposts = g.outposts.filter(p => p !== enemy)
    step(g, 5)
    assert.ok(staleReportAge(g, 'blue', 'r')! > 44)
    // The link returns and the observer sees the cell empty: the report goes.
    g.outposts.push(relay)
    step(g, DT)
    assert.equal(observer.connected, true)
    assert.equal(staleReportAge(g, 'blue', 'r'), undefined)
  })
  withMap(() => {
    // Without links: an enemy that digs in out of detection range stays a report,
    // even when an observer looks at its cell — not seeing it proves nothing.
    const g = game('entrench')
    const observer = post('obs', 'blue', 0, 10, 22), enemy = post('r', 'red', 0, 7, 22)
    g.outposts = [observer, enemy]
    step(g, DT)
    assert.equal(knownForce(g, 'blue', enemy), true)
    step(g, 40)
    assert.equal(knownForce(g, 'blue', enemy), false, 'dug in at stage 2, 3 cells away')
    assert.ok(staleReportAge(g, 'blue', 'r')! > 5)
  })
  withMap(() => {
    // Revision 1: the report expired after 16 s.
    const g = game('entrench-links', 1)
    const relay = post('relay', 'blue', 3, 14, 75), observer = post('obs', 'blue', 0, 10, 22), enemy = post('r', 'red', 0, 7, 22)
    g.outposts = [relay, observer, enemy]
    step(g, DT)
    g.outposts = g.outposts.filter(p => p !== relay)
    step(g, 20)
    assert.equal(staleReportAge(g, 'blue', 'r'), undefined)
  })
})

test('links: every post relays 3 cells; EW cuts only the links of units inside its zone', () => {
  withMap(() => {
    // Base (5,16) → a small post (5,13) → a small front post (5,10).
    const linked = (revision: 1 | 2) => {
      const g = game('entrench-links', revision)
      g.outposts = [post('a', 'blue', 5, 13, 15), post('b', 'blue', 5, 10, 15)]
      step(g, DT)
      return g.outposts.map(p => p.connected)
    }
    assert.deepEqual(linked(2), [true, true])
    assert.deepEqual(linked(1), [true, false])
  })
  withMap(() => {
    const chain = (revision: 1 | 2, front: number) => {
      const g = game('entrench-links', revision)
      g.outposts = [post('r', 'red', 5, 9, 22), post('b0', 'blue', 5, 13, 22), post('b1', 'blue', 5, 11, 75), post('b2', 'blue', front, 6, 22)]
      g.fieldWorks!.cells = [{col: 5, row: 9, side: 'red', value: 95}]
      step(g, DT)
      return g.outposts.find(p => p.id === 'b2')!.connected
    }
    // The hop b1 → b2 passes the jammed zone with both ends outside it.
    assert.equal(chain(2, 5), true)
    assert.equal(chain(1, 5), false)
    // A post inside the zone loses its link.
    const g = game('entrench-links')
    g.outposts = [post('r', 'red', 5, 9, 22), post('b0', 'blue', 5, 13, 22), post('b1', 'blue', 5, 10, 75)]
    g.fieldWorks!.cells = [{col: 5, row: 9, side: 'red', value: 95}]
    step(g, DT)
    assert.equal(g.outposts.find(p => p.id === 'b1')!.connected, false)
  })
})

test('links: the own gun is a command post; a repeated order on its way is queued once', () => {
  withMap(() => {
    const roots = (revision: 1 | 2) => {
      const g = game('entrench-links', revision)
      for (const base of g.blueBases) base.troops = 0
      g.blueArt.x = 1; g.blueArt.y = 18
      g.outposts = [post('a', 'blue', 1, 16, 22), post('b', 'blue', 1, 13, 22)]
      step(g, DT)
      return g.outposts.map(p => p.connected)
    }
    // Every base fell: revision 1 lost every link (and with it the map).
    assert.deepEqual(roots(2), [true, true])
    assert.deepEqual(roots(1), [false, false])
  })
  withMap(() => {
    const queued = (revision: 1 | 2) => {
      const g = game('entrench-links', revision)
      g.outposts = [post('far', 'blue', 0, 8, 40)]
      step(g, DT)
      for (let i = 0; i < 3; i++) deployTroops(g, 0, 8, 0, 7, 'blue', 100)
      deployTroops(g, 0, 8, 0, 7, 'blue', 50)
      return g.fieldWorks!.orders.length
    }
    assert.equal(queued(2), 2, 'one per distinct order')
    assert.equal(queued(1), 4)
  })
})

test('no blindness in AI battles: shooters are seen, nearby enemies stay on the map', () => {
  for (const fieldRules of ['entrench', 'entrench-links'] as const) {
    const result = playVisibilityBattle({id: fieldRules, map: 'valley-v1', seed: 101, maxSeconds: 240, fieldRules})
    for (const side of ['blue', 'red'] as const) {
      const s = result.sides[side]
      const near = s.near.fresh + s.near.stale + s.near.unseen
      assert.ok(s.shooterSeconds > 100, `${fieldRules} ${side}: a battle with fire`)
      assert.ok(s.shooterUnseen / s.shooterSeconds < 0.05, `${fieldRules} ${side}: unseen shooters ${s.shooterUnseen}/${s.shooterSeconds}`)
      assert.ok((s.near.fresh + s.near.stale) / near > 0.15, `${fieldRules} ${side}: nearby enemies shown ${JSON.stringify(s.near)}`)
      if (fieldRules === 'entrench-links') assert.ok(s.contactLinked / s.contactPosts > 0.8, `${side}: front posts linked ${s.contactLinked}/${s.contactPosts}`)
    }
  }
})
