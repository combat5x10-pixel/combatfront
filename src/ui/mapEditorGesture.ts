import { GRID } from '../core/mechanics/mechanic1/config'

export interface GridPoint { x: number; y: number }

export function cellAt(point: GridPoint): number {
  const col = Math.max(0, Math.min(GRID.cols - 1, Math.floor(point.x)))
  const row = Math.max(0, Math.min(GRID.rows - 1, Math.floor(point.y)))
  return row * GRID.cols + col
}

/** Sample between pointer events so a quick swipe paints a continuous line. */
export function strokeCells(points: readonly GridPoint[]): number[] {
  const cells = new Set<number>()
  points.forEach((b, i) => {
    const a = points[i - 1] ?? b
    const count = Math.max(1, Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 4))
    for (let step = 0; step <= count; step++) {
      cells.add(cellAt({ x: a.x + (b.x - a.x) * step / count, y: a.y + (b.y - a.y) * step / count }))
    }
  })
  return Array.from(cells)
}

/** Cell centres define the fill. The closing edge is implicit on finger release. */
export function enclosedCells(points: readonly GridPoint[]): number[] {
  if (points.length < 3) return strokeCells(points)
  const result: number[] = []
  for (let row = 0; row < GRID.rows; row++) {
    for (let col = 0; col < GRID.cols; col++) {
      let inside = false
      const x = col + 0.5, y = row + 0.5
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[i], b = points[j]
        if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside
      }
      if (inside) result.push(row * GRID.cols + col)
    }
  }
  return result.length ? result : strokeCells(points)
}
