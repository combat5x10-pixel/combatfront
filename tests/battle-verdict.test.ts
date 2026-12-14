import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildBattleVerdict } from '../src/game/battleVerdict'
import { investigateBattle, type BattleInvestigation, type BattleHypothesis } from '../src/game/battleInvestigation'
import { summarizeTacticalReplay } from '../src/game/tacticalDebrief'
import { createArtilleryCounters } from '../src/core/artilleryMetrics'
import type { BattleRecord, ReplayRecording } from '../src/types'

const record: BattleRecord = { id:'verdict',roomCode:'TRAIN-verdict',side:'blue',mapId:'flat-v1',opponentName:'ИИ',outcome:'victory',reason:'captured',ownLosses:38,enemyLosses:55,durationSeconds:16,finishedAt:1,replayAvailable:true }
const factor = (id:string, mechanism:BattleHypothesis['mechanism'], extra:Partial<BattleHypothesis>={}):BattleHypothesis => ({id,mechanism,side:'blue',favorable:true,startSeconds:0,endSeconds:16,status:'supported',claim:'Наблюдаемое действие',reason:'Подтверждённый эффект',evidenceIds:[`${id}-proof`],counterEvidenceIds:[],missingEvidence:[],episodeId:id,impact:120,outcomeLinked:true,outcomeConfidence:'direct',measurements:{committed:120,defenders:40,remaining:110},...extra})
function inquiry(hypotheses:BattleHypothesis[]):BattleInvestigation {
  return {revision:3,headline:'',mainHypothesisId:hypotheses[0]?.id,hypotheses,lineages:[],limitations:[],evidence:hypotheses.map(h=>({id:`${h.id}-proof`,kind:'observation',scope:'local',seconds:0,entityIds:[],eventIds:[],description:h.reason})),episodes:hypotheses.map(h=>({id:h.id,startSeconds:0,endSeconds:16,side:h.side,entityIds:[],cell:{col:9,row:8},mechanism:h.mechanism,observation:h.claim,consequence:h.reason,recommendation:'Проверять сопротивление',evidenceIds:h.evidenceIds}))}
}
test('victory and defeat explain the same causal action from the correct perspective',()=>{
  const i=inquiry([factor('mass','concentration')])
  const win=buildBattleVerdict(i,record),loss=buildBattleVerdict(i,{...record,side:'red',outcome:'defeat'})
  assert.match(win.text,/^Вы победили потому что вы собрали ударный кулак из 120/)
  assert.match(win.text,/120 против 40/)
  assert.match(loss.text,/^Вы потерпели поражение потому что противник собрал/)
  // The gun capture is the mandatory end condition, not part of the explanation.
  assert.doesNotMatch(loss.text,/артиллери|захват/)
  assert.match(loss.text,/120 против 40/)
  assert.deepEqual(win.episodeIds,['mass'])
  assert.doesNotMatch(win.text,/J9|0:16|непрерывн|самостоятельно/)
})
test('complementary factors retain evidence without counting one advance three times',()=>{
  const i=inquiry([factor('mass','concentration'),factor('spatial','sector-breakthrough'),factor('flank','flanking-manoeuvre'),factor('fire','artillery-preparation',{measurements:{artilleryLosses:25}})])
  const v=buildBattleVerdict(i,record)
  assert.deepEqual(v.factorIds,['mass','flank','fire'])
  assert.match(v.text,/25 потерь/)
  assert.ok(v.factorIds.every(id=>v.episodeIds.includes(id)))
  assert.doesNotMatch(v.text,/три прорыва|окружили|пополнени|подавили базу/)
})
test('a useful action by the losing player never becomes the cause of defeat',()=>{
  const i=inquiry([factor('own','concentration',{outcomeLinked:false,outcomeConfidence:'episode'})])
  const v=buildBattleVerdict(i,{...record,outcome:'defeat'})
  assert.equal(v.confidence,'limited')
  assert.doesNotMatch(v.text,/поражение потому что вы собрали/)
  assert.deepEqual(v.factorIds,[])
})
test('unproven hypotheses, missing replays and exits do not acquire invented causal certainty',()=>{
  const i=inquiry([factor('unknown','concentration',{status:'insufficient'})])
  assert.equal(buildBattleVerdict(i,record).factorIds.length,0)
  assert.equal(buildBattleVerdict(inquiry([]),record).confidence,'limited')
  assert.doesNotMatch(buildBattleVerdict(inquiry([factor('mass','concentration')]),{...record,reason:'abandoned'}).text,/потому что/)
  assert.match(buildBattleVerdict(i,{...record,outcome:'draw',reason:'simultaneous'}).text,/вничью/)
})
test('probable contributions remain labelled as assessment and do not fabricate a terminal chain',()=>{
  const v=buildBattleVerdict(inquiry([factor('mass','concentration',{outcomeConfidence:'likely',outcomeLinked:false})]),record)
  assert.equal(v.confidence,'assessment')
  assert.match(v.text,/^Вы победили потому что/)
  assert.doesNotMatch(v.text,/захватом|захватил/)
})
test('a destroyed outcome does not become a captured gun in the verdict',()=>{
  const v=buildBattleVerdict(inquiry([factor('mass','concentration')]),{...record,reason:'destroyed'})
  assert.match(v.text,/ударный кулак/)
  assert.doesNotMatch(v.text,/захват/)
})

