import {executionReasons,tacticalExecutionCheck,type ExecutionCheck} from '../src/game/academy/execution-check'
import {ACADEMY_RULES,ACADEMY_DIFFICULTY,currentBehavior,tuningFingerprint,validCommander,type AcademyState,type AcademyLesson,type AcademyJob,type StoredInstitution} from '../src/game/academy/domain'

export type DevelopmentReportSource='reports'|'enemy-reports'|'championship'
export function developmentReportSource(value:unknown):DevelopmentReportSource|undefined{return value==='reports'||value==='enemy-reports'||value==='championship'?value:undefined}
export type DevelopmentStatus='created'|'analyzing'|'testing'|'verified'|'applied'|'observed'|'completed'|'rejected'|'blocked'|'cancelled'
export interface DevelopmentTask {
 executionCheck?:ExecutionCheck;
 taskId:string;sourceInstitution:StoredInstitution;sourceMatchId:string|null;sourceReplayRef:string|null;sourceMode:'battalion'|'brigade'|null;sourceReportSource?:DevelopmentReportSource;
 commanderId:string;problemType:string;evidenceRefs:string[];proposedChange:unknown;status:DevelopmentStatus;assignedInstitution:StoredInstitution;
 createdAt:number;updatedAt:number;blockReason:string|null;candidateVersionId:string|null;verificationResult:{defenseRules?:0|1|2;accepted:boolean;pairs:number;reason:string;rulesVersion:string}|null;
 appliedVersionId:string|null;objective:string;requiredAction:string;successCriterion:string;attempts:number;revision:number;
 sourceLessonId:string;baselineVersionId:string|null;engineVersion:string;observation?:{matchId:string;replayRef:string;reportSource?:DevelopmentReportSource;sector?:number;eventId:string;at:number;versionId:string;tactic?:{version:number;branch:string;seconds:number;action:unknown}};
}
const fail=(status:number,message:string):never=>{throw Object.assign(new Error(message),{status})}
const taskKey=(lesson:AcademyLesson,commander:string)=>`development:${encodeURIComponent(lesson.id)}:${commander}`
const versionId=(commander:string,version:number)=>`${commander}:${ACADEMY_DIFFICULTY}:${version}`
const proofSummary=(proof:any)=>proof?{...(proof.defenseRules!==undefined?{defenseRules:proof.defenseRules}:{}),accepted:proof.accepted===true,pairs:Number(proof.pairs??0),reason:String(proof.reason??''),rulesVersion:String(proof.rulesVersion??'')}:null
const stateEvent=(status:DevelopmentStatus)=>({created:'TACTICAL_PROBLEM_FOUND',analyzing:'TRAINING_REQUESTED',testing:'TRAINING_REQUESTED',verified:'TACTIC_VERIFIED',applied:'TACTIC_APPLIED',observed:'CORRECTION_OBSERVED',completed:'CORRECTION_OBSERVED',rejected:'CANDIDATE_REJECTED',blocked:'TASK_BLOCKED',cancelled:'TASK_CANCELLED'})[status]
const stable=(value:any):string=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v)

