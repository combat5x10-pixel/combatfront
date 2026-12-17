import { sameBattleScenario } from '../../scenario'
import {validBattleBudget,trainingReserve} from './battle-limits'
import { validBaseSupplyMemory } from '../../../../shared/base-supply.mjs'
import { validArtilleryCounters } from '../../artilleryMetrics'
import type { Side } from '../../types'
import { isSupportedMatchConfig } from '../../match'
import { getMapDefinition } from '../../maps/catalog'
import type { MapDefinition } from '../../maps/types'
import type { GameState } from './game-types'
import { experimental, isPosture } from './terrain-experiment'
import { FIELD_WORKS_CONFIG, fieldWorksEnabled } from './fortification'

export const SNAPSHOT_LIMITS = {
  tick: 10_000_000,
  seconds: 86_400,
  magnitude: 1_000_000_000,
  timestamp: 8_640_000_000_000_000,
  entitySequence: 10_000_000,
  identifierLength: 128,
  outposts: 512,
  columns: 2_048,
  projectiles: 4_096,
  pathCells: 400,
  contactIds: 1_024,
  damageNumbers: 4_096,
  combatFlashes: 4_096,
} as const

type UnknownRecord = Record<string, unknown>

const GAME_STATE_KEYS = new Set([
  'phase', 'time', 'gameTime', 'tick', 'mySide', 'match', 'blueBases', 'redBases',
  'blueArt', 'redArt', 'outposts', 'columns', 'projectiles', 'blueArtReload',
  'redArtReload', 'troopPercent', 'stats', 'winner', 'endReason', 'nextEntitySeq',
  'damageNumbers', 'combatFlashes', 'dragFrom', 'dragTo', 'dragPath',
  'dragPathBlocked', 'selectedBaseId', 'lastTap', 'fieldIntel', 'baseSupply', 'battleBudget', 'fieldWorks',
])
const BASE_KEYS = new Set(['id', 'side', 'x', 'y', 'troops', 'lastRegen', 'withdrawalLocked'])
const ARTILLERY_KEYS = new Set([
  'id', 'side', 'x', 'y', 'hp', 'moving', 'targetX', 'targetY', 'visible',
  'suppressed', 'redeployTimer', 'neutralizedBy', 'mobilityPath',
])
const OUTPOST_KEYS = new Set([
  'assaultMission', 'posture',
  'id', 'side', 'x', 'y', 'troops', 'level', 'range', 'size', 'ready',
  'buildTimer', 'buildDuration', 'connected', 'withdrawalLocked',
])
const COLUMN_KEYS = new Set([
  'assaultMission', 'posture',
  'id', 'side', 'x', 'y', 'tx', 'ty', 'troops', 'arrived', 'path', 'pathIndex',
  'terrainExposure', 'connected', 'engagement', 'disengagingFromContactIds',
  'disengagingFromOutpostIds',
])
const PROJECTILE_KEYS = new Set([
  'id', 'side', 'x', 'y', 'tx', 'ty', 'targetType', 'arrived', 'damage', 'evidence',
])
const STATS_KEYS = new Set([
  'enemyKilled', 'playerKilled', 'casualties', 'artShots', 'outpostsBuilt', 'gameStartTime', 'artillery',
])
const SIDE_NUMBER_KEYS = new Set(['blue', 'red'])
const GRID_CELL_KEYS = new Set(['col', 'row'])
const ENGAGEMENT_KEYS = new Set(['type', 'baseId'])
const DAMAGE_KEYS = new Set(['x', 'y', 'originX', 'originY', 'visibleTo', 'value', 'alpha'])
const FLASH_KEYS = new Set(['fromX', 'fromY', 'toX', 'toY', 'alpha'])
const LAST_TAP_KEYS = new Set(['col', 'row', 'time'])
const SIDES = new Set(['blue', 'red'])
const WINNERS = new Set(['blue', 'red', 'draw'])
const END_REASONS = new Set(['destroyed', 'captured', 'simultaneous', 'exhausted', 'abandoned', 'eliminated', 'time-limit'])
const PROJECTILE_TYPES = new Set(['artillery', 'base', 'outpost'])
const NEUTRALIZATION_TYPES = new Set(['shell', 'capture'])
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/

