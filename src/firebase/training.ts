import { isWorkshopMapId } from '../core/maps/types'
import { firebaseArtilleryReady } from './artilleryCapability'
import { artilleryFirebasePayload } from '../game/artilleryStorage'
import { getMapDefinition } from '@core/maps/catalog'
import { get, ref, runTransaction } from 'firebase/database'
import { auth, db } from './config'
import type { BattleRecord } from '../types'
import { isTrainingReplayCloudSynced, syncLocalTrainingReplays } from './replays'
import { isLocalQa } from '../ui/localQa'
import { normalizeBattleRecord } from '../game/runtimeValidation'
import { schedulePlayerRegistrySync } from '../game/playerRegistry'

const QA_TRAINING_RECORDS: BattleRecord[] = [
  {
    id: 'TRAIN-QA01', roomCode: 'TRAIN-QA01', side: 'blue', opponentName: 'Тренажёр',
    mapId: 'valley-v1', outcome: 'victory', reason: 'captured', ownLosses: 11,
    enemyLosses: 29, durationSeconds: 684, finishedAt: Date.now() - 2_000_000,
    replayAvailable: false, replayRevision: 2, mode: 'training', difficulty: 'basic',
  },
]

function requireUid(): string {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Необходимо войти в аккаунт')
  return uid
}

function pendingKey(uid: string): string {
  return `combat_pending_training_records:${uid}`
}

function archiveKey(uid: string): string {
  return `combat_training_journal:${uid}`
}

function readRecords(key: string): BattleRecord[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
    return Array.isArray(value)
      ? value.flatMap(item => {
        const record = normalizeBattleRecord(item)
        return record?.mode === 'training' ? [record] : []
      })
      : []
  } catch {
    return []
  }
}

function readPending(uid: string): BattleRecord[] {
  return readRecords(pendingKey(uid))
}

const pendingSyncByUid = new Map<string, Promise<void>>()

function settleWithin<T>(promise: Promise<T>, milliseconds: number, fallback: T): Promise<T> {
  return new Promise(resolve => {
    const timer = globalThis.setTimeout(() => resolve(fallback), milliseconds)
    promise.then(
      value => { globalThis.clearTimeout(timer); resolve(value) },
      () => { globalThis.clearTimeout(timer); resolve(fallback) },
    )
  })
}

function cacheTrainingRecord(uid: string, record: BattleRecord): boolean {
  const records = readRecords(archiveKey(uid)).filter(item => item.id !== record.id)
  records.push({ ...record, mode: 'training' })
  records.sort((a, b) => b.finishedAt - a.finishedAt)
  try {
    localStorage.setItem(archiveKey(uid), JSON.stringify(records.slice(0, 250)))
    return true
  } catch (error) {
    console.error('[training] Failed to update the local training journal', error)
    return false
  }
}

export function queueTrainingRecord(record: BattleRecord, ownerUid = auth.currentUser?.uid): boolean {
  if (!ownerUid) return false
  const normalized = normalizeBattleRecord({ ...record, mode: 'training' })
  if (!normalized || normalized.mode !== 'training') return false
  if (isWorkshopMapId(normalized.mapId)) return cacheTrainingRecord(ownerUid, normalized)
  const records = readPending(ownerUid).filter(item => item.id !== record.id)
  records.push(normalized)
  let pendingSaved = false
  try {
    localStorage.setItem(pendingKey(ownerUid), JSON.stringify(records))
    pendingSaved = true
  } catch (error) {
    console.error('[training] Failed to queue a training record locally', error)
  }
  return cacheTrainingRecord(ownerUid, normalized) || pendingSaved
}

