import {isWorkshopRoomCode} from '../game/workshopRoomCode'
import {watchHosted,workshopRoomCall} from '../game/workshopRoomClient'
import { ref, push, set, get, onChildAdded, query, orderByKey, startAfter } from 'firebase/database'
import type { Unsubscribe } from 'firebase/database'
import { db } from './config'
import type { GameMove, Side } from '@core/types'
import { parseGameMove } from './moveValidation'

export { parseGameMove } from './moveValidation'

/** Allocate before persisting the outbox; retries must reuse this same key. */
export function newMoveId(code:string):string {
  if(isWorkshopRoomCode(code))return crypto.randomUUID()
  const key=push(ref(db,`rooms/${code}/moves`)).key
  if(!key)throw Error('Не удалось создать номер приказа.')
  return key
}

export async function sendMove(
  code: string,
  move: Omit<GameMove, 'id'>,
  stableId?:string,
  retry=false,
): Promise<string> {
  if(isWorkshopRoomCode(code))return workshopRoomCall<string>(code+'/moves',move)
  const key=stableId??newMoveId(code),moveRef=ref(db,`rooms/${code}/moves/${key}`)
  const existing=async()=>{
    const snapshot=await get(moveRef)
    if(!snapshot.exists())return false
    const saved=parseGameMove(snapshot.val()),expected=parseGameMove(move)
    if(JSON.stringify(saved)!==JSON.stringify(expected))throw Object.assign(Error('Номер приказа уже занят другой командой.'),{status:409})
    return true
  }
  if(retry&&await existing())return key
  try{await set(moveRef,move)}catch(error){
    // Firebase rules deliberately make commands immutable. A previous attempt
    // may already have committed even when its reply never reached this tab.
    if(await existing())return key
    throw error
  }
  return key
}

/**
 * Listen for moves made by the opponent after this call.
 * Skips moves that were already in the DB before we subscribed.
 */
export function onOpponentMove(
  code: string,
  mySide: Side,
  callback: (move: GameMove) => void
): Unsubscribe {
  const startTimestamp = Date.now()

  return onChildAdded(ref(db, `rooms/${code}/moves`), (snapshot) => {
    const move = parseGameMove(snapshot.val(), snapshot.key)
    // Only process opponent's moves that arrived after we started listening
    if (move && move.side !== mySide && move.timestamp > startTimestamp) {
      callback(move)
    }
  })
}

/** Replay-safe command stream ordered by Firebase push key. */
export function onMovesAfter(
  code: string,
  lastMoveKey: string | null,
  callback: (move: GameMove) => void,
): Unsubscribe {
  if(isWorkshopRoomCode(code)){
    let after=lastMoveKey??'0'
    return watchHosted(()=>workshopRoomCall<GameMove[]>(code+'/moves?after='+encodeURIComponent(after)),rows=>{
      for(const row of rows){const move=parseGameMove(row,row.id);if(!move?.id)continue;callback(move);after=move.id}
    },350)
  }
  const movesRef = ref(db, `rooms/${code}/moves`)
  const movesQuery = lastMoveKey
    ? query(movesRef, orderByKey(), startAfter(lastMoveKey))
    : query(movesRef, orderByKey())

  return onChildAdded(movesQuery, (snapshot) => {
    const move = parseGameMove(snapshot.val(), snapshot.key)
    if (move) callback(move)
  })
}
