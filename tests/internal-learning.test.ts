import {readAcademyState} from '../server/academy-history.mjs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {tacticalContentHash} from '../src/game/tactics/fingerprint'
import {tuningFingerprintMatches} from '../src/game/academy/domain'
import {startTournamentBout,tournamentFixtures,validateTournamentCheckpoint,advanceTournamentBout} from '../src/game/academy/benchmarks'
import {PREVIOUS_TACTICAL_RULES} from '../src/game/academy/tournament-compatibility'
import {deterministicHash} from '../src/core/deterministic'
import {readFileSync,readdirSync} from 'node:fs'
import {academyTuning,trainingCommanderTuning,emptyAcademy,operationalAcademy,ACADEMY_RULES,tuningFingerprint,tacticalContextFingerprint,type Verification,type TrialMetric} from '../src/game/academy/domain'
import {INTERNAL_LEARNING_ENABLED,LESSONS_ENABLED,defaultTactic} from '../src/game/tactics/domain'
import {enemyDefaults,defaultEnemyProfile} from '../src/core/enemy-ai'
import {ingestTacticalTrainingRequest,runAcademyQueue,readOperationalAcademy} from '../server/academy'
import {readTacticalPlans,saveTacticalPlan} from '../server/tactics'
import {verificationPlan} from '../src/game/academy/verification-plan'
const NOW=1800000000000,UID='internal-learning-owner'
const metric:TrialMetric={score:90,losses:5,gunHp:9,actions:8,errors:0,won:1,defeats:0,gunLost:0,scenarios:20}
const proof:Verification={defenseRules:2,rulesVersion:ACADEMY_RULES,suiteVersion:3,pairs:20,training:{before:metric,after:metric},holdout:{before:metric,after:metric},improvement:5,accepted:true,reason:'Stored accepted proof fixture',durationMs:10,seeds:[]}
function database(){
 const sql=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+file,'utf8'))
 const statement=(query:string,args:any[]=[]):any=>({bind:(...values:any[])=>statement(query,values),async first(){return sql.prepare(query).get(...args)??null},async all(){return {results:sql.prepare(query).all(...args)}},async run(){return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}}}})
 const db={prepare:statement,async batch(items:any[]){sql.exec('BEGIN');try{const results=[];for(const item of items)results.push(await item.run());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}}
 const read=async():Promise<any>=>(await readAcademyState(db,UID))??emptyAcademy()
 return {db,sql,read}
}
const drill={id:'review:rear:commander-4',commander:'enemy:4' as const,kind:'rear' as const,issuer:'academy' as const,objective:'Перехватить обнаруженный прорыв в тыл',requiredAction:'Вернуть достаточную группу к путям подхода к орудию.',successCriterion:'Улучшить перехват без роста поражений и потерь орудий на парных контролях.',evidenceIds:['report:rear:4'],at:NOW,mode:'brigade' as const}

test('internal learning remains active with retired lesson UI and composes each mode with its exact learned proof',()=>{
 assert.equal(INTERNAL_LEARNING_ENABLED,true);assert.equal(LESSONS_ENABLED,false)
 const state=emptyAcademy(),base=enemyDefaults('exam'),plans=[defaultTactic('enemy:4','battalion'),defaultTactic('enemy:4','brigade')]
 state.commanders['enemy:4'].versions.exam=[{version:1,lessonIds:['rear-proof'],rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(base),tacticalFingerprint:tacticalContextFingerprint(plans,'enemy:4'),patch:{reservePercent:41,academySkills:{'skill-13':1}},verification:proof,at:NOW}]
 const op={...operationalAcademy(state),lessonsEnabled:false,internalLearningEnabled:true,tacticalPlans:plans}
 const brigade=academyTuning(base,op,'enemy:4','exam');assert.equal(brigade.reservePercent,41);assert.deepEqual(brigade.tacticalPlans,[plans[1]])
 const profile=defaultEnemyProfile();profile.academy=op
 const battalion=trainingCommanderTuning(profile,'exam','enemy:4');assert.equal(battalion.reservePercent,41);assert.deepEqual(battalion.tacticalPlans,[plans[0]])
 const changed=structuredClone(op);changed.tacticalPlans[1].settings.reservePercent=45
 assert.equal(academyTuning(base,changed,'enemy:4','exam').reservePercent,base.reservePercent,'changing a numeric tactical override invalidates the learned claim')
 const branchChanged=structuredClone(op);branchChanged.tacticalPlans[0].branches[0].percent=80
 assert.equal(academyTuning(base,branchChanged,'enemy:4','exam').reservePercent,base.reservePercent,'changing a conditional branch also requires a new proof')
 assert.equal(state.commanders['enemy:4'].versions.exam![0].verification.accepted,true,'historical proof is retained')
 assert.equal(verificationPlan('enemy:4','exam','rear',base).seed,verificationPlan('enemy:4','exam','rear',{...base,tacticalPlans:plans}).seed,'controller repair preserves the numeric baseline corpus')
})

