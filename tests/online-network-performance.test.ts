import test from 'node:test'
import assert from 'node:assert/strict'
import {auth} from '../src/firebase/config'
import {hostedRuntime} from '../src/game/workshopRoomClient'
import {onCheckpoint} from '../src/firebase/sync'
import {createCapabilityCache} from '../src/firebase/capabilityCache'
import {checkpointFirebasePayload} from '../src/firebase/checkpointPayload'
import {createGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import {initGameState} from '../src/core/mechanics/mechanic1/init'

test('slow room reads stay shared until completion, then receive the full freshness window',async t=>{
  const previousUser=auth.currentUser,previousFetch=globalThis.fetch,clock=Date.now
  let now=1000,calls=0,complete!:(response:Response)=>void
  Date.now=()=>now
  Object.assign(auth,{currentUser:{uid:'slow-room-fixture',getIdToken:async()=> 'fixture-token'}})
  globalThis.fetch=async()=>{calls++;return new Promise<Response>(resolve=>complete=resolve)}
  try{
    const first=hostedRuntime('SABCDE')
    await Promise.resolve()
    now+=900
    assert.equal(hostedRuntime('SABCDE'),first)
    now+=900
    assert.equal(hostedRuntime('SABCDE'),first)
    assert.equal(calls,1,'a slow fetch is not repeated after the 800 ms freshness interval')
    complete(Response.json({status:'playing'}))
    assert.equal((await first)?.status,'playing')
    now+=799
    assert.equal(hostedRuntime('SABCDE'),first)
    now+=2
    const second=hostedRuntime('SABCDE')
    await Promise.resolve()
    assert.notEqual(second,first)
    assert.equal(calls,2)
    complete(Response.json({status:'finished'}))
    assert.equal((await second)?.status,'finished')
    t.diagnostic('Three readers over a 1.8 s slow response: 3 duplicate requests before, 1 shared request now.')
  }finally{Date.now=clock;globalThis.fetch=previousFetch;Object.assign(auth,{currentUser:previousUser})}
})

test('realtime checkpoint payload does not wait for the 1500 ms capability probe',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const cache=createCapabilityCache(()=>new Promise(()=>{}))
  const state=initGameState('blue'),checkpoint={tick:state.tick,state:createGameSnapshot(state),lastMoveKey:null,lastSideSeq:{blue:0,red:0},updatedAt:1}
  let probeSettled=false
  const probe=cache.ready().then(value=>{probeSettled=true;return value})
  const payload=checkpointFirebasePayload(checkpoint,cache.current())
  assert.equal(probeSettled,false,'the schema lookup is still pending when a valid payload is ready')
  assert.deepEqual(payload,checkpointFirebasePayload(checkpoint,false),'unknown capabilities use the existing compatible transport')
  t.mock.timers.tick(1499)
  await Promise.resolve()
  assert.equal(probeSettled,false)
  t.mock.timers.tick(1)
  assert.equal(await probe,false)
  t.diagnostic('The 1500 ms schema lookup is no longer a checkpoint publication dependency.')
})

test('known capabilities preserve full payloads; expiry and failures fall back safely',async()=>{
  const clock=Date.now
  let now=1000,calls=0,complete!:()=>void
  Date.now=()=>now
  const cache=createCapabilityCache(()=>{calls++;return new Promise<void>(resolve=>complete=resolve)})
  try{
    assert.equal(cache.current(),false)
    await Promise.resolve()
    assert.equal(calls,1)
    complete()
    assert.equal(await cache.ready(),true)
    assert.equal(cache.current(),true)
    const state=initGameState('blue'),checkpoint={tick:state.tick,state:createGameSnapshot(state),lastMoveKey:null,lastSideSeq:{blue:0,red:0},updatedAt:1}
    assert.deepEqual(checkpointFirebasePayload(checkpoint,cache.current()),checkpointFirebasePayload(checkpoint,true))
    now+=60000
    assert.equal(cache.current(),false,'expired schema is not optimistically trusted')
    await Promise.resolve()
    assert.equal(calls,2)
    complete()
    assert.equal(await cache.ready(),true)
    const denied=createCapabilityCache(async()=>{throw Error('permission denied')})
    assert.equal(denied.current(),false)
    assert.equal(await denied.ready(),false)
    assert.equal(denied.current(),false)
  }finally{Date.now=clock}
})

test('hosted checkpoint polling requests only newer ticks and keeps the original polling interval',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const previousUser=auth.currentUser,previousFetch=globalThis.fetch
  const state=initGameState('blue'),checkpoint={tick:0,state:createGameSnapshot(state),lastMoveKey:null,lastSideSeq:{blue:0,red:0},updatedAt:1}
  const next=structuredClone(checkpoint);next.tick=1;next.state.tick=1
  const paths:string[]=[],received:number[]=[]
  const responses=[checkpoint,null,next]
  Object.assign(auth,{currentUser:{uid:'checkpoint-fixture',getIdToken:async()=> 'fixture-token'}})
  globalThis.fetch=async path=>{paths.push(String(path));return Response.json(responses.shift()??null)}
  const stop=onCheckpoint('SABCDE',cp=>{if(cp)received.push(cp.tick)})
  const settle=()=>new Promise<void>(resolve=>setImmediate(resolve))
  try{
    await settle()
    assert.deepEqual(received,[0])
    t.mock.timers.tick(499);await settle()
    assert.equal(paths.length,1)
    t.mock.timers.tick(1);await settle()
    assert.deepEqual(received,[0],'unchanged state is not delivered or hydrated again')
    t.mock.timers.tick(500);await settle()
    assert.deepEqual(received,[0,1])
    assert.deepEqual(paths,['/api/workshop-rooms/SABCDE/checkpoint','/api/workshop-rooms/SABCDE/checkpoint?afterTick=0','/api/workshop-rooms/SABCDE/checkpoint?afterTick=0'])
  }finally{stop();globalThis.fetch=previousFetch;Object.assign(auth,{currentUser:previousUser})}
})
