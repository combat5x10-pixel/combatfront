import test from 'node:test'
import assert from 'node:assert/strict'
import { createBrigade, applyBrigadeCommand } from '../src/game/brigade/model'
import { tickLogistics } from '../src/game/brigade/logistics'
import { recordingSnapshot } from '../src/game/brigade/replay-network'
import { applyBrigadeArtilleryCommand } from '../src/game/brigade/artillery'
import { emitTerrainEffect } from '../src/core/mechanics/mechanic1/terrain-events'
import { emitTroopEvent, observeTroops } from '../src/core/mechanics/mechanic1/troop-events'
import { brigadeRoadOptions } from '../src/game/brigade/road-logistics'
import { ensureBrigadeRecording, beforeBrigadeStep, recordBrigadeStep, recordBrigadeCommand, recordBattalionActions, finalizeBrigadeRecording, brigadeFrameAt, brigadeReplayField, brigadeReplayOrders, buildBrigadeDebrief } from '../src/game/brigade/debrief'

const make = () => {const s=createBrigade({ count: 9, seed: 42, difficulty: 'basic', officers: 'ai' });delete s.recording;return s}

test('checkpoint packing preserves both armies, artillery and subcell positions', () => {
  const s = make(), g = s.sectors[5].game
  g.columns.push({ id: 'test', side: 'blue', x: 3.27, y: 16.78, tx: 4, ty: 16, troops: 17.25, arrived: false, path: [], pathIndex: 0, terrainExposure: 1, connected: true, engagement: null, disengagingFromContactIds: [] })
  g.blueArt.x = 1.34; g.blueArt.suppressed = true
  const r = ensureBrigadeRecording(s), f = brigadeFrameAt(r, 0)!
  assert.equal(f.forces.length, 9)
  assert.ok(f.forces[5].some(p => p[1] === 2 && p[2] === 327 && p[3] === 1678 && p[4] === 1725))
  const replay = brigadeReplayField(r, 5, 0, 'blue')!
  assert.equal(replay.columns[0].troops, 17.25); assert.equal(replay.columns[0].x, 3.27)
  assert.equal(replay.blueArt.x, 1.34); assert.equal(replay.blueArt.suppressed, true)
  assert.equal(replay.blueBases.length, 4); assert.equal(replay.redBases.length, 4)
  assert.equal(replay.match.mapId, s.sectors[5].game.match.mapId)
})

test('seek smoothly interpolates stable entities and clamps the recording bounds', () => {
  const s = make(), r = ensureBrigadeRecording(s)
  s.time = 2; s.sectors[0].game.blueArt.x = 6; recordBrigadeStep(s)
  assert.equal(brigadeFrameAt(r, 1.9)?.seconds, 1.9)
  assert.equal(brigadeFrameAt(r, 2)?.seconds, 2)
  assert.equal(brigadeFrameAt(r, 100)?.seconds, 2)
  assert.equal(brigadeFrameAt(r, -10)?.seconds, 0)
})

test('report distinguishes incoming reinforcements from untouched reserve', () => {
  const s = make(), r = ensureBrigadeRecording(s), seat = { side: 'blue' as const, sector: -1 }
  const command = { type: 'reinforce' as const, from: 4, to: 0, amount: 75 }
  assert.equal(applyBrigadeCommand(s, seat, command), null)
  s.time = 10; s.sectors[0].signals!.blue = 'critical'; recordBrigadeStep(s)
  s.time = 40; s.sectors[0].game.blueArt.hp = 0; s.sectors[0].game.blueArt.neutralizedBy = 'capture'; s.winner = 'red'; s.lostSectors = [0]; recordBrigadeStep(s)
  const report = buildBrigadeDebrief(r, 'blue')
  assert.equal(report.title, 'ПОРАЖЕНИЕ')
  const reserve = report.insights.find(i => i.id === 'reserve-0')!
  assert.match(reserve.observation, /уже направлялось 75/)
  assert.match(reserve.observation, /нового приказа/)
  assert.match(reserve.recommendation!, /не доказывает/)
  assert.match(report.insights[0].title, /Потеря прикрытия тыла/)
  assert.match(report.insights[0].observation, /захвачена/)
})

