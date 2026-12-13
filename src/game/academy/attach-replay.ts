import {auth} from '../../firebase/config'
import {getReplayWithSource} from '../../firebase/replays'
import {brigadeApi} from '../brigade/network'
import {replayArchiveIdentity} from '../replayArchiveIdentity'
import type {AcademyBattleRef} from './archive'
import type {StaffReport} from '../brigade/reports'
import type {BattleMode, ReplayRecording} from '../../types'

export interface AttachDependencies {canContinue?:()=>boolean;recording?:ReplayRecording;replayId?:string;mode?:BattleMode;owner?:()=>string|undefined;request?:typeof brigadeApi;readReplay?:typeof getReplayWithSource;loadBrigade?:typeof import('../brigade/archive').loadBrigadeArchive;uploadBrigade?:typeof import('../tactics/replay-upload').uploadTacticalReplay}
export interface ReplayAttachment {available?:boolean;uploaded:boolean;complete?:boolean}
const transferring=new Map<string,{promise:Promise<ReplayAttachment>;background:boolean}>()
/** An explicit chat request takes over once if its shared background transfer
 * paused when the messenger opened. Other failures are never retried here. */
export function joinReplayTransfer(key:string,background:boolean,run:()=>Promise<ReplayAttachment>):Promise<ReplayAttachment>{
 const active=transferring.get(key)
 if(active){
  if(!background&&active.background)return active.promise.catch(error=>{
   if(error?.code!=='REPLAY_BACKGROUND_PAUSED')throw error
   return joinReplayTransfer(key,false,run)
  })
  return active.promise
 }
 const promise=run().finally(()=>{if(transferring.get(key)?.promise===promise)transferring.delete(key)})
 transferring.set(key,{promise,background});return promise
}
const ready=new Map<string,number>()
/** Share one import across the archive picker and chat; only confirmed complete
 * tapes have a short-lived cache. Missing or failed imports always retry. */
function once(key:string,dependencies:AttachDependencies,run:()=>Promise<ReplayAttachment>):Promise<ReplayAttachment>{
 // Injected stores have independent lifetimes; never cross-contaminate them.
 if(['owner','request','readReplay','loadBrigade','uploadBrigade'].some(k=>k in dependencies))return run()
 if((ready.get(key)??0)>Date.now())return Promise.resolve({available:true,uploaded:false,complete:true})
 return joinReplayTransfer(key,!!dependencies.canContinue,()=>run().then(result=>{if(result.available===true&&result.complete===true){if(ready.size>=40)ready.delete(ready.keys().next().value!);ready.set(key,Date.now()+300000)}return result}))
}

/** Import a battalion tape from the player's existing Firebase/device archive
 * only if the server does not yet hold a recording. All original records stay intact. */
export function attachBattalionReplay(owner:string,ref:AcademyBattleRef,dependencies:AttachDependencies={}):Promise<ReplayAttachment>{
 return once(`${owner}:${ref.source}:${ref.id}`,dependencies,()=>importBattalionReplay(owner,ref,dependencies))
}
async function importBattalionReplay(owner:string,ref:AcademyBattleRef,dependencies:AttachDependencies):Promise<ReplayAttachment>{
 if(ref.source==='championship')return {available:true,uploaded:false,complete:false}
 const currentOwner=dependencies.owner??(()=>auth.currentUser?.uid),readReplay=dependencies.readReplay??getReplayWithSource
 const check=()=>{if(currentOwner()!==owner)throw new Error('Аккаунт изменился.');if(dependencies.canContinue?.()===false)throw Object.assign(new Error('Перенос повтора приостановлен до возвращения в лобби.'),{code:'REPLAY_BACKGROUND_PAUSED'})}
 const request=async<T>(body:Record<string,unknown>)=>{check();const result=await (dependencies.request??brigadeApi)<T>('tactics',{id:ref.id,archiveSource:ref.source,...body},20000);check();return result}
 const status=await request<{available:boolean;complete?:boolean;battle?:{id:string;mode:BattleMode}}>({action:'replay-status',generation:'probe'})
 if(status.available&&status.complete===true)return {available:true,uploaded:false,complete:true}
 const replayId=status.battle?.id??dependencies.replayId??ref.id,mode=status.battle?.mode??dependencies.mode??(replayId.startsWith('TRAIN-')?'training':'online')
 // The authoritative device tape is already complete. Do not download the
 // whole cloud recording before using it on each message over mobile data.
 const local=dependencies.recording??(await readReplay(replayId,mode,{localOnly:true,canContinue:()=>currentOwner()===owner}).catch(()=>null))?.recording
 check()
 const complete=(r:ReplayRecording|null|undefined)=>!!r?.frames.length&&r.frames[0].seconds===0&&r.authoritative===true&&r.recoveredFromSeconds===undefined&&['droppedFrames','droppedEvents','droppedCommands'].every(k=>(r as any)[k]===undefined||(r as any)[k]===0)
 const remote=complete(local)?null:await readReplay(replayId,mode,{remoteOnly:true,canContinue:()=>currentOwner()===owner}).catch(()=>null)
 check()
 const recording=complete(local)?local:remote?.recording??local
 if(!recording?.frames.length)return {available:status.available,complete:status.complete,uploaded:false}
 const generation='archive-v2-'+await replayArchiveIdentity(recording.frames,recording.events??[],{revision:recording.revision,mapId:recording.mapId,authoritative:recording.authoritative,recoveredFromSeconds:recording.recoveredFromSeconds,durationSeconds:recording.durationSeconds,droppedFrames:(recording as any).droppedFrames,droppedEvents:(recording as any).droppedEvents,droppedCommands:(recording as any).droppedCommands},check)
 let chunk=0,eventOffset=0
 const allEvents=recording.events??[]
 for(let frameOffset=0;frameOffset<recording.frames.length;){
  let n=Math.min(30,recording.frames.length-frameOffset)
  let next=eventOffset,block
  while(n>0){
   const frames=recording.frames.slice(frameOffset,frameOffset+n),last=frames.at(-1)!.seconds
   next=eventOffset
   while(next<allEvents.length&&(allEvents[next].seconds<=last||frameOffset+n>=recording.frames.length))next++
   block={frames,events:allEvents.slice(eventOffset,next)}
   if(new TextEncoder().encode(JSON.stringify(block)).length<1500000)break
   n=Math.floor(n/2)
  }
  if(!n||chunk>=4096)throw new Error('Не удалось перенести полный блок повтора.')
  await request({action:'replay-chunk',generation,index:chunk++,block})
  frameOffset+=n;eventOffset=next
 }
 const {frames:_frames,events:_events,...metadata}=recording
 const receipt=await request<{saved?:boolean;available?:boolean;complete?:boolean}>({action:'replay-finish',generation,chunks:chunk,duration:recording.durationSeconds,start:recording.frames[0].seconds,metadata})
 if(receipt.saved===false)return {available:receipt.available,uploaded:false,complete:receipt.complete===true}
 return {available:true,uploaded:true,complete:complete(recording)}
}

