import type {GridCell} from '../../types'
import {brigadeGunPath} from './artillery-mobility'
import {reinforcementRemaining,accountReinforcements,exhaustedGroundBattle} from './battle-limits'
import { emitTerrainEffect, hasTerrainObserver } from './terrain-events'
import { emitArtilleryImpact } from './artillery-events'
import { advanceBaseSupply, hasSupplyRules } from './base-supply'
import { artilleryCounters } from '../../artilleryMetrics'
import { markAttacked, markEncounter, transferObserver, experimental, fieldTraversal, fieldPath, FIELD_SPEED, GUN_FIELD_SPEED, updateFieldIntel, concealedSmallGroup, knownForce, canEngage, engagementRadius, fieldForces, markFiring, shotEvidence, isPosture, type Posture } from './terrain-experiment'
import { emitTroopEvent } from './troop-events'
import { FIELD_WORKS_CONFIG, cellDetection, detectionRange, engagementRevealed, fieldRevision2, deployNeedsDelay, fieldWorksActive, fortifiedCover, inJammedZone, jammers, linkThroughJam, linksActive, shellHitsFortification, updateFortification } from './fortification'
import { getMapCell } from '../../maps/terrain'
import { getMapDefinition } from '../../maps/catalog'
import type { MapId } from '../../maps/types'
import { GRID, CONFIG, BRIGADE_ARTILLERY_FLANK_DEPTH } from './config'
import {
  calculateBaseDefenseExchange,
  getBaseDefenseRing,
  getBaseFireCoefficient,
  type BaseDefenseRing,
} from './base-defense'
import { findPath } from '../../maps/pathfinding'
import {
  getArtilleryDamageTakenMultiplier,
  getCommunicationRangeModifier,
  getConstructionTimeMultiplier,
  getDirectDamageTakenMultiplier,
  getHeightAttackMultiplier,
  getObservationRangeBonus,
  getTraversalInfo,
  hasLineOfSight,
  explainLineOfSight,
} from '../../maps/terrain'
import { deterministicHash } from '../../deterministic'
import { troopsToTier } from './unit-tier'
import type {
  GameState,
  Side,
  Base,
  Column,
  Outpost,
  Projectile,
  DamageNumber,
  CombatFlash,
  Artillery,
} from './game-types'

interface TroopTarget {
  id: string
  side: Side
  troops: number
  assaultMission?: { troops: number }
}

function applyTroopDamage(state: GameState, target: TroopTarget, damage: number): number {
  if (!Number.isFinite(damage) || damage <= 0 || target.troops <= 0) return 0
  const before = target.troops
  const remaining = Math.max(0, before - damage)
  target.troops = remaining < 1 ? 0 : remaining
  const actual = before - target.troops
  if (target.assaultMission) target.assaultMission.troops *= target.troops / before
  emitTroopEvent(state, {type: 'loss', id: target.id, before, after: target.troops})
  state.stats.casualties[target.side] = (state.stats.casualties[target.side] || 0) + actual
  return actual
}

/** Direct-fire rejection is distinct from inability to observe or target cover. */
function directFireLineOfSight(state: GameState, source: {id:string;side:Side;x:number;y:number}, target: {id:string;x:number;y:number}): boolean {
  const from={col:Math.round(source.x),row:Math.round(source.y)},to={col:Math.round(target.x),row:Math.round(target.y)}
  const visible=hasLineOfSight(state.match.mapId,from,to,state.match.terrainRules)
  if (!visible && state.match.terrainRules===2 && hasTerrainObserver(state)) {
    const ray=explainLineOfSight(state.match.mapId,from,to,2)
    emitTerrainEffect(state,{side:source.side,sourceId:source.id,targetId:target.id,from,to,
      terrain:{kind:'blocked',terrainRules:2,cover:1,height:1,exposure:1,rawDamage:0,adjustedDamage:0,
        ...(ray.blocker?{blocker:{col:ray.blocker.col,row:ray.blocker.row}}:{})}})
  }
  return visible
}

function recordDirectTerrain(state:GameState,source:{id:string;side:Side;x:number;y:number},target:{id:string;x:number;y:number},rawDamage:number,cover:number,height:number,exposure=1,actualDamage?:number):void {
  if(state.match.terrainRules!==2||!hasTerrainObserver(state))return
  emitTerrainEffect(state,{side:source.side,sourceId:source.id,targetId:target.id,
    from:{col:Math.round(source.x),row:Math.round(source.y)},to:{col:Math.round(target.x),row:Math.round(target.y)},
    terrain:{kind:'direct',terrainRules:2,cover,height,exposure,rawDamage,adjustedDamage:rawDamage*cover*height*exposure,
      ...(actualDamage===undefined?{}:{actualDamage})}})
}

// ─── Public actions (called from input handlers) ──────────────────────────────

export interface DeployResult {
  troops: number
  percentage: number
  retainedTroops: number
  disengaging: boolean
}

function nextEntityId(state: GameState, side: Side, kind: string): string {
  state.nextEntitySeq[side]++
  return `${side}:${kind}:${state.nextEntitySeq[side]}`
}

export function deployTroops(
  state: GameState,
  sourceX: number,
  sourceY: number,
  targetCol: number,
  targetRow: number,
  side: Side = state.mySide,
  percentage: number = state.troopPercent,
  columnId?: string,
  exactTroops?: number,
  forbiddenCells?: ReadonlySet<string>,
  posture?: Posture,
  /** Internal: a delayed order released by the command-link queue. */
  fromQueue = false,
): DeployResult | null {
  if (!isGridCell(sourceX, sourceY) || !isGridCell(targetCol, targetRow)) return null
  if (sourceX === targetCol && sourceY === targetRow && (!experimental(state) || !isPosture(posture))) return null
  if (getBaseAt(state, targetCol, targetRow)) return null

  const bases = side === 'blue' ? state.blueBases : state.redBases
  const base = bases.find(item => item.x === sourceX && item.y === sourceY)
  const outpost = state.outposts.find(
    item => item.side === side && item.x === sourceX && item.y === sourceY,
  )
  const source = base ?? outpost
  if (!source) return null
  if (experimental(state) && sourceX === targetCol && sourceY === targetRow && outpost) {
    // Retired mode commands from saved input streams are harmless no-ops.
    return {troops: 0, percentage: 100, retainedTroops: outpost.troops, disengaging: false}
  }

  if (exactTroops !== undefined && (!Number.isInteger(exactTroops) || exactTroops < 1)) return null
  const safePercentage = exactTroops === undefined
    ? Math.max(1, Math.min(100, Math.round(percentage)))
    : Math.min(100, exactTroops / Math.max(1, source.troops) * 100)
  const orderedTroops = exactTroops === undefined
    ? Math.floor(source.troops * (safePercentage / 100))
    : Math.min(exactTroops, Math.floor(source.troops))
  if (orderedTroops <= 0) return null

  // Field links: an order from/to a post without a command link reaches it late.
  // Both humans and the AI pass here; the queue lives in the simulated state.
  if (!fromQueue && linksActive(state) && deployNeedsDelay(state, side, outpost, targetCol, targetRow)) {
    // Revision 2: the same order repeated while the first is still on its way
    // is one order (the sender cannot see it arrive; it must not run twice).
    const pending = fieldRevision2(state) && state.fieldWorks!.orders.some(order => order.side === side
      && order.fromX === sourceX && order.fromY === sourceY && order.toX === targetCol && order.toY === targetRow
      && order.percentage === safePercentage && order.exactTroops === exactTroops)
    if (!pending) state.fieldWorks!.orders.push({
      due: state.time + FIELD_WORKS_CONFIG.linkDelaySeconds, side, fromX: sourceX, fromY: sourceY, toX: targetCol, toY: targetRow,
      percentage: safePercentage, columnId: columnId ?? nextEntityId(state, side, 'column'),
      ...(exactTroops !== undefined ? { exactTroops } : {}),
      ...(forbiddenCells && forbiddenCells.size ? { forbidden: [...forbiddenCells].sort() } : {}),
      ...(posture !== undefined ? { posture } : {}),
    })
    return { troops: orderedTroops, percentage: safePercentage, retainedTroops: source.troops - orderedTroops, disengaging: false }
  }

  const contactIds = getGroundContactIds(state, source)
  const engaged = contactIds.length > 0
  if (engaged && safePercentage === 100) return null
  if (engaged && source.withdrawalLocked) return null
  const blockedContactCells = new Set(contactIds.flatMap(id => {
    const contact = resolveGroundContact(state, id)
    return contact ? [`${Math.round(contact.x)},${Math.round(contact.y)}`] : []
  }))
  for (const cell of forbiddenCells ?? []) blockedContactCells.add(cell)
  const path = experimental(state) ? fieldPath(state.match.mapId, {col:sourceX,row:sourceY}, {col:targetCol,row:targetRow}, orderedTroops, blockedContactCells) : findPath(
    state.match.mapId,
    { col: sourceX, row: sourceY },
    { col: targetCol, row: targetRow },
    blockedContactCells,
  )
  if (!path || path.length < 2) return null

  const deployedColumnId = columnId ?? nextEntityId(state, side, 'column')
  emitTroopEvent(state, {type: 'transfer', fromId: source.id, toId: deployedColumnId, troops: orderedTroops, sourceBefore: source.troops})
  if (outpost?.assaultMission) outpost.assaultMission.troops *= (source.troops-orderedTroops)/source.troops
  source.troops -= orderedTroops
  if (engaged) source.withdrawalLocked = true
  if (outpost && source.troops < 1) {
    // A voluntary 100% evacuation is not a destroyed outpost.
    applyTroopDamage(state,source,source.troops)
    state.outposts = state.outposts.filter(item => item !== outpost)
  }
  state.columns.push({
    id: deployedColumnId,
    side,
    x: source.x,
    y: source.y,
    tx: targetCol,
    ty: targetRow,
    troops: orderedTroops,
    arrived: false,
    path,
    pathIndex: 1,
    terrainExposure: 1,
    connected: base ? true : !!outpost?.connected,
    engagement: null,
    disengagingFromContactIds: contactIds,
  })
  return {
    troops: orderedTroops,
    percentage: safePercentage,
    retainedTroops: source.troops,
    disengaging: engaged,
  }
}

