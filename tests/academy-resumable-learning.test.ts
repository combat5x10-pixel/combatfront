import test from 'node:test'
import assert from 'node:assert/strict'
import {enemyDefaults} from '../src/core/enemy-ai'
import type {LessonKind,TrialMetric} from '../src/game/academy/domain'
import {startAcademyScenario,advanceAcademyScenario,startVerification,advanceVerification,finalizeVerification,verificationResult,lessonCandidates,type VerificationPair} from '../src/game/academy/training'
import {createBenchmark,advanceBenchmark} from '../src/game/academy/benchmarks'

const metric=(kind:LessonKind,i:number,score:number):TrialMetric=>({score,losses:3,gunHp:9,actions:12,errors:0,won:0,defeats:0,gunLost:0,scenarios:1,task:{kind,mode:i%2?'brigade':'battalion',objective:'fixture',seconds:60,gunMoves:0,successfulEvasions:0,incomingShells:0,breachSeconds:100-score,enemyLosses:score,forwardTroops:score,observedCells:score,survivalFraction:.9}})
const rows=(kind:LessonKind,before:number,after:number,count=20):VerificationPair[]=>Array.from({length:count},(_,i)=>({holdout:i>=12,before:metric(kind,i,before),after:metric(kind,i,after)}))
const full=():VerificationPair[]=>[0,1].map(i=>({holdout:true,before:{...metric('flank',i,50),won:1,victorySeconds:400},after:{...metric('flank',i,50),won:1,victorySeconds:380},terminal:{before:{seed:i,mapId:'flat-v1',side:i?'blue':'red',winner:i?'blue':'red',endReason:'captured',seconds:400},after:{seed:i,mapId:'flat-v1',side:i?'blue':'red',winner:i?'blue':'red',endReason:'captured',seconds:380}}}))

test('high-baseline measurable improvement can qualify without an impossible ten percent relative gain',()=>{
 const primary=rows('flank',99,99.2),proof=verificationResult(primary,Array.from({length:20},(_,i)=>i),1,'flank',{},[],full())
 assert.equal(proof.accepted,true,proof.reason);assert.ok(proof.improvement<1)
 assert.equal(proof.fullBattles?.pairs,2)
 assert.equal(verificationResult(rows('flank',99,99.005),proof.seeds,1,'flank',{},[],full()).accepted,false,'trivial score noise is not a learned skill')
 assert.equal(verificationResult(primary,proof.seeds,1,'flank').accepted,false,'diagnostics alone cannot approve deployment')
})

test('earlier mastered skills are checked separately in both executors and cannot be averaged away',()=>{
 const prior=rows('recon',70,70,4),seeds=Array.from({length:20},(_,i)=>i)
 assert.equal(verificationResult(rows('flank',80,90),seeds,1,'flank',{recon:prior},['recon'],full()).accepted,true)
 prior[1].after=metric('recon',1,69)
 const rejected=verificationResult(rows('flank',80,90),seeds,1,'flank',{recon:prior},['recon'],full())
 assert.equal(rejected.accepted,false);assert.equal(rejected.regression?.recon?.safe,false)
 assert.match(rejected.reason,/ранее освоенный/)
})

test('exercise JSON resume preserves the exact subordinate executor and shell observations',()=>{
 const base={...enemyDefaults('exam'),artilleryEarlyMove:1},start=startAcademyScenario(base,1000,'rear',false,undefined,20,'brigade')
 const whole=advanceAcademyScenario(start,1200,Infinity)
 let chunked=advanceAcademyScenario(start,87,Infinity)
 assert.equal(chunked.result,undefined)
 while(!chunked.result)chunked=advanceAcademyScenario(JSON.parse(JSON.stringify(chunked.checkpoint)),87,Infinity)
 assert.deepEqual(JSON.parse(JSON.stringify(chunked)),JSON.parse(JSON.stringify(whole)))
})

