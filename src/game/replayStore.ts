import type { ReplayEvent, ReplayFrame, ReplayRecording } from '../types'

const DATABASE_NAME = 'combat-recorder'
const REPLAY_STORE = 'training-replays'
const DRAFT_STORE = 'replay-drafts'
const ONLINE_PENDING_STORE = 'online-replays-pending'
const VERSION = 3
const DATABASE_OPEN_TIMEOUT_MS = 5_000
const DATABASE_TRANSACTION_TIMEOUT_MS = 5_000

function pendingFallbackKey(ownerUid: string, id: string): string {
  return `combat_pending_online_replay:${ownerUid}:${id}`
}

function pendingFallbackIndexKey(ownerUid: string): string {
  return `combat_pending_online_replay_ids:${ownerUid}`
}

export interface ReplayDraft {
  revision: 2
  frames: ReplayFrame[]
  events: ReplayEvent[]
  savedAt: number
  snapshot?: unknown
  botCtx?: unknown
}

interface ChunkedReplayDraftManifest {
  format: 'chunked-v1'
  revision: 2
  savedAt: number
  chunkCount: number
  sourceFrameCount: number
  sourceEventCount: number
  snapshot?: unknown
  botCtx?: unknown
}

interface ReplayDraftChunk {
  frames: ReplayFrame[]
  events: ReplayEvent[]
}

function isChunkedDraftManifest(value: unknown): value is ChunkedReplayDraftManifest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const item = value as Partial<ChunkedReplayDraftManifest>
  return item.format === 'chunked-v1'
    && item.revision === 2
    && Number.isSafeInteger(item.chunkCount)
    && (item.chunkCount ?? -1) >= 0
    && (item.chunkCount ?? 0) <= 20_000
    && Number.isSafeInteger(item.sourceFrameCount)
    && Number.isSafeInteger(item.sourceEventCount)
}

function replayDraftChunkKey(key: string, index: number): string {
  return `${key}:chunk:${String(index).padStart(6, '0')}`
}

export interface PendingOnlineReplay {
  ownerUid: string
  id: string
  recording: ReplayRecording
  queuedAt: number
  token?: string
}

function pendingReplayToken(item: PendingOnlineReplay): string {
  return typeof item.token === 'string' && item.token.length > 0
    ? item.token
    : `legacy:${item.queuedAt}`
}

function readPendingFallback(ownerUid: string, id: string): PendingOnlineReplay | null {
  try {
    const value = JSON.parse(localStorage.getItem(pendingFallbackKey(ownerUid, id)) ?? 'null') as PendingOnlineReplay | null
    return value?.ownerUid === ownerUid && value.id === id ? value : null
  } catch {
    return null
  }
}

function writePendingFallback(item: PendingOnlineReplay): void {
  localStorage.setItem(pendingFallbackKey(item.ownerUid, item.id), JSON.stringify(item))
  const indexKey = pendingFallbackIndexKey(item.ownerUid)
  let current: unknown = []
  try {
    current = JSON.parse(localStorage.getItem(indexKey) ?? '[]') as unknown
  } catch {
    // Rebuild the bounded index below; the replay item itself is already safe.
  }
  const ids = Array.isArray(current) ? current.filter(value => typeof value === 'string' && value !== item.id) : []
  ids.push(item.id)
  localStorage.setItem(indexKey, JSON.stringify(ids.slice(-250)))
}

function deletePendingFallback(ownerUid: string, id: string, token?: string, processedQueuedAt?: number): boolean {
  const current = readPendingFallback(ownerUid, id)
  if (
    token
    && (!current || pendingReplayToken(current) !== token)
    && (processedQueuedAt == null || !current || current.queuedAt > processedQueuedAt)
  ) return false
  try {
    localStorage.removeItem(pendingFallbackKey(ownerUid, id))
    const indexKey = pendingFallbackIndexKey(ownerUid)
    const value = JSON.parse(localStorage.getItem(indexKey) ?? '[]') as unknown
    const ids = Array.isArray(value) ? value.filter(candidate => candidate !== id) : []
    if (ids.length > 0) localStorage.setItem(indexKey, JSON.stringify(ids))
    else localStorage.removeItem(indexKey)
  } catch (error) {
    console.warn('[replayStore] Unable to clear replay fallback', error)
  }
  return !!current
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false
    let timeout: ReturnType<typeof globalThis.setTimeout> | null = null

    const fail = (error: unknown): void => {
      if (settled) return
      settled = true
      if (timeout !== null) globalThis.clearTimeout(timeout)
      reject(error instanceof Error ? error : new Error('Не удалось открыть локальный архив'))
    }

    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DATABASE_NAME, VERSION)
    } catch (error) {
      fail(error)
      return
    }

    timeout = globalThis.setTimeout(() => {
      fail(new Error('Локальный архив не ответил вовремя'))
    }, DATABASE_OPEN_TIMEOUT_MS)

    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(REPLAY_STORE)) database.createObjectStore(REPLAY_STORE)
      if (!database.objectStoreNames.contains(DRAFT_STORE)) database.createObjectStore(DRAFT_STORE)
      if (!database.objectStoreNames.contains(ONLINE_PENDING_STORE)) database.createObjectStore(ONLINE_PENDING_STORE)
    }
    request.onblocked = () => fail(new Error('Локальный архив занят другой версией приложения'))
    request.onerror = () => fail(request.error ?? new Error('Не удалось открыть локальный архив'))
    request.onsuccess = () => {
      const database = request.result
      if (settled) {
        database.close()
        return
      }
      settled = true
      if (timeout !== null) globalThis.clearTimeout(timeout)
      database.onversionchange = () => database.close()
      resolve(database)
    }
  })
}

