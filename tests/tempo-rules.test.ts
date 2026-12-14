import test from 'node:test'
import assert from 'node:assert/strict'
import {createBotCtx,createDefenseBotCtx,updateBot,type BotCtx} from '../src/core/mechanics/mechanic1/bot'
import {FINALE_RULES} from '../src/core/mechanics/mechanic1/finale'
import {TEMPO_RULES,TEMPO_LIMITS,TEMPO_REACTION_SECONDS,TEMPO_WINDOW_SECONDS,admitOrder,beginTempoDecision,finishTempoDecision,orderValue,restoreTempoMemory,tempoHold,tempoUsed,noteTempoEvent,type TempoMemory} from '../src/core/mechanics/mechanic1/tempo'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import type {GameState,Outpost} from '../src/core/mechanics/mechanic1/game-types'
import type {PlayerAction,Side} from '../src/core/types'
import {startTournamentBout,tournamentFixtures} from '../src/game/academy/benchmarks'
import {startAcademyScenario} from '../src/game/academy/training'
import {enemyDefaults} from '../src/core/enemy-ai'

const memory=(orders:number[]=[]):TempoMemory=>({orders})
const battle=(seed=4242,map:'flat-v1'|'valley-v1'='flat-v1')=>initGameState('blue',{match:{...createMatchConfig(map,'blue',seed),battleLimits:1}})
const post=(side:Side,id:string,x:number,y:number,troops:number):Outpost=>({id,side,x,y,troops,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})

/** AI against AI; returns every order with its time, per side. */
function play(g:GameState,bots:Record<Side,BotCtx>,seconds:number){
  const orders:Array<{at:number;side:Side;action:PlayerAction}>=[]
  for(let i=0;i<Math.round(seconds/.05)&&g.phase==='playing';i++){
    updateGameState(g,.05)
    for(const side of ['blue','red'] as const)for(const action of updateBot(g,bots[side],{side}))orders.push({at:g.time,side,action})
  }
  return orders
}
const peak=(times:number[])=>{let best=0;for(let i=0,s=0;i<times.length;i++){while(times[i]-times[s]>=TEMPO_WINDOW_SECONDS-1e-9)s++;best=Math.max(best,i-s+1)}return best}

test('limits per difficulty and the sliding 10 s window',()=>{
  assert.deepEqual(TEMPO_LIMITS,{exam:8,adaptive:6,tactical:5,basic:4})
  const m=memory([0,1,2,9.5])
  assert.equal(tempoUsed(m,9.9),4)
  // An order exactly 10 s old has left the window; older ones are pruned.
  assert.equal(tempoUsed(m,10),3)
  assert.equal(tempoUsed(m,11.2),2)
  assert.deepEqual(m.orders,[2,9.5])
  assert.equal(tempoUsed(m,19.5),0)
})

test('accepted orders and refused decisions are both counted',()=>{
  const m=memory(),state=battle()
  // A decision whose every order the engine refused counts as one order.
  const refused=beginTempoDecision(m,8,1);refused.rejected=3
  assert.equal(finishTempoDecision(m,refused,0,1),1)
  // Probing refusals before an accepted order do not add to it.
  const mixed=beginTempoDecision(m,8,2);mixed.rejected=2;mixed.accepted=1
  assert.equal(finishTempoDecision(m,mixed,1,2),1)
  // A decision that gave nothing and asked nothing costs nothing.
  assert.equal(finishTempoDecision(m,beginTempoDecision(m,8,3),0,3),0)
  // Several accepted orders in one decision count individually.
  const rescue=beginTempoDecision(m,8,4);rescue.accepted=2
  assert.equal(finishTempoDecision(m,rescue,2,4),2)
  assert.deepEqual(m.orders,[1,2,4,4])
  // The hard limit refuses every order, including rescue.
  const full=beginTempoDecision(memory([1,2,3,4,5,6,7,8]),8,9);full.stage='rescue'
  assert.equal(admitOrder(state,full,{type:'deploy',side:'red',to:{x:5,y:1},count:40}),false)
  assert.equal(full.declined,1)
})

