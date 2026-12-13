import test from 'node:test'
import assert from 'node:assert/strict'
import {startAcademyScenario} from '../src/game/academy/training'
import {enemyDefaults} from '../src/core/enemy-ai'
import {canSideObserveCell} from '../src/core/mechanics/mechanic1/update'
import {findPath} from '../src/core/maps/pathfinding'

// These six formerly visible holdouts could never satisfy initiallyUnknown,
// independently of the candidate. Exercise construction must provide the task.
test('reconnaissance exercises provide a genuinely unknown reachable objective before either policy acts',()=>{
 const base=enemyDefaults('exam'),maps=new Set<string>()
 for(const kind of ['skill-01','skill-08','skill-18'] as const)for(let i=0;i<20;i++){
  const seed=1000+i*97,mode=i%2?'brigade':'battalion',cp=startAcademyScenario(base,seed,kind,i>=12,undefined,60,mode)
  maps.add(cp.game.match.mapId)
  const target=cp.skill!.target,own=[...cp.game.redBases,...cp.game.outposts.filter(p=>p.side==='red')].filter(p=>p.troops>=12)
  assert.equal(canSideObserveCell(cp.game,'red',target.x,target.y),false,`${kind} ${seed}: target is really unknown`)
  assert.equal(cp.skill!.initiallyUnknown,true)
  assert.ok(!own.some(p=>Math.hypot(p.x-target.x,p.y-target.y)<=2),`${kind} ${seed}: no initial arrival before reconnaissance`)
  assert.ok(own.some(p=>findPath(cp.game.match.mapId,{col:p.x,row:p.y},{col:target.x,row:target.y})),`${kind} ${seed}: objective is reachable`)
  if(cp.brigade)assert.deepEqual(cp.brigade.sectors[1].orders.red.attack!.to,{col:target.x,row:target.y})
 }
 assert.equal(maps.size,4)
})
test('recon target selection is identical for original and candidate behavior',()=>{
 const base=enemyDefaults('exam'),candidate={...base,academySkills:{'skill-01':3} as const}
 const before=startAcademyScenario(base,2552,'skill-01',true,undefined,60,'brigade')
 const after=startAcademyScenario(candidate,2552,'skill-01',true,undefined,60,'brigade')
 assert.deepEqual(before.skill!.target,after.skill!.target)
 assert.deepEqual(before.game,after.game)
})

import {createSkillEvidence,observeSkill,observeSkillTransfers,observeReconnaissance,skillAchievement,survivingScoutTroops} from '../src/game/academy/skill-evidence'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {deployTroops,updateGameState} from '../src/core/mechanics/mechanic1/update'
import {emitTroopEvent} from '../src/core/mechanics/mechanic1/troop-events'
import {CURRICULUM} from '../src/game/academy/curriculum'
import {armyStrength} from '../src/core/mechanics/mechanic1/army-strength'

test('every curriculum deployment draws from exactly 100 initial troops per side',()=>{
 for(const skill of CURRICULUM)for(const seed of [1000,3180328846,3180329234]){
  const cp=startAcademyScenario(enemyDefaults('exam'),seed,skill.id,true)
  for(const side of ['blue','red'] as const){
   assert.equal(armyStrength(cp.game,side).total,100,`${skill.id} ${seed} ${side}`)
   assert.equal(cp.game.battleBudget?.used[side],0)
   assert.ok([...cp.game.blueBases,...cp.game.redBases,...cp.game.outposts].every(p=>Number.isInteger(p.troops)&&p.troops>=0))
  }
 }
})

