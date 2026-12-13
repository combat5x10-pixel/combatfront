import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarizeTacticalReplay } from '../src/game/tacticalDebrief'
import type { BattleRecord, ReplayForce, ReplayFrame, ReplayRecording } from '../src/types'

const force = (id: string, side: 'blue' | 'red', x: number, y: number, troops: number, kind: ReplayForce['kind'] = 'outpost'): ReplayForce => ({ id, side, x, y, troops, kind, ready: true })
const visible = Array.from({length:200}, (_,i) => `${i%10},${Math.floor(i/10)}`)
function frame(seconds: number, forces: ReplayForce[], losses = 0, sight = visible): ReplayFrame {
  return { tick: Math.round(seconds * 20), seconds, forces,
    artillery: [{ id:'ba',side:'blue',x:4,y:19,hp:9,moving:false,suppressed:false }, { id:'ra',side:'red',x:5,y:0,hp:9 }],
    casualties:{blue:losses,red:0}, visibleCells:{blue:sight} }
}
const record: BattleRecord = { id:'test',roomCode:'TEST',side:'blue',opponentName:'ИИ',mapId:'flat-v1',outcome:'victory',reason:'captured',ownLosses:20,enemyLosses:30,durationSeconds:40,finishedAt:1,replayAvailable:true,mode:'training' }
function replay(frames: ReplayFrame[]): ReplayRecording {
  return { revision:2,authoritative:true,mapId:'flat-v1',tickMs:50,durationSeconds:40,blueNickname:'Blue',redNickname:'Red',frames,events:[] }
}
function failedAttack(hidden = false): ReplayRecording {
  const base = force('base','blue',4,14,40,'base')
  const red = force('red','red',4,10,60)
  const r = replay([
    frame(0,[base,red],0,hidden?[]:visible),
    frame(1,[{...base,troops:20},red,force('col','blue',4,14,20,'column')]),
    frame(2,[{...base,troops:20},red,force('col:outpost','blue',4,11,20)]),
    frame(5,[{...base,troops:20},red,force('col:outpost','blue',4,11,12)],8),
    frame(10,[{...base,troops:20},red,force('col:outpost','blue',4,11,5)],15),
  ])
  r.events = [
    { id:'order',type:'command',tick:20,seconds:1,side:'blue',action:'deploy',accepted:true,percentage:50,from:{col:4,row:14},to:{col:4,row:10} },
    { id:'move',type:'movement-start',tick:20,seconds:1,side:'blue',entityId:'col',from:{col:4,row:14},to:{col:4,row:10} },
  ]
  return r
}
test('analyzes a specific unsupported attack, observed losses and a reachable alternative instead of the winning objective', () => {
  const report = summarizeTacticalReplay(failedAttack(),record)
  const attack = report.episodes.find(e=>e.title === 'Атака без достаточной поддержки')!
  assert.ok(attack)
  assert.match(attack.decision,/20 бойцов.*60 бойцов/)
  assert.match(attack.consequence,/15 потерь/)
  assert.match(attack.alternative,/Сначала собрать ударную группу на [A-J]\d+/)
  assert.doesNotMatch(JSON.stringify(report),/Исход решил захват|Самый невыгодный размен/)
})
test('does not criticize an attack using enemy information that was hidden when ordered', () => {
  const report = summarizeTacticalReplay(failedAttack(true),record)
  assert.equal(report.episodes.some(e=>e.title === 'Атака без достаточной поддержки'),false)
})
test('identifies idle reserves and specifies the source, destination and reinforcement percentage', () => {
  const base=force('base','blue',4,14,40,'base'), front=force('front','blue',4,10,30), red=force('red','red',5,10,40)
  const r=replay(Array.from({length:11},(_,t)=>frame(t,[base,{...front,troops:30-t*1.2},red],t*1.2)))
  const issue=summarizeTacticalReplay(r,record).episodes.find(e=>e.title.startsWith('Резерв'))!
  assert.ok(issue)
  assert.match(issue.alternative,/50% резерва из E15.*E11/)
  assert.match(issue.decision,/с 30 до 18/)
})
test('reinforcing the same reserve during the loss window is not labeled inaction', () => {
  const base=force('base','blue',4,14,40,'base'), front=force('front','blue',4,10,30), red=force('red','red',5,10,40)
  const r=replay(Array.from({length:11},(_,t)=>frame(t,[base,{...front,troops:30-t*1.2},red],t*1.2)))
  r.events=[{id:'react',type:'command',tick:40,seconds:2,side:'blue',action:'deploy',accepted:true,from:{col:4,row:14},to:{col:4,row:10},percentage:50}]
  assert.equal(summarizeTacticalReplay(r,record).episodes.some(e=>e.title.startsWith('Резерв')),false)
})
test('detects an unused gun only while an observed stationary target and unsuppressed gun persist', () => {
  const red=force('red','red',4,10,30)
  const r=replay(Array.from({length:31},(_,t)=>frame(t,[red])))
  assert.ok(summarizeTacticalReplay(r,record).episodes.some(e=>e.title.includes('артиллерийской')))
  r.frames[10].artillery[0].suppressed=true
  assert.equal(summarizeTacticalReplay(r,record).episodes.some(e=>e.title.includes('артиллерийской')),false)
})
test('insufficient replay evidence produces no invented tactical advice', () => {
  const report=summarizeTacticalReplay(replay([]),record)
  assert.equal(report.episodes.length,0)
  assert.equal(report.recommendations.length,0)
  assert.equal(report.verdict?.confidence,'limited')
  assert.deepEqual(report.verdict?.factorIds,[])
  assert.doesNotMatch(report.conclusion,/недостаточно|кадров недостаточно/)
})

test('gaps and voluntary splits are not evidence of continuous reserve or gun inaction', () => {
  const base=force('base','blue',4,14,40,'base'), front=force('front','blue',4,10,30), red=force('red','red',5,10,40)
  const sparse=replay([frame(0,[base,front,red]),frame(10,[base,{...front,troops:18},red],12),frame(30,[red],12)])
  assert.equal(summarizeTacticalReplay(sparse,record).episodes.some(e=>e.title.startsWith('Резерв')||e.title.includes('артиллерийской')),false)
  const split=replay(Array.from({length:11},(_,t)=>frame(t,[base,{...front,troops:30-t*1.2},red],t*1.2)))
  split.events=[{id:'split',type:'command',tick:40,seconds:2,side:'blue',action:'deploy',accepted:true,from:{col:4,row:10},to:{col:3,row:11},percentage:50}]
  assert.equal(summarizeTacticalReplay(split,record).episodes.some(e=>e.title.startsWith('Резерв')),false)
})
