import {readAcademyState} from './academy-read.mjs';
export {registerAcademyArchiveStorage} from './academy-storage-recovery.mjs';
import {buildServiceCase,addServiceExplanation,serviceReviewSubjects,archiveLegacyServiceCase,advanceServiceCase,reconstructCommanderAccount} from '../shared/service-investigations.mjs';
import {decodeStoredReport} from './report-storage.mjs';
import {createCommanderInquiry,respondToCommanderInquiry,acceptCommanderReply,correctiveDuty,assessCommanderReply} from '../shared/commander-inquiry.mjs';
import {evaluateServiceAccountability} from '../shared/service-accountability.mjs';

const serviceResponse=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const serviceFail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const battleIdValid=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(value);
const subjectIdValid=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value);
const caseIdValid=value=>typeof value==='string'&&/^(battalion|brigade):[A-Za-z0-9_-]{1,180}(?::[A-Za-z0-9_-]{1,100})?$/.test(value);
const serviceOffset=(url,key)=>{
 const raw=url.searchParams.get(key);if(raw===null)return 0;
 const value=Number(raw);if(!/^\d+$/.test(raw)||!Number.isSafeInteger(value)||value<0)serviceFail(400,'Некорректная страница списка');
 return value;
};
// Rank only lightweight archive keys. Keeping payload out of this window is
// important: a brigade replay may be several megabytes, even when its review is
// only a few kilobytes. Fetch JSON projections only after choosing a page.
const safeJson = alias => `CASE WHEN json_valid(${alias}.payload) THEN ${alias}.payload ELSE '{}' END`;
const field = (alias,path) => `json_extract(${safeJson(alias)},'$.${path}')`;
const reportCandidates=`WITH candidates AS (
 SELECT id,'battalion' AS mode,finished_at AS at,0 AS priority,'enemy' AS source FROM enemy_battle_reports WHERE uid=?
 UNION ALL
 SELECT id,CASE WHEN ${field('r','count')}=1 THEN 'battalion' ELSE 'brigade' END AS mode,
 CAST(COALESCE(${field('r','finishedAt')},updated_at) AS INTEGER) AS at,1 AS priority,'staff' AS source FROM brigade_reports r
 WHERE uid=? AND (${field('r','count')} IN (1,3,5,7,9) OR NOT json_valid(payload))
), owned_reports AS (
 SELECT *,ROW_NUMBER() OVER(PARTITION BY mode,id ORDER BY priority,at DESC) AS rn FROM candidates
)`;
const reportProjection = alias => [
 `json_valid(${alias}.payload) AS validJson`,
 ...[['reportId','id'],['battleMode','battleMode'],['count','count'],['side','side'],['difficulty','difficulty'],['finishedAt','finishedAt'],['battleType','battle.mode'],
  ['outcome','battle.outcome'],['rootOutcome','outcome'],['reviewRevision','tactical.reviewSubjectsRevision'],['rootReviewRevision','reviewSubjectsRevision']]
  .map(([name,path])=>`${field(alias,path)} AS ${name}`),
 `substr(${field(alias,'title')},1,200) AS title`,
 // The source format bounds subjects to forty; the byte cap also protects a
 // damaged legacy row from exhausting the database response or JSON parser.
 `substr(${field(alias,'tactical.reviewSubjects')},1,1000000) AS reviewSubjects`,
 `substr(${field(alias,'reviewSubjects')},1,1000000) AS rootReviewSubjects`,
 `(${field(alias,'tactical.investigation')} IS NOT NULL OR ${field(alias,'brigadeInvestigation')} IS NOT NULL) AS hasAnalysis`,
].join(',');
const jsonList = value => {
 if(value==null)return {value:[],valid:true,present:false};
 try{const parsed=typeof value==='string'?JSON.parse(value):value;return {value:Array.isArray(parsed)?parsed:[],valid:Array.isArray(parsed),present:true};}
 catch{return {value:[],valid:false,present:true};}
};
function projectedReport(row){
 const tactical=jsonList(row.reviewSubjects),root=jsonList(row.rootReviewSubjects);
 const selected=row.mode==='brigade'?root:tactical;
 const revision=row.mode==='brigade'?row.rootReviewRevision:row.reviewRevision;
 const valid=!!row.validJson&&row.reportId===row.id&&battleIdValid(row.id)&&selected.valid&&
  (row.mode==='brigade'?[3,5,7,9].includes(row.count):row.count===1&&row.battleMode!=='brigade');
 const report={id:row.reportId,battleMode:row.battleMode,count:row.count,side:row.side,difficulty:row.difficulty,title:row.title,finishedAt:row.finishedAt??row.at,
  battle:{mode:row.battleType,outcome:row.outcome},outcome:row.rootOutcome,
  tactical:{reviewSubjectsRevision:row.reviewRevision,reviewSubjects:tactical.value},
  reviewSubjectsRevision:row.rootReviewRevision,reviewSubjects:root.value};
 const subjects=valid?serviceReviewSubjects(report):[];
 const rejectedSubjects=selected.value.length>0&&!subjects.length;
 const reviewReady=valid&&revision===2&&selected.present&&!rejectedSubjects;
 return {report,valid,descriptor:{id:row.id,mode:row.mode,source:row.source,battleMode:row.battleMode,
  title:row.title,finishedAt:report.finishedAt,outcome:['victory','defeat','draw','abandoned'].includes(row.outcome??row.rootOutcome)?row.outcome??row.rootOutcome:null,
  hasAnalysis:!!row.hasAnalysis,reviewReady,subjects,
  ...(valid&&!([1,2].includes(revision)&&(!selected.present||rejectedSubjects))?{}:{unavailable:true})}};
}
async function readReportPage(db,uid,{offset=0,cursor=null,limit=30}={}){
 const after=cursor?'AND (at<? OR (at=? AND id<?) OR (at=? AND id=? AND mode>?))':'';
 const bindings=[uid,uid,...(cursor?[cursor.cursor_at,cursor.cursor_at,cursor.cursor_id,cursor.cursor_at,cursor.cursor_id,cursor.cursor_mode]:[]),limit,offset,uid,uid];
 return (await db.prepare(`${reportCandidates}, selected_reports AS (
 SELECT id,mode,at,source FROM owned_reports WHERE rn=1 ${after} ORDER BY at DESC,id DESC,mode LIMIT ? OFFSET ?
 ) SELECT s.*,${reportProjection('r')} FROM selected_reports s JOIN enemy_battle_reports r ON r.uid=? AND r.id=s.id WHERE s.source='enemy'
 UNION ALL SELECT s.*,${reportProjection('r')} FROM selected_reports s JOIN brigade_reports r ON r.uid=? AND r.id=s.id WHERE s.source='staff'
 ORDER BY at DESC,id DESC,mode`).bind(...bindings).all()).results??[];
}

