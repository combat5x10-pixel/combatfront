import firebasePublic from '../deployment/firebase.public.json' with { type: 'json' };
import { verifyPlayer } from './access.mjs';
import { CONFIRMED_BATTLE_VERDICTS_ONLY } from '../shared/battle-verdict-policy.mjs';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const count = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10000000 ? Math.floor(value) : null;
const safeName = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, 80) : '';
const safeId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,140}$/.test(value);
const modes = ['online', 'training', 'brigade'];
const sortColumns = {
  battles: 'battles', victories: 'victories', defeats: 'defeats', ownLosses: 'ownLosses', enemyLosses: 'enemyLosses',
  artilleryEfficiency: 'artilleryEfficiency', artilleryDamagePerShot: 'artilleryDamagePerShot',
  artilleryCasualties: 'artilleryCasualties', enemyGunsNeutralized: 'enemyGunsNeutralized',
};

/** Only measured complete battles enter artillery averages. A measured zero is data. */
export function registryRecord(record, mode, now = Date.now()) {
  if (!object(record) || !modes.includes(mode) || !safeId(record.id)
    || !['victory', 'defeat', 'draw', 'abandoned'].includes(record.outcome)
    || !Number.isFinite(record.finishedAt) || record.finishedAt < 0 || record.finishedAt > now + 300000) return null;
  const artillery = record.artillery;
  const measured = mode !== 'brigade' && object(artillery) && artillery.revision === 1 && artillery.complete === true
    && ['shotsFired', 'troopCasualties', 'enemyGunsNeutralized'].every(key => count(artillery[key]) !== null);
  // A battalion has one gun per side. Legacy terminal conditions prove this
  // count even though they say nothing about shells, damage, or efficiency.
  const legacyGuns = mode === 'brigade' ? null
    : ['captured', 'destroyed'].includes(record.reason) && ['victory', 'defeat'].includes(record.outcome) ? (record.outcome === 'victory' ? 1 : 0)
      : record.reason === 'exhausted' && record.outcome === 'draw' ? 0 : record.reason === 'simultaneous' && record.outcome === 'draw' ? 1 : null;
  return { id: record.id, mode, outcome: record.outcome, finishedAt: Math.floor(record.finishedAt),
    ownLosses: mode === 'brigade' ? null : count(record.ownLosses),
    enemyLosses: mode === 'brigade' ? null : count(record.enemyLosses),
    artilleryMeasured: measured ? 1 : 0, artilleryShots: measured ? count(artillery.shotsFired) : null,
    artilleryCasualties: measured ? count(artillery.troopCasualties) : null,
    enemyGunsNeutralized: measured ? count(artillery.enemyGunsNeutralized) : legacyGuns };
}

