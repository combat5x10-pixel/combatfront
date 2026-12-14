import {isWorkshopRoomCode} from '../game/workshopRoomCode'
import { firebaseArtilleryReady } from './artilleryCapability'
import { artilleryFirebasePayload } from '../game/artilleryStorage'
import { get, ref, runTransaction } from 'firebase/database'
import { auth, db } from './config'
import { ensureCombatProfile, type CombatProfile } from './auth'
import type { BattleRecord } from '../types'
import { isLocalQa } from '../ui/localQa'
import {
  normalizeBattleRecord,
  normalizeBattleRecordCollection,
  RUNTIME_VALIDATION_LIMITS,
} from '../game/runtimeValidation'
import { getRoomResult } from './rooms'
import { schedulePlayerRegistrySync } from '../game/playerRegistry'

const QA_RECORDS: Record<string, BattleRecord> = {
  QA01: { id: 'QA01', roomCode: 'QA01', side: 'blue', opponentName: 'Игрок 02', mapId: 'valley-v1', outcome: 'victory', reason: 'captured', ownLosses: 14, enemyLosses: 31, durationSeconds: 1122, finishedAt: Date.now() - 4_000_000, replayAvailable: false },
  QA02: { id: 'QA02', roomCode: 'QA02', side: 'red', opponentName: 'Игрок 03', mapId: 'flat-v1', outcome: 'defeat', reason: 'destroyed', ownLosses: 23, enemyLosses: 12, durationSeconds: 736, finishedAt: Date.now() - 8_000_000, replayAvailable: false },
  QA03: { id: 'QA03', roomCode: 'QA03', side: 'blue', opponentName: 'Игрок 04', mapId: 'valley-v1', outcome: 'victory', reason: 'destroyed', ownLosses: 9, enemyLosses: 27, durationSeconds: 965, finishedAt: Date.now() - 86_400_000, replayAvailable: false },
}

function pendingRecordsKey(uid: string): string {
  return `combat_pending_battle_records:${uid}`
}

function profileCacheKey(uid: string): string {
  return `combat_profile_cache:${uid}`
}

function normalizeProfile(value: unknown, user: typeof auth.currentUser): CombatProfile | null {
  if (!user || !value || typeof value !== 'object' || Array.isArray(value)) return null
  const source = value as Partial<CombatProfile>
  const counter = (input: unknown): number => typeof input === 'number' && Number.isFinite(input)
    ? Math.max(0, Math.min(RUNTIME_VALIDATION_LIMITS.magnitude, Math.floor(input)))
    : 0
  const timestamp = (input: unknown, fallback: number): number => typeof input === 'number' && Number.isFinite(input)
    ? Math.max(0, Math.min(RUNTIME_VALIDATION_LIMITS.timestamp, Math.floor(input)))
    : fallback
  const displayName = typeof source.displayName === 'string'
    ? source.displayName.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, 80)
    : ''
  const photoURL = typeof source.photoURL === 'string' && /^https:\/\//i.test(source.photoURL)
    ? source.photoURL.slice(0, 2_048)
    : user.photoURL || ''
  return {
    uid: user.uid,
    displayName: displayName || user.displayName || 'Комбат',
    email: typeof source.email === 'string' ? source.email.slice(0, 320) : user.email || '',
    photoURL,
    createdAt: timestamp(source.createdAt, Date.now()),
    lastSeenAt: timestamp(source.lastSeenAt, Date.now()),
    battles: counter(source.battles),
    victories: counter(source.victories),
    defeats: counter(source.defeats),
    draws: counter(source.draws),
    ownLosses: counter(source.ownLosses),
    enemyLosses: counter(source.enemyLosses),
    records: normalizeBattleRecordCollection(source.records),
  }
}

function cacheProfile(profile: CombatProfile): void {
  try {
    // The current Firebase schema may intentionally omit new telemetry. Keep
    // the local authoritative metric only when battle identity still matches.
    const old = JSON.parse(localStorage.getItem(profileCacheKey(profile.uid)) ?? 'null') as CombatProfile | null
    if (old?.uid === profile.uid) {
      const prior = normalizeBattleRecordCollection(old.records)
      for (const record of Object.values(profile.records ?? {})) {
        const saved = prior[record.id]
        if (!record.artillery && saved?.artillery && saved.finishedAt === record.finishedAt && saved.side === record.side) record.artillery = saved.artillery
      }
    }
    localStorage.setItem(profileCacheKey(profile.uid), JSON.stringify(profile))
  } catch (error) {
    console.error('[battles] Failed to cache the profile', error)
  }
}

