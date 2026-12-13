import {academyIntegrityHash} from './academy-integrity';

// Revisions of the working snapshot are not match results. Keep their exact
// originals in object storage once no current manifest needs them, instead of
// growing D1 by another full checkpoint on every simulation quantum.
const INTERNAL_KINDS=['academy-task-data','active-match-data','match-result-data','player-profile-data'];
const stores=new WeakMap();
const MAX_ROWS=128,MAX_BYTES=4*1024*1024,MAX_ROW_BYTES=256*1024,GRACE_MS=5*60*1000;
const encoder=new TextEncoder();
const size=text=>encoder.encode(text).length;
const fail=()=>{throw Object.assign(new Error('Не удалось проверить архив сохранения Академии. Исходные данные не изменены.'),{status:503,code:'ACADEMY_COLD_STORAGE_INTEGRITY'});};
const validOwner=uid=>typeof uid==='string'&&uid.length>0&&uid.length<=256;
const rowIdentity=(row,uid,kind,id)=>row?.uid===uid&&row.kind===kind&&row.id===id&&typeof row.payload==='string'&&Number.isSafeInteger(row.seq)&&row.seq>0&&Number.isFinite(row.created_at)&&Number.isFinite(row.archived_at);
const keyFor=async(uid,kind,id)=>`academy-history/v1/${encodeURIComponent(uid)}/${kind}/${await academyIntegrityHash(id)}`;

/** Server dispatch supplies its actual binding; request JSON cannot set it. */
export function registerAcademyArchiveStorage(db,bucket){
 if(db&&typeof db==='object'&&bucket&&typeof bucket.get==='function'&&typeof bucket.put==='function')stores.set(db,bucket);
}

async function readObject(bucket,key){
 const object=await bucket.get(key);if(!object)return null;
 if(object.size>MAX_ROW_BYTES)fail();
 const text=await object.text();if(size(text)>MAX_ROW_BYTES)fail();
 let saved;try{saved=JSON.parse(text);}catch{fail();}
 if(saved?.schema!==1||typeof saved.digest!=='string'||await academyIntegrityHash(saved.row)!==saved.digest)fail();
 return saved;
}

/** Old immutable manifests remain readable after their hot copies move to R2. */
export async function readArchivedAcademyChunk(db,uid,kind,id){
 const bucket=stores.get(db);
 if(!bucket||!validOwner(uid)||!INTERNAL_KINDS.includes(kind)||typeof id!=='string')return null;
 const saved=await readObject(bucket,await keyFor(uid,kind,id));if(!saved)return null;
 if(!rowIdentity(saved.row,uid,kind,id))fail();
 return saved.row.payload;
}

async function preserveRow(bucket,uid,row){
 const original={seq:row.seq,uid,kind:row.kind,id:row.id,payload:row.payload,created_at:row.created_at,archived_at:row.archived_at};
 if(!rowIdentity(original,uid,row.kind,row.id))fail();
 const digest=await academyIntegrityHash(original),key=await keyFor(uid,row.kind,row.id);
 const text=JSON.stringify({schema:1,digest,row:original});if(size(text)>MAX_ROW_BYTES)fail();
 // Conditional creation makes retry/concurrent recovery safe. A pre-existing
 // key must contain this same original; a mismatch never authorizes deletion.
 await bucket.put(key,text,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});
 let saved=await readObject(bucket,key);
 if(!saved||!rowIdentity(saved.row,uid,row.kind,row.id)||saved.row.payload!==original.payload)fail();
 if(saved.digest!==digest){
  // Content-addressed state can return to an earlier value after restore. Its
  // D1 row then has a new seq/timestamps. Keep that exact new occurrence too;
  // the stable address still resolves to the same immutable payload bytes.
  const occurrenceKey=`${key}/rows/${row.seq}-${digest}`;
  await bucket.put(occurrenceKey,text,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});
  saved=await readObject(bucket,occurrenceKey);
 }
 if(!saved||saved.digest!==digest||JSON.stringify(saved.row)!==JSON.stringify(original))fail();
}

/** One bounded, account-scoped maintenance pass. It works even when no new D1
 * row fits: verified R2 copies are written first, then a version-guarded DELETE
 * releases obsolete working revisions. No result, replay, policy proof, message
 * or migration backup is deleted. A concurrent account save cancels deletion. */
