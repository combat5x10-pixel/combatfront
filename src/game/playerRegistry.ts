import { auth } from '../firebase/config'
import { normalizeBattleRecord } from './runtimeValidation'
import { withRequestDeadline } from './requestDeadline'
import { isLocalQa } from '../ui/localQa'

export type RegistryMode = 'online' | 'training' | 'brigade'
export type RegistrySort = 'battles' | 'victories' | 'defeats' | 'ownLosses' | 'enemyLosses' | 'artilleryEfficiency' | 'artilleryDamagePerShot' | 'artilleryCasualties' | 'enemyGunsNeutralized'
export interface RegistryRow {
  uid: string; displayName: string; battles: number; victories: number; defeats: number; draws: number; abandoned: number
  ownLosses: number | null; enemyLosses: number | null; artilleryMeasuredBattles: number; lossMeasuredBattles: number
  artilleryCasualties: number | null; enemyGunsNeutralized: number | null; artilleryEfficiency: number | null
  artilleryDamagePerShot: number | null; historySynced: number
}
export interface PlayerRegistry {
  scope?:'all'|'verified'
  mode: RegistryMode; sort: RegistrySort; direction: 'asc' | 'desc'; page: number; pageSize: number; total: number
  rows: RegistryRow[]; migrating: boolean; notice: string
}

async function api<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return withRequestDeadline(async deadline => {
    const user = auth.currentUser
    if (!user) throw new Error('Для общего реестра войдите в аккаунт.')
    const token = await user.getIdToken()
    deadline.throwIfAborted()
    if (auth.currentUser?.uid !== user.uid) throw new Error('Аккаунт изменился. Откройте профиль заново.')
    const response = await fetch(path, { method: body === undefined ? 'GET' : 'POST', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: deadline })
    const data = await response.json().catch(() => null)
    if (!response.ok || !data) throw new Error(data?.error || 'Реестр временно недоступен.')
    return data as T
  }, 25000, signal)
}

function localTraining(uid: string): unknown[] {
  const records = new Map<string, unknown>()
  for (const key of [`combat_training_journal:${uid}`, `combat_pending_training_records:${uid}`]) {
    try {
      const data: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      if (!Array.isArray(data)) continue
      for (const value of data) {
        const r = normalizeBattleRecord(value)
        if (r?.mode !== 'training') continue
        records.set(r.id, { id: r.id, mode: 'training', outcome: r.outcome, finishedAt: r.finishedAt,
          ownLosses: r.ownLosses, enemyLosses: r.enemyLosses, ...(r.artillery ? { artillery: r.artillery } : {}) })
      }
    } catch { /* Local storage may be unavailable; cloud history still synchronizes. */ }
  }
  return [...records.values()].slice(-250)
}

function localBattleMetrics(uid: string): unknown[] {
  const records = new Map<string, unknown>()
  try {
    const cached = JSON.parse(localStorage.getItem(`combat_profile_cache:${uid}`) ?? '{}') as { records?: Record<string, unknown> }
    const pending = JSON.parse(localStorage.getItem(`combat_pending_battle_records:${uid}`) ?? '[]') as unknown
    const values = [...Object.values(cached.records ?? {}), ...(Array.isArray(pending) ? pending.map(item => item?.record ?? item) : [])]
    for (const value of values) {
      const r = normalizeBattleRecord(value)
      if (!r || r.mode === 'training' || !r.artillery) continue
      records.set(r.id, { id: r.id, finishedAt: r.finishedAt, artillery: r.artillery })
    }
  } catch { /* Cloud reports can supply measurements independently. */ }
  return [...records.values()].slice(-250)
}

const inFlight = new Map<string, Promise<void>>()
export function syncOwnPlayerRegistry(): Promise<void> {
  const uid = auth.currentUser?.uid
  if (!uid) return Promise.resolve()
  const pending = inFlight.get(uid)
  if (pending) return pending
  const work = api('/api/player-registry/sync', { localTraining: localTraining(uid), localMetrics: localBattleMetrics(uid) }).then(() => {}).finally(() => {
    if (inFlight.get(uid) === work) inFlight.delete(uid)
  })
  inFlight.set(uid, work)
  return work
}

let scheduled: ReturnType<typeof setTimeout> | null = null
/** Saving a battle never waits on the public directory; reopening Profile retries failures. */
export function schedulePlayerRegistrySync(uid = auth.currentUser?.uid): void {
  if (!uid) return
  if (scheduled) clearTimeout(scheduled)
  scheduled = setTimeout(() => {
    scheduled = null
    if (auth.currentUser?.uid !== uid) return
    const previous = inFlight.get(uid)
    // A battle saved while an earlier sync was running needs a fresh read afterwards.
    void (previous ? previous.catch(() => {}).then(() => syncOwnPlayerRegistry()) : syncOwnPlayerRegistry())
      .catch(error => console.warn('[player-registry] Sync deferred until Profile', error))
  }, 750)
}

export async function getPlayerRegistry(query: { mode: RegistryMode; sort: RegistrySort; direction: 'asc' | 'desc'; q: string; page: number;scope?:'all'|'verified' }, signal?: AbortSignal): Promise<PlayerRegistry> {
  if (isLocalQa() && !auth.currentUser) return { ...query, pageSize: 25, total: 0, rows: [], migrating: false,
    notice: 'Локальная проверка интерфейса. Общий реестр доступен после входа в аккаунт.' }
  const params = new URLSearchParams({ ...query, page: String(query.page) })
  return api<PlayerRegistry>(`/api/player-registry?${params}`, undefined, signal)
}
