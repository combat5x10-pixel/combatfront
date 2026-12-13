import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBrigade, applyBrigadeCommand, type BrigadeState } from '../src/game/brigade/model'
import { tickBattalion } from '../src/game/brigade/battalion-ai'
import { tickCommander, commanderActionInterval } from '../src/game/brigade/commander-ai'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { createMatchConfig } from '../src/core/match'
import { updateGameState, isGroundPositionInContact } from '../src/core/mechanics/mechanic1/update'
import { observeLogistics, tickLogistics } from '../src/game/brigade/logistics'
import { brigadeRoadOptions } from '../src/game/brigade/road-logistics'
import type { Side, PlayerAction } from '../src/core/types'
import {enemyDefaults,enemyDecisionSeconds} from '../src/core/enemy-ai'
import type { TrainingDifficulty } from '../src/core/training'
const sides:Side[]=['blue','red']
const config={count:9 as const,seed:42,difficulty:'basic' as const,officers:'ai' as const}
const testState=()=>createBrigade(config)
const assertPace=(times:number[],minimum:number)=>{for(let i=1;i<times.length;i++)assert.ok(times[i]-times[i-1]+1e-7>=minimum,`${times[i-1]} → ${times[i]} < ${minimum}`)}

test('both commanders begin offensively in their first decisions and never issue a batch',()=>{
 const s=testState(),times:{[S in Side]:number[]}={blue:[],red:[]},firstAttack:Partial<Record<Side,number>>={}
 for(let t=0;t<80;t+=.1){s.time=t;for(const side of sides){const before=s.notices.at(-1)?.id??0,action=tickCommander(s,side)
  const emitted=s.notices.filter(n=>n.id>before);assert.ok(emitted.length<=1)
  if(action){times[side].push(t);if(action.type==='order'&&action.kind==='attack')firstAttack[side]??=t}
 }}
 for(const side of sides){assert.ok(firstAttack[side]!<6);assert.ok(times[side].length>=10);assertPace(times[side],4)
  assert.equal(s.sectors.filter(sec=>sec.orders[side].attack).length,9)
 }
 assert.deepEqual(times.blue,times.red)
})

test('saved commander clocks survive reload; a long pause never causes catch-up orders',()=>{
 let s=testState()
 for(let t=0;t<9;t+=.1){s.time=t;for(const side of sides)tickCommander(s,side)}
 s=JSON.parse(JSON.stringify(s)) as BrigadeState
 for(const side of sides){const prior=s.notices.length;for(let i=0;i<20;i++)assert.equal(tickCommander(s,side),null);assert.equal(s.notices.length,prior)}
 s.time+=60
 for(const side of sides){assert.ok(tickCommander(s,side));for(let i=0;i<20;i++)assert.equal(tickCommander(s,side),null)}
})

test('old saved brigade states create independent human-paced commander clocks',()=>{
 const s=testState();s.time=600;s.nextCommander=0
 for(const side of sides)assert.equal(tickCommander(s,side),null)
 s.time=603.99;for(const side of sides)assert.equal(tickCommander(s,side),null)
 s.time=604;for(const side of sides)assert.ok(tickCommander(s,side))
})

for(const side of sides)test(`${side} battalion builds defense at human pace without inventing commander orders`,()=>{
 const s=testState(),g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)})
 s.sectors[0].game=g;(side==='blue'?g.redBases:g.blueBases).forEach(b=>b.troops=0)
 const events:Array<{time:number;action:PlayerAction}>=[]
 for(let t=0;t<60;t+=.1){const actions=tickBattalion(s,0,side);assert.ok(actions.length<=1);events.push(...actions.map(action=>({time:g.time,action})));updateGameState(g,.1,{baseRegeneration:false})}
 assert.ok(events.length>=4);assert.ok(events[0].time<5);assertPace(events.map(e=>e.time),side==='red'?enemyDecisionSeconds(enemyDefaults('basic')):.8)
 const deployments=events.filter(e=>e.action.type==='deploy')
 assert.ok(deployments.every(e=>e.action.type==='deploy'&&(side==='blue'?e.action.payload.toY>=10:e.action.payload.toY<=9)))
 assert.equal(s.sectors[0].orders[side].defend,undefined)
})

for(const difficulty of ['basic','exam'] as TrainingDifficulty[])test(`${difficulty}: accepted orders from both commanders and every battalion share their actor's human clock`,()=>{
 const s=createBrigade({...config,count:3,difficulty}),events=new Map<string,number[]>(),kinds=new Set<string>()
 const emit=(actor:string,kind:string,time:number)=>{events.set(actor,[...(events.get(actor)??[]),time]);kinds.add(kind)}
 // A real assembly/transfer adds logistics to the same battalion's command queue.
 const own=s.sectors[0].game.blueBases[0]
 assert.equal(applyBrigadeCommand(s,{side:'blue',sector:-1},{type:'order',sector:0,kind:'reserve',from:{col:own.x,row:own.y-2},to:{col:own.x,row:own.y-2},amount:12,percent:100}),null)
 for(let step=0;step<1200;step++){
  s.time+=.1;observeLogistics(s)
  for(const side of sides){const command=tickCommander(s,side);if(command)emit(`commander:${side}`,command.type,s.time)}
  for(let i=0;i<s.sectors.length;i++){
   const sec=s.sectors[i]
   for(const side of sides){const actions=tickBattalion(s,i,side);assert.ok(actions.length<=1);for(const action of actions)emit(`battalion:${side}:${i}`,action.type,sec.game.time)}
   updateGameState(sec.game,.1,{baseRegeneration:false})
  }
  tickLogistics(s,.1,brigadeRoadOptions(s))
  if(step===250){const sec=s.sectors[0],order=sec.orders.blue.reserve
   const assembled=sec.game.outposts.find(p=>p.side==='blue'&&p.ready&&!isGroundPositionInContact(sec.game,p)&&order&&Math.hypot(p.x-order.to.col,p.y-order.to.row)<=(order.radius??1.4)&&p.troops>=1)
   if(assembled)assert.equal(applyBrigadeCommand(s,{side:'blue',sector:-1},{type:'withdraw',sector:0,to:0,sourceId:assembled.id,percent:100}),null)
  }
 }
 for(const [actor,times] of events)assertPace(times,actor.startsWith('commander')?commanderActionInterval(difficulty):actor.includes(':red:')?enemyDecisionSeconds(enemyDefaults(difficulty)):.8)
 for(const side of sides){assert.ok(events.has(`commander:${side}`));for(let i=0;i<3;i++)assert.ok((events.get(`battalion:${side}:${i}`)?.length??0)>4)}
 assert.ok(kinds.has('reinforce'));assert.ok(kinds.has('deploy'));assert.ok(kinds.has('artillery'))
})
