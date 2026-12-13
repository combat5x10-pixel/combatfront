import {replayChecksum} from '../src/game/replayChunks'
import {unpackBrigadeFrames} from '../src/game/brigade/replay-wire'
import {validReportId} from '../shared/report-schema.mjs';
import {unpackForces} from '../src/game/brigade/debrief'
import {decodeStoredReport} from './report-storage.mjs'
import {readAcademyState} from './academy-read.mjs'
import {hydrateTournamentEvidence} from './academy-tournament-history'
import {commanderName} from '../src/game/academy/domain'
import type {AcademyBattleRef} from '../src/game/academy/archive'

function reject(status:number,message:string,code?:string):never{throw Object.assign(new Error(message),{status,...(code?{code}:{})})}
export function validateAcademyBattle(value:any):AcademyBattleRef{
 if(!value||!['reports','enemy-reports','championship'].includes(value.source)||typeof value.id!=='string'||!(value.source==='championship'?/^[a-zA-Z0-9:_-]{5,220}$/.test(value.id):validReportId(value.id)))reject(400,'Выберите сохранённый бой.')
 return {source:value.source,id:value.id}
}

function championshipTitle(index:number,blue:string,red:string){
 return `Матч ${index+1} · ${commanderName(blue as any)} — ${commanderName(red as any)}`
}
function position(value:any){
 if(!value)return [Number.MAX_SAFE_INTEGER,'\uffff','\uffff']
 let parsed:any
 try{parsed=JSON.parse(String(value))}catch{reject(400,'Неверная страница архива.')}
 if(!Array.isArray(parsed)||parsed.length!==3||!Number.isSafeInteger(parsed[0])||typeof parsed[1]!=='string'||typeof parsed[2]!=='string'||parsed[2].length>220)reject(400,'Неверная страница архива.')
 return parsed
}

/** Keyset across recorded bouts (including archived seasons) and both private report
 * collections. The online match report and staff copy retain separate identities. */
export async function listAcademyBattles(db:any,uid:string,selection:any={},existingState?:any){
 const [time,source,id]=position(selection.before),limit=Math.min(40,Math.max(1,Math.floor(Number(selection.limit)||25)))
 const filter=String(selection.source??''),query=String(selection.query??'').trim().toLowerCase()
 if(!['','reports','enemy-reports','championship'].includes(filter)||query.length>120)reject(400,'Проверьте фильтр архива.')
 const number=selection.matchNumber===undefined?0:Number(selection.matchNumber)
 if(!Number.isSafeInteger(number)||number<0||number>100000)reject(400,'Неверный номер матча.')
 const state=filter&&filter!=='championship'?undefined:existingState??await readAcademyState(db,uid)
 const live=(state?.tournaments??[]).flatMap((season:any)=>(season.results??[]).map((bout:any)=>({
  id:season.id+':'+bout.fixture.index,title:championshipTitle(bout.fixture.index,bout.fixture.blue,bout.fixture.red),
  at:bout.completedAt??0,blue:bout.fixture.blue,red:bout.fixture.red,n:bout.fixture.index
 })))
 // Case-fold the bounded metadata page in JS. SQLite's lower() does not
 // handle Cyrillic player names or map titles. A sparse search can continue.
 const scanLimit=query?250:limit
 const rows=(await db.prepare(`WITH catalog AS (
  SELECT id,'reports' AS source,COALESCE(json_extract(payload,'$.title'),'Бой') AS title,COALESCE(json_extract(payload,'$.finishedAt'),updated_at,0) AS at,CASE WHEN json_extract(payload,'$.count')=1 THEN 'battalion' ELSE 'brigade' END AS mode,NULL AS blue,NULL AS red,NULL AS n,1 AS priority FROM brigade_reports WHERE uid=?
  UNION ALL SELECT id,'enemy-reports',COALESCE(json_extract(payload,'$.title'),'Бой'),COALESCE(json_extract(payload,'$.finishedAt'),finished_at,0),CASE WHEN json_extract(payload,'$.count')>1 THEN 'brigade' ELSE 'battalion' END,NULL,NULL,NULL,1 FROM enemy_battle_reports WHERE uid=?
  UNION ALL SELECT json_extract(value,'$.id'),'championship',json_extract(value,'$.title'),json_extract(value,'$.at'),'battalion',json_extract(value,'$.blue'),json_extract(value,'$.red'),json_extract(value,'$.n'),2 FROM json_each(?)
  UNION ALL SELECT json_extract(h.payload,'$.id')||':'||json_extract(b.value,'$.fixture.index'),'championship','Матч '||(json_extract(b.value,'$.fixture.index')+1),COALESCE(json_extract(b.value,'$.completedAt'),0),'battalion',json_extract(b.value,'$.fixture.blue'),json_extract(b.value,'$.fixture.red'),json_extract(b.value,'$.fixture.index'),0 FROM academy_history h JOIN json_each(h.payload,'$.results') b WHERE h.uid=? AND h.kind='job' AND h.id LIKE 'tournaments:%'
 ), canonical AS (SELECT *,ROW_NUMBER() OVER (PARTITION BY source,id ORDER BY priority DESC,at DESC) AS rn FROM catalog)
 SELECT id,source,title,at,mode,blue,red,n FROM canonical WHERE rn=1 AND (?='' OR source=?) AND (?=0 OR (source='championship' AND n=?-1)) AND (at,source,id)<(?,?,?) ORDER BY at DESC,source DESC,id DESC LIMIT ?`).bind(uid,uid,JSON.stringify(live),uid,filter,filter,number,number,time,source,id,scanLimit+1).all()).results??[]
 const scanned=rows.slice(0,scanLimit).map((r:any)=>({source:r.source,id:r.id,title:r.source==='championship'?championshipTitle(r.n,r.blue,r.red):r.title,finishedAt:r.at,mode:r.mode}))
 const matches=scanned.filter((r:any)=>!query||(r.title+' '+r.id).toLowerCase().includes(query)),items=matches.slice(0,limit)
 const last=matches.length>limit?items.at(-1):rows.length>scanLimit?scanned.at(-1):null
 return {items,next:last?JSON.stringify([last.finishedAt,last.source,last.id]):null}
}

