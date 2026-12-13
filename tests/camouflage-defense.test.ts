import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState,canSideObserveCell} from '../src/core/mechanics/mechanic1/update'
import {concealedSmallGroup,canEngage,knownForce,markFiring} from '../src/core/mechanics/mechanic1/terrain-experiment'
import {getMapCell,hasLineOfSight} from '../src/core/maps/terrain'
import {calcVisibleCells} from '../src/core/mechanics/mechanic1/render'
import {createGameSnapshot,hydrateGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import {createReplayTracker,observeReplayState} from '../src/game/replayRecorder'
import {splitReplayChunks,joinReplayChunks,replayChecksum} from '../src/game/replayChunks'
import type {ReplayRecording} from '../src/types'
import type {Outpost,GameState} from '../src/core/mechanics/mechanic1/game-types'
const post=(id:string,side:'blue'|'red',x:number,y:number,troops=7):Outpost=>({id,side,x,y,troops,ready:true,range:1,size:1,level:1,buildTimer:0,buildDuration:0,connected:false,withdrawalLocked:false})
const game=()=>initGameState('blue',{match:createMatchConfig('ravines-v1','blue',729)})
function cover(dx:number,dy:number){
 for(let y=5;y<14;y++)for(let x=1;x<9;x++){
  if(getMapCell('ravines-v1',x,y).layers.concealment==='none')continue
  if(hasLineOfSight('ravines-v1',{col:x,row:y},{col:x+dx,row:y+dy},2))return {x,y}
 }
 throw Error('No covered test position')
}
for(const side of ['blue','red'] as const)for(const [dx,dy] of [[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]])for(const troops of [8,30,300]){
 test(`hidden ${side} defender fires automatically toward ${dx},${dy} against ${troops}`,()=>{
  const s=game(),{x,y}=cover(dx,dy),defender=post('defender',side,x,y),enemy=post('enemy',side==='blue'?'red':'blue',x+dx,y+dy,troops)
  s.outposts=[defender,enemy]
  assert.equal(concealedSmallGroup(s,defender),true)
  assert.equal(knownForce(s,enemy.side,defender),false)
  assert.equal(canEngage(s,defender,enemy),true)
  updateGameState(s,.05,{baseRegeneration:false})
  assert.ok(enemy.troops<troops,'adjacent enemy takes damage without a player order')
  assert.equal(concealedSmallGroup(s,defender),false,'the shot exposes the defender')
  assert.equal(knownForce(s,enemy.side,defender),true)
 })
}
test('all covered neighbours support the ally being attacked, regardless of iteration order',()=>{
 for(const reverse of [false,true]){
  const s=game(),enemy=post('enemy','red',2,8,300),ally=post('ally','blue',3,8,30)
  const guards=[] as Outpost[]
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
   if(!dx&&!dy||dx===1&&dy===0)continue
   const g=post(`g:${dx}:${dy}`,'blue',2+dx,8+dy)
   s.outposts=[g,enemy,ally]
   if(concealedSmallGroup(s,g)&&hasLineOfSight(s.match.mapId,{col:g.x,row:g.y},{col:enemy.x,row:enemy.y},2))guards.push(g)
  }
  assert.ok(guards.length>=2)
  s.outposts=[...guards,ally,enemy];if(reverse)s.outposts.reverse()
  updateGameState(s,.05,{baseRegeneration:false})
  for(const g of guards)assert.ok(s.fieldIntel?.signatures.some(f=>f.key===g.id&&!f.reason),`${g.id} must fire`)
  assert.ok(ally.troops<30);assert.ok(enemy.troops<300)
 }
})
test('camouflage still protects undiscovered targets and does not grant distant fire',()=>{
 const s=game(),defender=post('defender','blue',2,8),enemy=post('enemy','red',2,9)
 s.outposts=[defender,enemy]
 assert.ok(concealedSmallGroup(s,enemy));assert.equal(canEngage(s,defender,enemy),false)
 enemy.troops=30;enemy.y=11
 assert.equal(canEngage(s,defender,enemy),false)
})
test('automatic defensive fire survives host checkpoint restoration deterministically',()=>{
 const a=game();a.outposts=[post('guard','blue',2,8),post('enemy','red',1,8,300)]
 const b=game();assert.equal(hydrateGameSnapshot(b,createGameSnapshot(a),'blue'),true)
 for(let i=0;i<30;i++){updateGameState(a,.05);updateGameState(b,.05)}
 assert.deepEqual(createGameSnapshot(a),createGameSnapshot(b))
})
function compareVisibility(s:GameState){
 for(const side of ['blue','red'] as const){
  const actual=calcVisibleCells(s,side),expected=new Set<string>()
  for(let y=0;y<20;y++)for(let x=0;x<10;x++)if(canSideObserveCell(s,side,x,y))expected.add(`${x},${y}`)
  assert.deepEqual(actual,expected)
 }
}
test('observer footprint caching matches canonical visibility after same-tick changes on every map',()=>{
 for(const mapId of ['flat-v1','valley-v1','highlands-v1','mining-v1','floodplain-v1','ravines-v1'] as const)for(const terrainRules of [undefined,1,2] as const){
  const s=initGameState('blue',{match:{...createMatchConfig(mapId,'blue',729),terrainRules}})
  s.outposts=Array.from({length:30},(_,i)=>post(`p:${i}`,i%2?'blue':'red',(i*7)%10,4+Math.floor(i/3),i%3?7:30))
  compareVisibility(s)
  s.outposts[1].x+=.2;compareVisibility(s)
  s.outposts[1].ready=false;s.outposts[2].range=3;compareVisibility(s)
  s.outposts[3].troops=0;markFiring(s,s.outposts[4]);compareVisibility(s)
  s.time+=4;s.outposts.splice(5,1);compareVisibility(s)
  s.blueArt.x+=2;s.redArt.hp=0;compareVisibility(s)
  s.columns.push({id:'moving',side:'blue',x:2.51,y:9,tx:7,ty:9,troops:7,path:[],pathIndex:0,arrived:false,terrainExposure:1,connected:false,engagement:null,disengagingFromContactIds:[]});compareVisibility(s)
  s.columns[0].x+=.5;compareVisibility(s);s.columns[0].arrived=true;compareVisibility(s)
 }
})

