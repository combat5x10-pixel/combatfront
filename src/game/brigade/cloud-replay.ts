import {validBrigadeSpeedConfig} from './speed'
import type {BrigadeRecording,StoredBrigadeFrame,BrigadeEvent} from './debrief'

export const CLOUD_REPLAY_LIMITS={headerBytes:512_000,blockBytes:1_600_000,totalBytes:64_000_000,chunks:4096,frames:100_000,events:300_000}
export type BrigadeReplayHeader=Omit<BrigadeRecording,'frames'|'events'|'replayBlocks'>
const bytes=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).length
const fail=(message:string,code='REPLAY_INVALID'):never=>{throw Object.assign(new Error(message),{code})}

/** Keep the recorded rules and quality flags; no seed, map or history is inferred. */
export function brigadeReplayHeader(recording:BrigadeRecording):BrigadeReplayHeader{
 const {frames:_frames,events:_events,replayBlocks:_blocks,...header}=recording
 return header
}
export function validBrigadeReplayHeader(value:any,id:string):value is BrigadeReplayHeader{
 const count=value?.config?.count
 return !!value&&(value.revision===1||value.revision===2&&value.config?.defenseRules===2)&&value.archiveId===id&&[3,5,7,9].includes(count)
  &&Number.isSafeInteger(value.config.seed)&&value.config.seed>=0
  &&validBrigadeSpeedConfig(value.config)
  &&Array.isArray(value.mapIds)&&value.mapIds.length===count&&value.mapIds.every((v:unknown)=>typeof v==='string')
  &&Number.isFinite(value.startSeconds)&&value.startSeconds>=0&&Number.isFinite(value.durationSeconds)&&value.durationSeconds>=value.startSeconds
  &&['blue','red','draw'].includes(value.winner)&&Array.isArray(value.lostSectors)
  &&['blue','red'].every(side=>Array.isArray(value.sectors?.[side])&&value.sectors[side].length===count&&value.sectors[side].every((s:any)=>s&&typeof s==='object')&&Number.isFinite(value.reserve?.[side])&&Number.isFinite(value.inTransit?.[side]))
  &&['droppedFrames','droppedEvents','droppedCommands'].every(key=>Number.isSafeInteger(value[key])&&value[key]>=0)
  &&Number.isFinite(value.sampleInterval)&&value.sampleInterval>0
  &&!('frames' in value)&&!('events' in value)&&!('replayBlocks' in value)&&bytes(value)<=CLOUD_REPLAY_LIMITS.headerBytes
}
export interface CloudBrigadeReplayPage {
 id:string;generation:string;chunks:number;header?:BrigadeReplayHeader;index?:number
 block?:{frames:StoredBrigadeFrame[];events:BrigadeEvent[]}
 complete:boolean
 overlapping?:boolean
}
export interface CloudBrigadeReplayReader {
 currentOwner:()=>string|undefined
 isActive:()=>boolean
 read:(selection:{action:'replay-playback';id:string;generation?:string;index?:number})=>Promise<CloudBrigadeReplayPage>
 onProgress?:(loaded:number,total:number)=>void
}
/** A requested evidence link must not silently clamp to a different saved time. */
export function brigadeReplayEpisodeAvailable(recording:BrigadeRecording,seconds:number,sector?:number):boolean{
 if(sector!==undefined&&(!Number.isInteger(sector)||sector<0||sector>=recording.config.count))return false
 const frames=recording.frames
 if(!frames.length||seconds<frames[0].seconds||seconds>frames.at(-1)!.seconds)return false
 const tolerance=Math.max(.02,recording.sampleInterval*1.6)
 for(let i=0;i<frames.length;i++){
  if(Math.abs(frames[i].seconds-seconds)<.001)return true
  if(frames[i].seconds>seconds)return frames[i].seconds-frames[i-1].seconds<=tolerance
 }
 return false
}

/** Explicit playback fetch, never a lobby preload. Each response and the complete
 * allocation are bounded; account changes and generation changes stop the read. */
