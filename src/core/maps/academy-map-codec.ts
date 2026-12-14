/** Compact storage for constructor-generated academy maps.
 * Cells repeat a few terrain kinds, so each map keeps a palette of cells without
 * their elevation and grid position, plus [palette index, elevation] per cell.
 * Unpacking restores every cell with the original key order. */
export interface PackedAcademyMap {
  tier: string
  terrain: string
  map: Record<string, unknown> & { id: string; cols: number; rows: number }
  palette: Array<Record<string, unknown> & { visual: Record<string, unknown> }>
  cells: Array<[number, number]>
}
type Cell = Record<string, unknown> & { elevationM: number; visual: Record<string, unknown> & { col: number; row: number } }

export function packAcademyMap(entry: { tier: string; terrain: string; map: Record<string, unknown> & { id: string; cols: number; rows: number; cells: Cell[] } }): PackedAcademyMap {
  const { cells, ...map } = entry.map
  const palette: PackedAcademyMap['palette'] = [], index = new Map<string, number>()
  const packed = cells.map((cell, i) => {
    const { visual: { col, row, ...visual }, elevationM, ...rest } = cell
    if (col !== i % map.cols || row !== Math.floor(i / map.cols)) throw new Error(`Academy map ${map.id}: cell ${i} is out of grid order`)
    const kind = { ...rest, visual }
    const key = JSON.stringify(kind)
    if (!index.has(key)) { index.set(key, palette.length); palette.push(kind) }
    return [index.get(key)!, elevationM] as [number, number]
  })
  return { tier: entry.tier, terrain: entry.terrain, map, palette, cells: packed }
}

export function unpackAcademyCells(entry: PackedAcademyMap): Cell[] {
  return entry.cells.map(([kind, elevationM], i) => {
    const { schemaVersion, label, layers, visual, ...rest } = entry.palette[kind] as Record<string, unknown> & { visual: Record<string, unknown> }
    return { schemaVersion, label, elevationM, layers, ...rest, visual: { col: i % entry.map.cols, row: Math.floor(i / entry.map.cols), ...visual } } as Cell
  })
}
