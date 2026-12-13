import {listBrigadeArchives,loadBrigadeArchive} from './archive'
import {listStaffReports,loadStaffReport,saveStaffReport,staffReport,type StaffReport} from './reports'
import {mergeReportItems,type StaffReportItem} from './report-selection'
import {readOrCreateStaffReport} from './report-reader'
import {auth} from '../../firebase/config'
import {getReplayWithSource} from '../../firebase/replays'
import {pendingReport,pendingReports} from '../reportDelivery'
import {readReportWithLocalFallback} from '../reportFallback'
export {asksForLatestReport} from './report-selection'
export async function availableStaffReports(owner:string,includeBattalion=false):Promise<StaffReportItem[]>{
 const pending=pendingReports(owner).filter(r=>includeBattalion||r.count!==1)
 const [local,cloud]=await Promise.allSettled([listBrigadeArchives(owner),listStaffReports()])
 if(local.status==='rejected'&&cloud.status==='rejected'&&!pending.length)throw new Error('Не удалось загрузить архив боёв. Повторите попытку.')
 const a=local.status==='fulfilled'?local.value:[],b=cloud.status==='fulfilled'?cloud.value.reports.filter(r=>includeBattalion||r.count!==1):[]
 return mergeReportItems(mergeReportItems(a,pending),b)
}
export async function readStaffReport(owner:string,id:string):Promise<StaffReport>{
 const checkOwner=()=>{if((auth.currentUser?.uid??'local')!==owner)throw Object.assign(new Error('Аккаунт изменился. Откройте чат заново.'),{status:401})}
 checkOwner()
 return readOrCreateStaffReport(id,{
  readSaved:async id=>readReportWithLocalFallback(async()=>{const result=await loadStaffReport(id);checkOwner();return result.report},async()=>{
   checkOwner();const queued=pendingReport(owner,'reports',id);if(queued)return queued
   const entry=await loadBrigadeArchive(owner,id);checkOwner()
   return entry?staffReport(entry.recording,entry.side,entry.finishedAt):undefined
  }),
  readArchive:async id=>{
   checkOwner()
   // An optional archive on this device may be absent or unavailable. A saved
   // cloud report remains usable; authentication/network errors above do not
   // take this fallback path.
   const entry=await loadBrigadeArchive(owner,id).catch(()=>null)
   checkOwner();return entry
  },
  createReport:entry=>staffReport(entry.recording,entry.side,entry.finishedAt),
  save:report=>{checkOwner();return saveStaffReport(report)},
  readBattalionReplay:async(id,mode)=>{checkOwner();try{return (await getReplayWithSource(id,mode)).recording}finally{checkOwner()}},
 })
}
