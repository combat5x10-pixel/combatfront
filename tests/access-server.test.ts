import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'

// Import the production worker module and execute its SQL against real SQLite.
// The adapter reproduces D1's transaction boundary, not the quota algorithm.
const moduleUrl = pathToFileURL(resolve('server/access.mjs')).href
const { verifyPlayer, ownedReview, reviewQuota, handleAccessRequest } = await import(moduleUrl)
const DAY = 86400000, NOW = Date.UTC(2026, 8, 21, 10)
const PROJECT = 'combat-sector-5x10', UID = 'captain-a'

function d1Adapter(sqlite: DatabaseSync) {
  return {
    prepare(sql: string) { return { bind(...values: unknown[]) { return { sql, values } } } },
    async batch(statements: Array<{sql: string; values: unknown[]}>) {
      sqlite.exec('BEGIN IMMEDIATE')
      try {
        const result = statements.map(({sql, values}) => {
          const statement = sqlite.prepare(sql)
          if (/^\s*SELECT/i.test(sql)) return { results: statement.all(...values), meta: { changes: 0 } }
          const execution = statement.run(...values)
          return { results: [], meta: { changes: Number(execution.changes) } }
        })
        sqlite.exec('COMMIT')
        return result
      } catch (error) { sqlite.exec('ROLLBACK'); throw error }
    },
  }
}

function database(path = ':memory:') {
  const sqlite = new DatabaseSync(path)
  sqlite.exec('PRAGMA busy_timeout=10000')
  for (const name of readdirSync(resolve('drizzle')).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(resolve('drizzle', name), 'utf8'))
  }
  return { sqlite, DB: d1Adapter(sqlite) }
}

function token(uid = UID, changes: Record<string, unknown> = {}) {
  const claims = { sub: uid, aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, exp: (NOW + DAY * 3) / 1000, ...changes }
  return `${Buffer.from('{"alg":"RS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.test-signature`
}

// Only the Firebase trust boundary is mocked. Fake tokens are never used to
// exercise live authentication, and the current server attributes are separate.
function firebase(options: { uid?: string; attributes?: unknown; disabled?: boolean; status?: string; participant?: string; training?: unknown; identityStatus?: number } = {}) {
  const uid = options.uid ?? UID
  return async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    if (url.hostname === 'identitytoolkit.googleapis.com') {
      assert.equal(init?.method, 'POST')
      assert.equal(typeof JSON.parse(String(init?.body)).idToken, 'string')
      if (options.identityStatus) return Response.json({ error: 'identity rejected' }, { status: options.identityStatus })
      return Response.json({ users: [{ localId: uid, disabled: options.disabled ?? false,
        customAttributes: typeof options.attributes === 'string' ? options.attributes : JSON.stringify(options.attributes ?? {}) }] })
    }
    assert.equal(url.hostname, 'combat-sector-5x10-default-rtdb.europe-west1.firebasedatabase.app')
    assert.ok(url.searchParams.get('auth'))
    if (url.pathname.endsWith('/players.json')) return Response.json({ blue: { uid: options.participant ?? uid }, red: { uid: 'opponent' } })
    if (url.pathname.endsWith('/status.json')) return Response.json(options.status ?? 'finished')
    if (url.pathname.startsWith('/trainingJournal/')) {
      assert.ok(url.pathname.startsWith(`/trainingJournal/${encodeURIComponent(uid)}/`))
      const id = url.pathname.split('/').at(-1)!.replace(/\.json$/, '')
      return Response.json(Object.hasOwn(options, 'training') ? options.training : { id })
    }
    assert.fail(`Unexpected upstream path: ${url.pathname}`)
  }
}

