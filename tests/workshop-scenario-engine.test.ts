import test from 'node:test'
import assert from 'node:assert/strict'
import {isBattleScenario,type BattleScenario} from '../src/core/scenario'
import {createMatchConfig,isSupportedMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import {reinforcementRemaining} from '../src/core/mechanics/mechanic1/battle-limits'
import {createGameSnapshot,hydrateGameSnapshot,isValidGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'

const preset:BattleScenario={version:1,mapId:'flat-v1',objective:'eliminate',placements:[{side:'blue',cell:174,troops:19},{side:'blue',cell:120,troops:12},{side:'red',cell:0,troops:6}],reserves:{blue:7,red:322}}
const config=(scenario=preset)=>({...createMatchConfig('flat-v1','blue',975),scenario})
const game=(scenario=preset)=>initGameState('blue',{match:config(scenario)})
test('scenario validates the entire map-scoped recipe and starts both peers with exact assignments and reserves',()=>{
 assert.ok(isSupportedMatchConfig(config()))
 for(const invalid of [{...preset,objective:'unknown'}, {...preset,objective:['eliminate']}, {...preset,mapId:'flat'}, {...preset,placements:[...preset.placements,preset.placements[0]]}, {...preset,timeLimitSeconds:5}, {...preset,objective:'timed'}, {...preset,placements:[{side:'blue',cell:200,troops:4}]}, {...preset,reserves:{red:1,blue:1e9}}])assert.equal(isBattleScenario(invalid),false)
 assert.equal(isSupportedMatchConfig({...config(),mapId:'valley-v1'}),false)
 const a=game(),b=initGameState('red',{match:config()})
 assert.deepEqual(a.blueBases,b.blueBases);assert.deepEqual(a.outposts,b.outposts)
 assert.deepEqual(a.blueBases.map(b=>b.troops),[19,0,0,0])
 assert.ok(a.redBases.every(b=>b.troops===0))
 assert.deepEqual(a.outposts.map(p=>[p.side,p.x,p.y,p.troops]),[['blue',0,12,12],['red',0,0,6]])
 assert.equal(reinforcementRemaining(a,'blue'),7)
 a.battleBudget!.used.red=321
 const snap=createGameSnapshot(a);assert.ok(isValidGameSnapshot(snap));assert.ok(hydrateGameSnapshot(b,snap,'red'));assert.equal(reinforcementRemaining(b,'red'),1)
 assert.equal(hydrateGameSnapshot(game({...preset,reserves:{blue:8,red:322}}),snap,'blue'),false)
 assert.equal(hydrateGameSnapshot(initGameState('blue',{match:createMatchConfig('flat-v1','blue',975)}),snap,'blue'),false)
 snap.battleBudget!.used.blue=8;assert.equal(isValidGameSnapshot(snap),false)
})
test('elimination counts remaining reinforcements; the gun alone cannot prevent defeat',()=>{
 const a=game({...preset,placements:[],reserves:{blue:0,red:0}})
 updateGameState(a,.05);assert.equal(a.winner,'draw');assert.equal(a.endReason,'eliminated')
 const b=game({...preset,placements:[{side:'blue',cell:174,troops:8}],reserves:{blue:0,red:1}})
 updateGameState(b,.05);assert.equal(b.winner,null)
 b.battleBudget!.used.red=1
 updateGameState(b,.05);assert.equal(b.winner,'blue');assert.equal(b.endReason,'eliminated')
})
test('timed objective survives gun loss and awards only deployed strength at deadline; equal counts draw',()=>{
 for(const quantity of [4,8]){
  const a=game({...preset,objective:'timed',timeLimitSeconds:2,reserves:{blue:0,red:100},placements:[{side:'blue',cell:174,troops:8},{side:'red',cell:24,troops:quantity}]})
  a.blueArt.hp=0;a.blueArt.neutralizedBy='shell'
  updateGameState(a,1);assert.equal(a.winner,null);updateGameState(a,4)
  assert.equal(a.time,2);assert.equal(a.winner,quantity===8?'draw':'blue');assert.equal(a.endReason,'time-limit')
  assert.ok(isValidGameSnapshot(createGameSnapshot(a)))
 }
})
test('capture-only objective lets a surviving army seize the weakened gun',()=>{
 const a=game({...preset,objective:'capture'})
 a.redArt.hp=1
 a.projectiles.push({id:'shell',side:'blue',x:a.redArt.x,y:a.redArt.y,tx:a.redArt.x,ty:a.redArt.y,targetType:'artillery',arrived:false,damage:7})
 updateGameState(a,.05);assert.equal(a.redArt.hp,1);assert.equal(a.winner,null);assert.equal(a.projectiles.length,0)
 a.redArt.hp=0;a.redArt.neutralizedBy='capture'
 updateGameState(a,.05);assert.equal(a.winner,'blue');assert.equal(a.endReason,'captured')
})