test('legacy road arrival is recorded once, not at dispatch, without creating troops', () => {
  const s = make(); delete s.config.logisticsRules; s.sectors.forEach(sec => delete sec.game.match.logisticsRules)
  const r = ensureBrigadeRecording(s)
  assert.equal(applyBrigadeCommand(s, { side: 'blue', sector: -1 }, { type: 'reinforce', from: 4, to: 3, amount: 37 }), null)
  assert.equal(r.sectors.blue[3].received, 0)
  for (let n = 0; n < 2000 && s.convoys.length; n++) { beforeBrigadeStep(s); s.time += .1; tickLogistics(s, .1, brigadeRoadOptions(s)); recordBrigadeStep(s) }
  assert.equal(s.convoys.length, 0)
  assert.equal(r.sectors.blue[3].received, 37)
  assert.equal(r.events.filter(e => e.kind === 'arrival').length, 1)
  assert.equal(s.sectors[3].game.blueBases.reduce((n, b) => n + b.troops, 0), 137)
  assert.equal(s.reserve.blue.reduce((n, a) => n + a, 0), 463)
})

test('critical response counters retain actual accepted AI commands and chronology', () => {
  const s = make(), r = ensureBrigadeRecording(s)
  s.time = 10; s.sectors[3].signals!.blue = 'critical'; recordBrigadeStep(s)
  s.time = 13; recordBattalionActions(s, 3, 'blue', [{ type: 'art_move', payload: { toX: 0, toY: 19 } }]); recordBrigadeStep(s)
  s.time = 16; recordBattalionActions(s, 3, 'blue', [{ type: 'deploy', payload: { fromX: 4, fromY: 18, toX: 0, toY: 18, percentage: 75 } }]); recordBrigadeStep(s)
  s.time = 30; s.sectors[3].game.blueArt.hp = 0; s.winner = 'red'; s.lostSectors = [3]; recordBrigadeStep(s)
  assert.equal(r.sectors.blue[3].criticalCommands, 2)
  assert.equal(r.sectors.blue[3].criticalArtilleryMoves, 1)
  assert.ok(r.events.every((e, i) => i === 0 || e.seconds >= r.events[i - 1].seconds))
  assert.equal(r.frames.at(-1)?.seconds, 30)
})

test('orders are retained at their observed time, across reload and all map IDs', () => {
  const s = make(), r = ensureBrigadeRecording(s)
  const command = { type: 'order' as const, sector: 4, kind: 'defend' as const, from: { col: 1, row: 13 }, to: { col: 8, row: 12 }, path: [{ col: 1, row: 13 }, { col: 4, row: 14 }, { col: 8, row: 12 }], percent: 75 }
  s.time = 3; applyBrigadeCommand(s, { side: 'blue', sector: -1 }, command); recordBrigadeStep(s)
  const loaded = JSON.parse(JSON.stringify(r))
  assert.equal(brigadeReplayOrders(loaded, 4, 0, 'blue').defend, undefined)
  assert.deepEqual(brigadeReplayOrders(loaded, 4, 3, 'blue').defend?.path, command.path)
  for (let i = 0; i < 9; i++) assert.equal(brigadeReplayField(loaded, i, 3, 'red')?.match.mapId, s.sectors[i].game.match.mapId)
})

