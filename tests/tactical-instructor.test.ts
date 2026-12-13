import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzeTacticalReplay } from '../src/game/tacticalInstructor'
import { replayPathSegments } from '../src/game/replayPath'
import type { BattleRecord, ReplayForce, ReplayFrame, ReplayRecording } from '../src/types'

const visible = Array.from({ length: 200 }, (_, index) => `${index % 10},${Math.floor(index / 10)}`)

function frame(
  seconds: number,
  forces: ReplayForce[],
  blueArtHp = 9,
  redArtHp = 9,
  casualties = { blue: 0, red: 0 },
): ReplayFrame {
  return {
    tick: seconds * 20,
    seconds,
    forces,
    artillery: [
      { id: 'blue-art', side: 'blue', x: 4, y: 19, hp: blueArtHp },
      { id: 'red-art', side: 'red', x: 5, y: 0, hp: redArtHp },
    ],
    visibleCells: { blue: visible, red: visible },
    casualties,
  }
}

function recording(overrides: Partial<ReplayRecording> = {}): ReplayRecording {
  return {
    revision: 2,
    authoritative: true,
    mapId: 'valley-v1',
    tickMs: 50,
    durationSeconds: 8,
    blueNickname: 'Синий',
    redNickname: 'Красный',
    frames: [],
    events: [],
    ...overrides,
  }
}

function record(overrides: Partial<BattleRecord> = {}): BattleRecord {
  return {
    id: 'battle-1',
    roomCode: 'ABCDE',
    side: 'blue',
    opponentName: 'Красный',
    mapId: 'valley-v1',
    outcome: 'victory',
    reason: 'destroyed',
    ownLosses: 2,
    enemyLosses: 8,
    durationSeconds: 8,
    finishedAt: 1,
    replayAvailable: true,
    mode: 'online',
    replayRevision: 2,
    ...overrides,
  }
}

test('instructor returns six side-specific, evidence-linked observations', () => {
  const blueStart: ReplayForce = {
    id: 'blue-column', side: 'blue', x: 5, y: 8, troops: 40, kind: 'column',
    path: [{ col: 5, row: 8 }, { col: 5, row: 9 }, { col: 5, row: 10 }],
  }
  const redStart: ReplayForce = {
    id: 'red-column', side: 'red', x: 5, y: 10, troops: 35, kind: 'column',
    path: [{ col: 5, row: 10 }, { col: 5, row: 9 }],
  }
  const replay = recording({
    frames: [
      frame(0, [blueStart, redStart]),
      frame(1, [blueStart, redStart]),
      frame(2, [{ ...blueStart, y: 9 }, redStart]),
      frame(4, [{ ...blueStart, y: 9 }, redStart]),
      frame(6, [{ ...blueStart, y: 9, troops: 38 }, { ...redStart, troops: 29 }], 9, 5, { blue: 2, red: 6 }),
      frame(8, [{ ...blueStart, y: 9, troops: 38 }], 9, 0, { blue: 2, red: 8 }),
    ],
    events: [
      { id: 'command', tick: 2, seconds: .1, type: 'command', side: 'blue', action: 'deploy', from: { col: 5, row: 12 }, to: { col: 5, row: 8 }, percentage: 50, accepted: true },
      { id: 'fire', tick: 60, seconds: 3, type: 'artillery-fire', side: 'blue', from: { col: 4, row: 19 }, to: { col: 5, row: 0 } },
      { id: 'contact', tick: 80, seconds: 4, type: 'contact', entityId: 'blue-column', targetId: 'red-column', note: 'Контакт начат' },
      { id: 'red-losses', tick: 100, seconds: 5, type: 'casualties', side: 'red', amount: 6 },
      { id: 'art-hit', tick: 120, seconds: 6, type: 'artillery-hit', side: 'red', amount: 4, to: { col: 5, row: 0 } },
      { id: 'reject', tick: 140, seconds: 7, type: 'command-rejected', side: 'blue', action: 'deploy', from: { col: 5, row: 9 }, to: { col: 4, row: 9 }, note: 'Группа скована боем' },
      { id: 'lost', tick: 150, seconds: 7.5, type: 'position-lost', side: 'red', from: { col: 5, row: 10 } },
    ],
  })

  const report = analyzeTacticalReplay(replay, record())
  assert.equal(report.side, 'blue')
  assert.equal(report.observations.length, 6)
  assert.ok(report.observations.every(item => item.seconds >= 0 && item.seconds <= 8))
  assert.match(report.observations.find(item => item.id === 'contact-posture')?.detail ?? '', /2 групп|1 групп/)
  assert.match(report.observations.find(item => item.id === 'terrain')?.title ?? '', /переправа.*мост/i)
  assert.equal(report.observations.find(item => item.id === 'artillery')?.kind, 'success')
  assert.equal(report.observations.find(item => item.id === 'commands')?.kind, 'improvement')
  assert.equal(report.observations.find(item => item.id === 'loss-exchange')?.kind, 'success')
  assert.match(report.observations.find(item => item.id === 'turning-point')?.title ?? '', /разрыв потерь/i)
  assert.deepEqual(report.observations.find(item => item.id === 'commands')?.evidenceEventIds, ['reject'])
})

