import test from 'node:test'
import assert from 'node:assert/strict'
import {championshipActivity,championshipBattleObservation} from '../src/game/academy/championship'
import {createTournament,startTournamentBout,tournamentFixtures} from '../src/game/academy/benchmarks'
import {createVisualTrace,captureVisualFrame} from '../src/game/academy/visual-trace'

function active(){
 const run=createTournament('exam',1592478308,4);run.status='running';run.completed=3
 run.checkpoint=startTournamentBout(tournamentFixtures(run.seedOffset,4)[3],{},'exam')
 return run
}
test('exhausted new-scenario quota does not mislabel an existing match as paused until tomorrow',()=>{
 const run=active(),now=100000000,budget={day:Math.floor(now/86400000),used:320}
 const activity=championshipActivity(run,now,budget)
 assert.equal(activity.phase,'continuing');assert.equal(activity.nextAt,now);assert.equal(activity.ongoing,true)
 delete run.checkpoint
 assert.equal(championshipActivity(run,now,budget).phase,'waiting')
 assert.equal(championshipActivity(run,now,budget).nextAt,now)
 run.nextMatchAt=now+3600000
 assert.equal(championshipActivity(run,now,budget).phase,'scheduled')
 assert.equal(championshipActivity(run,now,budget).nextAt,run.nextMatchAt)
})
test('institution observation reports public strength, reserves and evidence without leaking locations or mutating match',()=>{
 const run=active(),cp=run.checkpoint!,g=cp.game
 g.blueBases.forEach((base,i)=>base.troops=i?0:52);g.redBases.forEach((base,i)=>base.troops=i?0:83)
 g.battleBudget!.used={blue:300,red:300};g.time=9600;cp.actions={blue:19,red:23};cp.bots.red.lastAction=9599.5
 const before=JSON.stringify(run),situation=championshipBattleObservation(run)!
 assert.equal(situation.blue.troops,52);assert.equal(situation.red.troops,83);assert.equal(situation.leader,'red')
 assert.equal(situation.difference,31);assert.equal(situation.advantagePercent,60);assert.equal(situation.ratio,1.6)
 assert.equal(situation.red.reinforcementsRemaining,0);assert.equal(situation.red.ordersIssued,23)
 assert.equal(situation.red.lastDecisionCheckAt,9599.5)
 assert.doesNotMatch(JSON.stringify(situation),/"(?:x|y|units|paths)":/)
 assert.equal(JSON.stringify(run),before)
})
test('stagnation describes only the retained recording window and distinguishes movements',()=>{
 const run=active(),cp=run.checkpoint!,g=cp.game
 cp.visual=createVisualTrace(g);g.tick=200;g.time=10;captureVisualFrame(cp.visual,g,true)
 assert.equal(championshipBattleObservation(run)!.recordedWindow!.unchangedSeconds,10)
 g.blueArt.x++;g.time=20;g.tick=400;captureVisualFrame(cp.visual,g,true)
 assert.equal(championshipBattleObservation(run)!.recordedWindow!.unchangedSeconds,0)
 cp.visual.frames=[];assert.equal(championshipBattleObservation(run)!.recordedWindow,null)
 g.phase='ended';assert.equal(championshipBattleObservation(run),null)
})

test('Academy distinguishes a recovery attempt, an accepted order and actual later movement after archive flush',()=>{
 const run=active(),cp=run.checkpoint!
 cp.game.time=120;cp.visual!.frames=[];cp.visual!.orders=[]
 cp.bots.blue.endgameRecovery={signature:'private observation',positions:'private own positions',lastProgressAt:80,firstDetectedAt:110,attempts:2,acceptedOrders:0,lastAttemptAt:115,reason:'no_legal_route'}
 let summary=championshipBattleObservation(run)!.blue.supervision!
 assert.equal(summary.idleSeconds,40);assert.equal(summary.attempts,2);assert.equal(summary.acceptedOrders,0)
 assert.equal(summary.lastOrderAt,null);assert.equal(summary.movementAfterOrder,false)
 cp.bots.blue.endgameRecovery.acceptedOrders=1;cp.bots.blue.endgameRecovery.lastOrderAt=120;cp.bots.blue.endgameRecovery.reason='regroup'
 summary=championshipBattleObservation(run)!.blue.supervision!
 assert.equal(summary.acceptedOrders,1);assert.equal(summary.movementAfterOrder,false,'an accepted command is not evidence that troops have moved')
 cp.game.time=121;cp.bots.blue.endgameRecovery.lastMovementAt=121;cp.bots.blue.endgameRecovery.lastProgressAt=121
 const saved=JSON.parse(JSON.stringify(run)),before=JSON.stringify(saved)
 summary=championshipBattleObservation(saved)!.blue.supervision!
 assert.equal(summary.movementAfterOrder,true);assert.equal(summary.idleSeconds,0)
 assert.equal(JSON.stringify(saved),before,'reporting cannot change the saved supervision receipt')
 assert.doesNotMatch(JSON.stringify(championshipBattleObservation(saved)),/private observation|private own positions|"(?:x|y|signature|positions)":/)
})
