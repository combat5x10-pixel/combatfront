import test from 'node:test'
import assert from 'node:assert/strict'
import { createBrigade } from '../src/game/brigade/model'
import { recordingSnapshot } from '../src/game/brigade/replay-network'
import type { BrigadeEvent } from '../src/game/brigade/debrief'

function recording() {
  const r = createBrigade({ count: 9, seed: 872, difficulty: 'basic', officers: 'ai' }).recording!
  const frame = structuredClone(r.frames[0])
  r.frames = Array.from({ length: 61 }, (_, i) => ({ ...structuredClone(frame), seconds: i / 10 }))
  r.events = Array.from({ length: 61 }, (_, i): BrigadeEvent => ({
    id: i + 1, seconds: i / 10, sector: 0, side: 'blue', kind: 'signal', actor: 'battalion',
    action: 'critical', label: `Приказ ${i + 1}`,
  }))
  r.durationSeconds = 6
  r.sequence = r.events.length
  return r
}

test('a live checkpoint retains the full unacknowledged replay when no archive upload has completed', () => {
  const r = recording(), snapshot = recordingSnapshot(r, true)!
  assert.deepEqual(snapshot.frames, r.frames)
  assert.deepEqual(snapshot.events, r.events)
  assert.equal(snapshot.persistedThrough, undefined)
  // Existing callers can still request the old compact, acknowledged window.
  assert.equal(recordingSnapshot(r)!.frames.length, 2)
  assert.equal(recordingSnapshot(r)!.events.length, 30)
})

test('live checkpoints retain replaceable acknowledgement boundary frames and commands', () => {
  const r = recording()
  r.persistedThrough = 2
  r.replayBlocks = ['acknowledged-block']
  const previousBoundary = structuredClone(r.frames[20])
  r.frames[20] = { ...r.frames[20], reserve: [[41], [17]] }
  r.events[20] = { ...r.events[20], action: 'normal', label: 'Приказ в том же такте' }
  const snapshot = recordingSnapshot(r, true)!
  assert.equal(snapshot.frames[0].seconds, 2)
  assert.equal(snapshot.events[0].seconds, 1)
  assert.deepEqual(snapshot.frames[0].reserve, [[41], [17]])
  assert.equal(snapshot.events.find(e=>e.seconds===2)!.action, 'normal')
  // Reconnection overlays the pending boundary over the earlier archived copy.
  const restored = new Map(r.frames.slice(0, 21).map(f => [f.seconds, f]))
  restored.set(2, previousBoundary)
  for (const frame of snapshot.frames) restored.set(frame.seconds, frame)
  assert.deepEqual([...restored.values()], r.frames)
  // A later acknowledgement must not change an already prepared checkpoint.
  r.persistedThrough = 6
  r.replayBlocks.push('later-block')
  assert.equal(snapshot.persistedThrough, 2)
  assert.deepEqual(snapshot.replayBlocks, ['acknowledged-block'])
  assert.equal(snapshot.frames.length, 41)
})

test('pending replay windows seed inherited supply channels without modifying the archive or full recording', () => {
  const r = recording()
  r.supplyChannelsVersion = 1
  r.persistedThrough = 2
  for (const frame of r.frames) delete frame.supplyChannels
  r.frames[0].supplyChannels = [[{ id: 'initial', side: 'blue', open: true, blockedBy: [] }]]
  r.frames[10].supplyChannels = [[{ id: 'latest', side: 'blue', open: false, blockedBy: ['column-1'] }]]
  const snapshot = recordingSnapshot(r, true)!
  assert.equal(snapshot.frames[0].seconds, 2)
  assert.deepEqual(snapshot.frames[0].supplyChannels, r.frames[10].supplyChannels)
  assert.equal(r.frames[20].supplyChannels, undefined)
  snapshot.frames[0].supplyChannels![0][0].blockedBy.push('local-change')
  assert.deepEqual(r.frames[10].supplyChannels![0][0].blockedBy, ['column-1'])
  // If all history is acknowledged, keep the two-frame reconnect window.
  r.persistedThrough = 6
  assert.deepEqual(recordingSnapshot(r, true)!.frames.map(f => f.seconds), [5.9, 6])
})

