import type {MapId,Side} from '../core/types'
import type {Room} from '../types'
import {isRecord,parseRoomRuntime,parseWaitingRoom} from './roomValidation'

type Snapshot={val():unknown}
export interface RoomJoinTransport {
 code:string
 uid:string
 nickname:string
 listen:(next:(value:unknown)=>void,error:(error:Error)=>void)=>()=>void
 transact:(update:(value:unknown)=>unknown,options:{applyLocally:false})=>Promise<{committed:boolean;snapshot:Snapshot}>
 checkMapAccess:(mapId:MapId)=>Promise<void>
 now?:()=>number
 timeoutMs?:number
}
const connectionError=()=>new Error('Не удалось связаться с сервером. Проверьте соединение и повторите попытку.')
const sideFor=(room:Room):Side=>room.creatorSide==='blue'?'red':'blue'
function checkedRoom(value:unknown,code:string,uid:string,now:number):{room:Room;side:Side}{
 if(value===null||value===undefined)throw new Error('Бой с таким кодом не найден')
 const room=parseRoomRuntime(value)
 if(!room)throw new Error('Данные боя повреждены или несовместимы')
 if(room.createdBy===uid)throw new Error('Нельзя войти в созданный вами бой')
 const side=sideFor(room)
 if(room.status==='finished')throw new Error('Бой уже начат или завершён')
 if(room.status==='playing'){
  if(room.players[side]?.uid!==uid)throw new Error('В этот бой уже вошёл другой игрок')
 }else if(!parseWaitingRoom(code,room,now))throw new Error('Бой больше недоступен')
 return {room,side}
}
const sameRoom=(a:Room,b:Room)=>a.createdAt===b.createdAt&&a.createdBy===b.createdBy&&a.creatorSide===b.creatorSide
 &&a.config.seed===b.config.seed&&a.config.mapId===b.config.mapId

/** A get() result does not pin Firebase's transaction cache. Retain a complete
 * value listener until the atomic claim settles; never seed a transaction from
 * an older read. Speculative local claims must not start the host's game. */
export async function claimWaitingRoom(input:RoomJoinTransport):Promise<{room:Room;side:Side}>{
 const now=input.now??Date.now
 let active=true,stop=()=>{},timer:ReturnType<typeof setTimeout>|undefined
 let resolveFirst!:(value:unknown)=>void,rejectLive!:(error:Error)=>void
 const first=new Promise<unknown>(resolve=>{resolveFirst=resolve})
 const failure=new Promise<never>((_,reject)=>{rejectLive=reject})
 timer=setTimeout(()=>{active=false;rejectLive(connectionError())},input.timeoutMs??24000)
 const operation=async()=>{
  stop=input.listen(value=>resolveFirst(value),error=>rejectLive(error))
  const initial=checkedRoom(await first,input.code,input.uid,now())
  await input.checkMapAccess(initial.room.config.mapId)
  if(!active)throw connectionError()
  // A retry after a lost response resumes its own seat without rewriting any
  // playing state, moves, sync data or replay chunks.
  if(initial.room.status==='playing')return initial
  const joined=await input.transact(value=>{
   if(!active||!isRecord(value))return
   const current=parseRoomRuntime(value)
   if(!current||!sameRoom(initial.room,current)||current.status!=='waiting'
     ||!parseWaitingRoom(input.code,current,now())||current.createdBy===input.uid
     ||current.players[initial.side])return
   return {...value,status:'playing',players:{...(value.players as Record<string,unknown>),[initial.side]:{
    uid:input.uid,connected:true,lastSeen:now(),nickname:input.nickname,
   }}}
  },{applyLocally:false})
  if(!active)throw connectionError()
  const result=checkedRoom(joined.snapshot.val(),input.code,input.uid,now())
  if(!sameRoom(initial.room,result.room)||result.room.status!=='playing'){
   throw new Error('Состояние боя изменилось во время чтения. Повторите попытку.')
  }
  // A concurrent retry by this same account may have committed the seat first.
  // The actual stored uid, never the committed flag alone, establishes entry.
  return result
 }
 try{return await Promise.race([operation(),failure])}
 finally{active=false;if(timer!==undefined)clearTimeout(timer);stop()}
}
