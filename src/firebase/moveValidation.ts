import {
  PROTOCOL_REVISION,
  type ActionType,
  type GameMove,
  type MovePayload,
  type Side,
} from '@core/types'

const GRID_COLS = 10
const GRID_ROWS = 20
const MAX_MOVE_SEQUENCE = 10_000_000
const MAX_BATTLE_TICK = 10_000_000
const MAX_TIMESTAMP = 8_640_000_000_000_000
const MAX_IDENTIFIER_LENGTH = 128
const ALLOWED_PERCENTAGES = new Set([25, 50, 75, 100])
const FORBIDDEN_IDENTIFIERS = new Set(['__proto__', 'constructor', 'prototype'])
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isSide(value: unknown): value is Side {
  return value === 'blue' || value === 'red'
}

function isActionType(value: unknown): value is ActionType {
  return value === 'deploy'
    || value === 'artillery'
    || value === 'upgrade'
    || value === 'art_move'
}

function isSafeIntegerBetween(value: unknown, minimum: number, maximum: number): value is number {
  return Number.isSafeInteger(value)
    && (value as number) >= minimum
    && (value as number) <= maximum
}

function isGridX(value: unknown): value is number {
  return isSafeIntegerBetween(value, 0, GRID_COLS - 1)
}

function isGridY(value: unknown): value is number {
  return isSafeIntegerBetween(value, 0, GRID_ROWS - 1)
}

function parseIdentifier(value: unknown): string | null {
  if (
    typeof value !== 'string'
    || value.length < 1
    || value.length > MAX_IDENTIFIER_LENGTH
    || CONTROL_CHARACTERS.test(value)
    || FORBIDDEN_IDENTIFIERS.has(value)
  ) return null
  return value
}

function parsePayload(type: ActionType, value: unknown): MovePayload | null {
  if (!isRecord(value)) return null
  if (type === 'deploy') {
    if (
      !isGridX(value.fromX)
      || !isGridY(value.fromY)
      || !isGridX(value.toX)
      || !isGridY(value.toY)
      || !ALLOWED_PERCENTAGES.has(value.percentage as number)
      || (value.posture!==undefined && !['normal','stealth','observe'].includes(String(value.posture)))
    ) return null
    return {
      fromX: value.fromX,
      fromY: value.fromY,
      toX: value.toX,
      toY: value.toY,
      percentage: value.percentage as number,
      ...(['normal','stealth','observe'].includes(String(value.posture)) ? {posture: value.posture as 'normal'|'stealth'|'observe'} : {}),
    }
  }
  if (type === 'artillery') {
    if (
      !isGridX(value.fromX)
      || !isGridY(value.fromY)
      || !isGridX(value.toX)
      || !isGridY(value.toY)
    ) return null
    return {
      fromX: value.fromX,
      fromY: value.fromY,
      toX: value.toX,
      toY: value.toY,
    }
  }
  if (type === 'art_move') {
    if (!isGridX(value.toX) || !isGridY(value.toY)) return null
    return { toX: value.toX, toY: value.toY }
  }
  const outpostId = parseIdentifier(value.outpostId)
  return outpostId ? { outpostId } : null
}

/** Rebuild an untrusted Firebase command from protocol-whitelisted fields. */
export function parseGameMove(value: unknown, snapshotKey?: unknown): GameMove | null {
  if (
    !isRecord(value)
    || !isSide(value.side)
    || !isActionType(value.type)
    || value.protocolRevision !== PROTOCOL_REVISION
    || !isSafeIntegerBetween(value.sideSeq, 1, MAX_MOVE_SEQUENCE)
    || !isSafeIntegerBetween(value.issuedTick, 0, MAX_BATTLE_TICK)
    || !isSafeIntegerBetween(value.timestamp, 0, MAX_TIMESTAMP)
  ) return null

  const payload = parsePayload(value.type, value.payload)
  if (!payload) return null
  const id = snapshotKey === undefined || snapshotKey === null
    ? undefined
    : parseIdentifier(snapshotKey)
  if (snapshotKey !== undefined && snapshotKey !== null && !id) return null

  return {
    ...(id ? { id } : {}),
    side: value.side,
    type: value.type,
    payload,
    sideSeq: value.sideSeq,
    issuedTick: value.issuedTick,
    protocolRevision: PROTOCOL_REVISION,
    timestamp: value.timestamp,
  }
}
