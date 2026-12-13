import {enforceAdmission} from './admission.mjs'
import {measureNetworkRequest} from './network-timing.mjs'
import {verifyPlayer} from './access'
import {isWorkshopRoomRecipe} from '../src/core/maps/workshopRecipeSchema'
import {isWorkshopMapId} from '../src/core/maps/types'
import {FREE_MAPS} from '../src/core/accessPolicy'
import {FIXED_TICK_MS,PROTOCOL_REVISION,RULES_REVISION} from '../src/core/types'
import {isBattleScenario,sameBattleScenario} from '../src/core/scenario'
import {parseGameMove} from '../src/firebase/moveValidation'
import {isWorkshopRoomCode} from '../src/game/workshopRoomCode'

const json=(value:any,status=200)=>Response.json(value,{status,headers:{'cache-control':'private, no-store'}})
function fail(status:number,message:string):never {throw Object.assign(Error(message),{status})}
function nickname(n:unknown){if(typeof n!=='string'||!n.trim()||n.length>80)fail(400,'Введите имя до 80 символов.');return n.trim()}
async function sha(s:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,'0')).join('')}
const uidCache=new Map<string,{uid:string,until:number}>()
async function actor(token:string,now:number){
  const hit=uidCache.get(token)
  if(hit && hit.until>now)return hit.uid
  const {uid}=await verifyPlayer(token,now)
  if(uidCache.size>=512)uidCache.clear()
  const expires=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).exp*1000
  uidCache.set(token,{uid,until:Math.min(now+30000,expires)})
  return uid
}
const alphabet='ABCDEFGHJKMNPQRSTUVWXYZ23456789'
function code(){return 'S'+Array.from(crypto.getRandomValues(new Uint8Array(5)),n=>alphabet[n%alphabet.length]).join('')}
const meta='code,owner,guest,created,status,host_name,guest_name,host_seen,guest_seen,map_name,config,result'
function room(row:any,now:number){
  const config=JSON.parse(row.config),host=config.hostSide,other=host==='blue'?'red':'blue'
  const player=(uid:string,nickname:string,lastSeen:number)=>({uid,nickname,lastSeen,connected:now-lastSeen<45000})
  return {status:row.status,createdAt:row.created,createdBy:row.owner,nickname:row.host_name,creatorSide:host,mechanic:'mechanic1',config,
    players:{[host]:player(row.owner,row.host_name,row.host_seen),...(row.guest?{[other]:player(row.guest,row.guest_name,row.guest_seen)}:{})},result:JSON.parse(row.result||'null')}
}
async function readBody(request:Request,max:number){
  const reader=request.body?.getReader()
  if(!reader)return {}
  const chunks:Uint8Array[]=[];let size=0
  try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();fail(413,'Данные слишком велики.')}chunks.push(value)}}finally{reader.releaseLock()}
  try{return JSON.parse(await new Blob(chunks as BlobPart[]).text())}catch{fail(400,'Некорректные данные.')}
}
export async function handleWorkshopRoom(request:Request,env:any,deps:{identify?:(token:string,now:number)=>Promise<string>,now?:()=>number}={}){
 return measureNetworkRequest(env,(measuredEnv:any)=>handleWorkshopRoomInner(request,measuredEnv,deps))
}
async function handleWorkshopRoomInner(request:Request,env:any,deps:{identify?:(token:string,now:number)=>Promise<string>,now?:()=>number}={}){
 try{
  const url=new URL(request.url),parts=url.pathname.split('/').slice(3),[id,action='room']=parts,now=(deps.now??Date.now)()
  if(parts.length>2||request.headers.has('origin')&&request.headers.get('origin')!==url.origin)return json({error:'Недопустимый запрос.'},403)
  const token=request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
  if(!token||token.length>12000)fail(401,'Необходим вход в игру.')
  const uid=await (deps.identify??actor)(token,now)
  const db=env.DB
  // Early room snapshots kept only the immutable map ID on the participant's
  // device. Resolve the original through that player's own room memberships.
  if(isWorkshopMapId(id)&&action==='art'&&request.method==='GET'){
    const key='workshop-room-art/v1/'+id
    const membership=await db.prepare('SELECT 1 AS member FROM workshop_rooms WHERE art_path=? AND (owner=? OR guest=?) LIMIT 1').bind(key,uid,uid).first()
    if(!membership)fail(404,'Снимок карты недоступен.')
    const file=await env.REPLAYS.get(key)
    if(!file)fail(404,'Снимок карты недоступен.')
    return new Response(file.body,{headers:{'content-type':'image/webp','cache-control':'private, no-store','x-content-type-options':'nosniff'}})
  }
  if(id==='list'&&request.method==='GET'){
    const {results}=await db.prepare('SELECT '+meta+" FROM workshop_rooms WHERE status='waiting' AND host_seen>? AND created>? ORDER BY created DESC LIMIT 20").bind(now-45000,now-3600000).all()
    return json(results.map((r:any)=>({code:r.code,createdAt:r.created,nickname:r.host_name,mechanic:'mechanic1',config:JSON.parse(r.config),workshopName:r.map_name})))
  }
  if(id==='create'&&request.method==='POST'){
    const input=await readBody(request,500000),name=nickname(input.nickname)
    if(!/^[a-zA-Z0-9-]{12,64}$/.test(input.requestId)||typeof input.mapId!=='string')fail(400,'Некорректная карта.')
    const existing=await db.prepare('SELECT '+meta+' FROM workshop_rooms WHERE owner=? AND request_id=?').bind(uid,input.requestId).first()
    if(existing)return json({code:existing.code,room:room(existing,now)})
    await enforceAdmission(request,env,uid,now)
    const scenario=input.scenario
    if(scenario!=null&&(!isBattleScenario(scenario)||scenario.mapId!==input.mapId))fail(400,'Сценарий не соответствует карте.')
    const busy=await db.prepare("SELECT code FROM workshop_rooms WHERE owner=? AND status='waiting' AND host_seen>? LIMIT 1").bind(uid,now-45000).first()
    if(busy)fail(409,'У вас уже есть открытая комната '+busy.code+'.')
    let mapId=input.mapId,recipe=null,artPath=null
    const mapName=nickname(input.name)
    if(isWorkshopMapId(mapId)){
      if(!isWorkshopRoomRecipe(input.recipe)||!/^[0-9a-f]{64}$/.test(input.artKey))fail(400,'Некорректная публикация.')
      recipe=JSON.stringify(input.recipe)
      const obj=await env.REPLAYS.get('workshop-art/v1/'+encodeURIComponent(uid)+'/'+input.artKey)
      if(!obj||obj.customMetadata?.state||obj.httpMetadata?.contentType!=='image/webp')fail(404,'Изображение этой публикации не найдено.')
      mapId='workshop-map-'+await sha(JSON.stringify([uid,input.mapId,mapName,recipe,obj.etag]))
      artPath='workshop-room-art/v1/'+mapId
      if(!await env.REPLAYS.head(artPath))await env.REPLAYS.put(artPath,obj.body,{httpMetadata:{contentType:'image/webp'}})
    }else if(!(FREE_MAPS as readonly string[]).includes(mapId)||!scenario)fail(400,'Выберите игровую карту со сценарием.')
    // Revision is validated on both participants against their installed release.
    if(input.mapRevision!==(isWorkshopMapId(mapId)?3:['flat-v1','valley-v1'].includes(mapId)?2:4))fail(400,'Некорректная версия карты.')
    const seed=crypto.getRandomValues(new Uint32Array(1))[0]
    const config={protocolRevision:PROTOCOL_REVISION,rulesRevision:RULES_REVISION,tickMs:FIXED_TICK_MS,terrainRules:2,logisticsRules:1,battleLimits:1,seed,hostSide:seed%2?'blue':'red',mapId,mapRevision:input.mapRevision,...(scenario?{scenario:{...scenario,mapId}}:{})}
    for(let i=0;i<6;i++){
      const c=code()
      const inserted=await db.prepare("INSERT OR IGNORE INTO workshop_rooms(code,owner,request_id,created,status,host_name,host_seen,map_name,config,recipe,art_path) VALUES(?,?,?,?,'waiting',?,?,?,?,?,?)").bind(c,uid,input.requestId,now,name,now,mapName,JSON.stringify(config),recipe,artPath).run()
      if(inserted.meta.changes===1)return json({code:c,room:room({code:c,owner:uid,created:now,status:'waiting',host_name:name,host_seen:now,config:JSON.stringify(config)},now)})
      const raced=await db.prepare('SELECT '+meta+' FROM workshop_rooms WHERE owner=? AND request_id=?').bind(uid,input.requestId).first()
      if(raced)return json({code:raced.code,room:room(raced,now)})
    }
    fail(503,'Не удалось выделить код комнаты.')
  }
  if(!isWorkshopRoomCode(id))fail(404,'Неизвестная комната.')
  const checkpointRead=request.method==='GET'&&action==='checkpoint'
  const cursor=url.searchParams.get('afterTick'),afterTick=cursor===null?-1:Number(cursor)
  if(checkpointRead&&cursor!==null&&(!Number.isSafeInteger(afterTick)||afterTick<0||afterTick>10000000))fail(400,'Некорректная позиция.')
  // A polling guest needs only newer state. Check the tick in the same query
  // as membership; unchanged polls never read or decode the snapshot blob.
  const row=checkpointRead
    ?await db.prepare('SELECT '+meta+',CASE WHEN checkpoint_tick>? THEN checkpoint ELSE NULL END AS checkpoint FROM workshop_rooms WHERE code=?').bind(afterTick,id).first()
    :await db.prepare('SELECT '+meta+' FROM workshop_rooms WHERE code=?').bind(id).first()
  if(!row)fail(404,'Комната не найдена.')
  const r=room(row,now),host=uid===row.owner,guest=uid===row.guest
  if(action==='offer'&&request.method==='GET'&&(row.status==='waiting'||guest&&row.status==='playing'))return json({name:row.map_name,mapId:r.config.mapId,scenario:r.config.scenario})
  if(action==='join'&&request.method==='POST'){
    const data=await readBody(request,1000)
    if(guest&&row.status==='playing')return json(r)
    if(host||row.status!=='waiting'||now-row.host_seen>45000)fail(409,'Комната уже недоступна.')
    await enforceAdmission(request,env,uid,now)
    const next=await db.prepare("UPDATE workshop_rooms SET guest=?,guest_name=?,guest_seen=?,status='playing' WHERE code=? AND status='waiting' AND guest IS NULL RETURNING "+meta).bind(uid,nickname(data.nickname),now,id).first()
    if(!next)fail(409,'В комнату уже вошёл другой игрок.')
    return json(room(next,now))
  }
  if(!host&&!guest)fail(403,'Доступ только для участников.')
  const side=host?r.creatorSide:r.creatorSide==='red'?'blue':'red'
  if(request.method==='GET'){
    if(action==='room')return json(r)
    if(action==='recipe')return json({name:row.map_name,recipe:JSON.parse((await db.prepare('SELECT recipe FROM workshop_rooms WHERE code=?').bind(id).first()).recipe)})
    if(action==='art'||action==='replay'){
      const path=action==='art'?(await db.prepare('SELECT art_path FROM workshop_rooms WHERE code=?').bind(id).first()).art_path:'workshop-room-replay/v1/'+id
      const file=path&&await env.REPLAYS.get(path)
      if(!file)fail(404,'Файл не найден.')
      return new Response(file.body,{headers:{'content-type':action==='art'?'image/webp':'application/json','cache-control':'private, no-store','x-content-type-options':'nosniff'}})
    }
    if(action==='checkpoint')return new Response(row.checkpoint||'null',{headers:{'content-type':'application/json','cache-control':'private, no-store'}})
    if(action==='moves'){const after=Number(url.searchParams.get('after')||0)
      if(!Number.isSafeInteger(after)||after<0)fail(400,'Некорректная позиция.')
      const rows=await db.prepare('SELECT id,move FROM workshop_room_moves WHERE code=? AND id>? ORDER BY id LIMIT 100').bind(id,after).all()
      return json(rows.results.map((entry:any)=>({...JSON.parse(entry.move),id:String(entry.id).padStart(16,'0')})))
    }
  }
  if(request.method!=='POST')fail(405,'Недопустимый метод.')
  if(action==='cancel'&&host){const res=await db.prepare("DELETE FROM workshop_rooms WHERE code=? AND status='waiting'").bind(id).run();if(!res.meta.changes)fail(409,'Бой уже начался.');return json(true)}
  if(action==='presence'){await db.prepare('UPDATE workshop_rooms SET '+(host?'host_seen':'guest_seen')+'=? WHERE code=?').bind(now,id).run();return json(true)}
  if(action==='replay'&&host&&r.status==='finished'){
    const replay=await readBody(request,25_000_000)
    if(replay.mapId!==r.config.mapId||!Array.isArray(replay.frames)||!replay.frames.length)fail(400,'Некорректный повтор.')
    await env.REPLAYS.put('workshop-room-replay/v1/'+id,JSON.stringify(replay),{httpMetadata:{contentType:'application/json'}})
    return json(true)
  }
  if(action==='finish'&&(host||guest)){
    const v=await readBody(request,10000)
    if(row.result){
      if(host && v.summary?.authoritative && v.summary.mapId===r.config.mapId && (v.summary.replayAvailable||!r.result.summary?.authoritative)){
        const file=v.summary.replayAvailable&&await env.REPLAYS.head('workshop-room-replay/v1/'+id)
        const result={...r.result,summary:{...v.summary,replayAvailable:!!(file||r.result.summary?.replayAvailable)}}
        await db.prepare('UPDATE workshop_rooms SET result=? WHERE code=? AND result=?').bind(JSON.stringify(result),id,row.result).run()
        return json(JSON.parse((await db.prepare('SELECT result FROM workshop_rooms WHERE code=?').bind(id).first()).result))
      }
      return json(r.result)
    }
    if(v.reason==='time-limit'&&r.config.scenario?.objective!=='timed'||v.reason==='eliminated'&&r.config.scenario?.objective!=='eliminate')fail(400,'Эта цель не назначена.')
    if(row.status!=='playing'||!['blue','red','draw'].includes(v.winner)||!['captured','destroyed','simultaneous','exhausted','abandoned','eliminated','time-limit'].includes(v.reason)||!Number.isInteger(v.tick)||v.tick<0||v.tick>10000000)fail(400,'Некорректный итог боя.')
    if(!host&&(v.reason!=='abandoned'||v.winner===side||v.winner==='draw'))fail(403,'Итог подтверждает ведущий.')
    const summary=v.summary
    if(summary && (summary.mapId!==r.config.mapId||!host&&summary.authoritative))fail(400,'Некорректная сводка.')
    const result={winner:v.winner,reason:v.reason,tick:v.tick,finishedAt:now,...(summary?{summary:{...summary,replayAvailable:false}}:{})}
    await db.prepare("UPDATE workshop_rooms SET status='finished',result=? WHERE code=? AND result IS NULL").bind(JSON.stringify(result),id).run()
    return json(JSON.parse((await db.prepare('SELECT result FROM workshop_rooms WHERE code=?').bind(id).first()).result))
  }
  if(action==='replay-ready'&&host&&r.result){
    const summary=(await readBody(request,10000)).summary||r.result.summary
    if(!summary||summary.mapId!==r.config.mapId||!await env.REPLAYS.head('workshop-room-replay/v1/'+id))fail(409,'Повтор ещё не сохранён.')
    const result={...r.result,summary:{...summary,replayAvailable:true}}
    await db.prepare('UPDATE workshop_rooms SET result=? WHERE code=?').bind(JSON.stringify(result),id).run()
    return json(result)
  }
  if(row.status!=='playing')fail(409,'Бой не активен.')
  if(action==='checkpoint'&&host){
    const cp=await readBody(request,800000)
    if(!Number.isSafeInteger(cp.tick)||cp.tick<0||cp.tick>10000000||cp.state?.tick!==cp.tick||cp.state?.match?.mapId!==r.config.mapId||cp.state?.match?.seed!==r.config.seed||(cp.state.match.scenario!==undefined&&!isBattleScenario(cp.state.match.scenario)||!sameBattleScenario(cp.state.match.scenario,r.config.scenario)))fail(400,'Некорректное состояние.')
    await db.prepare("UPDATE workshop_rooms SET checkpoint=?,checkpoint_tick=? WHERE code=? AND status='playing' AND checkpoint_tick<?").bind(JSON.stringify(cp),cp.tick,id,cp.tick).run()
    return json(true)
  }
  if(action==='moves'&&guest){
    const v=parseGameMove(await readBody(request,5000))
    if(!v||v.side!==side)fail(400,'Некорректная команда.')
    await db.prepare("INSERT OR IGNORE INTO workshop_room_moves(code,seq,move) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM workshop_rooms WHERE code=? AND status='playing')").bind(id,v.sideSeq,JSON.stringify(v),id).run()
    const committed=await db.prepare('SELECT id,move FROM workshop_room_moves WHERE code=? AND seq=?').bind(id,v.sideSeq).first()
    if(!committed||committed.move!==JSON.stringify(v))fail(409,'Номер команды уже использован.')
    return json(String(committed.id).padStart(16,'0'))
  }
  fail(403,'Действие недоступно.')
 }catch(error:any){return json({error:error.status?error.message:'Не удалось обработать состояние комнаты.'},error.status||500)}
}
