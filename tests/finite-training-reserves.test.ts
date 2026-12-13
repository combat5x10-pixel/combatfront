import test from 'node:test'
import assert from 'node:assert/strict'
import {createMatchConfig,createLegacyMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState,deployTroops} from '../src/core/mechanics/mechanic1/update'
import {advanceBaseSupply} from '../src/core/mechanics/mechanic1/base-supply'
import {enableTrainingLimits,reinforcementRemaining,validBattleBudget} from '../src/core/mechanics/mechanic1/battle-limits'
import {createGameSnapshot,hydrateGameSnapshot,isValidGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import {startTournamentBout,advanceTournamentBout,checkpointIntegrity,tournamentFixtures,createTournament,continueUnlearnedTournament} from '../src/game/academy/benchmarks'
import {PREVIOUS_UNLIMITED_RULES,tournamentRulesCompatible} from '../src/game/academy/tournament-compatibility'
import {enemyDefaults} from '../src/core/enemy-ai'
import {startAcademyScenario} from '../src/game/academy/training'
const game=()=>initGameState('blue',{match:{...createMatchConfig('flat-v1','blue',123),battleLimits:1}})

test('each side gets exactly 300 additional troops across all four bases, with no time limit',()=>{
 const g=game();assert.equal(g.blueBases.reduce((n,b)=>n+b.troops,0),100)
 let blue=0,red=0
 for(let i=0;i<36000;i++){
  g.time+=.1
  // Remove troops to leave supply room; combat/withdrawal never refunds supply.
  for(const b of [...g.blueBases,...g.redBases])b.troops=0
  blue+=advanceBaseSupply(g,'blue',.1);red+=advanceBaseSupply(g,'red',.1)
 }
 assert.equal(blue,300);assert.equal(red,300)
 assert.deepEqual(g.battleBudget!.used,{blue:300,red:300})
 // Exhaustion is now a draw; a surviving soldier still keeps this battle untimed.
 g.blueBases[0].troops=1
 updateGameState(g,.05);assert.equal(g.phase,'playing');assert.equal(g.winner,null);assert.equal(g.endReason,null)
 assert.ok(g.time>1800)
})

test('the last available soldier is shared across bases and survives save/resume',()=>{
 const g=game();g.battleBudget!.used={blue:299,red:280};g.time=10
 g.baseSupply={revision:1,sides:{blue:{at:9.95,credit:Object.fromEntries(g.blueBases.map(b=>[b.id,1]))}}}
 assert.equal(advanceBaseSupply(g,'blue',.05),1);assert.equal(reinforcementRemaining(g,'blue'),0)
 assert.equal(reinforcementRemaining(g,'red'),20)
 const snapshot=createGameSnapshot(g),restored=game()
 assert.equal(isValidGameSnapshot(snapshot),true);assert.equal(hydrateGameSnapshot(restored,JSON.parse(JSON.stringify(snapshot)),'blue'),true)
 assert.equal(reinforcementRemaining(restored,'blue'),0)
 for(const b of restored.blueBases)b.troops=0
 restored.time+=10;assert.equal(advanceBaseSupply(restored,'blue',.1),0)
 const forged=structuredClone(snapshot);forged.battleBudget!.used.blue=301
 assert.equal(isValidGameSnapshot(forged),false);assert.equal(validBattleBudget(forged.battleBudget),false)
})

test('full bases and moving existing soldiers do not consume or replenish the budget',()=>{
 const g=game();for(const b of g.blueBases)b.troops=50
 for(let i=0;i<100;i++){g.time+=.1;advanceBaseSupply(g,'blue',.1)}
 assert.equal(reinforcementRemaining(g,'blue'),300)
 const b=g.blueBases[0];assert.ok(deployTroops(g,b.x,b.y,b.x,b.y-1,'blue',50))
 assert.equal(reinforcementRemaining(g,'blue'),300)
 g.battleBudget!.used.blue=300;enableTrainingLimits(g)
 assert.equal(reinforcementRemaining(g,'blue'),0)
})

test('old unlimited checkpoint accounts for reinforcements already received without changing survivors',()=>{
 const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',1)})
 g.time=1860;g.tick=37200;g.stats.casualties={blue:500,red:210}
 const old=structuredClone(g);enableTrainingLimits(g)
 assert.equal(reinforcementRemaining(g,'blue'),0);assert.equal(reinforcementRemaining(g,'red'),90)
 assert.deepEqual(g.blueBases,old.blueBases);assert.deepEqual(g.stats,old.stats);assert.equal(g.time,1860)
 assert.deepEqual(g.battleBudget!.legacy,{atSeconds:1860,estimatedUsed:{blue:500,red:210}})
 const saved=structuredClone(g.battleBudget);enableTrainingLimits(g);assert.deepEqual(g.battleBudget,saved)
})

test('legacy regeneration also respects the cap; non-training games remain unchanged',()=>{
 const g=initGameState('blue',{match:createLegacyMatchConfig('flat-v1','blue',1)})
 enableTrainingLimits(g);g.battleBudget!.used.blue=299;g.time=100
 updateGameState(g,.05);assert.equal(g.battleBudget!.used.blue,300)
 const total=g.blueBases.reduce((n,b)=>n+b.troops,0);g.time+=100;updateGameState(g,.05)
 assert.equal(g.blueBases.reduce((n,b)=>n+b.troops,0),total)
 const online=initGameState('blue',{match:createMatchConfig('flat-v1','blue',1)})
 assert.equal(reinforcementRemaining(online,'blue'),Infinity);updateGameState(online,.05);assert.equal(online.battleBudget,undefined)
})

test('championship and objective Academy lessons opt in, and persisted steps are deterministic',()=>{
 const cp=startTournamentBout(tournamentFixtures(99,4)[3],{},'exam')
 assert.equal(cp.game.match.battleLimits,1);assert.deepEqual(cp.game.battleBudget!.used,{blue:0,red:0})
 const once=advanceTournamentBout(cp,80),half=advanceTournamentBout(cp,40)
 assert.deepEqual(advanceTournamentBout(JSON.parse(JSON.stringify(half.checkpoint)),40),once)
 for(const kind of ['rear','skill-51'] as const){const lesson=startAcademyScenario(enemyDefaults('exam'),99,kind);assert.equal(lesson.game.match.battleLimits,1);assert.equal(reinforcementRemaining(lesson.game,'red'),300)}
 const old=structuredClone(cp);delete old.game.match.battleLimits;delete old.game.battleBudget
 old.rulesVersion=PREVIOUS_UNLIMITED_RULES;old.game.time=1860;old.game.tick=old.ticks=37200;old.game.stats.casualties={blue:600,red:600};old.integrity=checkpointIntegrity(old)
 const resumed=advanceTournamentBout(old,1)
 assert.equal(resumed.checkpoint.game.phase,'playing');assert.equal(resumed.checkpoint.game.endReason,null)
 assert.deepEqual(resumed.checkpoint.game.battleBudget!.used,{blue:300,red:300})
 assert.equal(old.game.battleBudget,undefined)
})
