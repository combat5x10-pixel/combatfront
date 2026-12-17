import {normalizeBehaviorProvenance,normalizeCareerSkillChecks} from '../shared/academy-provenance.mjs';
import {replayChecksum} from '../src/game/replayChunks.ts';
/** Private training replay archive on the existing Sites R2 binding.
 * Authentication/origin checks are performed by handleBrigadeRequest before entry. */
const fail=(status,message,field='replay',code=status===409?'REPLAY_WRITE_CONFLICT':'REPLAY_VALIDATION',retryable=status===409||status>=500)=>{throw Object.assign(new Error(message),{status,field,code,retryable});};
const integer=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
const idValid=id=>typeof id==='string'&&/^TRAIN-[A-Za-z0-9-]{1,100}$/.test(id);
const generationValid=id=>typeof id==='string'&&/^[a-zA-Z0-9-]{8,96}$/.test(id);
const checksumValid=id=>typeof id==='string'&&/^[0-9a-f]{8}$/.test(id);
// Same contract as isMatchForces (src/core/types.ts): chosen starting forces, never the default pair.
const validForces=f=>!!f&&typeof f==='object'&&Object.keys(f).every(k=>['revision','baseTroops','reserve'].includes(k))&&f.revision===1&&[15,25,35,50].includes(f.baseTroops)&&[150,300,450,600].includes(f.reserve)&&!(f.baseTroops===25&&f.reserve===300);
const metaKeys=['revision','authoritative','mapId','tickMs','durationSeconds','blueNickname','redNickname','protocolRevision','rulesRevision','mapRevision','terrainRules','logisticsRules','fieldRules','forces','academyCommanderId','behaviorProvenance','academySkillChecks','tacticalExecution','seed','startedAt','finishedAt','recoveredFromSeconds','artillery'];
/** Same quality ordering as the earlier replay store: an uninterrupted history
 * wins over crash recovery, then longer observation, then complete frame/event counts. */
