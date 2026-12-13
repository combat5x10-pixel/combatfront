import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade} from '../src/game/brigade/model'
import {captureBrigadeFrame,recordBrigadeStep,brigadeFrameAt} from '../src/game/brigade/debrief'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {deployTroops,updateGameState} from '../src/core/mechanics/mechanic1/update'

function fixture(revision:0|1|2){
 const s=createBrigade({count:3,seed:731,difficulty:'exam',officers:'ai',...(revision?{defenseRules:revision}:{})},true)
 const g=s.sectors[1].game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',731)})
 const base=g.blueBases[0]
 assert.ok(deployTroops(g,base.x,base.y,1,10,'blue',50))
 return {s,g}
}
for(const revision of [0,1,2] as const)test(`recording revision${revision} preserves exact route identities and coordinates through JSON`,()=>{
 const {s}=fixture(revision)
 s.time=1
 const before=captureBrigadeFrame(s)
 recordBrigadeStep(s)
 const stored=s.recording!.frames.at(-1)!
 assert.equal(s.recording!.revision,revision===2?2:1)
 assert.equal(!!stored.pathCells,revision===2)
 assert.equal(!!stored.paths,revision!==2)
 const restored=JSON.parse(JSON.stringify(s.recording))
 const actual=brigadeFrameAt(restored,1)!
 assert.deepEqual(actual.paths,before.paths)
 assert.deepEqual(actual.forceIds,before.forceIds)
 assert.deepEqual(actual.forces,before.forces)
 assert.deepEqual(actual.orders,before.orders)
 if(revision===2)assert.ok(JSON.stringify(stored.pathCells).length<JSON.stringify(before.paths).length)
})
test('packed grid routes preserve interpolation and every 10 Hz frame',()=>{
 const a=fixture(1),b=fixture(2)
 for(let tick=0;tick<20;tick++){
  for(const {s,g} of [a,b]){updateGameState(g,.05,{baseRegeneration:false});s.time=g.time;recordBrigadeStep(s)}
 }
 assert.deepEqual(a.s.recording!.frames.map(f=>f.seconds),b.s.recording!.frames.map(f=>f.seconds))
 assert.ok(b.s.recording!.frames.length>=10)
 const restored=JSON.parse(JSON.stringify(b.s.recording))
 for(let t=.05;t<1;t+=.025){
  const old=brigadeFrameAt(a.s.recording!,t)!,current=brigadeFrameAt(restored,t)!
  assert.deepEqual(current.paths,old.paths)
  assert.deepEqual(current.forces,old.forces)
 }
})
test('non-grid path coordinates are retained without rounding or omission',()=>{
 const {s,g}=fixture(2)
 g.columns[0].path[0]={col:4.25,row:17}
 s.time=1;const expected=captureBrigadeFrame(s).paths;recordBrigadeStep(s)
 const stored=s.recording!.frames.at(-1)!
 assert.equal(stored.pathCells,undefined)
 assert.deepEqual(brigadeFrameAt(JSON.parse(JSON.stringify(s.recording)),1)!.paths,expected)
})

test('extended path cell metadata stays in the original representation',()=>{
 const {s,g}=fixture(2)
 ;(g.columns[0].path[0] as any).note='preserve'
 s.time=1;const expected=captureBrigadeFrame(s).paths;recordBrigadeStep(s)
 assert.equal(s.recording!.frames.at(-1)!.pathCells,undefined)
 assert.deepEqual(brigadeFrameAt(JSON.parse(JSON.stringify(s.recording)),1)!.paths,expected)
})

test('recording format upgrades atomically on the first compact nonempty route',()=>{
 const {s,g}=fixture(2)
 assert.equal(s.recording!.revision,1)
 assert.ok(s.recording!.frames.every(f=>!f.pathCells))
 s.time=1;recordBrigadeStep(s)
 assert.equal(s.recording!.revision,2)
 assert.ok(s.recording!.frames.at(-1)!.pathCells)
 g.columns=[];s.time=2;recordBrigadeStep(s)
 assert.equal(s.recording!.revision,2,'archive remains marked for every earlier compact frame')
 assert.equal(s.recording!.frames.at(-1)!.pathCells,undefined)
 assert.ok(s.recording!.frames.at(-1)!.paths,'empty frames retain their original representation')
 const restored=JSON.parse(JSON.stringify(s.recording))
 assert.ok(brigadeFrameAt(restored,1)!.paths![1])
})
