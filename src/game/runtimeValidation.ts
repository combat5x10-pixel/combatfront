import {normalizeBehaviorProvenance,normalizeCareerSkillChecks} from '../../shared/academy-provenance.mjs'
import { normalizeArtilleryMetric, normalizeArtilleryMetrics } from '../core/artilleryMetrics'
import { PROTOCOL_REVISION, RULES_REVISION, isFieldRulesMode, isMatchForces } from '../core/types'
import { getMapDefinition, isMapId } from '../core/maps/catalog'
import type { MapDefinition } from '../core/maps/types'
import type {
  BattleMode,
  BattleOutcome,
  BattleRecord,
  ReplayArtillery,
  ReplayEvent,
  ReplayEventType,
  ReplayForce,
  ReplayFrame,
  ReplayProjectile,
  ReplayRecording,
  FieldEvidenceSample,
  TrainingDifficulty,
} from '../types'
import type { ActionType, MatchEndReason, Side } from '../core/types'
import { compareReplayEvents, replayFrameStateHash } from './replayChunks'
import {isPosture, type Contact} from '../core/mechanics/mechanic1/terrain-experiment'
import {validAiIntent} from '../core/mechanics/mechanic1/doctrine'
import {normalizeLessonSnapshot,isLessonRule} from '../../shared/ai-lessons.mjs'
import type {AiLessonsSchool} from '../types'
/** ai-school:1 school part of a recorded lesson snapshot; anything malformed drops the part, not the replay. */
function validLessonsSchool(v: unknown): boolean {
  const s = v as AiLessonsSchool | undefined
  return !!s && typeof s === 'object' && Number.isSafeInteger(s.version) && s.version >= 0 && !!s.lessons && typeof s.lessons === 'object'
    && Object.entries(s.lessons).length <= 24 && Object.entries(s.lessons).every(([rule, l]) => isLessonRule(rule) && !!l && Number.isFinite(l.strength) && l.strength > 0 && l.strength <= 1 && Number.isFinite(l.adoptedAt) && l.adoptedAt >= 0)
    && (s.checking === undefined || Array.isArray(s.checking) && s.checking.length <= 24 && s.checking.every(isLessonRule))
}
function normalizeLessonsSchool(v: unknown): AiLessonsSchool {
  const s = v as AiLessonsSchool, n = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : undefined
  return { version: s.version, lessons: Object.fromEntries(Object.entries(s.lessons).map(([rule, l]) => [rule, { strength: l!.strength, adoptedAt: l!.adoptedAt, ...(Number.isSafeInteger(l!.pairs) ? { pairs: l!.pairs } : {}), ...(n(l!.violationsOn) !== undefined ? { violationsOn: n(l!.violationsOn) } : {}), ...(n(l!.violationsOff) !== undefined ? { violationsOff: n(l!.violationsOff) } : {}) }])), ...(s.checking?.length ? { checking: [...s.checking] } : {}) }
}

/**
 * Hard limits for data that crosses a persistence or network boundary.
 *
 * These are deliberately much larger than a normal battle, while still
 * preventing a malformed record from creating unbounded UI or replay work.
 */
export const RUNTIME_VALIDATION_LIMITS = {
  battleRecords: 5_000,
  replayFrames: 50_000,
  replayEvents: 100_000,
  forcesPerFrame: 2_048,
  artilleryPerFrame: 64,
  projectilesPerFrame: 4_096,
  pathCells: 400,
  identifierLength: 128,
  nicknameLength: 80,
  noteLength: 240,
  durationSeconds: 86_400,
  tick: 10_000_000,
  tickMs: 1_000,
  magnitude: 1_000_000_000,
  timestamp: 8_640_000_000_000_000,
} as const

type UnknownRecord = Record<string, unknown>
type GridCoordinate = { col: number; row: number }

