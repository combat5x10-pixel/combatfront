import {claimWaitingRoom} from './roomJoin'
import { isWorkshopRoomCode } from '../game/workshopRoomCode'
import type { BattleScenario } from '../core/scenario'
import { isWorkshopMapId } from '../core/maps/types'
import {createHostedRoom,joinHostedRoom,hostedRuntime,watchHosted,workshopRoomCall,hostedList,finishHostedRoom} from '../game/workshopRoomClient'
import { firebaseArtilleryReady } from './artilleryCapability'
import { artilleryFirebasePayload } from '../game/artilleryStorage'
import { assertMapAccess } from '../core/access'
import {
  ref,
  set,
  get,
  remove,
  onValue,
  onDisconnect,
  query,
  orderByChild,
  equalTo,
  runTransaction,
  serverTimestamp,
  update,
} from 'firebase/database'
import type { Unsubscribe } from 'firebase/database'
import { db } from './config'
import { currentUserId } from './auth'
import type { Side, MechanicId, M2Mode, MapId, MatchConfig, MatchWinner, MatchEndReason } from '@core/types'
import { createFirebaseMatchConfig } from './terrainConfig'
import { withFieldRules } from '../core/match'
import type { FieldRulesChoice, FieldRulesMode } from '../core/types'
import { isFieldRulesMode } from '../core/types'
import { firebaseTerrainReady, firebaseTerrainV2Ready, firebaseFieldRulesReady } from './terrainCapability'
import { getMapDefinition, isMapId } from '@core/maps/catalog'
import type { Room, RoomStatus, WaitingRoom, PlayerPresence, RoomResult, RoomBattleSummary } from '../types'
import {
  isRecord,
  isRoomCode,
  parsePlayerPresence,
  parseRoomResult,
  parseRoomRuntime,
  parseRoomStatus,
  parseWaitingRoom,
} from './roomValidation'

export { isOnlineMatchConfig, parseRoomRuntime, parseWaitingRoom } from './roomValidation'

const MAX_WAITING_ROOMS = 20

/**
 * Presence hooks are useful but they are registered only after the room write
 * has committed. A transient hook failure must never be reported as if room
 * creation/joining itself had failed; the waiting/game scene re-arms the hook
 * again as soon as it observes a live Firebase connection.
 */
async function armPresenceDisconnect(code: string, side: Side): Promise<void> {
  try {
    await onDisconnect(ref(db, `rooms/${code}/players/${side}`)).update({
      connected: false,
      lastSeen: serverTimestamp(),
    })
  } catch (error) {
    console.warn('[rooms] Presence disconnect hook will be retried by the active scene', error)
  }
}

function waitingRoomsQuery() {
  return query(
    ref(db, 'rooms'),
    orderByChild('status'),
    equalTo('waiting'),
  )
}

function generateRoomCode(): string {
  // Exclude similar-looking characters (0/O, 1/I/L)
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  let code = ''
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)]
  }
  return code
}

