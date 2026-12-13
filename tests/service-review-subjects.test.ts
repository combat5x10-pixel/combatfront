import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detectServiceReviewSubjects } from '../src/game/serviceReviewSubjects'
import { summarizeTacticalReplay, type TacticalEpisode } from '../src/game/tacticalDebrief'
import { captureReplayFrame } from '../src/game/replayFrame'
import { normalizeReplayRecording } from '../src/game/runtimeValidation'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { deployTroops, fireArtillery, updateGameState } from '../src/core/mechanics/mechanic1/update'
import { createReplayTracker, observeReplayState, recordReplayCommand } from '../src/game/replayRecorder'
import { serviceReviewSubjects } from '../shared/service-investigations.mjs'
import type { BattleRecord, ReplayEvent, ReplayForce, ReplayFrame, ReplayRecording } from '../src/types'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'

const visible = Array.from({length:200}, (_, i) => `${i % 10},${Math.floor(i / 10)}`)
const record: BattleRecord = { id:'review-test', roomCode:'TEST', side:'blue', opponentName:'ИИ', mapId:'flat-v1', outcome:'defeat', reason:'destroyed', ownLosses:40, enemyLosses:0, durationSeconds:40, finishedAt:1, replayAvailable:true, mode:'training' }
const force = (id: string, side: 'blue'|'red', x: number, y: number, troops: number, kind: ReplayForce['kind'] = 'outpost'): ReplayForce => ({id,side,x,y,troops,kind,ready:true})
const outpost = (id:string,side:'blue'|'red',x:number,y:number,troops:number):Outpost => ({id,side,x,y,troops,level:4,range:4,size:4,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
function frame(t: number, forces: ReplayForce[] = [], casualties = 0): ReplayFrame {
  return {tick:t*20,seconds:t,forces,casualties:{blue:casualties,red:0},visibleCells:{blue:visible,red:visible},
    artillery:[{id:'ba',side:'blue',x:4,y:19,hp:9,moving:false,suppressed:false,redeployTimer:0,neutralizedBy:null},{id:'ra',side:'red',x:5,y:0,hp:9}]}
}
const replay = (frames: ReplayFrame[], events: ReplayEvent[] = []): ReplayRecording => ({revision:2,authoritative:true,mapId:'flat-v1',tickMs:50,durationSeconds:frames.at(-1)?.seconds ?? 0,blueNickname:'Blue',redNickname:'Red',frames,events})
function artilleryLoss(): ReplayRecording {
  const frames = Array.from({length:16},(_,t)=>{
    const f=frame(t); f.artillery[0].hp=t<2?9:t<9?5:t<15?2:0
    if(t===15)f.artillery[0].neutralizedBy='shell'
    return f
  })
  const events: ReplayEvent[] = [2,9,15].map((t,i)=>({id:`hit-${i}`,type:'artillery-impact',side:'red',tick:t*20,seconds:t,entityId:`shell-${i}`,targetId:'ba',targetKind:'artillery',amount:i===0?4:i===1?3:2,to:{col:4,row:19}}))
  return replay(frames,events)
}
function repeatedAttacks(): { recording: ReplayRecording; episodes:TacticalEpisode[] } {
  const frames = Array.from({length:31},(_,t)=>{
    const forces = [force('defender','red',4,9,60),force('base','blue',4,14,t<1?60:t<16?40:20,'base')]
    if(t>=1 && t<10)forces.push(force('first:outpost','blue',4,10,20*(10-t)/9))
    if(t>=16 && t<26)forces.push(force('second:outpost','blue',4,10,20*(26-t)/10))
    return frame(t,forces,t<1?0:t<10?20-20*(10-t)/9:t<16?20:t<26?40-20*(26-t)/10:40)
  })
  const episodes:TacticalEpisode[] = [1,16].map((t,i)=>({id:`attack-${i}`,kind:'improvement',title:'Атака без достаточной поддержки',seconds:t,cell:{col:4,row:9},decision:'Атака',consequence:'Потери',alternative:'Подготовка',evidenceEventIds:[`order-${i}`],weight:35,attack:{unitId:i?'second':'first',sent:20,losses:20,defenders:60,support:0,endSeconds:t+20}}))
  const events:ReplayEvent[] = [1,16].flatMap((t,i)=>[
    {id:`order-${i}`,type:'command',side:'blue',action:'deploy',accepted:true,tick:t*20,seconds:t,from:{col:4,row:14},to:{col:4,row:9},percentage:50},
    {id:`lost-${i}`,type:'position-lost',side:'blue',entityId:`${i?'second':'first'}:outpost`,tick:(i?26:10)*20,seconds:i?26:10,from:{col:4,row:10}},
  ])
  return {recording:replay(frames,events),episodes}
}
function reserveLoss(): ReplayRecording {
  const frames=Array.from({length:13},(_,t)=>frame(t,[force('base','blue',4,14,40,'base'),force('enemy','red',5,10,40),
    ...(t<12?[force('front','blue',4,10,24-2*t)]:[])],2*t))
  return replay(frames,[{id:'lost-front',type:'position-lost',side:'blue',entityId:'front',tick:240,seconds:12,from:{col:4,row:10}}])
}
function baseLoss(): ReplayRecording {
  return replay(Array.from({length:31},(_,t)=>frame(t,[force('base','blue',4,16,40*(30-t)/30,'base'),force('attacker','red',4,13,60)],40*t/30)),
    [{id:'end',type:'match-end',side:'red',tick:600,seconds:30}])
}

test('opens only concrete own-side subjects with facts, consequence, alternative and a question',()=>{
  const gun=detectServiceReviewSubjects(artilleryLoss(),record)
  const attack=repeatedAttacks(), repeated=detectServiceReviewSubjects(attack.recording,record,attack.episodes)
  const reserve=detectServiceReviewSubjects(reserveLoss(),record)
  assert.deepEqual(gun.map(s=>s.kind),['artillery_loss'])
  assert.deepEqual(repeated.map(s=>s.kind),['repeated_attacks'])
  assert.deepEqual(reserve.map(s=>s.kind),['unused_reserve'])
  for(const subjects of [gun,repeated,reserve]) {
    assert.equal(serviceReviewSubjects({tactical:{reviewSubjectsRevision:1,reviewSubjects:subjects}}).length,subjects.length)
    for(const subject of subjects) {
      assert.ok(subject.consequence && subject.opportunity && subject.question)
      assert.ok(subject.evidence.length>=2)
      assert.doesNotMatch(JSON.stringify(subject),/виновен|преступлен|нарушение установлено/)
    }
  }
  assert.match(repeated[0].consequence,/40 бойцов/)
  const laterWindow=artilleryLoss()
  for(const f of laterWindow.frames)if(f.seconds<9)f.artillery[0].redeployTimer=3
  assert.equal(detectServiceReviewSubjects(laterWindow,record)[0]?.startSeconds,9,'a blocked first window does not hide a later feasible relocation')
})

test('gun movement, suppression, redeployment lock, capture, missing telemetry and blocked exit are not inaction',()=>{
  for(const mutate of [
    (r:ReplayRecording)=>{r.frames[4].artillery[0].moving=true},
    (r:ReplayRecording)=>{for(const f of r.frames)f.artillery[0].suppressed=true},
    (r:ReplayRecording)=>{for(const f of r.frames)f.artillery[0].redeployTimer=3},
    (r:ReplayRecording)=>{r.frames.at(-1)!.artillery[0].neutralizedBy='capture'},
    (r:ReplayRecording)=>{for(const f of r.frames)delete f.artillery[0].redeployTimer},
    (r:ReplayRecording)=>{for(const f of r.frames)f.forces.push(force('block','red',4,18,10))},
    (r:ReplayRecording)=>{for(const f of r.frames)f.visibleCells={blue:[]}},
    (r:ReplayRecording)=>{r.events!.push({id:'relocate',type:'command',side:'blue',action:'art_move',tick:60,seconds:3,accepted:true,from:{col:4,row:19},to:{col:5,row:19}})},
  ]) {const r=artilleryLoss();mutate(r);assert.equal(detectServiceReviewSubjects(r,record).length,0)}
  const single=artilleryLoss();single.events=single.events!.slice(-1)
  assert.equal(detectServiceReviewSubjects(single,record).length,0)
})

test('two simultaneous attacks, stronger follow-up, artillery preparation and hidden resistance do not open repeated-attack cases',()=>{
  for(const mutate of [
    (r:ReplayRecording,e:TacticalEpisode[])=>{e[1].seconds=8},
    (r:ReplayRecording,e:TacticalEpisode[])=>{e[1].attack!.support=20},
    (r:ReplayRecording)=>{r.events!.push({id:'support',type:'artillery-fire',side:'blue',tick:300,seconds:15,to:{col:4,row:9}})},
    (r:ReplayRecording)=>{for(const f of r.frames)f.visibleCells={blue:[]}},
    (r:ReplayRecording)=>{r.events!.push({id:'split',type:'command',side:'blue',action:'deploy',accepted:true,tick:100,seconds:5,from:{col:4,row:10},to:{col:3,row:10}})},
    (r:ReplayRecording)=>{r.events!.push({id:'merge',type:'merge',side:'blue',tick:100,seconds:5,entityId:'first:outpost',targetId:'another'})},
  ]) {const {recording:r,episodes:e}=repeatedAttacks();mutate(r,e);assert.equal(detectServiceReviewSubjects(r,record,e).some(s=>s.kind==='repeated_attacks'),false)}
})

test('loss of force identity, sparse replay and successful occupation never substitute for failed attacks',()=>{
  const noLoss=repeatedAttacks();noLoss.recording.events=noLoss.recording.events!.filter(e=>e.type!=='position-lost')
  assert.equal(detectServiceReviewSubjects(noLoss.recording,record,noLoss.episodes).length,0)
  const gap=repeatedAttacks();gap.recording.frames=gap.recording.frames.filter(f=>f.seconds<5||f.seconds>8)
  assert.equal(detectServiceReviewSubjects(gap.recording,record,gap.episodes).length,0)
  const occupied=repeatedAttacks();occupied.recording.frames[5].forces.push(force('occupier','blue',4,9,15))
  assert.equal(detectServiceReviewSubjects(occupied.recording,record,occupied.episodes).length,0)
})

test('reserve needs a lost position, time to arrive, visible route and absence of another accepted task',()=>{
  for(const mutate of [
    (r:ReplayRecording)=>{r.events=[]},
    (r:ReplayRecording)=>{r.events!.push({id:'deploy',type:'command',side:'blue',action:'deploy',accepted:true,tick:140,seconds:7,from:{col:4,row:14},to:{col:4,row:10}})},
    (r:ReplayRecording)=>{r.events!.push({id:'withdraw',type:'command',side:'blue',action:'deploy',accepted:true,tick:140,seconds:7,from:{col:4,row:10},to:{col:3,row:12}})},
    (r:ReplayRecording)=>{for(const f of r.frames)f.visibleCells={blue:['4,10','5,10','4,14']}},
    (r:ReplayRecording)=>{for(const f of r.frames)for(let x=0;x<10;x++)f.forces.push(force(`block-${x}`,'red',x,12,10))},
    (r:ReplayRecording)=>{for(const f of r.frames)f.forces.push({...force('help','blue',4,12,15,'column'),targetX:4,targetY:10})},
    (r:ReplayRecording)=>{r.frames=r.frames.filter(f=>f.seconds>=9)},
    (r:ReplayRecording)=>{r.frames=r.frames.filter(f=>f.seconds<4||f.seconds>7)},
  ]) {const r=reserveLoss();mutate(r);assert.equal(detectServiceReviewSubjects(r,record).some(s=>s.kind==='unused_reserve'),false)}
})

test('enemy incidents and a victory without questionable decisions do not create own service cases',()=>{
  for(const r of [artilleryLoss(),reserveLoss()])assert.equal(detectServiceReviewSubjects(r,{...record,side:'red'}).length,0)
  assert.deepEqual(summarizeTacticalReplay(replay([frame(0),frame(1),frame(2)]),{...record,outcome:'victory'}).reviewSubjects,[])
})

test('a depleted base with known sustained attack and a feasible response opens a question even without position-lost',()=>{
  const recording=baseLoss(), subjects=detectServiceReviewSubjects(recording,record)
  assert.deepEqual(subjects.map(s=>s.kind),['command_response'])
  assert.equal(serviceReviewSubjects({tactical:{reviewSubjectsRevision:2,reviewSubjects:subjects}}).length,1)
  assert.ok(subjects[0].evidence.length>=2)
  assert.match(subjects[0].question,/замысел обороны/)
  assert.match(subjects[0].opportunity,/успешность.*не установлена/)
  assert.doesNotMatch(JSON.stringify(subjects),/виновен|преступлен|нарушение установлено/)
})

test('base response needs observable threat, uninterrupted evidence, feasible deployment and absence of attempts',()=>{
  for(const mutate of [
    (r:ReplayRecording)=>{for(const f of r.frames)f.visibleCells={blue:[]}},
    (r:ReplayRecording)=>{for(const f of r.frames)f.intel={revision:1,contacts:[]}},
    (r:ReplayRecording)=>{r.frames=r.frames.filter(f=>f.seconds<22||f.seconds>25)},
    (r:ReplayRecording)=>{r.recoveredFromSeconds=20},
    (r:ReplayRecording)=>{r.authoritative=false},
    (r:ReplayRecording)=>{delete r.events},
    (r:ReplayRecording)=>{for(const f of r.frames)f.casualties={blue:0,red:0}},
    (r:ReplayRecording)=>{for(const f of r.frames)f.forces.push(force('blocker','red',4,15,5))},
    (r:ReplayRecording)=>{for(const f of r.frames)f.forces.push({...force('reinforcement','blue',4,18,15,'column'),targetX:4,targetY:15})},
    (r:ReplayRecording)=>{r.events!.push({id:'attempt',type:'command-rejected',side:'blue',action:'deploy',tick:500,seconds:25,from:{col:4,row:16},to:{col:5,row:16}})},
    (r:ReplayRecording)=>{r.events!.push({id:'respond',type:'command',side:'blue',action:'deploy',accepted:true,tick:500,seconds:25,from:{col:4,row:16},to:{col:5,row:16}})},
    (r:ReplayRecording)=>{r.events!.push({id:'support',type:'artillery-fire',side:'blue',tick:500,seconds:25,to:{col:4,row:13}})},
  ]) {const r=baseLoss();mutate(r);assert.equal(detectServiceReviewSubjects(r,record).some(s=>s.kind==='command_response'),false)}
  assert.equal(detectServiceReviewSubjects(baseLoss(),{...record,outcome:'victory'}).length,0)
})

test('real engine preserves a depleted base and produces a response question from continuous replay',()=>{
  const state=initGameState('blue'),tracker=createReplayTracker(),frames:ReplayFrame[]=[]
  state.blueBases=[{...state.blueBases[0],x:4,y:16,troops:40}]
  state.outposts=[outpost('base-attacker','red',4,13,60)]
  frames.push(observeReplayState(tracker,state))
  for(let i=0;i<2400&&state.blueBases[0].troops>=1;i++) {
    updateGameState(state,.05,{baseRegeneration:false,artilleryObjective:false})
    const checkpoint=observeReplayState(tracker,state)
    if(i%10===0||state.blueBases[0].troops<1)frames.push(checkpoint)
  }
  assert.ok(state.blueBases[0].troops<1)
  assert.equal(tracker.events.some(e=>e.type==='position-lost'&&e.entityId===state.blueBases[0].id),false)
  const subjects=detectServiceReviewSubjects(replay(frames,tracker.events),record)
  assert.ok(subjects.some(s=>s.kind==='command_response'),JSON.stringify({duration:state.gameTime,subjects}))
})

test('actual engine shell impacts produce an artillery-loss question and new readiness telemetry survives normalization',()=>{
  const state=initGameState('blue'),tracker=createReplayTracker(),frames:ReplayFrame[]=[]
  // The target is intentionally left stationary. Real firing, reload, projectile
  // travel, HP loss, replay events and visibility all come from the engine.
  state.blueArt.hp=9
  frames.push(observeReplayState(tracker,state))
  let nextShot=0
  for(let i=0;i<600 && state.blueArt.hp>0;i++) {
    if(state.gameTime>=nextShot) {assert.equal(fireArtillery(state,'red',state.blueArt.x,state.blueArt.y),true);nextShot+=8.1}
    updateGameState(state,.05,{baseRegeneration:false,artilleryObjective:false})
    const frame=observeReplayState(tracker,state)
    if(i%10===0||state.blueArt.hp<=0)frames.push(frame)
  }
  assert.equal(state.blueArt.neutralizedBy,'shell')
  assert.equal(captureReplayFrame(state).artillery[0].redeployTimer,0)
  const recording=replay(frames,tracker.events)
  const normalized=normalizeReplayRecording(recording)!
  assert.equal(normalized.frames.at(-1)!.artillery[0].neutralizedBy,'shell')
  assert.equal(normalized.frames[0].artillery[0].redeployTimer,0)
  const subjects=detectServiceReviewSubjects(normalized,record)
  assert.deepEqual(subjects.map(s=>s.kind),['artillery_loss'])
  assert.ok(subjects[0].evidence[0].eventIds.length>=2)
})

test('actual contact-staged attacks produce a repeated-attack case through the full tactical report',()=>{
  const state=initGameState('blue'), tracker=createReplayTracker(), frames:ReplayFrame[]=[]
  state.blueBases=[{...state.blueBases[0],x:4,y:14,troops:80}]
  state.outposts=[outpost('strong-defender','red',4,9,1000),outpost('observer','blue',7,12,100)]
  let attack=0,firstLoss:number|undefined
  frames.push(observeReplayState(tracker,state))
  for(let i=0;i<1000;i++) {
    updateGameState(state,.05,{baseRegeneration:false,artilleryObjective:false})
    frames.push(observeReplayState(tracker,state))
    firstLoss??=tracker.events.find(e=>e.type==='position-lost'&&e.entityId==='assault-1:outpost')?.seconds
    if(!attack&&state.gameTime>=.25||attack===1&&firstLoss!=null&&state.gameTime>=firstLoss+3) {
      attack++
      const percentage=25
      assert.ok(deployTroops(state,4,14,4,9,'blue',percentage,`assault-${attack}`),JSON.stringify({attack,base:state.blueBases,outposts:state.outposts,time:state.gameTime}))
      recordReplayCommand(tracker,state,'blue',{type:'deploy',payload:{percentage}}, {col:4,row:14},{col:4,row:9},true)
      frames[frames.length-1]=observeReplayState(tracker,state)
    }
    if(tracker.events.some(e=>e.type==='position-lost'&&e.entityId==='assault-2:outpost'))break
  }
  assert.equal(attack,2)
  assert.ok(tracker.events.some(e=>e.type==='position-lost'&&e.entityId==='assault-2:outpost'))
  const report=summarizeTacticalReplay(replay(frames,tracker.events),record)
  assert.ok(report.reviewSubjects?.some(s=>s.kind==='repeated_attacks'),JSON.stringify({subjects:report.reviewSubjects,episodes:report.episodes,events:tracker.events.filter(e=>e.type!=='casualties')}))
})

test('actual engine loss of a held position with a nearby unused reserve produces a reserve question',()=>{
  const state=initGameState('blue'), tracker=createReplayTracker(), frames:ReplayFrame[]=[]
  state.blueBases=[{...state.blueBases[0],x:4,y:14,troops:40}]
  state.outposts=[outpost('front','blue',4,10,24),outpost('pressure','red',4,9,100)]
  frames.push(observeReplayState(tracker,state))
  for(let i=0;i<600&&state.outposts.some(p=>p.id==='front');i++) {
    updateGameState(state,.05,{baseRegeneration:false,artilleryObjective:false})
    frames.push(observeReplayState(tracker,state))
  }
  assert.ok(tracker.events.some(e=>e.type==='position-lost'&&e.entityId==='front'))
  const report=summarizeTacticalReplay(replay(frames,tracker.events),record)
  assert.ok(report.reviewSubjects?.some(s=>s.kind==='unused_reserve'),JSON.stringify(report.reviewSubjects))
})
