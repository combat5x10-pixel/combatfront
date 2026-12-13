import test from 'node:test'
import assert from 'node:assert/strict'
import {buildAcademyStrengthTimeline,strengthAt} from '../src/game/strengthTimeline'
import {createVisualTrace,captureVisualFrame,type VisualFrame} from '../src/game/academy/visual-trace'
import {createBrigade} from '../src/game/brigade/model'

test('Academy totals count every location once and exclude artillery hit points',()=>{
 const game=createBrigade({count:3,seed:105,difficulty:'basic',officers:'ai'}).sectors[0].game
 const trace=createVisualTrace(game)
 const first:VisualFrame={tick:0,seconds:0,units:[['b','blue','base',0,0,12.6],['u','blue','unit',1,1,7.4],['g','blue','gun',2,2,9],['r','red','base',0,9,35]]}
 const moved:VisualFrame={tick:20,seconds:1,units:[['b','blue','base',0,0,5.2],['u','blue','unit',1,1,7.4],['c','blue','unit',0,1,7.4],['r','red','base',0,9,35]]}
 trace.toSeconds=1
 const timeline=buildAcademyStrengthTimeline(trace,[first,moved],[])
 assert.deepEqual(timeline.samples.map(s=>[s.blue,s.red]),[[20,35],[20,35]])
 assert.equal(strengthAt(timeline,.99)?.seconds,0)
 assert.equal(strengthAt(timeline,1)?.seconds,1)
 assert.equal(timeline.moments.length,0)
})

test('new captured totals preserve unrounded strength; capture and playback do not change engine state',()=>{
 const game=createBrigade({count:3,seed:105,difficulty:'basic',officers:'ai'}).sectors[0].game
 game.blueBases.forEach(p=>p.troops=0)
 game.blueBases[0].troops=10.999
 const before=structuredClone(game),trace=createVisualTrace(game)
 assert.equal(trace.frames[0].strength?.blue,10)
 assert.equal(trace.frames[0].units.find(u=>u[0]===game.blueBases[0].id)?.[5],11)
 assert.equal(buildAcademyStrengthTimeline(trace,trace.frames,[]).samples[0].blue,10)
 assert.deepEqual(game,before)
 game.time=1;game.tick=20;game.blueBases[0].troops=7.5;game.stats.casualties.blue=3.499
 captureVisualFrame(trace,game,true)
 const timeline=buildAcademyStrengthTimeline(trace,trace.frames,[])
 assert.equal(strengthAt(timeline,.99)?.blue,10)
 assert.equal(strengthAt(timeline,1)?.blue,7)
 assert.equal(strengthAt(timeline,1)?.blueLosses,3.499)
})

test('missing Academy frames remain a visible gap rather than a fabricated flat line',()=>{
 const game=createBrigade({count:3,seed:105,difficulty:'basic',officers:'ai'}).sectors[0].game,trace=createVisualTrace(game)
 trace.toSeconds=10
 const frames=[trace.frames[0],{...trace.frames[0],seconds:10,tick:200}]
 const timeline=buildAcademyStrengthTimeline(trace,frames,[])
 assert.equal(timeline.coverage.complete,false)
 assert.equal(timeline.coverage.gaps.length,1)
})
