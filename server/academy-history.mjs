import {writeWithAcademyStorageRecovery} from './academy-storage-recovery.mjs';
import {institutionMessageVisible} from '../src/game/academy/communication';
import {extractAcademyVisuals} from './academy-visual';
import {compactTournamentEvidence,hydrateTournamentEvidence} from './academy-tournament-history';
// Durable account-owned Academy history. Compaction and the account CAS share
// one transaction, so a stale request can neither erase nor fabricate history.
import {prepareAcademyEntities,hydrateAcademyEntities,readAcademyMigrationBackup} from './academy-entities.mjs';
export {hydrateAcademyEntities,readAcademyMigrationBackup} from './academy-entities.mjs';
import {developmentStatements} from './development-registry';
import {snapshotProgramResults} from '../src/game/academy/programs';
export const ACADEMY_CHAT_BYTES = 16 * 1024;
export const ACADEMY_ACCOUNT_BYTES = 1_800_000;
const encoder = new TextEncoder();
const bytes = value => encoder.encode(typeof value === 'string' ? value : JSON.stringify(value)).byteLength;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const finished = job => job.state === 'done' || job.state === 'failed';
const institutions = ['staff', 'service', 'academy'];
// A restored season keeps its gameplay identity, but a later archive snapshot
// must not collide with the immutable snapshot from before restoration.
const evaluationArchiveId = (field, job) => {
  if (field !== 'tournaments' || job.archiveSnapshotId === undefined) return `${field}:${job.id}`;
  if (typeof job.archiveSnapshotId !== 'string' || !job.archiveSnapshotId.startsWith(`tournaments:${job.id}:`) || job.archiveSnapshotId.length > 1000)
    fail(500, 'Некорректная ссылка на снимок чемпионата. История не изменена.');
  return job.archiveSnapshotId;
};

