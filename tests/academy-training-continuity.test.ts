import test from 'node:test'
import assert from 'node:assert/strict'
import {ensureAcademyCoverage} from '../server/academy'
import {rejectedTrainingPolicies,selectTrainingCandidate} from '../server/institution-assignments'
import {ACADEMY_RULES,COMMANDERS,acceptVerification,emptyAcademy,proposeLesson,tuningFingerprint,type AcademyJob,type LessonKind,type TrialMetric} from '../src/game/academy/domain'
import {nextTrainingJob,markTrainingTurn} from '../src/game/academy/scheduling'
import {verificationPlan} from '../src/game/academy/verification-plan'

test('controller repair retains the previously assigned reconnaissance examination corpus',()=>{
 const base={aggression:75,reservePercent:10,concentration:165,flank:95,recon:85,coordination:95,caution:80,artillery:95,decisionMs:500,commanderDecisionMs:1000,tacticalDepth:4,flankDefense:95,rearDefense:100,artilleryEarlyMove:1}
 assert.equal(verificationPlan('friendly:7','exam','skill-01',base).seed,3180327488)
 assert.equal(verificationPlan('friendly:3','exam','skill-01',base).seed,3031844781)
})
import {lessonCandidates,startVerification,verificationResult} from '../src/game/academy/training'
import {enemyDefaults} from '../src/core/enemy-ai'

const NOW=Date.UTC(2026,9,21,12)

test('actual coverage admits one concrete skill per commander into an 85-job legacy backlog and reaches it after frozen proofs',()=>{
 const state=emptyAcademy()
 for(let i=0;i<85;i++){
  const commander=COMMANDERS[i%COMMANDERS.length].id,kind:LessonKind=(['rear','flank','concentration','recon'] as const)[i%4]
  const lesson=proposeLesson(state,{id:`legacy-lesson-${i}`,kind,summary:'Saved duty',source:{type:'exercise',id:`legacy-${i}`,commander},evidenceIds:[],at:NOW-100+i})
  state.jobs.push({id:`legacy-job-${i}`,lessonId:lesson.id,commander,difficulty:'exam',state:'pending',at:NOW-100+i,leaseUntil:0,...(i<18?{checkpoint:{rows:[{}]} as any}:{})})
 }
 const oldIds=state.jobs.map(j=>j.id)
 assert.equal(ensureAcademyCoverage(state,NOW),true)
 assert.equal(state.jobs.length,103,'coverage adds at most one concrete skill for each of 18 commanders')
 assert.equal(ensureAcademyCoverage(state,NOW+1),false,'work polling cannot grow another coverage queue')
 const concrete=state.jobs.filter(j=>state.lessons.find(l=>l.id===j.lessonId)!.source.id===`curriculum:${ACADEMY_RULES}`)
 assert.equal(concrete.length,18)
 assert.ok(concrete.every(j=>state.lessons.find(l=>l.id===j.lessonId)!.kind==='skill-01'))
 const reached=new Set<string>()
 for(let turn=0;turn<36;turn++){
  const job=nextTrainingJob(state,NOW)!
  if(turn<18)assert.ok(oldIds.slice(0,18).includes(job.id),'a frozen old proof keeps priority')
  else{assert.ok(concrete.includes(job),'fresh automatic legacy work cannot starve concrete curriculum');reached.add(job.commander)}
  markTrainingTurn(state,job);job.state='done'
 }
 assert.equal(reached.size,18)
 assert.ok(oldIds.every(id=>state.jobs.some(j=>j.id===id)),'existing duties stay in history or the queue')
 assert.equal(state.cycles,0);assert.equal(state.simulations,0,'queue selection itself never claims learning or simulations')
})

