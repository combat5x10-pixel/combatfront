import {isWorkshopRoomCode} from './workshopRoomCode'
import { isWorkshopMapId } from '../core/maps/types'
import type { Side, MechanicId, M2Mode, MatchConfig } from '@core/types'
import type { TrainingDifficulty } from '../types'
import { isSupportedMatchConfig } from '@core/match'

const LEGACY_SESSION_KEY = 'bc_session'
const SESSION_KEY_PREFIX = 'bc_session'
const TRAINING_KEY_PREFIX = 'bc_training_session'
const ROOM_CODE_PATTERN = /^[A-HJ-KM-NP-Z2-9]{4}$/

function sessionKey(ownerUid: string): string {
  return `${SESSION_KEY_PREFIX}:${ownerUid}`
}

function removeLocalKey(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch (error) {
    console.error('[session] Failed to clear device state', error)
  }
}

export interface SessionData {
  /** Firebase account that owns this device-local online continuation. */
  ownerUid: string
  roomCode: string
  side: Side
  mechanic: MechanicId
  maxTroops?: M2Mode
  config: MatchConfig
  isHost: boolean
}

export interface TrainingSessionData {
  ownerUid: string
  trainingId: string
  startedAt: number
  nickname: string
  difficulty: TrainingDifficulty
  config: MatchConfig
}

export function saveSession(data: SessionData): void {
  try {
    localStorage.setItem(sessionKey(data.ownerUid), JSON.stringify(data))
  } catch (error) {
    // Storage can be unavailable in Safari private mode or after an OS quota
    // eviction. The already committed room transition must still continue.
    console.error('[session] Failed to store active online session', error)
  }
}

export function clearSession(ownerUid?: string): void {
  removeLocalKey(ownerUid ? sessionKey(ownerUid) : LEGACY_SESSION_KEY)
}

export function clearSessionIfRoom(roomCode: string, ownerUid: string | undefined): void {
  const session = getSession(ownerUid)
  if (session?.roomCode === roomCode) clearSession(ownerUid)
}

export function clearLegacySessionIfRoom(roomCode: string): void {
  try {
    const value = JSON.parse(localStorage.getItem(LEGACY_SESSION_KEY) ?? 'null') as Partial<SessionData> | null
    if (value?.roomCode === roomCode) removeLocalKey(LEGACY_SESSION_KEY)
  } catch {
    removeLocalKey(LEGACY_SESSION_KEY)
  }
}

/** Finalizes legacy adoption only after Lobby verified the room participant uid. */
export function confirmSessionOwnership(session: SessionData): void {
  saveSession(session)
  clearLegacySessionIfRoom(session.roomCode)
}

export function saveTrainingSession(data: TrainingSessionData): void {
  try {
    localStorage.setItem(`${TRAINING_KEY_PREFIX}:${data.ownerUid}`, JSON.stringify(data))
  } catch (error) {
    console.error('[session] Failed to store active training session', error)
  }
}

export function clearTrainingSession(ownerUid?: string): void {
  if (!ownerUid) return
  try {
    localStorage.removeItem(`${TRAINING_KEY_PREFIX}:${ownerUid}`)
  } catch (error) {
    console.error('[session] Failed to clear active training session', error)
  }
}

/** Avoid a late save from an older battle clearing a newly started session. */
export function clearTrainingSessionIf(ownerUid: string, trainingId: string): void {
  const session = getTrainingSession(ownerUid)
  if (session?.trainingId === trainingId) clearTrainingSession(ownerUid)
}

export function getTrainingSession(ownerUid?: string): TrainingSessionData | null {
  if (!ownerUid) return null
  try {
    const raw = localStorage.getItem(`${TRAINING_KEY_PREFIX}:${ownerUid}`)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<TrainingSessionData>
    if (
      typeof value.ownerUid !== 'string'
      || (ownerUid !== undefined && value.ownerUid !== ownerUid)
      || typeof value.trainingId !== 'string'
      || !value.trainingId.startsWith('TRAIN-')
      || typeof value.startedAt !== 'number'
      || typeof value.nickname !== 'string'
      || !['basic', 'tactical', 'adaptive', 'exam'].includes(value.difficulty ?? '')
      || !isSupportedMatchConfig(value.config)
    ) {
      clearTrainingSession(ownerUid)
      return null
    }
    return value as TrainingSessionData
  } catch {
    clearTrainingSession(ownerUid)
    return null
  }
}

export function getSession(expectedOwnerUid: string | undefined): SessionData | null {
  if (!expectedOwnerUid) return null
  const scopedKey = sessionKey(expectedOwnerUid)
  let sourceKey = scopedKey
  try {
    let raw = localStorage.getItem(scopedKey)
    if (!raw) {
      sourceKey = LEGACY_SESSION_KEY
      raw = localStorage.getItem(LEGACY_SESSION_KEY)
    }
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<SessionData>
    // Published builds before account-scoped storage did not persist ownerUid.
    // Attribute only that exact legacy shape to the currently authenticated
    // user; Lobby verifies the uid against the room before continuing.
    const ownerUid = typeof value.ownerUid === 'string'
      ? value.ownerUid
      : sourceKey === LEGACY_SESSION_KEY ? expectedOwnerUid : ''
    if (
      ownerUid.length === 0
      || ownerUid.length > 128
      || typeof value.roomCode !== 'string'
      || (!ROOM_CODE_PATTERN.test(value.roomCode) && !isWorkshopRoomCode(value.roomCode))
      || (value.side !== 'blue' && value.side !== 'red')
      || (value.mechanic !== 'mechanic1' && value.mechanic !== 'mechanic2')
      || typeof value.isHost !== 'boolean'
      || !isSupportedMatchConfig(value.config)
      || (isWorkshopMapId(value.config.mapId) && !isWorkshopRoomCode(value.roomCode))
      || value.isHost !== (value.config.hostSide === value.side)
    ) {
      removeLocalKey(sourceKey)
      return null
    }
    if (ownerUid !== expectedOwnerUid) {
      // A legacy entry can legitimately belong to another Google account on
      // this device. Leave it intact so that account can still migrate it.
      if (sourceKey === scopedKey) removeLocalKey(sourceKey)
      return null
    }
    const session = { ...value, ownerUid } as SessionData
    return session
  } catch {
    removeLocalKey(sourceKey)
    return null
  }
}
