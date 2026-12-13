import type { MapCell } from './types'
import type {TileParameters} from './workshopParameterSchema'
export {TILE_PARAMETER_LIMITS,validTileOverrides,type TileParameters,type TileOverrides} from './workshopParameterSchema'
import { cellArtilleryDamageMultiplier, cellConstructionTimeMultiplier, cellDirectDamageMultiplier,
  cellMovementMultiplier, cellObstructionHeight } from './terrain'

export function resolvedCellEffects(cell:MapCell):TileParameters['effects'] {
  return { movement:cellMovementMultiplier(cell), directDamage:cellDirectDamageMultiplier(cell),
    artilleryDamage:cellArtilleryDamageMultiplier(cell), construction:cellConstructionTimeMultiplier(cell),
    obstructionM:cellObstructionHeight(cell) }
}

export function resolvedComposition(cell:MapCell):TileParameters['composition'] {
  if (cell.composition) return cell.composition
  const layers=cell.layers
  return { forest:Number(layers.vegetation==='forest'), buildings:Number(layers.structures!=='none'),
    wet:Number(layers.surface==='waterlogged'), rough:Number(layers.surface==='rough'), road:Number(layers.road==='road') }
}