test('a real internal drill is idempotent, freezes both tactical modes and cannot resume against changed orders',async t=>{
 const f=database();t.after(()=>f.sql.close())
 const first=await ingestTacticalTrainingRequest(f.db,UID,drill),repeat=await ingestTacticalTrainingRequest(f.db,UID,drill)
 assert.equal(first.status,'queued');assert.deepEqual(repeat,first);assert.equal((await f.read()).jobs.length,1)
 const version=(await f.read()).version
 await runAcademyQueue(f.db,UID,NOW,{budgetMs:250,maxNewScenarios:1})
 const after=(await f.read()),job=after.jobs[0]
 // Several methods race first; the running entry carries the same frozen plan.
 const proof=job.checkpoint??job.race?.entries.find((e:any)=>e.checkpoint.startedScenarios>0)?.checkpoint
 assert.ok(after.version>version);assert.ok(proof,job.error);assert.ok(proof.startedScenarios>0)
 assert.deepEqual(proof.base.tacticalPlans.map((p:any)=>p.mode).sort(),['battalion','brigade'])
 assert.equal(job.tacticalFingerprint,tacticalContextFingerprint(proof.base.tacticalPlans,'enemy:4'));assert.equal(after.cycles,0,'starting a drill is not a successful proof')
 const priorCheckpoint=structuredClone(job.checkpoint),priorRace=structuredClone(job.race)
 const plans=await readTacticalPlans(f.db,UID),plan=plans.find(p=>p.commander==='enemy:4'&&p.mode==='brigade')!
 plan.settings.reservePercent=45;await saveTacticalPlan(f.db,UID,plan,plan.version)
 await runAcademyQueue(f.db,UID,NOW+120001,{budgetMs:250,maxNewScenarios:1})
 const failed=(await f.read()).jobs.find((j:any)=>j.id===job.id)
 assert.equal(failed.state,'failed');assert.match(failed.error,/Тактическая схема изменена/);assert.deepEqual(failed.checkpoint,priorCheckpoint);assert.deepEqual(failed.race,priorRace)
 assert.equal((await readOperationalAcademy(f.db,UID)).profiles['enemy:4'].exam,undefined)
})


test('compact tactical digests match SHA-256, keep repeated proof rows bounded, and preserve old frozen match fingerprints',()=>{
 for(const value of ['', 'abc', 'Прикрытие тыла', [], ['x'.repeat(4000)], {plan:defaultTactic('enemy:4','battalion')}])assert.equal(tacticalContentHash(value),createHash('sha256').update(JSON.stringify(value)).digest('hex'))
 const plans=[defaultTactic('enemy:4','battalion'),defaultTactic('enemy:4','brigade')],base={...enemyDefaults('exam'),tacticalPlans:plans},fingerprint=tuningFingerprint(base)
 assert.ok(fingerprint.length<600);assert.ok(tacticalContextFingerprint(plans,'enemy:4').length<80)
 const proofRows=Array.from({length:20},()=>({before:{task:{policyFingerprint:fingerprint}},after:{task:{policyFingerprint:fingerprint}}}))
 assert.ok(JSON.stringify(proofRows).length<24000,'twenty pairs do not duplicate forty copies of both tactical programs')
 const oldFingerprint=(t:any)=>tuningFingerprint(t).replace(/\|tactics-sha256:[0-9a-f]{64}/,'|tactics:'+JSON.stringify(t.tacticalPlans))
 assert.equal(tuningFingerprintMatches(base,oldFingerprint(base)),true)
 const fixture=tournamentFixtures(99,4).find(f=>f.blue!=='player'&&f.red!=='player')!
 const cp=startTournamentBout(fixture,{[fixture.blue]:base,[fixture.red]:base},'exam')
 cp.rulesVersion=PREVIOUS_TACTICAL_RULES
 for(const side of ['blue','red'] as const)cp.policyFingerprints[side]=oldFingerprint(cp.policies[side])
 const {integrity,visual,...body}=cp;void integrity;void visual;cp.integrity=deterministicHash(0x7c29,JSON.stringify(body))
 assert.doesNotThrow(()=>validateTournamentCheckpoint(cp))
 const resumed=advanceTournamentBout(cp,1)
 assert.equal(resumed.checkpoint.ticks,cp.ticks+1)
 assert.equal(resumed.checkpoint.rulesVersion,PREVIOUS_TACTICAL_RULES)
})
