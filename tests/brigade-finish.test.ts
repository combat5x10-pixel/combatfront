import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade,tickBrigade} from '../src/game/brigade/model'
import {completedBrigadeRecording} from '../src/game/brigade/debrief'
import {packRecording,unpackRecording} from '../src/game/brigade/recording-parts'
import {brigadeArchiveMeta} from '../src/game/brigade/archive'
import {staffReport} from '../src/game/brigade/staff-report'

test('defeat seals the recorded winning tick once and keeps every district and event through the device archive',async()=>{
 const state=createBrigade({count:9,seed:42,difficulty:'basic',officers:'ai',startingSectorTroops:300,startingReserve:1500})
 for(let i=0;i<80;i++)tickBrigade(state,.05)
 state.sectors[4].game.blueArt.hp=0;tickBrigade(state,.05)
 const tape=state.recording!,end=tape.frames.at(-1),length=tape.events.length
 assert.equal(state.winner,'red')
 assert.equal(completedBrigadeRecording(state),tape)
 assert.equal(completedBrigadeRecording(state).frames.at(-1),end)
 assert.equal(tape.events.length,length)
 const parts=await packRecording(tape);assert.ok(parts.frames.length>1)
 const restored=await unpackRecording(parts)
 assert.deepEqual(restored,JSON.parse(JSON.stringify(tape)))
 const meta=brigadeArchiveMeta('local',tape,'blue','QA',parts,10),report=staffReport(restored,'blue',10)
 assert.equal(meta.title,'ПОРАЖЕНИЕ');assert.equal(meta.live,report.live);assert.equal(meta.casualties,report.casualties)
 assert.ok(report.turningPoints);assert.equal(report.enemyDebrief?.title,'ПОБЕДА')
})

test('long archives share unchanged districts, preserve missing channel samples and restore changed districts across batches',async()=>{
 const state=createBrigade({count:9,seed:42,difficulty:'basic',officers:'ai'})
 const tape=state.recording!,first=tape.frames[0]
 tape.frames=Array.from({length:100},(_,i)=>({...first,seconds:i/10}))
 delete tape.frames[32].supplyChannels
 tape.frames[61].guns=first.guns.map((district,i)=>i===4?[]:district)
 const parts=await packRecording(tape),restored=await unpackRecording(parts)
 assert.deepEqual(restored.frames,JSON.parse(JSON.stringify(tape.frames)))
 assert.equal(restored.frames[99].packedForces,restored.frames[0].packedForces)
 assert.equal(restored.frames[61].guns[0],restored.frames[60].guns[0])
 assert.ok(parts.frames.reduce((bytes,part)=>bytes+part.size,0)<JSON.stringify(tape.frames).length/8)
})
