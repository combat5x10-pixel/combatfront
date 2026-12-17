import type {ReplayLoadStatus} from '../game/replayLoadStatus'
import {isWorkshopRoomCode} from '../game/workshopRoomCode'
import {workshopRoomCall} from '../game/workshopRoomClient'
import { isWorkshopMapId } from '../core/maps/types'
import { saveTrainingReplayCloud, loadTrainingReplayCloud } from '../game/trainingReplayCloud'
import { firebaseArtilleryReady } from './artilleryCapability'
import { artilleryFirebasePayload } from '../game/artilleryStorage'
import { getMapDefinition } from '@core/maps/catalog'
import { get, ref, runTransaction, set } from 'firebase/database'
import { auth, db } from './config'
import { firebaseTerrainReady } from './terrainCapability'
import type { BattleMode, ReplayEvent, ReplayFrame, ReplayRecording } from '../types'
import {
  getTrainingReplay as getLocalTrainingReplay,
  getPendingOnlineReplay,
  listPendingOnlineReplays,
  deletePendingOnlineReplayIfToken,
  listTrainingReplayIds,
  onlineReplayToken,
  putTrainingReplay,
  putOnlineReplayArchive,
  getOnlineReplayArchive,
} from '../game/replayStore'
import { isLocalQa } from '../ui/localQa'
import { canRunBackgroundWork } from '../game/backgroundWork'
import { syncReplayArchive } from '../game/syncReplayArchive'
import { normalizeReplayRecording as normalizeRuntimeReplayRecording } from '../game/runtimeValidation'
import {
  compareReplayEvents,
  isReplayContentWithinLimits,
  isReplayLoadMetadataWithinLimits,
  joinReplayChunks,
  replayChecksum,
  replayContentChecksum,
  replayFrameStateHash,
  splitReplayChunks,
  type ReplayChunk,
} from '../game/replayChunks'
import { markRoomReplayAvailable } from './rooms'

function qaReplay(id: string): ReplayRecording {
  const training = id.startsWith('TRAIN-')
  const baseForces: ReplayFrame['forces'] = [
    { id: 'blue-base', side: 'blue', x: 4, y: 17, troops: 50, kind: 'base' },
    { id: 'red-base', side: 'red', x: 5, y: 2, troops: 50, kind: 'base' },
    { id: 'blue-op', side: 'blue', x: 4, y: 13, troops: 50, kind: 'outpost', ready: true, connected: true },
    { id: 'red-op', side: 'red', x: 5, y: 7, troops: 50, kind: 'outpost', ready: true, connected: true },
  ]
  const visible = Array.from({ length: 200 }, (_, index) => `${index % 10},${Math.floor(index / 10)}`)
  return {
    revision: 2,
    authoritative: true,
    mapId: 'valley-v1',
    tickMs: 50,
    durationSeconds: 12,
    blueNickname: training ? 'FELDMAN' : 'Игрок 01',
    redNickname: training ? 'Тренажёр' : 'Игрок 02',
    protocolRevision: 2,
    rulesRevision: 12,
    mapRevision: 1,
    seed: 40125,
    frames: [
      {
        tick: 0, seconds: 0, forces: baseForces,
        artillery: [
          { id: 'blue-art', side: 'blue', x: 4, y: 19, hp: 9 },
          { id: 'red-art', side: 'red', x: 5, y: 0, hp: 9 },
        ],
        projectiles: [], visibleCells: { blue: visible.slice(80), red: visible.slice(0, 120) },
        casualties: { blue: 0, red: 0 },
      },
      {
        tick: 120, seconds: 6,
        forces: [
          ...baseForces,
          { id: 'blue-column', side: 'blue', x: 4, y: 10, troops: 25, kind: 'column', targetX: 4, targetY: 8 },
          { id: 'red-column', side: 'red', x: 5, y: 9, troops: 25, kind: 'column', targetX: 5, targetY: 11 },
        ],
        artillery: [
          { id: 'blue-art', side: 'blue', x: 4, y: 19, hp: 9 },
          { id: 'red-art', side: 'red', x: 5, y: 0, hp: 9 },
        ],
        projectiles: [{ id: 'shell-1', side: 'blue', x: 4.4, y: 8, tx: 5, ty: 7 }],
        visibleCells: { blue: visible.slice(60), red: visible.slice(0, 140) },
        casualties: { blue: 2, red: 3 },
      },
      {
        tick: 240, seconds: 12,
        forces: baseForces.map(force => force.id === 'blue-op' ? { ...force, troops: 44 } : force.id === 'red-op' ? { ...force, troops: 39 } : force),
        artillery: [
          { id: 'blue-art', side: 'blue', x: 4, y: 19, hp: 9 },
          { id: 'red-art', side: 'red', x: 5, y: 0, hp: 4 },
        ],
        projectiles: [], visibleCells: { blue: visible, red: visible },
        casualties: { blue: 6, red: 11 },
      },
    ],
    events: [
      { id: 'qa:1', tick: 20, seconds: 1, type: 'command', side: 'blue', action: 'deploy', from: { col: 4, row: 17 }, to: { col: 4, row: 8 }, percentage: 50, accepted: true },
      { id: 'qa:2', tick: 40, seconds: 2, type: 'command', side: 'red', action: 'deploy', from: { col: 5, row: 2 }, to: { col: 5, row: 11 }, percentage: 50, accepted: true },
      { id: 'qa:3', tick: 90, seconds: 4.5, type: 'artillery-fire', side: 'blue', from: { col: 4, row: 19 }, to: { col: 5, row: 7 } },
      { id: 'qa:4', tick: 130, seconds: 6.5, type: 'contact', entityId: 'blue-column', targetId: 'red-column', note: 'Контакт начат' },
      { id: 'qa:5', tick: 160, seconds: 8, type: 'casualties', side: 'red', amount: 8 },
      { id: 'qa:6', tick: 240, seconds: 12, type: 'match-end', side: 'blue' },
    ],
  }
}

