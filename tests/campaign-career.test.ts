import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { AWARDS, MISSIONS, MISSION_IDS, ALL_MISSION_IDS, campaignCareer, isMissionId } from '../src/game/campaign/catalog'
import { CAMPAIGN_CHAPTERS, PLANNED_CHAPTERS, FUTURE_COMMAND_SCOPES } from '../src/game/campaign/chapters'
import { readCampaign, saveCampaign, startCampaignAttempt, finishCampaignAttempt } from '../src/game/campaign/progress'

const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
beforeEach(() => {
  const values = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  } })
})
afterEach(() => {
  if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

test('the ten-mission campaign promotes only after 03, 06 and 10', () => {
  assert.equal(campaignCareer([]).rank, 'Капитан')
  const ranks = ['Капитан', 'Капитан', 'Майор', 'Майор', 'Майор', 'Подполковник', 'Подполковник', 'Подполковник', 'Подполковник', 'Полковник']
  const changes: Array<[string, string]> = []
  let previous = 'Капитан'
  for (const [index, id] of MISSION_IDS.entries()) {
    const career = campaignCareer(MISSION_IDS.slice(0, index + 1))
    assert.equal(career.rank, ranks[index], `rank after mission ${id}`)
    assert.equal(career.position, 'Командир батальона')
    if (career.rank !== previous) changes.push([id, career.rank])
    previous = career.rank
  }
  assert.deepEqual(changes, [['03', 'Майор'], ['06', 'Подполковник'], ['10', 'Полковник']])
  assert.deepEqual(MISSION_IDS.filter(id => MISSIONS[id].promotion), ['03', '06', '10'])
})

test('every remaining mission gives one distinct award, and no promotion also gives an award', () => {
  const awardMissions = ['01', '02', '04', '05', '07', '08', '09']
  assert.deepEqual(MISSION_IDS.filter(id => MISSIONS[id].award), awardMissions)
  assert.equal(Object.keys(AWARDS).length, 7)
  assert.equal(new Set(Object.values(AWARDS).map(award => award.name)).size, 7)
  for (const id of MISSION_IDS) {
    const mission = MISSIONS[id]
    assert.equal(Number(!!mission.promotion) + Number(!!mission.award), 1, `one reward for mission ${id}`)
    if (mission.award) assert.equal(AWARDS[mission.award].mission, id)
    if (mission.promotion) assert.equal(mission.promotion, mission.rank)
  }
  const full = campaignCareer(MISSION_IDS)
  assert.deepEqual(full.awards.map(award => award.mission), awardMissions)
  assert.equal(campaignCareer([...MISSION_IDS, ...MISSION_IDS, '11', 'bad']).awards.length, 7)
})

test('legacy nine- and ten-mission profiles derive the new career without rewriting their saved battles', () => {
  for (const count of [9, 10]) {
    const mission = MISSION_IDS[count - 1], uid = `legacy-${count}`
    const result = { mission, attemptId: `CAMP-legacy-${count}`, success: true, seed: 314,
      duration: 240, losses: 14, enemyLosses: 30, finishedAt: 1789974000000, firstCompletion: true }
    saveCampaign(uid, { revision: 1, completed: [...MISSION_IDS.slice(0, count)], active: null,
      lastResult: result, history: { [mission]: result } })
    const before = localStorage.getItem(`combat_campaign_v1:${uid}`)
    const progress = readCampaign(uid), career = campaignCareer(progress.completed)
    assert.equal(career.rank, count === 9 ? 'Подполковник' : 'Полковник')
    assert.equal(career.awards.length, 7)
    assert.equal(progress.lastResult!.duration, 240)
    assert.equal(progress.history![mission]!.attemptId, result.attemptId)
    assert.equal(localStorage.getItem(`combat_campaign_v1:${uid}`), before)
  }
})

test('a failed promotion mission gives no promotion; replaying an earlier award never demotes the player or duplicates awards', () => {
  saveCampaign('career-failure', { revision: 1, completed: ['01', '02'], active: null, lastResult: null })
  const failed = startCampaignAttempt('career-failure', false, '03')
  finishCampaignAttempt('career-failure', { mission: '03', attemptId: failed.id, seed: failed.seed,
    success: false, duration: 100, losses: 30, enemyLosses: 5, finishedAt: Date.now() })
  const beforePromotion = campaignCareer(readCampaign('career-failure').completed)
  assert.equal(beforePromotion.rank, 'Капитан'); assert.equal(beforePromotion.awards.length, 2)

  saveCampaign('career-repeat', { revision: 1, completed: [...MISSION_IDS], active: null, lastResult: null })
  const replay = startCampaignAttempt('career-repeat', false, '02')
  const result = finishCampaignAttempt('career-repeat', { mission: '02', attemptId: replay.id, seed: replay.seed,
    success: true, duration: 100, losses: 2, enemyLosses: 12, finishedAt: Date.now() })
  assert.equal(result!.firstCompletion, false)
  const unchanged = campaignCareer(readCampaign('career-repeat').completed)
  assert.equal(unchanged.rank, 'Полковник'); assert.equal(unchanged.awards.length, 7)
})

test('company memoirs are available alongside the original chapter; three expansions remain planned', () => {
  assert.equal(CAMPAIGN_CHAPTERS.length, 5)
  assert.equal(new Set(CAMPAIGN_CHAPTERS.map(chapter => chapter.id)).size, 5)
  assert.deepEqual(CAMPAIGN_CHAPTERS.filter(chapter => chapter.status === 'available').map(chapter => [chapter.id, chapter.access]), [['kombat', 'free'],['company-memories','test']])
  assert.deepEqual(PLANNED_CHAPTERS.map(chapter => chapter.title), ['Карьера полковника', 'Крест Генерала', 'Политика Главкома'])
  assert.equal(PLANNED_CHAPTERS.length, 3)
  for (const chapter of PLANNED_CHAPTERS) {
    assert.equal(chapter.access, 'subscription'); assert.equal(chapter.status, 'planned')
    assert.equal(isMissionId(chapter.id), false)
  }
  assert.deepEqual(Object.keys(MISSIONS).sort(), [...ALL_MISSION_IDS].sort())
  assert.equal(isMissionId('11'), false)
})

test('future command scale describes ten fronts of ten sectors, one hundred sectors total', () => {
  const scopes = FUTURE_COMMAND_SCOPES
  assert.equal(scopes.sector.parent, 'front')
  assert.equal(scopes.front.parent, 'theater')
  assert.equal(scopes.theater.parent, null)
  assert.equal(scopes.front.maxChildren, 10)
  assert.equal(scopes.theater.maxChildren, 10)
  assert.equal(scopes.front.maxChildren * scopes.theater.maxChildren, 100)
})
