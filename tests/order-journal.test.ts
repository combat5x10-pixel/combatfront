import test from 'node:test'
import assert from 'node:assert/strict'
import {buildEnemyBattleReport} from '../src/game/enemy/battle-report'
import {readOrCreateEnemyReport} from '../src/game/enemy/report-reader'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import {createMatchConfig} from '../src/core/match'
import {createReplayTracker,observeReplayState,recordReplayCommand,canonicalizeReplayTerminalEvent} from '../src/game/replayRecorder'
import {orderEntriesFromEvents,packOrderJournal,unpackOrderJournal,recordingOrderJournal,sideTempo,orderJournalShapeValid,type OrderJournalEntry} from '../src/game/orderJournal'
import {staffBattalionReportProblem,orderJournalValid} from '../shared/report-schema.mjs'
import type {BattleRecord,ReplayRecording} from '../src/types'
import type {PlayerAction} from '../src/core/types'

const record:BattleRecord={id:'TRAIN-journal',roomCode:'TRAIN-journal',mode:'training',side:'blue',mapId:'flat-v1',opponentName:'ИИ',difficulty:'exam',outcome:'victory',reason:'captured',ownLosses:1,enemyLosses:2,finishedAt:5000,durationSeconds:0,replayAvailable:true}

/** A recorded battle with far more than 500 events: every tick an order of
 * one side (some refused) plus the ordinary recorder events. */
function recordedBattle(seconds=60){
  const match=createMatchConfig('flat-v1','blue',4242),state=initGameState('blue',{match})
  const tracker=createReplayTracker(),frames=[observeReplayState(tracker,state)]
  const issued:Array<{side:'blue'|'red';accepted:boolean;type:string}>=[]
  for(let tick=0;tick<seconds*20;tick++){
    updateGameState(state,.05)
    if(tick%2===0){
      const side=tick%4===0?'blue':'red',accepted=tick%10!==0
      const type=tick%6===0?'artillery':tick%14===0?'art_move':'deploy'
      const action:PlayerAction={type:type as PlayerAction['type'],payload:type==='deploy'?{fromX:tick%10,fromY:tick%20,toX:(tick+3)%10,toY:(tick+5)%20,percentage:50}:{toX:tick%10,toY:(tick+7)%20}}
      recordReplayCommand(tracker,state,side,accepted?action:null,{col:tick%10,row:tick%20},{col:(tick+3)%10,row:(tick+5)%20},true)
      issued.push({side,accepted,type})
    }
    if(tick%20===0)frames.push(observeReplayState(tracker,state))
  }
  state.phase='ended';state.winner='blue';state.endReason='captured'
  frames.push(observeReplayState(tracker,state));canonicalizeReplayTerminalEvent(tracker,state)
  const replay:ReplayRecording={revision:2,authoritative:true,mapId:match.mapId,mapRevision:match.mapRevision,rulesRevision:match.rulesRevision,tickMs:50,durationSeconds:state.gameTime,blueNickname:'B',redNickname:'R',frames,events:tracker.events}
  return {replay,issued,state}
}

test('pack/unpack round trip keeps every field, including refused orders and absent coordinates',()=>{
  const entries:OrderJournalEntry[]=[
    {tick:3,seconds:.15,side:'blue',action:'deploy',from:{col:4,row:17},to:{col:4,row:9},percentage:75,accepted:true},
    {tick:3,seconds:.15,side:'red',action:'artillery',from:{col:5,row:0},to:{col:2,row:18},accepted:true},
    {tick:40,seconds:2,side:'red',action:'art_move',to:{col:9,row:1},accepted:true},
    {tick:41,seconds:2.05,side:'blue',action:'deploy',from:{col:0,row:19},to:{col:9,row:0},percentage:33.33,accepted:false},
    {tick:90,seconds:4.5,side:'blue',action:'unknown',accepted:false},
  ]
  const packed=packOrderJournal(entries)
  assert.equal(packed.count,5);assert.equal(orderJournalShapeValid(packed),true);assert.equal(orderJournalValid(packed),true)
  assert.deepEqual(unpackOrderJournal(JSON.parse(JSON.stringify(packed))),entries)
  // Six small integer arrays, not objects per order.
  assert.deepEqual(Object.keys(packed).sort(),['cols','complete','count','dt','f','k','ms','p','revision','to'])
})

