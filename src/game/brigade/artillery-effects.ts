import type { Side } from '../../core/types'
import type { BrigadeArtilleryEvent } from './artillery'
import { BRIGADE_IMPACT_SECONDS } from './replay-presentation'

/** The battery resolves an impact, not a local gun projectile. Draw its recorded
 * footprint at that instant; do not invent a shell trajectory or rerun damage. */
export function drawBrigadeImpacts(
  ctx: CanvasRenderingContext2D, events: readonly BrigadeArtilleryEvent[], seconds: number,
  point: (sector: number, col: number, row: number) => { x: number; y: number },
  cellWidth: number, cellHeight: number, viewer?: Side,
): void {
  for (const event of events) {
    const age = seconds - event.seconds
    if (age < -1e-7 || age > BRIGADE_IMPACT_SECONDS) continue
    ctx.save()
    const fade = Math.max(.15, 1 - age / BRIGADE_IMPACT_SECONDS)
    ctx.globalAlpha = fade
    for (const cell of event.cells) {
      // Live fog of war: an enemy strike reveals only cells where our troops or gun took damage.
      if (viewer && event.side !== viewer && cell.troopCasualties + cell.gunDamage <= 0) continue
      const p = point(event.sector, cell.col, cell.row), size = Math.min(cellWidth, cellHeight)
      ctx.fillStyle = '#ffab4544'; ctx.strokeStyle = '#ffe3a1'; ctx.lineWidth = Math.max(1, size * .045)
      ctx.fillRect(p.x - cellWidth / 2, p.y - cellHeight / 2, cellWidth, cellHeight)
      ctx.strokeRect(p.x - cellWidth / 2 + 1, p.y - cellHeight / 2 + 1, cellWidth - 2, cellHeight - 2)
      ctx.beginPath(); ctx.arc(p.x, p.y, size * (.18 + Math.min(1, age / .6) * .25), 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath(); ctx.arc(p.x, p.y, size * .1, 0, Math.PI * 2); ctx.fillStyle = '#fff1c4'; ctx.fill()
    }
    ctx.restore()
  }
}
