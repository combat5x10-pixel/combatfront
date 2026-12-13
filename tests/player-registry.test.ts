import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { registryRecord, registryReport, syncPlayerRegistry, syncRegistryReport, backfillRegistry, listPlayerRegistry: listConfirmedOrAll, handlePlayerRegistryRequest } = await import(pathToFileURL(resolve('server/player-registry.mjs')).href)
// These suites cover the personal (host-claim and imported) aggregation; the stage-3
// switch that limits online standings to server verdicts is tested in battle-verdicts-server.
const listPlayerRegistry = (db: any, params: URLSearchParams) => listConfirmedOrAll(db, params, false, false)
const NOW = Date.UTC(2026, 9, 15), UID = 'captain-a'

function database() {
  const sqlite = new DatabaseSync(':memory:')
  for (const name of readdirSync('drizzle').filter(name => name.endsWith('.sql')).sort()) sqlite.exec(readFileSync(resolve('drizzle', name), 'utf8'))
  const statement = (sql: string, values: unknown[] = []) => ({
    bind(...values: unknown[]) { return statement(sql, values) },
    async first() { return sqlite.prepare(sql).get(...values) ?? null },
    async all() { return { results: sqlite.prepare(sql).all(...values) } },
    async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } } },
    sql, values,
  })
  const DB = { prepare: statement, async batch(statements: ReturnType<typeof statement>[]) {
    sqlite.exec('BEGIN IMMEDIATE')
    try {
      const results = statements.map(({ sql, values }) => ({ results: [], meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }))
      sqlite.exec('COMMIT'); return results
    } catch (error) { sqlite.exec('ROLLBACK'); throw error }
  } }
  return { sqlite, DB }
}
const record = (id = 'ABCD', fields: Record<string, unknown> = {}) => ({ id, outcome: 'victory', finishedAt: NOW - 1000, ownLosses: 8, enemyLosses: 12, ...fields })
const artillery = (fields: Record<string, unknown> = {}) => ({ revision: 1, complete: true, shotsFired: 4, troopCasualties: 12, enemyGunsNeutralized: 1, ...fields })
const profile = (records: unknown = {}, fields: Record<string, unknown> = {}) => ({ displayName: 'Первый', email: 'private@example.test', photoURL: 'private-photo', battles: 0, victories: 0, defeats: 0, draws: 0, ownLosses: 0, enemyLosses: 0, records, ...fields })
function source(uid = UID, p: unknown = profile(), training: unknown = {}) {
  return async (input: string) => {
    const url = new URL(input)
    assert.equal(url.searchParams.get('auth'), 'verified-token')
    if (url.pathname === `/profiles/${uid}.json`) return Response.json(p)
    if (url.pathname === `/trainingJournal/${uid}.json`) return Response.json(training)
    assert.fail(`Not an owned path: ${url.pathname}`)
  }
}
const query = (values: Record<string, string> = {}) => new URLSearchParams({ mode: 'online', ...values })

test('server reads only authenticated owner and emits public aggregates without private profile fields', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  await syncPlayerRegistry(db.DB, UID, 'verified-token', {}, NOW, source(UID, profile({ ABCD: record() }, { battles: 1, victories: 1, ownLosses: 8, enemyLosses: 12 })))
  const result = await listPlayerRegistry(db.DB, query())
  assert.equal(result.total, 1)
  assert.equal(result.rows[0].uid, UID)
  assert.equal(result.rows[0].battles, 1)
  assert.equal(result.rows[0].historySynced, 1)
  assert.equal(result.rows[0].artilleryEfficiency, null)
  assert.doesNotMatch(JSON.stringify(result), /private@example|private-photo|"records"|"email"/)
  await assert.rejects(() => syncPlayerRegistry(db.DB, UID, 'verified-token', { uid: 'victim' }, NOW, source()), (e: any) => e.status === 400)
})

