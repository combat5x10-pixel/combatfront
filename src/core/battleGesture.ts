import type { GridCell, Side } from './types'
import type { GameState } from './mechanics/mechanic1/game-types'
import { GRID } from './mechanics/mechanic1/config'

/** All presentation coordinates are canvas-local CSS pixels, never device pixels. */
export interface BattlePoint { x: number; y: number }
export interface BattleViewport { x: number; y: number; width: number; height: number; side: Side; flipRows?: boolean }
export interface CapturedBattleSource {
  kind: 'base' | 'outpost' | 'artillery'
  id: string
  side: Side
}
export interface BattleGesture {
  pointerId: number
  source: CapturedBattleSource
  originCell: GridCell
  startPoint: BattlePoint
  point: BattlePoint
  targetCell: GridCell | null
  leftOriginCell: boolean
}

/** Outside the battlefield is not a target: in particular, do not snap to an edge. */
export function battleCellAt(point: BattlePoint, viewport: BattleViewport): GridCell | null {
  const { x, y, width, height, side } = viewport
  if (!(width > 0 && height > 0) || !Number.isFinite(point.x) || !Number.isFinite(point.y)
    || point.x < x || point.y < y || point.x >= x + width || point.y >= y + height) return null
  const col = Math.floor((point.x - x) / width * GRID.cols)
  const displayRow = Math.floor((point.y - y) / height * GRID.rows)
  return { col, row: (viewport.flipRows ?? side === 'red') ? GRID.rows - 1 - displayRow : displayRow }
}

export function battleCellRect(cell: GridCell, viewport: BattleViewport) {
  const width = viewport.width / GRID.cols, height = viewport.height / GRID.rows
  const row = (viewport.flipRows ?? viewport.side === 'red') ? GRID.rows - 1 - cell.row : cell.row
  return { x: viewport.x + cell.col * width, y: viewport.y + row * height, width, height }
}

export function battleCellCenter(cell: GridCell, viewport: BattleViewport): BattlePoint {
  const rect = battleCellRect(cell, viewport)
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

export function resolveCapturedSource(state: GameState, source: CapturedBattleSource): GridCell | null {
  const bases = source.side === 'blue' ? state.blueBases : state.redBases
  const unit = source.kind === 'base' ? bases.find(item => item.id === source.id && item.side === source.side)
    : source.kind === 'outpost' ? state.outposts.find(item => item.id === source.id && item.side === source.side)
    : (source.side === 'blue' ? state.blueArt : state.redArt)
  if (!unit || unit.id !== source.id || unit.side !== source.side) return null
  if ('hp' in unit ? unit.hp <= 0 : unit.troops <= 0) return null
  return { col: Math.round(unit.x), row: Math.round(unit.y) }
}

export function capturedSourceReady(state: GameState, source: CapturedBattleSource): boolean {
  if (!resolveCapturedSource(state, source)) return false
  if (source.kind !== 'artillery') return true
  const art = source.side === 'blue' ? state.blueArt : state.redArt
  const reload = source.side === 'blue' ? state.blueArtReload : state.redArtReload
  return reload <= 0 && !art.moving && !art.suppressed && art.redeployTimer <= 0
}

/**
 * Immediate hit-test. Small markers get a 44 CSS px minimum target. Actual cell
 * ownership wins before expanded neighbours; ties use distance, visual order,
 * then stable identity, so entity-array ordering can never change the selection.
 */
export function beginBattleGesture(
  state: GameState, pointerId: number, point: BattlePoint, viewport: BattleViewport,
): BattleGesture | null {
  const originCell = battleCellAt(point, viewport)
  if (!originCell) return null
  const side = viewport.side
  const art = side === 'blue' ? state.blueArt : state.redArt
  const bases = side === 'blue' ? state.blueBases : state.redBases
  const candidates = [
    ...bases.filter(unit => unit.troops > 0).map(unit => ({ unit, kind: 'base' as const, priority: 2 })),
    ...state.outposts.filter(unit => unit.side === side && unit.troops > 0).map(unit => ({ unit, kind: 'outpost' as const, priority: 1 })),
    ...(art.hp > 0 ? [{ unit: art, kind: 'artillery' as const, priority: 0 }] : []),
  ].map(({ unit, kind, priority }) => {
    const center = battleCellCenter({ col: unit.x, row: unit.y }, viewport)
    const cw = viewport.width / GRID.cols, ch = viewport.height / GRID.rows
    const radiusX = Math.max(22, cw * .5 + 3), radiusY = Math.max(22, ch * .5 + 3)
    const dx = Math.abs(point.x - center.x), dy = Math.abs(point.y - center.y)
    return { unit, kind, priority, distance: dx * dx + dy * dy,
      direct: Math.round(unit.x) === originCell.col && Math.round(unit.y) === originCell.row,
      hit: dx <= radiusX && dy <= radiusY }
  }).filter(candidate => candidate.hit)
    .sort((a, b) => Number(b.direct) - Number(a.direct) || a.distance - b.distance
      || a.priority - b.priority || a.unit.id.localeCompare(b.unit.id))
  const hit = candidates[0]
  if (!hit) return null
  return {
    pointerId, source: { kind: hit.kind, id: hit.unit.id, side }, originCell,
    startPoint: { ...point }, point: { ...point }, targetCell: { ...originCell }, leftOriginCell: false,
  }
}

/** Remember leaving the touched cell, including very short drags and returning gestures. */
export function moveBattleGesture(gesture: BattleGesture, point: BattlePoint, viewport: BattleViewport): void {
  gesture.point = { ...point }
  gesture.targetCell = battleCellAt(point, viewport)
  if (!gesture.targetCell || gesture.targetCell.col !== gesture.originCell.col
    || gesture.targetCell.row !== gesture.originCell.row) gesture.leftOriginCell = true
}

/** Never rely solely on move events: a fast swipe may arrive as down/up. */
export function battleGestureDragged(gesture: BattleGesture): boolean {
  return gesture.leftOriginCell || Math.hypot(gesture.point.x - gesture.startPoint.x, gesture.point.y - gesture.startPoint.y) > 8
}
