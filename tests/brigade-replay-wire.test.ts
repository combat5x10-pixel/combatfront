import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade,tickBrigade,applyBrigadeCommand} from '../src/game/brigade/model'
import {brigadeSpeedChoices} from '../src/game/brigade/speed'
import {recordingSnapshot} from '../src/game/brigade/replay-network'
import {packBrigadeFrames,unpackBrigadeFrames} from '../src/game/brigade/replay-wire'
import {compactBrigadeSnapshot,restoreBrigadeSnapshot} from '../src/game/brigade/snapshot'
const wire=<T>(value:T):T=>JSON.parse(JSON.stringify(value))

for(const gameSpeed of brigadeSpeedChoices)test(`${gameSpeed}×: self-contained replay deltas preserve every live frame and engine continuation`,t=>{
 const state=createBrigade({count:9,seed:731,difficulty:'exam',officers:'people',startingSectorTroops:300,startingReserve:1500,gameSpeed})
 assert.equal(applyBrigadeCommand(state,{side:'blue',sector:-1},{type:'rear',from:4,to:8,amount:50}),null)
 for(let tick=0;tick<600;tick++)tickBrigade(state,.05)
 state.recording!.persistedThrough=state.time-1.2
 const live={...state,recording:recordingSnapshot(state.recording,true)}
 const full=compactBrigadeSnapshot(live),packed=compactBrigadeSnapshot(live,state.config,true)
 const fullBytes=Buffer.byteLength(JSON.stringify(full)),packedBytes=Buffer.byteLength(JSON.stringify(packed))
 assert.ok(packedBytes<fullBytes*.8,`expected material reduction: ${packedBytes}/${fullBytes}`)
 const restored=restoreBrigadeSnapshot(wire(packed),state.config)!
 assert.deepEqual(restored,wire(live));assert.deepEqual(restoreBrigadeSnapshot(wire(full),state.config),wire(live))
 assert.deepEqual(compactBrigadeSnapshot(restored,state.config),wire(full),'older compact clients still receive ordinary frame arrays')
 assert.equal(restored.config.gameSpeed??1,gameSpeed);assert.equal(restored.recording!.config.gameSpeed??1,gameSpeed)
 assert.equal(restored.config.speedRules,gameSpeed===1?undefined:2);assert.equal(restored.recording!.config.speedRules,restored.config.speedRules)
 for(let i=0;i<40;i++){tickBrigade(restored,.05);tickBrigade(live,.05)}
 assert.deepEqual(wire(restored),wire(live),'transport does not change resumed simulation')
 t.diagnostic(JSON.stringify({fullBytes,packedBytes,reductionPercent:(1-packedBytes/fullBytes)*100,frames:live.recording!.frames.length}))
})

test('frame deltas preserve removed fields, same-tick boundary replacement, and independent windows',()=>{
 const frames:any[]=[{seconds:0,packedForces:['x'.repeat(1000)],reserve:[[10]],paths:[{a:[{col:1,row:2}]}]},
 {seconds:.1,packedForces:['x'.repeat(1000)],reserve:[[10]]},
 {seconds:.1,packedForces:['x'.repeat(1000)],reserve:[[9]]},
 {seconds:.2,packedForces:['x'.repeat(1000)],reserve:[[8]],paths:[]}]
 const packed=wire(packBrigadeFrames(frames))
 assert.ok(!Array.isArray(packed))
 assert.deepEqual(unpackBrigadeFrames(packed),frames)
 assert.deepEqual(unpackBrigadeFrames(wire(packBrigadeFrames(frames.slice(2)))),frames.slice(2))
 assert.equal(Object.hasOwn(unpackBrigadeFrames(packed)![1],'paths'),false)
 assert.deepEqual(unpackBrigadeFrames(wire(frames)),frames,'legacy block remains readable')
})

test('malformed deltas and unbounded expansion are rejected without prototype mutation',()=>{
 const first=[0,{seconds:0,values:[1]}]
 for(const rows of [ [first,[1,JSON.parse('{"__proto__":[0,{"polluted":true}]}'),[]]], [first,[1,{},['constructor']]], [first,[2,100,[]]], [first,[0,{seconds:-1}]], [first,[1,{values:[2,3,[[2,[0,9]]]]},[]]], [[1,{},[]]] ]){
  assert.equal(unpackBrigadeFrames({format:'brigade-frames-v1',rows}),null)
 }
 assert.equal(({} as any).polluted,undefined)
 assert.equal(unpackBrigadeFrames({format:'future',rows:[]}),null)
 assert.equal(unpackBrigadeFrames({format:'brigade-frames-v1',rows:[[0,{seconds:0,padding:'x'.repeat(5000000)}],[1,{seconds:[0,1]},[]]]}),null)
 const config:any={count:9};assert.equal(restoreBrigadeSnapshot({recording:{frames:{format:'future'}}},config),null)
})
