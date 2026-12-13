import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBrigade,tickBrigade,type BrigadeState } from '../src/game/brigade/model'
import { createBotCtx,updateBot } from '../src/core/mechanics/mechanic1/bot'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { createMatchConfig } from '../src/core/match'
import { canSideObserveCell } from '../src/core/mechanics/mechanic1/update'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'
const config={count:9 as const,seed:42,difficulty:'basic' as const,officers:'ai' as const}
const post=(id:string,x:number,y:number,troops=15):Outpost=>({id,side:'red',x,y,troops,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
test('an achieved explicit objective is held instead of repeatedly shuffling adjacent cells',()=>{
 const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)}),bot=createBotCtx('basic');g.redBases.forEach(b=>b.troops=0);g.outposts.push(post('holder',4,10,40))
 const control={side:'red' as const,tactical:true,objective:{x:4,y:10},allowedSourceIds:new Set(['holder'])}
 for(const t of [3,6,9,12,15,18,30]){g.time=t;assert.deepEqual(updateBot(g,bot,control),[])}
 assert.equal(g.columns.length,0);assert.equal(g.outposts.find(p=>p.id==='holder')?.troops,40)
})
test('basic commander begins an offensive at human pace without a timed ceasefire',()=>{
 const s=createBrigade(config)
 for(let i=0;i<79;i++)tickBrigade(s,.05)
 assert.equal(s.sectors.filter(sec=>sec.orders.red.attack).length,0)
 for(let i=0;i<5;i++)tickBrigade(s,.05)
 assert.equal(s.sectors.filter(sec=>sec.orders.red.attack).length,1)
 for(let i=0;i<160;i++)tickBrigade(s,.05)
 assert.ok(s.sectors.filter(sec=>sec.orders.red.attack).length>=2)
})
test('autonomous battalion initiative does not overwrite or invent visible commander orders',()=>{
 const s=createBrigade(config)
 for(let i=0;i<600;i++)tickBrigade(s,.05,new Set(),[])
 assert.equal(s.winner,null)
 for(const sec of s.sectors){assert.deepEqual(sec.orders.blue,{});assert.deepEqual(sec.orders.red,{})}
 assert.ok(s.sectors.some(sec=>sec.game.outposts.some(p=>p.side==='blue')))
})
test('AI rear search is identical for different hidden enemy gun coordinates',()=>{
 const make=(x:number):BrigadeState=>{
  const s=createBrigade(config);s.reserve.red.fill(0);const sec=s.sectors[0]
  sec.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)})
  sec.game.blueBases.forEach(b=>b.troops=0);sec.game.redBases.forEach(b=>b.troops=0)
  sec.game.outposts.push(post('spearhead',4,16));sec.game.blueArt.x=x;sec.game.blueArt.y=19;sec.game.blueArt.visible=false
  assert.equal(canSideObserveCell(sec.game,'red',x,19),false)
  sec.orders.red.attack={kind:'attack',from:{col:5,row:7},to:{col:4,row:16},percent:75,at:420}
  s.time=500;s.nextCommander=0;s.commanderBots={red:{lastAction:496,nextDecision:500,lastReinforcement:500}};return s
 }
 const left=make(0),right=make(9);tickBrigade(left,.05);tickBrigade(right,.05)
 assert.deepEqual(left.sectors[0].orders.red.attack?.to,right.sectors[0].orders.red.attack?.to)
 assert.notDeepEqual(left.sectors[0].orders.red.attack?.to,{col:4,row:16})
 assert.deepEqual((left.sectors[0] as any).searchedGunCells,(right.sectors[0] as any).searchedGunCells)
})
