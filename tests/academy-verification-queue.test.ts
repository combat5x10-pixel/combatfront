import test from 'node:test'
import {tacticalContentHash} from '../src/game/tactics/fingerprint'
import assert from 'node:assert/strict'
import { runAcademyQueue, runAcademyEvaluation, runAcademyWork, reserveAcademyCompute, academyWorkStatus } from '../server/academy'
import { deterministicHash } from '../src/core/deterministic'
import { createTournament, createBenchmark, tournamentFixtures } from '../src/game/academy/benchmarks'
import { CHAMPIONSHIP_INTERVAL_MS, nextChampionshipAt, championshipTable } from '../src/game/academy/championship'
import { emptyAcademy, proposeLesson, ACADEMY_RULES, type AcademyState, type TrialMetric } from '../src/game/academy/domain'
import { lessonCandidates, startAcademyScenario, type VerificationCheckpoint } from '../src/game/academy/training'
import { verificationPlan } from '../src/game/academy/verification-plan'
import { trainingCandidates } from '../server/institution-assignments'
import { defaultEnemyProfile, enemyDefaults } from '../src/core/enemy-ai'

const now = 1800000000000
test('another report on the same commander, task and baseline cannot redraw candidates or the control corpus',async()=>{
 const one=database(),otherState=seedState()
 otherState.lessons[0].id='later-report-lesson'
 otherState.jobs[0].id='later-report-job'
 otherState.jobs[0].lessonId=otherState.lessons[0].id
 const two=database(otherState)
 for(const fixture of [one,two])await runAcademyQueue(fixture.db,'owner',now,{advance:simulatedBatch})
 const a=one.state().jobs[0].checkpoint!,b=two.state().jobs[0].checkpoint!
 assert.ok(a&&b)
 assert.deepEqual(a.seeds,b.seeds)
 assert.deepEqual(a.candidate,b.candidate)
 assert.notEqual(verificationPlan('enemy:4','exam','flank',a.base).key,verificationPlan('enemy:4','exam','flank',{...a.base,caution:a.base.caution-1}).key,'a genuinely changed baseline gets its own experiment')
})
test('championship resumes exact battle state and commits rating evidence only after a real objective',async()=>{
 const state=emptyAcademy();state.version=1;state.tournaments=[createTournament('exam',99)]
 const fixture=database(state)
 await runAcademyEvaluation(fixture.db as any,'user',now)
 const first=fixture.state().tournaments![0]
 assert.equal(first.completed,0,first.error);assert.ok(first.checkpoint!.ticks>0)
 assert.equal(championshipTable(first).matches.length,0)
 await runAcademyEvaluation(fixture.db as any,'user',now+1000)
 const resumed=fixture.state().tournaments![0]
 assert.equal(resumed.completed,0);assert.ok(resumed.checkpoint!.ticks>first.checkpoint!.ticks)
 assert.equal(resumed.checkpoint!.fixture.index,first.checkpoint!.fixture.index)
 assert.equal(fixture.state().simulations,0,'partial calculation is not a completed simulation')
 fixture.edit(state=>{
  // Deliberate test endgame. The next ordinary engine tick records capture.
  const cp=state.tournaments![0].checkpoint!,gun=cp.game.redArt
  gun.hp=.001;gun.moving=false;gun.targetX=null;gun.targetY=null
  cp.game.outposts.push({id:'test-objective-contact',side:'blue',x:gun.x,y:gun.y,troops:100,level:4,range:4,size:4,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
  const {integrity,visual,...body}=cp;void integrity;void visual;cp.integrity=deterministicHash(0x7c29,JSON.stringify(body))
 })
 await runAcademyEvaluation(fixture.db as any,'user',now+2000)
 const finished=fixture.state().tournaments![0],receipt=championshipTable(finished).matches[0]
 assert.equal(finished.completed,1,finished.error);assert.equal(finished.results[0].completedAt,now+2000)
 assert.equal(finished.results[0].endReason,'captured');assert.equal(fixture.state().simulations,1)
 assert.equal(finished.nextMatchAt,nextChampionshipAt(now+2000))
 await runAcademyEvaluation(fixture.db as any,'user',now+3000)
 assert.deepEqual(fixture.state().tournaments![0],finished,'next match waits for the interval after the actual finish')
 await runAcademyEvaluation(fixture.db as any,'user',now+2000+CHAMPIONSHIP_INTERVAL_MS)
 const next=fixture.state().tournaments![0]
 assert.equal(next.completed,1,next.error);assert.equal(next.checkpoint!.fixture.index,1)
 assert.deepEqual(next.results[0],finished.results[0]);assert.deepEqual(championshipTable(next).matches[0],receipt)
 assert.equal(fixture.state().simulations,1)
})

/** The admission proof of a job: its checkpoint, or the racing entry that ran. */
function proofOf(job: AcademyState['jobs'][number]) { return job.checkpoint ?? job.race?.entries.find(e => e.checkpoint.completedScenarios > 0 || e.checkpoint.active)?.checkpoint }
function seedState(): AcademyState {
  const state = emptyAcademy(); state.version = 1
  proposeLesson(state, { id: 'lesson', kind: 'flank', summary: 'Проверка прикрытия', source: { type: 'exercise', id: 'fixed', commander: 'enemy:4' }, evidenceIds: [], at: now })
  state.jobs.push({ id: 'frozen-job-0001', commander: 'enemy:4', difficulty: 'exam', lessonId: 'lesson', state: 'pending', at: now, leaseUntil: 0 })
  return state
}
function database(initial = seedState()) {
  let payload = JSON.stringify(initial), version = initial.version, updates = 0, inBatch=false
  const history=new Map<string,any>()
  const workLeases=new Map<string,{started:number;until:number;token:string}>()
  // Synchronous fixture inspection is also used inside the engine callback:
  // reconstruct the persisted manifest, while production reads use the async API.
  const inspect=()=>{
    const state={...JSON.parse(payload),version}
    for(const ref of state._academyStorage?.entities??[]){
      let text='';for(let i=0;i<ref.chunks;i++){const row=history.get(`${ref.kind}:${ref.id}:${i}`);assert.ok(row,'fixture persisted entity chunk');text+=JSON.parse(row.payload).text}
      assert.equal(tacticalContentHash(text),ref.hash)
      let parent=state;for(const key of ref.path.slice(0,-1))parent=parent[key];parent[ref.path.at(-1)]=JSON.parse(text)
    }
    delete state._academyStorage;return state as AcademyState
  }
  const fixture = {
    enemy: null as any,
    onUpdate: undefined as undefined | ((count: number) => void),
    state: inspect,
    edit(fn: (state: AcademyState) => void) { const state = fixture.state(); fn(state); version++; payload = JSON.stringify(state) },
    db: { async batch(statements:any[]){
      // An external writer can win before the transaction, never between its
      // guarded entity writes and final manifest CAS.
      fixture.onUpdate?.(++updates)
      const before={payload,version,history:new Map(history)};inBatch=true
      try{const out=[];for(const s of statements)out.push(await s.run());return out}catch(error){payload=before.payload;version=before.version;history.clear();for(const [key,row] of before.history)history.set(key,row);throw error}finally{inBatch=false}
    }, prepare(sql: string) { return { async first(){if(sql.includes('sqlite_master'))return null;throw new Error(`Unexpected unbound read: ${sql}`)}, async run(){if(sql.startsWith('CREATE TABLE'))return {meta:{changes:0}};throw new Error(`Unexpected statement: ${sql}`)}, bind(...args: any[]) { return {
      async first() {
        if (sql.includes('academy_accounts')) return { payload, version }
        if (sql.includes('enemy_profiles')) return fixture.enemy ? { payload: JSON.stringify(fixture.enemy) } : null
        if (sql.includes('brigade_briefings')||sql.includes('service_accountability_cursor')) return null
        throw new Error(`Unexpected read: ${sql}`)
      },
      async all() {
        // This fixture intentionally models a pre-outbox schema.
        if(sql.includes('report_projection_outbox'))throw new Error('no such table: report_projection_outbox')
        if(sql.includes('academy_history')){
          let rows=[...history.values()]
          if(sql.includes('id IN')){const ids=JSON.parse(args.at(-1));rows=rows.filter(row=>ids.includes(row.id))}
          if(sql.includes('kind IN')&&args.length===3){const kinds=JSON.parse(args[1]);rows=rows.filter(row=>kinds.includes(row.kind))}
          return {results:rows}
        }
        if (sql.includes('service_investigations')||sql.includes('commander_experience')||sql.includes('tactical_')||sql.includes('enemy_battle_reports')||sql.includes('brigade_reports')) return {results:[]}
        throw new Error(`Unexpected list: ${sql}`)
      },
      async run() {
        if(sql.startsWith('INSERT INTO academy_foreground_work')){
          const [uid,started,until,token,at,latestStart]=args,current=workLeases.get(uid)
          if(current&&(current.until>at||current.started>latestStart))return {meta:{changes:0}}
          workLeases.set(uid,{started,until,token});return {meta:{changes:1}}
        }
        if(sql.startsWith('UPDATE academy_foreground_work')){
          const current=workLeases.get(args[0]);if(current?.token!==args[1])return {meta:{changes:0}}
          current.until=0;return {meta:{changes:1}}
        }
        if(sql.startsWith('INSERT OR IGNORE INTO academy_history')){
          if(args.length===5&&args[4]!==version)return {meta:{changes:0}}
          for(const row of JSON.parse(args[2])){const key=`${row.kind}:${row.id}`;if(!history.has(key))history.set(key,row)}
          return {meta:{changes:1}}
        }
        if(sql.includes('service_accountability_cursor')||sql.includes('tactical_'))return {meta:{changes:1}}
        assert.ok(sql.startsWith('UPDATE academy_accounts'))
        if(!inBatch)fixture.onUpdate?.(++updates)
        if (args[3] !== version) return { meta: { changes: 0 } }
        payload = args[0]; version++; return { meta: { changes: 1 } }
      },
    } } } } },
  }
  return fixture
}
const metric = (): TrialMetric => ({ score: 40, losses: 5, gunHp: 9, actions: 10, errors: 0, won: 0, defeats: 0, gunLost: 0, scenarios: 1 })
function pendingAiSeason(){
 const season=createTournament('exam',99,4)
 // A synthetic historical prefix places the queue at an AI fixture. All work
 // asserted below runs the ordinary engine and must preserve these old results.
 season.results=tournamentFixtures(99,4).slice(0,3).map(fixture=>({fixture,seconds:100,winner:'blue' as const,matchRules:'objective-v1' as const,endReason:'captured' as const,blue:{...metric(),won:1},red:{...metric(),gunHp:0,gunLost:1,defeats:1}}))
 season.completed=3;season.status='running';season.nextMatchAt=now
 return season
}

test('slow durable championship saves cannot starve training or benchmarks across work requests',async t=>{
 let clock=now;t.mock.method(Date,'now',()=>clock)
 const initial=seedState();initial.background=true;initial.jobs[0].requestedByPlayer=true;initial.institutionPolicies={service:{enabled:false}}
 initial.tournaments=[pendingAiSeason()];initial.benchmarks=[createBenchmark('fair-benchmark','enemy:4','exam',23)]
 const f=database(initial)
 f.onUpdate=()=>{
  const before=f.state()
  // The final durable write after CPU exceeds the request's entire six-second
  // envelope. A championship-first dispatcher could never reach teaching here.
  if(before.evaluationLeaseToken||before.jobs.some(j=>j.state==='running'&&j.leaseToken))clock+=6500
 }
 await runAcademyWork(f.db,'owner',clock)
 const first=f.state(),match=first.tournaments![0]
 assert.equal(first.lastBackgroundKind,'tournament');assert.equal(match.status,'running',match.error)
 assert.ok(match.checkpoint!.ticks>0);assert.equal(first.computeBudget?.used??0,0)
 assert.equal(first.jobs[0].checkpoint,undefined);assert.equal(first.benchmarks![0].completed,0)
 assert.equal(first.benchmarks![0].checkpoint,undefined)
 await runAcademyWork(f.db,'owner',clock)
 const second=f.state(),proof=proofOf(second.jobs[0])!
 assert.equal(second.lastBackgroundKind,'training');assert.ok(proof)
 assert.ok(proof.completedScenarios>0||(proof.active?.scenario?.ticks??0)>0)
 assert.deepEqual(second.tournaments![0],match,'teaching has its own turn and does not rerun the match')
 assert.equal(second.computeBudget!.used,4);assert.equal(second.benchmarks![0].checkpoint,undefined)
 await runAcademyWork(f.db,'owner',clock)
 const third=f.state(),benchmark=third.benchmarks![0]
 assert.equal(third.lastBackgroundKind,'benchmark');assert.equal(benchmark.status,'running',benchmark.error)
 assert.ok(benchmark.completed>0||(benchmark.checkpoint?.ticks??0)>0)
 assert.deepEqual(proofOf(third.jobs[0]),proof);assert.deepEqual(third.tournaments![0],match)
 assert.equal(third.computeBudget!.used,5)
 await runAcademyWork(f.db,'owner',clock)
 const fourth=f.state(),resumed=fourth.tournaments![0]
 assert.equal(fourth.lastBackgroundKind,'tournament');assert.ok(resumed.checkpoint!.ticks>match.checkpoint!.ticks)
 assert.deepEqual(resumed.results,initial.tournaments[0].results)
 assert.equal(fourth.computeBudget!.used,5,'championship never charges teaching credits')
 assert.deepEqual(proofOf(fourth.jobs[0]),proof);assert.deepEqual(fourth.benchmarks![0],benchmark)
 assert.equal(fourth.cycles,0,'dispatch progress is not a verified lesson')
})

test('a due championship starts at exhausted teaching allowance and paid teaching resumes on its next turn',async()=>{
 const f=database()
 await runAcademyQueue(f.db,'owner',now,{advance:cp=>{
  const next=structuredClone(cp)
  next.active={phase:'primary',kind:cp.kind,index:0,side:'before',scenario:startAcademyScenario(cp.base,cp.seeds[0],cp.kind,false,cp.control,60,'battalion')}
  next.startedScenarios++;next.workCredits--
  return next
 }})
 f.edit(state=>{
  state.background=true;state.jobs[0].requestedByPlayer=true;state.institutionPolicies={service:{enabled:false}}
  state.tournaments=[pendingAiSeason()];state.lastBackgroundKind='benchmark'
  state.jobs[0].checkpoint!.workCredits=0
  state.computeBudget={day:Math.floor(now/86400000),used:320}
 })
 const before=f.state(),proof=before.jobs[0].checkpoint!
 await runAcademyWork(f.db,'owner',now)
 const match=f.state().tournaments![0];assert.ok(match.checkpoint!.ticks>0);assert.equal(f.state().computeBudget!.used,320)
 await runAcademyWork(f.db,'owner',now)
 const after=f.state(),advanced=after.jobs[0].checkpoint!
 assert.equal(after.lastBackgroundKind,'training')
 assert.equal(advanced.startedScenarios,proof.startedScenarios)
 assert.ok(advanced.completedScenarios>proof.completedScenarios||(advanced.active?.scenario?.ticks??0)>proof.active!.scenario!.ticks)
 assert.deepEqual(after.tournaments![0],match,'training retains the already advanced championship')
 assert.equal(after.computeBudget!.used,320);assert.equal(after.cycles,0)
})
function simulatedBatch(input: VerificationCheckpoint, pairs = 2): VerificationCheckpoint {
  const cp = structuredClone(input)
  for (let i = 0; i < pairs && cp.rows.length < 20; i++) cp.rows.push({ holdout: cp.rows.length >= 12, before: metric(), after: metric() })
  const count=(cp.rows.length-input.rows.length)*2;cp.startedScenarios+=count;cp.completedScenarios+=count;cp.workCredits-=count
  cp.durationMs++
  if (cp.rows.length === 20) cp.result = {
    defenseRules: cp.defenseRules,
    rulesVersion: ACADEMY_RULES, suiteVersion: 2, metricVersion: 2, pairs: 20,
    training: { before: { ...metric(), scenarios: 12 }, after: { ...metric(), scenarios: 12 } },
    holdout: { before: { ...metric(), scenarios: 8 }, after: { ...metric(), scenarios: 8 } },
    comparableLosses: { training: { pairs: 12, before: 5, after: 5 }, holdout: { pairs: 8, before: 5, after: 5 } },
    improvement: 0, accepted: false, reason: 'Synthetic test: no improvement', durationMs: cp.durationMs, seeds: [...cp.seeds],
  }
  return cp
}

test('verification freezes and persists its plan before CPU, resumes JSON checkpoints and commits exactly 20 pairs once', async t => {
  let ids=0;t.mock.method(crypto,'randomUUID',()=>`frozen-plan-${++ids}`)
  const f = database(), observedSeeds: number[] = []
  const advance = (cp: VerificationCheckpoint, pairs = 2) => {
    const saved = f.state().jobs[0]
    assert.equal(saved.state, 'running'); assert.ok(saved.leaseToken)
    assert.deepEqual(saved.checkpoint, cp); assert.ok(saved.original); assert.ok(saved.patch)
    assert.equal(pairs, 2)
    observedSeeds.push(...cp.seeds.slice(cp.rows.length, cp.rows.length + pairs))
    return simulatedBatch(cp, pairs)
  }
  await runAcademyQueue(f.db, 'owner', now, { advance })
  let state = f.state(), job = state.jobs[0]
  assert.equal(job.state, 'pending'); assert.equal(job.leaseUntil, 0); assert.equal(job.leaseToken, undefined)
  assert.equal(job.checkpoint!.rows.length, 2); assert.equal(state.simulations, 4); assert.equal(state.cycles, 0)
  assert.equal(state.computeBudget!.used, 4); assert.equal(state.commanders['enemy:4'].versions.exam, undefined)
  const frozen = { base: job.checkpoint!.base, candidate: job.checkpoint!.candidate, seeds: job.checkpoint!.seeds, original: job.original, patch: job.patch }
  for (let batch = 1; batch < 10; batch++) await runAcademyQueue(f.db, 'owner', now + batch, { advance })
  state = f.state(); job = state.jobs[0]
  assert.equal(job.state, 'done'); assert.ok(job.finishedAt); assert.equal(state.cycles, 1); assert.equal(state.simulations, 40)
  assert.equal(state.computeBudget!.used, 40); assert.deepEqual(observedSeeds, frozen.seeds)
  assert.equal(new Set(observedSeeds).size, 20)
  assert.deepEqual({ base: job.checkpoint!.base, candidate: job.checkpoint!.candidate, seeds: job.checkpoint!.seeds, original: job.original, patch: job.patch }, frozen)
  const finished=structuredClone(job),retry=state.jobs.find(entry=>entry.state==='pending')!
  assert.ok(retry,'a rejected approach starts another bounded candidate, not a false success')
  assert.notEqual(retry.id,finished.id);assert.equal(retry.candidateIndex,1);assert.equal(retry.checkpoint,undefined)
  assert.equal(state.commanders['enemy:4'].versions.exam,undefined)
  await runAcademyQueue(f.db, 'owner', now + 20, { advance: cp => {
    assert.deepEqual(cp.seeds,frozen.seeds,'alternatives are compared on the same frozen corpus without recycling observations')
    assert.notDeepEqual(cp.candidate,frozen.candidate,'the rejected policy is not retried unchanged')
    assert.equal(cp.rows.length,0,'no observations are carried between candidates')
    return simulatedBatch(cp)
  } })
  assert.deepEqual(f.state().jobs[0],finished,'the completed proof and rejection stay immutable')
  assert.equal(f.state().simulations,44);assert.equal(f.state().cycles,1);assert.equal(f.state().commanders['enemy:4'].rejected.length,1)
  assert.equal(f.state().commanders['enemy:4'].versions.exam,undefined)
})

test('CAS conflict preserves concurrent institutional messages and counts a finished batch once', async () => {
  const f = database(); let executions = 0
  f.onUpdate = count => { if (count === 2) f.edit(state => state.chats.academy.push({ id: 'parallel', at: now, role: 'user', text: 'Read my report' })) }
  await runAcademyQueue(f.db, 'owner', now, { advance: cp => { executions++; return simulatedBatch(cp) } })
  const state = f.state()
  assert.equal(executions, 1); assert.equal(state.simulations, 4); assert.equal(state.computeBudget!.used, 4)
  assert.equal(state.jobs[0].checkpoint!.rows.length, 2); assert.ok(state.chats.academy.some(m => m.id === 'parallel'))
})

test('two simultaneous requests acquire one CAS lease and one compute reservation', async () => {
  const f = database(); let executions = 0
  const dependencies = { advance: (cp: VerificationCheckpoint) => { executions++; return simulatedBatch(cp) } }
  await Promise.all([runAcademyQueue(f.db, 'owner', now, dependencies), runAcademyQueue(f.db, 'owner', now, dependencies)])
  assert.equal(executions, 1); assert.equal(f.state().computeBudget!.used, 4)
  assert.equal(f.state().simulations, 4); assert.equal(f.state().jobs[0].checkpoint!.rows.length, 2)
})

test('expired leases resume the same plan while a stale worker cannot commit or fail a newer lease', async () => {
  const f = database()
  await runAcademyQueue(f.db, 'owner', now, { advance: simulatedBatch })
  const frozenSeeds = f.state().jobs[0].checkpoint!.seeds
  f.edit(state => { Object.assign(state.jobs[0], { state: 'running', leaseToken: 'dead-worker', leaseUntil: now - 1 }) })
  await runAcademyQueue(f.db, 'owner', now, { advance: simulatedBatch })
  assert.equal(f.state().jobs[0].checkpoint!.rows.length, 4)
  assert.deepEqual(f.state().jobs[0].checkpoint!.seeds, frozenSeeds)
  await runAcademyQueue(f.db, 'owner', now, { advance: cp => {
    f.edit(state => { Object.assign(state.jobs[0], { state: 'running', leaseToken: 'new-worker', leaseUntil: now + 120000 }) })
    return simulatedBatch(cp)
  } })
  assert.equal(f.state().jobs[0].leaseToken, 'new-worker'); assert.equal(f.state().simulations, 8)
  assert.equal(f.state().computeBudget!.used, 12, 'interrupted attempts consume their reserved compute budget')
  f.edit(state => { state.jobs[0].leaseUntil = now - 1 })
  await runAcademyQueue(f.db, 'owner', now, { advance: () => {
    f.edit(state => { Object.assign(state.jobs[0], { state: 'pending', leaseUntil: 0 }); delete state.jobs[0].leaseToken })
    throw new Error('stale worker failed after a newer completion')
  } })
  assert.equal(f.state().jobs[0].state, 'pending')
})

test('a changed baseline cannot install a candidate and an active evaluation prevents competing CPU work', async () => {
  const f = database()
  await runAcademyQueue(f.db, 'owner', now, { advance: cp => {
    f.enemy = defaultEnemyProfile(); f.enemy.levels.brigade.exam.officers[4] = { rearDefense: 99 }
    return simulatedBatch(cp)
  } })
  assert.equal(f.state().jobs[0].state, 'failed'); assert.equal(f.state().simulations, 4)
  assert.equal(f.state().commanders['enemy:4'].versions.exam, undefined)
  const other = database(); other.edit(state => { state.evaluationLeaseUntil = now + 1000 })
  await runAcademyQueue(other.db, 'owner', now, { advance: () => { throw new Error('must not run') } })
  assert.equal(other.state().jobs[0].state, 'pending'); assert.equal(other.state().computeBudget, undefined)
})

test('the shared 320-scenario daily ceiling reserves each new scenario and includes failed attempts', async () => {
  const state = seedState(); state.computeBudget = { day: Math.floor(now / 86400000), used: 317 }
  const f = database(state)
  await runAcademyQueue(f.db, 'owner', now, { advance: cp => {
    assert.equal(cp.workCredits,3)
    const next=structuredClone(cp);next.startedScenarios+=3;next.completedScenarios+=3;next.workCredits=0
    return next
  } })
  assert.equal(f.state().computeBudget!.used,320);assert.equal(f.state().simulations,3)
  await runAcademyQueue(f.db, 'owner', now, { advance: () => { throw new Error('daily budget exhausted') } })
  assert.equal(f.state().computeBudget!.used,320)
  const copy=f.state();assert.equal(reserveAcademyCompute(copy,now,1),0);assert.equal(reserveAcademyCompute(copy,now+86400000,4,2),4)
  const failed=database();await runAcademyQueue(failed.db,'owner',now,{advance:()=>{throw new Error('simulation stopped')}})
  assert.equal(failed.state().jobs[0].state,'failed');assert.equal(failed.state().computeBudget!.used,4);assert.equal(failed.state().simulations,0)
})

test('eight recent verdicts cannot strand a fully paid final verdict or spend another scenario on it',async()=>{
 const f=database()
 await runAcademyQueue(f.db,'owner',now,{advance:simulatedBatch})
 f.edit(state=>{
  const job=state.jobs[0]
  job.checkpoint=simulatedBatch(job.checkpoint!,18)
  job.checkpoint.workCredits=0;state.simulations=40;state.cycles=8
  state.background=true;state.jobs[0].requestedByPlayer=true;state.institutionPolicies={service:{enabled:false}}
  state.computeBudget={day:Math.floor(now/86400000),used:320}
  for(let i=0;i<8;i++)state.jobs.push({id:`recent-verdict-${i}`,commander:'enemy:0',difficulty:'exam',lessonId:'other-lesson',state:'done',at:now-1000,finishedAt:now-1000,leaseUntil:0})
 })
 assert.equal(academyWorkStatus(f.state(),now).reason,'working')
 const proof=structuredClone(f.state().jobs[0].checkpoint!)
 await runAcademyWork(f.db,'owner',now)
 const state=f.state()
 assert.equal(state.jobs[0].state,'done');assert.equal(state.cycles,9)
 assert.deepEqual(state.jobs[0].checkpoint,proof,'publishing an already collected result does not rerun evidence')
 assert.equal(state.simulations,40);assert.equal(state.computeBudget!.used,320)
 assert.equal(state.commanders['enemy:4'].versions.exam,undefined,'a rejected result stays rejected')
})

test('eight recent verdicts allow a charged partial exercise to resume at zero remaining credits',async()=>{
 const f=database()
 await runAcademyQueue(f.db,'owner',now,{advance:cp=>{
  const next=structuredClone(cp)
  next.active={phase:'primary',kind:cp.kind,index:0,side:'before',scenario:startAcademyScenario(cp.base,cp.seeds[0],cp.kind,false,cp.control,60,'battalion')}
  next.startedScenarios++;next.workCredits--
  return next
 }})
 f.edit(state=>{
  state.jobs[0].checkpoint!.workCredits=0
  state.computeBudget={day:Math.floor(now/86400000),used:320}
  for(let i=0;i<8;i++)state.jobs.push({id:`recent-verdict-${i}`,commander:'enemy:0',difficulty:'exam',lessonId:'other-lesson',state:'done',at:now-1000,finishedAt:now-1000,leaseUntil:0})
 })
 const before=f.state().jobs[0].checkpoint!
 assert.ok(before.active?.scenario,'the real engine exercise was saved immediately after charging its start')
 assert.equal(academyWorkStatus(f.state(),now).reason,'working')
 await runAcademyQueue(f.db,'owner',now)
 const state=f.state(),after=state.jobs[0].checkpoint!
 assert.equal(after.startedScenarios,before.startedScenarios,'no unfunded exercise starts')
 assert.ok(after.completedScenarios>before.completedScenarios||(after.active?.scenario?.ticks??0)>before.active!.scenario!.ticks,'the charged engine state advances')
 assert.equal(state.computeBudget!.used,320)
})

test('one production batch persists a bounded actual engine checkpoint without fabricating completion', async () => {
  const f = database(), started = Date.now()
  await runAcademyQueue(f.db, 'owner', now)
  const state = f.state(), job = state.jobs[0], proof = proofOf(job)!
  // Several distinct methods race on nested seed prefixes before one admission.
  assert.equal(job.state,'pending',job.error);assert.ok(proof.active||proof.rows.length>0)
  assert.ok(proof.rows.length<=2);assert.equal(state.simulations,job.race?job.race.entries.reduce((n,e)=>n+e.checkpoint.completedScenarios,0):proof.completedScenarios);assert.equal(state.cycles,0)
  for (const pair of proof.rows) for (const row of [pair.before, pair.after]) {
    assert.equal(row.errors, 0); assert.equal(row.scenarios, 1); assert.ok(row.actions > 0)
  }
  console.log(JSON.stringify({ academyVerificationBatch: 'actual engine', pairs:proof.rows.length,simulations:state.simulations,horizonSeconds:60, elapsedMs: Date.now() - started }))
})

test('teaching can spend its last credit and championship still starts',async()=>{
 const state=seedState();state.tournaments=[createTournament('exam',99)]
 state.computeBudget={day:Math.floor(now/86400000),used:319}
 const f=database(state)
 await runAcademyQueue(f.db,'owner',now,{advance:cp=>{assert.equal(cp.workCredits,1);return cp}})
 assert.equal(f.state().jobs[0].state,'pending');assert.equal(f.state().simulations,0)
 await runAcademyEvaluation(f.db,'owner',now)
 assert.equal(f.state().tournaments![0].completed,0)
 assert.ok(f.state().tournaments![0].checkpoint!.ticks>0,'reserved quantum is saved without inventing a completed match')
 assert.equal(f.state().computeBudget!.used,320)
})

test('an accepted first lesson persists its operational version and independent sharing queue',async()=>{
 const f=database()
 const advance=(cp:VerificationCheckpoint,pairs=2)=>{const result=simulatedBatch(cp,pairs);if(result.result)Object.assign(result.result,{accepted:true,improvement:15,reason:'Synthetic accepted complete trial'});return result}
 for(let batch=0;batch<10;batch++)await runAcademyQueue(f.db,'owner',now+batch,{advance})
 const state=f.state(),versions=state.commanders['enemy:4'].versions.exam!
 assert.equal(versions.length,1);assert.equal(versions[0].verification.pairs,20)
 assert.equal(versions[0].rulesVersion,ACADEMY_RULES)
 assert.equal(state.jobs.filter(j=>j.lessonId==='lesson'&&j.state==='pending').length,17)
 assert.equal(Object.values(state.commanders).filter(c=>c.versions.exam?.length).length,1,'sharing cannot give other commanders untested behavior')
})


test('automatic alternatives stop after the finite curriculum and retain every rejection without applying behavior',async t=>{
 let ids=0;t.mock.method(crypto,'randomUUID',()=>`bounded-retry-${++ids}`)
 const f=database()
 const plans=new Map<string,{candidate:unknown;seeds:number[]}>()
 const advance=(cp:VerificationCheckpoint,pairs=2)=>{
  const running=f.state().jobs.find(job=>job.state==='running')!
  assert.ok(running)
  const previous=plans.get(running.id)
  if(previous){assert.deepEqual(cp.candidate,previous.candidate);assert.deepEqual(cp.seeds,previous.seeds)}
  else{assert.equal(cp.rows.length,0);plans.set(running.id,{candidate:structuredClone(cp.candidate),seeds:[...cp.seeds]})}
  return simulatedBatch(cp,pairs)
 }
 // Scalar methods plus the conditional kinds (new branch for the lesson's condition).
 for(let batch=0;batch<260;batch++)await runAcademyQueue(f.db,'owner',now+batch+Math.floor(batch/80)*86400000,{advance})
 const state=f.state(),base=state.jobs[0].checkpoint!.base
 // Distinct executable methods: scalars plus conditional values in the commander's
 // assigned plan branches and a new branch for the lesson's condition.
 const field=trainingCandidates('flank',base,[],0,verificationPlan('enemy:4','exam','flank',base).key,[],'enemy:4',100),variants=field.length
 assert.ok(variants>=3&&variants<=24,'personal adaptations remain a finite curriculum')
 assert.equal(state.jobs.length,variants);assert.equal(state.jobs.filter(job=>job.state==='done').length,variants)
 assert.deepEqual(state.jobs.map(job=>job.candidateIndex??0),field.map(c=>c.index))
 assert.equal(new Set(state.jobs.map(job=>job.id)).size,variants)
 assert.equal(new Set([...plans.values()].map(plan=>JSON.stringify(plan.seeds))).size,1,'a rejected approach cannot redraw its examination')
 assert.equal(new Set([...plans.values()].map(plan=>JSON.stringify(plan.candidate))).size,variants)
 assert.equal(state.simulations,variants*40);assert.equal(state.cycles,variants);assert.equal(state.commanders['enemy:4'].rejected.length,variants)
 assert.equal(state.commanders['enemy:4'].versions.exam,undefined)
 assert.ok(state.jobs.every(job=>job.checkpoint?.rows.length===20&&!job.checkpoint.result?.accepted))
 await runAcademyQueue(f.db,'owner',now+100,{advance:()=>{throw new Error('bounded alternatives exhausted')}})
 assert.deepEqual(f.state(),state,'no unbounded candidate or hidden compute runs after rejection of the complete curriculum')
})


test('queue skips a fully locked first candidate and freezes the next useful patch without changing explicit orders',async()=>{
 const initial=seedState();initial.trainingAuthority='respect_orders'
 const f=database(initial);f.enemy=defaultEnemyProfile()
 f.enemy.levels.brigade.exam.officers[4]={rearDefense:30,flankDefense:40}
 let called=0
 await runAcademyQueue(f.db,'owner',now,{advance:cp=>{
  called++
  const saved=f.state().jobs[0]
  assert.equal(saved.candidateIndex,1,'first candidate changes only explicitly locked fields')
  assert.deepEqual(Object.keys(saved.patch!),['coordination'])
  assert.equal(cp.base.rearDefense,30);assert.equal(cp.candidate.rearDefense,30)
  assert.equal(cp.base.flankDefense,40);assert.equal(cp.candidate.flankDefense,40)
  assert.ok(cp.candidate.coordination>cp.base.coordination)
  assert.deepEqual(saved.checkpoint,cp,'selected executable variant is durable before CPU')
  return simulatedBatch(cp)
 }})
 const state=f.state()
 assert.equal(called,1);assert.equal(state.jobs[0].state,'pending');assert.equal(state.jobs[0].candidateIndex,1)
 assert.equal(state.simulations,4);assert.equal(state.commanders['enemy:4'].versions.exam,undefined)
 assert.deepEqual(f.enemy.levels.brigade.exam.officers[4],{rearDefense:30,flankDefense:40})
})

test('an entirely locked curriculum fails without consuming simulations or claiming an applied lesson',async()=>{
 const initial=seedState();initial.trainingAuthority='respect_orders';initial.lessons[0].kind='rear'
 const f=database(initial);f.enemy=defaultEnemyProfile()
 const base=enemyDefaults('exam')
 f.enemy.levels.brigade.exam.officers[4]={...base}
 await runAcademyQueue(f.db,'owner',now,{advance:()=>{throw new Error('locked curriculum must never run')}})
 const state=f.state()
 assert.equal(state.jobs[0].state,'failed');assert.match(state.jobs[0].error!,/закреплены явными приказами/)
 assert.equal(state.jobs[0].checkpoint,undefined);assert.equal(state.simulations,0);assert.equal(state.computeBudget,undefined)
 assert.equal(state.commanders['enemy:4'].versions.exam,undefined)
 assert.deepEqual(f.enemy.levels.brigade.exam.officers[4],base)
})

test('maintenance recovers a persisted no-op failure once when a later permitted candidate exists',async()=>{
 const initial=seedState(),failed=initial.jobs[0]
 initial.trainingAuthority='respect_orders'
 failed.state='failed';failed.error='Доступный вариант не меняет поведение: настройки уже применены или закреплены явными приказами.'
 initial.institutionPolicies={service:{enabled:false}}
 initial.background=false;initial.computeBudget={day:Math.floor(now/86400000),used:320} // isolate recovery from CPU; tested explicitly below
 const f=database(initial);f.enemy=defaultEnemyProfile();f.enemy.levels.brigade.exam.officers[4]={rearDefense:30,flankDefense:40}
 await runAcademyWork(f.db,'owner',now)
 let state=f.state()
 assert.equal(state.jobs.length,2);assert.deepEqual(state.jobs[0],failed,'the original failure remains in history')
 const retry=state.jobs[1]
 assert.notEqual(retry.id,failed.id);assert.equal(retry.candidateIndex,1);assert.equal(retry.state,'pending');assert.equal(retry.checkpoint,undefined)
 assert.equal(state.simulations,0);assert.equal(state.commanders['enemy:4'].versions.exam,undefined)
 await runAcademyWork(f.db,'owner',now+1)
 assert.equal(f.state().jobs.length,2,'repeated recovery never duplicates the queued retry')
 f.edit(state=>{state.computeBudget=undefined})
 await runAcademyQueue(f.db,'owner',now+2,{advance:cp=>{
  assert.equal(f.state().jobs[1].candidateIndex,1);assert.equal(cp.candidate.rearDefense,30);assert.equal(cp.candidate.flankDefense,40)
  assert.ok(cp.candidate.coordination>cp.base.coordination)
  return simulatedBatch(cp)
 }})
 state=f.state();assert.equal(state.jobs[1].checkpoint!.rows.length,2);assert.equal(state.jobs[0].state,'failed')
 assert.equal(state.simulations,4);assert.equal(state.commanders['enemy:4'].versions.exam,undefined)
})

test('a corrective VSP assignment starts before older unscheduled exercises while preserving the old queue',async()=>{
 const initial=seedState()
 const service=proposeLesson(initial,{id:'vsp-duty',kind:'rear',summary:'Сохранить орудие при повторном обстреле',source:{type:'battle',id:'real-report',commander:'friendly:0'},evidenceIds:['shell-1'],at:now+10})
 service.serviceTask={caseId:'case-1',taskId:'task-1',difficulties:['exam']}
 initial.jobs.push({id:'vsp-job',lessonId:service.id,commander:'friendly:0',difficulty:'exam',state:'pending',at:now+10,leaseUntil:0})
 const f=database(initial)
 await runAcademyQueue(f.db,'owner',now+20,{advance:cp=>{
  assert.equal(f.state().jobs.find(job=>job.state==='running')!.id,'vsp-job')
  assert.equal(cp.kind,'rear');return simulatedBatch(cp)
 }})
 const state=f.state()
 assert.equal(state.jobs[0].checkpoint,undefined);assert.equal(state.jobs[0].state,'pending')
 assert.equal(state.jobs[1].checkpoint!.rows.length,2);assert.equal(state.simulations,4)
 assert.equal(state.commanders['friendly:0'].versions.exam,undefined)
})

test('a hosted clock that does not advance during CPU cannot spend an oversized saved reservation in one slice',async t=>{
 const f=database()
 await runAcademyQueue(f.db,'owner',now,{advance:cp=>cp})
 f.edit(state=>{state.jobs[0].checkpoint!.workCredits=24})
 t.mock.method(Date,'now',()=>now)
 await runAcademyQueue(f.db,'owner',now,{maxNewScenarios:8,budgetMs:1})
 const cp=f.state().jobs[0].checkpoint!
 assert.equal(cp.startedScenarios,2)
 assert.equal(cp.completedScenarios,2)
 assert.equal(cp.workCredits,22,'unused reservation stays attached to the same experiment')
 assert.equal(cp.rows.length,1)
 assert.equal(f.state().cycles,0,'bounded work cannot invent a verdict')
})

test('defense revision keeps previous evidence, requeues the same task and charges no obsolete work',async()=>{
 const f=database()
 await runAcademyQueue(f.db,'owner',now,{advance:simulatedBatch})
 f.edit(state=>{
  const cp=state.jobs[0].checkpoint!
  delete cp.defenseRules
  cp.planFingerprint=JSON.stringify(JSON.parse(cp.planFingerprint).slice(0,-1))
 })
 const before=f.state()
 await runAcademyQueue(f.db,'owner',now+1,{advance:()=>assert.fail('stale proof consumed simulation')})
 const after=f.state()
 assert.deepEqual(after.jobs[0].checkpoint,before.jobs[0].checkpoint)
 assert.equal(after.jobs[0].state,'failed')
 assert.equal(after.computeBudget?.used,before.computeBudget?.used)
 assert.equal(after.jobs[1].state,'pending')
 assert.equal(after.jobs[1].lessonId,before.jobs[0].lessonId)
 await runAcademyQueue(f.db,'owner',now+2,{advance:simulatedBatch})
 const current=f.state().jobs[1].checkpoint!
 assert.equal(current.defenseRules,2)
 assert.deepEqual(current.seeds,before.jobs[0].checkpoint!.seeds)
 assert.equal(current.rows.length,2)
})