test('battle retries, report duplicates and authoritative corrections remain idempotent', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  const r = record('ABCD', { artillery: artillery() })
  await syncRegistryReport(db.DB, UID, { count: 1, battle: r }, NOW)
  await syncPlayerRegistry(db.DB, UID, 'verified-token', {}, NOW, source(UID, profile({ ABCD: r })))
  await syncPlayerRegistry(db.DB, UID, 'verified-token', {}, NOW, source(UID, profile({ ABCD: r })))
  let row = (await listPlayerRegistry(db.DB, query())).rows[0]
  assert.equal(row.battles, 1); assert.equal(row.victories, 1); assert.equal(row.artilleryCasualties, 12)
  await syncPlayerRegistry(db.DB, UID, 'verified-token', {}, NOW, source(UID, profile({ ABCD: record('ABCD', { outcome: 'defeat', ownLosses: 20 }) })))
  await syncRegistryReport(db.DB, UID, { count: 1, battle: r }, NOW)
  row = (await listPlayerRegistry(db.DB, query())).rows[0]
  assert.equal(row.battles, 1); assert.equal(row.victories, 0); assert.equal(row.defeats, 1); assert.equal(row.ownLosses, 20)
  assert.equal(row.artilleryCasualties, 12, 'stale metrics-free representation must not erase measured data')
})

test('artillery per battle includes measured zero, excludes missing or partial metrics, and shot ratio is weighted', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  const records = {
    AAAA: record('AAAA', { artillery: artillery({ shotsFired: 2, troopCasualties: 10 }) }),
    BBBB: record('BBBB', { artillery: artillery({ shotsFired: 8, troopCasualties: 20 }) }),
    CCCC: record('CCCC', { artillery: artillery({ shotsFired: 0, troopCasualties: 0, enemyGunsNeutralized: 0 }) }),
    DDDD: record('DDDD'), EEEE: record('EEEE', { artillery: artillery({ complete: false, troopCasualties: 1000 }) }),
  }
  await syncPlayerRegistry(db.DB, UID, 'verified-token', {}, NOW, source(UID, profile(records)))
  const row = (await listPlayerRegistry(db.DB, query())).rows[0]
  assert.equal(row.battles, 5); assert.equal(row.artilleryMeasuredBattles, 3)
  assert.equal(row.artilleryEfficiency, 10); assert.equal(row.artilleryDamagePerShot, 3)
  assert.equal(row.enemyGunsNeutralized, 2)
  await syncPlayerRegistry(db.DB, 'zero', 'verified-token', {}, NOW, source('zero', profile({ FFFF: record('FFFF', { artillery: artillery({ shotsFired: 0, troopCasualties: 0, enemyGunsNeutralized: 0 }) }) })))
  const zero = (await listPlayerRegistry(db.DB, query())).rows.find((r: any) => r.uid === 'zero')
  assert.equal(zero.artilleryEfficiency, 0); assert.equal(zero.artilleryDamagePerShot, 0)
})

test('legacy profile totals survive incomplete record archives without doubling up', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  const p = profile({ ABCD: record() }, { battles: 37, victories: 33, defeats: 4, ownLosses: 100, enemyLosses: 250 })
  await syncPlayerRegistry(db.DB, UID, 'verified-token', {}, NOW, source(UID, p))
  const row = (await listPlayerRegistry(db.DB, query())).rows[0]
  assert.equal(row.battles, 37); assert.equal(row.victories, 33); assert.equal(row.ownLosses, 100)
  assert.equal(row.artilleryMeasuredBattles, 0); assert.equal(row.artilleryEfficiency, null)
})

test('legacy-compatible local artillery enriches only an owned matching battle and cannot forge results', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  const owned = record('ABCD', { outcome: 'defeat' })
  const body = { localMetrics: [
    { id: 'ABCD', finishedAt: owned.finishedAt, artillery: artillery(), outcome: 'victory', ownLosses: 0 },
    { id: 'ENEMY', finishedAt: owned.finishedAt, artillery: artillery() },
    { id: 'OLDID', finishedAt: owned.finishedAt - 1, artillery: artillery() },
  ] }
  await syncPlayerRegistry(db.DB, UID, 'verified-token', body, NOW, source(UID, profile({ ABCD: owned, OLDID: record('OLDID') })))
  const row = (await listPlayerRegistry(db.DB, query())).rows[0]
  assert.equal(row.battles, 2); assert.equal(row.defeats, 1); assert.equal(row.victories, 1)
  assert.equal(row.ownLosses, 16); assert.equal(row.artilleryMeasuredBattles, 1); assert.equal(row.artilleryCasualties, 12)
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM player_registry_battles WHERE id='ENEMY'").get()!.n, 0)
})

