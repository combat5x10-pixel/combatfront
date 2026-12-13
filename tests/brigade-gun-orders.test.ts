import test from 'node:test'
import assert from 'node:assert/strict'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {enemyDefaults} from '../src/core/enemy-ai'
import {createBrigade} from '../src/game/brigade/model'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {emptyBriefing} from '../src/game/brigade/briefing'
import {deployTroops,updateGameState} from '../src/core/mechanics/mechanic1/update'
import {operationTemplate} from '../shared/operations.mjs'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
import type {Side} from '../src/core/types'

const post=(id:string,side:Side,x:number,y:number,troops=30):Outpost=>({id,side,x,y,troops,level:3,range:3,size:3,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})

for(const side of ['blue','red'] as const){
 test(`${side}: pinned gun rescue precedes routine standing orders and preserves protected troops`,()=>{
  const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)}),bot=createBotCtx('exam')
  const gun=side==='blue'?g.blueArt:g.redArt,forward=side==='blue'?-1:1
  gun.x=4
  g.blueBases.forEach(p=>p.troops=0);g.redBases.forEach(p=>p.troops=0)
  g.outposts.push(post('raider',side==='blue'?'red':'blue',gun.x,gun.y+forward,20),post('guard',side,gun.x+3,gun.y+forward*2,80),post('transfer',side,gun.x+2,gun.y+forward*2,80))
  gun.suppressed=true;g.time=1;let routineOrders=0
  const actions=updateBot(g,bot,{side,ordersFirst:true,tactical:true,actionInterval:.8,allowedSourceIds:new Set(),emergencySourceIds:new Set(['guard']),priorityOrder:()=>{routineOrders++;return {type:'deploy',payload:{fromX:4,fromY:10,toX:4,toY:8,percentage:50}}}})
  assert.equal(routineOrders,0,'rescue owns this command slot')
  assert.equal(actions[0]?.type,'deploy');assert.equal(g.columns.length,1)
  assert.equal(g.columns[0].side,side);assert.equal(g.columns[0].tx,gun.x);assert.equal(g.columns[0].ty,gun.y+forward)
  assert.equal(g.outposts.find(p=>p.id==='transfer')!.troops,80)
  assert.equal(gun.moving,false,'a suppressed gun must obey the physical contact rule')
  assert.deepEqual(updateBot(g,bot,{side,ordersFirst:true,actionInterval:.8}),[],'rescue does not bypass the shared command clock')
 })

 test(`${side}: hold-fire applies after target acquisition while evacuation remains available`,()=>{
  const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',72)}),bot=createBotCtx('exam')
  const gun=side==='blue'?g.blueArt:g.redArt
  g.outposts.push(post('observer',side,4,10),post('target',side==='blue'?'red':'blue',5,10))
  const control={side,ordersFirst:true,tactical:true,actionInterval:1,holdPosition:true,holdFire:true,allowedSourceIds:new Set<string>(),tuning:enemyDefaults('exam')}
  for(let second=1;second<=3;second++){g.time=second;assert.ok(updateBot(g,bot,control).every(a=>a.type!=='artillery'))}
  assert.equal(g.projectiles.length,0)
  gun.hp--;g.time=4;assert.equal(updateBot(g,bot,control)[0]?.type,'art_move')
 })

 test(`${side}: a pinned gun without free rescuers cannot invent an escape or seize logistics`,()=>{
  const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)}),bot=createBotCtx('exam')
  const gun=side==='blue'?g.blueArt:g.redArt,forward=side==='blue'?-1:1
  gun.x=4;gun.suppressed=true
  g.blueBases.forEach(p=>p.troops=0);g.redBases.forEach(p=>p.troops=0)
  g.outposts.push(post('raider',side==='blue'?'red':'blue',4,gun.y+forward,20),post('transfer',side,7,gun.y+forward*2,80))
  let ordinary=0
  const control={side,ordersFirst:true,actionInterval:.8,allowedSourceIds:new Set<string>(),emergencySourceIds:new Set<string>(),priorityOrder:()=>{ordinary++;return null}}
  for(const time of [1,2,3]){g.time=time;assert.deepEqual(updateBot(g,bot,control),[])}
  assert.equal(gun.moving,false);assert.equal(g.columns.length,0);assert.equal(ordinary,0)
  assert.equal(g.outposts.find(p=>p.id==='transfer')!.troops,80)
  assert.equal(bot.artillery.evacuatedAt,-1,'an impossible order is not a completed evacuation')
  gun.hp=0;g.time=4;updateBot(g,bot,control)
  assert.equal(ordinary,1,'a destroyed gun cannot hold all future battalion orders hostage')
 })

 test(`${side}: redeployment cooldown delays evacuation without recording a false success`,()=>{
  const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)}),bot=createBotCtx('exam')
  const gun=side==='blue'?g.blueArt:g.redArt
  gun.hp--;gun.redeployTimer=2;g.time=1
  const control={side,ordersFirst:true,actionInterval:.8,holdPosition:true,allowedSourceIds:new Set<string>()}
  assert.deepEqual(updateBot(g,bot,control),[]);assert.equal(gun.moving,false);assert.equal(bot.artillery.evacuatedAt,-1)
  gun.redeployTimer=0;g.time=2
  assert.equal(updateBot(g,bot,control)[0]?.type,'art_move');assert.equal(bot.artillery.evacuatedAt,2)
 })
}

