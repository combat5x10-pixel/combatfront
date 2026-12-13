import test from 'node:test'
import assert from 'node:assert/strict'
import {sampleSerialization} from '../scripts/benchmark-serialization.mjs'

test('serialization retains all seven live-state samples and checks paired checkpoint costs',()=>{
 let time=0,index=-1,reads=0,heaps=0
 const collection=[100,1,1,1,1,1,1],serialization=[1,100,2,3,4,5,6]
 const state={get value(){reads++;time+=serialization[index];return 'unchanged'}}
 const result=sampleSerialization(state,{
  collect(){index++;time+=collection[index]},
  now:()=>time,
  heap(){heaps++;time+=50;return 1000+index},
 })
 assert.equal(reads,7)
 assert.equal(heaps,7)
 assert.equal(result.json,'{"value":"unchanged"}')
 assert.deepEqual(result.serializationSamples.map(s=>s.serializeMs),serialization)
 assert.deepEqual(result.serializationSamples.map(s=>s.gcMs),collection)
 assert.equal(result.serializeMs,4)
 assert.equal(result.gcMs,1)
 // Median paired cost is six, not the sum of the two independent medians.
 assert.equal(result.checkpointMs,6)
 assert.equal(result.liveHeapBytes,1003)
})

test('serialization uses the original object and preserves the exact output',()=>{
 const nested=Object.freeze({path:Object.freeze([{col:9,row:19}]),fraction:1/3})
 const state=Object.freeze({title:'Комбат — 731',nested,empty:undefined})
 const expected=JSON.stringify(state)
 let collected=0
 const result=sampleSerialization(state,{collect(){collected++},now:()=>0,heap:()=>10})
 assert.equal(collected,7)
 assert.equal(result.json,expected)
 assert.equal(state.nested,nested)
 assert.equal(result.serializationSamples.length,7)
 assert.ok(result.serializationSamples.every(s=>s.checkpointMs===0&&s.liveHeapBytes===10))
})

test('serialization fails clearly without an explicit garbage collector',()=>{
 assert.throws(()=>sampleSerialization({}, {collect:null}),/requires --expose-gc/)
})
