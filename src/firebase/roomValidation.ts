import {normalizeBehaviorProvenance} from '../../shared/academy-provenance.mjs'
import { normalizeArtilleryMetrics } from '../core/artilleryMetrics'
import type {
  MapId,
  MatchConfig,
  MatchEndReason,
  MatchWinner,
  M2Mode,
  Side,
} from '@core/types'
import { isWorkshopMapId } from '@core/maps/types'
import { isSupportedMatchConfig } from '@core/match'
import { isFieldRulesMode } from '@core/types'
import { getMapDefinition, isMapId } from '@core/maps/catalog'
import type {
  PlayerPresence,
  Room,
  RoomBattleSummary,
  RoomResult,
  RoomStatus,
  WaitingRoom,
} from '../types'

const WAITING_ROOM_TTL_MS = 30 * 60 * 1000
const WAITING_ROOM_CLOCK_SKEW_MS = 60 * 1000
const ROOM_CODE_PATTERN = /^[A-HJ-KM-NP-Z2-9]{4}$/
const MAX_UID_LENGTH = 128
const MAX_NICKNAME_LENGTH = 80
const MAX_MATCH_SEED = 0xffff_ffff
const MAX_BATTLE_DURATION_SECONDS = 86_400
const MAX_BATTLE_TICK = 10_000_000
const MAX_LOSSES = 1_000_000_000
const MAX_TIMESTAMP = 8_640_000_000_000_000

type UnknownRecord = Record<string, unknown>

