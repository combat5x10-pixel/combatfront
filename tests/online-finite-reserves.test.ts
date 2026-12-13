import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createFirebaseMatchConfig} from '../src/firebase/terrainConfig'
import {checkpointFirebasePayload} from '../src/firebase/checkpointPayload'
import {parseGameCheckpoint,type GameCheckpoint} from '../src/firebase/syncValidation'
import {hydrateOnlineBattleSnapshot} from '../src/game/onlineBattleLimits'
import {enableTrainingLimits,reinforcementRemaining} from '../src/core/mechanics/mechanic1/battle-limits'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import {updateGameState,deployTroops} from '../src/core/mechanics/mechanic1/update'
import type {GameState,Side} from '../src/core/mechanics/mechanic1/game-types'
import {treeValid} from './firebase-rules-harness'
const checkpoint=(g:GameState):GameCheckpoint=>({tick:g.tick,lastMoveKey:null,lastSideSeq:{blue:0,red:0},state:createGameSnapshot(g),updatedAt:Date.now()})
const live=(g:GameState,s:Side)=>[...(s==='blue'?g.blueBases:g.redBases),...g.outposts.filter(p=>p.side===s),...g.columns.filter(p=>p.side===s&&!p.arrived)].reduce((n,p)=>n+p.troops,0)
const advance=(g:GameState,n:number)=>{for(let i=0;i<n;i++)updateGameState(g,.05)}
for(const hostSide of ['blue','red'] as const)test(`P2P ${hostSide} host: 300 each, original Firebase schema, guest and host reconnection`,()=>{
 const match=createFirebaseMatchConfig('flat-v1',hostSide,true,123),host=initGameState(hostSide,{match}),guestSide=hostSide==='blue'?'red':'blue'
 enableTrainingLimits(host)
 assert.equal(live(host,'blue'),100);assert.equal(live(host,'red'),100)
 for(let i=0;i<4000;i++){
  // Keep one survivor: the no-time-limit/reconnection case is not an exhaustion draw.
  for(const b of [...host.blueBases,...host.redBases]){const lost=Math.max(0,b.troops-(b===host.blueBases[0]?1:0));host.stats.casualties[b.side]+=lost;b.troops-=lost}
  updateGameState(host,.5)
 }
 assert.deepEqual(host.battleBudget!.used,{blue:300,red:300});assert.equal(host.phase,'playing');assert.equal(host.winner,null)
 assert.equal(live(host,'blue'),1);assert.equal(live(host,'red'),0);assert.ok(host.time>1800)
 const full=checkpoint(host),wire=checkpointFirebasePayload(full,false)
 const rules=JSON.parse(readFileSync('database.rules.json','utf8')).rules.rooms.$roomId.sync
 assert.equal(treeValid(rules,wire,null,{rooms:{ABCD:{config:match}}}),true,'actual deployed schema accepts finite match checkpoint')
 assert.ok(parseGameCheckpoint(wire));assert.equal((wire.state as GameState).battleBudget,undefined);assert.equal((full.state as GameState).battleBudget!.used.blue,300)
 for(const side of [hostSide,guestSide]){
  const restored=initGameState(side,{match});assert.equal(hydrateOnlineBattleSnapshot(restored,JSON.parse(JSON.stringify(wire.state)),side),true)
  assert.deepEqual(restored.battleBudget!.used,{blue:300,red:300});assert.equal(reinforcementRemaining(restored,'blue'),0)
  const before=live(restored,'blue');advance(restored,400);assert.equal(live(restored,'blue'),before);assert.equal(restored.mySide,side)
 }
})
test('fractional evacuation loss is counted so moving troops and reconnecting never refunds supply',()=>{
 const match=createFirebaseMatchConfig('flat-v1','blue',true,5),g=initGameState('blue',{match});enableTrainingLimits(g)
 const base=g.blueBases[0]
 assert.ok(deployTroops(g,base.x,base.y,base.x-1,base.y,'blue',100));advance(g,100)
 const post=g.outposts[0];assert.ok(post)
 // Fractional damage is a real engine state; keep total accounting conserved.
 post.troops-=.25;g.stats.casualties.blue+=.25
 const used=g.battleBudget!.used.blue,casualties=g.stats.casualties.blue
 assert.ok(deployTroops(g,post.x,post.y,post.x-1,post.y,'blue',100))
 assert.ok(g.stats.casualties.blue>casualties,'discarded fractional remnant remains in cumulative losses')
 assert.ok(Math.abs(live(g,'blue')+g.stats.casualties.blue-100-used)<1e-6)
 const received=initGameState('red',{match});assert.ok(hydrateOnlineBattleSnapshot(received,checkpointFirebasePayload(checkpoint(g),false).state,'red'))
 assert.equal(received.battleBudget!.used.blue,used)
})
test('old unlimited match resumes with consumed reserves and fresh guest preserves observed use',()=>{
 const match=createFirebaseMatchConfig('flat-v1','red',true,5),old=initGameState('red',{match});old.time=old.gameTime=1800;old.tick=36000;old.stats.casualties={blue:600,red:270}
 const guest=initGameState('blue',{match});assert.ok(hydrateOnlineBattleSnapshot(guest,createGameSnapshot(old),'blue'))
 assert.deepEqual(guest.battleBudget!.used,{blue:300,red:270});assert.equal(guest.time,1800);assert.deepEqual(guest.redBases,old.redBases)
 const next=createGameSnapshot(old);next.tick++;next.time+=.05;next.gameTime+=.05;next.stats.casualties.red=269.9
 assert.ok(hydrateOnlineBattleSnapshot(guest,next,'blue'));assert.equal(guest.battleBudget!.used.red,270)
})