function playerStatement(db, uid, name, now, preferName = false) {
  return db.prepare(`INSERT INTO player_registry(uid,display_name,updated_at) VALUES (?,?,?)
    ON CONFLICT(uid) DO UPDATE SET display_name=CASE WHEN excluded.display_name<>'' AND (?=1 OR player_registry.display_name='') THEN excluded.display_name ELSE player_registry.display_name END,updated_at=excluded.updated_at`).bind(uid, safeName(name), now, preferName ? 1 : 0);
}
function recordStatement(db, uid, r, priority,sourceKind=priority===1?'local_training':priority===2?'client_report':'firebase_history') {
  return db.prepare(`INSERT INTO player_registry_battles
    (uid,mode,id,outcome,finished_at,own_losses,enemy_losses,artillery_measured,artillery_shots,artillery_casualties,enemy_guns_neutralized,source_priority,source_kind,verification)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'unverified') ON CONFLICT(uid,mode,id) DO UPDATE SET
    outcome=CASE WHEN excluded.source_priority>=player_registry_battles.source_priority THEN excluded.outcome ELSE player_registry_battles.outcome END,
    finished_at=CASE WHEN excluded.source_priority>=player_registry_battles.source_priority THEN excluded.finished_at ELSE player_registry_battles.finished_at END,
    own_losses=CASE WHEN excluded.source_priority>=player_registry_battles.source_priority THEN COALESCE(excluded.own_losses,player_registry_battles.own_losses) ELSE player_registry_battles.own_losses END,
    enemy_losses=CASE WHEN excluded.source_priority>=player_registry_battles.source_priority THEN COALESCE(excluded.enemy_losses,player_registry_battles.enemy_losses) ELSE player_registry_battles.enemy_losses END,
    artillery_measured=MAX(excluded.artillery_measured,player_registry_battles.artillery_measured),
    artillery_shots=CASE WHEN excluded.artillery_measured=1 AND (player_registry_battles.artillery_measured=0 OR excluded.source_priority>=player_registry_battles.source_priority) THEN excluded.artillery_shots ELSE player_registry_battles.artillery_shots END,
    artillery_casualties=CASE WHEN excluded.artillery_measured=1 AND (player_registry_battles.artillery_measured=0 OR excluded.source_priority>=player_registry_battles.source_priority) THEN excluded.artillery_casualties ELSE player_registry_battles.artillery_casualties END,
    enemy_guns_neutralized=CASE WHEN excluded.enemy_guns_neutralized IS NOT NULL AND (player_registry_battles.enemy_guns_neutralized IS NULL OR excluded.source_priority>=player_registry_battles.source_priority) THEN excluded.enemy_guns_neutralized ELSE player_registry_battles.enemy_guns_neutralized END,
    source_kind=CASE WHEN excluded.source_priority>=player_registry_battles.source_priority THEN excluded.source_kind ELSE player_registry_battles.source_kind END,
    source_priority=MAX(excluded.source_priority,player_registry_battles.source_priority)
    WHERE player_registry_battles.verification<>'server_verified'`)
    .bind(uid, r.mode, r.id, r.outcome, r.finishedAt, r.ownLosses, r.enemyLosses, r.artilleryMeasured, r.artilleryShots, r.artilleryCasualties, r.enemyGunsNeutralized, priority,sourceKind);
}
async function writeRecords(db, uid, records, priority,sourceKind) {
  for (let i = 0; i < records.length; i += 50) await db.batch(records.slice(i, i + 50).map(r => recordStatement(db, uid, r, priority,sourceKind)));
}

export function registryReport(report, now = Date.now()) {
  if (!object(report)) return null;
  if (report.count === 1 || report.battleMode === 'battalion') {
    return registryRecord(report.battle, report.battle?.mode === 'training' ? 'training' : 'online', now);
  }
  if (![3, 5, 7, 9].includes(report.count)) return null;
  const outcome = ({ 'ПОБЕДА': 'victory', 'ПОРАЖЕНИЕ': 'defeat', 'НИЧЬЯ': 'draw', 'БОЙ ПРЕРВАН': 'abandoned' })[report.title];
  return registryRecord({ id: report.id, finishedAt: report.finishedAt, outcome }, 'brigade', now);
}

/** Called after a durable report save; the report's verified owner is supplied by the handler. */
export async function syncRegistryReport(db, uid, report, now = Date.now()) {
  const record = registryReport(report, now);
  if (!record) return;
  await db.batch([playerStatement(db, uid, '', now), recordStatement(db, uid, record, 2)]);
}

/** Cursor advances even over invalid legacy rows; repeated reads never inflate totals. */
export async function backfillRegistry(db, now = Date.now(), batchSize = 100) {
  let migrating = false;
  for (const table of ['brigade_members', 'brigade_reports', 'enemy_battle_reports']) {
    const cursor = await db.prepare('SELECT cursor FROM player_registry_imports WHERE source=?').bind(table).first();
    const rows = (await db.prepare(`SELECT rowid AS cursor,uid,${table === 'brigade_members' ? 'nickname' : 'payload'} FROM ${table} WHERE rowid>? ORDER BY rowid LIMIT ?`).bind(cursor?.cursor ?? 0, batchSize).all()).results ?? [];
    const statements = [];
    for (const row of rows) {
      if (typeof row.uid !== 'string' || !row.uid || row.uid.length > 128) continue;
      // A member nickname is a public game name, never an email or profile payload.
      statements.push(playerStatement(db, row.uid, table === 'brigade_members' ? row.nickname : '', now));
      if (table !== 'brigade_members') {
        let report; try { report = JSON.parse(row.payload); } catch { continue; }
        const record = registryReport(report, now);
        if (record) statements.push(recordStatement(db, row.uid, record, 2));
      }
    }
    for (let i = 0; i < statements.length; i += 50) await db.batch(statements.slice(i, i + 50));
    if (rows.length) await db.prepare(`INSERT INTO player_registry_imports(source,cursor) VALUES (?,?)
      ON CONFLICT(source) DO UPDATE SET cursor=MAX(player_registry_imports.cursor,excluded.cursor)`).bind(table, rows.at(-1).cursor).run();
    migrating ||= rows.length === batchSize;
  }
  return migrating;
}

