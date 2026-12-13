import {writeWithAcademyStorageRecovery} from './academy-storage-recovery.mjs';
import { MAX_REPORT_BYTES, REPORT_STORAGE_KEY, reportByteLength } from '../shared/report-schema.mjs';

const MAX_STORED_BYTES = 1800000;
const fail = message => { throw Object.assign(new Error(message), { status: 503 }); };
const encode64 = bytes => {
 let result = ''; for (let i = 0; i < bytes.length; i += 16384) result += String.fromCharCode(...bytes.subarray(i, i + 16384));
 return btoa(result);
};
const decode64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
async function consume(stream, limit) {
 const reader = stream.getReader(), chunks = []; let length = 0;
 try {
  for (;;) {
   const { done, value } = await reader.read(); if (done) break;
   length += value.byteLength;
   if (length > limit) { await reader.cancel(); fail('Архив отчёта превышает допустимый размер.'); }
   chunks.push(value);
  }
 } finally { reader.releaseLock(); }
 const bytes = new Uint8Array(length); let offset = 0;
 for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
 return bytes;
}
function projection(report) {
 const keys = ['id', 'battleMode', 'title', 'side', 'count', 'finishedAt', 'durationSeconds', 'experienceRevision', 'difficulty', 'mapIds', 'battle', 'outcome', 'reviewSubjectsRevision', 'reviewSubjects'];
 const result = Object.fromEntries(keys.filter(key => report[key] !== undefined).map(key => [key, report[key]]));
 if (report.tactical) result.tactical = {
  reviewSubjectsRevision: report.tactical.reviewSubjectsRevision,
  reviewSubjects: report.tactical.reviewSubjects,
  ...(report.tactical.investigation ? { investigation: { revision: report.tactical.investigation.revision } } : {}),
 };
 if (report.brigadeInvestigation) result.brigadeInvestigation = { revision: report.brigadeInvestigation.revision };
 return result;
}
/** Compression is lossless; the projection is only an index for SQL. Every
 * full report reader must call decodeStoredReport before using its evidence. */
