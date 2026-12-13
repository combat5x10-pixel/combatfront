import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import { CONFIG } from '../src/core/mechanics/mechanic1/config'
import { canSideObserveCell, fireArtillery, moveArtillery } from '../src/core/mechanics/mechanic1/update'
import { getArtilleryDamageTakenMultiplier } from '../src/core/maps/terrain'
import type { GameState } from '../src/core/mechanics/mechanic1/game-types'

function advance(state: GameState, seconds: number): void {
  for (let tick = 0; tick < Math.ceil(seconds / 0.05); tick++) mechanic1.update(state, 0.05)
}

for (const mapId of ['flat-v1', 'valley-v1'] as const) {
  for (const side of ['blue', 'red'] as const) {
    const otherSide = side === 'blue' ? 'red' : 'blue'
    const match = createMatchConfig(mapId, side, 12345)

    test(`${mapId}/${side}: drag launches at a distant cell, hits, and reloads`, () => {
      const state = mechanic1.init(side, { match })
      const art = side === 'blue' ? state.blueArt : state.redArt
      const target = (side === 'blue' ? state.redBases : state.blueBases)[3]
      assert.equal(canSideObserveCell(state, side, target.x, target.y), false)

      // Go through the same portrait grid conversion and input as a phone.
      const worldY = (row: number) => 108 + ((side === 'red' ? 19 - row : row) + 0.5) * 54
      const from = mechanic1.worldToGrid((art.x + 0.5) * 54, worldY(art.y), 540, 1188, side)
      const to = mechanic1.worldToGrid((target.x + 0.5) * 54, worldY(target.y), 540, 1188, side)
      const action = mechanic1.handleDrag(state, from, to)
      assert.equal(action?.type, 'artillery')
      assert.equal(state.projectiles.length, 1)
      const projectile = state.projectiles[0]
      const before = target.troops
      assert.equal(fireArtillery(state, side, target.x, target.y), false, 'reload prevents a second shot')
      assert.equal(state.projectiles.length, 1)

      advance(state, 4)
      assert.equal(state.projectiles.length, 0, 'shell reaches the target')
      assert.equal(target.troops, before - projectile.damage * getArtilleryDamageTakenMultiplier(mapId, target.x, target.y))
      advance(state, CONFIG.artilleryReload - 4 + 0.1)
      assert.equal(fireArtillery(state, side, target.x, target.y), true, 'firing resumes after reload')
    })

    test(`${mapId}/${side}: guest command launches on host and survives a checkpoint`, () => {
      const guest = mechanic1.init(side, { match: { ...match, hostSide: otherSide } })
      const host = mechanic1.init(otherSide, { match: guest.match })
      const art = side === 'blue' ? guest.blueArt : guest.redArt
      const target = (side === 'blue' ? guest.redBases : guest.blueBases)[3]
      const draft = structuredClone(guest)
      const action = mechanic1.handleDrag(draft, { col: art.x, row: art.y }, { col: target.x, row: target.y })
      assert.ok(action)
      assert.equal(guest.projectiles.length, 0, 'guest waits for host authority')
      const move = mechanic1.encodeMove(action, side, { sideSeq: 1, issuedTick: 0 })
      move.id = 'artillery-regression-command'
      mechanic1.applyOpponentMove(host, move)
      assert.equal(host.projectiles.length, 1)
      mechanic1.applyOpponentMove(host, move)
      assert.equal(host.projectiles.length, 1, 'reload also guards received commands')
      mechanic1.hydrateSnapshot!(guest, mechanic1.createSnapshot!(host), side)
      assert.deepEqual(guest.projectiles, host.projectiles)
      advance(host, 4)
      advance(guest, 4)
      assert.deepEqual(guest.blueBases, host.blueBases)
      assert.deepEqual(guest.redBases, host.redBases)
    })

    test(`${mapId}/${side}: suppression, movement and redeployment still block fire`, () => {
      const state = mechanic1.init(side, { match })
      const art = side === 'blue' ? state.blueArt : state.redArt
      const target = { col: 0, row: 10 }
      art.suppressed = true
      assert.equal(fireArtillery(state, side, target.col, target.row), false)
      art.suppressed = false
      art.redeployTimer = 3
      assert.equal(fireArtillery(state, side, target.col, target.row), false)
      advance(state, 3.1)
      moveArtillery(state, side, art.x === 9 ? 8 : art.x + 1, art.y)
      assert.equal(fireArtillery(state, side, target.col, target.row), false)
      advance(state, 1)
      assert.equal(fireArtillery(state, side, target.col, target.row), true)
      assert.equal(state.projectiles.length, 1)
    })
  }
}

test('coordinate fire does not reveal hidden artillery', () => {
  const state = mechanic1.init('blue')
  assert.equal(state.redArt.visible, false)
  assert.equal(fireArtillery(state, 'blue', state.redArt.x, state.redArt.y), true)
  assert.equal(state.redArt.visible, false)
})

test('invalid target cells never launch or consume reload', () => {
  const state = mechanic1.init('blue')
  for (const [x, y] of [[-1, 5], [10, 5], [5, -1], [5, 20], [0.5, 2], [NaN, 2]]) {
    assert.equal(fireArtillery(state, 'blue', x, y), false)
  }
  assert.equal(state.projectiles.length, 0)
  assert.equal(state.blueArtReload, 0)
})