test('lost replay reply retries the same immutable object and only a confirmed receipt advances history',async t=>{
 const {publishReplayBlocks}=await import('../src/game/brigade/replay-network')
 const {auth}=await import('../src/firebase/config')
 const oldUser=auth.currentUser,oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch;Object.assign(auth,{currentUser:oldUser})})
 Object.assign(auth,{currentUser:{uid:'replay-retry-host',getIdToken:async()=> 'replay-retry-host'}})
 const r=recording();r.frames=r.frames.slice(0,4);r.events=r.events.slice(0,4);r.durationSeconds=.3
 const sent:any[]=[],objects=new Map();let loseReply=true,confirm=true
 globalThis.fetch=async(_input:any,options:any)=>{
  const body=JSON.parse(options.body);sent.push(body);objects.set(body.key,body)
  if(loseReply){loseReply=false;throw Error('response lost after durable storage')}
  return Response.json({saved:confirm})
 }
 await assert.rejects(publishReplayBlocks('BABCDE',r),/Не удалось связаться/)
 assert.equal(r.persistedThrough,undefined);assert.deepEqual(r.replayBlocks,[])
 await publishReplayBlocks('BABCDE',r)
 assert.equal(sent[0].key,sent[1].key);assert.equal(objects.size,1)
 assert.equal(r.persistedThrough,.3);assert.deepEqual(r.replayBlocks,[sent[0].key])
 // The boundary remains replaceable at the same tick; its changed content gets
 // a different immutable key, and a false acknowledgement must not accept it.
 r.frames[3]={...r.frames[3],reserve:[[99]]};confirm=false
 await assert.rejects(publishReplayBlocks('BABCDE',r),/не подтвердил/)
 assert.equal(r.replayBlocks.length,1)
 confirm=true;await publishReplayBlocks('BABCDE',r)
 assert.equal(r.replayBlocks.length,2);assert.notEqual(r.replayBlocks[0],r.replayBlocks[1])
 const before=sent.length;await publishReplayBlocks('BABCDE',r)
 assert.equal(sent.length,before,'confirmed identical boundary needs no new upload')
 const switched=publishReplayBlocks('BABCDE',r)
 Object.assign(auth,{currentUser:{uid:'another-player',getIdToken:async()=> 'another-player'}})
 await assert.rejects(switched,/Аккаунт изменился/)
 assert.equal(sent.length,before,'hashing cannot send a previous owner’s archive under another account')
})


test('coalesced observations are detached before hashing and later revisions survive overlapping archive blocks',async t=>{
 const {publishReplayBlocks,restoreNetworkRecording,replayBlockKey}=await import('../src/game/brigade/replay-network')
 const {auth}=await import('../src/firebase/config')
 const oldUser=auth.currentUser,oldFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=oldFetch;Object.assign(auth,{currentUser:oldUser})})
 Object.assign(auth,{currentUser:{uid:'coalesced-host',getIdToken:async()=> 'coalesced-host'}})
 const r=recording();r.frames=r.frames.slice(0,12);r.events=[{...r.events[0],seconds:1.01,endSeconds:1.1,kind:'force',amount:1}];r.durationSeconds=1.1
 r.events.push({...r.events[0],id:2,kind:'command',action:'signal',label:'Неизменяемый приказ'})
 const stored=new Map<string,any>(),sent:any[]=[]
 globalThis.fetch=async(_input:any,options:any)=>{
  if(options.method==='POST'){const body=JSON.parse(options.body);sent.push(body);stored.set(body.key,body);return Response.json({saved:true})}
  return Response.json({blocks:(r.replayBlocks??[]).map(key=>stored.get(key)),cursor:null})
 }
 const first=publishReplayBlocks('BABCDE',r)
 r.events[0].amount=3;r.events[0].endSeconds=1.2
 r.frames.push({...structuredClone(r.frames.at(-1)!),seconds:1.2});r.durationSeconds=1.2
 await first
 assert.equal(sent[0].events[0].amount,1,'in-flight hash and upload use the same detached values')
 assert.equal(sent[0].key,await replayBlockKey({start:sent[0].start,frames:sent[0].frames,events:sent[0].events}))
 assert.equal(r.persistedThrough,1.1)
 await publishReplayBlocks('BABCDE',r)
 assert.equal(sent[1].events[0].amount,3,'next block includes mutable observations beginning before the acknowledged frame')
 assert.equal(sent[1].events.length,1,'lookback does not duplicate immutable earlier commands')
 assert.equal(sent[1].events[0].seconds,1.01);assert.equal(r.replayBlocks!.length,2)
 const recovered=await restoreNetworkRecording('BABCDE',{...r,frames:[],events:[]})
 assert.deepEqual(recovered.frames,r.frames);assert.deepEqual(recovered.events,r.events)
 assert.equal(recovered.events.length,2,'later manifest block replaces the previous version by event id')
})
