import test from 'node:test'
import assert from 'node:assert/strict'
import { enemyDefaults, type EnemyTuning } from '../src/core/enemy-ai'
import { ACADEMY_RULES, COMMANDERS, emptyAcademy, tuningFingerprint, type CommanderId, type TrialMetric } from '../src/game/academy/domain'
import { advanceBenchmark, advanceTournament, benchmarkFixtures, createBenchmark, createTournament, mentoringCandidates,
  tournamentFixtures, type AcademyTournament } from '../src/game/academy/benchmarks'
import { ACADEMY_TASK_HORIZON_SECONDS, runAcademyScenario } from '../src/game/academy/training'

const profiles = () => Object.fromEntries(COMMANDERS.map(person => [person.id, enemyDefaults('basic')])) as Record<CommanderId, EnemyTuning>

test('100 distinct successful real-engine scenarios finish without policy drift or fabricated win rate', {timeout:180000}, () => {
  const tuning = enemyDefaults('basic'), initial = createBenchmark('hundred-real', 'enemy:4', 'basic', 31000)
  let job = advanceBenchmark(initial, tuning, 20)
  assert.equal(initial.completed, 0, 'batch operation does not mutate the persisted input')
  assert.ok(job.completed<=2, 'worker work is bounded by both wall clock and two actual scenarios')
  assert.ok(job.completed>0||!!job.checkpoint,'unfinished work retains its current scenario')
  const fingerprint = job.policyFingerprint
  tuning.flankDefense = (tuning.flankDefense + 31) % 100
  while (job.status === 'running') job = advanceBenchmark(job, tuning, 20)
  assert.equal(job.status, 'done', job.error)
  assert.equal(job.completed, 100)
  assert.equal(job.results.length, 100)
  assert.equal(new Set(job.results.map(row => row.fixture.seed)).size, 100)
  assert.equal(new Set(job.results.map(row => row.fixture.id)).size, 100)
  assert.equal(new Set(job.results.map(row => row.fixture.kind)).size, 4)
  assert.equal(new Set(job.results.map(row => row.fixture.mapId)).size, 4)
  assert.equal(job.policyFingerprint, fingerprint)
  assert.equal(tuningFingerprint(job.policy!), fingerprint)
  assert.equal(job.aggregates.errors, 0)
  assert.equal(job.horizonSeconds, 60)
  assert.equal(job.suiteVersion, 2)
  assert.ok(job.aggregates.losses > 0, 'evaluation reaches actual combat instead of stopping during opening placement')
  assert.equal(job.aggregates.scenarios, 100)
  assert.ok(job.aggregates.actions > 100)
  assert.equal(job.aggregates.won, job.results.reduce((sum, row) => sum + row.metric.won, 0), 'real wins are counted separately from task score')
  assert.equal(job.aggregates.score, job.results.reduce((sum, row) => sum + row.metric.score, 0) / 100)
  const first = job.results[0]
  assert.deepEqual(first.metric, runAcademyScenario(job.policy!, job.difficulty, first.fixture.seed, first.fixture.kind, first.fixture.holdout, job.controlPolicy, job.horizonSeconds))
  assert.deepEqual(advanceBenchmark(job, enemyDefaults('exam')), job, 'finished runs are idempotent')
  console.log(JSON.stringify({academyBenchmark:job.id,scenarios:job.completed,distinctSeeds:100,horizonSeconds:job.horizonSeconds,suiteVersion:job.suiteVersion,metrics:job.aggregates}))
})

test('benchmark rejects changed rules, frozen control, invalid policies and forged progress', () => {
  const base = enemyDefaults('basic'), job = createBenchmark('guards', 'enemy:0', 'basic')
  const changed = structuredClone(job); changed.controlPolicy.caution = 89
  assert.equal(advanceBenchmark(changed, base).status, 'failed')
  assert.equal(advanceBenchmark({...job,rulesVersion:'old'}, base).status, 'failed')
  assert.equal(advanceBenchmark({...job,completed:1}, base).status, 'failed')
  assert.equal(advanceBenchmark({...job,status:'done'}, base).status, 'failed')
  assert.equal(advanceBenchmark({...job,horizonSeconds:20}, base).status, 'failed')
  const failed = advanceBenchmark(job, {...base,decisionMs:Number.NaN})
  assert.equal(failed.status, 'failed'); assert.equal(failed.completed, 0); assert.equal(failed.aggregates.errors, 1)
  assert.equal(new Set(benchmarkFixtures(0xfffffff0).map(row => row.seed)).size, 100)
})

