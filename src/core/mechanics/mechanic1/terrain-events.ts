import type { GridCell, Side } from '../../types'
import type { GameState } from './game-types'

/** Values used by the engine, not inferred casualty attribution from sampled frames. */
export interface TerrainCombatEvidence {
  kind: 'blocked' | 'direct' | 'artillery'
  terrainRules: 2
  cover: number
  height: number
  exposure: number
  rawDamage: number
  adjustedDamage: number
  /** Present only where this exact engine hit has a known applied result. */
  actualDamage?: number
  blocker?: GridCell
}
export interface TerrainEffect {
  side: Side
  sourceId: string
  targetId: string
  from?: GridCell
  to: GridCell
  terrain: TerrainCombatEvidence
}
const listeners = new WeakMap<GameState, (effect: TerrainEffect) => void>()
export function observeTerrainEffects(state: GameState, listener: (effect: TerrainEffect) => void): void {
  listeners.set(state, listener)
}
export function hasTerrainObserver(state: GameState): boolean { return listeners.has(state) }
export function emitTerrainEffect(state: GameState, effect: TerrainEffect): void {
  if (state.match.terrainRules === 2) listeners.get(state)?.(effect)
}