const SIDES: ReadonlySet<string> = new Set<Side>(['blue', 'red'])
const BATTLE_OUTCOMES: ReadonlySet<string> = new Set<BattleOutcome>([
  'victory',
  'defeat',
  'draw',
  'abandoned',
])
const MATCH_END_REASONS: ReadonlySet<string> = new Set<MatchEndReason>([
  'destroyed',
  'captured',
  'simultaneous',
  'exhausted',
  'time-limit',
  'eliminated',
  'abandoned',
])
const BATTLE_MODES: ReadonlySet<string> = new Set<BattleMode>(['online', 'training'])
const TRAINING_DIFFICULTIES: ReadonlySet<string> = new Set<TrainingDifficulty>([
  'basic',
  'tactical',
  'adaptive',
  'exam',
])
const FORCE_KINDS: ReadonlySet<string> = new Set<ReplayForce['kind']>([
  'base',
  'outpost',
  'column',
])
const REPLAY_EVENT_TYPES: ReadonlySet<string> = new Set<ReplayEventType>([
  'command',
  'command-rejected',
  'movement-start',
  'arrival',
  'merge',
  'contact',
  'casualties',
  'artillery-fire',
  'artillery-hit',
  'artillery-impact',
  'terrain-effect',
  'position-lost',
  'match-end',
])
const ACTION_TYPES: ReadonlySet<string> = new Set<ActionType>([
  'deploy',
  'artillery',
  'upgrade',
  'art_move',
])
const RESERVED_OBJECT_KEYS = new Set(['__proto__', 'prototype', 'constructor'])
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/g
const VISIBLE_CELL = /^(\d+),(\d+)$/
const REPLAY_STATE_HASH = /^[0-9a-f]{8}$/i

function recordValue(value: unknown): UnknownRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as UnknownRecord
    : null
}

function enumValue<T extends string>(value: unknown, allowed: ReadonlySet<string>): T | null {
  return typeof value === 'string' && allowed.has(value) ? value as T : null
}

function cleanText(value: unknown, maximumLength: number): string | null {
  if (typeof value !== 'string') return null
  // Bound the amount of work as well as the returned value. The small
  // allowance keeps useful text when some control characters are removed.
  const cleaned = value
    .slice(0, maximumLength * 2)
    .replace(CONTROL_CHARACTERS, '')
    .trim()
    .slice(0, maximumLength)
  return cleaned || null
}

function cleanIdentifier(value: unknown): string | null {
  const identifier = cleanText(value, RUNTIME_VALIDATION_LIMITS.identifierLength)
  return identifier && !RESERVED_OBJECT_KEYS.has(identifier) ? identifier : null
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}

function boundedNumber(value: unknown, minimum: number, maximum: number): number | null {
  const number = finiteNumber(value)
  return number === null ? null : clamp(number, minimum, maximum)
}

function boundedInteger(value: unknown, minimum: number, maximum: number): number | null {
  const number = boundedNumber(value, minimum, maximum)
  return number === null ? null : Math.round(number)
}

function supportedRevision(value: unknown, maximum: number): number | null {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && value >= 1
    && value <= maximum
    ? value
    : null
}

function optionalBoolean(target: UnknownRecord, key: string): boolean | undefined {
  return typeof target[key] === 'boolean' ? target[key] : undefined
}

function optionalIdentifier(target: UnknownRecord, key: string): string | undefined {
  return cleanIdentifier(target[key]) ?? undefined
}

function gridCoordinate(value: unknown, map: MapDefinition): GridCoordinate | null {
  const source = recordValue(value)
  if (!source) return null
  const col = boundedInteger(source.col, 0, map.cols - 1)
  const row = boundedInteger(source.row, 0, map.rows - 1)
  return col === null || row === null ? null : { col, row }
}

function mapPosition(value: unknown, maximum: number): number | null {
  return boundedNumber(value, 0, maximum)
}

function normalizePath(value: unknown, map: MapDefinition): GridCoordinate[] | undefined {
  if (!Array.isArray(value)) return undefined
  const result: GridCoordinate[] = []
  const count = Math.min(value.length, RUNTIME_VALIDATION_LIMITS.pathCells)
  for (let index = 0; index < count; index++) {
    const coordinate = gridCoordinate(value[index], map)
    if (!coordinate) continue
    const previous = result[result.length - 1]
    if (!previous || previous.col !== coordinate.col || previous.row !== coordinate.row) {
      result.push(coordinate)
    }
  }
  return result
}

