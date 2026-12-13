import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade} from '../src/game/brigade/model'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {baseSupplyStatus,advanceBaseSupply} from '../src/core/mechanics/mechanic1/base-supply'
import {tickLogistics,rerouteConvoy,type RoadConvoy,type LogisticsState} from '../src/game/brigade/logistics'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
function make(){
 const s=createBrigade({count:3,seed:84,difficulty:'basic',officers:'people'}) as LogisticsState
 for(const sec of s.sectors){sec.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',84)});sec.game.blueBases.forEach(b=>b.troops=50)}
 s.reserve.blue.fill(0);return s
}
function cargo(amount=100,id=800):RoadConvoy{return {id,side:'blue',from:0,to:1,kind:'reinforce',amount,elapsed:2,duration:2,route:[{x:0,y:0},{x:1,y:1}]}}
function run(s:LogisticsState,seconds:number){for(let i=0;i<Math.round(seconds/.05);i++){s.time+=.05;s.sectors.forEach(sec=>sec.game.time+=.05);tickLogistics(s,.05)}}
const troops=(s:LogisticsState)=>s.sectors[1].game.blueBases.reduce((n,b)=>n+b.troops,0)
const total=(s:LogisticsState)=>s.sectors.reduce((n,sec)=>n+sec.game.blueBases.reduce((sum,b)=>sum+b.troops,0),0)+s.convoys.reduce((n,c)=>n+c.amount,0)+s.reserve.blue.reduce((n,v)=>n+v,0)
function arrive(s:LogisticsState){tickLogistics(s,0)}
function enemy(id:string,x:number,y:number):Outpost{return {id,side:'red',x,y,troops:10,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:3,connected:true,withdrawalLocked:false}}

test('100 commander-sent troops enter gradually in ten seconds even above the natural cap of 50',()=>{
 const s=make();s.convoys.push(cargo());const initial=total(s);arrive(s)
 assert.equal(troops(s),200)
 for(let second=1;second<=10;second++){run(s,1);assert.equal(troops(s),200+10*second);assert.equal(total(s),initial)}
 assert.equal(s.convoys.length,0);assert.deepEqual(s.sectors[1].game.blueBases.map(b=>b.troops),[75,75,75,75])
 assert.equal(s.logisticsArrivals!.reduce((n,e)=>n+e.amount,0),100)
})
test('batch duration remains ten seconds for small and large dispatches; natural replenishment stays +1',()=>{
 for(const amount of [1,20,200,1000]){const s=make();s.convoys.push(cargo(amount));arrive(s);run(s,9.9);assert.ok(s.convoys[0].amount>0);run(s,.1);assert.equal(troops(s),200+amount);assert.equal(s.convoys.length,0)}
 const g=make().sectors[1].game;g.blueBases.forEach(b=>b.troops=30)
 for(let i=0;i<120;i++){g.time+=.05;advanceBaseSupply(g,'blue',.05)}
 assert.deepEqual(g.blueBases.map(b=>b.troops),[31,31,31,31])
})
test('half the approaches doubles unloading time and obstructed base cells receive nothing',()=>{
 const s=make(),g=s.sectors[1].game
 g.blueBases.forEach((b,i)=>{b.x=[1,3,6,8][i];b.y=17})
 g.outposts.push(enemy('left',1,17),enemy('right',8,17))
 assert.deepEqual(baseSupplyStatus(g,'blue').bases.map(b=>b.factor),[0,1,1,0])
 s.convoys.push(cargo());arrive(s);run(s,10);assert.equal(troops(s),250);assert.equal(s.convoys[0].amount,50)
 run(s,10);assert.equal(troops(s),300);assert.equal(s.convoys.length,0)
 assert.deepEqual(g.blueBases.map(b=>b.troops),[50,100,100,50])
})
test('blockade and pause preserve unfinished cargo across reload without banking a catch-up burst',()=>{
 let s=make();s.convoys.push(cargo());arrive(s);run(s,3);assert.equal(troops(s),230)
 for(let col=0;col<10;col++)s.sectors[1].game.outposts.push(enemy(`block-${col}`,col,19))
 assert.equal(baseSupplyStatus(s.sectors[1].game,'blue').status,'blocked');run(s,60);assert.equal(troops(s),230)
 s=JSON.parse(JSON.stringify(s));s.sectors[1].game.outposts=[];run(s,.1);assert.equal(troops(s),231)
 const before=troops(s);tickLogistics(s,.1);assert.equal(troops(s),before)
 s.convoys[0].paused=true;run(s,60);assert.equal(troops(s),before);s.convoys[0].paused=false
 run(s,6.9);assert.equal(troops(s),300);assert.equal(s.convoys.length,0)
})
test('FIFO sends separate batches in sequence and travel is not unloading time',()=>{
 const s=make();s.convoys.push({...cargo(100,801),elapsed:0}, {...cargo(100,802),elapsed:0});run(s,1.95);assert.equal(troops(s),200)
 run(s,.05);assert.equal(troops(s),200);run(s,5);assert.deepEqual(s.convoys.map(c=>c.amount),[50,100]);run(s,5);assert.deepEqual(s.convoys.map(c=>c.amount),[100]);tickLogistics(s,.05);assert.equal(s.convoys[0].intake!.credit,0,'a repeated frame cannot start the next FIFO batch early');run(s,10);assert.equal(troops(s),400);assert.equal(s.convoys.length,0)
})
test('partly delivered cargo can split and reroute without duplicate troops or inherited unloading credit',()=>{
 let s=make();s.convoys.push(cargo());arrive(s);run(s,4);const initial=total(s)
 assert.equal(rerouteConvoy(s,'blue',800,'reinforce',2,{}, {amount:30,requestId:'batch-reroute-001'}),null)
 assert.deepEqual(s.convoys.map(c=>c.amount),[30,30]);assert.equal(s.convoys[1].intake,undefined);assert.equal(total(s),initial)
 s=JSON.parse(JSON.stringify(s));assert.equal(rerouteConvoy(s,'blue',800,'reinforce',2,{}, {amount:30,requestId:'batch-reroute-001'}),null)
 run(s,50);assert.equal(s.convoys.length,0);assert.equal(total(s),initial);assert.equal(troops(s),270)
})
test('a large wall-time step cannot flush a ten-second batch instantly',()=>{
 const s=make();s.convoys.push(cargo());arrive(s);s.time+=500;s.sectors.forEach(sec=>sec.game.time+=500);tickLogistics(s,500)
 assert.equal(troops(s),201);assert.equal(s.convoys[0].amount,99)
})
