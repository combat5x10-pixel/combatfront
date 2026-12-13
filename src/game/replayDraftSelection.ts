import type { ReplayEvent, ReplayFrame } from '../types'
import type { ReplayDraft } from './replayStore'

const MAX_DRAFT_FRAMES = 50_000
const MAX_DRAFT_EVENTS = 100_000
const EVENT_TYPES = new Set([
  'command', 'command-rejected', 'movement-start', 'arrival', 'merge', 'contact',
  'casualties', 'artillery-fire', 'artillery-hit', 'artillery-impact', 'terrain-effect', 'position-lost', 'match-end',
])

export type ReplayDraftSource = 'indexed' | 'fallback'

export interface SelectedReplayDraft {
  draft: ReplayDraft
  source: ReplayDraftSource
}

function replayFrame(value: unknown): value is ReplayFrame {
  if (!value || typeof value !== 'object') return false
  const frame = value as Partial<ReplayFrame>
  return Number.isFinite(frame.tick)
    && Number.isFinite(frame.seconds)
    && Array.isArray(frame.forces)
    && Array.isArray(frame.artillery)
}

function replayEvent(value: unknown): value is ReplayEvent {
  if (!value || typeof value !== 'object') return false
  const event = value as Partial<ReplayEvent>
  return typeof event.id === 'string'
    && event.id.length > 0
    && event.id.length <= 128
    && Number.isFinite(event.tick)
    && Number.isFinite(event.seconds)
    && typeof event.type === 'string'
    && EVENT_TYPES.has(event.type)
}

function normalizedFrames(value: unknown[]): ReplayFrame[] {
  return value.slice(-MAX_DRAFT_FRAMES).filter(replayFrame)
}

function normalizedEvents(value: unknown[]): ReplayEvent[] {
  return value.slice(-MAX_DRAFT_EVENTS).filter(replayEvent)
}

function normalizeReplayDraft(value: unknown, legacySavedAt: number): ReplayDraft | null {
  if (Array.isArray(value)) {
    return {
      revision: 2,
      frames: normalizedFrames(value),
      events: [],
      savedAt: legacySavedAt,
    }
  }
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<ReplayDraft>
  if (!Array.isArray(candidate.frames) || !Array.isArray(candidate.events)) return null
  return {
    revision: 2,
    frames: normalizedFrames(candidate.frames),
    events: normalizedEvents(candidate.events),
    savedAt: Number.isFinite(candidate.savedAt) ? Number(candidate.savedAt) : legacySavedAt,
    ...(candidate.snapshot !== undefined ? { snapshot: candidate.snapshot } : {}),
    ...(candidate.botCtx !== undefined ? { botCtx: candidate.botCtx } : {}),
  }
}

function lastObservedTick(draft: ReplayDraft): number {
  let latest = -1
  for (const frame of draft.frames) {
    if (Number.isFinite(frame?.tick)) latest = Math.max(latest, frame.tick)
  }
  for (const event of draft.events) {
    if (Number.isFinite(event?.tick)) latest = Math.max(latest, event.tick)
  }
  return latest
}

function compareDrafts(left: ReplayDraft, right: ReplayDraft): number {
  return left.savedAt - right.savedAt
    || lastObservedTick(left) - lastObservedTick(right)
    || left.frames.length - right.frames.length
    || left.events.length - right.events.length
}

/** Selects the most recent valid copy without assuming IndexedDB always wins. */
export function selectNewestReplayDraftWithSource(
  indexedValue: unknown,
  fallbackValue: unknown,
  legacySavedAt = 0,
): SelectedReplayDraft | null {
  const indexed = normalizeReplayDraft(indexedValue, legacySavedAt)
  const fallback = normalizeReplayDraft(fallbackValue, legacySavedAt)
  if (!indexed && !fallback) return null
  if (!indexed) return { draft: fallback!, source: 'fallback' }
  if (!fallback) return { draft: indexed, source: 'indexed' }
  return compareDrafts(fallback, indexed) > 0
    ? { draft: fallback, source: 'fallback' }
    : { draft: indexed, source: 'indexed' }
}

export function selectNewestReplayDraft(
  indexedValue: unknown,
  fallbackValue: unknown,
  legacySavedAt = 0,
): ReplayDraft | null {
  return selectNewestReplayDraftWithSource(indexedValue, fallbackValue, legacySavedAt)?.draft ?? null
}
