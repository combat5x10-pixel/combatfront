import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createBrigade } from '../src/game/brigade/model'
import { applyBrigadeArtilleryCommand, brigadeArtilleryFootprint, brigadeArtilleryReadyIn,
  ensureBrigadeArtillery, nextBrigadeArtilleryShot, chooseBrigadeArtilleryTarget,
  brigadeArtilleryLiveMetrics, type BrigadeFireCommand, type BrigadeArtilleryState } from '../src/game/brigade/artillery'
import { getArtilleryDamageTakenMultiplier } from '../src/core/maps/terrain'
import { summarizeArtillery } from '../src/core/artilleryMetrics'
import { observeTroops } from '../src/core/mechanics/mechanic1/troop-events'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'
import type { Side } from '../src/core/types'
import { validBrigadeCommand, validBrigadeSnapshot } from '../server/brigade.mjs'
import { validBrigadeArtilleryState } from '../shared/brigade-artillery.mjs'

const config = { count: 3 as const, seed: 731, difficulty: 'basic' as const, officers: 'people' as const }
const commander = { side: 'blue' as const, sector: -1 }
function make() {
  const state = createBrigade(config, true) as ReturnType<typeof createBrigade> & { brigadeArtillery?: BrigadeArtilleryState }
  for (const { game: g } of state.sectors) {
    g.outposts = []; g.columns = []
    for (const base of [...g.blueBases, ...g.redBases]) base.troops = 0
  }
  return state
}
function post(id: string, x: number, y: number, troops = 100, side: Side = 'red'): Outpost {
  return { id, x, y, troops, side, ready: true, connected: true, buildTimer: 0, buildDuration: 3,
    withdrawalLocked: false, level: 4, range: 4, size: 4 }
}
function command(shot = 1, patch: Partial<BrigadeFireCommand> = {}): BrigadeFireCommand {
  return { type: 'brigade-fire', sector: 1, mode: 'precision', to: { col: 4, row: 10 }, shot, commandId: `test-shot:${shot}`, ...patch }
}

test('commander-only role, coordinates and shot ID reject without changing gameplay', () => {
  const s = make(), before = JSON.stringify(s)
  for (const seat of [{ side: 'blue' as const, sector: 0 }, { side: 'red' as const, sector: 1 }]) {
    assert.equal(applyBrigadeArtilleryCommand(s, seat, command()), 'Команда доступна комбригу')
  }
  for (const c of [command(0), command(1, { sector: 99 }), command(1, { to: { col: -1, row: 5 } }),
    command(1, { mode: 'other' as never }), command(1, { commandId: '' }), command(1, { to: { col: 1.5, row: 2 } })]) {
    assert.ok(applyBrigadeArtilleryCommand(s, commander, c))
  }
  assert.equal(JSON.stringify(s), before)
})

test('precision hits a single actual district cell and counts damage once separately from local gun', () => {
  const s = make(), g = s.sectors[1].game
  const target = post('target', 4, 10), neighbor = post('neighbor', 5, 10)
  g.outposts.push(target, neighbor)
  const local = structuredClone(summarizeArtillery(g))
  const losses: number[] = []
  observeTroops(g, e => { if (e.type === 'loss') losses.push(e.before - e.after) })
  assert.equal(applyBrigadeArtilleryCommand(s, commander, command()), null)
  const event = s.brigadeArtillery!.events[0]
  assert.equal(event.cells.length, 1)
  assert.ok(event.cells[0].rolledDamage >= 9 && event.cells[0].rolledDamage <= 17)
  const expected = event.cells[0].rolledDamage * getArtilleryDamageTakenMultiplier(g.match.mapId, 4, 10)
  assert.ok(Math.abs(target.troops - (100 - expected)) < 1e-8)
  assert.equal(neighbor.troops, 100)
  assert.equal(g.stats.casualties.red, event.troopCasualties)
  assert.deepEqual(losses, [event.troopCasualties])
  assert.deepEqual(summarizeArtillery(g), local)
  assert.equal(s.brigadeArtillery!.sides.blue.shotsFired, 1)
  assert.equal(s.recording!.events.filter(e => e.action === 'brigade-strike').length, 1)
})

test('cross independently rolls five orthogonal cells, never diagonal, and clips map edge', () => {
  const s = make(), g = s.sectors[1].game
  for (const cell of brigadeArtilleryFootprint({ col: 4, row: 10 }, 'cross')) g.outposts.push(post(`${cell.col}:${cell.row}`, cell.col, cell.row))
  const diagonal = post('diagonal', 5, 11); g.outposts.push(diagonal)
  assert.equal(applyBrigadeArtilleryCommand(s, commander, command(1, { mode: 'cross' })), null)
  const event = s.brigadeArtillery!.events[0]
  assert.equal(event.cells.length, 5)
  assert.ok(event.cells.every(cell => cell.rolledDamage >= 1 && cell.rolledDamage <= 7 && cell.troopCasualties > 0))
  assert.equal(diagonal.troops, 100)
  assert.equal(event.troopCasualties, event.cells.reduce((n, cell) => n + cell.troopCasualties, 0))
  assert.deepEqual(brigadeArtilleryFootprint({ col: 0, row: 0 }, 'cross'), [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 0, row: 1 }])
})