export function fireArtillery(
  state: GameState,
  side: Side,
  targetCol: number,
  targetRow: number,
  projectileId?: string,
): boolean {
  if (!isGridCell(targetCol, targetRow)) return false
  const art = side === 'blue' ? state.blueArt : state.redArt
  const artReload = side === 'blue' ? state.blueArtReload : state.redArtReload
  const targetType = resolveArtilleryTargetType(state, side, targetCol, targetRow)
  if (
    artReload > 0
    || art.moving
    || art.suppressed
    || art.redeployTimer > 0
    || art.hp <= 0
  ) return false

  // Coordinate fire works outside ground observation. Fog controls what the
  // player sees, while the shell hits only what is in the cell on arrival.
  const metric = artilleryCounters(state)[side]
  const id = projectileId ?? nextEntityId(state, side, 'projectile')
  markFiring(state,art)

  state.projectiles.push({
    id,
    side,
    x: art.x,
    y: art.y,
    tx: targetCol,
    ty: targetRow,
    targetType,
    ...(experimental(state) ? {evidence: shotEvidence(state, side, targetCol, targetRow)} : {}),
    arrived: false,
    damage: CONFIG.artilleryDamageMin + deterministicHash(state.match.seed, id, 'artillery-damage') % CONFIG.artilleryDamageSpread,
  })

  if (side === 'blue') state.blueArtReload = CONFIG.artilleryReload
  else state.redArtReload = CONFIG.artilleryReload
  state.stats.artShots++
  metric.shotsFired++
  metric.readyStreakSeconds = 0
  return true
}

export function isArtilleryMoveCell(side: Side, targetCol: number, targetRow: number, mapId: MapId = 'flat-v1', mobilityRules: 0 | 1 = 1): boolean {
  if (!isGridCell(targetCol, targetRow)) return false
  if (mapId.startsWith('brigade-') && !mobilityRules) return targetCol >= 2 && targetCol <= 7 && targetRow === (side === 'blue' ? 19 : 0) && getMapCell(mapId,targetCol,targetRow).layers.passable
  const rearRow = side === 'blue' ? GRID.rows - 1 : 0
  const depth = mapId.startsWith('brigade-') && mobilityRules ? BRIGADE_ARTILLERY_FLANK_DEPTH : CONFIG.artilleryFlankDepth
  const forwardRow = side === 'blue' ? rearRow - depth : depth
  const insideDepth = side === 'blue'
    ? targetRow >= forwardRow && targetRow <= rearRow
    : targetRow >= rearRow && targetRow <= forwardRow
  const [left, right] = getMapDefinition(mapId).artilleryFlankCols ?? [0, GRID.cols - 1]
  if (mapId.startsWith('brigade-') && !getMapCell(mapId, targetCol, targetRow).layers.passable) return false
  return insideDepth && targetCol >= left && targetCol <= right && (
    targetRow === rearRow || targetCol === left || targetCol === right
  )
}

export function moveArtillery(
  state: GameState,
  side: Side,
  targetCol: number,
  targetRow: number,
): boolean {
  if (!isArtilleryMoveCell(side, targetCol, targetRow, state.match.mapId, state.match.artilleryMobility ?? 0)) return false
  const art = side === 'blue' ? state.blueArt : state.redArt
  if(state.match.mapId.startsWith('brigade-') && !state.match.artilleryMobility){const bases=side==='blue'?state.blueBases:state.redBases;if(targetCol<Math.min(...bases.map(b=>b.x))||targetCol>Math.max(...bases.map(b=>b.x)))return false}
  // Commands can arrive between ticks, before the cached suppression is updated.
  if (hasArtilleryGroundContact(state, art)) {
    art.suppressed = true
    stopArtilleryMovement(art)
    return false
  }
  if (art.hp <= 0 || (!state.match.artilleryMobility && (art.suppressed || art.redeployTimer > 0))) return false
  if (Math.abs(art.x - targetCol) < 0.08 && Math.abs(art.y - targetRow) < 0.08) return false
  let mobilityPath: GridCell[] | null = null
  if (state.match.artilleryMobility) {
    mobilityPath = brigadeGunPath(state.match.mapId, art, {col:targetCol,row:targetRow})
    if (!mobilityPath?.length) return false
  } else if (experimental(state) || getMapDefinition(state.match.mapId).revision >= 4) {
    let start: Point = art
    for (const end of getArtilleryRoute(art, targetCol, targetRow)) {
      const steps = Math.max(1, Math.ceil(Math.hypot(end.x-start.x, end.y-start.y)*4))
      let previous = {col:Math.round(start.x), row:Math.round(start.y)}
      for (let i=1; i<=steps; i++) {
        const next = {col:Math.round(start.x+(end.x-start.x)*i/steps), row:Math.round(start.y+(end.y-start.y)*i/steps)}
        if ((next.col !== previous.col || next.row !== previous.row) && !getTraversalInfo(state.match.mapId, previous, next).passable) return false
        previous = next
      }
      start = end
    }
  }
  if (mobilityPath) art.mobilityPath = mobilityPath
  art.targetX = targetCol
  art.targetY = targetRow
  art.moving = true
  return true
}


// Apply a move received from opponent (Firebase or bot)
export function applyOpponentDeploy(
  state: GameState,
  opponentSide: Side,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  percentage: number,
  columnId?: string,
  posture?: Posture,
): boolean {
  if (!isGridCell(fromX, fromY) || !isGridCell(toX, toY)) return false
  if (fromX === toX && fromY === toY && (!experimental(state) || !isPosture(posture))) return false
  if (![25, 50, 75, 100].includes(percentage)) return false
  if (getBaseAt(state, toX, toY)) return false
  return !!deployTroops(
    state,
    fromX,
    fromY,
    toX,
    toY,
    opponentSide,
    percentage,
    columnId,
    undefined,
    undefined,
    posture,
  )
}

export function applyOpponentFire(
  state: GameState,
  opponentSide: Side,
  _fromX: number,
  _fromY: number,
  toX: number,
  toY: number,
  targetType: Projectile['targetType'],
  projectileId?: string,
): boolean {
  if (!isGridCell(toX, toY)) return false
  const art = opponentSide === 'blue' ? state.blueArt : state.redArt
  const reload = opponentSide === 'blue' ? state.blueArtReload : state.redArtReload
  if (
    reload > 0
    || art.hp <= 0
    || art.suppressed
    || art.moving
    || art.redeployTimer > 0
  ) return false
  const metric = artilleryCounters(state)[opponentSide]
  const id = projectileId ?? nextEntityId(state, opponentSide, 'projectile')
  markFiring(state,art)
  state.projectiles.push({
    id,
    side: opponentSide,
    x: art.x,
    y: art.y,
    tx: toX,
    ty: toY,
    targetType,
    ...(experimental(state)?{evidence:shotEvidence(state,opponentSide,toX,toY)}:{}),
    arrived: false,
    damage: CONFIG.artilleryDamageMin + deterministicHash(state.match.seed, id, 'artillery-damage') % CONFIG.artilleryDamageSpread,
  })
  if (opponentSide === 'blue') state.blueArtReload = CONFIG.artilleryReload
  else state.redArtReload = CONFIG.artilleryReload
  metric.shotsFired++
  metric.readyStreakSeconds = 0
  return true
}

export function applyOpponentArtMove(
  state: GameState,
  opponentSide: Side,
  toX: number,
  toY: number,
): boolean {
  return moveArtillery(state, opponentSide, toX, toY)
}

export function resolveArtilleryTargetType(
  state: GameState,
  shooterSide: Side,
  toX: number,
  toY: number
): Projectile['targetType'] {
  const enemyArt = shooterSide === 'blue' ? state.redArt : state.blueArt
  const enemyBases = shooterSide === 'blue' ? state.redBases : state.blueBases
  if (enemyArt.visible && Math.abs(enemyArt.x - toX) < 1 && Math.abs(enemyArt.y - toY) < 1) {
    return 'artillery'
  }
  if (enemyBases.some(b => Math.abs(b.x - toX) < 0.5 && Math.abs(b.y - toY) < 0.5)) {
    return 'base'
  }
  return 'outpost'
}


// ─── Main update tick ─────────────────────────────────────────────────────────