function isRecord(value: unknown): value is UnknownRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function hasOnlyKeys(value: UnknownRecord, allowed: ReadonlySet<string>): boolean {
  return Object.keys(value).every(key => allowed.has(key))
}

function isBoundedNumber(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === 'number'
    && Number.isFinite(value)
    && value >= minimum
    && value <= maximum
}

function isBoundedInteger(value: unknown, minimum: number, maximum: number): value is number {
  return Number.isSafeInteger(value) && isBoundedNumber(value, minimum, maximum)
}

function isIdentifier(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= SNAPSHOT_LIMITS.identifierLength
    && value.trim().length > 0
    && !CONTROL_CHARACTERS.test(value)
}

function isSide(value: unknown): value is Side {
  return typeof value === 'string' && SIDES.has(value)
}

function isOptionalBoolean(value: unknown): boolean {
  return value === undefined || typeof value === 'boolean'
}

function isNullableIdentifier(value: unknown): boolean {
  return value === undefined || value === null || isIdentifier(value)
}

function isMapPosition(value: unknown, maximum: number): value is number {
  return isBoundedNumber(value, 0, maximum)
}

function isGridCell(value: unknown, map: MapDefinition): boolean {
  return isRecord(value)
    && hasOnlyKeys(value, GRID_CELL_KEYS)
    && isBoundedInteger(value.col, 0, map.cols - 1)
    && isBoundedInteger(value.row, 0, map.rows - 1)
}

function isOptionalGridCell(value: unknown, map: MapDefinition): boolean {
  return value === undefined || value === null || isGridCell(value, map)
}

function isBoundedArray(
  value: unknown,
  maximum: number,
  validateItem: (item: unknown) => boolean,
): boolean {
  if (!Array.isArray(value) || value.length > maximum) return false
  for (let index = 0; index < value.length; index++) {
    if (!validateItem(value[index])) return false
  }
  return true
}

function isOptionalArray(
  value: unknown,
  maximum: number,
  validateItem: (item: unknown) => boolean,
): boolean {
  return value === undefined || value === null || isBoundedArray(value, maximum, validateItem)
}

function isBase(value: unknown, side: Side, map: MapDefinition): boolean {
  return isRecord(value)
    && hasOnlyKeys(value, BASE_KEYS)
    && isIdentifier(value.id)
    && value.side === side
    && isBoundedInteger(value.x, 0, map.cols - 1)
    && isBoundedInteger(value.y, 0, map.rows - 1)
    && isBoundedNumber(value.troops, 0, SNAPSHOT_LIMITS.magnitude)
    && isBoundedNumber(value.lastRegen, 0, SNAPSHOT_LIMITS.seconds)
    && isOptionalBoolean(value.withdrawalLocked)
}

function isBaseArray(value: unknown, side: Side, map: MapDefinition): boolean {
  return Array.isArray(value)
    && value.length === 4
    && isBoundedArray(value, 4, base => isBase(base, side, map))
}

