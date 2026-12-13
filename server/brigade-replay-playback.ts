import {validReportId} from '../shared/report-schema.mjs'
import {decodeStoredReport} from './report-storage.mjs'
import {brigadeReplayHeader,validBrigadeReplayHeader,CLOUD_REPLAY_LIMITS} from '../src/game/brigade/cloud-replay'
import {restoreBrigadeSnapshot} from '../src/game/brigade/snapshot'

const fail=(status:number,message:string,code='REPLAY_UNAVAILABLE'):never=>{throw Object.assign(new Error(message),{status,code})}
const complete=(header:any,authoritative=true)=>authoritative&&header.startSeconds===0&&['droppedFrames','droppedEvents','droppedCommands'].every(key=>header[key]===0)
async function boundedJSON(object:any,max:number){
 if(!object)fail(503,'Блок повтора временно недоступен. Повторите загрузку.','REPLAY_CHUNK_UNAVAILABLE')
 if(Number(object.size)>max)fail(413,'Блок повтора слишком велик для просмотра.','REPLAY_PLAYBACK_BUDGET')
 const text=await object.text()
 if(new TextEncoder().encode(text).length>max)fail(413,'Блок повтора слишком велик для просмотра.','REPLAY_PLAYBACK_BUDGET')
 try{return JSON.parse(text)}catch{fail(503,'Не удалось прочитать сохранённый повтор.')}
}

/** Only an authenticated owner's exact report is a capability. Neither bucket
 * keys nor room ids supplied by a client are accepted as playback locations. */
export async function readBrigadeReplayPlayback(db:any,env:any,uid:string,body:any){
 if(!validReportId(body.id)||body.index!==undefined&&(!Number.isSafeInteger(body.index)||body.index<0||body.index>=CLOUD_REPLAY_LIMITS.chunks)||body.generation!==undefined&&(typeof body.generation!=='string'||body.generation.length>150))fail(400,'Неверная ссылка на повтор.')
 const row=await db.prepare('SELECT payload FROM brigade_reports WHERE uid=? AND id=?').bind(uid,body.id).first()
 if(!row)fail(404,'Бой не найден в вашем архиве.')
 const report=await decodeStoredReport(row.payload)
 if(report.id!==body.id||![3,5,7,9].includes(report.count))fail(404,'Бригадный повтор не найден в вашем архиве.')
 if(!env?.REPLAYS)fail(503,'Серверный архив временно недоступен.')
 const prefix=`tactics/${encodeURIComponent(uid)}/${body.id}/`,object=await env.REPLAYS.get(prefix+'manifest')
 let source:any
 if(object){
  const manifest=await boundedJSON(object,CLOUD_REPLAY_LIMITS.headerBytes+4000),header=manifest.metadata?.playback
  if(header!==undefined&&!validBrigadeReplayHeader(header,body.id))fail(503,'Описание повтора не соответствует бою.')
  if(header){
   if(!/^[-\w]{3,100}$/.test(manifest.generation??'')||!Number.isSafeInteger(manifest.chunks)||manifest.chunks<1||manifest.chunks>CLOUD_REPLAY_LIMITS.chunks||manifest.start!==header.startSeconds||manifest.duration!==header.durationSeconds||header.config.count!==report.count)fail(503,'Описание повтора не соответствует бою.')
   source={header,generation:manifest.generation,chunks:manifest.chunks,complete:complete(header,manifest.metadata.authoritative===true&&manifest.metadata.recoveredFromSeconds===undefined),read:async(index:number)=>boundedJSON(await env.REPLAYS.get(prefix+manifest.generation+'/'+index),CLOUD_REPLAY_LIMITS.blockBytes)}
  }
 }
 if(!source){
  const room=await db.prepare("SELECT r.code,r.version,r.config,r.snapshot FROM brigade_rooms r JOIN brigade_members m ON m.room=r.code WHERE m.uid=? AND r.status='finished' AND json_extract(r.snapshot,'$.recording.archiveId')=? LIMIT 1").bind(uid,body.id).first()
  if(room?.snapshot){
   const recording=restoreBrigadeSnapshot(JSON.parse(room.snapshot),room.config?JSON.parse(room.config):undefined)?.recording,header=recording&&brigadeReplayHeader(recording)
   if(!validBrigadeReplayHeader(header,body.id)||header.config.count!==report.count)fail(503,'Описание сетевого повтора не соответствует бою.')
   const keys=recording!.replayBlocks??[],tail=!!(recording!.frames?.length||recording!.events?.length)
   if(!Array.isArray(keys)||keys.length+Number(tail)>CLOUD_REPLAY_LIMITS.chunks||keys.some((key:any)=>typeof key!=='string'||!/^[-a-zA-Z0-9]{8,80}$/.test(key)))fail(503,'Повреждён список фрагментов повтора.')
   source={header,generation:`room-${room.code}-${room.version}`,chunks:keys.length+Number(tail),complete:complete(header),overlapping:true,read:async(index:number)=>{
    if(index===keys.length&&tail)return {frames:recording!.frames??[],events:recording!.events??[]}
    return boundedJSON(await env.REPLAYS.get(`brigade/${room.code}/${keys[index]}`),CLOUD_REPLAY_LIMITS.blockBytes)
   }}
  }
 }
 if(!source?.chunks)fail(404,object?'В старой облачной записи отсутствует описание поля. Откройте исходное устройство для переноса полного повтора; сохранённые приказы доступны службам.':'Повтор этого боя ещё не доставлен в облачный архив.','REPLAY_HEADER_MISSING')
 const base={id:body.id,generation:source.generation,chunks:source.chunks,complete:source.complete,overlapping:source.overlapping===true}
 if(body.index===undefined)return {...base,header:source.header}
 if(body.generation!==source.generation)fail(409,'Повтор обновился. Откройте его заново.','REPLAY_GENERATION_CHANGED')
 if(body.index>=source.chunks)fail(400,'Фрагмент за пределами записи.')
 const block=await source.read(body.index)
 if(!Array.isArray(block?.frames)||block.frames.length>100||!Array.isArray(block.events)||block.events.length>10000||new TextEncoder().encode(JSON.stringify(block)).length>CLOUD_REPLAY_LIMITS.blockBytes)fail(503,'Повреждён фрагмент повтора.')
 return {...base,index:body.index,block}
}
