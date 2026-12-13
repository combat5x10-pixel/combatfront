import { CONFIG } from './config'
import type { Base, Side } from './game-types'

export interface BaseDefenseExchange {
  baseAccuracy: number
  attackerAccuracy: number
  damageToAttackers: number
  damageToBase: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export type BaseDefenseRing = 0 | 1 | 2 | 3

export function getBaseDefenseRing(
  unitX: number,
  unitY: number,
  baseX: number,
  baseY: number,
): BaseDefenseRing {
  const distance = Math.max(Math.abs(unitX - baseX), Math.abs(unitY - baseY))
  if (distance <= CONFIG.baseContactRange + 0.05) return 1
  if (distance <= 2.05) return 2
  if (distance <= CONFIG.baseFireRange + 0.05) return 3
  return 0
}

/** Only the first ring stops a moving column and permits direct exchange. */
export function isInBaseContactZone(
  unitX: number,
  unitY: number,
  baseX: number,
  baseY: number,
): boolean {
  return getBaseDefenseRing(unitX, unitY, baseX, baseY) === 1
}

export function isInBaseFireZone(
  unitX: number,
  unitY: number,
  baseX: number,
  baseY: number,
): boolean {
  return getBaseDefenseRing(unitX, unitY, baseX, baseY) > 0
}

export function getBaseFireCoefficient(ring: BaseDefenseRing): number {
  return CONFIG.baseFireFalloff[ring]
}

/** Stable one-attacker-to-one-base assignment for overlapping defense zones. */
export function selectContactBase(
  bases: readonly Base[],
  attackerSide: Side,
  attackerX: number,
  attackerY: number,
): Base | undefined {
  return bases
    .filter(
      base => base.side !== attackerSide
        && base.troops > 0
        && isInBaseContactZone(attackerX, attackerY, base.x, base.y),
    )
    .sort((a, b) => {
      const distanceA = Math.max(Math.abs(attackerX - a.x), Math.abs(attackerY - a.y))
      const distanceB = Math.max(Math.abs(attackerX - b.x), Math.abs(attackerY - b.y))
      return distanceA - distanceB || a.y - b.y || a.x - b.x
    })[0]
}

/**
 * Deterministic expected firepower for one exchange.
 *
 * Relative strength moves accuracy inside the requested ranges. Absolute
 * strength then scales the amount of fire, using the initial 25-troop base as
 * the neutral coefficient. Avoiding a per-frame random roll preserves the
 * 75–90% / 25–40% balance without another source of PvP divergence.
 */
export function calculateBaseDefenseExchange(
  defenders: number,
  attackers: number,
  dt = 1,
): BaseDefenseExchange {
  const safeDefenders = Math.max(0, defenders)
  const safeAttackers = Math.max(0, attackers)
  const safeDt = Math.max(0, dt)
  const total = safeDefenders + safeAttackers

  if (safeDefenders <= 0 || safeAttackers <= 0 || total <= 0 || safeDt <= 0) {
    return {
      baseAccuracy: CONFIG.baseHitChanceMin,
      attackerAccuracy: CONFIG.attackerHitChanceMin,
      damageToAttackers: 0,
      damageToBase: 0,
    }
  }

  const defenderShare = safeDefenders / total
  const attackerShare = safeAttackers / total
  const baseAccuracy = clamp(
    CONFIG.baseHitChanceMin
      + (CONFIG.baseHitChanceMax - CONFIG.baseHitChanceMin) * defenderShare,
    CONFIG.baseHitChanceMin,
    CONFIG.baseHitChanceMax,
  )
  const attackerAccuracy = clamp(
    CONFIG.attackerHitChanceMin
      + (CONFIG.attackerHitChanceMax - CONFIG.attackerHitChanceMin) * attackerShare,
    CONFIG.attackerHitChanceMin,
    CONFIG.attackerHitChanceMax,
  )

  const baseForce = safeDefenders / CONFIG.baseDefenseReferenceTroops
  const attackerForce = safeAttackers / CONFIG.baseDefenseReferenceTroops

  return {
    baseAccuracy,
    attackerAccuracy,
    damageToAttackers: CONFIG.baseDefenseDamage * baseAccuracy * baseForce * safeDt,
    damageToBase: CONFIG.baseDefenseDamage * attackerAccuracy * attackerForce * safeDt,
  }
}