function normalizeForce(value: unknown, map: MapDefinition): ReplayForce | null {
  const source = recordValue(value)
  if (!source) return null
  const side = enumValue<Side>(source.side, SIDES)
  const kind = enumValue<ReplayForce['kind']>(source.kind, FORCE_KINDS)
  const x = mapPosition(source.x, map.cols - 1)
  const y = mapPosition(source.y, map.rows - 1)
  const troops = boundedNumber(source.troops, 0, RUNTIME_VALIDATION_LIMITS.magnitude)
  if (!side || !kind || x === null || y === null || troops === null) return null

  const force: ReplayForce = { side, x, y, troops, kind }
  if(isPosture(source.posture))force.posture=source.posture
  const id = optionalIdentifier(source, 'id')
  const ready = optionalBoolean(source, 'ready')
  const connected = optionalBoolean(source, 'connected')
  const targetX = mapPosition(source.targetX, map.cols - 1)
  const targetY = mapPosition(source.targetY, map.rows - 1)
  const path = normalizePath(source.path, map)
  if (id !== undefined) force.id = id
  if (ready !== undefined) force.ready = ready
  if (connected !== undefined) force.connected = connected
  if (targetX !== null && targetY !== null) {
    force.targetX = targetX
    force.targetY = targetY
  }
  if (path !== undefined) force.path = path
  return force
}

function normalizeArtillery(value: unknown, map: MapDefinition): ReplayArtillery | null {
  const source = recordValue(value)
  if (!source) return null
  const side = enumValue<Side>(source.side, SIDES)
  const x = mapPosition(source.x, map.cols - 1)
  const y = mapPosition(source.y, map.rows - 1)
  const hp = boundedNumber(source.hp, 0, RUNTIME_VALIDATION_LIMITS.magnitude)
  if (!side || x === null || y === null || hp === null) return null

  const artillery: ReplayArtillery = { side, x, y, hp }
  const id = optionalIdentifier(source, 'id')
  const moving = optionalBoolean(source, 'moving')
  const suppressed = optionalBoolean(source, 'suppressed')
  if (id !== undefined) artillery.id = id
  if (moving !== undefined) artillery.moving = moving
  if (suppressed !== undefined) artillery.suppressed = suppressed
  const redeployTimer = boundedNumber(source.redeployTimer, 0, RUNTIME_VALIDATION_LIMITS.magnitude)
  if (redeployTimer !== null) artillery.redeployTimer = redeployTimer
  if (source.neutralizedBy === 'shell' || source.neutralizedBy === 'capture' || source.neutralizedBy === null) {
    artillery.neutralizedBy = source.neutralizedBy
  }

  if (source.targetX === null && source.targetY === null) {
    artillery.targetX = null
    artillery.targetY = null
  } else {
    const targetX = mapPosition(source.targetX, map.cols - 1)
    const targetY = mapPosition(source.targetY, map.rows - 1)
    if (targetX !== null && targetY !== null) {
      artillery.targetX = targetX
      artillery.targetY = targetY
    }
  }
  return artillery
}

function normalizeProjectile(value: unknown, map: MapDefinition): ReplayProjectile | null {
  const source = recordValue(value)
  if (!source) return null
  const id = cleanIdentifier(source.id)
  const side = enumValue<Side>(source.side, SIDES)
  const x = mapPosition(source.x, map.cols - 1)
  const y = mapPosition(source.y, map.rows - 1)
  const tx = mapPosition(source.tx, map.cols - 1)
  const ty = mapPosition(source.ty, map.rows - 1)
  return id && side && x !== null && y !== null && tx !== null && ty !== null
    ? { id, side, x, y, tx, ty }
    : null
}

function normalizeVisibleCells(value: unknown, map: MapDefinition): Partial<Record<Side, string[]>> | undefined {
  const source = recordValue(value)
  if (!source) return undefined
  const result: Partial<Record<Side, string[]>> = {}
  for (const side of ['blue', 'red'] as const) {
    const cells = source[side]
    if (!Array.isArray(cells)) continue
    const seen = new Set<string>()
    const count = Math.min(cells.length, map.cols * map.rows)
    for (let index = 0; index < count; index++) {
      if (typeof cells[index] !== 'string') continue
      if (cells[index].length > 16) continue
      const match = VISIBLE_CELL.exec(cells[index])
      if (!match) continue
      const col = Number(match[1])
      const row = Number(match[2])
      if (col >= map.cols || row >= map.rows) continue
      seen.add(`${col},${row}`)
    }
    result[side] = [...seen]
  }
  return result.blue || result.red ? result : undefined
}

