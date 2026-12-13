/** Archive maintenance must not compete with foreground battle frames. */
let battleActive = false
export const BACKGROUND_WORK_READY = 'combat:background-work-ready'

export function canRunBackgroundWork(): boolean {
  return !battleActive && (typeof document === 'undefined' || document.visibilityState !== 'hidden')
}

export function setBattleActive(active: boolean): void {
  const wasActive = battleActive
  battleActive = active
  if (wasActive && !active && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(BACKGROUND_WORK_READY))
  }
}