async function readServiceBody(request){
 const maxBytes=32000,declared=Number(request.headers.get('content-length'));
 if(declared>maxBytes)serviceFail(413,'Слишком длинный запрос');
 const reader=request.body?.getReader();if(!reader)return '';
 const decoder=new TextDecoder();let bytes=0,text='';
 try{
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;
   if(bytes>maxBytes){await reader.cancel();serviceFail(413,'Слишком длинный запрос');}
   text+=decoder.decode(value,{stream:true});
  }
  return text+decoder.decode();
 }finally{reader.releaseLock();}
}
export async function ensureServiceInvestigations(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS service_investigations (uid TEXT NOT NULL,id TEXT NOT NULL,battle_id TEXT NOT NULL,mode TEXT NOT NULL,payload TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,updated_at INTEGER NOT NULL,PRIMARY KEY(uid,id))').run();
 await db.prepare('CREATE TABLE IF NOT EXISTS service_investigation_sync (uid TEXT PRIMARY KEY,cursor_at INTEGER,cursor_id TEXT,cursor_mode TEXT,complete INTEGER NOT NULL DEFAULT 0)').run();
 await db.prepare('CREATE TABLE IF NOT EXISTS service_accountability_cursor (uid TEXT PRIMARY KEY,case_id TEXT NOT NULL)').run();
}

/** Called only after an authenticated player's report has been persisted.
 * Insert-only deterministic IDs preserve explanations, closure and concurrent
 * edits. The service initiates the case and requests the commander's account. */
function serviceCaseCandidates(uid,report,now){
 if(typeof uid!=='string'||!uid||!report||!battleIdValid(report.id))return [];
 const mode=[3,5,7,9].includes(report.count)?'brigade':report.count===1&&report.battleMode!=='brigade'?'battalion':null;
 const subjects=mode?serviceReviewSubjects(report):[];
 const timestamp=Number.isFinite(now)&&now>=0?now:Date.now();
 return subjects.map(subject=>{
  const id=`${mode}:${report.id}:${subject.id}`;
  return {id,battleId:report.id,mode,at:timestamp,item:buildServiceCase(report,{id,mode,subjectId:subject.id,now:timestamp,initiator:'service'})};
 });
}
async function persistServiceCandidates(db,uid,candidates){
 if(!candidates.length)return {created:0,eligible:0,caseIds:[]};
 const battleIds=[...new Set(candidates.map(item=>item.battleId))];
 const saved=(await db.prepare(`SELECT id FROM service_investigations WHERE uid=? AND battle_id IN (${battleIds.map(()=>'?').join(',')})`).bind(uid,...battleIds).all()).results??[];
 const existing=new Set(saved.map(item=>item.id));
 const statements=candidates.filter(item=>!existing.has(item.id)).map(({id,battleId,mode,at,item})=>
  db.prepare('INSERT OR IGNORE INTO service_investigations(uid,id,battle_id,mode,payload,version,updated_at) VALUES (?,?,?,?,?,1,?)').bind(uid,id,battleId,mode,JSON.stringify(item),at));
 let created=0;
 for(let start=0;start<statements.length;start+=50){
  const batch=statements.slice(start,start+50);
  const results=typeof db.batch==='function'?await db.batch(batch):await Promise.all(batch.map(statement=>statement.run()));
  created+=results.reduce((sum,result)=>sum+Number(result.meta?.changes??0),0);
 }
 return {created,eligible:candidates.length,caseIds:candidates.map(item=>item.id)};
}
export async function syncServiceInvestigations(db,uid,report,{now=Date.now()}={}){
 if(!db)return {created:0,eligible:0,caseIds:[]};
 const candidates=serviceCaseCandidates(uid,report,now);
 if(!candidates.length)return {created:0,eligible:0,caseIds:[]};
 await ensureServiceInvestigations(db);
 return persistServiceCandidates(db,uid,candidates);
}