test('value ranking: tiny merges wait when the budget is scarce, safety orders do not',()=>{
  const state=battle(),tinyMerge={type:'deploy' as const,side:'red' as const,to:{x:4,y:2},count:4,merge:true}
  const decision=(used:number,stage:Parameters<typeof orderValue>[2])=>({...beginTempoDecision(memory(Array.from({length:used},(_,i)=>i*.1)),8,1),stage})
  assert.equal(admitOrder(state,decision(0,'routine'),tinyMerge),true,'plentiful budget: every legal order passes')
  assert.equal(admitOrder(state,decision(4,'routine'),tinyMerge),false,'half spent: a tiny merge is not worth an order')
  assert.equal(admitOrder(state,decision(4,'routine'),{...tinyMerge,count:30}),true,'a substantial reinforcement still is')
  assert.equal(admitOrder(state,decision(6,'routine'),{...tinyMerge,merge:false,count:30}),false,'last two orders are kept for higher value')
  for(const stage of ['rescue','finale','threat','fire'] as const)assert.equal(admitOrder(state,decision(7,stage),{type:'artillery',side:'red',to:{x:3,y:15}}),true,stage)
  assert.equal(admitOrder(state,decision(7,'rescue'),tinyMerge),true,'rescue is never ranked below the budget')
  // Doctrine hook re-ranks an order before the budget decides.
  const hooked={...decision(6,'routine'),hook:()=>1}
  assert.equal(admitOrder(state,hooked,tinyMerge),true)
  assert.equal(orderValue(state,tinyMerge,'routine',()=>Number.NaN),0)
})

test('reaction delay: a due decision waits 0.25 s after a new event, at most 0.5 s',()=>{
  const m=memory()
  noteTempoEvent(m,10)
  assert.equal(tempoHold(m,10),true)
  assert.equal(tempoHold(m,10.2),true)
  assert.equal(tempoHold(m,10+TEMPO_REACTION_SECONDS),false)
  // A stream of new contacts cannot postpone the decision indefinitely.
  noteTempoEvent(m,20);assert.equal(tempoHold(m,20),true)
  noteTempoEvent(m,20.2);assert.equal(tempoHold(m,20.2),true)
  noteTempoEvent(m,20.4);assert.equal(tempoHold(m,20.4),true)
  noteTempoEvent(m,20.5);assert.equal(tempoHold(m,20.5),false)
})

test('controller versions: new training battles opt in; saved, academy and tournament controllers do not',()=>{
  const fresh=createDefenseBotCtx('exam')
  assert.deepEqual([fresh.defenseRules,fresh.finaleRules,fresh.tempoRules],[2,FINALE_RULES,TEMPO_RULES])
  // A saved battle restored without the marker keeps the historical tempo.
  assert.equal(createDefenseBotCtx('exam',{defenseRules:2,finaleRules:1}).tempoRules,undefined)
  assert.equal(createBotCtx('exam',{defenseRules:2}).tempoRules,undefined)
  assert.equal(createBotCtx('exam').tempoRules,undefined)
  // Restore keeps the window across save/load.
  const saved=JSON.parse(JSON.stringify({...fresh,tempo:{orders:[3,1,2,'x',-1],eventAt:2}}))
  const restored=createBotCtx('exam',saved)
  assert.equal(restored.tempoRules,TEMPO_RULES);assert.deepEqual(restored.tempo,{orders:[1,2,3],eventAt:2})
  assert.deepEqual(restoreTempoMemory(null),{orders:[]})
})

for(const difficulty of ['exam','adaptive'] as const)test(`${difficulty}: no 10 s window exceeds the budget in a real battle; unlimited controller does`,()=>{
  const limited=battle(),bots={blue:createBotCtx(difficulty,{defenseRules:2,finaleRules:1,tempoRules:1}),red:createBotCtx(difficulty,{defenseRules:2,finaleRules:1,tempoRules:1})}
  const orders=play(limited,bots,150)
  for(const side of ['blue','red'] as const){
    const own=orders.filter(o=>o.side===side)
    assert.ok(own.length>=10,`${side} still commands: ${own.length}`)
    assert.ok(peak(own.map(o=>o.at))<=TEMPO_LIMITS[difficulty],`${side} peak ${peak(own.map(o=>o.at))}`)
    // Counted orders (accepted plus refused decisions) never exceed it either.
    assert.ok(bots[side].tempo!.orders.length<=TEMPO_LIMITS[difficulty])
  }
  if(difficulty==='exam'){
    const unlimited=battle(),free=play(unlimited,{blue:createBotCtx('exam',{defenseRules:2,finaleRules:1}),red:createBotCtx('exam',{defenseRules:2,finaleRules:1})},150)
    assert.ok(peak(free.filter(o=>o.side==='blue').map(o=>o.at))>TEMPO_LIMITS.exam)
  }
})