function cachedProfile(uid: string): CombatProfile | null {
  if (auth.currentUser?.uid !== uid) return null
  try {
    const value = JSON.parse(localStorage.getItem(profileCacheKey(uid)) ?? 'null') as unknown
    return normalizeProfile(value, auth.currentUser)
  } catch {
    return null
  }
}

function settleWithin<T>(promise: Promise<T>, milliseconds: number, fallback: T): Promise<T> {
  return new Promise(resolve => {
    const timer = globalThis.setTimeout(() => resolve(fallback), milliseconds)
    promise.then(
      value => { globalThis.clearTimeout(timer); resolve(value) },
      () => { globalThis.clearTimeout(timer); resolve(fallback) },
    )
  })
}

interface PendingBattleEntry {
  record: BattleRecord
  authoritative: boolean
}

function pendingBattleEntries(uid: string): PendingBattleEntry[] {
  try {
    const value = JSON.parse(localStorage.getItem(pendingRecordsKey(uid)) ?? '[]') as unknown
    return Array.isArray(value)
      ? value.flatMap(item => {
        const wrapped = item && typeof item === 'object' && !Array.isArray(item)
          ? item as { record?: unknown; authoritative?: unknown }
          : null
        const record = normalizeBattleRecord(wrapped?.record ?? item)
        return record && record.mode !== 'training'
          ? [{ record, authoritative: wrapped?.authoritative === true }]
          : []
      })
      : []
  } catch {
    return []
  }
}

function overlayPendingBattleRecords(profile: CombatProfile, uid: string): CombatProfile {
  let merged = { ...profile, records: { ...(profile.records ?? {}) } }
  let hosted:PendingBattleEntry[]=[]
  try{
    const stored=JSON.parse(localStorage.getItem('combat:scenario-results:'+uid)||'[]')
    if(Array.isArray(stored))hosted=stored.map(record=>({record:normalizeBattleRecord(record),authoritative:true})).filter((v):v is PendingBattleEntry=>!!v.record&&isWorkshopRoomCode(v.record.roomCode))
  }catch{/* A disabled device cache does not obscure Firebase history. */}
  for (const entry of [...hosted,...pendingBattleEntries(uid)]) {
    const incoming = entry.record
    const existing = merged.records?.[incoming.id]
    if (existing && !entry.authoritative && !(incoming.replayAvailable && !existing.replayAvailable)) continue
    const removeOutcome = existing?.outcome
    merged = {
      ...merged,
      battles: existing ? merged.battles : merged.battles + 1,
      victories: Math.max(0, merged.victories - (removeOutcome === 'victory' ? 1 : 0) + (incoming.outcome === 'victory' ? 1 : 0)),
      defeats: Math.max(0, merged.defeats - (removeOutcome === 'defeat' ? 1 : 0) + (incoming.outcome === 'defeat' ? 1 : 0)),
      draws: Math.max(0, merged.draws - (removeOutcome === 'draw' ? 1 : 0) + (incoming.outcome === 'draw' ? 1 : 0)),
      ownLosses: Math.max(0, merged.ownLosses - (existing?.ownLosses ?? 0) + incoming.ownLosses),
      enemyLosses: Math.max(0, merged.enemyLosses - (existing?.enemyLosses ?? 0) + incoming.enemyLosses),
      records: { ...(merged.records ?? {}), [incoming.id]: incoming },
    }
  }
  return merged
}

const pendingSyncByUid = new Map<string, Promise<void>>()

export function queueBattleRecord(
  record: BattleRecord,
  ownerUid = auth.currentUser?.uid,
  authoritative = false,
): boolean {
  if (record.mode === 'training') return false
  if (!ownerUid) return false
  const key = pendingRecordsKey(ownerUid)
  const entries = pendingBattleEntries(ownerUid)
  const previous = entries.find(item => item.record.id === record.id)
  const retained = entries.filter(item => item.record.id !== record.id)
  if (previous?.authoritative && !authoritative) {
    retained.push({
      authoritative: true,
      record: {
        ...previous.record,
        replayAvailable: previous.record.replayAvailable || record.replayAvailable,
        replayRevision: Math.max(previous.record.replayRevision ?? 0, record.replayRevision ?? 0) || undefined,
      },
    })
  } else retained.push({ record, authoritative })
  try {
    localStorage.setItem(key, JSON.stringify(retained))
  } catch (error) {
    console.error('[battles] Failed to queue a battle record locally', error)
    return false
  }
  const cached = cachedProfile(ownerUid)
  if (cached) cacheProfile(overlayPendingBattleRecords(cached, ownerUid))
  return true
}

