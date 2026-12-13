import assert from 'node:assert/strict'
import { test } from 'node:test'
import { investigateBattle } from '../src/game/battleInvestigation'
import { summarizeTacticalReplay } from '../src/game/tacticalDebrief'
import type { BattleRecord, ReplayForce, ReplayFrame, ReplayRecording } from '../src/types'

const unit = (id: string, side: 'blue' | 'red', x: number, y: number, troops: number, kind: ReplayForce['kind'] = 'outpost'): ReplayForce => ({ id, side, x, y, troops, kind, ready: true })
const sight = Array.from({ length: 200 }, (_, i) => `${i % 10},${Math.floor(i / 10)}`)
const record: BattleRecord = { id: 'inquiry', roomCode: 'TRAIN-inquiry', side: 'blue', opponentName: 'ИИ', mapId: 'flat-v1', outcome: 'victory', reason: 'captured', ownLosses: 38, enemyLosses: 55, durationSeconds: 16, finishedAt: 1, replayAvailable: true, mode: 'training' }
function sample(t: number, forces: ReplayForce[]): ReplayFrame {
  return { tick: t * 20, seconds: t, forces, casualties: { blue: 38 * t / 16, red: 55 * t / 16 }, visibleCells: { blue: sight, red: sight },
    artillery: [{ side: 'blue', x: 4, y: 19, hp: 9 }, { side: 'red', x: 9, y: 0, hp: t < 16 ? 9 : 0 }] }
}
function replay(frames: ReplayFrame[]): ReplayRecording { return { revision: 2, authoritative: true, mapId: 'flat-v1', tickMs: 50, durationSeconds: 16, blueNickname: 'B', redNickname: 'R', frames, events: [] } }
function breakthrough(): ReplayRecording {
  return replay(Array.from({ length: 17 }, (_, t) => sample(t, [
    unit('spear', 'blue', 9, Math.max(1, 12 - t), 120 - t / 2, t < 11 ? 'column' : 'outpost'),
    unit('reserve', 'blue', 4, 17, 50, 'base'), unit('defender', 'red', 9, 8, 40), unit('distant', 'red', 0, 10, 100),
  ])))
}
test('concentration is supported by pre-existing mass, local balance, crossing and a connected outcome', () => {
  const result = investigateBattle(breakthrough(), record)
  const main = result.hypotheses.find(h => h.id === result.mainHypothesisId)!
  assert.equal(main.mechanism, 'concentration')
  assert.equal(main.status, 'supported')
  assert.equal(main.outcomeLinked, true)
  assert.equal(main.side, 'blue'); assert.equal(main.favorable, true)
  assert.match(result.headline, /120.*40/)
  assert.ok(main.evidenceIds.every(id => result.evidence.some(e => e.id === id)))
  assert.ok(main.endSeconds > main.startSeconds)
  assert.ok(summarizeTacticalReplay(breakthrough(), record).episodes.some(e => e.title === 'Местный перевес ударной группы'))
})
test('a failed concentration contradicts the success hypothesis despite the same favorable global exchange', () => {
  const r = breakthrough()
  for (const f of r.frames) { f.forces[0].y = 9; f.forces[0].troops = 120 - f.seconds * 5; f.forces[0].targetY = 0; f.artillery[1].hp = 9 }
  const result = investigateBattle(r, record)
  assert.equal(result.hypotheses.find(h => h.mechanism === 'concentration' && h.side === 'blue')?.status, 'contradicted')
  assert.ok(result.hypotheses.some(h => h.mechanism === 'blocked-concentration' && h.status === 'supported' && h.favorable === false))
  assert.ok(result.hypotheses.every(h => !h.outcomeLinked))
  assert.doesNotMatch(result.headline, /Главный подтверждённый фактор исхода/)
})
test('the same 38:55 global loss ratio supports different explanations on a guarded and an uncovered route', () => {
  const concentrated = investigateBattle(breakthrough(), record)
  const r = breakthrough()
  for (const f of r.frames) { f.forces[0].troops = 23; f.forces[1].troops = 31; f.forces = f.forces.filter(p => p.id !== 'defender') }
  const corridor = investigateBattle(r, record)
  assert.equal(concentrated.hypotheses.find(h => h.id === concentrated.mainHypothesisId)?.mechanism, 'concentration')
  assert.equal(corridor.hypotheses.find(h => h.id === corridor.mainHypothesisId)?.mechanism, 'uncovered-approach')
  assert.equal(concentrated.evidence.find(e => e.kind === 'global-losses')?.description, corridor.evidence.find(e => e.kind === 'global-losses')?.description)
  for (const result of [concentrated, corridor]) for (const h of result.hypotheses) assert.ok(h.evidenceIds.every(id => result.evidence.find(e => e.id === id)?.kind !== 'global-losses'))
})
function split(direction: 'advance' | 'retreat' = 'advance'): ReplayRecording {
  const sign = direction === 'advance' ? -1 : 1
  const r = replay(Array.from({ length: 9 }, (_, t) => sample(t, [
    unit('parent', 'blue', 9, 5, t < 1 ? 100 : 25), unit('defender', 'red', 8, 5, 30),
    ...(t < 1 ? [] : [unit('child', 'blue', 9, 5 + sign * (t - 1), 75, 'column')]),
  ])))
  r.durationSeconds = 8
  r.events = [
    { id: 'order', type: 'command', side: 'blue', action: 'deploy', tick: 20, seconds: 1, accepted: true, percentage: 75, from: { col: 9, row: 5 }, to: { col: 9, row: direction === 'advance' ? 0 : 12 } },
    { id: 'move', type: 'movement-start', side: 'blue', entityId: 'child', tick: 20, seconds: 1, from: { col: 9, row: 5 }, to: { col: 9, row: direction === 'advance' ? 0 : 12 } },
  ]
  return r
}
test('J6 to J1 through a 75% command is advancing disengagement, while a homeward route is withdrawal', () => {
  const advancing = investigateBattle(split(), { ...record, durationSeconds: 8 })
  assert.ok(advancing.lineages.some(l => l.sourceId === 'parent' && l.targetId === 'child' && l.kind === 'split'))
  assert.ok(advancing.hypotheses.some(h => h.mechanism === 'advancing-disengagement' && h.status === 'supported'))
  assert.equal(advancing.hypotheses.some(h => h.mechanism === 'withdrawal'), false)
  assert.ok(investigateBattle(split('retreat'), { ...record, durationSeconds: 8 }).hypotheses.some(h => h.mechanism === 'withdrawal' && h.status === 'supported'))
  assert.equal(summarizeTacticalReplay(split(), { ...record, durationSeconds: 8 }).episodes.some(e => e.title === 'Отход сохранил основную группу'), false)
})
test('a major split preserves the connected maneuver and does not count its source reduction as losses', () => {
  const r = breakthrough()
  for (const f of r.frames) if (f.seconds >= 5) {
    const main = f.forces[0]; main.id = 'child'; main.troops *= .75
    f.forces.push(unit('spear', 'blue', 9, 8, 30))
  }
  // Both source and child are at the observed source square on split tick.
  for (const f of r.frames) if (f.seconds >= 5) f.forces[0].y = Math.max(1, 13 - f.seconds)
  r.events = [
    { id: 'split-order', type: 'command', side: 'blue', action: 'deploy', accepted: true, seconds: 5, tick: 100, percentage: 75, from: { col: 9, row: 8 }, to: { col: 9, row: 1 } },
    { id: 'split-move', type: 'movement-start', side: 'blue', entityId: 'child', seconds: 5, tick: 100, from: { col: 9, row: 8 }, to: { col: 9, row: 1 } },
  ]
  // A source position issues deployments; it has already deployed at t=4.
  r.frames[4].forces[0].kind = 'outpost'
  const result = investigateBattle(r, record)
  assert.ok(result.lineages.some(l => l.sourceId === 'spear' && l.targetId === 'child'))
  const hypothesis = result.hypotheses.find(h => h.status === 'supported' && h.outcomeLinked)!
  assert.ok(hypothesis)
  const trajectory = result.evidence.find(e => hypothesis.evidenceIds.includes(e.id) && e.kind === 'trajectory')!
  assert.ok(trajectory.entityIds.includes('spear') && trajectory.entityIds.includes('child'))
  assert.ok(result.hypotheses.every(h => h.mechanism !== 'blocked-concentration'))
})
test('only explicit merge evidence establishes a new identity; co-location alone cannot connect a chain', () => {
  const r = breakthrough()
  for (const f of r.frames) if (f.seconds >= 6) f.forces[0].id = 'merged'
  r.events = [{ id: 'merge', type: 'merge', side: 'blue', entityId: 'spear', targetId: 'merged', amount: 117, seconds: 6, tick: 120, to: { col: 9, row: 6 } }]
  const result = investigateBattle(r, record)
  assert.ok(result.lineages.some(l => l.kind === 'merge'))
  assert.ok(result.hypotheses.some(h => h.missingEvidence.some(m => m.includes('индивидуальный вклад'))))
  r.events = []
  assert.deepEqual(investigateBattle(r, record).lineages, [])
})
test('gaps, recovered terminal frames and impossible jumps do not establish a causal chain to victory', () => {
  for (const mode of ['gap', 'recovered', 'jump'] as const) {
    const r = breakthrough()
    if (mode === 'gap') r.frames = r.frames.filter(f => f.seconds < 3 || f.seconds >= 12)
    if (mode === 'recovered') r.recoveredFromSeconds = 12
    if (mode === 'jump') for (const f of r.frames) f.forces[0].y = f.seconds < 11 ? 12 : 1
    const result = investigateBattle(r, record)
    assert.ok(result.hypotheses.every(h => !(h.status === 'supported' && h.outcomeLinked)), mode)
    assert.doesNotMatch(result.headline, /Главный подтверждённый фактор исхода/)
  }
})
test('source-resolved artillery impacts can support preparation; fire and global casualties alone cannot', () => {
  const r = breakthrough()
  r.events = [{ id: 'impact', type: 'artillery-impact', targetKind: 'troops', side: 'blue', entityId: 'shell', targetId: 'defender', amount: 20, seconds: 0, tick: 0 }]
  const result = investigateBattle(r, record)
  assert.ok(result.hypotheses.some(h => h.mechanism === 'artillery-preparation' && h.status === 'supported'))
  const p = result.evidence.find(e => e.kind === 'artillery-impact')!
  assert.deepEqual(p.eventIds, ['impact'])
  r.events = [{ id: 'fire', type: 'artillery-fire', side: 'blue', entityId: 'shell', seconds: 0, tick: 0 }]
  assert.ok(investigateBattle(r, record).hypotheses.filter(h => h.mechanism === 'artillery-preparation').every(h => h.status === 'insufficient'))
})
test('missing group identities retain formation evidence without fabricating individual lineage', () => {
  const r = breakthrough()
  for (const f of r.frames) for (const force of f.forces) delete force.id
  const result = investigateBattle(r, record)
  assert.deepEqual(result.lineages, [])
  const main = result.hypotheses.find(h => h.id === result.mainHypothesisId)!
  assert.equal(main.status, 'supported')
  assert.equal(main.mechanism, 'sector-breakthrough')
  assert.equal(main.outcomeLinked, false)
  assert.equal(main.outcomeConfidence, 'likely')
  assert.ok(main.evidenceIds.every(id => result.evidence.find(e => e.id === id)?.scope === 'local'))
  assert.ok(main.missingEvidence.some(text => /каждой группы/.test(text)))
})

