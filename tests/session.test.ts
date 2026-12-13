import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import {
  clearLegacySessionIfRoom,
  clearSessionIfRoom,
  confirmSessionOwnership,
  getSession,
  saveSession,
} from '../src/game/session'
import { readStoredNickname, writeStoredNickname } from '../src/ui/nickname'

class MemoryStorage implements Storage {
  private values = new Map<string, string>()
  get length(): number { return this.values.size }
  clear(): void { this.values.clear() }
  getItem(key: string): string | null { return this.values.get(key) ?? null }
  key(index: number): string | null { return [...this.values.keys()][index] ?? null }
  removeItem(key: string): void { this.values.delete(key) }
  setItem(key: string, value: string): void { this.values.set(key, String(value)) }
}

function installStorage(storage: Storage): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  return () => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
}

function session(ownerUid: string, roomCode: string) {
  return {
    ownerUid,
    roomCode,
    side: 'blue' as const,
    mechanic: 'mechanic1' as const,
    config: createMatchConfig('flat-v1', 'blue', 42),
    isHost: true,
  }
}

test('online continuations remain isolated per signed-in account', () => {
  const restore = installStorage(new MemoryStorage())
  try {
    saveSession(session('uid-a', 'ABCD'))
    saveSession(session('uid-b', 'EFGH'))
    assert.equal(getSession('uid-a')?.roomCode, 'ABCD')
    assert.equal(getSession('uid-b')?.roomCode, 'EFGH')
  } finally { restore() }
})

test('a matching legacy continuation migrates into the account scope', () => {
  const storage = new MemoryStorage()
  const restore = installStorage(storage)
  try {
    const legacy = session('uid-a', 'ABCD') as Partial<ReturnType<typeof session>>
    delete legacy.ownerUid
    storage.setItem('bc_session', JSON.stringify(legacy))
    const adopted = getSession('uid-a')
    assert.equal(adopted?.roomCode, 'ABCD')
    assert.ok(storage.getItem('bc_session'))
    assert.equal(storage.getItem('bc_session:uid-a'), null)
    confirmSessionOwnership(adopted!)
    assert.equal(storage.getItem('bc_session'), null)
    assert.ok(storage.getItem('bc_session:uid-a'))
  } finally { restore() }
})

test('invalid room codes and inconsistent host identity are discarded', () => {
  const storage = new MemoryStorage()
  const restore = installStorage(storage)
  try {
    storage.setItem('bc_session:uid-a', JSON.stringify(session('uid-a', '../x')))
    assert.equal(getSession('uid-a'), null)
    const inconsistent = { ...session('uid-a', 'ABCD'), isHost: false }
    storage.setItem('bc_session:uid-a', JSON.stringify(inconsistent))
    assert.equal(getSession('uid-a'), null)
  } finally { restore() }
})

test('conditional clear never removes another account or another room', () => {
  const restore = installStorage(new MemoryStorage())
  try {
    saveSession(session('uid-a', 'ABCD'))
    saveSession(session('uid-b', 'EFGH'))
    clearSessionIfRoom('WXYZ', 'uid-a')
    clearSessionIfRoom('ABCD', 'uid-b')
    assert.equal(getSession('uid-a')?.roomCode, 'ABCD')
    assert.equal(getSession('uid-b')?.roomCode, 'EFGH')
    clearSessionIfRoom('ABCD', 'uid-a')
    assert.equal(getSession('uid-a'), null)
    assert.equal(getSession('uid-b')?.roomCode, 'EFGH')
  } finally { restore() }
})

test('a legacy continuation belonging to another account is preserved', () => {
  const storage = new MemoryStorage()
  const restore = installStorage(storage)
  try {
    storage.setItem('bc_session', JSON.stringify(session('uid-a', 'ABCD')))
    assert.equal(getSession('uid-b'), null)
    assert.ok(storage.getItem('bc_session'))
  } finally { restore() }
})

test('a rejected ownerless legacy continuation can be removed after room verification', () => {
  const storage = new MemoryStorage()
  const restore = installStorage(storage)
  try {
    const legacy = session('uid-a', 'ABCD') as Partial<ReturnType<typeof session>>
    delete legacy.ownerUid
    storage.setItem('bc_session', JSON.stringify(legacy))
    const adopted = getSession('uid-b')
    assert.equal(adopted?.roomCode, 'ABCD')
    clearLegacySessionIfRoom(adopted!.roomCode)
    assert.equal(getSession('uid-b'), null)
  } finally { restore() }
})

test('callsigns are account-scoped and normalized', () => {
  const restore = installStorage(new MemoryStorage())
  try {
    writeStoredNickname('uid-a', '  Альфа  ')
    writeStoredNickname('uid-b', 'Браво')
    assert.equal(readStoredNickname('uid-a'), 'Альфа')
    assert.equal(readStoredNickname('uid-b'), 'Браво')
  } finally { restore() }
})

test('blocked browser storage never prevents entering the application', () => {
  const blocked: Storage = {
    get length() { throw new Error('blocked') },
    clear() { throw new Error('blocked') },
    getItem() { throw new Error('blocked') },
    key() { throw new Error('blocked') },
    removeItem() { throw new Error('blocked') },
    setItem() { throw new Error('blocked') },
  }
  const restore = installStorage(blocked)
  const originalError = console.error
  console.error = () => undefined
  try {
    assert.doesNotThrow(() => saveSession(session('uid-a', 'ABCD')))
    assert.equal(getSession('uid-a'), null)
    assert.doesNotThrow(() => writeStoredNickname('uid-a', 'Альфа'))
    assert.equal(readStoredNickname('uid-a'), '')
  } finally {
    console.error = originalError
    restore()
  }
})