function mergedFrames(current: ReplayFrame[], incoming: ReplayFrame[]): ReplayFrame[] {
  const byTick = new Map<number, ReplayFrame>()
  for (const frame of Array.isArray(current) ? current : []) byTick.set(frame.tick, frame)
  for (const frame of Array.isArray(incoming) ? incoming : []) byTick.set(frame.tick, frame)
  return [...byTick.values()].sort((a, b) => a.tick - b.tick)
}

function mergedEvents(current: ReplayEvent[], incoming: ReplayEvent[]): ReplayEvent[] {
  const byId = new Map<string, ReplayEvent>()
  for (const event of Array.isArray(current) ? current : []) byId.set(event.id, event)
  for (const event of Array.isArray(incoming) ? incoming : []) byId.set(event.id, event)
  return [...byId.values()].sort(compareReplayEvents)
}

function replayPath(id: string, mode: BattleMode, trainingUid?: string): string {
  if (mode === 'training') {
    const uid = trainingUid ?? auth.currentUser?.uid
    if (!uid) throw new Error('Необходимо войти в аккаунт')
    return `trainingReplays/${uid}/${id}`
  }
  return `rooms/${id}/replay`
}

function replayChunksPath(id: string, mode: BattleMode, trainingUid?: string): string {
  if (mode === 'training') {
    const uid = trainingUid ?? auth.currentUser?.uid
    if (!uid) throw new Error('Необходимо войти в аккаунт')
    return `trainingReplayChunks/${uid}/${id}`
  }
  return `rooms/${id}/replayChunks`
}

interface ReplayManifest extends ReplayRecording {
  complete?: boolean
  generationId?: string
  checksum?: string
  chunkCount?: number
  frameCount?: number
  eventCount?: number
}

function manifestNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/**
 * Chooses a replay manifest monotonically. A complete causal history always
 * beats crash recovery with a declared gap; otherwise the stream observed for
 * longer and containing more checkpoints wins. The final generation-id tie
 * break makes concurrent equal-quality uploads order-independent.
 */
