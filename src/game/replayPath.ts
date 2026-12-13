import type { GridCell, Side } from '@core/types'
import type { ReplayForce } from '../types'

export type ReplayPerspective = Side | 'full'

function key(cell: GridCell): string {
  return `${cell.col},${cell.row}`
}

function sameCell(left: GridCell, right: GridCell): boolean {
  return left.col === right.col && left.row === right.row
}

/**
 * Split a recorded grid route into the contiguous pieces the selected
 * perspective is allowed to see. An enemy route is exposed only while both
 * adjoining cells are visible; own and post-battle full views receive it all.
 */
export function replayPathSegments(
  force: ReplayForce,
  perspective: ReplayPerspective,
  visibleCells: readonly string[] = [],
): GridCell[][] {
  if (force.kind !== 'column' || !Array.isArray(force.path) || force.path.length < 2) return []
  const path = force.path.reduce<GridCell[]>((result, cell) => {
    const normalized = { col: Math.round(cell.col), row: Math.round(cell.row) }
    if (!result.length || !sameCell(result[result.length - 1], normalized)) result.push(normalized)
    return result
  }, [])
  if (path.length < 2) return []
  if (perspective === 'full' || perspective === force.side) return [path]

  const visible = new Set(visibleCells)
  const result: GridCell[][] = []
  let segment: GridCell[] = []
  for (const cell of path) {
    if (visible.has(key(cell))) {
      segment.push(cell)
      continue
    }
    if (segment.length >= 2) result.push(segment)
    segment = []
  }
  if (segment.length >= 2) result.push(segment)
  return result
}
