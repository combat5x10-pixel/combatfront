/** Maps are device-local, scoped to a player, and independent of the game profile. */
export interface EditorMapInfo {
  id: string
  name: string
  revision: number
  updatedAt: number
  /** Optional small index payload; never includes image Blobs. */
  summary?: unknown
}

export interface EditorMapRecord<M> extends EditorMapInfo {
  map: M
}

export interface EditorDraft<M> {
  id?: string
  name?: string
  revision?: number
  map: M
  updatedAt: number
}

export interface SaveEditorMap<M> {
  id?: string
  name: string
  map: M
  expectedRevision?: number
  requestId?: string
  summary?: unknown
}

let connection: Promise<IDBDatabase> | undefined

function openDatabase(): Promise<IDBDatabase> {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('Этот браузер не предоставляет локальное хранилище карт.'))
        return
      }

      let expired = false
      const request = indexedDB.open('combat-map-editor', 1)
      const fail = (error: Error) => {
        clearTimeout(timeout)
        expired = true
        reject(error)
      }
      const timeout = setTimeout(() => fail(new Error('Хранилище карт не отвечает. Повторите попытку.')), 8000)
      request.onblocked = () => fail(new Error('Закройте другие вкладки игры и повторите попытку.'))
      request.onerror = () => fail(request.error ?? new Error('Не удалось открыть хранилище карт.'))
      request.onupgradeneeded = () => {
        const db = request.result
        const catalog = db.createObjectStore('catalog', { keyPath: ['owner', 'id'] })
        catalog.createIndex('owner', 'owner')
        const revisions = db.createObjectStore('revisions', { keyPath: ['owner', 'id', 'revision'] })
        revisions.createIndex('request', ['owner', 'requestId'], { unique: true })
        db.createObjectStore('drafts')
      }
      request.onsuccess = () => {
        clearTimeout(timeout)
        const db = request.result
        if (expired) { db.close(); return }
        db.onversionchange = () => { db.close(); connection = undefined }
        db.onclose = () => { connection = undefined }
        resolve(db)
      }
    }).catch(error => { connection = undefined; throw error })
  }
  return connection
}

function storageError(error: unknown): Error {
  if (error instanceof DOMException) {
    if (error.name === 'QuotaExceededError') return new Error('На устройстве недостаточно места для карты. Освободите место и повторите сохранение.')
    return new Error('Операция с хранилищем карт не удалась. Проверьте настройки браузера и повторите попытку.')
  }
  return error instanceof Error ? error : new Error('Не удалось завершить операцию с картой.')
}

type RequestReader = <V>(request: IDBRequest<V>, receive: (value: V) => void) => void

async function transact<T>(
  stores: string[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction, read: RequestReader, result: (value: T) => void) => void,
): Promise<T> {
  try {
    const db = await openDatabase()
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode)
      let value: T
      let cause: unknown
      const abort = (error: unknown) => {
        cause = error
        try { tx.abort() } catch { /* Transaction already finished. */ }
        reject(error)
      }
      tx.onabort = () => reject(cause ?? tx.error ?? new Error('Операция прервана. Повторите попытку.'))
      tx.onerror = event => { cause ??= (event.target as IDBRequest).error ?? tx.error }
      tx.oncomplete = () => resolve(value)
      const read: RequestReader = (request, receive) => {
        request.onsuccess = () => {
          try { receive(request.result) } catch (error) { abort(error) }
        }
      }
      try { run(tx, read, next => { value = next }) } catch (error) { abort(error) }
    })
  } catch (error) { throw storageError(error) }
}

function mapInfo(record: EditorMapInfo): EditorMapInfo {
  return { id: record.id, name: record.name, revision: record.revision, updatedAt: record.updatedAt,
    ...(record.summary===undefined?{}:{summary:record.summary}) }
}

function mapRecord<M>(record: EditorMapRecord<M>): EditorMapRecord<M> {
  return { ...mapInfo(record), map: record.map }
}

