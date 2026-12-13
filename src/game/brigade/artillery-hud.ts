import type { BrigadeState } from './model'
import type { Side } from '../../core/types'

/** Cumulative troop losses only: neither shot counts nor gun hit points.
 * Brigade impacts are deliberately absent from the local battalion counters. */
export function brigadeArtilleryTotals(state: Pick<BrigadeState, 'sectors' | 'brigadeArtillery'>, side: Side) {
  const valid = (value: number | undefined) => Number.isFinite(value) ? Math.max(0, value!) : 0
  const brigade = valid(state.brigadeArtillery?.sides[side].troopCasualties)
  const battalions = state.sectors.reduce((total, sector) => total + valid(sector.game.stats.artillery?.[side]?.troopCasualties), 0)
  // Round once after summing, so fractional losses across districts are retained.
  return { brigade: Math.floor(brigade + 1e-6), battalions: Math.floor(battalions + 1e-6) }
}