for(const side of ['blue','red'] as const){
 test(`unready ${side} defender does not fire before construction completes`,()=>{
  const s=game(),{x,y}=cover(1,0),defender=post('guard',side,x,y),enemy=post('enemy',side==='blue'?'red':'blue',x+1,y,30)
  defender.ready=false;defender.buildTimer=10;defender.buildDuration=10;s.outposts=[defender,enemy];s.blueBases=[];s.redBases=[]
  updateGameState(s,.05,{baseRegeneration:false})
  assert.equal(enemy.troops,30);assert.equal(defender.ready,false)
  assert.equal(s.fieldIntel?.signatures.some(item=>item.key==='guard'&&!item.reason),false)
  defender.buildTimer=.01;updateGameState(s,.05,{baseRegeneration:false})
  assert.equal(defender.ready,true);assert.ok(enemy.troops<30)
 })
 test(`${side} hidden defensive fire and losses survive replay chunk storage`,()=>{
  const s=initGameState(side,{match:createMatchConfig('ravines-v1',side,729)}),{x,y}=cover(1,0)
  s.outposts=[post('guard',side,x,y),post('enemy',side==='blue'?'red':'blue',x+1,y,30)]
  const tracker=createReplayTracker(),frames=[observeReplayState(tracker,s)]
  for(let tick=0;tick<20;tick++){updateGameState(s,.05,{baseRegeneration:false});frames.push(observeReplayState(tracker,s))}
  const replay:ReplayRecording={revision:2,authoritative:true,mapId:s.match.mapId,terrainRules:s.match.terrainRules,tickMs:50,durationSeconds:s.gameTime,blueNickname:'blue',redNickname:'red',frames,events:tracker.events}
  const chunks=JSON.parse(JSON.stringify(splitReplayChunks(replay,7,'camouflage-test')))
  const restored=joinReplayChunks(chunks)
  assert.equal(replayChecksum(restored),replayChecksum({frames,events:tracker.events}))
  assert.ok(restored.frames.at(-1)!.forces.find(force=>force.id==='enemy')!.troops<30)
  assert.ok(restored.events.some(event=>event.type==='terrain-effect'&&event.entityId==='guard'&&event.targetId==='enemy'&&event.terrain?.kind==='direct'))
 })
}