export async function createRoom(
  nickname: string,
  mapId: MapId,
  scenario?: BattleScenario,
  fieldRules: FieldRulesChoice = 'classic',
): Promise<{ code: string; side: Side; config: MatchConfig; ownerUid: string }> {
  if ((isWorkshopMapId(mapId) || scenario) && fieldRules !== 'classic') throw new Error('Для своей карты и сценария доступны только классические правила.')
  if (isWorkshopMapId(mapId) || scenario) return createHostedRoom(nickname,mapId,scenario)
  if (!isMapId(mapId) || getMapDefinition(mapId).retired || getMapDefinition(mapId).availability !== 'all') {
    throw new Error('Эта карта доступна только в учебном режиме')
  }
  await assertMapAccess(mapId)
  const ownerUid = currentUserId()
  const waitingSnapshot = await get(waitingRoomsQuery())
  if (waitingSnapshot.exists()) {
    const value: unknown = waitingSnapshot.val()
    const waiting = isRecord(value)
      ? Object.entries(value)
        .map(([code, room]) => parseWaitingRoom(code, room))
        .filter((room): room is WaitingRoom => room !== null)
      : []
    if (waiting.length >= MAX_WAITING_ROOMS) {
      throw new Error('Слишком много открытых боёв. Войдите в уже созданный.')
    }
  }

  const side: Side = crypto.getRandomValues(new Uint8Array(1))[0] % 2 === 0 ? 'blue' : 'red'
  const [terrainV1,terrainV2] = await Promise.all([firebaseTerrainReady(),firebaseTerrainV2Ready()])
  // Field rule modes need the separately released room schema (fieldRulesV1).
  if (fieldRules !== 'classic' && !(terrainV1 && await firebaseFieldRulesReady())) {
    throw new Error('Этот режим правил пока доступен только в учебном бою и бою с ИИ.')
  }
  const config = withFieldRules(createFirebaseMatchConfig(mapId, side, terrainV1, undefined, terrainV2), fieldRules)
  let code = ''
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = generateRoomCode()
    const collision = await get(ref(db, `rooms/${candidate}`))
    if (!collision.exists()) {
      code = candidate
      break
    }
  }
  if (!code) throw new Error('Не удалось создать уникальный код боя')
  const roomRef = ref(db, `rooms/${code}`)

  const roomData: Omit<Room, 'players'> & { players: Record<string, PlayerPresence> } = {
    status: 'waiting',
    createdAt: Date.now(),
    createdBy: ownerUid,
    nickname,
    creatorSide: side,
    mechanic: 'mechanic1',
    config,
    result: null,
    players: {
      [side]: { uid: ownerUid, connected: true, lastSeen: Date.now(), nickname },
    },
  }
  await set(roomRef, roomData)

  await armPresenceDisconnect(code, side)

  return { code, side, config, ownerUid }
}

export async function deleteRoom(code: string): Promise<void> {
  if(isWorkshopRoomCode(code)){await workshopRoomCall(code+'/cancel',{});return}
  const roomRef = ref(db, `rooms/${code}`)
  const room = await getRoomRuntime(code)
  await remove(roomRef)
  const cleanup = [onDisconnect(roomRef).cancel()]
  if (room) cleanup.push(onDisconnect(ref(db, `rooms/${code}/players/${room.creatorSide}`)).cancel())
  // Hook cleanup happens only after the authoritative delete. If the delete is
  // rejected because a guest joined, the disconnect protection remains armed.
  await Promise.allSettled(cleanup)
}

export async function joinRoom(
  code: string,
  nickname: string,
): Promise<{ side: Side; mechanic: MechanicId; maxTroops?: M2Mode; config: MatchConfig; ownerUid: string }> {
  const normalizedCode = code.trim().toUpperCase()
  if(isWorkshopRoomCode(normalizedCode))return joinHostedRoom(normalizedCode,nickname)
  if (!isRoomCode(normalizedCode)) throw new Error('Неверный код боя')
  const joiningUid = currentUserId()
  const roomRef = ref(db, `rooms/${normalizedCode}`)
  const {room:activeRoom,side} = await claimWaitingRoom({
    code:normalizedCode,uid:joiningUid,nickname,
    listen:(next,error)=>onValue(roomRef,snapshot=>next(snapshot.val()),error),
    transact:(change,options)=>runTransaction(roomRef,change,options),
    checkMapAccess:assertMapAccess,
  })
  const mechanic: MechanicId = 'mechanic1'

  await armPresenceDisconnect(normalizedCode, side)

  return { side, mechanic, config: activeRoom.config, ownerUid: joiningUid }
}

export function onWaitingRooms(callback: (rooms: WaitingRoom[]) => void): Unsubscribe {
  let standard:WaitingRoom[]=[],hosted:WaitingRoom[]=[]
  const emit=()=>callback([...standard,...hosted].sort((a,b)=>b.createdAt-a.createdAt).slice(0,20))
  const stopHosted=watchHosted(hostedList,rooms=>{hosted=rooms;emit()},5000)
  const stopStandard=onValue(waitingRoomsQuery(),snapshot=>{
    const value:unknown=snapshot.val()
    standard=(isRecord(value)?Object.entries(value):[])
      .map(([key,item])=>parseWaitingRoom(key,item)).filter((room):room is WaitingRoom=>room!==null)
    emit()
  })
  return ()=>{stopHosted();stopStandard()}
}