test('coverage respects an existing explicit skill task and the global bounded queue',()=>{
 const state=emptyAcademy(),commander=COMMANDERS[0].id
 const lesson=proposeLesson(state,{id:'player-skill',kind:'skill-13',summary:'Player task',source:{type:'chat',id:'player',commander},evidenceIds:[],at:NOW})
 state.jobs=[{id:'player-job',lessonId:lesson.id,commander,difficulty:'exam',state:'pending',at:NOW,leaseUntil:0,requestedByPlayer:true}]
 ensureAcademyCoverage(state,NOW)
 assert.equal(state.jobs.filter(j=>j.commander===commander).length,1)
 const legacy=proposeLesson(state,{id:'legacy',kind:'rear',summary:'Old duties',source:{type:'exercise',id:'legacy',commander},evidenceIds:[],at:NOW})
 const crowded=emptyAcademy();crowded.lessons=[legacy]
 crowded.jobs=Array.from({length:199},(_,i)=>({id:`backlog-${i}`,lessonId:legacy.id,commander,difficulty:'exam',state:'pending',at:NOW,leaseUntil:0}))
 ensureAcademyCoverage(crowded,NOW)
 assert.equal(crowded.jobs.length,200)
 assert.equal(ensureAcademyCoverage(crowded,NOW+1),false)
})

test('new reports exhaust one bounded policy set on the same baseline and retain rejected fingerprints after jobs are archived',()=>{
 const state=emptyAcademy(),commander='enemy:4' as const,kind='skill-01' as const,base=enemyDefaults('exam'),plan=verificationPlan(commander,'exam',kind,base)
 const attempted:string[]=[]
 const candidates=lessonCandidates(kind,base,{personalKey:plan.key})
 for(let i=0;i<candidates.length;i++){
  const excluded=rejectedTrainingPolicies(state,commander,'exam',kind,base)
  const candidate=selectTrainingCandidate(kind,base,[],0,plan.key,excluded)!
  assert.equal(candidate.index,i,'a new report cannot retry an earlier rejected variant')
  const lesson=proposeLesson(state,{id:`new-report-${i}`,kind,summary:'Another report',source:{type:'battle',id:`battle-${i}`,commander},evidenceIds:[],at:NOW+i})
  const cp=startVerification(base,{...base,...candidate.patch},'exam',kind,plan.seed)
  const metric=(policyFingerprint:string,mode:'battalion'|'brigade'):TrialMetric=>({score:50,losses:4,gunHp:9,actions:4,errors:0,won:0,defeats:0,gunLost:0,scenarios:1,task:{kind,mode,policyFingerprint,objective:'Fixture',seconds:60,gunMoves:0,successfulEvasions:0,incomingShells:0,breachSeconds:0,enemyLosses:0,forwardTroops:0,observedCells:0}})
  cp.rows=cp.seeds.map((_,index)=>({holdout:index>=12,before:metric(tuningFingerprint(base),index%2?'brigade':'battalion'),after:metric(tuningFingerprint(cp.candidate),index%2?'brigade':'battalion')}))
  cp.result=verificationResult(cp.rows,cp.seeds,0,kind,{},[],[],true)
  assert.equal(cp.result.accepted,false)
  const job:AcademyJob={id:`job-${i}`,lessonId:lesson.id,commander,difficulty:'exam',state:'done',at:NOW+i,leaseUntil:0,checkpoint:cp}
  acceptVerification(state,job,base,candidate.patch,cp.result,NOW+i)
  attempted.push(tuningFingerprint(cp.candidate))
 }
 assert.deepEqual(rejectedTrainingPolicies(state,commander,'exam',kind,base),attempted)
 assert.equal(selectTrainingCandidate(kind,base,[],0,plan.key,attempted),undefined)
 assert.deepEqual(state.jobs,[],'durable rejection records suffice without keeping completed full jobs live')
 assert.equal(state.commanders[commander].versions.exam,undefined)
 assert.deepEqual(rejectedTrainingPolicies(state,commander,'basic',kind,base),[])
 assert.deepEqual(rejectedTrainingPolicies(state,'enemy:3','exam',kind,base),[])
 assert.deepEqual(rejectedTrainingPolicies(state,commander,'exam','skill-13',base),[])
 assert.deepEqual(rejectedTrainingPolicies(state,commander,'exam',kind,{...base,reservePercent:base.reservePercent+1}),[])
 for(const rejection of state.commanders[commander].rejected)delete rejection.experiment
 assert.deepEqual(rejectedTrainingPolicies(state,commander,'exam',kind,base),attempted,'legacy evidence keeps its recorded before/after policy identities')
 for(const rejection of state.commanders[commander].rejected)rejection.verification!.rulesVersion='old-rules'
 assert.deepEqual(rejectedTrainingPolicies(state,commander,'exam',kind,base),[],'old rules cannot veto a new independent experiment')
})
