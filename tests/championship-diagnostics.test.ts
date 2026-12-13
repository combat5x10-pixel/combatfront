import test from 'node:test'
import assert from 'node:assert/strict'
import {championshipCheckpointDiagnostics} from '../server/championship-diagnostics'
import {startTournamentBout,tournamentBoutResult,tournamentFixtures} from '../src/game/academy/benchmarks'

test('owner can inspect a saved small-force deadlock without replay frames or changing the match',()=>{
 const cp=startTournamentBout(tournamentFixtures(1592478308,4)[196],{},'exam'),game=cp.game
 game.blueBases.forEach((base,i)=>base.troops=i?0:6)
 game.redBases.forEach((base,i)=>base.troops=i?0:1)
 game.time=28200;game.tick=cp.ticks=564000;game.battleBudget!.used={blue:300,red:300}
 cp.visual!.frames=[];cp.bots.blue.lastAction=28199.5;cp.actions={blue:206,red:567}
 const before=JSON.stringify(cp),observed=championshipCheckpointDiagnostics(cp)!
 assert.equal(observed.scope,'account_owner_match_observer')
 assert.equal(observed.blue.positions.length,1);assert.equal(observed.blue.positions[0].troops,6)
 assert.equal(observed.red.positions.length,1);assert.equal(observed.red.positions[0].troops,1)
 assert.equal(observed.blue.controller.ordersIssued,206)
 assert.equal(observed.blue.controller.lastDecisionCheckAt,28199.5)
 assert.equal(observed.blue.artillery.hp,9)
 assert.equal(JSON.stringify(cp),before,'inspection must not run the controller, initialize memory or refill reserves')
})

test('owner field diagnostics have explicit bounded truncation and do not export path or controller blobs',()=>{
 const cp=startTournamentBout(tournamentFixtures(99)[0],{},'exam')
 cp.game.blueBases=Array.from({length:220},(_,i)=>({...cp.game.blueBases[0],id:`base-${i}`,troops:1}))
 const observed=championshipCheckpointDiagnostics(cp)!
 assert.equal(observed.blue.positions.length,200);assert.equal(observed.blue.positionsOmitted,20)
 assert.doesNotMatch(JSON.stringify(observed),/"(?:tuning|tactics|path|visual|intel)":/)
 assert.equal(championshipCheckpointDiagnostics(),null)
})

test('terminal match keeps compact supervision evidence without treating recovery as victory or learning',()=>{
 const cp=startTournamentBout(tournamentFixtures(99)[0],{},'exam')
 cp.bots.blue.endgameRecovery={signature:'private facts',positions:'private positions',lastProgressAt:89,attempts:2,acceptedOrders:1,firstDetectedAt:60,lastAttemptAt:60,lastOrderAt:60,lastMovementAt:61,reason:'search'}
 assert.equal(tournamentBoutResult(cp),undefined,'supervision cannot manufacture a terminal result')
 cp.game.phase='ended';cp.game.winner='blue';cp.game.endReason='captured';cp.game.redArt.hp=0;cp.game.time=90
 const result=tournamentBoutResult(cp)!
 assert.equal(result.supervision!.blue!.acceptedOrders,1)
 assert.equal(result.supervision!.blue!.movementAfterOrder,true)
 assert.equal(result.winner,'blue');assert.equal(result.endReason,'captured')
 assert.equal(result.liveOrders,undefined,'automatic recovery is not mislabelled as a player radio intervention')
 assert.doesNotMatch(JSON.stringify(result.supervision),/private facts|private positions|signature|learned|acceptedLesson/)
})
