import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createBrigade,tickBrigade,applyBrigadeCommand,type BrigadeState,type BrigadeConfig} from '../src/game/brigade/model'
import {brigadeGameSpeed,brigadeReserveSpeed,brigadeSpeedChoices} from '../src/game/brigade/speed'
import {brigadeRoadOptions} from '../src/game/brigade/road-logistics'
import {prepareConvoy,tickLogistics,convoyPoint,type RoadConvoy} from '../src/game/brigade/logistics'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {deployTroops,fireArtillery} from '../src/core/mechanics/mechanic1/update'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
import {compactBrigadeSnapshot,restoreBrigadeSnapshot} from '../src/game/brigade/snapshot'

const config={count:9 as const,seed:731,difficulty:'exam' as const,officers:'people' as const,startingSectorTroops:300 as const,startingReserve:1500 as const}
const close=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} != ${expected}`)
const humans=(s:BrigadeState)=>new Set(s.sectors.flatMap((_,i)=>[`blue:${i}`,`red:${i}`]))
const advance=(s:BrigadeState,seconds:number)=>{const seats=humans(s);for(let i=0;i<Math.round(seconds/.05);i++)tickBrigade(s,.05,seats,[])}
const post=(id:string,x:number,y:number,ready=true):Outpost=>({id,side:'blue',x,y,troops:100,level:4,range:4,size:4,ready,buildTimer:ready?0:10,buildDuration:10,connected:true,withdrawalLocked:false})

test('default and explicit 1× retain the published state and recording hash',t=>{
 t.mock.method(Date,'now',()=>1700000000000)
 for(const extra of [{},{gameSpeed:1 as const},{gameSpeed:undefined}]){
  const state=createBrigade({...config,...extra})
  // Replay the published controller without the later opt-in defense policy.
  assert.equal(state.config.defenseRules,2)
  delete state.config.defenseRules;delete state.recording!.config.defenseRules
  assert.equal(Object.hasOwn(state.config,'gameSpeed'),false)
  assert.equal(Object.hasOwn(state.recording!.config,'gameSpeed'),false)
  assert.equal(applyBrigadeCommand(state,{side:'blue',sector:-1},{type:'rear',from:4,to:8,amount:50}),null)
  for(let i=0;i<240;i++)tickBrigade(state,.05)
  // Captured from published v199 before adding the speed setting.
  assert.equal(createHash('sha256').update(JSON.stringify(state)).digest('hex'),'ed4566f2e2eac15776676e85fb577d123b7a1f91b112cc7ff30e5a2be8b617c0')
 }
})

test('unsupported local speed values cannot create a battle or advance its clock',()=>{
 for(const gameSpeed of [0,-1,.1,2,NaN,Infinity,'0.5',null]){
  assert.throws(()=>createBrigade({...config,gameSpeed} as BrigadeConfig),/Неверная скорость игры/)
  const state=createBrigade(config);(state.config as any).gameSpeed=gameSpeed
  assert.throws(()=>tickBrigade(state,.05,humans(state),[]),/Неверная скорость игры/)
  assert.equal(state.time,0)
 }
})

test('tactical movement, construction, reload and capture share the selected real-time pace',()=>{
 const samples=brigadeSpeedChoices.map(gameSpeed=>{
  const s=createBrigade({...config,gameSpeed}),g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',731)})
  s.sectors[0].game=g
  for(const base of [...g.blueBases,...g.redBases])base.troops=0
  Object.assign(g.blueBases[0],{x:2,y:18,troops:100})
  Object.assign(g.redArt,{x:8,y:0})
  g.outposts=[post('capture',8,1),post('construction',5,15,false)]
  g.blueArtReload=10;g.redArtReload=10
  assert.ok(deployTroops(g,2,18,2,12,'blue',50))
  const initialY=g.columns[0].y,initialHp=g.redArt.hp
  // Stay within one terrain segment: crossing a grid waypoint also exercises
  // the existing arrival snap and must not be mistaken for a speed multiplier.
  advance(s,.2)
  close(s.time,.2*gameSpeed);close(g.time,.2*gameSpeed)
  assert.equal(s.tick,4);assert.equal(g.tick,4)
  return {gameSpeed,moved:initialY-g.columns[0].y,reloaded:10-g.blueArtReload,built:10-g.outposts.find(p=>p.id==='construction')!.buildTimer,captured:initialHp-g.redArt.hp}
 })
 for(const row of samples)for(const metric of ['moved','reloaded','built','captured'] as const){
  assert.ok(samples[0][metric]>0,`${metric} fixture must exercise the mechanic`)
  close(row[metric],samples[0][metric]*row.gameSpeed)
 }
})

test('all road convoy kinds use 1 / .9 / .75 real-time speed with matching saved ETA',()=>{
 const samples=brigadeSpeedChoices.map(gameSpeed=>{
  const s=createBrigade({...config,gameSpeed}),opt=brigadeRoadOptions(s)
  for(const [index,kind] of (['rear','reinforce','withdraw','neighbor'] as const).entries()){
   const c:RoadConvoy={id:1000+index,side:'blue',from:4,to:5,amount:10,elapsed:0,duration:1,kind,exit:{col:9,row:16},entry:{col:0,row:16}}
   prepareConvoy(s,c,opt);assert.ok(c.route?.length,`${kind} must have a physical route`);s.convoys.push(c)
  }
  const before=s.convoys.map(c=>({kind:c.kind,duration:c.duration,route:c.route}))
  advance(s,.5)
  return {gameSpeed,before,after:s.convoys}
 })
 for(const row of samples)for(let i=0;i<4;i++){
  const normal=samples[0],base=normal.before[i],c=row.after[i],reserveSpeed=brigadeReserveSpeed({gameSpeed:row.gameSpeed,...(row.gameSpeed===1?{}:{speedRules:2})})
  assert.deepEqual(row.before[i].route,base.route,'speed cannot change the road geometry')
  close(c.duration/row.gameSpeed,base.duration/reserveSpeed)
  close(c.elapsed/c.duration,(normal.after[i].elapsed/base.duration)*reserveSpeed)
  close((c.duration-c.elapsed)/row.gameSpeed,(base.duration-.5*reserveSpeed)/reserveSpeed)
 }
})

test('multi-cell infantry routes remain within ten percent of proportional arrival time',t=>{
 // The established engine snaps within .06 cell and advances one waypoint per
 // tick. Smaller substeps reduce that grid overhead, while preserving 1× rules.
 const results=[]
 for(const [x,y,tx,ty] of [[2,18,2,12],[2,18,2,6],[2,10,8,10]]){
  const times=brigadeSpeedChoices.map(gameSpeed=>{
   const s=createBrigade({...config,count:3,gameSpeed}),g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',731)})
   s.sectors[0].game=g
   for(const base of [...g.blueBases,...g.redBases])base.troops=0
   Object.assign(g.blueBases[0],{x,y,troops:100})
   assert.ok(deployTroops(g,x,y,tx,ty,'blue',50))
   const seats=humans(s);let ticks=0
   while(g.columns.some(c=>!c.arrived)&&ticks<2000){tickBrigade(s,.05,seats,[]);ticks++}
   assert.ok(ticks<2000,'the routed troops must actually arrive')
   return ticks*.05
  })
  for(let i=1;i<times.length;i++)assert.ok(Math.abs(times[i]-times[0]/brigadeSpeedChoices[i])/(times[0]/brigadeSpeedChoices[i])<.1)
  results.push({route:[x,y,tx,ty],wallSeconds:times})
 }
 t.diagnostic(JSON.stringify(results))
})

for(const gameSpeed of brigadeSpeedChoices)test(`${gameSpeed}×: reserve arrival queue unloads on the tactical clock and paused roads stay still`,()=>{
 const s=createBrigade({...config,gameSpeed})
 for(const sec of s.sectors)sec.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',731)})
 const g=s.sectors[4].game,initial=g.blueBases.reduce((n,b)=>n+b.troops,0)
 s.convoys.push({id:900,side:'blue',from:4,to:4,kind:'reinforce',amount:100,elapsed:2,duration:2,route:[{x:0,y:0},{x:1,y:1}]})
 tickLogistics(s,0,brigadeRoadOptions(s))
 assert.equal(applyBrigadeCommand(s,{side:'blue',sector:-1},{type:'rear',from:4,to:8,amount:20}),null)
 const moving=s.convoys.at(-1)!;moving.paused=true;const point=convoyPoint(moving)
 advance(s,4)
 close(g.blueBases.reduce((n,b)=>n+b.troops,0)-initial,40*gameSpeed)
 assert.deepEqual(convoyPoint(moving),point)
 assert.ok(s.logisticsArrivals!.every(a=>a.time<=s.time))
 assert.ok(s.convoys[0].intake!.at<=g.time)
})

test('long frame pauses clamp before applying slow mode instead of advancing the battle',()=>{
 for(const gameSpeed of brigadeSpeedChoices){
  const s=createBrigade({...config,gameSpeed});tickBrigade(s,10,humans(s),[])
  close(s.time,.1*gameSpeed);close(s.sectors[0].game.time,.1*gameSpeed)
  close(brigadeGameSpeed(s.config),gameSpeed)
 }
})


test('new slow battles use revised rules while old quarter-speed saves remain readable',()=>{
 for(const gameSpeed of brigadeSpeedChoices){
  const state=createBrigade({...config,gameSpeed})
  assert.equal(state.config.speedRules,gameSpeed===1?undefined:2)
 }
 assert.throws(()=>createBrigade({...config,gameSpeed:.25}),/Неверная скорость игры/)
 for(const speedRules of [0,1,3,null,'2'])assert.throws(()=>createBrigade({...config,gameSpeed:.5,speedRules} as any),/Неверная скорость игры/)
 for(const gameSpeed of [.5,.25] as const){
  const savedConfig={...createBrigade(config).config,gameSpeed}
  const old=createBrigade(savedConfig,true)
  assert.equal(old.config.speedRules,undefined)
  advance(old,.2);close(old.time,.2*gameSpeed)
 }
 for(const savedConfig of [{...config,gameSpeed:.75},{...config,gameSpeed:.25,speedRules:2}]){
  assert.throws(()=>createBrigade(savedConfig as any,true),/Неверная скорость игры/)
 }
})

function shellBattle(gameSpeed:1|.75|.5|.25,side:'blue'|'red',legacy=false){
 const base=createBrigade({...config,count:3}).config
 const state=createBrigade({...base,gameSpeed},legacy)
 const game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',731)})
 state.sectors[0].game=game
 for(const base of [...game.blueBases,...game.redBases])base.troops=0
 const x=side==='blue'?2:7,y=side==='blue'?18:1,ty=side==='blue'?8:11
 Object.assign(side==='blue'?game.blueArt:game.redArt,{x,y})
 game.outposts=[{...post('shell-target',x,ty),side:side==='blue'?'red':'blue'}]
 game.blueArtReload=0;game.redArtReload=0
 assert.ok(fireArtillery(game,side,x,ty,'speed-flight-test'))
 return {state,game}
}

for(const side of ['blue','red'] as const)test(`${side}: battalion shell flight and impact keep 1× wall time while reload follows game speed`,()=>{
 const samples=brigadeSpeedChoices.map(gameSpeed=>{
  const {state,game}=shellBattle(gameSpeed,side)
  advance(state,.5)
  assert.equal(game.projectiles.length,1)
  const position={x:game.projectiles[0].x,y:game.projectiles[0].y}
  const checkpoint=compactBrigadeSnapshot(state,state.config,true)
  const restored=restoreBrigadeSnapshot(JSON.parse(JSON.stringify(checkpoint)),state.config)!
  assert.equal(restored.config.speedRules,state.config.speedRules)
  let ticks=10
  while(game.projectiles.length&&ticks<100){
   tickBrigade(state,.05,humans(state),[]);tickBrigade(restored,.05,humans(restored),[]);ticks++
  }
  assert.ok(ticks<100,'the shot must actually resolve')
  assert.deepEqual(JSON.parse(JSON.stringify(restored)),JSON.parse(JSON.stringify(state)),'mid-flight reconnect must preserve the clock and hit')
  const damage=100-game.outposts[0].troops
  assert.ok(damage>0)
  close(side==='blue'?game.blueArtReload:game.redArtReload,8-ticks*.05*gameSpeed)
  return {position,wallSeconds:ticks*.05,damage}
 })
 for(const sample of samples)assert.deepEqual(sample,samples[0],'new slow modes must keep projectile flight, arrival and damage unchanged')
 const current=shellBattle(.5,side),legacy=shellBattle(.5,side,true)
 advance(current.state,.5);advance(legacy.state,.5)
 const from=side==='blue'?18:1
 close(Math.abs(current.game.projectiles[0].y-from),2*Math.abs(legacy.game.projectiles[0].y-from))
})

for(const gameSpeed of [.5,.25] as const)test(`legacy ${gameSpeed}× shells retain their old slower flight after restore`,()=>{
 const {state,game}=shellBattle(gameSpeed,'blue',true)
 advance(state,.5)
 close(18-game.projectiles[0].y,3*gameSpeed)
 const restored=restoreBrigadeSnapshot(JSON.parse(JSON.stringify(compactBrigadeSnapshot(state,state.config,true))),state.config)!
 assert.equal(restored.config.speedRules,undefined)
 for(let i=0;i<20;i++){tickBrigade(state,.05,humans(state),[]);tickBrigade(restored,.05,humans(restored),[])}
 assert.deepEqual(JSON.parse(JSON.stringify(restored)),JSON.parse(JSON.stringify(state)))
})