test('15-minute recorder retains every command and checkpoint without decimation', () => {
  const s = make(), r = ensureBrigadeRecording(s)
  for (const sec of s.sectors) {
    for (const side of ['blue', 'red'] as const) {
      const bases = side === 'blue' ? sec.game.blueBases : sec.game.redBases
      for (const b of bases) b.troops = 5
      for (let i = 0; i < 16; i++) sec.game.outposts.push({ id: `${side}-${i}`, side, x: i % 10, y: side === 'blue' ? 12 + Math.floor(i / 10) : 6 - Math.floor(i / 10), troops: 5, level: 1, range: 1, size: 1, ready: true, buildTimer: 0, buildDuration: 1, connected: true, withdrawalLocked: false })
    }
  }
  for (let t = 1; t <= 900; t++) {
    s.time = t
    for (let i = 0; i < 9; i++) for (const side of ['blue', 'red'] as const) recordBattalionActions(s, i, side, [{ type: 'deploy', payload: { fromX: i, fromY: 13, toX: i, toY: 12, percentage: 100 } }])
    recordBrigadeStep(s)
  }
  s.winner = 'blue'; s.lostSectors = [5]; const done = finalizeBrigadeRecording(s)
  assert.equal(done.frames.length,901)
  assert.equal(done.frames[0].seconds, 0); assert.equal(done.frames.at(-1)?.seconds, 900)
  assert.equal(done.sectors.blue[0].commands, 900)
  assert.equal(done.sectors.red[8].commands, 900)
  assert.equal(done.droppedCommands,0);assert.equal(done.droppedFrames,0);assert.equal(done.events.filter(e=>e.actor==='battalion'&&e.kind==='command').length,16200)
  assert.ok(done.sampleInterval <= 16, `Unexpectedly coarse sampling: ${done.sampleInterval}`)
  assert.equal(brigadeFrameAt(done, 700)?.forces.length, 9)
  console.info('15-minute recorder:', done.frames.length, 'frames /', done.sampleInterval, 'seconds /', new TextEncoder().encode(JSON.stringify(done)).length, 'bytes')
})

test('late attachment reports recording gap instead of inventing a beginning', () => {
  const s = make(); s.time = 120
  const r = ensureBrigadeRecording(s), report = buildBrigadeDebrief(r, 'blue')
  assert.equal(r.frames[0].seconds, 120)
  assert.match(report.recordingNote, /Запись началась с 2:00/)
  assert.equal(report.title, 'БОЙ ПРЕРВАН')
})

test('reserve response includes a transfer across districts, without double-counting its convoy', () => {
  const s = make(); delete s.recording
  const r = ensureBrigadeRecording(s)
  s.transfers = [{ id: 91, side: 'blue', sector: 2, target: 0, kind: 'transfer', cohort: {}, amount: 20, convoyId: 92 }]
  s.convoys = [{ id: 92, taskId: 91, side: 'blue', from: 2, to: 1, final: 0, kind: 'neighbor', amount: 20, elapsed: 0, duration: 20, entry: { col: 9, row: 17 } }]
  s.time = 10; s.sectors[0].signals!.blue = 'critical'; recordBrigadeStep(s)
  assert.equal(r.sectors.blue[0].criticalIncoming, 20)
  s.time = 13
  recordBrigadeCommand(s, { side: 'blue', sector: -1 }, { type: 'transfer', sector: 1, to: 0, percent: 100, sourceId: 'accepted-source' })
  assert.equal(r.sectors.blue[0].firstDispatch, 13)
})


test('a five-second critical warning still explains unused reserve without claiming a preventable defeat', () => {
  const s = make(); delete s.recording
  const r = ensureBrigadeRecording(s)
  s.time = 100; s.sectors[6].signals!.blue = 'critical'; recordBrigadeStep(s)
  s.time = 105; s.sectors[6].game.blueArt.hp = 0; s.sectors[6].game.blueArt.neutralizedBy = 'capture'; s.winner = 'red'; s.lostSectors = [6]; recordBrigadeStep(s)
  const report = buildBrigadeDebrief(r, 'blue')
  const reserve = report.insights.find(x => x.id === 'reserve-6')!, response = report.insights.find(x => x.id === 'response-6')!
  assert.equal(report.reserve, 500)
  assert.equal(reserve.severity, 'info'); assert.equal(response.severity, 'info')
  assert.match(reserve.observation, /500 ед/)
  assert.match(reserve.recommendation!, /лишь 5 с/)
  assert.match(reserve.recommendation!, /могло не хватить/)
  assert.match(reserve.recommendation!, /более ранние сигналы/)
  assert.match(response.observation, /За 5 с принято 0 команд/)
})