/** The joining player sees the room's rule mode before entering. */
export async function getRoomFieldRules(code: string): Promise<FieldRulesMode | undefined> {
  if (isWorkshopRoomCode(code)) return undefined
  const snapshot = await get(ref(db, `rooms/${code}/config/fieldRules`))
  const value: unknown = snapshot.val()
  return isFieldRulesMode(value) ? value : undefined
}

export async function getRoomStatus(code: string): Promise<RoomStatus | null> {
  if(isWorkshopRoomCode(code))return (await hostedRuntime(code))?.status??null
  const snapshot = await get(ref(db, `rooms/${code}/status`))
  return snapshot.exists() ? parseRoomStatus(snapshot.val()) : null
}

export async function getRoomRuntime(code: string): Promise<Room | null> {
  if(isWorkshopRoomCode(code))return hostedRuntime(code)
  const roomPath = `rooms/${code}`
  // A full room snapshot also contains the command log, checkpoints and every
  // replay chunk. Fence the lightweight metadata with two status reads: join
  // and finish transitions change status, so a mixed snapshot is retried
  // without downloading the potentially large battle archive.
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = await get(ref(db, `${roomPath}/status`))
    if (!before.exists()) return null
    const [createdAt, createdBy, nickname, creatorSide, mechanic, maxTroops, config, players, result] = await Promise.all([
      get(ref(db, `${roomPath}/createdAt`)),
      get(ref(db, `${roomPath}/createdBy`)),
      get(ref(db, `${roomPath}/nickname`)),
      get(ref(db, `${roomPath}/creatorSide`)),
      get(ref(db, `${roomPath}/mechanic`)),
      get(ref(db, `${roomPath}/maxTroops`)),
      get(ref(db, `${roomPath}/config`)),
      get(ref(db, `${roomPath}/players`)),
      get(ref(db, `${roomPath}/result`)),
    ])
    const after = await get(ref(db, `${roomPath}/status`))
    if (!after.exists()) return null
    if (before.val() !== after.val()) continue
    return parseRoomRuntime({
      status: after.val(),
      createdAt: createdAt.val(),
      createdBy: createdBy.val(),
      nickname: nickname.val(),
      creatorSide: creatorSide.val(),
      mechanic: mechanic.val(),
      ...(maxTroops.exists() ? { maxTroops: maxTroops.val() } : {}),
      config: config.val(),
      players: players.val(),
      ...(result.exists() ? { result: result.val() } : {}),
    })
  }
  throw new Error('Состояние боя изменилось во время чтения. Повторите попытку.')
}

export function onRoomStatus(code: string, callback: (status: RoomStatus | null) => void): Unsubscribe {
  if(isWorkshopRoomCode(code))return watchHosted(()=>getRoomStatus(code),callback,1600)
  return onValue(ref(db, `rooms/${code}/status`), (snapshot) => {
    callback(snapshot.exists() ? parseRoomStatus(snapshot.val()) : null)
  })
}

export function onRoomResult(code: string, callback: (result: RoomResult | null) => void): Unsubscribe {
  if(isWorkshopRoomCode(code))return watchHosted(()=>getRoomResult(code),callback,3000)
  return onValue(ref(db, `rooms/${code}/result`), (snapshot) => {
    callback(snapshot.exists() ? parseRoomResult(snapshot.val()) : null)
  })
}

/** Completes the status write if a client closed after committing the result. */
export async function ensureRoomFinishedStatus(code: string): Promise<void> {
  if(isWorkshopRoomCode(code))return
  const statusRef = ref(db, `rooms/${code}/status`)
  const [status, result] = await Promise.all([
    get(statusRef),
    get(ref(db, `rooms/${code}/result`)),
  ])
  if (!status.exists() || parseRoomStatus(status.val()) !== 'playing' || !result.exists()) return
  await set(statusRef, 'finished' satisfies RoomStatus)
}

/** Read a finished result through the same runtime validation used by listeners. */
export async function getRoomResult(code: string, expectedMapId?: MapId): Promise<RoomResult | null> {
  if(isWorkshopRoomCode(code))return (await hostedRuntime(code))?.result??null
  const snapshot = await get(ref(db, `rooms/${code}/result`))
  return snapshot.exists() ? parseRoomResult(snapshot.val(), expectedMapId) : null
}

