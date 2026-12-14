import type { MapId } from '../../maps/types'
import { flipWorkshopView } from '../../maps/workshopOrientation'
import type { Side, GridCell, PlayerAction } from '../../types'
import type { GameState } from './game-types'
import { GRID } from './config'
import { findPath } from '../../maps/pathfinding'
import { getMapCell } from '../../maps/terrain'
import { experimental, fieldPath } from './terrain-experiment'
import { resolveCapturedSource, type CapturedBattleSource } from '../../battleGesture'
import {
  deployTroops,
  getGroundContactIds,
  fireArtillery,
  isArtilleryMoveCell,
  moveArtillery,
} from './update'

// Heights matching the HTML elements defined in index.html
export const PANEL_H  = 0
export const TOP_BAR_H = 108

// Keep presentation-only cache metadata outside snapshots and replay state.
const dragPreviewCache = new WeakMap<GameState, {
  mapId: GameState['match']['mapId']
  isTroopSource: boolean
  troops: number
}>()

/** Convert pointer world coords to game grid cell for mechanic 1 (portrait). */
export function worldToGrid(
  wx: number,
  wy: number,
  canvasW: number,
  canvasH: number,
  mySide: Side,
  mapId?: MapId,
): GridCell {
  const fieldH = canvasH - TOP_BAR_H
  const cw = canvasW / GRID.cols
  const ch = fieldH / GRID.rows
  const fieldY = wy - TOP_BAR_H
  const displayRow = Math.max(0, Math.min(GRID.rows - 1, Math.floor(fieldY / ch)))
  const flip = mapId ? flipWorkshopView(mapId,mySide) : mySide === 'red'
  const row = flip ? GRID.rows - 1 - displayRow : displayRow
  return {
    col: Math.max(0, Math.min(GRID.cols - 1, Math.floor(wx / cw))),
    row,
  }
}

/** Update drag-preview coordinates, clearing a preview whose source is no longer valid. */
export function onDragMove(state: GameState, from: GridCell, to: GridCell): void {
  const myBases = state.mySide === 'blue' ? state.blueBases : state.redBases
  const myArt   = state.mySide === 'blue' ? state.blueArt   : state.redArt
  const isFromBase = myBases.some(b => b.x === from.col && b.y === from.row)
  const isFromOutpost = state.outposts.some(
    op => op.side === state.mySide && op.x === from.col && op.y === from.row && op.troops > 0,
  )
  const isFromArt = myArt.hp > 0 && Math.round(myArt.x) === from.col && Math.round(myArt.y) === from.row
  if (isFromBase || isFromOutpost || isFromArt) {
    const isTroopSource = isFromBase || isFromOutpost
    const source=myBases.find(b=>b.x===from.col&&b.y===from.row)??state.outposts.find(o=>o.side===state.mySide&&o.x===from.col&&o.y===from.row)
    const troops=Math.floor((source?.troops??0)*state.troopPercent/100)
    const cached = dragPreviewCache.get(state)
    // Touch events often repeat within one cell. Reuse the terrain-only path
    // while its endpoints, map and source kind remain the same.
    if (
      state.dragFrom?.col === from.col && state.dragFrom.row === from.row
      && state.dragTo?.col === to.col && state.dragTo.row === to.row
      && cached?.mapId === state.match.mapId && cached.isTroopSource === isTroopSource && cached.troops===troops
    ) return

    dragPreviewCache.set(state, { mapId: state.match.mapId, isTroopSource, troops })
    state.dragFrom = { col: from.col, row: from.row }
    state.dragTo   = { col: to.col,   row: to.row   }
    if (isTroopSource) {
      const path = experimental(state)?fieldPath(state.match.mapId,from,to,troops):findPath(state.match.mapId, from, to)
      state.dragPath = path
      state.dragPathBlocked = path === null
    } else {
      state.dragPath = [from, to]
      state.dragPathBlocked = false
    }
  } else {
    clearDrag(state)
  }
}

/** Clear drag-preview state. */
export function clearDrag(state: GameState): void {
  dragPreviewCache.delete(state)
  state.dragFrom = null
  state.dragTo   = null
  state.dragPath = null
  state.dragPathBlocked = false
}

/** A captured identity is resolved afresh; a replacement on its old cell is never selected. */
export function onCapturedDragMove(state: GameState, source: CapturedBattleSource, to: GridCell | null): void {
  const from = resolveCapturedSource(state, source)
  if (!from || !to || source.side !== state.mySide) { clearDrag(state); return }
  if (source.kind === 'artillery') {
    state.dragFrom = from; state.dragTo = { ...to }; state.dragPath = [from, to]; state.dragPathBlocked = false
    return
  }
  onDragMove(state, from, to)
  // Engine commands cannot deploy onto any base. Make that rejection visible.
  if ([...state.blueBases, ...state.redBases].some(base => base.x === to.col && base.y === to.row)) state.dragPathBlocked = true
}

/** Reason for a refused move, recorded only in the diagnostics the player opens
 * (never shown over the battlefield). It describes facts visible at the gesture. */
