import { artilleryFirebasePayload } from '../game/artilleryStorage'
import { parseGameCheckpoint, type GameCheckpoint } from './syncValidation'
import type { GameState } from '../core/mechanics/mechanic1/game-types'

/** Validate before JSON normalization: it must never disguise NaN/invalid state.
 * Optional engine fields may be undefined, which Firebase's SDK rejects even
 * though our snapshot validator correctly permits their absence. Normalize only
 * the wire copy; keep the host simulation and full local archives intact. */
export function checkpointFirebasePayload(checkpoint: GameCheckpoint, artilleryReady: boolean): GameCheckpoint {
  const parsed = parseGameCheckpoint(checkpoint)
  if (!parsed) throw new Error('Некорректная контрольная точка')
  // Existing Firebase rooms have an immutable strict schema. Reinforcement use
  // is losslessly represented there by live troops + cumulative casualties − 100;
  // the receiver restores its budget after hydration. Full local snapshots retain it.
  // Only these two containers are edited before normalization. Cloning every
  // troop/path here copied the whole checkpoint twice; JSON normalization below
  // already detaches the final wire payload from all nested simulation objects.
  const source=parsed.state as GameState
  const state={...source,match:{...source.match}}
  delete state.match.battleLimits
  delete state.battleBudget
  const remote={...parsed,state}
  return JSON.parse(JSON.stringify(artilleryFirebasePayload(remote, artilleryReady))) as GameCheckpoint
}
