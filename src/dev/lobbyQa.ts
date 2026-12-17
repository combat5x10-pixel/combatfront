import { chooseBattleConditions, readStoredConditions } from '../ui/battleConditions'
import { showBattleObjective } from '../ui/battleObjective'
import type { TrainingDifficulty } from '../core/training'

/** Development-only lobby QA screens (loaded only under import.meta.env.DEV,
 * absent from production builds). The lobby itself opens with a fake signed-in
 * user for any ?qa=… value on localhost:
 *   ?qa=lobby              lobby
 *   ?qa=lobby-brigade      lobby with «Комбриг» on
 *   ?qa=conditions         «Условия боя» for a training battle, then the briefing
 *   ?qa=conditions-online  «Условия боя» as an online room creator sees it
 *   ?qa=briefing           pre-battle briefing with the stored conditions */
export async function openLobbyQa(screen: string | null, signal: AbortSignal, difficulty: TrainingDifficulty): Promise<void> {
  if (screen === 'conditions' || screen === 'conditions-online') {
    const online = screen === 'conditions-online'
    const chosen = await chooseBattleConditions(signal, { online, difficulty })
    if (!chosen || signal.aborted) return
    await showBattleObjective(signal, undefined, { fieldRules: chosen.fieldRules, forces: { baseTroops: chosen.baseTroops, reserve: chosen.reserve }, ...(online ? {} : { difficulty }) })
  } else if (screen === 'briefing') {
    const stored = readStoredConditions()
    await showBattleObjective(signal, undefined, { fieldRules: stored.fieldRules, forces: { baseTroops: stored.baseTroops, reserve: stored.reserve }, difficulty })
  }
}
