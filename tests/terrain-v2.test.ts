import assert from 'node:assert/strict'
import { test } from 'node:test'
import '../src/game/brigade/terrain'
import { MAP_CATALOG, getMapDefinition, registerBrigadeMap } from '../src/core/maps/catalog'
import type { MapDefinition } from '../src/core/maps/types'
import { explainLineOfSight, hasLineOfSight, getFieldTraversalInfo, getDirectDamageTakenMultiplier, getArtilleryDamageTakenMultiplier, getObservationRangeBonus, getHeightAttackMultiplier } from '../src/core/maps/terrain'
import { createMatchConfig } from '../src/core/match'
import { createFirebaseMatchConfig } from '../src/firebase/terrainConfig'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { updateGameState, fireArtillery } from '../src/core/mechanics/mechanic1/update'
import { troopsToTier } from '../src/core/mechanics/mechanic1/unit-tier'
import { groupProfile, fieldTraversal } from '../src/core/mechanics/mechanic1/terrain-experiment'
import { createGameSnapshot, hydrateGameSnapshot, isValidGameSnapshot } from '../src/core/mechanics/mechanic1/snapshot'
import { createReplayTracker, observeReplayState } from '../src/game/replayRecorder'
import { normalizeReplayRecording } from '../src/game/runtimeValidation'
import { replayFrameStateHash, replayContentChecksum } from '../src/game/replayChunks'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'
import type { ReplayRecording } from '../src/types'

