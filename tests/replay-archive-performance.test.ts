import assert from 'node:assert/strict'
import { test } from 'node:test'
import { syncReplayArchive } from '../src/game/syncReplayArchive'
import { canRunBackgroundWork, setBattleActive } from '../src/game/backgroundWork'
import { listTrainingReplayIds } from '../src/game/replayStore'

test('archive enumeration reads scoped keys without fetching any recording payloads', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'indexedDB', original)
    else Reflect.deleteProperty(globalThis, 'indexedDB')
  })
  let payloadReads = 0
  const database = {
    close() {},
    transaction() {
      const transaction = {
        oncomplete: null as (() => void) | null,
        objectStore: () => ({
          get() { payloadReads++; throw new Error('Enumeration must not load a replay') },
          getAllKeys() {
            const request = { result: ['owner:first', 'other:private', 'owner:second'], onsuccess: null as (() => void) | null }
            queueMicrotask(() => { request.onsuccess?.(); transaction.oncomplete?.() })
            return request
          },
        }),
      }
      return transaction
    },
  }
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: {
    open() {
      const request = { result: database, onsuccess: null as (() => void) | null }
      queueMicrotask(() => request.onsuccess?.())
      return request
    },
  } })
  assert.deepEqual(await listTrainingReplayIds('owner'), ['first', 'second'])
  assert.equal(payloadReads, 0)
})

function archiveFixture() {
  const synced = new Set<string>()
  const loaded: string[] = [], saved: string[] = [], errors: unknown[] = []
  let uid = 'owner', allowed = true
  const options = {
    uid: 'owner', currentUid: () => uid, canRun: () => allowed,
    listIds: async (_uid: string) => ['first', 'second'],
    isSynced: (_uid: string, id: string) => synced.has(id),
    load: async (_uid: string, id: string) => { loaded.push(id); return { id } },
    eligible: (_recording: { id: string }) => true,
    save: async (id: string, _recording: { id: string }) => { saved.push(id); synced.add(id) },
    onError: (error: unknown) => { errors.push(error) },
  }
  return { options, synced, loaded, saved, errors, account: (value: string) => { uid = value }, allow: (value: boolean) => { allowed = value } }
}

test('a large synced archive causes zero recording reads on repeated queue passes', async () => {
  const f = archiveFixture()
  const ids = Array.from({ length: 1000 }, (_, i) => `record-${i}`)
  ids.forEach(id => f.synced.add(id))
  f.options.listIds = async () => ids
  await syncReplayArchive(f.options)
  await syncReplayArchive(f.options)
  assert.deepEqual(f.loaded, [])
  assert.deepEqual(f.saved, [])
})

test('only pending records are loaded and each upload finishes before the next load', async () => {
  const f = archiveFixture()
  f.options.listIds = async () => ['synced', 'first', 'second']
  f.synced.add('synced')
  const order: string[] = []
  f.options.load = async (_uid, id) => { order.push(`load:${id}`); return { id } }
  f.options.save = async id => {
    order.push(`start:${id}`)
    await new Promise(resolve => setTimeout(resolve, 1))
    order.push(`finish:${id}`)
  }
  await syncReplayArchive(f.options)
  assert.deepEqual(order, ['load:first', 'start:first', 'finish:first', 'load:second', 'start:second', 'finish:second'])
})

test('starting a battle suppresses archive enumeration and resumes it afterwards', async t => {
  t.after(() => setBattleActive(false))
  const f = archiveFixture()
  let lists = 0
  f.options.canRun = canRunBackgroundWork
  f.options.listIds = async () => { lists++; return ['first'] }
  setBattleActive(true)
  await syncReplayArchive(f.options)
  assert.equal(lists, 0)
  setBattleActive(false)
  await syncReplayArchive(f.options)
  assert.equal(lists, 1)
  assert.deepEqual(f.saved, ['first'])
})

test('a battle starting during disk I/O defers upload without losing pending work', async () => {
  const f = archiveFixture()
  f.options.load = async (_uid, id) => { f.allow(false); return { id } }
  await syncReplayArchive(f.options)
  assert.deepEqual(f.saved, [])
  f.allow(true)
  f.options.load = async (_uid, id) => ({ id })
  await syncReplayArchive(f.options)
  assert.deepEqual(f.saved, ['first', 'second'])
})

test('an account change during disk I/O never uploads the old account archive', async () => {
  const f = archiveFixture()
  f.options.load = async (_uid, id) => { f.account('different-owner'); return { id } }
  await syncReplayArchive(f.options)
  assert.deepEqual(f.saved, [])
})

test('a record synced during disk I/O is not sent twice', async () => {
  const f = archiveFixture()
  f.options.load = async (_uid, id) => { f.synced.add(id); return { id } }
  await syncReplayArchive(f.options)
  assert.deepEqual(f.saved, [])
})

test('failed uploads stay pending while other recordings continue and retry later', async () => {
  const f = archiveFixture()
  const save = f.options.save
  f.options.save = async (id, recording) => {
    if (id === 'first') throw new Error('offline')
    await save(id, recording)
  }
  await syncReplayArchive(f.options)
  assert.equal(f.errors.length, 1)
  assert.deepEqual(f.saved, ['second'])
  f.options.save = save
  await syncReplayArchive(f.options)
  assert.deepEqual(f.saved, ['second', 'first'])
})
