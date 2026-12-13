import type { GridCell } from '../types'
import { getMapDefinition } from './catalog'
import { getTraversalInfo } from './terrain'
import type { MapId } from './types'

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
  const { cols, rows } = map
  if (
    start.col < 0 || start.col >= cols || start.row < 0 || start.row >= rows
    || goal.col < 0 || goal.col >= cols || goal.row < 0 || goal.row >= rows
  ) return null
  // Preserve the legacy fractional-coordinate API. Game commands use cells.
  if (![start.col, start.row, goal.col, goal.row].every(Number.isInteger)) {
    return findFractionalPath(mapId, start, goal, blockedCells)
  }
  const startIndex = start.row * cols + start.col
  const goalIndex = goal.row * cols + goal.col
  if (startIndex === goalIndex) return [goal]
  // Hovering over water or an occupied destination must not explore the map.
  if (blockedCells.has(key(goal)) || !map.cells[goalIndex].layers.passable) return null

  const size = cols * rows
  const open = new Set<number>([startIndex])
  const cameFrom = new Int32Array(size).fill(-1)
  const gScore = new Float64Array(size).fill(Infinity)
  const hScore = new Float64Array(size)
  const blocked = new Uint8Array(size)
  for (let index = 0; index < size; index++) {
    const col = index % cols, row = Math.floor(index / cols)
    hScore[index] = Math.hypot(col - goal.col, row - goal.row) * 0.8
    if (blockedCells.has(`${col},${row}`)) blocked[index] = 1
  }
  gScore[startIndex] = 0

  while (open.size > 0) {
    let currentIndex = -1
    let bestF = Infinity, bestH = Infinity, bestRow = Infinity, bestCol = Infinity
    for (const candidate of open) {
      const col = candidate % cols, row = Math.floor(candidate / cols)
      const h = hScore[candidate], f = gScore[candidate] + h
      // Identical tie-breaking and insertion order keep routes deterministic.
      if (f < bestF || f === bestF && (h < bestH || h === bestH &&
        (row < bestRow || row === bestRow && col < bestCol))) {
        currentIndex = candidate; bestF = f; bestH = h; bestRow = row; bestCol = col
      }
    }
    if (currentIndex === goalIndex) {
      const path: GridCell[] = [goal]
      let cursor = goalIndex
      while (cameFrom[cursor] !== -1) {
        cursor = cameFrom[cursor]
        path.push({ col: cursor % cols, row: Math.floor(cursor / cols) })
      }
      return path.reverse()
    }
    open.delete(currentIndex)
    const current = { col: currentIndex % cols, row: Math.floor(currentIndex / cols) }
    for (const direction of DIRECTIONS) {
      const neighbour = { col: current.col + direction.col, row: current.row + direction.row }
      if (neighbour.col < 0 || neighbour.col >= cols || neighbour.row < 0 || neighbour.row >= rows) continue
      const next = neighbour.row * cols + neighbour.col
      if (blocked[next] && next !== startIndex) continue
      // Terrain remains live: temporary blockages and map edits are respected.
      const traversal = getTraversalInfo(mapId, current, neighbour)
      if (!traversal.passable) continue
      const distance = direction.col !== 0 && direction.row !== 0 ? Math.SQRT2 : 1
      const tentative = gScore[currentIndex] + distance / Math.max(0.1, traversal.speedMultiplier)
      if (tentative + 1e-9 >= gScore[next]) continue
      cameFrom[next] = currentIndex
      gScore[next] = tentative
      open.add(next)
    }
  }
  return null
}

function findFractionalPath(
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
