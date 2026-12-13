import {
  GoogleAuthProvider,
  browserLocalPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth'
import { ref, runTransaction } from 'firebase/database'
import { auth, db } from './config'
import type { BattleRecord } from '../types'
import { schedulePlayerRegistrySync } from '../game/playerRegistry'

const provider = new GoogleAuthProvider()
provider.setCustomParameters({ prompt: 'select_account' })
const persistenceReady = setPersistence(auth, browserLocalPersistence)

export interface CombatProfile {
  uid: string
  displayName: string
  email: string
  photoURL: string
  createdAt: number
  lastSeenAt: number
  battles: number
  victories: number
  defeats: number
  draws: number
  ownLosses: number
  enemyLosses: number
  records?: Record<string, BattleRecord>
}

export async function prepareAuth(): Promise<User | null> {
  await persistenceReady
  return auth.currentUser
}

export function waitForAuthState(): Promise<User | null> {
  return new Promise(resolve => {
    let unsubscribe = () => {}
    const timeout = window.setTimeout(() => {
      unsubscribe()
      resolve(auth.currentUser)
    }, 8000)
    unsubscribe = onAuthStateChanged(auth, user => {
      window.clearTimeout(timeout)
      unsubscribe()
      resolve(user)
    })
  })
}

export function signInWithGoogle(): Promise<User> {
  // Keep the popup call synchronous with the tap. Safari otherwise drops the
  // user-activation permission while waiting for persistence setup.
  return signInWithPopup(auth, provider).then(result => result.user)
}

export function watchSignedInUser(callback: (user: User) => void): () => void {
  return onAuthStateChanged(auth, user => { if (user) callback(user) })
}

export async function ensureCombatProfile(user: User): Promise<CombatProfile> {
  const profileRef = ref(db, `profiles/${user.uid}`)
  const now = Date.now()
  const transaction = await runTransaction(profileRef, (current: Partial<CombatProfile> | null) => {
    const previous = current ?? {}
    return {
      ...previous,
      uid: user.uid,
      displayName: user.displayName?.trim() || previous.displayName || 'Комбат',
      email: user.email || previous.email || '',
      photoURL: user.photoURL || previous.photoURL || '',
      createdAt: previous.createdAt || now,
      lastSeenAt: now,
      battles: previous.battles || 0,
      victories: previous.victories || 0,
      defeats: previous.defeats || 0,
      draws: previous.draws || 0,
      ownLosses: previous.ownLosses || 0,
      enemyLosses: previous.enemyLosses || 0,
      records: previous.records ?? {},
    } satisfies CombatProfile
  }, { applyLocally: false })
  if (!transaction.committed || !transaction.snapshot.exists()) {
    throw new Error('Не удалось подготовить профиль')
  }
  schedulePlayerRegistrySync(user.uid)
  return transaction.snapshot.val() as CombatProfile
}

export function currentUserId(): string {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Для онлайн-боя необходимо войти в акаунт')
  return uid
}

export async function signOut(): Promise<void> {
  await firebaseSignOut(auth)
}
