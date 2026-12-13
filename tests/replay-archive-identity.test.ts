import test from 'node:test'
import assert from 'node:assert/strict'
import {replayArchiveIdentity} from '../src/game/replayArchiveIdentity'

test('archive identity distinguishes same-sized recordings with different orders and recording completeness',async()=>{
 const frames=[{seconds:0,forces:[]},{seconds:60,forces:[]}],events=[{seconds:1,percentage:50}]
 const complete=await replayArchiveIdentity(frames,events,{authoritative:true})
 assert.equal(complete,await replayArchiveIdentity(structuredClone(frames),structuredClone(events),{authoritative:true}))
 assert.notEqual(complete,await replayArchiveIdentity(frames,[{seconds:1,percentage:100}],{authoritative:true}))
 assert.notEqual(complete,await replayArchiveIdentity(frames,events,{authoritative:false}))
})

test('archive identity checks cancellation between records without changing the original data',async()=>{
 const frames=Array.from({length:100},(_,seconds)=>({seconds})),copy=structuredClone(frames);let checked=0
 await assert.rejects(()=>replayArchiveIdentity(frames,[],{},()=>{if(++checked===8)throw Error('paused')}),/paused/)
 assert.deepEqual(frames,copy)
})