export function shouldPromoteReplayManifest(current: unknown, incoming: ReplayManifest): boolean {
  if (!isRecord(current) || current.complete !== true || !isGenerationId(current.generationId)) return true
  const currentDuration = manifestNumber(current.durationSeconds)
  const incomingDuration = manifestNumber(incoming.durationSeconds)
  const currentRecovered = manifestNumber(current.recoveredFromSeconds, Number.NaN)
  const incomingRecovered = manifestNumber(incoming.recoveredFromSeconds, Number.NaN)
  const currentCompleteHistory = !Number.isFinite(currentRecovered)
  const incomingCompleteHistory = !Number.isFinite(incomingRecovered)
  if (currentCompleteHistory !== incomingCompleteHistory) return incomingCompleteHistory
  const currentObserved = currentCompleteHistory ? currentDuration : currentRecovered
  const incomingObserved = incomingCompleteHistory ? incomingDuration : incomingRecovered
  const comparisons = [
    [incomingObserved, currentObserved],
    [incomingDuration, currentDuration],
    [manifestNumber(incoming.frameCount), manifestNumber(current.frameCount)],
    [manifestNumber(incoming.eventCount), manifestNumber(current.eventCount)],
    [manifestNumber(incoming.finishedAt), manifestNumber(current.finishedAt)],
  ] as const
  for (const [next, previous] of comparisons) {
    if (next !== previous) return next > previous
  }
  return String(incoming.generationId) > String(current.generationId)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasValidFrameStateHashes(frames: readonly ReplayFrame[]): boolean {
  return frames.every(frame => {
    if (
      !isRecord(frame)
      || !Number.isSafeInteger(frame.tick)
      || frame.tick < 0
      || !Number.isFinite(frame.seconds)
      || frame.seconds < 0
      || !Array.isArray(frame.forces)
      || !Array.isArray(frame.artillery)
    ) return false
    if (frame.stateHash == null) return true
    return typeof frame.stateHash === 'string'
      && /^[0-9a-f]{8}$/i.test(frame.stateHash)
      && replayFrameStateHash(frame) === frame.stateHash.toLowerCase()
  })
}

function hasValidEvents(events: readonly ReplayEvent[]): boolean {
  return events.every(event => (
    isRecord(event)
    && typeof event.id === 'string'
    && event.id.length > 0
    && event.id.length <= 256
    && Number.isSafeInteger(event.tick)
    && event.tick >= 0
    && Number.isFinite(event.seconds)
    && event.seconds >= 0
    && (event.seq == null || (Number.isSafeInteger(event.seq) && event.seq >= 0))
    && typeof event.type === 'string'
  ))
}

function normalizeReplayContent(
  framesValue: unknown,
  eventsValue: unknown,
  perChunk = false,
): { frames: ReplayFrame[]; events: ReplayEvent[] } | null {
  if (!isReplayContentWithinLimits(framesValue, eventsValue, perChunk)) return null
  const frames = framesValue as ReplayFrame[]
  const events = Array.isArray(eventsValue) ? eventsValue as ReplayEvent[] : []
  if (!hasValidFrameStateHashes(frames) || !hasValidEvents(events)) return null
  return { frames, events }
}

function normalizeLoadedReplay(value: unknown): ReplayRecording | null {
  if (!isRecord(value) || !isReplayLoadMetadataWithinLimits(value)) return null
  if (value.revision !== 1 && value.revision !== 2) return null
  const content = normalizeReplayContent(value.frames, value.events)
  if (!content) return null
  return normalizeRuntimeReplayRecording({
    ...value,
    frames: content.frames,
    events: content.events,
  })
}

function isGenerationId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)
}

function normalizeReplayChunk(
  value: unknown,
  expectedIndex: number,
  expectedGenerationId?: string,
): ReplayChunk | null {
  if (!isRecord(value)) return null
  if (value.revision != null && value.revision !== 2) return null
  if (value.generationId != null && !isGenerationId(value.generationId)) return null
  const content = normalizeReplayContent(value.frames, value.events, true)
  if (!content) return null
  const index = value.index == null ? expectedIndex : value.index
  if (!Number.isSafeInteger(index) || index !== expectedIndex) return null
  if (value.frameCount != null && (!Number.isSafeInteger(value.frameCount) || value.frameCount !== content.frames.length)) return null
  if (value.eventCount != null && (!Number.isSafeInteger(value.eventCount) || value.eventCount !== content.events.length)) return null
  if (expectedGenerationId && value.generationId !== expectedGenerationId) return null
  const generationId = typeof value.generationId === 'string' ? value.generationId : 'legacy'
  const checksum = typeof value.checksum === 'string' ? value.checksum : ''
  if (value.checksum != null && (typeof value.checksum !== 'string' || !/^[0-9a-f]{8}$/i.test(value.checksum))) return null
  if (checksum && replayChecksum(content) !== checksum.toLowerCase()) return null
  return {
    revision: 2,
    generationId,
    index: expectedIndex,
    frames: content.frames,
    events: content.events,
    frameCount: content.frames.length,
    eventCount: content.events.length,
    checksum,
  }
}