async function firebaseRead(path, token, fetcher) {
  const response = await fetcher(`${firebasePublic.databaseURL}/${path}.json?auth=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) fail(response.status === 401 || response.status === 403 ? 403 : 503, 'Не удалось синхронизировать историю боёв.');
  const raw = await response.text();
  if (raw.length > 12000000) fail(413, 'История слишком велика для одной синхронизации.');
  try { return JSON.parse(raw); } catch { fail(503, 'Источник истории вернул некорректные данные.'); }
}

export async function syncPlayerRegistry(db, uid, token, body, now = Date.now(), fetcher = fetch) {
  if (!object(body) || Object.keys(body).some(key => !['localTraining', 'localMetrics'].includes(key))) fail(400, 'Недопустимые поля синхронизации.');
  const local = body.localTraining ?? [];
  const localMetrics = body.localMetrics ?? [];
  if (!Array.isArray(local) || local.length > 250 || local.some(r => !object(r) || !/^TRAIN-[A-Za-z0-9-]{1,100}$/.test(r.id) || r.mode !== 'training')) fail(400, 'Некорректные учебные записи.');
  if (!Array.isArray(localMetrics) || localMetrics.length > 250 || localMetrics.some(r => !object(r) || !safeId(r.id) || !Number.isFinite(r.finishedAt))) fail(400, 'Некорректные измерения боя.');
  // UID never comes from the request. Other players' Firebase profiles stay private.
  const [profileResult, trainingResult] = await Promise.allSettled([
    firebaseRead(`profiles/${encodeURIComponent(uid)}`, token, fetcher),
    firebaseRead(`trainingJournal/${encodeURIComponent(uid)}`, token, fetcher),
  ]);
  if (profileResult.status === 'rejected' && trainingResult.status === 'rejected') throw profileResult.reason;
  const profile = profileResult.status === 'fulfilled' && object(profileResult.value) ? profileResult.value : null;
  const training = trainingResult.status === 'fulfilled' && object(trainingResult.value) ? trainingResult.value : {};
  await db.batch([playerStatement(db, uid, profile?.displayName, now, true)]);
  const normalized = (values, mode) => Object.values(values ?? {}).flatMap(r => {
    if (!object(r) || (mode === 'online' && r.mode === 'training')) return [];
    const normalized = registryRecord(r, mode, now); return normalized ? [normalized] : [];
  });
  // Local-only training scenarios also count, under the authenticated owner.
  await writeRecords(db, uid, normalized(local, 'training'), 1);
  if (profile) {
    await writeRecords(db, uid, normalized(profile.records, 'online'), 3);
    // Existing Firebase rules may not store the new artillery fields yet. A
    // local measurement can enrich ONLY an existing owned battle with matching
    // identity/timestamp; it cannot create an online battle or alter its result.
    const measurements = localMetrics.flatMap(metric => {
      const owned = object(profile.records) ? profile.records[metric.id] : null;
      if (!object(owned) || owned.id !== metric.id || owned.finishedAt !== metric.finishedAt || owned.mode === 'training') return [];
      const measured = registryRecord({ ...owned, artillery: metric.artillery }, 'online', now);
      return measured?.artilleryMeasured ? [measured] : [];
    });
    await writeRecords(db, uid, measurements, 3,'client_metrics');
    const fields = ['battles', 'victories', 'defeats', 'draws', 'ownLosses', 'enemyLosses'].map(k => count(profile[k]));
    if (fields.every(v => v !== null)) await db.prepare(`INSERT INTO player_registry_legacy(uid,battles,victories,defeats,draws,own_losses,enemy_losses) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(uid) DO UPDATE SET battles=excluded.battles,victories=excluded.victories,defeats=excluded.defeats,draws=excluded.draws,own_losses=excluded.own_losses,enemy_losses=excluded.enemy_losses`).bind(uid, ...fields).run();
  }
  if (profileResult.status === 'fulfilled') await db.prepare('UPDATE player_registry SET online_synced_at=? WHERE uid=?').bind(now, uid).run();
  if (trainingResult.status === 'fulfilled') {
    await writeRecords(db, uid, normalized(training, 'training'), 3);
    await db.prepare('UPDATE player_registry SET training_synced_at=? WHERE uid=?').bind(now, uid).run();
  }
  return { synced: true, partial: profileResult.status === 'rejected' || trainingResult.status === 'rejected' };
}

export async function listPlayerRegistry(db, params, migrating = false, confirmedOnly = CONFIRMED_BATTLE_VERDICTS_ONLY) {
  const mode = params.get('mode') ?? 'online', sort = params.get('sort') ?? 'battles', direction = params.get('direction') ?? 'desc';
  const scope=params.get('scope')??'all';
  // Online standings are built only from server-confirmed verdicts once the stage-3 switch is on.
  const verified=scope==='verified'||(mode==='online'&&confirmedOnly);
  if(!['all','verified'].includes(scope))fail(400,'Недопустимый источник результатов.');
  if (!modes.includes(mode) || !Object.hasOwn(sortColumns, sort) || !['asc', 'desc'].includes(direction)
      || (mode === 'brigade' && !['battles', 'victories', 'defeats'].includes(sort))) fail(400, 'Недопустимая сортировка.');
  const q = (params.get('q') ?? '').trim();
  const page = Number(params.get('page') ?? '0');
  if (q.length > 80 || !Number.isInteger(page) || page < 0 || page > 100000) fail(400, 'Недопустимый поиск или страница.');
  const pageSize = 25, query = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  const where = `WHERE (?='' OR p.display_name LIKE ? ESCAPE '\\' OR p.uid=?)${verified?" AND EXISTS(SELECT 1 FROM player_registry_battles vb WHERE vb.uid=p.uid AND vb.mode='"+mode+"' AND vb.verification='server_verified')":''}`;
  const total = (await db.prepare(`SELECT COUNT(*) AS total FROM player_registry p ${where}`).bind(q, query, q).first())?.total ?? 0;
  const online = mode === 'online'&&!verified, brigade = mode === 'brigade';
  const metric = (name, column = name) => online ? `MAX(COALESCE(a.${name},0),COALESCE(l.${column},0))` : `COALESCE(a.${name},0)`;
  const known = brigade||verified ? '1' : `p.${online ? 'online' : 'training'}_synced_at IS NOT NULL`;
  const sql = `SELECT * FROM (WITH a AS (SELECT uid,COUNT(*) AS battles,SUM(outcome='victory') AS victories,SUM(outcome='defeat') AS defeats,SUM(outcome='draw') AS draws,SUM(outcome='abandoned') AS abandoned,
    SUM(own_losses) AS ownLosses,SUM(enemy_losses) AS enemyLosses,COUNT(own_losses) AS lossMeasuredBattles,
    SUM(artillery_measured) AS artilleryMeasuredBattles,SUM(artillery_casualties) AS artilleryCasualties,SUM(artillery_shots) AS artilleryShots,SUM(enemy_guns_neutralized) AS enemyGunsNeutralized
    FROM player_registry_battles WHERE mode=? ${verified?"AND verification='server_verified'":''} GROUP BY uid)
    SELECT p.uid,p.display_name AS displayName,${metric('battles')} AS battles,${metric('victories')} AS victories,${metric('defeats')} AS defeats,${metric('draws')} AS draws,COALESCE(a.abandoned,0) AS abandoned,
    ${brigade ? 'NULL' : online ? 'CASE WHEN a.ownLosses IS NOT NULL OR l.uid IS NOT NULL THEN MAX(COALESCE(a.ownLosses,0),COALESCE(l.own_losses,0)) END' : 'a.ownLosses'} AS ownLosses,
    ${brigade ? 'NULL' : online ? 'CASE WHEN a.enemyLosses IS NOT NULL OR l.uid IS NOT NULL THEN MAX(COALESCE(a.enemyLosses,0),COALESCE(l.enemy_losses,0)) END' : 'a.enemyLosses'} AS enemyLosses,
    COALESCE(a.lossMeasuredBattles,0) AS lossMeasuredBattles,COALESCE(a.artilleryMeasuredBattles,0) AS artilleryMeasuredBattles,
    a.artilleryCasualties,a.enemyGunsNeutralized,
    CASE WHEN a.artilleryMeasuredBattles>0 THEN 1.0*a.artilleryCasualties/a.artilleryMeasuredBattles END AS artilleryEfficiency,
    CASE WHEN a.artilleryMeasuredBattles>0 THEN CASE WHEN a.artilleryShots>0 THEN 1.0*a.artilleryCasualties/a.artilleryShots ELSE 0 END END AS artilleryDamagePerShot,
    CASE WHEN ${known} THEN 1 ELSE 0 END AS historySynced
    FROM player_registry p LEFT JOIN a ON a.uid=p.uid LEFT JOIN player_registry_legacy l ON l.uid=p.uid ${where}) ranked
    ORDER BY ${sortColumns[sort]} IS NULL ASC,${sortColumns[sort]} ${direction.toUpperCase()},displayName COLLATE NOCASE ASC,uid ASC LIMIT ? OFFSET ?`;
  const rows = (await db.prepare(sql).bind(mode, q, query, q, pageSize, page * pageSize).all()).results ?? [];
  return { mode, sort, direction,scope,page, pageSize, total, rows, migrating, coverage: verified?'server-verified':'registered-and-imported',
    notice: verified?'Только результаты с отдельным серверным подтверждением. Локальные отчёты и импортированная история сюда не включаются.':'Личная статистика синхронизированных аккаунтов, включая локальные бои и импортированную историю. Она не является проверенным соревновательным зачётом. «—» означает отсутствие измерений.' };
}

export async function handlePlayerRegistryRequest(request, env, dependencies = {}) {
  const url = new URL(request.url), path = url.pathname;
  if (!['/api/player-registry', '/api/player-registry/sync'].includes(path)) return json({ error: 'Не найдено' }, 404);
  if (request.method !== (path.endsWith('/sync') ? 'POST' : 'GET')) return json({ error: 'Метод не поддерживается' }, 405);
  if (request.headers.get('origin') && request.headers.get('origin') !== url.origin) return json({ error: 'Недопустимый источник запроса' }, 403);
  try {
    const now = dependencies.now?.() ?? Date.now(), db = env?.DB;
    if (!db) fail(503, 'Реестр временно недоступен.');
    const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
    const player = await (dependencies.verifyPlayer ?? verifyPlayer)(token, now, dependencies.fetcher);
    if (path.endsWith('/sync')) {
      const raw = await request.text();
      if (raw.length > 600000) fail(413, 'Слишком большой запрос.');
      let body; try { body = JSON.parse(raw || '{}'); } catch { fail(400, 'Некорректный запрос.'); }
      const result=await syncPlayerRegistry(db, player.uid, token, body, now, dependencies.fetcher);
      await backfillRegistry(db,now,20);
      return json(result);
    }
    return json(await listPlayerRegistry(db, url.searchParams, false, dependencies.confirmedOnly ?? CONFIRMED_BATTLE_VERDICTS_ONLY));
  } catch (error) {
    return json({ error: error.status ? error.message : 'Не удалось загрузить реестр. Повторите попытку.' }, error.status || 503);
  }
}