/** Same endpoint and casualty totals; only the observed maneuver differs. */
function causalBattle(moving = true) {
  const s = make(), g = s.sectors[0].game
  g.blueBases.forEach(base => { base.troops = 0 })
  g.outposts = [{ id: 'defending-line', side: 'red', x: 9, y: 10, troops: 30, level: 1, range: 1, size: 1, ready: true, buildTimer: 0, buildDuration: 1, connected: true, withdrawalLocked: false }]
  g.columns = [{ id: 'strike-group', side: 'blue', x: 9, y: 14, tx: 9, ty: 2, troops: 120, arrived: false, path: [], pathIndex: 0, terrainExposure: 1, connected: true, engagement: null, disengagingFromContactIds: [] }]
  const r = ensureBrigadeRecording(s)
  recordBattalionActions(s, 0, 'blue', [{ type: 'deploy', payload: { fromX: 9, fromY: 14, toX: 9, toY: 2, percentage: 100 } }])
  for (let seconds = 2; seconds <= 12; seconds += 2) {
    s.time = seconds
    g.columns[0].y = moving ? 14 - seconds : 14
    g.columns[0].troops = 120 - seconds
    if (seconds >= 6) g.outposts[0].troops = 0
    if (seconds === 12) {
      g.stats.casualties.blue = 38; g.stats.casualties.red = 55
      g.redArt.hp = 0; g.redArt.neutralizedBy = 'capture'; s.winner = 'blue'; s.lostSectors = [0]
    }
    recordBrigadeStep(s)
  }
  return r
}

test('causal brigade lead explains concentration before progress, without assigning whole-field casualties to a group', () => {
  const r = causalBattle(), report = buildBrigadeDebrief(r, 'blue'), investigation = report.brigadeInvestigation!
  const main = investigation.hypotheses.find(h => h.id === investigation.mainFactorId)!
  assert.equal(report.analysisRevision, 3)
  assert.equal(main.kind, 'concentrated-maneuver')
  assert.equal(main.status, 'supported')
  assert.equal(main.outcomeLinked, true)
  assert.equal(main.side, 'blue'); assert.equal(main.favorable, true)
  assert.equal(main.start, 0)
  assert.equal(main.end, 12)
  assert.equal(main.forceIds.length, 1)
  assert.equal(main.eventIds.length, 1)
  assert.match(report.conclusion, /^Вы победили потому что ваша ударная группа создала местный перевес/)
  assert.match(report.conclusion, /120 ед/)
  assert.match(report.conclusion, /120 своих против 30/)
  assert.doesNotMatch(report.conclusion, /55|38|завершился проходом/)
  assert.equal(report.turningPoints?.[0].id, main.id)
  assert.ok(main.missing.some(text => /потери.*не измерены/.test(text)))
  const enemyMain = buildBrigadeDebrief(r, 'red').brigadeInvestigation!.hypotheses.find(h => h.id === main.id)!
  assert.equal(enemyMain.side, 'blue'); assert.equal(enemyMain.favorable, false)
})

test('same victory and exchange do not turn a stationary 120-unit group into a causal breakthrough', () => {
  const report = buildBrigadeDebrief(causalBattle(false), 'blue')
  assert.equal(report.brigadeInvestigation!.mainFactorId, null)
  assert.match(report.conclusion, /нельзя надёжно установить причину исхода/)
  assert.ok(!report.brigadeInvestigation!.hypotheses.some(h => h.kind === 'concentrated-maneuver' && h.status === 'supported'))
})

