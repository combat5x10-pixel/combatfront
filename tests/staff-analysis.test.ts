import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzeBattleStaff } from '../src/game/battleStaffAnalysis'
import { summarizeTacticalReplay } from '../src/game/tacticalDebrief'
import { experienceContext, experienceEntry, experienceFindings, mergeExperience } from '../src/game/staffExperience'
import type { BattleRecord, ReplayRecording, ReplayFrame } from '../src/types'

function battle(duration = 43): {record: BattleRecord; replay: ReplayRecording} {
  const record: BattleRecord = {id:'battle',roomCode:'TRAIN-battle',side:'blue',opponentName:'ИИ',mapId:'mining-v1',outcome:'victory',reason:'captured',ownLosses:69,enemyLosses:78,durationSeconds:duration,finishedAt:100,replayAvailable:true,mode:'training',difficulty:'adaptive'}
  const contact = duration - 10, start = contact - 2
  const frames: ReplayFrame[] = Array.from({length: duration * 2 + 1},(_,i) => {
    const t = i / 2, moving = t < contact
    return {seconds:t,tick:i*10,
      forces:[{id:moving?'raider':'raider:outpost',side:'blue',kind:moving?'column':'outpost',ready:true,x:0,y:t<start?6:t<contact?6-(t-start)*2.5:1,troops:25},
        {id:'blue-base',side:'blue',kind:'base',x:4,y:17,troops:30},
        {id:'red-field',side:'red',kind:'outpost',ready:true,x:7,y:10,troops:30},
        {id:'red-base',side:'red',kind:'base',x:5,y:2,troops:10}],
      artillery:[{side:'blue',x:4,y:19,hp:9},{side:'red',x:0,y:0,hp:t<contact?9:Math.max(0,9*(duration-t)/10)}],
      casualties:{blue:69*t/duration,red:78*t/duration},visibleCells:{blue:[]}}
  })
  return {record,replay:{revision:2,authoritative:true,mapId:'mining-v1',mapRevision:5,rulesRevision:1,tickMs:50,durationSeconds:duration,blueNickname:'B',redNickname:'R',frames,events:[]}}
}