/** Pure: keep live work and every policy/lesson/rollback receipt intact. */
export function prepareAcademyArchive(input) {
  const state = structuredClone(input), entries = [], protectedIds = new Set();
  extractAcademyVisuals(state,entries);
  compactTournamentEvidence(state,entries,bytes(state)>ACADEMY_ACCOUNT_BYTES*.82);
  snapshotProgramResults(state);
  const totalCareer = e => {
      state.careerArchive ??= {};
      const t = state.careerArchive[e.commander] ??= {played:0,wins:0,losses:0,draws:0,unknown:0,tournament:0,battalion:0,brigade:0,lossesOfTroops:0,victorySeconds:0,timedWins:0,errors:0,mistakes:{}};
      t.playerMeetings ??= {battles:0,playerWins:0,commanderWins:0,draws:0};
      if(e.mode==='battalion'){t.playerMeetings.battles++;if(e.outcome==='victory')t.playerMeetings.commanderWins++;else if(e.outcome==='defeat')t.playerMeetings.playerWins++;else if(e.outcome==='draw')t.playerMeetings.draws++;}
      t.played++; t[e.mode]++;
      if (e.outcome === 'victory') t.wins++; else if (e.outcome === 'defeat') t.losses++; else if (e.outcome === 'draw') t.draws++; else t.unknown++;
      t.lossesOfTroops += e.losses ?? 0; t.errors += e.errors ?? 0;
      if (e.outcome === 'victory' && Number.isFinite(e.seconds) && e.seconds >= 0) { t.victorySeconds += e.seconds; t.timedWins++; }
      for (const kind of e.observations ?? []) t.mistakes[kind] = (t.mistakes[kind] ?? 0) + 1;
  };
  const add = (kind, item, id = item.id) => {entries.push({ kind, id, at: item.finishedAt ?? item.at ?? 0, payload: item });if(kind==='career')totalCareer(item);};
  const prune = (items, complete, keep, kind, id) => {
    const latest = new Set(items.map((item, index) => ({ item, index }))
      .filter(({ item }) => complete(item))
      .sort((a, b) => (b.item.finishedAt ?? b.item.at ?? 0) - (a.item.finishedAt ?? a.item.at ?? 0) || b.index - a.index)
      .slice(0, keep).map(({ index }) => index));
    return items.filter((item, index) => {
      if (!complete(item) || latest.has(index)) return true;
      add(kind, item, id?.(item)); return false;
    });
  };
  // The live dossier is bounded; full originals remain append-only in D1. Totals
  // are accumulated only when moving a unique event out of the active profile.
  if (state.careerEvents) {
    state.careerEvents = [...new Map(state.careerEvents.map(e => [e.id, e])).values()];
    // Keep sufficient current-policy observations live for open programmes and
    // case monitoring. A later compaction must not turn confirmed transfer into
    // 'never observed' or erase a recorded recurrence.
    const buckets = new Map();
    for (const e of [...state.careerEvents].sort((a,b)=>b.at-a.at)) {
      const p=e.behaviorProvenance, v=[...(state.commanders?.[e.commander]?.versions?.exam??[])].reverse().find(v=>!v.revokedAt);
      if (!p || !v || p.mixed || p.projected || p.version!==v.version || p.rulesVersion!==v.rulesVersion) continue;
      for (const check of e.skillChecks??[]) {
        if(!check.eligible||!check.evidenceIds?.length)continue;
        const key=`${e.commander}:${p.version}:${e.mode}:${check.kind}:${check.recurrence}`, count=buckets.get(key)??0;
        if(count<(check.recurrence?1:2)){protectedIds.add(e.id);buckets.set(key,count+1);}
      }
    }
    state.careerEvents = prune(state.careerEvents, e => !protectedIds.has(e.id), 720, 'career');

  }
  if (state.playerTrainingEvidence) {
    state.playerTrainingEvidence = [...new Map(state.playerTrainingEvidence.map(e => [e.id, e])).values()];
    state.playerTrainingEvidence = prune(state.playerTrainingEvidence, () => true, 60, 'player-training');
  }
  if(state.playerGames)state.playerGames=prune(state.playerGames,r=>r.status!=='active',20,'player-game');
  state.jobs = prune(state.jobs, finished, 200, 'job');
  state.actions = prune(state.actions, action => action.status !== 'pending', 50, 'action');
  // Evaluation rows contain whole fixed corpora; retain recent results in the
  // active profile and archive earlier originals without reducing live work.
  for (const field of ['benchmarks', 'tournaments']) if (state[field]) {
    state[field] = prune(state[field], job => job.status === 'done' || job.status === 'failed' || job.status==='archived', 3, 'job', job => evaluationArchiveId(field,job));
  }
  const pendingIds = new Set(state.actions.filter(action => action.status === 'pending').map(action => action.id));
  for (const institution of institutions) {
    const messages = state.chats[institution], retained = new Set();
    // Retired institutions may have no saved conversation at all.
    if (!Array.isArray(messages)) continue;
    let used = 2, internalUsed = 0, internalCount = 0, visibleCount = 0;
    // In-flight model calls retain their user text regardless of normal budget.
    for (let i = 0; i < messages.length; i++) if (pendingIds.has(messages[i].actionId) || pendingIds.has(messages[i].id?.replace(/-user$/, ''))) {
      retained.add(i); used += bytes(messages[i]) + 1;
    }
    for (let i = messages.length - 1; i >= 0; i--) {
      if (retained.has(i)) continue;
      const size = bytes(messages[i]) + 1;
      // Internal progress has a separate small allowance: it must never evict
      // the player's conversation. Originals still go to the same atomic archive.
      if(!institutionMessageVisible(state,institution,messages[i])){
        if(internalUsed+size<=8192&&internalCount<8){retained.add(i);internalUsed+=size;internalCount++;}
        continue;
      }
      if ((used + size <= ACADEMY_CHAT_BYTES && visibleCount < 200) || visibleCount === 0) { retained.add(i); used += size; visibleCount++; }
      else break;
    }
    state.chats[institution] = messages.filter((item, i) => {
      if (retained.has(i)) return true;
      add(`chat:${institution}`, item); return false;
    });
  }
  // Entry counts alone cannot bound full trial evidence. Reduce only completed
  // material if the account approaches its byte budget; originals stay in the
  // same transaction's archive. Never discard an active checkpoint or policy.
  const target = Math.floor(ACADEMY_ACCOUNT_BYTES * .82);
  let remaining = bytes(state);
  // Rejected proofs were copied into every commander's dossier and were never
  // eligible for compaction. Keep the verdict and experiment fingerprint live
  // (so rejected policies cannot be retried), archive only the bulky proof.
  // Older proofs may predate fingerprints. They cannot exclude a concrete
  // policy today, but still need an exact durable archive and a current-rules
  // verdict. Requiring a fingerprint stranded these accounts at the byte cap.
  // Current/rollback policies and every active verification stay untouched.
  const compactRejections = includeRecent => {
   for (const [commander, officer] of Object.entries(state.commanders ?? {})) {
    const rejections = officer.rejected ?? [], start=includeRecent?Math.max(0,rejections.length-2):0, end=includeRecent?rejections.length:Math.max(0,rejections.length-2);
    for (let index = start; index < end && remaining > target; index++) {
      const rejection = rejections[index], proof = rejection.verification;
      if (!proof) continue;
      let experiment = rejection.experiment;
      if (!experiment && proof.target?.kind && proof.training?.before?.task?.policyFingerprint && proof.training?.after?.task?.policyFingerprint) {
        experiment = {difficulty:'exam',kind:proof.target.kind,rulesVersion:proof.rulesVersion,baseline:proof.training.before.task.policyFingerprint,policyFingerprint:proof.training.after.task.policyFingerprint};
      }
      const id = `rejection:${commander}:${index}:${rejection.at}:${rejection.lessonId}`;
      add('rejection', {...rejection,commander}, id);
      const before = bytes(rejection);
      rejections[index] = {...rejection,...(experiment?{experiment}:{}),verificationRef:id,
        verificationSummary:{rulesVersion:proof.rulesVersion,accepted:proof.accepted,reason:proof.reason}};
      delete rejections[index].verification;
      remaining -= before - bytes(rejections[index]);
    }
   }
  };
  compactRejections(false);
  const trim = (field, eligible, kind, id) => {
    if (!state[field] || remaining <= target) return;
    const remove = new Set();
    const candidates = state[field].map((item,index)=>({item,index})).filter(({item})=>eligible(item)).sort((a,b)=>(a.item.finishedAt??a.item.at??0)-(b.item.finishedAt??b.item.at??0)||a.index-b.index);
    for(const {item,index} of candidates){if(remaining<=target)break;remove.add(index);add(kind,item,id?.(item));remaining-=bytes(item)+1;}
    state[field]=state[field].filter((_,index)=>!remove.has(index));
    remaining=bytes(state);
  };
  trim('playerGames',r=>r.status!=='active','player-game');
  trim('jobs',finished,'job');
  for(const field of ['benchmarks','tournaments'])trim(field,j=>j.status==='done'||j.status==='failed'||j.status==='archived','job',j=>evaluationArchiveId(field,j));
  trim('careerEvents',e=>!protectedIds.has(e.id),'career');
  trim('actions',a=>a.status!=='pending','action');
  // Normally retain each commander's two newest proofs for immediate review.
  // They are still completed evidence: under pressure keep their exact archive
  // and verdict instead of blocking a live battle or raising the storage cap.
  compactRejections(true);
  return { state, entries };
}