test('verification resumes inside one exercise and pays its scenario reservation only once',t=>{
 let reads=0;t.mock.method(Date,'now',()=>1000+(reads++<4?0:reads*2))
 const base=enemyDefaults('exam');let cp=startVerification(base,{...base,flank:90},'basic','flank',1234)
 cp.workCredits=1
 cp=advanceVerification(cp,2,{budgetMs:1,useWorkCredits:true})
 assert.equal(cp.startedScenarios,1);assert.equal(cp.workCredits,0);assert.ok(cp.active);assert.equal(cp.rows.length,0)
 const first=cp.active!.scenario!.ticks
 reads=0;cp=advanceVerification(JSON.parse(JSON.stringify(cp)),2,{budgetMs:1,useWorkCredits:true,maxNewScenarios:0})
 assert.equal(cp.startedScenarios,1);assert.equal(cp.workCredits,0)
 assert.ok((cp.active?.scenario?.ticks??1200)>first)
 while(cp.active)cp=advanceVerification(cp,2,{budgetMs:1000,useWorkCredits:true,maxNewScenarios:0})
 assert.equal(cp.completedScenarios,1);assert.equal(cp.rows.length,0);assert.ok(cp.pendingBefore)
})

test('full-match controls are durable, exchange sides and never finish at an exercise deadline',t=>{
 let reads=0;t.mock.method(Date,'now',()=>1000+(reads++<4?0:reads*2))
 const base=enemyDefaults('exam');let cp=startVerification(base,{...base,flank:90},'exam','flank',456)
 cp.rows=rows('flank',80,90);cp.workCredits=1
 cp=advanceVerification(cp,2,{budgetMs:1,useWorkCredits:true})
 assert.equal(cp.active?.phase,'battle');assert.equal(cp.active?.battle?.fixture.red,'enemy:0')
 assert.equal(cp.result,undefined);assert.equal(cp.fullBattleRows.length,0)
 const first=cp.active!.battle!.ticks
 reads=0;cp=advanceVerification(JSON.parse(JSON.stringify(cp)),2,{budgetMs:1,useWorkCredits:true,maxNewScenarios:0})
 assert.ok(cp.active!.battle!.ticks>first);assert.equal(cp.startedScenarios,1)
 assert.equal(cp.completedScenarios,0);assert.equal(cp.result,undefined)
})

test('full control persists a hard tick slice even when the hosted clock is constant',t=>{
 const base=enemyDefaults('exam');let cp=startVerification(base,{...base,flank:90},'exam','flank',456)
 cp.rows=rows('flank',80,90);cp.workCredits=1
 t.mock.method(Date,'now',()=>1000)
 cp=advanceVerification(cp,2,{budgetMs:1500,useWorkCredits:true})
 assert.equal(cp.active?.phase,'battle');assert.equal(cp.active?.battle?.ticks,1200)
 assert.equal(cp.result,undefined);assert.equal(cp.fullBattleRows.length,0)
 assert.equal(cp.startedScenarios,1);assert.equal(cp.workCredits,0)
 const saved=JSON.parse(JSON.stringify(cp))
 const next=advanceVerification(saved,2,{budgetMs:1500,useWorkCredits:true,maxNewScenarios:0})
 assert.equal(next.active?.battle?.ticks,2400)
 assert.equal(next.startedScenarios,1);assert.equal(next.result,undefined)
})

test('a large paid reservation cannot run eight exercises before saving on a frozen hosted clock',t=>{
 const base=enemyDefaults('exam');let cp=startVerification(base,{...base,flank:90},'exam','flank',1234)
 cp.workCredits=8;t.mock.method(Date,'now',()=>1000)
 cp=advanceVerification(cp,4,{budgetMs:1500,maxNewScenarios:8,useWorkCredits:true})
 assert.equal(cp.completedScenarios,2);assert.equal(cp.rows.length,1)
 assert.equal(cp.startedScenarios,2);assert.equal(cp.workCredits,6)
 const resumed=advanceVerification(JSON.parse(JSON.stringify(cp)),4,{budgetMs:1500,maxNewScenarios:8,useWorkCredits:true})
 assert.equal(resumed.completedScenarios,4);assert.equal(resumed.rows.length,2)
 assert.equal(resumed.startedScenarios,4);assert.equal(resumed.workCredits,4)
})