// Sets connected=true and re-registers onDisconnect on every game/waiting activation.
export async function setPlayerConnected(
  code: string,
  side: Side,
  nickname: string
): Promise<void> {
  if(isWorkshopRoomCode(code)){await workshopRoomCall(code+'/presence',{});return}
  const playerRef = ref(db, `rooms/${code}/players/${side}`)
  const room = await getRoomRuntime(code)
  const uid = currentUserId()
  const mayReconnect = !!room
    && room.players[side]?.uid === uid
    && (
      room.status === 'playing'
      || (room.status === 'waiting' && room.createdBy === uid && room.creatorSide === side)
    )
  if (!mayReconnect) {
    throw new Error('Бой уже недоступен')
  }
  const connectedAt = Date.now()
  const nextPresence = parsePlayerPresence({ uid, connected: true, lastSeen: connectedAt, nickname })
  if (!nextPresence) throw new Error('Неверные данные игрока')
  const result = await runTransaction(playerRef, (value: unknown) => {
    const current = parsePlayerPresence(value)
    if (!current || current.uid !== uid) return
    return nextPresence
  })
  const canonical = result.snapshot.exists() ? parsePlayerPresence(result.snapshot.val()) : null
  if (
    !result.committed
    || !canonical
    || canonical.uid !== uid
    || canonical.connected !== true
    || !['waiting', 'playing'].includes(await getRoomStatus(code) ?? '')
  ) throw new Error('Бой уже недоступен')
  await armPresenceDisconnect(code, side)
}

/** Re-arms presence every time Firebase reconnects. */
export function onPlayerConnection(
  code: string,
  side: Side,
  nickname: string,
  onError?: (error: unknown) => void,
): Unsubscribe {
  if(isWorkshopRoomCode(code))return watchHosted(()=>setPlayerConnected(code,side,nickname),()=>{},10000,onError)
  return onValue(ref(db, '.info/connected'), (snapshot) => {
    if (snapshot.val() !== true) return
    void setPlayerConnected(code, side, nickname).catch(error => onError?.(error))
  })
}

export function onOpponentPresence(
  code: string,
  opponentSide: Side,
  callback: (info: { connected: boolean; nickname: string; lastSeen: number }) => void
): Unsubscribe {
  if(isWorkshopRoomCode(code))return watchHosted(()=>hostedRuntime(code),r=>{const player=r?.players[opponentSide];callback({connected:player?.connected??false,nickname:player?.nickname??'',lastSeen:player?.lastSeen??0})},4000)
  return onValue(
    ref(db, `rooms/${code}/players/${opponentSide}`),
    (snapshot) => {
      const player = snapshot.exists() ? parsePlayerPresence(snapshot.val()) : null
      if (!player) {
        callback({ connected: false, nickname: '', lastSeen: 0 })
        return
      }
      callback({
        connected: player.connected,
        nickname: player.nickname ?? '',
        lastSeen: player.lastSeen,
      })
    }
  )
}

export async function updatePresence(code: string, side: Side): Promise<void> {
  if(isWorkshopRoomCode(code)){await workshopRoomCall(code+'/presence',{});return}
  const status = await get(ref(db, `rooms/${code}/status`))
  if (!status.exists() || parseRoomStatus(status.val()) !== 'playing') return
  await update(ref(db, `rooms/${code}/players/${side}`), {
    connected: true,
    lastSeen: Date.now(),
  })
}