test('brigade operational deployment frees its guard for immediate rescue without requisitioning a transfer',()=>{
 const s=createBrigade({count:9,seed:68,difficulty:'exam',officers:'ai'}),sec=s.sectors[4]
 const g=sec.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)})
 g.blueArt.x=4;g.blueArt.suppressed=true;g.blueBases.forEach(p=>p.troops=0);g.redBases.forEach(p=>p.troops=0)
 g.outposts.push(post('raider','red',4,18,20),post('guard','blue',7,17,80),post('transfer','blue',6,17,80))
 s.transfers=[{id:1,side:'blue',sector:4,kind:'transfer',target:5,cohort:{transfer:80},amount:80,paused:true}]
 sec.operations={blue:{...operationTemplate(),id:'front-plan',intent:'Занять рубеж',issuedAt:0,rows:[14],artillery:'hold'}}
 sec.orders.blue.defend={kind:'defend',from:{col:0,row:14},to:{col:9,row:14},percent:100,at:0}
 g.time=1
 assert.equal(tickBattalion(s,4,'blue')[0]?.type,'deploy')
 assert.equal(g.columns[0]?.tx,4);assert.equal(g.columns[0]?.ty,18)
 assert.equal(g.outposts.find(p=>p.id==='transfer')!.troops,80)
 assert.equal(sec.operations.blue?.id,'front-plan','rescue does not erase the standing plan')
})

test('gun rescue and a new defensive boundary preserve a transfer column already on its route',()=>{
 const s=createBrigade({count:9,seed:68,difficulty:'exam',officers:'ai'}),sec=s.sectors[4]
 const g=sec.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)})
 g.blueBases.forEach(p=>p.troops=0);g.redBases.forEach(p=>p.troops=0)
 g.outposts.push(post('transfer','blue',7,17,80))
 assert.ok(deployTroops(g,7,17,7,14,'blue',100))
 const column=g.columns[0],route=JSON.parse(JSON.stringify(column.path))
 s.transfers=[{id:1,side:'blue',sector:4,kind:'transfer',target:5,cohort:{[column.id]:80},amount:80}]
 sec.orders.blue.defend={kind:'defend',from:{col:0,row:18},to:{col:9,row:18},percent:100,at:0}
 g.blueArt.x=4;g.blueArt.suppressed=true;g.outposts.push(post('raider','red',4,18,20));g.time=1
 assert.deepEqual(tickBattalion(s,4,'blue'),[])
 assert.deepEqual(column.path,route);assert.deepEqual({x:column.tx,y:column.ty},{x:7,y:14})
 assert.equal(column.troops,80);assert.equal(s.transfers[0].cohort[column.id],80)
})

test('all nine friendly districts repeatedly evacuate damaged guns despite a pending attack',()=>{
 const profile=emptyBriefing(),s=createBrigade({count:9,seed:68,difficulty:'exam',officers:'ai',briefings:{blue:profile}})
 for(let i=0;i<9;i++){
  const sec=s.sectors[i],g=sec.game,gun=g.blueArt
  sec.orders.blue.attack={kind:'attack',from:{col:4,row:15},to:{col:4,row:10},percent:50,at:0}
  for(let hit=0;hit<2;hit++){
   gun.hp--;g.time+=1;s.time=g.time
   assert.equal(tickBattalion(s,i,'blue')[0]?.type,'art_move',`RO-${i+1}, hit ${hit+1}`)
   const target={x:gun.targetX,y:gun.targetY}
   let ticks=0;while(gun.moving&&ticks++<1000)updateGameState(g,.05,{baseRegeneration:false})
   assert.ok(ticks<1000);assert.deepEqual({x:gun.x,y:gun.y},target)
   g.time+=1;s.time=g.time
   assert.ok(tickBattalion(s,i,'blue').every(a=>a.type!=='art_move'),'historical exposure alone must not create endless moving')
  }
 }
})
