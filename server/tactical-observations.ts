import {onTacticMap} from './tactical-map-publication'
import {ACADEMY_RULES,tuningFingerprint,validCommander} from '../src/game/academy/domain'
import {tacticalContentHash} from '../src/game/tactics/fingerprint'
import {advanceTacticVerification,startTacticRecheck,tacticRegressionEvidence} from '../src/game/tactics/verification'
import type {TacticalPlan} from '../src/game/tactics/domain'
import {currentTuning,encodeCandidatePayload,hydrateCandidatePayload} from './tactical-candidates'
import {readTacticalPlans} from './tactics'
import {developmentAvailable} from './development-registry'

const available=async(db:any)=>(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tactical_rechecks'").first())?.name==='tactical_rechecks'
const concernReason='В двух различных завершённых боях после применения этой схемы потеряно орудие. Бои не являются сопоставимым экспериментом и не доказывают причину потери; назначена независимая парная перепроверка.'
const policyIdentity=(p:TacticalPlan)=>tacticalContentHash([p.id,p.version,p.commander,p.mode,p.mapId,p.settings,p.branches])
const applied=(plan:TacticalPlan|undefined,p:any,id:string)=>!!plan&&plan.id===p.appliedPlanId&&plan.version===p.appliedVersion&&plan.verification?.candidateId===id&&plan.verification?.accepted===true&&plan.verification.rulesVersion===ACADEMY_RULES&&plan.verification.defenseRules===2&&plan.verification.scope===(plan.mode==='brigade'?'brigade_sector':'battalion')

/** Only saves observations and an immutable recheck request. No simulation or
 * outcome attribution occurs in the report delivery/review request. */
export async function observeTacticalReport(db:any,uid:string,reportId:string,mode:string,report:any,now=Date.now(),dependencies:{env?:any}={}){
 if(!await available(db)||!report||report.id!==reportId||!['battalion','brigade'].includes(mode))return
 const plans=await readTacticalPlans(db,uid)
 for(const [commander,o] of Object.entries(report.tacticalObservations??{}) as [string,any][]){
  const trace=report.tacticalExecution?.[commander]
  if(!validCommander(commander)||o?.revision!==1||o.complete!==true||o.concern!=='terminal_gun_loss'||!Array.isArray(o.evidenceIds)||!o.evidenceIds.length||o.evidenceIds.length>12||!o.evidenceIds.every((id:any)=>typeof id==='string'&&id.length>0&&id.length<240)||!trace||trace.dropped!==0||trace.planId!==o.planId||trace.version!==o.version||!Array.isArray(trace.events)||!trace.events.length||trace.events.length>600||!trace.events.every((e:any)=>e.planId===o.planId&&e.version===o.version&&e.commander===commander)||!trace.events.some((e:any)=>e.status==='ordered'&&e.action))continue
  const current=plans.find(p=>p.commander===commander&&p.mode===mode&&p.mapId===o.mapId)??plans.find(p=>p.commander===commander&&p.mode===mode&&p.mapId==='any')
  if(!current||current.id!==o.planId||current.version!==o.version||!current.verification)continue
  const candidateId=current.verification.candidateId,row=await db.prepare("SELECT * FROM tactical_candidates WHERE uid=? AND id=? AND status='applied'").bind(uid,candidateId).first()
  if(!row)continue
  const candidate=await hydrateCandidatePayload(row.payload,uid,candidateId,dependencies.env)
  if(!applied(current,candidate,candidateId)||candidate.checkpoint?.result?.accepted!==true)continue
  const id=tacticalContentHash([mode,reportId,commander]),currentPayload=JSON.stringify(current)
  await db.prepare('INSERT OR IGNORE INTO tactical_observations(uid,id,candidate_id,report_id,commander,mode,created_at,payload) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM tactical_candidates WHERE uid=? AND id=? AND status=? AND payload=?) AND EXISTS(SELECT 1 FROM tactical_plans WHERE uid=? AND mode=? AND commander=? AND map_id=? AND version=? AND payload=?) AND (SELECT MAX(version) FROM tactical_plans WHERE uid=? AND mode=? AND commander=? AND map_id=?)=?').bind(uid,id,candidateId,reportId,commander,mode,now,JSON.stringify({reportId,mode,observation:o,trace:{planId:trace.planId,version:trace.version,side:trace.side,sector:trace.sector,orderedEvent:trace.events.findIndex((e:any)=>e.status==='ordered'&&e.action),sha256:tacticalContentHash(trace)},at:now,interpretation:'concern_only'}),uid,candidateId,'applied',row.payload,uid,mode,commander,current.mapId,current.version,currentPayload,uid,mode,commander,current.mapId,current.version).run()
  // One predetermined experiment per assigned version. Further reports remain
  // available, but never redraw seeds until a negative result is obtained.
  const recheckId=`recheck:${candidateId}`
  if(await db.prepare('SELECT id FROM tactical_rechecks WHERE uid=? AND id=?').bind(uid,recheckId).first())continue
  const evidence=(await db.prepare('SELECT id,report_id,payload FROM tactical_observations WHERE uid=? AND candidate_id=? ORDER BY created_at ASC,report_id ASC,id ASC LIMIT 2').bind(uid,candidateId).all()).results??[]
  if(evidence.length<2||evidence[0].report_id===evidence[1].report_id)continue
  const checkpoint=startTacticRecheck(candidate.checkpoint,evidence.map((e:any)=>e.id)),p={base:candidate.checkpoint.base,candidate:candidate.checkpoint.candidate,tuning:candidate.checkpoint.tuning,checkpoint,credits:0,sourceCandidateId:candidateId,sourceProof:candidate.checkpoint.fingerprint,observations:evidence.map((e:any)=>({id:e.id,reportId:e.report_id})),appliedPlan:current,reason:concernReason,createdAt:now}
  await db.prepare("INSERT OR IGNORE INTO tactical_rechecks(uid,id,candidate_id,commander,mode,map_id,status,revision,lease_until,created_at,updated_at,payload) SELECT ?,?,?,?,?,?,'queued',1,0,?,?,? WHERE EXISTS(SELECT 1 FROM tactical_candidates WHERE uid=? AND id=? AND status='applied' AND payload=?)").bind(uid,recheckId,candidateId,commander,mode,current.mapId,now,now,await encodeCandidatePayload(p,uid,recheckId,dependencies.env),uid,candidateId,row.payload).run()
 }
}

export async function hasPendingTacticalObservations(db:any,uid:string,now:number){
 return await available(db)&&!!await db.prepare("SELECT id FROM tactical_rechecks WHERE uid=? AND status IN ('queued','testing','verified') AND lease_until<=? LIMIT 1").bind(uid,now).first()
}

/** One continuation uses the same account budget as ordinary training. The
 * recheck and its evidence never replace the original accepted experiment. */
export async function processTacticalObservations(db:any,uid:string,now=Date.now(),dependencies:{env?:any;advance?:typeof advanceTacticVerification}={}){
 if(!await available(db))return {advanced:false,reason:'schema_unavailable'}
 const {readAcademyState}=await import('./academy-history.mjs'),state=await readAcademyState(db,uid)
 if(!state?.background||state.institutionPolicies?.academy?.enabled===false)return {advanced:false,reason:'paused'}
 const row=await db.prepare("SELECT * FROM tactical_rechecks WHERE uid=? AND status IN ('queued','testing','verified') AND lease_until<=? ORDER BY updated_at ASC,id ASC LIMIT 1").bind(uid,now).first()
 if(!row)return {advanced:false,reason:'empty'}
 const token=crypto.randomUUID(),revision=row.revision+1,claim=await db.prepare("UPDATE tactical_rechecks SET lease_token=?,lease_until=? WHERE uid=? AND id=? AND revision=? AND lease_until<=? AND status IN ('queued','testing','verified')").bind(token,now+120000,uid,row.id,row.revision,now).run()
 if(!claim.meta?.changes)return {advanced:false,reason:'leased'}
 let p:any
 try{p=await hydrateCandidatePayload(row.payload,uid,row.id,dependencies.env)}catch{await db.prepare('UPDATE tactical_rechecks SET lease_token=NULL,lease_until=? WHERE uid=? AND id=? AND lease_token=?').bind(now+10000,uid,row.id,token).run();return {advanced:false,reason:'evidence_unavailable'}}
 const finish=async(status:string,retryAt=0)=>{
  const encoded=await encodeCandidatePayload(p,uid,row.id,dependencies.env),statements=[db.prepare('UPDATE tactical_rechecks SET status=?,revision=?,lease_token=NULL,lease_until=?,updated_at=?,payload=? WHERE uid=? AND id=? AND revision=? AND lease_token=?').bind(status,revision,retryAt,now,encoded,uid,row.id,row.revision,token)]
  if(['retained','blocked'].includes(status))statements.push(db.prepare('INSERT OR IGNORE INTO tactical_journal(uid,id,commander,mode,at,payload) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM tactical_rechecks WHERE uid=? AND id=? AND revision=? AND status=?)').bind(uid,`${row.id}:${status}`,row.commander,row.mode,now,JSON.stringify({kind:'training-result',actor:'Академия · повторная проверка',title:p.candidate.name,text:p.reason,recheckId:row.id,regression:p.regression,observations:p.observations}),uid,row.id,revision,status))
  const result=await db.batch(statements);return {advanced:!!result[0]?.meta?.changes,status,id:row.id}
 }
 try{
  const candidateRow=await db.prepare("SELECT * FROM tactical_candidates WHERE uid=? AND id=? AND status='applied'").bind(uid,row.candidate_id).first()
  if(!candidateRow){p.reason='Исходное назначение не подтверждено; автоматический откат запрещён.';return await finish('blocked')}
  const accepted=await hydrateCandidatePayload(candidateRow.payload,uid,row.candidate_id,dependencies.env),current=(await readTacticalPlans(db,uid)).find(plan=>plan.commander===row.commander&&plan.mode===row.mode&&plan.mapId===row.map_id)
  if(!applied(current,accepted,row.candidate_id)||policyIdentity(current!)!==policyIdentity(accepted.checkpoint.candidate)||policyIdentity(p.base)!==policyIdentity(accepted.checkpoint.base)||policyIdentity(p.candidate)!==policyIdentity(accepted.checkpoint.candidate)||tuningFingerprint(p.tuning)!==tuningFingerprint(accepted.checkpoint.tuning)||JSON.stringify(current)!==JSON.stringify(p.appliedPlan)||accepted.checkpoint.fingerprint!==p.sourceProof||p.checkpoint.reviewOf!==p.sourceProof||tuningFingerprint(await currentTuning(db,uid,row.commander))!==tuningFingerprint(p.tuning)){
   p.reason='Назначенная тактика, исходный профиль или правила изменились; автоматический откат запрещён.';return await finish('blocked')
  }
  // Reconstruct the expected experiment from immutable accepted proof + IDs.
  if(startTacticRecheck(accepted.checkpoint,p.observations.map((o:any)=>o.id)).fingerprint!==p.checkpoint.fingerprint){p.reason='Состав независимого испытания изменился; откат запрещён.';return await finish('blocked')}
  if(!p.checkpoint.result){
   if(!p.checkpoint.active&&!p.credits){
    const {reserveTacticalCompute}=await import('./academy');p.credits=await reserveTacticalCompute(db,uid,now,2)
    if(!p.credits){p.reason='Бюджет исчерпан; сохранённая перепроверка ожидает следующего разрешённого запуска.';return await finish('queued')}
    const saved=await db.prepare('UPDATE tactical_rechecks SET payload=? WHERE uid=? AND id=? AND revision=? AND lease_token=?').bind(await encodeCandidatePayload(p,uid,row.id,dependencies.env),uid,row.id,row.revision,token).run();if(!saved.meta?.changes)return {advanced:false,reason:'lease_lost'}
   }
   const started=p.checkpoint.startedScenarios
   p.checkpoint=await onTacticMap(db,uid,p.checkpoint.base?.mapId,()=>(dependencies.advance??advanceTacticVerification)(p.checkpoint,{maxTicks:1200,budgetMs:1200,maxNewScenarios:p.credits?1:0}))
   const launched=p.checkpoint.startedScenarios-started
   if(launched<0||launched>1||launched>p.credits)throw Object.assign(new Error('Нарушен размер вычислительного шага'),{status:409})
   p.credits-=launched;p.reason='Независимая перепроверка продолжается с сохранённого состояния.'
  }
  if(!p.checkpoint.result)return await finish('testing')
  p.checkpoint=await onTacticMap(db,uid,p.checkpoint.base?.mapId,()=>advanceTacticVerification(p.checkpoint,{maxNewScenarios:0}));p.regression=tacticRegressionEvidence(p.checkpoint)
  if(!p.regression.complete){p.reason='Неполное доказательство; автоматический откат запрещён.';return await finish('blocked')}
  if(!p.regression.confirmed){p.reason='Независимые парные испытания не подтвердили ухудшение критических показателей. Назначение сохранено; это не новое принятие тактики.';return await finish('retained')}
  const accountVersion=Number((await db.prepare('SELECT version FROM academy_accounts WHERE uid=?').bind(uid).first())?.version??0),enemyVersion=Number((await db.prepare('SELECT version FROM enemy_profiles WHERE uid=?').bind(uid).first())?.version??0),friendlyVersion=Number((await db.prepare('SELECT version FROM brigade_briefings WHERE uid=?').bind(uid).first())?.version??0)
  const latestState=await readAcademyState(db,uid)
  if(!latestState?.background||latestState.institutionPolicies?.academy?.enabled===false){p.reason='Перепроверка сохранена; автоматическое назначение приостановлено игроком.';return await finish('verified')}
  if(tuningFingerprint(await currentTuning(db,uid,row.commander))!==tuningFingerprint(p.tuning)){p.reason='Профиль изменился во время перепроверки; откат запрещён.';return await finish('blocked')}
  const plan:TacticalPlan={...structuredClone(p.base),id:`rollback:${row.candidate_id}`,version:p.appliedPlan.version+1,createdAt:now,source:'review',basedOn:p.base.id,status:'assigned'}
  delete plan.verification
  p.reason='Независимая парная перепроверка подтвердила ухудшение: '+p.regression.failures.map((f:any)=>`${f.scope}/${f.code}: ${f.actual} (${f.comparison} ${f.required})`).join('; ')+'. Исходная схема восстановлена новой версией для следующих боёв. Причина результатов реальных боёв не установлена.'
  p.rollbackPlan=plan
  const taskId=`tactic-candidate:${row.candidate_id}`,oldTask=await developmentAvailable(db)?await db.prepare('SELECT * FROM development_tasks WHERE uid=? AND id=?').bind(uid,taskId).first():null
  const task=oldTask?{...JSON.parse(oldTask.payload),status:'blocked',revision:oldTask.revision+1,updatedAt:now,blockReason:p.reason,appliedVersionId:null}:null
  const planPayload=JSON.stringify(plan),encoded=await encodeCandidatePayload(p,uid,row.id,dependencies.env)
  const guard="EXISTS(SELECT 1 FROM tactical_rechecks WHERE uid=? AND id=? AND revision=? AND lease_token=?) AND EXISTS(SELECT 1 FROM tactical_candidates WHERE uid=? AND id=? AND status='applied' AND payload=?) AND EXISTS(SELECT 1 FROM tactical_plans WHERE uid=? AND commander=? AND mode=? AND map_id=? AND version=? AND payload=?) AND (SELECT MAX(version) FROM tactical_plans WHERE uid=? AND commander=? AND mode=? AND map_id=?)=? AND COALESCE((SELECT version FROM academy_accounts WHERE uid=?),0)=? AND COALESCE((SELECT version FROM enemy_profiles WHERE uid=?),0)=? AND COALESCE((SELECT version FROM brigade_briefings WHERE uid=?),0)=?"+(oldTask?' AND EXISTS(SELECT 1 FROM development_tasks WHERE uid=? AND id=? AND revision=? AND payload=?)':'')
  const guardArgs=[uid,row.id,row.revision,token,uid,row.candidate_id,candidateRow.payload,uid,row.commander,row.mode,row.map_id,p.appliedPlan.version,JSON.stringify(p.appliedPlan),uid,row.commander,row.mode,row.map_id,p.appliedPlan.version,uid,accountVersion,uid,enemyVersion,uid,friendlyVersion,...(oldTask?[uid,taskId,oldTask.revision,oldTask.payload]:[])]
  const doneGuard="EXISTS(SELECT 1 FROM tactical_rechecks WHERE uid=? AND id=? AND revision=? AND status='rolled_back' AND payload=?)",doneArgs=[uid,row.id,revision,encoded]
  const statements=[
   db.prepare(`INSERT INTO tactical_plans(uid,mode,commander,map_id,version,payload) SELECT ?,?,?,?,?,? WHERE ${guard}`).bind(uid,row.mode,row.commander,row.map_id,plan.version,planPayload,...guardArgs),
   db.prepare('UPDATE tactical_rechecks SET status=?,revision=?,lease_token=NULL,lease_until=0,updated_at=?,payload=? WHERE uid=? AND id=? AND revision=? AND lease_token=? AND EXISTS(SELECT 1 FROM tactical_plans WHERE uid=? AND commander=? AND mode=? AND map_id=? AND version=? AND payload=?)').bind('rolled_back',revision,now,encoded,uid,row.id,row.revision,token,uid,row.commander,row.mode,row.map_id,plan.version,planPayload),
   db.prepare(`INSERT OR IGNORE INTO tactical_journal(uid,id,commander,mode,at,payload) SELECT ?,?,?,?,?,? WHERE ${doneGuard}`).bind(uid,`${row.id}:rolled_back`,row.commander,row.mode,now,JSON.stringify({kind:'training-result',actor:'Академия · автоматический откат',title:plan.name,text:p.reason,plan,recheckId:row.id,regression:p.regression,observations:p.observations}),...doneArgs),
  ]
  if(task){statements.push(db.prepare(`UPDATE development_tasks SET status=?,revision=?,updated_at=?,payload=? WHERE uid=? AND id=? AND revision=? AND ${doneGuard}`).bind(task.status,task.revision,now,JSON.stringify(task),uid,taskId,oldTask.revision,...doneArgs),db.prepare(`INSERT OR IGNORE INTO institutional_events(uid,id,task_id,event_type,at,payload) SELECT ?,?,?,?,?,? WHERE ${doneGuard}`).bind(uid,`${row.id}:rolled_back`,taskId,'TACTIC_ROLLED_BACK',now,JSON.stringify({taskId,from:JSON.parse(oldTask.payload).status,to:'blocked',revision:task.revision,reason:p.reason,recheckId:row.id,restoredVersionId:plan.id,originalVerification:task.verificationResult}),...doneArgs))}
  const result=await db.batch(statements)
  return result[1]?.meta?.changes?{advanced:true,status:'rolled_back',id:row.id}:{advanced:false,reason:'state_conflict'}
 }catch(error){
  p.reason=String((error as Error).message)
  if([400,409,413].includes(Number((error as any).status))||/правила проверки|Исходная проверка|Состав независимого/.test(p.reason))return await finish('blocked')
  p.retryFailures=(p.retryFailures??0)+1
  try{return await finish('testing',now+Math.min(3600000,10000*2**Math.min(9,p.retryFailures-1)))}catch{await db.prepare('UPDATE tactical_rechecks SET lease_token=NULL,lease_until=? WHERE uid=? AND id=? AND lease_token=?').bind(now+10000,uid,row.id,token).run();return {advanced:false,reason:'storage_unavailable'}}
 }
}