// Bring pre-upgrade reports forward in bounded keyset batches. The current
// page is always reconciled, while the persisted cursor prevents repeatedly
// walking a long history or getting stuck behind malformed report data.
async function reconcileSavedReports(db,uid,visible,now){
 const state=await db.prepare('SELECT cursor_at,cursor_id,cursor_mode,complete FROM service_investigation_sync WHERE uid=?').bind(uid).first();
 const backlog=state?.complete?[]:await readReportPage(db,uid,{cursor:state?.cursor_id?state:null,limit:31});
 const batch=backlog.slice(0,30),seen=new Set(),candidates=[];
 for(const row of [...visible,...batch]){
  const key=`${row.mode}:${row.id}`;if(seen.has(key))continue;seen.add(key);
  const projected=projectedReport(row);if(projected.valid)candidates.push(...serviceCaseCandidates(uid,projected.report,now));
 }
 await persistServiceCandidates(db,uid,candidates);
 const pending=backlog.length>30;
 if(!state?.complete){
  const last=batch.at(-1);
  await db.prepare('INSERT INTO service_investigation_sync(uid,cursor_at,cursor_id,cursor_mode,complete) VALUES (?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET cursor_at=excluded.cursor_at,cursor_id=excluded.cursor_id,cursor_mode=excluded.cursor_mode,complete=excluded.complete')
   .bind(uid,last?.at??state?.cursor_at??null,last?.id??state?.cursor_id??null,last?.mode??state?.cursor_mode??null,pending?0:1).run();
 }
 return {syncPending:pending,syncProcessed:seen.size};
}

// UID scope and optimistic version guards preserve explanations submitted while
// an older tab is open. Archiving does not change the original record timestamps.
async function migrateLegacyServiceCases(db,uid,now){
 for(let pass=0;pass<1;pass++){
  const rows=(await db.prepare("SELECT id,payload,version FROM service_investigations WHERE uid=? AND json_extract(CASE WHEN json_valid(payload) THEN payload ELSE '{}' END,'$.revision')=1 LIMIT 20").bind(uid).all()).results??[];
  if(!rows.length)return;
  for(const row of rows){
   const previous=JSON.parse(row.payload),next=archiveLegacyServiceCase(previous,{now});
   await db.prepare('UPDATE service_investigations SET payload=?,version=version+1 WHERE uid=? AND id=? AND version=?').bind(JSON.stringify(next),uid,row.id,row.version).run();
  }
 }
}

/** Called by explicit/background work, never by a screen read. One small
 * migration page and one reconciliation page preserve progress across calls. */
export async function maintainServiceReadModels(db,uid,{now=Date.now()}={}){
 await ensureServiceInvestigations(db);
 await migrateLegacyServiceCases(db,uid,now);
 // New uploads normally arrive through the durable outbox. A small latest
 // window also covers legacy importers while the historical cursor advances.
 return reconcileSavedReports(db,uid,await readReportPage(db,uid,{limit:5}),now);
}

/** Only the authenticated player's archived reports can start a case.
 * Findings and legal statuses are computed here, never accepted from a client. */
