import firebasePublic from '../deployment/firebase.public.json' with {type:'json'};
import type {D1Database,Fetcher,StatusError} from './worker-types';
const PROJECT = firebasePublic.projectId;
const API_KEY = firebasePublic.apiKey;
const DATABASE = firebasePublic.databaseURL;
const DAY = 86400000;
const LIMIT = 3;

export interface Player { uid: string; premium: boolean }
interface AccessDependencies { now?: () => number; fetcher?: Fetcher }
interface TokenClaims { sub?: string; aud?: string; iss?: string; exp: number; auth_time?: number }

function response(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}
function fail(status: number, message: string): never { throw Object.assign(new Error(message), { status }); }

export async function verifyPlayer(token: string | undefined, now: number, fetcher: Fetcher = fetch): Promise<Player> {
  if (!token || token.length > 12000) fail(401, 'Войдите в аккаунт, чтобы открыть разбор.');
  const checked = await fetcher(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${API_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken: token }),
    signal: AbortSignal.timeout(10000),
  });
  if (!checked.ok) fail(checked.status >= 500 ? 503 : 401, 'Не удалось проверить аккаунт. Войдите снова.');
  const user = ((await checked.json()) as { users?: Array<{ localId?: string; disabled?: boolean; validSince?: string; customAttributes?: string }> }).users?.[0];
  let claims: TokenClaims;
  try { claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); }
  catch { fail(401, 'Недействительный вход.'); }
  if (!user?.localId || user.disabled || claims.sub !== user.localId || claims.aud !== PROJECT
      || claims.iss !== `https://securetoken.google.com/${PROJECT}` || !(claims.exp * 1000 > now) || (Number(user.validSince) > (claims.auth_time ?? 0))) fail(401, 'Войдите снова.');
  // Use current server-managed custom attributes, not stale entitlement claims
  // from a token issued before an administrator revoked Premium.
  let custom: { premium?: unknown; premiumUntil?: unknown } = {};
  try { custom = JSON.parse(user.customAttributes || '{}'); } catch { /* no entitlement */ }
  if (!custom || typeof custom !== 'object' || Array.isArray(custom)) custom = {};
  const premium = custom.premium === true || (typeof custom.premiumUntil === 'number' && custom.premiumUntil > now);
  return { uid: user.localId, premium };
}

export async function ownedReview(uid: string, token: string, mode: unknown, id: unknown, fetcher: Fetcher = fetch): Promise<string> {
  if (!(['online', 'training'] as unknown[]).includes(mode) || typeof id !== 'string'
      || !(mode === 'online' ? /^[A-HJ-KM-NP-Z2-9]{4}$/ : /^TRAIN-[A-Za-z0-9-]{1,100}$/).test(id)) fail(400, 'Неверный идентификатор боя.');
  const read = async (path: string): Promise<any> => {
    const res = await fetcher(`${DATABASE}/${path}.json?auth=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) fail(res.status === 401 || res.status === 403 ? 403 : 503, 'Не удалось проверить запись боя.');
    return res.json();
  };
  if (mode === 'online') {
    const [players, status] = await Promise.all([read(`rooms/${id}/players`), read(`rooms/${id}/status`)]);
    if (status !== 'finished' || !Object.values((players || {}) as Record<string, { uid?: string } | null>).some(p => p?.uid === uid)) fail(403, 'Разбор доступен участникам завершённого боя.');
  } else {
    const record = await read(`trainingJournal/${encodeURIComponent(uid)}/${id}`);
    if (!record || record.id !== id) fail(404, 'Запись ещё не синхронизирована. Откройте список боёв и повторите попытку.');
  }
  return `${mode}:${id}`;
}

export async function reviewQuota(db: D1Database, uid: string, day: number, key: string | null = null, now = Date.now()) {
  const statements = [];
  if (key !== null) statements.push(db.prepare(`INSERT INTO review_grants (uid, day, record_key, created_at)
    SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM review_grants WHERE uid = ? AND day = ?) < ?
    ON CONFLICT DO NOTHING`).bind(uid, day, key, now, uid, day, LIMIT));
  statements.push(db.prepare('SELECT COUNT(*) AS used FROM review_grants WHERE uid = ? AND day = ?').bind(uid, day));
  if (key !== null) statements.push(db.prepare('SELECT created_at FROM review_grants WHERE uid = ? AND day = ? AND record_key = ?').bind(uid, day, key));
  // D1 batch is transactional; concurrent tabs cannot consume a fourth grant.
  const result = await db.batch(statements);
  const used = Number(result[key === null ? 0 : 1].results[0].used);
  return { remaining: Math.max(0, LIMIT - used), allowed: key === null || result[2].results.length > 0,
    alreadyGranted: key !== null && Number(result[0].meta?.changes || 0) === 0 && result[2].results.length > 0 };
}

export async function handleAccessRequest(request: Request, _env: unknown, dependencies: AccessDependencies = {}): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (!['/api/access', '/api/reviews/access'].includes(path)) return response({ error: 'Не найдено' }, 404);
  if (request.method !== (path === '/api/access' ? 'GET' : 'POST')) return response({ error: 'Метод не поддерживается' }, 405);
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return response({ error: 'Недопустимый источник запроса' }, 403);
  try {
    const now = dependencies.now?.() ?? Date.now(), day = Math.floor(now / DAY);
    const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
    const player = await verifyPlayer(token, now, dependencies.fetcher);
    const base = { premium: player.premium, remaining: -1, unlimitedReviews: true, resetsAt: (day + 1) * DAY };
    if (path === '/api/access') return response(base);
    if (path === '/api/reviews/access') {
      const text = await request.text();
      if (text.length > 512) fail(400, 'Слишком большой запрос.');
      let body: any; try { body = JSON.parse(text); } catch { fail(400, 'Некорректный запрос.'); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Некорректный запрос.');
      // verifyPlayer has already rejected a missing token.
      await ownedReview(player.uid, token!, body.mode, body.id, dependencies.fetcher);
      return response({ ...base, allowed: true, alreadyGranted: false });
    }
  } catch (caught) {
    const error = caught as StatusError;
    return response({ error: error.status ? error.message : 'Проверка доступа временно недоступна. Повторите попытку.' }, error.status || 503);
  }
  return response({ error: 'Не найдено' }, 404);
}