test('terrain observation proves an actual bridge crossing from consecutive frames', () => {
  const column: ReplayForce = {
    id: 'crossing-column', side: 'blue', x: 5, y: 8, troops: 25, kind: 'column',
    path: [{ col: 5, row: 8 }, { col: 5, row: 9 }],
  }
  const replay = recording({
    durationSeconds: 2,
    frames: [frame(0, [column]), frame(2, [{ ...column, y: 9 }])],
  })
  const insight = analyzeTacticalReplay(replay, record({ durationSeconds: 2 })).observations
    .find(item => item.id === 'terrain')
  assert.match(insight?.title ?? '', /мост/i)
  assert.equal(insight?.seconds, 2)
  assert.deepEqual(insight?.cell, { col: 5, row: 9 })
})

test('terrain observation links an order to confirmed occupation of a high cell', () => {
  const column: ReplayForce = {
    id: 'height-column', side: 'blue', x: 6, y: 0, troops: 25, kind: 'column',
    path: [{ col: 6, row: 2 }, { col: 6, row: 1 }, { col: 6, row: 0 }],
  }
  const replay = recording({
    durationSeconds: 3,
    frames: [frame(0, []), frame(3, [column])],
    events: [
      { id: 'height-order', tick: 2, seconds: .1, type: 'command', side: 'blue', action: 'deploy', from: { col: 6, row: 4 }, to: { col: 6, row: 0 }, accepted: true, percentage: 25 },
    ],
  })
  const insight = analyzeTacticalReplay(replay, record({ durationSeconds: 3 })).observations
    .find(item => item.id === 'terrain')
  assert.match(insight?.title ?? '', /высокая отметка/i)
  assert.match(insight?.detail ?? '', /приказа.*зафиксирована/i)
  assert.deepEqual(insight?.evidenceEventIds, ['height-order'])
})

test('legacy or sparse data produces explicit neutral limits instead of invented causes', () => {
  const replay = recording({
    revision: 1,
    mapId: 'flat-v1',
    durationSeconds: 4,
    frames: [frame(0, []), frame(4, [])],
    events: undefined,
  })
  const report = analyzeTacticalReplay(replay, record({
    mapId: 'flat-v1', outcome: 'draw', ownLosses: 0, enemyLosses: 0, durationSeconds: 4,
  }))
  assert.equal(report.observations.length, 6)
  assert.match(report.observations.find(item => item.id === 'commands')?.detail ?? '', /прежнего формата/i)
  assert.match(report.observations.find(item => item.id === 'turning-point')?.detail ?? '', /нельзя свести к одному событию/i)
  assert.equal(report.observations.find(item => item.id === 'loss-exchange')?.kind, 'neutral')
})

test('the same evidence is evaluated from the battle-record side and outcome', () => {
  const replay = recording({
    durationSeconds: 4,
    frames: [frame(0, []), frame(4, [], 9, 0, { blue: 2, red: 12 })],
    events: [
      { id: 'red-art-hit', tick: 40, seconds: 2, type: 'artillery-hit', side: 'red', amount: 9, to: { col: 5, row: 0 } },
      { id: 'red-losses', tick: 60, seconds: 3, type: 'casualties', side: 'red', amount: 12 },
    ],
  })
  const report = analyzeTacticalReplay(replay, record({
    side: 'red', outcome: 'defeat', ownLosses: 12, enemyLosses: 2, durationSeconds: 4,
  }))
  assert.equal(report.side, 'red')
  assert.equal(report.outcome, 'defeat')
  assert.equal(report.observations.find(item => item.id === 'artillery')?.kind, 'improvement')
  assert.equal(report.observations.find(item => item.id === 'loss-exchange')?.kind, 'improvement')
  assert.equal(report.observations.find(item => item.id === 'turning-point')?.kind, 'improvement')
})

test('recorded route helper keeps grid bends and clips enemy paths to visible contiguous cells', () => {
  const force: ReplayForce = {
    id: 'route', side: 'red', x: 0, y: 0, troops: 25, kind: 'column',
    path: [
      { col: 0, row: 0 }, { col: 1, row: 0 }, { col: 1, row: 1 },
      { col: 2, row: 1 }, { col: 3, row: 1 },
    ],
  }
  assert.deepEqual(replayPathSegments(force, 'full'), [force.path])
  assert.deepEqual(replayPathSegments(force, 'red', []), [force.path])
  assert.deepEqual(replayPathSegments(force, 'blue', ['0,0', '1,0', '1,1', '3,1']), [[
    { col: 0, row: 0 }, { col: 1, row: 0 }, { col: 1, row: 1 },
  ]])
})
