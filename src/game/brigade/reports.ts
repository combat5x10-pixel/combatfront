import {auth} from '../../firebase/config'
import {brigadeApi} from './network'
import {deliverReport} from '../reportDelivery'
import {listReportCatalog} from '../reportCatalog'
import type {StaffReport,StaffNote} from './staff-report'
export * from './staff-report'
const uploadedReports=new Map<string,{payload:string;pending:Promise<void>}>()
function reportPayload(report:StaffReport):string{return JSON.stringify({...report,notes:undefined})}
export async function saveStaffReport(report:StaffReport):Promise<void>{
 const key=`${auth.currentUser?.uid}:${report.id}`,payload=reportPayload(report),cached=uploadedReports.get(key)
 if(cached?.payload===payload)return cached.pending
 const pending=deliverReport('reports',report).catch(error=>{if(uploadedReports.get(key)?.pending===pending)uploadedReports.delete(key);throw error})
 if(uploadedReports.size>=20)uploadedReports.delete(uploadedReports.keys().next().value!)
 uploadedReports.set(key,{payload,pending});return pending
}
export const loadStaffReport=(id:string)=>brigadeApi<{report:StaffReport}>(`reports?id=${encodeURIComponent(id)}`)
export const listStaffReports=()=>listReportCatalog('reports')
export const annotateStaffReport=(id:string,note:string,thread?:string)=>brigadeApi<{notes:StaffNote[]}>('reports',{id,note,thread})
