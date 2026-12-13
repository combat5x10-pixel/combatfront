import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { fireArtillery, applyOpponentFire, updateGameState } from '../src/core/mechanics/mechanic1/update'
import { createGameSnapshot, hydrateGameSnapshot, isValidGameSnapshot } from '../src/core/mechanics/mechanic1/snapshot'
import { summarizeArtillery, normalizeArtilleryMetric } from '../src/core/artilleryMetrics'
import { captureReplayFrame } from '../src/game/replayFrame'
import { createReplayTracker, observeReplayState } from '../src/game/replayRecorder'
import { normalizeBattleRecord, normalizeReplayRecording } from '../src/game/runtimeValidation'
import { parseRoomBattleSummary } from '../src/firebase/roomValidation'
import type { GameState } from '../src/core/mechanics/mechanic1/game-types'
import { CONFIG } from '../src/core/mechanics/mechanic1/config'

const advance = (state: GameState, seconds: number) => {
  for (let t = 0; t < seconds - 1e-9; t += .05) updateGameState(state, .05, {baseRegeneration: false, artilleryObjective: false})
}

test('actual launches and impacts are side-attributed; rejection, miss and overkill are honest', () => {
  const state = initGameState('blue')
  const tracker = createReplayTracker()
  observeReplayState(tracker, state, false)
  const target = state.redBases[0]
  target.troops = 2
  const before = state.stats.casualties.red
  assert.equal(fireArtillery(state, 'blue', target.x, target.y), true)
  assert.equal(fireArtillery(state, 'blue', target.x, target.y), false)
  assert.equal(applyOpponentFire(state, 'red', 0, 0, 0, 10, 'outpost'), true)
  advance(state, 5)
  const metrics = summarizeArtillery(state)!
  assert.equal(metrics.blue.shotsFired, 1)
  assert.equal(metrics.blue.shotsResolved, 1)
  assert.equal(metrics.blue.effectiveShots, 1)
  assert.equal(metrics.blue.troopCasualties, 2, 'only actual loss, not shell potential')
  assert.equal(state.stats.casualties.red - before, 2)
  assert.equal(metrics.blue.efficiency, 2)
  assert.equal(metrics.red.shotsFired, 1)
  assert.equal(metrics.red.shotsResolved, 1)
  assert.equal(metrics.red.effectiveShots, 0, 'empty-cell impact is a miss')
  assert.equal(metrics.red.troopCasualties, 0)
  assert.equal(metrics.blue.confirmedTroopCasualties, 0, 'hidden impact cannot be disclosed by live HUD')
  const impact = tracker.events.find(event => event.type === 'artillery-impact')
  assert.equal(impact?.targetId, target.id)
  assert.equal(impact?.side, 'blue')
  assert.equal(impact?.targetKind, 'troops')
  assert.equal(impact?.amount, 2)
})

test('gun destruction is separate from troop damage and counted once for both sides', () => {
  const state = initGameState('red')
  state.blueArt.hp = 1
  assert.equal(fireArtillery(state, 'red', state.blueArt.x, state.blueArt.y), true)
  advance(state, 5)
  const metrics = summarizeArtillery(state)!
  assert.equal(metrics.red.gunDamage, 1)
  assert.equal(metrics.red.enemyGunsDestroyedByShells, 1)
  assert.equal(metrics.red.enemyGunsNeutralized, 1)
  assert.equal(metrics.red.troopCasualties, 0)
  assert.equal(metrics.red.effectiveShots, 1)
  assert.equal(metrics.blue.ownGunsLost, 1)
  advance(state, 5)
  assert.equal(summarizeArtillery(state)!.blue.ownGunsLost, 1)
})

test('idle time excludes reload, movement, redeployment, suppression and lost guns', () => {
  const state = initGameState('blue')
  advance(state, 1)
  assert.ok(Math.abs(state.stats.artillery!.blue.readyIdleSeconds - 1) < 1e-8)
  assert.equal(fireArtillery(state, 'blue', 0, 10), true)
  advance(state, CONFIG.artilleryReload)
  assert.ok(Math.abs(state.stats.artillery!.blue.readyIdleSeconds - 1) < 1e-6)
  advance(state, 1)
  const previous = state.stats.artillery!.blue.readyIdleSeconds
  for (const setup of [
    () => { state.blueArt.suppressed = true },
    () => { state.blueArt.moving = true; state.blueArt.targetX = 9; state.blueArt.targetY = 19 },
    () => { state.blueArt.moving = false; state.blueArt.redeployTimer = 2 },
    () => { state.blueArt.redeployTimer = 0; state.blueArt.hp = 0 },
  ]) {
    setup()
    updateGameState(state, .05, {baseRegeneration: false, artilleryObjective: false})
    assert.ok(Math.abs(state.stats.artillery!.blue.readyIdleSeconds - previous) < 1e-6)
  }
})

