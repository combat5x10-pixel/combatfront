import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { createBotCtx, updateBot } from '../src/core/mechanics/mechanic1/bot'
import {enemyDefaults} from '../src/core/enemy-ai'
import { deployTroops } from '../src/core/mechanics/mechanic1/update'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'
const position=(id:string,side:'blue'|'red',x:number,y:number,troops=30):Outpost=>({id,side,x,y,troops,level:3,range:3,size:3,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
for(const side of ['blue','red'] as const){
 test(`${side} battalion moves its own troops toward the front`,()=>{
  const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)}),bot=createBotCtx('exam');g.time=2.5
  const actions=updateBot(g,bot,{side,tactical:true});assert.equal(actions.length,1);assert.equal(actions[0].type,'deploy')
  assert.ok(g.columns.every(c=>c.side===side));const p=actions[0].payload;assert.ok(side==='blue'?Number(p.toY)<Number(p.fromY):Number(p.toY)>Number(p.fromY))
 })
 test(`${side} battalion leaves reserved cohorts untouched`,()=>{
  const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)}),bot=createBotCtx('exam');g.time=2.5
  const own=side==='blue'?g.blueBases:g.redBases;const allowed=new Set([own[2].id]);const before=own.map(p=>p.troops)
  assert.equal(updateBot(g,bot,{side,tactical:true,allowedSourceIds:allowed}).length,1)
  for(let i=0;i<own.length;i++)assert.equal(own[i].troops<before[i],i===2)
 })
 test(`${side} logistics and artillery share the configurable clock with a 0.1s lower bound`,()=>{
  const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)}),bot=createBotCtx('exam');const own=side==='blue'?g.blueBases:g.redBases
  const dir=side==='blue'?-1:1;let directed=true
  const priorityOrder=()=>{if(!directed)return null;const p=own[0],toY=p.y+dir;if(!deployTroops(g,p.x,p.y,p.x,toY,side,25))return null;directed=false;return {type:'deploy',payload:{fromX:p.x,fromY:p.y,toX:p.x,toY,percentage:25}} as const}
  const control={side,tactical:true,tuning:{...enemyDefaults('exam'),flankDefense:0,rearDefense:0},actionInterval:.05,priorityOrder};g.time=1
  assert.equal(updateBot(g,bot,control)[0]?.type,'deploy');assert.equal(directed,false)
  g.time=1.09;assert.deepEqual(updateBot(g,bot,control),[])
  g.time=1.1;assert.ok(updateBot(g,bot,control).length<=1);assert.equal(bot.lastAction,1.1)
  g.time=1.11;assert.deepEqual(updateBot(g,bot,control),[])
 })
 test(`${side} rescue cannot requisition a protected assembly group`,()=>{
  const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)}),bot=createBotCtx('exam');const gun=side==='blue'?g.blueArt:g.redArt;const opposite=side==='blue'?'red':'blue'
  g.outposts.push(position('protected',side,gun.x,gun.y+(side==='blue'?-2:2),80),position('raider',opposite,gun.x,gun.y+(side==='blue'?-1:1),20))
  gun.suppressed=true;g.time=2.5;const before=g.outposts.find(p=>p.id==='protected')!.troops
  updateBot(g,bot,{side,tactical:true,allowedSourceIds:new Set()});assert.equal(g.outposts.find(p=>p.id==='protected')!.troops,before);assert.equal(g.columns.length,0)
 })
 test(`${side} uses its own artillery and gun relocation on the same clock`,()=>{
  const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)}),bot=createBotCtx('exam'),opposite=side==='blue'?'red':'blue'
  const own=side==='blue'?g.blueArt:g.redArt,other=side==='blue'?g.redArt:g.blueArt,control={side,actionInterval:1,tactical:true}
  g.outposts.push(position('observer',side,4,10),position('target',opposite,5,10))
  g.time=1;updateBot(g,bot,control);g.time=2;const shot=updateBot(g,bot,control)
  assert.equal(shot[0]?.type,'artillery');assert.ok(g.projectiles.every(p=>p.side===side));assert.ok(g.projectiles.length>0)
  own.hp-=1;g.time=2.01;assert.deepEqual(updateBot(g,bot,control),[]);g.time=3
  assert.equal(updateBot(g,bot,control)[0]?.type,'art_move');assert.equal(own.moving,true);assert.equal(other.moving,false)
 })
}
