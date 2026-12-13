import test from 'node:test'
import assert from 'node:assert/strict'
import {enemyDefaults} from '../src/core/enemy-ai'
import {defaultTactic} from '../src/game/tactics/domain'
import {startTacticVerification,advanceTacticVerification,tacticVerificationResult} from '../src/game/tactics/verification'
import {verificationProgress,verificationResult} from '../src/game/academy/verification-evidence'
import {startVerification} from '../src/game/academy/training'
import {acceptVerification,emptyAcademy,proposeLesson,operationalAcademy,academyTuning,ACADEMY_RULES,type Verification,type TrialMetric} from '../src/game/academy/domain'
const roundTrip=<T>(v:T):T=>JSON.parse(JSON.stringify(v))
const metric=(losses=10):TrialMetric=>({score:80,losses,gunHp:9,actions:3,errors:0,won:1,defeats:0,gunLost:0,scenarios:1,victorySeconds:300})
function job(mode:'battalion'|'brigade'='battalion'){
 const before=defaultTactic('friendly:0',mode),after=structuredClone(before);after.id='candidate';after.version=2;after.branches[5].axis=8
 return startTacticVerification(before,after,enemyDefaults('exam'))
}
for(const mode of ['battalion','brigade'] as const)test(`whole ${mode} plan uses real bounded executor and resumes exact game/memory`,t=>{
 t.mock.method(Date,'now',()=>1000)
 const cp=job(mode),whole=advanceTacticVerification(cp,{maxTicks:200}),first=advanceTacticVerification(cp,{maxTicks:100})
 assert.equal(first.startedScenarios,1);assert.equal(first.completedScenarios,0);assert.equal(first.active?.bout.ticks,100)
 const resumed=advanceTacticVerification(roundTrip(first),{maxTicks:100,maxNewScenarios:0})
 assert.deepEqual(roundTrip(resumed),roundTrip(whole));assert.equal(cp.active,undefined,'input remains immutable')
 assert.equal(resumed.result,undefined,'a tick budget never manufactures an outcome')
 assert.equal(resumed.active?.bout.game.match.battleLimits,1);assert.ok(resumed.active!.bout.game.battleBudget!.used.red<=300)
 const memory=mode==='brigade'?(resumed.active?.brigade?.sectors[4] as any).bots.red:resumed.active?.bout.bots.red
 assert.ok(memory.tactics?.events.length,'the selected plan is actually executed')
 const capped=advanceTacticVerification(resumed,{maxTicks:99999,budgetMs:1500,maxNewScenarios:0})
 assert.equal(capped.active!.bout.ticks-resumed.active!.bout.ticks,1200)
})
test('verification preserves corpus, exchanged sides and refuses changed contexts',()=>{
 const cp=job(),changed=job();changed.candidate.branches[0].percent++
 assert.deepEqual(cp.fixtures,startTacticVerification(cp.base,changed.candidate,cp.tuning).fixtures)
 for(let i=0;i<8;i+=2){assert.equal(cp.fixtures[i].seed,cp.fixtures[i+1].seed);assert.equal(cp.fixtures[i].mapId,cp.fixtures[i+1].mapId);assert.notEqual(cp.fixtures[i].side,cp.fixtures[i+1].side)}
 assert.throws(()=>advanceTacticVerification(changed),/изменились/)
 assert.deepEqual(advanceTacticVerification(cp,{maxNewScenarios:0}),cp,'no credit cannot launch work')
 assert.equal(tacticVerificationResult(cp).accepted,false)
})
test('complete plan gate requires actual execution, holdout improvement and safety independently',()=>{
 const cp=job()
 cp.rows=cp.fixtures.map(f=>({...f,before:metric(),after:metric(9),beforeSeconds:300,afterSeconds:295,beforeEnd:'captured',afterEnd:'captured',afterExecution:{planId:cp.candidate.id,version:cp.candidate.version,lastDecision:1,lastProgress:1,progress:0,lastOrders:{},dropped:0,events:[{seconds:1,planId:cp.candidate.id,version:cp.candidate.version,commander:cp.candidate.commander,branch:'opening',condition:'opening',status:'ordered',reason:'fixture accepted by engine',action:{type:'deploy'}}]}}))
 assert.equal(tacticVerificationResult(cp).accepted,true,'synthetic evidence tests the gate, not real commander improvement')
 const regressed=roundTrip(cp);regressed.rows[6].after.losses=11
 const fail=tacticVerificationResult(regressed)
 assert.equal(fail.accepted,false);assert.ok(fail.checks.some(c=>c.scope==='holdout:6'&&c.code==='comparable_losses'&&!c.passed))
 const noExecution=roundTrip(cp);delete noExecution.rows[5].afterExecution
 assert.equal(tacticVerificationResult(noExecution).accepted,false)
 const incomplete=roundTrip(cp);incomplete.rows.pop();assert.equal(tacticVerificationResult(incomplete).accepted,false)
 const tied=roundTrip(cp);for(const r of tied.rows){r.after=metric();r.afterSeconds=300}assert.equal(tacticVerificationResult(tied).accepted,false)
})
test('skill verification keeps explicit reasons and pending progress without claiming adoption',()=>{
 const kind='flank' as const,cp=startVerification(enemyDefaults('exam'),{...enemyDefaults('exam'),flank:90},'exam',kind,1)
 assert.equal(verificationProgress(cp).reason,'awaiting_compute_credit');assert.equal(verificationProgress(cp).status,'testing')
 const rows=cp.seeds.map((_,i)=>({holdout:i>=12,before:{...metric(),task:{kind,mode:i%2?'brigade' as const:'battalion' as const,objective:'fixture',seconds:60,gunMoves:0,successfulEvasions:0,incomingShells:0,breachSeconds:10,enemyLosses:1,forwardTroops:10,observedCells:5}},after:{...metric(11),task:{kind,mode:i%2?'brigade' as const:'battalion' as const,objective:'fixture',seconds:60,gunMoves:0,successfulEvasions:0,incomingShells:0,breachSeconds:9,enemyLosses:2,forwardTroops:10,observedCells:5}}}))
 const proof=verificationResult(rows,cp.seeds,0,kind,{},[],[],true)
 assert.equal(proof.scope,'skill_diagnostic');assert.equal(proof.accepted,false)
 assert.deepEqual(proof.checks?.find(c=>c.code==='comparable_losses'&&c.scope==='holdout'),{code:'comparable_losses',scope:'holdout',actual:11,required:10.01,comparison:'lte',before:10,passed:false})
 cp.rows=rows;assert.equal(verificationProgress(cp).status,'rejected');assert.equal(cp.result,undefined,'read-only diagnosis never alters the checkpoint')
})
test('final admission applies one job once, keeps frozen proof and refuses stale acceptance',()=>{
 const state=emptyAcademy(),base=enemyDefaults('exam'),id='friendly:0' as const,patch={reservePercent:40}
 proposeLesson(state,{id:'lesson',kind:'flank',summary:'test',source:{id:'battle',type:'battle',commander:id},evidenceIds:['battle'],at:1})
 const proof:Verification={defenseRules:2,rulesVersion:ACADEMY_RULES,suiteVersion:4,pairs:20,training:{before:metric(),after:metric(9)},holdout:{before:metric(),after:metric(9)},improvement:1,accepted:true,reason:'synthetic gate evidence',durationMs:1,seeds:[],fullBattles:{pairs:2,before:metric(),after:metric(9),safe:true,comparableVictoryTime:{pairs:2,before:300,after:295}}}
 const job={id:'job',commander:id,difficulty:'exam' as const,lessonId:'lesson',state:'running' as const,at:1,leaseUntil:100,testedVersion:0}
 acceptVerification(state,job,base,patch,proof,2);acceptVerification(state,job,base,patch,proof,3)
 assert.equal(state.commanders[id].versions.exam?.length,1)
 assert.equal(academyTuning(base,operationalAcademy(state),id,'exam').reservePercent,40)
 proof.accepted=false;assert.equal(state.commanders[id].versions.exam![0].verification.accepted,true,'proof is immutable after admission')
 assert.throws(()=>acceptVerification(state,job,base,{reservePercent:41},proof,4),/другим содержимым/)
 const stale={...proof,accepted:true};acceptVerification(state,{...job,id:'stale'},base,patch,stale,5)
 assert.equal(stale.accepted,false);assert.match(stale.reason,/версия изменилась/);assert.equal(state.commanders[id].versions.exam?.length,1)
})