export function attachBrigadeReplay(owner:string,id:string,dependencies:AttachDependencies={}):Promise<ReplayAttachment>{
 return once(`${owner}:reports:${id}`,dependencies,()=>importBrigadeReplay(owner,id,dependencies))
}
async function importBrigadeReplay(owner:string,id:string,dependencies:AttachDependencies):Promise<ReplayAttachment>{
 const currentOwner=dependencies.owner??(()=>auth.currentUser?.uid)
 const check=()=>{if(currentOwner()!==owner)throw new Error('Аккаунт изменился.');if(dependencies.canContinue?.()===false)throw Object.assign(new Error('Перенос повтора приостановлен до возвращения в лобби.'),{code:'REPLAY_BACKGROUND_PAUSED'})}
 check()
 const status=await (dependencies.request??brigadeApi)<{available?:boolean;complete?:boolean}>('tactics',{action:'replay-status',id,generation:'probe'},15000)
 check()
 if(status.available&&status.complete===true)return {available:true,uploaded:false,complete:true}
 const load=dependencies.loadBrigade??(await import('../brigade/archive')).loadBrigadeArchive
 const entry=await load(owner,id)
 check()
 if(!entry)return {available:status.available===true,complete:status.complete,uploaded:false}
 if(entry.ownerId!==owner||entry.id!==id||entry.recording.archiveId!==undefined&&entry.recording.archiveId!==id)throw new Error('Повтор не соответствует выбранному аккаунту и бою.')
 if(!entry.recording.winner||!entry.recording.frames.length)return {available:status.available===true,complete:status.complete,uploaded:false}
 const upload=dependencies.uploadBrigade??(await import('../tactics/replay-upload')).uploadTacticalReplay
 await upload(entry.recording,owner,dependencies.canContinue)
 check()
 return {available:true,uploaded:true,complete:entry.recording.startSeconds===0&&!entry.recording.droppedFrames&&!entry.recording.droppedEvents&&!entry.recording.droppedCommands}
}

/** A report can omit opening orders while its complete tape still lives in the
 * player's archive. Mirror that tape before an ordinary officer chat starts.
 * Failure preserves the conversation; it is never labelled a delivered replay. */
export async function prepareCommanderReportReplay(owner:string,report:(Pick<StaffReport,'id'|'count'>|{id:string;mode:'battalion'|'brigade'})&{battle?:{id?:string;mode?:BattleMode}},source:'reports'|'enemy-reports',dependencies:AttachDependencies={}):Promise<string>{
 const currentOwner=dependencies.owner??(()=>auth.currentUser?.uid)
 const check=()=>{if(currentOwner()!==owner)throw new Error('Аккаунт изменился. Откройте чат заново.')}
 check()
 try{
  const battalion='count' in report?report.count===1:report.mode==='battalion'
  const result=battalion?await attachBattalionReplay(owner,{source,id:report.id},report.battle?{...dependencies,replayId:report.battle.id,mode:report.battle.mode}:dependencies):await attachBrigadeReplay(owner,report.id,dependencies)
  check()
  return result.available!==true?'Полный повтор не найден. Командир сможет разобрать только сохранившиеся материалы.':result.complete!==true?'Доступна частичная запись боя. Полный повтор ещё не подтверждён; перенос будет повторён.':''
 }catch(error){
  check()
  return 'Отчёт сохранён, но повтор пока не передан: '+(error as Error).message+' Перенос повторится при следующем сообщении.'
 }
}