function normalizeCasualties(value: unknown): Record<Side, number> | undefined {
  const source = recordValue(value)
  if (!source) return undefined
  const blue = boundedNumber(source.blue, 0, RUNTIME_VALIDATION_LIMITS.magnitude)
  const red = boundedNumber(source.red, 0, RUNTIME_VALIDATION_LIMITS.magnitude)
  return blue === null || red === null ? undefined : { blue, red }
}

function normalizeFrame(value: unknown, map: MapDefinition): ReplayFrame | null {
  const source = recordValue(value)
  if (!source || !Array.isArray(source.forces) || !Array.isArray(source.artillery)) return null
  const tick = boundedInteger(source.tick, 0, RUNTIME_VALIDATION_LIMITS.tick)
  const seconds = boundedNumber(source.seconds, 0, RUNTIME_VALIDATION_LIMITS.durationSeconds)
  if (tick === null || seconds === null) return null

  const forces: ReplayForce[] = []
  const forceCount = Math.min(source.forces.length, RUNTIME_VALIDATION_LIMITS.forcesPerFrame)
  for (let index = 0; index < forceCount; index++) {
    const force = normalizeForce(source.forces[index], map)
    if (force) forces.push(force)
  }

  const artillery: ReplayArtillery[] = []
  const artilleryCount = Math.min(source.artillery.length, RUNTIME_VALIDATION_LIMITS.artilleryPerFrame)
  for (let index = 0; index < artilleryCount; index++) {
    const item = normalizeArtillery(source.artillery[index], map)
    if (item) artillery.push(item)
  }

  const frame: ReplayFrame = { tick, seconds, forces, artillery }
  if (source.logisticsRules === 1) frame.logisticsRules = 1
  else if (source.logisticsRules !== undefined) return null
  if (source.terrainRules === 1 || source.terrainRules === 2) frame.terrainRules = source.terrainRules
  else if (source.terrainRules !== undefined) return null
  if (Array.isArray(source.supplyChannels)) {
    frame.supplyChannels = []
    for (const raw of source.supplyChannels.slice(0, 80)) {
      const c = recordValue(raw)
      if (!c) continue
      const id = cleanIdentifier(c.id), side = enumValue<Side>(c.side, SIDES)
      if (!id || !side || typeof c.open !== 'boolean' || !Array.isArray(c.blockedBy)) continue
      const blockedBy = c.blockedBy.slice(0, 200).map(cleanIdentifier).filter((id): id is string => !!id)
      frame.supplyChannels.push({id, side, open: c.open, blockedBy})
    }
  }
  if('intel'in source){
    frame.intel={revision:1,contacts:[]}
    const intel=recordValue(source.intel)
    if(intel?.presentation==='units')frame.intel.presentation='units'
    for(const raw of (Array.isArray(intel?.contacts)?intel.contacts:[]).slice(0,1024)){
      const c=recordValue(raw);if(!c)continue
      const side=enumValue<Side>(c.side,SIDES),key=cleanIdentifier(c.key),observerId=cleanIdentifier(c.observerId)
      const x=boundedInteger(c.x,0,map.cols-1),y=boundedInteger(c.y,0,map.rows-1)
      const observedAt=boundedNumber(c.observedAt,0,RUNTIME_VALIDATION_LIMITS.durationSeconds),deliveredAt=boundedNumber(c.deliveredAt,0,RUNTIME_VALIDATION_LIMITS.durationSeconds+60)
      const estimate=boundedNumber(c.estimate,0,RUNTIME_VALIDATION_LIMITS.magnitude)
      if(!side||!key||!observerId||x===null||y===null||observedAt===null||deliveredAt===null||estimate===null||deliveredAt<observedAt)continue
      if((c.kind!=='troops'&&c.kind!=='artillery')||(c.confidence!=='suspected'&&c.confidence!=='confirmed'))continue
      frame.intel.contacts.push({side,key,observerId,x,y,observedAt,deliveredAt,estimate,kind:c.kind,confidence:c.confidence} as Contact)
    }
  }
  if (Array.isArray(source.projectiles)) {
    const projectiles: ReplayProjectile[] = []
    const projectileCount = Math.min(
      source.projectiles.length,
      RUNTIME_VALIDATION_LIMITS.projectilesPerFrame,
    )
    for (let index = 0; index < projectileCount; index++) {
      const projectile = normalizeProjectile(source.projectiles[index], map)
      if (projectile) projectiles.push(projectile)
    }
    frame.projectiles = projectiles
  }
  const artilleryMetrics = normalizeArtilleryMetrics(source.artilleryMetrics)
  if (artilleryMetrics) frame.artilleryMetrics = artilleryMetrics
  const visibleCells = normalizeVisibleCells(source.visibleCells, map)
  const casualties = normalizeCasualties(source.casualties)
  if (visibleCells) frame.visibleCells = visibleCells
  if (casualties) frame.casualties = casualties
  if (typeof source.stateHash === 'string' && REPLAY_STATE_HASH.test(source.stateHash)) {
    const rawHash = replayFrameStateHash(value as ReplayFrame)
    const normalizedHash = replayFrameStateHash(frame)
    if (source.stateHash.toLowerCase() === rawHash && rawHash === normalizedHash) frame.stateHash = rawHash
  }
  return frame
}