/**
 * Marks every local representation of a completed battle as replay-ready.
 * This is used after a replay queued during an outage reaches Firebase later.
 * Returning the record lets the caller make the same idempotent change in the
 * authoritative profile transaction.
 */
export function markBattleReplayAvailable(uid: string, id: string): BattleRecord | null {
  if (auth.currentUser?.uid !== uid || !id) return null
  let updated: BattleRecord | null = null

  const pending = pendingBattleEntries(uid)
  const pendingUpdated = pending.map(entry => {
    const record = entry.record
    if (record.id !== id) return entry
    updated = {
      ...record,
      replayAvailable: true,
      replayRevision: Math.max(record.replayRevision ?? 0, 2),
    }
    return { ...entry, record: updated }
  })
  if (updated) {
    try {
      localStorage.setItem(pendingRecordsKey(uid), JSON.stringify(pendingUpdated))
    } catch (error) {
      console.error('[battles] Failed to mark queued replay as available', error)
    }
  }

  const profile = cachedProfile(uid)
  const cachedRecord = profile?.records?.[id]
  if (profile && cachedRecord) {
    const cachedUpdated: BattleRecord = {
      ...cachedRecord,
      replayAvailable: true,
      replayRevision: Math.max(cachedRecord.replayRevision ?? 0, 2),
    }
    profile.records = { ...(profile.records ?? {}), [id]: cachedUpdated }
    cacheProfile(profile)
    updated = cachedUpdated
  }
  return updated
}

async function runPendingBattleSync(): Promise<void> {
  const uid = auth.currentUser?.uid
  if (!uid) return
  const key = pendingRecordsKey(uid)
  const pending = pendingBattleEntries(uid)
  if (pending.length === 0) return
  const originalById = new Map(pending.map(entry => [entry.record.id, JSON.stringify(entry)]))
  const remaining: PendingBattleEntry[] = []
  for (const entry of pending) {
    const record = entry.record
    if (auth.currentUser?.uid !== uid) {
      remaining.push(entry)
      continue
    }
    try {
      await recordBattle(record, uid, { authoritative: entry.authoritative })
    } catch {
      remaining.push(entry)
    }
  }
  try {
    const queuedWhileSyncing = pendingBattleEntries(uid).filter(entry => (
      !originalById.has(entry.record.id) || originalById.get(entry.record.id) !== JSON.stringify(entry)
    ))
    const next = new Map(remaining.map(entry => [entry.record.id, entry]))
    for (const entry of queuedWhileSyncing) next.set(entry.record.id, entry)
    if (next.size > 0) localStorage.setItem(key, JSON.stringify([...next.values()]))
    else localStorage.removeItem(key)
  } catch (error) {
    console.error('[battles] Failed to update the local battle queue', error)
  }
}

export function syncPendingBattleRecords(): Promise<void> {
  const uid = auth.currentUser?.uid
  if (!uid) return Promise.resolve()
  const pendingSync = pendingSyncByUid.get(uid)
  if (pendingSync) return pendingSync
  const request = runPendingBattleSync().finally(() => {
    if (pendingSyncByUid.get(uid) === request) pendingSyncByUid.delete(uid)
  })
  pendingSyncByUid.set(uid, request)
  return request
}

