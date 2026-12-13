import test from 'node:test'
import assert from 'node:assert/strict'
import {enemyDefaults} from '../src/core/enemy-ai'
import {lessonCandidates,runAcademyScenario,startVerification,advanceVerification} from '../src/game/academy/training'
import type {TrialMetric} from '../src/game/academy/domain'

test('candidate plans change executable settings, have bounded alternatives and omit no-op fields',()=>{
 const base={...enemyDefaults('basic'),artilleryEarlyMove:0}
 for(const kind of ['rear','flank','concentration','recon'] as const){
  const alternatives=lessonCandidates(kind,base)
  assert.ok(alternatives.length>0&&alternatives.length<=9)
  assert.equal(new Set(alternatives.map(c=>JSON.stringify(c.patch))).size,alternatives.length)
  for(const candidate of alternatives)for(const [key,value] of Object.entries(candidate.patch))assert.notEqual(value,base[key as keyof typeof base])
 }
 assert.equal(lessonCandidates('rear',base)[0].patch.artilleryEarlyMove,1)
})

test('artillery tasks record actual incoming fire and execution in the subordinate path',()=>{
 const base={...enemyDefaults('basic'),artilleryEarlyMove:0,decisionMs:700}
 const before=runAcademyScenario(base,'basic',1000,'rear',false,undefined,20,'brigade')
 const patch=lessonCandidates('rear',base)[0].patch
 const after=runAcademyScenario({...base,...patch},'basic',1000,'rear',false,undefined,20,'brigade')
 assert.equal(before.task?.mode,'brigade');assert.equal(after.task?.kind,'rear')
 assert.ok(before.task!.incomingShells>=2,'a rear lesson must actually face repeated artillery fire')
 assert.ok(after.task!.gunMoves>0,'proof includes executed movements, not a proposed order')
 assert.ok(after.gunHp>=before.gunHp)
 assert.ok(after.task!.successfulEvasions>=before.task!.successfulEvasions)
})

test('a combined gain cannot install a lesson that regresses under the brigadier order executor',()=>{
 const base=enemyDefaults('basic'),cp=startVerification(base,{...base,flankDefense:55},'basic','flank',1000)
 const metric=(score:number,mode:'battalion'|'brigade'):TrialMetric=>({score,losses:5,gunHp:9,actions:10,errors:0,won:0,defeats:0,gunLost:0,scenarios:1,
  task:{kind:'flank',mode,objective:'fixture',seconds:60,gunMoves:0,successfulEvasions:0,incomingShells:0,breachSeconds:0,enemyLosses:10,forwardTroops:5,observedCells:20}})
 cp.rows=cp.seeds.map((_,i)=>{const mode=i%2?'brigade':'battalion';return {holdout:i>=12,before:metric(40,mode),after:metric(mode==='brigade'?35:70,mode)}})
 const result=advanceVerification(cp).result!
 assert.ok(result.improvement>=10,'aggregate alone would conceal the problem')
 assert.equal(result.modes!.brigade!.safe,false)
 assert.equal(result.accepted,false)
 const missing=structuredClone(cp)
 for(const row of missing.rows){delete row.before.task;delete row.after.task}
 assert.equal(advanceVerification(missing).result!.accepted,false,'legacy scores cannot stand in for both executor checks')
})