async function material(db:any,uid:string,ref:AcademyBattleRef,state?:any){
 if(ref.source==='championship'){
  const split=ref.id.lastIndexOf(':'),seasonId=ref.id.slice(0,split),index=Number(ref.id.slice(split+1))
  if(split<1||!Number.isSafeInteger(index)||index<0)reject(400,'Неверный номер матча.')
  const live=state??await readAcademyState(db,uid)
  let bout=live?.tournaments?.find((s:any)=>s.id===seasonId)?.results?.find((b:any)=>b.fixture.index===index)
  if(!bout){
   const row=await db.prepare("SELECT b.value AS bout FROM academy_history h JOIN json_each(h.payload,'$.results') b WHERE h.uid=? AND h.kind='job' AND h.id LIKE 'tournaments:%' AND json_extract(h.payload,'$.id')=? AND json_extract(b.value,'$.fixture.index')=? ORDER BY h.archived_at DESC,h.seq DESC LIMIT 1").bind(uid,seasonId,index).first()
   if(row){const s={id:seasonId,results:[JSON.parse(row.bout)]};await hydrateTournamentEvidence(db,uid,{tournaments:[s]} as any);bout=s.results[0]}
  }
  if(!bout)reject(404,'Матч не найден в вашем архиве.')
  const title=championshipTitle(index,bout.fixture.blue,bout.fixture.red)
  return {report:{...bout,id:ref.id,title,battleMode:'battalion',count:1,finishedAt:bout.completedAt},evidence:{source:ref.source,visual:bout.visual},title}
 }
 const staff=ref.source==='reports',table=staff?'brigade_reports':'enemy_battle_reports'
 const row=await db.prepare(`SELECT payload${staff?',notes':''} FROM ${table} WHERE uid=? AND id=?`).bind(uid,ref.id).first()
 if(!row)reject(404,'Отчёт не найден в вашем архиве.')
 const report=await decodeStoredReport(row.payload)
 if(report.id!=null&&report.id!==ref.id)reject(503,'Идентификатор сохранённого отчёта не соответствует выбранному бою.')
 if(staff&&row.notes)report.notes=JSON.parse(row.notes)
 return {report,title:report.title,evidence:{source:ref.source,report:{id:ref.id}}}
}

// Preserve raw immutable frames; expose the compact grid contract on every
// relevant page and decode only the requested district, within the page budget.
const cellPathEncoding={field:'pathCells',layout:'district array, keyed by stable force ID',cell:'row * 10 + col',col:'cell % 10',row:'floor(cell / 10)',bounds:{cols:10,rows:20},meaning:'remaining planned route; not proof of completed movement'}
function districtPaths(frame:any,sector:number){
 if(frame.paths?.[sector]!==undefined)return frame.paths[sector]
 const packed=frame.pathCells?.[sector];if(packed===undefined)return undefined
 if(!packed||typeof packed!=='object'||Array.isArray(packed))reject(503,'Повреждён фрагмент повтора.')
 return Object.fromEntries(Object.entries(packed).map(([id,path])=>{
  if(!Array.isArray(path)||path.length>1000||path.some(cell=>!Number.isInteger(cell)||cell<0||cell>=200))reject(503,'Повреждён фрагмент повтора.')
  return [id,path.map(cell=>({col:cell%10,row:Math.floor(cell/10)}))]
 }))
}

function sliceValue(value:any,path:string,offset:number){
 if(path.length>350||path.split('.').some(key=>['__proto__','prototype','constructor'].includes(key)))reject(400,'Неверный путь материала.')
 for(const key of path?path.split('.'):[]){if(!value||!Object.hasOwn(value,key))reject(404,'Поле отсутствует.');value=value[key]}
 if(Array.isArray(value)){
  const result:any[]=[]
  let length=0
  for(let i=offset;i<Math.min(value.length,offset+12);i++){
   const raw=JSON.stringify(value[i]),size=new TextEncoder().encode(raw).length
   if(length+size>10000&&result.length)break
   result.push(size>10000?{openPath:[path,i].filter(k=>k!=='').join('.'),type:Array.isArray(value[i])?'array':typeof value[i]}:value[i]);length+=size
  }
  const next=offset+result.length;return {path,offset,total:value.length,value:result,next:next<value.length?next:null}
 }
 if(value&&typeof value==='object'){const keys=Object.keys(value);return {path,fields:keys.slice(offset,offset+100),next:keys.length>offset+100?offset+100:null}}
 if(typeof value==='string')return {path,value:value.slice(offset,offset+2200),next:value.length>offset+2200?offset+2200:null}
 return {path,value:value??null,next:null}
}

type Tape={revision?:string;count:number;recovered:boolean;complete:boolean;metadata?:any;read:(index:number)=>Promise<any>}
const hasDroppedRecords=(value:any)=>['droppedFrames','droppedEvents','droppedCommands'].some(key=>value?.[key]!==undefined&&(!Number.isSafeInteger(value[key])||value[key]!==0))