function normalizeEvent(value: unknown, map: MapDefinition): ReplayEvent | null {
  const source = recordValue(value)
  if (!source) return null
  const id = cleanIdentifier(source.id)
  const tick = boundedInteger(source.tick, 0, RUNTIME_VALIDATION_LIMITS.tick)
  const seconds = boundedNumber(source.seconds, 0, RUNTIME_VALIDATION_LIMITS.durationSeconds)
  const type = enumValue<ReplayEventType>(source.type, REPLAY_EVENT_TYPES)
  if (!id || tick === null || seconds === null || !type) return null

  const event: ReplayEvent = { id, tick, seconds, type }
  const seq = boundedInteger(source.seq, 0, RUNTIME_VALIDATION_LIMITS.tick)
  const side = enumValue<Side>(source.side, SIDES)
  const entityId = optionalIdentifier(source, 'entityId')
  const targetId = optionalIdentifier(source, 'targetId')
  const from = gridCoordinate(source.from, map)
  const to = gridCoordinate(source.to, map)
  const percentage = boundedNumber(source.percentage, 0, 100)
  const amount = boundedNumber(source.amount, 0, RUNTIME_VALIDATION_LIMITS.magnitude)
  const accepted = optionalBoolean(source, 'accepted')
  const action = enumValue<ActionType>(source.action, ACTION_TYPES)
  const note = cleanText(source.note, RUNTIME_VALIDATION_LIMITS.noteLength)
  if (seq !== null) event.seq = seq
  if (side) event.side = side
  if (entityId !== undefined) event.entityId = entityId
  if (targetId !== undefined) event.targetId = targetId
  if (from) event.from = from
  if (to) event.to = to
  if (percentage !== null) event.percentage = percentage
  if (amount !== null) event.amount = amount
  if (accepted !== undefined) event.accepted = accepted
  if (action) event.action = action
  if (note) event.note = note
  if (type === 'terrain-effect') {
    const t = recordValue(source.terrain)
    if (!t || !['blocked','direct','artillery'].includes(String(t.kind)) || t.terrainRules !== 2) return null
    const cover=boundedNumber(t.cover,0,2),height=boundedNumber(t.height,0,2),exposure=boundedNumber(t.exposure,0,2)
    const rawDamage=boundedNumber(t.rawDamage,0,RUNTIME_VALIDATION_LIMITS.magnitude),adjustedDamage=boundedNumber(t.adjustedDamage,0,RUNTIME_VALIDATION_LIMITS.magnitude)
    if(cover===null||height===null||exposure===null||rawDamage===null||adjustedDamage===null)return null
    event.terrain={kind:t.kind as 'blocked'|'direct'|'artillery',terrainRules:2,cover,height,exposure,rawDamage,adjustedDamage}
    const actual=boundedNumber(t.actualDamage,0,RUNTIME_VALIDATION_LIMITS.magnitude),blocker=gridCoordinate(t.blocker,map)
    if(actual!==null)event.terrain.actualDamage=actual
    if(blocker)event.terrain.blocker=blocker
  }
  if (source.targetKind === 'troops' || source.targetKind === 'artillery') event.targetKind = source.targetKind
  return event
}

