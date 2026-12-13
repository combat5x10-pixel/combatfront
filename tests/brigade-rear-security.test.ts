import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade} from '../src/game/brigade/model'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {rearSecurityPlan,rearSecurityAction} from '../src/game/brigade/rear-security'
import {emptyBriefing} from '../src/game/brigade/briefing'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {deployTroops,updateGameState} from '../src/core/mechanics/mechanic1/update'
import {armyStrength} from '../src/core/mechanics/mechanic1/army-strength'
import {enemyDefaults} from '../src/core/enemy-ai'
import {knownForce} from '../src/core/mechanics/mechanic1/terrain-experiment'
import type {Outpost,Column} from '../src/core/mechanics/mechanic1/game-types'
import type {Side} from '../src/core/types'
const post=(id:string,side:Side,x:number,y:number,troops:number):Outpost=>({id,side,x,y,troops,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
function fixture(side:Side){
 const s=createBrigade({count:3,seed:42,difficulty:'basic',officers:'ai',briefings:{[side]:emptyBriefing()}}),sec=s.sectors[1]
 sec.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)})
 const g=sec.game,y=(row:number)=>side==='blue'?row:19-row,enemy=side==='blue'?'red':'blue',gun=side==='blue'?g.blueArt:g.redArt
 gun.x=9;g.time=2.5
 sec.orders[side].attack={kind:'attack',from:{col:5,row:y(17)},to:{col:5,row:y(8)},percent:50,at:0,shape:'line'}
 return {s,sec,g,y,enemy}
}
for(const side of ['blue','red'] as const){
 test(`${side}: an observed rear breach recalls a marching assault on the normal decision clock`,()=>{
  const {s,sec,g,y,enemy}=fixture(side)
  for(const b of [...g.blueBases,...g.redBases])b.troops=0
  g.outposts=[post('lookout',side,1,y(13),1),post('raid',enemy,1,y(14),12),post('source',side,1,y(10),35)]
  assert.ok(deployTroops(g,1,y(10),5,y(8),side,100))
  g.outposts=g.outposts.filter(p=>p.troops>0)
  const marching=g.columns[0];marching.assaultMission={orderAt:0,target:{col:5,row:y(8)},troops:35}
  const before=armyStrength(g,side).total,order=structuredClone(sec.orders[side].attack)
  assert.equal(knownForce(g,side,g.outposts.find(p=>p.id==='raid')!),true)
  const action=tickBattalion(s,1,side)[0]
  assert.equal(action?.type,'redirect');assert.equal(action.payload.columnId,marching.id)
  assert.ok(side==='blue'?marching.ty>=14:marching.ty<=5)
  assert.equal(armyStrength(g,side).total,before)
  assert.deepEqual(sec.orders[side].attack,order);assert.equal(marching.assaultMission.orderAt,0)
  assert.deepEqual(tickBattalion(s,1,side),[],'recall consumes the same clock as every other order')
  const oldDistance=Math.abs(marching.x-marching.tx)+Math.abs(marching.y-marching.ty)
  for(let i=0;i<20;i++)updateGameState(g,.05,{baseRegeneration:false})
  const surviving=g.columns.find(p=>p.id===marching.id)
  assert.ok(!surviving||Math.abs(surviving.x-surviving.tx)+Math.abs(surviving.y-surviving.ty)<oldDistance,'accepted recall really moves through the engine')
 })
 test(`${side}: a forward stationary group returns instead of holding an obsolete attack goal`,()=>{
  const {s,sec,g,y,enemy}=fixture(side)
  for(const b of [...g.blueBases,...g.redBases])b.troops=0
  g.outposts=[post('lookout',side,1,y(13),1),post('raid',enemy,1,y(14),10),post('objective-holder',side,5,y(8),70)]
  const action=tickBattalion(s,1,side)[0]
  assert.equal(action?.type,'deploy');assert.equal(action.payload.fromY,y(8));assert.ok(side==='blue'?Number(action.payload.toY)>=14:Number(action.payload.toY)<=5)
  assert.ok(g.outposts.find(p=>p.id==='objective-holder')!.troops>=40,'bounded interception retains the main force')
 })
 test(`${side}: unseen enemy coordinates cannot change rear orders or memory`,()=>{
  const a=fixture(side),b=fixture(side)
  a.g.outposts=[post('hidden',a.enemy,0,a.y(10),15)];b.g.outposts=[post('hidden',b.enemy,9,b.y(10),15)]
  assert.equal(knownForce(a.g,side,a.g.outposts[0]),false);assert.equal(knownForce(b.g,side,b.g.outposts[0]),false)
  assert.deepEqual(tickBattalion(a.s,1,side),tickBattalion(b.s,1,side))
  assert.deepEqual(a.sec.rearSecurity?.[side]?.contacts,[])
 })
}