test('legacy schedule retains its original mirrored pairs for saved evidence', () => {
  const fixtures = tournamentFixtures(77,2)
  assert.equal(fixtures.length, 162)
  for (let i = 0; i < 162; i += 2) {
    const first = fixtures[i], mirror = fixtures[i+1]
    assert.equal(first.blue, mirror.red); assert.equal(first.red, mirror.blue)
    assert.equal(first.seed, mirror.seed); assert.equal(first.mapId, mirror.mapId)
    assert.equal(first.pair, mirror.pair)
  }
  for (const person of COMMANDERS) {
    assert.equal(fixtures.filter(bout=>bout.blue===person.id).length,9)
    assert.equal(fixtures.filter(bout=>bout.red===person.id).length,9)
  }
})

test('tournament checkpoints freeze the ongoing match while new lessons apply at the next kickoff', () => {
  const tuning = profiles(), initial = createTournament('basic', 28100)
  const first = advanceTournament(initial, tuning, 2)
  assert.equal(first.completed, 0, first.error); assert.equal(initial.completed, 0)
  assert.ok(first.checkpoint)
  for (const policy of Object.values(tuning)) policy.flankDefense = 99
  const next = advanceTournament(first, tuning, 2)
  assert.ok(next.checkpoint!.ticks > first.checkpoint!.ticks)
  assert.deepEqual(next.checkpoint!.policies, first.checkpoint!.policies,'in-flight policy stays identical after settings change')
  assert.deepEqual(next.policyFingerprints, first.policyFingerprints)
  const corrupt=structuredClone(first);corrupt.checkpoint!.bots.blue.tuning!.caution=90
  assert.equal(advanceTournament(corrupt,tuning).status,'failed')
  assert.equal(advanceTournament({...first,rulesVersion:'old'},tuning).status,'failed')
  assert.equal(advanceTournament({...initial,status:'done'},tuning).status,'failed')
  assert.equal(advanceTournament({...initial,horizonSeconds:20},tuning).status,'failed')
})

function syntheticCompletedTournament():AcademyTournament {
  // Test-only evidence for referral rules, not a claim of simulated results.
  const tournament=createTournament('basic',99),policiesById=profiles();delete tournament.matchRules;tournament.horizonSeconds=60
  tournament.policies=policiesById;tournament.policyFingerprints=Object.fromEntries(COMMANDERS.map(person=>[person.id,tuningFingerprint(policiesById[person.id])])) as Record<CommanderId,string>
  const metric=(id:CommanderId):TrialMetric=>({score:id==='friendly:0'?95:70,losses:0,gunHp:9,actions:1,errors:0,won:0,defeats:0,gunLost:0,scenarios:1})
  tournament.results=tournamentFixtures(99).map(fixture=>({fixture,seconds:60,winner:null,blue:metric(fixture.blue),red:metric(fixture.red)}))
  tournament.status='done';tournament.completed=306
  return tournament
}

test('mentoring uses verified unrevoked lesson references and bout evidence, never transfers an untested policy', () => {
  const state=emptyAcademy(),tournament=syntheticCompletedTournament(),base=enemyDefaults('basic')
  state.lessons.push({id:'verified-lesson',kind:'flank',summary:'Проверенный заслон',source:{type:'exercise',id:'suite',commander:'friendly:0'},evidenceIds:['trial'],at:1,status:'verified',rulesVersion:ACADEMY_RULES,verifiedBy:['friendly:0']})
  state.commanders['friendly:0'].versions[tournament.difficulty]=[{version:1,lessonIds:['verified-lesson'],rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(base),patch:{flankDefense:base.flankDefense},verification:{accepted:true} as any,at:1}]
  const before=JSON.stringify(state),candidates=mentoringCandidates(state,tournament)
  assert.equal(candidates.length,17)
  assert.ok(candidates.every(row=>row.status==='candidate'&&row.mentor==='friendly:0'&&row.lessonId==='verified-lesson'&&row.improvement>=10))
  assert.equal(JSON.stringify(state),before,'referral does not install behavior or create a verified lesson')
  tournament.standings['friendly:0'].meanTaskScore=0
  assert.equal(mentoringCandidates(state,tournament).length,17,'ranking is rebuilt from bout evidence')
  state.commanders['friendly:0'].versions[tournament.difficulty]![0].revokedAt=2
  assert.equal(mentoringCandidates(state,tournament).length,0)
  delete state.commanders['friendly:0'].versions[tournament.difficulty]![0].revokedAt
  state.lessons[0].status='candidate'
  assert.equal(mentoringCandidates(state,tournament).length,0)
})

