import {admissionHeaders} from './admission'
import {networkResponse,networkRequestStarted,networkUpload,networkFailure} from './networkDiagnostics'
import { auth } from '../firebase/config'
import { getMapDefinition,isMapId } from '../core/maps/catalog'
import { isWorkshopMapId,type MapId } from '../core/maps/types'
import type { BattleScenario } from '../core/scenario'
import { isSupportedMatchConfig } from '../core/match'
import type { Room,WaitingRoom,RoomResult,RoomBattleSummary } from '../types'
import type { MatchEndReason,MatchWinner,Side } from '../core/types'
import { readApiJson,fetchApiResponse } from './apiRequest'

const path='/api/workshop-rooms/'
export async function workshopRoomResponse(route:string,body?:unknown) {
  const user=auth.currentUser
  if(!user)throw Error('Войдите в игру.')
  const token=await user.getIdToken()
  const payload=body===undefined?undefined:JSON.stringify(body)
  if(payload!==undefined)networkUpload(new TextEncoder().encode(payload).length)
  try{const response=await fetchApiResponse(path+route,{method:payload===undefined?'GET':'POST',headers:{...admissionHeaders(),authorization:'Bearer '+token,...(payload===undefined?{}:{'content-type':'application/json'})},
    cache:'no-store',...(payload===undefined?{}:{body:payload}),signal:AbortSignal.timeout(35000)})
    if(!response.ok)networkFailure()
    return response
  }catch(error){networkFailure();throw error}
}
export async function workshopRoomCall<T>(route:string,body?:unknown):Promise<T>{
  const started=performance.now(),finish=networkRequestStarted()
  try{const response=await workshopRoomResponse(route,body)
    let result:T
    try{result=await readApiJson<T>(response)}catch(error){
      // Transport failures and non-2xx responses are already counted above.
      if(response.ok)networkFailure()
      throw error
    }
    networkResponse(new TextEncoder().encode(JSON.stringify(result)).length,performance.now()-started,response.headers.get('server-timing'))
    return result
  }finally{finish()}
}
/** All metadata readers in a scene share a brief cache and in-flight read. */
const rooms=new Map<string,{until:number,request:Promise<Room|null>}>()
export function hostedRuntime(code:string):Promise<Room|null>{
  const key=auth.currentUser?.uid+':'+code,existing=rooms.get(key)
  if(existing&&Date.now()<existing.until)return existing.request
  if(rooms.size>=20)rooms.clear()
  const request=workshopRoomCall<Room>(code).then(room=>{
    const current=rooms.get(key)
    if(current?.request===request)current.until=Date.now()+800
    return room
  },err=>{
    if(rooms.get(key)?.request===request)rooms.delete(key)
    if(err.status===404)return null
    throw err
  })
  // Share the entire in-flight request, including on a slow connection. The
  // short freshness window starts only after the response has arrived.
  rooms.set(key,{until:Infinity,request})
  return request
}
export function watchHosted<T>(read:()=>Promise<T>,receive:(value:T)=>void,delay:number,onError?:(err:Error)=>void){
  let closed=false,timer:ReturnType<typeof setTimeout>|undefined
  const poll=async()=>{
    try{const data=await read();if(!closed)receive(data)}catch(error){if(!closed)onError?.(error as Error)}
    if(!closed)timer=setTimeout(()=>void poll(),delay)
  }
  void poll()
  return ()=>{closed=true;clearTimeout(timer)}
}
export async function getWorkshopRoomOffer(code:string){
  return workshopRoomCall<{name:string,mapId:MapId,scenario?:BattleScenario}>(code+'/offer')
}
const pending=new Map<string,string>()
async function installRoom(code:string,r:Room,uid:string) {
  const id=r.config.mapId
  if(isWorkshopMapId(id)&&(!isMapId(id)||!getMapDefinition(id).backgroundUrl)){
    const [meta,res]=await Promise.all([workshopRoomCall<{name:string,recipe:unknown}>(code+'/recipe'),workshopRoomResponse(code+'/art')])
    const [{isEditorMap},{installWorkshopRoomMap}]=await Promise.all([import('../core/maps/mapWorkshop'),import('./workshopPlay')])
    if(!isEditorMap(meta.recipe)||!res.ok)throw Error('Не удалось получить карту комнаты.')
    await installWorkshopRoomMap(uid,id,meta.name,meta.recipe,await res.blob())
  }
  if(!isSupportedMatchConfig(r.config))throw Error('Версия игры несовместима с картой комнаты.')
}
export async function createHostedRoom(nickname:string,mapId:MapId,scenario?:BattleScenario){
  const uid=auth.currentUser?.uid
  if(!uid)throw Error('Войдите в игру.')
  const map=getMapDefinition(mapId)
  const source=isWorkshopMapId(mapId)?await (await import('./workshopPlay')).workshopRoomSource(uid,mapId):{name:map.name}
  const key=JSON.stringify([uid,nickname,mapId,scenario]),requestId=pending.get(key)??crypto.randomUUID()
  pending.set(key,requestId)
  const {code,room}=await workshopRoomCall<{code:string,room:Room}>('create',{requestId,nickname,mapId,mapRevision:map.revision,scenario,...source})
  await installRoom(code,room,uid)
  pending.delete(key)
  return {code,side:room.creatorSide,config:room.config,ownerUid:uid}
}
export async function joinHostedRoom(code:string,nickname:string){
  const uid=auth.currentUser?.uid
  if(!uid)throw Error('Войдите в игру.')
  const room=await workshopRoomCall<Room>(code+'/join',{nickname})
  await installRoom(code,room,uid)
  return {mechanic:'mechanic1' as const,side:(room.creatorSide==='blue'?'red':'blue') as Side,config:room.config,ownerUid:uid}
}
export const hostedList=()=>workshopRoomCall<WaitingRoom[]>('list')
export const finishHostedRoom=(code:string,winner:MatchWinner,reason:MatchEndReason,tick:number,summary?:RoomBattleSummary)=>
  workshopRoomCall<RoomResult>(code+'/finish',{winner,reason,tick,summary})