function request(body?: unknown, authToken = token(), headers: Record<string, string> = {}) {
  return new Request(`https://combat.test${body === undefined ? '/api/access' : '/api/reviews/access'}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${authToken}`, ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

test('test phase allows unlimited training and online reviews without spending grants', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  const deps = { now: () => NOW, fetcher: firebase() }
  for (let i = 0; i < 12; i++) {
    const body = i % 2 ? { mode: 'online', id: 'ABCD' } : { mode: 'training', id: `TRAIN-${i}` }
    const res = await handleAccessRequest(request(body), db, deps)
    assert.equal(res.status, 200)
    const data = await res.json()
    assert.equal(data.allowed, true); assert.equal(data.unlimitedReviews, true); assert.equal(data.premium, false)
  }
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM review_grants').get()!.n, 0)
})

test('previously exhausted quota cannot block a replay or status lookup', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  const day = Math.floor(NOW / DAY)
  for (let i = 0; i < 3; i++) await reviewQuota(db.DB, UID, day, `online:${i}`, NOW)
  const deps = { now: () => NOW, fetcher: firebase() }
  const status = await (await handleAccessRequest(request(), db, deps)).json()
  assert.equal(status.unlimitedReviews, true); assert.equal(status.remaining, -1)
  const replay = await (await handleAccessRequest(request({ mode: 'online', id: 'ABCD' }), db, deps)).json()
  assert.equal(replay.allowed, true)
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM review_grants').get()!.n, 3)
})

test('concurrent requests using separate SQLite connections never grant a fourth distinct review', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'combat-access-'))
  const path = join(folder, 'quota.sqlite'), db = database(path)
  db.sqlite.exec('PRAGMA journal_mode=WAL')
  const script = `const {parentPort,workerData}=require('node:worker_threads');
    const {DatabaseSync}=require('node:sqlite');
    const adapter=${d1Adapter.toString()};
    const sqlite=new DatabaseSync(workerData.path);sqlite.exec('PRAGMA busy_timeout=10000');
    import(workerData.moduleUrl).then(({reviewQuota})=>{
      parentPort.postMessage({ready:true});
      parentPort.once('message',async()=>{try{
        const results=[];for(let i=0;i<6;i++)results.push(await reviewQuota(adapter(sqlite),'concurrent',1,'online:'+workerData.index+'-'+i,123));
        parentPort.postMessage({results});sqlite.close();
      }catch(error){parentPort.postMessage({error:String(error)});sqlite.close();}});
    });`
  const workers = [0, 1, 2].map(index => new Worker(script, { eval: true, workerData: { path, moduleUrl, index } }))
  t.after(async () => { await Promise.all(workers.map(w => w.terminate())); db.sqlite.close(); rmSync(folder, { recursive: true, force: true }) })
  const ready = workers.map(worker => new Promise<void>((resolve, reject) => {
    worker.once('error', reject); worker.once('message', message => { assert.equal(message.ready, true); resolve() })
  }))
  await Promise.all(ready)
  const complete = workers.map(worker => new Promise<any[]>((resolve, reject) => {
    worker.once('error', reject); worker.once('message', message => message.error ? reject(new Error(message.error)) : resolve(message.results))
  }))
  workers.forEach(worker => worker.postMessage('go'))
  const results = (await Promise.all(complete)).flat()
  assert.equal(results.filter(result => result.allowed).length, 3)
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM review_grants').get()!.n, 3)
  const repeat = await reviewQuota(db.DB, 'concurrent', 1, db.sqlite.prepare('SELECT record_key FROM review_grants LIMIT 1').get()!.record_key, 500)
  assert.equal(repeat.allowed, true); assert.equal(repeat.alreadyGranted, true); assert.equal(repeat.remaining, 0)
})

test('Firebase lookup must verify the token, subject, project, expiry and enabled account', async () => {
  for (const [candidate, fetcher] of [
    [undefined, firebase()], ['', firebase()], ['x'.repeat(12001), firebase()],
    ['bad-token', firebase()], ['a.%%%.signature', firebase()],
    [token(UID, { sub: 'someone-else' }), firebase()],
    [token(UID, { aud: 'other-project' }), firebase()],
    [token(UID, { iss: 'https://issuer.invalid' }), firebase()],
    [token(UID, { exp: NOW / 1000 }), firebase()],
    [token(), firebase({ disabled: true })],
    [token(), firebase({ identityStatus: 400 })],
  ]) await assert.rejects(() => verifyPlayer(candidate, NOW, fetcher), (error: any) => error.status === 401)
  await assert.rejects(() => verifyPlayer(token(), NOW, firebase({ identityStatus: 500 })), (error: any) => error.status === 503)
})

