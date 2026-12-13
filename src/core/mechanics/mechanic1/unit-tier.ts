export type UnitTier = 1 | 2 | 3 | 4

export interface TierVisual {
  width: number
  height: number
  fontSize: number
}

export const TIER_VISUALS: Record<UnitTier, TierVisual> = {
  1: { width: 36, height: 34, fontSize: 20 },
  2: { width: 44, height: 42, fontSize: 21 },
  3: { width: 50, height: 44, fontSize: 21 },
  4: { width: 50, height: 50, fontSize: 22 },
}

export function troopsToTier(troops: number): UnitTier {
  if (troops < 20) return 1
  if (troops < 50) return 2
  if (troops < 75) return 3
  return 4
}
