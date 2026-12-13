import test from 'node:test'
import assert from 'node:assert/strict'
import {CURRICULUM,ALL_LESSON_KINDS} from '../src/game/academy/curriculum'
import {lessonCandidates,startAcademyScenario,advanceAcademyScenario,verificationResult} from '../src/game/academy/training'
import {enemyDefaults} from '../src/core/enemy-ai'
import {tuningFingerprint} from '../src/game/academy/domain'
import {skillAchievement,createSkillEvidence} from '../src/game/academy/skill-evidence'
import {parseInstitutionProgram} from '../src/game/academy/programs'
import {sampleVisualFrames} from '../src/game/academy/visual-playback'
import {captureVisualFrame,createVisualTrace,finishVisualTrace,type VisualFrame} from '../src/game/academy/visual-trace'

test('53 distinct skills retain targets across catalogue, assignment, scenario and candidate',()=>{
 assert.equal(CURRICULUM.length,53);assert.equal(new Set(CURRICULUM.map(s=>s.direction)).size,14)
 assert.equal(new Set(ALL_LESSON_KINDS).size,57)
 for(const skill of CURRICULUM){
  const base=enemyDefaults('exam'),candidate=lessonCandidates(skill.id,base)[0]
  assert.equal(candidate.patch.academySkills?.[skill.id],1)
  const plan=parseInstitutionProgram(`Обучи всех комбатов: ${skill.title}`,'academy')!
  assert.deepEqual(plan.kinds,[skill.id]);assert.equal(plan.commanders.length,18)
  const cp=startAcademyScenario({...base,...candidate.patch},83,skill.id,false,base,20,'brigade')
  assert.equal(cp.kind,skill.id);assert.ok(cp.skill);assert.equal(cp.bot.tuning?.academySkills?.[skill.id],1)
 }
})
test('conditional skills and decision memory survive deterministic JSON continuation',()=>{
 const base=enemyDefaults('exam'),candidate={...base,...lessonCandidates('skill-18',base)[0].patch}
 const start=startAcademyScenario(candidate,84,'skill-18',false,base,20,'brigade')
 const whole=advanceAcademyScenario(start,400,Infinity)
 let part=advanceAcademyScenario(start,77,Infinity)
 while(!part.result)part=advanceAcademyScenario(JSON.parse(JSON.stringify(part.checkpoint)),77,Infinity)
 assert.deepEqual(part.result,whole.result);assert.equal(part.result!.task!.policyFingerprint,tuningFingerprint(candidate))
 assert.notEqual(tuningFingerprint(base),tuningFingerprint(candidate))
})
test('idle intact artillery, no retreat and gun damage cannot prove missing task events',()=>{
 const cp=startAcademyScenario(enemyDefaults('exam'),91,'skill-32',false,undefined,20,'battalion')
 const game=cp.game,e=createSkillEvidence(game,{x:4,y:10});game.time=60;e.opportunities=100;e.reserveSeconds=60;e.guardSeconds=60
 for(const kind of CURRICULUM.map(s=>s.id))assert.equal(skillAchievement(kind,e,game).fulfilled,false,kind)
 game.blueArt.hp=1;assert.equal(skillAchievement('skill-53',e,game).fulfilled,false)
})
test('a high score without fulfilled task cannot pass admission',()=>{
 const metric=(score:number)=>({score,losses:0,gunHp:9,actions:1,errors:0,won:0,defeats:0,gunLost:0,scenarios:1,task:{kind:'skill-32' as const,mode:'battalion' as const,objective:'test',seconds:60,gunMoves:0,successfulEvasions:0,incomingShells:0,breachSeconds:0,enemyLosses:0,forwardTroops:0,observedCells:0,skill:{score,opportunity:true,fulfilled:false,facts:{}}}})
 const rows=Array.from({length:20},(_,i)=>({holdout:i>=12,before:{...metric(80),task:{...metric(80).task,mode:i%2?'brigade' as const:'battalion' as const}},after:{...metric(100),task:{...metric(100).task,mode:i%2?'brigade' as const:'battalion' as const}}}))
 assert.equal(verificationResult(rows,Array.from({length:20},(_,i)=>i),0,'skill-32',{},[],[],true).accepted,false)
})
test('playback preserves corners and discrete deaths; terminal same-tick capture replaces the frame',()=>{
 const a:VisualFrame={tick:0,seconds:0,units:[['u','blue','unit',0,0,10]],paths:{u:[]}}
 const b:VisualFrame={tick:20,seconds:1,units:[['u','blue','unit',1,1,10]],paths:{u:[[1,0]]}}
 assert.deepEqual(sampleVisualFrames([a,b],.5)!.units[0].slice(3,5),[1,0])
 assert.equal(sampleVisualFrames([a,{...b,units:[]}],.5)!.units.length,1)
 assert.equal(sampleVisualFrames([a,{...b,units:[]}],1)!.units.length,0)
 const cp=startAcademyScenario(enemyDefaults('exam'),7,'rear');const t=createVisualTrace(cp.game);const len=t.frames.length
 cp.game.redArt.hp=0;cp.game.redArt.neutralizedBy='capture';cp.game.phase='ended';cp.game.winner='blue';cp.game.endReason='captured';captureVisualFrame(t,cp.game,true);finishVisualTrace(t,cp.game)
 assert.equal(t.frames.length,len);assert.equal(t.outcome?.reason,'captured');assert.equal(t.frames[0].guns!.find(g=>g.side==='red')!.cause,'capture')
})

test('command exercises actually issue and enforce their distinct constraints in both contexts',()=>{
 for(const kind of ['skill-43','skill-44','skill-45','skill-46'] as const)for(const mode of ['battalion','brigade'] as const){
  const base=enemyDefaults('exam'),candidate={...base,...lessonCandidates(kind,base)[0].patch}
  const step=advanceAcademyScenario(startAcademyScenario(candidate,178,kind,false,base,20,mode),400,Infinity)
  assert.ok(step.result);assert.equal(step.result.errors,0,`${kind}:${mode}`)
  assert.equal(step.checkpoint.command!.issued,true)
  if(kind==='skill-44'||kind==='skill-46')assert.equal(step.checkpoint.command!.violations,0,`${kind}:${mode}`)
  if(kind==='skill-45')assert.equal(step.checkpoint.command!.changed,true)
 }
})