test('Premium uses current trusted account attributes, ignoring premium values in a stale ID token', async () => {
  const stalePremium = token(UID, { premium: true, premiumUntil: NOW + DAY })
  assert.deepEqual(await verifyPlayer(stalePremium, NOW, firebase()), { uid: UID, premium: false })
  assert.equal((await verifyPlayer(token(), NOW, firebase({ attributes: { premium: true } }))).premium, true)
  assert.equal((await verifyPlayer(token(), NOW, firebase({ attributes: { premiumUntil: NOW + 1 } }))).premium, true)
  assert.equal((await verifyPlayer(token(), NOW, firebase({ attributes: { premiumUntil: NOW } }))).premium, false)
  assert.equal((await verifyPlayer(token(), NOW, firebase({ attributes: { premium: 'true', premiumUntil: String(NOW + DAY) } }))).premium, false)
  assert.equal((await verifyPlayer(stalePremium, NOW, firebase({ attributes: 'malformed' }))).premium, false)
})

test('ownership rejects another participant, an unfinished online battle, missing training records and invalid IDs', async () => {
  for (const [mode, id, fetcher, status] of [
    ['online', 'ABCD', firebase({ participant: 'another-player' }), 403],
    ['online', 'ABCD', firebase({ status: 'playing' }), 403],
    ['training', 'TRAIN-ONE', firebase({ training: null }), 404],
    ['training', 'TRAIN-ONE', firebase({ training: { id: 'TRAIN-OTHER' } }), 404],
    ['training', '../another-player/record', firebase(), 400],
    ['online', 'AB/C', firebase(), 400],
    ['campaign', '01', firebase(), 400],
  ]) await assert.rejects(() => ownedReview(UID, token(), mode, id, fetcher), (error: any) => error.status === status)
  assert.equal(await ownedReview(UID, token(), 'training', 'TRAIN-ONE', firebase()), 'training:TRAIN-ONE')
})

test('Premium avoids quota consumption but still requires ownership of the finished record', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  const premium = firebase({ attributes: { premium: true } })
  for (let i = 0; i < 5; i++) {
    const res = await handleAccessRequest(request({ mode: 'training', id: `TRAIN-${i}` }), db, { now: () => NOW, fetcher: premium })
    assert.equal(res.status, 200); assert.equal((await res.json()).allowed, true)
  }
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM review_grants').get()!.n, 0)
  const rejected = await handleAccessRequest(request({ mode: 'online', id: 'ABCD' }), db,
    { now: () => NOW, fetcher: firebase({ attributes: { premium: true }, participant: 'other' }) })
  assert.equal(rejected.status, 403)
})

test('bad method, cross-origin requests and malformed JSON never create a grant', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  const deps = { now: () => NOW, fetcher: firebase() }
  assert.equal((await handleAccessRequest(new Request('https://combat.test/api/access', { method: 'POST' }), db, deps)).status, 405)
  assert.equal((await handleAccessRequest(request(undefined, token(), { origin: 'https://attacker.invalid' }), db, deps)).status, 403)
  assert.equal((await handleAccessRequest(new Request('https://combat.test/api/access'), db, deps)).status, 401)
  for (const body of ['{', 'x'.repeat(513), 'null', '[]', '0', '"text"']) {
    assert.equal((await handleAccessRequest(new Request('https://combat.test/api/reviews/access', { method: 'POST', headers: { Authorization: `Bearer ${token()}` }, body }), db, deps)).status, 400)
  }
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM review_grants').get()!.n, 0)
})

test('quota database outage does not block access to an owned replay', async () => {
  const res = await handleAccessRequest(request({ mode: 'training', id: 'TRAIN-ONE' }), {}, { now: () => NOW, fetcher: firebase() })
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  const body = await res.json()
  assert.equal(body.allowed, true); assert.equal(body.unlimitedReviews, true)
})

test('replay and result screens contain no network quota gate or Premium prompt', () => {
  for (const file of ['ReplayScene.ts','EndScene.ts','BattleRegistryScene.ts']) {
    const source=readFileSync(resolve('src/scenes',file),'utf8')
    assert.doesNotMatch(source,/requestReviewAccess|getAccessStatus|renderAccessGate|showPremium/)
  }
})