export async function handleServiceInvestigations(request,env,deps={}){
 const url=new URL(request.url);
 if(url.pathname!=='/api/service-investigations')return serviceResponse({error:'Не найдено'},404);
 if(!['GET','POST'].includes(request.method))return serviceResponse({error:'Метод не поддерживается'},405);
 if(request.headers.get('origin')&&request.headers.get('origin')!==url.origin)return serviceResponse({error:'Недопустимый источник запроса'},403);
 try{
  const now=deps.now?.()??Date.now();
  const token=request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  const identity=await deps.verifyPlayer(token,now,deps.fetcher);
  const uid=identity?.uid;if(typeof uid!=='string'||!uid.length)serviceFail(401,'Войдите в аккаунт');
  const db=env.DB;if(!db)serviceFail(503,'Служебные проверки временно недоступны');
  // Message links read one saved case, including an old closed case outside the
  // first page. Navigation never starts a new review or advances a verdict.
  if(request.method==='GET'&&url.searchParams.has('caseId')){
   const caseId=url.searchParams.get('caseId');
   if(!caseIdValid(caseId))serviceFail(400,'Некорректная ссылка на проверку');
   const row=await db.prepare('SELECT payload,version FROM service_investigations WHERE uid=? AND id=? AND json_valid(payload)').bind(uid,caseId).first();
   if(!row)serviceFail(404,'Проверка из сообщения не найдена в вашем личном деле');
   const item=JSON.parse(row.payload);
   if(item.id!==caseId)serviceFail(404,'Проверка из сообщения не найдена в вашем личном деле');
   return serviceResponse({case:{...item,version:row.version}});
  }
  let serviceEnabled=deps.serviceEnabled;
  if(typeof serviceEnabled!=='boolean'){
   try{const policy=await db.prepare("SELECT json_extract(payload,'$.institutionPolicies.service.enabled') AS enabled FROM academy_accounts WHERE uid=? AND json_valid(payload)").bind(uid).first();serviceEnabled=policy?.enabled!==0&&policy?.enabled!==false}
   catch(error){if(!/no such table/i.test(String(error?.message)))throw error;serviceEnabled=true}
  }
  if(request.method==='GET'){
   const offset=serviceOffset(url,'offset'),reportOffset=serviceOffset(url,'reportOffset');
   const reports=await readReportPage(db,uid,{offset:reportOffset});
   const state=await db.prepare('SELECT complete FROM service_investigation_sync WHERE uid=?').bind(uid).first();
   const sync={syncPending:state?.complete!==1,syncProcessed:0};
   const rows=(await db.prepare('SELECT payload,version FROM service_investigations WHERE uid=? AND json_valid(payload) ORDER BY updated_at DESC,id DESC LIMIT 50 OFFSET ?').bind(uid,offset).all()).results??[];
   const counts=await db.prepare("SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN json_extract(CASE WHEN json_valid(payload) THEN payload ELSE '{}' END,'$.status') IN ('closed_no_violation','closed_training_required','archived_legacy') THEN 1 ELSE 0 END),0) AS closedCount FROM service_investigations WHERE uid=? AND json_valid(payload)").bind(uid).first();
   const reportCount=await db.prepare(`${reportCandidates} SELECT COUNT(*) AS total FROM owned_reports WHERE rn=1`).bind(uid,uid).first();
   return serviceResponse({cases:rows.map(r=>({...JSON.parse(r.payload),version:r.version})),reports:reports.map(r=>projectedReport(r).descriptor),
    ...sync,total:Number(counts?.total??0),openCount:Number(counts?.total??0)-Number(counts?.closedCount??0),closedCount:Number(counts?.closedCount??0),reportTotal:Number(reportCount?.total??0),
    limit:50,reportLimit:30,offset,reportOffset,nextOffset:offset+50<Number(counts?.total??0)?offset+50:null,reportNextOffset:reportOffset+30<Number(reportCount?.total??0)?reportOffset+30:null});
  }
  await ensureServiceInvestigations(db);
  await migrateLegacyServiceCases(db,uid,now);
  const text=await readServiceBody(request);if(text.length>10000)serviceFail(413,'Слишком длинное пояснение');
  let body;try{body=JSON.parse(text);}catch{serviceFail(400,'Некорректный запрос');}
  if(!body||Array.isArray(body)||typeof body!=='object'||typeof body.action!=='string')serviceFail(400,'Некорректный запрос');
  const allowed={open:['action','mode','battleId','subjectId'],explain:['action','id','version','text']}[body.action];
  if(!Array.isArray(allowed)||Object.keys(body).some(key=>!allowed.includes(key)))serviceFail(400,'Некорректное действие');
  if(body.action==='open'){
   if(!['battalion','brigade'].includes(body.mode)||!battleIdValid(body.battleId))serviceFail(400,'Выберите бой');
   if(body.subjectId!==undefined&&!subjectIdValid(body.subjectId))serviceFail(400,'Выберите предмет проверки');
   if(body.subjectId!==undefined){
    const existing=await db.prepare('SELECT payload,version FROM service_investigations WHERE uid=? AND id=?').bind(uid,`${body.mode}:${body.battleId}:${body.subjectId}`).first();
    if(existing)return serviceResponse({case:{...JSON.parse(existing.payload),version:existing.version}});
   }
   const table=body.mode==='battalion'?'enemy_battle_reports':'brigade_reports';
   let saved=await db.prepare(`SELECT payload FROM ${table} WHERE uid=? AND id=?`).bind(uid,body.battleId).first();
   if(!saved&&body.mode==='battalion')saved=await db.prepare("SELECT payload FROM brigade_reports WHERE uid=? AND id=? AND json_extract(payload,'$.count')=1").bind(uid,body.battleId).first();
   if(!saved)serviceFail(404,'Сначала откройте и сохраните отчёт этого боя');
   const report=await decodeStoredReport(saved.payload);
   if(!report||report.id!==body.battleId||body.mode==='brigade'&&![3,5,7,9].includes(report.count)||body.mode==='battalion'&&(report.count!==1||report.battleMode==='brigade'))serviceFail(400,'Отчёт не соответствует выбранному бою и режиму');
   const subjects=serviceReviewSubjects(report);
   const subject=body.subjectId===undefined?subjects[0]:subjects.find(item=>item.id===body.subjectId);
   if(!subject)serviceFail(409,body.subjectId===undefined?'В этом бою нет эпизодов с достаточными основаниями для служебной проверки.':'Выбранный предмет проверки отсутствует в сохранённом отчёте.');
   const id=`${body.mode}:${body.battleId}:${subject.id}`;
   await syncServiceInvestigations(db,uid,report,{now});
   const row=await db.prepare('SELECT payload,version FROM service_investigations WHERE uid=? AND id=?').bind(uid,id).first();
   return serviceResponse({case:{...JSON.parse(row.payload),version:row.version}});
  }
  if(!caseIdValid(body.id)||!Number.isSafeInteger(body.version)||body.version<1)serviceFail(400,'Некорректное действие');
  if(body.action==='explain'&&(typeof body.text!=='string'||!body.text.trim()||body.text.length>4000))serviceFail(400,'Пояснение должно содержать от 1 до 4000 символов');
  const row=await db.prepare('SELECT payload,version FROM service_investigations WHERE uid=? AND id=?').bind(uid,body.id).first();
  if(!row)serviceFail(404,'Проверка не найдена');
  if(row.version!==body.version)serviceFail(409,'Проверка обновилась в другой вкладке. Обновите список.');
  const current=JSON.parse(row.payload);
  if(['closed_no_violation','closed_training_required','archived_legacy'].includes(current.status))serviceFail(409,'Запись находится в архиве');
  if(!['review_open','awaiting_explanation'].includes(current.status))serviceFail(409,'Для этой стадии требуется отдельная процедура рассмотрения');
  if((current.explanations?.length??0)>=20)serviceFail(400,'Сохранено максимальное количество пояснений');
  const prepared=await attachArchivedCommanderStatements(db,uid,current);
  const explained=addServiceExplanation(prepared,body.text.trim(),{now});
  const next=serviceEnabled===false?explained:advanceServiceCase(explained,{now});
  const updated=await db.prepare('UPDATE service_investigations SET payload=?,version=version+1,updated_at=? WHERE uid=? AND id=? AND version=?').bind(JSON.stringify(next),now,uid,body.id,body.version).run();
  if(!updated.meta?.changes)serviceFail(409,'Проверка обновилась в другой вкладке. Обновите список.');
  if(serviceEnabled!==false&&next.commanderInquiry&&next.commanderInquiry.state!=='answered'){
   await advanceServiceInvestigations(db,uid,{now});
   const completed=await db.prepare('SELECT payload,version FROM service_investigations WHERE uid=? AND id=?').bind(uid,body.id).first();
   if(completed)return serviceResponse({case:{...JSON.parse(completed.payload),version:completed.version}});
  }
  return serviceResponse({case:{...next,version:body.version+1}});
 }catch(error){return serviceResponse({error:error.status?error.message:'Не удалось загрузить служебные проверки. Повторите попытку.'},error.status??503);}
}


