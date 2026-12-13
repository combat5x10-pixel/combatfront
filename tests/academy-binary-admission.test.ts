import test from 'node:test'
import assert from 'node:assert/strict'
import type {LessonKind,TrialMetric} from '../src/game/academy/domain'
import {verificationResult,type VerificationPair} from '../src/game/academy/verification-evidence'

const seeds=Array.from({length:20},(_,i)=>1000+97*i)
const metric=(kind:LessonKind,i:number,fulfilled:boolean):TrialMetric=>({score:fulfilled?100:0,losses:3,gunHp:9,actions:10,errors:0,won:0,defeats:0,gunLost:0,scenarios:1,
 task:{kind,mode:i%2?'brigade':'battalion',objective:'fixture',seconds:60,gunMoves:0,successfulEvasions:0,incomingShells:0,breachSeconds:0,enemyLosses:10,forwardTroops:12,observedCells:10,
  ...(kind.startsWith('skill-')?{skill:{score:fulfilled?100:0,fulfilled,opportunity:true,facts:{}}}:{})}})
const rows=(missing:number[],kind:LessonKind='skill-01'):VerificationPair[]=>seeds.map((_,i)=>({holdout:i>=12,before:metric(kind,i,!missing.includes(i-12)),after:metric(kind,i,true)}))
const full=():VerificationPair[]=>[0,1].map(i=>({holdout:true,before:{...metric('skill-01',i,true),won:1,victorySeconds:100},after:{...metric('skill-01',i,true),won:1,victorySeconds:100},terminal:{
 before:{seed:i,mapId:'flat-v1',side:i?'blue':'red',winner:i?'blue':'red',endReason:'captured',seconds:100},after:{seed:i,mapId:'flat-v1',side:i?'blue':'red',winner:i?'blue':'red',endReason:'captured',seconds:100}}}))
const verify=(primary:VerificationPair[],controls=full())=>verificationResult(primary,seeds,1,'skill-01',{},[],controls)

test('binary mastery repairs the remaining one, two or three tasks without demanding gains above 100',()=>{
 for(const missing of [[0],[0,1],[0,1,2]]){
  const proof=verify(rows(missing))
  assert.equal(proof.accepted,true,`${8-missing.length}/8 → 8/8: ${proof.reason}`)
  assert.equal(proof.alreadyCompetent,false)
  assert.equal(proof.holdout.after.score,100)
  assert.ok(Object.values(proof.modes!).every(mode=>mode!.safe&&mode!.pairs===4))
 }
})
test('baseline errors may be asymmetric across executors while both retain all four successful controls',()=>{
 for(const missing of [[0,2,4,1],[0,2,4,6]])assert.equal(verify(rows(missing)).accepted,true)
 const proof=verify(rows([]))
 assert.equal(proof.accepted,true);assert.equal(proof.alreadyCompetent,true);assert.equal(proof.improvement,0)
})
test('every binary control requires a real opportunity on both sides even when the task was already mastered',()=>{
 for(const missing of [[0],[]])for(const side of ['before','after'] as const){
  const primary=rows(missing);primary[19][side].task!.skill!.opportunity=false
  assert.equal(verify(primary).accepted,false,`${side}: no opportunity cannot become retention or improvement`)
 }
})
test('binary admission still requires all eight completed tasks and both complete executors',()=>{
 const primary=rows([0,1,2,3]);primary[19].after=metric('skill-01',19,false)
 assert.equal(verify(primary).accepted,false,'seven successes do not complete the skill')
 assert.equal(verify(rows([0]).slice(1)).accepted,false,'nineteen pairs are incomplete')
 const missingMode=rows([0]);missingMode[19].before.task!.mode='battalion';missingMode[19].after.task!.mode='battalion'
 assert.equal(verify(missingMode).accepted,false,'a 5/3 split cannot replace four controls per executor')
})
test('correcting the last binary error cannot bypass losses, defeats, gun safety, victory speed or engine errors',()=>{
 const mutations:Array<(primary:VerificationPair[])=>void>=[
  primary=>{primary[0].after.losses++},
  primary=>{primary[13].after.losses++},
  primary=>{primary[12].after.defeats=1;primary[12].after.gunLost=1;primary[12].after.gunHp=0},
  primary=>{primary[12].before.won=1;primary[12].before.victorySeconds=50},
  primary=>{primary[12].before.won=primary[12].after.won=1;primary[12].before.victorySeconds=50;primary[12].after.victorySeconds=51},
  primary=>{primary[12].after.errors=1},
 ]
 for(const mutate of mutations){const primary=rows([0]);mutate(primary);assert.equal(verify(primary).accepted,false)}
})
test('loss comparison distinguishes a completed task from a failed task, but never discounts full-battle losses',()=>{
 const primary=rows([0]);primary[12].after.losses=12
 const proof=verify(primary)
 assert.equal(proof.accepted,true)
 assert.equal(proof.comparableLosses!.holdout.pairs,7)
 assert.equal(proof.holdout.after.losses,4.125,'all losses remain visible in the report')
 const battles=full();battles[0].before.task!.skill!.fulfilled=false;battles[0].after.losses=12
 assert.equal(verify(primary,battles).accepted,false,'full battles keep their outcome-based loss gate')
})
test('the smaller number of repairable binary tasks never replaces full battles or retained skills',()=>{
 const primary=rows([0])
 assert.equal(verify(primary,[]).accepted,false);assert.equal(verify(primary,full().slice(0,1)).accepted,false)
 const slower=full();slower[0].after.victorySeconds=101;slower[0].terminal!.after.seconds=101
 assert.equal(verify(primary,slower).accepted,false)
 const prior=rows([],'skill-08').slice(0,4)
 assert.equal(verificationResult(primary,seeds,1,'skill-01',{'skill-08':prior},['skill-08'],full()).accepted,true)
 prior[1].after=metric('skill-08',1,false)
 assert.equal(verificationResult(primary,seeds,1,'skill-01',{'skill-08':prior},['skill-08'],full()).accepted,false)
})
test('legacy exercises still need four improving control pairs',()=>{
 for(const count of [3,4]){
  const primary=rows([],'flank')
  for(const [i,row] of primary.entries()){
   row.before.score=80;row.after.score=i>=12&&i<12+count?90:80
   row.before.task!.breachSeconds=20;row.after.task!.breachSeconds=i>=12&&i<12+count?10:20
  }
  assert.equal(verificationResult(primary,seeds,1,'flank',{},[],full()).accepted,count===4)
 }
})
