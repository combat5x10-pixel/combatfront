import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeObservedOperations, analyzeBattalionOperations, type OperationFrame, type OperationEvent } from '../src/game/operationAnalysis'
import { operationCards } from '../src/ui/operationCards'

function twoGroups() {
  const frames: OperationFrame[] = Array.from({ length: 6 }, (_, seconds) => ({ seconds, sector: 0,
    units: [
      ...(seconds < 4 ? [{ id: 'left', side: 'blue' as const, kind: 'column' as const, x: 1, y: Math.max(13, 15 - seconds), troops: [40, 35, 30, 20][seconds], target: { col: 1, row: 2 } }] : []),
      { id: seconds < 5 ? 'right' : 'right:outpost', side: 'blue' as const, kind: seconds < 5 ? 'column' as const : 'outpost' as const, x: 8, y: 15 - seconds, troops: 50, target: { col: 8, row: 10 } },
    ], supplyChannels: [{ id: 'red-base:4,0', side: 'red', open: seconds === 0 || seconds >= 4, blockedBy: seconds >= 1 && seconds <= 3 ? ['left', 'other-blocker'] : [] }],
  }))
  const events: OperationEvent[] = [
    { id: 'move-left', seconds: 0, sector: 0, side: 'blue', kind: 'move', entityId: 'left', from: { col: 1, row: 15 }, to: { col: 1, row: 2 } },
    { id: 'move-right', seconds: 0, sector: 0, side: 'blue', kind: 'move', entityId: 'right', from: { col: 8, row: 15 }, to: { col: 8, row: 10 } },
    { id: 'lost-left', seconds: 3.9, sector: 0, side: 'blue', kind: 'lost', entityId: 'left' },
    { id: 'arrived-right', seconds: 5, sector: 0, side: 'blue', kind: 'arrival', entityId: 'right', targetId: 'right:outpost', to: { col: 8, row: 10 } },
  ]
  return { frames, events, endSeconds: 5 }
}

test('two independent groups remain separate; failed attempt retains measured partial supply effect', () => {
  const analysis = analyzeObservedOperations(twoGroups())
  assert.equal(analysis.operations.length, 2)
  const left = analysis.operations.find(p => p.unitIds.includes('left'))!, right = analysis.operations.find(p => p.unitIds.includes('right'))!
  assert.equal(left.outcome, 'lost'); assert.equal(right.outcome, 'reached')
  assert.equal(left.observedLosses, 40); assert.equal(right.observedLosses, 0)
  assert.equal(left.partialEffects.length, 1)
  assert.equal(left.partialEffects[0].durationSeconds, 2)
  assert.deepEqual(left.partialEffects[0].channelIds, ['red-base:4,0'])
  assert.deepEqual(left.concurrentOperationIds, [right.id])
  assert.match(left.consequence, /Частичный полезный эффект подтверждён/)
  assert.match(left.consequence, /намеренное взаимодействие не доказано/)
  assert.match(left.partialEffects[0].description, /не доказательство единоличной блокады/)
  assert.deepEqual(left.evidenceEventIds, ['move-left', 'lost-left'])
  assert.deepEqual(left.replay, { seconds: 0, endSeconds: 3.9, sector: 0, cell: { col: 1, row: 15 } })
})

test('a channel closure without engine-linked blocker never credits a nearby group', () => {
  const input = twoGroups()
  input.frames.forEach(frame => frame.supplyChannels!.forEach(channel => { channel.blockedBy = ['unrelated'] }))
  assert.ok(analyzeObservedOperations(input).operations.every(p => !p.partialEffects.length))
})

test('gaps do not fabricate continuous channel closure, loss or a successful target', () => {
  const input = twoGroups(); input.frames = [input.frames[0], input.frames[3], input.frames[5]]
  const analysis = analyzeObservedOperations(input)
  assert.ok(analysis.operations.every(p => p.outcome === 'unknown' && p.observedLosses === null))
  assert.ok(analysis.operations.every(p => !p.partialEffects.length))
})

test('a recorded split is a transfer, not a casualty; its child remains independently traceable', () => {
  const input = twoGroups(); input.frames = input.frames.slice(0, 3); input.endSeconds = 2
  input.frames[0].units[0].troops = 100
  input.frames[1].units[0].troops = 50; input.frames[2].units[0].troops = 50
  input.events = [input.events[0], { id: 'split-left', seconds: 1, sector: 0, side: 'blue', kind: 'split', entityId: 'left', targetId: 'detachment', amount: 50 }]
  const left = analyzeObservedOperations(input).operations.find(p => p.unitIds.includes('left'))!
  assert.equal(left.observedLosses, 0); assert.equal(left.lineage[0].kind, 'split')
})

test('legacy recordings explicitly lack logistics evidence and recovered endpoint is excluded', () => {
  const analysis = analyzeBattalionOperations({ revision: 2, authoritative: true, mapId: 'mining-v1', tickMs: 50, blueNickname: '', redNickname: '', durationSeconds: 20, recoveredFromSeconds: 1,
    frames: [0, 1, 20].map(seconds => ({ tick: seconds * 20, seconds, artillery: [], forces: [{ id: 'unit', side: 'blue', kind: 'column', x: 3, y: 15 - seconds, troops: 10, targetX: 3, targetY: 0 }] })) })
  assert.equal(analysis.operations[0].endSeconds, 1)
  assert.ok(analysis.limitations.some(text => /Состояния каналов.*не записаны/.test(text)))
  assert.ok(analysis.limitations.some(text => /неполна/.test(text)))
})

test('operation cards expose both attempts, their evidence and exact replay anchors safely', () => {
  const analysis = analyzeObservedOperations(twoGroups())
  analysis.operations[0].unitIds.push('<script>')
  const html = operationCards(analysis, 'blue', () => 'РО-05')
  assert.match(html, /data-operation-id="observed-0:blue:left"/)
  assert.match(html, /data-insight-seconds="0"/)
  assert.match(html, /Группа потеряна/); assert.match(html, /Клетка достигнута/)
  assert.match(html, /есть частичный эффект/); assert.match(html, /&lt;script&gt;/)
  assert.doesNotMatch(html, /<script>/)
})
