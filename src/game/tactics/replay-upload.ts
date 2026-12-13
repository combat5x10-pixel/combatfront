import {brigadeApi} from '../brigade/network'
import {auth} from '../../firebase/config'
import {replayArchiveIdentity} from '../replayArchiveIdentity'
import {brigadeReplayHeader,validBrigadeReplayHeader} from '../brigade/cloud-replay'
import type {BrigadeRecording} from '../brigade/debrief'
/** The local archive remains the retry source. Upload happens after the battle,
 * never in the simulation or drawing loop. A manifest is committed last. */
const running=new Map<string,Promise<void>>()
export function uploadTacticalReplay(recording:BrigadeRecording,owner:string,canContinue?:()=>boolean){
 const key=`${owner}:${recording.archiveId}`
 if(running.has(key))return running.get(key)!
 const promise=upload(recording,owner,canContinue).finally(()=>running.delete(key));running.set(key,promise);return promise
}
async function upload(recording:BrigadeRecording,owner:string,canContinue?:()=>boolean){
 if(auth.currentUser?.uid!==owner||!recording.winner)return
 const check=()=>{if(auth.currentUser?.uid!==owner)throw Error('Аккаунт изменился');if(canContinue?.()===false)throw Object.assign(new Error('Перенос повтора приостановлен до возвращения в лобби.'),{code:'REPLAY_BACKGROUND_PAUSED'})}
 check()
 const id=recording.archiveId,playback=brigadeReplayHeader(recording)
 if(!validBrigadeReplayHeader(playback,id))throw Error('Описание повтора слишком велико или повреждено. Исходная запись сохранена на устройстве.')
 const dataGeneration=`v2-${await replayArchiveIdentity(recording.frames,recording.events,{start:recording.startSeconds,duration:recording.durationSeconds,authoritative:true,droppedFrames:recording.droppedFrames??0,droppedEvents:recording.droppedEvents??0,droppedCommands:recording.droppedCommands??0},check)}-${recording.frames.length}-${recording.events.length}`
 const generation=`v3-${await replayArchiveIdentity([],[],{dataGeneration,playback},check)}`
 const status=await brigadeApi<{saved:boolean}>('tactics',{action:'replay-status',id,generation},15000);check();if(status.saved)return
 let index=0,eventOffset=0
 const events=recording.events.every((e,i,a)=>i===0||e.seconds>=a[i-1].seconds)?recording.events:recording.events.map((e,i)=>({e,i})).sort((a,b)=>a.e.seconds-b.e.seconds||a.i-b.i).map(x=>x.e)
 for(let offset=0;offset<recording.frames.length;){
  check()
  let count=Math.min(30,recording.frames.length-offset),block:any,next=eventOffset
  do{const frames=recording.frames.slice(offset,offset+count),until=frames.at(-1)!.seconds;next=eventOffset;while(next<events.length&&(events[next].seconds<=until||offset+count===recording.frames.length))next++;block={frames,events:events.slice(eventOffset,next)};if(new TextEncoder().encode(JSON.stringify(block)).length<1500000)break;count=Math.floor(count/2)}while(count>0)
  if(!count)throw Error('Кадр слишком большой для архива')
  await brigadeApi('tactics',{action:'replay-chunk',id,generation,index,block},20000)
  check()
  eventOffset=next;offset+=count;index++
 }
 check()
 await brigadeApi('tactics',{action:'replay-finish',id,generation,chunks:index,duration:recording.durationSeconds,start:recording.startSeconds,metadata:{authoritative:true,durationSeconds:recording.durationSeconds,dataGeneration,playback,droppedFrames:recording.droppedFrames??0,droppedEvents:recording.droppedEvents??0,droppedCommands:recording.droppedCommands??0,...(recording.startSeconds>0?{recoveredFromSeconds:recording.startSeconds}:{})}},20000)
 check()
}