export async function recoverAcademyStorage(db,uid,bucket,now,{limit=MAX_ROWS}={}){
 if(!validOwner(uid)||!Number.isFinite(now)||!Number.isSafeInteger(limit)||limit<1||limit>MAX_ROWS)throw Object.assign(Error('Некорректный запрос восстановления хранилища.'),{status:400});
 if(!bucket?.get||!bucket?.put)return {moved:0,freedBytes:0,reason:'storage-unavailable'};
 registerAcademyArchiveStorage(db,bucket);
 const account=await db.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').bind(uid).first();
 if(!account)return {moved:0,freedBytes:0,reason:'no-account'};
 let state;try{state=JSON.parse(account.payload);}catch{fail();}
 const manifest=state?._academyStorage;
 if(!manifest)return {moved:0,freedBytes:0,reason:'legacy-account'};
 if(manifest.schema!==2||!Array.isArray(manifest.entities)||manifest.entities.length>1000||manifest.hash!==await academyIntegrityHash({schema:manifest.schema,entities:manifest.entities,backup:manifest.backup}))fail();
 const active=[];let activeBytes=0;
 for(const ref of [...manifest.entities,manifest.backup]){
  if(!ref||typeof ref.kind!=='string'||typeof ref.id!=='string'||!Number.isSafeInteger(ref.chunks)||ref.chunks<1||ref.chunks>256)fail();
  if(!Number.isSafeInteger(ref.byteLength)||ref.byteLength<1||ref.byteLength>8*1024*1024)fail();
  if(ref!==manifest.backup){activeBytes+=ref.byteLength;if(activeBytes>8*1024*1024)fail();}
  for(let i=0;i<ref.chunks;i++)active.push(`${ref.kind}|${ref.id}:${i}`);
 }
 const selected=[];let total=0;
 // Exact-kind queries use the existing (uid,kind,seq) index. A combined IN plus
 // ORDER BY seq instead scans every replay frame in a long-lived account.
 for(const kind of INTERNAL_KINDS){
  if(selected.length>=limit||total>=MAX_BYTES)break;
  const rows=(await db.prepare(`SELECT seq,kind,id,payload,created_at,archived_at FROM academy_history
   WHERE uid=? AND kind=? AND archived_at<=?
   AND (kind||'|'||id) NOT IN (SELECT value FROM json_each(?)) ORDER BY seq LIMIT ?`)
   .bind(uid,kind,now-GRACE_MS,JSON.stringify(active),limit-selected.length).all()).results??[];
  let capped=false;
  for(const row of rows){const bytes=size(row.payload);if(total+bytes>MAX_BYTES){capped=true;break;}selected.push(row);total+=bytes;}
  if(capped)break;
 }
 if(!selected.length)return {moved:0,freedBytes:0,reason:'nothing-obsolete'};
 // Bound simultaneous transfers and retain every source if any verification
 // fails. Already-created immutable objects are harmless on the next retry.
 for(let offset=0;offset<selected.length;offset+=8)await Promise.all(selected.slice(offset,offset+8).map(row=>preserveRow(bucket,uid,row)));
 const result=await db.prepare(`DELETE FROM academy_history WHERE uid=? AND seq IN (SELECT value FROM json_each(?))
  AND kind IN (SELECT value FROM json_each(?))
  AND EXISTS(SELECT 1 FROM academy_accounts WHERE uid=? AND version=? AND payload=?)`)
  .bind(uid,JSON.stringify(selected.map(row=>row.seq)),JSON.stringify(INTERNAL_KINDS),uid,account.version,account.payload).run();
 const moved=Number(result?.meta?.changes??0);
 return {moved,freedBytes:moved===selected.length?total:0,reason:moved?'archived':'account-changed'};
}


// Only a database capacity rejection is safe to retry. Network/unknown outcomes
// and provider calls are never replayed by this helper.
export function isAcademyStorageCapacityError(error){
 let current=error;
 for(let depth=0;current&&depth<4;depth++,current=current.cause){
  if(current.code==='SQLITE_FULL'||/\bSQLITE_FULL\b|database or disk is full|Exceeded maximum DB size/i.test(String(current.message??'')))return true;
 }
 return false;
}
const recoveryFlights=new WeakMap();
export async function writeWithAcademyStorageRecovery(db,uid,write){
 try{return await write();}catch(error){
  if(!isAcademyStorageCapacityError(error)||!stores.get(db))throw error;
  let flights=recoveryFlights.get(db);if(!flights){flights=new Map();recoveryFlights.set(db,flights);}
  let recovery=flights.get(uid);
  if(!recovery){
   recovery=recoverAcademyStorage(db,uid,stores.get(db),Date.now(),{limit:128}).finally(()=>{if(flights.get(uid)===recovery)flights.delete(uid);});
   flights.set(uid,recovery);
  }
  const result=await recovery;
  if(!result.moved)throw error;
  // Atomic transaction/CAS is reconstructed by the caller, with the original
  // identity and version. Never rerun an entire chat or an AI request.
  return write();
 }
}