test('a real report is retained when the same command cycle withdraws its observer',()=>{
 const game=initGameState('red',{match:createMatchConfig('flat-v1','red',992)})
 game.redBases=[];game.blueBases=[]
 const scout={id:'scout',side:'red' as const,x:4,y:8,troops:5,ready:true,level:1,range:1,size:1,buildDuration:0,buildTimer:0,connected:true,withdrawalLocked:false}
 game.outposts=[scout]
 const e=createSkillEvidence(game,{x:4,y:9});e.scoutAt=0;e.scoutInitial=5;e.scoutCohort={scout:5}
 const stop=observeSkillTransfers(game,e)
 try{
  game.time=1;observeReconnaissance(game,e)
  assert.equal(e.scoutObservedAt,1)
  assert.ok(deployTroops(game,4,8,4,5,'red',100))
  game.outposts.push({...scout,id:'main',x:4,y:10,troops:15})
  game.time=1.05;observeReconnaissance(game,e)
  assert.equal(e.reconCompletedAt,1.05);assert.equal(e.reconScoutSurvivors,5)
  assert.equal(e.scoutObservedAt,1,'a post-order sampling gap cannot erase the actual report')
 }finally{stop()}
})

test('recon proof records real scout deployment and follows its cohort into an outpost',()=>{
 const game=initGameState('red',{match:createMatchConfig('flat-v1','red',992)}),source=game.redBases[0],target={x:source.x,y:source.y+4}
 const e=createSkillEvidence(game,target),stop=observeSkillTransfers(game,e),to={x:source.x,y:source.y+1}
 try{
  const order={type:'deploy' as const,payload:{fromX:source.x,fromY:source.y,toX:to.x,toY:to.y,percentage:10}}
  observeSkill(game,e,[order],'skill-01',0)
  assert.equal(e.scoutInitial,undefined,'an unexecuted small order is not scout evidence')
  assert.ok(deployTroops(game,source.x,source.y,to.x,to.y,'red',10,'scout-cohort',5))
  observeSkill(game,e,[order],'skill-01',0)
  assert.equal(e.scoutInitial,5);assert.equal(survivingScoutTroops(game,e),5)
  for(let i=0;i<1000&&game.columns.some(c=>c.id==='scout-cohort'&&!c.arrived);i++)updateGameState(game,.05,{baseRegeneration:false})
  assert.ok(game.outposts.some(p=>p.id==='scout-cohort:outpost'))
  assert.equal(survivingScoutTroops(game,e),5,'column conversion preserves the scout, not a death')
  // A successful passage may continue beyond the observed area. Holding the
  // exact cell at the arbitrary end of this exercise is a different skill.
  e.initiallyUnknown=true;e.observedAt=2;e.scoutObservedAt=2;e.arrivalAt=3;e.reconCompletedAt=3;e.reconScoutSurvivors=5;e.targetSeconds=8;e.targetForce=0
  assert.equal(skillAchievement('skill-01',e,game).fulfilled,true)
  e.observedAt=4
  assert.equal(skillAchievement('skill-01',e,game).fulfilled,false,'main force entering before observation is still a failure')
  e.observedAt=2
  const scout=game.outposts.find(p=>p.id==='scout-cohort:outpost')!
  emitTroopEvent(game,{type:'loss',id:scout.id,before:scout.troops,after:0});scout.troops=0
  assert.equal(survivingScoutTroops(game,e),0)
  assert.equal(skillAchievement('skill-01',e,game).fulfilled,true,'later battle losses do not erase a completed recon mission; they remain in overall safety metrics')
  delete e.reconCompletedAt;delete e.reconScoutSurvivors
  assert.equal(skillAchievement('skill-01',e,game).fulfilled,false,'a scout lost before completion cannot be credited')
 }finally{stop()}
})
test('scout survival follows proportional merge and later losses rather than a stale entity ID',()=>{
 const game=initGameState('red',{match:createMatchConfig('flat-v1','red',992)}),e=createSkillEvidence(game,{x:4,y:10}),receiver=game.redBases[1]
 e.scoutInitial=5;e.scoutCohort={'scout':5}
 const stop=observeSkillTransfers(game,e)
 try{
  emitTroopEvent(game,{type:'transfer',fromId:'scout',toId:receiver.id,troops:5,sourceBefore:5});receiver.troops+=5
  assert.equal(survivingScoutTroops(game,e),5)
  emitTroopEvent(game,{type:'loss',id:receiver.id,before:receiver.troops,after:receiver.troops/2});receiver.troops/=2
  assert.equal(survivingScoutTroops(game,e),2.5)
 }finally{stop()}
})