export async function recordTraining(
  record: BattleRecord,
  expectedUid = auth.currentUser?.uid,
): Promise<void> {
  const localQaOwner=!auth.currentUser&&isLocalQa()&&expectedUid==='local-qa'
  const uid = localQaOwner?'local-qa':requireUid()
  if (!expectedUid || uid !== expectedUid) {
    throw new Error('Аккаунт изменился до завершения учебной записи')
  }
  const normalized = normalizeBattleRecord({ ...record, mode: 'training' })
  if (!normalized || normalized.mode !== 'training') {
    throw new Error('Учебная запись имеет повреждённый формат')
  }
  if(localQaOwner){if(!cacheTrainingRecord(uid,normalized))throw new Error('Не удалось сохранить локальный QA бой.');return}
  if (isWorkshopMapId(normalized.mapId)) {
    if (!cacheTrainingRecord(uid, normalized)) throw new Error('Не удалось сохранить локальную тренировку.')
    return
  }
  cacheTrainingRecord(uid, normalized)
  if (getMapDefinition(normalized.mapId).availability === 'training') { schedulePlayerRegistrySync(uid); return }
  if (normalized.replayAvailable && !isTrainingReplayCloudSynced(uid, normalized.id)) {
    throw new Error('Учебный повтор ещё синхронизируется')
  }
  const remoteRecord = { ...artilleryFirebasePayload(normalized, await firebaseArtilleryReady()) }
  // Firebase's deployed schema is strict; permanent identity is retained in D1 reports and the local archive.
  delete remoteRecord.academyCommanderId
  delete remoteRecord.behaviorProvenance
  delete remoteRecord.academySkillChecks
  // The rule mode stays in the local archive, the Sites replay archive and D1 reports.
  delete remoteRecord.fieldRules
  const result = await runTransaction(
    ref(db, `trainingJournal/${uid}/${normalized.id}`),
    (current: BattleRecord | null) => {
      if (!current) return remoteRecord
      if (normalized.replayAvailable && !current.replayAvailable) {
        return { ...current, replayAvailable: true, replayRevision: normalized.replayRevision }
      }
      return current
    },
    { applyLocally: false },
  )
  if (!result.committed) throw new Error('Не удалось сохранить учебную сессию')
  schedulePlayerRegistrySync(uid)
}

async function runPendingTrainingSync(): Promise<void> {
  const uid = auth.currentUser?.uid
  if (!uid) return
  await syncLocalTrainingReplays()
  const pending = readPending(uid)
  if (pending.length === 0) return
  const originalById = new Map(pending.map(record => [record.id, JSON.stringify(record)]))
  const remaining: BattleRecord[] = []
  for (const record of pending) {
    if (isWorkshopMapId(record.mapId) && cacheTrainingRecord(uid, record)) continue
    if (getMapDefinition(record.mapId).availability === 'training') { remaining.push(record); continue }
    if (auth.currentUser?.uid !== uid) {
      remaining.push(record)
      continue
    }
    if (record.replayAvailable && !isTrainingReplayCloudSynced(uid, record.id)) {
      remaining.push(record)
      continue
    }
    try {
      await recordTraining(record, uid)
    } catch {
      remaining.push(record)
    }
  }
  try {
    const queuedWhileSyncing = readPending(uid).filter(record => (
      !originalById.has(record.id) || originalById.get(record.id) !== JSON.stringify(record)
    ))
    const next = new Map(remaining.map(record => [record.id, record]))
    for (const record of queuedWhileSyncing) next.set(record.id, record)
    if (next.size > 0) localStorage.setItem(pendingKey(uid), JSON.stringify([...next.values()]))
    else localStorage.removeItem(pendingKey(uid))
  } catch (error) {
    console.error('[training] Failed to update the local training queue', error)
  }
}

export function syncPendingTrainingRecords(): Promise<void> {
  const uid = auth.currentUser?.uid
  if (!uid) return Promise.resolve()
  const pendingSync = pendingSyncByUid.get(uid)
  if (pendingSync) return pendingSync
  const request = runPendingTrainingSync().finally(() => {
    if (pendingSyncByUid.get(uid) === request) pendingSyncByUid.delete(uid)
  })
  pendingSyncByUid.set(uid, request)
  return request
}

export async function getTrainingRecords(): Promise<BattleRecord[]> {
  if (!auth.currentUser && isLocalQa()) return [...readRecords(archiveKey('local-qa')),...QA_TRAINING_RECORDS]
  const uid = requireUid()
  void syncPendingTrainingRecords().catch(error => {
    console.error('[training] Deferred journal sync', error)
  })
  const cloud = await settleWithin(get(ref(db, `trainingJournal/${uid}`))
    .then(snapshot => snapshot.exists()
      ? Object.values(snapshot.val() as Record<string, unknown>).flatMap(value => {
        const record = normalizeBattleRecord(value)
        return record?.mode === 'training' ? [record] : []
      })
      : [])
    .catch(() => [] as BattleRecord[]), 1800, [] as BattleRecord[])
  const merged = new Map<string, BattleRecord>()
  for (const record of [...cloud, ...readRecords(archiveKey(uid)), ...readPending(uid)]) {
    const previous = merged.get(record.id)
    merged.set(record.id, {
      ...(previous ?? {} as BattleRecord),
      ...record,
      mode: 'training',
      replayAvailable: !!(previous?.replayAvailable || record.replayAvailable),
      replayRevision: Math.max(previous?.replayRevision ?? 0, record.replayRevision ?? 0) || undefined,
    })
  }
  return [...merged.values()].sort((a, b) => b.finishedAt - a.finishedAt)
}