function serializable<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function replayGenerationId(recording: ReplayRecording): string {
  return `${replayContentChecksum(recording)}-${recording.frames.length}-${recording.events?.length ?? 0}`
}

function trainingSyncKey(uid: string, id: string): string {
  return `combat_training_replay_synced:${uid}:${id}`
}

import { ONLINE_REPLAY_SYNCED_EVENT, TRAINING_REPLAY_SYNCED_EVENT } from './replayEvents'
export { ONLINE_REPLAY_SYNCED_EVENT, TRAINING_REPLAY_SYNCED_EVENT }

export interface TrainingReplaySyncedDetail {
  uid: string
  id: string
}


export interface OnlineReplaySyncedDetail {
  uid: string
  id: string
  token: string
  queuedAt: number
}

function announceOnlineReplaySynced(uid: string, id: string, token: string, queuedAt: number): void {
  try {
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent<OnlineReplaySyncedDetail>(ONLINE_REPLAY_SYNCED_EVENT, {
        detail: { uid, id, token, queuedAt },
      }))
    }
  } catch (error) {
    console.warn('[replays] Unable to announce online replay sync', error)
  }
}

export function markTrainingReplaySynced(uid: string, id: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(trainingSyncKey(uid, id), '1')
  } catch (error) {
    console.warn('[replays] Unable to persist training replay sync marker', error)
  }
  try {
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent<TrainingReplaySyncedDetail>(TRAINING_REPLAY_SYNCED_EVENT, {
        detail: { uid, id },
      }))
    }
  } catch (error) {
    console.warn('[replays] Unable to announce training replay sync', error)
  }
}