test('mid-flight snapshot preserves cumulative metrics; legacy continuation is partial', () => {
  const host = initGameState('blue')
  const target = host.redBases[0]
  fireArtillery(host, 'blue', target.x, target.y)
  advance(host, .2)
  const guest = initGameState('red')
  const snapshot = createGameSnapshot(host)
  assert.equal(hydrateGameSnapshot(guest, snapshot, 'red'), true)
  advance(host, 5); advance(guest, 5)
  assert.deepEqual(summarizeArtillery(guest), summarizeArtillery(host))
  const legacy = createGameSnapshot(host)
  delete legacy.stats.artillery
  assert.equal(hydrateGameSnapshot(guest, legacy, 'red'), true)
  advance(guest, .1)
  assert.equal(summarizeArtillery(guest)!.blue.complete, false)
  assert.equal(summarizeArtillery(guest)!.blue.shotsFired, 1, 'legacy checkpoint must not reset a running viewer counter')
  assert.equal(summarizeArtillery(guest)!.blue.partial, true)
  const fresh = initGameState('red')
  assert.equal(hydrateGameSnapshot(fresh, legacy, 'red'), true)
  advance(fresh,.1)
  assert.ok(summarizeArtillery(fresh)!.blue.trackingStartedAtSeconds > 0)
  const invalid = createGameSnapshot(host)
  invalid.stats.artillery!.blue.effectiveShots = 999
  assert.equal(isValidGameSnapshot(invalid), false)
})

test('metrics survive record, replay and canonical room normalization without invented legacy zeroes', () => {
  const state = initGameState('blue')
  advance(state, 2)
  const artillery = summarizeArtillery(state)!
  const base = {id:'TRAIN-test', roomCode:'TRAIN-test', side:'blue', opponentName:'Bot', mapId:'flat-v1', outcome:'victory', reason:'captured', ownLosses:0, enemyLosses:0, durationSeconds:2, finishedAt:1000, replayAvailable:true, mode:'training'}
  assert.deepEqual(normalizeBattleRecord({...base, artillery: artillery.blue})?.artillery, artillery.blue)
  assert.equal(normalizeBattleRecord(base)?.artillery, undefined)
  const recording = normalizeReplayRecording({revision:2, authoritative:true, mapId:'flat-v1', tickMs:50, durationSeconds:2, blueNickname:'B',redNickname:'R',frames:[captureReplayFrame(state,false)],artillery})!
  assert.deepEqual(recording.artillery, artillery)
  assert.deepEqual(recording.frames[0].artilleryMetrics, artillery)
  assert.deepEqual(parseRoomBattleSummary({authoritative:true,mapId:'flat-v1',durationSeconds:2,blueLosses:0,redLosses:0,blueNickname:'B',redNickname:'R',replayAvailable:true,artillery})?.artillery, artillery)
  assert.equal(normalizeArtilleryMetric({...artillery.blue,efficiency:1000})?.efficiency, 0, 'derive, do not trust a supplied ratio')
  assert.equal(normalizeArtilleryMetric({...artillery.blue,shotsFired:NaN}), undefined)
})

// Evaluate only generated .validate expressions using a small DataSnapshot
// adapter. Authorization rules remain unchanged and are outside this unit test.
class Snapshot {
  constructor(readonly value: any) {}
  val() { return this.value }
  exists() { return this.value !== undefined && this.value !== null }
  child(key: string) { return new Snapshot(this.value?.[key]) }
  isNumber() { return typeof this.value === 'number' && Number.isFinite(this.value) }
  isBoolean() { return typeof this.value === 'boolean' }
  hasChildren(names: string[]) { return !!this.value && names.every(name => this.value[name] !== undefined && this.value[name] !== null) }
}
function validates(rule: any, value: any): boolean {
  if (value === undefined || value === null) return true
  if (rule['.validate'] === false) return false
  if (typeof rule['.validate'] === 'string' && !Function('newData', `return (${rule['.validate']})`)(new Snapshot(value))) return false
  if (typeof value !== 'object') return true
  return Object.entries(value).every(([key, child]) => validates(rule[key] ?? rule.$other ?? {}, child))
}