test('both modes share exactly fifteen game-seconds of cooldown; sides are independent', () => {
  const s = make()
  assert.equal(applyBrigadeArtilleryCommand(s, commander, command()), null)
  assert.equal(brigadeArtilleryReadyIn(s, 'blue'), 15)
  assert.equal(brigadeArtilleryReadyIn(s, 'red'), 0)
  s.time = 14.999
  assert.equal(applyBrigadeArtilleryCommand(s, commander, command(2, { mode: 'cross' })), 'Бригадная артиллерия перезаряжается')
  assert.equal(applyBrigadeArtilleryCommand(s, { side: 'red', sector: -1 }, command()), null)
  s.time = 15 - 1e-10
  assert.equal(brigadeArtilleryReadyIn(s, 'blue'), 0)
  s.time = 15
  assert.equal(applyBrigadeArtilleryCommand(s, commander, command(2, { mode: 'cross' })), null)
  assert.equal(s.brigadeArtillery!.sides.blue.readyAt, 30)
  assert.ok(Math.abs(s.brigadeArtillery!.sides.red.readyAt - 29.999) < 1e-8)
})

test('retries, stale shots after bounded history, and reload from JSON cannot duplicate damage', () => {
  const s = make()
  assert.equal(applyBrigadeArtilleryCommand(s, commander, command()), null)
  const restored = JSON.parse(JSON.stringify(s)) as typeof s
  restored.time = 15
  assert.equal(applyBrigadeArtilleryCommand(restored, commander, command()), 'Приказ уже выполнен')
  for (let shot = 2; shot <= 70; shot++) {
    restored.time = 15 * (shot - 1)
    assert.equal(applyBrigadeArtilleryCommand(restored, commander, command(shot)), null)
  }
  restored.time += 15
  assert.equal(restored.brigadeArtillery!.events.length, 64)
  assert.equal(restored.brigadeArtillery!.recentCommands.length, 64)
  assert.equal(applyBrigadeArtilleryCommand(restored, commander, command()), 'Приказ уже выполнен')
  assert.equal(restored.brigadeArtillery!.sides.blue.shotsFired, 70)
  assert.equal(restored.recording!.events.filter(e => e.action === 'brigade-strike').length, 70)
})

test('the accepted shot ordinal and seed determine damage, not a rerollable client UUID', () => {
  const a = make(), b = make()
  a.sectors[1].game.outposts.push(post('target', 4, 10)); b.sectors[1].game.outposts.push(post('target', 4, 10))
  applyBrigadeArtilleryCommand(a, commander, command())
  applyBrigadeArtilleryCommand(b, commander, command(1, { commandId: 'different-client-id' }))
  assert.deepEqual(a.brigadeArtillery!.events[0].cells, b.brigadeArtillery!.events[0].cells)
  assert.deepEqual(a.sectors[1].game.stats.casualties, b.sectors[1].game.stats.casualties)
})

test('hidden impact is recorded for AAR without revealing casualties on live HUD', () => {
  const s = make(), g = s.sectors[1].game
  g.outposts.push(post('unseen', 4, 10, 2))
  applyBrigadeArtilleryCommand(s, commander, command())
  assert.equal(s.brigadeArtillery!.events[0].troopCasualties, 2)
  assert.equal(s.brigadeArtillery!.events[0].confirmedTroopCasualties, 0)
  assert.equal(brigadeArtilleryLiveMetrics(s, 'blue').casualties, 0)
  assert.ok(g.damageNumbers.every(d => !d.visibleTo.includes('blue')))
  assert.equal(s.brigadeArtillery!.events[0].cells[0].impacts[0].targetId, 'unseen')
})

test('overkill never creates casualties; destroyed local gun belongs to brigade contribution only', () => {
  const s = make(), g = s.sectors[1].game
  const gun = g.redArt; gun.x = 4; gun.y = 10; gun.hp = 1
  applyBrigadeArtilleryCommand(s, commander, command())
  assert.equal(gun.hp, 0)
  assert.equal(gun.neutralizedBy, 'shell')
  assert.equal(s.brigadeArtillery!.sides.blue.gunDamage, 1)
  assert.equal(s.brigadeArtillery!.sides.blue.enemyGunsDestroyed, 1)
  assert.equal(g.stats.artillery!.blue.enemyGunsDestroyedByShells, 0)
  assert.equal(g.stats.artillery!.red.ownGunsLost, 1)
  assert.equal(g.stats.casualties.red, 0)
  s.time = 15; applyBrigadeArtilleryCommand(s, commander, command(2))
  assert.equal(s.brigadeArtillery!.sides.blue.enemyGunsDestroyed, 1)
})

