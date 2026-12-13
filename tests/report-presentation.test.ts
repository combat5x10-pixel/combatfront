import test from 'node:test'
import assert from 'node:assert/strict'
import { battalionReportHtml, playerReportEpisodes } from '../src/ui/battleReport'
import { artillerySummaryHtml } from '../src/ui/artilleryReport'
import { createArtilleryCounters, normalizeArtilleryMetric } from '../src/core/artilleryMetrics'
import type { TacticalDebrief, TacticalEpisode } from '../src/game/tacticalDebrief'
import type { BattleRecord } from '../src/types'

const record: BattleRecord = {id:'report',roomCode:'TRAIN-report',side:'blue',mapId:'flat-v1',outcome:'victory',reason:'captured',ownLosses:10,enemyLosses:20,durationSeconds:80,finishedAt:1,replayAvailable:true,opponentName:'ИИ'}
const episode = (i:number):TacticalEpisode => ({id:`moment-${i}`,kind:'improvement',title:`Решение ${i}`,seconds:i+10,cell:{col:4,row:8},decision:'Резерв направлен на участок.',consequence:'Подкрепление прибыло после потери позиции.',alternative:'Учитывать время подхода.',evidenceEventIds:[`internal-event-${i}`],weight:i,supportsVerdict:i===0})
const report = ():TacticalDebrief => ({conclusion:'Вы победили потому что создали местный перевес.',summary:'Потери: ваши 10, противника 20.',episodes:Array.from({length:40},(_,i)=>episode(i)),recommendations:['Учитывать время подхода.'],overview:{conclusion:'',balance:[],course:[],recommendations:[]},staffFacts:[],investigation:{revision:3,headline:'',hypotheses:[],episodes:[],evidence:[],lineages:[],limitations:[]}})

test('hundreds of raw events do not grow the player report or displace the decisive replay anchor',()=>{
  const data=report(),baseline=battalionReportHtml(data,record)
  data.operationAnalysis={revision:1,operations:Array.from({length:500},(_,i)=>({id:`raw-${i}`,observation:'Итог не установлен',consequence:'Клетка достигнута',unitIds:['internal-unit-id']})) as any,limitations:['internal diagnostics']}
  data.terrainEvidence=Array.from({length:60},(_,i)=>({id:`terrain-${i}`,description:'Служебное измерение'})) as any
  const html=battalionReportHtml(data,record)
  assert.equal(html,baseline)
  assert.equal(data.operationAnalysis.operations.length,500,'evidence remains available to HQ and investigations')
  assert.equal(playerReportEpisodes(data).length,4)
  assert.match(html,/data-insight-id="moment-0"/)
  assert.match(html,/data-insight-seconds="10" data-insight-col="4" data-insight-row="8"/)
  assert.doesNotMatch(html,/internal-event|internal-unit|Итог не установлен|Клетка достигнута/)
})

test('duplicate observations do not crowd out distinct lessons and report text is escaped',()=>{
  const data=report();data.episodes=[episode(0),...Array.from({length:20},(_,i)=>({...episode(i+1),title:'<script>Повтор</script>'}))]
  const selected=playerReportEpisodes(data)
  assert.equal(selected.length,2)
  const html=battalionReportHtml(data,record)
  assert.doesNotMatch(html,/<script>/)
  assert.match(html,/&lt;script&gt;/)
})

test('artillery report describes attributed damage, never repeats a gun-objective counter',()=>{
  const metric=normalizeArtilleryMetric({...createArtilleryCounters().blue,shotsFired:4,shotsResolved:4,effectiveShots:2,troopCasualties:12,enemyGunsNeutralized:1,enemyGunsDestroyedByShells:1,complete:true,durationSeconds:30})!
  assert.ok(metric)
  const html=artillerySummaryHtml(metric)
  assert.match(html,/12 бойцов/)
  assert.match(html,/Выстрелов: 4/)
  assert.doesNotMatch(html,/нейтрализовано|уничтожено орудий|HP|юнита\/выстрел/)
  assert.equal(artillerySummaryHtml(undefined),'','old recordings must not invent zero performance')
  assert.match(artillerySummaryHtml({...metric,complete:false}),/часть боя/)
})

test('single-battalion report rejects impossible multiple-gun counters rather than laundering them',()=>{
  const metric={...createArtilleryCounters().blue,complete:true,durationSeconds:30}
  assert.equal(normalizeArtilleryMetric({...metric,enemyGunsNeutralized:2}),undefined)
  assert.equal(normalizeArtilleryMetric({...metric,ownGunsLost:2}),undefined)
})