async function openTape(db:any,env:any,uid:string,ref:AcademyBattleRef,data:any):Promise<Tape|undefined>{
 if(ref.source==='championship'){
  const v=data.evidence.visual
  if(!v)return
  const archived=v.ref?Number(v.chunks??0):0,tail=!!(v.frames?.length||v.orders?.length)
  return {count:archived+Number(tail),metadata:Object.fromEntries(Object.entries(v).filter(([k])=>k!=='frames'&&k!=='orders')),recovered:(v.fromSeconds??0)>0||hasDroppedRecords(v),complete:v.complete===true&&(v.fromSeconds??0)===0&&!hasDroppedRecords(v),read:async i=>{
   if(i===archived&&tail)return {frames:v.frames??[],orders:v.orders??[]}
   const row=await db.prepare("SELECT payload FROM academy_history WHERE uid=? AND kind='visual' AND id=?").bind(uid,v.ref+':'+i).first()
   if(!row)reject(503,'Блок повтора временно недоступен.','REPLAY_CHUNK_UNAVAILABLE')
   const block=JSON.parse(row.payload)
   if(block.index!==undefined&&block.index!==i||block.mapId&&v.mapId&&block.mapId!==v.mapId||block.seed!==undefined&&v.seed!==undefined&&block.seed!==v.seed)reject(503,'Блок повтора не соответствует матчу.')
   return block
  }}
 }
 const bucket=env?.REPLAYS
 if(!bucket)reject(503,'Серверный архив повторов временно недоступен.','REPLAY_STORAGE_UNAVAILABLE')
 const archiveObject=async(key:string)=>{try{return await bucket.get(key)}catch{reject(503,'Серверный архив повторов временно недоступен.','REPLAY_STORAGE_UNAVAILABLE')}}
 const battalion=data.report.battleMode==='battalion'||data.report.count===1
 const own=encodeURIComponent(uid),nativeId=typeof data.report.battle?.id==='string'&&validReportId(data.report.battle.id)?data.report.battle.id:ref.id
 const prefixes=data.roomOnly?[]:battalion?[`academy-replays/${own}/${ref.source}/${ref.id}/`,...(data.report.battle?.mode==='online'?[]:[`training-v2/${own}/${nativeId}/`])]:[`tactics/${own}/${ref.id}/`]
 // A staff copy may refer to the same physical battalion recording as an enemy
 // report. Check the other report's battle identity before sharing its mirror;
 // equal display/report ids alone are deliberately insufficient.
 if(battalion){
  const other=ref.source==='reports'?'enemy-reports':'reports',table=other==='reports'?'brigade_reports':'enemy_battle_reports'
  for(const otherId of new Set([ref.id,nativeId])){
   const row=await db.prepare(`SELECT payload FROM ${table} WHERE uid=? AND id=?`).bind(uid,otherId).first()
   if(!row)continue
   const r=await decodeStoredReport(row.payload),a=data.report.battle,b=r.battle
   if(a&&b&&validReportId(a.id)&&a.id===b.id&&a.mode===b.mode&&typeof a.mapId==='string'&&a.mapId.trim().length>0&&a.mapId===b.mapId&&Number.isFinite(a.finishedAt)&&a.finishedAt===b.finishedAt&&(r.battleMode==='battalion'||r.count===1))prefixes.push(`academy-replays/${own}/${other}/${otherId}/`)
  }
 }
 let partial:Tape|undefined
 for(const prefix of prefixes){
  const object=await archiveObject(prefix+'manifest')
  if(!object)continue
  const m=await object.json(),generation=m.generation??m.generationId,count=m.chunks??m.chunkCount
  if(prefix.startsWith('training-v2/')&&m.complete!==true)continue
  if(!Number.isSafeInteger(count)||count<1||count>4096||typeof generation!=='string'||!/^[-\w]{1,120}$/.test(generation))reject(503,'Не удалось прочитать описание повтора.')
  const metadata=m.metadata??m,recovered=Number(m.start??0)>0||m.recoveredFromSeconds!=null||metadata.recoveredFromSeconds!=null||metadata.authoritative===false||hasDroppedRecords(m)||hasDroppedRecords(metadata)
  if(battalion&&metadata.mapId&&data.report.battle?.mapId&&metadata.mapId!==data.report.battle.mapId)continue
  if(metadata.playback&&(metadata.playback.archiveId!==ref.id||metadata.playback.config?.count!==data.report.count))continue
  const revision=prefix.startsWith('training-v2/')?'native:'+generation:prefix.startsWith('tactics/')?'brigade:'+generation:'mirror:'+prefix.split('/').slice(-3,-1).join(':')+':'+generation
  const candidate:Tape={revision,count,metadata,recovered,complete:!recovered&&metadata.authoritative===true&&[m.start,metadata.fromSeconds,metadata.startSeconds].every(s=>s==null||s===0),read:async index=>{
   const block=await archiveObject(prefix+generation+'/'+index)
   if(!block)reject(503,'Блок повтора временно недоступен.','REPLAY_CHUNK_UNAVAILABLE')
   const value=await block.json()
   if(value.generationId&&value.generationId!==generation||value.index!==undefined&&value.index!==index||!Array.isArray(value.frames))reject(503,'Блок повтора не соответствует описанию.')
   if(prefix.startsWith('training-v2/')&&value.checksum!==undefined&&replayChecksum({frames:value.frames,events:value.events??[]})!==value.checksum)reject(503,'Повреждён фрагмент повтора.','REPLAY_CHUNK_CHECKSUM')
   return value
  }}
  if(candidate.complete)return candidate
  partial??=candidate
 }
 if(battalion)return partial
 const room=await db.prepare("SELECT r.code,r.snapshot FROM brigade_rooms r JOIN brigade_members m ON m.room=r.code WHERE m.uid=? AND r.status='finished' AND (r.code=? OR json_extract(r.snapshot,'$.recording.archiveId')=?) LIMIT 1").bind(uid,ref.id,ref.id).first()
 if(!room?.snapshot)return partial
 const tape=JSON.parse(room.snapshot).recording
 if(!tape||tape.archiveId&&tape.archiveId!==ref.id)return partial
 const frames=unpackBrigadeFrames(tape.frames??[])
 if(!frames)reject(503,'Повреждён фрагмент повтора.')
 tape.frames=frames
 const keys=tape.replayBlocks??[],tail=!!(tape.frames?.length||tape.events?.length)
 const recovered=(tape.startSeconds??0)>0||hasDroppedRecords(tape),complete=!!tape.winner&&tape.startSeconds===0&&['droppedFrames','droppedEvents','droppedCommands'].every(key=>tape[key]===0)
 const candidate:Tape={revision:'room:'+room.code+':'+keys.length,count:keys.length+Number(tail),recovered,complete,metadata:{startSeconds:tape.startSeconds,durationSeconds:tape.durationSeconds,droppedFrames:tape.droppedFrames,droppedEvents:tape.droppedEvents,droppedCommands:tape.droppedCommands},read:async i=>{
  if(i===keys.length&&tail)return {frames:tape.frames??[],events:tape.events??[]}
  if(typeof keys[i]!=='string'||!(/^[a-zA-Z0-9-]{8,80}$/.test(keys[i])||/^chunk-[0-9]$/.test(keys[i])))reject(503,'Неверная ссылка на повтор.')
  const block=await archiveObject('brigade/'+room.code+'/'+keys[i])
  if(!block)reject(503,'Блок повтора временно недоступен.','REPLAY_CHUNK_UNAVAILABLE')
  return block.json()
 }}
 return candidate.complete?candidate:partial??candidate
}
/** Server-only scan path. Never expose a raw block to a model response.
 * Legacy room review jobs may predate the separate staff report. */
