import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PROTOCOL_REVISION, RULES_REVISION } from '../src/core/types'
import { getMapDefinition } from '../src/core/maps/catalog'
import {
  normalizeBattleRecord,
  normalizeBattleRecordCollection,
  normalizeReplayRecording,
  RUNTIME_VALIDATION_LIMITS,
} from '../src/game/runtimeValidation'
import { replayFrameStateHash } from '../src/game/replayChunks'
import type { ReplayFrame } from '../src/types'

function battle(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'battle-1',
    roomCode: 'ROOM-1',
    side: 'blue',
    opponentName: 'Opponent',
    mapId: 'flat-v1',
    outcome: 'victory',
    reason: 'destroyed',
    ownLosses: 10,
    enemyLosses: 20,
    durationSeconds: 120,
    finishedAt: 1_750_000_000_000,
    replayAvailable: true,
    ...overrides,
  }
}

function frame(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tick: 0,
    seconds: 0,
    forces: [],
    artillery: [],
    ...overrides,
  }
}

function replay(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    revision: 2,
    authoritative: true,
    mapId: 'flat-v1',
    tickMs: 50,
    durationSeconds: 30,
    blueNickname: 'Blue',
    redNickname: 'Red',
    frames: [frame()],
    protocolRevision: PROTOCOL_REVISION,
    rulesRevision: RULES_REVISION,
    mapRevision: getMapDefinition('flat-v1').revision,
    ...overrides,
  }
}

test('battle records are rebuilt from whitelisted fields and retain legacy online semantics', () => {
  const normalized = normalizeBattleRecord(battle({
    id: '  battle-1\u0000  ',
    opponentName: `  Командир\u0007${'x'.repeat(100)}  `,
    ownLosses: -20,
    enemyLosses: RUNTIME_VALIDATION_LIMITS.magnitude + 1,
    durationSeconds: -5,
    finishedAt: 100.6,
    difficulty: 'exam',
    injectedAdminFlag: true,
  }))

  assert.ok(normalized)
  assert.equal(normalized.id, 'battle-1')
  assert.equal(normalized.mode, 'online')
  assert.equal(normalized.ownLosses, 0)
  assert.equal(normalized.enemyLosses, RUNTIME_VALIDATION_LIMITS.magnitude)
  assert.equal(normalized.durationSeconds, 0)
  assert.equal(normalized.finishedAt, 101)
  assert.equal(normalized.opponentName.length, RUNTIME_VALIDATION_LIMITS.nicknameLength)
  assert.equal(normalized.opponentName.includes('\u0007'), false)
  assert.equal('difficulty' in normalized, false)
  assert.equal('injectedAdminFlag' in normalized, false)
})

test('battle record enums, finite values, maps and replay revisions are strict', () => {
  for (const overrides of [
    { side: 'spectator' },
    { mapId: 'future-map' },
    { outcome: 'win' },
    { reason: 'timeout' },
    { mode: 'ranked' },
    { ownLosses: Number.NaN },
    { enemyLosses: Number.POSITIVE_INFINITY },
    { durationSeconds: '120' },
    { replayAvailable: 1 },
    { replayRevision: 3 },
  ]) {
    assert.equal(normalizeBattleRecord(battle(overrides)), null)
  }
})

test('training difficulty is whitelisted and record collections drop invalid and duplicate data', () => {
  const source: Record<string, unknown> = {
    one: battle({ id: 'same', mode: 'training', difficulty: 'adaptive' }),
    two: battle({ id: 'same', opponentName: 'replacement' }),
    invalid: battle({ id: '__proto__' }),
    malformed: { id: 'partial' },
  }
  const normalized = normalizeBattleRecordCollection(source)

  assert.deepEqual(Object.keys(normalized), ['same'])
  assert.equal(normalized.same.mode, 'training')
  assert.equal(normalized.same.difficulty, 'adaptive')
  assert.equal(normalized.same.opponentName, 'Opponent')
  assert.equal(Object.getPrototypeOf(normalized), Object.prototype)
})

