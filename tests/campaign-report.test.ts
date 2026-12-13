import assert from 'node:assert/strict'
import { beforeEach, afterEach, test } from 'node:test'
import { campaignReport, campaignReplayRecord } from '../src/game/campaign/report'
import { acknowledgeCampaignResult, finishCampaignAttempt, markCampaignReplayReady, readCampaign, saveCampaign, startCampaignAttempt, type CampaignResult } from '../src/game/campaign/progress'
import { MISSION_IDS, campaignCareer } from '../src/game/campaign/catalog'

const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
beforeEach(() => {
  const data = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  } })
})
afterEach(() => {
  if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})
const result = (mission: CampaignResult['mission'] = '01', patch: Partial<CampaignResult> = {}): CampaignResult => ({
  attemptId: 'CAMP-0123456789abcdef0123456789abcdef', mission, seed: 500, duration: 123.45,
  losses: 7.4, enemyLosses: 23.8, success: true, firstCompletion: true, finishedAt: 1000, ...patch,
})

test('completion stays pending across reload, acknowledgement does not grant another reward', () => {
  const attempt = startCampaignAttempt('report')
  const saved = finishCampaignAttempt('report', result('01', { attemptId: attempt.id, seed: attempt.seed }))!
  assert.equal(readCampaign('report').pendingReport, saved.attemptId)
  assert.equal(readCampaign('report').lastResult?.firstCompletion, true)
  acknowledgeCampaignResult('report', 'CAMP-stale')
  assert.equal(readCampaign('report').pendingReport, saved.attemptId)
  acknowledgeCampaignResult('report', saved.attemptId)
  acknowledgeCampaignResult('report', saved.attemptId)
  const progress = readCampaign('report')
  assert.equal(progress.pendingReport, undefined)
  assert.deepEqual(progress.completed, ['01'])
  assert.equal(campaignCareer(progress.completed).awards.length, 1)
  assert.equal(campaignReport(saved, progress.completed).selectedMission, '02')
})

test('mission three reports its earned promotion, failed and repeated runs do not create rewards', () => {
  const promotion = campaignReport(result('03'), ['01','02','03'])
  assert.deepEqual(promotion.reward, { kind: 'promotion', name: 'Майор', newlyEarned: true })
  assert.equal(promotion.rank, 'Майор')
  assert.equal(campaignReport(result('03', { success: false, firstCompletion: false }), ['01','02']).reward, null)
  const repeat = campaignReport(result('01', { firstCompletion: false }), MISSION_IDS)
  assert.equal(repeat.reward?.newlyEarned, false)
  assert.equal(repeat.rank, 'Полковник')
})

test('last mission acknowledges back to the completed campaign, failure keeps the same mission', () => {
  assert.equal(campaignReport(result('10'), MISSION_IDS).selectedMission, '10')
  assert.equal(campaignReport(result('07', { success: false }), MISSION_IDS.slice(0,6)).selectedMission, '07')
})

test('late replay save preserves a newer active attempt and an unacknowledged report', () => {
  const a = startCampaignAttempt('archive')
  const first = finishCampaignAttempt('archive', result('01', { attemptId: a.id, seed: a.seed }))!
  const next = startCampaignAttempt('archive', false, '02')
  const replayId = campaignReplayRecord(first).id
  const ready = markCampaignReplayReady('archive', first.attemptId, replayId)!
  assert.equal(ready.replayAvailable, true)
  assert.equal(readCampaign('archive').active?.id, next.id)
  assert.equal(readCampaign('archive').pendingReport, first.attemptId)
  assert.deepEqual(readCampaign('archive').completed, ['01'])
})

test('a late recording never replaces a more recent completed mission', () => {
  const first = result('01')
  const last = result('02', { attemptId: 'CAMP-newer' })
  saveCampaign('later', { revision: 1, completed: ['01','02'], active: null, lastResult: last,
    pendingReport: last.attemptId, history: { '01': first, '02': last } })
  markCampaignReplayReady('later', first.attemptId, `TRAIN-${first.attemptId}`)
  const p = readCampaign('later')
  assert.equal(p.lastResult?.attemptId, last.attemptId)
  assert.equal(p.pendingReport, last.attemptId)
  assert.equal(p.history?.['01']?.replayAvailable, true)
  assert.equal(p.history?.['02']?.replayAvailable, undefined)
})

test('campaign archive uses the supported training id and actual mission outcome', () => {
  const original = result('03', { success: false, battleWon: true, replayAvailable: true })
  const record = campaignReplayRecord(original)
  assert.match(record.id, /^TRAIN-[A-Za-z0-9-]{1,100}$/)
  assert.equal(record.id, `TRAIN-${original.attemptId}`)
  assert.equal(record.outcome, 'defeat')
  assert.equal(record.mode, 'training')
  assert.equal(record.ownLosses, 7)
  assert.equal(record.enemyLosses, 24)
  assert.equal(record.durationSeconds, 123.45)
  assert.equal(record.replayAvailable, true)
})

test('mission facts expose actual response and evacuation counts without inventing an artillery result', () => {
  const first = campaignReport(result('01', { scoutsRetained: 3, rearTroops: 21.9, responseSeconds: 12.2 }), ['01'])
  assert.ok(first.facts.some(f => f.includes('3 из 4')))
  assert.ok(first.facts.some(f => f.includes('21 бойцов')))
  assert.ok(first.facts.some(f => f.includes('12.2 с')))
  const exit = campaignReport(result('09', { initialCohort: 60, evacuated: 41, shots: 2, moves: 3 }), MISSION_IDS.slice(0,9))
  assert.ok(exit.facts.some(f => f.includes('41 из 60')))
  assert.ok(exit.facts.some(f => f.includes('2 на огонь, 3 на перемещение')))
  assert.ok(!exit.facts.some(f => f.includes('нейтрализована') || f.includes('уничтожена')))
})
