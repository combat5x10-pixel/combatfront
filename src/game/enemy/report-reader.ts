import type {BattleRecord,ReplayRecording} from '../../types'
import {buildEnemyBattleReport,type EnemyBattleReport} from './battle-report'
import {buildBattleStrengthTimeline,compactStrengthTimeline} from '../strengthTimeline'
import {INVESTIGATION_REVISION} from '../battleInvestigation'
import {optionalAnalysisWarning,saveReportWithWarning} from '../reportFallback'

interface EnemyReportStore {
 readSaved(id:string):Promise<EnemyBattleReport>
 findRecord(id:string):Promise<BattleRecord|undefined>
 readReplay(id:string):Promise<ReplayRecording|null>
 save(report:EnemyBattleReport):Promise<unknown>
}

/** Selection and "last report" use this same read-or-create path. */
export async function readOrCreateEnemyReport(id:string,store:EnemyReportStore):Promise<EnemyBattleReport>{
 let saved:EnemyBattleReport|undefined
 try{saved=await store.readSaved(id)}catch(error){
  // Authentication, transport and server errors must remain visible; uploading
  // a fresh copy cannot fix them and hides the actual reason for the failure.
  if((error as {status?:number}|null)?.status!==404)throw error
 }
 if(saved){
  if(saved.strengthTimeline && saved.tactical?.investigation?.revision === INVESTIGATION_REVISION && saved.tactical.reviewSubjectsRevision === 2 && saved.operationAnalysis?.revision === 1)return saved
  let recording:ReplayRecording|null
  try{recording=await store.readReplay(id)}catch(error){
   if((error as {status?:number}|null)?.status===401)throw error
   // The historical report is still usable when its optional replay cannot
   // be retrieved. Report reads and writes never use this fallback.
   return {...saved,syncWarning:optionalAnalysisWarning}
  }
  if(!recording?.frames.length)return saved
  // The analysis is versioned separately from its battle: upgrade conclusions
  // from the same replay, preserving identity, outcome and authored notes.
  const refreshed=saved.battle ? buildEnemyBattleReport(saved.battle,recording) : null
  // A saved report keeps the order journal it was saved with (or none).
  const enriched=refreshed ? {...saved,...refreshed,id:saved.id,title:saved.title,finishedAt:saved.finishedAt,notes:saved.notes,battle:saved.battle,orderJournal:saved.orderJournal}
    : {...saved,strengthTimeline:compactStrengthTimeline(buildBattleStrengthTimeline(recording))}
  return saveReportWithWarning(enriched,store.save)
 }
 const record=await store.findRecord(id)
 if(!record)throw new Error('Учебный бой не найден')
 const recording=await store.readReplay(id)
 const report=buildEnemyBattleReport(record,recording)
 return saveReportWithWarning(report,store.save)
}
