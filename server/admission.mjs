// Admission applies only to NEW multiplayer sessions. Existing battle commands,
// state, reconnect reads and archive writes never depend on this service.
const LEASE_MS=180000, QUEUE_MS=90000, RETRY_MS=5000;
const validSession=id=>typeof id==='string'&&/^[A-Za-z0-9-]{16,80}$/.test(id);
const failure=(status,message)=>Object.assign(new Error(message),{status,code:'admission_required',retryable:true});
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','retry-after':'5'}});
export function admissionLimit(env){
 const raw=env?.MULTIPLAYER_MAX_SESSIONS;
 if(raw===undefined||raw===null||raw==='')return 0;
 const limit=Number(raw);
 if(!Number.isSafeInteger(limit)||limit<0||limit>10000)throw failure(503,'Вход в новые бои временно приостановлен.');
 return limit;
}
export async function enforceAdmission(request,env,uid,now=Date.now()){
 if(!admissionLimit(env))return;
 const session=request.headers.get('x-combat-session');
 if(!validSession(session))throw failure(429,'Откройте онлайн-бои из лобби и дождитесь свободного места.');
 const lease=await env.DB.prepare('SELECT admitted_until FROM multiplayer_admission_sessions WHERE session_id=? AND uid=? AND admitted_until>?').bind(session,uid,now).first();
 if(!lease)throw failure(429,'Место для нового подключения пока не освободилось. Повторите вход из лобби.');
}
export async function claimAdmission(db,uid,session,limit,now){
 // D1 batch is one transaction. Capacity check AND grant are one conditional
 // UPDATE, so concurrent claimants cannot overbook the configured capacity.
 const result=await db.batch([
  db.prepare('DELETE FROM multiplayer_admission_sessions WHERE expires_at<=? AND admitted_until<=?').bind(now,now),
  db.prepare(`INSERT OR IGNORE INTO multiplayer_admission_sessions(session_id,uid,queued_at,expires_at,admitted_until)
    SELECT ?,?,?,?,0 WHERE (SELECT COUNT(*) FROM multiplayer_admission_sessions WHERE uid=?)<4
    AND (SELECT COUNT(*) FROM multiplayer_admission_sessions)<?`).bind(session,uid,now,now+QUEUE_MS,uid,Math.max(100,limit*10)),
  db.prepare('UPDATE multiplayer_admission_sessions SET expires_at=? WHERE session_id=? AND uid=?').bind(now+QUEUE_MS,session,uid),
  db.prepare(`UPDATE multiplayer_admission_sessions SET admitted_until=? WHERE session_id=? AND uid=? AND
    (admitted_until>? OR (
      (SELECT COUNT(*) FROM multiplayer_admission_sessions WHERE admitted_until>?)<? AND
      (SELECT COUNT(*) FROM multiplayer_admission_sessions AS older WHERE older.admitted_until<=? AND older.expires_at>? AND older.seq<multiplayer_admission_sessions.seq)
       <?-(SELECT COUNT(*) FROM multiplayer_admission_sessions WHERE admitted_until>?)
    ))`).bind(now+LEASE_MS,session,uid,now,now,limit,now,now,limit,now),
  db.prepare(`SELECT uid,admitted_until,(SELECT COUNT(*)+1 FROM multiplayer_admission_sessions AS older
    WHERE older.admitted_until<=? AND older.expires_at>? AND older.seq<current.seq) AS position
    FROM multiplayer_admission_sessions AS current WHERE session_id=?`).bind(now,now,session)
 ]);
 const row=result[4].results?.[0];
 if(row&&row.uid!==uid)throw failure(403,'Подключение принадлежит другому аккаунту.');
 if(!row)throw failure(429,'Очередь заполнена. Закройте лишние вкладки и повторите через несколько секунд.');
 const admitted=row.admitted_until>now;
 return {enabled:true,admitted,limit,position:admitted?0:Number(row.position),retryAfterMs:RETRY_MS,leaseMs:LEASE_MS};
}
const identities=new Map();
export async function handleAdmissionRequest(request,env,deps={}){
 try{
  const origin=request.headers.get('origin');
  if(origin&&origin!==new URL(request.url).origin)throw failure(403,'Недопустимый источник запроса.');
  if(!['GET','POST'].includes(request.method))return json({error:'Метод не поддерживается.'},405);
  const limit=admissionLimit(env);
  if(request.method==='GET')return json({enabled:limit>0,limit});
  if(!limit)return json({enabled:false,admitted:true,limit:0,position:0,retryAfterMs:RETRY_MS,leaseMs:0});
  if(!env.DB)throw failure(503,'Вход в новые бои временно недоступен.');
  const token=request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  if(!token||token.length>12000)throw failure(401,'Войдите в игру.');
  const now=deps.now?.()??Date.now();
  let identity=identities.get(token);
  if(!identity||identity.until<=now){
   const player=await deps.verifyPlayer(token,now,deps.fetcher);
   if(!player?.uid)throw failure(401,'Войдите в игру.');
   if(identities.size>=500)identities.delete(identities.keys().next().value);
   let expires=now;
   try{const exp=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).exp;if(Number.isFinite(exp))expires=exp*1000}catch{/* Verified synthetic staging identities are never cached. */}
   identity={uid:player.uid,until:Math.min(now+30000,expires)};identities.set(token,identity);
  }
  const raw=await request.text();if(raw.length>512)throw failure(400,'Слишком большой запрос.');
  let body;try{body=JSON.parse(raw)}catch{throw failure(400,'Неверный запрос.');}
  if(!validSession(body?.sessionId)||!['claim','heartbeat','release'].includes(body.action))throw failure(400,'Неверное подключение.');
  if(body.action==='release'){
   await env.DB.prepare('DELETE FROM multiplayer_admission_sessions WHERE session_id=? AND uid=?').bind(body.sessionId,identity.uid).run();
   return json({released:true});
  }
  if(body.action==='heartbeat'){
   // Only renew a live lease. Delayed heartbeats must never recreate released
   // sessions, bypass queued tabs or shorten a newer renewal.
   const renewed=await env.DB.prepare(`UPDATE multiplayer_admission_sessions
     SET expires_at=max(expires_at,?), admitted_until=max(admitted_until,?)
     WHERE session_id=? AND uid=? AND admitted_until>?`).bind(now+QUEUE_MS,now+LEASE_MS,body.sessionId,identity.uid,now).run();
   if(!renewed.meta?.changes)throw failure(429,'Откройте онлайн-бои из лобби и дождитесь свободного места.');
   return json({enabled:true,admitted:true,limit,position:0,retryAfterMs:RETRY_MS,leaseMs:LEASE_MS});
  }
  return json(await claimAdmission(env.DB,identity.uid,body.sessionId,limit,now));
 }catch(error){return json({error:error.status?error.message:'Вход в новые бои временно недоступен.',code:'admission_required',retryable:true},error.status??503);}
}