function fixture(): MapDefinition {
  const map=structuredClone(getMapDefinition('brigade-8'))
  for(const cell of map.cells){
    cell.elevationM=100
    cell.layers={surface:'firm',vegetation:'none',structures:'none',road:'none',water:'none',passable:true,cover:'none',concealment:'none',observation:'normal',communications:'normal'}
    cell.effects={movement:1,directDamage:1,artilleryDamage:1,obstructionM:0,construction:1}
    delete cell.visual;delete cell.composition;delete cell.terrain;delete cell.road
  }
  map.edges=[]
  return map
}
function withMap(run:(map:MapDefinition)=>void){
  const original=getMapDefinition('brigade-8'),map=fixture()
  try {registerBrigadeMap(map);run(map)}finally{registerBrigadeMap(original)}
}
const post=(id:string,side:'blue'|'red',x:number,y:number,troops=100):Outpost=>({id,side,x,y,troops,ready:true,level:4,size:4,range:4,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
function game(version:1|2){return initGameState('blue',{match:{...createMatchConfig('brigade-8','blue',700),terrainRules:version,logisticsRules:undefined}})}

for(const [n,tier] of [[19,1],[20,2],[21,2],[49,2],[50,3],[51,3],[74,3],[75,4],[76,4],[99,4],[100,4],[101,4]] as const){
 test(`terrain audit size ${n}: tier ${tier}, no invented 100-unit bonus`,()=>{
  assert.equal(troopsToTier(n),tier);assert.equal(groupProfile(n).fireRange,tier)
  assert.equal(groupProfile(n).concealment,0)
 })
}

test('v2 uses the geometric position of an oblique blocker; v1 cache remains unchanged',()=>withMap(map=>{
 map.cells[1].effects!.obstructionM=18.1
 const from={col:0,row:0},to={col:4,row:2}
 assert.equal(hasLineOfSight(map.id,from,to,1),true)
 assert.equal(hasLineOfSight(map.id,from,to,2),false)
 assert.equal(hasLineOfSight(map.id,from,to),true)
 const blocked=explainLineOfSight(map.id,from,to,2)
 assert.deepEqual({col:blocked.blocker?.col,row:blocked.blocker?.row},{col:1,row:0})
 assert.ok(Math.abs(blocked.blocker!.rayHeightM-114.8)<1e-8)
}))

test('new base direct fire cannot pass an intervening ridge; archived version still reproduces old result',()=>withMap(map=>{
 for(let x=0;x<10;x++)map.cells[4*10+x].effects!.obstructionM=100
 const losses:number[]=[]
 for(const version of [1,2] as const){
  const s=game(version);s.outposts=[post('target','blue',4,5)];s.outposts[0].ready=false
  const recorder=createReplayTracker();observeReplayState(recorder,s)
  updateGameState(s,.05,{baseRegeneration:false})
  losses.push(100-s.outposts[0].troops)
  if(version===2){assert.ok(recorder.events.some(e=>e.type==='terrain-effect'&&e.terrain?.kind==='blocked'));assert.equal(s.stats.casualties.blue,0)}
 }
 assert.ok(losses[0]>0);assert.equal(losses[1],0)
}))

test('target cover applies to base return damage without changing authored coefficients',()=>withMap(map=>{
 for(const p of [{col:4,row:2},{col:5,row:2},{col:6,row:2},{col:5,row:3}])map.cells[p.row*10+p.col].effects!.directDamage=.7
 const losses:number[]=[]
 for(const version of [1,2] as const){
  const s=game(version);s.outposts=[post('attacker','blue',5,4)]
  updateGameState(s,.05,{baseRegeneration:false})
  losses.push(s.stats.casualties.red)
 }
 assert.ok(losses[0]>0);assert.ok(Math.abs(losses[1]/losses[0]-.7)<1e-8)
}))

test('artillery continues to arc across an optical blocker and applies separate artillery cover',()=>withMap(map=>{
 map.cells[5*10+4].effects!.artilleryDamage=.75
 for(let x=0;x<10;x++)map.cells[10*10+x].effects!.obstructionM=100
 const s=game(2);s.outposts=[post('target','red',4,5)];s.outposts[0].ready=false
 const tracker=createReplayTracker();observeReplayState(tracker,s)
 assert.equal(hasLineOfSight(map.id,{col:Math.round(s.blueArt.x),row:19},{col:4,row:5},2),false)
 assert.equal(fireArtillery(s,'blue',4,5),true)
 const raw=s.projectiles[0].damage
 for(let i=0;i<200&&s.projectiles.length;i++)updateGameState(s,.05,{baseRegeneration:false})
 assert.ok(Math.abs((100-s.outposts[0].troops)-raw*.75)<1e-8)
 const impact=tracker.events.find(e=>e.type==='terrain-effect'&&e.terrain?.kind==='artillery'&&e.targetId==='target')
 assert.ok(impact);assert.equal(impact.from,undefined);assert.equal(impact.terrain!.cover,.75)
 assert.equal(impact.terrain!.rawDamage,raw);assert.equal(impact.terrain!.adjustedDamage,raw*.75)
 assert.ok(Math.abs(impact.terrain!.actualDamage!-(100-s.outposts[0].troops))<1e-8)
 const normalized=normalizeReplayRecording({revision:2,authoritative:true,mapId:s.match.mapId,terrainRules:2,tickMs:50,durationSeconds:s.gameTime,blueNickname:'B',redNickname:'R',frames:[observeReplayState(tracker,s)],events:tracker.events})
 assert.deepEqual(normalized?.events?.find(e=>e.id===impact.id),impact)
}))

test('all maps retain existing layer factors and the exact existing field movement caps',()=>{
 const maps=[...MAP_CATALOG,getMapDefinition('highlands-v1'),...Array.from({length:9},(_,i)=>getMapDefinition(`brigade-${i}` as 'brigade-0'))]
 assert.equal(maps.length,15)
 for(const map of maps)for(let row=0;row<20;row++)for(let col=0;col<10;col++){
  const cell=map.cells[row*10+col]
  const direct=getDirectDamageTakenMultiplier(map.id,col,row),art=getArtilleryDamageTakenMultiplier(map.id,col,row)
  assert.ok(direct>=0&&direct<=1);assert.ok(art>=0&&art<=1)
  if(cell.effects){assert.equal(direct,cell.effects.directDamage);assert.equal(art,cell.effects.artilleryDamage)}
  if(col<9)for(const n of [7,8,19,20,21,49,50,51,74,75,76,99,100,101]){
   assert.deepEqual(fieldTraversal(map.id,{col,row},{col:col+1,row},n),getFieldTraversalInfo(map.id,{col,row},{col:col+1,row},n))
  }
 }
})

test('height attack and observation bonuses start at the existing 20 metre boundary',()=>withMap(map=>{
 for(const difference of [19,20,21]){
  map.cells[0].elevationM=100+difference
  assert.equal(getHeightAttackMultiplier(map.id,0,0,1,0),difference<20?1:1.15)
  assert.equal(getObservationRangeBonus(map.id,0,0,1,0),difference<20?0:1)
 }
}))

test('v1/v2 checkpoints and exact rule markers survive replay normalization and hashing',()=>withMap(()=>{
 for(const version of [1,2] as const){
  const s=game(version),snapshot=createGameSnapshot(s)
  assert.equal(isValidGameSnapshot(snapshot),true)
  const restored=game(2);assert.equal(hydrateGameSnapshot(restored,snapshot,'blue'),true)
  assert.equal(restored.match.terrainRules,version)
  const tracker=createReplayTracker(),frame=observeReplayState(tracker,s)
  frame.stateHash=replayFrameStateHash(frame)
  const recording:ReplayRecording={revision:2,authoritative:true,mapId:s.match.mapId,terrainRules:version,tickMs:50,durationSeconds:0,blueNickname:'B',redNickname:'R',frames:[frame],events:tracker.events}
  const normalized=normalizeReplayRecording(recording);assert.ok(normalized)
  assert.equal(normalized.terrainRules,version);assert.equal(normalized.frames[0].terrainRules,version)
  assert.equal(normalized.frames[0].stateHash,frame.stateHash)
  assert.equal(replayContentChecksum(normalized),replayContentChecksum(recording))
 }
 const s=game(1),frame=observeReplayState(createReplayTracker(),s);delete frame.terrainRules
 const historical=normalizeReplayRecording({revision:2,authoritative:true,mapId:s.match.mapId,tickMs:50,durationSeconds:0,blueNickname:'B',redNickname:'R',frames:[frame]})!
 assert.equal(historical.terrainRules,undefined);assert.equal(historical.frames[0].terrainRules,undefined)
}))

test('Firebase V1 capability never opts an online room into local v2 rules',()=>{
 for(const ready of [false,true]){
  const m=createFirebaseMatchConfig('flat-v1','blue',ready,12)
  assert.equal(m.terrainRules,ready?1:undefined);assert.equal(m.logisticsRules,undefined);assert.equal(m.academyCommanderId,undefined)
 }
 assert.equal(createMatchConfig('flat-v1','blue',12).terrainRules,2)
})
