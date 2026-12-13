const LEGACY_NICKNAME_KEY = 'bc_nickname'
const NICKNAME_KEY_PREFIX = 'bc_nickname'

function nicknameKey(uid: string): string {
  return `${NICKNAME_KEY_PREFIX}:${uid}`
}

function normalizeNickname(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 20) : ''
}

export function readStoredNickname(uid?: string): string {
  if (!uid) return ''
  try {
    const scoped = normalizeNickname(localStorage.getItem(nicknameKey(uid)))
    if (scoped) return scoped
    const legacy = normalizeNickname(localStorage.getItem(LEGACY_NICKNAME_KEY))
    if (!legacy) return ''
    localStorage.setItem(nicknameKey(uid), legacy)
    localStorage.removeItem(LEGACY_NICKNAME_KEY)
    return legacy
  } catch (error) {
    console.error('[nickname] Failed to read device callsign', error)
    return ''
  }
}

export function writeStoredNickname(uid: string | undefined, nickname: string): void {
  if (!uid) return
  const normalized = normalizeNickname(nickname)
  if (!normalized) return
  try {
    localStorage.setItem(nicknameKey(uid), normalized)
  } catch (error) {
    console.error('[nickname] Failed to store device callsign', error)
  }
}