/** Read the actual completed reply of this battle's exact friendly commander.
 * Project and cap text in SQL: messages can also contain a multi-megabyte report.
 * A durable completed turn is required, so draft/error/system text cannot be
 * presented as an officer's explanation. The statement remains unverified. */
export async function attachArchivedCommanderStatements(db,uid,serviceCase) {
 if(serviceCase.mode!=='brigade'||!serviceCase.subject)return serviceCase;
 let account=serviceCase.commanderAccount,difficulty=serviceCase.difficulty;
 if(!account?.commanderTarget){
  const source=await db.prepare(`SELECT ${field('r','count')} AS count,${field('r','side')} AS side,${field('r','difficulty')} AS difficulty FROM brigade_reports r WHERE uid=? AND id=?`).bind(uid,serviceCase.battleId).first();
  account=reconstructCommanderAccount(serviceCase.subject,source??{});
  difficulty=difficulty??source?.difficulty??null;
 }
 if(!account.commanderTarget)return serviceCase;
 const officer=account.commanderTarget.officer,thread=`brigade:${officer}`;
 let rows;
 try{
  rows=(await db.prepare(`SELECT m.id,m.session,${field('m','at')} AS at,substr(${field('m','officer')},1,60) AS speaker,
    substr(${field('m','text')},1,4000) AS text,length(${field('m','text')})>4000 AS truncated
    FROM messenger_messages m JOIN messenger_sessions s ON s.uid=m.uid AND s.id=m.session
    WHERE m.uid=? AND s.thread=? AND ${field('m','reportId')}=?
      AND ${field('m','role')}='assistant'
      AND typeof(${field('m','officer')})='text' AND length(trim(${field('m','officer')}))>0
      AND COALESCE(${field('m','incomplete')},0)=0 AND COALESCE(${field('m','system')},0)=0
      AND typeof(${field('m','text')})='text' AND length(trim(${field('m','text')}))>0
      AND EXISTS (SELECT 1 FROM messenger_turns t WHERE t.uid=m.uid AND t.session=m.session
        AND t.thread=s.thread AND t.state='complete' AND substr(m.id,1,length(t.id)+7)=t.id||'-reply-'
        AND substr(m.id,length(t.id)+8) GLOB '[0-9]*' AND substr(m.id,length(t.id)+8) NOT GLOB '*[^0-9]*')
    ORDER BY m.seq DESC LIMIT 6`).bind(uid,thread,serviceCase.battleId).all()).results??[];
 }catch{
  const unavailable={...account,archiveStatus:'unavailable',limitation:'Архив пояснений ИИ-комбата сейчас недоступен. Реконструкция действий по записи не заменяет его пояснение; отсутствие ответа не доказывает нарушение.'};
  return JSON.stringify(unavailable)===JSON.stringify(serviceCase.commanderAccount)?serviceCase:{...serviceCase,commanderAccount:unavailable};
 }
 // A canonical personal thread is the durable identity; officer in archived
 // replies is a user-renamable display name, never the numeric officer index.
 const statements=rows.reverse().map(row=>({id:row.id,session:row.session,thread,reportId:serviceCase.battleId,officer,speaker:row.speaker,
   at:Number.isFinite(row.at)?row.at:0,text:row.text,source:'commander_archive',verification:'unverified',truncated:!!row.truncated}));
 const nextAccount={...account,source:statements.length?'archive_and_record':'record_reconstruction',actualStatementAvailable:!!statements.length,
   archiveStatus:statements.length?'available':'none',statements,
   limitation:statements.length
     ? 'Приобщены сохранённые завершённые ответы этого ИИ-комбата по этому бою. Это реальные архивные заявления, а не реконструкция; их содержание пока не подтверждает мотивы, возможность действий или виновность. Наблюдения журнала рассматриваются отдельно.'
     : 'Завершённого архивного пояснения этого ИИ-комбата по этому бою не найдено. Ниже — реконструкция действий по журналу, а не показание. Отсутствие пояснения не доказывает нарушение; доступность отхода и причины решения требуют проверки.'};
 return JSON.stringify(nextAccount)===JSON.stringify(serviceCase.commanderAccount)&&difficulty===serviceCase.difficulty
   ?serviceCase:{...serviceCase,difficulty,commanderAccount:nextAccount};
}


