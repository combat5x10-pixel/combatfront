import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import type { GameState, Side } from '../src/core/mechanics/mechanic1/game-types'
import { deployTroops, fireArtillery, moveArtillery } from '../src/core/mechanics/mechanic1/update'

function issueScenarioOrders(state: GameState, scenario: number, tick: number): void {
  const lane = scenario % 10
  const secondLane = (scenario * 7 + 3) % 10
  if (tick === 0) {
    const blue = state.blueBases[scenario % state.blueBases.length]
    const red = state.redBases[(scenario + 1) % state.redBases.length]
    deployTroops(state, blue.x, blue.y, lane, 11 + (scenario % 3), 'blue', 75)
    deployTroops(state, red.x, red.y, secondLane, 8 - (scenario % 3), 'red', 75)
  }
  if (tick === 40) {
    fireArtillery(state, 'blue', secondLane, 8 - (scenario % 3))
    fireArtillery(state, 'red', lane, 11 + (scenario % 3))
  }
  if (tick === 100) {
    const blue = state.blueBases[(scenario + 2) % state.blueBases.length]
    const red = state.redBases[(scenario + 3) % state.redBases.length]
    deployTroops(state, blue.x, blue.y, secondLane, 10, 'blue', 50)
    deployTroops(state, red.x, red.y, lane, 9, 'red', 50)
  }
  if (tick === 150) {
    moveArtillery(state, 'blue', scenario % 2 === 0 ? 0 : 9, 18)
    moveArtillery(state, 'red', scenario % 2 === 0 ? 9 : 0, 1)
  }
  if (tick === 260) {
    const bluePosition = state.outposts.find(item => item.side === 'blue' && item.ready && item.troops > 1)
    const redPosition = state.outposts.find(item => item.side === 'red' && item.ready && item.troops > 1)
    if (bluePosition) deployTroops(state, bluePosition.x, bluePosition.y, secondLane, 9, 'blue', 25)
    if (redPosition) deployTroops(state, redPosition.x, redPosition.y, lane, 10, 'red', 25)
  }
}

function verifyFiniteState(state: GameState): void {
  const forces = [...state.blueBases, ...state.redBases, ...state.outposts, ...state.columns]
  for (const force of forces) {
    assert.ok(Number.isFinite(force.x) && Number.isFinite(force.y))
    assert.ok(Number.isFinite(force.troops) && force.troops >= 0)
  }
  for (const artillery of [state.blueArt, state.redArt]) {
    assert.ok(Number.isFinite(artillery.x) && Number.isFinite(artillery.y))
    assert.ok(Number.isFinite(artillery.hp) && artillery.hp >= 0 && artillery.hp <= 9)
  }
  for (const side of ['blue', 'red'] as Side[]) {
    assert.ok(Number.isFinite(state.stats.casualties[side]))
    assert.ok(state.stats.casualties[side] >= 0)
  }
}

test('one hundred deterministic battle scenarios remain stable and finite', () => {
  for (let scenario = 0; scenario < 100; scenario++) {
    const mapId = scenario % 2 === 0 ? 'flat-v1' : 'valley-v1'
    const match = createMatchConfig(mapId, 'blue', 50_000 + scenario)
    const first = mechanic1.init('blue', { match })
    const second = mechanic1.init('blue', { match })
    first.stats.gameStartTime = 0
    second.stats.gameStartTime = 0

    for (let tick = 0; tick < 500 && first.phase === 'playing'; tick++) {
      issueScenarioOrders(first, scenario, tick)
      issueScenarioOrders(second, scenario, tick)
      mechanic1.update(first, 0.05)
      mechanic1.update(second, 0.05)
      if (tick % 50 === 0) {
        verifyFiniteState(first)
        assert.deepEqual(mechanic1.createSnapshot!(second), mechanic1.createSnapshot!(first))
      }
    }

    verifyFiniteState(first)
    assert.deepEqual(mechanic1.createSnapshot!(second), mechanic1.createSnapshot!(first))
  }
})
