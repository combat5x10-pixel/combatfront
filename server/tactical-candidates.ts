import {onTacticMap} from './tactical-map-publication'
import {tacticalContentHash} from '../src/game/tactics/fingerprint'
import {tacticalWorkFields} from './tactical-work-progress'
import {ACADEMY_RULES,academyTuning,tuningFingerprint,validCommander} from '../src/game/academy/domain'
import {validateTactic,type TacticalPlan} from '../src/game/tactics/domain'
import {startTacticVerification,advanceTacticVerification,tacticVerificationResult,conclusiveTacticRejection} from '../src/game/tactics/verification'
import {readTacticalPlans,tacticalTables} from './tactics'
import {developmentAvailable,developmentReportSource,type DevelopmentTask,type DevelopmentReportSource} from './development-registry'

const fail=(status:number,message:string):never=>{throw Object.assign(new Error(message),{status})}
const equivalent=(a:TacticalPlan,b:TacticalPlan)=>JSON.stringify({commander:a.commander,mode:a.mode,mapId:a.mapId,branches:a.branches,settings:a.settings})===JSON.stringify({commander:b.commander,mode:b.mode,mapId:b.mapId,branches:b.branches,settings:b.settings})
const available=async(db:any)=>(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tactical_candidates'").first())?.name==='tactical_candidates'
const payloadSummary=(row:any)=>{const p=JSON.parse(row.payload);return {id:row.id,status:row.status,baseVersion:p.base.version,candidateName:p.candidate.name,pairs:p.checkpoint?.result?.pairs??p.checkpoint?.rows?.length??p.checkpoint?.completedPairs??0,totalPairs:8,reason:p.reason??p.checkpoint?.result?.reason??null,createdAt:row.created_at,updatedAt:row.updated_at,appliedVersion:p.appliedVersion??null,scope:p.checkpoint?.result?.scope??(row.mode==='brigade'?'isolated-battalion-under-brigadier':'battalion'),completedScenarios:p.checkpoint?.completedScenarios??0}}
export async function readTacticalCandidates(db:any,uid:string,commander:string,mode:string){
 if(!await available(db))return []
 const rows=(await db.prepare(`SELECT ${tacticalWorkFields} FROM tactical_candidates WHERE uid=? AND commander=? AND mode=? ORDER BY updated_at DESC,id DESC LIMIT 10`).bind(uid,commander,mode).all()).results??[]
 const rechecksAvailable=(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tactical_rechecks'").first())?.name==='tactical_rechecks'
 return Promise.all(rows.map(async(row:any)=>{
  const summary={...row,completedScenarios:row.completedBattles}
  if(!rechecksAvailable)return summary
  const recheck=await db.prepare("SELECT status,json_extract(payload,'$.reason') AS reason FROM tactical_rechecks WHERE uid=? AND id=?").bind(uid,`recheck:${row.id}`).first()
  return recheck?{...summary,recheckStatus:recheck.status,recheckReason:recheck.reason}:summary
 }))
}
export async function currentTuning(db:any,uid:string,commander:string){
 const {readOperationalAcademy}=await import('./academy'),operational=await readOperationalAcademy(db,uid)
 if(!validCommander(commander))fail(400,'Проверка предназначена для 18 комбатов')
 const base=operational.trainingBaselines?.[commander]?.exam
 if(!base)fail(409,'Исходные настройки командира недоступны')
 const tuned=academyTuning(base,operational,commander,'exam')
 // Plans are frozen separately. The numeric profile is identical on both sides.
 const {tacticalPlans:_,...tuning}=tuned
 return tuning
}
async function registryStatements(db:any,uid:string,id:string,status:string,p:any,now:number,revision:number,storedPayload=JSON.stringify(p)){
 if(!await developmentAvailable(db))return []
 const taskId=`tactic-candidate:${id}`,oldRow=await db.prepare('SELECT payload FROM development_tasks WHERE uid=? AND id=?').bind(uid,taskId).first(),old=oldRow?JSON.parse(oldRow.payload):null
 const task:DevelopmentTask={taskId,sourceInstitution:p.base.mode==='brigade'?'staff':'academy',sourceMatchId:p.sourceMatchId??p.reviewed?.matchId??null,...(developmentReportSource(p.reviewed?.reportSource??p.sourceReportSource)?{sourceReportSource:developmentReportSource(p.reviewed?.reportSource??p.sourceReportSource)}:{}),sourceReplayRef:p.reviewed?.replayRef??null,sourceMode:p.base.mode,commanderId:p.base.commander,problemType:'tactical-plan',evidenceRefs:p.reviewed?.evidenceIds??[],proposedChange:{planId:p.candidate.id,version:p.candidate.version,name:p.candidate.name,mapId:p.candidate.mapId},status:status==='queued'?'analyzing':status==='testing'?'testing':status==='applied'?'applied':status==='rejected'?'rejected':status==='verified'?'verified':'blocked',assignedInstitution:'academy',createdAt:old?.createdAt??p.createdAt,updatedAt:now,blockReason:status==='blocked'?p.reason:null,candidateVersionId:id,verificationResult:p.checkpoint?.result?{defenseRules:p.checkpoint.defenseRules,accepted:p.checkpoint.result.accepted,pairs:p.checkpoint.result.pairs,reason:p.checkpoint.result.reason,rulesVersion:p.checkpoint.result.engineRules??ACADEMY_RULES}:null,appliedVersionId:p.appliedPlanId??null,objective:p.candidate.name,requiredAction:[p.candidate.intent,p.reviewed?.attribution].filter(Boolean).join(' '),successCriterion:'Парное сравнение полной схемы со сменой сторон и независимым контролем; улучшение без ухудшения критических показателей.',attempts:1,revision:(old?.revision??0)+1,sourceLessonId:'',baselineVersionId:p.base.id,engineVersion:ACADEMY_RULES}
 const encoded=JSON.stringify(task),guard='EXISTS (SELECT 1 FROM tactical_candidates WHERE uid=? AND id=? AND revision=? AND status=? AND payload=?)',args=[uid,id,revision,status,storedPayload]
 const statements=[db.prepare(`INSERT INTO development_tasks(uid,id,revision,status,commander,source_institution,updated_at,payload) SELECT ?,?,?,?,?,?,?,? WHERE ${guard} ON CONFLICT(uid,id) DO UPDATE SET revision=excluded.revision,status=excluded.status,updated_at=excluded.updated_at,payload=excluded.payload WHERE development_tasks.revision=?`).bind(uid,taskId,task.revision,task.status,task.commanderId,task.sourceInstitution,now,encoded,...args,old?.revision??0)]
 const type=status==='applied'?'TACTIC_APPLIED':status==='verified'?'TACTIC_VERIFIED':status==='rejected'?'CANDIDATE_REJECTED':status==='blocked'?'TASK_BLOCKED':'TRAINING_REQUESTED'
 for(const eventType of p.checkpoint?.result?.accepted&&status==='applied'?['TACTIC_VERIFIED',type]:[type])statements.push(db.prepare('INSERT OR IGNORE INTO institutional_events(uid,id,task_id,event_type,at,payload) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM development_tasks WHERE uid=? AND id=? AND revision=? AND payload=?)').bind(uid,`${taskId}:${task.revision}:${eventType}`,taskId,eventType,now,JSON.stringify({taskId,from:old?.status??null,to:task.status,revision:task.revision,candidateVersionId:id,appliedVersionId:task.appliedVersionId,reason:p.reason??p.checkpoint?.result?.reason??null}),uid,taskId,task.revision,encoded))
 return statements
}
type ReviewedSource={matchId:string;reportSource?:DevelopmentReportSource;replayRef:string|null;evidenceIds:string[];attribution?:string;labProof?:{digest:string;pairs:8;improvedPairs:number;baselineFingerprint:string;comparisonHash:string}}
export async function submitTacticalCandidate(db:any,uid:string,body:any,now=Date.now(),reviewed?:ReviewedSource){
 if(!await available(db)){if(reviewed)return {status:'schema_unavailable'};fail(503,'Хранилище проверок ещё не подготовлено')}
 if(!/^[-\w]{8,100}$/.test(body.requestId??''))fail(400,'Нужен постоянный идентификатор предложения')
 const proposed=validateTactic(body.plan)
 if(!validCommander(proposed.commander)||proposed.commander!==body.commander||proposed.mode!==body.mode)fail(400,'Адресат проверки не совпадает с досье')
 const existing=await db.prepare('SELECT * FROM tactical_candidates WHERE uid=? AND id=?').bind(uid,body.requestId).first()
 if(existing){const p=JSON.parse(existing.payload);if(!equivalent(p.candidate,proposed)||p.candidate.name!==proposed.name||p.candidate.intent!==proposed.intent||p.base.version!==body.expected||p.inheritedBase?.id!==body.inheritedBase?.id||p.inheritedBase?.version!==body.inheritedBase?.version)fail(409,'Этот идентификатор уже относится к другому предложению');return payloadSummary(existing)}
 const plans=(await readTacticalPlans(db,uid)).filter(p=>p.commander===proposed.commander&&p.mode===proposed.mode)
 const exact=plans.find(p=>p.mapId===proposed.mapId),general=plans.find(p=>p.mapId==='any')
 const inherited=body.inheritedBase
 if(inherited&&(exact||!general||general.id!==inherited.id||general.version!==inherited.version))fail(409,'Общая или местная тактика изменилась. Обновите досье перед проверкой')
 // The actual policy used on a new map is its assigned general policy. Scope
 // the experiment to that map without assigning an untested intermediate plan.
 const base=exact??(inherited&&general?{...general,mapId:proposed.mapId,version:1,basedOn:general.id}:undefined)
 if(!base||base.version!==body.expected)fail(409,'Тактика изменилась. Обновите досье перед проверкой')
 if(equivalent(base,proposed))fail(400,'Предложение не меняет исполняемые действия или настройки')
 const tuning=await currentTuning(db,uid,proposed.commander),candidate={...proposed,id:`candidate:${body.requestId}`,version:base.version+1,status:'assigned' as const,source:reviewed?'review' as const:'player' as const,createdAt:now}
 delete candidate.verification
 // Only an internal producer can supply a prior independent lab reference.
 // It buys a queue turn, never a positive verdict or extra compute credits.
 const proof=reviewed?.labProof
 const priority=proof?.pairs===8&&Number.isSafeInteger(proof.improvedPairs)&&proof.improvedPairs>=2&&proof.improvedPairs<=4
  &&/^[a-f0-9]{64}$/.test(proof.digest)&&proof.baselineFingerprint===tuningFingerprint(tuning)
  &&proof.comparisonHash===tacticalContentHash([base,proposed.branches,proposed.settings,ACADEMY_RULES])
 const source=reviewed?{...reviewed}:undefined
 if(source&&!priority)delete source.labProof
 const payload={base,candidate,tuning,...(priority?{turnAt:0}:{}),...(inherited?{inheritedBase:{id:inherited.id,version:inherited.version}}:{}),...(source?{reviewed:source}:{}),createdAt:now,credits:0,reason:null,checkpoint:startTacticVerification(base,candidate,tuning),...(source?.matchId?{sourceMatchId:source.matchId}:typeof body.reportId==='string'?{sourceMatchId:body.reportId}:{}),...(developmentReportSource(source?.reportSource??body.reportSource)?{sourceReportSource:developmentReportSource(source?.reportSource??body.reportSource)}:{})}
 const competing=priority?" AND json_type(payload,'$.reviewed.labProof')='object'":""
 const guard=reviewed?` WHERE NOT EXISTS(SELECT 1 FROM tactical_candidates WHERE uid=? AND commander=? AND mode=? AND status IN ('queued','testing','verified')${competing})`:''
 const guardArgs=reviewed?[uid,base.commander,base.mode]:[]
 await db.batch([db.prepare(`INSERT OR IGNORE INTO tactical_candidates(uid,id,commander,mode,map_id,status,revision,lease_until,created_at,updated_at,payload) SELECT ?,?,?,?,?,'queued',1,0,?,?,?${guard}`).bind(uid,body.requestId,base.commander,base.mode,base.mapId,now,now,JSON.stringify(payload),...guardArgs),...await registryStatements(db,uid,body.requestId,'queued',payload,now,1)])
 const committed=await db.prepare('SELECT * FROM tactical_candidates WHERE uid=? AND id=?').bind(uid,body.requestId).first()
 if(!committed&&reviewed)return {status:'already_testing'}
 const saved=JSON.parse(committed.payload)
 if(!equivalent(saved.candidate,proposed)||saved.candidate.name!==proposed.name||saved.candidate.intent!==proposed.intent||saved.base.version!==body.expected||saved.inheritedBase?.id!==body.inheritedBase?.id||saved.inheritedBase?.version!==body.inheritedBase?.version)fail(409,'Этот идентификатор уже относится к другому предложению')
 return payloadSummary(committed)
}

/** At most one full-battle continuation per invocation, with a persistent lease,
 * immutable experiment and shared account simulation credits. No model calls. */
export async function processTacticalCandidates(db:any,uid:string,now=Date.now(),dependencies:{advance?:typeof advanceTacticVerification;env?:any}={}){
 if(!await available(db))return {advanced:false,reason:'schema_unavailable'}
 const {readAcademyState}=await import('./academy-history.mjs'),state=await readAcademyState(db,uid)
 if(!state?.background||state.institutionPolicies?.academy?.enabled===false)return {advanced:false,reason:'paused'}
 const row=await db.prepare("SELECT * FROM tactical_candidates WHERE uid=? AND status IN ('queued','testing','verified') AND lease_until<=? AND (?=1 OR json_type(payload,'$.reviewed') IS NULL) ORDER BY CASE WHEN status='verified' THEN 0 ELSE 1 END,COALESCE(json_extract(payload,'$.turnAt'),created_at),created_at,id LIMIT 1").bind(uid,now,state.trainingAuthority==='respect_orders'?0:1).first()
 if(!row)return {advanced:false,reason:'empty'}
 const token=crypto.randomUUID(),claim=await db.prepare("UPDATE tactical_candidates SET lease_token=?,lease_until=? WHERE uid=? AND id=? AND revision=? AND lease_until<=? AND status IN ('queued','testing','verified')").bind(token,now+120000,uid,row.id,row.revision,now).run()
 if(!claim.meta?.changes)return {advanced:false,reason:'leased'}
 let p:any;try{p=await hydrateCandidatePayload(row.payload,uid,row.id,dependencies.env)}catch(error){await db.prepare("UPDATE tactical_candidates SET lease_token=NULL,lease_until=?,payload=json_set(payload,'$.turnAt',?,'$.slicesWithoutPair',0) WHERE uid=? AND id=? AND lease_token=?").bind(now+10000,now,uid,row.id,token).run();return {advanced:false,reason:'evidence_unavailable'}}
 const revision=row.revision+1
 if(p.reviewed&&state.trainingAuthority==='respect_orders'){
  await db.prepare('UPDATE tactical_candidates SET lease_token=NULL,lease_until=? WHERE uid=? AND id=? AND lease_token=?').bind(now+60000,uid,row.id,token).run()
  return {advanced:false,reason:'automatic_review_paused'}
 }
 const finish=async(status:string,retryAt=0)=>{
  if(retryAt>now){p.turnAt=now;p.slicesWithoutPair=0}
  const storedPayload=await encodeCandidatePayload(p,uid,row.id,dependencies.env)
  const result=await db.batch([db.prepare('UPDATE tactical_candidates SET status=?,revision=?,lease_token=NULL,lease_until=?,updated_at=?,payload=? WHERE uid=? AND id=? AND revision=? AND lease_token=?').bind(status,revision,retryAt,now,storedPayload,uid,row.id,row.revision,token),...await registryStatements(db,uid,row.id,status,p,now,revision,storedPayload)])
  return {advanced:!!result[0]?.meta?.changes,status,id:row.id}
 }
 try{
  const plans=(await readTacticalPlans(db,uid)).filter(plan=>plan.commander===row.commander&&plan.mode===row.mode)
  const exact=plans.find(plan=>plan.mapId===row.map_id),general=plans.find(plan=>plan.mapId==='any')
  const current=p.inheritedBase?(!exact&&general?.id===p.inheritedBase.id&&general?.version===p.inheritedBase.version?{...general,mapId:row.map_id,version:1,basedOn:general.id} as TacticalPlan:undefined):exact
  const tuning=await currentTuning(db,uid,row.commander)
  if(!current||current.version!==p.base.version||!equivalent(current,p.base)||tuningFingerprint(tuning)!==tuningFingerprint(p.tuning)){p.reason='Исходная тактика или профиль изменились. Сохранённая проверка требует нового предложения.';return finish('blocked')}
  if(p.checkpoint.defenseRules!==2){
   // Existing evidence is addressable by candidate id. Never overwrite it or
   // reserve more simulations for a proof that can no longer be adopted.
   if(p.checkpoint.active||p.checkpoint.pendingBefore||p.checkpoint.rows.length||p.checkpoint.result||p.checkpoint.startedScenarios){
    p.reason='Проверка сохранена для прежней версии обороны. Назначение требует новой проверки.'
    return finish('blocked')
   }
   p.checkpoint=startTacticVerification(p.base,p.candidate,p.tuning)
   p.reason='Проверка поставлена в очередь для текущей версии обороны.'
   return finish('queued')
  }
  const stopOnEvidence=()=>{
   const verdict=conclusiveTacticRejection(p.checkpoint)
   if(!verdict)return false
   p.reason=verdict.reason
   p.checkpoint.result=verdict
   return true
  }
  // Older version-142 checkpoints can already carry a decisive completed pair.
  if(stopOnEvidence())return finish('rejected')
  const priorPairs=p.checkpoint.rows.length
  if(!p.checkpoint.result){
   if(!p.checkpoint.active&&!p.credits){const {reserveTacticalCompute}=await import('./academy');p.credits=await reserveTacticalCompute(db,uid,now,2);if(!p.credits){p.reason='Дневной бюджет испытаний исчерпан. Предложение сохранено до следующего разрешённого запуска.';return finish('queued',(Math.floor(now/86400000)+1)*86400000)}
    // Persist reservation before CPU: a killed execution resumes paid work.
    const saved=await db.prepare('UPDATE tactical_candidates SET payload=? WHERE uid=? AND id=? AND revision=? AND lease_token=?').bind(await encodeCandidatePayload(p,uid,row.id,dependencies.env),uid,row.id,row.revision,token).run();if(!saved.meta?.changes)return {advanced:false,reason:'lease_lost'}
   }
   const started=p.checkpoint.startedScenarios??0
   p.checkpoint=await onTacticMap(db,uid,p.checkpoint.base?.mapId,()=>(dependencies.advance??advanceTacticVerification)(p.checkpoint,{maxTicks:1200,budgetMs:1200,maxNewScenarios:p.credits?1:0}))
   const launched=(p.checkpoint.startedScenarios??0)-started
   if(launched<0||launched>1||launched>p.credits)throw new Error('Нарушен размер вычислительного шага')
   // Work on one experiment through to its verdict. A particularly long
   // unfinished pair gives other commanders a turn after 24 persisted slices.
   p.slicesWithoutPair=p.checkpoint.rows.length>priorPairs?0:(p.slicesWithoutPair??0)+1
   if(p.slicesWithoutPair>=24){p.turnAt=now;p.slicesWithoutPair=0}
   p.credits-=launched;await archiveCandidatePairs(p,uid,row.id,dependencies.env);p.reason=p.checkpoint.result?.reason??'Проверка продолжается с сохранённого состояния'
  }
  if(!p.checkpoint.result&&p.checkpoint.rows.length>priorPairs&&stopOnEvidence())return finish('rejected')
  if(!p.checkpoint.result)return finish('testing')
  // A persisted verdict never bypasses engine/frozen-input validation.
  p.checkpoint=await onTacticMap(db,uid,p.checkpoint.base?.mapId,()=>advanceTacticVerification(p.checkpoint,{maxNewScenarios:0}))
  p.checkpoint.result=tacticVerificationResult(p.checkpoint);p.reason=p.checkpoint.result.reason
  if(!p.checkpoint.result.accepted)return finish('rejected')
  if(p.checkpoint.defenseRules!==2){p.reason='Проверка сохранена для прежней версии обороны. Назначение требует новой проверки.';return finish('blocked')}
  await archiveCandidatePairs(p,uid,row.id,dependencies.env)
  // Plan insertion, candidate receipt and institutional event are one D1 batch.
  // The base version and lease must both still be current at the write boundary.
  await tacticalTables(db)
  const accountVersion=Number((await db.prepare('SELECT version FROM academy_accounts WHERE uid=?').bind(uid).first())?.version??0),enemyVersion=Number((await db.prepare('SELECT version FROM enemy_profiles WHERE uid=?').bind(uid).first())?.version??0),friendlyVersion=Number((await db.prepare('SELECT version FROM brigade_briefings WHERE uid=?').bind(uid).first())?.version??0)
  const latestState=await readAcademyState(db,uid)
  if(!latestState?.background||latestState.institutionPolicies?.academy?.enabled===false||p.reviewed&&latestState.trainingAuthority==='respect_orders'){p.reason='Проверка сохранена; автоматическое назначение приостановлено игроком';return finish('verified')}
  const latestTuning=await currentTuning(db,uid,row.commander)
  if(tuningFingerprint(latestTuning)!==tuningFingerprint(p.tuning)){p.reason='Профиль изменился во время проверки';return finish('blocked')}
  const plan:TacticalPlan={...p.candidate,id:p.candidate.id,version:p.candidate.version,createdAt:now,source:'review',basedOn:row.id,status:'assigned',verification:{defenseRules:2,candidateId:row.id,accepted:true,at:now,rulesVersion:ACADEMY_RULES,scope:p.checkpoint.result.scope}}
  p.appliedVersion=plan.version;p.appliedPlanId=plan.id
  const planPayload=JSON.stringify(plan),storedPayload=await encodeCandidatePayload(p,uid,row.id,dependencies.env),guard="EXISTS (SELECT 1 FROM tactical_candidates WHERE uid=? AND id=? AND revision=? AND lease_token=?) AND COALESCE((SELECT MAX(version) FROM tactical_plans WHERE uid=? AND commander=? AND mode=? AND map_id=?),1)=? AND COALESCE((SELECT version FROM academy_accounts WHERE uid=?),0)=? AND COALESCE((SELECT version FROM enemy_profiles WHERE uid=?),0)=? AND COALESCE((SELECT version FROM brigade_briefings WHERE uid=?),0)=?"
  const inheritedGuard=p.inheritedBase?" AND NOT EXISTS(SELECT 1 FROM tactical_plans WHERE uid=? AND commander=? AND mode=? AND map_id=?) AND COALESCE((SELECT MAX(version) FROM tactical_plans WHERE uid=? AND commander=? AND mode=? AND map_id='any'),1)=?":''
  const inheritedArgs=p.inheritedBase?[uid,row.commander,row.mode,row.map_id,uid,row.commander,row.mode,p.inheritedBase.version]:[]
  const result=await db.batch([
   db.prepare(`INSERT INTO tactical_plans(uid,mode,commander,map_id,version,payload) SELECT ?,?,?,?,?,? WHERE ${guard}${inheritedGuard}`).bind(uid,row.mode,row.commander,row.map_id,plan.version,planPayload,uid,row.id,row.revision,token,uid,row.commander,row.mode,row.map_id,p.base.version,uid,accountVersion,uid,enemyVersion,uid,friendlyVersion,...inheritedArgs),
   db.prepare('UPDATE tactical_candidates SET status=?,revision=?,lease_until=0,lease_token=NULL,updated_at=?,payload=? WHERE uid=? AND id=? AND revision=? AND lease_token=? AND EXISTS(SELECT 1 FROM tactical_plans WHERE uid=? AND commander=? AND mode=? AND map_id=? AND version=? AND payload=?)').bind('applied',revision,now,storedPayload,uid,row.id,row.revision,token,uid,row.commander,row.mode,row.map_id,plan.version,planPayload),
   db.prepare('INSERT OR IGNORE INTO tactical_journal(uid,id,commander,mode,at,payload) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM tactical_candidates WHERE uid=? AND id=? AND revision=? AND status=?)').bind(uid,`candidate:${row.id}:accepted`,row.commander,row.mode,now,JSON.stringify({kind:'training-result',actor:'Академия · проверка схемы',title:plan.name,text:p.checkpoint.result.reason,plan,verification:p.checkpoint.result}),uid,row.id,revision,'applied'),
   ...await registryStatements(db,uid,row.id,'applied',p,now,revision,storedPayload),
  ])
  if(!result[1]?.meta?.changes)return {advanced:false,reason:'state_conflict'}
  return {advanced:true,status:'applied',id:row.id}
 }catch(error){
  p.reason=(error as Error).message
  const permanent=[400,409,413].includes(Number((error as any)?.status))||/Исходная тактика|правила проверки|размер вычислительного|Сохранённый.*поврежд|Отсутствует исходная половина/.test(p.reason)
  if(permanent)return finish('blocked')
  p.retryFailures=(p.retryFailures??0)+1;p.reason='Временная ошибка: '+p.reason+'. Сохранённая проверка будет продолжена.'
  try{return await finish('testing',now+Math.min(3600000,10000*2**Math.min(9,p.retryFailures-1)))}catch{await db.prepare('UPDATE tactical_candidates SET lease_until=?,lease_token=NULL WHERE uid=? AND id=? AND lease_token=?').bind(now+10000,uid,row.id,token).run();return {advanced:false,reason:'storage_unavailable'}}
 }
}

export async function hasPendingTacticalCandidates(db:any,uid:string,now:number,includeAutomatic=true){
 if(!await available(db))return false
 return !!await db.prepare("SELECT id FROM tactical_candidates WHERE uid=? AND status IN ('queued','testing','verified') AND lease_until<=? AND (?=1 OR json_type(payload,'$.reviewed') IS NULL) LIMIT 1").bind(uid,now,includeAutomatic?1:0).first()
}
const hash=async(text:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,'0')).join('')
async function archiveCandidatePairs(p:any,uid:string,id:string,env?:any){
 if(!env?.REPLAYS)return
 for(const row of p.checkpoint.rows){
  if(row.evidenceRef||!row.beforeVisual||!row.afterVisual)continue
  const data=JSON.stringify({beforeVisual:row.beforeVisual,afterVisual:row.afterVisual}),sha256=await hash(data),key=`tactic-candidates/${encodeURIComponent(uid)}/${encodeURIComponent(id)}/${row.index}/${sha256}.json`
  // Immutable content-addressed object is complete before its D1 reference.
  await env.REPLAYS.put(key,data)
  row.evidenceRef={key,sha256};delete row.beforeVisual;delete row.afterVisual
 }
}
export async function readTacticalCandidateEvidence(db:any,uid:string,commander:string,mode:string,id:string,index:number,env?:any){
 if(!Number.isSafeInteger(index)||index<0||index>7)fail(400,'Неверная пара испытания')
 if(!await available(db))fail(503,'Хранилище проверок ещё не подготовлено')
 const saved=await db.prepare('SELECT payload FROM tactical_candidates WHERE uid=? AND id=? AND commander=? AND mode=?').bind(uid,id,commander,mode).first()
 if(!saved)fail(404,'Проверка не найдена')
 const p=await hydrateCandidatePayload(saved.payload,uid,id,env),row=p.checkpoint.rows[index]
 if(!row)fail(409,'Эта пара ещё не завершена; результат не подменяется промежуточным')
 let visuals={beforeVisual:row.beforeVisual,afterVisual:row.afterVisual}
 if(row.evidenceRef){
  const key=row.evidenceRef.key,prefix=`tactic-candidates/${encodeURIComponent(uid)}/${encodeURIComponent(id)}/${index}/`
  if(typeof key!=='string'||!key.startsWith(prefix)||!env?.REPLAYS)fail(503,'Архив доказательств недоступен')
  const object=await env.REPLAYS.get(key);if(!object)fail(503,'Блок доказательства не найден')
  const text=await object.text();if(await hash(text)!==row.evidenceRef.sha256)fail(503,'Контрольная сумма доказательства не совпадает')
  visuals=JSON.parse(text)
 }
 return {...visuals,beforeExecution:row.beforeExecution,afterExecution:row.afterExecution,reason:p.reason??p.checkpoint.result?.reason??'Проверка продолжается',pairs:p.checkpoint.rows.length,totalPairs:8,index,holdout:row.holdout,scope:p.checkpoint.result?.scope??(mode==='brigade'?'brigade_sector':'battalion')}
}

/** A long unfinished battle must not grow its D1 row indefinitely. The complete
 * checkpoint is immutable in R2 before a small manifest replaces it in D1. */
export async function encodeCandidatePayload(p:any,uid:string,id:string,env?:any):Promise<string>{
 const raw=JSON.stringify(p),bytes=new TextEncoder().encode(raw).length
 if(bytes<=700000)return raw
 if(!env?.REPLAYS)throw Object.assign(new Error('Для продолжения большого испытания требуется архив повторов'),{status:503})
 const data=JSON.stringify(p.checkpoint),sha256=await hash(data),key=`tactic-candidates/${encodeURIComponent(uid)}/${encodeURIComponent(id)}/checkpoints/${sha256}.json`
 await env.REPLAYS.put(key,data)
 const cp=p.checkpoint
 return JSON.stringify({...p,checkpoint:{completedPairs:cp.rows.length,activeVariant:cp.active?.variant,activeSeconds:cp.active?.bout?.game?.time,activeTicks:cp.active?.bout?.ticks,startedScenarios:cp.startedScenarios,completedScenarios:cp.completedScenarios,result:cp.result},checkpointRef:{key,sha256}})
}
export async function hydrateCandidatePayload(raw:string,uid:string,id:string,env?:any){
 const p=JSON.parse(raw)
 if(!p.checkpointRef)return p
 const ref=p.checkpointRef,prefix=`tactic-candidates/${encodeURIComponent(uid)}/${encodeURIComponent(id)}/checkpoints/`
 if(typeof ref.key!=='string'||!ref.key.startsWith(prefix)||!env?.REPLAYS)fail(503,'Архив незавершённого испытания недоступен')
 const object=await env.REPLAYS.get(ref.key);if(!object)fail(503,'Сохранённый шаг испытания не найден')
 const text=await object.text();if(await hash(text)!==ref.sha256)fail(503,'Контрольная сумма испытания не совпадает')
 p.checkpoint=JSON.parse(text);delete p.checkpointRef;return p
}
