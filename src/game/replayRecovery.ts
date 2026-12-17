import type { MatchConfig, MatchEndReason, MatchWinner } from '@core/types'
import type { ReplayDraft } from './replayStore'
import type { ReplayEvent, ReplayFrame, ReplayRecording, RoomBattleSummary } from '../types'

export interface FinishedReplayRecovery {
  config: MatchConfig
  summary: RoomBattleSummary
  winner: MatchWinner
  reason: MatchEndReason
  tick: number
  startedAt: number
  finishedAt: number
}

/**
 * Turns the last durable host draft into a terminal recording after the room
 * was finalized while that host application was closed. No unobserved action
 * is invented: the last known state is held until the authoritative end event.
 */
export function buildRecoveredOnlineReplay(
  draft: ReplayDraft,
  recovery: FinishedReplayRecovery,
): ReplayRecording | null {
  const sourceFrames = Array.isArray(draft.frames) ? draft.frames : []
  const last = sourceFrames.at(-1)
  if (!last) return null
  const seconds = Math.max(last.seconds, recovery.summary.durationSeconds)
  const tick = Math.max(last.tick, Math.floor(recovery.tick))
  const terminal: ReplayFrame = {
    ...structuredClone(last),
    tick,
    seconds,
    stateHash: undefined,
    projectiles: [],
    casualties: {
      blue: Math.max(0, recovery.summary.blueLosses),
      red: Math.max(0, recovery.summary.redLosses),
    },
  }
  const frames = sourceFrames.map(frame => structuredClone(frame))
  if (frames.at(-1)?.tick === terminal.tick) frames[frames.length - 1] = terminal
  else frames.push(terminal)

  const events = (Array.isArray(draft.events) ? draft.events : []).map(event => structuredClone(event))
  const existingTerminal = events.find(event => event.type === 'match-end')
  if (existingTerminal) {
    for (let index = events.length - 1; index >= 0; index--) {
      if (events[index].type === 'match-end') events.splice(index, 1)
    }
    existingTerminal.tick = tick
    existingTerminal.seconds = seconds
    existingTerminal.side = recovery.winner === 'draw' ? undefined : recovery.winner
    existingTerminal.note = recovery.reason === 'abandoned'
      ? 'Бой завершён после потери связи с командиром'
      : undefined
    events.push(existingTerminal)
  } else {
    const sequence = events.reduce((maximum, event) => Math.max(maximum, event.seq ?? 0), 0) + 1
    const terminalEvent: ReplayEvent = {
      id: `event:${tick}:${sequence}`,
      seq: sequence,
      tick,
      seconds,
      type: 'match-end',
      side: recovery.winner === 'draw' ? undefined : recovery.winner,
      note: recovery.reason === 'abandoned' ? 'Бой завершён после потери связи с командиром' : undefined,
    }
    events.push(terminalEvent)
  }

  return {
    revision: 2,
    authoritative: true,
    mapId: recovery.config.mapId,
    tickMs: recovery.config.tickMs,
    durationSeconds: seconds,
    blueNickname: recovery.summary.blueNickname,
    redNickname: recovery.summary.redNickname,
    frames,
    events,
    protocolRevision: recovery.config.protocolRevision,
    rulesRevision: recovery.config.rulesRevision,
    ...(recovery.config.logisticsRules ? {logisticsRules: recovery.config.logisticsRules} : {}),
    ...(recovery.config.terrainRules ? {terrainRules: recovery.config.terrainRules} : {}),
    ...(recovery.config.fieldRules ? {fieldRules: recovery.config.fieldRules} : {}),
    ...(recovery.config.forces ? {forces: recovery.config.forces} : {}),
    mapRevision: recovery.config.mapRevision,
    seed: recovery.config.seed,
    startedAt: recovery.startedAt,
    finishedAt: recovery.finishedAt,
    ...(seconds > last.seconds + recovery.config.tickMs / 1_000
      ? { recoveredFromSeconds: last.seconds }
      : {}),
  }
}
