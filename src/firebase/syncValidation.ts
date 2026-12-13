import type { Side } from '@core/types'
import { isValidGameSnapshot, SNAPSHOT_LIMITS } from '@core/mechanics/mechanic1/snapshot'

const CHECKPOINT_KEYS = new Set(['tick', 'lastMoveKey', 'lastSideSeq', 'state', 'updatedAt'])
const SIDE_SEQUENCE_KEYS = new Set(['blue', 'red'])
const MOVE_KEY_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function hasOnlyKeys(value: UnknownRecord, allowed: ReadonlySet<string>): boolean {
  return Object.keys(value).every(key => allowed.has(key))
}

function isBoundedInteger(value: unknown, maximum: number): value is number {
  return Number.isSafeInteger(value)
    && typeof value === 'number'
    && value >= 0
    && value <= maximum
}

export interface GameCheckpoint {
  tick: number
  lastMoveKey: string | null
  lastSideSeq: Record<Side, number>
  state: unknown
  updatedAt: number
}

/** Validate and narrow checkpoint metadata before it reaches a scene. */
export function parseGameCheckpoint(value: unknown): GameCheckpoint | null {
  if (
    !isRecord(value)
    || !hasOnlyKeys(value, CHECKPOINT_KEYS)
    || !isBoundedInteger(value.tick, SNAPSHOT_LIMITS.tick)
    || !isBoundedInteger(value.updatedAt, SNAPSHOT_LIMITS.timestamp)
    || !(value.lastMoveKey === undefined
      || value.lastMoveKey === null
      || (typeof value.lastMoveKey === 'string' && MOVE_KEY_PATTERN.test(value.lastMoveKey)))
    || !isRecord(value.lastSideSeq)
    || !hasOnlyKeys(value.lastSideSeq, SIDE_SEQUENCE_KEYS)
    || !isBoundedInteger(value.lastSideSeq.blue, SNAPSHOT_LIMITS.entitySequence)
    || !isBoundedInteger(value.lastSideSeq.red, SNAPSHOT_LIMITS.entitySequence)
    || !isValidGameSnapshot(value.state)
    || (value.state as { tick: number }).tick !== value.tick
  ) return null

  return {
    tick: value.tick,
    lastMoveKey: typeof value.lastMoveKey === 'string' ? value.lastMoveKey : null,
    lastSideSeq: {
      blue: value.lastSideSeq.blue,
      red: value.lastSideSeq.red,
    },
    state: value.state,
    updatedAt: value.updatedAt,
  }
}