test('the actual small scout must see the objective before passage; unrelated visibility cannot earn credit',()=>{
 const game=initGameState('red',{match:createMatchConfig('flat-v1','red',992)})
 game.redBases=[]
 const position=(id:string,x:number,y:number,troops:number)=>({id,side:'red' as const,x,y,troops,ready:true,level:2,range:2,size:2,buildDuration:0,buildTimer:0,connected:true,withdrawalLocked:false})
 const scout=position('scout',4,2,5),guard=position('guard',4,7,20)
 game.outposts=[scout,guard]
 const e=createSkillEvidence(game,{x:4,y:10});e.initiallyUnknown=true;e.scoutAt=0;e.scoutInitial=5;e.scoutCohort={scout:5}
 game.time=1;observeSkill(game,e,[],'skill-01',.5)
 assert.equal(e.observedAt,1,'another friendly group sees the target')
 assert.equal(e.scoutObservedAt,undefined,'rear scout has no actual LOS')
 game.outposts.push(position('main',4,10,15));game.time=2;observeSkill(game,e,[],'skill-01',.5)
 assert.equal(e.reconCompletedAt,undefined)
 assert.equal(skillAchievement('skill-01',e,game).fulfilled,false)
 scout.y=8;game.time=3;observeSkill(game,e,[],'skill-01',.5)
 assert.equal(e.scoutObservedAt,3);assert.equal(e.reconCompletedAt,undefined,'scout seeing the objective only after the main body entered is too late')
 assert.equal(skillAchievement('skill-01',e,game).fulfilled,false)

 // A separate fresh mission has its own real observer, followed by the main
 // body. The same engine observation geometry establishes the causal chain.
 game.outposts=[position('scout',4,8,5)]
 const good=createSkillEvidence(game,{x:4,y:10});good.initiallyUnknown=true;good.scoutAt=0;good.scoutInitial=5;good.scoutCohort={scout:5}
 game.time=1;observeSkill(game,good,[],'skill-01',.5)
 assert.equal(good.scoutObservedAt,1);assert.equal(good.scoutObserverId,'scout');assert.equal(good.arrivalAt,undefined)
 game.outposts.push(position('main',4,10,15));game.time=2;observeSkill(game,good,[],'skill-01',.5)
 assert.equal(good.reconCompletedAt,2);assert.equal(good.reconScoutSurvivors,5)
 assert.equal(skillAchievement('skill-01',good,game).fulfilled,true)
})

test('an earlier small guard cannot hide a later real scouting party from the evaluator',()=>{
 const game=initGameState('red',{match:createMatchConfig('flat-v1','red',992)})
 game.redBases=[];game.blueBases=[]
 const p=(id:string,y:number,troops:number)=>({id,side:'red' as const,x:4,y,troops,ready:true,level:1,range:1,size:1,buildDuration:0,buildTimer:0,connected:true,withdrawalLocked:false})
 game.outposts=[p('guard',2,4),p('scout',8,5)]
 const e=createSkillEvidence(game,{x:4,y:9});e.initiallyUnknown=true
 e.scoutAt=0;e.scoutInitial=4;e.scoutCohort={guard:4}
 e.scoutParties=[{at:0,initial:4,cohort:{guard:4}},{at:.5,initial:5,cohort:{scout:5}}]
 game.time=1;observeReconnaissance(game,e)
 assert.equal(e.scoutObserverId,'scout');assert.equal(e.scoutInitial,5)
 const restored=JSON.parse(JSON.stringify(e))
 game.outposts.push(p('main',10,15));game.time=2;observeReconnaissance(game,restored)
 assert.equal(restored.reconCompletedAt,2);assert.equal(restored.reconScoutSurvivors,5)
 assert.equal(skillAchievement('skill-01',restored,game).fulfilled,true)
})
