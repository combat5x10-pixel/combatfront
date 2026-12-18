/** The Academy's shared school of AI commander lessons in D1 (kombat-test,
 * migration 0035_ai_school). One row per account (`ai_school`, optimistic
 * `version`), every adopted revision kept (`ai_school_revisions`), and one row
 * per battle whose evidence was counted (`ai_school_evidence`: idempotency and
 * the client rate limit). Data rules: shared/ai-school.mjs; the Academy check:
 * src/game/academy/school-check.ts. Firebase is not involved.
 *
 * Trust: a client may report only the AI side's marks of its own training
 * battle (known rules and marks, one report per battle, a daily limit); the
 * server never accepts strengths. Candidates enter the school only through
 * the Academy's own check battles, simulated here. */
import {AI_SCHOOL_CONFIG,applySchoolDecision,commanderLessons,emptySchool,learnPersonal,nextSchoolCandidate,normalizeSchool,proposedStrength,publicSchool,recordSchoolEvidence,schoolSnapshot,takeSurvey,validSchoolMarks,type AiSchool,type SchoolMarks,type SchoolSource} from '../shared/ai-school.mjs'
import type {LessonSnapshot} from '../shared/ai-lessons.mjs'
import {checkDone,createSchoolCheck,nextCheckTask,playSchoolBattle,recordCheckBattle,summarizeCheck,surveyTask,validSchoolCheck,type SchoolBench,type SchoolCheck} from '../src/game/academy/school-check'
import {COMMANDERS} from '../src/game/academy/domain'

type Db=any
function fail(status:number,message:string):never{throw Object.assign(new Error(message),{status})}
const missingTable=(error:unknown)=>/no such table/i.test(String((error as Error)?.message??error))

/** The account's school and its row version; null when the table is absent
 * (storage not migrated): callers then keep the historical controllers. */
export async function readSchool(db:Db,uid:string):Promise<{school:AiSchool;version:number}|null>{
 try{
  const row=await db.prepare('SELECT payload,version FROM ai_school WHERE uid=?').bind(uid).first()
  return row?{school:normalizeSchool(JSON.parse(row.payload)),version:Number(row.version)||0}:{school:emptySchool(),version:0}
 }catch(error){if(missingTable(error))return null;throw error}
}
async function writeSchool(db:Db,uid:string,school:AiSchool,version:number,now:number):Promise<boolean>{
 const payload=JSON.stringify(school)
 const r=version===0?await db.prepare('INSERT OR IGNORE INTO ai_school(uid,version,payload,updated_at) VALUES (?,1,?,?)').bind(uid,payload,now).run()
  :await db.prepare('UPDATE ai_school SET payload=?,version=version+1,updated_at=? WHERE uid=? AND version=?').bind(payload,now,uid,version).run()
 return !!r.meta?.changes
}
/** Read–change–write with optimistic retries. `change` returns null for «no change». */
export async function mutateSchool(db:Db,uid:string,now:number,change:(school:AiSchool)=>AiSchool|null):Promise<AiSchool|null>{
 for(let attempt=0;attempt<4;attempt++){
  const current=await readSchool(db,uid);if(!current)return null
  const next=change(normalizeSchool(current.school));if(!next)return current.school
  if(await writeSchool(db,uid,next,current.version,now)){
   if(next.version>current.school.version)await db.prepare('INSERT OR IGNORE INTO ai_school_revisions(uid,revision,payload,created_at) VALUES (?,?,?,?)').bind(uid,next.version,JSON.stringify({lessons:next.lessons,history:next.history.filter(h=>h.revision===next.version)}),now).run()
   return next
  }
 }
 fail(409,'Школа Академии изменилась одновременно в другом запросе. Повторите позже.')
}

/** Lesson snapshot of every AI commander for new matches (school floor + personal);
 * undefined when the school storage is unavailable (historical controllers). */
export async function academyLessonsFor(db:Db,uid:string):Promise<((id:string)=>LessonSnapshot)|undefined>{
 try{const s=await readSchool(db,uid);if(!s)return undefined;const school=s.school;return id=>commanderLessons(school,id)}
 catch(error){console.warn('[ai-school] Lessons unavailable; historical controllers kept.',error);return undefined}
}

/** Count one battle's evidence once. Returns false if the battle was already counted. */
async function claimEvidence(db:Db,uid:string,battle:string,source:SchoolSource,commander:string,marks:SchoolMarks,now:number):Promise<boolean>{
 const r=await db.prepare('INSERT OR IGNORE INTO ai_school_evidence(uid,battle_id,source,commander,day,marks,created_at) VALUES (?,?,?,?,?,?,?)').bind(uid,battle,source,commander,Math.floor(now/86400000),JSON.stringify(marks),now).run()
 return !!r.meta?.changes
}
/** Server-verified evidence (Academy check and survey battles). */
export async function recordServerEvidence(db:Db,uid:string,battle:string,commander:string,marks:SchoolMarks,now:number,personal=false):Promise<AiSchool|null>{
 if(!await claimEvidence(db,uid,battle,'server',commander,marks,now))return null
 return mutateSchool(db,uid,now,school=>{const s=recordSchoolEvidence(school,{commander,source:'server',at:now,marks}).school;return personal?learnPersonal(s,commander,marks,now):s})
}

