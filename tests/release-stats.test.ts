import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import { getRankProgress } from '../src/core/ranks'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import { fireArtillery } from '../src/core/mechanics/mechanic1/update'
import { getArtilleryDamageTakenMultiplier } from '../src/core/maps/terrain'
import type { GameState } from '../src/core/mechanics/mechanic1/game-types'

function advance(state: GameState, seconds: number): void {
  for (let tick = 0; tick < Math.ceil(seconds / 0.05); tick++) mechanic1.update(state, 0.05)
}

test('career ranks change at every approved victory threshold', () => {
  const cases = [
    [0, 'Комбат'], [9, 'Комбат'], [10, 'Комбриг'], [19, 'Комбриг'],
    [20, 'Комполка'], [30, 'Комдив'], [40, 'Комкор'],
    [50, 'Командующий сектором'], [70, 'Командующий армией'], [100, 'Главком'],
  ] as const
  for (const [victories, title] of cases) assert.equal(getRankProgress(victories).current.title, title)
})

for (const mapId of ['flat-v1', 'valley-v1'] as const) {
  for (const side of ['blue', 'red'] as const) {
    for (let scenario = 1; scenario <= 25; scenario++) {
      test(`casualty scenario ${mapId}/${side}/${scenario}`, () => {
        const state = mechanic1.init(side, { match: createMatchConfig(mapId, side, scenario * 7919) })
        const targetSide = side === 'blue' ? 'red' : 'blue'
        const target = (side === 'blue' ? state.redBases : state.blueBases)[3]
        const before = target.troops
        assert.equal(fireArtillery(state, side, target.x, target.y), true)
        const rawDamage = state.projectiles[0].damage
          * getArtilleryDamageTakenMultiplier(mapId, target.x, target.y)
        advance(state, 4)
        const actual = before - target.troops
        assert.ok(Math.abs(actual - rawDamage) < 1e-8)
        assert.ok(Math.abs(state.stats.casualties[targetSide] - actual) < 1e-8)
        assert.equal(state.stats.casualties[side], 0)
      })
    }
  }
}

test('checkpoint gives the guest canonical casualty totals', () => {
  const match = createMatchConfig('flat-v1', 'blue', 42)
  const host = mechanic1.init('blue', { match })
  const guest = mechanic1.init('red', { match })
  const target = host.redBases[3]
  fireArtillery(host, 'blue', target.x, target.y)
  advance(host, 4)
  mechanic1.hydrateSnapshot!(guest, mechanic1.createSnapshot!(host), 'red')
  assert.deepEqual(guest.stats.casualties, host.stats.casualties)
})