export async function saveReplay(
  id: string,
  recording: ReplayRecording,
  mode: BattleMode = 'online',
  options: { awaitCloud?: boolean } = {},
): Promise<boolean> {
  const normalizedRecording = normalizeLoadedReplay(recording)
  if (
    !normalizedRecording
    || !isReplayLoadMetadataWithinLimits(normalizedRecording)
    || !isReplayContentWithinLimits(normalizedRecording.frames, normalizedRecording.events)
  ) return false
  let cleanRecording = serializable(normalizedRecording)
  if (cleanRecording.revision >= 2) {
    cleanRecording = {
      ...cleanRecording,
      frames: cleanRecording.frames.map(frame => ({
        ...frame,
        stateHash: replayFrameStateHash(frame),
      })),
    }
  }
  if(mode==='online'&&isWorkshopRoomCode(id))return workshopRoomCall<boolean>(id+'/replay',cleanRecording)
  if (mode !== 'training' && isWorkshopMapId(cleanRecording.mapId)) return false
  let localSaved = false
  const localQaTraining=mode==='training'&&!auth.currentUser&&isLocalQa()
  const trainingUid = mode === 'training' ? auth.currentUser?.uid??(localQaTraining?'local-qa':undefined) : undefined
  if (mode === 'training') {
    if (!trainingUid) throw new Error('Необходимо войти в аккаунт')
    try {
      localSaved = await putTrainingReplay(trainingUid, id, cleanRecording)
    } catch (error) {
      console.warn('[replays] Local training archive is unavailable; continuing with cloud save', error)
    }
    if(localQaTraining)return options.awaitCloud?false:localSaved
    if (isWorkshopMapId(cleanRecording.mapId)) return options.awaitCloud ? false : localSaved
    if (cleanRecording.terrainRules === 2) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return options.awaitCloud ? false : localSaved
      const upload=async()=>{
        try {const saved=await saveTrainingReplayCloud(id,cleanRecording,()=>auth.currentUser?.uid===trainingUid);if(saved)markTrainingReplaySynced(trainingUid,id);return saved}
        catch(error){console.warn('[replays] Complete training replay retained locally; cloud retry remains queued',error);return false}
      }
      if(localSaved&&!options.awaitCloud){void upload();return true}
      return await upload() || (!options.awaitCloud&&localSaved)
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false
      || (getMapDefinition(cleanRecording.mapId).availability === 'training' || cleanRecording.frames.some(f=>f.intel?.revision===1)) && !await firebaseTerrainReady()) {
      return options.awaitCloud ? false : localSaved
    }
  }

  if (mode === 'online' && auth.currentUser?.uid) {
    await putOnlineReplayArchive(auth.currentUser.uid, id, cleanRecording).catch(error => console.warn('[replays] Full local online archive is unavailable', error))
  }
  // Preserve full local data above; adapt only the network representation.
  cleanRecording = artilleryFirebasePayload(cleanRecording, await firebaseArtilleryReady())
  if (cleanRecording.fieldRules) { const { fieldRules: _fieldRules, ...rest } = cleanRecording; cleanRecording = rest }
  if (cleanRecording.forces) { const { forces: _forces, ...rest } = cleanRecording; cleanRecording = rest }
  if (cleanRecording.aiIntent) { const { aiIntent: _aiIntent, ...rest } = cleanRecording; cleanRecording = rest }
  if (cleanRecording.aiLessons) { const { aiLessons: _aiLessons, ...rest } = cleanRecording; cleanRecording = rest }
  // Doctrinal field evidence stays in the local and server archives; the Firebase replay schema has no place for it.
  if (cleanRecording.fieldEvidence) { const { fieldEvidence: _fieldEvidence, ...rest } = cleanRecording; cleanRecording = rest }
  if (cleanRecording.revision >= 2) {
    const generationId = replayGenerationId(cleanRecording)
    const chunks = splitReplayChunks(cleanRecording, undefined, generationId)
    if (chunks.some(chunk => !isReplayContentWithinLimits(chunk.frames, chunk.events, true))) {
      return mode === 'training' ? localSaved : false
    }
    const chunksRoot = `${replayChunksPath(id, mode, trainingUid)}/${generationId}`
    const upload = async (): Promise<boolean> => {
      try {
        for (let index = 0; index < chunks.length; index++) {
          await set(ref(db, `${chunksRoot}/${String(index).padStart(4, '0')}`), serializable(chunks[index]))
        }
        const manifest: ReplayManifest = {
          ...cleanRecording,
          frames: [],
          events: [],
          complete: true,
          generationId,
          checksum: replayContentChecksum(cleanRecording),
          chunkCount: chunks.length,
          frameCount: cleanRecording.frames.length,
          eventCount: cleanRecording.events?.length ?? 0,
        }
        const manifestResult = await runTransaction(
          ref(db, replayPath(id, mode, trainingUid)),
          current => shouldPromoteReplayManifest(current, manifest) ? serializable(manifest) : current,
          { applyLocally: false },
        )
        const activeManifest = manifestResult.snapshot.val() as Partial<ReplayManifest> | null
        if (!activeManifest?.complete || !isGenerationId(activeManifest.generationId)) return false
        if (trainingUid) markTrainingReplaySynced(trainingUid, id)
        return true
      } catch (error) {
        if (mode === 'training') return false
        throw error
      }
    }
    if (mode === 'training' && localSaved && !options.awaitCloud) {
      void upload().then(saved => {
        if (!saved) console.warn('[replays] Training replay remains local until connectivity returns')
      }).catch(error => console.error('[replays] Deferred training upload failed', error))
      return true
    }
    return upload()
  }
  const replayRef = ref(db, replayPath(id, mode, trainingUid))
  const saveRemote = async (): Promise<boolean> => {
    const result = await runTransaction(replayRef, (current: ReplayRecording | null) => {
    if (!current) return cleanRecording
    const currentFrames = Array.isArray(current.frames) ? current.frames : []
    // An authoritative host/local-training stream is the only causal history.
    // Never mix a guest approximation into it: equal event ids do not prove
    // that two independently observed streams describe the same transition.
    const incomingWinsCollisions = cleanRecording.authoritative || !current.authoritative
    const frames = current.authoritative && !cleanRecording.authoritative
      ? currentFrames
      : cleanRecording.authoritative && !current.authoritative
        ? cleanRecording.frames
        : incomingWinsCollisions
          ? mergedFrames(currentFrames, cleanRecording.frames)
          : mergedFrames(cleanRecording.frames, currentFrames)
    const preferred = current.authoritative && !cleanRecording.authoritative ? current : cleanRecording
    return {
      ...preferred,
      authoritative: current.authoritative || cleanRecording.authoritative,
      durationSeconds: Math.max(current.durationSeconds || 0, cleanRecording.durationSeconds || 0),
      frames,
      events: current.authoritative && !cleanRecording.authoritative
        ? current.events ?? []
        : cleanRecording.authoritative && !current.authoritative
          ? cleanRecording.events ?? []
          : incomingWinsCollisions
            ? mergedEvents(current.events ?? [], cleanRecording.events ?? [])
            : mergedEvents(cleanRecording.events ?? [], current.events ?? []),
    }
    }, { applyLocally: false })
    if (!result.snapshot.exists()) return false
    const saved = result.snapshot.val() as ReplayRecording
    const savedTicks = new Set((Array.isArray(saved.frames) ? saved.frames : []).map(frame => frame.tick))
    return cleanRecording.frames.every(frame => savedTicks.has(frame.tick))
  }
  try {
    const saved = await saveRemote()
    if (trainingUid && saved) markTrainingReplaySynced(trainingUid, id)
    return saved
  } catch (error) {
    // A training replay is already safely available in IndexedDB. It can be
    // uploaded again after connectivity returns without blocking the debrief.
    if (mode === 'training') return localSaved
    throw error
  }
}