export function updateGameState(state: GameState, dt: number, options: { baseRegeneration?: boolean; artilleryObjective?: boolean; exhaustionDraw?: boolean; projectileDt?: number } = {}): void {
  if (state.phase !== 'playing') return

  const scenario = state.match.scenario
  if (scenario?.objective === 'timed') dt = Math.max(0, Math.min(dt, scenario.timeLimitSeconds! - state.time))
  updateArtilleryAvailability(state, dt)
  state.tick++
  state.time += dt
  state.gameTime += dt
  if (state.fieldWorks?.orders.length) releaseDelayedDeploys(state)

  if (options.baseRegeneration !== false) updateBaseRegen(state, dt)
  updateArtilleryReload(state, dt)
  // Cancel queued escapes before infantry moves or settles into fighting cells.
  for (const art of [state.blueArt, state.redArt]) {
    if ((!state.match.artilleryMobility && art.suppressed) || hasArtilleryGroundContact(state, art)) stopArtilleryMovement(art)
  }
  updateColumns(state, dt)
  updateOutpostTimers(state, dt)
  syncOutpostLevels(state)
  updateOutpostConnections(state)
  updateColumnConnections(state)
  updateArtilleryGroundRaid(state, dt)
  updateArtilleryMovement(state, dt)
  updateFieldIntel(state)
  updateBaseDefense(state, dt)
  updateCombat(state, dt)
  updateCoLocationCombat(state, dt)
  removeDeadOutposts(state)
  // Revised Brigade speed rules keep shell flight on the unscaled clock.
  // All other mechanics, including reload and impact damage, retain their rules.
  updateProjectiles(state, options.projectileDt ?? dt)
  // A shell can eliminate the only relay during this same tick. Recompute the
  // command network before fog/observation is published to either player.
  removeDeadOutposts(state)
  if (state.fieldWorks) updateFortification(state, dt)
  updateWithdrawalLocks(state)
  updateOutpostConnections(state)
  updateColumnConnections(state)
  updateDamageNumbers(state, dt)
  updateCombatFlashes(state, dt)
  updateFog(state)
  if (options.artilleryObjective !== false) checkVictory(state, options.baseRegeneration !== false && options.exhaustionDraw !== false)
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

function updateBaseRegen(state: GameState, dt: number): void {
  if (hasSupplyRules(state)) {
    for (const side of ['blue', 'red'] as const) advanceBaseSupply(state, side, dt)
    return
  }
  for (const side of ['blue', 'red'] as const) {
    const bases = side === 'blue' ? state.blueBases : state.redBases
    const underThreat = isBaseComplexUnderThreat(state, side)
    for (const base of bases) {
    if (base.troops >= CONFIG.baseTroopsMax || reinforcementRemaining(state,side)<1) continue
    if (underThreat) {
      base.lastRegen = state.time
      continue
    }
    const interval = base.troops < 20 ? 4 : base.troops < 40 ? 6 : 10
    if (state.time - base.lastRegen >= interval) {
      base.troops++
      accountReinforcements(state,side,1)
      base.lastRegen = state.time
    }
    }
  }
}

/** Integrate only mechanically available time. Movement, deployment, contact,
 * suppression and destruction cannot be mistaken for failure to use the gun.
 * Reload expiry inside a tick contributes only the remainder as idle. */
function updateArtilleryAvailability(state: GameState, dt: number): void {
  const metrics = artilleryCounters(state)
  for (const side of ['blue', 'red'] as const) {
    const art = side === 'blue' ? state.blueArt : state.redArt
    const metric = metrics[side]
    if (art.hp <= 0 || art.moving || art.suppressed || hasArtilleryGroundContact(state, art)) {
      metric.readyStreakSeconds = 0
      continue
    }
    const reload = side === 'blue' ? state.blueArtReload : state.redArtReload
    const eligible = Math.max(0, dt - Math.max(0, art.redeployTimer))
    const idle = Math.max(0, dt - Math.max(0, reload, art.redeployTimer))
    metric.eligibleSeconds += eligible
    metric.readyIdleSeconds += idle
    metric.readyStreakSeconds = idle > 0 ? metric.readyStreakSeconds + idle : 0
  }
}

function updateArtilleryReload(state: GameState, dt: number): void {
  if (state.blueArtReload > 0) state.blueArtReload = Math.max(0, state.blueArtReload - dt)
  if (state.redArtReload > 0) state.redArtReload = Math.max(0, state.redArtReload - dt)
  for (const art of [state.blueArt, state.redArt]) {
    if (!art.suppressed && !art.moving && art.redeployTimer > 0) {
      art.redeployTimer = Math.max(0, art.redeployTimer - dt)
    }
  }
}

function updateArtilleryMovement(state: GameState, dt: number): void {
  for (const art of [state.blueArt, state.redArt]) {
    let remaining=dt
    for(let segment=0;segment<(experimental(state)?64:1)&&remaining>1e-9;segment++){
    if (!art.moving || art.targetX === null || art.targetY === null) break
    if (art.hp <= 0 || (!state.match.artilleryMobility && art.suppressed) || hasArtilleryGroundContact(state, art)) {
      stopArtilleryMovement(art)
      break
    }
    const cell = state.match.artilleryMobility ? art.mobilityPath?.[0] : undefined
    const waypoint = state.match.artilleryMobility ? cell && {x:cell.col,y:cell.row} : getArtilleryRoute(art, art.targetX, art.targetY)[0]
    if (!waypoint) {
      stopArtilleryMovement(art)
      break
    }
    const dx = waypoint.x - art.x
    const dy = waypoint.y - art.y
    const dist = Math.hypot(dx, dy)
    const from = {col: dx>0?Math.floor(art.x+1e-9):dx<0?Math.ceil(art.x-1e-9):Math.round(art.x), row: dy>0?Math.floor(art.y+1e-9):dy<0?Math.ceil(art.y-1e-9):Math.round(art.y)}
    const nextCell = {col: Math.max(0,Math.min(9,from.col + Math.sign(dx))), row: Math.max(0,Math.min(19,from.row + Math.sign(dy)))}
    const gunSpeed = experimental(state) ? GUN_FIELD_SPEED * (from.col===nextCell.col && from.row===nextCell.row ? 1 : fieldTraversal(state.match.mapId,from,nextCell,20,true).speedMultiplier) : CONFIG.artSpeed
    if(gunSpeed<=0){stopArtilleryMovement(art);break}
    const step = Math.min(dist, gunSpeed * remaining, experimental(state)?Math.hypot(nextCell.col-art.x,nextCell.row-art.y):Infinity)
    remaining-=step/gunSpeed
    const next = { x: art.x + (dx / dist) * step, y: art.y + (dy / dist) * step }
    let firstContact: number | undefined
    let firstEnemy: Base | Outpost | Column | undefined
    for (const enemy of getArtilleryGroundEnemies(state, art, true)) {
      const progress = experimental(state)?segmentSquareEntry(art.x,art.y,next.x,next.y,enemy.x,enemy.y,engagementRadius(state,art,enemy,CONFIG.artilleryContactRange+.05)):artillerySegmentContactProgress(art, next, enemy)
      if (progress !== undefined && (firstContact === undefined || progress < firstContact)) {firstContact = progress;firstEnemy=enemy}
    }
    if (firstContact !== undefined) {
      if(firstEnemy)markEncounter(state,art,firstEnemy)
      // Stay just inside the same contact radius used by the capture mechanic.
      // Sweeping the whole step also prevents tunnelling during a long frame.
      const progress = Math.min(1, firstContact + 1e-8 / Math.max(step, 1e-8))
      art.x += (next.x - art.x) * progress
      art.y += (next.y - art.y) * progress
      art.suppressed = true
      stopArtilleryMovement(art)
      break
    }
    art.x = next.x
    art.y = next.y
    if (cell && Math.hypot(art.x-cell.col,art.y-cell.row) < 1e-9) art.mobilityPath!.shift()
    if (Math.hypot(art.x - art.targetX, art.y - art.targetY) < 1e-9) {
      art.x = art.targetX
      art.y = art.targetY
      stopArtilleryMovement(art)
    }
    }
  }
}

function stopArtilleryMovement(art: Artillery): void {
  art.moving = false
  delete art.mobilityPath
  art.targetX = null
  art.targetY = null
}

type Point = { x: number; y: number }

/** The same U-shaped route is used by movement and the bot's escape planning. */
function getArtilleryRoute(art: Artillery, targetX: number, targetY: number): Point[] {
  const rearRow = art.side === 'blue' ? GRID.rows - 1 : 0
  const route: Point[] = []
  if (Math.abs(art.x - targetX) > 1e-9) {
    if (Math.abs(art.y - rearRow) > 1e-9) route.push({ x: art.x, y: rearRow })
    route.push({ x: targetX, y: rearRow })
  }
  const last = route[route.length - 1] ?? art
  if (Math.hypot(last.x - targetX, last.y - targetY) > 1e-9) route.push({ x: targetX, y: targetY })
  return route
}

function artillerySegmentContactProgress(start: Point, end: Point, enemy: Point): number | undefined {
  return segmentSquareEntry(start.x, start.y, end.x, end.y,
    enemy.x, enemy.y, CONFIG.artilleryContactRange + 0.05)
}

export function isArtilleryRouteClear(art: Artillery, targetX: number, targetY: number, enemies: readonly Point[]): boolean {
  let start: Point = art
  for (const end of getArtilleryRoute(art, targetX, targetY)) {
    if (enemies.some(enemy => artillerySegmentContactProgress(start, end, enemy) !== undefined)) return false
    start = end
  }
  return true
}

function hasArtilleryGroundContact(state: GameState, art: Artillery): boolean {
  return getArtilleryGroundEnemies(state, art, true).some(enemy => (
    Math.max(Math.abs(enemy.x - art.x), Math.abs(enemy.y - art.y))
      <= engagementRadius(state,art,enemy,CONFIG.artilleryContactRange + 0.05)
  ))
}

function getArtilleryGroundEnemies(state: GameState, art: Artillery, includeWithdrawing = false): Array<Base | Outpost | Column> {
  return [
    ...(art.side === 'blue' ? state.redBases : state.blueBases),
    ...state.outposts.filter(p => p.side !== art.side),
    ...state.columns.filter(p => p.side !== art.side && !p.arrived
      && (includeWithdrawing || !(p.disengagingFromContactIds ?? []).includes(contactId('artillery', art.id)))),
  ].filter(p => p.troops > 0)
}

function updateColumns(state: GameState, dt: number): void {
  for (const col of state.columns) {
    if (col.arrived) continue

    if (col.troops <= 0) {
      col.arrived = true
      continue
    }

    if (col.engagement?.type === 'base') {
      const engagedBase = [...state.blueBases, ...state.redBases]
        .find(base => base.id === col.engagement?.baseId)
      if (engagedBase && engagedBase.troops > 0) continue
      col.engagement = null
    }

    col.disengagingFromContactIds = (col.disengagingFromContactIds ?? []).filter(id => {
      const originalContact = resolveGroundContact(state, id)
      return !!originalContact && Math.max(
        Math.abs(col.x - originalContact.x),
        Math.abs(col.y - originalContact.y),
      ) <= contactRadius(originalContact.kind)
    })

    const waypoint = col.path[col.pathIndex] ?? { col: col.tx, row: col.ty }
    const dx = waypoint.col - col.x
    const dy = waypoint.row - col.y
    const dist = Math.sqrt(dx * dx + dy * dy)
    if (dist < 0.06) {
      col.x = waypoint.col
      col.y = waypoint.row
      col.pathIndex++
      if (col.pathIndex >= col.path.length) {
        col.x = col.tx
        col.y = col.ty
        col.arrived = true
        createOutpost(state, col)
      }
    } else {
      const fromCell = col.path[Math.max(0, col.pathIndex - 1)]
        ?? { col: Math.round(col.x), row: Math.round(col.y) }
      const traversal = experimental(state) ? fieldTraversal(state.match.mapId, fromCell, waypoint, col.troops) : getTraversalInfo(state.match.mapId, fromCell, waypoint)
      if (!traversal.passable) {
        applyTroopDamage(state,col,col.troops)
        col.arrived = true
        continue
      }
      const move = Math.min((experimental(state) ? FIELD_SPEED : CONFIG.troopSpeed) * traversal.speedMultiplier * dt, dist)
      const nextX = col.x + (dx / dist) * move
      const nextY = col.y + (dy / dist) * move
      const baseContact = findDefendingBaseAlongSegment(state, col, nextX, nextY)
      const outpostContact = findEnemyOutpostAlongSegment(state, col, nextX, nextY)
      const columnContact = findEnemyColumnAlongSegment(state, col, nextX, nextY)
      const artilleryContact = findEnemyArtilleryAlongSegment(state, col, nextX, nextY)
      const firstContact = [
        columnContact ? { kind: 'column' as const, priority: 0, ...columnContact } : null,
        outpostContact ? { kind: 'outpost' as const, priority: 0, ...outpostContact } : null,
        baseContact ? { kind: 'base' as const, priority: 1, ...baseContact } : null,
        artilleryContact ? { kind: 'artillery' as const, priority: 2, ...artilleryContact } : null,
      ].filter(contact => contact !== null).sort((left, right) => (
        left.progress - right.progress || left.priority - right.priority
      ))[0]

      if(firstContact){const other=firstContact.kind==='column'?firstContact.column:firstContact.kind==='outpost'?firstContact.outpost:firstContact.kind==='base'?firstContact.base:firstContact.artillery;markEncounter(state,col,other)}

      if (firstContact?.kind === 'column') {
        const other = firstContact.column
        const enemyCell = { x: Math.round(other.x), y: Math.round(other.y) }
        const staging = findStagingCell(state, enemyCell.x, enemyCell.y,
          firstContact.x, firstContact.y, col.side)
        if (!staging || getBaseAt(state, enemyCell.x, enemyCell.y)) continue
        // Both columns are fixed into adjacent fighting positions. Neither
        // receives another movement step or a free flank after making contact.
        for (const [group, cell] of [[other, enemyCell], [col, staging]] as const) {
          group.x = group.tx = cell.x
          group.y = group.ty = cell.y
          group.path = [{ col: cell.x, row: cell.y }]
          group.pathIndex = 1
          group.arrived = true
          createOutpost(state, group, true)
        }
        continue
      }

      if (firstContact?.kind === 'outpost') {
        const stagingCell = findStagingCell(
          state,
          firstContact.outpost.x,
          firstContact.outpost.y,
          firstContact.x,
          firstContact.y,
          col.side,
        )
        if (stagingCell) {
          col.x = stagingCell.x
          col.y = stagingCell.y
          col.tx = stagingCell.x
          col.ty = stagingCell.y
          col.path = [{ col: stagingCell.x, row: stagingCell.y }]
          col.pathIndex = 1
          col.arrived = true
          // Contact with an occupied square is a battle position, not a new
          // construction site: both neighbouring units can fire immediately.
          createOutpost(state, col, true)
        }
        continue
      }

      if (firstContact?.kind === 'base') {
        const stagingCell = findStagingCell(
          state,
          firstContact.base.x,
          firstContact.base.y,
          firstContact.x,
          firstContact.y,
          col.side,
        )
        if (!stagingCell) continue
        col.x = stagingCell.x
        col.y = stagingCell.y
        col.tx = stagingCell.x
        col.ty = stagingCell.y
        col.path = [{ col: stagingCell.x, row: stagingCell.y }]
        col.pathIndex = 1
        col.engagement = { type: 'base', baseId: firstContact.base.id }
        if (col.assaultMission) {
          col.engagement = null
          col.arrived = true
          createOutpost(state, col, true)
        }
        continue
      }

      if (firstContact?.kind === 'artillery') {
        const artillery = firstContact.artillery
        stopArtilleryMovement(artillery)
        artillery.suppressed = true
        // Settle a first encounter on adjacent grid cells. Using a fractional
        // gun coordinate here can otherwise push row-bound infantry sideways.
        // Never change an established fighting position or dislodge another unit.
        const gunCell = { x: Math.round(artillery.x), y: Math.round(artillery.y) }
        const otherEnemies = getArtilleryGroundEnemies(state, artillery, true).filter(enemy => enemy !== col)
        const canSettleGun = !state.match.artilleryMobility && otherEnemies.every(enemy => {
          if (Math.round(enemy.x) === gunCell.x && Math.round(enemy.y) === gunCell.y) return false
          const inContact = Math.max(Math.abs(enemy.x - artillery.x), Math.abs(enemy.y - artillery.y))
            <= CONFIG.artilleryContactRange + 0.05
          return !inContact
        })
        const gunPosition = canSettleGun ? gunCell : artillery
        const stagingCell = findStagingCell(
          state,
          gunCell.x,
          gunCell.y,
          firstContact.x,
          firstContact.y,
          col.side,
          {
            x: gunPosition.x,
            y: gunPosition.y,
            range: CONFIG.artilleryContactRange + 0.05,
          },
        )
        if (!stagingCell) continue
        artillery.x = gunPosition.x
        artillery.y = gunPosition.y
        col.x = stagingCell.x
        col.y = stagingCell.y
        col.tx = stagingCell.x
        col.ty = stagingCell.y
        col.path = [{ col: stagingCell.x, row: stagingCell.y }]
        col.pathIndex = 1
        col.arrived = true
        createOutpost(state, col, true)
        continue
      }

      col.x = nextX
      col.y = nextY
      col.terrainExposure = traversal.exposureMultiplier
      if (move >= dist - 1e-9) {
        col.x = waypoint.col
        col.y = waypoint.row
        col.pathIndex++
        if (col.pathIndex >= col.path.length) {
          col.x = col.tx
          col.y = col.ty
          col.arrived = true
          createOutpost(state, col)
        }
      }
    }
  }
  state.columns = state.columns.filter(c => !c.arrived)
}

function getBaseAt(state: GameState, x: number, y: number): Base | undefined {
  return [...state.blueBases, ...state.redBases].find(base => base.x === x && base.y === y)
}

function isGridCell(x: number, y: number): boolean {
  return Number.isInteger(x)
    && Number.isInteger(y)
    && x >= 0
    && x < GRID.cols
    && y >= 0
    && y < GRID.rows
}

/** A position is tied down once an enemy ground unit reaches contact distance. */
type GroundPosition = Base | Outpost
type GroundContactKind = 'outpost' | 'base' | 'artillery' | 'column'
type GroundContact = { kind: GroundContactKind; id: string; side: Side; x: number; y: number }

function contactId(kind: GroundContactKind, id: string): string {
  return `${kind}:${id}`
}

function contactRadius(kind: GroundContactKind): number {
  if (kind === 'base') return CONFIG.baseContactRange + 0.05
  if (kind === 'artillery') return CONFIG.artilleryContactRange + 0.05
  return 1.05
}

function resolveGroundContact(state: GameState, value: string): GroundContact | undefined {
  const separator = value.indexOf(':')
  const kind = (separator > 0 ? value.slice(0, separator) : 'outpost') as GroundContactKind
  const id = separator > 0 ? value.slice(separator + 1) : value
  if (kind === 'outpost') {
    const item = state.outposts.find(outpost => outpost.id === id && outpost.troops > 0)
    return item && { kind, id, side: item.side, x: item.x, y: item.y }
  }
  if (kind === 'base') {
    const item = [...state.blueBases, ...state.redBases]
      .find(base => base.id === id && base.troops > 0)
    return item && { kind, id, side: item.side, x: item.x, y: item.y }
  }
  if (kind === 'artillery') {
    const item = [state.blueArt, state.redArt].find(artillery => artillery.id === id && artillery.hp > 0)
    return item && { kind, id, side: item.side, x: item.x, y: item.y }
  }
  const item = state.columns.find(column => column.id === id && column.troops > 0 && !column.arrived)
  return item && { kind, id, side: item.side, x: item.x, y: item.y }
}

export function getGroundContactIds(state: GameState, source: GroundPosition): string[] {
  const candidates: GroundContact[] = [
    ...state.outposts.filter(item => item.troops > 0).map(item => ({
      kind: 'outpost' as const, id: item.id, side: item.side, x: item.x, y: item.y,
    })),
    ...[...state.blueBases, ...state.redBases].filter(item => item.troops > 0).map(item => ({
      kind: 'base' as const, id: item.id, side: item.side, x: item.x, y: item.y,
    })),
    ...[state.blueArt, state.redArt].filter(item => item.hp > 0).map(item => ({
      kind: 'artillery' as const, id: item.id, side: item.side, x: item.x, y: item.y,
    })),
    ...state.columns.filter(item => item.troops > 0 && !item.arrived).map(item => ({
      kind: 'column' as const, id: item.id, side: item.side, x: item.x, y: item.y,
    })),
  ]
  return candidates
    .filter(contact => (
      contact.side !== source.side
      && Math.max(Math.abs(contact.x - source.x), Math.abs(contact.y - source.y))
        <= (experimental(state) ? engagementRadius(state,source,fieldForces(state).find(f=>f.id===contact.id)!,contactRadius(contact.kind)) : contactRadius(contact.kind))
    ))
    .map(contact => contactId(contact.kind, contact.id))
    .sort()
}

export function isGroundPositionInContact(state: GameState, position: GroundPosition): boolean {
  return getGroundContactIds(state, position).length > 0
}

interface BaseContact {
  base: Base
  x: number
  y: number
  progress: number
}

interface OutpostContact {
  outpost: Outpost
  x: number
  y: number
  progress: number
}

interface ArtilleryContact {
  artillery: Artillery
  x: number
  y: number
  progress: number
}

function segmentSquareEntry(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  centerX: number,
  centerY: number,
  radius: number,
): number | undefined {
  let enter = 0
  let leave = 1

  for (const [start, end, center] of [
    [startX, endX, centerX],
    [startY, endY, centerY],
  ]) {
    const delta = end - start
    const min = center - radius
    const max = center + radius
    if (Math.abs(delta) < 1e-9) {
      if (start < min || start > max) return undefined
      continue
    }
    const first = (min - start) / delta
    const second = (max - start) / delta
    enter = Math.max(enter, Math.min(first, second))
    leave = Math.min(leave, Math.max(first, second))
    if (enter > leave) return undefined
  }

  return enter >= 0 && enter <= 1 ? enter : undefined
}

/** Exact segment/square interception, so even a long frame cannot skip a base. */
function findDefendingBaseAlongSegment(
  state: GameState,
  col: Column,
  nextX: number,
  nextY: number,
): BaseContact | undefined {
  const radius = CONFIG.baseContactRange + 0.05
  return [...state.blueBases, ...state.redBases]
    .filter(base => (
      base.side !== col.side
      && base.troops > 0
      && !(col.disengagingFromContactIds ?? []).includes(contactId('base', base.id))
    ))
    .map(base => {
      const progress = segmentSquareEntry(
        col.x,
        col.y,
        nextX,
        nextY,
        base.x,
        base.y,
        experimental(state) ? engagementRadius(state,col,base,radius) : radius,
      )
      if (progress === undefined) return undefined
      const x = col.x + (nextX - col.x) * progress
      const y = col.y + (nextY - col.y) * progress
      const distance = Math.max(Math.abs(x - base.x), Math.abs(y - base.y))
      return { base, x, y, progress, distance }
    })
    .filter((contact): contact is BaseContact & { progress: number; distance: number } => !!contact)
    .sort((a, b) => (
      a.progress - b.progress
      || a.distance - b.distance
      || a.base.y - b.base.y
      || a.base.x - b.base.x
    ))[0]
}

function findEnemyArtilleryAlongSegment(
  _state: GameState,
  col: Column,
  nextX: number,
  nextY: number,
): ArtilleryContact | undefined {
  const artillery = col.side === 'blue' ? _state.redArt : _state.blueArt
  if (artillery.hp <= 0) return undefined
  if ((col.disengagingFromContactIds ?? []).includes(contactId('artillery', artillery.id))) return undefined
  const progress = segmentSquareEntry(
    col.x,
    col.y,
    nextX,
    nextY,
    artillery.x,
    artillery.y,
    engagementRadius(_state,col,artillery,CONFIG.artilleryContactRange + 0.05),
  )
  if (progress === undefined) return undefined
  return {
    artillery,
    x: col.x + (nextX - col.x) * progress,
    y: col.y + (nextY - col.y) * progress,
    progress,
  }
}

function findEnemyColumnAlongSegment(state: GameState, col: Column, nextX: number, nextY: number) {
  let closest: { column: Column; x: number; y: number; progress: number } | undefined
  for (const other of state.columns) {
    if (other.side === col.side || other.arrived || other.troops <= 0
      || (col.disengagingFromContactIds ?? []).includes(contactId('column', other.id))) continue
    const progress = segmentSquareEntry(col.x, col.y, nextX, nextY, other.x, other.y, engagementRadius(state,col,other))
    if (progress === undefined || (closest && progress >= closest.progress)) continue
    closest = { column: other, progress, x: col.x + (nextX - col.x) * progress, y: col.y + (nextY - col.y) * progress }
  }
  return closest
}

/** Find the first enemy position that comes within one neighbouring cell. */
function findEnemyOutpostAlongSegment(
  state: GameState,
  col: Column,
  nextX: number,
  nextY: number,
): OutpostContact | undefined {
  return state.outposts
    .filter(outpost => (
      outpost.side !== col.side
      && outpost.troops > 0
      && !(col.disengagingFromContactIds ?? []).includes(contactId('outpost', outpost.id))
    ))
    .map(outpost => {
      const progress = segmentSquareEntry(
        col.x,
        col.y,
        nextX,
        nextY,
        outpost.x,
        outpost.y,
        engagementRadius(state,col,outpost),
      )
      if (progress === undefined) return undefined
      return {
        outpost,
        x: col.x + (nextX - col.x) * progress,
        y: col.y + (nextY - col.y) * progress,
        progress,
      }
    })
    .filter((contact): contact is OutpostContact => !!contact)
    .sort((a, b) => (
      a.progress - b.progress
      || a.outpost.y - b.outpost.y
      || a.outpost.x - b.outpost.x
    ))[0]
}

/** Snap the stopped column to a free neighbouring cell, never onto an enemy square or base. */
function findStagingCell(
  state: GameState,
  targetX: number,
  targetY: number,
  approachX: number,
  approachY: number,
  movingSide: Side,
  requiredContact?: { x: number; y: number; range: number },
): { x: number; y: number } | undefined {
  const baseCells = new Set(
    [...state.blueBases, ...state.redBases].map(item => `${item.x},${item.y}`),
  )
  const candidates: Array<{ x: number; y: number; distance: number }> = []

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue
      const x = targetX + dx
      const y = targetY + dy
      if (x < 0 || x >= GRID.cols || y < 0 || y >= GRID.rows) continue
      if (baseCells.has(`${x},${y}`)) continue
      const occupyingOutpost = state.outposts.find(
        item => item.troops > 0 && item.x === x && item.y === y,
      )
      if (occupyingOutpost && occupyingOutpost.side !== movingSide) continue
      const approachCell = {
        col: Math.max(0, Math.min(GRID.cols - 1, Math.round(approachX))),
        row: Math.max(0, Math.min(GRID.rows - 1, Math.round(approachY))),
      }
      if (
        requiredContact
        && Math.max(Math.abs(x - requiredContact.x), Math.abs(y - requiredContact.y))
          > requiredContact.range
      ) continue
      if (x !== approachCell.col || y !== approachCell.row) {
        if (Math.max(Math.abs(x - approachCell.col), Math.abs(y - approachCell.row)) > 1) continue
        if (!getTraversalInfo(state.match.mapId, approachCell, { col: x, row: y }).passable) continue
      }
      candidates.push({
        x,
        y,
        distance: (x - approachX) ** 2 + (y - approachY) ** 2,
      })
    }
  }

  candidates.sort((a, b) => a.distance - b.distance || a.y - b.y || a.x - b.x)
  return candidates[0]
}

