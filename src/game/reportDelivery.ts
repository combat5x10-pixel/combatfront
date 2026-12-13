import {auth} from '../firebase/config'
import {queueCommanderReplay,syncPendingCommanderReplays} from './academy/replay-mirror-queue'
import {brigadeApi} from './brigade/network'
import type {StaffReport} from './brigade/reports'
import {queueDurableReport,acknowledgeDurableReport,pendingReportEntries,recordReportFailure,restoreDurableReports,deliveryFailure,type ReportDestination} from './reportOutbox'
export {pendingReports,pendingReportCount,pendingReport} from './reportOutbox'
export const REPORT_DELIVERY_EVENT='combat:report-delivery'

function announce(owner:string,id:string,pending:boolean,error?:string,queued=true):void{
 if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(REPORT_DELIVERY_EVENT,{detail:{owner,id,pending,error,queued}}))
}
const checkOwner=(owner:string)=>{if(auth.currentUser?.uid!==owner)throw Object.assign(new Error('Аккаунт изменился'),{status:401})}
async function deliverQueuedReport(destination:ReportDestination,report:StaffReport,owner=auth.currentUser?.uid,signal?:AbortSignal):Promise<void>{
 if(!owner)throw Object.assign(new Error('Войдите в аккаунт'),{status:401})
 checkOwner(owner)
 const clean={...report,syncWarning:undefined},token=await queueDurableReport(owner,destination,clean)
 queueCommanderReplay(owner,report,destination)
 announce(owner,report.id,true,undefined,!!token)
 try{
  checkOwner(owner)
  const previous=token?JSON.parse(token):null
  if(previous?.failure?.retryable===false)throw Object.assign(new Error(previous.failure.message),previous.failure)
  const result=await brigadeApi<{serviceReview?:{created:number};serviceReviewPending?:boolean}>(destination,{report:clean},30000,undefined,signal);checkOwner(owner)
  if(result.serviceReview?.created&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('combat:service-review-created',{detail:{uid:owner,created:result.serviceReview.created}}))
  if(result.serviceReviewPending)throw Object.assign(new Error('Отчёт сохранён. Служебная проверка ожидает повторной синхронизации.'),{status:503})
  if(token)await acknowledgeDurableReport(owner,destination,report.id,token)
  announce(owner,report.id,false)
  if(typeof document!=='undefined')void syncPendingCommanderReplays(owner).catch(()=>{})
 }catch(error){
  if(token)await recordReportFailure(owner,destination,report.id,token,error)
  const failure=Object.assign(error instanceof Error?error:new Error(String(error)),{reportQueued:!!token})
  if(!token)failure.message='Не удалось сохранить отчёт на устройстве; отправка на сервер также не подтверждена. Причина отправки: '+failure.message
  announce(owner,report.id,true,failure.message,!!token)
  throw failure
 }
}
const sending=new Map<string,{payload:string;request:Promise<void>}>()
export async function deliverReport(destination:ReportDestination,report:StaffReport,owner=auth.currentUser?.uid,signal?:AbortSignal):Promise<void>{
 const key=`${owner}:${destination}:${report.id}`,payload=JSON.stringify({...report,syncWarning:undefined}),active=sending.get(key)
 if(active?.payload===payload)return active.request
 const request=deliverQueuedReport(destination,report,owner,signal).finally(()=>{if(sending.get(key)?.request===request)sending.delete(key)})
 sending.set(key,{payload,request});return request
}
export const saveEnemyReport=(report:StaffReport,signal?:AbortSignal):Promise<void>=>deliverReport('enemy-reports',report,auth.currentUser?.uid,signal)
const syncing=new Map<string,Promise<void>>()
export function syncPendingReportUploads():Promise<void>{
 const owner=auth.currentUser?.uid;if(!owner)return Promise.resolve()
 const pending=syncing.get(owner);if(pending)return pending
 const task=(async()=>{
  await restoreDurableReports(owner).catch(()=>{})
  // Permanently rejected material remains readable but is never resent unchanged.
  let firstFailure:unknown
  for(const entry of pendingReportEntries(owner)){
   checkOwner(owner)
   if(entry.failure?.retryable===false)continue
   try{await deliverReport(entry.destination,entry.report,owner)}catch(error){
    // A malformed historical report must not block delivery of later battles.
    if(!deliveryFailure(error).retryable){firstFailure??=error;continue}
    throw error
   }
  }
  if(firstFailure)throw firstFailure
 })().finally(()=>{if(syncing.get(owner)===task)syncing.delete(owner)})
 syncing.set(owner,task);return task
}