export async function syncLocalTrainingReplays(): Promise<void> {
  const uid = auth.currentUser?.uid
  if (!uid) return
  const terrainReady=await firebaseTerrainReady()
  await syncReplayArchive({
    uid,
    currentUid: () => auth.currentUser?.uid,
    canRun: canRunBackgroundWork,
    listIds: listTrainingReplayIds,
    isSynced: isTrainingReplayCloudSynced,
    load: getLocalTrainingReplay,
    eligible: recording => !isWorkshopMapId(recording.mapId) && (recording.terrainRules === 2 || terrainReady || getMapDefinition(recording.mapId).availability === 'all' && !recording.frames.some(f=>f.intel?.revision===1)),
    save: (id, recording) => saveReplay(id, recording, 'training', { awaitCloud: true }),
    onError: error => console.error('[replays] Failed to sync local training replay', error),
  }).catch(error => console.warn('[replays] Unable to enumerate local training archive', error))
}

const pendingOnlineSyncByUid = new Map<string, Promise<void>>()
const pendingOnlineSyncRequested = new Set<string>()

async function runPendingOnlineReplaySync(uid: string): Promise<void> {
  const pending = await listPendingOnlineReplays(uid)
  for (const item of pending) {
    if (auth.currentUser?.uid !== uid) return
    try {
      const saved = await saveReplay(item.id, item.recording, 'online')
      if (!saved) continue
      const remote = await getReplayWithSource(item.id, 'online', { remoteOnly: true })
      if (!remote.remoteAvailable || !remote.recording) continue
      const canonicalRecording = remote.recording
      const finalFrame = canonicalRecording.frames.at(-1)
      await markRoomReplayAvailable(item.id, {
        authoritative: true,
        mapId: canonicalRecording.mapId,
        durationSeconds: canonicalRecording.durationSeconds,
        blueLosses: Math.max(0, Math.round(finalFrame?.casualties?.blue ?? 0)),
        redLosses: Math.max(0, Math.round(finalFrame?.casualties?.red ?? 0)),
        blueNickname: canonicalRecording.blueNickname,
        redNickname: canonicalRecording.redNickname,
        replayAvailable: true,
      })
      announceOnlineReplaySynced(uid, item.id, onlineReplayToken(item), item.queuedAt)
    } catch (error) {
      console.error('[replays] Failed to sync pending online replay', error)
    }
  }
}