export function isRecord(value: unknown): value is UnknownRecord {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isSide(value: unknown): value is Side {
  return value === 'blue' || value === 'red'
}

export function parseRoomStatus(value: unknown): RoomStatus | null {
  return value === 'waiting' || value === 'playing' || value === 'finished'
    ? value
    : null
}

function isMatchWinner(value: unknown): value is MatchWinner {
  return value === 'blue' || value === 'red' || value === 'draw'
}

function isMatchEndReason(value: unknown): value is MatchEndReason {
  return value === 'destroyed'
    || value === 'captured'
    || value === 'simultaneous'
    || value === 'exhausted'
    || value === 'abandoned'
}

function isBoundedNumber(value: unknown, maximum: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= maximum
}

function isBoundedInteger(value: unknown, maximum: number): value is number {
  return Number.isSafeInteger(value) && isBoundedNumber(value, maximum)
}

function isBoundedNickname(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_NICKNAME_LENGTH
}

export function parsePlayerPresence(value: unknown): PlayerPresence | null {
  if (!isRecord(value)) return null
  if (
    typeof value.uid !== 'string'
    || value.uid.length < 1
    || value.uid.length > MAX_UID_LENGTH
    || typeof value.connected !== 'boolean'
    || !isBoundedInteger(value.lastSeen, MAX_TIMESTAMP)
    || (value.nickname !== undefined && (
      typeof value.nickname !== 'string' || value.nickname.length > MAX_NICKNAME_LENGTH
    ))
  ) return null
  return {
    uid: value.uid,
    connected: value.connected,
    lastSeen: value.lastSeen,
    ...(typeof value.nickname === 'string' ? { nickname: value.nickname } : {}),
  }
}

export function isRoomCode(value: string): boolean {
  return ROOM_CODE_PATTERN.test(value)
}

/** Only released public maps may enter the online room protocol. */
export function isOnlineMatchConfig(value: unknown): value is MatchConfig {
  return parseOnlineMatchConfig(value) !== null
}

/** Validate and strip unknown fields from a network match configuration. */
export function parseOnlineMatchConfig(value: unknown): MatchConfig | null {
  if (
    !isSupportedMatchConfig(value)
    || !isBoundedInteger(value.seed, MAX_MATCH_SEED)
    || getMapDefinition(value.mapId).availability !== 'all'
  ) return null
  return {
    protocolRevision: value.protocolRevision,
    rulesRevision: value.rulesRevision,
    mapId: value.mapId,
    mapRevision: value.mapRevision,
    seed: value.seed,
    tickMs: value.tickMs,
    hostSide: value.hostSide,
    ...((value.terrainRules===1||value.terrainRules===2)?{terrainRules:value.terrainRules}:{}),
    ...(value.logisticsRules===1?{logisticsRules:1 as const}:{}),
    ...(isFieldRulesMode(value.fieldRules)?{fieldRules:value.fieldRules}:{}),
    // Not writable under the deployed room rules; kept so a verdict re-simulates what was played.
    ...(value.forces?{forces:{revision:1 as const,baseTroops:value.forces.baseTroops,reserve:value.forces.reserve}}:{}),
    ...(value.battleLimits===1?{battleLimits:1 as const}:{}),
    ...(value.academyCommanderId?{academyCommanderId:value.academyCommanderId}:{}),
    ...(normalizeBehaviorProvenance(value.behaviorProvenance)?{behaviorProvenance:normalizeBehaviorProvenance(value.behaviorProvenance)}:{}),
  }
}

export function parseRoomBattleSummary(
  value: unknown,
  expectedMapId?: MapId,
): RoomBattleSummary | null {
  if (!isRecord(value)) return null
  if (
    typeof value.authoritative !== 'boolean'
    || !isMapId(value.mapId) || isWorkshopMapId(value.mapId)
    || (expectedMapId !== undefined && value.mapId !== expectedMapId)
    || !isBoundedNumber(value.durationSeconds, MAX_BATTLE_DURATION_SECONDS)
    || !isBoundedNumber(value.blueLosses, MAX_LOSSES)
    || !isBoundedNumber(value.redLosses, MAX_LOSSES)
    || !isBoundedNickname(value.blueNickname)
    || !isBoundedNickname(value.redNickname)
    || typeof value.replayAvailable !== 'boolean'
  ) return null
  return {
    authoritative: value.authoritative,
    mapId: value.mapId,
    durationSeconds: value.durationSeconds,
    blueLosses: value.blueLosses,
    redLosses: value.redLosses,
    blueNickname: value.blueNickname,
    redNickname: value.redNickname,
    replayAvailable: value.replayAvailable,
    ...(normalizeArtilleryMetrics(value.artillery) ? { artillery: normalizeArtilleryMetrics(value.artillery) } : {}),
  }
}

export function parseRoomResult(
  value: unknown,
  expectedMapId?: MapId,
  roomCreatedAt = 0,
): RoomResult | null {
  if (!isRecord(value)) return null
  if (
    !isMatchWinner(value.winner)
    || !isMatchEndReason(value.reason)
    || value.reason === 'exhausted' && value.winner !== 'draw'
    || !isBoundedInteger(value.tick, MAX_BATTLE_TICK)
    || !isBoundedInteger(value.finishedAt, MAX_TIMESTAMP)
    || value.finishedAt < roomCreatedAt
  ) return null
  const summary = value.summary === undefined
    ? undefined
    : parseRoomBattleSummary(value.summary, expectedMapId)
  if (value.summary !== undefined && !summary) return null
  return {
    winner: value.winner,
    reason: value.reason,
    tick: value.tick,
    finishedAt: value.finishedAt,
    ...(summary ? { summary } : {}),
  }
}

/** Validate and normalize data read from the network before any scene uses it. */
export function parseRoomRuntime(value: unknown): Room | null {
  if (!isRecord(value)) return null
  const status = parseRoomStatus(value.status)
  const config = parseOnlineMatchConfig(value.config)
  if (
    !status
    || !isBoundedInteger(value.createdAt, MAX_TIMESTAMP)
    || typeof value.createdBy !== 'string'
    || value.createdBy.length < 1
    || value.createdBy.length > MAX_UID_LENGTH
    || !isBoundedNickname(value.nickname)
    || !isSide(value.creatorSide)
    || value.mechanic !== 'mechanic1'
    || !config
    || config.hostSide !== value.creatorSide
    || !isRecord(value.players)
    || (value.maxTroops !== undefined && ![150, 300, 500].includes(value.maxTroops as number))
  ) return null

  const blue = value.players.blue === undefined ? null : parsePlayerPresence(value.players.blue)
  const red = value.players.red === undefined ? null : parsePlayerPresence(value.players.red)
  if ((value.players.blue !== undefined && !blue) || (value.players.red !== undefined && !red)) return null

  const creator = value.creatorSide === 'blue' ? blue : red
  const opponent = value.creatorSide === 'blue' ? red : blue
  if (!creator || creator.uid !== value.createdBy) return null
  if (status === 'waiting' ? opponent !== null : opponent === null) return null
  if (opponent && opponent.uid === creator.uid) return null

  const room: Room = {
    status,
    createdAt: value.createdAt,
    createdBy: value.createdBy,
    nickname: value.nickname,
    creatorSide: value.creatorSide,
    mechanic: 'mechanic1',
    ...(value.maxTroops === undefined ? {} : { maxTroops: value.maxTroops as M2Mode }),
    config,
    players: {
      ...(blue ? { blue } : {}),
      ...(red ? { red } : {}),
    },
  }
  if (value.result === null) room.result = null
  else if (value.result !== undefined) {
    const result = parseRoomResult(value.result, config.mapId, value.createdAt)
    if (result) room.result = result
  }
  return room
}

/** Convert an untrusted room-list entry to the narrow data exposed to the lobby. */
export function parseWaitingRoom(
  code: string,
  value: unknown,
  now = Date.now(),
): WaitingRoom | null {
  if (!isRoomCode(code)) return null
  const room = parseRoomRuntime(value)
  if (!room || room.status !== 'waiting') return null
  const creator = room.players[room.creatorSide]
  const age = now - room.createdAt
  if (
    !creator
    || creator.connected !== true
    || age < -WAITING_ROOM_CLOCK_SKEW_MS
    || age > WAITING_ROOM_TTL_MS
  ) return null
  return {
    code,
    createdAt: room.createdAt,
    nickname: room.nickname,
    mechanic: room.mechanic,
    maxTroops: room.maxTroops,
    config: room.config,
  }
}