test('legacy terminal conditions restore neutralized guns without inventing shell efficiency', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  const records = { AAAA: record('AAAA', { reason: 'captured' }), BBBB: record('BBBB', { reason: 'destroyed', outcome: 'defeat' }), CCCC: record('CCCC', { reason: 'simultaneous', outcome: 'draw' }), DDDD: record('DDDD', { reason: 'abandoned', outcome: 'abandoned' }) }
  await syncPlayerRegistry(db.DB, UID, 'verified-token', {}, NOW, source(UID, profile(records)))
  let row = (await listPlayerRegistry(db.DB, query())).rows[0]
  assert.equal(row.enemyGunsNeutralized, 2); assert.equal(row.artilleryEfficiency, null); assert.equal(row.artilleryMeasuredBattles, 0)
  records.AAAA.outcome = 'defeat'
  await syncPlayerRegistry(db.DB, UID, 'verified-token', {}, NOW, source(UID, profile(records)))
  row = (await listPlayerRegistry(db.DB, query())).rows[0]
  assert.equal(row.enemyGunsNeutralized, 1, 'authoritative result correction must also correct the derived gun count')
})

test('local-only training is owner scoped, cloud overrides it, and brigade exposes only supported sorts', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  const local = record('TRAIN-LOCAL', { mode: 'training', artillery: artillery() })
  await syncPlayerRegistry(db.DB, UID, 'verified-token', { localTraining: [local] }, NOW, source(UID, profile(), { 'TRAIN-LOCAL': { ...local, outcome: 'defeat' } }))
  await syncPlayerRegistry(db.DB, UID, 'verified-token', { localTraining: [local] }, NOW, source())
  assert.equal((await listPlayerRegistry(db.DB, query({ mode: 'online' }))).rows[0].battles, 0)
  const training = (await listPlayerRegistry(db.DB, query({ mode: 'training' }))).rows[0]
  assert.equal(training.battles, 1); assert.equal(training.defeats, 1)
  await syncRegistryReport(db.DB, UID, { id: 'BRIGADE-1', count: 3, title: 'ПОБЕДА', finishedAt: NOW - 100 }, NOW)
  const brigade = (await listPlayerRegistry(db.DB, query({ mode: 'brigade' }))).rows[0]
  assert.equal(brigade.battles, 1); assert.equal(brigade.victories, 1); assert.equal(brigade.ownLosses, null)
  assert.equal(brigade.artilleryEfficiency, null)
  await assert.rejects(() => listPlayerRegistry(db.DB, query({ mode: 'brigade', sort: 'ownLosses' })), (e: any) => e.status === 400)
})

test('global backfill advances through all pages, deduplicates sources and creates other players', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  for (let i = 0; i < 7; i++) {
    const uid = `old-${i}`, report = { id: `BRIGADE-${i}`, count: 3, title: i % 2 ? 'ПОРАЖЕНИЕ' : 'ПОБЕДА', finishedAt: NOW - 100 }
    db.sqlite.prepare('INSERT INTO brigade_reports(uid,id,payload,updated_at) VALUES (?,?,?,?)').run(uid, report.id, JSON.stringify(report), NOW)
  }
  const same = { id: 'TRAIN-SAME', count: 1, battle: record('TRAIN-SAME', { mode: 'training' }) }
  db.sqlite.prepare('INSERT INTO brigade_reports(uid,id,payload,updated_at) VALUES (?,?,?,?)').run('old-0', same.id, JSON.stringify(same), NOW)
  db.sqlite.prepare('INSERT INTO enemy_battle_reports(uid,id,payload,finished_at) VALUES (?,?,?,?)').run('old-0', same.id, JSON.stringify(same), NOW)
  assert.equal(await backfillRegistry(db.DB, NOW, 2), true)
  for (let i = 0; i < 4; i++) await backfillRegistry(db.DB, NOW, 2)
  assert.equal(await backfillRegistry(db.DB, NOW, 2), false)
  const result = await listPlayerRegistry(db.DB, query({ mode: 'brigade' }))
  assert.equal(result.total, 7); assert.equal(result.rows.reduce((sum: number, r: any) => sum + r.battles, 0), 7)
  assert.equal((await listPlayerRegistry(db.DB, query({ mode: 'training' }))).rows.find((r: any) => r.uid === 'old-0').battles, 1)
  assert.equal((await listPlayerRegistry(db.DB, query())).rows[0].historySynced, 0)
})