type BaseAttacker = Column | Outpost

function getBaseComplexRing(bases: readonly Base[], attacker: BaseAttacker): BaseDefenseRing {
  return bases.reduce<BaseDefenseRing>((best, base) => {
    if (base.troops <= 0) return best
    const ring = getBaseDefenseRing(attacker.x, attacker.y, base.x, base.y)
    if (ring === 0) return best
    return best === 0 || ring < best ? ring : best
  }, 0)
}

function getClosestBase(bases: readonly Base[], attacker: BaseAttacker): Base | undefined {
  return bases
    .filter(base => base.troops > 0)
    .sort((left, right) => {
      const leftDistance = Math.max(Math.abs(attacker.x - left.x), Math.abs(attacker.y - left.y))
      const rightDistance = Math.max(Math.abs(attacker.x - right.x), Math.abs(attacker.y - right.y))
      return leftDistance - rightDistance || left.id.localeCompare(right.id)
    })[0]
}

function isBaseComplexUnderThreat(state: GameState, side: Side): boolean {
  const bases = side === 'blue' ? state.blueBases : state.redBases
  const attackers: BaseAttacker[] = [
    ...state.columns.filter(column => column.side !== side && column.troops > 0),
    ...state.outposts.filter(outpost => outpost.side !== side && outpost.troops > 0),
  ]
  return attackers.some(attacker => {
    const ring = getBaseComplexRing(bases, attacker)
    if (ring === 0) return false
    return (ring < 3 || canSideObserveCell(state, side, attacker.x, attacker.y))
      && (!experimental(state)||bases.some(b=>canEngage(state,b,attacker)))
  })
}

