import test from 'node:test'
import assert from 'node:assert/strict'
import {COMMANDERS} from '../src/game/academy/domain'
import {enemyDefaults} from '../src/core/enemy-ai'
import {tournamentFixtures,startTournamentBout,advanceTournamentBout,checkpointIntegrity} from '../src/game/academy/benchmarks'
import {readCommanderBattles,commanderBattleStatus} from '../server/commander-battle.mjs'
import {directBattleOrders} from '../server/battle-radio.mjs'
import presets from '../src/core/enemy-presets.json'

test('Marshal is the same participant on either side, addressed without a name in his staff chat',async()=>{
 for(const side of ['blue','red'] as const){
  const enemy=side==='blue'?'red':'blue'
  const state={tournaments:[{id:'season',status:'running',results:[],completed:21,checkpoint:{fixture:{index:21,[side]:'brigadier-ai',[enemy]:'enemy:7'},game:{phase:'playing',time:121800,tick:2436000,blueBases:[{troops:side==='blue'?45:0}],redBases:[{troops:side==='red'?45:0}],outposts:[],columns:[],battleBudget:{used:{blue:300,red:300}}}}}]}
  const db={prepare(){return {bind(){return this},async first(){return {payload:JSON.stringify(state),version:1}}}}}
  const live=await readCommanderBattles(db,'owner','enemy',null,presets.officers,1)
  assert.equal(live.primarySpeaker.id,'brigadier-ai')
  const marshal=live.battles.find(b=>b.id==='brigadier-ai')
  assert.equal(marshal.side,side);assert.equal(marshal.ownTroops,45);assert.equal(marshal.opponentTroops,0)
  assert.equal(commanderBattleStatus('Ты сейчас сражаешься?',live)[0].officer,'Маршал')
  assert.deepEqual(directBattleOrders('Атакуй сейчас',live),[{officer:-1,kind:'attack'}])
  assert.deepEqual(directBattleOrders('Тайфун, атакуй',live),[{officer:7,kind:'attack'}])
 }
})

test('brigadier continues beyond his staff waypoint to a real terminal gun event, also from a long saved battle',()=>{
 const profiles=Object.fromEntries(COMMANDERS.map(c=>[c.id,enemyDefaults('exam')]))
 const fixture=tournamentFixtures(1592478308,4)[21]
 let cp=startTournamentBout(fixture,profiles,'exam')
 const game=cp.game
 for(const base of [...game.blueBases,...game.redBases])base.troops=0
 game.outposts=[{id:'remaining-force',side:'blue',x:1,y:3,troops:45,level:4,range:4,size:4,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false}]
 game.battleBudget!.used={blue:300,red:300}
 game.time=game.gameTime=121800;game.tick=cp.ticks=2436000
 cp.brigadier={blue:{plan:{posture:'attack',axis:1,depth:16},nextDecision:121801}}
 cp.integrity=checkpointIntegrity(cp)
 let result
 for(let i=0;i<20&&!result;i++){const next=advanceTournamentBout(cp,1200);cp=JSON.parse(JSON.stringify(next.checkpoint));result=next.result}
 assert.ok(result,'must capture or destroy the enemy gun instead of waiting forever at depth 16')
 assert.equal(result.winner,'blue');assert.ok(['captured','destroyed'].includes(result.endReason!))
 assert.equal(cp.game.redArt.hp,0)
 assert.deepEqual(cp.game.battleBudget!.used,{blue:300,red:300})
})