export async function developmentAvailable(db:any):Promise<boolean>{
 return (await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='development_tasks'").first())?.name==='development_tasks'
}
function projection(state:AcademyState,lesson:AcademyLesson,commander:string,jobs:AcademyJob[],prior:DevelopmentTask|undefined,now:number):DevelopmentTask{
 const latest=jobs.at(-1),proof=latest?.checkpoint?.result
 const accepted=!!proof?.accepted&&proof.rulesVersion===ACADEMY_RULES&&proof.defenseRules===2
 const version=currentBehavior(state.commanders[commander as keyof typeof state.commanders]?.versions[ACADEMY_DIFFICULTY])
 const applicable=accepted&&version?.rulesVersion===ACADEMY_RULES&&version.lessonIds.includes(lesson.id)
 let status:DevelopmentStatus=!latest?'created':latest.state==='failed'?'blocked':latest.state==='done'?(accepted?'verified':proof?.accepted?'blocked':'rejected'):latest.checkpoint||latest.state==='running'?'testing':'analyzing'
 const appliedVersionId=applicable?versionId(commander,version!.version):null
 // Observation is independent real-battle evidence, never inferred from a trial.
 if(prior?.observation&&prior.appliedVersionId===appliedVersionId&&(prior.status==='applied'||prior.status==='observed'||prior.status==='completed'))status=prior.status
 const duty=lesson.assignment,base=latest?.checkpoint?.base
 return {taskId:taskKey(lesson,commander),sourceInstitution:duty?.issuer??(lesson.serviceTask?'service':lesson.source.type==='battle'?'staff':'academy'),sourceMatchId:lesson.source.type==='battle'?lesson.source.id:lesson.evidenceIds.find(id=>!id.startsWith('tactical-task:'))??null,sourceReplayRef:null,sourceMode:lesson.source.mode??null,commanderId:commander,problemType:lesson.kind,evidenceRefs:[...new Set(lesson.evidenceIds)],proposedChange:latest?.patch??null,status,assignedInstitution:'academy',createdAt:prior?.createdAt??lesson.at,updatedAt:now,blockReason:proof?.accepted&&(proof.rulesVersion!==ACADEMY_RULES||proof.defenseRules!==2)?'Принятие относится к прежним правилам; требуется новая проверка':latest?.state==='failed'?latest.error??'Испытание прервано':accepted&&!applicable?'Проверка принята; действующее назначение этой версии не подтверждено':null,candidateVersionId:latest?.id??null,verificationResult:proofSummary(proof),appliedVersionId,objective:duty?.objective??lesson.summary,requiredAction:duty?.requiredAction??'',successCriterion:duty?.successCriterion??'',attempts:Math.max(jobs.length,prior?.attempts??0),revision:(prior?.revision??0)+1,sourceLessonId:lesson.id,baselineVersionId:base?tuningFingerprint(base):null,engineVersion:proof?.rulesVersion??latest?.checkpoint?.rulesVersion??lesson.rulesVersion,...(prior?.observation?{observation:prior.observation}:{}),...(prior?.executionCheck?{executionCheck:prior.executionCheck}:{})}
}

/** Append these statements BEFORE the account CAS in its D1 batch. All writes
 * are guarded by that exact source revision. Event and projection either commit
 * together with the source, or the caller's transaction rolls back as a whole.
 * Legacy schemas may continue saving; readiness is explicit on the read API. */
export async function developmentStatements(db:any,uid:string,state:AcademyState,sourceVersion:number,now:number):Promise<any[]>{
 if(!await developmentAvailable(db))return []
 const guard=sourceVersion===0?'NOT EXISTS (SELECT 1 FROM academy_accounts WHERE uid=?)':'EXISTS (SELECT 1 FROM academy_accounts WHERE uid=? AND version=?)'
 const guardArgs=sourceVersion===0?[uid]:[uid,sourceVersion]
 // Read only identities present in this source snapshot. Archived registry
 // history must not be materialized on an unrelated active-match save.
 const lessonJobs=new Map<string,AcademyJob[]>()
 for(const job of state.jobs){const jobs=lessonJobs.get(job.lessonId)??[];jobs.push(job);lessonJobs.set(job.lessonId,jobs)}
 const active=state.lessons.flatMap(lesson=>{
  const related=lessonJobs.get(lesson.id)??[]
  return [...new Set([lesson.source.commander,...related.map(j=>j.commander)])].flatMap(commander=>{
   const jobs=related.filter(j=>j.commander===commander&&j.difficulty===ACADEMY_DIFFICULTY).sort((a,b)=>a.at-b.at)
   return commander!==lesson.source.commander&&!jobs.length?[]:[{lesson,commander,jobs}]
  })
 })
 const readRows=async(table:'development_tasks'|'development_attempts',ids:string[])=>{
  const rows:any[]=[],unique=[...new Set(ids)]
  for(let i=0;i<unique.length;i+=200)rows.push(...((await db.prepare(`SELECT id,payload FROM ${table} WHERE uid=? AND id IN (SELECT value FROM json_each(?))`).bind(uid,JSON.stringify(unique.slice(i,i+200))).all()).results??[]))
  return rows
 }
 const priorRows=await readRows('development_tasks',active.map(({lesson,commander})=>taskKey(lesson,commander)))
 const prior=new Map<string,DevelopmentTask>(priorRows.map((r:any)=>[r.id,JSON.parse(r.payload)]))
 const attemptsRows=await readRows('development_attempts',active.flatMap(({jobs})=>jobs.map(j=>j.id)))
 const savedAttempts=new Map<string,string>(attemptsRows.map((r:any)=>[r.id,r.payload]))
 const tasks:any[]=[],events:any[]=[],attempts:any[]=[]
 for(const {lesson,commander,jobs} of active){
  const old=prior.get(taskKey(lesson,commander)),task=projection(state,lesson,commander,jobs,old,now)
  const comparable=(t:DevelopmentTask)=>{const {revision,updatedAt,...body}=t;return body}
  const changed=!old||stable(comparable(old))!==stable(comparable(task))
  if(changed){
   const payload=JSON.stringify(task)
   tasks.push({id:task.taskId,revision:task.revision,status:task.status,commander,sourceInstitution:task.sourceInstitution,payload})
   const types=[...new Set([!old?'TACTICAL_PROBLEM_FOUND':null,task.verificationResult?.accepted&&task.verificationResult.rulesVersion===ACADEMY_RULES&&task.verificationResult.defenseRules===2&&(!old?.verificationResult?.accepted||task.candidateVersionId!==old.candidateVersionId)?'TACTIC_VERIFIED':null,stateEvent(task.status)].filter(Boolean))]
   for(const eventType of types){
    const id=`${task.taskId}:${task.revision}:${eventType}`,event={taskId:task.taskId,from:old?.status??null,to:task.status,revision:task.revision,candidateVersionId:task.candidateVersionId,appliedVersionId:task.appliedVersionId,sourceInstitution:task.sourceInstitution,assignedInstitution:task.assignedInstitution,reason:task.verificationResult?.reason??task.blockReason}
    events.push({id,taskId:task.taskId,type:eventType,payload:JSON.stringify(event),revision:task.revision,taskPayload:payload})
   }
  }
  for(const job of jobs){
   const attempt={candidateVersionId:job.id,taskId:task.taskId,commanderId:commander,state:job.state,candidateIndex:job.candidateIndex??null,patch:job.patch??null,baselineVersionId:job.original?tuningFingerprint(job.original):null,tacticalFingerprint:job.tacticalFingerprint??null,engineVersion:job.checkpoint?.rulesVersion??null,pairs:job.checkpoint?.rows.length??0,verification:proofSummary(job.checkpoint?.result),startedAt:job.at,finishedAt:job.finishedAt??null,error:job.error??null}
   const payload=JSON.stringify(attempt)
   if(savedAttempts.get(job.id)!==payload)attempts.push({id:job.id,taskId:task.taskId,payload})
  }
 }
 // First import can contain hundreds of attempts. Group rows into bounded JSON
 // parameters rather than issuing one D1 statement per task/event/attempt.
 // All groups remain inside the caller's one archive + account-CAS transaction.
 const chunks=(rows:any[])=>{const chunks:any[][]=[];let chunk:any[]=[],bytes=2;const encoder=new TextEncoder();for(const row of rows){const size=encoder.encode(JSON.stringify(row)).byteLength+1;if(chunk.length&&(chunk.length>=40||bytes+size>128*1024)){chunks.push(chunk);chunk=[];bytes=2}chunk.push(row);bytes+=size}if(chunk.length)chunks.push(chunk);return chunks}
 return [
  ...chunks(tasks).map(rows=>db.prepare(`INSERT INTO development_tasks(uid,id,revision,status,commander,source_institution,updated_at,payload) SELECT ?,json_extract(value,'$.id'),json_extract(value,'$.revision'),json_extract(value,'$.status'),json_extract(value,'$.commander'),json_extract(value,'$.sourceInstitution'),?,json_extract(value,'$.payload') FROM json_each(?) WHERE ${guard} ON CONFLICT(uid,id) DO UPDATE SET revision=excluded.revision,status=excluded.status,commander=excluded.commander,source_institution=excluded.source_institution,updated_at=excluded.updated_at,payload=excluded.payload WHERE development_tasks.revision=excluded.revision-1`).bind(uid,now,JSON.stringify(rows),...guardArgs)),
  ...chunks(events).map(rows=>db.prepare(`INSERT OR IGNORE INTO institutional_events(uid,id,task_id,event_type,at,payload) SELECT ?,json_extract(value,'$.id'),json_extract(value,'$.taskId'),json_extract(value,'$.type'),?,json_extract(value,'$.payload') FROM json_each(?) e WHERE ${guard} AND EXISTS (SELECT 1 FROM development_tasks WHERE uid=? AND id=json_extract(e.value,'$.taskId') AND revision=json_extract(e.value,'$.revision') AND payload=json_extract(e.value,'$.taskPayload'))`).bind(uid,now,JSON.stringify(rows),...guardArgs,uid)),
  ...chunks(attempts).map(rows=>db.prepare(`INSERT INTO development_attempts(uid,task_id,id,revision,updated_at,payload) SELECT ?,json_extract(value,'$.taskId'),json_extract(value,'$.id'),1,?,json_extract(value,'$.payload') FROM json_each(?) WHERE ${guard} ON CONFLICT(uid,id) DO UPDATE SET revision=development_attempts.revision+1,updated_at=excluded.updated_at,payload=excluded.payload WHERE development_attempts.payload!=excluded.payload`).bind(uid,now,JSON.stringify(rows),...guardArgs)),
 ]
}

/** Older lessons kept a battle ID but no archive collection. Resolve only the
 * requested page, using this account's exact identities. Missing or ambiguous
 * IDs stay unresolved; mode is not enough to choose a report collection. */
async function resolveDevelopmentSources(db:any,uid:string,tasks:DevelopmentTask[]){
 const ids=[...new Set(tasks.flatMap(task=>[!task.sourceReportSource?task.sourceMatchId:null,!task.observation?.reportSource?task.observation?.matchId:null]).filter((id):id is string=>typeof id==='string'&&!!id))]
 if(!ids.length)return
 const tables=new Set(((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('brigade_reports','enemy_battle_reports','tactical_reviews')").all()).results??[]).map((r:any)=>r.name))
 const selectors:string[]=[],args:any[]=[]
 for(const [table,source] of [['brigade_reports',"'reports'"],['enemy_battle_reports',"'enemy-reports'"],['tactical_reviews',"json_extract(payload,'$.evidence.source')"]])if(tables.has(table)){
  selectors.push(`SELECT id,${source} AS source FROM ${table} WHERE uid=? AND id IN (SELECT value FROM json_each(?))`);args.push(uid,JSON.stringify(ids))
 }
 if(!selectors.length)return
 const matches=new Map<string,Set<DevelopmentReportSource>>()
 for(const row of (await db.prepare(selectors.join(' UNION ALL ')).bind(...args).all()).results??[]){const source=developmentReportSource(row.source);if(source){const sources=matches.get(row.id)??new Set<DevelopmentReportSource>();sources.add(source);matches.set(row.id,sources)}}
 const unique=(id:string|null|undefined)=>{const sources=id?matches.get(id):undefined;return sources?.size===1?[...sources][0]:undefined}
 for(const task of tasks){const source=unique(task.sourceMatchId),observed=unique(task.observation?.matchId);if(!task.sourceReportSource&&source)task.sourceReportSource=source;if(task.observation&&!task.observation.reportSource&&observed)task.observation.reportSource=observed}
}

/** Authenticated account is provided by the server, never taken from URL/body. */
export async function readDevelopmentTasks(db:any,uid:string,request:Request){
 if(!await developmentAvailable(db))return {available:false,tasks:[],next:null,reason:'Реестр ещё не подготовлен'}
 const params=new URL(request.url).searchParams,commander=params.get('commander'),mode=params.get('mode'),taskId=params.get('taskId')
 if(commander&&!validCommander(commander))fail(400,'Неизвестный командир')
 if(mode&&!['battalion','brigade'].includes(mode))fail(400,'Неизвестный режим')
 const limit=Math.max(1,Math.min(100,Math.floor(Number(params.get('limit'))||30))),where=['uid=?'],args:any[]=[uid]
 if(commander){where.push('commander=?');args.push(commander)}
 if(mode){where.push("(json_extract(payload,'$.sourceMode')=? OR json_extract(payload,'$.sourceMode') IS NULL)");args.push(mode)}
 if(taskId){where.push('id=?');args.push(taskId)}
 const before=params.get('before')
 if(before){let cursor:any;try{cursor=JSON.parse(before)}catch{fail(400,'Неверная страница')};if(!Array.isArray(cursor)||cursor.length!==2||!Number.isFinite(cursor[0])||typeof cursor[1]!=='string')fail(400,'Неверная страница');where.push('(updated_at<? OR (updated_at=? AND id<?))');args.push(cursor[0],cursor[0],cursor[1])}
 const rows=(await db.prepare(`SELECT id,payload,updated_at FROM development_tasks WHERE ${where.join(' AND ')} ORDER BY updated_at DESC,id DESC LIMIT ?`).bind(...args,limit+1).all()).results??[],page=rows.slice(0,limit),last=page.at(-1)
 const result:any={available:true,tasks:page.map((r:any)=>{const task=JSON.parse(r.payload);if(task.appliedVersionId&&!task.observation&&!task.executionCheck)task.executionCheck={reasonCode:'no_qualifying_match',reason:executionReasons.no_qualifying_match};return task}),next:rows.length>limit&&last?JSON.stringify([last.updated_at,last.id]):null}
 await resolveDevelopmentSources(db,uid,result.tasks)
 if(taskId&&page.length){result.events=(await db.prepare('SELECT seq,event_type,at,payload FROM institutional_events WHERE uid=? AND task_id=? ORDER BY seq DESC LIMIT 100').bind(uid,taskId).all()).results?.map((r:any)=>({seq:r.seq,eventType:r.event_type,at:r.at,...JSON.parse(r.payload)}))??[];result.attempts=(await db.prepare('SELECT payload FROM development_attempts WHERE uid=? AND task_id=? ORDER BY updated_at DESC,id DESC LIMIT 100').bind(uid,taskId).all()).results?.map((r:any)=>JSON.parse(r.payload))??[]}
 return result
}

export async function developmentSummary(db:any,uid:string){
 if(!await developmentAvailable(db))return {available:false,statuses:[],lastEvent:null}
 const statuses=(await db.prepare('SELECT status,COUNT(*) AS count FROM development_tasks WHERE uid=? GROUP BY status').bind(uid).all()).results??[]
 const lastEvent=await db.prepare('SELECT seq,event_type,at FROM institutional_events WHERE uid=? ORDER BY seq DESC LIMIT 1').bind(uid).first()
 return {available:true,statuses,lastEvent}
}

/** Called by the server after reading this account's persisted complete report.
 * Loading a policy and observing a correction are separate facts. No client can
 * submit a task status or bypass this evidence match. */
export async function observeDevelopmentReport(db:any,uid:string,report:any,matchId:string,replayRef:string|null,now:number,mode?:'battalion'|'brigade',source?:DevelopmentReportSource){
 if(!await developmentAvailable(db)||!report||!matchId)return
 const {normalizeBehaviorProvenance,normalizeCareerSkillChecks}=await import('../shared/academy-provenance.mjs')
 const rows=(await db.prepare("SELECT id,payload FROM development_tasks WHERE uid=? AND status IN ('verified','applied','observed')").bind(uid).all()).results??[]
 for(const saved of rows){
  const task=JSON.parse(saved.payload) as DevelopmentTask
  if(!task.appliedVersionId||task.observation?.matchId===matchId&&(task.problemType!=='tactical-plan'||task.observation.tactic))continue
  let executionCheck=task.problemType==='tactical-plan'?tacticalExecutionCheck(task,report,matchId,now,mode):undefined
  const saveCheck=async()=>{if(!executionCheck||task.observation||task.executionCheck?.matchId===matchId&&task.executionCheck?.reasonCode===executionCheck.reasonCode)return;const next={...task,executionCheck,revision:task.revision+1};await db.prepare('UPDATE development_tasks SET revision=?,payload=? WHERE uid=? AND id=? AND revision=?').bind(next.revision,JSON.stringify(next),uid,task.taskId,task.revision).run()}
  let execution=false,corrected=false,eventId='',sector:number|undefined,tactic:NonNullable<DevelopmentTask['observation']>['tactic']
  if(task.problemType==='tactical-plan'){
   const proposed=task.proposedChange as {planId?:string;version?:number}|null,trace=report.tacticalExecution?.[task.commanderId]
   // A copied plan ID, a stale revision or an unexecuted branch is not evidence
   // of this assignment. The mode comes from the account-owned review record.
   if(!proposed||proposed.planId!==task.appliedVersionId||!Number.isSafeInteger(proposed.version)||!trace||trace.planId!==task.appliedVersionId||trace.version!==proposed.version||task.sourceMode&&task.sourceMode!==(mode??report.battleMode)||report.rulesVersion!==undefined&&report.rulesVersion!==task.engineVersion||!Array.isArray(trace.events)||trace.events.length>600||!trace.events.every((e:any)=>e&&e.planId===task.appliedVersionId&&e.version===proposed.version&&e.commander===task.commanderId)){await saveCheck();continue}
   const event=trace.events.find((e:any)=>e.status==='ordered'&&typeof e.branch==='string'&&e.branch.length>0&&Number.isFinite(e.seconds)&&e.seconds>=0&&e.action&&typeof e.action==='object'&&!Array.isArray(e.action)&&typeof e.action.type==='string'&&e.action.type.length>0)
   execution=!!event;eventId=event?`${event.planId}:${event.branch}:${event.seconds}`:''
   if(event){tactic={version:event.version,branch:event.branch,seconds:event.seconds,action:event.action};if(Number.isSafeInteger(trace.sector)&&trace.sector>=0&&trace.sector<9)sector=trace.sector}
  }else{
   const p=normalizeBehaviorProvenance(report.behaviorProvenance?.[task.commanderId])
   execution=!!p&&!p.projected&&!p.mixed&&p.rulesVersion===task.engineVersion&&versionId(task.commanderId,p.version)===task.appliedVersionId&&p.lessonIds.includes(task.sourceLessonId)
   if(execution){const check=normalizeCareerSkillChecks(report.skillChecks?.[task.commanderId]).find((c:any)=>c.kind===task.problemType&&c.recurrence===false);corrected=!!check;eventId=check?.evidenceIds?.[0]??`policy:${p!.version}`}
  }
  if(!execution){await saveCheck();continue}
  // Keep the actual correction receipt. A later unrelated execution cannot
  // replace its evidence while the task still claims an observed correction.
  if(task.status==='observed'&&!corrected)continue
  const reportSource=developmentReportSource(source)
  const status:DevelopmentStatus=corrected?'observed':task.status==='observed'?'observed':'applied',next={...task,status,revision:task.revision+1,updatedAt:now,...(executionCheck?{executionCheck}:{}),observation:{matchId,replayRef:replayRef??'',eventId,at:now,versionId:task.appliedVersionId,...(reportSource?{reportSource}:{}),...(sector===undefined?{}:{sector}),...(tactic?{tactic}:{})}}
  const encoded=JSON.stringify(next),type=corrected?'CORRECTION_OBSERVED':'TACTIC_APPLIED'
  await db.batch([
   db.prepare('UPDATE development_tasks SET revision=?,status=?,updated_at=?,payload=? WHERE uid=? AND id=? AND revision=?').bind(next.revision,status,now,encoded,uid,task.taskId,task.revision),
   db.prepare('INSERT OR IGNORE INTO institutional_events(uid,id,task_id,event_type,at,payload) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM development_tasks WHERE uid=? AND id=? AND revision=? AND payload=?)').bind(uid,`battle:${task.taskId}:${matchId}`,task.taskId,type,now,JSON.stringify({taskId:task.taskId,from:task.status,to:status,matchId,replayRef,...(reportSource?{reportSource}:{}),...(sector===undefined?{}:{sector}),eventId,correctionObserved:corrected,note:corrected?'В сохранённом эпизоде условие выполнено':'Подтверждено исполнение версии; улучшение результата этим фактом не доказано'}),uid,task.taskId,next.revision,encoded),
  ])
 }
}

/** Bounded append-only import of original archived training jobs. Historical
 * acceptance is retained as evidence, never promoted to a currently applied
 * policy. A live task always wins over its old imported projection. */
export async function backfillDevelopmentHistory(db:any,uid:string,now:number,pageSize=20){
 if(!await developmentAvailable(db))return {scanned:0,imported:0,available:false}
 const progress=await db.prepare("SELECT MAX(json_extract(payload,'$.cursor')) AS cursor FROM institutional_events WHERE uid=? AND event_type='REGISTRY_BACKFILL_PROGRESS'").bind(uid).first()
 const cursor=Number(progress?.cursor)||0,limit=Math.max(1,Math.min(40,Math.floor(pageSize)))
 const rows=(await db.prepare("SELECT seq,id,payload FROM academy_history WHERE uid=? AND kind='job' AND seq>? ORDER BY seq ASC LIMIT ?").bind(uid,cursor,limit).all()).results??[]
 if(!rows.length)return {scanned:0,imported:0,available:true,cursor}
 const {readAcademyWorkState}=await import('./academy-read.mjs'),state=await readAcademyWorkState(db,uid),statements:any[]=[],projected=new Map<string,any>(),attemptCounts=new Map<string,number>();let imported=0
 for(const row of rows){
  let job:any;try{job=JSON.parse(row.payload)}catch{continue}
  if(!job||typeof job.id!=='string'||typeof job.lessonId!=='string'||!validCommander(job.commander)||!['done','failed','pending','running'].includes(job.state))continue
  let lesson=state?.lessons?.find((l:any)=>l.id===job.lessonId)
  if(!lesson){const source=await db.prepare("SELECT payload FROM academy_history WHERE uid=? AND kind='lesson' AND id=?").bind(uid,job.lessonId).first();if(source)try{lesson=JSON.parse(source.payload)}catch{}}
  const taskId=`development:${encodeURIComponent(job.lessonId)}:${job.commander}`
  if(!attemptCounts.has(taskId))attemptCounts.set(taskId,Number((await db.prepare('SELECT COUNT(*) AS count FROM development_attempts WHERE uid=? AND task_id=?').bind(uid,taskId).first())?.count??0))
  if(!await db.prepare('SELECT id FROM development_attempts WHERE uid=? AND id=?').bind(uid,job.id).first())attemptCounts.set(taskId,attemptCounts.get(taskId)!+1)
  const proof=proofSummary(job.checkpoint?.result),historicalAccepted=proof?.accepted===true,at=Number(job.finishedAt??job.at)||0
  const oldRow=projected.has(taskId)?null:await db.prepare('SELECT payload FROM development_tasks WHERE uid=? AND id=?').bind(uid,taskId).first(),old=projected.get(taskId)??(oldRow?JSON.parse(oldRow.payload):null)
  const currentRules=proof?.rulesVersion===ACADEMY_RULES&&proof.defenseRules===2&&job.difficulty===ACADEMY_DIFFICULTY,status:DevelopmentStatus=!lesson?'blocked':job.state==='failed'?'blocked':job.state==='done'?(historicalAccepted?(currentRules?'verified':'blocked'):'rejected'):'blocked'
  const evidence=[...new Set([...(lesson?.evidenceIds??[]),`academy-history:job:${row.id}`])]
  const task={taskId,sourceInstitution:lesson?.assignment?.issuer??(lesson?.serviceTask?'service':lesson?.source?.type==='battle'?'staff':'academy'),sourceMatchId:lesson?.source?.type==='battle'?lesson.source.id:null,sourceReplayRef:null,sourceMode:lesson?.source?.mode??null,commanderId:job.commander,problemType:lesson?.kind??job.checkpoint?.kind??'unknown',evidenceRefs:evidence,proposedChange:job.patch??null,status,assignedInstitution:'academy',createdAt:lesson?.at??job.at??0,updatedAt:now,blockReason:!lesson?'Исходное описание задачи отсутствует; архив испытания сохранён':job.state==='failed'?job.error??'Архивное испытание прервано':historicalAccepted?'Историческое принятие сохранено; текущее назначение и применение не подтверждены':job.state!=='done'?'Архивная незавершённая попытка; автоматическое возобновление не приписывается':null,candidateVersionId:job.id,verificationResult:proof,appliedVersionId:null,objective:lesson?.assignment?.objective??lesson?.summary??'Архивная проверка командира',requiredAction:lesson?.assignment?.requiredAction??'',successCriterion:lesson?.assignment?.successCriterion??'',attempts:Math.max(attemptCounts.get(taskId)??1,old?.attempts??0),revision:(old?.revision??0)+1,sourceLessonId:job.lessonId,baselineVersionId:job.original?tuningFingerprint(job.original):null,engineVersion:proof?.rulesVersion??job.checkpoint?.rulesVersion??lesson?.rulesVersion??'unknown',historical:true,historicalAccepted,lastAttemptAt:at,trainingDifficulty:job.difficulty}
  const payload=JSON.stringify(task),attempt={candidateVersionId:job.id,taskId,commanderId:job.commander,state:job.state,candidateIndex:job.candidateIndex??null,patch:job.patch??null,baselineVersionId:task.baselineVersionId,tacticalFingerprint:job.tacticalFingerprint??null,engineVersion:task.engineVersion,pairs:job.checkpoint?.rows?.length??0,verification:proof,startedAt:job.at,finishedAt:job.finishedAt??null,error:job.error??null,historical:true,evidenceRef:`academy-history:job:${row.id}`,trainingDifficulty:job.difficulty}
  statements.push(db.prepare('INSERT OR IGNORE INTO development_attempts(uid,task_id,id,revision,updated_at,payload) VALUES(?,?,?,1,?,?)').bind(uid,taskId,job.id,now,JSON.stringify(attempt)))
  if(!old||old.historical===true&&Number(old.lastAttemptAt??0)<at){projected.set(taskId,task);statements.push(db.prepare("INSERT INTO development_tasks(uid,id,revision,status,commander,source_institution,updated_at,payload) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(uid,id) DO UPDATE SET revision=excluded.revision,status=excluded.status,updated_at=excluded.updated_at,payload=excluded.payload WHERE development_tasks.revision=? AND json_extract(development_tasks.payload,'$.historical')=1 AND COALESCE(json_extract(development_tasks.payload,'$.lastAttemptAt'),0)<?").bind(uid,taskId,task.revision,status,job.commander,task.sourceInstitution,now,payload,old?.revision??0,at))}
  statements.push(db.prepare("INSERT OR IGNORE INTO institutional_events(uid,id,task_id,event_type,at,payload) VALUES(?,?,?,'TASK_HISTORY_IMPORTED',?,?)").bind(uid,`history:job:${row.seq}`,taskId,now,JSON.stringify({taskId,attemptId:job.id,evidenceRef:`academy-history:job:${row.id}`,historicalAccepted,rulesVersion:task.engineVersion,note:'Импорт исходной архивной записи; новое обучение или применение не заявляется'})))
  imported++
 }
 const next=rows.at(-1).seq
 statements.push(db.prepare("INSERT OR IGNORE INTO institutional_events(uid,id,task_id,event_type,at,payload) VALUES(?,?,'','REGISTRY_BACKFILL_PROGRESS',?,?)").bind(uid,`registry-backfill:${next}`,now,JSON.stringify({cursor:next,scanned:rows.length,imported})))
 await db.batch(statements)
 return {available:true,scanned:rows.length,imported,cursor:next}
}

/** Appended in the same batch that creates the persisted review inbox item.
 * Caller must supply a server-read report, not unvalidated client claims. */
export async function reportEventStatements(db:any,uid:string,matchId:string,mode:string,evidence:any,now:number){
 if(!await developmentAvailable(db))return []
 const reportReady=!!evidence.report?.id||evidence.source==='championship'&&!!evidence.result
 if(!reportReady)return []
 const report=evidence.result??evidence.report,finished=Number(evidence.finishedAt??report.finishedAt),terminal=Number.isFinite(finished)&&finished>0||['captured','destroyed','simultaneous','exhausted'].includes(report.endReason)
 const types=terminal?['MATCH_COMPLETED','REPORT_READY']:['REPORT_READY']
 return types.map(type=>db.prepare("INSERT OR IGNORE INTO institutional_events(uid,id,task_id,event_type,at,payload) SELECT ?,?,'',?,?,? WHERE EXISTS(SELECT 1 FROM tactical_reviews WHERE uid=? AND id=? AND mode=?)").bind(uid,`report:${mode}:${matchId}:${type}`,type,now,JSON.stringify({matchId,mode,source:evidence.source,finishedAt:Number.isFinite(finished)?finished:null,title:evidence.title??null,note:type==='MATCH_COMPLETED'?'Завершение подтверждено сохранённым источником':'Отчёт сохранён; готовность полного повтора проверяется отдельно'}),uid,matchId,mode))
}
