import type { ReplayEvent, ReplayFrame, ReplayRecording } from '../types'

export interface ReplayChunk {
  revision: 2
  generationId: string
  index: number
  frames: ReplayFrame[]
  events?: ReplayEvent[]
  frameCount: number
  eventCount: number
  checksum: string
}

export const FRAMES_PER_REPLAY_CHUNK = 100

/** Hard client-side bounds for data read from Firebase/IndexedDB. They are
 * deliberately well above a normal battle, but low enough to prevent a
 * malformed manifest from scheduling an unbounded number of reads. */
export const REPLAY_LOAD_LIMITS = Object.freeze({
  durationSeconds: 24 * 60 * 60,
  chunks: 512,
  frames: 50_000,
  events: 100_000,
  framesPerChunk: FRAMES_PER_REPLAY_CHUNK,
  eventsPerChunk: 10_000,
})

export interface ReplayLoadMetadata {
  durationSeconds?: unknown
  chunkCount?: unknown
  frameCount?: unknown
  eventCount?: unknown
}

function isOptionalCountWithinLimit(value: unknown, maximum: number): boolean {
  return value == null || (Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= maximum)
}

export function isReplayLoadMetadataWithinLimits(
  value: ReplayLoadMetadata,
  requireChunks = false,
): boolean {
  if (
    typeof value.durationSeconds !== 'number'
    || !Number.isFinite(value.durationSeconds)
    || value.durationSeconds < 0
    || value.durationSeconds > REPLAY_LOAD_LIMITS.durationSeconds
  ) return false
  if (!isOptionalCountWithinLimit(value.frameCount, REPLAY_LOAD_LIMITS.frames)) return false
  if (!isOptionalCountWithinLimit(value.eventCount, REPLAY_LOAD_LIMITS.events)) return false
  if (requireChunks) {
    if (
      !Number.isSafeInteger(value.chunkCount)
      || !Number.isSafeInteger(value.frameCount)
      || !Number.isSafeInteger(value.eventCount)
    ) return false
    const chunkCount = value.chunkCount as number
    const frameCount = value.frameCount as number
    return chunkCount > 0
      && chunkCount <= REPLAY_LOAD_LIMITS.chunks
      && frameCount > 0
      && chunkCount <= frameCount
      && chunkCount >= Math.ceil(frameCount / REPLAY_LOAD_LIMITS.framesPerChunk)
  }
  return isOptionalCountWithinLimit(value.chunkCount, REPLAY_LOAD_LIMITS.chunks)
}

export function isReplayContentWithinLimits(
  frames: unknown,
  events: unknown,
  perChunk = false,
): boolean {
  if (!Array.isArray(frames)) return false
  if (events != null && !Array.isArray(events)) return false
  const frameLimit = perChunk ? REPLAY_LOAD_LIMITS.framesPerChunk : REPLAY_LOAD_LIMITS.frames
  const eventLimit = perChunk ? REPLAY_LOAD_LIMITS.eventsPerChunk : REPLAY_LOAD_LIMITS.events
  return frames.length <= frameLimit && (events?.length ?? 0) <= eventLimit
}

export function splitReplayChunks(
  recording: ReplayRecording,
  framesPerChunk = FRAMES_PER_REPLAY_CHUNK,
  generationId = 'local',
): ReplayChunk[] {
  const size = Math.max(1, Math.floor(framesPerChunk))
  const result: ReplayChunk[] = []
  const events = recording.events ?? []
  for (let offset = 0; offset < recording.frames.length; offset += size) {
    const frames = recording.frames.slice(offset, offset + size)
    const from = frames[0]?.seconds ?? 0
    const isLast = offset + size >= recording.frames.length
    const until = isLast ? Infinity : (recording.frames[offset + size]?.seconds ?? Infinity)
    const chunkContent = {
      frames,
      events: events.filter(event => event.seconds >= from && event.seconds < until),
    }
    result.push({
      revision: 2,
      generationId,
      index: result.length,
      ...chunkContent,
      frameCount: chunkContent.frames.length,
      eventCount: chunkContent.events.length,
      checksum: replayChecksum(chunkContent),
    })
  }
  return result
}

export function joinReplayChunks(chunks: readonly ReplayChunk[]): { frames: ReplayFrame[]; events: ReplayEvent[] } {
  return {
    frames: chunks.flatMap(chunk => chunk.frames).sort((left, right) => left.tick - right.tick),
    events: chunks.flatMap(chunk => chunk.events ?? []).sort(compareReplayEvents),
  }
}

function numericEventSequence(id: string): number {
  const value = Number(id.split(':').at(-1))
  return Number.isSafeInteger(value) ? value : Number.MAX_SAFE_INTEGER
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

export function compareReplayEvents(left: ReplayEvent, right: ReplayEvent): number {
  return left.tick - right.tick
    || (left.seq ?? numericEventSequence(left.id)) - (right.seq ?? numericEventSequence(right.id))
    || compareCodeUnits(left.id, right.id)
}

/** Lightweight corruption detector. Security still relies on trusted storage;
 * this checksum catches interrupted or accidentally mixed chunk generations. */
export function replayChecksum(value: unknown): string {
  const canonical = (input: unknown): unknown => {
    if (input === null || input === undefined) return undefined
    if (Array.isArray(input)) {
      // Realtime Database omits empty collections. Treat them like a missing
      // optional field so checksums survive a cloud round-trip.
      if (input.length === 0) return undefined
      return input.map(item => canonical(item) ?? null)
    }
    if (typeof input !== 'object') return input
    const entries = Object.entries(input as Record<string, unknown>)
      .sort(([left], [right]) => compareCodeUnits(left, right))
      .flatMap(([key, item]) => {
        const normalized = canonical(item)
        return normalized === undefined ? [] : [[key, normalized] as const]
      })
    return entries.length > 0 ? Object.fromEntries(entries) : undefined
  }
  const source = JSON.stringify(canonical(value) ?? null)
  let hash = 0x811c9dc5
  for (let index = 0; index < source.length; index++) {
    hash ^= source.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** Hash of one sampled replay checkpoint. It is not an authentication
 * primitive; it lets the loader reject accidental frame corruption. */
export function replayFrameStateHash(frame: ReplayFrame): string {
  return replayChecksum({ ...frame, stateHash: undefined })
}

export function replayContentChecksum(recording: ReplayRecording): string {
  return replayChecksum({
    revision: recording.revision,
    authoritative: recording.authoritative,
    mapId: recording.mapId,
    tickMs: recording.tickMs,
    durationSeconds: recording.durationSeconds,
    blueNickname: recording.blueNickname,
    redNickname: recording.redNickname,
    protocolRevision: recording.protocolRevision,
    rulesRevision: recording.rulesRevision,
    terrainRules: recording.terrainRules,
    logisticsRules: recording.logisticsRules,
    fieldRules: recording.fieldRules,
    forces: recording.forces,
    academyCommanderId: recording.academyCommanderId,
    behaviorProvenance: recording.behaviorProvenance,
    academySkillChecks: recording.academySkillChecks,
    tacticalExecution:recording.tacticalExecution,
    mapRevision: recording.mapRevision,
    seed: recording.seed,
    startedAt: recording.startedAt,
    finishedAt: recording.finishedAt,
    recoveredFromSeconds: recording.recoveredFromSeconds,
    frames: recording.frames,
    events: recording.events ?? [],
  })
}