test('sorting, escaped search and pagination are deterministic; unmeasured artillery always sorts last', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  for (let i = 0; i < 28; i++) {
    await syncPlayerRegistry(db.DB, `uid-${i}`, 'verified-token', {}, NOW, source(`uid-${i}`, profile({ ABCD: record('ABCD', { ...(i < 27 ? { artillery: artillery({ troopCasualties: i }) } : {}) }) }, { displayName: i === 0 ? '100%_ready' : `Игрок ${i}` })))
  }
  const first = await listPlayerRegistry(db.DB, query({ sort: 'artilleryEfficiency', direction: 'desc' }))
  assert.equal(first.rows.length, 25); assert.equal(first.rows[0].uid, 'uid-26')
  const second = await listPlayerRegistry(db.DB, query({ sort: 'artilleryEfficiency', direction: 'desc', page: '1' }))
  assert.equal(second.rows.length, 3); assert.equal(second.rows.at(-1).uid, 'uid-27')
  const asc = await listPlayerRegistry(db.DB, query({ sort: 'artilleryEfficiency', direction: 'asc', page: '1' }))
  assert.equal(asc.rows.at(-1).uid, 'uid-27')
  assert.equal((await listPlayerRegistry(db.DB, query({ q: '%_' }))).total, 1)
  assert.equal((await listPlayerRegistry(db.DB, query({ q: 'uid-12' }))).total, 1)
  for (const values of [{ sort: 'battles;DELETE' }, { direction: 'asc;DELETE' }, { mode: 'all' }, { page: '-1' }, { page: '1.2' }, { q: 'x'.repeat(81) }]) {
    await assert.rejects(() => listPlayerRegistry(db.DB, query(values)), (e: any) => e.status === 400)
  }
})

test('untrusted input cannot choose another UID; API rejects unauthenticated, cross-origin and malformed requests', async t => {
  const db = database(); t.after(() => db.sqlite.close())
  const verifier = async (token: string) => { if (token !== 'verified-token') throw Object.assign(new Error('Unauthorized'), { status: 401 }); return { uid: UID } }
  const deps = { now: () => NOW, verifyPlayer: verifier, fetcher: source() }
  const make = (body: string, extra: Record<string, string> = {}) => new Request('https://combat.test/api/player-registry/sync', { method: 'POST', headers: { Authorization: 'Bearer verified-token', ...extra }, body })
  assert.equal((await handlePlayerRegistryRequest(new Request('https://combat.test/api/player-registry'), db, deps)).status, 401)
  assert.equal((await handlePlayerRegistryRequest(make('{}', { origin: 'https://evil.test' }), db, deps)).status, 403)
  for (const body of ['{', '[]', 'null', '{"uid":"victim"}', '{"localTraining":{}}']) assert.equal((await handlePlayerRegistryRequest(make(body), db, deps)).status, 400)
  assert.equal((await handlePlayerRegistryRequest(make('x'.repeat(600001)), db, deps)).status, 413)
  assert.equal((await handlePlayerRegistryRequest(make('{}'), db, deps)).status, 200)
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM player_registry').get()!.n, 1)
})

test('invalid counters and timestamps cannot poison aggregates or create artillery measurements', () => {
  for (const bad of [null, {}, record('../victim'), record('ABCD', { finishedAt: NOW + 300001 }), record('ABCD', { outcome: 'win' })]) assert.equal(registryRecord(bad, 'online', NOW), null)
  const invalid = registryRecord(record('ABCD', { ownLosses: Infinity, artillery: artillery({ shotsFired: -1 }) }), 'online', NOW)
  assert.equal(invalid.ownLosses, null); assert.equal(invalid.artilleryMeasured, 0)
  assert.equal(registryReport({ id: 'BRIGADE-X', count: 9, title: 'Неизвестно', finishedAt: NOW }, NOW), null)
})
