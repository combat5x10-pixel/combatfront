import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReplayFrame, ReplayRecording } from '../src/types'
import { buildBattleStrengthTimeline, buildBrigadeStrengthTimeline, compactStrengthTimeline, strengthAt } from '../src/game/strengthTimeline'
import { createBrigade, applyBrigadeCommand } from '../src/game/brigade/model'
import { ensureBrigadeRecording, recordBrigadeStep, beforeBrigadeStep } from '../src/game/brigade/debrief'
import { tickLogistics, requestTransfer, observeLogistics } from '../src/game/brigade/logistics'
import { brigadeRoadOptions } from '../src/game/brigade/road-logistics'

function frame(seconds: number, blue: number, red: number): ReplayFrame {
  return { tick: Math.round(seconds * 10), seconds, forces: [
    { side: 'blue', kind: 'base', x: 1, y: 18, troops: blue },
    { side: 'red', kind: 'outpost', x: 1, y: 2, troops: red },
  ], artillery: [] }
}
function recording(frames: ReplayFrame[]): ReplayRecording {
  return { revision: 2, authoritative: true, mapId: 'standard', tickMs: 100,
    durationSeconds: frames.at(-1)?.seconds ?? 0, blueNickname: 'blue', redNickname: 'red', frames, events: [] } as ReplayRecording
}

test('one total includes bases, outposts and travelling troops; relocating fractional troops conserves it', () => {
  const first = frame(0, 10.7, 20)
  first.forces.push({ side: 'blue', kind: 'outpost', x: 1, y: 10, troops: 10.7 })
  const middle = structuredClone(first); middle.seconds = 1
  middle.forces[0].troops = 5.3
  middle.forces.push({ side: 'blue', kind: 'column', x: 1, y: 15, troops: 5.4 })
  const arrived = structuredClone(first); arrived.seconds = 2
  arrived.forces[0].troops = 5.3; arrived.forces[2].troops = 16.1
  const timeline = buildBattleStrengthTimeline(recording([first, middle, arrived]))
  assert.deepEqual(timeline.samples.map(p => [p.blue, p.red]), [[21, 20], [21, 20], [21, 20]])
  assert.deepEqual(timeline.moments, [])
})

test('counts seek the exact preceding checkpoint and preserve cumulative losses separately from net decline', () => {
  const frames = [frame(0, 100, 100), frame(1, 110, 70), frame(2, 115, 65)]
  frames[0].casualties = { blue: 0, red: 0 }
  frames[1].casualties = { blue: 10.25, red: 40.5 }
  const timeline = buildBattleStrengthTimeline(recording(frames))
  assert.equal(strengthAt(timeline, -1), null)
  assert.deepEqual(strengthAt(timeline, .99), timeline.samples[0])
  assert.deepEqual(strengthAt(timeline, 1.4), { seconds: 1, blue: 110, red: 70, blueLosses: 10.25, redLosses: 40.5 })
  assert.equal(strengthAt(timeline, 2)!.blueLosses, undefined, 'missing losses must not be invented')
  assert.equal(strengthAt(timeline, 100)!.seconds, 2)
})

test('brigade rear → convoy → base transfer conserves all troops at every recorded step', () => {
  const state = createBrigade({ count: 9, seed: 42, difficulty: 'basic', officers: 'ai' })
  delete state.recording
  const replay = ensureBrigadeRecording(state)
  assert.equal(applyBrigadeCommand(state, { side: 'blue', sector: -1 }, { type: 'reinforce', from: 4, to: 3, amount: 37 }), null)
  state.time += .1; recordBrigadeStep(state)
  assert.ok(state.convoys.length > 0)
  for (let i = 0; i < 2000 && state.convoys.length; i++) {
    beforeBrigadeStep(state); state.time += .1
    for (const sector of state.sectors) sector.game.time += .1
    tickLogistics(state, .1, brigadeRoadOptions(state)); recordBrigadeStep(state)
  }
  assert.equal(state.convoys.length, 0)
  const timeline = buildBrigadeStrengthTimeline(replay)
  assert.ok(timeline.samples.length > 2)
  assert.ok(timeline.samples.every(p => p.blue === timeline.samples[0].blue && p.red === timeline.samples[0].red))
  assert.equal(timeline.samples[0].blue, 1400, '900 field/base troops plus 500 rear troops, artillery excluded')
  assert.deepEqual(timeline.moments, [])
})