function isArtillery(value: unknown, side: Side, map: MapDefinition): boolean {
  if (
    !isRecord(value)
    || !hasOnlyKeys(value, ARTILLERY_KEYS)
    || !isIdentifier(value.id)
    || value.side !== side
    || !isMapPosition(value.x, map.cols - 1)
    || !isMapPosition(value.y, map.rows - 1)
    || !isBoundedNumber(value.hp, 0, SNAPSHOT_LIMITS.magnitude)
    || typeof value.moving !== 'boolean'
    || typeof value.visible !== 'boolean'
    || typeof value.suppressed !== 'boolean'
    || !isBoundedNumber(value.redeployTimer, 0, SNAPSHOT_LIMITS.seconds)
    || !(value.neutralizedBy === undefined
      || value.neutralizedBy === null
      || NEUTRALIZATION_TYPES.has(String(value.neutralizedBy)))
  ) return false

  if (value.mobilityPath !== undefined && (!Array.isArray(value.mobilityPath) || value.mobilityPath.length > 50 || !value.mobilityPath.every((p: any) => p && Number.isInteger(p.col) && Number.isInteger(p.row) && p.col >= 0 && p.col < 10 && p.row >= 0 && p.row < 20))) return false
  const targetXPresent = value.targetX !== undefined && value.targetX !== null
  const targetYPresent = value.targetY !== undefined && value.targetY !== null
  if (targetXPresent !== targetYPresent) return false
  if (targetXPresent && (
    !isMapPosition(value.targetX, map.cols - 1)
    || !isMapPosition(value.targetY, map.rows - 1)
  )) return false
  return value.moving !== true || targetXPresent
}

function isOutpost(value: unknown, map: MapDefinition): boolean {
  return isRecord(value)
    && hasOnlyKeys(value, OUTPOST_KEYS)
    && (value.posture === undefined || isPosture(value.posture))
    && isAssaultMission(value.assaultMission, map, value.troops)
    && isIdentifier(value.id)
    && isSide(value.side)
    && isBoundedInteger(value.x, 0, map.cols - 1)
    && isBoundedInteger(value.y, 0, map.rows - 1)
    && isBoundedNumber(value.troops, 0, SNAPSHOT_LIMITS.magnitude)
    && isBoundedInteger(value.level, 1, 4)
    && isBoundedNumber(value.range, 1, 4)
    && isBoundedNumber(value.size, 1, 4)
    && typeof value.ready === 'boolean'
    && isBoundedNumber(value.buildTimer, -1, SNAPSHOT_LIMITS.seconds)
    && isBoundedNumber(value.buildDuration, 0, SNAPSHOT_LIMITS.seconds)
    && typeof value.connected === 'boolean'
    && isOptionalBoolean(value.withdrawalLocked)
}

function isAssaultMission(value: unknown, map: MapDefinition, troops:unknown): boolean {
  return value === undefined || isRecord(value)
    && hasOnlyKeys(value,new Set(['orderAt','target','troops','mode']))
    && (value.mode===undefined||value.mode==='breakthrough'||value.mode==='assault')
    && isBoundedNumber(value.orderAt,0,SNAPSHOT_LIMITS.seconds)
    && isBoundedNumber(value.troops,0,SNAPSHOT_LIMITS.magnitude)
    && typeof troops==='number' && value.troops<=troops+1e-6
    && isGridCell(value.target,map)
}

function isStringArray(value: unknown, maximum: number): boolean {
  return isBoundedArray(value, maximum, isIdentifier)
}

function isOptionalStringArray(value: unknown, maximum: number): boolean {
  return value === undefined || value === null || isStringArray(value, maximum)
}

function isEngagement(value: unknown): boolean {
  return value === undefined
    || value === null
    || (isRecord(value)
      && hasOnlyKeys(value, ENGAGEMENT_KEYS)
      && value.type === 'base'
      && isIdentifier(value.baseId))
}

function isColumn(value: unknown, map: MapDefinition): boolean {
  return isRecord(value)
    && hasOnlyKeys(value, COLUMN_KEYS)
    && (value.posture === undefined || isPosture(value.posture))
    && isAssaultMission(value.assaultMission, map, value.troops)
    && isIdentifier(value.id)
    && isSide(value.side)
    && isMapPosition(value.x, map.cols - 1)
    && isMapPosition(value.y, map.rows - 1)
    && isBoundedInteger(value.tx, 0, map.cols - 1)
    && isBoundedInteger(value.ty, 0, map.rows - 1)
    && isBoundedNumber(value.troops, 0, SNAPSHOT_LIMITS.magnitude)
    && typeof value.arrived === 'boolean'
    && isOptionalArray(value.path, SNAPSHOT_LIMITS.pathCells, cell => isGridCell(cell, map))
    && isBoundedInteger(value.pathIndex, 0, SNAPSHOT_LIMITS.pathCells + 1)
    && (value.terrainExposure === undefined
      || isBoundedNumber(value.terrainExposure, 0, 100))
    && isOptionalBoolean(value.connected)
    && isEngagement(value.engagement)
    && isOptionalStringArray(value.disengagingFromContactIds, SNAPSHOT_LIMITS.contactIds)
    && isOptionalStringArray(value.disengagingFromOutpostIds, SNAPSHOT_LIMITS.contactIds)
}