function updateBaseDefense(state: GameState, dt: number): void {
  const showExchange = Math.floor((state.time - dt) * 2) !== Math.floor(state.time * 2)
  const allAttackers: BaseAttacker[] = [
    ...state.columns.filter(column => column.troops > 0 && !column.arrived),
    ...state.outposts.filter(outpost => outpost.troops > 0),
  ]
  const baseLosses = new Map<Base, number>()
  const attackerLosses = new Map<BaseAttacker, number>()

  for (const side of ['blue', 'red'] as const) {
    const bases = (side === 'blue' ? state.blueBases : state.redBases).filter(base => base.troops > 0)
    if (bases.length === 0) continue
    const targets = allAttackers
      .filter(attacker => attacker.side !== side)
      .map(attacker => {
        const eligible = experimental(state) ? bases.filter(b => canEngage(state, b, attacker)) : bases
        const origins = state.match.terrainRules === 2
          ? eligible.filter(b => getBaseComplexRing([b],attacker)>0 && directFireLineOfSight(state,b,attacker))
          : eligible
        const origin = getClosestBase(origins, attacker)
        return {
          attacker,
          ring: state.match.terrainRules === 2 && origin ? getBaseComplexRing([origin], attacker) : getBaseComplexRing(bases, attacker),
          origin,
        }
      })
      .filter((target): target is { attacker: BaseAttacker; ring: BaseDefenseRing; origin: Base } => (
        target.ring > 0
        && !!target.origin
        && (target.ring < 3 || canSideObserveCell(state, side, target.attacker.x, target.attacker.y))
        && (!experimental(state)||canEngage(state,target.origin,target.attacker))
      ))
    if (targets.length === 0) continue

    const basePower = bases.reduce((sum, base) => sum + base.troops, 0) / CONFIG.baseCellCount
    const totalTargetTroops = targets.reduce((sum, target) => sum + target.attacker.troops, 0)
    const outgoing = calculateBaseDefenseExchange(basePower, totalTargetTroops, dt)
    const outgoingPerSecond = calculateBaseDefenseExchange(basePower, totalTargetTroops)

    for (const target of targets) {
      markFiring(state, target.origin)
      markAttacked(state,target.origin,target.attacker)
      const share = target.attacker.troops / totalTargetTroops
      const coefficient = getBaseFireCoefficient(target.ring)
      const cover = getDirectDamageTakenMultiplier(
        state.match.mapId,
        target.attacker.x,
        target.attacker.y,
      )
      const exposure = 'terrainExposure' in target.attacker ? target.attacker.terrainExposure : 1
      const height = getHeightAttackMultiplier(
        state.match.mapId,
        target.origin.x,
        target.origin.y,
        target.attacker.x,
        target.attacker.y,
      )
      const rawDamage = outgoing.damageToAttackers * share * coefficient
      const damage = rawDamage * cover * exposure * height
      recordDirectTerrain(state,target.origin,target.attacker,rawDamage,cover,height,exposure)
      attackerLosses.set(target.attacker, (attackerLosses.get(target.attacker) ?? 0) + damage)

      const canReturnFire = (!experimental(state)||canEngage(state,target.attacker,target.origin)) && (
        ('engagement' in target.attacker && target.attacker.engagement?.type === 'base' && target.ring === 1)
        || ('range' in target.attacker
          && target.attacker.ready
          && target.attacker.range >= target.ring
          && hasLineOfSight(
            state.match.mapId,
            { col: target.attacker.x, row: target.attacker.y },
            { col: target.origin.x, row: target.origin.y }, state.match.terrainRules))
      )
      if (canReturnFire) {
        markFiring(state,target.attacker)
        const counter = calculateBaseDefenseExchange(basePower, target.attacker.troops, dt)
        const attackerHeight = getHeightAttackMultiplier(
          state.match.mapId,
          target.attacker.x,
          target.attacker.y,
          target.origin.x,
          target.origin.y,
        )
        recordDirectTerrain(state,target.attacker,target.origin,counter.damageToBase,
          getDirectDamageTakenMultiplier(state.match.mapId,target.origin.x,target.origin.y),attackerHeight)
        baseLosses.set(
          target.origin,
          (baseLosses.get(target.origin) ?? 0) + counter.damageToBase * attackerHeight
            * (state.match.terrainRules === 2 ? getDirectDamageTakenMultiplier(state.match.mapId, target.origin.x, target.origin.y) : 1),
        )
      }

      if (showExchange) {
        state.combatFlashes.push({
          fromX: target.origin.x,
          fromY: target.origin.y,
          toX: target.attacker.x,
          toY: target.attacker.y,
          alpha: 1,
        })
        spawnDamage(
          state,
          target.attacker.x,
          target.attacker.y,
          Math.max(1, Math.round(outgoingPerSecond.damageToAttackers * share * coefficient)),
        )
        if (canReturnFire) {
          state.combatFlashes.push({
            fromX: target.attacker.x,
            fromY: target.attacker.y,
            toX: target.origin.x,
            toY: target.origin.y,
            alpha: 1,
          })
        }
      }
    }
  }

  for (const [base, damage] of baseLosses) {
    applyTroopDamage(state, base, damage)
  }
  for (const [attacker, damage] of attackerLosses) {
    applyTroopDamage(state, attacker, damage)
  }

  state.columns = state.columns.filter(col => col.troops > 0 && !col.arrived)
}

function createOutpost(state: GameState, col: Column, readyImmediately = false): void {
  if (col.troops <= 0) return
  if (getBaseAt(state, col.tx, col.ty)) {
    applyTroopDamage(state,col,col.troops)
    return
  }
  const existing = state.outposts.find(
    op => Math.abs(op.x - col.tx) < 0.5 && Math.abs(op.y - col.ty) < 0.5
  )
  if (existing && existing.side === col.side) {
    emitTroopEvent(state, {type: 'transfer', fromId: col.id, toId: existing.id, troops: col.troops, sourceBefore: col.troops})
    transferObserver(state,col,existing)
    existing.troops += col.troops
    if (col.assaultMission && (col.tx !== col.assaultMission.target.col || col.ty !== col.assaultMission.target.row)) {
      const previous = existing.assaultMission?.orderAt === col.assaultMission.orderAt ? existing.assaultMission.troops : 0
      existing.assaultMission = { ...col.assaultMission, troops: previous + Math.min(col.troops, col.assaultMission.troops) }
    }
  } else {
    emitTroopEvent(state, {type: 'transfer', fromId: col.id, toId: `${col.id}:outpost`, troops: col.troops, sourceBefore: col.troops})
    const lvl = troopsToTier(col.troops)
    const buildDuration = readyImmediately
      ? 0
      : CONFIG.buildTime * getConstructionTimeMultiplier(state.match.mapId, col.tx, col.ty)
    state.outposts.push({
      ...(col.assaultMission && (col.tx !== col.assaultMission.target.col || col.ty !== col.assaultMission.target.row)
        ? { assaultMission: { ...col.assaultMission, troops: Math.min(col.troops,col.assaultMission.troops) } } : {}),
      id: `${col.id}:outpost`,
      side: col.side,
      x: col.tx,
      y: col.ty,
      troops: col.troops,
      level: lvl,
      range: lvl,
      size: lvl,
      ready: readyImmediately,
      buildTimer: buildDuration,
      buildDuration,
      connected: true,
      withdrawalLocked: false,
    })
    transferObserver(state,col,state.outposts[state.outposts.length-1])
    state.stats.outpostsBuilt++
  }
}

