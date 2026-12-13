import test from 'node:test'
import assert from 'node:assert/strict'
import frozen from './fixtures/finite-reserve-stall.json'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {updateGameState,canSideObserveCell} from '../src/core/mechanics/mechanic1/update'
import type {GameState} from '../src/core/mechanics/mechanic1/game-types'
import type {Side} from '../src/core/types'

// Reproduction on the reported map/seed using the known friendly profile and
// maximum enemy defaults. Before the fix its last order was at 452.2 seconds;
// this is the unchanged state after continuing it to 1,200 seconds.
function resume(){return {g:structuredClone(frozen.g) as unknown as GameState,b:{blue:createBotCtx('exam',frozen.b.blue),red:createBotCtx('exam',frozen.b.red)}}}
test('exhausted finite armies regroup and finish a formerly permanent stalemate by the real objective',()=>{
 const {g,b}=resume(),start=g.time,used=structuredClone(g.battleBudget);let deployed=0
 for(let i=0;i<2400&&g.phase==='playing';i++){
  updateGameState(g,.05)
  for(const side of ['blue','red'] as const)deployed+=updateBot(g,b[side],{side}).filter(a=>a.type==='deploy').length
 }
 assert.ok(deployed>0);assert.equal(g.phase,'ended');assert.ok(g.redArt.hp===0||g.blueArt.hp===0)
 assert.ok(g.time-start<120);assert.deepEqual(g.battleBudget,used)
})
test('finite reserve recovery preserves explicit source minima even without academy skills',()=>{
 const {g,b}=resume(),before=new Map([...g.blueBases,...g.outposts.filter(p=>p.side==='blue')].map(p=>[p.id,p.troops]))
 const keep=new Map([...g.blueBases,...g.outposts.filter(p=>p.side==='blue')].map(p=>[p.id,p.troops]))
 for(let i=0;i<20;i++){g.time+=.5;updateBot(g,b.blue,{side:'blue',sourceKeep:keep})}
 for(const p of [...g.blueBases,...g.outposts.filter(p=>p.side==='blue')])assert.equal(p.troops,before.get(p.id))
 assert.equal(g.columns.some(p=>p.side==='blue'&&!p.arrived),false)
})
test('rear search follows observation and survives restoration without locating a hidden gun magically',()=>{
 const {g,b}=resume();g.blueBases.forEach(p=>p.troops=0);g.outposts=g.outposts.filter(p=>p.side!=='blue');g.outposts.push({id:'search',side:'blue',x:3,y:1,troops:26,level:3,range:3,size:3,ready:true,connected:true,withdrawalLocked:false,buildTimer:0,buildDuration:0})
 g.time+=2;g.redArt.x=9;g.redArt.y=0;assert.equal(canSideObserveCell(g,'blue',9,0),false)
 const twin=structuredClone(g),left=createBotCtx('exam',b.blue),right=createBotCtx('exam',b.blue);twin.redArt.x=8
 assert.equal(canSideObserveCell(twin,'blue',8,0),false)
 assert.deepEqual(updateBot(g,left,{side:'blue'}),updateBot(twin,right,{side:'blue'}))
 assert.ok(left.objectiveSearch?.length);assert.deepEqual(createBotCtx('exam',JSON.parse(JSON.stringify(left))),left)
})
test('reported 52 versus 83 late battle formation resumes fighting with exhausted reserves',()=>{
 const {g,b}=resume();g.time=9600;g.tick=192000;g.columns=[];g.projectiles=[];g.fieldIntel={revision:1,lastScan:0,contacts:[],pending:[],tracks:[],signatures:[],selectedId:null,orderPosture:'normal'}
 for(const p of g.blueBases)p.troops=6
 g.redBases.forEach((p,i)=>p.troops=[6,5,6,5][i]);g.blueArt.x=9;g.redArt.x=0;g.blueArt.y=19;g.redArt.y=0
 const formation:{side:Side;points:number[][]}[]=[{side:'blue',points:[[4,10,3],[2,11,3],[4,11,3],[1,15,2],[8,15,9],[9,18,8]]},{side:'red',points:[[0,1,13],[8,1,1],[9,2,2],[7,3,2],[1,4,20],[8,4,18],[1,6,2],[2,6,2],[8,8,1]]}]
 g.outposts=formation.flatMap(({side,points})=>points.map(([x,y,troops],i)=>({id:`${side}-observed-${i}`,side,x,y,troops,level:1,range:1,size:1,ready:true,connected:true,withdrawalLocked:false,buildTimer:0,buildDuration:0})))
 b.red.tuning={...b.red.tuning!,aggression:45,caution:90,reservePercent:50,concentration:220,flankDefense:100,rearDefense:100}
 const losses=g.stats.casualties.blue+g.stats.casualties.red;let moves=0
 for(let i=0;i<4800&&g.phase==='playing';i++){updateGameState(g,.05);for(const side of ['blue','red'] as const)moves+=updateBot(g,b[side],{side}).filter(a=>a.type==='deploy').length}
 assert.ok(moves>10);assert.ok(g.stats.casualties.blue+g.stats.casualties.red>losses);assert.equal(g.phase,'ended');assert.ok(g.blueArt.hp===0||g.redArt.hp===0)
})
test('four sub-threshold depleted bases establish a rally without needing an existing field group',()=>{
 const {g,b}=resume();g.outposts=[];g.columns=[];g.blueBases.forEach(p=>p.troops=5);g.redBases.forEach(p=>p.troops=0);g.time+=2
 const orders=updateBot(g,b.blue,{side:'blue'});assert.ok(orders.some(a=>a.type==='deploy'));assert.ok(g.columns.some(c=>c.side==='blue'&&c.troops>0))
})
