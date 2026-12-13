import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import { buildRecoveredOnlineReplay } from '../src/game/replayRecovery'
import { normalizeReplayRecording } from '../src/game/runtimeValidation'
import type { ReplayDraft } from '../src/game/replayStore'

function draftAt(seconds: number): ReplayDraft {
  return {
    revision: 2,
    savedAt: 1_000,
    events: [],
    frames: [{
      tick: Math.round(seconds / 0.05),
      seconds,
      forces: [{ id: 'blue-base', side: 'blue', x: 4, y: 17, troops: 60, kind: 'base' }],
      artillery: [
        { id: 'blue-art', side: 'blue', x: 4, y: 19, hp: 9 },
        { id: 'red-art', side: 'red', x: 5, y: 0, hp: 7 },
      ],
      casualties: { blue: 2, red: 3 },
    }],
  }
}

test('crash recovery exposes its unobserved interval instead of inventing movement', () => {
  const draft = draftAt(12)
  const recording = buildRecoveredOnlineReplay(draft, {
    config: createMatchConfig('flat-v1', 'blue', 44),
    summary: {
      authoritative: true,
      mapId: 'flat-v1',
      durationSeconds: 28,
      blueLosses: 8,
      redLosses: 11,
      blueNickname: 'Альфа',
      redNickname: 'Браво',
      replayAvailable: false,
    },
    winner: 'blue',
    reason: 'destroyed',
    tick: 560,
    startedAt: 1_000,
    finishedAt: 29_000,
  })

  assert.ok(recording)
  assert.equal(recording.recoveredFromSeconds, 12)
  assert.deepEqual(recording.frames.at(-1)?.forces, draft.frames[0].forces)
  assert.deepEqual(recording.frames.at(-1)?.casualties, { blue: 8, red: 11 })
  assert.equal(recording.events?.at(-1)?.type, 'match-end')
  assert.equal(normalizeReplayRecording(recording)?.recoveredFromSeconds, 12)
})

test('recovery does not mark a gap when the terminal checkpoint was recorded', () => {
  const recording = buildRecoveredOnlineReplay(draftAt(28), {
    config: createMatchConfig('flat-v1', 'blue', 45),
    summary: {
      authoritative: true,
      mapId: 'flat-v1',
      durationSeconds: 28,
      blueLosses: 2,
      redLosses: 3,
      blueNickname: 'Альфа',
      redNickname: 'Браво',
      replayAvailable: false,
    },
    winner: 'draw',
    reason: 'simultaneous',
    tick: 560,
    startedAt: 1_000,
    finishedAt: 29_000,
  })
  assert.ok(recording)
  assert.equal(recording.recoveredFromSeconds, undefined)
})

test('recovery canonicalizes a provisional terminal event without duplicating it', () => {
  const draft = draftAt(12)
  draft.events = [
    { id: 'event:10:1', seq: 1, tick: 10, seconds: 0.5, type: 'match-end', side: 'red' },
    { id: 'event:11:2', seq: 2, tick: 11, seconds: 0.55, type: 'match-end', side: 'red' },
  ]
  const recording = buildRecoveredOnlineReplay(draft, {
    config: createMatchConfig('flat-v1', 'blue', 46),
    summary: {
      authoritative: true,
      mapId: 'flat-v1',
      durationSeconds: 28,
      blueLosses: 8,
      redLosses: 11,
      blueNickname: 'Альфа',
      redNickname: 'Браво',
      replayAvailable: false,
    },
    winner: 'blue',
    reason: 'destroyed',
    tick: 560,
    startedAt: 1_000,
    finishedAt: 29_000,
  })

  const terminal = recording?.events?.filter(event => event.type === 'match-end') ?? []
  assert.equal(terminal.length, 1)
  assert.equal(terminal[0].id, 'event:10:1')
  assert.equal(terminal[0].tick, 560)
  assert.equal(terminal[0].side, 'blue')
})