test('aggregate frames without identities cannot prove a group trajectory', () => {
  const r = causalBattle()
  for (const frame of r.frames) delete frame.forceIds
  const report = buildBrigadeDebrief(r, 'blue')
  assert.equal(report.brigadeInvestigation!.mainFactorId, null)
  assert.ok(report.brigadeInvestigation!.gaps.some(gap => /идентификаторов/.test(gap)))
})

test('a gap in the same entity track prevents a fabricated uninterrupted maneuver', () => {
  const r = causalBattle()
  r.frames = r.frames.filter(frame => [0, 2, 12].includes(frame.seconds))
  const report = buildBrigadeDebrief(r, 'blue')
  assert.equal(report.brigadeInvestigation!.mainFactorId, null)
  assert.ok(report.brigadeInvestigation!.hypotheses.some(h => h.kind === 'concentrated-maneuver' && h.status === 'insufficient'))
})

test('a concentration in another district is an episode rather than the cause of the recorded outcome', () => {
  const r = causalBattle()
  r.sectors.red[0].gunLostAt = null; r.sectors.red[0].neutralizedBy = null
  r.sectors.red[1].gunLostAt = 12; r.sectors.red[1].neutralizedBy = 'capture'; r.lostSectors = [1]
  const report = buildBrigadeDebrief(r, 'blue')
  assert.equal(report.brigadeInvestigation!.mainFactorId, null)
  assert.ok(report.brigadeInvestigation!.hypotheses.some(h => h.kind === 'concentrated-maneuver' && h.status === 'supported' && !h.outcomeLinked))
})

test('reserve timing hypothesis is checked against actual arrivals, not ETA alone', () => {
  const r = causalBattle(false)
  const dispatch = { id: 999, kind: 'command' as const, actor: 'brigade' as const, side: 'red' as const, sector: 0, targetSector: 0, seconds: 2, action: 'reinforce', amount: 50, convoyId: 90, eta: 30, label: 'Резерв направлен' }
  r.events.push(dispatch)
  const first = buildBrigadeDebrief(r, 'blue').brigadeInvestigation!
  const hypothesis = first.hypotheses.find(h => h.kind === 'reserve-timing')!
  assert.equal(hypothesis.status, 'supported'); assert.equal(hypothesis.favorable, true)
  assert.equal(first.mainFactorId, hypothesis.id)
  r.events.push({ id: 1000, kind: 'arrival', actor: 'system', side: 'red', sector: 0, seconds: 8, amount: 50, convoyId: 90, label: 'Резерв прибыл' })
  const second = buildBrigadeDebrief(r, 'blue').brigadeInvestigation!
  const disproved = second.hypotheses.find(h => h.kind === 'reserve-timing')!
  assert.equal(disproved.status, 'contradicted'); assert.equal(disproved.favorable, null)
  assert.ok(disproved.counterEvidence.length > 0)
  assert.equal(second.mainFactorId, null)
})

test('incomplete arrival logs do not prove that a dispatched convoy failed to arrive', () => {
  const r = causalBattle(false)
  r.events.push({ id: 999, kind: 'command', actor: 'brigade', side: 'red', sector: 0, targetSector: 0, seconds: 2, action: 'reinforce', amount: 50, convoyId: 90, eta: 30, label: 'Резерв направлен' })
  r.droppedEvents = 1
  const report = buildBrigadeDebrief(r, 'blue')
  assert.equal(report.brigadeInvestigation!.hypotheses.find(h => h.kind === 'reserve-timing')!.status, 'insufficient')
  assert.equal(report.brigadeInvestigation!.mainFactorId, null)
})