test('revision-1 replay remains readable and malformed nested data is stripped or clamped', () => {
  const longNote = `Приказ\u0000${'z'.repeat(300)}`
  const normalized = normalizeReplayRecording(replay({
    revision: 1,
    authoritative: 'yes',
    protocolRevision: undefined,
    rulesRevision: undefined,
    mapRevision: 1,
    blueNickname: '',
    redNickname: null,
    rootInjection: { trusted: true },
    frames: [frame({
      tick: 2.6,
      seconds: -4,
      stateHash: 'NOT-A-HASH',
      forces: [
        {
          id: 'unit-1', side: 'blue', x: -9, y: 200, troops: -3, kind: 'column',
          ready: 'yes', targetX: 5, path: [
            { col: -5, row: 300 },
            { col: -5, row: 300 },
            { col: 2.4, row: 3.6 },
            { col: Number.NaN, row: 2 },
          ],
          hiddenPower: 99,
        },
        { side: 'green', x: 1, y: 1, troops: 5, kind: 'base' },
        { side: 'red', x: 1, y: 1, troops: 5, kind: 'unknown' },
      ],
      artillery: [
        {
          id: 'art-1', side: 'red', x: 99, y: -2, hp: 12,
          targetX: null, targetY: null, moving: true, extra: 'removed',
        },
        { side: 'green', x: 1, y: 1, hp: 1 },
      ],
      projectiles: [
        { id: 'shell-1', side: 'blue', x: -2, y: 4, tx: 500, ty: 500 },
        { id: 'shell-2', side: 'green', x: 2, y: 2, tx: 2, ty: 2 },
      ],
      visibleCells: {
        blue: ['0,0', '0,0', '9,19', '10,19', 'bad', 4],
        green: ['1,1'],
      },
      casualties: { blue: -5, red: RUNTIME_VALIDATION_LIMITS.magnitude + 5 },
      frameInjection: true,
    })],
    events: [
      {
        id: 'event-1', tick: 2.6, seconds: -1, type: 'command', side: 'green',
        from: { col: -10, row: 500 }, to: { col: 3.6, row: 4.4 }, percentage: 250,
        amount: -5, accepted: 'true', action: 'delete-account', note: longNote,
        eventInjection: true,
      },
      { id: 'event-bad', tick: 1, seconds: 1, type: 'future-event' },
    ],
  }))

  assert.ok(normalized)
  assert.equal(normalized.revision, 1)
  assert.equal(normalized.authoritative, false)
  assert.equal(normalized.blueNickname, 'Синий')
  assert.equal(normalized.redNickname, 'Красный')
  assert.equal('rootInjection' in normalized, false)
  assert.equal(normalized.frames.length, 1)

  const normalizedFrame = normalized.frames[0]
  assert.equal(normalizedFrame.tick, 3)
  assert.equal(normalizedFrame.seconds, 0)
  assert.equal('stateHash' in normalizedFrame, false)
  assert.equal(normalizedFrame.forces.length, 1)
  assert.deepEqual(normalizedFrame.forces[0], {
    id: 'unit-1', side: 'blue', x: 0, y: 19, troops: 0, kind: 'column',
    path: [{ col: 0, row: 19 }, { col: 2, row: 4 }],
  })
  assert.deepEqual(normalizedFrame.artillery, [{
    id: 'art-1', side: 'red', x: 9, y: 0, hp: 12, moving: true,
    targetX: null, targetY: null,
  }])
  assert.deepEqual(normalizedFrame.projectiles, [
    { id: 'shell-1', side: 'blue', x: 0, y: 4, tx: 9, ty: 19 },
  ])
  assert.deepEqual(normalizedFrame.visibleCells, { blue: ['0,0', '9,19'] })
  assert.deepEqual(normalizedFrame.casualties, {
    blue: 0,
    red: RUNTIME_VALIDATION_LIMITS.magnitude,
  })
  assert.equal('frameInjection' in normalizedFrame, false)

  assert.equal(normalized.events?.length, 1)
  const event = normalized.events?.[0]
  assert.ok(event)
  assert.equal(event.tick, 3)
  assert.equal(event.seconds, 0)
  assert.deepEqual(event.from, { col: 0, row: 19 })
  assert.deepEqual(event.to, { col: 4, row: 4 })
  assert.equal(event.percentage, 100)
  assert.equal(event.amount, 0)
  assert.equal(event.note?.length, RUNTIME_VALIDATION_LIMITS.noteLength)
  assert.equal('side' in event, false)
  assert.equal('accepted' in event, false)
  assert.equal('action' in event, false)
  assert.equal('eventInjection' in event, false)
})