function updateOutpostTimers(state: GameState, dt: number): void {
  for (const op of state.outposts) {
    if (op.buildTimer > 0) {
      op.buildTimer -= dt
      if (op.buildTimer <= 0) op.ready = true
    }
  }
}

/** Sync level/range/size every tick so reinforcements immediately upgrade the outpost. */
function syncOutpostLevels(state: GameState): void {
  for (const op of state.outposts) {
    const lvl = troopsToTier(op.troops)
    op.level = lvl
    op.range = lvl
    op.size  = lvl
  }
}

function updateOutpostConnections(state: GameState): void {
  if (linksActive(state)) { updateFieldOutpostLinks(state); return }
  for (const side of ['blue', 'red'] as const) {
    const bases = (side === 'blue' ? state.blueBases : state.redBases).filter(base => base.troops > 0)
    const outposts = state.outposts
      .filter(outpost => outpost.side === side && outpost.ready && outpost.troops > 0)
      .sort((left, right) => left.y - right.y || left.x - right.x || left.id.localeCompare(right.id))

    for (const outpost of state.outposts.filter(item => item.side === side)) outpost.connected = false
    let changed = true
    while (changed) {
      changed = false
      for (const outpost of outposts) {
        if (outpost.connected) continue
        const linkedToBase = bases.some(base => {
          const range = 3 + getCommunicationRangeModifier(
            state.match.mapId,
            outpost.x,
            outpost.y,
            base.x,
            base.y,
          )
          return Math.hypot(outpost.x - base.x, outpost.y - base.y) <= range
        })
        const linkedToOutpost = outposts.some(other => {
          if (!other.connected) return false
          const range = Math.max(2, other.range + 1)
            + getCommunicationRangeModifier(state.match.mapId, other.x, other.y, outpost.x, outpost.y)
          return Math.hypot(outpost.x - other.x, outpost.y - other.y) <= range
        })
        if (linkedToBase || linkedToOutpost) {
          outpost.connected = true
          changed = true
        }
      }
    }
  }
}

/** Command links are separate from a group's immediate battlefield vision. */
function updateColumnConnections(state: GameState): void {
  if (linksActive(state)) { updateFieldColumnLinks(state); return }
  for (const column of state.columns) {
    if (column.troops <= 0 || column.arrived) {
      column.connected = false
      continue
    }
    const bases = (column.side === 'blue' ? state.blueBases : state.redBases)
      .filter(base => base.troops > 0)
    const linkedToBase = bases.some(base => {
      const range = 3 + getCommunicationRangeModifier(
        state.match.mapId,
        column.x,
        column.y,
        base.x,
        base.y,
      )
      return Math.hypot(column.x - base.x, column.y - base.y) <= range
    })
    const linkedToOutpost = state.outposts.some(outpost => {
      if (
        outpost.side !== column.side
        || !outpost.ready
        || !outpost.connected
        || outpost.troops <= 0
      ) return false
      const range = Math.max(2, outpost.range + 1)
        + getCommunicationRangeModifier(
          state.match.mapId,
          outpost.x,
          outpost.y,
          column.x,
          column.y,
        )
      return Math.hypot(outpost.x - column.x, outpost.y - column.y) <= range
    })
    column.connected = linkedToBase || linkedToOutpost
  }
}

export function canSideObserveCell(
  state: GameState,
  side: Side,
  col: number,
  row: number,
): boolean {
  if (!isGridCell(Math.round(col), Math.round(row))) return false
  if (fieldWorksActive(state)) return fieldWorksSideObservation(state, side, Math.round(col), Math.round(row))
  const target = { col: Math.round(col), row: Math.round(row) }
  const bases = side === 'blue' ? state.blueBases : state.redBases
  for (const base of bases) {
    if (base.troops <= 0) continue
    const range = 3 + getObservationRangeBonus(
      state.match.mapId,
      base.x,
      base.y,
      target.col,
      target.row,
    )
    if (
      Math.hypot(base.x - target.col, base.y - target.row) <= range
      && hasLineOfSight(state.match.mapId, { col: base.x, row: base.y }, target, state.match.terrainRules)
    ) return true
  }

  for (const outpost of state.outposts) {
    if (outpost.side !== side || outpost.troops <= 0) continue
    // A detached or deploying group must still see the enemy it is fighting.
    if (Math.max(Math.abs(outpost.x - target.col), Math.abs(outpost.y - target.row)) <= 1) return true
    if (!outpost.ready) continue
    const range = outpost.range + 1 + getObservationRangeBonus(
      state.match.mapId,
      outpost.x,
      outpost.y,
      target.col,
      target.row,
    )
    if (
      Math.hypot(outpost.x - target.col, outpost.y - target.row) <= range
      && hasLineOfSight(state.match.mapId, { col: outpost.x, row: outpost.y }, target, state.match.terrainRules)
    ) return true
  }
  for (const column of state.columns) {
    if (column.side !== side || column.troops <= 0 || column.arrived) continue
    if (Math.max(Math.abs(Math.round(column.x) - target.col), Math.abs(Math.round(column.y) - target.row)) <= 1) return true
    const range = 2 + getObservationRangeBonus(
      state.match.mapId,
      column.x,
      column.y,
      target.col,
      target.row,
    )
    if (
      Math.hypot(column.x - target.col, column.y - target.row) <= range
      && hasLineOfSight(
        state.match.mapId,
        { col: Math.round(column.x), row: Math.round(column.y) },
        target, state.match.terrainRules)
    ) return true
  }
  const artillery = side === 'blue' ? state.blueArt : state.redArt
  if (artillery.hp > 0) {
    const range = 2 + getObservationRangeBonus(
      state.match.mapId,
      artillery.x,
      artillery.y,
      target.col,
      target.row,
    )
    if (
      Math.hypot(artillery.x - target.col, artillery.y - target.row) <= range
      && hasLineOfSight(
        state.match.mapId,
        { col: Math.round(artillery.x), row: Math.round(artillery.y) },
        target, state.match.terrainRules)
    ) return true
  }
  // Direct ground fire exposes its source, including a long-range position
  // firing at a smaller group that cannot otherwise observe that far.
  // Match the shooter's LOS direction used by updateCombat.
  return state.outposts.some(enemy => {
    if (enemy.side === side || !enemy.ready || enemy.troops <= 0
      || concealedSmallGroup(state,enemy)
      || enemy.x !== target.col || enemy.y !== target.row) return false
    const canFireAt = (own: { x: number; y: number }): boolean => (
      Math.hypot(enemy.x - own.x, enemy.y - own.y) <= enemy.range
      && hasLineOfSight(state.match.mapId, { col: enemy.x, row: enemy.y },
        { col: Math.round(own.x), row: Math.round(own.y) }, state.match.terrainRules)
    )
    return state.outposts.some(own => own.side === side && own.ready && own.troops > 0 && canFireAt(own))
      || state.columns.some(own => own.side === side && !own.arrived && own.troops > 0 && canFireAt(own))
  })
}

function updateArtilleryGroundRaid(state: GameState, dt: number): void {
  const showExchange = Math.floor((state.time - dt) * 2) !== Math.floor(state.time * 2)
  for (const artillery of [state.blueArt, state.redArt]) {
    if (artillery.hp <= 0) continue
    const wasSuppressed = artillery.suppressed
    const raiders = getArtilleryGroundEnemies(state, artillery)
      .filter(outpost => (
        Math.max(Math.abs(outpost.x - artillery.x), Math.abs(outpost.y - artillery.y))
          <= engagementRadius(state,artillery,outpost,CONFIG.artilleryContactRange + 0.05)
      ))
      .sort((left, right) => (
        troopsToTier(right.troops) - troopsToTier(left.troops)
        || left.y - right.y
        || left.x - right.x
        || left.id.localeCompare(right.id)
      ))

    // Withdrawing infantry keeps its retreat, but a gun cannot move through it.
    artillery.suppressed = raiders.length > 0 || hasArtilleryGroundContact(state, artillery)
    if (wasSuppressed && !artillery.suppressed) {
      artillery.redeployTimer = Math.max(artillery.redeployTimer, CONFIG.artilleryRedeployTime)
    }
    if (raiders.length === 0) continue

    let raidDamage = 0
    for (let index = 0; index < raiders.length; index++) {
      const weight = index === 0 ? 1 : index === 1 ? 0.5 : 0.25
      raidDamage += CONFIG.artilleryRaidDamage[troopsToTier(raiders[index].troops)] * weight
    }
    const actualRaidDamage = Math.min(
      artillery.hp,
      raidDamage * CONFIG.artilleryCaptureSpeedMultiplier * dt,
    )
    artillery.hp = Math.max(0, artillery.hp - actualRaidDamage)

    const totalRaiders = raiders.reduce((sum, raider) => sum + raider.troops, 0)
    const guardDamage = CONFIG.artilleryGuardDamage * (artillery.hp / 9) * dt
    for (const raider of raiders) {
      markEncounter(state,artillery,raider)
      const share = totalRaiders > 0 ? raider.troops / totalRaiders : 0
      applyTroopDamage(state, raider, guardDamage * share)
      if (showExchange) {
        state.combatFlashes.push({
          fromX: raider.x,
          fromY: raider.y,
          toX: artillery.x,
          toY: artillery.y,
          alpha: 1,
        })
      }
    }
    if (showExchange && actualRaidDamage > 0) {
      spawnDamage(state, artillery.x, artillery.y, Math.max(1, Math.round(raidDamage)))
    }
    if (artillery.hp <= 0) {
      artillery.hp = 0
      artillery.neutralizedBy = 'capture'
      const metric = artilleryCounters(state)
      metric[artillery.side].ownGunsLost++
      metric[artillery.side === 'blue' ? 'red' : 'blue'].enemyGunsNeutralized++
      artillery.suppressed = true
      stopArtilleryMovement(artillery)
    }
  }
}

