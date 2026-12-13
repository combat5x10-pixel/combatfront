import type { Side } from '../../core/types'
import { frontGeometry } from './front'
import { worldProjection } from './world'
import { BRIGADE_FIRE_DOUBLE_TAP_MS } from './artillery-aim'

export const BRIGADE_ARTILLERY_ICON_HIT_SIZE = 44
const DRAG_DISTANCE = 8
const TAP_DURATION_MS = 650
interface Point { x: number; y: number }
export interface ArtilleryIconGesture {
  active: { pointerId: number; start: Point; point: Point; startedAt: number; moved: boolean } | null
  lastTap: number | null
}
export function createArtilleryIconGesture(): ArtilleryIconGesture {
  return { active: null, lastTap: null }
}
const validPoint = (point: Point) => Number.isFinite(point.x) && Number.isFinite(point.y)
export function cancelArtilleryIconGesture(state: ArtilleryIconGesture): void {
  state.active = null
  state.lastTap = null
}
/** A second pointer interrupts the entire gesture, including a previous tap. */
export function startArtilleryIconGesture(state: ArtilleryIconGesture, pointerId: number, point: Point, now: number): boolean {
  if (state.active || !Number.isInteger(pointerId) || !validPoint(point) || !Number.isFinite(now)) {
    cancelArtilleryIconGesture(state); return false
  }
  if (state.lastTap !== null && (now < state.lastTap || now - state.lastTap > BRIGADE_FIRE_DOUBLE_TAP_MS)) state.lastTap = null
  state.active = { pointerId, start: { ...point }, point: { ...point }, startedAt: now, moved: false }
  return true
}
export function moveArtilleryIconGesture(state: ArtilleryIconGesture, pointerId: number, point: Point): void {
  const active = state.active
  if (!active || active.pointerId !== pointerId) return
  if (!validPoint(point)) { cancelArtilleryIconGesture(state); return }
  active.point = { ...point }
  if (Math.hypot(point.x - active.start.x, point.y - active.start.y) > DRAG_DISTANCE) {
    active.moved = true
    state.lastTap = null
  }
}
/** Destination validation belongs to the scene. Reload blocks aiming, never
 * mode selection; a drag cannot also count as one of the mode-switch taps. */
export function endArtilleryIconGesture(state: ArtilleryIconGesture, pointerId: number, point: Point, now: number,
  ready: boolean): 'none' | 'toggle' | 'aim' {
  if (state.active?.pointerId !== pointerId) return 'none'
  moveArtilleryIconGesture(state, pointerId, point)
  const active = state.active
  if (!active || !Number.isFinite(now) || now < active.startedAt) {
    cancelArtilleryIconGesture(state); return 'none'
  }
  state.active = null
  if (active.moved) { state.lastTap = null; return ready ? 'aim' : 'none' }
  if (now - active.startedAt > TAP_DURATION_MS) { state.lastTap = null; return 'none' }
  if (state.lastTap !== null && now >= state.lastTap && now - state.lastTap <= BRIGADE_FIRE_DOUBLE_TAP_MS) {
    state.lastTap = null; return 'toggle'
  }
  state.lastTap = now
  return 'none'
}

/** Existing map coordinates only: blue's rear is left, red's rear is right.
 * Neither the atlas bounds nor the canvas dimensions are changed. */
export function brigadeArtilleryIconAnchor(count: number, width: number, height: number, side: Side): Point & { hitSize: 44 } {
  const projection = worldProjection(count, width, height, side), front = frontGeometry(count, width, height, side)
  const clampInBand = (value: number, start: number, end: number) => end - start >= BRIGADE_ARTILLERY_ICON_HIT_SIZE
    ? Math.max(start + BRIGADE_ARTILLERY_ICON_HIT_SIZE / 2, Math.min(end - BRIGADE_ARTILLERY_ICON_HIT_SIZE / 2, value))
    : (start + end) / 2
  return {
    x: side==='blue'
      ? clampInBand(projection.left + .35 * (front.left - projection.left), projection.left, front.left)
      : clampInBand(front.right + .65 * (projection.left + projection.width - front.right), front.right, projection.left + projection.width),
    // Between central reserve rows, rather than on the central reserve marker.
    y: clampInBand(front.top + front.height * (.5 + .5 / count), front.top, front.bottom),
    hitSize: BRIGADE_ARTILLERY_ICON_HIT_SIZE,
  }
}
