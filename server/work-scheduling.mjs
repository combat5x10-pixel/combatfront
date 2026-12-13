/** Shared D1 admission for expensive background quanta, independent of the
 * per-account CAS and compute credits. A denied request has done no simulation.
 * Waiting tickets are metadata only: jobs/checkpoints stay in their own stores.
 * Explicit configuration permits safe rollout alongside migration 0028. */
export const BACKGROUND_WORK_LEASE_MS=120000;
export const BACKGROUND_WORK_WAITING_MS=120000;
const KIND='academy';
/** Server battle verdicts share the same slots and are admitted before Academy work:
 * a player waits for a rating, bot training can wait (ТЗ «честный сетевой бой»). */
export const BATTLE_WORK_KIND='battle';

export function configuredBackgroundLimit(env={}) {
  const raw=env.ACADEMY_GLOBAL_WORK_LIMIT;
  if(raw===undefined||raw===null||raw==='')return 0;
  const value=Number(raw);
  if(!Number.isInteger(value)||value<0||value>8)throw new Error('ACADEMY_GLOBAL_WORK_LIMIT must be an integer from 0 to 8');
  return value;
}

async function effectiveLimit(db,env,now,limit) {
  const threshold=Number(env.ACADEMY_BUSY_SESSION_THRESHOLD??0);
  if(!Number.isInteger(threshold)||threshold<0)throw new Error('ACADEMY_BUSY_SESSION_THRESHOLD must be a nonnegative integer');
  // Optional coupling to admission: the default has no query or dependency on
  // the multiplayer table. Existing running quanta are never evicted.
  if(limit>1&&threshold>0&&Number(env.MULTIPLAYER_MAX_SESSIONS)>0){
    const row=await db.prepare('SELECT COUNT(*) AS n FROM multiplayer_admission_sessions WHERE admitted_until>?').bind(now).first();
    if(Number(row?.n)>=threshold)return 1;
  }
  return limit;
}

export async function claimBackgroundWork(db,uid,now,env={},kind=KIND) {
  if(kind!==KIND&&kind!==BATTLE_WORK_KIND)throw new Error('Unknown background work kind');
  const configured=configuredBackgroundLimit(env);
  if(!configured)return {enabled:false,token:null,limit:0};
  if(typeof uid!=='string'||!uid||!Number.isFinite(now))throw new Error('Background work requires an account and timestamp');
  const limit=await effectiveLimit(db,env,now,configured),freshAfter=now-BACKGROUND_WORK_WAITING_MS;
  // Refreshes a waiting account without jumping it ahead. Expired holders and
  // disconnected waiters rejoin at the tail. A running holder keeps its token.
  await db.prepare(`INSERT INTO background_work_slots(kind,uid,queued_at,last_seen,lease_until,token) VALUES(?,?,?,?,0,'')
    ON CONFLICT(kind,uid) DO UPDATE SET
      queued_at=CASE WHEN background_work_slots.lease_until<=? AND (background_work_slots.token<>'' OR background_work_slots.last_seen<?) THEN excluded.queued_at ELSE background_work_slots.queued_at END,
      token=CASE WHEN background_work_slots.lease_until<=? THEN '' ELSE background_work_slots.token END,
      last_seen=excluded.last_seen`).bind(kind,uid,now,now,now,freshAfter,now).run();
  const token=crypto.randomUUID();
  // Capacity check, FIFO eligibility and acquisition are ONE SQLite statement.
  // Two Workers cannot both reserve the last slot after separate COUNT reads.
  const result=await db.prepare(`UPDATE background_work_slots SET token=?,lease_until=?
    WHERE kind=? AND uid=? AND lease_until<=?
      AND (SELECT COUNT(*) FROM background_work_slots a WHERE a.lease_until>?)<?
      AND (SELECT COUNT(*) FROM background_work_slots q WHERE q.lease_until<=? AND q.last_seen>=?
        AND ((q.kind=background_work_slots.kind AND (q.queued_at<background_work_slots.queued_at OR (q.queued_at=background_work_slots.queued_at AND q.uid<background_work_slots.uid)))
          OR (background_work_slots.kind='academy' AND q.kind='battle')))
        < ?-(SELECT COUNT(*) FROM background_work_slots a WHERE a.lease_until>?)`)
    .bind(token,now+BACKGROUND_WORK_LEASE_MS,kind,uid,now,now,limit,now,freshAfter,limit,now).run();
  return {enabled:true,token:result.meta?.changes?token:null,limit};
}

export async function releaseBackgroundWork(db,uid,token,kind=KIND) {
  if(!token)return;
  // A stale finally must not remove a replacement's ticket or active lease.
  await db.prepare('DELETE FROM background_work_slots WHERE kind=? AND uid=? AND token=?').bind(kind,uid,token).run();
}

/** Read-only operations diagnostics: no tokens or other account identities. */
export async function readBackgroundWorkStatus(db,uid,now) {
  const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='background_work_slots'").first();
  if(!exists)return {initialized:false,running:0,waiting:0,account:'idle'};
  const row=await db.prepare(`SELECT
    (SELECT COUNT(*) FROM background_work_slots WHERE kind=? AND lease_until>?) AS running,
    (SELECT COUNT(*) FROM background_work_slots WHERE kind=? AND lease_until<=? AND last_seen>=?) AS waiting,
    (SELECT lease_until FROM background_work_slots WHERE kind=? AND uid=?) AS account_until,
    (SELECT last_seen FROM background_work_slots WHERE kind=? AND uid=?) AS account_seen`)
    .bind(KIND,now,KIND,now,now-BACKGROUND_WORK_WAITING_MS,KIND,uid,KIND,uid).first();
  return {initialized:true,running:Number(row?.running??0),waiting:Number(row?.waiting??0),
    account:row?.account_until>now?'running':row?.account_seen!=null&&row.account_seen>=now-BACKGROUND_WORK_WAITING_MS?'waiting':'idle'};
}
