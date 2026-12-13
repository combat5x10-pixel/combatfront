import data from './visual-water-geometry.json'
import type { MapDefinition, MapEdge } from './types'

/** Water geometry is traced and compiled offline; phones only load the result. */
export function auditedHydrology(map: MapDefinition): MapDefinition {
  const geometry = (data as Record<string, {blockedCells:number[];edges:MapEdge[]}>)[map.id]
  if (!geometry) throw new Error(`Missing audited hydrology: ${map.id}`)
  const cells = map.cells.map((cell, i) => {
    if (!geometry.blockedCells.includes(i)) return cell
    return { ...cell, layers:{...cell.layers,passable:false}, effects:cell.effects ? {...cell.effects,movement:0} : undefined }
  })
  return { ...map, cells, edges:geometry.edges }
}
