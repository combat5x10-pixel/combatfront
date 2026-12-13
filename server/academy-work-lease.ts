/** The table name is retained for existing accounts, but the lease now covers
 * every Academy work source: visible client, report delivery and scheduler.
 * It is separate from per-job reservations and never changes compute credits. */
export const ACADEMY_WORK_LEASE_MS=120000
export const ACADEMY_FOREGROUND_MIN_INTERVAL_MS=10000

export async function claimAcademyWork(db:any,uid:string,now:number,foreground=false):Promise<string|null>{
 await db.prepare(`CREATE TABLE IF NOT EXISTS academy_foreground_work(uid TEXT PRIMARY KEY,started_at INTEGER NOT NULL,lease_until INTEGER NOT NULL,token TEXT NOT NULL)`).run()
 const token=crypto.randomUUID(),interval=foreground?ACADEMY_FOREGROUND_MIN_INTERVAL_MS:0
 const claimed=await db.prepare(`INSERT INTO academy_foreground_work(uid,started_at,lease_until,token) VALUES(?,?,?,?) ON CONFLICT(uid) DO UPDATE SET started_at=excluded.started_at,lease_until=excluded.lease_until,token=excluded.token WHERE academy_foreground_work.lease_until<=? AND academy_foreground_work.started_at<=?`).bind(uid,now,now+ACADEMY_WORK_LEASE_MS,token,now,now-interval).run()
 return claimed.meta?.changes?token:null
}

export async function releaseAcademyWork(db:any,uid:string,token:string):Promise<void>{
 // An expired worker must never release the replacement worker's lease.
 await db.prepare('UPDATE academy_foreground_work SET lease_until=0 WHERE uid=? AND token=?').bind(uid,token).run()
}