function awaitTransaction<T>(
  transaction: IDBTransaction,
  readResult: () => T,
  setup: (reject: (error: unknown) => void) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (operation: () => void): void => {
      if (settled) return
      settled = true
      globalThis.clearTimeout(timeout)
      operation()
    }
    const fail = (error: unknown): void => finish(() => reject(
      error instanceof Error ? error : new Error('Ошибка транзакции локального архива'),
    ))
    const timeout = globalThis.setTimeout(() => {
      try { transaction.abort() } catch { /* The transaction may have just completed. */ }
      fail(new Error('Локальный архив не завершил операцию вовремя'))
    }, DATABASE_TRANSACTION_TIMEOUT_MS)

    transaction.oncomplete = () => finish(() => resolve(readResult()))
    transaction.onerror = () => fail(transaction.error ?? new Error('Ошибка транзакции локального архива'))
    transaction.onabort = () => fail(transaction.error ?? new Error('Транзакция локального архива отменена'))
    try {
      setup(fail)
    } catch (error) {
      try { transaction.abort() } catch { /* Nothing else to clean up. */ }
      fail(error)
    }
  })
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase()
  try {
    const transaction = database.transaction(storeName, mode)
    let result!: T
    return await awaitTransaction(transaction, () => result, reject => {
      const request = operation(transaction.objectStore(storeName))
      request.onsuccess = () => { result = request.result }
      request.onerror = () => reject(request.error ?? new Error('Ошибка локального архива'))
    })
  } finally {
    database.close()
  }
}

export async function putTrainingReplay(
  uid: string,
  id: string,
  recording: ReplayRecording,
): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return false
  await withStore(REPLAY_STORE, 'readwrite', store => store.put(recording, `${uid}:${id}`))
  return true
}

export async function getTrainingReplay(
  uid: string,
  id: string,
): Promise<ReplayRecording | null> {
  if (typeof indexedDB === 'undefined') return null
  return (await withStore(REPLAY_STORE, 'readonly', store => store.get(`${uid}:${id}`))) ?? null
}

export async function listTrainingReplayIds(
  uid: string,
): Promise<string[]> {
  if (typeof indexedDB === 'undefined') return []
  const prefix = `${uid}:`
  const keys = await withStore<IDBValidKey[]>(REPLAY_STORE, 'readonly', store => store.getAllKeys())
  return keys.filter((key): key is string => typeof key === 'string' && key.startsWith(prefix))
    .map(key => key.slice(prefix.length))
}

export async function putReplayDraft(key: string, draft: ReplayDraft): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  await withStore(DRAFT_STORE, 'readwrite', store => store.put(draft, key))
}

/**
 * Appends only a small replay tail and atomically advances its manifest. This
 * keeps long iPhone sessions O(n) in storage writes instead of cloning and
 * replacing the full battle every few seconds.
 */