function updateCombat(state: GameState, dt: number): void {
  for (const op1 of state.outposts) {
    if (!op1.ready || op1.troops <= 0) continue

    // Collect enemy outposts in range
    const opTargets = state.outposts.filter(
      op2 =>
        op2.side !== op1.side &&
        op2.ready &&
        op2.troops > 0 &&
        (Math.hypot(op1.x - op2.x, op1.y - op2.y) <= op1.range
          || Math.max(Math.abs(op1.x - op2.x), Math.abs(op1.y - op2.y)) <= 1.05) &&
        canEngage(state,op1,op2) &&
        directFireLineOfSight(state,op1,op2)
    )

    // Collect enemy columns in range
    const colTargets = state.columns.filter(
      col =>
        col.side !== op1.side &&
        !col.arrived && col.troops > 0 &&
        (Math.hypot(op1.x - col.x, op1.y - col.y) <= op1.range
          || Math.max(Math.abs(op1.x - col.x), Math.abs(op1.y - col.y)) <= 1.05) &&
        canEngage(state,op1,col) &&
        directFireLineOfSight(state,op1,col)
    )

    // Total number of targets — damage split proportionally so N targets = N× harder
    const totalTargets = opTargets.length + colTargets.length
    if (totalTargets === 0) continue
    markFiring(state,op1)

    const baseDmg = (CONFIG.combatDamage / totalTargets) * dt

    for (const op2 of opTargets) {
      markAttacked(state,op1,op2)
      const dist = Math.sqrt((op1.x - op2.x) ** 2 + (op1.y - op2.y) ** 2)
      const falloff = dist > 0 ? Math.min(1, 1 / dist) : 1
      const terrainCover = getDirectDamageTakenMultiplier(state.match.mapId, op2.x, op2.y)
      const cover = state.fieldWorks ? fortifiedCover(state, op2, terrainCover) : terrainCover
      const height = getHeightAttackMultiplier(state.match.mapId, op1.x, op1.y, op2.x, op2.y)
      const dmg = baseDmg * falloff * cover * height
      const actualDamage = applyTroopDamage(state, op2, dmg)
      recordDirectTerrain(state,op1,op2,baseDmg*falloff,cover,height,1,actualDamage)

      // Spawn a shot flash + damage number ~2× per second
      const flashRoll = deterministicHash(
        state.match.seed,
        state.tick,
        op1.id,
        op2.id,
        'combat-flash',
      ) / 0x1_0000_0000
      if (flashRoll < dt * 2) {
        state.combatFlashes.push({ fromX: op1.x, fromY: op1.y, toX: op2.x, toY: op2.y, alpha: 1 })
        spawnDamage(state, op2.x, op2.y, Math.max(1, Math.round(CONFIG.combatDamage / totalTargets * falloff)))
      }
    }

    for (const col of colTargets) {
      markAttacked(state,op1,col)
      const dist = Math.sqrt((op1.x - col.x) ** 2 + (op1.y - col.y) ** 2)
      // Columns use virtual range=1
      const falloff = dist > 0 ? Math.min(1, 1 / dist) : 1
      const cover = getDirectDamageTakenMultiplier(state.match.mapId, col.x, col.y)
      const height = getHeightAttackMultiplier(state.match.mapId, op1.x, op1.y, col.x, col.y)
      const actualDamage = applyTroopDamage(state, col, baseDmg * falloff * cover * col.terrainExposure * height)
      recordDirectTerrain(state,op1,col,baseDmg*falloff,cover,height,col.terrainExposure,actualDamage)
      if (col.troops <= 0) {
        col.arrived = true
      }
    }
  }
}

/**
 * Co-location combat: two enemy outposts on the same cell fight each other
 * regardless of ready status, with ratio based on readiness:
 *   both building → 1 : 1
 *   ready vs building → 1.5 : 1  (advantage to the ready one)
 *   both ready → handled by range combat above, skipped here
 */
function updateCoLocationCombat(state: GameState, dt: number): void {
  for (let i = 0; i < state.outposts.length; i++) {
    const a = state.outposts[i]
    if (a.troops <= 0) continue
    for (let j = i + 1; j < state.outposts.length; j++) {
      const b = state.outposts[j]
      if (b.troops <= 0 || a.side === b.side) continue
      if (a.ready && b.ready) continue // already handled by range combat

      const d = Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2)
      if (d >= (experimental(state) ? .3 : .6)) continue // not on the same cell

      const multA = a.ready ? 1.5 : 1.0
      const multB = b.ready ? 1.5 : 1.0

      applyTroopDamage(state, b, CONFIG.combatDamage * multA * dt)
      applyTroopDamage(state, a, CONFIG.combatDamage * multB * dt)
    }
  }
}

function removeDeadOutposts(state: GameState): void {
  for (const op of state.outposts) {
    if (op.troops < 1) {
      if (op.troops > 0) applyTroopDamage(state,op,op.troops)
      op.troops = 0
      if (op.side !== state.mySide) state.stats.enemyKilled++
      else state.stats.playerKilled++
    }
  }
  state.outposts = state.outposts.filter(op => op.troops >= 1)
}

function updateWithdrawalLocks(state: GameState): void {
  for (const position of [...state.blueBases, ...state.redBases, ...state.outposts]) {
    if (position.withdrawalLocked && !isGroundPositionInContact(state, position)) {
      position.withdrawalLocked = false
    }
  }
}

function updateProjectiles(state: GameState, dt: number): void {
  for (const proj of state.projectiles) {
    const dx = proj.tx - proj.x
    const dy = proj.ty - proj.y
    const dist = Math.sqrt(dx * dx + dy * dy)
    if (dist < 0.2) {
      proj.arrived = true
      applyProjectileHit(state, proj)
    } else {
      const move = Math.min(dist, CONFIG.artilleryProjectileSpeed * dt)
      proj.x += (dx / dist) * move
      proj.y += (dy / dist) * move
    }
  }
  state.projectiles = state.projectiles.filter(p => !p.arrived)
}

function spawnDamage(state: GameState, x: number, y: number, value: number): void {
  const jitterRoll = deterministicHash(
    state.match.seed,
    state.tick,
    x,
    y,
    value,
    state.damageNumbers.length,
    'damage-jitter',
  ) / 0x1_0000_0000
  const jitter = (jitterRoll - 0.5) * 0.4
  const visibleTo = (['blue', 'red'] as const).filter(side => experimental(state) ? fieldForces(state).some(f=>Math.round(f.x)===Math.round(x)&&Math.round(f.y)===Math.round(y)&&knownForce(state,side,f)) : canSideObserveCell(state, side, x, y))
  state.damageNumbers.push({
    x: x + jitter,
    y,
    originX: x,
    originY: y,
    visibleTo,
    value: Math.round(value),
    alpha: 1,
  })
}

function applyProjectileHit(state: GameState, proj: Projectile): void {
  const { side, tx, ty } = proj
  const metrics = artilleryCounters(state)
  const metric = metrics[side]
  metric.shotsResolved++
  const enemySide: Side = side === 'blue' ? 'red' : 'blue'
  const enemyArt = side === 'blue' ? state.redArt : state.blueArt
  const inCell = (p: { x: number; y: number }) => Math.round(p.x) === tx && Math.round(p.y) === ty
  const troops = [
    ...(side === 'blue' ? state.redBases : state.blueBases),
    ...state.outposts.filter(p => p.side === enemySide),
    ...state.columns.filter(p => p.side === enemySide && !p.arrived),
  ].filter(p => p.troops > 0 && inCell(p))
  const hitArtillery = enemyArt.hp > 0 && inCell(enemyArt)
  const targetCount = troops.length + (hitArtillery ? 1 : 0)
  if (state.fieldWorks) shellHitsFortification(state, tx, ty)
  if (targetCount === 0) return
  const damage = proj.damage / targetCount
  const cover = getArtilleryDamageTakenMultiplier(state.match.mapId, tx, ty)
  const terrainImpact = (targetId: string, actualDamage: number): void => {
    if(state.match.terrainRules===2&&hasTerrainObserver(state))emitTerrainEffect(state,{side,sourceId:proj.id,targetId,to:{col:tx,row:ty},terrain:{kind:'artillery',terrainRules:2,cover,height:1,exposure:1,rawDamage:damage,adjustedDamage:damage*cover,actualDamage}})
  }
  let actualDamage = 0
  let confirmedDamage = 0
  if (hitArtillery) {
    // In a capture-only scenario a bombardment can weaken the gun while
    // preserving the objective for occupation by ground forces.
    const shellDamageLimit = state.match.scenario?.objective === 'capture' ? Math.max(0,enemyArt.hp - 1) : enemyArt.hp
    const actual = Math.min(shellDamageLimit, damage * getArtilleryDamageTakenMultiplier(state.match.mapId, tx, ty))
    const observed = experimental(state) ? knownForce(state, side, enemyArt) : canSideObserveCell(state, side, tx, ty)
    enemyArt.hp -= actual
    emitArtilleryImpact(state, {side, projectileId: proj.id, targetId: enemyArt.id, targetKind: 'artillery', amount: actual, col: tx, row: ty})
    terrainImpact(enemyArt.id,actual)
    metric.gunDamage += actual
    actualDamage += actual
    if (observed) confirmedDamage += actual
    if (enemyArt.hp <= 0) {
      enemyArt.neutralizedBy = 'shell'
      metric.enemyGunsDestroyedByShells++
      metric.enemyGunsNeutralized++
      metrics[enemySide].ownGunsLost++
    }
    spawnDamage(state, tx, ty, actual)
  }
  for (const target of troops) {
    const observed = experimental(state) ? knownForce(state, side, target) : canSideObserveCell(state, side, tx, ty)
    const actual = applyTroopDamage(state, target, damage * getArtilleryDamageTakenMultiplier(state.match.mapId, tx, ty))
    emitArtilleryImpact(state, {side, projectileId: proj.id, targetId: target.id, targetKind: 'troops', amount: actual, col: tx, row: ty})
    terrainImpact(target.id,actual)
    metric.troopCasualties += actual
    actualDamage += actual
    if (observed) {
      metric.confirmedTroopCasualties += actual
      confirmedDamage += actual
    }
    spawnDamage(state, tx, ty, actual)
  }
  if (actualDamage > 0) metric.effectiveShots++
  if (confirmedDamage > 0) metric.confirmedEffectiveShots++
}

function updateDamageNumbers(state: GameState, dt: number): void {
  for (const dn of state.damageNumbers) {
    // Damage labels always float towards the top of the viewer's screen.
    dn.y += (state.mySide === 'red' ? 1 : -1) * 1.5 * dt
    dn.alpha -= dt
  }
  state.damageNumbers = state.damageNumbers.filter((dn: DamageNumber) => dn.alpha > 0)
}

function updateCombatFlashes(state: GameState, dt: number): void {
  for (const f of state.combatFlashes) {
    f.alpha -= dt / 0.25  // fade over 0.25s
  }
  state.combatFlashes = state.combatFlashes.filter((f: CombatFlash) => f.alpha > 0)
}

