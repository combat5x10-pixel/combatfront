// Physical sector: 5 km × 10 km, represented by 10 × 20 cells of 500 m
// Red side at top (y=0), Blue side at bottom (y=19)
export const GRID = { cols: 10, rows: 20 } as const

export const BRIGADE_ARTILLERY_FLANK_DEPTH = 4

export const CONFIG = {
  troopSpeed: 2.5,               // cells/sec for columns
  artSpeed: 1.5,                 // cells/sec for artillery movement
  combatDamage: 2,               // damage/sec between outposts
  artilleryReload: 8,            // seconds
  artilleryDamageMin: 3,
  artilleryDamageSpread: 3,
  artilleryFogRadius: 4,         // cells — outpost must be within this to reveal enemy art
  artilleryProjectileSpeed: 6,   // cells/sec
  buildTime: 3,                  // seconds to build an outpost
  upgradeTime: 5,                // seconds to upgrade
  detectionRange: 1,             // extra detection beyond outpost range
  baseTroopsMax: 50,
  baseDefenseDamage: 2,          // base-fire reference damage/sec
  baseContactRange: 1,           // only this ring stops a moving column
  baseFireRange: 3,
  baseFireFalloff: [0, 1, 0.5, 0.2] as const,
  baseCellCount: 4,
  baseDefenseReferenceTroops: 25,
  baseHitChanceMin: 0.75,
  baseHitChanceMax: 0.90,
  attackerHitChanceMin: 0.25,
  attackerHitChanceMax: 0.40,
  artilleryGroundDetectRange: 2,
  artilleryContactRange: 1,
  artilleryGuardDamage: 0.5,
  artilleryRedeployTime: 3,
  artilleryCaptureSpeedMultiplier: 1 / 3,
  artilleryFlankDepth: 3,
  artilleryRaidDamage: [0, 1, 1.8, 2.4, 3] as const,
} as const
