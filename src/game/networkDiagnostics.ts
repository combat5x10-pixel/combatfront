/** Tab-local diagnostics. All durations use this device's monotonic clock. */
export type CommandPhase='queued'|'sending'|'stored'|'processed'|'applied'|'rejected'|'presented'
interface CommandTiming {id:string; mode:string; at:number; phase:CommandPhase; comparable:boolean; sent?:number; stored?:number; processed?:number; presented?:number}
const timings=new Map<string,CommandTiming>()
const transport:Array<{at:number;bytes:number;milliseconds:number;serverMs?:number;databaseMs?:number;sqlMs?:number;dbExecutionMs?:number}>=[]
let snapshotAt:number|null=null,queueDepth=0,pendingRequests=0,rewindCorrections=0
const now=()=>performance.now()
const traffic=new Map<number,{upload:number;download:number;errors:number}>()
function recentTraffic(){const second=Math.floor(now()/1000);for(const key of traffic.keys())if(key<=second-60)traffic.delete(key);return traffic}
function trafficBucket(){const second=Math.floor(now()/1000),buckets=recentTraffic();let row=buckets.get(second);if(!row){row={upload:0,download:0,errors:0};buckets.set(second,row)}return row}
/** Serialized payload only, not Firebase billing bytes or TLS/protocol overhead. */
export function networkUpload(bytes:number):void {if(Number.isFinite(bytes)&&bytes>=0)trafficBucket().upload+=bytes}
export function networkFailure():void {trafficBucket().errors++}
export function commandTiming(id:string,mode:string,phase:CommandPhase):void {
 const at=now(),row=timings.get(id)??{id,mode,at,phase,comparable:phase==='queued'}
 row.phase=phase
 if(phase==='sending')row.sent??=at
 if(phase==='stored')row.stored??=at
 if(['processed','applied','rejected'].includes(phase))row.processed??=at
 if(phase==='presented')row.presented??=at
 timings.set(id,row)
 while(timings.size>200)timings.delete(timings.keys().next().value!)
}
/** Statuses and refusals that used to be battlefield popups (owner decision of
 * 14 December 2026: no text over the battlefield). Kept tab-local for the
 * diagnostics the player opens; never rendered over the field. */
export interface BattleStatusEntry {at:number; mode:string; text:string; error:boolean}
const battleStatuses:BattleStatusEntry[]=[]
export function recordBattleStatus(mode:string,text:string,error=false):void {
 const value=String(text??'').trim();if(!value)return
 const last=battleStatuses.at(-1)
 if(last&&last.mode===mode&&last.text===value&&now()-last.at<1000){last.at=now();return}
 battleStatuses.push({at:now(),mode,text:value,error});while(battleStatuses.length>50)battleStatuses.shift()
}
export function battleStatusLog():BattleStatusEntry[] {return battleStatuses.map(x=>({...x}))}
export function lastBattleStatus(mode?:string):BattleStatusEntry|null {for(let i=battleStatuses.length-1;i>=0;i--)if(!mode||battleStatuses[i].mode===mode)return {...battleStatuses[i]};return null}
export function presentCommandTimings():void {for(const row of timings.values())if(row.processed!==undefined&&row.presented===undefined)row.presented=now()}
export function networkSnapshotReceived(rewound=false):void {snapshotAt=now();if(rewound)rewindCorrections++}
export function networkRequestStarted():()=>void {pendingRequests++;let finished=false;return ()=>{if(!finished){finished=true;pendingRequests=Math.max(0,pendingRequests-1)}}}
export function networkQueueDepth(count:number):void {queueDepth=count}
export function networkResponse(bytes:number,milliseconds:number,serverTiming:string|null=null):void {
 const duration=(name:string)=>{const match=serverTiming?.split(',').map(x=>x.trim()).find(x=>x.startsWith(name+';'))?.match(/;dur=([\d.]+)/);return match?Number(match[1]):undefined}
 trafficBucket().download+=Math.max(0,bytes)
 transport.push({at:now(),bytes,milliseconds,serverMs:duration('app'),databaseMs:duration('db'),sqlMs:duration('db-sql'),dbExecutionMs:duration('db-exec')});while(transport.length>200)transport.shift()
}
function summary(values:number[]){if(!values.length)return null;values.sort((a,b)=>a-b);return {count:values.length,p50:Math.round(values[Math.ceil(values.length*.5)-1]),p95:Math.round(values[Math.ceil(values.length*.95)-1])}}
export function networkDiagnostics(){
 const trafficRows=[...recentTraffic().values()]
 const rows=[...timings.values()],recent=transport.filter(x=>now()-x.at<60000)
 return {queueDepth,pendingRequests,rewindCorrections,snapshotAgeMs:snapshotAt===null?null:Math.round(now()-snapshotAt),
  commandToProcessed:summary(rows.filter(x=>x.comparable&&x.processed!==undefined).map(x=>x.processed!-x.at)),
  commandToNextDraw:summary(rows.filter(x=>x.comparable&&x.presented!==undefined).map(x=>x.presented!-x.at)),
  serverRoute:summary(recent.filter(x=>x.serverMs!==undefined).map(x=>x.serverMs!)),serverDatabase:summary(recent.filter(x=>x.databaseMs!==undefined).map(x=>x.databaseMs!)),
  requestRoundTrip:summary(recent.map(x=>x.milliseconds)),responseBytesLastMinute:trafficRows.reduce((n,x)=>n+x.download,0),
  serializedUploadBytesLastMinute:trafficRows.reduce((n,x)=>n+x.upload,0),failedRequestsLastMinute:trafficRows.reduce((n,x)=>n+x.errors,0),
  serverSql:summary(recent.filter(x=>x.sqlMs!==undefined).map(x=>x.sqlMs!)),serverDbExecution:summary(recent.filter(x=>x.dbExecutionMs!==undefined).map(x=>x.dbExecutionMs!)),
  commands:rows.map(x=>({...x})),statuses:battleStatusLog()}
}
