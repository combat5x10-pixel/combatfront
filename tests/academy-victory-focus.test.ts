import test from 'node:test'
import assert from 'node:assert/strict'
import {enemyDefaults} from '../src/core/enemy-ai'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
import {createTournament,createBenchmark} from '../src/game/academy/benchmarks'
import {startVerification,advanceVerification} from '../src/game/academy/training'
import type {TrialMetric} from '../src/game/academy/domain'

const outpost=(id:string,x:number,y:number,troops:number):Outpost=>({id,side:'red',x,y,troops,ready:true,level:2,range:2,size:2,buildDuration:0,buildTimer:0,connected:true,withdrawalLocked:false})

test('a whole-group advance does not round its strength twice and scatter residual groups',()=>{
 const game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',731)})
 game.outposts.push(outpost('assault',1,10,25.75));game.time=10;game.tick=200
 const bot=createBotCtx('exam');bot.tuning={...enemyDefaults('exam'),rearDefense:0,flankDefense:0}
 const orders=updateBot(game,bot)
 assert.equal(orders[0]?.type,'deploy');assert.equal(orders[0].payload.fromY,10)
 assert.equal(orders[0].payload.percentage,100)
 assert.equal(game.columns.at(-1)!.troops,25)
 assert.equal(game.outposts.some(p=>p.id==='assault'),false,'only unavoidable sub-unit fraction is removed by the normal engine')
})

test('depleted field groups consolidate into a stronger neighbour before continuing alone',()=>{
 const game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',731)})
 game.outposts.push(outpost('fragment',3,8,4.9),outpost('group',3,10,8));game.time=10;game.tick=200
 const bot=createBotCtx('exam');bot.tuning={...enemyDefaults('exam'),rearDefense:0,flankDefense:0};bot.lastAdvance=10
 const orders=updateBot(game,bot)
 assert.equal(orders[0]?.type,'deploy')
 assert.deepEqual([orders[0].payload.fromX,orders[0].payload.fromY,orders[0].payload.toX,orders[0].payload.toY],[3,8,3,10])
 assert.equal(orders[0].payload.percentage,100)
})

test('new Academy tournaments, benchmarks and verification plans always use maximum difficulty',()=>{
 const base=enemyDefaults('exam')
 for(const requested of ['basic','tactical','adaptive','exam'] as const){
  assert.equal(createTournament(requested).difficulty,'exam')
  const benchmark=createBenchmark('maximum','enemy:0',requested)
  assert.equal(benchmark.difficulty,'exam');assert.deepEqual(benchmark.controlPolicy,base)
  const trial=startVerification(base,{...base,flank:90},requested,'flank',100)
  assert.equal(trial.difficulty,'exam');assert.deepEqual(trial.control,base)
 }
})

function verifiedComparison(afterSeconds:number,afterWins=1){
 const base=enemyDefaults('exam'),cp=startVerification(base,{...base,flank:90},'exam','flank',100)
 const row=(i:number,score:number,seconds:number,won:number):TrialMetric=>({score,losses:3,gunHp:9,actions:12,errors:0,won,defeats:0,gunLost:0,scenarios:1,...(won?{victorySeconds:seconds}:{}),task:{kind:'flank',mode:i%2?'brigade':'battalion',objective:'Прикрыть фланг',seconds,gunMoves:0,successfulEvasions:0,incomingShells:0,breachSeconds:0,enemyLosses:score/5,forwardTroops:20,observedCells:30,survivalFraction:.9}})
 cp.rows=cp.seeds.map((_,i)=>({holdout:i>=12,before:row(i,50,40,1),after:row(i,70,afterSeconds,afterWins)}))
 cp.fullBattleRows=cp.rows.slice(0,2).map((row,i)=>({...row,terminal:{before:{seed:i,mapId:'flat-v1',side:i?'blue':'red',winner:i?'blue':'red',endReason:'captured',seconds:40},after:{seed:i,mapId:'flat-v1',side:i?'blue':'red',winner:i?'blue':'red',endReason:'captured',seconds:afterSeconds}}}))
 return advanceVerification(cp).result!
}

test('higher task score cannot approve slower comparable victories or fewer victories',()=>{
 const slow=verifiedComparison(45)
 assert.equal(slow.accepted,false);assert.deepEqual(slow.comparableVictoryTime,{pairs:20,before:40,after:45})
 assert.equal(verifiedComparison(35,0).accepted,false)
 assert.equal(verifiedComparison(35).accepted,true)
})

test('saved verification averages retain raw task facts to explain scores',()=>{
 const proof=verifiedComparison(35)
 assert.equal(proof.training.before.task?.forwardTroops,20)
 assert.ok(Math.abs(proof.holdout.after.task!.survivalFraction!-.9)<1e-12)
 assert.equal(proof.modes?.brigade.after.task?.seconds,35)
})