export async function appendReplayDraft(
  key: string,
  patch: ReplayDraft,
  sourceFrameCount: number,
  sourceEventCount: number,
): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  const database = await openDatabase()
  try {
    const transaction = database.transaction(DRAFT_STORE, 'readwrite')
    await awaitTransaction(transaction, () => undefined, reject => {
      const store = transaction.objectStore(DRAFT_STORE)
      const request = store.get(key)
      request.onerror = () => reject(request.error ?? new Error('Ошибка локального архива'))
      request.onsuccess = () => {
        const current: unknown = request.result
        let chunkCount = 0
        if (isChunkedDraftManifest(current)) {
          if (
            current.savedAt > patch.savedAt
            || (
              current.savedAt === patch.savedAt
              && (
                current.sourceFrameCount > sourceFrameCount
                || current.sourceEventCount > sourceEventCount
              )
            )
          ) return
          chunkCount = current.chunkCount
        } else if (
          current
          && typeof current === 'object'
          && Array.isArray((current as Partial<ReplayDraft>).frames)
          && Array.isArray((current as Partial<ReplayDraft>).events)
        ) {
          const legacy = current as ReplayDraft
          store.put(
            { frames: legacy.frames, events: legacy.events } satisfies ReplayDraftChunk,
            replayDraftChunkKey(key, chunkCount++),
          )
        }
        store.put(
          { frames: patch.frames, events: patch.events } satisfies ReplayDraftChunk,
          replayDraftChunkKey(key, chunkCount),
        )
        store.put({
          format: 'chunked-v1',
          revision: 2,
          savedAt: patch.savedAt,
          chunkCount: chunkCount + 1,
          sourceFrameCount: Math.max(0, Math.floor(sourceFrameCount)),
          sourceEventCount: Math.max(0, Math.floor(sourceEventCount)),
          snapshot: patch.snapshot,
          botCtx: patch.botCtx,
        } satisfies ChunkedReplayDraftManifest, key)
      }
    })
  } finally {
    database.close()
  }
}

export async function getReplayDraft(key: string): Promise<ReplayDraft | null> {
  if (typeof indexedDB === 'undefined') return null
  const value: unknown = (await withStore(DRAFT_STORE, 'readonly', store => store.get(key))) ?? null
  if (!isChunkedDraftManifest(value)) return value as ReplayDraft | null
  const range = IDBKeyRange.bound(replayDraftChunkKey(key, 0), `${key}:chunk:\uffff`)
  const chunks = (await withStore<ReplayDraftChunk[]>(
    DRAFT_STORE,
    'readonly',
    store => store.getAll(range),
  )).slice(0, value.chunkCount)
  if (chunks.length !== value.chunkCount) return null
  const framesByTick = new Map<number, ReplayFrame>()
  const eventsById = new Map<string, ReplayEvent>()
  for (const chunk of chunks) {
    for (const frame of Array.isArray(chunk?.frames) ? chunk.frames : []) framesByTick.set(frame.tick, frame)
    for (const event of Array.isArray(chunk?.events) ? chunk.events : []) eventsById.set(event.id, event)
  }
  return {
    revision: 2,
    frames: [...framesByTick.values()].sort((left, right) => left.tick - right.tick),
    events: [...eventsById.values()].sort((left, right) => left.tick - right.tick || (left.seq ?? 0) - (right.seq ?? 0)),
    savedAt: value.savedAt,
    snapshot: value.snapshot,
    botCtx: value.botCtx,
  }
}

export async function deleteReplayDraft(key: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  const database = await openDatabase()
  try {
    const transaction = database.transaction(DRAFT_STORE, 'readwrite')
    await awaitTransaction(transaction, () => undefined, reject => {
      const store = transaction.objectStore(DRAFT_STORE)
      store.delete(key)
      const range = IDBKeyRange.bound(replayDraftChunkKey(key, 0), `${key}:chunk:\uffff`)
      const cursor = store.openKeyCursor(range)
      cursor.onsuccess = () => {
        const item = cursor.result
        if (!item) return
        store.delete(item.primaryKey)
        item.continue()
      }
      cursor.onerror = () => reject(cursor.error ?? new Error('Ошибка локального архива'))
    })
  } finally {
    database.close()
  }
}