export async function reviewTape(db:any,env:any,uid:string,evidence:any){
 const ref=validateAcademyBattle({source:evidence.source,id:evidence.report.id})
 const table=ref.source==='enemy-reports'?'enemy_battle_reports':'brigade_reports'
 const row=await db.prepare(`SELECT payload FROM ${table} WHERE uid=? AND id=?`).bind(uid,ref.id).first()
 if(!row&&ref.source!=='reports')return
 const report=row?await decodeStoredReport(row.payload):{id:ref.id}
 if(report.id&&report.id!==ref.id)return
 return openTape(db,env,uid,ref,{report,roomOnly:!row})
}
function times(block:any){
 const frames=block.frames??[],events=block.orders??block.events??[]
 const first=Math.min(frames[0]?.seconds??Infinity,events[0]?.seconds??Infinity)
 return {first:Number.isFinite(first)?first:null,last:Math.max(frames.at(-1)?.seconds??0,events.at(-1)?.seconds??0)}
}

/** Exact order pages are independent of the report's sampled event tail. The
 * cursor points into the original block, including skipped non-command events. */
async function orderPage(tape:Tape,ref:AcademyBattleRef,selection:any,battalion:boolean){
 const from=selection.seconds??0,to=selection.untilSeconds??Infinity,side=selection.side,sector=selection.sector
 if(!Number.isFinite(from)||from<0||to!==Infinity&&(!Number.isFinite(to)||to<from)||side!==undefined&&!['blue','red'].includes(side)||sector!==undefined&&(!Number.isInteger(sector)||sector<1||sector>9))reject(400,'Проверьте время, сторону и район приказов.')
 let chunk=selection.chunk??0,offset=selection.offset??0
 if(!Number.isSafeInteger(chunk)||chunk<0||chunk>=tape.count||!Number.isSafeInteger(offset)||offset<0)reject(400,'Неверная страница приказов.')
 const cache=new Map<number,any>(),read=async(i:number)=>{if(!cache.has(i))cache.set(i,await tape.read(i));return cache.get(i)}
 // A supplied continuation always wins over the initial time seek.
 if(selection.chunk===undefined&&from>0){let lo=0,hi=tape.count-1;while(lo<hi){const mid=Math.floor((lo+hi)/2);if(times(await read(mid)).last<from)lo=mid+1;else hi=mid}chunk=lo}
 const orders:any[]=[],scannedChunks:number[]=[];let bytes=0,next:{chunk:number;offset:number}|null=null,missingChunk:number|undefined
 outer:for(;chunk<tape.count&&scannedChunks.length<3;chunk++,offset=0){
  let block:any
  try{block=await read(chunk)}catch{missingChunk=chunk;next={chunk,offset};break}
  const events=block.orders??block.events??[]
  if(!Array.isArray(events)||offset>events.length)reject(400,'Неверная страница приказов.')
  scannedChunks.push(chunk)
  for(let i=offset;i<events.length;i++){
   const event=events[i],command=Array.isArray(block.orders)||event?.type==='command'||event?.type==='command-rejected'||event?.kind==='command'
   if(!command||!Number.isFinite(event?.seconds)||event.seconds<from||event.seconds>to||side&&event.side!==side||sector!==undefined&&!(battalion?sector===1:event.sector===sector-1||event.targetSector===sector-1))continue
   const size=new TextEncoder().encode(JSON.stringify(event)).length
   if(orders.length&&(orders.length>=40||bytes+size>10000)){next={chunk,offset:i};break outer}
   // An oversized original remains addressable through the ordinary inspector.
   orders.push(size>10000?{seconds:event.seconds,side:event.side,open:{kind:'replay',chunk,path:`${Array.isArray(block.orders)?'orders':'events'}.${i}`},note:'Полный приказ превышает размер страницы; откройте исходное поле.'}:event);bytes+=Math.min(size,10000)
  }
  if(times(block).last>to){chunk=tape.count;break}
 }
 if(!next&&chunk<tape.count)next={chunk,offset:0}
 const metadata=tape.metadata??{}
 const nextPage=next?{kind:'orders',...ref,...next,revision:tape.revision,seconds:from,untilSeconds:to===Infinity?undefined:to,side,sector}:null
 return {available:true,ref,orders,next,nextPage,chunks:tape.count,revision:tape.revision,recovered:tape.recovered,coverage:{wholeBattle:false,recordingComplete:tape.complete&&missingChunk===undefined,fromSeconds:from,untilSeconds:to===Infinity?null:to,side:side??null,sector:sector??null,scannedChunks,fullyScanned:next===null,...(missingChunk===undefined?{}:{missingChunk}),droppedEvents:metadata.droppedEvents??null,droppedCommands:metadata.droppedCommands??null,authoritative:metadata.authoritative??null},note:missingChunk===undefined?'Приказы приведены без выборки. Продолжите по next, если он указан. Полнота прочитанного диапазона не доказывает полноту исходной записи.':'Блок повтора временно недоступен; ранее прочитанные приказы сохранены в ответе. Повторите чтение по next.'}
}

