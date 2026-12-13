import {auth} from '../firebase/config'
import {deliveryFailure,type ReportDeliveryFailure} from './reportOutbox'
import { brigadeApi } from './brigade/network'
import type { ReplayRecording } from '../types'
import { splitReplayChunks, joinReplayChunks, replayContentChecksum, replayChecksum, isReplayLoadMetadataWithinLimits, isReplayContentWithinLimits, type ReplayChunk } from './replayChunks'
import { normalizeReplayRecording } from './runtimeValidation'

const failureKey=(uid:string,id:string)=>`combat_replay_delivery:${encodeURIComponent(uid)}:${encodeURIComponent(id)}`
export function trainingReplayDeliveryFailure(uid:string,id:string):({generation:string}&ReportDeliveryFailure)|null{
 try{return JSON.parse(localStorage.getItem(failureKey(uid,id))??'null')}catch{return null}
}

/** Uses the existing owner-authenticated Sites service; Firebase's V1 schema stays intact. */
export async function saveTrainingReplayCloud(id:string,recording:ReplayRecording,canContinue:()=>boolean=()=>true):Promise<boolean>{
 if(recording.terrainRules!==2)throw new Error('Неверная версия правил архива')
 const checksum=replayContentChecksum(recording)
 let generation=''
 let size=100,chunks:ReplayChunk[]=[]
 while(size>=1){
  // Chunk layout is part of identity: changing its size must not collide with
  // already persisted chunks of the same recording after an interrupted upload.
  generation=`v2-${checksum}-${recording.frames.length}-${recording.events?.length??0}-${size}`
  chunks=splitReplayChunks(recording,size,generation)
  if(chunks.every(c=>JSON.stringify(c).length<=1850000))break
  size=Math.floor(size/2)
 }
 const manifest={...recording,frames:[],events:[],complete:true,checksum,generationId:generation,chunkCount:chunks.length,frameCount:recording.frames.length,eventCount:recording.events?.length??0}
 if(size<1||!isReplayLoadMetadataWithinLimits(manifest,true)||chunks.some(c=>!isReplayContentWithinLimits(c.frames,c.events,true)))throw new Error('Повтор превышает допустимый размер архива')
 const uid=auth.currentUser?.uid,previous=uid?trainingReplayDeliveryFailure(uid,id):null
 if(previous?.generation===generation&&previous.retryable===false)throw Object.assign(new Error(previous.message),previous)
 try{
  for(const chunk of chunks){if(!canContinue()||auth.currentUser?.uid!==uid)return false;await brigadeApi('training-replays',{id,kind:'chunk',generation,chunk},20000)}
  if(!canContinue()||auth.currentUser?.uid!==uid)return false
  const result=await brigadeApi<{saved:boolean}>('training-replays',{id,kind:'manifest',generation,manifest},20000)
  if(result.saved&&uid)try{localStorage.removeItem(failureKey(uid,id))}catch{/* Upload is already confirmed. */}
  return canContinue()&&result.saved
 }catch(error){
  if(uid)try{localStorage.setItem(failureKey(uid,id),JSON.stringify({generation,...deliveryFailure(error)}))}catch{/* Full replay remains in its separate local archive. */}
  throw error
 }
}
export async function loadTrainingReplayCloud(id:string,canContinue:()=>boolean=()=>true):Promise<ReplayRecording|null>{
 if(!canContinue())return null
 const query=`training-replays?id=${encodeURIComponent(id)}`
 const response=await brigadeApi<{found:boolean;value?:ReplayRecording&{complete?:boolean;generationId?:string;chunkCount?:number;frameCount?:number;eventCount?:number;checksum?:string}}>(query)
 if(!canContinue()||!response.found)return null
 const m=response.value
 if(!m||m.complete!==true||m.terrainRules!==2||!isReplayLoadMetadataWithinLimits(m,true)||!/^[a-zA-Z0-9-]{8,96}$/.test(m.generationId??'')||!/^[0-9a-f]{8}$/.test(m.checksum??''))throw new Error('Повреждён манифест повтора')
 const chunks:ReplayChunk[]=[]
 for(let offset=0;offset<m.chunkCount!;offset+=8){
  if(!canContinue())return null
  const batch=await Promise.all(Array.from({length:Math.min(8,m.chunkCount!-offset)},async(_,i)=>{
   const index=offset+i,result=await brigadeApi<{found:boolean;value?:ReplayChunk}>(`${query}&generation=${m.generationId}&index=${index}`)
   const c=result.value
   if(!result.found||!c||c.index!==index||c.generationId!==m.generationId||!isReplayContentWithinLimits(c.frames,c.events,true)||replayChecksum({frames:c.frames,events:c.events??[]})!==c.checksum)throw new Error('Не удалось проверить блок повтора')
   return c
  }))
  chunks.push(...batch)
 }
 if(!canContinue())return null
 const joined=joinReplayChunks(chunks),raw={...m,...joined}
 if(joined.frames.length!==m.frameCount||joined.events.length!==m.eventCount||replayContentChecksum(raw)!==m.checksum)throw new Error('Повтор доставлен не полностью')
 const recording=normalizeReplayRecording(raw)
 if(!recording)throw new Error('Формат повтора не поддерживается')
 return recording
}