const okBattleId=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=120&&/^[\w:.\-]+$/.test(v)
/** Client report of a training battle: marks only, validated, once per battle, rate limited. */
export async function ingestClientEvidence(db:Db,uid:string,body:any,now:number){
 if(!okBattleId(body?.battle)||body.commander!=='training'||!validSchoolMarks(body.marks)||'strengths' in body||'lessons' in body)fail(400,'Проверьте выводы боя')
 if(!await readSchool(db,uid))fail(503,'Школа Академии временно недоступна')
 const used=await db.prepare("SELECT COUNT(*) AS n FROM ai_school_evidence WHERE uid=? AND source='client' AND day=?").bind(uid,Math.floor(now/86400000)).first()
 if(Number(used?.n??0)>=AI_SCHOOL_CONFIG.clientDaily)return {accepted:false,reason:'daily-limit'}
 if(!await claimEvidence(db,uid,`training:${body.battle}`,'client','training',body.marks,now))return {accepted:false,reason:'duplicate'}
 const school=await mutateSchool(db,uid,now,s=>recordSchoolEvidence(s,{commander:'training',source:'client',at:now,marks:body.marks}).school)
 return {accepted:true,school:publicSchool(school)}
}

/**
 * One bounded step of the school: one battle of the running Academy check, or
 * (none running) start the next candidate's check, or (no candidate) one survey
 * battle between two Academy commanders, at most AI_SCHOOL_CONFIG.surveysPerDay.
 * Exactly one battle is simulated per call; its results are written before
 * the next battle starts, so an interrupted Worker repeats at most one battle.
 */
export async function runSchoolStep(db:Db,uid:string,now:number,options:{bench?:SchoolBench;survey?:boolean}={}):Promise<'check'|'decided'|'survey'|'idle'|'unavailable'>{
 const bench=options.bench??playSchoolBattle
 const current=await readSchool(db,uid);if(!current)return 'unavailable'
 let school=current.school,check=validSchoolCheck(school.active)?school.active as SchoolCheck:undefined
 if(!check){
  const rule=nextSchoolCandidate(school)
  if(rule){
   const started=createSchoolCheck(rule,proposedStrength(school.evidence[rule]?.pressure),schoolSnapshot(school),school.version,now)
   const saved=await mutateSchool(db,uid,now,s=>{if(s.active||s.candidates[rule]?.state!=='queued')return null;s.active=started;s.candidates[rule]={...s.candidates[rule]!,state:'checking'};return s})
   if(!saved||!validSchoolCheck(saved.active)||(saved.active as SchoolCheck).id!==started.id)return 'idle'
   school=saved;check=started
  }
 }
 if(check){
  const task=nextCheckTask(check)
  if(task){
   const result=bench(task),id=check.id,next=recordCheckBattle(check,task,result)
   const saved=await mutateSchool(db,uid,now,s=>{const a=s.active as SchoolCheck|undefined;if(!a||a.id!==id||a.battles.length!==task.index)return null;s.active=next;return s})
   if(!saved||(saved.active as SchoolCheck|undefined)?.id!==id)return 'check'
   // The check battles are server-verified evidence for the learner's other rules too.
   const {[check.rule]:_tested,...others}=result.learnerMarks
   if(Object.keys(others).length)await recordServerEvidence(db,uid,`${id}:${task.index}`,'school-check',others,now)
   if(!checkDone(next))return 'check'
   check=next
  }
  const summary=summarizeCheck(check),id=check.id,rule=check.rule
  await mutateSchool(db,uid,now,s=>{const a=s.active as SchoolCheck|undefined;if(!a||a.id!==id)return null;delete s.active;return applySchoolDecision(s,rule,summary,now).school})
  return 'decided'
 }
 if(options.survey===false)return 'idle'
 const allowance=takeSurvey(school,now);if(!allowance.allowed)return 'idle'
 const ids=COMMANDERS.map(c=>c.id),task=surveyTask(ids,id=>commanderLessons(school,id),(now>>>0)%1_000_003)
 if(!task)return 'idle'
 let taken=false
 await mutateSchool(db,uid,now,s=>{const t=takeSurvey(s,now);taken=t.allowed;return t.allowed?t.school:null})
 if(!taken)return 'idle'
 const result=bench(task)
 await recordServerEvidence(db,uid,`survey:${now}:${task.seed}:${task.learner.id}`,task.learner.id,result.learnerMarks,now,true)
 await recordServerEvidence(db,uid,`survey:${now}:${task.seed}:${task.opponent.id}`,task.opponent.id,result.opponentMarks,now,true)
 return 'survey'
}

/** Worker API `ai-school`: GET — the school view; POST {action:'evidence'} — a training report. */
export async function handleAiSchool({db,uid,body,request,now}:{db:Db;uid:string;body:any;request:Request;now:number}){
 if(request.method==='GET'){const s=await readSchool(db,uid);return {available:!!s,school:publicSchool(s?.school)}}
 if(body?.action==='evidence')return ingestClientEvidence(db,uid,body,now)
 fail(400,'Неизвестное действие школы')
}
