import {getOperationalBriefing} from '../../core/maps/operationalBriefing'
import {getMapDefinition} from '../../core/maps/catalog'
import {FIELD_RULES_LABELS} from '../../ui/fieldRules'
import {summarizeTacticalReplay,type TacticalDebrief} from '../tacticalDebrief'
import type {StaffReport} from '../brigade/reports'
import type {BattleRecord,ReplayRecording,ReplayEvent} from '../../types'
import {buildBattleStrengthTimeline,compactStrengthTimeline} from '../strengthTimeline'
import {operationInsights} from '../brigade/debrief'
import {battleComparisonContexts,type BattleComparisonContext} from '../academy/comparison'
import {battalionBehaviorEvidence} from '../academy/provenance'
import {battalionTacticalObservations} from '../tactics/observations'
import {recordingOrderJournal,type PackedOrderJournal} from '../orderJournal'
export interface EnemyBattleReport extends StaffReport {comparisonContexts?:{player?:BattleComparisonContext;commanders:Record<string,BattleComparisonContext>};battleMode:'battalion';terrain?:Pick<ReturnType<typeof getOperationalBriefing>,'story'|'allPoints'|'crossings'|'closedEdges'|'artilleryFlanks'>;battle:BattleRecord;tactical:TacticalDebrief|null;enemyTactical:TacticalDebrief|null;battleEvents:ReplayEvent[];
 /** Every command of both sides (see orderJournal.ts); absent on reports saved before 14.12.2026. */
 orderJournal?:PackedOrderJournal}
export function enemyBattleReportTitle(record:Pick<BattleRecord,'mapId'|'outcome'|'fieldRules'>):string{
 const outcome={victory:'Победа игрока',defeat:'Поражение игрока',draw:'Ничья',abandoned:'Бой прекращён'}[record.outcome]
 // Classic titles stay as they were; other rule modes are named in the title.
 return `${getMapDefinition(record.mapId).name} · ${outcome}${record.fieldRules?` · ${FIELD_RULES_LABELS[record.fieldRules]}`:''}`
}
export function buildEnemyBattleReport(record:BattleRecord,recording:ReplayRecording|null):EnemyBattleReport{
 const tactical=recording?.frames.length?summarizeTacticalReplay(recording,record):null
 const enemyRecord:BattleRecord={...record,side:record.side==='blue'?'red':'blue',ownLosses:record.enemyLosses,enemyLosses:record.ownLosses,outcome:record.outcome==='victory'?'defeat':record.outcome==='defeat'?'victory':record.outcome}
 const enemyTactical=recording?.frames.length?summarizeTacticalReplay(recording,enemyRecord):null
 const {story,allPoints,crossings,closedEdges,artilleryFlanks}=getOperationalBriefing(record.mapId)
 const title=enemyBattleReportTitle(record)
 // Both perspectives share one complete identity/evidence table at report root.
 // Do not serialize the same potentially large trajectories three times.
 const compact=(d:TacticalDebrief|null)=>d?{...d,operationAnalysis:undefined,terrainEvidence:undefined}:null
 return {tacticalObservations:battalionTacticalObservations(record,recording),comparisonContexts:battleComparisonContexts(record,recording),tacticalExecution:recording?.tacticalExecution,...battalionBehaviorEvidence(record,recording),experienceRevision:1,operationAnalysis:tactical?.operationAnalysis,terrainEvidence:tactical?.terrainEvidence,...(recording?.frames.length?{strengthTimeline:compactStrengthTimeline(buildBattleStrengthTimeline(recording))}:{}),id:record.id,battleMode:'battalion',terrain:{story,allPoints,crossings,closedEdges,artilleryFlanks},battle:record,tactical:compact(tactical),enemyTactical:compact(enemyTactical),battleEvents:(recording?.events??[]).slice(-500),...(recording?{orderJournal:recordingOrderJournal(recording)}:{}),title,side:record.side,count:1,finishedAt:record.finishedAt,durationSeconds:record.durationSeconds,
 conclusion:tactical?`${tactical.conclusion}\n${tactical.summary}`:`Итог боя: ${title}. Потери игрока: ${record.ownLosses}, противника: ${record.enemyLosses}. Запись движений недоступна — причины исхода по этим данным установить нельзя.`,
 live:recording?.frames.at(-1)?.forces.filter(f=>f.side===record.side).reduce((n,f)=>n+f.troops,0)??0,casualties:record.ownLosses,reserve:0,inTransit:0,sectors:[],events:[],keyEvents:[],notes:[],recordingNote:tactical?'Анализ по доступной записи; неполнота и пробелы отмечены в выводах.':'Доступны только итоговые показатели, без записи боя.',
 insights:[...(tactical?.episodes??[]).map(e=>({id:e.id,seconds:e.seconds,sector:0,role:'battalion' as const,title:`${e.title} · ${String.fromCharCode(65+e.cell.col)}${e.cell.row+1}`,observation:`${e.decision}\n${e.consequence}`,recommendation:e.alternative,severity:'info' as const})),...(enemyTactical?.episodes??[]).map(e=>({id:'enemy-'+e.id,seconds:e.seconds,sector:0,role:'battalion' as const,title:'Противник: '+e.title,observation:`${e.decision}\n${e.consequence}`,recommendation:e.alternative,severity:'info' as const})),...(tactical?.operationAnalysis?[...operationInsights(tactical.operationAnalysis,record.side),...operationInsights(tactical.operationAnalysis,enemyRecord.side).map(e=>({...e,id:'enemy-'+e.id,title:'Противник: '+e.title}))]:[])],
 battalionRecommendations:enemyTactical?.recommendations??[]}
}