/**
 * Converts an untrusted battle-history entry into the current safe shape.
 * Missing `mode` is intentionally preserved as legacy-online behaviour.
 */
export function normalizeBattleRecord(value: unknown): BattleRecord | null {
  const source = recordValue(value)
  if (!source) return null
  const id = cleanIdentifier(source.id)
  const roomCode = cleanIdentifier(source.roomCode)
  const side = enumValue<Side>(source.side, SIDES)
  const mapId = isMapId(source.mapId) ? source.mapId : null
  const outcome = enumValue<BattleOutcome>(source.outcome, BATTLE_OUTCOMES)
  const reason = enumValue<MatchEndReason>(source.reason, MATCH_END_REASONS)
  const mode = source.mode === undefined
    ? 'online'
    : enumValue<BattleMode>(source.mode, BATTLE_MODES)
  const ownLosses = boundedNumber(source.ownLosses, 0, RUNTIME_VALIDATION_LIMITS.magnitude)
  const enemyLosses = boundedNumber(source.enemyLosses, 0, RUNTIME_VALIDATION_LIMITS.magnitude)
  const durationSeconds = boundedNumber(
    source.durationSeconds,
    0,
    RUNTIME_VALIDATION_LIMITS.durationSeconds,
  )
  const finishedAt = boundedInteger(source.finishedAt, 0, RUNTIME_VALIDATION_LIMITS.timestamp)
  if (
    !id || !roomCode || !side || !mapId || !outcome || !reason || !mode
    || ownLosses === null || enemyLosses === null || durationSeconds === null
    || finishedAt === null || typeof source.replayAvailable !== 'boolean'
  ) return null

  let replayRevision: 1 | 2 | undefined
  if (source.replayRevision !== undefined) {
    const revision = supportedRevision(source.replayRevision, 2)
    if (revision === null) return null
    replayRevision = revision as 1 | 2
  }

  const record: BattleRecord = {
    id,
    roomCode,
    side,
    opponentName: cleanText(source.opponentName, RUNTIME_VALIDATION_LIMITS.nicknameLength) ?? 'Соперник',
    mapId,
    outcome,
    reason,
    ownLosses,
    enemyLosses,
    durationSeconds,
    finishedAt,
    replayAvailable: source.replayAvailable,
    mode,
  }
  const difficulty = enumValue<TrainingDifficulty>(source.difficulty, TRAINING_DIFFICULTIES)
  if (mode === 'training' && difficulty) record.difficulty = difficulty
  if (mode === 'training' && typeof source.academyCommanderId==='string' && /^(friendly|enemy):[0-8]$/.test(source.academyCommanderId)) record.academyCommanderId=source.academyCommanderId
  const behaviorProvenance=normalizeBehaviorProvenance(source.behaviorProvenance)
  if(mode==='training'&&behaviorProvenance?.commander===record.academyCommanderId){record.behaviorProvenance=behaviorProvenance;record.academySkillChecks=normalizeCareerSkillChecks(source.academySkillChecks)}
  if (replayRevision !== undefined) record.replayRevision = replayRevision
  if (isFieldRulesMode(source.fieldRules)) record.fieldRules = source.fieldRules
  else if (source.fieldRules !== undefined) return null
  const artillery = normalizeArtilleryMetric(source.artillery)
  if (artillery) record.artillery = artillery
  return record
}

/** Normalizes a Firebase-style object map and drops invalid/duplicate entries. */
export function normalizeBattleRecordCollection(value: unknown): Record<string, BattleRecord> {
  const source = recordValue(value)
  if (!source) return {}
  const result: Record<string, BattleRecord> = {}
  let inspected = 0
  for (const key in source) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue
    if (inspected >= RUNTIME_VALIDATION_LIMITS.battleRecords) break
    inspected++
    const record = normalizeBattleRecord(source[key])
    if (record && result[record.id] === undefined) result[record.id] = record
  }
  return result
}