export async function encodeStoredReport(report) {
 const raw = JSON.stringify(report), bytes = new TextEncoder().encode(raw);
 if (bytes.length > MAX_REPORT_BYTES) throw Object.assign(new Error('Отчёт превышает допустимый размер 16 МБ.'), { status: 413 });
 if (bytes.length <= 200000) return raw;
 const compressed = await consume(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip')), MAX_STORED_BYTES);
 const serialized = JSON.stringify({ ...projection(report), [REPORT_STORAGE_KEY]: { revision: 1, encoding: 'gzip-base64', bytes: bytes.length, data: encode64(compressed) } });
 if (reportByteLength(serialized) > MAX_STORED_BYTES) throw Object.assign(new Error('Архив отчёта не поместился в серверное хранилище. Исходные материалы не изменены.'), { status: 413 });
 return serialized;
}
export async function decodeStoredReport(value) {
 const stored = typeof value === 'string' ? JSON.parse(value) : value, envelope = stored?.[REPORT_STORAGE_KEY];
 if (!envelope) return stored;
 if (envelope.revision !== 1 || envelope.encoding !== 'gzip-base64' || !Number.isSafeInteger(envelope.bytes) || envelope.bytes < 1 || envelope.bytes > MAX_REPORT_BYTES || typeof envelope.data !== 'string' || envelope.data.length > MAX_STORED_BYTES) fail('Не удалось прочитать архив отчёта.');
 try {
  const bytes = await consume(new Blob([decode64(envelope.data)]).stream().pipeThrough(new DecompressionStream('gzip')), MAX_REPORT_BYTES);
  if (bytes.length !== envelope.bytes) fail('Архив отчёта неполон.');
  const report = JSON.parse(new TextDecoder().decode(bytes));
  if (report.id !== stored.id || report.count !== stored.count || report.side !== stored.side) fail('Архив отчёта не соответствует записи.');
  return report;
 } catch (error) { if (error?.status) throw error; fail('Не удалось прочитать архив отчёта.'); }
}
/** Reusing an old chat snapshot must not erase subsequently recovered evidence. */
function mergeEvidence(previous,incoming){
 if(incoming==null)return previous;
 if(previous==null)return incoming;
 const priorRevision=Number.isSafeInteger(previous?.revision)?previous.revision:0,nextRevision=Number.isSafeInteger(incoming?.revision)?incoming.revision:0;
 if(priorRevision!==nextRevision)return nextRevision>priorRevision?incoming:previous;
 if(Array.isArray(previous)&&Array.isArray(incoming)){
  if([...previous,...incoming].every(item=>typeof item==='string'))return [...new Set([...previous,...incoming])];
  if([...previous,...incoming].every(item=>item&&typeof item.id==='string')){
   const byId=new Map(previous.map(item=>[item.id,item]));
   for(const item of incoming)byId.set(item.id,mergeEvidence(byId.get(item.id),item));
   return [...byId.values()];
  }
  return incoming.length>=previous.length?incoming:previous;
 }
 if(typeof previous==='object'&&typeof incoming==='object'&&!Array.isArray(previous)&&!Array.isArray(incoming)){
  const result={...incoming};for(const key of Object.keys(previous))result[key]=mergeEvidence(previous[key],incoming[key]);return result;
 }
 return incoming;
}
export function mergeReportEvidence(previous, incoming, preserveFinishedAt = false) {
 if (!previous) return incoming;
 const merged = { ...incoming };
 // A missing field in an old tab is not a deletion request. Explicit newer
 // evidence revisions may replace old findings; older/sparser copies may not.
 for (const key of ['strengthTimeline','operationAnalysis','terrainEvidence','tacticalExecution','brigadeInvestigation','enemyDebrief','tactical','enemyTactical','skillChecks','tacticalObservations'])
  if(previous[key]!=null)merged[key]=mergeEvidence(previous[key],incoming[key]);
 // Provenance identifies the behavior actually used in this battle. Combining
 // different policy fingerprints would manufacture a proof that never existed.
 if(previous.behaviorProvenance){
  merged.behaviorProvenance={...previous.behaviorProvenance,...incoming.behaviorProvenance};
  for(const [commander,prior] of Object.entries(previous.behaviorProvenance)){
   const next=incoming.behaviorProvenance?.[commander];if(!next)continue;
   for(const field of ['version','at','rulesVersion','difficulty','trainedDifficulty','baselineFingerprint','policyFingerprint','tacticalFingerprint','executionFingerprint','projected'])
    if(prior[field]!==undefined&&next[field]!==undefined&&prior[field]!==next[field])throw Object.assign(new Error('Версия поведения не соответствует уже сохранённой записи боя.'),{status:409,code:'REPORT_EVIDENCE_CONFLICT',field:'report.behaviorProvenance',retryable:false});
   merged.behaviorProvenance[commander]=mergeEvidence(prior,next);
  }
 }
 if(previous.comparisonContexts&&incoming.comparisonContexts==null)merged.comparisonContexts=previous.comparisonContexts;
 if ((previous.tactical?.reviewSubjectsRevision ?? 0) > (incoming.tactical?.reviewSubjectsRevision ?? 0)) {
  merged.tactical = previous.tactical; merged.enemyTactical = previous.enemyTactical;
 }
 if ((previous.reviewSubjectsRevision ?? 0) > (incoming.reviewSubjectsRevision ?? 0)) {
  merged.reviewSubjectsRevision = previous.reviewSubjectsRevision; merged.reviewSubjects = previous.reviewSubjects;
 }
 if (preserveFinishedAt && previous.finishedAt != null) merged.finishedAt = previous.finishedAt;
 return merged;
}
/** Optimistic writes retain concurrent enrichments and separately stored notes.
 * The previous payload in the predicate prevents a stale snapshot overwriting a
 * simultaneous replay upgrade; retries merge against the newly committed row. */
export async function saveStoredReport(db, uid, report, kind, now = Date.now()) {
 const staff = kind === 'staff', table = staff ? 'brigade_reports' : 'enemy_battle_reports';
 for (let attempt = 0; attempt < 4; attempt++) {
  const previous = await db.prepare(`SELECT payload${staff ? ',notes' : ''} FROM ${table} WHERE uid=? AND id=?`).bind(uid, report.id).first();
  const decoded = previous ? await decodeStoredReport(previous.payload) : null;
  // Evidence can be enriched, but this id must never be reused for another battle.
  if (decoded) for (const field of ['count','side','battleMode']) {
   if (decoded[field] !== undefined && report[field] !== undefined && decoded[field] !== report[field])
    throw Object.assign(new Error('Идентификатор отчёта уже принадлежит другому бою. Исходный отчёт сохранён.'),{status:409,code:'REPORT_ID_CONFLICT',field:'report.'+field,retryable:false});
  }
  if (decoded?.battle && report.battle) for (const field of ['id','mapId','mode','side','outcome']) {
   if ((field!=='outcome'||decoded.battle[field]!==undefined)&&decoded.battle[field] !== report.battle[field])
    throw Object.assign(new Error('Запись боя не соответствует сохранённому отчёту.'),{status:409,code:'REPORT_ID_CONFLICT',field:'report.battle.'+field,retryable:false});
  }
  const outcomes=['ПОБЕДА','ПОРАЖЕНИЕ','НИЧЬЯ','БОЙ ПРЕРВАН'];
  if(decoded&&decoded.count!==1&&outcomes.includes(decoded.title)&&outcomes.includes(report.title)&&decoded.title!==report.title)
   throw Object.assign(new Error('Сохранённый исход боя нельзя изменить дополнением отчёта.'),{status:409,code:'REPORT_ID_CONFLICT',field:'report.title',retryable:false});
  const merged = mergeReportEvidence(decoded, report, staff);
  const payload = await encodeStoredReport(staff ? { ...merged, notes: undefined } : merged);
  const statement = staff
   ? db.prepare("INSERT INTO brigade_reports(uid,id,payload,notes,updated_at) VALUES (?,?,?,'[]',?) ON CONFLICT(uid,id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at WHERE brigade_reports.payload=?")
   : db.prepare('INSERT INTO enemy_battle_reports(uid,id,payload,finished_at) VALUES (?,?,?,?) ON CONFLICT(uid,id) DO UPDATE SET payload=excluded.payload,finished_at=excluded.finished_at WHERE enemy_battle_reports.payload=?');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload))),b=>b.toString(16).padStart(2,'0')).join('');
  // The retired Military Police service no longer opens cases from reports.
  const consumers=['memory','registry'];
  // The intent to update every projection commits with the report. A crash
  // after this transaction cannot permanently strand a secondary consumer.
  const results=await writeWithAcademyStorageRecovery(db,uid,()=>db.batch([
   statement.bind(uid, report.id, payload, staff ? now : merged.finishedAt, previous?.payload ?? null),
   ...consumers.map(consumer=>db.prepare(`INSERT INTO report_projection_outbox(uid,kind,report_id,consumer,source_hash,state,updated_at)
    SELECT ?,?,?,?,?,'pending',? WHERE EXISTS(SELECT 1 FROM ${table} WHERE uid=? AND id=? AND payload=?)
    ON CONFLICT(uid,kind,report_id,consumer) DO UPDATE SET source_hash=excluded.source_hash,state='pending',attempts=0,next_attempt_at=0,updated_at=excluded.updated_at,error_code=NULL
    WHERE report_projection_outbox.source_hash<>excluded.source_hash`).bind(uid,staff?'staff':'enemy',report.id,consumer,hash,now,uid,report.id,payload)),
  ]));
  const result=results[0];
  if (result.meta?.changes !== 0) return { report: merged, notes: previous?.notes ? JSON.parse(previous.notes) : [] };
 }
 throw Object.assign(new Error('Отчёт обновлён параллельно. Повторите сохранение.'), { status: 409, code: 'REPORT_REVISION_CONFLICT', field: 'report', retryable: true });
}