if (process.env.ACADEMY_FULL_TOURNAMENT === '1') test('complete real 306-bout championship produces eighteen evidence-backed standings', {timeout:600000}, () => {
  let tournament=createTournament('basic',41200)
  const tuning=profiles()
  while(tournament.status==='queued'||tournament.status==='running')tournament=advanceTournament(tournament,tuning,10)
  assert.equal(tournament.status,'done',tournament.error)
  assert.equal(tournament.results.length,306)
  assert.equal(tournament.completed,306)
  assert.ok(Object.values(tournament.standings).every(row=>row.played===34&&row.errors===0))
  assert.equal(tournament.teams.friendly.played,306);assert.equal(tournament.teams.enemy.played,306)
  const realWins=tournament.results.filter(row=>row.winner==='blue'||row.winner==='red').length
  assert.equal(Object.values(tournament.standings).reduce((sum,row)=>sum+row.combatWins,0),realWins)
  assert.equal(tournament.horizonSeconds,0)
  assert.ok(tournament.results.some(row=>row.blue.losses>0&&row.red.losses>0),'tournament includes mutual combat damage')
  console.log(JSON.stringify({academyTournament:tournament.id,bouts:tournament.completed,horizonSeconds:tournament.horizonSeconds,suiteVersion:tournament.suiteVersion,participants:Object.keys(tournament.standings).length,realCombatWins:realWins,teams:tournament.teams}))
})

if (process.env.ACADEMY_FULL_TOURNAMENT === '1') test('predeclared contrasting styles differ on the same fixed control and first twenty corpus fixtures', {timeout:180000}, () => {
  // Fixed before running: first20 of the same100-case corpus; no seed search or acceptance optimisation.
  const control=enemyDefaults('tactical'),base=enemyDefaults('tactical')
  const styles:Record<string,EnemyTuning>={
    assault:{...base,aggression:90,reservePercent:10,concentration:100,flankDefense:0,rearDefense:0,caution:10,flank:90,recon:0},
    defensive:{...base,aggression:10,reservePercent:50,concentration:220,flankDefense:100,rearDefense:100,caution:90,flank:0,recon:100},
  }
  const fixtures=benchmarkFixtures(31000).slice(0,20)
  const results=Object.fromEntries(Object.entries(styles).map(([name,tuning])=>{
    const rows=fixtures.map(f=>runAcademyScenario(tuning,'tactical',f.seed,f.kind,f.holdout,control,ACADEMY_TASK_HORIZON_SECONDS))
    const mean=(key:'score'|'losses'|'gunHp')=>rows.reduce((sum,row)=>sum+row[key],0)/rows.length
    return [name,{scenarios:rows.length,score:mean('score'),losses:mean('losses'),gunHp:mean('gunHp'),wins:rows.reduce((sum,row)=>sum+row.won,0),defeats:rows.reduce((sum,row)=>sum+row.defeats,0),errors:rows.reduce((sum,row)=>sum+row.errors,0)}]
  }))
  assert.equal(results.assault.errors,0);assert.equal(results.defensive.errors,0)
  assert.ok(results.assault.losses>0&&results.defensive.losses>0)
  assert.notEqual(results.assault.score,results.defensive.score)
  assert.notEqual(results.assault.losses,results.defensive.losses)
  console.log(JSON.stringify({academyStyleComparison:{horizonSeconds:ACADEMY_TASK_HORIZON_SECONDS,corpusSeed:31000,fixtureIndices:'0–19',controlFingerprint:tuningFingerprint(control),results}}))
})