/** A compact position inspection complements the exact order journal. These are
 * saved snapshots, never a simulation and never evidence of continuous inaction. */
async function situationPage(tape:Tape,ref:AcademyBattleRef,selection:any,report:any){
 const query=String(selection.query??'').slice(0,4000),battalion=report.battleMode==='battalion'||report.count===1
 let seconds=selection.seconds,sector=selection.sector,selected:any
 if(seconds!==undefined&&(!Number.isFinite(seconds)||seconds<0)||sector!==undefined&&(!Number.isInteger(sector)||sector<1||sector>9||battalion&&sector!==1))reject(400,'Проверьте время и район обстановки.')
 if(seconds===undefined){
  // The report only selects a relevant time. All positions below come from the
  // original recording, not from the report's conclusions or a model guess.
  const candidates=[...(report.insights??[]),...(report.keyEvents??[]),...(report.battleEvents??report.events??[])].filter(e=>Number.isFinite(e?.seconds)&&e.seconds>=0&&(sector===undefined||battalion||e.sector===sector-1||e.targetSector===sector-1||e.sector==null&&e.targetSector==null))
  const terms=[/фланг|прорыв|проход|обход|тыл/iu.test(query)?/фланг|прорыв|проход|обход|тыл|critical|danger/iu:null,/оруди|артиллери|пушк/iu.test(query)?/оруди|артиллери|пушк|artillery|gun/iu:null,/стоит|стоя|бездей|не двига|не реаг/iu.test(query)?/critical|danger|угроз|реакц|неподвиж|ожида|удерж/iu:null].filter(Boolean) as RegExp[]
  const score=(e:any)=>{const text=[e.type,e.kind,e.action,e.label,e.title,e.observation,e.note].join(' ');return terms.reduce((n,r)=>n+Number(r.test(text))*5,0)+Number(!!e.critical)*3+Number(/position-lost|artillery-hit|critical|захват|уничтож|прорыв/iu.test(text))*2}
  selected=candidates.reduce((best:any,e:any)=>!best||score(e)>score(best)?e:best,undefined)
  if(selected&&score(selected)>0){seconds=selected.seconds;if(sector===undefined&&!battalion&&Number.isInteger(selected.sector)&&selected.sector>=0&&selected.sector<9)sector=selected.sector+1}
  else {selected=undefined;seconds=0}
 }
 const targets=[Math.max(0,seconds-5),seconds,seconds+5],samples:any[]=[],gaps:any[]=[],pages=new Map<number,any>()
 for(const target of [...new Set<number>(targets)]){
  try{
   let lo=0,hi=tape.count-1
   while(lo<hi){const mid=Math.floor((lo+hi)/2);if(times(await tape.read(mid)).last<target)lo=mid+1;else hi=mid}
   let chunk=lo,block=await tape.read(chunk),frames=block.frames??[]
   if(!frames.length&&chunk>0){chunk--;block=await tape.read(chunk);frames=block.frames??[]}
   if(!frames.length){gaps.push({seconds:target,chunk,reason:'В блоке нет кадров.'});continue}
   pages.set(chunk,block)
   let index=frames.findIndex((f:any)=>f.seconds>=target)
   if(index<0)index=frames.length-1
   else if(index>0&&Math.abs(frames[index-1].seconds-target)<=Math.abs(frames[index].seconds-target))index--
   const frame=frames[index]
   if(samples.some(s=>s.chunk===chunk&&s.index===index))continue
   const units:any[]=[],guns:any[]=[],districts=sector===undefined?undefined:[sector-1];let positionsRecorded=false
   if(Array.isArray(frame.units)){
    positionsRecorded=true
    for(const p of frame.units)if(Array.isArray(p)&&p.length>=6){if(p[2]==='gun')guns.push([p[0],1,p[1],p[3],p[4],p[5],null,null,frame.guns?.find((g:any)=>g.side===p[1])?.cause??null]);else units.push([p[0],1,p[1],p[2],p[3],p[4],p[5],null,null,null])}
   }else if(frame.packedForces||Array.isArray(frame.forces?.[0])){
    const indices=districts??Array.from({length:frame.packedForces?.length??frame.forces?.length??0},(_,i)=>i)
    positionsRecorded=indices.length>0&&indices.every(d=>frame.packedForces?typeof frame.packedForces[d]==='string':Array.isArray(frame.forces?.[d]))
    for(const district of indices){
     const groups=frame.packedForces?unpackForces(frame.packedForces[district]??''):frame.forces?.[district]??[]
     groups.forEach((p:any[],i:number)=>units.push([frame.forceIds?.[district]?.[i]??null,district+1,p[0]?'red':'blue',['base','outpost','column'][p[1]]??p[1],p[2]/100,p[3]/100,p[4]/100,p[5],null,null]))
     for(const p of frame.guns?.[district]??[])guns.push([null,district+1,p[0]?'red':'blue',p[1]/100,p[2]/100,p[3]/100,!!(p[4]&1),!!(p[4]&2),null])
    }
   }else{
    positionsRecorded=Array.isArray(frame.forces)
    for(const p of frame.forces??[])units.push([p.id??null,1,p.side,p.kind,p.x,p.y,p.troops,p.posture??null,p.targetX??null,p.targetY??null])
    for(const p of frame.artillery??[])guns.push([p.id??null,1,p.side,p.x,p.y,p.hp,p.moving??null,p.suppressed??null,p.neutralizedBy??null])
   }
   const open={kind:'replay',chunk,path:`frames.${index}`}
   samples.push({seconds:frame.seconds,chunk,index,units:units.slice(0,80),guns,casualties:frame.casualties??null,unitCount:units.length,positionsRecorded,allUnitsShown:positionsRecorded&&units.length<=80,open})
  }catch(error){gaps.push({seconds:target,reason:(error as Error).message})}
 }
 const events:any[]=[],from=Math.max(0,seconds-5),to=seconds+5;let eventBytes=0,matchedEvents=0
 for(const [chunk,block] of pages){const key=Array.isArray(block.orders)?'orders':'events';for(const [index,event] of (block[key]??[]).entries()){
  if(!Number.isFinite(event.seconds)||event.seconds<from||event.seconds>to||sector!==undefined&&!battalion&&event.sector!==sector-1&&event.targetSector!==sector-1)continue
  matchedEvents++;const size=new TextEncoder().encode(JSON.stringify(event)).length,open={kind:'replay',chunk,path:`${key}.${index}`}
  if(events.length<20&&eventBytes+Math.min(size,10000)<=10000){events.push(size>10000?{seconds:event.seconds,open,note:'Откройте полный исходный эпизод.'}:{event,open});eventBytes+=Math.min(size,10000)}
 }}
 return {available:true,ref,seconds,sector:sector??null,selectionBasis:selection.seconds!==undefined?'requested-time':selected?'report-episode':'opening',selectedEpisode:selected?{seconds:selected.seconds,title:selected.title??selected.label??selected.note??selected.action??selected.type}:null,
  unitFields:['id','sector','side','kind','x','y','troops','postureOrFlags','targetX','targetY'],gunFields:['id','sector','side','x','y','hp','moving','suppressed','neutralizedBy'],samples,events,recovered:tape.recovered,
  coverage:{recordingComplete:tape.complete&&!gaps.length,sampleTimes:samples.map(s=>s.seconds),gaps,allPositionsShown:samples.length>0&&samples.every(s=>s.allUnitsShown),eventsShown:events.length,matchingEventsInReadBlocks:matchedEvents,wholeBattle:false},
  note:'Точные отдельные кадры вокруг выбранного времени; это не просмотр всего боя. Одинаковые координаты в кадрах не доказывают непрерывное бездействие: группа могла вести огонь или двигаться между кадрами. Причины решения и видимость проверяются отдельно. Откройте исходное поле open и его страницы для остальных позиций и путей.'}
}