function isProjectile(value: unknown, map: MapDefinition): boolean {
  return isRecord(value)
    && hasOnlyKeys(value, PROJECTILE_KEYS)
    && (value.evidence === undefined || typeof value.evidence === 'string' && value.evidence.length <= 240)
    && isIdentifier(value.id)
    && isSide(value.side)
    && isMapPosition(value.x, map.cols - 1)
    && isMapPosition(value.y, map.rows - 1)
    && isBoundedInteger(value.tx, 0, map.cols - 1)
    && isBoundedInteger(value.ty, 0, map.rows - 1)
    && typeof value.targetType === 'string'
    && PROJECTILE_TYPES.has(value.targetType)
    && typeof value.arrived === 'boolean'
    && isBoundedNumber(value.damage, 0, SNAPSHOT_LIMITS.magnitude)
}

function isStats(value: unknown): boolean {
  if (!isRecord(value) || !hasOnlyKeys(value, STATS_KEYS) || !isRecord(value.casualties)) return false
  return (value.artillery === undefined || validArtilleryCounters(value.artillery))
    && hasOnlyKeys(value.casualties, SIDE_NUMBER_KEYS)
    && isBoundedInteger(value.enemyKilled, 0, SNAPSHOT_LIMITS.magnitude)
    && isBoundedInteger(value.playerKilled, 0, SNAPSHOT_LIMITS.magnitude)
    && isBoundedNumber(value.casualties.blue, 0, SNAPSHOT_LIMITS.magnitude)
    && isBoundedNumber(value.casualties.red, 0, SNAPSHOT_LIMITS.magnitude)
    && isBoundedInteger(value.artShots, 0, SNAPSHOT_LIMITS.magnitude)
    && isBoundedInteger(value.outpostsBuilt, 0, SNAPSHOT_LIMITS.magnitude)
    && isBoundedInteger(value.gameStartTime, 0, SNAPSHOT_LIMITS.timestamp)
}

function isSideSequences(value: unknown): boolean {
  return isRecord(value)
    && hasOnlyKeys(value, SIDE_NUMBER_KEYS)
    && isBoundedInteger(value.blue, 0, SNAPSHOT_LIMITS.entitySequence)
    && isBoundedInteger(value.red, 0, SNAPSHOT_LIMITS.entitySequence)
}

function isDamageNumber(value: unknown, map: MapDefinition): boolean {
  if (!isRecord(value) || !hasOnlyKeys(value, DAMAGE_KEYS)) return false
  const visibleTo = value.visibleTo
  return isBoundedNumber(value.x, -2, map.cols + 1)
    && isBoundedNumber(value.y, -2, map.rows + 1)
    && (value.originX === undefined || isMapPosition(value.originX, map.cols - 1))
    && (value.originY === undefined || isMapPosition(value.originY, map.rows - 1))
    && (visibleTo === undefined || visibleTo === null
      || isBoundedArray(visibleTo, 2, isSide))
    && isBoundedNumber(value.value, 0, SNAPSHOT_LIMITS.magnitude)
    && isBoundedNumber(value.alpha, 0, 1)
}

function isCombatFlash(value: unknown, map: MapDefinition): boolean {
  return isRecord(value)
    && hasOnlyKeys(value, FLASH_KEYS)
    && isMapPosition(value.fromX, map.cols - 1)
    && isMapPosition(value.fromY, map.rows - 1)
    && isMapPosition(value.toX, map.cols - 1)
    && isMapPosition(value.toY, map.rows - 1)
    && isBoundedNumber(value.alpha, 0, 1)
}