function archiveChunks(entries) {
  const chunks = []; let chunk = [], size = 0;
  for (const entry of entries) {
    const row = { ...entry, payload: JSON.stringify(entry.payload) }, length = bytes(row);
    if (length > ACADEMY_ACCOUNT_BYTES) fail(413, 'Материал Академии слишком велик для сохранения. Исходная история не изменена.');
    if (chunk.length && (chunk.length >= 40 || size + length > 128 * 1024)) { chunks.push(chunk); chunk = []; size = 0; }
    chunk.push(row); size += length;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
}

/** Returns the saved next version; never mutates the caller on conflict/failure. */
export async function archiveAcademyState(db, uid, input, now, options = {}) {
  const persist=write=>options.recoverStorage===false?write():writeWithAcademyStorageRecovery(db,uid,write);
  if (typeof uid !== 'string' || !uid || !Number.isSafeInteger(input.version) || input.version < 0 || !Number.isFinite(now)) fail(500, 'Некорректное состояние Академии.');
  if(input._academyStorage)input=await hydrateAcademyEntities(db,uid,input);
  // Reports can be delivered again after their compact active receipt expired.
  // Suppress archived identities before accumulation, including across accounts.
  let source = input;
  const ids = [...(input.careerEvents ?? []), ...(input.playerTrainingEvidence ?? [])].map(e => e.id);
  if (ids.length) {
    const rows = (await db.prepare("SELECT kind,id FROM academy_history WHERE uid=? AND kind IN ('career','player-training') AND id IN (SELECT value FROM json_each(?))").bind(uid, JSON.stringify(ids)).all()).results ?? [];
    if (rows.length) {
      const seen = new Set(rows.map(r => `${r.kind}:${r.id}`));
      source = { ...input, careerEvents: input.careerEvents?.filter(e => !seen.has(`career:${e.id}`)), playerTrainingEvidence: input.playerTrainingEvidence?.filter(e => !seen.has(`player-training:${e.id}`)) };
    }
  }
  const version = input.version, { state, entries } = prepareAcademyArchive(source);
  const previousRow=await db.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').bind(uid).first();
  if((previousRow?.version??0)!==version)fail(409, 'Академия обновилась. Повторите действие после загрузки.');
  state.version = version + 1;
  const previousStored=previousRow?{...JSON.parse(previousRow.payload),version:previousRow.version}:null;
  // An explicitly restored legacy row must remain readable while requests from
  // the new Worker drain before rollback. Only the dedicated clear operation
  // can release this latch; omission by a caller cannot silently remigrate it.
  if(previousStored?._academyStorageCompatibility==='legacy-v1')state._academyStorageCompatibility='legacy-v1';
  const split=state._academyStorageCompatibility==='legacy-v1'?{state,entries:[]}:prepareAcademyEntities(state,previousStored,now);
  entries.push(...split.entries);
  const payload = JSON.stringify(split.state);
  if (bytes(payload) > ACADEMY_ACCOUNT_BYTES) fail(413, 'Профиль Академии достиг предела активных материалов. Уроки, версии поведения и история сохранены; новое действие не применено.');
  const write = version === 0
    ? db.prepare('INSERT OR IGNORE INTO academy_accounts(uid,payload,version,updated_at) VALUES (?,?,1,?)').bind(uid, payload, now)
    : db.prepare('UPDATE academy_accounts SET payload=?,version=version+1,updated_at=? WHERE uid=? AND version=?').bind(payload, now, uid, version);
  const development=await developmentStatements(db,uid,input,version,now);
  let result;
  if (entries.length || development.length) {
    const guard = version === 0 ? 'NOT EXISTS(SELECT 1 FROM academy_accounts WHERE uid=?)' : 'EXISTS(SELECT 1 FROM academy_accounts WHERE uid=? AND version=?)';
    const archive = archiveChunks(entries).map(chunk => db.prepare(`INSERT OR IGNORE INTO academy_history(uid,kind,id,payload,created_at,archived_at)
      SELECT ?,json_extract(value,'$.kind'),json_extract(value,'$.id'),json_extract(value,'$.payload'),json_extract(value,'$.at'),?
      FROM json_each(?) WHERE ${guard}`).bind(uid, now, JSON.stringify(chunk), uid, ...(version === 0 ? [] : [version])));
    // Archives precede the CAS while its expected version still holds. D1 batch
    // is transactional; any storage error rolls back both archive and account.
    const results = await persist(()=>db.batch([...archive,...development, write])); result = results.at(-1);
  } else result = await persist(()=>write.run());
  if (!result?.meta?.changes) fail(409, 'Академия обновилась. Повторите действие после загрузки.');
  return state;
}

/** Archived receipts still prevent duplicate commands after active compaction. */
export async function hasAcademyAction(db, uid, id) {
  return !!await db.prepare("SELECT id FROM academy_history WHERE uid=? AND kind='action' AND id=?").bind(uid, id).first();
}

export async function readAcademyHistory(db, uid, options = {}) {
  const kinds = ['staff', 'service', 'academy', 'action', 'job', 'lesson', 'behavior', 'rejection', 'career', 'player-training', 'tournament-bout'];
  if (options.kind !== undefined && !kinds.includes(options.kind)) fail(400, 'Выберите историю институции или проверок.');
  const before = options.before === undefined ? Number.MAX_SAFE_INTEGER : Number(options.before), limit = options.limit ?? 30;
  if (!Number.isSafeInteger(before) || before < 1 || (options.before !== undefined && !/^\d+$/.test(options.before)) || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) fail(400, 'Неверная страница истории.');
  if (options.commander !== undefined && !/^(friendly|enemy):[0-8]$/.test(options.commander)) fail(400, 'Выберите комбата из реестра.');
  const kind = institutions.includes(options.kind) ? `chat:${options.kind}` : options.kind;
  const query = `SELECT seq,kind,id,created_at,payload FROM academy_history WHERE uid=? AND seq<? AND kind NOT IN ('academy-task-data','active-match-data','match-result-data','player-profile-data','storage-backup')${kind ? ' AND kind=?' : ''}${options.commander ? " AND json_extract(payload,'$.commander')=?" : ''} ORDER BY seq DESC LIMIT ?`;
  const rows = (await db.prepare(query).bind(uid, before, ...(kind ? [kind] : []), ...(options.commander ? [options.commander] : []), limit + 1).all()).results ?? [];
  const page = rows.slice(0, limit);
  const result = page.map(row => ({ cursor: String(row.seq), kind: row.kind, id: row.id, at: row.created_at, payload: JSON.parse(row.payload) }));
  await hydrateTournamentEvidence(db,uid,{tournaments:result.filter(e=>e.kind==='job'&&e.id.startsWith('tournaments:')).map(e=>e.payload)});
  return { entries: result, next: rows.length > limit ? String(page.at(-1).seq) : null };
}

export {readAcademyState} from './academy-read.mjs';

/** Explicit compatibility rollback, retaining every archive and current result.
 * Refuse if the current complete state no longer fits the legacy row; never
 * silently restore an older backup over progress made after migration. */
export async function restoreLegacyAcademyState(db,uid,expectedVersion,now){
 const row=await db.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').bind(uid).first();
 if(!row||row.version!==expectedVersion)fail(409,'Академия обновилась. Восстановление не применено.');
 const state=await hydrateAcademyEntities(db,uid,JSON.parse(row.payload));state.version=expectedVersion+1;state._academyStorageCompatibility='legacy-v1';
 const payload=JSON.stringify(state);
 if(bytes(payload)>ACADEMY_ACCOUNT_BYTES)fail(413,'Текущее состояние больше лимита прежней версии. Откат без потери новых данных невозможен.');
 const result=await db.prepare('UPDATE academy_accounts SET payload=?,version=version+1,updated_at=? WHERE uid=? AND version=?').bind(payload,now,uid,expectedVersion).run();
 if(!result?.meta?.changes)fail(409,'Академия обновилась. Восстановление не применено.');
 return state;
}

/** Explicitly permit a later successful save to migrate a restored account again.
 * This metadata-only CAS does not overwrite or reconstruct any archived data. */
export async function clearLegacyAcademyCompatibility(db,uid,expectedVersion,now){
 const row=await db.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').bind(uid).first();
 if(!row||row.version!==expectedVersion)fail(409,'Академия обновилась. Режим совместимости не изменён.');
 const state=JSON.parse(row.payload);
 if(state._academyStorageCompatibility!=='legacy-v1')return {...state,version:row.version};
 delete state._academyStorageCompatibility;state.version=expectedVersion+1;
 const result=await db.prepare('UPDATE academy_accounts SET payload=?,version=version+1,updated_at=? WHERE uid=? AND version=?').bind(JSON.stringify(state),now,uid,expectedVersion).run();
 if(!result?.meta?.changes)fail(409,'Академия обновилась. Режим совместимости не изменён.');
 return state;
}
