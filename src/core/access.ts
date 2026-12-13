import { auth } from '../firebase/config'
import { isLocalQa } from '../ui/localQa'
import { freeMap, freeMission } from './accessPolicy'

export interface AccessStatus { premium: boolean; remaining: number; resetsAt: number }
let cached: { uid: string; expires: number; status: AccessStatus } | null = null

async function api<T>(path: string, body?: unknown, force = false): Promise<T> {
  const user = auth.currentUser
  if (!user) throw new Error('Войдите в аккаунт, чтобы проверить доступ.')
  const token = await user.getIdToken(force)
  const res = await fetch(path, { method: body ? 'POST' : 'GET', cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data || typeof data.premium !== 'boolean' || !Number.isFinite(data.remaining) || !Number.isFinite(data.resetsAt)) {
    throw new Error(data?.error || 'Не удалось проверить доступ. Повторите попытку при подключении к сети.')
  }
  return data as T
}

function remember(status: AccessStatus): void {
  cached = { uid: auth.currentUser?.uid ?? '', expires: Math.min(Date.now() + 30000, status.resetsAt), status }
}

export async function getAccessStatus(force = false): Promise<AccessStatus> {
  // Preview-only fixture: the production host always uses verified server data.
  if (isLocalQa()) return { premium: false, remaining: 3, resetsAt: (Math.floor(Date.now()/86400000)+1)*86400000 }
  if (!force && cached?.uid === auth.currentUser?.uid && cached && cached.expires > Date.now()) return cached.status
  const status = await api<AccessStatus>('/api/access', undefined, force)
  remember(status)
  return status
}

export async function assertMapAccess(id: string): Promise<void> {
  if (freeMap(id)) return
  if (!(await getAccessStatus(true)).premium) throw new Error('Эта карта доступна в Premium. Первые пять карт остаются бесплатными.')
}
export async function hasMissionAccess(id: string): Promise<boolean> {
  return freeMission(id) || (await getAccessStatus(true)).premium
}