function updateFog(state: GameState): void {
  updateArtFog(state, 'red')   // update fog around red art (seen by blue)
  updateArtFog(state, 'blue')  // update fog around blue art (seen by red)
}

function updateArtFog(state: GameState, artSide: Side): void {
  const art = artSide === 'red' ? state.redArt : state.blueArt
  const detectorSide: Side = artSide === 'red' ? 'blue' : 'red'
  if (experimental(state)) { art.visible = knownForce(state,detectorSide,art); return }
  if (art.hp <= 0) { art.visible = true; return }
  if (canSideObserveCell(state, detectorSide, art.x, art.y)) { art.visible = true; return }
  const detectorColumns = state.columns.filter(column => (
    column.side === detectorSide && column.troops > 0 && column.connected
  ))
  for (const column of detectorColumns) {
    const bonus = getObservationRangeBonus(
      state.match.mapId,
      column.x,
      column.y,
      art.x,
      art.y,
    )
    const distance = Math.hypot(column.x - art.x, column.y - art.y)
    if (
      distance <= CONFIG.artilleryGroundDetectRange + bonus
      && hasLineOfSight(
        state.match.mapId,
        { col: Math.round(column.x), row: Math.round(column.y) },
        { col: Math.round(art.x), row: art.y }, state.match.terrainRules)
    ) { art.visible = true; return }
  }
  art.visible = false
}

function checkVictory(state: GameState, standalone: boolean): void {
  if (state.phase === 'ended') return
  const scenario = state.match.scenario
  if (scenario && scenario.objective !== 'capture') {
    if (scenario.objective === 'timed' && state.time + 1e-8 < scenario.timeLimitSeconds!) return
    const fieldStrength = (side:Side) => {
      let total = 0
      for (const base of side === 'blue' ? state.blueBases : state.redBases) total += base.troops
      for (const p of state.outposts) if (p.side === side) total += p.troops
      for (const p of state.columns) if (!p.arrived && p.side === side) total += p.troops
      return total
    }
    let blue = fieldStrength('blue'), red = fieldStrength('red')
    if (scenario.objective === 'eliminate') {
      blue += reinforcementRemaining(state,'blue')
      red += reinforcementRemaining(state,'red')
      if (blue > 0 && red > 0) return
    } else {
      // Score whole surviving units; simulation damage can be fractional.
      blue = Math.floor(blue)
      red = Math.floor(red)
    }
    state.phase = 'ended'
    state.winner = blue === red ? 'draw' : blue > red ? 'blue' : 'red'
    state.endReason = scenario.objective === 'timed' ? 'time-limit' : 'eliminated'
    return
  }
  const blueDown = state.blueArt.hp <= 0
  const redDown = state.redArt.hp <= 0
  if (blueDown && redDown) {
    state.phase = 'ended'
    state.winner = 'draw'
    state.endReason = 'simultaneous'
  } else if (blueDown) {
    state.phase = 'ended'
    state.winner = 'red'
    state.endReason = state.blueArt.neutralizedBy === 'capture' ? 'captured' : 'destroyed'
  } else if (redDown) {
    state.phase = 'ended'
    state.winner = 'blue'
    state.endReason = state.redArt.neutralizedBy === 'capture' ? 'captured' : 'destroyed'
  } else if (standalone && exhaustedGroundBattle(state)) {
    state.phase = 'ended'
    state.winner = 'draw'
    state.endReason = 'exhausted'
  }
}

// ─── Field works: delayed orders, command links, EW (fieldRules) ─────────────

/** Release delayed deploy orders whose delay has elapsed, in issue order. The
 * unit keeps doing what it was doing meanwhile; an order that became
 * impossible (post lost, no route) is simply not executed. */
function releaseDelayedDeploys(state: GameState): void {
  const works = state.fieldWorks!
  const due = works.orders.filter(order => order.due <= state.time + 1e-9)
  if (!due.length) return
  works.orders = works.orders.filter(order => order.due > state.time + 1e-9)
  for (const order of due) {
    deployTroops(state, order.fromX, order.fromY, order.toX, order.toY, order.side, order.percentage, order.columnId,
      order.exactTroops, order.forbidden ? new Set(order.forbidden) : undefined, order.posture, true)
  }
}

const opposing = (side: Side): Side => side === 'blue' ? 'red' : 'blue'

/** Relay range of a linked post: revision 1 the classic max(2, range+1),
 * revision 2 at least FIELD_WORKS_CONFIG.revision2.relayRange. */
const fieldRelayRange = (state: GameState, outpost: Outpost): number =>
  Math.max(fieldRevision2(state) ? FIELD_WORKS_CONFIG.revision2.relayRange : 2, outpost.range + 1)
/** Roots of the command network: living bases and, from revision 2, the own
 * gun — the command post itself (commandLinked). Without it a side whose bases
 * fell lost every link and fought the rest of the battle blind. */
const commandRoots = (state: GameState, side: Side): Array<{ x: number; y: number }> => {
  const roots: Array<{ x: number; y: number }> = (side === 'blue' ? state.blueBases : state.redBases).filter(base => base.troops > 0)
  const gun = side === 'blue' ? state.blueArt : state.redArt
  if (fieldRevision2(state) && gun.hp > 0) roots.push(gun)
  return roots
}

/** The classic link chain plus EW: a hop whose segment crosses a zone jammed by
 * the enemy is broken (revision 2: a hop with an end inside the zone). Posts
 * still building are linked as leaves (no relay). */
function updateFieldOutpostLinks(state: GameState): void {
  const local = fieldRevision2(state)
  for (const side of ['blue', 'red'] as const) {
    const zones = jammers(state, opposing(side))
    const bases = commandRoots(state, side)
    const own = state.outposts.filter(item => item.side === side)
    const relays = own
      .filter(outpost => outpost.ready && outpost.troops > 0)
      .sort((left, right) => left.y - right.y || left.x - right.x || left.id.localeCompare(right.id))
    for (const outpost of own) outpost.connected = false
    const linked = (outpost: Outpost): boolean => bases.some(base => {
      const range = 3 + getCommunicationRangeModifier(state.match.mapId, outpost.x, outpost.y, base.x, base.y)
      return Math.hypot(outpost.x - base.x, outpost.y - base.y) <= range && !linkThroughJam(zones, outpost, base, local)
    }) || relays.some(other => {
      if (other === outpost || !other.connected) return false
      const range = fieldRelayRange(state, other)
        + getCommunicationRangeModifier(state.match.mapId, other.x, other.y, outpost.x, outpost.y)
      return Math.hypot(outpost.x - other.x, outpost.y - other.y) <= range && !linkThroughJam(zones, other, outpost, local)
    })
    let changed = true
    while (changed) {
      changed = false
      for (const outpost of relays) {
        if (outpost.connected || !linked(outpost)) continue
        outpost.connected = true
        changed = true
      }
    }
    for (const outpost of own) if (!outpost.ready && outpost.troops > 0) outpost.connected = linked(outpost)
  }
}

function updateFieldColumnLinks(state: GameState): void {
  const zones = { blue: jammers(state, 'red'), red: jammers(state, 'blue') }, local = fieldRevision2(state)
  for (const column of state.columns) {
    if (column.troops <= 0 || column.arrived) {
      column.connected = false
      continue
    }
    const jam = zones[column.side]
    const bases = commandRoots(state, column.side)
    column.connected = bases.some(base => {
      const range = 3 + getCommunicationRangeModifier(state.match.mapId, column.x, column.y, base.x, base.y)
      return Math.hypot(column.x - base.x, column.y - base.y) <= range && !linkThroughJam(jam, column, base, local)
    }) || state.outposts.some(outpost => {
      if (outpost.side !== column.side || !outpost.ready || !outpost.connected || outpost.troops <= 0) return false
      const range = fieldRelayRange(state, outpost)
        + getCommunicationRangeModifier(state.match.mapId, outpost.x, outpost.y, column.x, column.y)
      return Math.hypot(outpost.x - column.x, outpost.y - column.y) <= range && !linkThroughJam(jam, outpost, column, local)
    })
  }
}

/** canSideObserveCell under field rules: concealment of dug-in enemy posts,
 * EW observation penalty and, with links, only observers linked to command.
 * Revision 2: concealment never hides a post from its own fire range, and an
 * enemy engaging a unit of `side` is reported whatever the link. */
function fieldWorksSideObservation(state: GameState, side: Side, col: number, row: number): boolean {
  const target = { col, row }, links = linksActive(state)
  if (engagementRevealed(state, side, col, row)) return true
  const { concealment: conceal, floor } = cellDetection(state, side, col, row)
  const zones = jammers(state, opposing(side))
  const sees = (observer: { x: number; y: number }, baseRange: number, adjacency: boolean): boolean => {
    const at = { col: Math.round(observer.x), row: Math.round(observer.y) }
    if (adjacency && Math.max(Math.abs(at.col - col), Math.abs(at.row - row)) <= 1) return true
    const penalty = conceal + (zones.length && inJammedZone(zones, observer.x, observer.y) ? FIELD_WORKS_CONFIG.jamObservationPenalty : 0)
    const range = detectionRange(baseRange + getObservationRangeBonus(state.match.mapId, observer.x, observer.y, col, row), penalty, floor)
    return Math.hypot(observer.x - col, observer.y - row) <= range
      && hasLineOfSight(state.match.mapId, at, target, state.match.terrainRules)
  }
  for (const base of side === 'blue' ? state.blueBases : state.redBases) {
    if (base.troops > 0 && sees(base, 3, false)) return true
  }
  for (const outpost of state.outposts) {
    if (outpost.side !== side || outpost.troops <= 0 || (links && !outpost.connected)) continue
    if (Math.max(Math.abs(outpost.x - col), Math.abs(outpost.y - row)) <= 1) return true
    if (outpost.ready && sees(outpost, outpost.range + 1, false)) return true
  }
  for (const column of state.columns) {
    if (column.side !== side || column.troops <= 0 || column.arrived || (links && !column.connected)) continue
    if (sees(column, 2, true)) return true
  }
  const artillery = side === 'blue' ? state.blueArt : state.redArt
  if (artillery.hp > 0 && sees(artillery, 2, false)) return true
  return state.outposts.some(enemy => {
    if (enemy.side === side || !enemy.ready || enemy.troops <= 0
      || concealedSmallGroup(state, enemy) || enemy.x !== col || enemy.y !== row) return false
    const canFireAt = (own: { x: number; y: number }): boolean => (
      Math.hypot(enemy.x - own.x, enemy.y - own.y) <= enemy.range
      && hasLineOfSight(state.match.mapId, { col: enemy.x, row: enemy.y },
        { col: Math.round(own.x), row: Math.round(own.y) }, state.match.terrainRules)
    )
    return state.outposts.some(own => own.side === side && own.ready && own.troops > 0 && (!links || own.connected) && canFireAt(own))
      || state.columns.some(own => own.side === side && !own.arrived && own.troops > 0 && (!links || own.connected) && canFireAt(own))
  })
}
