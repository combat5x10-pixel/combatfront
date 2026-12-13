import type { GameState } from '../core/mechanics/mechanic1/game-types'
import { battleCellCenter, battleCellRect, capturedSourceReady, resolveCapturedSource,
  type BattleGesture, type BattleViewport } from '../core/battleGesture'

/** Source ring and exact target-cell highlight in canvas-local CSS pixels. */
export function drawBattleGesture(
  ctx: CanvasRenderingContext2D, gesture: BattleGesture,
  viewport: BattleViewport, state: GameState,
): void {
  const source = resolveCapturedSource(state, gesture.source)
  if (!source) return
  const ready = capturedSourceReady(state, gesture.source)
  const blocked = !gesture.targetCell || state.dragPathBlocked
  const color = blocked ? '#ff7970' : ready ? '#c2f9ff' : '#ffd27b'
  ctx.save()
  const anchor = battleCellCenter(source, viewport)
  const ring = Math.max(10, Math.min(viewport.width / 10, viewport.height / 20) * .49)
  ctx.strokeStyle = ready ? '#c2f9ff' : '#ffd27b'
  ctx.lineWidth = 2
  ctx.setLineDash(ready ? [] : [3, 3])
  ctx.beginPath(); ctx.arc(anchor.x, anchor.y, ring + 3, 0, Math.PI * 2); ctx.stroke()
  ctx.setLineDash([])
  if (gesture.leftOriginCell && gesture.targetCell) {
    const rect = battleCellRect(gesture.targetCell, viewport)
    ctx.fillStyle = blocked ? 'rgba(255,100,90,.14)' : 'rgba(158,235,255,.13)'
    ctx.fillRect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2)
    ctx.strokeStyle = color; ctx.lineWidth = 2
    ctx.strokeRect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2)
  }
  ctx.restore()
}