export function createMapStorage<M>(ownerId: string) {
  if (!ownerId.trim()) throw new Error('Для хранилища карт нужен профиль игрока.')
  const owner = ownerId
  let knownDraftToken: string | undefined
  return {
    list(): Promise<EditorMapInfo[]> {
      return transact(['catalog'], 'readonly', (tx, read, result) => {
        read(tx.objectStore('catalog').index('owner').getAll(owner), (rows: EditorMapInfo[]) => {
          result(rows.map(mapInfo).sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name)))
        })
      })
    },

    load(id: string, revision?: number): Promise<EditorMapRecord<M>> {
      return transact(['catalog', 'revisions'], 'readonly', (tx, read, result) => {
        const loadRevision = (number: number) => {
          read(tx.objectStore('revisions').get([owner, id, number]), (row: EditorMapRecord<M> | undefined) => {
            if (!row) throw new Error('Эта версия карты недоступна на устройстве.')
            result(mapRecord(row))
          })
        }
        if (revision !== undefined) { loadRevision(revision); return }
        read(tx.objectStore('catalog').get([owner, id]), (row: EditorMapInfo | undefined) => {
          if (!row) throw new Error('Карта не найдена в этом профиле на устройстве.')
          loadRevision(row.revision)
        })
      })
    },

    async save(input: SaveEditorMap<M>): Promise<EditorMapRecord<M>> {
      const name = input.name.trim()
      if (!name) throw new Error('Введите название карты.')
      const id = input.id ?? crypto.randomUUID()
      return transact(['catalog', 'revisions'], 'readwrite', (tx, read, result) => {
        const catalog = tx.objectStore('catalog')
        const revisions = tx.objectStore('revisions')
        const commit = () => {
          read(catalog.get([owner, id]), (previous: EditorMapInfo | undefined) => {
            if (input.id && !previous) throw new Error('Карта не найдена. Сохраните её как новую.')
            if (previous && previous.revision !== input.expectedRevision) {
              throw new Error('Карта изменилась в другой вкладке. Загрузите последнюю версию или сохраните свою как новую.')
            }
            const info = { owner, id, name, revision: (previous?.revision ?? 0) + 1, updatedAt: Date.now(),
              ...(input.summary===undefined?{}:{summary:input.summary}) }
            const row = { ...info, map: input.map, requestId: input.requestId }
            revisions.add(row)
            catalog.put(info)
            result(mapRecord(row))
          })
        }
        if (!input.requestId) { commit(); return }
        read(revisions.index('request').get([owner, input.requestId]), (previous: EditorMapRecord<M> | undefined) => {
          if (previous) result(mapRecord(previous))
          else commit()
        })
      })
    },

    async readDraft(): Promise<EditorDraft<M> | null> {
      const entry = await transact<{ token: string; draft: EditorDraft<M> } | null>(['drafts'], 'readonly', (tx, read, result) => {
        read(tx.objectStore('drafts').get(owner), row => result(row ?? null))
      })
      knownDraftToken = entry?.token
      return entry?.draft ?? null
    },

    async writeDraft(draft: Omit<EditorDraft<M>, 'updatedAt'>): Promise<void> {
      const token = crypto.randomUUID()
      await transact(['drafts'], 'readwrite', (tx, read) => {
        const drafts = tx.objectStore('drafts')
        read(drafts.get(owner), row => {
          if (row?.token !== knownDraftToken) {
            throw new Error('Черновик изменился в другой вкладке. Сохраните свою карту через «Сохранить как».')
          }
          drafts.put({ token, draft: { ...draft, updatedAt: Date.now() } }, owner)
        })
      })
      knownDraftToken = token
    },

    async clearDraft(): Promise<void> {
      await transact(['drafts'], 'readwrite', (tx, read) => {
        const drafts = tx.objectStore('drafts')
        read(drafts.get(owner), row => {
          // A save in an older tab must not erase the latest draft from another tab.
          if (row && row.token === knownDraftToken) drafts.delete(owner)
        })
      })
      knownDraftToken = undefined
    },
  }
}