test('saved brigade report is causally rebuilt once while preserving player notes and identity', async () => {
  const { readOrCreateStaffReport } = await import('../src/game/brigade/report-reader')
  const r = causalBattle()
  let saved = { ...buildBrigadeDebrief(r, 'blue'), analysisRevision: undefined, brigadeInvestigation: undefined, conclusion: 'Старое формальное описание', id: r.archiveId, side: 'blue' as const, count: 9, finishedAt: 1000, notes: [{ id: 'note-1', at: 2000, text: 'Мой комментарий', source: 'user' }], events: [] }
  const originalNotes = saved.notes
  let reads = 0, writes = 0
  const store = {
    readSaved: async () => saved,
    readArchive: async () => { reads++; return { recording: r, side: 'blue' as const, finishedAt: 9999 } },
    createReport: () => { throw new Error('Existing identity must be preserved') },
    save: async (report: import('../src/game/brigade/reports').StaffReport) => { writes++; saved = report as typeof saved },
  }
  const result = await readOrCreateStaffReport(saved.id, store)
  assert.equal(result.id, r.archiveId); assert.equal(result.finishedAt, 1000)
  assert.equal(result.notes, originalNotes)
  assert.match(result.conclusion, /^Вы победили потому что ваша ударная группа создала местный перевес/)
  assert.equal(result.analysisRevision, 3)
  assert.equal(await readOrCreateStaffReport(saved.id, store), result)
  assert.equal(reads, 1); assert.equal(writes, 1)
})


test('current partial arrivals follow authoritative delivery journal and never count cargo splits', () => {
  const s = make(), r = ensureBrigadeRecording(s)
  assert.equal(applyBrigadeCommand(s, { side: 'blue', sector: -1 }, { type: 'reinforce', from: 4, to: 3, amount: 37 }), null)
  const convoy = s.convoys[0]
  beforeBrigadeStep(s); convoy.amount -= 1
  s.convoys.push({ ...convoy, id: 99999, amount: 1 })
  s.time += .1; recordBrigadeStep(s)
  assert.equal(r.sectors.blue[3].received, 0, 'reroute split is not an arrival')
  let steps = 0
  for (; steps < 5000 && s.convoys.length; steps++) {
    beforeBrigadeStep(s); s.time += .1
    for (const sec of s.sectors) sec.game.time += .1
    tickLogistics(s, .1, brigadeRoadOptions(s)); recordBrigadeStep(s)
    recordBrigadeStep(s)
  }
  assert.equal(s.convoys.length, 0)
  assert.ok(Math.abs(r.sectors.blue[3].received - 37) < 1e-7)
  const arrivals = r.events.filter(e => e.kind === 'arrival')
  assert.ok(arrivals.length > 1, 'FIFO unloading is genuinely partial')
  assert.equal(new Set(arrivals.map(e => e.logisticsSequence)).size, arrivals.length)
  assert.ok(Math.abs(arrivals.reduce((sum, e) => sum + e.amount!, 0) - 37) < 1e-7)
  assert.ok(Math.abs(s.sectors[3].game.blueBases.reduce((n, b) => n + b.troops, 0) - 137) < 1e-7)
})

test('brigade recording preserves exact split, merge and casualty provenance without replacing logistics observer', () => {
  const s = make(), g = s.sectors[0].game
  const parent = { id: 'parent', side: 'blue' as const, x: 2, y: 14, tx: 2, ty: 3, troops: 100, arrived: false, path: [{ col: 2, row: 3 }], pathIndex: 0, terrainExposure: 1, connected: true, engagement: null, disengagingFromContactIds: [] }
  g.columns.push(parent)
  const r = ensureBrigadeRecording(s)
  let accountingCalls = 0; observeTroops(g, () => accountingCalls++)
  s.time = 1
  emitTroopEvent(g, { type: 'transfer', fromId: 'parent', toId: 'child', troops: 40, sourceBefore: 100 })
  parent.troops -= 40
  const child = { ...parent, id: 'child', x: 7, troops: 40, path: [{ col: 7, row: 3 }] }; g.columns.push(child)
  recordBrigadeStep(s)
  s.time = 2
  emitTroopEvent(g, { type: 'loss', id: 'parent', before: 60, after: 55 }); parent.troops = 55
  emitTroopEvent(g, { type: 'loss', id: 'child', before: 40, after: 30 }); child.troops = 30
  emitTroopEvent(g, { type: 'loss', id: 'child', before: 30, after: 0 }); child.troops = 0
  recordBrigadeStep(s)
  assert.equal(accountingCalls, 4)
  const restored = JSON.parse(JSON.stringify(r))
  const report = buildBrigadeDebrief(restored, 'blue')
  const own = report.operationAnalysis!.operations
  assert.equal(own.length, 2)
  assert.equal(own.find(p => p.unitIds.includes('parent'))!.observedLosses, 5)
  const lost = own.find(p => p.unitIds.includes('child'))!
  assert.equal(lost.startStrength, 40); assert.equal(lost.observedLosses, 40); assert.equal(lost.outcome, 'lost')
  assert.ok(lost.lineage.some(l => l.sourceId === 'parent' && l.targetId === 'child'))
  assert.equal(r.events.filter(e => e.entityId === 'child' && e.action === 'lost').length, 1)
})