function isLastTap(value: unknown, map: MapDefinition): boolean {
  return value === undefined
    || value === null
    || (isRecord(value)
      && hasOnlyKeys(value, LAST_TAP_KEYS)
      && isBoundedInteger(value.col, 0, map.cols - 1)
      && isBoundedInteger(value.row, 0, map.rows - 1)
      && isBoundedNumber(value.time, 0, SNAPSHOT_LIMITS.seconds))
}

const INTEL_KEYS=new Set(['revision','lastScan','contacts','pending','tracks','signatures','revealed','selectedId','orderPosture'])
const CONTACT_KEYS=new Set(['side','key','observerId','x','y','kind','estimate','confidence','observedAt','deliveredAt'])
const TRACK_KEYS=new Set(['side','key','observerId','progress','lastAt'])
const SIGNATURE_KEYS=new Set(['key','until','reason'])
export function isValidFieldIntel(value:unknown,map:MapDefinition):boolean{
  const seconds=(v:unknown)=>isBoundedNumber(v,0,SNAPSHOT_LIMITS.seconds+60)
  const contact=(c:unknown)=>isRecord(c)&&hasOnlyKeys(c,CONTACT_KEYS)&&isSide(c.side)&&isIdentifier(c.key)&&isIdentifier(c.observerId)
    &&isBoundedInteger(c.x,0,map.cols-1)&&isBoundedInteger(c.y,0,map.rows-1)
    &&(c.kind==='troops'||c.kind==='artillery')&&(c.confidence==='suspected'||c.confidence==='confirmed')
    &&isBoundedNumber(c.estimate,0,SNAPSHOT_LIMITS.magnitude)&&seconds(c.observedAt)&&seconds(c.deliveredAt)
    &&(c.deliveredAt as number)>=(c.observedAt as number)
  return isRecord(value)&&hasOnlyKeys(value,INTEL_KEYS)&&value.revision===1&&seconds(value.lastScan)
    &&isNullableIdentifier(value.selectedId)&&isPosture(value.orderPosture)
    &&isOptionalArray(value.contacts,1024,contact)&&isOptionalArray(value.pending,1024,contact)
    &&isOptionalArray(value.tracks,4096,t=>isRecord(t)&&hasOnlyKeys(t,TRACK_KEYS)&&isSide(t.side)&&isIdentifier(t.key)&&isIdentifier(t.observerId)&&isBoundedNumber(t.progress,0,2)&&seconds(t.lastAt))
    &&(value.revealed===undefined||isBoundedArray(value.revealed,4096,r=>isRecord(r)&&hasOnlyKeys(r,new Set(['key','x','y']))&&isIdentifier(r.key)&&isBoundedInteger(r.x,0,map.cols-1)&&isBoundedInteger(r.y,0,map.rows-1)))
    &&isOptionalArray(value.signatures,4096,t=>isRecord(t)&&hasOnlyKeys(t,SIGNATURE_KEYS)&&isIdentifier(t.key)&&seconds(t.until)&&(t.reason===undefined||t.reason==='attacked'))
}

