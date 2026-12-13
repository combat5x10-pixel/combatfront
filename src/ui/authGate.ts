import type { User } from 'firebase/auth'
import {
  ensureCombatProfile,
  prepareAuth,
  signInWithGoogle,
  waitForAuthState,
  watchSignedInUser,
} from '../firebase/auth'
import { readStoredNickname, writeStoredNickname } from './nickname'

function errorMessage(error: unknown): string {
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : ''
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Вход отменён. Нажмите кнопку, когда будете готовы.'
  }
  if (code === 'auth/network-request-failed') return 'Нет связи с сервером. Проверьте интернет.'
  if (code === 'auth/unauthorized-domain') return 'Этот адрес ещё не разрешён для входа.'
  if (code === 'auth/web-storage-unsupported') return 'Браузер блокирует вход. Откройте эту ссылку непосредственно в Safari.'
  if (code === 'auth/internal-error') return 'Google не завершил вход. Откройте ссылку в Safari и повторите.'
  if (code === 'auth/timeout') return 'Google не ответил. Закройте пустое окно входа и попробуйте ещё раз.'
  return 'Не удалось выполнить вход. Попробуйте ещё раз.'
}

function setState(state: 'ready' | 'busy' | 'error', message = ''): void {
  const button = document.getElementById('auth-google-btn') as HTMLButtonElement
  const status = document.getElementById('auth-status')!
  button.disabled = state === 'busy'
  button.textContent = state === 'busy' ? 'ПОДКЛЮЧЕНИЕ…' : 'ВОЙТИ ЧЕРЕЗ GOOGLE'
  status.textContent = message
  status.dataset.state = state
}

function signInWithin(milliseconds = 90_000): Promise<User> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      const error = new Error('Google sign-in timed out') as Error & { code?: string }
      error.code = 'auth/timeout'
      reject(error)
    }, milliseconds)
    signInWithGoogle().then(
      user => { window.clearTimeout(timer); resolve(user) },
      error => { window.clearTimeout(timer); reject(error) },
    )
  })
}

function cacheNickname(user: User, displayName = user.displayName): string | null {
  if (readStoredNickname(user.uid)) return null
  const nickname = (displayName?.trim() || 'Комбат').slice(0, 20)
  writeStoredNickname(user.uid, nickname)
  return nickname
}

function finishSignIn(user: User): User {
  const provisionalNickname = cacheNickname(user)
  setState('busy', 'Вход выполнен. Открываем лобби…')

  // Auth persistence is local, while the profile transaction requires RTDB.
  // Do not hold an already authenticated user at the gate when offline; the
  // transaction and pending record queues will retry in the background.
  void ensureCombatProfile(user).then(profile => {
    if (provisionalNickname === null) return
    if (readStoredNickname(user.uid) === provisionalNickname) {
      writeStoredNickname(user.uid, profile.displayName.slice(0, 20))
    }
  }).catch(error => {
    console.error('[auth] Deferred profile sync failed', error)
  })
  return user
}

export async function requireSignedInUser(): Promise<User> {
  const gate = document.getElementById('auth-gate')!
  gate.style.display = 'flex'
  setState('busy', 'Проверяем доступ…')

  try {
    const redirectUser = await prepareAuth()
    const existing = redirectUser ?? await waitForAuthState()
    if (existing) return finishSignIn(existing)
  } catch (error) {
    console.error('Auth initialization failed', error)
  }

  setState('ready')
  return new Promise<User>(resolve => {
    const button = document.getElementById('auth-google-btn') as HTMLButtonElement
    let finished = false
    let unsubscribe = () => {}
    const complete = (user: User) => {
      if (finished) return
      finished = true
      unsubscribe()
      button.removeEventListener('click', onClick)
      resolve(finishSignIn(user))
    }
    const onClick = async () => {
      setState('busy', 'Открываем защищённый вход Google…')
      try {
        complete(await signInWithin())
      } catch (error) {
        if (finished) return
        console.error('Google sign-in failed', error)
        setState('error', errorMessage(error))
      }
    }
    // Mobile browsers can deliver the persisted user before the popup promise
    // settles. Accept that verified Firebase state, including a late result.
    button.addEventListener('click', onClick)
    unsubscribe = watchSignedInUser(complete)
    if (finished) unsubscribe()
  })
}
