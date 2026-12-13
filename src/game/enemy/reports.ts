import {auth} from '../../firebase/config'
import {getTrainingRecords} from '../../firebase/training'
import {getReplayWithSource} from '../../firebase/replays'
import {brigadeApi} from '../brigade/network'
import {availableStaffReports,readStaffReport} from '../brigade/report-access'
import {loadStaffReport,saveStaffReport,type StaffReport} from '../brigade/reports'
import {mergeReportItems,type StaffReportItem} from '../brigade/report-selection'
import type {EnemyMode} from '../../core/enemy-ai'
import {enemyBattleReportTitle,type EnemyBattleReport} from './battle-report'
import {readOrCreateEnemyReport} from './report-reader'
import {buildEnemyBattleReport} from './battle-report'
import {saveEnemyReport,pendingReport,pendingReports} from '../reportDelivery'
import {readReportWithLocalFallback,saveReportWithWarning} from '../reportFallback'
import {listReportCatalog} from '../reportCatalog'
import type {BattleRecord,ReplayRecording} from '../../types'

/** Opening a battle analysis also makes its concrete review subjects available
 * in the profile. Reuse the loaded replay and preserve saved report metadata. */
export async function syncOpenedBattleReport(record:BattleRecord,recording:ReplayRecording):Promise<void>{
 const owner=auth.currentUser?.uid
 if(!owner)return
 const checkOwner=()=>{if(auth.currentUser?.uid!==owner)throw Object.assign(new Error('Аккаунт изменился'),{status:401})}
 const training=record.mode==='training'
 await readOrCreateEnemyReport(record.id,{
  readSaved:async id=>{checkOwner();const result=training
   ?await brigadeApi<{report:EnemyBattleReport}>('enemy-reports?id='+encodeURIComponent(id))
   :await loadStaffReport(id);checkOwner();return result.report as EnemyBattleReport},
  findRecord:async()=>{checkOwner();return record},
  readReplay:async()=>{checkOwner();return recording},
  save:async report=>{checkOwner();if(training)await saveEnemyReport(report);else await saveStaffReport(report);checkOwner()},
 })
}
export async function availableEnemyReports(mode:EnemyMode):Promise<StaffReportItem[]>{
 if(mode==='brigade')return availableStaffReports(auth.currentUser?.uid??'local')
 const pending=pendingReports(auth.currentUser?.uid??'local').filter(r=>r.count===1)
 const [journal,cloud]=await Promise.allSettled([getTrainingRecords(),listReportCatalog('enemy-reports')])
 if(journal.status==='rejected'&&cloud.status==='rejected'&&!pending.length)throw new Error('Не удалось загрузить учебные бои. Повторите попытку.')
 return mergeReportItems(mergeReportItems(journal.status==='fulfilled'?journal.value.map(r=>({id:r.id,title:enemyBattleReportTitle(r),count:1,side:r.side,finishedAt:r.finishedAt,durationSeconds:r.durationSeconds})):[],pending),cloud.status==='fulfilled'?cloud.value.reports:[])
}
export async function readEnemyReport(mode:EnemyMode,id:string):Promise<StaffReport>{
 const owner=auth.currentUser?.uid??'local'
 const checkOwner=()=>{if((auth.currentUser?.uid??'local')!==owner)throw Object.assign(new Error('Аккаунт изменился. Откройте чат заново.'),{status:401})}
 if(mode==='brigade'){const r=await readStaffReport(owner,id);checkOwner();const result=await saveReportWithWarning(r,saveStaffReport);checkOwner();return result}
 return readOrCreateEnemyReport(id,{
  readSaved:async id=>readReportWithLocalFallback(async()=>{const result=await brigadeApi<{report:EnemyBattleReport}>('enemy-reports?id='+encodeURIComponent(id));checkOwner();return result.report},async()=>{
   checkOwner();const queued=pendingReport(owner,'enemy-reports',id);if(queued)return queued as EnemyBattleReport
   const record=(await getTrainingRecords()).find(record=>record.id===id);checkOwner();if(!record)return undefined
   const recording=(await getReplayWithSource(id,'training')).recording;checkOwner()
   return buildEnemyBattleReport(record,recording)
  }),
  findRecord:async id=>{checkOwner();const records=await getTrainingRecords();checkOwner();return records.find(r=>r.id===id)},
  readReplay:async id=>{checkOwner();try{return (await getReplayWithSource(id,'training')).recording}finally{checkOwner()}},
  save:async report=>{checkOwner();await saveEnemyReport(report);checkOwner()},
 })
}
