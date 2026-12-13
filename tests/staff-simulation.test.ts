import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import { createMatchConfig } from '../src/core/match'
import { deployTroops } from '../src/core/mechanics/mechanic1/update'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'
import { createReplayTracker, observeReplayState } from '../src/game/replayRecorder'
import { storeReplayFrame } from '../src/game/replayFrame'
import { summarizeTacticalReplay } from '../src/game/tacticalDebrief'
import type { BattleRecord, ReplayFrame, ReplayRecording } from '../src/types'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'

const position = (id:string,side:'blue'|'red',x:number,y:number):Outpost => ({id,side,x,y,troops:100,level:4,range:4,size:4,ready:true,connected:false,buildTimer:0,buildDuration:0,withdrawalLocked:false})
for (const delay of [30,80]) test(`actual simulation with a delayed ${delay}s raid yields a meaningful report without orders`,()=>{
  const match=createMatchConfig('mining-v1','blue',731)
  const state=mechanic1.init('blue',{match})
  state.redArt.x=0;state.blueArt.x=9
  state.outposts=[position('blue-front','blue',4,10),position('red-front','red',5,10),position('raid-reserve','blue',0,6)]
  const tracker=createReplayTracker(), frames:ReplayFrame[]=[]
  storeReplayFrame(frames,observeReplayState(tracker,state),true)
  for(let tick=0;tick<3000&&state.phase==='playing';tick++) {
    if(tick===delay*20) assert.ok(deployTroops(state,0,6,0,1,'blue',100))
    mechanic1.update(state,.05)
    const oldCount=tracker.events.length
    const frame=observeReplayState(tracker,state)
    const transition=tracker.events.slice(oldCount).some(e=>['arrival','merge','position-lost','match-end'].includes(e.type))
    if(tick%10===0||transition||state.phase==='ended') storeReplayFrame(frames,frame,true)
  }
  assert.equal(state.phase,'ended')
  assert.equal(state.winner,'blue')
  assert.ok(state.stats.casualties.blue+state.stats.casualties.red>50)
  const record:BattleRecord={id:`sim-${delay}`,roomCode:'SIM',side:'blue',opponentName:'ИИ',mapId:match.mapId,outcome:'victory',reason:state.endReason!,ownLosses:state.stats.casualties.blue,enemyLosses:state.stats.casualties.red,durationSeconds:state.gameTime,finishedAt:1,replayAvailable:true,mode:'training'}
  const replay:ReplayRecording={revision:2,authoritative:true,mapId:match.mapId,mapRevision:match.mapRevision,rulesRevision:match.rulesRevision,tickMs:50,durationSeconds:state.gameTime,blueNickname:'Blue',redNickname:'Red',frames,events:[]}
  const report=summarizeTacticalReplay(replay,record)
  assert.ok(report.investigation.hypotheses.some(h=>h.status==='supported'&&h.outcomeLinked))
  assert.ok(report.episodes.some(e=>/A7.*A2/.test(e.decision)))
  assert.match(report.conclusion,/^Вы победили потому что/); assert.match(report.conclusion,/прикрытие|фланг/)
  assert.doesNotMatch(report.conclusion,/недостаточно|мало данных/)
  console.log(JSON.stringify({raidAfter:delay,duration:state.gameTime,ownLosses:record.ownLosses,enemyLosses:record.enemyLosses,episodes:report.episodes.map(e=>e.title)}))
})

for (const seed of [913]) test(`ordinary bot battle ${seed} produces a tactical explanation with and without merge events`,()=>{
 // This archived regression establishes its causal chain under the original rules.
 const match=createMatchConfig('mining-v1','blue',seed); match.terrainRules=1; delete match.logisticsRules
 const state=mechanic1.init('blue',{match})
 const bots={blue:createBotCtx('tactical'),red:createBotCtx('basic')},tracker=createReplayTracker(),frames:ReplayFrame[]=[]
 storeReplayFrame(frames,observeReplayState(tracker,state),true)
 for(let tick=0;tick<4800&&state.phase==='playing';tick++){
  mechanic1.update(state,.05)
  updateBot(state,bots.blue,{side:'blue'});updateBot(state,bots.red,{side:'red'})
  const frame=observeReplayState(tracker,state)
  if(tick%10===0||state.phase==='ended')storeReplayFrame(frames,frame,true)
 }
 const record:BattleRecord={id:`duel-${seed}`,roomCode:'SIM',side:'blue',opponentName:'ИИ',mapId:match.mapId,outcome:state.winner==='blue'?'victory':state.winner==='red'?'defeat':'draw',reason:state.endReason??'destroyed',ownLosses:state.stats.casualties.blue,enemyLosses:state.stats.casualties.red,durationSeconds:state.gameTime,finishedAt:1,replayAvailable:true,mode:'training'}
 const replay:ReplayRecording={revision:2,authoritative:true,mapId:match.mapId,tickMs:50,durationSeconds:state.gameTime,frames,events:tracker.events}
 for(const events of [tracker.events,[]]){
  const started=performance.now(),report=summarizeTacticalReplay({...replay,events},record),analysisMs=performance.now()-started
  const main=report.investigation.hypotheses.find(h=>h.id===report.investigation.mainHypothesisId)
  assert.ok(main,`seed ${seed}, ${events.length} events: ${report.conclusion}`)
  assert.equal(main.status,'supported')
  assert.doesNotMatch(report.conclusion,/не установила|непрерывную связь|не доказана/)
  assert.ok(report.episodes.length)
  assert.match(report.conclusion,/^Вы (победили|потерпели поражение) потому что/)
  assert.ok(report.verdict!.episodeIds.every(id=>report.episodes.some(e=>e.id===id&&e.supportsVerdict)))
  console.log(JSON.stringify({conclusion:report.conclusion}))
  console.log(JSON.stringify({seed,seconds:state.gameTime,outcome:record.outcome,events:events.length,analysisMs,mechanism:main.mechanism,confidence:main.outcomeConfidence}))
 }
})