test('AI waits for observed targets and hidden extra troops do not change its decision', () => {
  const s = make(), g = s.sectors[1].game
  assert.equal(chooseBrigadeArtilleryTarget(s, 'blue'), null)
  g.outposts.push(post('hidden', 4, 10, 100))
  assert.equal(chooseBrigadeArtilleryTarget(s, 'blue'), null)
  g.outposts.push(post('observer', 4, 12, 50, 'blue'))
  const decision = chooseBrigadeArtilleryTarget(s, 'blue')
  assert.ok(decision)
  g.outposts.push(post('another-hidden', 1, 0, 900))
  assert.deepEqual(chooseBrigadeArtilleryTarget(s, 'blue'), decision)
  assert.equal(applyBrigadeArtilleryCommand(s, commander, decision!), null)
  assert.equal(chooseBrigadeArtilleryTarget(s, 'blue'), null)
})

test('old snapshot lazily receives independent battery state and readiness reads are pure', () => {
  const s = make(); delete s.brigadeArtillery
  const before = JSON.stringify(s)
  assert.equal(brigadeArtilleryReadyIn(s, 'blue'), 0)
  assert.equal(nextBrigadeArtilleryShot(s, 'blue'), 1)
  assert.equal(JSON.stringify(s), before)
  const blue = s.sectors[1].game.blueArt
  const state = ensureBrigadeArtillery(s)
  assert.equal(ensureBrigadeArtillery(s), state)
  assert.equal(s.sectors[1].game.blueArt, blue)
  assert.equal(state.sides.blue.shotsFired, 0)
})

test('first accepted impact records pre-hit strength when restoring without recording observers', () => {
  const s = make(), g = s.sectors[1].game
  g.outposts.push(post('first-target', 4, 10, 100)); delete s.recording
  assert.equal(applyBrigadeArtilleryCommand(s, commander, command()), null)
  assert.equal(s.recording!.sectors.red[1].start, 100)
  assert.ok(s.recording!.events.some(e => e.kind === 'force' && e.action === 'loss' && e.entityId === 'first-target'))
})

test('server command boundary enforces commander role and bounded typed fire request', () => {
  assert.equal(validBrigadeCommand(command(), commander, 3), true)
  for (const patch of [{ shot: NaN }, { shot: Infinity }, { shot: -1 }, { shot: 1.5 }, { sector: 3 },
    { mode: 'invalid' }, { commandId: 'a'.repeat(97) }, { to: { col: 10, row: 2 } }]) {
    assert.equal(validBrigadeCommand({ ...command(), ...patch }, commander, 3), false)
  }
  assert.equal(validBrigadeCommand(command(), { side: 'blue', sector: 1 }, 3), false)
})

test('snapshot boundary preserves old rooms and rejects corrupt counters, duplicate cells and impossible attribution', () => {
  const legacy = make()
  assert.equal(validBrigadeSnapshot(legacy, legacy.config), true)
  const s = createBrigade(config)
  assert.equal(validBrigadeSnapshot(s, s.config), true)
  const missing = structuredClone(s); delete missing.brigadeArtillery
  assert.equal(validBrigadeSnapshot(missing, missing.config), false)
  s.sectors[1].game.outposts.push(post('target', 4, 10))
  assert.equal(applyBrigadeArtilleryCommand(s, commander, command(1, { mode: 'cross' })), null)
  assert.equal(validBrigadeSnapshot(s, s.config), true)
  const mutate = (edit: (a: BrigadeArtilleryState) => void) => {
    const copy = structuredClone(s.brigadeArtillery!); edit(copy)
    assert.equal(validBrigadeArtilleryState(copy, s.config.count, s.time), false)
  }
  mutate(a => { a.sides.blue.readyAt = Infinity })
  mutate(a => { a.sides.blue.readyAt = 15.1 })
  mutate(a => { a.sides.blue.shotsResolved = 2 })
  mutate(a => { a.sides.blue.confirmedTroopCasualties = a.sides.blue.troopCasualties + 1 })
  mutate(a => { a.events[0].cells[1] = structuredClone(a.events[0].cells[0]) })
  mutate(a => { a.events[0].troopCasualties += 1 })
  mutate(a => { a.events.push(structuredClone(a.events[0])) })
  mutate(a => { a.recentCommands.push(structuredClone(a.recentCommands[0])) })
})
