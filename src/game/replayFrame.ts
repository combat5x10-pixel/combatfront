import { summarizeArtillery } from '../core/artilleryMetrics'
import type { GameState } from '@core/mechanics/mechanic1/game-types'
import { calcVisibleCells } from '@core/mechanics/mechanic1/visible-cells'
import type { ReplayFrame } from '../types'
import { experimental, currentContacts } from '@core/mechanics/mechanic1/terrain-experiment'
import { baseSupplyStatus, hasSupplyRules } from '@core/mechanics/mechanic1/base-supply'

/**
 * Stores a checkpoint without duplicate ticks. A forced checkpoint represents
 * a meaningful transition, so a prior sample from the same simulation tick is
 * replaced with the newer post-transition state.
 */
export function storeReplayFrame(
  frames: ReplayFrame[],
  frame: ReplayFrame,
  force = false,
): void {
  const previous = frames.at(-1)
  if (!previous || previous.tick !== frame.tick) {
    frames.push(frame)
    return
  }
  if (force) frames[frames.length - 1] = frame
}

/** Canonical, serializable observation used by both the recorder and tests. */
export function captureReplayFrame(state: GameState, includeVisibility = true): ReplayFrame {
  return {
    ...(hasSupplyRules(state) ? { supplyChannels: (['blue', 'red'] as const).flatMap(side => baseSupplyStatus(state, side).channels.map(channel => ({ ...channel, side }))) } : {}),
    ...(experimental(state)?{intel:{revision:1 as const,presentation:'units' as const,contacts:[...currentContacts(state,'blue'),...currentContacts(state,'red')]}}:{}),
    ...(state.match.logisticsRules ? {logisticsRules:state.match.logisticsRules} : {}),
    ...(state.match.terrainRules ? { terrainRules: state.match.terrainRules } : {}),
    tick: Math.max(0, Math.floor(state.tick)),
    seconds: Math.max(0, state.gameTime),
    forces: [
      ...state.blueBases.map(base => ({
        id: base.id, side: base.side, x: base.x, y: base.y, troops: base.troops, kind: 'base' as const,
      })),
      ...state.redBases.map(base => ({
        id: base.id, side: base.side, x: base.x, y: base.y, troops: base.troops, kind: 'base' as const,
      })),
      ...state.outposts.map(outpost => ({
        id: outpost.id,
        side: outpost.side,
        x: outpost.x,
        y: outpost.y,
        troops: outpost.troops,
        kind: 'outpost' as const,
        ready: outpost.ready,
        connected: outpost.connected,
      })),
      ...state.columns.filter(column => !column.arrived && column.troops > 0).map(column => ({
        id: column.id,
        side: column.side,
        x: column.x,
        y: column.y,
        troops: column.troops,
        kind: 'column' as const,
        connected: column.connected,
        targetX: column.tx,
        targetY: column.ty,
        // Store only the route already traversed. The complete A* plan would
        // reveal future intent and is represented separately by command events.
        path: column.path.slice(0, Math.max(1, column.pathIndex)),
      })),
    ],
    artillery: [state.blueArt, state.redArt].map(artillery => ({
      id: artillery.id,
      side: artillery.side,
      x: artillery.x,
      y: artillery.y,
      hp: artillery.hp,
      moving: artillery.moving,
      targetX: artillery.targetX,
      targetY: artillery.targetY,
      suppressed: artillery.suppressed,
      redeployTimer: artillery.redeployTimer,
      neutralizedBy: artillery.neutralizedBy,
    })),
    projectiles: state.projectiles.map(projectile => ({
      id: projectile.id,
      side: projectile.side,
      x: projectile.x,
      y: projectile.y,
      tx: projectile.tx,
      ty: projectile.ty,
    })),
    ...(includeVisibility ? { visibleCells: captureReplayVisibility(state) } : {}),
    ...(state.stats.artillery ? { artilleryMetrics: summarizeArtillery(state) } : {}),
    casualties: {
      blue: state.stats.casualties.blue || 0,
      red: state.stats.casualties.red || 0,
    },
  }
}

export function captureReplayVisibility(state: GameState): NonNullable<ReplayFrame['visibleCells']> {
  return { blue: [...calcVisibleCells(state, 'blue')], red: [...calcVisibleCells(state, 'red')] }
}