test('a 12-troop flanking group matters even with an army of 160 and no exact terminal link', () => {
  const r = breakthrough()
  for (const f of r.frames) {
    f.forces[0].troops = 12
    f.forces[1].troops = 148
    f.forces = f.forces.filter(p => p.id !== 'defender')
    f.artillery[1].hp = 9
  }
  const result = investigateBattle(r, record)
  const main = result.hypotheses.find(h => h.id === result.mainHypothesisId)!
  assert.equal(main.status, 'supported')
  assert.equal(main.outcomeLinked, false)
  assert.equal(main.outcomeConfidence, 'likely')
  assert.ok(['uncovered-approach', 'flanking-manoeuvre'].includes(main.mechanism))
  assert.match(result.headline, /12/)
  assert.doesNotMatch(result.headline, /не установила|непрерывную связь|не доказана/)
})

test('a later unrecorded merge does not erase an already observed breakthrough', () => {
  const r = breakthrough()
  for (const f of r.frames) if (f.seconds >= 10) f.forces[0].id = 'merged-without-event'
  const result = investigateBattle(r, record)
  assert.ok(result.hypotheses.some(h => h.mechanism === 'concentration' && h.status === 'supported' && !h.outcomeLinked))
  assert.ok(result.mainHypothesisId)
  assert.deepEqual(result.lineages, [])
})