/**
 * Converts an untrusted replay into a bounded, schema-whitelisted recording.
 * Replay revisions 1 and 2 and historical positive protocol/rule/map revisions
 * up to the versions known by this client remain readable.
 */
export function normalizeReplayRecording(value: unknown): ReplayRecording | null {
  const source = recordValue(value)
  if (!source || (source.revision !== 1 && source.revision !== 2)) return null
  if (!isMapId(source.mapId) || !Array.isArray(source.frames)) return null
  const map = getMapDefinition(source.mapId)
  const tickMs = boundedInteger(source.tickMs, 1, RUNTIME_VALIDATION_LIMITS.tickMs)
  const durationSeconds = boundedNumber(
    source.durationSeconds,
    0,
    RUNTIME_VALIDATION_LIMITS.durationSeconds,
  )
  if (tickMs === null || durationSeconds === null) return null

  const protocolRevision = source.protocolRevision === undefined
    ? undefined
    : supportedRevision(source.protocolRevision, PROTOCOL_REVISION)
  const rulesRevision = source.rulesRevision === undefined
    ? undefined
    : supportedRevision(source.rulesRevision, RULES_REVISION)
  if (source.terrainRules !== undefined && source.terrainRules !== 1 && source.terrainRules !== 2) return null
  const mapRevision = source.mapRevision === undefined
    ? undefined
    : supportedRevision(source.mapRevision, map.revision)
  if (
    (source.protocolRevision !== undefined && protocolRevision === null)
    || (source.rulesRevision !== undefined && rulesRevision === null)
    || (source.mapRevision !== undefined && mapRevision === null)
  ) return null

  const framesByTick = new Map<number, ReplayFrame>()
  const frameCount = Math.min(source.frames.length, RUNTIME_VALIDATION_LIMITS.replayFrames)
  for (let index = 0; index < frameCount; index++) {
    const frame = normalizeFrame(source.frames[index], map)
    if (frame) framesByTick.set(frame.tick, frame)
  }
  const frames = [...framesByTick.values()].sort((left, right) => left.tick - right.tick)
  if (frames.length === 0) return null

  let events: ReplayEvent[] | undefined
  if (Array.isArray(source.events)) {
    const eventsById = new Map<string, ReplayEvent>()
    const eventCount = Math.min(source.events.length, RUNTIME_VALIDATION_LIMITS.replayEvents)
    for (let index = 0; index < eventCount; index++) {
      const event = normalizeEvent(source.events[index], map)
      if (event) eventsById.set(event.id, event)
    }
    events = [...eventsById.values()].sort(compareReplayEvents)
  }

  const recording: ReplayRecording = {
    revision: source.revision,
    authoritative: source.authoritative === true,
    mapId: source.mapId,
    tickMs,
    durationSeconds,
    blueNickname: cleanText(source.blueNickname, RUNTIME_VALIDATION_LIMITS.nicknameLength) ?? 'Синий',
    redNickname: cleanText(source.redNickname, RUNTIME_VALIDATION_LIMITS.nicknameLength) ?? 'Красный',
    frames,
  }
  if (typeof source.academyCommanderId==='string' && /^(friendly|enemy):[0-8]$/.test(source.academyCommanderId)) recording.academyCommanderId=source.academyCommanderId
  const behaviorProvenance=normalizeBehaviorProvenance(source.behaviorProvenance)
  if(source.tacticalExecution&&typeof source.tacticalExecution==='object')recording.tacticalExecution=source.tacticalExecution as import('../types').ReplayRecording['tacticalExecution']
  if(behaviorProvenance?.commander===recording.academyCommanderId){recording.behaviorProvenance=behaviorProvenance;recording.academySkillChecks=normalizeCareerSkillChecks(source.academySkillChecks)}
  const artillery = normalizeArtilleryMetrics(source.artillery)
  if (artillery) recording.artillery = artillery
  if (events !== undefined) recording.events = events
  if (protocolRevision != null) recording.protocolRevision = protocolRevision
  if (rulesRevision != null) recording.rulesRevision = rulesRevision
  if (source.logisticsRules === 1) recording.logisticsRules = 1
  else if(source.logisticsRules!==undefined)return null
  else if(frames.every(f=>f.logisticsRules===1))recording.logisticsRules=1
  if (source.terrainRules === 1 || source.terrainRules === 2) recording.terrainRules = source.terrainRules
  else {
    const versions = new Set(frames.map(f => f.terrainRules).filter(v => v !== undefined))
    if (versions.size === 1 && frames.every(f => f.terrainRules !== undefined)) recording.terrainRules = [...versions][0]
  }
  if (frames.some(f => f.terrainRules !== undefined && recording.terrainRules !== undefined && f.terrainRules !== recording.terrainRules)) return null
  if (isFieldRulesMode(source.fieldRules)) recording.fieldRules = source.fieldRules
  else if (source.fieldRules !== undefined) return null
  if (isMatchForces(source.forces)) recording.forces = {revision: 1, baseTroops: source.forces.baseTroops, reserve: source.forces.reserve}
  else if (source.forces !== undefined) return null
  // Sparse doctrinal field evidence: [col,row,side,stage] quadruples and stealth ids; bad samples are dropped.
  const evidence = recordValue(source.fieldEvidence), workLimits = [map.cols - 1, map.rows - 1, 1, 3]
  const samples = evidence?.revision === 1 && Array.isArray(evidence.samples) ? evidence.samples.slice(0, RUNTIME_VALIDATION_LIMITS.replayFrames).flatMap(raw => {
    const item = recordValue(raw), t = boundedNumber(item?.t, 0, durationSeconds + 1), works = item?.works, stealth = Array.isArray(item?.stealth) ? item.stealth.slice(0, 400).map(cleanIdentifier).filter((id): id is string => !!id) : []
    if (!item || t === null) return []
    const valid = Array.isArray(works) && works.length > 0 && works.length % 4 === 0 && works.length <= map.cols * map.rows * 8 && works.every((v, i) => Number.isInteger(v) && v >= +(i % 4 === 3) && v <= workLimits[i % 4])
    return [{ t, ...(valid ? { works: works as number[] } : {}), ...(stealth.length ? { stealth } : {}) } as FieldEvidenceSample]
  }).filter((x, i, all) => !i || x.t >= all[i - 1].t) : []
  if (samples.length) recording.fieldEvidence = { revision: 1, samples }
  // doctrineRules:1 plan per AI side; an invalid entry is dropped, not the replay.
  const intents = recordValue(source.aiIntent), aiIntent = intents ? Object.fromEntries((['blue', 'red'] as const).flatMap(side => validAiIntent(intents[side]) && intents[side].side === side ? [[side, intents[side]]] : [])) : {}
  if (Object.keys(aiIntent).length) recording.aiIntent = aiIntent
  // lessonRules:1 snapshot of the AI side; an invalid entry is dropped, not the replay.
  const lessons = recordValue(source.aiLessons)
  if (lessons && lessons.revision === 1 && (lessons.side === 'blue' || lessons.side === 'red') && typeof lessons.commander === 'string' && lessons.commander.length >= 1 && lessons.commander.length <= 120 && recordValue(lessons.before))
    recording.aiLessons = { revision: 1, side: lessons.side, commander: lessons.commander, before: normalizeLessonSnapshot(lessons.before), ...(validLessonsSchool(lessons.school) ? { school: normalizeLessonsSchool(lessons.school) } : {}) }
  if (mapRevision != null) recording.mapRevision = mapRevision

  const seed = boundedInteger(source.seed, 0, 0xffff_ffff)
  const startedAt = boundedInteger(source.startedAt, 0, RUNTIME_VALIDATION_LIMITS.timestamp)
  const finishedAt = boundedInteger(source.finishedAt, 0, RUNTIME_VALIDATION_LIMITS.timestamp)
  const recoveredFromSeconds = boundedNumber(source.recoveredFromSeconds, 0, durationSeconds)
  if (seed !== null) recording.seed = seed
  if (startedAt !== null) recording.startedAt = startedAt
  if (finishedAt !== null && (startedAt === null || finishedAt >= startedAt)) {
    recording.finishedAt = finishedAt
  }
  if (recoveredFromSeconds !== null && recoveredFromSeconds < durationSeconds) {
    recording.recoveredFromSeconds = recoveredFromSeconds
  }
  return recording
}