test('benchmark resumes its existing fixture without double-counting starts or partial evidence',t=>{
 let reads=0;t.mock.method(Date,'now',()=>1000+(reads++<4?0:reads*2))
 const base=enemyDefaults('exam'),job=createBenchmark('resume','enemy:0','exam',999)
 let cp=advanceBenchmark(job,base,1,{budgetMs:1})
 assert.equal(cp.completed,0);assert.equal(cp.startedScenarios,1);assert.ok(cp.checkpoint)
 const first=cp.checkpoint!.ticks
 reads=0;cp=advanceBenchmark(JSON.parse(JSON.stringify(cp)),base,1,{budgetMs:1})
 assert.equal(cp.startedScenarios,1);assert.ok((cp.checkpoint?.ticks??1200)>first)
 while(cp.checkpoint)cp=advanceBenchmark(cp,base,1,{budgetMs:1000})
 assert.equal(cp.completed,1);assert.equal(cp.results.length,1);assert.equal(cp.startedScenarios,1)
})

test('personal probes are deterministic, bounded and retain distinct personal baselines',()=>{
 const base=enemyDefaults('exam'),a=lessonCandidates('concentration',base,{personalKey:'enemy:1:history-1'}),b=lessonCandidates('concentration',{...base,aggression:40},{personalKey:'enemy:2:history-7'})
 assert.deepEqual(a,lessonCandidates('concentration',base,{personalKey:'enemy:1:history-1'}))
 assert.ok(a.length<=9&&b.length<=9);assert.notDeepEqual(a,b)
 assert.ok(a.some(c=>Object.values(c.patch).length>0))
})

test('reconnaissance explores tempo and reserve as well as scout size without changing its first three candidates',()=>{
 const base=enemyDefaults('exam'),key='stable-personal-plan',candidates=lessonCandidates('skill-01',base,{personalKey:key})
 assert.deepEqual(candidates,lessonCandidates('skill-01',base,{personalKey:key}))
 assert.ok(candidates.length>3&&candidates.length<=9)
 for(let i=0;i<3;i++)assert.deepEqual(candidates[i].patch,{academySkills:{'skill-01':i+1}})
 assert.ok(candidates.slice(3).every(c=>c.patch.academySkills?.['skill-01']===3))
 for(const axis of ['reservePercent','caution','aggression'] as const)assert.ok(candidates.some(c=>c.patch[axis]!==undefined&&c.patch[axis]!==base[axis]),axis)
})


test('completed evidence gets its verdict with no simulation credit or additional engine work',()=>{
 const base=enemyDefaults('exam'),start=startVerification(base,{...base,flank:90},'exam','flank',456)
 start.rows=rows('flank',80,79);start.startedScenarios=40;start.completedScenarios=40;start.workCredits=0
 const rejected=finalizeVerification(start)
 assert.equal(rejected.result?.accepted,false);assert.equal(rejected.startedScenarios,40);assert.equal(rejected.completedScenarios,40)
 assert.equal(start.result,undefined,'settling does not mutate persisted input')
 const incomplete={...start,rows:rows('flank',80,90)}
 assert.equal(finalizeVerification(incomplete).result,undefined,'successful exercises still need two completed full battle pairs')
 const complete={...incomplete,fullBattleRows:full()}
 assert.equal(finalizeVerification(complete).result?.accepted,true)
 assert.equal(finalizeVerification(complete).startedScenarios,40)
 const retained=startVerification(base,{...base,flank:90},'exam','flank',456,['recon'])
 retained.rows=rows('flank',80,90);retained.regressionRows.recon=rows('recon',80,79,4)
 assert.match(finalizeVerification(retained).result!.reason,/ранее освоенный/)
})

test('legacy maneuver lessons propose executable plans even at saturated exam settings',()=>{
 const base={...enemyDefaults('exam'),academySkills:{'skill-30':1}}
 for(const kind of ['concentration','recon'] as const){
  const candidates=lessonCandidates(kind,base)
  assert.ok(candidates.length<=9)
  for(const candidate of candidates.slice(0,3)){
   assert.equal(candidate.patch.academySkills?.['skill-30'],1,'new plan retains prior verified behavior')
   assert.equal(Object.keys(candidate.patch.academySkills!).length,2)
   assert.notDeepEqual(candidate.patch.academySkills,base.academySkills)
  }
 }
})