function replay():ReplayRecording {
  return {revision:2,authoritative:true,mapId:'flat-v1',tickMs:50,durationSeconds:16,frames:Array.from({length:17},(_,t)=>({tick:t*20,seconds:t,casualties:{blue:38*t/16,red:55*t/16},forces:[
    {id:'spear',side:'blue',kind:t<11?'column':'outpost',x:9,y:Math.max(1,12-t),troops:120-t/2,ready:true},
    {id:'guard',side:'red',kind:'outpost',x:9,y:8,troops:40,ready:true},
    {id:'failed',side:'blue',kind:'column',x:0,y:10,targetY:0,troops:100-5*t,ready:true},
    {id:'stop',side:'red',kind:'outpost',x:0,y:9,troops:120,ready:true},
  ],artillery:[{side:'blue',x:4,y:19,hp:9},{side:'red',x:9,y:0,hp:t<16?9:0}]})),events:[]}
}
test('winning report contains the supporting breakthrough AND the failed attack, without formal exchange cards',()=>{
  const report=summarizeTacticalReplay(replay(),record)
  assert.match(report.conclusion,/^Вы победили потому что/)
  assert.ok(report.verdict!.episodeIds.every(id=>report.episodes.some(e=>e.id===id)))
  assert.ok(report.episodes.some(e=>e.kind==='improvement'&&e.title==='Сосредоточение не обеспечило продвижения'))
  assert.ok(report.episodes.some(e=>e.supportsVerdict&&e.assessment?.includes('ударный кулак')))
  assert.ok(report.episodes.every(e=>!e.id.startsWith('staff-attrition-')))
})
test('artillery advantage requires attributed complete damage, not shots or global loss ratio',()=>{
  const r=replay(), counters=createArtilleryCounters()
  const metric=(side:'blue'|'red',damage:number)=>({...counters[side],troopCasualties:damage,complete:true,durationSeconds:16,efficiency:0,casualtiesPerMinute:0,effectiveShotRate:0,utilizationRate:0})
  r.frames.at(-1)!.artilleryMetrics={blue:metric('blue',40),red:metric('red',5)}
  const measured=investigateBattle(r,record)
  assert.ok(measured.hypotheses.some(h=>h.mechanism==='artillery-attrition'&&h.measurements?.artilleryLosses===40))
  const report=summarizeTacticalReplay(r,record)
  assert.match(report.conclusion,/40:5 в вашу пользу/)
  assert.ok(report.episodes.some(e=>e.title==='Преимущество в применении артиллерии'&&e.supportsVerdict))
  r.frames.at(-1)!.artilleryMetrics!.blue.complete=false
  assert.ok(investigateBattle(r,record).hypotheses.every(h=>h.mechanism!=='artillery-attrition'))
  r.frames.at(-1)!.artilleryMetrics!.blue={...metric('blue',0),shotsFired:100}
  assert.ok(investigateBattle(r,record).hypotheses.every(h=>h.mechanism!=='artillery-attrition'))
})
