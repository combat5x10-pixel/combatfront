import {enemyDefaults} from '../src/core/enemy-ai'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBrigade, reserveProgress, type BrigadeState } from '../src/game/brigade/model'
import { requestTransfer, logisticsActionForBattalion, tickLogistics } from '../src/game/brigade/logistics'
import { tickBattalion, defenseAssignments } from '../src/game/brigade/battalion-ai'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { createMatchConfig } from '../src/core/match'
import { updateGameState } from '../src/core/mechanics/mechanic1/update'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'
const config={count:3 as const,seed:42,difficulty:'basic' as const,officers:'ai' as const}
const post=(id:string,x:number,y:number,troops:number):Outpost=>({id,side:'blue',x,y,troops,level:2,range:2,size:2,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
function setup(){const s=createBrigade(config);s.sectors[0].game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)});s.sectors[0].game.redBases.forEach(b=>b.troops=0);return s}
function run(s:BrigadeState,seconds:number){for(let t=0;t<seconds;t+=.05){tickBattalion(s,0,'blue');updateGameState(s.sectors[0].game,.05,{baseRegeneration:false});s.time=s.sectors[0].game.time}}
test('exact green order gathers the deficit and leaves collected troops in place',()=>{
 const s=setup(),sec=s.sectors[0],g=sec.game;g.blueBases.forEach(b=>b.troops=0);g.outposts.push(post('ready',5,14,13),post('source',5,18,60))
 sec.orders.blue.reserve={kind:'reserve',from:{col:5,row:14},to:{col:5,row:14},percent:100,amount:35,radius:1.4,at:0}
 run(s,25);assert.equal(reserveProgress(sec,'blue').actual,35);assert.equal(g.columns.filter(c=>c.tx===5&&c.ty===14&&!c.arrived).length,0)
 run(s,10);assert.equal(reserveProgress(sec,'blue').actual,35)
})
test('red line assigns a finite balanced budget and holds it after deployment',()=>{
 const s=setup(),sec=s.sectors[0],g=sec.game;sec.orders.blue.defend={kind:'defend',from:{col:1,row:12},to:{col:8,row:12},percent:100,at:0}
 const plan=defenseAssignments(sec,'blue',new Set(),enemyDefaults('basic'));assert.ok(plan.length>=4 && plan.length<=6);assert.ok(plan.every(p=>p.cell.row>=12));assert.ok(plan.reduce((n,p)=>n+p.troops,0)<=60)
 run(s,60);for(const p of plan)assert.equal(g.outposts.filter(o=>o.x===p.cell.col&&o.y===p.cell.row).reduce((n,o)=>n+o.troops,0),p.troops)
 const before=g.outposts.map(o=>({id:o.id,x:o.x,y:o.y,troops:o.troops}));run(s,15);assert.deepEqual(g.outposts.map(o=>({id:o.id,x:o.x,y:o.y,troops:o.troops})),before);assert.equal(g.columns.length,0)
})
test('a depleted district does not demand impossible 20-unit garrisons',()=>{
 const s=setup(),sec=s.sectors[0];sec.game.blueBases.forEach(b=>b.troops=3);sec.orders.blue.defend={kind:'defend',from:{col:1,row:12},to:{col:8,row:12},percent:100,at:0}
 const plan=defenseAssignments(sec,'blue');assert.ok(plan.reduce((n,p)=>n+p.troops,0)<=12);assert.ok(plan.every(p=>p.troops<20));run(s,30)
 assert.equal(sec.game.outposts.reduce((n,p)=>n+p.troops,0)+sec.game.blueBases.reduce((n,p)=>n+p.troops,0),12)
})
test('retreat holds its destination and cannot be undone by autonomous advance',()=>{
 const s=setup(),sec=s.sectors[0],g=sec.game;g.blueBases.forEach(b=>b.troops=0);g.outposts.push(post('hold',5,15,40));sec.orders.blue.retreat={kind:'retreat',from:{col:5,row:10},to:{col:5,row:15},percent:75,at:0}
 run(s,15);assert.equal(g.columns.length,0);assert.equal(g.outposts.find(o=>o.id==='hold')?.troops,40)
})
test('directive orders and autonomous actions cannot burst on repeated update calls',()=>{
 const s=setup(),sec=s.sectors[0],g=sec.game;sec.orders.blue.reserve={kind:'reserve',from:{col:5,row:14},to:{col:5,row:14},percent:100,amount:35,at:0};g.time=3
 tickBattalion(s,0,'blue');const sequence=g.nextEntitySeq.blue;assert.ok(sequence>0)
 for(let i=0;i<30;i++)tickBattalion(s,0,'blue');assert.equal(g.nextEntitySeq.blue,sequence)
 g.time=3.75;tickBattalion(s,0,'blue');assert.equal(g.nextEntitySeq.blue,sequence)
})

test('dispatching collected 35 completes the order and does not draft another 35',()=>{
 const s=setup(),sec=s.sectors[0],g=sec.game;g.blueBases.forEach(b=>b.troops=0)
 g.outposts.push(post('ready',5,14,35),post('source',5,18,60))
 sec.orders.blue.reserve={kind:'reserve',from:{col:5,row:14},to:{col:5,row:14},percent:100,amount:35,radius:1.4,at:0}
 // A hold order keeps unrelated autonomous maneuvers out of this regression.
 sec.orders.blue.retreat={kind:'retreat',from:{col:5,row:18},to:{col:5,row:18},percent:100,at:0}
 assert.equal(requestTransfer(s,'blue',0,'ready','withdraw',0,100),null)
 assert.ok(logisticsActionForBattalion(s,0,'blue'))
 assert.deepEqual(reserveProgress(sec,'blue'),{requested:0,actual:0})
 for(let t=0;t<30;t+=.05){tickBattalion(s,0,'blue');updateGameState(g,.05,{baseRegeneration:false});tickLogistics(s,.05);s.time=g.time}
 assert.equal(sec.orders.blue.reserve,undefined)
 assert.equal(g.outposts.find(p=>p.id==='source')?.troops,60)
 assert.equal(g.columns.filter(c=>c.tx===5&&c.ty===14&&!c.arrived).length,0)
})