export async function loadCloudBrigadeReplay(owner:string,id:string,reader:CloudBrigadeReplayReader):Promise<{recording:BrigadeRecording;complete:boolean}>{
 const active=()=>{if(!reader.isActive()||reader.currentOwner()!==owner)fail('Аккаунт или открытый отчёт изменился.','REPLAY_OWNER_CHANGED')}
 active()
 const info=await reader.read({action:'replay-playback',id});active()
 if(info.id!==id||typeof info.generation!=='string'||!Number.isSafeInteger(info.chunks)||info.chunks<1||info.chunks>CLOUD_REPLAY_LIMITS.chunks||!validBrigadeReplayHeader(info.header,id))fail('Описание повтора отсутствует или не соответствует бою.')
 const header=info.header!
 const frames:StoredBrigadeFrame[]=[],events:BrigadeEvent[]=[],frameIndices=new Map<number,number>()
 let size=bytes(header),lastSeconds=-1
 for(let index=0;index<info.chunks;index++){
  active()
  const page=await reader.read({action:'replay-playback',id,generation:info.generation,index});active()
  if(page.id!==id||page.generation!==info.generation||page.index!==index||page.chunks!==info.chunks||page.complete!==info.complete||page.overlapping!==info.overlapping||!page.block||!Array.isArray(page.block.frames)||!Array.isArray(page.block.events))fail('Запись изменилась во время загрузки. Откройте повтор заново.')
  const block=page.block!,blockSize=bytes(block)
  size+=blockSize
  if(blockSize>CLOUD_REPLAY_LIMITS.blockBytes||size>CLOUD_REPLAY_LIMITS.totalBytes||frames.length+block.frames.length>CLOUD_REPLAY_LIMITS.frames||events.length+block.events.length>CLOUD_REPLAY_LIMITS.events)fail('Повтор превышает доступный объём просмотра на устройстве. Исходные материалы сохранены в архиве для разбора.','REPLAY_PLAYBACK_BUDGET')
  for(const frame of block.frames){
   if(!Number.isFinite(frame.seconds)||frame.seconds<header.startSeconds||frame.seconds>header.durationSeconds+.01||!Array.isArray(frame.packedForces)||frame.packedForces.length!==header.config.count)fail('Повреждён или пропущен фрагмент записи.')
   // Online room checkpoints intentionally replace same-tick samples and seed
   // inherited supply channels in their final tail. Only that source opts in.
   const previous=frameIndices.get(frame.seconds)
   if(info.overlapping&&previous!==undefined){frames[previous]=frame;continue}
   if(frame.seconds<lastSeconds)fail('Фрагменты записи идут в неверном порядке.')
   // A room tail can repeat the boundary sample, but must agree with it.
   if(frame.seconds===lastSeconds){if(JSON.stringify(frame)!==JSON.stringify(frames.at(-1)))fail('Фрагменты записи противоречат друг другу.');continue}
   frameIndices.set(frame.seconds,frames.length);frames.push(frame);lastSeconds=frame.seconds
  }
  events.push(...block.events)
  reader.onProgress?.(index+1,info.chunks)
 }
 if(!frames.length)fail('В архиве нет кадров для просмотра.')
 const eventIds=new Map<number,BrigadeEvent>()
 for(const event of events){
  if(!Number.isSafeInteger(event.id)||!Number.isFinite(event.seconds)||event.seconds<0||event.seconds>header.durationSeconds+.01)fail('Повреждён журнал событий повтора.')
  const prior=eventIds.get(event.id)
  if(prior!==undefined&&!info.overlapping&&JSON.stringify(prior)!==JSON.stringify(event))fail('Фрагменты журнала противоречат друг другу.')
  eventIds.set(event.id,event)
 }
 const unique=[...eventIds.values()]
 unique.sort((a,b)=>a.seconds-b.seconds||a.id-b.id)
 const sampledContinuously=frames[0].seconds<=header.startSeconds+.01&&frames.at(-1)!.seconds>=header.durationSeconds-.01&&frames.every((frame,index)=>index===0||frame.seconds-frames[index-1].seconds<=Math.max(.02,header.sampleInterval*1.6))
 return {recording:{...header,frames,events:unique},complete:info.complete&&sampledContinuously}
}