test('an incomplete replay keeps its supported local episode without claiming the final result', () => {
  const r = breakthrough()
  r.recoveredFromSeconds = 10
  const result = investigateBattle(r, record)
  assert.ok(result.mainHypothesisId)
  assert.ok(result.hypotheses.every(h => h.outcomeConfidence === 'episode'))
  assert.ok(result.limitations.some(text => /Завершение/.test(text)))
})

test('a single final frame never manufactures a causal explanation', () => {
  const r = breakthrough()
  r.frames = r.frames.slice(-1)
  const result = investigateBattle(r, record)
  assert.equal(result.mainHypothesisId, undefined)
  assert.equal(result.hypotheses.length, 0)
  assert.ok(result.limitations.length)
  assert.doesNotMatch(summarizeTacticalReplay(r, record).conclusion, /Проверка версий|непрерывную связь/)
})
test('passing several columns from a defender is not proof of a forceful breakthrough', () => {
  const r = breakthrough()
  for (const f of r.frames) f.forces.find(p => p.id === 'defender')!.x = 6
  const result = investigateBattle(r, record)
  assert.ok(result.hypotheses.filter(h => h.mechanism === 'concentration').every(h => h.status !== 'supported'))
  assert.notEqual(result.hypotheses.find(h => h.id === result.mainHypothesisId)?.mechanism, 'concentration')
})
test('a static defending group under fire is not called a failed attack without an attempted advance', () => {
  const r = breakthrough()
  for (const f of r.frames) { f.forces[0].kind = 'outpost'; f.forces[0].y = 9; f.forces[0].troops = 120 - f.seconds * 5; f.artillery[1].hp = 9 }
  assert.equal(investigateBattle(r, record).hypotheses.some(h => h.mechanism === 'blocked-concentration'), false)
})
test('artillery can create a corridor by destroying defenders before the group approaches', () => {
  const r = breakthrough()
  for (const f of r.frames) {
    f.forces[0].y = Math.max(1, 14 - f.seconds)
    if (f.seconds >= 1) f.forces = f.forces.filter(p => p.id !== 'defender')
  }
  r.events = [{ id: 'lethal', type: 'artillery-impact', side: 'blue', entityId: 'shell', targetId: 'defender', targetKind: 'troops', amount: 40, seconds: 1, tick: 20 }]
  const result = investigateBattle(r, record)
  assert.equal(result.hypotheses.find(h => h.id === result.mainHypothesisId)?.mechanism, 'artillery-preparation')
  assert.match(result.headline, /огонь создал проход/)
  assert.ok(result.hypotheses.filter(h => h.mechanism === 'uncovered-approach').every(h => h.status !== 'supported'))
})
test('long battles keep a bounded causal packet with no dangling evidence references', () => {
  const r = replay(Array.from({ length: 901 }, (_, t) => sample(t, [unit(`group-${Math.floor(t / 6)}`, 'blue', 9, 12 - t % 6, 80, 'column'), unit('distant', 'red', 0, 10, 100)])))
  r.durationSeconds = 900
  const result = investigateBattle(r, { ...record, durationSeconds: 900 })
  assert.ok(JSON.stringify(result).length < 66000)
  assert.ok(result.hypotheses.length <= 24)
  assert.ok(result.episodes.length <= 8)
  for (const h of result.hypotheses) for (const id of [...h.evidenceIds, ...h.counterEvidenceIds]) assert.ok(result.evidence.some(e => e.id === id))
  assert.ok(result.limitations.some(l => l.includes('В отчёте оставлены')))
})