export async function completePendingOnlineReplaySync(
  uid: string,
  id: string,
  token: string,
  queuedAt: number,
): Promise<void> {
  if (auth.currentUser?.uid !== uid) throw new Error('Аккаунт изменился во время синхронизации повтора')
  await deletePendingOnlineReplayIfToken(uid, id, token, queuedAt)
}

export function syncPendingOnlineReplays(): Promise<void> {
  const uid = auth.currentUser?.uid
  if (!uid) return Promise.resolve()
  const current = pendingOnlineSyncByUid.get(uid)
  if (current) {
    pendingOnlineSyncRequested.add(uid)
    return current
  }
  const request = (async () => {
    do {
      pendingOnlineSyncRequested.delete(uid)
      await runPendingOnlineReplaySync(uid)
    } while (pendingOnlineSyncRequested.has(uid) && auth.currentUser?.uid === uid)
  })().finally(() => {
    if (pendingOnlineSyncByUid.get(uid) === request) pendingOnlineSyncByUid.delete(uid)
    pendingOnlineSyncRequested.delete(uid)
  })
  pendingOnlineSyncByUid.set(uid, request)
  return request
}

export function isTrainingReplayCloudSynced(uid: string, id: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(trainingSyncKey(uid, id)) === '1'
  } catch (error) {
    console.warn('[replays] Unable to read training replay sync marker', error)
    return false
  }
}

export interface ReplayLoadResult {
  status?: ReplayLoadStatus
  recording: ReplayRecording | null
  remoteAvailable: boolean
}

