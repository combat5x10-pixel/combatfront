import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade,applyBrigadeCommand,tickBrigade} from '../src/game/brigade/model'
import {moveArtillery,updateGameState} from '../src/core/mechanics/mechanic1/update'
import {mechanic1} from '../src/core/mechanics/mechanic1'
import type {Column,Outpost,Side,GameState} from '../src/core/mechanics/mechanic1/game-types'

const make=()=>createBrigade({count:9,seed:42,difficulty:'exam',officers:'people'})
const post=(side:Side,x:number,y:number,troops=100):Outpost=>({id:'interceptor',side,x,y,troops,level:4,range:4,size:4,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
const column=(side:Side,x:number,y:number,tx:number):Column=>({id:'approaching',side,x,y,tx,ty:y,troops:100,arrived:false,path:Array.from({length:Math.abs(tx-Math.ceil(x))+1},(_,i)=>({col:Math.ceil(x)+Math.sign(tx-x)*i,row:y})),pathIndex:1,terrainExposure:1,connected:false,engagement:null,disengagingFromContactIds:[]})
const step=(g:GameState,seconds:number)=>{for(let t=0;t<seconds;t+=.05)updateGameState(g,.05,{baseRegeneration:false,artilleryObjective:false})}

for(const side of ['blue','red'] as const){
 const enemy:Side=side==='blue'?'red':'blue',rear=side==='blue'?19:0
 function fixture(){const s=make(),g=s.sectors[3].game,gun=side==='blue'?g.blueArt:g.redArt;for(const b of [...g.blueBases,...g.redBases])b.troops=0;Object.assign(gun,{x:2,y:rear});return {s,g,gun}}
 test(`${side}: brigade infantry contact rejects fresh human and opponent evacuation orders`,()=>{
  const {s,g,gun}=fixture();g.outposts=[post(enemy,3,rear)];gun.suppressed=false
  assert.notEqual(applyBrigadeCommand(s,{side,sector:3},{type:'artillery',sector:3,to:{col:9,row:rear}}),null)
  assert.equal(moveArtillery(g,side,0,rear),false)
  assert.equal(gun.moving,false);assert.equal(gun.suppressed,true);assert.equal(gun.mobilityPath,undefined)
 })
 test(`${side}: resumed brigade movement is cancelled before a contacting raider moves away`,()=>{
  const {g,gun}=fixture();assert.equal(moveArtillery(g,side,9,rear),true)
  const retreat=column(enemy,3,rear,9);retreat.disengagingFromContactIds=[`artillery:${gun.id}`];g.columns=[retreat]
  const restored=structuredClone(g);mechanic1.hydrateSnapshot!(restored,mechanic1.createSnapshot!(g),side)
  for(const state of [g,restored]){
   const art=side==='blue'?state.blueArt:state.redArt
   updateGameState(state,.05,{baseRegeneration:false,artilleryObjective:false})
   assert.equal(art.x,2);assert.equal(art.moving,false);assert.equal(art.targetX,null);assert.equal(art.targetY,null);assert.equal(art.mobilityPath,undefined)
  }
  assert.ok(retreat.x>3,'the withdrawing group keeps moving, while the gun remains stopped')
  assert.deepEqual(restored[side==='blue'?'blueArt':'redArt'],gun)
 })
 for(const troops of [3,100])test(`${side}: a long brigade move cannot tunnel through ${troops} enemy troops`,()=>{
  const {g,gun}=fixture();g.outposts=[post(enemy,5,rear,troops)]
  assert.equal(moveArtillery(g,side,9,rear),true)
  updateGameState(g,5,{baseRegeneration:false,artilleryObjective:false})
  assert.ok(gun.x<5,`gun crossed the enemy cell: ${gun.x}`);assert.equal(gun.moving,false);assert.equal(gun.suppressed,true)
  assert.equal(gun.mobilityPath,undefined);const stopped=gun.x
  step(g,.5);assert.equal(gun.x,stopped);assert.ok(gun.hp<9,'interception develops into actual capture damage')
 })
 test(`${side}: incoming infantry stops a departing brigade gun in the same tick`,()=>{
  const {g,gun}=fixture();assert.equal(moveArtillery(g,side,9,rear),true)
  g.columns=[column(enemy,3.06,rear,2)]
  updateGameState(g,.05,{baseRegeneration:false,artilleryObjective:false})
  assert.equal(gun.x,2);assert.equal(gun.moving,false);assert.equal(gun.suppressed,true)
  assert.ok(g.outposts.every(p=>Number.isInteger(p.x)&&Number.isInteger(p.y)))
  step(g,.5);assert.ok(gun.hp<9)
 })
 test(`${side}: brigade capture finishes the whole battle and cannot be undone by another evacuation order`,()=>{
  const {s,g,gun}=fixture();assert.equal(moveArtillery(g,side,9,rear),true);g.outposts=[post(enemy,3,rear)]
  const humans=new Set(s.sectors.flatMap((_,i)=>[`blue:${i}`,`red:${i}`]))
  for(let t=0;t<20&&!s.winner;t+=.05){tickBrigade(s,.05,humans,[]);assert.equal(moveArtillery(g,side,9,rear),false)}
  assert.equal(s.winner,enemy);assert.equal(gun.neutralizedBy,'capture');assert.equal(gun.hp,0)
  assert.equal(gun.x,2);assert.equal(gun.moving,false);assert.equal(gun.mobilityPath,undefined)
  assert.ok(s.sectors.every(sec=>sec.game.phase==='ended'))
 })
}


test('RO-05 video reproduction: a gun turning onto the right flank cannot run through its captors',()=>{
 const s=make(),g=s.sectors[4].game,gun=g.redArt
 for(const b of [...g.blueBases,...g.redBases])b.troops=0
 Object.assign(gun,{x:7,y:0})
 g.outposts=[post('blue',9,2,47)]
 assert.equal(moveArtillery(g,'red',9,4),true)
 step(g,4)
 assert.equal(gun.moving,false);assert.equal(gun.suppressed,true)
 assert.ok(gun.y<2,'the gun never crosses the occupied flank cell');assert.ok(gun.hp<9)
 assert.equal(moveArtillery(g,'red',9,0),false,'a new destination cannot undo capture')
})
