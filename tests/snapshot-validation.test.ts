import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import {
  createGameSnapshot,
  hydrateGameSnapshot,
  isValidGameSnapshot,
  SNAPSHOT_LIMITS,
} from '../src/core/mechanics/mechanic1/snapshot'
import { parseGameCheckpoint } from '../src/firebase/syncValidation'
import type { GameState } from '../src/core/mechanics/mechanic1/game-types'

const NOW = 1_750_000_000_000

function validSnapshot(): GameState {
  const state = initGameState('blue', {
    match: createMatchConfig('flat-v1', 'blue', 12_345),
  })
  state.tick = 17
  state.time = 0.85
  state.gameTime = 0.85
  state.blueArtReload = 3.5
  state.stats.casualties.red = 1.25
  return createGameSnapshot(state)
}

function validCheckpoint() {
  const state = validSnapshot()
  return {
    tick: state.tick,
    lastMoveKey: '-Nxy_123456789',
    lastSideSeq: { blue: 4, red: 7 },
    state,
    updatedAt: NOW,
  }
}

test('a bounded mechanic1 snapshot hydrates while preserving viewer-local state', () => {
  const target = initGameState('red', {
    match: createMatchConfig('flat-v1', 'blue', 12_345),
  })
  target.troopPercent = 25
  target.dragFrom = { col: 2, row: 3 }
  target.damageNumbers = [{
    x: 2,
    y: 3,
    originX: 2,
    originY: 3,
    visibleTo: ['red'],
    value: 4,
    alpha: 0.5,
  }]

  assert.equal(hydrateGameSnapshot(target, validSnapshot(), 'red'), true)
  assert.equal(target.tick, 17)
  assert.equal(target.mySide, 'red')
  assert.equal(target.troopPercent, 25)
  assert.deepEqual(target.dragFrom, { col: 2, row: 3 })
  assert.equal(target.damageNumbers.length, 1)
})

test('Firebase-omitted empty arrays and null children regain their canonical shape', () => {
  const wire = structuredClone(validSnapshot()) as unknown as Record<string, unknown>
  delete wire.outposts
  delete wire.columns
  delete wire.projectiles
  delete wire.damageNumbers
  delete wire.combatFlashes
  delete wire.winner
  delete wire.endReason
  const blueArt = wire.blueArt as Record<string, unknown>
  const redArt = wire.redArt as Record<string, unknown>
  delete blueArt.targetX
  delete blueArt.targetY
  delete blueArt.neutralizedBy
  delete redArt.targetX
  delete redArt.targetY
  delete redArt.neutralizedBy

  const target = initGameState('red', {
    match: createMatchConfig('flat-v1', 'blue', 12_345),
  })
  assert.equal(isValidGameSnapshot(wire), true)
  assert.equal(hydrateGameSnapshot(target, wire, 'red'), true)
  assert.deepEqual(target.outposts, [])
  assert.deepEqual(target.columns, [])
  assert.deepEqual(target.projectiles, [])
  assert.equal(target.blueArt.targetX, null)
  assert.equal(target.redArt.neutralizedBy, null)
})

test('malformed snapshots are rejected atomically before target mutation', () => {
  const source = validSnapshot()
  const malformed: unknown[] = [
    { ...source, time: Number.NaN },
    { ...source, gameTime: SNAPSHOT_LIMITS.seconds + 1 },
    { ...source, blueArtReload: Number.POSITIVE_INFINITY },
    { ...source, stats: { ...source.stats, casualties: { blue: -1, red: 0 } } },
    { ...source, blueBases: source.blueBases.slice(0, 3) },
    { ...source, redBases: source.redBases.map((base, index) => (
      index === 0 ? { ...base, side: 'blue' } : base
    )) },
    { ...source, blueArt: { ...source.blueArt, x: -1 } },
    { ...source, redArt: { ...source.redArt, neutralizedBy: 'network' } },
    { ...source, outposts: [{ id: 'bad', side: 'green', x: 1, y: 1, troops: 1 }] },
    { ...source, columns: Array.from({ length: SNAPSHOT_LIMITS.columns + 1 }, () => null) },
    {
      ...source,
      projectiles: [{
        id: 'projectile', side: 'blue', x: 0, y: 19, tx: 2, ty: 3,
        targetType: 'unknown', arrived: false, damage: 5,
      }],
    },
    { ...source, match: { ...source.match, rulesRevision: source.match.rulesRevision + 1 } },
    { ...source, unexpected: { nested: new Array(100).fill('payload') } },
  ]

  for (const candidate of malformed) {
    const target = initGameState('red', {
      match: createMatchConfig('flat-v1', 'blue', 12_345),
    })
    target.tick = 9
    target.troopPercent = 50
    const before = structuredClone(target)
    assert.equal(isValidGameSnapshot(candidate), false)
    assert.equal(hydrateGameSnapshot(target, candidate, 'red'), false)
    assert.deepEqual(target, before)
  }
})

test('checkpoint metadata is narrowed and missing Firebase nulls normalize safely', () => {
  const checkpoint = validCheckpoint()
  assert.deepEqual(parseGameCheckpoint(checkpoint), checkpoint)

  const withoutMoveKey = { ...checkpoint, lastMoveKey: undefined }
  const parsed = parseGameCheckpoint(withoutMoveKey)
  assert.ok(parsed)
  assert.equal(parsed.lastMoveKey, null)
  assert.notEqual(parsed.lastSideSeq, checkpoint.lastSideSeq)
})

test('malformed checkpoint metadata and state never cross the sync boundary', () => {
  const checkpoint = validCheckpoint()
  const malformed: unknown[] = [
    { ...checkpoint, tick: Number.NaN },
    { ...checkpoint, tick: -1 },
    { ...checkpoint, tick: checkpoint.tick + 1 },
    { ...checkpoint, tick: SNAPSHOT_LIMITS.tick + 1 },
    { ...checkpoint, updatedAt: Number.POSITIVE_INFINITY },
    { ...checkpoint, lastMoveKey: 42 },
    { ...checkpoint, lastMoveKey: 'invalid/key' },
    { ...checkpoint, lastMoveKey: 'x'.repeat(129) },
    { ...checkpoint, lastSideSeq: { blue: -1, red: 0 } },
    { ...checkpoint, lastSideSeq: { blue: 1.5, red: 0 } },
    { ...checkpoint, lastSideSeq: { blue: SNAPSHOT_LIMITS.entitySequence + 1, red: 0 } },
    { ...checkpoint, state: { ...checkpoint.state, tick: Number.NaN } },
    { ...checkpoint, extra: true },
  ]

  for (const candidate of malformed) assert.equal(parseGameCheckpoint(candidate), null)
})
