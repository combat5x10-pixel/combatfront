import { mechanic1 } from '@core/mechanics/mechanic1'
import { createMatchConfig, withFieldRules } from '@core/match'
import { createBotCtx, updateBot } from '@core/mechanics/mechanic1/bot'
import { createReplayTracker, observeReplayState } from '../game/replayRecorder'
import { storeReplayFrame } from '../game/replayFrame'
import type { BattleRecord, ReplayFrame, ReplayRecording, SceneReplayData } from '../types'

/** Development preview of the after-battle report (`?qa=doctrine-report` on
 * localhost, `import.meta.env.DEV` only): a deterministic bot-vs-bot battle
 * (seed 913, field rules «entrench») opened in the replay report without
 * sign-in, Firebase or saved history. */
export function doctrineReportPreview(): SceneReplayData {
  const match = withFieldRules(createMatchConfig('mining-v1', 'blue', 913), 'entrench')
  const state = mechanic1.init('blue', { match })
  const bots = { blue: createBotCtx('tactical'), red: createBotCtx('basic') }, tracker = createReplayTracker(), frames: ReplayFrame[] = []
  storeReplayFrame(frames, observeReplayState(tracker, state), true)
  for (let tick = 0; tick < 24000 && state.phase === 'playing'; tick++) {
    mechanic1.update(state, .05)
    updateBot(state, bots.blue, { side: 'blue' }); updateBot(state, bots.red, { side: 'red' })
    const frame = observeReplayState(tracker, state)
    if (tick % 10 === 0 || (state.phase as string) === 'ended') storeReplayFrame(frames, frame, true)
  }
  const record: BattleRecord = { id: 'dev-doctrine-913', roomCode: 'DEV', side: 'blue', opponentName: 'ИИ', mapId: match.mapId, outcome: state.winner === 'blue' ? 'victory' : 'defeat', reason: state.endReason!, ownLosses: state.stats.casualties.blue, enemyLosses: state.stats.casualties.red, durationSeconds: state.gameTime, finishedAt: Date.now(), replayAvailable: true, mode: 'training', fieldRules: 'entrench' }
  const recording: ReplayRecording = { revision: 2, authoritative: true, mapId: match.mapId, tickMs: 50, durationSeconds: state.gameTime, blueNickname: 'B', redNickname: 'R', frames, events: tracker.events, fieldRules: 'entrench', aiLessons: { revision: 1, side: record.side === 'blue' ? 'red' : 'blue', commander: 'qa', before: { 'P2.1': 0.25 } }, ...(match.terrainRules ? { terrainRules: match.terrainRules } : {}), ...(tracker.fieldEvidence ? { fieldEvidence: tracker.fieldEvidence } : {}) }
  return { record, devRecording: recording }
}