test('parallel groups in the same district retain separate concentration evidence', () => {
  const s = make(), g = s.sectors[0].game
  g.blueBases.forEach(base => { base.troops = 0 })
  g.outposts = [1, 8].map(x => ({ id: `guard-${x}`, side: 'red' as const, x, y: 10, troops: 30, level: 1, range: 1, size: 1, ready: true, buildTimer: 0, buildDuration: 1, connected: true, withdrawalLocked: false }))
  g.columns = [1, 8].map(x => ({ id: `group-${x}`, side: 'blue' as const, x, y: 14, tx: x, ty: 2, troops: 120, arrived: false, path: [{ col: x, row: 2 }], pathIndex: 0, terrainExposure: 1, connected: true, engagement: null, disengagingFromContactIds: [] }))
  const r = ensureBrigadeRecording(s)
  for (const x of [1, 8]) recordBattalionActions(s, 0, 'blue', [{ type: 'deploy', payload: { fromX: x, fromY: 14, toX: x, toY: 2, percentage: 100 } }])
  for (let seconds = 1; seconds <= 12; seconds++) {
    s.time = seconds; g.columns.forEach(c => { c.y = 14 - seconds })
    if (seconds >= 6) g.outposts.forEach(p => { p.troops = 0 })
    recordBrigadeStep(s)
  }
  const report = buildBrigadeDebrief(r, 'blue')
  const maneuvers = report.brigadeInvestigation!.hypotheses.filter(h => h.kind === 'concentrated-maneuver' && h.side === 'blue')
  assert.equal(maneuvers.length, 2)
  assert.equal(new Set(maneuvers.flatMap(h => h.forceIds)).size, 2)
  assert.equal(report.operationAnalysis!.operations.filter(o => o.side === 'blue').length, 2)
})

test('terrain evidence separates blocked fire from cover damage and keeps stable replay anchors', () => {
  const s = make(), r = ensureBrigadeRecording(s), g = s.sectors[0].game
  g.match.terrainRules = 2
  const base = { side: 'blue' as const, sourceId: 'attacker', targetId: 'defender', to: { col: 4, row: 10 } }
  emitTerrainEffect(g, { ...base, terrain: { kind: 'blocked', terrainRules: 2, cover: 1, height: 1, exposure: 1, rawDamage: 0, adjustedDamage: 0, blocker: { col: 4, row: 11 } } })
  emitTerrainEffect(g, { ...base, terrain: { kind: 'direct', terrainRules: 2, cover: .5, height: 1.2, exposure: 1, rawDamage: 10, adjustedDamage: 6 } })
  emitTerrainEffect(g, { ...base, terrain: { kind: 'direct', terrainRules: 2, cover: .5, height: 1.2, exposure: 1, rawDamage: 10, adjustedDamage: 6 } })
  const report = buildBrigadeDebrief(JSON.parse(JSON.stringify(r)), 'blue')
  assert.equal(report.terrainEvidence!.length, 2)
  assert.match(report.terrainEvidence![0].description, /промежуточной клеткой E12/)
  assert.match(report.terrainEvidence![1].description, /Исходный урон 20, после множителей 12/)
  assert.match(report.terrainEvidence![1].description, /потери этим событием не измерены/)
  assert.deepEqual(report.terrainEvidence![1].cell, { col: 4, row: 10 })
})