/** Persist the addressed request before invoking the controller. A response is
 * attached only by the holder of the durable lease and only to that exact case.
 * Closed cases receive a dated supplement; their old verdict stays untouched. */
export async function advanceCommanderInquiry(db,uid,caseId,{now=Date.now(),responder=respondToCommanderInquiry}={}) {
 const row=await db.prepare('SELECT payload,version FROM service_investigations WHERE uid=? AND id=?').bind(uid,caseId).first();
 if(!row)return {changed:false};
 const stored=JSON.parse(row.payload);
 if(!stored.subject||stored.mode!=='brigade'||stored.status==='archived_legacy')return {changed:false};
 const current=await attachArchivedCommanderStatements(db,uid,stored);
 const inquiry=current.commanderInquiry??createCommanderInquiry(current,now);
 if(!inquiry||inquiry.state==='answered'||inquiry.leaseUntil>now||inquiry.retryAfterAt>now)return {changed:false};
 const token=crypto.randomUUID();
 const claimed={...inquiry,state:'delivering',attempts:(inquiry.attempts??0)+1,lastAttemptAt:now,leaseUntil:now+60000,leaseToken:token};
 const prepared={...current,commanderInquiry:claimed,updatedAt:now};
 const saved=await db.prepare('UPDATE service_investigations SET payload=?,version=version+1,updated_at=? WHERE uid=? AND id=? AND version=?').bind(JSON.stringify(prepared),now,uid,caseId,row.version).run();
 if(!saved.meta?.changes)return {changed:false};
 let response,error;
 try{response=await responder({request:claimed,serviceCase:prepared,now});acceptCommanderReply(claimed,response,prepared)}
 catch(cause){error=String(cause?.message??cause).slice(0,240)}
 for(let attempt=0;attempt<3;attempt++){
  const fresh=await db.prepare('SELECT payload,version FROM service_investigations WHERE uid=? AND id=?').bind(uid,caseId).first();
  if(!fresh)return {changed:true};
  const live=JSON.parse(fresh.payload),request=live.commanderInquiry;
  if(request?.leaseToken!==token||request.state!=='delivering')return {changed:true};
  let nextInquiry;
  try{nextInquiry=error?{...request,state:'error',error,retryAfterAt:now+60000,leaseUntil:0,leaseToken:undefined}:acceptCommanderReply(request,response,live)}
  catch(cause){nextInquiry={...request,state:'error',error:String(cause?.message??cause).slice(0,240),retryAfterAt:now+60000,leaseUntil:0,leaseToken:undefined}}
  const next={...live,commanderInquiry:nextInquiry,updatedAt:now};
  if(nextInquiry.state==='answered'){
   next.correctiveTasks=(live.correctiveTasks??[]).map(task=>({...task,obligation:{
    taskId:task.id,commanderId:request.commanderId,mode:request.mode,difficulty:task.difficulty??request.difficulty,
    instruction:correctiveDuty(live.subject.kind),inquiryId:request.id,acknowledgedAt:nextInquiry.answeredAt,
   }}));
   if(live.status==='closed_training_required')next.supplementalReview={at:now,inquiryId:request.id,controllerAssessment:assessCommanderReply(next),
    summary:'После первоначального заключения ВСП получила автоматический аудит контроллера конкретного ИИ-комбата. Условие для Академии сохранено; аудит не заменяет личное пояснение. Исходное заключение сохранено.'};
  }
  const committed=await db.prepare('UPDATE service_investigations SET payload=?,version=version+1,updated_at=? WHERE uid=? AND id=? AND version=?').bind(JSON.stringify(next),now,uid,caseId,fresh.version).run();
  if(committed.meta?.changes)return {changed:true,state:nextInquiry.state};
 }
 return {changed:true,state:'delivering'};
}

/** Bounded, account-scoped progress is safe from GET, worker and VSP review.
 * Optimistic guards keep a concurrent statement or Academy receipt intact. */