/** Normal chat can search and inspect any page. The read capability has no
 * write operations and never accepts a user id or a bucket key from the model. */
export function academyArchiveReader(db:any,env:any,uid:string,state?:any){
 const cache=new Map<string,Promise<any>>(),tapes=new Map<string,Promise<Tape|undefined>>()
 const get=(ref:AcademyBattleRef)=>{const k=ref.source+':'+ref.id;if(!cache.has(k))cache.set(k,material(db,uid,ref,state));return cache.get(k)!}
 // One chat often asks for orders then positions from the same block. Pin a
 // committed generation for that request and reuse only a small bounded window.
 // Failed reads are evicted so a retry can recover an interrupted block.
 const getTape=(ref:AcademyBattleRef,data:any)=>{
  const key=ref.source+':'+ref.id
  if(!tapes.has(key)){
   const pending=openTape(db,env,uid,ref,data).then(tape=>{
    if(!tape){tapes.delete(key);return tape}
    const blocks=new Map<number,Promise<any>>(),read=tape.read
    return {...tape,read:(index:number)=>{
     if(!blocks.has(index)){
      if(blocks.size>=6)blocks.delete(blocks.keys().next().value!)
      const pending=read(index).catch(error=>{blocks.delete(index);throw error});blocks.set(index,pending)
     }
     return blocks.get(index)!
    }}
   }).catch(error=>{tapes.delete(key);throw error})
   if(tapes.size>=4)tapes.delete(tapes.keys().next().value!)
   tapes.set(key,pending)
  }
  return tapes.get(key)!
 }
 return {
  async describe(selection:any){
   const ref=validateAcademyBattle(selection),{report,title}=await get(ref)
   const story=ref.source==='championship'?await db.prepare("SELECT payload FROM academy_history WHERE uid=? AND kind='championship-story' AND id=?").bind(uid,ref.id).first():null
   const review=story?JSON.parse(story.payload):undefined
   return {ref,title,...(report.battle&&validReportId(report.battle.id)&&['online','training'].includes(report.battle.mode)?{battle:{id:report.battle.id,mode:report.battle.mode}}:{}),...(review?{review:{headline:review.headline,at:review.at,coverage:review.coverage}}:{}),finishedAt:report.finishedAt,winner:report.winner??report.outcome,endReason:report.endReason,seconds:report.seconds??report.durationSeconds,fixture:report.fixture,fields:Object.keys(report)}
  },
  async inspect(selection:any):Promise<any>{
   if(selection?.kind==='catalog')return listAcademyBattles(db,uid,selection,state)
   const ref=validateAcademyBattle(selection),data=await get(ref),offset=selection.offset??0
   if(selection.kind==='moments'){
    if(ref.source!=='championship')reject(400,'Укажите сохранённый матч чемпионата.')
    let cursor=[0,-1]
    if(selection.after!==undefined){
     try{cursor=JSON.parse(String(selection.after))}catch{reject(400,'Неверная страница эпизодов.')}
     if(!Array.isArray(cursor)||cursor.length!==2||cursor.some(v=>!Number.isSafeInteger(v))||cursor[0]<0||cursor[1]<-1)reject(400,'Неверная страница эпизодов.')
    }
    const rows=(await db.prepare("SELECT h.seq AS seq,CAST(j.key AS INTEGER) AS ix,j.value AS moment FROM academy_history h JOIN json_each(h.payload,'$.moments') j WHERE h.uid=? AND h.kind='championship-episodes' AND h.id>=? AND h.id<? AND json_extract(h.payload,'$.battleId')=? AND (h.seq,CAST(j.key AS INTEGER))>(?,?) ORDER BY h.seq,ix LIMIT 13").bind(uid,ref.id+':',ref.id+';',ref.id,...cursor).all()).results??[]
    const page=rows.slice(0,12),last=page.at(-1)
    return {ref,moments:page.map((r:any)=>JSON.parse(r.moment)),next:rows.length>12?JSON.stringify([last.seq,last.ix]):null,note:page.length?'Отмеченные эпизоды подтверждаются кадрами и приказами по их времени.':'На этой странице сохранённых отметок нет. Сам повтор доступен отдельно, если был записан.'}
   }
   if(!Number.isSafeInteger(offset)||offset<0)reject(400,'Неверная страница.')
   if(selection.kind==='report')return {...ref,...sliceValue(data.report,String(selection.path??''),offset)}
   if(!['replay','replay-info','orders','situation'].includes(selection.kind))reject(400,'Укажите отчёт или повтор.')
   const tape=await getTape(ref,data)
   if(!tape?.count)return {available:false,status:'missing',code:'REPLAY_NOT_FOUND',retryable:false,ref,reason:'Запись движений не найдена в доступных серверных архивах этого боя.'}
   if(selection.revision!==undefined&&selection.revision!==tape.revision)reject(409,'Повтор обновился. Откройте его заново.','REPLAY_GENERATION_CHANGED')
   if(selection.kind==='situation')return situationPage(tape,ref,selection,data.report)
   if(selection.kind==='orders')return orderPage(tape,ref,selection,data.report.battleMode==='battalion'||data.report.count===1)
   if(selection.kind==='replay-info')return {available:true,ref,chunks:tape.count,revision:tape.revision,wholeBattle:false,basis:'manifest',recovered:tape.recovered,complete:tape.complete,...sliceValue(tape.metadata??{},String(selection.path??''),offset)}
   let chunk=selection.chunk??0
   const seconds=selection.seconds
   if(seconds!==undefined&&selection.chunk===undefined){
    if(!Number.isFinite(seconds)||seconds<0)reject(400,'Неверное время.')
    let lo=0,hi=tape.count-1
    while(lo<hi){const mid=Math.floor((lo+hi)/2);if(times(await tape.read(mid)).last<seconds)lo=mid+1;else hi=mid}
    chunk=lo
   }
   if(!Number.isSafeInteger(chunk)||chunk<0||chunk>=tape.count)reject(400,'Неверный блок.')
   const block=await tape.read(chunk),base={ref,chunk,chunks:tape.count,wholeBattle:false,revision:tape.revision,recovered:tape.recovered,complete:tape.complete,nextChunk:chunk+1<tape.count?chunk+1:null,range:times(block),...((block.frames??[]).some((frame:any)=>frame.pathCells)?{pathEncoding:cellPathEncoding}:{})}
   if(selection.sector!==undefined){
    const sector=Number(selection.sector)-1,battalion=data.report.battleMode==='battalion'||data.report.count===1
    if(!Number.isInteger(sector)||sector<0||sector>8||battalion&&sector!==0)reject(400,battalion?'В этом бою доступен только район 1.':'Выберите район обороны от 1 до 9.')
    // A battalion tape stores a flat force-object array; championship tapes use
    // units. Only brigade tapes have nested per-district arrays or packedForces.
    // Treating the battalion's first force as a district hid every real frame.
    const district=(f:any)=>{
     if(battalion)return f
     const packed=f.packedForces?.[sector],groups=typeof packed==='string'?unpackForces(packed):f.forces?.[sector]
     if(!Array.isArray(groups))return {seconds:f.seconds,available:false}
     const paths=districtPaths(f,sector)
     return {seconds:f.seconds,forces:groups.map((p:any[],i:number)=>({id:f.forceIds?.[sector]?.[i]??null,side:p[0]?'red':'blue',kind:p[1],x:p[2]/100,y:p[3]/100,troops:p[4]/100})),guns:f.guns?.[sector],...(paths!==undefined?{paths}:{})}
    }
    const frames=(block.frames??[]).map(district),key=Array.isArray(block.orders)?'orders':'events'
    const events=(block[key]??[]).filter((e:any)=>battalion||e.sector===sector||e.targetSector===sector)
    const districtBlock={frames,events,...(key==='orders'?{orders:events}:{})}
    if(selection.path!==undefined)return {...base,sector:sector+1,...sliceValue(districtBlock,String(selection.path),offset)}
    const first=(items:any[])=>seconds===undefined?offset:Math.max(0,(items.findIndex(f=>f.seconds>=seconds)<0?items.length:items.findIndex(f=>f.seconds>=seconds))-1)
    return {...base,sector:sector+1,frames:sliceValue(districtBlock,'frames',first(frames)),events:sliceValue(districtBlock,'events',first(events)),orders:sliceValue(districtBlock,key,first(events))}
   }
   if(selection.path!==undefined)return {...base,...sliceValue(block,String(selection.path),offset)}
   const key=Array.isArray(block.orders)?'orders':'events'
   const first=(items:any[])=>seconds===undefined?offset:Math.max(0,(items.findIndex(item=>item.seconds>=seconds)<0?items.length:items.findIndex(item=>item.seconds>=seconds))-1)
   // A frame and an event page rarely end at the same offset. Keep both
   // cursors, including a stream that is already exhausted in this block.
   const frameOffset=selection.frameOffset??first(block.frames??[]),eventOffset=selection.eventOffset??first(block[key]??[])
   if(![frameOffset,eventOffset].every(n=>Number.isSafeInteger(n)&&n>=0))reject(400,'Неверная страница.')
   const frames=sliceValue(block,'frames',frameOffset),orders=Array.isArray(block[key])?sliceValue(block,key,eventOffset):{value:[],total:0,next:null}
   const cursor={kind:'replay',...ref,revision:tape.revision}
   const nextPage=frames.next!==null||orders.next!==null?{...cursor,chunk,frameOffset:frames.next??frames.total,eventOffset:orders.next??orders.total}:base.nextChunk===null?null:{...cursor,chunk:base.nextChunk}
   return {...base,requestedSeconds:seconds,frames,orders,nextPage}

  }
 }
}

