import type { GameState, Side } from './game-types'
export interface ArtilleryImpact {
  side: Side
  projectileId: string
  targetId: string
  targetKind: 'troops' | 'artillery'
  amount: number
  col: number
  row: number
}
const listeners = new WeakMap<GameState, (impact: ArtilleryImpact) => void>()
/** Recorder-only observer: no queue is accumulated in AI simulations. */
export function observeArtilleryImpacts(state: GameState, listener: (impact: ArtilleryImpact) => void): void {
  listeners.set(state, listener)
}
export function emitArtilleryImpact(state: GameState, impact: ArtilleryImpact): void {
  if (impact.amount > 0) listeners.get(state)?.(impact)
}
