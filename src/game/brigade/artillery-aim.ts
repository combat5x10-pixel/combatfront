import type { GridCell } from '../../core/types'
import type { BrigadeArtilleryMode } from './artillery'

export const BRIGADE_FIRE_DOUBLE_TAP_MS = 420
export interface BrigadeArtilleryAim {
  mode: BrigadeArtilleryMode
  cell: GridCell | null
  lastTap: number | null
  pending: boolean
}
export function beginBrigadeArtilleryAim(mode: BrigadeArtilleryMode): BrigadeArtilleryAim {
  return { mode, cell: null, lastTap: null, pending: false }
}
/** Losing a gesture/visibility disarms confirmation but keeps the useful preview. */
export function interruptBrigadeArtilleryAim(aim: BrigadeArtilleryAim): void {
  aim.lastTap = null
}
export function resetBrigadeArtillerySubmission(aim: BrigadeArtilleryAim): void {
  aim.pending = false
  interruptBrigadeArtilleryAim(aim)
}
/** Only two completed, deliberate taps on the same legal cell can submit. A
 * pointer drag, interrupted touch, or another cell always breaks that sequence. */
export function tapBrigadeArtilleryAim(aim: BrigadeArtilleryAim, cell: GridCell | null, now: number,
  deliberate = true): 'ignored' | 'selected' | 'confirm' {
  if (aim.pending) return 'ignored'
  if (!deliberate || !cell || !Number.isFinite(now) || !Number.isInteger(cell.col) || !Number.isInteger(cell.row)
    || cell.col < 0 || cell.col >= 10 || cell.row < 0 || cell.row >= 20) {
    interruptBrigadeArtilleryAim(aim); return 'ignored'
  }
  const same = aim.cell?.col === cell.col && aim.cell?.row === cell.row
  if (same && aim.lastTap !== null && now >= aim.lastTap && now - aim.lastTap <= BRIGADE_FIRE_DOUBLE_TAP_MS) {
    aim.pending = true; aim.lastTap = null; return 'confirm'
  }
  aim.cell = { ...cell }; aim.lastTap = now
  return 'selected'
}