export async function getCombatProfile(options:{waitForRemote?:boolean}={}): Promise<CombatProfile> {
  const user = auth.currentUser
  if (!user && isLocalQa()) {
    return {
      uid: 'local-qa', displayName: 'FELDMAN', email: '', photoURL: '',
      createdAt: Date.now(), lastSeenAt: Date.now(), battles: 12, victories: 7,
      defeats: 5, draws: 0, ownLosses: 146, enemyLosses: 231, records: QA_RECORDS,
    }
  }
  if (!user) throw new Error('Необходимо войти в аккаунт')

  void syncPendingBattleRecords().catch(error => {
    console.error('[battles] Deferred battle sync failed', error)
  })

  const request=get(ref(db, `profiles/${user.uid}`))
  const snapshot = options.waitForRemote?await request:await settleWithin(request, 1800, null)
  if (!snapshot) {
    const cached = cachedProfile(user.uid)
    if (cached) return overlayPendingBattleRecords(cached, user.uid)
    const fallback: CombatProfile = {
      uid: user.uid,
      displayName: user.displayName || 'Комбат',
      email: user.email || '',
      photoURL: user.photoURL || '',
      createdAt: Date.now(),
      lastSeenAt: Date.now(),
      battles: 0,
      victories: 0,
      defeats: 0,
      draws: 0,
      ownLosses: 0,
      enemyLosses: 0,
      records: {},
    }
    return overlayPendingBattleRecords(fallback, user.uid)
  }
  if (!snapshot.exists()) {
    const request=ensureCombatProfile(user)
    const profile = options.waitForRemote?await request:await settleWithin(request, 1800, null)
    const normalized = normalizeProfile(profile, user)
    if (normalized) cacheProfile(normalized)
    const fallback = normalized ?? cachedProfile(user.uid) ?? {
      uid: user.uid, displayName: user.displayName || 'Комбат', email: user.email || '',
      photoURL: user.photoURL || '', createdAt: Date.now(), lastSeenAt: Date.now(),
      battles: 0, victories: 0, defeats: 0, draws: 0, ownLosses: 0, enemyLosses: 0, records: {},
    }
    return overlayPendingBattleRecords(fallback, user.uid)
  }
  const profile = normalizeProfile(snapshot.val(), user)
  if (!profile) throw new Error('Профиль имеет неподдерживаемый формат')
  cacheProfile(profile)
  return overlayPendingBattleRecords(profile, user.uid)
}

export async function recordBattle(
  record: BattleRecord,
  expectedUid = auth.currentUser?.uid,
  options: { authoritative?: boolean } = {},
): Promise<CombatProfile> {
  const normalized = normalizeBattleRecord(record)
  if (!normalized || normalized.mode === 'training') {
    throw new Error('Учебная или повреждённая сессия не может изменить боевую статистику')
  }
  const user = auth.currentUser
  if (!user) throw new Error('Необходимо войти в аккаунт')
  if (!expectedUid || user.uid !== expectedUid) {
    throw new Error('Аккаунт изменился до завершения сохранения боя')
  }
  if(isWorkshopRoomCode(normalized.roomCode)){
    const room=await getRoomResult(normalized.roomCode,normalized.mapId)
    if(!room)throw Error('Сервер ещё не подтвердил итог боя.')
    const key='combat:scenario-results:'+user.uid
    const entries=JSON.parse(localStorage.getItem(key)||'[]') as BattleRecord[]
    const previous=entries.find(item=>item.id===normalized.id)
    localStorage.setItem(key,JSON.stringify([...entries.filter(item=>item.id!==normalized.id),{...normalized,replayAvailable:!!(room.summary?.replayAvailable||previous?.replayAvailable)}].slice(-5000)))
    return getCombatProfile()
  }
  const profileRef = ref(db, `profiles/${user.uid}`)
  const schemaReady = await firebaseArtilleryReady()

  const transaction = await runTransaction(profileRef, (current: CombatProfile | null) => artilleryFirebasePayload((() => {
    const base: CombatProfile = normalizeProfile(current, user) ?? {
      uid: user.uid,
      displayName: user.displayName || 'Комбат',
      email: user.email || '',
      photoURL: user.photoURL || '',
      createdAt: Date.now(),
      lastSeenAt: Date.now(),
      battles: 0,
      victories: 0,
      defeats: 0,
      draws: 0,
      ownLosses: 0,
      enemyLosses: 0,
      records: {},
    }
    const records = { ...(base.records ?? {}) }
    if (records[normalized.id]) {
      const existing = records[normalized.id]
      if (options.authoritative) {
        const replayRevision = Math.max(normalized.replayRevision ?? 0, existing.replayRevision ?? 0)
        records[normalized.id] = {
          ...normalized,
          replayAvailable: normalized.replayAvailable || existing.replayAvailable,
          ...(replayRevision > 0 ? { replayRevision } : {}),
        }
        return {
          ...base,
          lastSeenAt: Date.now(),
          victories: Math.max(0, (base.victories || 0) - (existing.outcome === 'victory' ? 1 : 0) + (normalized.outcome === 'victory' ? 1 : 0)),
          defeats: Math.max(0, (base.defeats || 0) - (existing.outcome === 'defeat' ? 1 : 0) + (normalized.outcome === 'defeat' ? 1 : 0)),
          draws: Math.max(0, (base.draws || 0) - (existing.outcome === 'draw' ? 1 : 0) + (normalized.outcome === 'draw' ? 1 : 0)),
          ownLosses: Math.max(0, (base.ownLosses || 0) - existing.ownLosses + normalized.ownLosses),
          enemyLosses: Math.max(0, (base.enemyLosses || 0) - existing.enemyLosses + normalized.enemyLosses),
          records,
        }
      }
      const hasNewerReplay = normalized.replayAvailable && (
        !existing.replayAvailable
        || (normalized.replayRevision ?? 0) > (existing.replayRevision ?? 0)
      )
      if (hasNewerReplay) {
        const replayRevision = Math.max(normalized.replayRevision ?? 0, existing.replayRevision ?? 0)
        records[normalized.id] = {
          ...existing,
          replayAvailable: true,
          ...(replayRevision > 0 ? { replayRevision } : {}),
        }
        return { ...base, records }
      }
      return base
    }

    // Firebase profile records have a closed schema; the rule mode is kept in
    // the room config, the local archive and the D1 report.
    const { fieldRules: _fieldRules, ...profileRecord } = normalized
    records[normalized.id] = profileRecord
    return {
      ...base,
      lastSeenAt: Date.now(),
      battles: (base.battles || 0) + 1,
      victories: (base.victories || 0) + (normalized.outcome === 'victory' ? 1 : 0),
      defeats: (base.defeats || 0) + (normalized.outcome === 'defeat' ? 1 : 0),
      draws: (base.draws || 0) + (normalized.outcome === 'draw' ? 1 : 0),
      ownLosses: (base.ownLosses || 0) + normalized.ownLosses,
      enemyLosses: (base.enemyLosses || 0) + normalized.enemyLosses,
      records,
    }
  })(), schemaReady), { applyLocally: false })

  if (!transaction.committed || !transaction.snapshot.exists()) {
    throw new Error('Не удалось сохранить результат боя')
  }
  const profile = normalizeProfile(transaction.snapshot.val(), user)
  if (!profile) throw new Error('Сервер вернул повреждённый профиль')
  if (normalized.artillery && profile.records?.[normalized.id]) profile.records[normalized.id].artillery = normalized.artillery
  cacheProfile(profile)
  schedulePlayerRegistrySync(user.uid)
  return profile
}