export function shouldPromoteTrainingReplay(current,incoming){
 if(!current||current.complete!==true||!generationValid(current.generationId))return true;
 const count=v=>typeof v==='number'&&Number.isFinite(v)?v:0;
 const currentFull=!Number.isFinite(current.recoveredFromSeconds),incomingFull=!Number.isFinite(incoming.recoveredFromSeconds);
 if(currentFull!==incomingFull)return incomingFull;
 const pairs=[
  [incomingFull?count(incoming.durationSeconds):incoming.recoveredFromSeconds,currentFull?count(current.durationSeconds):current.recoveredFromSeconds],
  [count(incoming.durationSeconds),count(current.durationSeconds)],
  [count(incoming.frameCount),count(current.frameCount)],
  [count(incoming.eventCount),count(current.eventCount)],
  [count(incoming.finishedAt),count(current.finishedAt)],
 ];
 for(const [next,previous] of pairs)if(next!==previous)return next>previous;
 return String(incoming.generationId)>String(current.generationId);
}
export async function handleTrainingReplayArchive({request,env,uid,body,url}){
 if(!env.REPLAYS)fail(503,'Архив повторов временно недоступен');
 const id=request.method==='GET'?url.searchParams.get('id'):body.id;
 if(!idValid(id)||typeof uid!=='string'||!uid)fail(400,'Неверный идентификатор повтора','id');
 const prefix=`training-v2/${encodeURIComponent(uid)}/${id}/`,bucket=env.REPLAYS;
 if(request.method==='GET'){
  const index=url.searchParams.get('index'),generation=url.searchParams.get('generation');
  let key=prefix+'manifest';
  if(index!==null){if(!/^(0|[1-9][0-9]{0,2})$/.test(index)||!integer(Number(index),511)||!generationValid(generation))fail(400,'Неверный блок повтора','chunk');key=prefix+generation+'/'+index;}
  const object=await bucket.get(key);return object?{found:true,value:await object.json()}:{found:false};
 }
 if(request.method!=='POST')fail(405,'Метод не поддерживается');
 const generation=body.generation;
 if(!generationValid(generation))fail(400,'Неверная версия повтора','generation');
 if(body.kind==='chunk'){
  const c=body.chunk;
  if(!c||c.revision!==2||c.generationId!==generation||!integer(c.index,511)||!Array.isArray(c.frames)||c.frames.length<1||c.frames.length>100||!Array.isArray(c.events)||c.events.length>10000||c.frameCount!==c.frames.length||c.eventCount!==c.events.length||!checksumValid(c.checksum))fail(400,'Неверный блок повтора','chunk');
  if(!c.frames.every(f=>f&&integer(f.tick,10000000)&&Number.isFinite(f.seconds)&&f.seconds>=0&&f.seconds<=21600&&f.terrainRules===2&&Array.isArray(f.forces)&&f.forces.length<=4096&&Array.isArray(f.artillery)&&f.artillery.length<=32)||!c.events.every(e=>e&&Number.isFinite(e.seconds)&&e.seconds>=0&&e.seconds<=21600))fail(400,'Неверные данные повтора','chunk.frames|chunk.events');
  const text=JSON.stringify(c);if(text.length>1900000)fail(413,'Блок повтора слишком большой');
  const key=prefix+generation+'/'+c.index,existing=await bucket.head(key);
  if(existing&&existing.customMetadata?.checksum!==c.checksum)fail(409,'Сохранённый блок этой версии отличается','chunk.checksum','REPLAY_CHUNK_CONFLICT',false);
  if(replayChecksum({frames:c.frames,events:c.events})!==c.checksum)fail(400,'Контрольная сумма блока не соответствует данным','chunk.checksum','REPLAY_CHUNK_CHECKSUM',false);
  if(!existing){
   const stored=await bucket.put(key,text,{httpMetadata:{contentType:'application/json'},customMetadata:{checksum:c.checksum,frames:String(c.frames.length),events:String(c.events.length)},onlyIf:{etagDoesNotMatch:'*'}});
   if(stored===null&&(await bucket.head(key))?.customMetadata?.checksum!==c.checksum)fail(409,'Сохранённый блок этой версии отличается','chunk.checksum','REPLAY_CHUNK_CONFLICT',false);
  }
  return {saved:true};
 }
 if(body.kind!=='manifest')fail(400,'Неверная операция архива');
 const m=body.manifest;
 if(m?.academyCommanderId!==undefined&&!/^(friendly|enemy):[0-8]$/.test(m.academyCommanderId)||m?.logisticsRules!==undefined&&m.logisticsRules!==1||m?.fieldRules!==undefined&&m.fieldRules!=='entrench'&&m.fieldRules!=='entrench-links'||m?.forces!==undefined&&!validForces(m.forces))fail(400,'Неверная версия правил или командир повтора');
 if(!m||!integer(m.chunkCount,512)||m.chunkCount<1||!integer(m.frameCount,50000)||m.frameCount<1||!integer(m.eventCount,100000)||!checksumValid(m.checksum)||m.terrainRules!==2||m.revision!==2||!Number.isFinite(m.durationSeconds)||m.durationSeconds<0||m.durationSeconds>21600||!['flat-v1','valley-v1','highlands-v1','ravines-v1','mining-v1','floodplain-v1'].includes(m.mapId)||!integer(m.tickMs,1000)||m.tickMs<1)fail(400,'Неверный манифест повтора','manifest');
 let frames=0,events=0;
 for(let offset=0;offset<m.chunkCount;offset+=20){
  const batch=await Promise.all(Array.from({length:Math.min(20,m.chunkCount-offset)},(_,i)=>bucket.head(prefix+generation+'/'+(offset+i))));
  if(batch.some(h=>!h))fail(409,'Не все блоки повтора доставлены','manifest.chunkCount','REPLAY_CHUNKS_MISSING',true);
  for(const h of batch){frames+=Number(h.customMetadata?.frames);events+=Number(h.customMetadata?.events);}
  if(!Number.isSafeInteger(frames)||!Number.isSafeInteger(events)||frames>50000||events>100000)fail(413,'Повтор превышает допустимый размер');
 }
 if(frames!==m.frameCount||events!==m.eventCount)fail(400,'Число кадров или событий не совпадает','manifest.frameCount|manifest.eventCount');
 const previous=await bucket.get(prefix+'manifest'),old=previous?await previous.json():null;
 if(!shouldPromoteTrainingReplay(old,{...m,generationId:generation}))return {saved:true,generation:old.generationId,retained:true};
 if(m.behaviorProvenance!==undefined){const proof=normalizeBehaviorProvenance(m.behaviorProvenance);if(!proof||proof.commander!==m.academyCommanderId)fail(400,'Неверная запись версии поведения');m.behaviorProvenance=proof;}
 if(m.academySkillChecks!==undefined)m.academySkillChecks=normalizeCareerSkillChecks(m.academySkillChecks);
 const manifest={...Object.fromEntries(metaKeys.filter(k=>m[k]!==undefined).map(k=>[k,m[k]])),frames:[],events:[],complete:true,storageBackend:'sites-r2-v1',generationId:generation,checksum:m.checksum,chunkCount:m.chunkCount,frameCount:frames,eventCount:events};
 const committed=await bucket.put(prefix+'manifest',JSON.stringify(manifest),{httpMetadata:{contentType:'application/json'},onlyIf:previous?{etagMatches:previous.etag}:{etagDoesNotMatch:'*'}});
 if(committed===null){
  // Another tab can have published the same immutable generation while
  // this request was checking its chunks. Only acknowledge the exact winner.
  const winner=await bucket.get(prefix+'manifest'),published=winner?await winner.json():null;
  if(published?.complete===true&&published.generationId===generation&&published.checksum===m.checksum&&published.chunkCount===m.chunkCount&&published.frameCount===frames&&published.eventCount===events)return {saved:true,generation,retained:true};
  fail(409,'Архив обновлён параллельно; повторите сохранение','manifest.generationId','REPLAY_REVISION_CONFLICT',true);
 }
 return {saved:true,generation};
}