interface Clip {battleId:string;title:string;seconds:number}
const replayInquiry=/(replay|order|movement|перегляд|наказ|рух|повтор|приказ|движени|ман[её]вр|эпизод|секунд|минут|артиллери|оруди)/iu
function mentionedSecond(text:string){
 const timestamp=text.match(/(?:^|[^0-9])(\d{1,4}):([0-5]\d)(?![\d:])/u)
 if(timestamp)return Number(timestamp[1])*60+Number(timestamp[2])
 const seconds=text.match(/(\d{1,5})(?:-?[а-яё]*)?\s*секунд/iu)
 if(seconds)return Number(seconds[1])
 return undefined
}
function briefReplay(page:any){
 if(page.available===false)return page
 const frames=(page.frames?.value??[]).slice(0,2).map((f:any)=>({seconds:f.seconds,strength:f.strength,casualties:f.casualties,guns:f.guns??f.artillery,positions:(f.units??f.forces??[]).slice(0,8),totalPositions:(f.units??f.forces??[]).length,openPath:f.openPath}))
 const orders=(page.orders?.value??[]).slice(0,5)
 return {wholeBattle:false,chunks:page.chunks,complete:page.complete,chunk:page.chunk,range:page.range,recovered:page.recovered,frames,orders,totalFramesInChunk:page.frames.total,totalOrdersInChunk:page.orders.total}
}

