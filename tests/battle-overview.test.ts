import assert from 'node:assert/strict'
import { test } from 'node:test'
import { battleOverview } from '../src/game/battleOverview'
import { summarizeTacticalReplay } from '../src/game/tacticalDebrief'
import { battleLocation, gridReference } from '../src/game/battleLocation'
import type { BattleRecord, ReplayForce, ReplayFrame, ReplayRecording } from '../src/types'

const record: BattleRecord = { id:'overview', roomCode:'TEST',side:'blue',opponentName:'ИИ',mapId:'flat-v1',outcome:'abandoned',reason:'abandoned',ownLosses:70,enemyLosses:20,durationSeconds:90,finishedAt:1,replayAvailable:true }
const force = (id: string, side: 'blue'|'red', troops: number, kind: ReplayForce['kind'] = 'outpost'): ReplayForce => ({id,side,troops,kind,x:8,y:12,ready:true})
function frame(seconds: number, ownLoss = 0, enemyLoss = 0): ReplayFrame {
  return {seconds,tick:seconds*20,forces:[force('bb','blue',70,'base'),force('bf','blue',30),force('rb','red',50,'base'),force('rf','red',50)],artillery:[],casualties:{blue:ownLoss,red:enemyLoss}}
}
function replay(frames: ReplayFrame[]): ReplayRecording {
  return {revision:2,authoritative:true,mapId:'flat-v1',tickMs:50,durationSeconds:90,blueNickname:'B',redNickname:'R',frames,events:[]}
}

test('whole-battle report compares both armies and highlights the material loss interval', () => {
  const frames = Array.from({length:91},(_,t) => frame(t, t < 30 ? 0 : Math.min(70,(t-30)*7/3), t < 30 ? 0 : Math.min(20,(t-30)*2/3)))
  const report = battleOverview(replay(frames),record)
  assert.match(report.conclusion,/примерно равных силах/)
  assert.match(report.conclusion,/в пользу противника/)
  assert.match(report.conclusion,/Бой прекращён; это не победа/)
  assert.ok(report.course.some(p=>/0:30–1:00.*70.*20/.test(p)))
  assert.deepEqual(report.recommendations,[]) // Global losses and reserves alone do not prove a local reinforcement was useful.
  assert.deepEqual(report.balance[0],{label:'На старте',own:100,enemy:100})
  assert.deepEqual(report.balance[2],{label:'Из них на базах',own:70,enemy:50})
})

test('report reverses army comparisons for the red player and names locations from that side', () => {
  const r=battleOverview(replay([frame(0),frame(90,70,20)]),{...record,side:'red',ownLosses:20,enemyLosses:70})
  assert.match(r.conclusion,/в вашу пользу/)
  assert.equal(r.balance[2].own,50)
  assert.equal(gridReference({col:8,row:12}),'I13')
  assert.equal(battleLocation({col:8,row:12},'blue'),'правый фланг, ваша половина поля')
  assert.equal(battleLocation({col:8,row:12},'red'),'правый фланг, половина противника')
})

test('small reinforcement does not become the headline of a costly battle', () => {
  const f0=frame(0),f1=frame(1),f3=frame(3),end=frame(90,70,20)
  f0.forces=[{...force('base','blue',20,'base'),x:4,y:17},force('front','blue',2),{...force('enemy','red',9),x:7}]
  f1.forces=[...f0.forces,{...force('column','blue',4,'column'),x:4,y:17}]
  f3.forces=[f0.forces[0],force('front','blue',8),f0.forces[2]]
  const r=replay([f0,f1,f3,end])
  f0.visibleCells={blue:['7,12']}
  r.events=[
    {id:'order',type:'command',side:'blue',tick:20,seconds:1,action:'deploy',from:{col:4,row:17},to:{col:8,row:12},percentage:20,accepted:true},
    {id:'move',type:'movement-start',side:'blue',tick:20,seconds:1,entityId:'column',from:{col:4,row:17},to:{col:8,row:12}},
    {id:'merge',type:'merge',side:'blue',tick:60,seconds:3,entityId:'column',to:{col:8,row:12}},
  ]
  const report=summarizeTacticalReplay(r,{...record,ownLosses:357,enemyLosses:280})
  assert.equal(report.episodes.some(p=>p.title==='Своевременное усиление позиции'),false)
  assert.doesNotMatch(report.conclusion,/Удачное решение/)
  assert.match(report.summary,/357.*280/)
})

test('partial replay does not present a late snapshot as the start or claim unrecorded maneuvers', () => {
  const r=battleOverview({...replay([frame(40),frame(50)]),recoveredFromSeconds:50},record)
  assert.match(r.conclusion,/Начало боя не записано/)
  assert.match(r.balance[1].label,/последнем кадре 0:50/)
  assert.ok(r.course.some(p=>/пропущенные манёвры не восстанавливались/.test(p)))
  assert.equal(battleOverview(replay([]),record).recommendations.length,0)
})

test('opposite rear positions are not averaged into a fictitious concentration at midfield', () => {
  const frames=[frame(0),frame(1)]
  for(const f of frames) {
    f.forces=[{...force('own','blue',40),y:19},{...force('enemy','red',40),y:0}]
  }
  const r=battleOverview(replay(frames),record)
  const location=r.course.find(p=>p.startsWith('Наибольшее сосредоточение'))!
  assert.ok(location)
  assert.doesNotMatch(location,/середина поля/)
  assert.match(location,/баз/)
})
