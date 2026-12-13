import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { finishCampaignAttempt, resetCampaign, readCampaign, saveCampaign, startCampaignAttempt } from '../src/game/campaign/progress'
import { missionVariant } from '../src/game/campaign/mission01'

const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
beforeEach(() => {
  const values = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  } })
})
afterEach(() => {
  if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

test('campaign progress records one completion and rotates the attack family on a fresh attempt', () => {
  const attempt = startCampaignAttempt('captain')
  assert.equal(readCampaign('captain').active?.id, attempt.id)
  assert.equal(readCampaign('another-captain').active, null)
  finishCampaignAttempt('captain', { attemptId: attempt.id, success: true, seed: attempt.seed,
    duration: 90, losses: 12, enemyLosses: 14, finishedAt: Date.now() })
  assert.deepEqual(readCampaign('captain').completed, ['01'])
  assert.equal(readCampaign('captain').active, null)
  const same = startCampaignAttempt('captain', true)
  assert.equal(same.seed, attempt.seed)
  const another = startCampaignAttempt('captain')
  assert.notEqual(missionVariant(another.seed), missionVariant(attempt.seed))
  finishCampaignAttempt('captain', { attemptId: another.id, success: true, seed: another.seed,
    duration: 75, losses: 10, enemyLosses: 12, finishedAt: Date.now() })
  assert.deepEqual(readCampaign('captain').completed, ['01'])
})

test('a battle victory without the teaching objective never grants campaign completion', () => {
  const attempt = startCampaignAttempt('captain')
  finishCampaignAttempt('captain', { attemptId: attempt.id, success: false, battleWon: true,
    seed: attempt.seed, duration: 8, losses: 0, enemyLosses: 0, finishedAt: Date.now() })
  assert.deepEqual(readCampaign('captain').completed, [])
  assert.equal(readCampaign('captain').lastResult?.battleWon, true)
})

test('a late completion cannot discard a different active attempt', () => {
  const old = startCampaignAttempt('captain')
  const active = startCampaignAttempt('captain')
  finishCampaignAttempt('captain', { attemptId: old.id, success: true,
    seed: old.seed, duration: 30, losses: 10, enemyLosses: 10, finishedAt: Date.now() })
  assert.equal(readCampaign('captain').active?.id, active.id)
  assert.deepEqual(readCampaign('captain').completed, [])
})

test('campaign storage failure is observable rather than a false save success', () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') },
  } })
  assert.throws(() => saveCampaign('captain', { revision: 1, completed: [], active: null, lastResult: null }), /QuotaExceededError/)
  assert.throws(() => startCampaignAttempt('captain'), /QuotaExceededError/)
})

test('old stalled mission is replaced while earned progress is preserved', () => {
  const attempt = startCampaignAttempt('migration')
  const old = { ...attempt }; delete old.scenarioRevision
  saveCampaign('migration', { revision: 1, completed: ['01'], active: old, lastResult: null })
  assert.equal(readCampaign('migration').active, null)
  assert.deepEqual(readCampaign('migration').completed, ['01'])
  assert.equal(startCampaignAttempt('migration').scenarioRevision, 2)
})


test('all chapters unlock in order and replay never duplicates rank or awards', async () => {
  const { MISSION_IDS, campaignCareer, missionUnlocked } = await import('../src/game/campaign/catalog')
  assert.throws(()=>startCampaignAttempt('career',false,'10'))
  for(const id of MISSION_IDS){
    assert.equal(missionUnlocked(id,readCampaign('career').completed),true)
    const a=startCampaignAttempt('career',false,id)
    const result=finishCampaignAttempt('career',{mission:id,attemptId:a.id,success:true,seed:a.seed,duration:90,losses:4,enemyLosses:20,finishedAt:Date.now()})
    assert.equal(result.firstCompletion,true)
  }
  const p=readCampaign('career');assert.deepEqual(p.completed,MISSION_IDS)
  assert.equal(campaignCareer(p.completed).rank,'Полковник')
  assert.equal(campaignCareer(p.completed).awards.length,7)
  const repeat=startCampaignAttempt('career',false,'10')
  const result=finishCampaignAttempt('career',{mission:'10',attemptId:repeat.id,success:true,seed:repeat.seed,duration:60,losses:0,enemyLosses:30,finishedAt:Date.now()})
  assert.equal(result.firstCompletion,false)
  assert.equal(readCampaign('career').completed.length,10)
  assert.equal(campaignCareer(readCampaign('career').completed).awards.length,7)
})

test('restart uses the active seed and a fresh draft identity while retaining completed chapters',async()=>{
  const {restartCampaignAttempt}=await import('../src/game/campaign/progress')
  saveCampaign('restart',{revision:1,completed:['01','02','03','04','05','06','07','08','09'],active:null,lastResult:null})
  const old=startCampaignAttempt('restart',false,'10')
  const fresh=restartCampaignAttempt('restart',old.id)
  assert.notEqual(fresh.id,old.id);assert.equal(fresh.seed,old.seed);assert.deepEqual(fresh.config,old.config)
  assert.equal(readCampaign('restart').completed.length,9)
  assert.equal(finishCampaignAttempt('restart',{attemptId:old.id,mission:'10',success:true,seed:old.seed,duration:10,losses:0,enemyLosses:1,finishedAt:Date.now()}),null)
  const variant=restartCampaignAttempt('restart',fresh.id,true)
  assert.notEqual(variant.id,fresh.id);assert.notEqual(missionVariant(variant.seed),missionVariant(fresh.seed))
})
test('old final mission is migrated without removing the nine earned chapters',()=>{
  saveCampaign('upgrade',{revision:1,completed:['01','02','03','04','05','06','07','08','09'],active:null,lastResult:null})
  const active=startCampaignAttempt('upgrade',false,'10')
  localStorage.setItem('combat_campaign_v1:upgrade',JSON.stringify({...readCampaign('upgrade'),active:{...active,scenarioRevision:3}}))
  const progress=readCampaign('upgrade');assert.equal(progress.active,null);assert.equal(progress.updatedMission,'10');assert.equal(progress.completed.length,9)
  assert.equal(startCampaignAttempt('upgrade',false,'10').scenarioRevision,4)
})


test('reset discards campaign career and active attempt without touching another account or battle data', () => {
  const first = startCampaignAttempt('reset-captain')
  finishCampaignAttempt('reset-captain',{attemptId:first.id,seed:first.seed,success:true,duration:60,losses:2,enemyLosses:12,finishedAt:Date.now()})
  const active = startCampaignAttempt('reset-captain',false,'02')
  const other = startCampaignAttempt('other-captain')
  localStorage.setItem('combat_battle_history:reset-captain','keep')
  resetCampaign('reset-captain')
  const result = readCampaign('reset-captain')
  assert.deepEqual(result.completed,[])
  assert.equal(result.active,null)
  assert.equal(result.lastResult,null)
  assert.deepEqual(result.history,{})
  assert.equal(readCampaign('other-captain').active?.id,other.id)
  assert.equal(localStorage.getItem('combat_battle_history:reset-captain'),'keep')
  assert.equal(finishCampaignAttempt('reset-captain',{attemptId:active.id,seed:active.seed,success:true,duration:60,losses:2,enemyLosses:12,finishedAt:Date.now()}),null)
})