/** Ordinary phrases and replies resolve before the model call so a player can
 * discuss a named fixture or the digest directly from the normal messenger. */
export async function conversationArchive(db:any,uid:string,state:any,reader:ReturnType<typeof academyArchiveReader>,text:string,explicit?:AcademyBattleRef,quote?:any){
 let chosen=explicit,focus=mentionedSecond(text)
 const number=text.match(/(?:матч[а-яё]*|бо[йяею])\s*(?:номер\s*|№\s*|#\s*)?(\d{1,4})(?![\d:])/iu)
 const ordinalPhrase=text.match(/(перв|втор|трет)[а-яё]*\s+(эпизод|истори|бо[йяюе])/iu)
 const ordinalWord=ordinalPhrase?.[1]?.toLowerCase()
 const ordinal=ordinalWord===undefined?undefined:['перв','втор','трет'].indexOf(ordinalWord)
 let digest=quote?.card?.digestClips ? quote.card : undefined
 if(!chosen&&!digest&&(/дайджест|(?:из|в|по)\s+(?:последн[а-яё]*\s+)?сводк/iu.test(text)||!quote&&/^(?:эпизод|истори)$/iu.test(ordinalPhrase?.[2]??''))){
  const saved=state.chats?.academy?.filter((m:any)=>Array.isArray(m.card?.digestClips)).at(-1)
  const historical=await db.prepare("SELECT payload FROM academy_history WHERE uid=? AND kind='chat:academy' AND json_type(payload,'$.card.digestClips')='array' ORDER BY created_at DESC,seq DESC LIMIT 1").bind(uid).first()
  const old=historical?JSON.parse(historical.payload):undefined
  digest=(old&&(!saved||old.at>saved.at)?old:saved)?.card
 }
 const stories:Clip[]=digest?.digestStories??digest?.digestClips??[]
 const hasClip=(story:Clip)=>digest.digestClips.some((clip:Clip)=>clip.battleId===story.battleId&&clip.seconds===story.seconds)
 let reportOnly=false
 if(!chosen&&stories.length){
  const matching=number?stories.filter(c=>Number(c.battleId.slice(c.battleId.lastIndexOf(':')+1))+1===Number(number[1])):ordinal!==undefined?stories.slice(ordinal,ordinal+1):stories
  if(matching.length===1){chosen={source:'championship',id:matching[0].battleId};focus??=matching[0].seconds;reportOnly=!hasClip(matching[0])}
  else if(matching.length>1){
   const episodes=[]
   for(const c of matching.slice(0,3)){
    const ref={source:'championship',id:c.battleId} as const
    const evidence=!hasClip(c)?{report:await reader.describe(ref)}:replayInquiry.test(text)?{excerpt:briefReplay(await reader.inspect({...ref,kind:'replay',seconds:c.seconds}))}:{}
    episodes.push({ref,title:c.title,seconds:c.seconds,...evidence})
   }
   return {episodes}
  }
 }
 if(!chosen&&(number||/матч|бо[йяею]/iu.test(text)&&/чемпионат/iu.test(text)&&/последн|крайн|предыдущ/iu.test(text))){
  const page=await listAcademyBattles(db,uid,{source:'championship',limit:number?4:1,...(number?{matchNumber:Number(number[1])}:{})},state)
  if(page.items.length===1)chosen=page.items[0]
  else if(page.items.length)return {choices:page.items,note:'Одинаковый номер в разных сезонах. Уточните участников или дату.'}
  else return {choices:[],note:'В архиве владельца завершённый матч с этими признаками не найден.'}
 }
 if(!chosen)return
 const description=await reader.describe(chosen)
 if(reportOnly)return {...description,secondsRequested:focus,note:'В дайджесте этот эпизод приведён по протоколу. Ссылка на кадры отсутствует.'}
 if(focus===undefined&&replayInquiry.test(text)&&Number.isFinite(description.review?.at))focus=description.review!.at
 // A missing requested block must not abort the conversation or hide the report.
 const selection={...description.ref,kind:'replay',seconds:focus??0}
 try{
  return {...description,secondsRequested:focus,excerpt:briefReplay(await reader.inspect(selection))}
 }catch(error){
  return {...description,secondsRequested:focus,excerpt:{available:false,status:'unavailable',code:(error as any)?.code??'REPLAY_READ_FAILED',selection}}
 }
}
