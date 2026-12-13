import type {StaffReport} from './brigade/reports'

export type ReportDestination='reports'|'enemy-reports'
export interface ReportDeliveryFailure {message:string;status?:number;code?:string;field?:string;requestId?:string;retryable:boolean;at:number}
export interface PendingReport {destination:ReportDestination;report:StaffReport;failure?:ReportDeliveryFailure;attempts?:number;revision?:number}
const prefix=(owner:string)=>`combat_pending_report:${encodeURIComponent(owner)}:`
const key=(owner:string,destination:ReportDestination,id:string)=>`${prefix(owner)}${destination}:${encodeURIComponent(id)}`
const storage=():Storage|undefined=>{try{return typeof localStorage==='undefined'?undefined:localStorage}catch{return undefined}}
const durableCache=new Map<string,string>()
const issuedRevisions=new Map<string,number>()
const revision=(raw:string|null|undefined):number=>{try{const prefix=/^\{"revision":([0-9]+),/.exec(raw?.slice(0,80)??''),n=prefix?Number(prefix[1]):JSON.parse(raw??'null')?.revision;return Number.isSafeInteger(n)&&n>0?n:0}catch{return 0}}
const newest=(a:string|null|undefined,b:string|null|undefined):string|null=>{
 if(!a)return b??null;if(!b||a===b)return a
 if(revision(a)!==revision(b))return revision(a)>revision(b)?a:b
 try{return (JSON.parse(a)?.failure?.at??0)>(JSON.parse(b)?.failure?.at??0)?a:b}catch{return a}
}
const read=(name:string)=>{let fallback:string|null=null;try{fallback=storage()?.getItem(name)??null}catch{/* The durable cache remains readable. */}return newest(fallback,durableCache.get(name))}
// A receipt for a newer revision also retires an older fallback of that same
// owner/destination/id. An old receipt may never remove a newer revision.
const acknowledgedBy=(raw:string|null|undefined,token:string)=>raw===token||!!raw&&revision(token)>revision(raw)

/** A separate IndexedDB outbox retains reports larger than localStorage's quota.
 * Its keys are owner scoped; a receipt retires its sent revision and older copies. */
async function database():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  if(typeof indexedDB==='undefined'){reject(new Error('IndexedDB unavailable'));return}
  let settled=false
  const request=indexedDB.open('combat-report-outbox',1)
  const fail=(error:unknown)=>{if(settled)return;settled=true;clearTimeout(timeout);reject(error)}
  const timeout=setTimeout(()=>fail(new Error('Локальная очередь не ответила')),5000)
  request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('reports'))request.result.createObjectStore('reports')}
  request.onerror=()=>fail(request.error)
  request.onblocked=()=>fail(new Error('Локальная очередь занята'))
  request.onsuccess=()=>{if(settled){request.result.close();return}settled=true;clearTimeout(timeout);resolve(request.result)}
 })
}
async function restoreDurableReport(name:string):Promise<void>{
 const db=await database()
 try{await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction('reports','readonly'),request=tx.objectStore('reports').get(name)
  request.onsuccess=()=>{if(typeof request.result==='string')durableCache.set(name,request.result);else durableCache.delete(name)}
  tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error??new Error('Не удалось прочитать очередь'))
 })}finally{db.close()}
}
async function durableChange(name:string,value:string|null,expected?:string):Promise<boolean>{
 const db=await database()
 try{return await new Promise<boolean>((resolve,reject)=>{
  const tx=db.transaction('reports','readwrite'),store=tx.objectStore('reports');let changed=false
  const put=()=>{if(value===null)store.delete(name);else store.put(value,name);changed=true}
  if(expected===undefined)put()
  else {const current=store.get(name);current.onsuccess=()=>{if(value===null?acknowledgedBy(current.result,expected):current.result===expected)put()}}
  tx.oncomplete=()=>resolve(changed);tx.onabort=tx.onerror=()=>reject(tx.error??new Error('Не удалось сохранить очередь'))
 })}finally{db.close()}
}
export async function restoreDurableReports(owner:string):Promise<void>{
 if(typeof indexedDB==='undefined')return
 const db=await database()
 try{await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction('reports','readonly'),p=prefix(owner),found=new Map<string,string>(),request=tx.objectStore('reports').openCursor(IDBKeyRange.bound(p,p+'\uffff'))
  request.onsuccess=()=>{const cursor=request.result;if(cursor){if(typeof cursor.value==='string')found.set(String(cursor.key),cursor.value);cursor.continue()}}
  tx.oncomplete=()=>{for(const name of durableCache.keys())if(name.startsWith(p))durableCache.delete(name);for(const [name,value] of found)durableCache.set(name,value);resolve()};tx.onabort=tx.onerror=()=>reject(tx.error??new Error('Не удалось прочитать очередь'))
 })}finally{db.close()}
}
function serialize(owner:string,destination:ReportDestination,report:StaffReport):string{
 const clean={...report,syncWarning:undefined},name=key(owner,destination,report.id)
 let nextRevision=1
 try{const raw=read(name),previous=JSON.parse(raw??'null') as PendingReport|null
  nextRevision=revision(raw)+1
  if(previous?.destination===destination&&JSON.stringify(previous.report)===JSON.stringify(clean))return raw!
 }catch{/* Preserve malformed historical bytes in storage until a new valid report is supplied. */}
 // Keep ordering even after a successful receipt removed the previous row.
 // In-flight receipts from that upload must not retire a later enrichment.
 nextRevision=Math.max(nextRevision,Date.now(),(issuedRevisions.get(name)??0)+1)
 issuedRevisions.set(name,nextRevision)
 return JSON.stringify({revision:nextRevision,destination,report:clean})
}
/** Full finished reports are retained before the first request, independently of replay upload. */
export function queueReport(owner:string,destination:ReportDestination,report:StaffReport):string|null{
 const value=serialize(owner,destination,report)
 try{const target=storage();if(!target)return null;target.setItem(key(owner,destination,report.id),value);if(durableCache.has(key(owner,destination,report.id)))durableCache.set(key(owner,destination,report.id),value);return value}catch{return null}
}
export async function queueDurableReport(owner:string,destination:ReportDestination,report:StaffReport):Promise<string|null>{
 const name=key(owner,destination,report.id)
 await restoreDurableReport(name).catch(()=>{})
 const value=serialize(owner,destination,report)
 try{
  const target=storage();let fallback:string|null=null
  try{fallback=target?.getItem(name)??null}catch{/* IndexedDB may still be available. */}
  await durableChange(name,value);durableCache.set(name,value)
  try{if(fallback&&target?.getItem(name)===fallback)target.removeItem(name)}catch{/* The durable write succeeded; an old fallback is harmless. */}
  return value
 }catch{return queueReport(owner,destination,report)}
}
export function acknowledgeReport(owner:string,destination:ReportDestination,id:string,token:string):void{
 try{const target=storage(),name=key(owner,destination,id);if(target&&acknowledgedBy(target.getItem(name),token))target.removeItem(name)}catch{/* Keep the unacknowledged copy for the next retry. */}
}
export async function acknowledgeDurableReport(owner:string,destination:ReportDestination,id:string,token:string):Promise<void>{
 const name=key(owner,destination,id)
 try{if(await durableChange(name,null,token)&&acknowledgedBy(durableCache.get(name),token))durableCache.delete(name)}catch{
  // Retain a newer fallback until the older durable copy can also be retired.
  // Otherwise restarting would resurrect that older evidence as a fresh upload.
  if(typeof indexedDB!=='undefined')return
 }
 acknowledgeReport(owner,destination,id,token)
}
export function deliveryFailure(error:unknown):ReportDeliveryFailure{
 const e=error as Partial<ReportDeliveryFailure>|null,status=e?.status
 return {message:error instanceof Error?error.message:String(error),status,code:e?.code,field:e?.field,requestId:e?.requestId,
  retryable:typeof e?.retryable==='boolean'?e.retryable:![400,404,413,422].includes(status??0),at:Date.now()}
}
export async function recordReportFailure(owner:string,destination:ReportDestination,id:string,token:string,error:unknown):Promise<void>{
 const name=key(owner,destination,id),previous=JSON.parse(token) as PendingReport
 const value=JSON.stringify({...previous,attempts:(previous.attempts??0)+1,failure:deliveryFailure(error)})
 try{if(await durableChange(name,value,token)&&durableCache.get(name)===token)durableCache.set(name,value)}catch{/* Local fallback below. */}
 try{const target=storage();if(target?.getItem(name)===token)target.setItem(name,value)}catch{/* The full unacknowledged material remains retained. */}
}
export function pendingReportEntries(owner:string):PendingReport[]{
 try{
  const target=storage(),values=new Map<string,string>()
  try{if(target)for(let i=0;i<target.length;i++){const name=target.key(i);if(name?.startsWith(prefix(owner))){const value=target.getItem(name);if(value)values.set(name,value)}}}catch{/* IndexedDB cache remains readable if localStorage is disabled. */}
  for(const [name,value] of durableCache)if(name.startsWith(prefix(owner)))values.set(name,newest(values.get(name),value)!)
  const entries:PendingReport[]=[]
  for(const raw of values.values())try{const value=JSON.parse(raw) as PendingReport|null
   if(value&&(value.destination==='reports'||value.destination==='enemy-reports')&&typeof value.report?.id==='string'&&typeof value.report.finishedAt==='number'&&typeof value.report.count==='number')entries.push(value)
  }catch{/* Retain malformed records; do not send them as evidence. */}
  return entries.sort((a,b)=>b.report.finishedAt-a.report.finishedAt)
 }catch{return []}
}
const withFailure=(entry:PendingReport):StaffReport=>entry.failure?{...entry.report,syncWarning:`Отчёт сохранён на устройстве. ${entry.failure.retryable?'Отправка ожидает повторной попытки.':'Отправка остановлена.'} ${entry.failure.message}`}:entry.report
export const pendingReports=(owner:string):StaffReport[]=>pendingReportEntries(owner).map(withFailure)
export const pendingReportCount=(owner:string):number=>pendingReportEntries(owner).length
export function pendingReport(owner:string,destination:ReportDestination,id:string):StaffReport|undefined{
 const entry=pendingReportEntries(owner).find(entry=>entry.destination===destination&&entry.report.id===id)
 return entry?withFailure(entry):undefined
}