const FIELD_WORKS_KEYS=new Set(['revision','cells','orders'])
const FORTIFIED_CELL_KEYS=new Set(['col','row','side','value'])
const DELAYED_ORDER_KEYS=new Set(['due','side','fromX','fromY','toX','toY','percentage','columnId','exactTroops','forbidden','posture'])
/** Realtime Database may drop empty arrays; absence of cells/orders means empty. */
export function isValidFieldWorks(value:unknown,map:MapDefinition):boolean{
  const col=(v:unknown)=>isBoundedInteger(v,0,map.cols-1),row=(v:unknown)=>isBoundedInteger(v,0,map.rows-1)
  return isRecord(value)&&hasOnlyKeys(value,FIELD_WORKS_KEYS)&&(value.revision===1||value.revision===2)
    &&isOptionalArray(value.cells,map.cols*map.rows,c=>isRecord(c)&&hasOnlyKeys(c,FORTIFIED_CELL_KEYS)&&col(c.col)&&row(c.row)&&isSide(c.side)&&isBoundedNumber(c.value,0,FIELD_WORKS_CONFIG.max)&&(c.value as number)>0)
    &&isOptionalArray(value.orders,1024,o=>isRecord(o)&&hasOnlyKeys(o,DELAYED_ORDER_KEYS)&&isBoundedNumber(o.due,0,SNAPSHOT_LIMITS.seconds+60)&&isSide(o.side)
      &&col(o.fromX)&&row(o.fromY)&&col(o.toX)&&row(o.toY)&&isBoundedNumber(o.percentage,0,100)&&isIdentifier(o.columnId)
      &&(o.exactTroops===undefined||isBoundedInteger(o.exactTroops,1,SNAPSHOT_LIMITS.magnitude))
      &&(o.forbidden===undefined||isStringArray(o.forbidden,map.cols*map.rows))&&(o.posture===undefined||isPosture(o.posture)))
}

/** Validate an untrusted wire snapshot without cloning or mutating it. */
export function isValidGameSnapshot(value: unknown, campaign = false): boolean {
  if (!isRecord(value) || !hasOnlyKeys(value, GAME_STATE_KEYS)) return false
  if (!isSupportedMatchConfig(value.match)) return false
  const map = getMapDefinition(value.match.mapId)
  const mobility = value.match.artilleryMobility
  if ([value.blueArt,value.redArt].some((gun:any)=>gun?.mobilityPath!==undefined&&mobility!==1 || mobility===1&&gun?.moving&&(!gun.mobilityPath?.length||gun.mobilityPath.at(-1).col!==gun.targetX||gun.mobilityPath.at(-1).row!==gun.targetY))) return false
  if (value.endReason === 'eliminated' && value.match.scenario?.objective !== 'eliminate'
    || value.endReason === 'time-limit' && value.match.scenario?.objective !== 'timed') return false
  if(value.match.battleLimits===1 || value.match.scenario ? !validBattleBudget(value.battleBudget,value.match.scenario,trainingReserve(value.match)) : value.battleBudget!==undefined)return false
  if(value.baseSupply!==undefined&&(value.match.logisticsRules!==1||!validBaseSupplyMemory(value.baseSupply,value.blueBases,value.redBases,value.time)))return false
  if((value.match.terrainRules===1||value.match.terrainRules===2) ? !isValidFieldIntel(value.fieldIntel,map) : value.fieldIntel!==undefined)return false
  if(fieldWorksEnabled(value.match) ? !isValidFieldWorks(value.fieldWorks,map) : value.fieldWorks!==undefined)return false
  if (
    (value.phase !== 'playing' && value.phase !== 'ended')
    || !isBoundedNumber(value.time, 0, SNAPSHOT_LIMITS.seconds)
    || !isBoundedNumber(value.gameTime, 0, SNAPSHOT_LIMITS.seconds)
    || !isBoundedInteger(value.tick, 0, SNAPSHOT_LIMITS.tick)
    || !isSide(value.mySide)
    || !isBaseArray(value.blueBases, 'blue', map)
    || !(campaign && Array.isArray(value.redBases) && value.redBases.length === 0
      || isBaseArray(value.redBases, 'red', map))
    || !isArtillery(value.blueArt, 'blue', map)
    || !isArtillery(value.redArt, 'red', map)
    || !isOptionalArray(value.outposts, SNAPSHOT_LIMITS.outposts, item => isOutpost(item, map))
    || !isOptionalArray(value.columns, SNAPSHOT_LIMITS.columns, item => isColumn(item, map))
    || !isOptionalArray(value.projectiles, SNAPSHOT_LIMITS.projectiles, item => isProjectile(item, map))
    || !isBoundedNumber(value.blueArtReload, 0, SNAPSHOT_LIMITS.seconds)
    || !isBoundedNumber(value.redArtReload, 0, SNAPSHOT_LIMITS.seconds)
    || ![25, 50, 75, 100].includes(value.troopPercent as number)
    || !isStats(value.stats)
    || !(value.winner === undefined || value.winner === null
      || (typeof value.winner === 'string' && WINNERS.has(value.winner)))
    || !(value.endReason === undefined || value.endReason === null
      || (typeof value.endReason === 'string' && END_REASONS.has(value.endReason)))
    || !isSideSequences(value.nextEntitySeq)
    || !isOptionalArray(
      value.damageNumbers,
      SNAPSHOT_LIMITS.damageNumbers,
      item => isDamageNumber(item, map),
    )
    || !isOptionalArray(
      value.combatFlashes,
      SNAPSHOT_LIMITS.combatFlashes,
      item => isCombatFlash(item, map),
    )
    || !isOptionalGridCell(value.dragFrom, map)
    || !isOptionalGridCell(value.dragTo, map)
    || !isOptionalArray(value.dragPath, SNAPSHOT_LIMITS.pathCells, cell => isGridCell(cell, map))
    || typeof value.dragPathBlocked !== 'boolean'
    || !isNullableIdentifier(value.selectedBaseId)
    || !isLastTap(value.lastTap, map)
  ) return false
  return true
}