export async function finishRoom(
  code: string,
  winner: MatchWinner,
  reason: MatchEndReason,
  tick: number,
  summary?: RoomBattleSummary,
): Promise<RoomResult> {
  if(isWorkshopRoomCode(code))return finishHostedRoom(code,winner,reason,tick,summary)
  const roomRef = ref(db, `rooms/${code}`)
  const resultRef = ref(db, `rooms/${code}/result`)
  const room = await getRoomRuntime(code)
  if (!room || room.status === 'waiting') throw new Error('Бой уже недоступен')
  const proposedInput: RoomResult = {
    winner,
    reason,
    tick: Math.max(0, Math.floor(tick)),
    finishedAt: Date.now(),
    ...(summary ? { summary } : {}),
  }
  const expectedMapId = room.config.mapId
  const proposed = parseRoomResult(artilleryFirebasePayload(proposedInput, await firebaseArtilleryReady()), expectedMapId, room.createdAt)
  if (!proposed) throw new Error('Неверный результат боя')
  const result = await runTransaction(resultRef, (value: unknown) => {
    const current = value === null || value === undefined
      ? null
      : parseRoomResult(value, expectedMapId, room.createdAt)
    if (value !== null && value !== undefined && !current) return
    if (!current) return proposed
    if (proposed.summary?.authoritative && !current.summary?.authoritative) {
      return {
        ...proposed,
        summary: {
          ...proposed.summary,
          replayAvailable: proposed.summary.replayAvailable || current.summary?.replayAvailable === true,
        },
      }
    }
    if (current.reason === 'abandoned' && proposed.reason !== 'abandoned' && proposed.tick >= current.tick) {
      return proposed
    }
    if (!current.summary && proposed.summary) return { ...current, summary: proposed.summary }
    if (current.summary && proposed.summary?.replayAvailable && !current.summary.replayAvailable) {
      return { ...current, summary: { ...current.summary, replayAvailable: true } }
    }
    return current
  }, { applyLocally: false })
  const canonical = result.snapshot.exists()
    ? parseRoomResult(result.snapshot.val(), expectedMapId, room.createdAt)
    : proposed
  if (!result.committed || !canonical) throw new Error('Неверный результат боя')
  const currentStatus = await getRoomStatus(code)
  if (currentStatus === 'playing') {
    await update(roomRef, { status: 'finished' satisfies RoomStatus })
  } else if (currentStatus !== 'finished') {
    throw new Error('Бой уже недоступен')
  }
  return canonical
}

/**
 * Reconciles replay metadata after a recording uploaded from the durable local
 * queue. Only the canonical host can update an authoritative result under the
 * database rules, which is also the only client that owns an online recording.
 */
export async function markRoomReplayAvailable(
  code: string,
  authoritativeSummary?: RoomBattleSummary,
): Promise<RoomResult> {
  authoritativeSummary = artilleryFirebasePayload(authoritativeSummary, await firebaseArtilleryReady())
  if(isWorkshopRoomCode(code))return workshopRoomCall(code+'/replay-ready',{summary:authoritativeSummary})
  const room = await getRoomRuntime(code)
  if (!room?.result) throw new Error('Итог боя ещё не готов')
  if (!room.result.summary && !authoritativeSummary) {
    throw new Error('Для старого итога боя требуется проверенная сводка')
  }
  const resultRef = ref(db, `rooms/${code}/result`)
  const transaction = await runTransaction(resultRef, (value: unknown) => {
    const current = parseRoomResult(value, room.config.mapId, room.createdAt)
    if (!current) return
    const replacement = authoritativeSummary
      ? parseRoomResult({ ...current, summary: authoritativeSummary }, room.config.mapId, room.createdAt)?.summary
      : undefined
    if (replacement?.authoritative && !current.summary?.authoritative) {
      return { ...current, summary: { ...replacement, replayAvailable: true } }
    }
    if (!current.summary && replacement) {
      return { ...current, summary: { ...replacement, replayAvailable: true } }
    }
    if (!current.summary) return
    if (current.summary.replayAvailable) return current
    return {
      ...current,
      summary: { ...current.summary, replayAvailable: true },
    }
  }, { applyLocally: false })
  const canonical = transaction.snapshot.exists()
    ? parseRoomResult(transaction.snapshot.val(), room.config.mapId, room.createdAt)
    : null
  if (!transaction.committed || !canonical?.summary?.replayAvailable) {
    throw new Error('Не удалось связать повтор с итогом боя')
  }
  return canonical
}

export async function finishRoomAbandoned(
  code: string,
  leavingSide: Side,
  tick = 0,
  summary?: RoomBattleSummary,
): Promise<RoomResult> {
  const winner: Side = leavingSide === 'blue' ? 'red' : 'blue'
  return finishRoom(code, winner, 'abandoned', tick, summary)
}
