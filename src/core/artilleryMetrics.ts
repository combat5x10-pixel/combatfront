import type { Side } from './types'
import type { GameState } from './mechanics/mechanic1/game-types'

/** Cumulative engine counters, attributed at actual launch/impact, never inferred
 * from issued orders or whole-battle casualty changes. Preserved in snapshots. */
export interface ArtilleryCounters {
  revision: 1
  /** A legacy remote checkpoint skipped unobserved simulation time. */
  partial?: true
  trackingStartedAtSeconds: number
  shotsFired: number
  shotsResolved: number
  effectiveShots: number
  troopCasualties: number
  gunDamage: number
  enemyGunsDestroyedByShells: number
  enemyGunsNeutralized: number
  ownGunsLost: number
  readyIdleSeconds: number
  readyStreakSeconds: number
  eligibleSeconds: number
  /** Live UI uses only damage to targets observable at impact. */
  confirmedTroopCasualties: number
  confirmedEffectiveShots: number
}

export interface ArtilleryBattleMetrics extends ArtilleryCounters {
  complete: boolean
  durationSeconds: number
  /** Troop casualties per launched shell, including misses/in-flight shells. */
  efficiency: number
  /** Troop casualties per minute of the measured battle interval. */
  casualtiesPerMinute: number
  /** Fraction of resolved shells that caused troop or gun damage. */
  effectiveShotRate: number
  /** Fraction of available stationary time spent reloading; not a target-quality score. */
  utilizationRate: number
}

export function createArtilleryCounters(startedAt = 0): Record<Side, ArtilleryCounters> {
  const side = (): ArtilleryCounters => ({
    revision: 1, trackingStartedAtSeconds: Math.max(0, startedAt), shotsFired: 0,
    shotsResolved: 0, effectiveShots: 0, troopCasualties: 0, gunDamage: 0,
    enemyGunsDestroyedByShells: 0, enemyGunsNeutralized: 0, ownGunsLost: 0,
    readyIdleSeconds: 0, readyStreakSeconds: 0, eligibleSeconds: 0,
    confirmedTroopCasualties: 0, confirmedEffectiveShots: 0,
  })
  return { blue: side(), red: side() }
}

export function artilleryCounters(state: GameState): Record<Side, ArtilleryCounters> {
  // Continuing a legacy battle is explicitly partial, never a fabricated zero
  // for the first part of that battle.
  if (!state.stats.artillery) {
    state.stats.artillery = createArtilleryCounters(state.gameTime)
    for (const projectile of state.projectiles) {
      if (!projectile.arrived) state.stats.artillery[projectile.side].shotsFired++
    }
  }
  return state.stats.artillery
}

export function summarizeArtillery(state: GameState): Record<Side, ArtilleryBattleMetrics> | undefined {
  const counters = state.stats.artillery
  if (!counters) return undefined
  const summary = (side: Side): ArtilleryBattleMetrics => {
    const c = counters[side]
    const measuredSeconds = Math.max(0, state.gameTime - c.trackingStartedAtSeconds)
    return {
      ...c,
      complete: !c.partial && c.trackingStartedAtSeconds === 0,
      durationSeconds: state.gameTime,
      efficiency: c.shotsFired > 0 ? c.troopCasualties / c.shotsFired : 0,
      casualtiesPerMinute: measuredSeconds > 0 ? c.troopCasualties * 60 / measuredSeconds : 0,
      effectiveShotRate: c.shotsResolved > 0 ? c.effectiveShots / c.shotsResolved : 0,
      utilizationRate: c.eligibleSeconds > 0 ? Math.max(0, Math.min(1, 1 - c.readyIdleSeconds / c.eligibleSeconds)) : 0,
    }
  }
  return { blue: summary('blue'), red: summary('red') }
}

/** Public validation shared with snapshot hydration. No side can claim more
 * results than shots, or more confirmed damage than actual engine damage. */
export function validArtilleryCounters(value: unknown): value is Record<Side, ArtilleryCounters> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const sides = value as Record<string, unknown>
  if (Object.keys(sides).some(key => key !== 'blue' && key !== 'red')) return false
  const expected = Object.keys(createArtilleryCounters().blue)
  return (['blue', 'red'] as const).every(side => {
    const c = sides[side] as ArtilleryCounters | undefined
    if (!c || typeof c !== 'object' || Array.isArray(c) || c.revision !== 1) return false
    if (Object.keys(c).some(key => key !== 'partial' && !expected.includes(key)) || (c.partial !== undefined && c.partial !== true)) return false
    if (!expected.every(key => typeof c[key as keyof ArtilleryCounters] === 'number' && Number.isFinite(c[key as keyof ArtilleryCounters]) && Number(c[key as keyof ArtilleryCounters]) >= 0 && Number(c[key as keyof ArtilleryCounters]) <= 1e9)) return false
    return ['shotsFired', 'shotsResolved', 'effectiveShots', 'confirmedEffectiveShots', 'enemyGunsDestroyedByShells', 'enemyGunsNeutralized', 'ownGunsLost'].every(key => Number.isSafeInteger(c[key as keyof ArtilleryCounters]))
      && c.shotsResolved <= c.shotsFired
      && c.effectiveShots <= c.shotsResolved
      && c.confirmedEffectiveShots <= c.effectiveShots
      && c.confirmedTroopCasualties <= c.troopCasualties + 1e-6
      && c.readyIdleSeconds <= c.eligibleSeconds + 1e-6
      && c.readyStreakSeconds <= c.readyIdleSeconds + 1e-6
      && c.enemyGunsDestroyedByShells <= c.enemyGunsNeutralized
      && c.enemyGunsNeutralized <= 1 && c.ownGunsLost <= 1
  })
}

/** Strip unknown fields and recompute derived ratios at storage boundaries. */
export function normalizeArtilleryMetric(value: unknown): ArtilleryBattleMetrics | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const source = value as Record<string, unknown>
  const raw = Object.fromEntries(Object.keys(createArtilleryCounters().blue).map(key => [key, source[key]]))
  if (source.partial !== undefined) raw.partial = source.partial
  if (!validArtilleryCounters({ blue: raw, red: raw })) return undefined
  const c = raw as unknown as ArtilleryCounters
  const duration = source.durationSeconds
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration < c.trackingStartedAtSeconds || duration > 86400 || typeof source.complete !== 'boolean') return undefined
  const measured = duration - c.trackingStartedAtSeconds
  if (c.eligibleSeconds > measured + 0.001) return undefined
  return {
    ...c, complete: source.complete && !c.partial && c.trackingStartedAtSeconds === 0, durationSeconds: duration,
    efficiency: c.shotsFired > 0 ? c.troopCasualties / c.shotsFired : 0,
    casualtiesPerMinute: measured > 0 ? c.troopCasualties * 60 / measured : 0,
    effectiveShotRate: c.shotsResolved > 0 ? c.effectiveShots / c.shotsResolved : 0,
    utilizationRate: c.eligibleSeconds > 0 ? Math.max(0, Math.min(1, 1 - c.readyIdleSeconds / c.eligibleSeconds)) : 0,
  }
}

export function normalizeArtilleryMetrics(value: unknown): Record<Side, ArtilleryBattleMetrics> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const source = value as Record<string, unknown>
  const blue = normalizeArtilleryMetric(source.blue)
  const red = normalizeArtilleryMetric(source.red)
  return blue && red ? { blue, red } : undefined
}
