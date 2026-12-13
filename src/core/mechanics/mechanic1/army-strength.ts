import type { GameState, Side } from './game-types'

/** Public army totals; revealing strength does not reveal unit coordinates. */
export function armyStrength(state: GameState, side: Side) {
  const bases = (side === 'blue' ? state.blueBases : state.redBases)
    .reduce((sum, p) => sum + Math.max(0, p.troops), 0)
  let field = 0
  for (const p of state.outposts) if (p.side === side) field += Math.max(0, p.troops)
  for (const p of state.columns) if (p.side === side && !p.arrived) field += Math.max(0, p.troops)
  const roundedBases = Math.floor(bases)
  const roundedField = Math.floor(field)
  return { bases: roundedBases, field: roundedField, total: roundedBases + roundedField }
}