export function createGameSnapshot(state: GameState): GameState {
  const snapshot = structuredClone(state)
  snapshot.mySide = 'blue'
  snapshot.troopPercent = 100
  snapshot.damageNumbers = []
  snapshot.combatFlashes = []
  snapshot.dragFrom = null
  snapshot.dragTo = null
  snapshot.dragPath = null
  snapshot.dragPathBlocked = false
  snapshot.selectedBaseId = null
  snapshot.lastTap = null
  if(snapshot.fieldIntel){snapshot.fieldIntel.selectedId=null;snapshot.fieldIntel.orderPosture='normal'}
  return snapshot
}

export function hydrateGameSnapshot(target: GameState, value: unknown, side: Side, campaign = false): boolean {
  if (!isValidGameSnapshot(value, campaign)) return false
  const savedMatch = (value as GameState).match
  if ((target.match.scenario || savedMatch.scenario)
    && (target.match.seed !== savedMatch.seed || !sameBattleScenario(target.match.scenario,savedMatch.scenario))) return false
  let snapshot: GameState
  try {
    snapshot = structuredClone(value as GameState)
  } catch {
    return false
  }

  // Realtime Database omits null-valued children and can collapse empty
  // arrays. Restore the canonical shape before the simulation sees it.
  if(snapshot.fieldIntel){
    const intel=snapshot.fieldIntel
    intel.contacts??=[];intel.pending??=[];intel.tracks??=[];intel.signatures??=[];intel.selectedId??=null
  }
  if(snapshot.fieldWorks){snapshot.fieldWorks.cells??=[];snapshot.fieldWorks.orders??=[]}
  if(snapshot.baseSupply){
    snapshot.baseSupply.sides??={}
    for(const side of ['blue','red'] as const)if(snapshot.baseSupply.sides[side])snapshot.baseSupply.sides[side]!.credit??={}
  }
  snapshot.outposts = Array.isArray(snapshot.outposts) ? snapshot.outposts : []
  snapshot.columns = Array.isArray(snapshot.columns) ? snapshot.columns : []
  snapshot.projectiles = Array.isArray(snapshot.projectiles) ? snapshot.projectiles : []
  snapshot.damageNumbers = Array.isArray(snapshot.damageNumbers) ? snapshot.damageNumbers : []
  snapshot.combatFlashes = Array.isArray(snapshot.combatFlashes) ? snapshot.combatFlashes : []
  snapshot.winner ??= null
  snapshot.endReason ??= null
  snapshot.dragFrom ??= null
  snapshot.dragTo ??= null
  snapshot.dragPath ??= null
  snapshot.selectedBaseId ??= null
  snapshot.lastTap ??= null
  snapshot.stats ??= {
    enemyKilled: 0,
    playerKilled: 0,
    casualties: { blue: 0, red: 0 },
    artShots: 0,
    outpostsBuilt: 0,
    gameStartTime: Date.now(),
  }
  snapshot.stats.casualties ??= { blue: 0, red: 0 }
  for (const artillery of [snapshot.blueArt, snapshot.redArt]) {
    artillery.targetX ??= null
    artillery.targetY ??= null
    artillery.neutralizedBy ??= null
  }
  for (const column of snapshot.columns) {
    column.path = Array.isArray(column.path) ? column.path : []
    column.engagement ??= null
    column.terrainExposure ??= 1
    column.connected ??= false
    const legacyContacts = (column as unknown as { disengagingFromOutpostIds?: unknown }).disengagingFromOutpostIds
    column.disengagingFromContactIds = Array.isArray(column.disengagingFromContactIds)
      ? column.disengagingFromContactIds
      : Array.isArray(legacyContacts)
        ? legacyContacts.filter((id): id is string => typeof id === 'string').map(id => `outpost:${id}`)
        : []
  }
  for (const base of [...snapshot.blueBases, ...snapshot.redBases]) base.withdrawalLocked ??= false
  for (const outpost of snapshot.outposts) outpost.withdrawalLocked ??= false
  for (const damage of snapshot.damageNumbers) {
    damage.originX ??= damage.x
    damage.originY ??= damage.y
    damage.visibleTo = Array.isArray(damage.visibleTo) ? damage.visibleTo : []
  }

  // Old remote schemas omit metrics. Preserve what this viewer has already
  // observed across forward checkpoints, but mark incomplete coverage rather
  // than resetting the live counters or pretending a network gap was measured.
  if (!snapshot.stats.artillery && target.stats.artillery && target.tick > 0
      && snapshot.tick >= target.tick && snapshot.match.seed === target.match.seed
      && snapshot.match.mapId === target.match.mapId) {
    snapshot.stats.artillery = structuredClone(target.stats.artillery)
    const knownProjectiles = new Set(target.projectiles.map(projectile => projectile.id))
    for (const projectile of snapshot.projectiles) {
      if (!knownProjectiles.has(projectile.id)) snapshot.stats.artillery[projectile.side].shotsFired++
    }
    for (const side of ['blue', 'red'] as const) {
      snapshot.stats.artillery[side].partial = true
      snapshot.stats.artillery[side].readyStreakSeconds = 0
    }
  }

  const local = {
    fieldSelected: target.fieldIntel?.selectedId,
    fieldPosture: target.fieldIntel?.orderPosture,
    troopPercent: target.troopPercent,
    damageNumbers: target.damageNumbers,
    combatFlashes: target.combatFlashes,
    dragFrom: target.dragFrom,
    dragTo: target.dragTo,
    dragPath: target.dragPath,
    dragPathBlocked: target.dragPathBlocked,
    selectedBaseId: target.selectedBaseId,
    lastTap: target.lastTap,
  }
  Object.assign(target, snapshot)
  if(snapshot.baseSupply===undefined)delete target.baseSupply
  if(snapshot.battleBudget===undefined)delete target.battleBudget
  if(snapshot.fieldIntel===undefined)delete target.fieldIntel
  if(snapshot.fieldWorks===undefined)delete target.fieldWorks
  target.mySide = side
  target.troopPercent = local.troopPercent
  target.damageNumbers = local.damageNumbers
  target.combatFlashes = local.combatFlashes
  target.dragFrom = local.dragFrom
  target.dragTo = local.dragTo
  target.dragPath = local.dragPath
  target.dragPathBlocked = local.dragPathBlocked
  target.selectedBaseId = local.selectedBaseId
  target.lastTap = local.lastTap
  if(experimental(target)&&target.fieldIntel){target.fieldIntel.selectedId=local.fieldSelected??null;target.fieldIntel.orderPosture=local.fieldPosture??'normal'}
  return true
}