test('live recurrence triggers a frozen independent recheck, not a correlated rollback',async()=>{
 const {startTacticRecheck,tacticRegressionEvidence}=await import('../src/game/tactics/verification')
 const accepted=job(),execution={planId:accepted.candidate.id,version:accepted.candidate.version,lastDecision:1,lastProgress:1,progress:0,lastOrders:{},dropped:0,events:[{seconds:1,planId:accepted.candidate.id,version:accepted.candidate.version,commander:accepted.candidate.commander,branch:'opening',condition:'opening' as const,status:'ordered' as const,reason:'synthetic gate fixture',action:{type:'deploy'}}]}
 accepted.rows=accepted.fixtures.map(f=>({...f,before:metric(),after:metric(9),beforeSeconds:300,afterSeconds:295,beforeEnd:'captured',afterEnd:'captured',afterExecution:execution}));accepted.result=tacticVerificationResult(accepted)
 const falseAdmission=roundTrip(accepted);delete falseAdmission.rows[4].afterExecution;assert.throws(()=>startTacticRecheck(falseAdmission,['a','b']),/не подтверждена/)
 const cp=startTacticRecheck(accepted,['report-b','report-a'])
 assert.deepEqual(cp,startTacticRecheck(accepted,['report-a','report-b','report-a']),'report delivery/order cannot redraw seeds')
 assert.notDeepEqual(cp.fixtures.map(f=>f.seed),accepted.fixtures.map(f=>f.seed))
 assert.throws(()=>startTacticRecheck(accepted,['same','same']),/различных/)
 assert.deepEqual(tacticRegressionEvidence(cp),{confirmed:false,complete:false,failures:[]})
 cp.rows=cp.fixtures.map(f=>({...f,before:metric(),after:metric(),beforeSeconds:300,afterSeconds:300,beforeEnd:'captured',afterEnd:'captured'}))
 assert.equal(tacticVerificationResult(cp).accepted,false,'no new improvement or ordered trace')
 assert.deepEqual(tacticRegressionEvidence(cp),{confirmed:false,complete:true,failures:[]},'inconclusive improvement is not worse behavior')
 cp.rows[5].after.losses=11
 assert.equal(tacticRegressionEvidence(cp).confirmed,false,'missing candidate execution cannot attribute regression')
 cp.rows[5].afterExecution=execution
 const regression=tacticRegressionEvidence(cp)
 assert.equal(regression.confirmed,true);assert.equal(regression.failures[0].code,'comparable_losses')
 const partial=roundTrip(cp);partial.rows.pop();assert.equal(tacticRegressionEvidence(partial).confirmed,false)
 const corrupt=roundTrip(cp);corrupt.rows[0].seed++;assert.equal(tacticRegressionEvidence(corrupt).confirmed,false)
 const stale=roundTrip(cp);stale.engineRules='old';assert.equal(tacticRegressionEvidence(stale).confirmed,false)
 const forged=roundTrip(cp);forged.observationIds=['other-a','other-b'];assert.equal(tacticRegressionEvidence(forged).confirmed,false)
})
