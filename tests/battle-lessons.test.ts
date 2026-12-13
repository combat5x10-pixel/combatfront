import assert from 'node:assert/strict'
import { test } from 'node:test'
import { battleLessons } from '../src/game/battleLessons'
import { summarizeTacticalReplay, type TacticalEpisode } from '../src/game/tacticalDebrief'
import type { Side } from '../src/core/types'
import type { BattleRecord, ReplayRecording, ReplayFrame } from '../src/types'

const record: BattleRecord = { id:'lesson', roomCode:'T', side:'blue', opponentName:'ИИ', mapId:'flat-v1', outcome:'victory', reason:'captured', ownLosses:142, enemyLosses:95, durationSeconds:105, finishedAt:1, replayAvailable:true }
function recording(side: Side = 'blue'): ReplayRecording {
  const enemy = side === 'blue' ? 'red' : 'blue'
  const mirror = (y: number) => side === 'blue' ? y : 19 - y
  const frames: ReplayFrame[] = Array.from({length:106}, (_,t)=>({
    tick:t*20,seconds:t,
    forces:[{id:'attack',side,kind:t<95?'column':'outpost',x:0,y:mirror(t<80?7:t<95?7-(t-80)*.4:1),troops:23,ready:true},
      {id:'reserve',side,kind:'base',x:4,y:mirror(17),troops:31},
      {id:'enemy-field',side:enemy,kind:'outpost',x:8,y:10,troops:78,ready:true},
      {id:'enemy-base',side:enemy,kind:'base',x:5,y:mirror(2),troops:11}],
    artillery:[{side,x:4,y:mirror(19),hp:9}, {side:enemy,x:1,y:mirror(0),hp:t<95?9:Math.max(0,9-(t-95)*.9)}],
    casualties:{blue:0,red:0},
  }))
  return {revision:2,authoritative:true,mapId:'flat-v1',tickMs:50,durationSeconds:105,blueNickname:'B',redNickname:'R',frames,events:[]}
}
const attack = (id:string, seconds:number): TacticalEpisode => ({id,kind:'improvement',title:'Атака без достаточной поддержки',seconds,cell:{col:8,row:10},decision:'Отправлено 20 бойцов.',consequence:'Потеряно 14.',alternative:'Сначала собрать ударную группу на H12.',evidenceEventIds:[id],weight:29,
  attack:{unitId:id,sent:20,losses:14,defenders:60,support:0,endSeconds:seconds+20}})

test('explains an observed approach and distribution of forces, without restating victory rules',()=>{
  const result=battleLessons(recording(),record,[])
  assert.match(result.headline,/разрыв между основными силами и прикрытием/)
  assert.match(result.headline,/1:20–1:35.*23.*не более 0/)
  assert.match(result.headline,/100% полевых сил противника/)
  assert.ok(result.recommendations.length)
  assert.doesNotMatch(result.headline,/победили|захватили артиллерию|Решающая цель|сознательно|отвлекли/)
})

test('mirrors the maneuver and changes whose distribution is criticized on defeat',()=>{
  const mirrored=battleLessons(recording('red'),{...record,side:'red'},[])
  assert.match(mirrored.headline,/группа ваших/)
  const defeated=battleLessons(recording(),{...record,side:'red',outcome:'defeat',ownLosses:95,enemyLosses:142},[])
  assert.match(defeated.headline,/группа противника/)
  assert.match(defeated.headline,/полевых сил вашей стороны/)
  assert.match(defeated.recommendations[0],/выделять отдельное прикрытие подхода/)
})

test('contact alone, gaps, recovered snapshots and teleporting units do not prove how a breakthrough happened',()=>{
  const gap=recording(); gap.frames=gap.frames.filter(f=>f.seconds<80||f.seconds>=95)
  const teleport=recording(); for(const f of teleport.frames) if(f.seconds<95) f.forces[0].y=7
  const stationary=recording(); for(const f of stationary.frames) f.forces[0].y=1
  for(const r of [gap,teleport,stationary,{...recording(),recoveredFromSeconds:100}]) {
    assert.equal(battleLessons(r,record,[]).headline,'')
  }
})

test('nearby defending troops prevent a claim of an unguarded approach',()=>{
  const r=recording()
  for(const f of r.frames) f.forces.push({id:'cover',side:'red',kind:'column',x:2,y:3,troops:40,ready:false})
  assert.equal(battleLessons(r,record,[]).headline,'')
})