test('all Firebase storage schemas admit typed metrics and reject malformed counter data', () => {
  const rules = JSON.parse(readFileSync('database.rules.json','utf8')).rules
  const state = initGameState('blue'); advance(state, 1)
  const metrics = summarizeArtillery(state)!
  const paths = [
    'rooms/$roomId/result/summary/artillery', 'rooms/$roomId/replay/artillery',
    'rooms/$roomId/replay/frames/$frameId/artilleryMetrics',
    'rooms/$roomId/replayChunks/$generationId/$chunkId/frames/$frameId/artilleryMetrics',
    'trainingReplays/$uid/$trainingId/artillery',
    'trainingReplays/$uid/$trainingId/frames/$frameId/artilleryMetrics',
    'trainingReplayChunks/$uid/$trainingId/$generationId/$chunkId/frames/$frameId/artilleryMetrics',
  ]
  for (const path of paths) {
    const rule = path.split('/').reduce((n, key) => n[key],rules)
    assert.ok(validates(rule, metrics), path)
    assert.equal(validates(rule, {...metrics, admin:true}), false, path)
    assert.equal(validates(rule, {...metrics, blue:{...metrics.blue,effectiveShots:10}}),false,path)
  }
  for (const path of ['profiles/$uid/records/$recordId/artillery','trainingJournal/$uid/$trainingId/artillery']) {
    const rule = path.split('/').reduce((n,key)=>n[key],rules)
    assert.ok(validates(rule,metrics.blue))
    assert.equal(validates(rule,{...metrics.blue,shotsFired:-1}),false)
  }
  assert.ok(validates(rules.rooms.$roomId.sync.state.stats.artillery,state.stats.artillery))
})

test('legacy remote copies omit only new telemetry, preserve local archives and rehash replay chunks', async () => {
  const { artilleryFirebasePayload } = await import('../src/game/artilleryStorage')
  const { replayFrameStateHash, splitReplayChunks, replayContentChecksum } = await import('../src/game/replayChunks')
  const state = initGameState('blue')
  const tracker = createReplayTracker(); observeReplayState(tracker,state,false)
  fireArtillery(state,'blue',state.redBases[0].x,state.redBases[0].y)
  advance(state,5)
  const frame = captureReplayFrame(state,false)
  frame.stateHash = replayFrameStateHash(frame)
  const recording = {revision:2 as const,authoritative:true,mapId:state.match.mapId,tickMs:50,durationSeconds:5,blueNickname:'B',redNickname:'R',frames:[frame],events:tracker.events,artillery:summarizeArtillery(state)}
  const legacy = artilleryFirebasePayload(recording,false)
  assert.equal(legacy.artillery,undefined)
  assert.equal(legacy.frames[0].artilleryMetrics,undefined)
  assert.ok(legacy.frames[0].artillery.length === 2,'gun positions are gameplay data, not optional metrics')
  assert.equal(legacy.events.some(event=>event.type==='artillery-impact'),false)
  assert.ok(recording.artillery,'full original retained')
  assert.ok(recording.frames[0].artilleryMetrics)
  assert.ok(recording.events.some(event=>event.type==='artillery-impact'))
  assert.equal(legacy.frames[0].stateHash,replayFrameStateHash(legacy.frames[0]))
  assert.notEqual(legacy.frames[0].stateHash,frame.stateHash)
  const chunks=splitReplayChunks(legacy)
  assert.equal(chunks[0].frames[0].stateHash,legacy.frames[0].stateHash)
  assert.ok(replayContentChecksum(legacy))
  const stripped = artilleryFirebasePayload({state:createGameSnapshot(state),summary:{artillery:recording.artillery},record:{artillery:recording.artillery!.blue}},false)
  assert.equal(stripped.state.stats.artillery,undefined)
  assert.equal(stripped.summary.artillery,undefined)
  assert.equal(stripped.record.artillery,undefined)
  assert.equal(isValidGameSnapshot(stripped.state),true)
  assert.equal(artilleryFirebasePayload(recording,true),recording,'matching backend schema preserves complete data')
})