test('standing guards are proportional, held against later attacks, and do not cancel the attack',()=>{
 const {s,sec,g}=fixture('blue'),order=structuredClone(sec.orders.blue.attack)
 let offense=false
 for(let i=0;i<12;i++){
  g.time+=1;const action=tickBattalion(s,1,'blue')[0]
  if(action?.type==='deploy'&&action.payload.toY===8)offense=true
 }
 const guards=g.columns.filter(c=>c.ty>=14).reduce((n,c)=>n+c.troops,0)
 assert.ok(guards>=12&&guards<=25);assert.equal(offense,true);assert.deepEqual(sec.orders.blue.attack,order)
})

test('interception survives serialization, counts incoming defenders, preserves logistics and expires after lost contact',()=>{
 const {sec,g,y,enemy}=fixture('blue'),tuning=enemyDefaults('basic')
 g.outposts=[post('lookout','blue',1,13,1),post('raid',enemy,1,14,10)]
 let plan=rearSecurityPlan(sec,'blue',new Set(),tuning,false)
 const blocked=new Set(g.blueBases.map(b=>b.id))
 assert.equal(rearSecurityAction(sec,'blue',blocked,plan,true),null,'protected logistics cannot be reassigned')
 const action=rearSecurityAction(sec,'blue',new Set(),plan,true);assert.ok(action)
 const initial=g.columns.reduce((n,c)=>n+c.troops,0)
 Object.assign(sec,JSON.parse(JSON.stringify(sec)))
 for(let i=0;i<6;i++){sec.game.time+=1;plan=rearSecurityPlan(sec,'blue',new Set(),tuning,false);assert.equal(rearSecurityAction(sec,'blue',new Set(),plan,true),null)}
 assert.equal(sec.game.columns.reduce((n,c)=>n+c.troops,0),initial)
 const remembered=structuredClone(sec.rearSecurity!.blue!.contacts)
 sec.game.outposts=sec.game.outposts.filter(p=>p.id!=='lookout');sec.game.outposts.find(p=>p.id==='raid')!.x=9
 sec.game.time+=1;plan=rearSecurityPlan(sec,'blue',new Set(),tuning,false)
 assert.deepEqual(sec.rearSecurity!.blue!.contacts,remembered,'hidden movement cannot refresh a report')
 sec.game.outposts=sec.game.outposts.filter(p=>p.side==='blue');sec.game.time+=11
 assert.equal(rearSecurityPlan(sec,'blue',new Set(),tuning,false).threatened,false)
})

for(const side of ['blue','red'] as const)test(`${side}: a suppressed gun can recall a column when no nearby ready rescuers remain`,()=>{
 const {s,sec,g,y,enemy}=fixture(side)
 for(const b of [...g.blueBases,...g.redBases])b.troops=0
 const gun=side==='blue'?g.blueArt:g.redArt;gun.suppressed=true
 g.outposts=[post('lookout',side,9,y(17),1),post('raid',enemy,9,y(18),15),post('source',side,9,y(10),30)]
 assert.ok(deployTroops(g,9,y(10),5,y(8),side,100))
 const action=tickBattalion(s,1,side)[0]
 assert.equal(action?.type,'redirect');assert.ok(side==='blue'?Number(action.payload.toY)>=17:Number(action.payload.toY)<=2)
})

test('temporary interception preserves only the departed share of an assault and can resume after the report expires',()=>{
 const {sec,g,enemy}=fixture('blue'),tuning=enemyDefaults('basic')
 for(const b of [...g.blueBases,...g.redBases])b.troops=0
 const source=post('mixed','blue',5,8,100);source.assaultMission={orderAt:0,target:{col:5,row:8},troops:40}
 g.outposts=[source,post('lookout','blue',1,13,1),post('raid',enemy,1,14,10)]
 const plan=rearSecurityPlan(sec,'blue',new Set(),tuning,false)
 assert.ok(rearSecurityAction(sec,'blue',new Set(),plan,true))
 const diverted=g.columns[0]
 assert.ok(diverted.assaultMission);assert.ok(Math.abs(diverted.assaultMission.troops+source.assaultMission.troops-40)<1e-8)
 assert.ok(Math.abs(diverted.assaultMission.troops-diverted.troops*.4)<1e-8)
 g.outposts=g.outposts.filter(p=>p.side==='blue');g.time+=11
 const released=rearSecurityPlan(sec,'blue',new Set(),tuning,false)
 assert.equal(released.threatened,false);assert.equal(released.intercepts.length,0)
 assert.equal(diverted.assaultMission.orderAt,0,'the original mission remains available after rear protection releases it')
})
