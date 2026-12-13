import {auth} from '../firebase/config'
import {brigadeApi} from './brigade/network'
import type {StaffReportItem} from './brigade/report-selection'
export interface ReportCatalogPage {reports:StaffReportItem[];cursor?:string|null;experienceIds?:string[]}
/** Existing pickers can enumerate the full metadata catalog without downloading
 * report bodies. Each request is bounded; account changes stop continuation. */
export async function listReportCatalog(source:'reports'|'enemy-reports'):Promise<ReportCatalogPage>{
 const owner=auth.currentUser?.uid,reports:StaffReportItem[]=[],seen=new Set<string>(),ids=new Set<string>();let cursor:string|null=null
 do{
  if(auth.currentUser?.uid!==owner)throw new Error('Аккаунт изменился. Откройте список заново.')
  const page:ReportCatalogPage=await brigadeApi<ReportCatalogPage>(source+(cursor?'?cursor='+encodeURIComponent(cursor):''))
  if(auth.currentUser?.uid!==owner)throw new Error('Аккаунт изменился. Откройте список заново.')
  for(const report of page.reports)if(!ids.has(report.id)){ids.add(report.id);reports.push(report)}
  cursor=page.cursor??null
  if(cursor){if(seen.has(cursor))throw new Error('Не удалось продолжить список отчётов. Повторите попытку.');seen.add(cursor)}
 }while(cursor)
 return {reports,cursor:null}
}