test('replay frames and events are bounded, deduplicated and put in deterministic order', () => {
  const oversizedPath = Array.from(
    { length: RUNTIME_VALIDATION_LIMITS.pathCells + 10 },
    (_, index) => ({ col: index % 2, row: index % 3 }),
  )
  const oversizedForces = Array.from(
    { length: RUNTIME_VALIDATION_LIMITS.forcesPerFrame + 10 },
    (_, index) => ({ id: `unit-${index}`, side: 'blue', x: 1, y: 1, troops: 1, kind: 'column' }),
  )
  oversizedForces[0] = {
    id: 'unit-with-path', side: 'blue', x: 1, y: 1, troops: 1, kind: 'column', path: oversizedPath,
  }
  const hashedFrame = frame({ tick: 10, seconds: 1 })
  hashedFrame.stateHash = replayFrameStateHash(hashedFrame as unknown as ReplayFrame).toUpperCase()
  const normalized = normalizeReplayRecording(replay({
    frames: [
      frame({ tick: 20, seconds: 2 }),
      hashedFrame,
      frame({ tick: 20, seconds: 2.5, forces: oversizedForces }),
    ],
    events: [
      { id: 'later', seq: 2, tick: 20, seconds: 2, type: 'arrival' },
      { id: 'same-tick-b', seq: 2, tick: 10, seconds: 1, type: 'contact' },
      { id: 'same-tick-a', seq: 1, tick: 10, seconds: 1, type: 'command' },
      { id: 'later', seq: 3, tick: 5, seconds: 0.5, type: 'merge' },
    ],
  }))

  assert.ok(normalized)
  assert.deepEqual(normalized.frames.map(item => item.tick), [10, 20])
  assert.equal(normalized.frames[0].stateHash, hashedFrame.stateHash.toLowerCase())
  assert.equal(normalized.frames[1].seconds, 2.5)
  assert.equal(normalized.frames[1].forces.length, RUNTIME_VALIDATION_LIMITS.forcesPerFrame)
  assert.equal(
    normalized.frames[1].forces[0].path?.length,
    RUNTIME_VALIDATION_LIMITS.pathCells,
  )
  assert.deepEqual(normalized.events?.map(item => item.id), [
    'later',
    'same-tick-a',
    'same-tick-b',
  ])
  assert.equal(normalized.events?.[0].tick, 5)
  assert.equal(normalized.events?.[0].type, 'merge')
})

test('unknown maps and unsupported replay, protocol, rules or map revisions are rejected', () => {
  assert.ok(normalizeReplayRecording(replay({
    revision: 1,
    protocolRevision: 1,
    rulesRevision: 1,
    mapRevision: 1,
  })))
  assert.equal(normalizeReplayRecording(replay({ revision: 3 })), null)
  assert.equal(normalizeReplayRecording(replay({ mapId: 'future-map' })), null)
  assert.equal(normalizeReplayRecording(replay({ protocolRevision: PROTOCOL_REVISION + 1 })), null)
  assert.equal(normalizeReplayRecording(replay({ rulesRevision: RULES_REVISION + 1 })), null)
  assert.equal(normalizeReplayRecording(replay({
    mapRevision: getMapDefinition('flat-v1').revision + 1,
  })), null)
  assert.equal(normalizeReplayRecording(replay({ tickMs: Number.NaN })), null)
  assert.equal(normalizeReplayRecording(replay({ durationSeconds: Number.POSITIVE_INFINITY })), null)
  assert.equal(normalizeReplayRecording(replay({ frames: [{ invalid: true }] })), null)
})