test('brigade transfer promises are not extra troops and packed convoy amounts use hundredths', () => {
  const state = createBrigade({ count: 3, seed: 5, difficulty: 'basic', officers: 'ai' })
  delete state.recording
  for (const sector of state.sectors) for (const base of [...sector.game.blueBases, ...sector.game.redBases]) base.troops = 0
  state.reserve = { blue: [0, 0, 0], red: [0, 0, 0] }
  const source = state.sectors[0]
  source.game.outposts.push({ id: 'transfer-source', side: 'blue', x: 9, y: 16, troops: 30.75,
    level: 2, range: 2, size: 2, ready: true, buildTimer: 0, buildDuration: 3, connected: true, withdrawalLocked: false })
  source.orders.blue.reserve = { kind: 'reserve', from: { col: 9, row: 16 }, to: { col: 9, row: 16 }, radius: 1.4, percent: 100, amount: 30, at: 0 }
  observeLogistics(state)
  assert.equal(requestTransfer(state, 'blue', 0, 'transfer-source', 'transfer', 2, 100), null)
  const replay = ensureBrigadeRecording(state)
  state.time = .1; tickLogistics(state, .1); recordBrigadeStep(state)
  assert.ok(state.transfers!.length > 0)
  assert.ok(state.convoys.length > 0)
  assert.deepEqual(buildBrigadeStrengthTimeline(replay).samples.map(p => p.blue), [30, 30])
})

test('material shifts identify observed before/after counts and bounded surrounding evidence without claiming causality', () => {
  const frames = Array.from({ length: 101 }, (_, second) => frame(second, 100, second < 40 ? 120 : 55))
  const replay = recording(frames)
  replay.events = Array.from({ length: 101 }, (_, second) => ({ id: String(second), tick: second * 10,
    seconds: second, type: second < 40 ? 'movement-start' as const : 'casualties' as const, side: second % 2 ? 'blue' : 'red', amount: 1 }))
  const timeline = buildBattleStrengthTimeline(replay)
  const shift = timeline.moments.find(p => p.before.red === 120 && p.after.red === 55)
  assert.ok(shift)
  assert.match(shift.title, /синих/)
  assert.match(shift.description, /не доказывает причину/)
  assert.ok(shift.evidenceStartSeconds < shift.startSeconds && shift.evidenceEndSeconds > shift.endSeconds)
  assert.ok(shift.events.some(e => e.seconds < shift.startSeconds))
  assert.ok(shift.events.some(e => e.seconds > shift.endSeconds))
  assert.ok(shift.events.length <= 8)
  assert.equal(shift.eventsAvailable, shift.eventsOmitted + shift.events.length)
})

test('tiny endgame fluctuations do not create false major turning points', () => {
  const timeline = buildBattleStrengthTimeline(recording([frame(0, 2, 1), frame(1, 1, 2), frame(2, 0, 1)]))
  assert.deepEqual(timeline.moments, [])
})

test('recovered and sparse recordings expose unknown intervals rather than fabricated per-second data', () => {
  const recovered = recording([frame(0, 100, 100), frame(1, 100, 100), frame(2, 100, 100), frame(60, 20, 10)])
  recovered.recoveredFromSeconds = 2
  const timeline = buildBattleStrengthTimeline(recovered)
  assert.equal(timeline.coverage.complete, false)
  assert.deepEqual(timeline.coverage.gaps.map(g => [g.startSeconds, g.endSeconds]), [[2, 60]])
  assert.equal(strengthAt(timeline, 40)!.seconds, 2)
  assert.equal(timeline.samples.length, 3, 'synthetic terminal strengths are not a new observation')
  assert.equal(timeline.endSeconds, 2)
  assert.equal(timeline.maxGapSeconds, 58)
  const sparse = buildBattleStrengthTimeline(recording([frame(0, 50, 50), frame(10, 40, 50), frame(20, 40, 20)]))
  assert.equal(sparse.coverage.complete, false)
  assert.equal(sparse.maxGapSeconds, 10)
  assert.match(sparse.coverage.notes.join(' '), /Разреженная запись/)
  assert.equal(buildBattleStrengthTimeline(recording([])).coverage.complete, false)
})

test('report compaction keeps narrow extrema, shift endpoints, chronological real samples and source gap metadata', () => {
  const frames = Array.from({ length: 2001 }, (_, second) => frame(second / 10, 100, second > 1200 ? 70 : 100))
  frames[713].forces[0].troops = 190
  frames[714].forces[0].troops = 20
  frames[1219].forces[1].troops = 210
  const full = buildBattleStrengthTimeline(recording(frames))
  const compact = compactStrengthTimeline(full)
  assert.equal(compact.compacted, true)
  assert.equal(compact.sourceFrames, 2001)
  assert.equal(compact.samples.length, 256)
  assert.equal(compact.samples[0], full.samples[0])
  assert.equal(compact.samples.at(-1), full.samples.at(-1))
  for (const index of [713, 714, 1219]) assert.ok(compact.samples.includes(full.samples[index]))
  for (const moment of compact.moments) {
    assert.ok(compact.samples.includes(moment.before)); assert.ok(compact.samples.includes(moment.after))
  }
  assert.ok(compact.samples.every((p, i) => !i || p.seconds > compact.samples[i - 1].seconds))
  assert.equal(compact.maxGapSeconds, full.maxGapSeconds)
  assert.equal(compact.coverage, full.coverage)
  assert.ok(JSON.stringify(compact).length < 60000)
})