test('full 43 and 94 second battles with no command templates still explain contact, coordinates and outcome',()=>{
  for(const duration of [43,94]) {
    const {record,replay}=battle(duration), report=summarizeTacticalReplay(replay,record)
    assert.doesNotMatch(report.conclusion,/недостаточно|мало данных/)
    const objective=report.episodes.find(e=>e.id.startsWith('staff-objective'))!
    assert.ok(objective)
    assert.match(objective.decision,/прошла из A7.*A2/)
    // The terminal contact is explained by the balance at the gun; the end condition itself is not restated.
    assert.match(objective.consequence,/^У орудия группа имела местный перевес: 25 против 0 бойцов прикрытия\./)
    assert.doesNotMatch(objective.consequence,/нейтрализована|завершило бой|победой/)
    assert.ok(report.staffFacts.some(f=>f.category==='objective'&&f.favorable))
  }
})
test('victory with greater losses is explained by the exposed approach, not the terminal contact',()=>{
  const {record,replay}=battle(94);record.ownLosses=143;record.enemyLosses=122
  const result=analyzeBattleStaff(replay,record)
  assert.match(result.headline,/прикрытие.*расположении сил/)
  assert.doesNotMatch(result.headline,/размен|суммарные потери/)
  const defeat=analyzeBattleStaff(replay,{...record,side:'red',outcome:'defeat'})
  assert.match(defeat.headline,/противник.*прикрытие/)
  assert.ok(defeat.facts.some(f=>f.category==='objective'&&f.favorable===false))
})
test('a group first appearing at destruction cannot be credited with the capture',()=>{
  const {record,replay}=battle()
  for(const frame of replay.frames) if(frame.seconds<43) frame.forces=frame.forces.filter(p=>!p.id?.startsWith('raider'))
  const report=analyzeBattleStaff(replay,record)
  assert.equal(report.episodes.some(e=>e.id.startsWith('staff-objective')),false)
})
test('a gap or impossible jump is not reconstructed as an observed approach',()=>{
  for(const type of ['gap','jump']) {
    const {record,replay}=battle()
    if(type==='gap') replay.frames=replay.frames.filter(f=>f.seconds<30||f.seconds>=33)
    else for(const f of replay.frames) if(f.seconds<33) f.forces[0].y=18
    const objective=analyzeBattleStaff(replay,record).episodes.find(e=>e.id.startsWith('staff-objective'))!
    assert.ok(objective)
    assert.doesNotMatch(objective.decision,/прошла из/)
  }
})
test('global casualties produce no invented spatial lesson; neutral movement is not a success',()=>{
  const {record,replay}=battle()
  for(const frame of replay.frames) frame.artillery[1].hp=9
  const report=analyzeBattleStaff(replay,{...record,reason:'destroyed'})
  assert.ok(report.facts.some(f=>f.category==='attrition'&&f.cell===null))
  assert.ok(report.episodes.filter(e=>e.id.startsWith('staff-maneuver')).every(e=>e.kind==='observation'))
  const attribution=report.episodes.find(e=>e.id.startsWith('staff-attrition'))!
  assert.doesNotMatch(attribution.alternative,/на направлении|Здесь достигнут/)
  for(const f of replay.frames) f.casualties={blue:0,red:0}
  assert.equal(analyzeBattleStaff(replay,record).episodes.some(e=>e.id.startsWith('staff-attrition')),false)
})
test('historical map modifiers are not taken from the current map revision',()=>{
  const {record,replay}=battle();replay.mapRevision=1
  const report=analyzeBattleStaff(replay,record)
  assert.doesNotMatch(report.episodes.map(e=>e.consequence).join(' '),/защита от прямого огня .*%/)
})
test('a lost position changes control only once the previous side has no surviving force in that square',()=>{
  const {record,replay}=battle()
  replay.events=[{id:'lost-front',type:'position-lost',seconds:5,tick:100,side:'blue',entityId:'front',from:{col:3,row:8}}]
  for(const f of replay.frames) {
    f.forces.push({id:f.seconds<5?'front':'replacement',side:'blue',kind:'outpost',ready:true,x:3,y:8,troops:20})
    if(f.seconds>=5) f.forces.push({id:'occupier',side:'red',kind:'outpost',ready:true,x:3,y:8,troops:30})
  }
  assert.equal(analyzeBattleStaff(replay,record).facts.some(f=>f.category==='position'),false)
  for(const f of replay.frames) if(f.seconds>=5) f.forces=f.forces.filter(p=>p.id!=='replacement')
  assert.ok(analyzeBattleStaff(replay,record).facts.some(f=>f.category==='position'&&f.favorable===false))
})
test('derived map experience deduplicates battles and isolates map revision, side and difficulty',()=>{
  const {record,replay}=battle(), current=experienceEntry(replay,record,analyzeBattleStaff(replay,record).facts)!
  let entries=mergeExperience([],current);entries=mergeExperience(entries,current)
  assert.equal(entries.length,1)
  for(const [id,finishedAt] of [['old-a',10],['old-b',20]] as const) entries=mergeExperience(entries,{...current,id,finishedAt})
  assert.match(experienceFindings(entries,current).join(' '),/2 предыдущих боёв/)
  assert.notEqual(experienceContext(replay,record),experienceContext({...replay,mapRevision:4},record))
  assert.notEqual(experienceContext(replay,record),experienceContext(replay,{...record,side:'red'}))
  assert.notEqual(experienceContext(replay,record),experienceContext(replay,{...record,difficulty:'exam'}))
  assert.deepEqual(experienceFindings(entries,{...current,context:'other'}),[])
  assert.equal(experienceEntry({...replay,recoveredFromSeconds:20},record,[]),null)
})