test('strategic artillery report counts accepted strike once and never credits local guns', () => {
  const s = make(), g = s.sectors[0].game, r = ensureBrigadeRecording(s)
  g.outposts.push({ id: 'impact-target', side: 'red', x: 4, y: 10, troops: 100, level: 2, range: 2, size: 2, ready: true, buildTimer: 0, buildDuration: 1, connected: true, withdrawalLocked: false })
  assert.equal(applyBrigadeArtilleryCommand(s, { side: 'blue', sector: -1 }, { type: 'brigade-fire', shot: 1, commandId: 'aar-strike:1', sector: 0, to: { col: 4, row: 10 }, mode: 'precision' }), null)
  recordBrigadeStep(s)
  const strike = r.events.find(e => e.strike)!
  r.events.push({ ...strike, id: ++r.sequence })
  const report = buildBrigadeDebrief(JSON.parse(JSON.stringify(r)), 'blue')
  assert.equal(report.strategicArtillery!.shots, 1)
  assert.equal(report.strategicArtillery!.precision, 1)
  assert.equal(report.strategicArtillery!.troopCasualties, strike.strike!.troopCasualties)
  assert.equal(report.strategicArtillery!.troopCasualties, g.stats.casualties.red)
  assert.equal(report.insights.filter(e => e.id.startsWith('strike-')).length, 1)
  assert.match(report.insights.find(e => e.id.startsWith('strike-'))!.observation, /уже включён в общие потери/)
})


test('supply state inherited across compact frames survives JSON and preserves partial-effect evidence', () => {
  const s = make(), g = s.sectors[0].game
  g.columns.push({ id: 'blocker', side: 'blue', x: 1, y: 3, tx: 1, ty: 0, troops: 40, arrived: false, path: [{ col: 1, row: 0 }], pathIndex: 0, terrainExposure: 1, connected: true, engagement: null, disengagingFromContactIds: [] })
  const r = ensureBrigadeRecording(s)
  for (let seconds = 1; seconds <= 3; seconds++) { s.time = seconds; recordBrigadeStep(s) }
  const channel = { id: 'red-base:1,0', side: 'red' as const, open: true, blockedBy: [] as string[] }
  r.frames[0].supplyChannels = [[channel]]
  r.frames[1].supplyChannels = [[{ ...channel, open: false, blockedBy: ['blocker'] }]]
  delete r.frames[2].supplyChannels
  r.frames[3].supplyChannels = [[channel]]
  const restored = JSON.parse(JSON.stringify(r))
  const effect = buildBrigadeDebrief(restored, 'blue').operationAnalysis!.operations.find(o => o.unitIds.includes('blocker'))!.partialEffects[0]
  assert.equal(effect.durationSeconds, 1)
  assert.deepEqual(effect.evidenceRefs, ['frame:0:1:channel:red-base:1,0', 'frame:0:2:channel:red-base:1,0'])
})


test('compact reconnect snapshot seeds inherited channels without mutating full replay frames', () => {
  const s = make(), r = ensureBrigadeRecording(s)
  for (let seconds = 1; seconds <= 3; seconds++) { s.time = seconds; recordBrigadeStep(s) }
  assert.ok(r.frames[0].supplyChannels)
  assert.ok(r.frames.slice(1).every(f => !f.supplyChannels))
  const snapshot = recordingSnapshot(r)!
  assert.equal(snapshot.frames.length, 2)
  assert.deepEqual(snapshot.frames[0].supplyChannels, r.frames[0].supplyChannels)
  assert.equal(r.frames[2].supplyChannels, undefined)
  snapshot.frames[0].supplyChannels![0][0].blockedBy.push('changed')
  assert.deepEqual(r.frames[0].supplyChannels![0][0].blockedBy, [])
})