export async function getReplayWithSource(
  id: string,
  mode: BattleMode = 'online',
  options: { remoteOnly?: boolean; localOnly?: boolean; canContinue?: () => boolean } = {},
): Promise<ReplayLoadResult> {
  let localInvalid=false
  const unavailable=(status:ReplayLoadStatus):ReplayLoadResult=>({recording:null,remoteAvailable:false,status:status==='missing'&&localInvalid?'invalid':status})
  let cloudError:unknown
  const callerUid=auth.currentUser?.uid,localQa=!callerUid&&isLocalQa()
  const trainingUid = mode === 'training' ? callerUid??(localQa?'local-qa':undefined) : undefined
  const stopped = () => options.canContinue?.() === false || mode === 'training' && auth.currentUser?.uid !== callerUid
  if (stopped()) return unavailable('cancelled')
  if (localQa&&/^(QA0[1-3]|TRAIN-QA01)$/.test(id)) return { recording: qaReplay(id), remoteAvailable: true,status:'ready' }
  if (mode === 'online' && !options.remoteOnly) {
    const uid = auth.currentUser?.uid
    if (uid) {
      const rawPending = await getPendingOnlineReplay(uid, id).catch(() => null)
      if (stopped()) return unavailable('cancelled')
      const pending = normalizeLoadedReplay(rawPending)
      if(rawPending&&!pending)localInvalid=true
      if (pending) return { recording: pending, remoteAvailable: false,status:'pending-sync' }
      const rawArchived=await getOnlineReplayArchive(uid, id).catch(() => null)
      const archived = normalizeLoadedReplay(rawArchived)
      if(rawArchived&&!archived)localInvalid=true
      if (stopped()) return unavailable('cancelled')
      if (archived) return { recording: archived, remoteAvailable: false }
    }
  }
  if (mode === 'training' && !options.remoteOnly) {
    if (!trainingUid) throw new Error('Необходимо войти в аккаунт')
    const local = await getLocalTrainingReplay(trainingUid, id).catch(error => {
      console.warn('[replays] Local training archive is unavailable; trying cloud copy', error)
      return null
    })
    if (stopped()) return unavailable('cancelled')
    const normalizedLocal = normalizeLoadedReplay(local)
    if(local&&!normalizedLocal)localInvalid=true
    if (normalizedLocal) return { recording: normalizedLocal, remoteAvailable: false,status:!localQa&&!id.startsWith('TRAIN-WORKSHOP-')&&!isTrainingReplayCloudSynced(trainingUid,id)?'pending-sync':'ready' }
  }
  if(localQa)return unavailable('missing')
  if (mode === 'training' && id.startsWith('TRAIN-WORKSHOP-')) return unavailable('missing')
  if (stopped() || options.localOnly) return unavailable(stopped()?'cancelled':'missing')
  if(mode==='online'&&isWorkshopRoomCode(id)){
    try{
      const recording=normalizeLoadedReplay(await workshopRoomCall(id+'/replay'))
      return stopped()?unavailable('cancelled'):recording?{recording,remoteAvailable:true,status:recording.frames.length?'ready':'incomplete'}:unavailable('invalid')
    }catch(error){if((error as {status?:number}).status===404)return unavailable('missing');throw error}
  }
  if (mode === 'training') {
    if (!trainingUid) throw new Error('Необходимо войти в аккаунт')
    try {
      const cloud = await loadTrainingReplayCloud(id, () => !stopped())
      if (stopped()) return unavailable('cancelled')
      if (cloud) {await putTrainingReplay(trainingUid,id,cloud).catch(()=>false);markTrainingReplaySynced(trainingUid,id);return {recording:cloud,remoteAvailable:true}}
    } catch(error) { cloudError=error;console.warn('[replays] Sites archive read failed; checking the earlier Firebase archive',error) }
  }
  const snapshot = await get(ref(db, replayPath(id, mode, trainingUid)))
  if (stopped()) return unavailable('cancelled')
  if (!snapshot.exists()) {if(cloudError)throw cloudError;return unavailable('missing')}
  const rawValue: unknown = snapshot.val()
  if (!isRecord(rawValue)) return unavailable('invalid')
  if(rawValue.complete===false)return unavailable('incomplete')
  if (rawValue.checksum != null && (typeof rawValue.checksum !== 'string' || !/^[0-9a-f]{8}$/i.test(rawValue.checksum))) return unavailable('invalid')
  const isChunked = rawValue.complete === true
  if (!isReplayLoadMetadataWithinLimits(rawValue, isChunked)) return unavailable('invalid')
  const value = rawValue as unknown as ReplayManifest
  if (isChunked) {
    if (value.generationId != null && !isGenerationId(value.generationId)) return unavailable('invalid')
    const chunksRoot = value.generationId
      ? `${replayChunksPath(id, mode, trainingUid)}/${value.generationId}`
      : replayChunksPath(id, mode, trainingUid)
    const chunks: ReplayChunk[] = []
    const readBatchSize = 16
    let loadedFrames = 0
    let loadedEvents = 0
    for (let offset = 0; offset < value.chunkCount!; offset += readBatchSize) {
      if (stopped()) return unavailable('cancelled')
      const end = Math.min(value.chunkCount!, offset + readBatchSize)
      const batch = await Promise.all(Array.from({ length: end - offset }, async (_, relativeIndex) => {
        const index = offset + relativeIndex
        const chunkSnapshot = await get(ref(db, `${chunksRoot}/${String(index).padStart(4, '0')}`))
        if (stopped() || !chunkSnapshot.exists()) return null
        return normalizeReplayChunk(chunkSnapshot.val(), index, value.generationId)
      }))
      if (stopped()) return unavailable('cancelled')
      if (batch.some(chunk => !chunk)) return unavailable('incomplete')
      for (const chunk of batch as ReplayChunk[]) {
        loadedFrames += chunk.frames.length
        loadedEvents += chunk.events?.length ?? 0
        if (loadedFrames > value.frameCount! || loadedEvents > value.eventCount!) return unavailable('invalid')
        chunks.push(chunk)
      }
    }
    const joined = joinReplayChunks(chunks)
    if (!isReplayContentWithinLimits(joined.frames, joined.events)) return unavailable('invalid')
    value.frames = joined.frames
    value.events = joined.events
    if (value.frameCount != null && value.frames.length !== value.frameCount) return unavailable('invalid')
    if (value.eventCount != null && joined.events.length !== value.eventCount) return unavailable('invalid')
    if (value.checksum && replayContentChecksum({ ...value, frames: joined.frames, events: joined.events }) !== value.checksum.toLowerCase()) return unavailable('invalid')
  }
  const recording=normalizeLoadedReplay(value)
  return recording?{recording,remoteAvailable:true,status:recording.frames.length?'ready':'incomplete'}:unavailable('invalid')
}

export async function getReplay(
  id: string,
  mode: BattleMode = 'online',
): Promise<ReplayRecording | null> {
  return (await getReplayWithSource(id, mode)).recording
}
