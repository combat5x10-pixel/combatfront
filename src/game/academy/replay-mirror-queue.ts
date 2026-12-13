import {pendingReportEntries} from '../reportOutbox'
import {auth} from '../../firebase/config'
import {canRunBackgroundWork} from '../backgroundWork'
import type {StaffReport} from '../brigade/reports'
import type {BattleMode} from '../../types'
import type {ReportDestination} from '../reportOutbox'

type MirrorReport=Pick<StaffReport,'id'|'count'>&{battle?:{id?:string;mode?:BattleMode}}
interface MirrorJob {report:MirrorReport;source:ReportDestination;attempts:number;nextAt:number;updatedAt:number}
const prefix=(owner:string)=>`combat_replay_mirror:${encodeURIComponent(owner)}:`
const key=(owner:string,source:ReportDestination,id:string)=>prefix(owner)+source+':'+encodeURIComponent(id)

/** Only a small retry reference is stored here. The recording remains in its
 * durable replay archive, and report delivery never waits for tape transfer. */
export function queueCommanderReplay(owner:string,report:MirrorReport,source:ReportDestination):void{
 if(!owner||!report.id)return
 try{
  const k=key(owner,source,report.id),prior=localStorage.getItem(k)
  if(prior)return
  const battle=report.battle?{id:report.battle.id,mode:report.battle.mode}:undefined
  localStorage.setItem(k,JSON.stringify({report:{id:report.id,count:report.count,...(battle?{battle}:{})},source,attempts:0,nextAt:0,updatedAt:Date.now()} satisfies MirrorJob))
 }catch{/* The original replay and report outboxes are still preserved. */}
}
interface QueueDependencies {storage?:Pick<Storage,'length'|'key'|'getItem'|'setItem'|'removeItem'>;owner?:()=>string|undefined;canRun?:()=>boolean;now?:()=>number;prepare?:(owner:string,report:MirrorReport,source:ReportDestination,dependencies:{canContinue:()=>boolean})=>Promise<string>}
const running=new Map<string,Promise<void>>()
export function syncPendingCommanderReplays(owner=auth.currentUser?.uid,dependencies:QueueDependencies={}):Promise<void>{
 if(!owner)return Promise.resolve()
 const active=running.get(owner);if(active)return active
 const request=drain(owner,dependencies).finally(()=>running.delete(owner));running.set(owner,request);return request
}
async function drain(owner:string,dependencies:QueueDependencies){
 const current=dependencies.owner??(()=>auth.currentUser?.uid),canRun=dependencies.canRun??(()=>canRunBackgroundWork()&&(typeof document==='undefined'||!document.querySelector('.br-messenger,.institution-messenger,[aria-modal="true"]'))),now=dependencies.now??Date.now
 const allowed=()=>current()===owner&&canRun()
 if(!allowed())return
 let storage:QueueDependencies['storage'],jobs:Array<{key:string;job:MirrorJob}>=[]
 try{
  storage=dependencies.storage??localStorage
  for(let i=0;i<storage.length;i++){
   const k=storage.key(i);if(!k?.startsWith(prefix(owner)))continue
   try{const job=JSON.parse(storage.getItem(k)??'null') as MirrorJob;if(job?.report?.id&&['reports','enemy-reports'].includes(job.source)&&job.nextAt<=now())jobs.push({key:k,job})}catch{/* Keep malformed metadata for diagnosis; do not touch its tape. */}
  }
 }catch{return}
 jobs.sort((a,b)=>b.job.updatedAt-a.job.updatedAt)
 if(!jobs.length)return
 const prepare=dependencies.prepare??(await import('./attach-replay')).prepareCommanderReportReplay
 const pending=new Set(pendingReportEntries(owner).map(item=>key(owner,item.destination,item.report.id)))
 for(const entry of jobs.filter(item=>!pending.has(item.key)).slice(0,2)){
  if(!allowed())return
  let warning:string
  try{warning=await prepare(owner,entry.job.report,entry.job.source,{canContinue:allowed})}catch{warning='retry'}
  if(current()!==owner)return
  try{
   if(!warning)storage.removeItem(entry.key)
   else {const attempts=entry.job.attempts+1;storage.setItem(entry.key,JSON.stringify({...entry.job,attempts,nextAt:now()+Math.min(3600000,30000*2**Math.min(attempts,7))}))}
  }catch{/* Retry remains reconstructible from the original report and archive. */}
 }
}