export async function putPendingOnlineReplay(
  ownerUid: string,
  id: string,
  recording: ReplayRecording,
): Promise<string> {
  const queuedAt = Date.now() + (
    typeof performance !== 'undefined' && Number.isFinite(performance.now())
      ? performance.now() % 1
      : Math.random()
  )
  const token = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${queuedAt}:${Math.random().toString(36).slice(2)}`
  const item: PendingOnlineReplay = { ownerUid, id, recording, queuedAt, token }
  if (typeof indexedDB === 'undefined') writePendingFallback(item)
  else {
    try {
      await withStore(ONLINE_PENDING_STORE, 'readwrite', store => store.put(item, `${ownerUid}:${id}`))
      deletePendingFallback(ownerUid, id)
    } catch (error) {
      console.warn('[replayStore] IndexedDB queue failed; using localStorage fallback', error)
      writePendingFallback(item)
    }
  }
  return token
}

export async function getPendingOnlineReplay(
  ownerUid: string,
  id: string,
): Promise<ReplayRecording | null> {
  let item: PendingOnlineReplay | null = null
  if (typeof indexedDB !== 'undefined') {
    try {
      item = (await withStore<PendingOnlineReplay>(
        ONLINE_PENDING_STORE,
        'readonly',
        store => store.get(`${ownerUid}:${id}`),
      )) ?? null
    } catch (error) {
      console.warn('[replayStore] IndexedDB replay lookup failed', error)
    }
  }
  const fallback = readPendingFallback(ownerUid, id)
  if (fallback && (!item || fallback.queuedAt >= item.queuedAt)) item = fallback
  return item?.ownerUid === ownerUid && item.id === id ? item.recording : null
}

export async function listPendingOnlineReplays(ownerUid: string): Promise<PendingOnlineReplay[]> {
  const prefix = `${ownerUid}:`
  let items: PendingOnlineReplay[] = []
  if (typeof indexedDB !== 'undefined') {
    try {
      const keys = await withStore<IDBValidKey[]>(ONLINE_PENDING_STORE, 'readonly', store => store.getAllKeys())
      const matching = keys.map(String).filter(key => key.startsWith(prefix)).slice(0, 250)
      items = await Promise.all(matching.map(key => withStore<PendingOnlineReplay>(
        ONLINE_PENDING_STORE,
        'readonly',
        store => store.get(key),
      )))
    } catch (error) {
      console.warn('[replayStore] IndexedDB replay listing failed', error)
    }
  }
  try {
    const value = JSON.parse(localStorage.getItem(pendingFallbackIndexKey(ownerUid)) ?? '[]') as unknown
    const ids = Array.isArray(value) ? value.filter(id => typeof id === 'string').slice(-250) as string[] : []
    items.push(...ids.flatMap(id => {
      const item = readPendingFallback(ownerUid, id)
      return item ? [item] : []
    }))
    const itemPrefix = `combat_pending_online_replay:${ownerUid}:`
    for (let index = 0; index < localStorage.length && index < 2_000; index++) {
      const key = localStorage.key(index)
      if (!key?.startsWith(itemPrefix)) continue
      const item = readPendingFallback(ownerUid, key.slice(itemPrefix.length))
      if (item) items.push(item)
    }
  } catch {
    // IndexedDB items, if any, remain usable.
  }
  const byId = new Map<string, PendingOnlineReplay>()
  for (const item of items) {
    if (item?.ownerUid !== ownerUid || !item.id) continue
    const previous = byId.get(item.id)
    if (!previous || item.queuedAt >= previous.queuedAt) byId.set(item.id, item)
  }
  return [...byId.values()]
}

export async function deletePendingOnlineReplay(ownerUid: string, id: string): Promise<void> {
  if (typeof indexedDB !== 'undefined') {
    await withStore(ONLINE_PENDING_STORE, 'readwrite', store => store.delete(`${ownerUid}:${id}`))
  }
  deletePendingFallback(ownerUid, id)
}

export async function deletePendingOnlineReplayIfToken(
  ownerUid: string,
  id: string,
  token: string,
  processedQueuedAt: number,
): Promise<boolean> {
  const fallbackRemoved = deletePendingFallback(ownerUid, id, token, processedQueuedAt)
  if (typeof indexedDB === 'undefined') return fallbackRemoved
  const database = await openDatabase()
  try {
    const transaction = database.transaction(ONLINE_PENDING_STORE, 'readwrite')
    let removed = false
    return await awaitTransaction(transaction, () => removed || fallbackRemoved, reject => {
      const store = transaction.objectStore(ONLINE_PENDING_STORE)
      const request = store.get(`${ownerUid}:${id}`)
      request.onsuccess = () => {
        const item = request.result as PendingOnlineReplay | undefined
        if (
          item?.ownerUid === ownerUid
          && item.id === id
          && (pendingReplayToken(item) === token || item.queuedAt <= processedQueuedAt)
        ) {
          store.delete(`${ownerUid}:${id}`)
          removed = true
        }
      }
      request.onerror = () => reject(request.error ?? new Error('Ошибка локального архива'))
    })
  } finally {
    database.close()
  }
}

export function onlineReplayToken(item: PendingOnlineReplay): string {
  return pendingReplayToken(item)
}

/** Full online archive is retained even after its legacy cloud upload finishes.
 * Keys do not overlap with the training archive enumeration. */
export async function putOnlineReplayArchive(uid: string, id: string, recording: ReplayRecording): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return false
  await withStore(REPLAY_STORE, 'readwrite', store => store.put(recording, `@online:${uid}:${id}`))
  return true
}
export async function getOnlineReplayArchive(uid: string, id: string): Promise<ReplayRecording | null> {
  if (typeof indexedDB === 'undefined') return null
  return (await withStore(REPLAY_STORE, 'readonly', store => store.get(`@online:${uid}:${id}`))) ?? null
}
