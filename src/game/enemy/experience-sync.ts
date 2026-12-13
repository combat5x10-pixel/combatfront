import {auth} from '../../firebase/config'
import {syncPendingCommanderReplays} from '../academy/replay-mirror-queue'
import {brigadeApi} from '../brigade/network'
import {getTrainingRecords} from '../../firebase/training'
import {getReplayWithSource} from '../../firebase/replays'
import {buildEnemyBattleReport} from './battle-report'
import {listBrigadeArchives,loadBrigadeArchive} from '../brigade/archive'
import {staffReport,saveStaffReport} from '../brigade/reports'
import {saveEnemyReport,syncPendingReportUploads} from '../reportDelivery'
const pendingByOwner=new Map<string,Promise<void>>()
/** Retry from durable battle archives; no work in the simulation tick. */
export function syncCommanderExperience(options:{maxReports?:number;signal?:AbortSignal}={}):Promise<void>{
 const uid=auth.currentUser?.uid;if(!uid)return Promise.resolve()
 const pending=pendingByOwner.get(uid);if(pending)return pending
 const task=(async()=>{
  options.signal?.throwIfAborted()
  await syncPendingReportUploads()
  void syncPendingCommanderReplays(uid).catch(()=>{})
  options.signal?.throwIfAborted()
  const limit=options.maxReports??5
  const results=await Promise.allSettled([getTrainingRecords(),brigadeApi<{experienceIds?:string[];reports:Array<{id:string;experienceRevision?:number}>}>('enemy-reports',undefined,12000,undefined,options.signal),listBrigadeArchives(uid),brigadeApi<{experienceIds?:string[];reports:Array<{id:string;experienceRevision?:number}>}>('reports',undefined,12000,undefined,options.signal)])
  options.signal?.throwIfAborted()
  const records=results[0].status==='fulfilled'?results[0].value:[],cloud=results[1].status==='fulfilled'?results[1].value:null
  const local=results[2].status==='fulfilled'?results[2].value:[],brigade=results[3].status==='fulfilled'?results[3].value:null
  const ids=new Set(cloud?.experienceIds??cloud?.reports.filter(r=>r.experienceRevision===1).map(r=>r.id)),brigadeIds=new Set(brigade?.experienceIds??brigade?.reports.filter(r=>r.experienceRevision===1).map(r=>r.id))
  // Bounded catch-up per visit: keep chat and battle startup responsive.
  for(const record of records.filter(r=>cloud&&!ids.has(r.id)).slice(0,limit)){
   options.signal?.throwIfAborted()
   if(auth.currentUser?.uid!==uid)return
   const replay=await getReplayWithSource(record.id,'training').catch(()=>({recording:null}))
   if(auth.currentUser?.uid!==uid)return
   await saveEnemyReport(buildEnemyBattleReport(record,replay.recording),options.signal)
  }
  for(const item of local.filter(r=>brigade&&!brigadeIds.has(r.id)).slice(0,limit)){
   options.signal?.throwIfAborted()
   const entry=await loadBrigadeArchive(uid,item.id);if(auth.currentUser?.uid!==uid)return
   if(entry)await saveStaffReport(staffReport(entry.recording,entry.side,entry.finishedAt))
  }
 })().finally(()=>{if(pendingByOwner.get(uid)===task)pendingByOwner.delete(uid)})
 pendingByOwner.set(uid,task);return task
}

const writes=new Set<Promise<unknown>>()
export function recordExperience(report:ReturnType<typeof buildEnemyBattleReport>):void{
 const write=(report.battle.mode==='training'?saveEnemyReport(report):saveStaffReport(report)).catch(error=>{console.warn('[reports] Finished report awaits delivery',error)}).finally(()=>writes.delete(write));writes.add(write)
}
export async function finishExperienceWrites():Promise<void>{await Promise.allSettled([...writes])}
