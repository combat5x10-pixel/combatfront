import {timelineFrom,timelineWindow} from './replay-window'
import { brigadeApi } from './network'
import {auth} from '../../firebase/config'
import type { BrigadeRecording, StoredBrigadeFrame, BrigadeEvent } from './debrief'
interface ReplayBlock {start:number;frames:StoredBrigadeFrame[];events:BrigadeEvent[]}
// Loss/terrain observations coalesce until the end of their simulation second.
export const replayEventFrom=(seconds:number):number=>Math.max(-1,seconds-1)
/** Identical retry data uses one immutable object, even when its HTTP reply was lost. */
export async function replayBlockKey(block:ReplayBlock):Promise<string>{
 const bytes=new TextEncoder().encode(JSON.stringify(block))
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
}
/** Compact current state for reconnection. Full history travels in acknowledged blocks. */
export function recordingSnapshot(r:BrigadeRecording|undefined,preservePending=false):BrigadeRecording|undefined{
 if(!r)return undefined
 // Live sync need not wait for the archive: its checkpoint carries every frame
 // and event not yet acknowledged by R2, including the replaceable boundary.
 const from=preservePending?Math.min(Math.max(0,r.frames.length-2),timelineFrom(r.frames,r.persistedThrough??-1)):Math.max(0,r.frames.length-2)
 const frames=r.frames.slice(from)
 if(r.supplyChannelsVersion===1&&frames.length&&!frames[0].supplyChannels){
  for(let i=r.frames.length-frames.length-1;i>=0;i--)if(r.frames[i].supplyChannels){
   // A reconnect window is independently readable. Do not inflate the full
   // recording or mutate its delta checkpoint while seeding the copied window.
   frames[0]={...frames[0],supplyChannels:r.frames[i].supplyChannels!.map(channels=>channels.map(channel=>({...channel,blockedBy:[...channel.blockedBy]})))};break
  }
 }
 const eventsFrom=preservePending?Math.min(Math.max(0,r.events.length-30),timelineFrom(r.events,replayEventFrom(r.persistedThrough??-1))):Math.max(0,r.events.length-30)
 return {...r,frames,events:r.events.slice(eventsFrom),replayBlocks:r.replayBlocks?[...r.replayBlocks]:undefined}
}
export async function publishReplayBlocks(code:string,r:BrigadeRecording,signal?:AbortSignal):Promise<void>{
 const owner=auth.currentUser?.uid,pending=timelineWindow(r.frames,r.persistedThrough??-1)
 for(let i=0;i<pending.length;){
  let count=Math.min(50,pending.length-i),block:ReplayBlock,serialized=''
  while(true){const frames=pending.slice(i,i+count),from=frames[0].seconds,to=frames.at(-1)!.seconds
   block={start:Math.round(from*1000),frames,events:timelineWindow(r.events,replayEventFrom(from),to).filter(event=>event.seconds>=from||event.kind==='force'||event.kind==='terrain')}
   serialized=JSON.stringify(block)
   if(serialized.length<1_500_000)break
   if(count===1)throw new Error('Кадр повтора превышает размер блока')
   count=Math.max(1,Math.floor(count/2))
  }
  // Events may still be coalesced by simulation while WebCrypto yields. The
  // hashed block and HTTP body must reference the same detached JSON values.
  block=JSON.parse(serialized) as ReplayBlock
  const key=await replayBlockKey(block);signal?.throwIfAborted()
  if(!owner||auth.currentUser?.uid!==owner)throw Object.assign(new Error('Аккаунт изменился. Повторите сохранение повтора.'),{status:401})
  r.replayBlocks??=[]
  if(!r.replayBlocks.includes(key)){
   const receipt=await brigadeApi<{saved:boolean}>(`${code}/replay`,{...block,key},12000,undefined,signal)
   if(receipt?.saved!==true)throw new Error('Архив не подтвердил сохранение блока повтора')
   r.replayBlocks.push(key)
  }
  r.persistedThrough=block.frames.at(-1)!.seconds;i+=count
 }
}
export async function restoreNetworkRecording(code:string,r:BrigadeRecording,signal?:AbortSignal):Promise<BrigadeRecording>{
 const frames=new Map<number,StoredBrigadeFrame>(),events=new Map<number,BrigadeEvent>();let cursor:string|null=null
 do{
  const page:{blocks:ReplayBlock[];cursor:string|null}=await brigadeApi<{blocks:ReplayBlock[];cursor:string|null}>(`${code}/replay${cursor?'?cursor='+encodeURIComponent(cursor):''}`,undefined,12000,undefined,signal)
  for(const block of page.blocks){for(const f of block.frames)if(f.seconds<=r.durationSeconds)frames.set(f.seconds,f);for(const e of block.events)if(e.seconds<=r.durationSeconds)events.set(e.id,e)}
  cursor=page.cursor
 }while(cursor)
 for(const f of r.frames)frames.set(f.seconds,f);for(const e of r.events)events.set(e.id,e)
 const ordered=[...frames.values()].sort((a,b)=>a.seconds-b.seconds)
 if(r.motionVersion===2&&(ordered[0]?.seconds!==r.startSeconds||Math.abs((ordered.at(-1)?.seconds??-1)-r.durationSeconds)>.051||ordered.some((f,i)=>i>0&&f.seconds-ordered[i-1].seconds>r.sampleInterval+.051)))throw new Error('В записи отсутствует блок. Повторите загрузку полного повтора.')
 return {...r,frames:ordered,events:[...events.values()].sort((a,b)=>a.id-b.id)}
}
