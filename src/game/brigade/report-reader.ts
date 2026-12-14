import {buildBrigadeDebrief,type BrigadeRecording} from './debrief'
import type {StaffReport} from './reports'
import type {Side} from '../../core/types'
import {buildBrigadeStrengthTimeline,compactStrengthTimeline} from '../strengthTimeline'
import {buildEnemyBattleReport,type EnemyBattleReport} from '../enemy/battle-report'
import {INVESTIGATION_REVISION} from '../battleInvestigation'
import type {ReplayRecording} from '../../types'
import {optionalAnalysisWarning,saveReportWithWarning} from '../reportFallback'

interface ArchivedReport {recording:BrigadeRecording;side:Side;finishedAt:number}
interface StaffReportStore {
 readSaved(id:string):Promise<StaffReport>
 readArchive(id:string):Promise<ArchivedReport|null>
 createReport(entry:ArchivedReport):StaffReport
 save(report:StaffReport):Promise<unknown>
 readBattalionReplay?(id:string,mode:'training'|'online'):Promise<ReplayRecording|null>
}

/** Upgrade causal analysis from the archive once, preserving identity and user notes. */
export async function readOrCreateStaffReport(id:string,store:StaffReportStore):Promise<StaffReport>{
 let saved:StaffReport|undefined
 try{saved=await store.readSaved(id)}catch(error){
  if((error as {status?:number}|null)?.status!==404)throw error
 }
 if(saved?.count===1){
  const battalion=saved as EnemyBattleReport
  const currentAnalysis=battalion.tactical?.investigation?.revision===INVESTIGATION_REVISION&&battalion.tactical.reviewSubjectsRevision===2&&battalion.operationAnalysis?.revision===1
  if(!battalion.battle||currentAnalysis||!store.readBattalionReplay)return saved
  let replay:ReplayRecording|null
  try{replay=await store.readBattalionReplay(battalion.battle.id,battalion.battle.mode==='training'?'training':'online')}catch(error){
   if((error as {status?:number}|null)?.status===401)throw error
   return {...saved,syncWarning:optionalAnalysisWarning}
  }
  if(!replay?.frames.length)return saved
  const refreshed=buildEnemyBattleReport(battalion.battle,replay)
  // A saved report keeps the order journal it was saved with (or none).
  const enriched={...saved,...refreshed,id:saved.id,title:saved.title,finishedAt:saved.finishedAt,notes:saved.notes,battle:battalion.battle,orderJournal:battalion.orderJournal}
  return saveReportWithWarning(enriched,store.save)
 }
 const needsAnalysis=!!saved&&saved.count>1&&((saved.analysisRevision??0)<3||!saved.brigadeInvestigation||saved.reviewSubjectsRevision!==2||saved.operationAnalysis?.revision!==1)
 if(saved?.strengthTimeline&&!needsAnalysis)return saved
 let entry:ArchivedReport|null
 try{entry=await store.readArchive(id)}catch(error){
  if(!saved||(error as {status?:number}|null)?.status===401)throw error
  return {...saved,syncWarning:optionalAnalysisWarning}
 }
 if(saved){
  if(!entry?.recording.frames.length)return saved
  const rebuilt=needsAnalysis?buildBrigadeDebrief(entry.recording,saved.side):{}
  const enriched:StaffReport={...saved,...rebuilt,title:saved.title,
   ...(needsAnalysis?{enemyDebrief:{...buildBrigadeDebrief(entry.recording,saved.side==='blue'?'red':'blue'),operationAnalysis:undefined,terrainEvidence:undefined}} : {}),
   strengthTimeline:saved.strengthTimeline??compactStrengthTimeline(buildBrigadeStrengthTimeline(entry.recording))}
  return saveReportWithWarning(enriched,store.save)
 }
 if(!entry)throw Object.assign(new Error('Отчёт недоступен. Выберите другой бой или повторите загрузку.'),{status:404})
 return store.createReport(entry)
}
