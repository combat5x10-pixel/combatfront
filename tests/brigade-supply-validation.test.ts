import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validBaseSupplyMemory } from '../shared/base-supply.mjs'
import { validBrigadeSnapshot } from '../server/brigade.mjs'
import { createBrigade, applyBrigadeCommand } from '../src/game/brigade/model'
import { advanceBaseSupply } from '../src/core/mechanics/mechanic1/base-supply'
import { tickLogistics } from '../src/game/brigade/logistics'

test('shared supply memory validator rejects future clocks, unknown bases, unsafe credit and extra state', () => {
  const blue = [{ id: 'blue-base' }], red = [{ id: 'red-base' }]
  const valid = { revision: 1, sides: { blue: { at: 2, credit: { 'blue-base': .5 } } } }
  assert.equal(validBaseSupplyMemory(valid, blue, red, 2), true)
  assert.equal(validBaseSupplyMemory({ revision: 1 }, blue, red, 2), true)
  for (const at of [-1, 3, Infinity, NaN])
    assert.equal(validBaseSupplyMemory({ ...valid, sides: { blue: { at, credit: {} } } }, blue, red, 2), false)
  for (const value of [-.1, 1.1, Infinity, NaN, '1'])
    assert.equal(validBaseSupplyMemory({ ...valid, sides: { blue: { at: 2, credit: { 'blue-base': value } } } }, blue, red, 2), false)
  assert.equal(validBaseSupplyMemory({ ...valid, sides: { blue: { at: 2, credit: { 'red-base': .5 } } } }, blue, red, 2), false)
  assert.equal(validBaseSupplyMemory({ ...valid, sides: { stranger: { at: 2, credit: {} } } }, blue, red, 2), false)
  assert.equal(validBaseSupplyMemory({ ...valid, supplyMultiplier: 100 }, blue, red, 2), false)
})

test('new brigade supply queues and canonical arrival journal survive JSON storage and server validation', () => {
  const s = createBrigade({ count: 3, seed: 3, difficulty: 'basic', officers: 'people' })
  assert.equal(applyBrigadeCommand(s, { side: 'blue', sector: -1 }, { type: 'reinforce', from: 1, to: 0, amount: 20 }), null)
  const c = s.convoys[0]; c.elapsed = c.duration
  for (let i = 0; i < 125; i++) {
    s.time += .05
    for (const sec of s.sectors) sec.game.time += .05
    tickLogistics(s, .05)
  }
  assert.ok(s.logisticsArrivals?.length)
  assert.ok(s.sectors[0].game.baseSupply)
  assert.equal(validBrigadeSnapshot(s, s.config), true)
  assert.equal(validBrigadeSnapshot(JSON.parse(JSON.stringify(s)), s.config), true)
  const mutate = (fn: (copy: any) => void) => { const copy = structuredClone(s); fn(copy); assert.equal(validBrigadeSnapshot(copy, s.config), false) }
  mutate(copy => copy.sectors[0].game.baseSupply.sides.blue.at = copy.sectors[0].game.time + 1)
  mutate(copy => copy.sectors[0].game.baseSupply.sides.blue.credit[copy.sectors[0].game.blueBases[0].id] = NaN)
  mutate(copy => copy.convoys[0].arrivedAt = s.time + 1)
  mutate(copy => copy.convoys[0].delivered = Infinity)
  mutate(copy => copy.config.reserveIntakeRules = undefined)
  mutate(copy => delete copy.convoys[0].intake)
  mutate(copy => copy.convoys[0].intake.credit = 1)
  mutate(copy => copy.convoys[0].intake.credit = NaN)
  mutate(copy => copy.convoys[0].intake.size = 0)
  mutate(copy => copy.convoys[0].intake.at = s.time + 1)
  mutate(copy => copy.convoys[0].waiting = 'invented')
  mutate(copy => copy.convoys[0].position = { x: NaN, y: 0 })
  mutate(copy => copy.logisticsArrivals[0].amount = NaN)
  mutate(copy => copy.logisticsArrivals[0].time = s.time + 1)
  mutate(copy => copy.logisticsArrivals.push(copy.logisticsArrivals[0]))
  mutate(copy => copy.logisticsArrivals = Array.from({ length: 257 }, (_, i) => ({ ...copy.logisticsArrivals[0], sequence: i })))
  mutate(copy => copy.logisticsIntents = { 'blue:request-0001': 'x'.repeat(513) })
})

test('legacy brigade rejects new supply memory and empty blocked routes require a real retained position', () => {
  const s = createBrigade({ count: 3, seed: 3, difficulty: 'basic', officers: 'people' }, true)
  assert.equal(validBrigadeSnapshot(s, s.config), true)
  advanceBaseSupply(s.sectors[0].game, 'blue', .05)
  assert.equal(validBrigadeSnapshot(s, s.config), false)
  const current = createBrigade({ count: 3, seed: 3, difficulty: 'basic', officers: 'people' })
  applyBrigadeCommand(current, { side: 'blue', sector: -1 }, { type: 'reinforce', from: 1, to: 0, amount: 20 })
  const c = current.convoys[0]; c.route = []; c.routeBlocked = true; c.position = { x: .2, y: .5 }; c.waiting = 'route'
  assert.equal(validBrigadeSnapshot(current, current.config), true)
  delete c.position
  assert.equal(validBrigadeSnapshot(current, current.config), false)
})