test('deterministic: the same seed gives the same orders, also after save and restore',()=>{
  const run=(restoreAt?:number)=>{
    const g=battle(77,'valley-v1')
    let bots={blue:createBotCtx('exam',{defenseRules:2,finaleRules:1,tempoRules:1}),red:createBotCtx('exam',{defenseRules:2,finaleRules:1,tempoRules:1})}
    const out:string[]=[]
    for(let i=0;i<1600&&g.phase==='playing';i++){
      if(i===restoreAt)bots={blue:createBotCtx('exam',JSON.parse(JSON.stringify(bots.blue))),red:createBotCtx('exam',JSON.parse(JSON.stringify(bots.red)))}
      updateGameState(g,.05)
      for(const side of ['blue','red'] as const)for(const a of updateBot(g,bots[side],{side}))out.push(`${g.tick}:${side}:${JSON.stringify(a)}`)
    }
    return out
  }
  const a=run(),b=run()
  assert.ok(a.length>20);assert.deepEqual(a,b)
  assert.deepEqual(run(700),a)
})

test('a new contact is answered no earlier than 0.25 s after the decision that saw it',()=>{
  const g=battle(4242),bot=createBotCtx('exam',{defenseRules:2,finaleRules:1,tempoRules:1})
  // Let the opening settle, then a raid appears next to the AI rear.
  for(let i=0;i<200;i++){updateGameState(g,.05);updateBot(g,bot,{side:'red'})}
  g.outposts.push(post('blue','raid',4,3,30))
  let seenAt:number|undefined,firstOrder:number|undefined
  for(let i=0;i<200&&firstOrder===undefined;i++){
    updateGameState(g,.05)
    const before=bot.tempo!.eventAt
    const actions=updateBot(g,bot,{side:'red'})
    if(seenAt===undefined&&bot.tempo!.eventAt!==before)seenAt=g.time
    if(seenAt!==undefined&&actions.length)firstOrder=g.time
  }
  assert.ok(seenAt!==undefined&&firstOrder!==undefined,`seen ${seenAt} order ${firstOrder}`)
  assert.ok(firstOrder!-seenAt!>=TEMPO_REACTION_SECONDS-1e-9,`reaction ${firstOrder!-seenAt!}`)
})

test('academy and tournaments: tempoRules is opt-in and recorded with both controllers',()=>{
  const fixture=tournamentFixtures(99)[0]
  const historical=startTournamentBout(fixture,{},'exam')
  assert.equal(historical.bots.blue.tempoRules,undefined);assert.equal(historical.bots.red.tempoRules,undefined)
  assert.equal(historical.bots.blue.defenseRules,2)
  const paced=startTournamentBout(fixture,{},'exam',2,{tempoRules:1})
  assert.deepEqual([paced.bots.blue.tempoRules,paced.bots.red.tempoRules,paced.bots.blue.defenseRules],[1,1,2])
  // Same fixture, same starting state: only the controller version differs.
  assert.deepEqual(paced.game,historical.game)
  const scenario=startAcademyScenario(enemyDefaults('exam'),91,'skill-32',false,undefined,20,'battalion')
  assert.equal(scenario.tempoRules,undefined);assert.equal(scenario.bot.tempoRules,undefined)
  const pacedScenario=startAcademyScenario(enemyDefaults('exam'),91,'skill-32',false,undefined,20,'battalion',{tempoRules:1})
  assert.deepEqual([pacedScenario.tempoRules,pacedScenario.bot.tempoRules,pacedScenario.opponent.tempoRules,pacedScenario.defenseRules],[1,1,1,2])
})
