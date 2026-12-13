import './artilleryHud.css'
import type { GameState } from '../core/mechanics/mechanic1/game-types'
import type { Side } from '../core/types'
import { summarizeArtillery } from '../core/artilleryMetrics'
export { artillerySummaryHtml } from './artilleryReport'

/** Numeric result only. The live HUD already exposes both total army counts. */
export function artilleryLiveCount(state: GameState, side: Side): number {
  const value = state.stats.artillery?.[side]?.troopCasualties ?? 0
  return Number.isFinite(value) ? Math.max(0, Math.floor(value + 1e-6)) : 0
}

/** Shared compact badge for battalion and the selected brigade district. */
export function updateArtilleryBadge(badge: HTMLElement, state: GameState, side: Side): void {
  const count = artilleryLiveCount(state, side)
  const text = String(count)
  if (badge.textContent !== text) badge.textContent = text
  badge.setAttribute('role', 'img')
  badge.setAttribute('aria-label', `Уничтожено нашей артиллерией: ${text}`)
  badge.dataset.wide = String(text.length > 3)
}

/** Scene transitions must not leave the old panel covering the rear gun. */
export function clearArtilleryHud(): void {
  document.getElementById('artillery-live-metrics')?.remove()
  document.getElementById('artillery-kill-count')?.remove()
  document.getElementById('top-bar')?.classList.remove('has-artillery-counter')
}

export function updateArtilleryHud(state: GameState, side: Side): void {
  document.getElementById('artillery-live-metrics')?.remove()
  if (document.body.classList.contains('campaign-battle') && !document.body.classList.contains('campaign-artillery')) {
    clearArtilleryHud()
    return
  }
  const header = document.getElementById('top-bar-right')
  if (!header) return
  let badge = document.getElementById('artillery-kill-count')
  if (!badge) {
    badge = document.createElement('span')
    badge.id = 'artillery-kill-count'
    badge.className = 'artillery-kill-counter'
    header.append(badge)
    document.getElementById('top-bar')?.classList.add('has-artillery-counter')
  }
  updateArtilleryBadge(badge, state, side)
}


export { summarizeArtillery }