test('late reinforcement is linked to prior visibility, with no promise that an earlier order would win',()=>{
  const r=recording()
  for(const f of r.frames) f.forces[3].troops=40
  for(const f of r.frames) f.visibleCells={red:[`${Math.round(f.forces[0].x)},${Math.round(f.forces[0].y)}`]}
  r.events=[{id:'late',type:'command',tick:1980,seconds:99,side:'red',action:'deploy',accepted:true,from:{col:5,row:2},to:{col:1,row:1},percentage:50}]
  const loss={...record,side:'red' as const,outcome:'defeat' as const}
  const result=battleLessons(r,loss,[])
  assert.match(result.headline,/виден с 1:20.*орудию в 1:35.*в 1:39/)
  assert.doesNotMatch(result.headline,/мог успеть|гарант|вы проиграли из-за/)
  for(const f of r.frames) f.visibleCells={red:[]}
  assert.doesNotMatch(battleLessons(r,loss,[]).headline,/Подкрепление.*приказ|Между обнаружением/)
  for(const f of r.frames) f.visibleCells={red:[`${Math.round(f.forces[0].x)},${Math.round(f.forces[0].y)}`]}
  r.events[0].from={col:8,row:10}
  assert.doesNotMatch(battleLessons(r,loss,[]).headline,/Подкрепление.*после прорыва/)
  r.events[0].from={col:5,row:2}
  r.events.unshift({id:'intercept',type:'command',tick:1800,seconds:90,side:'red',action:'deploy',accepted:true,from:{col:5,row:2},to:{col:0,row:4},percentage:50})
  assert.doesNotMatch(battleLessons(r,loss,[]).headline,/Подкрепление.*после прорыва/)
  r.events.shift()
  r.events[0].seconds=90
  assert.doesNotMatch(battleLessons(r,loss,[]).headline,/Подкрепление.*после прорыва/)
})

test('repeated attacks show cumulative cost without inventing the cause of defeat or an intentional diversion',()=>{
  const result=battleLessons(recording(),{...record,reason:'destroyed'},[attack('a',12),attack('b',36)])
  assert.match(result.headline,/повторные атаки начинались.*0:12.*0:36/)
  assert.match(result.headline,/28 бойцов.*20%/)
  assert.match(result.recommendations[0],/0:32.*0:36.*H12/)
  assert.doesNotMatch(result.headline,/поэтому.*проиграли|отвлек|жертв/)
  // Same entity, overlapping observation windows, and distant sectors cannot be combined.
  for(const other of [{...attack('b',36),attack:{...attack('b',36).attack!,unitId:'a'}},attack('b',22),{...attack('b',36),cell:{col:0,row:10}}]) {
    assert.doesNotMatch(battleLessons(recording(),record,[attack('a',12),other]).headline,/повторные атаки начинались/)
  }
})

test('a single costly decision retains exact force balance and a concrete alternative',()=>{
  const result=battleLessons(recording(),{...record,reason:'destroyed'},[attack('a',12)])
  assert.match(result.headline,/0:12.*20.*ещё 0.*60/)
  assert.match(result.headline,/0:32.*14/)
  assert.deepEqual(result.recommendations,['Сначала собрать ударную группу на H12.'])
})

test('abandoned battles, draws and artillery hits alone receive no fabricated explanation',()=>{
  for(const change of [{outcome:'abandoned',reason:'abandoned'},{outcome:'draw',reason:'simultaneous'},{outcome:'victory',reason:'destroyed'}] as const){
    const r=recording();r.frames[104].projectiles=[{id:'shell',side:'blue',x:2,y:1,tx:1,ty:0}]
    assert.equal(battleLessons(r,{...record,...change},[]).headline,'')
  }
})

test('report keeps the previous interface contract and empty recordings invent no advice',()=>{
  const result=summarizeTacticalReplay(recording(),record)
  assert.equal('lessons' in result,false)
  assert.match(result.conclusion,/^Вы победили потому что/)
  assert.match(result.conclusion,/прикрытие|фланг/)
  assert.ok(result.overview.balance.length)
  const empty=summarizeTacticalReplay({...recording(),frames:[]},record)
  assert.deepEqual(empty.recommendations,[])
  assert.match(empty.summary,/ваши 142.*противника 95/)
  assert.equal(empty.verdict?.confidence,'limited')
  assert.deepEqual(empty.verdict?.factorIds,[])
  assert.doesNotMatch(empty.conclusion,/недостаточно|мало данных/)
})
