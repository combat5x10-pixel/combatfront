import {networkUpload,networkFailure,networkRequestStarted,networkResponse} from '../game/networkDiagnostics'
import {isWorkshopRoomCode} from '../game/workshopRoomCode'
import {watchHosted,workshopRoomCall} from '../game/workshopRoomClient'
import { firebaseArtilleryAvailableNow } from './artilleryCapability'
import { checkpointFirebasePayload } from './checkpointPayload'
import { get, onValue, ref, set } from 'firebase/database'
import type { Unsubscribe } from 'firebase/database'
import { db } from './config'
import { parseGameCheckpoint, type GameCheckpoint } from './syncValidation'

export { parseGameCheckpoint } from './syncValidation'
export type { GameCheckpoint } from './syncValidation'

export async function publishCheckpoint(code: string, checkpoint: GameCheckpoint): Promise<void> {
  if(isWorkshopRoomCode(code)){await workshopRoomCall(code+'/checkpoint',checkpoint);return}
  const payload = checkpointFirebasePayload(checkpoint, firebaseArtilleryAvailableNow())
  // Keep the full atomic checkpoint compatible with deployed Firebase rules.
  // Cross-checkpoint deltas require a server-enforced baseline/host epoch first.
  const started=performance.now(),finish=networkRequestStarted()
  networkUpload(new TextEncoder().encode(JSON.stringify(payload)).length)
  try {await set(ref(db, `rooms/${code}/sync`), payload);networkResponse(0,performance.now()-started)}
  catch(error){networkFailure();throw error}finally{finish()}
}

export async function getCheckpoint(code: string, afterTick?: number): Promise<GameCheckpoint | null> {
  if(isWorkshopRoomCode(code)){
    const raw=await workshopRoomCall<unknown>(code+'/checkpoint'+(afterTick===undefined?'':'?afterTick='+afterTick))
    if(raw===null)return null
    const checkpoint=parseGameCheckpoint(raw)
    if(!checkpoint)throw Error('Некорректное состояние боя в комнате.')
    return checkpoint
  }
  const snapshot = await get(ref(db, `rooms/${code}/sync`))
  if (!snapshot.exists()) return null
  const checkpoint = parseGameCheckpoint(snapshot.val())
  if (!checkpoint) throw new Error('Получено некорректное состояние боя')
  return checkpoint
}

export function onCheckpoint(
  code: string,
  callback: (checkpoint: GameCheckpoint | null) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  if(isWorkshopRoomCode(code)){
    let afterTick:number|undefined
    return watchHosted(()=>getCheckpoint(code,afterTick),checkpoint=>{
      if(checkpoint){callback(checkpoint);afterTick=checkpoint.tick}
      else if(afterTick===undefined)callback(null)
    },500,onError)
  }
  return onValue(ref(db, `rooms/${code}/sync`), (snapshot) => {
    if (!snapshot.exists()) { callback(null); return }
    const checkpoint = parseGameCheckpoint(snapshot.val())
    if (!checkpoint) { onError?.(new Error('Получено некорректное состояние боя')); return }
    callback(checkpoint)
  }, error => onError?.(error))
}
