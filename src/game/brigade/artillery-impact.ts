import type { GameState, Side } from '../../core/mechanics/mechanic1/game-types'
import type { GridCell } from '../../core/types'
import { getArtilleryDamageTakenMultiplier } from '../../core/maps/terrain'
import { artilleryCounters } from '../../core/artilleryMetrics'
import { experimental, knownForce } from '../../core/mechanics/mechanic1/terrain-experiment'
import { canSideObserveCell } from '../../core/mechanics/mechanic1/update'
import { emitTroopEvent } from '../../core/mechanics/mechanic1/troop-events'
import { emitTerrainEffect, hasTerrainObserver } from '../../core/mechanics/mechanic1/terrain-events'

export interface BrigadeArtilleryTargetImpact {
  targetId: string
  targetKind: 'troops' | 'artillery'
  amount: number
  observed: boolean
}

export interface BrigadeArtilleryCellImpact extends GridCell {
  rolledDamage: number
  troopCasualties: number
  confirmedTroopCasualties: number
  gunDamage: number
  enemyGunsDestroyed: number
  impacts: BrigadeArtilleryTargetImpact[]
}

/** Resolves against the actual local simulation, using the battalion shell's
 * terrain reduction and equal division across co-located targets. Brigade
 * attribution is kept separate: this never increments the local gun's score.
 * Enemy-only damage follows the existing artillery rule in both modes. */
export function applyBrigadeCellImpact(g: GameState, side: Side, cell: GridCell, rolledDamage: number, sourceId: string): BrigadeArtilleryCellImpact {
  const result: BrigadeArtilleryCellImpact = { ...cell, rolledDamage, troopCasualties: 0,
    confirmedTroopCasualties: 0, gunDamage: 0, enemyGunsDestroyed: 0, impacts: [] }
  const enemy: Side = side === 'blue' ? 'red' : 'blue'
  const atCell = (p: { x: number; y: number }) => Math.round(p.x) === cell.col && Math.round(p.y) === cell.row
  const troops = [...(enemy === 'blue' ? g.blueBases : g.redBases),
    ...g.outposts.filter(p => p.side === enemy),
    ...g.columns.filter(p => p.side === enemy && !p.arrived),
  ].filter(p => p.troops > 0 && atCell(p))
  const gun = enemy === 'blue' ? g.blueArt : g.redArt
  const hitGun = gun.hp > 0 && atCell(gun)
  const targets = troops.length + Number(hitGun)
  if (!targets) return result
  const rawDamage = rolledDamage / targets,cover = getArtilleryDamageTakenMultiplier(g.match.mapId, cell.col, cell.row),damage = rawDamage * cover
  const addImpact = (targetId: string, targetKind: 'troops' | 'artillery', amount: number, observed: boolean) => {
    if (amount <= 0) return
    result.impacts.push({ targetId, targetKind, amount, observed })
    if(g.match.terrainRules===2&&hasTerrainObserver(g))emitTerrainEffect(g,{side,sourceId,targetId,to:{...cell},terrain:{kind:'artillery',terrainRules:2,cover,height:1,exposure:1,rawDamage,adjustedDamage:damage,actualDamage:amount}})
    g.damageNumbers.push({ x: cell.col, y: cell.row, originX: cell.col, originY: cell.row,
      visibleTo: observed ? [enemy, side] : [enemy], value: Math.round(amount), alpha: 1 })
  }
  if (hitGun) {
    const observed = experimental(g) ? knownForce(g, side, gun) : canSideObserveCell(g, side, cell.col, cell.row)
    const actual = Math.min(gun.hp, damage)
    gun.hp = Math.max(0, gun.hp - actual)
    result.gunDamage = actual
    addImpact(gun.id, 'artillery', actual, observed)
    if (gun.hp <= 0) {
      gun.neutralizedBy = 'shell'
      gun.moving = false; gun.targetX = null; gun.targetY = null; gun.suppressed = true
      result.enemyGunsDestroyed = 1
      // This is a loss of the defending battalion's gun, not a kill credited
      // to the attacking battalion. The brigade event owns the attribution.
      artilleryCounters(g)[enemy].ownGunsLost++
    }
  }
  for (const target of troops) {
    const observed = experimental(g) ? knownForce(g, side, target) : canSideObserveCell(g, side, cell.col, cell.row)
    const before = target.troops
    const remaining = Math.max(0, before - damage)
    target.troops = remaining < 1 ? 0 : remaining
    const actual = before - target.troops
    if ('assaultMission' in target && target.assaultMission) target.assaultMission.troops *= target.troops / before
    // Selected transfer cohorts must lose exactly their share of casualties.
    emitTroopEvent(g, { type: 'loss', id: target.id, before, after: target.troops })
    g.stats.casualties[enemy] = (g.stats.casualties[enemy] || 0) + actual
    result.troopCasualties += actual
    if (observed) result.confirmedTroopCasualties += actual
    addImpact(target.id, 'troops', actual, observed)
  }
  return result
}
