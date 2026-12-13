import type {StaffReport} from './brigade/reports'
import {isRecoverableApiError} from './apiRequest'
export const optionalAnalysisWarning='Отчёт доступен, но запись боя не удалось загрузить для обновления разбора. Повторите загрузку позже.'
export async function saveReportWithWarning<T extends StaffReport>(report:T,save:(report:T)=>Promise<unknown>):Promise<T>{
 try{await save(report);if(report.syncWarning){const clean={...report};delete clean.syncWarning;return clean}return report}catch(error){
  if(!isRecoverableApiError(error))throw error
  return {...report,syncWarning:'Разбор готов, но его отправку на сервер подтвердить не удалось. Повторите синхронизацию.'}
 }
}

/** A local finished report is useful during an outage; it must carry the failed-sync notice. */
export async function readReportWithLocalFallback<T extends StaffReport>(readRemote:()=>Promise<T>,readLocal:()=>Promise<T|undefined|null>):Promise<T>{
 try{return await readRemote()}catch(error){
  if(!isRecoverableApiError(error)&&(error as {status?:number})?.status!==404)throw error
  let report:T|undefined|null
  try{report=await readLocal()}catch(localError){if((localError as {status?:number}|null)?.status===401)throw localError;throw error}
  if(!report)throw error
  return {...report,syncWarning:'Показан отчёт с этого устройства. Серверная синхронизация не завершена; повторите при восстановлении связи.'}
 }
}