export function rejectedMoveReason(state:GameState,source:CapturedBattleSource,to:GridCell,previewBlocked:boolean):string {
  const bases=source.side==='blue'?state.blueBases:state.redBases
  const unit=source.kind==='base'?bases.find(b=>b.id===source.id):state.outposts.find(o=>o.id===source.id&&o.side===source.side)
  if(!unit)return 'Выбранное подразделение уже покинуло клетку.'
  if([...state.blueBases,...state.redBases].some(b=>b.x===to.col&&b.y===to.row))return 'В клетке находится база. Выберите соседнюю клетку.'
  const destination=getMapCell(state.match.mapId,to.col,to.row)
  if(destination.knowledge.passability==='briefing'&&!destination.layers.passable)return 'Клетка назначения непроходима.'
  if(previewBlocked)return 'К выбранной клетке нет доступного маршрута.'
  if(getGroundContactIds(state,unit).length>0&&(state.troopPercent>=100||unit.withdrawalLocked))return 'Подразделение связано боем: полный отход недоступен.'
  if(Math.floor(unit.troops*state.troopPercent/100)<1)return 'При выбранной доле в колонне нет ни одного бойца.'
  return 'Перемещение сейчас недоступно. Проверьте выбранное подразделение и маршрут.'
}

export function handleCapturedDrag(state: GameState, source: CapturedBattleSource, to: GridCell | null): PlayerAction | null {
  const from = resolveCapturedSource(state, source)
  if (!from || !to || source.side !== state.mySide) return null
  if (from.col === to.col && from.row === to.row) return null
  if (source.kind === 'artillery') {
    const art = source.side === 'blue' ? state.blueArt : state.redArt
    if (!fireArtillery(state, source.side, to.col, to.row)) return null
    return { type: 'artillery', payload: { fromX: art.x, fromY: art.y, toX: to.col, toY: to.row } }
  }
  // The core deploy API is cell-based. Do not turn an outpost capture into a
  // different source if an authoritative checkpoint replaced that location.
  const bases = source.side === 'blue' ? state.blueBases : state.redBases
  if (source.kind === 'outpost' && bases.some(base => base.x === from.col && base.y === from.row)) return null
  return handleDrag(state, from, to)
}

/**
 * Handle drag-end: applies action to state and returns PlayerAction for Firebase,
 * or null if the drag was not a valid command.
 */
export function handleDrag(
  state: GameState,
  from: GridCell,
  to: GridCell,
): PlayerAction | null {
  const myArt   = state.mySide === 'blue' ? state.blueArt   : state.redArt
  const myBases = state.mySide === 'blue' ? state.blueBases : state.redBases
  const sourceBase = myBases.find(base => base.x === from.col && base.y === from.row)
  const sourceOutpost = state.outposts.find(
    op => op.side === state.mySide && op.x === from.col && op.y === from.row && op.troops > 0,
  )

  // ── Drag from own base/outpost → move a troop stack ──────────────────────
  if (sourceBase || sourceOutpost) {
    if (from.col === to.col && from.row === to.row) return null

    // Bases remain fixed structures; troops stop on a neighbouring cell to fight.
    const enemyBases = state.mySide === 'blue' ? state.redBases : state.blueBases
    if ([...myBases, ...enemyBases].some(b => b.x === to.col && b.y === to.row)) return null

    const result = deployTroops(state, from.col, from.row, to.col, to.row,state.mySide,state.troopPercent)
    if (!result) return null
    return {
      type: 'deploy',
      payload: {
        fromX: from.col,
        fromY: from.row,
        toX: to.col,
        toY: to.row,
        percentage: result.percentage,
      },
    }
  }

  // ── Drag from own artillery row → fire ────────────────────────────────────
  if (Math.round(myArt.x) === from.col && Math.round(myArt.y) === from.row) {
    const fired = fireArtillery(state, state.mySide, to.col, to.row)
    if (!fired) return null
    return {
      type: 'artillery',
      payload: { fromX: myArt.x, fromY: myArt.y, toX: to.col, toY: to.row },
    }
  }

  return null
}

/**
 * Handle tap: moves own artillery within its rear/flank corridor.
 * Returns PlayerAction or null.
 */
export function handleTap(state: GameState, cell: GridCell): PlayerAction | null {
  state.lastTap = { col: cell.col, row: cell.row, time: Date.now() }

  const myBases = state.mySide === 'blue' ? state.blueBases : state.redBases
  if(experimental(state)&&state.fieldIntel){
    const outpost=state.outposts.find(o=>o.side===state.mySide&&o.x===cell.col&&o.y===cell.row&&o.troops>0)
    state.fieldIntel.selectedId=outpost?.id??null
    if(outpost){state.selectedBaseId=null;return null}
  }
  const selectedBase = myBases.find(base => base.x === cell.col && base.y === cell.row && base.troops > 0)
  if (selectedBase) {
    state.selectedBaseId = state.selectedBaseId === selectedBase.id ? null : selectedBase.id
    return null
  }
  state.selectedBaseId = null
  if (isArtilleryMoveCell(state.mySide, cell.col, cell.row, state.match.mapId, state.match.artilleryMobility ?? 0)) {
    const moving = moveArtillery(state, state.mySide, cell.col, cell.row)
    if (!moving) return null
    return {
      type: 'art_move',
      payload: { toX: cell.col, toY: cell.row },
    }
  }
  return null
}
