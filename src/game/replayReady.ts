import type { BattleMode } from '../types'

export const REPLAY_READY_EVENT = 'combat:replay-ready'

export interface ReplayReadyDetail {
  id: string
  mode: BattleMode
}

export function announceReplayReady(id: string, mode: BattleMode): void {
  if (!id || typeof window === 'undefined' || typeof CustomEvent === 'undefined') return
  window.dispatchEvent(new CustomEvent<ReplayReadyDetail>(REPLAY_READY_EVENT, {
    detail: { id, mode },
  }))
}

export function replayReadyEventMatches(
  event: Event,
  id: string,
  mode: BattleMode,
): boolean {
  const detail = (event as CustomEvent<Partial<ReplayReadyDetail>>).detail
  return !!detail && detail.id === id && detail.mode === mode
}