test('report keeps the complete journal of both sides while battleEvents stays the last 500',()=>{
  const {replay,issued}=recordedBattle(60)
  assert.ok(replay.events!.length>550,`events: ${replay.events!.length}`)
  const report=buildEnemyBattleReport({...record,durationSeconds:replay.durationSeconds},replay)
  assert.equal(report.battleEvents.length,500)
  const journal=report.orderJournal!
  assert.equal(journal.complete,true)
  assert.equal(journal.count,issued.length)
  const entries=unpackOrderJournal(journal)!
  assert.deepEqual(entries.map(e=>[e.side,e.accepted]),issued.map(o=>[o.side,o.accepted]))
  assert.equal(entries.filter(e=>!e.accepted).length,issued.filter(o=>!o.accepted).length)
  // First order of the battle is present (the 500-event tail had lost it).
  assert.ok(entries[0].seconds<.2)
  // Tick order and exact times survive.
  for(let i=1;i<entries.length;i++)assert.ok(entries[i].tick>=entries[i-1].tick)
  const commands=replay.events!.filter(e=>e.type==='command'||e.type==='command-rejected')
  assert.deepEqual(entries.map(e=>e.tick),commands.map(e=>e.tick))
  assert.equal(staffBattalionReportProblem(JSON.parse(JSON.stringify(report))),null)
  // Compact: well under 20 bytes per order as JSON.
  assert.ok(JSON.stringify(journal).length<issued.length*20,`${JSON.stringify(journal).length} bytes for ${issued.length}`)
  const blue=sideTempo(entries,'blue',replay.durationSeconds)
  assert.equal(blue.orders,issued.filter(o=>o.side==='blue').length)
  assert.equal(blue.peak10s,50) // one blue order every 0.2 s
})

test('a recording that begins late or stops early yields an explicitly incomplete journal',()=>{
  const {replay}=recordedBattle(20)
  const late={...replay,frames:replay.frames.slice(5)}
  assert.deepEqual([recordingOrderJournal(late).complete,recordingOrderJournal(late).fromSeconds],[false,late.frames[0].seconds])
  const recovered={...replay,recoveredFromSeconds:12}
  assert.deepEqual([recordingOrderJournal(recovered).complete,recordingOrderJournal(recovered).untilSeconds],[false,12])
  assert.equal(recordingOrderJournal(replay).complete,true)
})

test('reports without a replay have no journal; malformed journals are rejected by the server schema',()=>{
  const report=buildEnemyBattleReport(record,null)
  assert.equal(report.orderJournal,undefined)
  assert.equal(staffBattalionReportProblem(JSON.parse(JSON.stringify(report))),null)
  const {replay}=recordedBattle(5)
  const good=JSON.parse(JSON.stringify(buildEnemyBattleReport({...record,durationSeconds:replay.durationSeconds},replay)))
  for(const broken of [{...good.orderJournal,count:good.orderJournal.count+1},{...good.orderJournal,revision:2},{...good.orderJournal,k:good.orderJournal.k.map(()=>99)},'packed'])
    assert.match(String(staffBattalionReportProblem({...good,orderJournal:broken})),/журнал приказов/)
  assert.equal(unpackOrderJournal({...good.orderJournal,dt:[]}),null)
})

test('old saved reports stay as they are: no journal is added on read or on analysis upgrade',async()=>{
  const {replay}=recordedBattle(10)
  const fresh=buildEnemyBattleReport({...record,durationSeconds:replay.durationSeconds},replay)
  // Current analysis, saved before the journal existed: returned untouched, no write.
  const {orderJournal:_current,...current}=JSON.parse(JSON.stringify(fresh))
  let writes=0
  const store=(saved:any)=>({readSaved:async()=>structuredClone(saved),findRecord:async()=>record,readReplay:async()=>replay,save:async(r:any)=>{writes++;return r}})
  const read=await readOrCreateEnemyReport(record.id,store(current))
  assert.equal(writes,0);assert.equal('orderJournal' in read,false);assert.deepEqual(read,current)
  // Outdated analysis is upgraded from the replay, but the saved record keeps
  // its own (absent) journal.
  const outdated={...current,operationAnalysis:undefined}
  const upgraded=await readOrCreateEnemyReport(record.id,store(outdated))
  assert.equal(writes,1);assert.equal(JSON.parse(JSON.stringify(upgraded)).orderJournal,undefined)
  // A report saved with a journal keeps exactly that journal.
  const withJournal={...outdated,orderJournal:{...fresh.orderJournal!,count:0,dt:[],ms:[],k:[],f:[],to:[],p:[]}}
  const kept=await readOrCreateEnemyReport(record.id,store(withJournal))
  assert.deepEqual(kept.orderJournal,withJournal.orderJournal)
  // Event-level packing reads historical events without a seq.
  assert.equal(orderEntriesFromEvents(replay.events!.map(({seq:_s,...e})=>e)).length,fresh.orderJournal!.count)
})