/**
 * Reconciles stale replay flags for the signed-in participant. The room result
 * is shared by both players, while each profile record is private; therefore
 * every client updates only its own copy when it next opens the registry.
 */
export async function reconcileBattleReplayAvailability(
  profile: CombatProfile,
): Promise<CombatProfile> {
  const uid = auth.currentUser?.uid
  if (!uid || profile.uid !== uid) return profile
  const candidates = Object.values(profile.records ?? {})
    .filter(record => record.mode !== 'training')
    .sort((a, b) => b.finishedAt - a.finishedAt)
    .slice(0, 50)
  if (candidates.length === 0) return profile

  const checks = await Promise.allSettled(candidates.map(async record => ({
    record,
    result: await getRoomResult(record.roomCode, record.mapId),
  })))
  let currentProfile = profile
  for (const check of checks) {
    if (auth.currentUser?.uid !== uid) return currentProfile
    if (check.status !== 'fulfilled' || !check.value.result?.summary) continue
    const result = check.value.result
    const summary = result.summary!
    if (!summary.authoritative && !summary.replayAvailable) continue
    const side = check.value.record.side
    const updated: BattleRecord = {
      ...check.value.record,
      opponentName: side === 'blue' ? summary.redNickname : summary.blueNickname,
      mapId: summary.mapId,
      outcome: result.winner === 'draw' ? 'draw' : result.winner === side ? 'victory' : 'defeat',
      reason: result.reason,
      ownLosses: Math.max(0, Math.round(side === 'blue' ? summary.blueLosses : summary.redLosses)),
      enemyLosses: Math.max(0, Math.round(side === 'blue' ? summary.redLosses : summary.blueLosses)),
      durationSeconds: summary.durationSeconds,
      finishedAt: result.finishedAt,
      replayAvailable: check.value.record.replayAvailable || summary.replayAvailable,
      ...((check.value.record.replayAvailable || summary.replayAvailable)
        ? { replayRevision: Math.max(check.value.record.replayRevision ?? 0, 2) }
        : {}),
    }
    queueBattleRecord(updated, uid, summary.authoritative)
    try {
      currentProfile = await recordBattle(updated, uid, { authoritative: summary.authoritative })
    } catch (error) {
      console.error('[battles] Failed to reconcile replay availability', error)
    }
  }
  return currentProfile
}

export function battleRecords(profile: CombatProfile): BattleRecord[] {
  return Object.values(profile.records ?? {})
    .filter(record => record.mode !== 'training')
    .sort((a, b) => b.finishedAt - a.finishedAt)
}