export async function advanceServiceInvestigations(db,uid,{now=Date.now(),force=false,enabled=true,responder=respondToCommanderInquiry}={}) {
 if(!enabled)return {reviewed:0,pendingTasks:[],paused:true};
 if(!db||typeof uid!=='string'||!uid)return {reviewed:0,pendingTasks:[]};
 await ensureServiceInvestigations(db);
 const rows=(await db.prepare("SELECT id,payload,version FROM service_investigations WHERE uid=? AND json_valid(payload) AND (json_extract(payload,'$.status') IN ('review_open','awaiting_explanation') OR (mode='brigade' AND json_extract(payload,'$.status')='closed_training_required' AND COALESCE(json_extract(payload,'$.commanderInquiry.state'),'')<>'answered')) ORDER BY updated_at ASC,id LIMIT 40").bind(uid).all()).results??[];
 let reviewed=0;
 for(const row of rows){
  const delivered=await advanceCommanderInquiry(db,uid,row.id,{now,responder});
  const latest=await db.prepare('SELECT payload,version FROM service_investigations WHERE uid=? AND id=?').bind(uid,row.id).first();
  if(!latest)continue;
  const stored=JSON.parse(latest.payload),current=await attachArchivedCommanderStatements(db,uid,stored);
  const next=advanceServiceCase(current,{now,force});
  if(next===stored){if(delivered.changed)reviewed++;continue;}
  const result=await db.prepare('UPDATE service_investigations SET payload=?,version=version+1,updated_at=? WHERE uid=? AND id=? AND version=?').bind(JSON.stringify(next),now,uid,row.id,latest.version).run();
  if(result.meta?.changes||delivered.changed)reviewed++;
 }
 const pending=(await db.prepare("SELECT id,payload FROM service_investigations WHERE uid=? AND json_valid(payload) AND json_extract(payload,'$.status')='closed_training_required' AND EXISTS (SELECT 1 FROM json_each(payload,'$.correctiveTasks') WHERE json_extract(value,'$.status')='pending' OR (json_extract(value,'$.status') IN ('queued','rejected') AND json_extract(value,'$.revalidationKey') IS NOT NULL)) ORDER BY updated_at ASC,id LIMIT 40").bind(uid).all()).results??[];
 return {reviewed,pendingTasks:pending.flatMap(row=>{const item=JSON.parse(row.payload);return (item.correctiveTasks??[]).filter(task=>task.status==='pending'||['queued','rejected'].includes(task.status)&&task.revalidationKey).map(task=>({...task,caseId:row.id,battleId:item.battleId,mode:item.mode}));})};
}

/** Reassess even historically verified duties when policies change. A separate
 * cursor lets unchanged old cases coexist with newer ones without starvation.
 * Caller supplies the saved Academy state projected onto current baselines. */
export async function reconcileServiceAccountability(db,uid,{academy,rulesVersion,now=Date.now()}={}) {
 if(!db||!uid||!academy||!rulesVersion)return {checked:0,changed:0};
 await ensureServiceInvestigations(db);
 const cursor=await db.prepare('SELECT case_id FROM service_accountability_cursor WHERE uid=?').bind(uid).first();
 const rows=(await db.prepare("SELECT id,payload,version FROM service_investigations WHERE uid=? AND id>? AND json_valid(payload) AND json_array_length(payload,'$.correctiveTasks')>0 ORDER BY id LIMIT 40").bind(uid,cursor?.case_id??'').all()).results??[];
 let changed=0;
 for(const original of rows)for(let attempt=0;attempt<3;attempt++){
  const row=attempt?await db.prepare('SELECT id,payload,version FROM service_investigations WHERE uid=? AND id=?').bind(uid,original.id).first():original;
  if(!row)break;
  const current=JSON.parse(row.payload);let modified=false;
  const tasks=(current.correctiveTasks??[]).map(task=>{
   const evaluated=evaluateServiceAccountability(task,current.id,academy,{rulesVersion,now});
   const select=value=>({status:value.status,resultReason:value.resultReason,monitoring:value.monitoring,academyReport:value.academyReport,revalidationKey:value.revalidationKey});
   const previous=select(task);
   if(JSON.stringify(previous)===JSON.stringify(select(evaluated)))return task;
   // Initial unassigned duties remain available to the existing handoff path.
   if(task.status==='pending'&&!task.lessonIds?.length)return task;
   modified=true;
   const statusChanged=task.status!==evaluated.status||JSON.stringify(task.academyReport)!==JSON.stringify(evaluated.academyReport);
   return {...task,...evaluated,updatedAt:now,...(statusChanged?{accountabilityHistory:[...(task.accountabilityHistory??[]),{at:now,...previous}]}:{})};
  });
  if(!modified)break;
  const next={...current,correctiveTasks:tasks,updatedAt:now};
  const result=await db.prepare('UPDATE service_investigations SET payload=?,version=version+1,updated_at=? WHERE uid=? AND id=? AND version=?').bind(JSON.stringify(next),now,uid,row.id,row.version).run();
  if(result.meta?.changes){changed++;break;}
 }
 await db.prepare('INSERT INTO service_accountability_cursor(uid,case_id) VALUES (?,?) ON CONFLICT(uid) DO UPDATE SET case_id=excluded.case_id').bind(uid,rows.length===40?rows.at(-1).id:'').run();
 return {checked:rows.length,changed};
}

/** Called only after an Academy CAS persisted its actual lesson/job/result.
 * These receipts are not exposed as client-settable investigation actions. */
