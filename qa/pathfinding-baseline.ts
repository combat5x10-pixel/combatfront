// Reference implementation from cc406d0, for route equivalence checks only.
import type { GridCell } from '../src/core/types'
import { getMapDefinition } from '../src/core/maps/catalog'
import { getTraversalInfo } from '../src/core/maps/terrain'
import type { MapId } from '../src/core/maps/types'

const DIRECTIONS: readonly GridCell[] = [
  { col: 0, row: -1 },
  { col: 1, row: 0 },
  { col: 0, row: 1 },
  { col: -1, row: 0 },
  { col: 1, row: -1 },
  { col: 1, row: 1 },
  { col: -1, row: 1 },
  { col: -1, row: -1 },
]

function key(cell: GridCell): string {
  return `${cell.col},${cell.row}`
}

function parseKey(value: string): GridCell {
  const [col, row] = value.split(',').map(Number)
  return { col, row }
}

function heuristic(a: GridCell, b: GridCell): number {
  // Fastest possible terrain is a road at 1.25×, so 0.8 keeps A* admissible.
  return Math.hypot(a.col - b.col, a.row - b.row) * 0.8
}

export function findPath(
  mapId: MapId,
  start: GridCell,
  goal: GridCell,
  blockedCells: ReadonlySet<string> = new Set(),
): GridCell[] | null {
  const map = getMapDefinition(mapId)
  if (
    start.col < 0 || start.col >= map.cols || start.row < 0 || start.row >= map.rows
    || goal.col < 0 || goal.col >= map.cols || goal.row < 0 || goal.row >= map.rows
  ) return null

  const startKey = key(start)
  const goalKey = key(goal)
  const open = new Set<string>([startKey])
  const cameFrom = new Map<string, string>()
  const gScore = new Map<string, number>([[startKey, 0]])

  while (open.size > 0) {
    let currentKey = ''
    let bestF = Infinity, bestH = Infinity, bestRow = Infinity, bestCol = Infinity
    for (const candidate of open) {
      const point = parseKey(candidate)
      const h = heuristic(point, goal)
      const f = (gScore.get(candidate) ?? Infinity) + h
      if (f < bestF || f === bestF && (h < bestH || h === bestH &&
        (point.row < bestRow || point.row === bestRow && point.col < bestCol))) {
        currentKey = candidate; bestF = f; bestH = h; bestRow = point.row; bestCol = point.col
      }
    }

    if (currentKey === goalKey) {
      const path: GridCell[] = [goal]
      let cursor = goalKey
      while (cameFrom.has(cursor)) {
        cursor = cameFrom.get(cursor)!
        path.push(parseKey(cursor))
      }
      return path.reverse()
    }

    open.delete(currentKey)
    const current = parseKey(currentKey)
    for (const direction of DIRECTIONS) {
      const neighbour = {
        col: current.col + direction.col,
        row: current.row + direction.row,
      }
      if (
        neighbour.col < 0 || neighbour.col >= map.cols
        || neighbour.row < 0 || neighbour.row >= map.rows
      ) continue
      const neighbourKey = key(neighbour)
      if (blockedCells.has(neighbourKey) && neighbourKey !== startKey) continue

      const traversal = getTraversalInfo(mapId, current, neighbour)
      if (!traversal.passable) continue
      const geometricCost = direction.col !== 0 && direction.row !== 0 ? Math.SQRT2 : 1
      const tentative = (gScore.get(currentKey) ?? Infinity)
        + geometricCost / Math.max(0.1, traversal.speedMultiplier)
      if (tentative + 1e-9 >= (gScore.get(neighbourKey) ?? Infinity)) continue
      cameFrom.set(neighbourKey, currentKey)
      gScore.set(neighbourKey, tentative)
      open.add(neighbourKey)
    }
  }

  return null
}