export async function acknowledgeServiceCorrectiveTask(db,uid,caseId,taskId,{lessonIds=[],now=Date.now(),status='queued',reason='',revalidation,trainingDifficulty}={}) {
 if(!['queued','verified','rejected'].includes(status)||!Array.isArray(lessonIds)||!lessonIds.length||lessonIds.some(id=>typeof id!=='string'||!id||id.length>2000))return false;
 if(trainingDifficulty!==undefined&&(trainingDifficulty!=='exam'||!revalidation))return false;
 if(revalidation&&(status!=='queued'||typeof revalidation.rulesVersion!=='string'||!revalidation.rulesVersion||revalidation.rulesVersion.length>200||
   !Array.isArray(revalidation.jobIds)||!revalidation.jobIds.length||revalidation.jobIds.length>100||new Set(revalidation.jobIds).size!==revalidation.jobIds.length||
   revalidation.jobIds.some(id=>typeof id!=='string'||!id||id.length>200)))return false;
 for(let attempt=0;attempt<3;attempt++){
  const row=await db.prepare('SELECT payload,version FROM service_investigations WHERE uid=? AND id=?').bind(uid,caseId).first();
  if(!row)return false;
  const current=JSON.parse(row.payload),task=current.correctiveTasks?.find(item=>item.id===taskId);
  if(!task)return false;
  let validation;
  if(revalidation){
   const jobIds=[...revalidation.jobIds].sort(),previous=task.validation;
   // A replay of the revalidation receipt cannot reopen its subsequently
   // completed result. This is an event identity, not a mutable status request.
   if(previous?.rulesVersion===revalidation.rulesVersion&&JSON.stringify(previous.jobIds)===JSON.stringify(jobIds))return true;
   const academy=await readAcademyState(db,uid);
   if(!academy)return false;
   const target=task.commanderTarget?`${task.commanderTarget.faction}:${task.commanderTarget.officer}`:null;
   const jobs=jobIds.map(id=>academy.jobs?.find(job=>job.id===id));
   if(lessonIds.some(id=>!jobs.some(job=>job?.lessonId===id))||jobs.some(job=>!job||!['pending','running'].includes(job.state)||!lessonIds.includes(job.lessonId)||target&&job.commander!==target||
     (trainingDifficulty??task.trainingDifficulty??task.difficulty)&&job.difficulty!==(trainingDifficulty??task.trainingDifficulty??task.difficulty)||job.checkpoint&&job.checkpoint.rulesVersion!==revalidation.rulesVersion||
     !academy.lessons?.some(lesson=>lesson.id===job.lessonId&&lesson.serviceTask?.caseId===caseId&&lesson.serviceTask?.taskId===taskId&&(!trainingDifficulty||lesson.serviceTask.difficulties?.includes(trainingDifficulty)))))return false;
   validation={rulesVersion:revalidation.rulesVersion,jobIds,at:now};
  }
  // A caller's "verified" is only an Academy receipt. Check the persisted job,
  // lesson and exact recipient before recording it; independent reconciliation
  // decides whether the current policy and subsequent battles fulfill the duty.
  if(status==='verified'){
   const academy=await readAcademyState(db,uid);
   if(!academy)return false;
   const target=task.commanderTarget?`${task.commanderTarget.faction}:${task.commanderTarget.officer}`:null;
   if(!target||lessonIds.some(id=>{
    const lesson=academy.lessons?.find(l=>l.id===id),job=academy.jobs?.filter(j=>j.lessonId===id&&j.commander===target&&j.difficulty===(task.trainingDifficulty??'exam')).at(-1);
    return !lesson||lesson.source?.commander!==target||lesson.serviceTask?.caseId!==caseId||lesson.serviceTask?.taskId!==taskId||!job||job.state!=='done'||!job.checkpoint?.result?.accepted||job.checkpoint.rulesVersion!==job.checkpoint.result.rulesVersion;
   }))return false;
   if(task.monitoring||task.academyReport)return true;
   status='queued';reason='Академия представила адресный отчёт об испытаниях. ВСП проверяет применимость навыка и последующие реальные бои; получение отчёта ещё не снимает ответственность.';
  }
  if(['verified','rejected','monitoring'].includes(task.status)&&!validation)return task.status===status;
  if(status==='queued'&&task.status==='queued'&&!validation&&lessonIds.every(id=>task.lessonIds.includes(id)))return true;
  const next={...current,updatedAt:now,correctiveTasks:current.correctiveTasks.map(item=>item.id!==taskId?item:{...item,status,...(trainingDifficulty?{trainingDifficulty}:{}),lessonIds:[...new Set([...(item.lessonIds??[]),...lessonIds])],updatedAt:now,
   ...(validation?{validation,revalidationKey:undefined,activeLessonIds:[...lessonIds],revalidations:[...(item.revalidations??[]),{at:now,rulesVersion:validation.rulesVersion,jobIds:validation.jobIds,previousStatus:item.status,previousReason:item.resultReason??null,previousLessonIds:[...(item.lessonIds??[])]}],resultReason:reason?String(reason).slice(0,2000):'Назначена повторная проверка по обновлённым правилам. Предыдущий результат сохранён в истории.'}:
    reason?{resultReason:String(reason).slice(0,2000)}:{})})};
  const saved=await db.prepare('UPDATE service_investigations SET payload=?,version=version+1,updated_at=? WHERE uid=? AND id=? AND version=?').bind(JSON.stringify(next),now,uid,caseId,row.version).run();
  if(saved.meta?.changes)return true;
 }
 return false;
}
