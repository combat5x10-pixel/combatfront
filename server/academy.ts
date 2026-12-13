import {mechanismEvidence} from '../src/game/academy/mechanism-evidence'
import {startExternalEvaluation,advanceExternalEvaluation,externalEvaluationSummary,trainingSeedsForExternal} from '../src/game/academy/external-evaluation'
import {validReportId} from '../shared/report-schema.mjs';
import {runReportProjectionMaintenance} from './report-projections.mjs'
import {withAiAccount} from './ai-account-budget.mjs'
// The composed Worker shares these exact module instances with its outer
// authenticated dispatch and chat router; the private scope must not fork.
export {withAiAccount,withAiTrial,hasAiAccount,reserveAccountAI,settleAccountAI} from './ai-account-budget.mjs'
import {ensureCounterbatteryReferral} from './counterbattery-referral'
import {claimAcademyWork,releaseAcademyWork} from './academy-work-lease'
import {registerAcademyArchiveStorage,recoverAcademyStorage,isAcademyStorageCapacityError} from './academy-storage-recovery.mjs'
export {registerAcademyArchiveStorage,recoverAcademyStorage,writeWithAcademyStorageRecovery,isAcademyStorageCapacityError} from './academy-storage-recovery.mjs'
import {claimBackgroundWork,releaseBackgroundWork} from './work-scheduling.mjs'
import {listAcademyBattles,validateAcademyBattle,academyArchiveReader,conversationArchive} from './academy-battle-archive'
import {hasPendingTacticalCandidates,processTacticalCandidates} from './tactical-candidates'
import {tacticalPendingCounts} from './tactical-work-progress'
import {hasPendingTacticalObservations,processTacticalObservations} from './tactical-observations'
import {watchChampionship,appendReturnDigest,previewReturnDigest,readDigestReplay} from './championship-watch'
import {appendWaitingMatchNotices} from './championship-notice'
import {championshipCheckpointDiagnostics} from './championship-diagnostics'
import {institutionInbox} from './institution-inbox'
import {INTERNAL_LEARNING_ENABLED,LESSONS_ENABLED,tacticTuning,withLearnedPlans} from '../src/game/tactics/domain'
import {readTacticalPlans,processTacticalReviews,enqueueTacticalReview,tacticalTables,handleTactics} from './tactics'
import {editLesson} from './lesson-editor'
import {lessonContract} from '../src/game/academy/lesson-contract'
import {currentInstitutionMessages,institutionSessions,changeInstitutionSession} from '../src/game/academy/conversations'
import {readCommanderBattles} from './commander-battle.mjs'
import {directBattleOrders,deliverBattleOrders} from './battle-radio.mjs'
import {teachingAllowance,teachingDailyLimit} from '../src/game/academy/compute-budget'
import {canResumeTraining,nextAcademyEngine} from '../src/game/academy/scheduling'
import {verificationProgress} from '../src/game/academy/verification-evidence'
import {verificationPlan} from '../src/game/academy/verification-plan'
export {readAcademyState,archiveAcademyState} from './academy-history.mjs'
export {readDevelopmentTasks} from './development-registry'
export {teachingAllowance} from '../src/game/academy/compute-budget'
import {academyTrainingAuthority,institutionPreferences,parseInstitutionSettings,readInstitutionSettings,applyInstitutionSettings} from '../src/game/academy/preferences'
import {visibleInstitutionMessages,recordInstitutionMessage} from '../src/game/academy/communication'
import {readInstitutionMessage} from './institution-reply'
import {institutionReply} from '../src/game/academy/replies'
import {handleAcademyPlayer} from './academy-player'
import {ALL_LESSON_KINDS,CURRICULUM,curriculumSkill} from '../src/game/academy/curriculum'
import {readAcademyVisual} from './academy-visual'
import {presentInstitutionMessages,readInstitutionBattle,appendInstitutionMessage,verificationMessage,serviceCaseMessage,lessonName} from './institution-messages'
import {readAcademyState,readAcademyHistory,archiveAcademyState,hasAcademyAction} from './academy-history.mjs'
import {readAcademyWorkState,readAcademyOperationalFields,readAcademyReadinessFields,readAcademySchedulerFields} from './academy-read.mjs'
import {academyHasForegroundWork} from '../src/game/academy/work-readiness'
import {hydrateTournamentEvidence,retainTournamentEvidence} from './academy-tournament-history'
import {institutionReports} from './institution-reports.mjs'
import {ACADEMY_RULES,ACADEMY_DIFFICULTY,COMMANDERS,INSTITUTIONS,emptyAcademy,validCommander,commanderName,proposeLesson,operationalAcademy,acceptVerification,academyTuning,activeBehavior,currentBehavior,tuningFingerprint,tacticalContextFingerprint,type AcademyState,type AcademyJob,type Institution,type LessonKind,type CommanderId} from '../src/game/academy/domain'
import {startVerification,advanceVerification,finalizeVerification} from '../src/game/academy/training'
import {freezeLadder,LADDER_IDS,type FrozenLadder} from '../src/game/academy/elo'
import {archivePolicy,opponentSchedule} from '../src/game/academy/opponent-pool'
import {startRace,advanceRace,raceFinished,stageDifferences,shareLadderBaseline} from '../src/game/academy/racing'
import {nullCandidate,nullControlDue,startNullControl,settleNullControl,learningPaused,pruneNullControl} from '../src/game/academy/null-control'
import {holdoutDue,startHoldout,advanceHoldout,holdoutFinished,holdoutResult,recordHoldout} from '../src/game/academy/holdout'
import {advanceLeague,createLeague,ladderParticipants,type LeagueParticipant} from '../src/game/academy/league'
import {readCommanderRatings,writeCommanderRatings,commanderRatingBoard} from './commander-rating'
import {enqueueTournamentDirectives,createBenchmark,advanceBenchmark,createCurrentTournament as createTournament,advanceTournament,mentoringCandidates,continueUnlearnedTournament,validateTournamentCheckpoint,tournamentFixtures} from '../src/game/academy/benchmarks'
import {previousPlainCombatRules,tournamentRulesCompatible,tournamentCompatibilityDiagnostics} from '../src/game/academy/tournament-compatibility'
import {championshipTable,nextChampionshipAt,tournamentDue,championshipActivity} from '../src/game/academy/championship'
import type {AcademyTournament,TournamentBout} from '../src/game/academy/benchmarks'
import {enemyDefaults,defaultEnemyProfile,type EnemyNumericField,type EnemyTuning} from '../src/core/enemy-ai'
import type {TrainingDifficulty} from '../src/core/training'
import {DEFAULT_DECISION_MS} from '../shared/operations.mjs'
import {applyDoctrineTuning,explicitEnemyFields} from '../shared/commander-settings.mjs'
import {institutionalDialogue} from './institutional-dialogue.mjs'
import {advanceServiceInvestigations,acknowledgeServiceCorrectiveTask,reconcileServiceAccountability} from './service-investigations.mjs'
import {trainingCandidates,assignmentFor,assignmentReceipt,academyHandoffMessage,institutionEnabled,nextTrainingJob,selectTrainingCandidate,rejectedTrainingPolicies,markTrainingTurn} from './institution-assignments'

import {parseInstitutionProgram,institutionMessageTargets,institutionProgramClarification,registerInstitutionProgram,dispatchInstitutionPrograms,institutionProgramMessage,programSummary} from '../src/game/academy/programs'
import {recordTournamentCareer,recordBattleCareer,bootstrapCareerHistory,commanderCareer,academyOpponentRecommendation} from '../src/game/academy/career'

const fail=(status:number,message:string):never=>{throw Object.assign(new Error(message),{status})}
const difficulties=['basic','tactical','adaptive','exam']
type Db=any
type Context={env?:any;fetcher?:typeof fetch;db:Db;uid:string;body:any;request:Request;now:number;waitUntil?:(job:Promise<unknown>)=>void}
const read=async(db:Db,uid:string):Promise<AcademyState>=>(await readAcademyWorkState(db,uid))??emptyAcademy()
/** Reserve attempts before the same CAS that claims work; interrupted CPU still
 * consumes its reservation. Paired trials request an indivisible quantum of two. */
export function reserveAcademyCompute(state:AcademyState,now:number,requested:number,quantum=1):number{
 const day=Math.floor(now/86400000),used=state.computeBudget?.day===day?state.computeBudget.used:0
 if(!Number.isSafeInteger(used)||used<0||!Number.isSafeInteger(requested)||requested<0||!Number.isSafeInteger(quantum)||quantum<1)return 0
 const reserved=Math.floor(Math.max(0,Math.min(requested,teachingDailyLimit(state)-used))/quantum)*quantum
 if(reserved)state.computeBudget={day,used:used+reserved}
 return reserved
}
/** The plan verifier shares the same account budget with internal drills. */
export async function reserveTacticalCompute(db:Db,uid:string,now:number,requested=2):Promise<number>{
 for(let attempt=0;attempt<3;attempt++){
  const state=await read(db,uid),reserved=reserveAcademyCompute(state,now,requested,2)
  if(!reserved)return 0
  try{await save(db,uid,state,now);return reserved}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
 return 0
}
async function save(db:Db,uid:string,state:AcademyState,now:number,options?:{recoverStorage?:boolean}):Promise<void>{
 const stored=await archiveAcademyState(db,uid,state,now,options);retainTournamentEvidence(stored,state);Object.assign(state,stored)
}
/** A request can end before its model response is committed. Reconcile only
 * expired chat receipts; no synthetic reply, repeated action or new model call. */
async function reconcileInterruptedChats(db:Db,uid:string,now:number,readOnlyFallback=false):Promise<AcademyState>{
 for(let attempt=0;attempt<3;attempt++){
  const state=await read(db,uid),expired=state.actions.filter(entry=>entry.type==='chat'&&entry.status==='pending'&&Number.isFinite(entry.at)&&entry.at<=now-180000&&!(state.pendingChatActions??[]).some(p=>p.parentId===entry.id&&p.state==='pending'))
  if(!expired.length)return state
  for(const entry of expired){entry.status='rejected';entry.detail='Ответ не получен. Отправьте вопрос снова.'}
  try{await save(db,uid,state,now,readOnlyFallback?{recoverStorage:false}:undefined);return state}catch(error){
   // A full store must not hide an already saved conversation. Expiry is only
   // projected in this response; polling never triggers cold-storage writes.
   if(readOnlyFallback&&isAcademyStorageCapacityError(error))return state
   if((error as any)?.status!==409||attempt===2)throw error
  }
 }
 return fail(409,'Академия обновилась. Повторите загрузку.')
}
async function baselines(db:Db,uid:string,knownState?:AcademyState){
 const [enemyRow,friendlyRow,settingsState]=await Promise.all([db.prepare('SELECT payload FROM enemy_profiles WHERE uid=?').bind(uid).first(),db.prepare('SELECT payload FROM brigade_briefings WHERE uid=?').bind(uid).first(),knownState??readAcademyOperationalFields(db,uid,['trainingAuthority']).then(fields=>({...emptyAcademy(),...fields}))])
 const enemy=enemyRow?JSON.parse(enemyRow.payload):null,friendly=friendlyRow?JSON.parse(friendlyRow.payload):{group:{reservePercent:25,attackPercent:50},personal:{}}
 const result:Record<string,Record<string,EnemyTuning>>={},locked:Record<string,Record<string,string[]>>={}
 for(const p of COMMANDERS){result[p.id]={};locked[p.id]={};for(const difficulty of difficulties as TrainingDifficulty[]){
  const level=enemy?.levels?.brigade?.[difficulty],doctrine={...friendly.group,...friendly.personal?.[p.officer]},explicit=explicitEnemyFields(level,difficulty)
  result[p.id][difficulty]=p.faction==='enemy'?{...enemyDefaults(difficulty),...level?.staff,...level?.officers?.[p.officer]}:applyDoctrineTuning(enemyDefaults(difficulty),{decisionMs:DEFAULT_DECISION_MS,...doctrine})
  locked[p.id][difficulty]=academyTrainingAuthority(settingsState)==='all'?[]:p.faction==='enemy'?[...explicit.staff,...(explicit.officers[p.officer]??[])]:Object.keys(doctrine)
 }}return {values:result,locked,tacticalPlans:await readTacticalPlans(db,uid),brigadier:{...enemyDefaults('exam'),...enemy?.levels?.brigade?.exam?.staff}}
}
/** Policy a commander fields today: assigned tactics plus its accepted learned plans. */
function trainedPolicy(state:AcademyState,bases:Awaited<ReturnType<typeof baselines>>,id:CommanderId):EnemyTuning{
 const tuned=academyTuning(bases.values[id][ACADEMY_DIFFICULTY],operationalAcademayWithBaselines(state,bases.values,bases.locked,bases.tacticalPlans),id,ACADEMY_DIFFICULTY)
 return {...tuned,tacticalPlans:withLearnedPlans(bases.tacticalPlans.filter(p=>p.commander===id),tuned.tacticalPlans)}
}
/** Ladder frozen per rules version; calibrated once from league ratings and
 * never recalibrated while an admission against it is in progress. */
function admissionLadder(state:AcademyState,control:EnemyTuning,ratings:Record<string,{rating:number}>,now:number):FrozenLadder{
 const ladder=state.eloLadder
 const measured=Object.fromEntries(LADDER_IDS.flatMap(id=>ratings[`${id}@0`]?[[id,ratings[`${id}@0`].rating]]:[]))
 const busy=state.jobs.some(j=>['pending','running'].includes(j.state)&&(j.checkpoint?.ladder||j.race))
 if(ladder?.rulesVersion===ACADEMY_RULES&&(ladder.calibrated||busy||Object.keys(measured).length<LADDER_IDS.length))return ladder
 return state.eloLadder=freezeLadder(ACADEMY_RULES,ladder?.rulesVersion===ACADEMY_RULES?ladder.opponents.find(o=>o.id==='ladder:control')!.policy:control,measured,now)
}
/** Pool of 20 pair opponents: control / frozen archive / other roster commanders. */
function admissionOpponents(state:AcademyState,bases:Awaited<ReturnType<typeof baselines>>,id:CommanderId,seed:number){
 const roster=COMMANDERS.filter(c=>c.id!==id).map(c=>({id:c.id,policy:trainedPolicy(state,bases,c.id)}))
 return opponentSchedule(seed,20,enemyDefaults(ACADEMY_DIFFICULTY),state.commanders[id].archive??[],roster)
}
function withCurrentBaselines(state:AcademyState,base:Record<string,Record<string,EnemyTuning>>,locked?:Record<string,Record<string,string[]>>,plans?:import('../src/game/tactics/domain').TacticalPlan[]):AcademyState{
 return {...state,commanders:Object.fromEntries(Object.entries(state.commanders).map(([id,c])=>[id,{...c,versions:Object.fromEntries(Object.entries(c.versions).map(([difficulty,versions])=>[difficulty,versions?.map(v=>({...v,applicable:(v.tacticalFingerprint===undefined||v.tacticalFingerprint===tacticalContextFingerprint(plans,id as CommanderId))&&v.baseline===tuningFingerprint(base[id][difficulty])&&!Object.entries(v.patch).some(([field,value])=>locked?.[id]?.[difficulty]?.includes(field)&&value!==base[id][difficulty][field as EnemyNumericField])}))]))}]))}
}
async function presentedState(db:Db,uid:string,state:AcademyState,currentBase?:Record<string,Record<string,EnemyTuning>>,currentLocks?:Record<string,Record<string,string[]>>,currentPlans?:import('../src/game/tactics/domain').TacticalPlan[]):Promise<AcademyState>{
 await hydrateTournamentEvidence(db,uid,state)
 const known=currentBase&&currentLocks?{values:currentBase,locked:currentLocks,tacticalPlans:currentPlans}:await baselines(db,uid,state)
 const projected={...withCurrentBaselines(state,known.values,known.locked,known.tacticalPlans),chats:{...state.chats}}
 for(const institution of ['staff','service','academy'] as Institution[])projected.chats[institution]=(await presentInstitutionMessages(db,uid,projected,institution,visibleInstitutionMessages(state,institution,state.chats[institution]))).sort((a,b)=>a.at-b.at)
 return projected
}
async function view(db:Db,uid:string,state:AcademyState){const base=await baselines(db,uid,state),operational=operationalAcademayWithBaselines(state,base.values,base.locked,base.tacticalPlans);operational.lessonsEnabled=LESSONS_ENABLED;operational.internalLearningEnabled=INTERNAL_LEARNING_ENABLED;operational.tacticalPlans=base.tacticalPlans;return {state:await presentedState(db,uid,state,base.values,base.locked,base.tacticalPlans),operational,rulesVersion:ACADEMY_RULES,tacticalPending:await tacticalPendingCounts(db,uid)}}
export async function readOperationalAcademy(db:Db,uid:string){const state={...emptyAcademy(),...await readAcademyOperationalFields(db,uid)},base=await baselines(db,uid,state);const operational=operationalAcademayWithBaselines(state,base.values,base.locked,base.tacticalPlans);operational.lessonsEnabled=LESSONS_ENABLED;operational.internalLearningEnabled=INTERNAL_LEARNING_ENABLED;operational.tacticalPlans=base.tacticalPlans;return operational}
export async function readAcademyEnemyProfile(db:Db,uid:string){const row=await db.prepare('SELECT payload FROM enemy_profiles WHERE uid=?').bind(uid).first();return {...(row?JSON.parse(row.payload):defaultEnemyProfile()),academy:await readOperationalAcademy(db,uid)}}
function operationalAcademayWithBaselines(state:AcademyState,base:Record<string,Record<string,EnemyTuning>>,locked:Record<string,Record<string,string[]>>,plans?:import('../src/game/tactics/domain').TacticalPlan[]){const operational=operationalAcademy(withCurrentBaselines(state,base,locked,plans));operational.tacticalPlans=plans;operational.trainingAuthority=academyTrainingAuthority(state);operational.trainingBaselines=base;operational.protectedFields=locked;operational.friendlyBaselines=Object.fromEntries(difficulties.map(d=>[d,Object.fromEntries(COMMANDERS.filter(c=>c.faction==='friendly').map(c=>[c.officer,base[c.id][d]]))]));return operational}
function message(state:AcademyState,institution:Institution,text:string,now:number,role:'user'|'assistant'='assistant',id=crypto.randomUUID(),direct=false,generated=true):void{recordInstitutionMessage(state,institution,{id,at:now,role,text,...(role==='assistant'&&generated?{presentation:'generated' as const}:{}),delivery:{kind:role==='user'||direct?'direct':'internal'}})}
function action(state:AcademyState,institution:Institution,type:string,status:'executed'|'rejected',detail:string,now:number,id=crypto.randomUUID(),announce=true,direct=false):void{state.actions.push({id,at:now,institution,type,status,detail});if(announce)message(state,institution,detail,now,'assistant',`${id}-receipt`,direct)}
const queueHasRoom=(state:AcademyState)=>state.jobs.filter(j=>j.state==='pending'||j.state==='running').length<200
function queue(state:AcademyState,commander:CommanderId,difficulty:TrainingDifficulty,lessonId:string,now:number):AcademyJob{
 difficulty=ACADEMY_DIFFICULTY
 const existing=state.jobs.find(j=>j.commander===commander&&j.difficulty===difficulty&&j.lessonId===lessonId&&['pending','running'].includes(j.state));if(existing)return existing
 if(!queueHasRoom(state))fail(429,'В очереди уже 200 активных проверок. Новые материалы сохраняются после завершения части очереди.');
 const job:AcademyJob={id:crypto.randomUUID(),commander,difficulty,lessonId,state:'pending',at:now,leaseUntil:0};state.jobs.push(job);return job
}
function assignTraining(state:AcademyState,input:Parameters<typeof proposeLesson>[1],issuer:Institution,difficulty:TrainingDifficulty,now:number,enqueue=true){
 difficulty=ACADEMY_DIFFICULTY
 // A new report can reinforce an existing task without spawning identical
 // experiments for the same commander and skill behind an ever-growing queue.
 const active=state.jobs.find(j=>j.commander===input.source.commander&&j.difficulty===difficulty&&['pending','running'].includes(j.state)&&state.lessons.some(l=>l.id===j.lessonId&&l.kind===input.kind&&l.source.commander===input.source.commander&&(!input.source.mode||!l.source.mode||input.source.mode===l.source.mode)&&(!j.checkpoint||j.checkpoint.rulesVersion===ACADEMY_RULES&&j.checkpoint.defenseRules===2)&&(l.assignment?.issuer??(l.serviceTask?'service':l.source.type==='battle'?'staff':'academy'))===issuer))
 const prior=active?state.lessons.find(l=>l.id===active.lessonId):undefined
 const lesson=prior??proposeLesson(state,input)
 lesson.sourceRefs??=[{assignmentId:lesson.id,source:structuredClone(lesson.source),evidenceIds:[...lesson.evidenceIds],at:lesson.at}]
 lesson.evidenceIds=[...new Set([...lesson.evidenceIds,...input.evidenceIds])]
 const reference=lesson.sourceRefs.find(ref=>ref.assignmentId===input.id)
 if(reference)reference.evidenceIds=[...new Set([...reference.evidenceIds,...input.evidenceIds])]
 else lesson.sourceRefs.push({assignmentId:input.id,source:structuredClone(input.source),evidenceIds:[...input.evidenceIds],at:input.at})
 if(!lesson.assignment){
  lesson.assignment=assignmentFor(issuer,input.kind,now)
  if(curriculumSkill(input.kind)){const c=lessonContract(input.kind,state.lessonEditions?.[input.kind]);Object.assign(lesson.assignment,{objective:c.title,requiredAction:c.instructions,successCriterion:c.criterion})}
 }
 const job=active??(enqueue&&queueHasRoom(state)?queue(state,input.source.commander,difficulty,lesson.id,now):undefined)
 if(job&&input.source.type==='chat')job.requestedByPlayer=true
 if(job)lesson.queueRequested=false;else if(enqueue)lesson.queueRequested=true
 return {lesson,job}
}
/** A tactical review creates a concrete, idempotent internal drill. The receipt
 * means queued work, never a learned skill or permission to publish a draft plan. */
export async function ingestTacticalTrainingRequest(db:Db,uid:string,input:{id:string;commander:CommanderId;kind:LessonKind;issuer:Institution;objective:string;requiredAction:string;successCriterion:string;evidenceIds:string[];at:number;mode?:'battalion'|'brigade';requestedByPlayer?:boolean}){
 if(!validCommander(input.commander)||!ALL_LESSON_KINDS.includes(input.kind)||!INSTITUTIONS[input.issuer]||!input.id||!Number.isFinite(input.at))fail(400,'Некорректное адресное тактическое задание')
 const receipt=`tactical-task:${input.id}`
 for(let attempt=0;attempt<3;attempt++){
  const state=await read(db,uid)
  let lesson=state.lessons.find(l=>l.id===input.id||l.evidenceIds.includes(receipt))
  let changed=false
  if(!lesson){
   const assigned=assignTraining(state,{id:input.id,kind:input.kind,summary:input.objective,source:{type:input.requestedByPlayer?'chat':'exercise',id:input.id,commander:input.commander,mode:input.mode},evidenceIds:[receipt,...input.evidenceIds],at:input.at},input.issuer,ACADEMY_DIFFICULTY,input.at,true)
   lesson=assigned.lesson
   lesson.evidenceIds=[...new Set([...lesson.evidenceIds,receipt,...input.evidenceIds])]
   if(lesson.id===input.id)lesson.assignment={issuer:input.issuer,objective:input.objective,requiredAction:input.requiredAction,successCriterion:input.successCriterion,assignedAt:input.at}
   changed=true
  }
  const job=state.jobs.filter(j=>j.commander===input.commander&&j.lessonId===lesson!.id&&j.difficulty===ACADEMY_DIFFICULTY).at(-1)
  const base=await baselines(db,uid),version=currentBehavior(withCurrentBaselines(state,base.values,base.locked,base.tacticalPlans).commanders[input.commander].versions[ACADEMY_DIFFICULTY])
  const accepted=!!version?.lessonIds.includes(lesson.id)
  const result={lessonId:lesson.id,jobId:job?.id??null,status:accepted?'already_verified':job?.state==='failed'||job?.state==='done'?'rejected':job?'queued':'waiting',objective:lesson.assignment?.objective,requiredAction:lesson.assignment?.requiredAction,successCriterion:lesson.assignment?.successCriterion,version:accepted?version!.version:null}
  if(!changed)return result
  try{await save(db,uid,state,input.at);return result}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
 throw new Error('Не удалось сохранить тактическое задание')
}
/** Report whether useful work can actually continue, not merely that a queue
 * exists. A reserved/future championship slot cannot make teaching look active. */
export function academyWorkStatus(state:AcademyState,now:number,timeExhausted=false):NonNullable<AcademyState['workStatus']>{
 const job=nextTrainingJob(state,now,teachingAllowance(state,now)>0)
 const trainingReady=!!job&&(canResumeTraining(job)||teachingAllowance(state,now)>0)
 const tournaments=state.tournaments?.filter(t=>tournamentDue(t,now))??[]
 const benchmarks=[...state.benchmarks??[],...state.externalEvaluations??[]].filter(b=>['queued','running'].includes(b.status))
 const evaluationReady=tournaments.length>0||benchmarks.some(b=>!!b.checkpoint||teachingAllowance(state,now)>0)
 const waiting=state.jobs.some(j=>j.state==='pending'||j.state==='running')||tournaments.length>0||benchmarks.length>0
 const daily=waiting&&!trainingReady&&!evaluationReady&&teachingAllowance(state,now)===0
 const reason=daily?'daily_budget':timeExhausted&&waiting?'time_budget':waiting?'working':'idle'
 return {at:now,reason,message:reason==='daily_budget'?'На сегодня доступные проверки выполнены. Незавершённые испытания сохранены и продолжатся с обновлением дневного лимита.':reason==='time_budget'?'Текущая проверка сохранена и продолжится с этого места.':reason==='working'?'Продолжаем текущую проверку до результата, затем очередь перейдёт к следующему комбату.':'На этом шаге нет готовых к исполнению задач.'}
}
/** Each observed weakness produces one bounded, independently tested hypothesis
 * per commander/skill/season. A tournament win never grants a behavior bonus. */
export function learnFromChampionshipBout(state:AcademyState,run:AcademyTournament,bout:TournamentBout,now:number):void{
 if(!INTERNAL_LEARNING_ENABLED)return
 for(const side of ['blue','red'] as const){
  const own=bout[side],opponent=bout[side==='blue'?'red':'blue'],commander=bout.fixture[side]
  if(!validCommander(commander))continue
  const kind:LessonKind|undefined=own.gunLost&&bout.endReason==='captured'?'flank':own.gunLost||own.gunHp<opponent.gunHp?'rear':own.losses>opponent.losses+10?'concentration':own.score+10<opponent.score?'recon':undefined
  if(!kind)continue
  const id=`championship:${run.id}:${commander}:${kind}`
  if(state.lessons.some(l=>l.id===id))continue
  const symptom=kind==='rear'?(own.gunLost?'своё орудие потеряно':'орудие получило повреждения'):kind==='concentration'?`потери ${Math.round(own.losses)} против ${Math.round(opponent.losses)}`:'продвижение не дало сопоставимого результата'
  const {lesson,job}=assignTraining(state,{id,kind,summary:`Матч ${bout.fixture.index+1}: ${symptom}. Отработать ${lessonName(kind)}; причина требует проверки.${bout.liveOrders?.some(o=>o.appliedTick!==undefined)?' В бою применялись указания игрока; это не доказательство самостоятельного освоения навыка.':''}`,source:{type:'exercise',id:`${run.id}:match:${bout.fixture.index}`,commander},evidenceIds:[`${run.id}:match:${bout.fixture.index}:${side}`],at:now},'academy',run.difficulty,now,state.background)
  appendInstitutionMessage(state,'academy',{id:`championship-task:${run.id}:${bout.fixture.index}:${side}`,at:now,role:'assistant',presentation:'generated',presentationOriginals:[lesson.summary],text:assignmentReceipt(lesson,job),card:{title:`Отработка: ${commanderName(commander)}`,action:'academy',actionLabel:'Задание после матча',section:'learning',commander,difficulty:run.difficulty,lessonId:lesson.id}})
 }
}
export function academyInstitutionState(state:AcademyState,now:number){
 const tournament=state.tournaments?.find(t=>t.suiteVersion>=3&&['queued','running'].includes(t.status))??state.tournaments?.filter(t=>t.suiteVersion>=3).at(-1)
 const activity=tournament?championshipActivity(tournament,now,state.computeBudget):null
 const lastBout=tournament?.results.at(-1)
 return {owner:'Глава Академии',responsibility:'Организует личный чемпионат, контролирует выход комбатов из застоя по фактическим приказам и продвижению, назначает и проверяет обучение всех 18 комбатов; сообщает сохранённый результат, следующий матч и причины паузы.',background:state.background,
  playerAttempts:LESSONS_ENABLED&&state.playerGames?.filter(g=>g.mode==='lesson').slice(-6).map(g=>({kind:g.kind,status:g.status,at:g.at,result:g.result?{title:g.result.title,reason:g.result.reason,metric:g.result.metric?{losses:g.result.metric.losses,gunHp:g.result.metric.gunHp,task:g.result.metric.task}:null}:null})),
  storageDiagnostics:{bytes:new TextEncoder().encode(JSON.stringify(state)).length,fields:Object.fromEntries(Object.entries(state).map(([key,value])=>[key,new TextEncoder().encode(JSON.stringify(value)??'').length])),activeCheckpoints:state.tournaments?.filter(t=>t.checkpoint).map(t=>({id:t.id,fields:Object.fromEntries(Object.entries(t.checkpoint!).map(([key,value])=>[key,new TextEncoder().encode(JSON.stringify(value)??'').length]))}))},
  lastChampionshipResult:lastBout?{index:lastBout.fixture.index,blue:lastBout.fixture.blue,red:lastBout.fixture.red,winner:lastBout.winner,endReason:lastBout.endReason,seconds:lastBout.seconds,completedAt:lastBout.completedAt}:null,
  championshipStandings:tournament?championshipTable(tournament).standings.map(r=>({name:commanderName(r.commander),played:r.played,wins:r.wins,losses:r.losses,points:r.points,place:r.place})):[],
  recentChampionshipMatches:tournament?.results.slice(-6).map(b=>({blue:commanderName(b.fixture.blue),red:commanderName(b.fixture.red),winner:b.winner,seconds:b.seconds,endReason:b.endReason,completedAt:b.completedAt})),
  tournament:tournament?{id:tournament.id,status:tournament.status,completed:tournament.completed,total:tournament.total,difficulty:tournament.difficulty,intervalMinutes:60,...activity,error:tournament.error??null}:null,
  championshipRecovery:{continuedSeasonId:state.tournaments?.find(t=>['queued','running'].includes(t.status)&&!!t.combatContinuation&&tournamentRulesCompatible(t))?.id??null,previousSeasons:(state.tournaments??[]).filter(t=>previousPlainCombatRules(t.rulesVersion)&&t.status==='failed'&&t.error===RULES_SEASON_RESET).map(t=>({id:t.id,completed:t.completed,checkpoint:!!t.checkpoint}))},
  training:{pending:state.jobs.filter(j=>j.state==='pending').length,coveredCommanders:new Set(state.jobs.filter(j=>['pending','running'].includes(j.state)).map(j=>j.commander)).size,totalCommanders:COMMANDERS.length,scheduling:'Начатая проверка получает последовательные шаги до результата; затем очередь переходит к другому комбату. Затянувшийся полный бой временно уступает ход, сохраняя проверку.',running:state.jobs.filter(j=>j.state==='running'&&j.leaseUntil>now).length,simulations:state.simulations,completedTrials:state.cycles,dailyUsed:state.computeBudget?.day===Math.floor(now/86400000)?state.computeBudget.used:0,dailyLimit:teachingDailyLimit(state),teachingAvailable:teachingAllowance(state,now),focus:state.scheduling?.focus??null},
  commanders:COMMANDERS.map(c=>({id:c.id,name:c.name,training:{pending:state.jobs.filter(j=>j.commander===c.id&&['pending','running'].includes(j.state)).length,started:state.jobs.filter(j=>j.commander===c.id&&j.checkpoint?.rulesVersion===ACADEMY_RULES).length,pairs:state.jobs.filter(j=>j.commander===c.id&&j.checkpoint?.rulesVersion===ACADEMY_RULES).reduce((n,j)=>n+(j.checkpoint?.rows.length??0),0),lastServed:state.scheduling?.lastServed[c.id]??0},candidates:state.commanders[c.id].received.length,verified:Object.entries(state.commanders[c.id].versions).map(([difficulty,versions])=>{const v=currentBehavior(versions);return {difficulty,version:v?.version??0,lessons:v?.lessonIds.length??0,improvement:v?.verification.improvement??null}}),rejections:state.commanders[c.id].rejected.length})),
  recentVerifications:state.jobs.filter(j=>j.state==='done'&&j.checkpoint?.result).slice(-8).map(j=>({commander:j.commander,lesson:state.lessons.find(l=>l.id===j.lessonId)?.kind,difficulty:j.difficulty,candidateIndex:j.candidateIndex,finishedAt:j.finishedAt,currentRules:j.checkpoint!.result!.rulesVersion===ACADEMY_RULES,verification:j.checkpoint!.result})),
  // Bounded owner diagnostics expose the frozen experiment, not replay blobs.
  // This makes a rejected result reproducible without changing any grade.
  trainingDiagnostics:state.jobs.filter(j=>j.checkpoint?.rulesVersion===ACADEMY_RULES).sort((a,b)=>(b.finishedAt??b.at)-(a.finishedAt??a.at)).slice(0,2).map(j=>{
   const cp=j.checkpoint!
   const metric=(m:import('../src/game/academy/domain').TrialMetric)=>({metricVersion:m.task?.metricVersion,pendingShells:m.task?.pendingShells,resolvedShells:m.task?.resolvedShells,score:m.score,losses:m.losses,won:m.won,defeats:m.defeats,gunLost:m.gunLost,errors:m.errors,mode:m.task?.mode,skill:m.task?.skill})
   return {commander:j.commander,state:j.state,kind:cp.kind,metricVersion:cp.metricVersion??4,brigadePolicyRevision:cp.brigadePolicyRevision??0,defenseRules:cp.defenseRules??0,mechanismEvidence:j.mechanismEvidence??null,base:cp.base,candidate:cp.candidate,seeds:cp.seeds,rows:cp.rows.map((r,i)=>({index:i,holdout:r.holdout,before:metric(r.before),after:metric(r.after)})),fullBattles:cp.fullBattleRows.length,active:cp.active?{phase:cp.active.phase,side:cp.active.side,ticks:cp.active.scenario?.ticks??cp.active.battle?.ticks}:null}
  }),
  // Admission self-test (30 days), frozen Elo ladder and closed-holdout queue.
  nullControl:{paused:state.nullControl?.paused??null,warning:state.nullControl?.paused?'Контроль пустышкой не пройден: приёмка приняла изменение без изменения. Обучение остановлено до разбора.':null,runs:(state.nullControl?.runs??[]).map(r=>({id:r.id,day:r.day,commander:r.commander,kind:r.kind,status:r.status,accepted:r.accepted??null,reason:r.reason??null,eloGain:r.elo?.gain??null,finishedAt:r.finishedAt??null}))},
  eloLadder:state.eloLadder?{rulesVersion:state.eloLadder.rulesVersion,calibrated:state.eloLadder.calibrated,frozenAt:state.eloLadder.frozenAt,opponents:state.eloLadder.opponents.map(o=>({id:o.id,rating:o.rating}))}:null,
  holdoutRuns:(state.holdoutRuns??[]).map(r=>({commander:r.commander,version:r.version,games:r.results.length,startedAt:r.startedAt})),league:state.league?{cycle:state.league.cycle,played:state.league.played,lastAt:state.league.lastAt??null}:null,
  externalEvaluations:(state.externalEvaluations??[]).map(externalEvaluationSummary),workStatus:state.workStatus??null,workDiagnostics:state.workDiagnostics??null,programs:(state.programs??[]).map(p=>({id:p.id,institution:p.institution,commanders:p.commanders.length,tasks:p.children.length,assigned:p.children.filter(c=>c.jobId).length})),
  policies:Object.fromEntries((['staff','academy','service'] as Institution[]).map(i=>[i,institutionPreferences(state,i)])),trainingAuthority:academyTrainingAuthority(state),
  interruptedJobs:state.jobs.filter(j=>j.state==='failed'&&(!j.checkpoint||j.checkpoint.rulesVersion===ACADEMY_RULES)).slice(-6).map(j=>({commander:j.commander,difficulty:j.difficulty,error:j.error??null,at:j.finishedAt??j.at})),
  recentJobs:[...new Map([nextTrainingJob(state,now,teachingAllowance(state,now)>0),...state.jobs.slice(-6)].filter((j):j is AcademyJob=>!!j).map(j=>[j.id,j])).values()].map(j=>{const lesson=state.lessons.find(l=>l.id===j.lessonId);return {commander:j.commander,difficulty:j.difficulty,state:j.state,pairs:j.checkpoint?.rows.length??0,work:j.checkpoint?{startedScenarios:j.checkpoint.startedScenarios,completedScenarios:j.checkpoint.completedScenarios,phase:j.checkpoint.active?.phase??null,side:j.checkpoint.active?.side??null,ticks:j.checkpoint.active?.scenario?.ticks??j.checkpoint.active?.battle?.ticks??null}:null,error:j.error??null,objective:lesson?.assignment?.objective??lessonName(lesson?.kind??'rear'),requiredAction:lesson?.assignment?.requiredAction,successCriterion:lesson?.assignment?.successCriterion}})}
}
/** CPU-bounded frozen evidence; larger scheduled reservations reduce storage round trips. */
export async function runAcademyQueue(db:Db,uid:string,now=Date.now(),dependencies:{advance?:typeof advanceVerification;budgetMs?:number;maxNewScenarios?:number}={}):Promise<void>{
 let state=await read(db,uid)
 if((state.evaluationLeaseUntil??0)>now)return
 if(!institutionEnabled(state,'academy'))return
 const runnable=learningPaused(state)?state.jobs.filter(j=>j.nullControl):undefined
 const job=runnable?runnable.find(j=>['pending','running'].includes(j.state)&&(j.state==='pending'||j.leaseUntil<now)):nextTrainingJob(state,now,teachingAllowance(state,now)>0)
 if(!job||state.jobs.some(j=>j.state==='running'&&j.leaseUntil>=now))return
 // New scenarios consume the independent teaching reservation below. Counting
 // finished proofs again would strand already paid work and saved verdicts.
 const token=crypto.randomUUID()
 let claimed=false
 try{
  const bases=await baselines(db,uid),original=bases.values[job.commander][job.difficulty],lesson=state.lessons.find(l=>l.id===job.lessonId)
  if(!lesson)throw new Error('Материал урока отсутствует')
  const testedVersion=activeBehavior(state.commanders[job.commander].versions[job.difficulty])?.version??0
  if(!job.checkpoint&&!job.race){
   const tuned=academyTuning(original,operationalAcademayWithBaselines(state,bases.values,bases.locked,bases.tacticalPlans),job.commander,job.difficulty)
   const before={...tuned,tacticalPlans:withLearnedPlans(bases.tacticalPlans.filter(p=>p.commander===job.commander),tuned.tacticalPlans)},plan=verificationPlan(job.commander,job.difficulty,lesson.kind,before),excluded=rejectedTrainingPolicies(state,job.commander,job.difficulty,lesson.kind,before)
   const acceptance={ladder:admissionLadder(state,bases.brigadier,await readCommanderRatings(db,uid),now),opponents:admissionOpponents(state,bases,job.commander,plan.seed)}
   const priorKinds=[...new Set((currentBehavior(withCurrentBaselines(state,bases.values,bases.locked,bases.tacticalPlans).commanders[job.commander].versions[job.difficulty])?.lessonIds??[]).flatMap(id=>{const prior=state.lessons.find(l=>l.id===id);return prior?[prior.kind]:[]}))]
   const begin=(patch:Partial<EnemyTuning>)=>shareLadderBaseline(startVerification(before,{...before,...patch},job.difficulty,lesson.kind,plan.seed,priorKinds,acceptance),state.jobs.map(j=>j.checkpoint))
   if(job.nullControl){
    // Daily admission self-test: the candidate is the base itself.
    const candidate=nullCandidate(before);job.original={...original};job.patch={};job.testedVersion=testedVersion;job.tacticalFingerprint=tacticalContextFingerprint(bases.tacticalPlans,job.commander)
    job.checkpoint=shareLadderBaseline(startVerification(before,candidate,job.difficulty,lesson.kind,plan.seed,priorKinds,acceptance),state.jobs.map(j=>j.checkpoint))
   }else{
   // Racing: with several distinct methods, short nested seed prefixes pick
   // which ones earn a full admission; one method goes straight to admission.
   const field=dependencies.advance?[]:trainingCandidates(lesson.kind,before,bases.locked[job.commander][job.difficulty],job.candidateIndex??0,plan.key,excluded,job.commander)
   if(field.length>1){job.race=startRace(field,begin);job.original={...original};job.patch={};job.testedVersion=testedVersion;job.tacticalFingerprint=tacticalContextFingerprint(bases.tacticalPlans,job.commander)}
   else{
   const candidate=field[0]??selectTrainingCandidate(lesson.kind,before,bases.locked[job.commander][job.difficulty],job.candidateIndex??0,plan.key,excluded,job.commander)
   if(!candidate)throw new Error(rejectedTrainingPolicies(state,job.commander,job.difficulty,lesson.kind,before).length?'Доступные способы выполнения этой задачи уже проверены и отклонены для текущего профиля. Нужен другой приём.':'Доступный вариант не меняет поведение: настройки уже применены или закреплены явными приказами. Уточните задание либо разрешите Академии менять эти настройки.')
   const patch=candidate.patch;job.candidateIndex=candidate.index
   job.original={...original};job.patch={...patch};job.testedVersion=testedVersion;job.tacticalFingerprint=tacticalContextFingerprint(bases.tacticalPlans,job.commander)
   job.checkpoint=begin(patch)
   }}
  }
  if(job.tacticalFingerprint!==undefined&&job.tacticalFingerprint!==tacticalContextFingerprint(bases.tacticalPlans,job.commander))throw new Error('Тактическая схема изменена во время испытания; требуется новая проверка.')
  if(!job.original||!job.patch||job.testedVersion!==testedVersion||tuningFingerprint(job.original)!==tuningFingerprint(original))throw new Error('Профиль изменён во время испытания; требуется новая проверка.')
  // Racing slices pass the same plan and profile guards as the admission they feed.
  if(job.race&&!job.checkpoint){claimed=await runRaceSlice(db,uid,state,job,token,now,dependencies);return}
  if(job.checkpoint.difficulty!==job.difficulty||job.checkpoint.kind!==lesson.kind||tuningFingerprint(job.checkpoint.candidate)!==tuningFingerprint({...job.checkpoint.base,...job.patch}))throw new Error('Сохранённый план испытания повреждён')
  if(job.checkpoint.defenseRules!==2){
   // Keep the entire old proof under its original id. Requeue the same lesson
   // before reserving any new simulations, never carry observations across.
   job.state='failed';job.finishedAt=now;job.leaseUntil=0;delete job.leaseToken
   job.error='Испытание сохранено для прежней версии обороны. Назначена новая проверка.'
   const retry=queue(state,job.commander,job.difficulty,job.lessonId,now)
   retry.requestedByPlayer=job.requestedByPlayer;retry.candidateIndex=job.candidateIndex
   markTrainingTurn(state,job)
   try{await save(db,uid,state,now)}catch(error){if((error as any)?.status!==409)throw error}
   return
  }
  job.checkpoint=finalizeVerification(job.checkpoint)
  const cursor=job.checkpoint.rows.length,started=job.checkpoint.startedScenarios??cursor*2,completed=job.checkpoint.completedScenarios??cursor*2
  // Credits belong to the frozen checkpoint. Resuming an in-flight scenario
  // does not reserve the same simulation again after each request boundary.
  const credits=job.checkpoint.workCredits??0
  const workSize=Math.max(1,Math.min(8,Math.floor(dependencies.maxNewScenarios??4)))
  const reserved=credits||job.checkpoint.active||job.checkpoint.result?0:reserveAcademyCompute(state,now,Math.min(workSize,teachingAllowance(state,now)))
  job.checkpoint.workCredits=credits+reserved
  if(!job.checkpoint.workCredits&&!job.checkpoint.active&&!job.checkpoint.result)return
  job.state='running';job.leaseUntil=now+120000;job.leaseToken=token;markTrainingTurn(state,job)
  // Freeze the complete experiment before CPU work. A killed request can only
  // replay this same unfinished batch, never redraw seeds or rebuild its policy.
  try{await save(db,uid,state,now)}catch(error){if((error as any)?.status===409)return;throw error}
  claimed=true
  const advanced=(dependencies.advance??advanceVerification)(job.checkpoint,2,{budgetMs:Math.max(1,Math.min(1500,dependencies.budgetMs??1500)),maxNewScenarios:Math.min(workSize,job.checkpoint.workCredits),useWorkCredits:true})
  const executed=(advanced.completedScenarios??advanced.rows.length*2)-completed,launched=(advanced.startedScenarios??advanced.rows.length*2)-started
  if(executed<0||launched<0||launched>job.checkpoint.workCredits||advanced.rows.length>20)throw new Error('Недопустимый размер учебной партии')
  // Preserve other institutions' edits; token and cursor stop stale workers.
  for(let attempt=0;attempt<3;attempt++){
   state=await read(db,uid);const live=state.jobs.find(j=>j.id===job.id)
   if(!live||live.state!=='running'||live.leaseToken!==token||live.checkpoint?.rows.length!==cursor)return
   const currentBases=await baselines(db,uid)
   const changed=(job.tacticalFingerprint!==undefined&&job.tacticalFingerprint!==tacticalContextFingerprint(currentBases.tacticalPlans,job.commander))||(activeBehavior(state.commanders[job.commander].versions[job.difficulty])?.version??0)!==job.testedVersion||tuningFingerprint(currentBases.values[job.commander][job.difficulty])!==tuningFingerprint(job.original)||Object.keys(job.patch).some(field=>currentBases.locked[job.commander][job.difficulty].includes(field))
   live.checkpoint=advanced;live.mechanismEvidence=mechanismEvidence(advanced.rows,lesson.evidenceIds,live.mechanismEvidence);live.leaseUntil=0;delete live.leaseToken;state.simulations+=executed;state.lastBackgroundKind='training';state.lastTeachingKind='training'
   if(changed){
    live.state='failed';live.error='Профиль изменён во время испытания; требуется новая проверка.'
    action(state,'academy','train','rejected',live.error,Date.now(),job.id)
   }else if(advanced.result&&advanced.defenseRules!==2){
    live.state='failed';live.finishedAt=Date.now();live.error='Проверка сохранена для прежней версии обороны. Назначение требует новой проверки.'
    action(state,'academy','train','rejected',live.error,Date.now(),job.id)
   }else if(advanced.result){
    const verification=advanced.result
    if(advanced.rows.length!==20||verification.pairs!==20)throw new Error('Неполное испытание не может изменить поведение')
    if(live.nullControl){
     // Never becomes a behavior version; acceptance only proves admission broken.
     state.nullControl=settleNullControl(state.nullControl??{runs:[]},live.nullControl,verification,Date.now())
     live.state=verification.accepted?'failed':'done';live.finishedAt=Date.now();if(verification.accepted)live.error='Контроль пустышкой: пустой патч принят. Обучение приостановлено.'
     action(state,'academy','train',verification.accepted?'rejected':'executed',verification.accepted?'Контроль пустышкой не пройден: приёмка приняла изменение без изменения. Обучение остановлено до разбора.':'Контроль пустышкой пройден: пустой патч отклонён.',Date.now(),job.id,false)
     try{await save(db,uid,state,Date.now());return}catch(error){if((error as any)?.status!==409||attempt===2)throw error;continue}
    }
    acceptVerification(state,live,job.original,job.patch,verification,Date.now());
    if(verification.accepted){const version=currentBehavior(state.commanders[job.commander].versions[job.difficulty]);if(version){
     const commander=state.commanders[job.commander],at=Date.now()
     if(!commander.archive?.length)commander.archive=archivePolicy([],{version:0,rulesVersion:ACADEMY_RULES,fingerprint:tuningFingerprint(advanced.base),policy:advanced.base,at})
     commander.archive=archivePolicy(commander.archive,{version:version.version,rulesVersion:ACADEMY_RULES,fingerprint:tuningFingerprint(advanced.candidate),policy:advanced.candidate,at})
     if(holdoutDue(state.commanders[job.commander].versions[job.difficulty],version)&&advanced.ladder){state.holdoutRuns??=[];const baseline={...job.original,tacticalPlans:currentBases.tacticalPlans.filter(p=>p.commander===job.commander)};const run=startHoldout(job.commander,version.version,baseline,advanced.candidate,advanced.ladder,at);if(!state.holdoutRuns.some(r=>r.id===run.id))state.holdoutRuns.push(run)}const external=startExternalEvaluation(job.commander,version.version,advanced.base,advanced.candidate,trainingSeedsForExternal(advanced),Date.now());state.externalEvaluations??=[];if(!state.externalEvaluations.some(e=>e.id===external.id))state.externalEvaluations.push(external)}}
    live.state='done';live.finishedAt=Date.now();state.cycles++
    action(state,'academy','train','executed',`${commanderName(job.commander)}: ${verification.reason} Отложенная проверка: ${verification.holdout.before.score.toFixed(1)} → ${verification.holdout.after.score.toFixed(1)}; ${verification.pairs} пар, ${verification.pairs*2} симуляций.`,Date.now(),job.id,false)
    appendInstitutionMessage(state,'academy',verificationMessage(state,live,verification,live.finishedAt!))
    if(lesson.assignment&&lesson.assignment.issuer!=='academy'){const receipt=verificationMessage(state,live,verification,live.finishedAt!);appendInstitutionMessage(state,lesson.assignment.issuer,{...receipt,delivery:{kind:'internal'},id:`assignment-result:${job.id}`,text:`Академия представила отчёт об отработке. ${lesson.assignment.issuer==='service'?(verification.accepted?'Проверяю выполнение условия ответственности по подтверждённому результату.':'Условие исправления пока не выполнено; отработка остаётся под контролем ВСП.'):'Сопоставлю проверенное изменение с результатом следующего боя.'}\n${receipt.text}`,card:{...receipt.card,title:lesson.assignment.issuer==='service'?'Доклад Академии для ВСП':'Проверка персонального задания'}})}
    const runnerUp=live.race?.finalists?.find(i=>i!==job.candidateIndex)
    const nextCandidate=selectTrainingCandidate(lesson.kind,advanced.base,currentBases.locked[job.commander][job.difficulty],runnerUp??(job.candidateIndex??0)+1,verificationPlan(job.commander,job.difficulty,lesson.kind,advanced.base).key,rejectedTrainingPolicies(state,job.commander,job.difficulty,lesson.kind,advanced.base),job.commander)
    if(!verification.accepted&&!verification.baselineFinding&&state.background&&queueHasRoom(state)&&nextCandidate){
     const retry=queue(state,job.commander,job.difficulty,lesson.id,Date.now());retry.candidateIndex=nextCandidate.index;retry.requestedByPlayer=job.requestedByPlayer
     appendInstitutionMessage(state,'academy',{id:`assignment-retry:${job.id}`,at:Date.now(),role:'assistant',presentation:'generated',text:`${commanderName(job.commander)}: проверенный подход не принят. Назначил другой способ — «${nextCandidate.label}». Он пройдёт ту же фиксированную контрольную серию; прежний результат сохранён. Внешняя оценка проводится отдельно после допуска.`,card:{title:'Отработка продолжается',action:'academy',actionLabel:'Ход персонального задания',section:'learning',commander:job.commander,difficulty:job.difficulty,lessonId:lesson.id}})
    }
    if(!verification.accepted&&(verification.baselineFinding||!nextCandidate)){const savedLesson=state.lessons.find(l=>l.id===lesson.id);if(savedLesson)savedLesson.searchState={status:verification.baselineFinding?'baseline_satisfied':'needs_new_method',baseline:tuningFingerprint(advanced.base),rulesVersion:ACADEMY_RULES,at:Date.now(),reason:verification.baselineFinding?'Исходный профиль уже выполняет измеренную задачу. Изменение не установлено.':'Доступные варианты исчерпаны. Нужен новый способ с проверяемым изменением действия; повтор прежней серии не назначен.'}}
    if(verification.accepted&&state.background){for(const other of COMMANDERS)if(queueHasRoom(state)&&other.id!==job.commander&&!state.jobs.some(j=>j.commander===other.id&&j.difficulty===job.difficulty&&j.lessonId===lesson.id)&&!activeBehavior(state.commanders[other.id].versions[job.difficulty])?.lessonIds.includes(lesson.id))queue(state,other.id,job.difficulty,lesson.id,Date.now())}
   }else live.state='pending'
   try{await save(db,uid,state,Date.now());return}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
  }
 }catch(error){
  for(let attempt=0;attempt<3;attempt++){
   state=await read(db,uid);const live=state.jobs.find(j=>j.id===job.id)
   if(!live||live.state==='done'||live.state==='failed'||(claimed?live.leaseToken!==token:!!live.leaseToken&&live.leaseToken!==token))return
   markTrainingTurn(state,live);state.lastBackgroundKind='training';state.lastTeachingKind='training';live.state='failed';live.error=String((error as Error).message).slice(0,200);live.finishedAt=Math.max(now,Date.now());live.leaseUntil=0;delete live.leaseToken
   action(state,'academy','train','rejected',`Проверка не завершена: ${live.error}. Версия поведения не изменена.`,Date.now(),job.id)
   try{await save(db,uid,state,Date.now());return}catch(writeError){if((writeError as any)?.status!==409||attempt===2)throw writeError}
  }
 }
}
/** Daily admission self-test, scheduled by the timer: one null-patch job on a
 * rotating commander and the latest lesson. Results are kept for 30 days. */
export async function scheduleNullControl(db:Db,uid:string,now:number):Promise<boolean>{
 for(let attempt=0;attempt<3;attempt++){
  const state=await read(db,uid)
  if(state.nullControl)state.nullControl=pruneNullControl(state.nullControl,now)
  if(!INTERNAL_LEARNING_ENABLED||!institutionEnabled(state,'academy')||!queueHasRoom(state)||!nullControlDue(state.nullControl,now)||state.jobs.some(j=>j.nullControl&&['pending','running'].includes(j.state)))return false
  const lesson=state.lessons.at(-1);if(!lesson)return false
  const commander=COMMANDERS[Math.floor(now/86400000)%COMMANDERS.length].id,started=startNullControl(state.nullControl,now,commander,lesson.kind);state.nullControl=started.state
  state.jobs.push({id:started.run.id,commander,difficulty:ACADEMY_DIFFICULTY,lessonId:lesson.id,state:'pending',at:now,leaseUntil:0,nullControl:started.run.id})
  try{await save(db,uid,state,now);return true}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
 return false
}
/** One racing slice: nested seed prefixes 3/10/20 over the same frozen corpus.
 * It only narrows the field; the chosen finalist continues as an ordinary full
 * admission checkpoint with its prefix rows reused. Returns whether it claimed. */
async function runRaceSlice(db:Db,uid:string,state:AcademyState,job:AcademyJob,token:string,now:number,dependencies:{budgetMs?:number;maxNewScenarios?:number}):Promise<boolean>{
 const race=job.race!,workSize=Math.max(1,Math.min(8,Math.floor(dependencies.maxNewScenarios??4)))
 const reserved=race.workCredits||race.entries.some(e=>e.checkpoint.active)?0:reserveAcademyCompute(state,now,Math.min(workSize,teachingAllowance(state,now)))
 race.workCredits+=reserved
 if(!race.workCredits&&!race.entries.some(e=>e.checkpoint.active))return false
 job.state='running';job.leaseUntil=now+120000;job.leaseToken=token;markTrainingTurn(state,job)
 try{await save(db,uid,state,now)}catch(error){if((error as any)?.status===409)return false;throw error}
 const done=(r:typeof race)=>r.entries.reduce((n,e)=>n+(e.checkpoint.completedScenarios??0),0)
 const advanced=advanceRace(race,{budgetMs:Math.max(1,Math.min(1500,dependencies.budgetMs??1500)),maxNewScenarios:Math.min(workSize,race.workCredits),useWorkCredits:true})
 for(let attempt=0;attempt<3;attempt++){
  state=await read(db,uid);const live=state.jobs.find(j=>j.id===job.id)
  if(!live||live.state!=='running'||live.leaseToken!==token||!live.race||done(live.race)!==done(race))return true
  live.race=advanced;live.leaseUntil=0;delete live.leaseToken;live.state='pending';state.simulations+=done(advanced)-done(race);state.lastBackgroundKind='training';state.lastTeachingKind='training'
  if(raceFinished(advanced)){
   const finalists=advanced.entries.filter(e=>advanced.finalists?.includes(e.index)).sort((a,b)=>{const m=(e:typeof a)=>{const d=stageDifferences(e,1);return d.reduce((x,y)=>x+y,0)/Math.max(1,d.length)};return m(b)-m(a)||a.index-b.index})
   const best=finalists[0]
   if(!best){live.state='failed';live.error='Отбор не оставил кандидатов';live.finishedAt=Date.now()}
   else{live.checkpoint={...best.checkpoint,workCredits:(best.checkpoint.workCredits??0)+advanced.workCredits};live.patch=structuredClone(best.patch);live.candidateIndex=best.index}
   action(state,'academy','train','executed',`${commanderName(job.commander)}: отбор ${advanced.entries.length} способов на 3/10 сидах; к полной приёмке допущен «${best?.label??'—'}».`,Date.now(),job.id,false)
  }
  try{await save(db,uid,state,Date.now());return true}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
 return true
}
/** Closed holdout: promoted versions on maps no search or admission ever saw. */
async function runHoldout(db:Db,uid:string,now:number,budgetMs:number,workScale:number):Promise<boolean>{
 let state=await read(db,uid)
 const run=state.holdoutRuns?.find(r=>r.rulesVersion===ACADEMY_RULES);if(!run)return false
 if(!run.active&&!run.results.length&&!reserveAcademyCompute(state,now,1))return false
 const token=crypto.randomUUID();state.evaluationLeaseUntil=now+120000;state.evaluationLeaseToken=token
 try{await save(db,uid,state,now)}catch(error){if((error as any)?.status===409)return true;throw error}
 const advanced=advanceHoldout(run,1200*Math.max(1,Math.min(2,workScale)),budgetMs)
 for(let attempt=0;attempt<3;attempt++){
  state=await read(db,uid);const index=state.holdoutRuns?.findIndex(r=>r.id===run.id)??-1
  if(state.evaluationLeaseToken!==token||index<0||state.holdoutRuns![index].results.length!==run.results.length)return true
  state.evaluationLeaseUntil=0;delete state.evaluationLeaseToken;state.lastBackgroundKind='benchmark';state.simulations+=advanced.results.length-run.results.length
  if(holdoutFinished(advanced)){
   const result=holdoutResult(advanced,now),versions=state.commanders[run.commander]?.versions[run.difficulty],at=versions?.findIndex(v=>v.version===run.version&&v.rulesVersion===run.rulesVersion)??-1
   if(versions&&at>=0)versions[at]=recordHoldout(versions[at],result)
   state.holdoutRuns!.splice(index,1)
   action(state,'academy','train',result.passed?'executed':'rejected',`${commanderName(run.commander)}: закрытый тест v${run.version} — Эло ${Math.round(result.elo)} против исходного ${Math.round(result.baselineElo)}, побед ${Math.round(result.winRate*100)}%.${result.passed?'':' Версия помечена неприменимой до разбора; автоматического отката нет.'}`,now,run.id,false)
  }else state.holdoutRuns![index]=advanced
  try{await save(db,uid,state,now);return true}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
 return true
}
/** League slice: current versions move, archive and ladder anchors are frozen. */
async function runLeague(db:Db,uid:string,now:number,budgetMs:number,workScale:number):Promise<boolean>{
 let state=await read(db,uid)
 // Idle-time only: the league never competes with admissions for credits.
 if(!INTERNAL_LEARNING_ENABLED||!state.league?.active&&(teachingAllowance(state,now)<=0||state.jobs.some(j=>['pending','running'].includes(j.state))))return false
 const bases=await baselines(db,uid,state),participants:LeagueParticipant[]=[]
 for(const c of COMMANDERS){
  const current=currentBehavior(withCurrentBaselines(state,bases.values,bases.locked,bases.tacticalPlans).commanders[c.id].versions[ACADEMY_DIFFICULTY])
  participants.push({id:c.id,version:current?.version??0,policy:trainedPolicy(state,bases,c.id),frozen:false})
  for(const a of state.commanders[c.id].archive??[])if(a.rulesVersion===ACADEMY_RULES&&a.version!==(current?.version??0))participants.push({id:c.id,version:a.version,policy:a.policy,frozen:true})
 }
 participants.push(...ladderParticipants(state.eloLadder??freezeLadder(ACADEMY_RULES,bases.brigadier),true))
 const league=state.league??createLeague()
 if(!league.active&&!reserveAcademyCompute(state,now,1))return false
 const token=crypto.randomUUID();state.evaluationLeaseUntil=now+120000;state.evaluationLeaseToken=token
 try{await save(db,uid,state,now)}catch(error){if((error as any)?.status===409)return true;throw error}
 const ratings=await readCommanderRatings(db,uid),step=advanceLeague(league,participants,ratings,now,1200*Math.max(1,Math.min(2,workScale)),budgetMs)
 for(let attempt=0;attempt<3;attempt++){
  state=await read(db,uid)
  if(state.evaluationLeaseToken!==token)return true
  state.league=step.league;state.evaluationLeaseUntil=0;delete state.evaluationLeaseToken;state.lastBackgroundKind='benchmark';if(step.finished)state.simulations++
  try{await save(db,uid,state,now);break}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
 if(step.finished)await writeCommanderRatings(db,uid,Object.values(step.ratings).filter(e=>[step.finished!.a,step.finished!.b].some(p=>p.id===e.id&&p.version===e.version)))
 return true
}
/** External transfer shares the existing benchmark lane, daily allowance and
 * work lease. One invocation advances one real bout; no admission status changes. */
async function runExternalEvaluation(db:Db,uid:string,now:number,budgetMs:number,workScale:number){
 let state=await read(db,uid)
 if((state.evaluationLeaseUntil??0)>now||state.jobs.some(j=>j.state==='running'&&j.leaseUntil>now))return
 const run=state.externalEvaluations?.find(r=>['queued','running'].includes(r.status));if(!run){if(!await runHoldout(db,uid,now,budgetMs,workScale))await runLeague(db,uid,now,budgetMs,workScale);return}
 if(!run.checkpoint&&!reserveAcademyCompute(state,now,1))return
 const token=crypto.randomUUID();state.evaluationLeaseUntil=now+120000;state.evaluationLeaseToken=token
 try{await save(db,uid,state,now)}catch(error){if((error as any)?.status===409)return;throw error}
 const advanced=advanceExternalEvaluation(run,1200*Math.max(1,Math.min(2,workScale)),budgetMs)
 for(let attempt=0;attempt<3;attempt++){
  state=await read(db,uid);const index=state.externalEvaluations?.findIndex(r=>r.id===run.id)??-1
  if(state.evaluationLeaseToken!==token||index<0||state.externalEvaluations![index].completed!==run.completed)return
  state.externalEvaluations![index]=advanced;state.simulations+=advanced.completed-run.completed;state.lastBackgroundKind='benchmark';state.evaluationLeaseUntil=0;delete state.evaluationLeaseToken
  try{await save(db,uid,state,now);return}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
}
/** Fixed corpora progress in small persisted batches; a disconnected tab cannot duplicate a batch. */
export async function runAcademyEvaluation(db:Db,uid:string,now=Date.now(),budgetMs=2000,preferredKind?:'tournament'|'benchmark',workScale=1):Promise<void>{
 if(!INTERNAL_LEARNING_ENABLED&&preferredKind==='benchmark')return
 let state=await read(db,uid);const day=Math.floor(now/86400000)
 if((state.evaluationLeaseUntil??0)>now||INTERNAL_LEARNING_ENABLED&&state.jobs.some(j=>j.state==='running'&&j.leaseUntil>now))return
 const tournament=preferredKind==='benchmark'?undefined:state.tournaments?.find(j=>tournamentDue(j,now))
 const benchmark=!INTERNAL_LEARNING_ENABLED||tournament||preferredKind==='tournament'?undefined:state.benchmarks?.find(j=>(j.status==='queued'||j.status==='running')&&(!preferredKind||!!j.checkpoint||teachingAllowance(state,now)>0))
 if(!benchmark&&!tournament){if(preferredKind!=='tournament')await runExternalEvaluation(db,uid,now,budgetMs,workScale);return}
 const continuing=!!(benchmark?.checkpoint??tournament?.checkpoint)
 const reserved=continuing||tournament?0:reserveAcademyCompute(state,now,Math.min(1,benchmark!.total-benchmark!.completed,teachingAllowance(state,now)));if(!reserved&&!continuing&&!tournament)return
 const radio=(state.pendingBattleOrders??[]).filter(p=>p.seasonId===tournament?.id&&p.directive.fixtureIndex===tournament?.checkpoint?.fixture.index);
 if(tournament?.checkpoint&&radio.length)tournament.checkpoint=enqueueTournamentDirectives(tournament.checkpoint,radio.map(p=>p.directive));
 const token=crypto.randomUUID();state.evaluationLeaseUntil=now+120000;state.evaluationLeaseToken=token
 if(tournament){
  tournament.startedAt??=now;tournament.activeMatch={index:tournament.completed,startedAt:tournament.activeMatch?.startedAt??now,leaseUntil:state.evaluationLeaseUntil}

 }
 try{await save(db,uid,state,now)}catch(error){if((error as any)?.status===409)return;throw error}
 try{
  const base=await baselines(db,uid),operational=operationalAcademayWithBaselines(state,base.values,base.locked,base.tacticalPlans)
  const tacticalPlans=await readTacticalPlans(db,uid)
  const advanced=benchmark?advanceBenchmark(benchmark,academyTuning(base.values[benchmark.commander][benchmark.difficulty],operational,benchmark.commander,benchmark.difficulty),1,{budgetMs:Math.max(1,Math.min(1500,budgetMs))}):advanceTournament(tournament!,{...Object.fromEntries(COMMANDERS.map(c=>[c.id,tacticTuning(academyTuning(base.values[c.id][tournament!.difficulty],operational,c.id,tournament!.difficulty),tacticalPlans,c.id,'battalion')])),'brigadier-ai':tacticTuning(base.brigadier,tacticalPlans,'brigadier-ai','battalion')} as Record<CommanderId,EnemyTuning>,1,Math.max(1,Math.min(2000,budgetMs)),1200*Math.max(1,Math.min(10,Math.floor(workScale))))
  for(let attempt=0;attempt<3;attempt++){
   state=await read(db,uid);const original=benchmark??tournament!,list=benchmark?state.benchmarks:state.tournaments,index=list?.findIndex(j=>j.id===original.id)??-1
   if(state.evaluationLeaseToken!==token||index<0||list![index].completed!==original.completed)return
   if(!benchmark){
    const season=advanced as AcademyTournament
    if(!season.checkpoint)delete season.activeMatch
    else if(season.activeMatch)season.activeMatch.leaseUntil=0
    if(season.completed>original.completed){
     season.lastMatchAt=now;season.nextMatchAt=nextChampionshipAt(now)
     const late=(state.pendingBattleOrders??[]).filter(p=>p.seasonId===season.id&&p.directive.fixtureIndex<season.completed&&!radio.some(r=>r.directive.id===p.directive.id));
     if(late.length){state.battleRadioReceipts=[...(state.battleRadioReceipts??[]),...late.map(p=>({id:p.directive.id,commander:p.directive.commander,status:'expired' as const,at:now,reason:'Бой завершился до доставки указания. В следующий матч оно не перенесено.'}))].slice(-100);const ids=new Set(late.map(p=>p.directive.id));state.pendingBattleOrders=state.pendingBattleOrders?.filter(p=>!ids.has(p.directive.id))}
     for(const bout of season.results.slice(original.completed)){bout.completedAt=now;recordTournamentCareer(state,season,bout);learnFromChampionshipBout(state,season,bout,now)}
    }
   }
   if(radio.length){const consumed=new Set(radio.map(p=>p.directive.id));state.pendingBattleOrders=state.pendingBattleOrders?.filter(p=>!consumed.has(p.directive.id))}
   state.lastBackgroundKind=benchmark?'benchmark':'tournament'
   ;(list as any)[index]=advanced;state.evaluationLeaseUntil=0;delete state.evaluationLeaseToken
   const executed=advanced.completed-original.completed;state.simulations+=executed
   state.dailyEvaluation={day,scenarios:(state.dailyEvaluation?.day===day?state.dailyEvaluation.scenarios:0)+executed}
   if(advanced.status==='done'){
    action(state,'academy',benchmark?'benchmark':'tournament','executed',benchmark?`${commanderName(benchmark.commander)}: завершены 100 разных контрольных сценариев. Средний балл задачи ${(advanced as any).aggregates.score.toFixed(1)} / 100. Это не процент побед.`:`Завершены ${advanced.total} отдельных поединков комбатов один на один. Обновлён личный зачёт; проверенные уроки передаются на отдельную проверку ученикам.`,now)
    if(!benchmark)for(const referral of mentoringCandidates(state,advanced as AcademyTournament)){
     const student=state.commanders[referral.student];if(!student.received.includes(referral.lessonId))student.received.push(referral.lessonId)
     if(state.background&&queueHasRoom(state)&&!state.jobs.some(j=>j.commander===referral.student&&j.difficulty===tournament!.difficulty&&j.lessonId===referral.lessonId))queue(state,referral.student,tournament!.difficulty,referral.lessonId,now)
     message(state,'academy',`${commanderName(referral.mentor)} → ${commanderName(referral.student)}: передан проверенный материал. ${referral.reason}`,now)
    }
   }
   if(advanced.status==='failed')action(state,'academy',benchmark?'benchmark':'tournament','rejected',`Проверка остановлена: ${advanced.error}. Успешность не заявляется.`,now)
   try{await save(db,uid,state,now);return}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
  }
 }catch(error){state=await read(db,uid);if(state.evaluationLeaseToken===token){state.lastBackgroundKind=benchmark?'benchmark':'tournament';state.evaluationLeaseUntil=0;delete state.evaluationLeaseToken;const season=state.tournaments?.find(t=>t.id===tournament?.id);if(season)delete season.activeMatch;await save(db,uid,state,now)}throw error}
}
/** VSP hands off evidence and a duty to test, never an unverified behavior patch. */
async function ingestServiceTraining(db:Db,uid:string,now:number,force=false):Promise<void>{
 const policy=await read(db,uid)
 const progress=await advanceServiceInvestigations(db,uid,{now,force,enabled:institutionEnabled(policy,'service')})
 if(!INTERNAL_LEARNING_ENABLED||!progress.pendingTasks.length)return
 for(let attempt=0;attempt<3;attempt++){
  const state=await read(db,uid),currentBases=await baselines(db,uid),receipts:Array<{caseId:string;taskId:string;lessonIds:string[];jobIds:string[]}>=[];let changed=false
  for(const task of progress.pendingTasks.slice(0,8)){
   const target=task.commanderTarget,people=target?COMMANDERS.filter(c=>c.id===`${target.faction}:${target.officer}`):COMMANDERS
   const levels:TrainingDifficulty[]=[ACADEMY_DIFFICULTY]
   const lessonIds:string[]=[];let complete=people.length>0
   for(const person of people){
    const generation=typeof task.revalidationKey==='string'?`:retry:${encodeURIComponent(task.revalidationKey)}:settings:${encodeURIComponent(tuningFingerprint(currentBases.values[person.id][ACADEMY_DIFFICULTY]))}:protected:${encodeURIComponent([...currentBases.locked[person.id][ACADEMY_DIFFICULTY]].sort().join(','))}`:''
    const id=`service:${task.caseId}:${task.id}:${person.id}${generation}`;lessonIds.push(id)
    if(!state.lessons.some(l=>l.id===id)){
     const lesson=proposeLesson(state,{id,kind:task.kind,summary:`${target?'Корректирующая подготовка по материалам ВСП':'Общее учебное упражнение без установления персональной вины'}: ${task.summary}`.slice(0,500),source:{type:target?'battle':'exercise',id:task.battleId,mode:task.mode,commander:person.id},evidenceIds:task.evidenceIds.slice(0,20),at:now})
     lesson.serviceTask={caseId:task.caseId,taskId:task.id,difficulties:levels};lesson.assignment=assignmentFor('service',task.kind,now);if(task.obligation?.instruction)lesson.assignment.requiredAction=task.obligation.instruction;changed=true
    }
    for(const difficulty of levels)if(!state.jobs.some(j=>j.commander===person.id&&j.difficulty===difficulty&&j.lessonId===id)){
     if(queueHasRoom(state)){queue(state,person.id,difficulty,id,now);changed=true}else complete=false
    }
   }
   for(const lesson of state.lessons.filter(l=>lessonIds.includes(l.id))){const job=state.jobs.find(j=>j.lessonId===lesson.id&&j.difficulty===ACADEMY_DIFFICULTY&&['pending','running'].includes(j.state));if(appendInstitutionMessage(state,'academy',academyHandoffMessage(lesson,job,now,`academy-service-handoff:${lesson.id}`)))changed=true}
   if(complete)receipts.push({caseId:task.caseId,taskId:task.id,lessonIds,jobIds:state.jobs.filter(j=>lessonIds.includes(j.lessonId)&&j.difficulty===ACADEMY_DIFFICULTY&&['pending','running'].includes(j.state)).map(j=>j.id)})
  }
  try{
   if(changed)await save(db,uid,state,now)
   for(const receipt of receipts)await acknowledgeServiceCorrectiveTask(db,uid,receipt.caseId,receipt.taskId,{lessonIds:receipt.lessonIds,now,status:'queued',trainingDifficulty:ACADEMY_DIFFICULTY,revalidation:{rulesVersion:ACADEMY_RULES,jobIds:receipt.jobIds}})
   return
  }catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
}
async function syncServiceTrainingReceipts(db:Db,uid:string,now:number):Promise<void>{
 if(!INTERNAL_LEARNING_ENABLED)return
 const state=await read(db,uid),groups=new Map<string,typeof state.lessons>()
 for(const lesson of state.lessons)if(lesson.serviceTask){const key=`${lesson.serviceTask.caseId}/${lesson.serviceTask.taskId}`,group=groups.get(key)??[];group.push(lesson);groups.set(key,group)}
 for(const allLessons of groups.values()){
  // Only the most recent accepted handoff generation may update a duty.
  const reference=allLessons[0].serviceTask!,caseRow=await db.prepare('SELECT payload FROM service_investigations WHERE uid=? AND id=?').bind(uid,reference.caseId).first()
  const currentTask=caseRow?JSON.parse(caseRow.payload).correctiveTasks?.find((t:any)=>t.id===reference.taskId):undefined
  if(currentTask?.revalidationKey)continue
  const latestAt=Math.max(...allLessons.map(l=>l.at)),lessons=currentTask?.activeLessonIds?.length?allLessons.filter(l=>currentTask.activeLessonIds.includes(l.id)):allLessons.filter(l=>l.at===latestAt)
  if(!lessons.length)continue
  const jobs=lessons.flatMap(l=>l.serviceTask!.difficulties.map(difficulty=>state.jobs.filter(j=>j.lessonId===l.id&&j.commander===l.source.commander&&j.difficulty===difficulty).at(-1)))
  if(jobs.some(j=>!j||!['done','failed'].includes(j.state))){
   const task=lessons[0].serviceTask!
   if(jobs.every((j):j is AcademyJob=>!!j&&['pending','running'].includes(j.state)&&(!j.checkpoint||j.checkpoint.rulesVersion===ACADEMY_RULES)))await acknowledgeServiceCorrectiveTask(db,uid,task.caseId,task.taskId,{lessonIds:lessons.map(l=>l.id),now,status:'queued',trainingDifficulty:ACADEMY_DIFFICULTY,revalidation:{rulesVersion:ACADEMY_RULES,jobIds:jobs.map(j=>j.id)},reason:'Академия приняла комбата на поруки: отработка и проверка идут на максимальной сложности. ВСП контролирует выполнение условия; прежние результаты сохранены.'})
   continue
  }
  const accepted=jobs.every(j=>j?.state==='done'&&j.checkpoint?.result?.accepted&&j.checkpoint.result.rulesVersion===ACADEMY_RULES),task=lessons[0].serviceTask!
  await acknowledgeServiceCorrectiveTask(db,uid,task.caseId,task.taskId,{lessonIds:lessons.map(l=>l.id),now,status:accepted?'verified':'rejected',reason:accepted?'Академия представила результат 20 парных испытаний на максимальной сложности для каждого назначенного комбата. ВСП проверяет применимость результата и исполнение условия в следующих реальных боях; один отчёт об испытаниях не закрывает ответственность.':'Академия сообщила: устойчивое улучшение не подтверждено для всех назначенных комбатов. ВСП не считает условие исправления выполненным; неподтверждённое поведение не применено.'})
 }
}
/** Publish one receipt for each actual case/training stage. The archive check
 * prevents a routine maintenance tick resurrecting an old notification. */
export async function publishServiceProgress(db:Db,uid:string,now:number):Promise<void>{
 const rows=(await db.prepare("SELECT payload FROM service_investigations WHERE uid=? AND json_extract(payload,'$.status') IN ('closed_training_required','closed_no_violation') ORDER BY updated_at DESC LIMIT 8").bind(uid).all()).results??[]
 for(let attempt=0;attempt<3;attempt++){
  const state=await read(db,uid);let changed=false
  for(const row of rows){
   const item=JSON.parse(row.payload)
   const tasks=[...(item.correctiveTasks??[])].sort((a:any,b:any)=>String(a.id).localeCompare(String(b.id)))
   for(const task of tasks)if(INTERNAL_LEARNING_ENABLED&&task.obligation?.instruction)for(const lesson of state.lessons.filter(l=>l.serviceTask?.caseId===item.id&&l.serviceTask.taskId===task.id))if(lesson.assignment?.requiredAction!==task.obligation.instruction){lesson.assignment={...(lesson.assignment??assignmentFor('service',lesson.kind,now)),requiredAction:task.obligation.instruction};changed=true}
   const id=`service-progress:${item.id}:${item.status}:${tasks.map((t:any)=>`${t.kind}:${t.status}:${t.validation?.at??''}:${t.academyReport?.version??''}:${t.monitoring?.observations?.length??0}:${t.monitoring?.recurrenceEventId??''}`).join('|')}:${item.commanderInquiry?.answeredAt??''}:${item.supplementalReview?.at??''}`
   if(state.chats.service.some(m=>m.id===id)||await db.prepare("SELECT id FROM academy_history WHERE uid=? AND kind='chat:service' AND id=?").bind(uid,id).first())continue
   const at=Number.isFinite(item.updatedAt)?item.updatedAt:now
   const entry=serviceCaseMessage(item,at,await readInstitutionBattle(db,uid,item.battleId,item.mode==='brigade'?'reports':'enemy-reports'))
   appendInstitutionMessage(state,'service',{...entry,id});changed=true
  }
  if(!changed)return
  try{await save(db,uid,state,now);return}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
}
/** Curriculum changes are new experiments, never retroactive wins or score edits.
 * A live worker keeps its lease; its frozen evidence is migrated after it ends. */
export function migrateAcademyCurriculum(state:AcademyState,now:number):boolean{
 if((state.evaluationLeaseUntil??0)>now||INTERNAL_LEARNING_ENABLED&&state.jobs.some(j=>j.state==='running'&&j.leaseUntil>now))return false
 let changed=false,restart=false
 if(state.communicationRevision!==1){
  if(state.trainingAuthority===undefined)applyInstitutionSettings(state,'academy',{scope:'current',settings:{trainingAuthority:'all'}},now)
  // Replay actual old player requests chronologically only for preferences not yet configured.
  const roles=['staff','academy','service'] as Institution[],unconfigured=new Set(roles.filter(role=>state.institutionPolicies?.[role]?.notifications===undefined))
  for(const {role,m} of roles.flatMap(role=>state.chats[role].filter(m=>m.role==='user').map(m=>({role,m}))).sort((a,b)=>a.m.at-b.m.at)){
   const request=parseInstitutionSettings(m.text)
   if(request){const {notifications,responseStyle}=request.settings;const settings={...(notifications?{notifications}:{}),...(responseStyle?{responseStyle}:{})};if(Object.keys(settings).length)for(const target of request.scope==='all'?roles:[role])if(unconfigured.has(target))applyInstitutionSettings(state,target,{scope:'current',settings},now)}
  }
  state.communicationRevision=1;changed=true
 }
 const previous=state.tournaments?.find(t=>t.suiteVersion<4&&t.difficulty===ACADEMY_DIFFICULTY&&['queued','running'].includes(t.status))
 if(previous){previous.status='archived';previous.error='Сезон на 18 участников сохранён при расширении чемпионата. Все сыгранные матчи и незавершённый ход остаются в истории.';delete previous.activeMatch;state.evaluationLeaseUntil=0;delete state.evaluationLeaseToken;const next=createTournament(ACADEMY_DIFFICULTY,now>>>0,4);next.previousSeasonId=previous.id;next.startedAt=now;next.nextMatchAt=now;state.tournaments!.push(next);changed=true}
 for(const run of state.tournaments??[])if(['queued','running'].includes(run.status)&&run.difficulty!==ACADEMY_DIFFICULTY){
  run.status='failed';run.error='Сезон сохранён в архиве при переходе Академии на максимальную сложность. Незавершённый бой не имеет победителя; его ход сохранён.';delete run.activeMatch;restart=true;changed=true
 }
 if(restart&&!state.tournaments?.some(t=>['queued','running'].includes(t.status)&&t.difficulty===ACADEMY_DIFFICULTY)){
  const run=createTournament(ACADEMY_DIFFICULTY,now>>>0,4);run.startedAt=now;run.nextMatchAt=now;state.tournaments!.push(run)
  appendInstitutionMessage(state,'academy',{id:`maximum-curriculum:${run.id}`,at:now,role:'assistant',presentation:'generated',text:'Чемпионат переведён на максимальную сложность. Прежний сезон и ход незавершённого боя сохранены в архиве без присвоения победы. Новый сезон начинается на равных условиях: задача каждого комбата — как можно быстрее добиться потери артиллерии противника, сохранив свою.',card:{title:'Новый учебный стандарт',action:'academy',actionLabel:'Чемпионат на максимуме',section:'trials',difficulty:ACADEMY_DIFFICULTY}})
 }
 for(const run of [...state.benchmarks??[]])if(['queued','running'].includes(run.status)&&run.difficulty!==ACADEMY_DIFFICULTY){
  run.status='failed';run.error='Контрольная серия сохранена в архиве. Новая проверка проводится на максимальной сложности.'
  if(!state.benchmarks!.some(b=>b.commander===run.commander&&b.difficulty===ACADEMY_DIFFICULTY&&['queued','running'].includes(b.status)))state.benchmarks!.push(createBenchmark(`${run.id}:maximum`,run.commander,ACADEMY_DIFFICULTY,run.seedOffset))
  changed=true
 }
 for(const lesson of state.lessons)if(lesson.serviceTask&&JSON.stringify(lesson.serviceTask.difficulties)!==JSON.stringify([ACADEMY_DIFFICULTY])){lesson.serviceTask.difficulties=[ACADEMY_DIFFICULTY];changed=true}
 for(const job of [...state.jobs])if(['pending','running'].includes(job.state)&&job.difficulty!==ACADEMY_DIFFICULTY){
  job.state='failed';job.finishedAt=now;job.leaseUntil=0;delete job.leaseToken
  job.error='Подготовка перенесена на максимальную сложность. Исходные испытания сохранены; прежний результат не засчитывается как новый.'
  if(!state.jobs.some(j=>j.commander===job.commander&&j.difficulty===ACADEMY_DIFFICULTY&&j.lessonId===job.lessonId&&(!j.checkpoint||j.checkpoint.rulesVersion===ACADEMY_RULES))&&queueHasRoom(state))queue(state,job.commander,ACADEMY_DIFFICULTY,job.lessonId,now).requestedByPlayer=job.requestedByPlayer
  changed=true
 }
 if(changed){state.evaluationLeaseUntil=0;delete state.evaluationLeaseToken}
 return changed
}
const RULES_SEASON_RESET='Правила поведения изменились. Сыгранные матчи сохранены отдельным сезоном; новый чемпионат начинается с равных условий.'
/** Undo only this release's unnecessary empty replacement. A played or started
 * player season is never replaced, and both original seasons remain intact. */
export function migrateTournamentCompatibility(state:AcademyState,now:number):boolean{
 if((state.evaluationLeaseUntil??0)>now)return false
 let changed=false
 const seasons=state.tournaments??[],active=seasons.filter(run=>['queued','running'].includes(run.status))
 const certify=(run:AcademyTournament)=>{
  if(run.playerSessionId){
   const game=state.playerGames?.find(game=>game.id===run.playerSessionId&&game.mode==='championship'&&game.status==='active'&&game.seasonId===run.id&&game.fixtureIndex===run.completed)
   if(!game?.runtime?.battle||!previousPlainCombatRules(game.rulesVersion)||game.runtime.battle.rulesVersion!==game.rulesVersion||JSON.stringify(game.runtime.battle.fixture)!==JSON.stringify(tournamentFixtures(run.seedOffset,run.suiteVersion,run.calendarVersion)[run.completed]))return false
   try{validateTournamentCheckpoint(game.runtime.battle)}catch{return false}
  }
  return continueUnlearnedTournament(run)
 }
 if(active.length===1){
  const replacement=active[0],index=seasons.indexOf(replacement)
  const predecessor=seasons[index-1],previous=predecessor?.status==='failed'&&previousPlainCombatRules(predecessor.rulesVersion)&&predecessor.error===RULES_SEASON_RESET?predecessor:undefined
  const untouched=replacement.rulesVersion===ACADEMY_RULES&&replacement.completed===0&&replacement.results.length===0&&!replacement.checkpoint&&!replacement.playerSessionId&&(replacement.activeMatch?.leaseUntil??0)<=now
   &&!(state.playerGames??[]).some(game=>game.mode==='championship'&&game.seasonId===replacement.id)
  if(previous&&untouched&&certify(previous)){
   replacement.status='archived';replacement.error='Пустой сезон сохранён в истории после восстановления продолжающегося чемпионата.'
   previous.status=previous.completed===previous.total?'done':'running';delete previous.error;delete previous.activeMatch
   state.evaluationLeaseUntil=0;delete state.evaluationLeaseToken;changed=true
  }
 }
 for(const run of seasons)if(['queued','running'].includes(run.status)&&!tournamentRulesCompatible(run)&&certify(run))changed=true
 return changed
}
/** Restore only an untouched replacement created by the same automatic
 * migration transaction that archived its failed predecessor. The archived
 * original is immutable; the resumed season receives a new snapshot identity. */
export async function recoverArchivedTournament(db:Db,uid:string,state:AcademyState,now:number):Promise<boolean>{
 if((state.evaluationLeaseUntil??0)>now)return false
 const active=(state.tournaments??[]).filter(run=>['queued','running'].includes(run.status))
 if(active.length!==1)return false
 const replacement=active[0]
 if(replacement.rulesVersion!==ACADEMY_RULES||replacement.completed!==0||replacement.results.length||replacement.checkpoint||replacement.playerSessionId||(replacement.activeMatch?.leaseUntil??0)>now||!Number.isFinite(replacement.startedAt)||(state.playerGames??[]).some(game=>game.mode==='championship'&&game.seasonId===replacement.id))return false
 const rows=(await db.prepare("SELECT id,payload,archived_at FROM academy_history WHERE uid=? AND kind='job' AND id LIKE 'tournaments:%' AND archived_at=? ORDER BY seq DESC LIMIT 4").bind(uid,replacement.startedAt).all()).results??[]
 const candidates:AcademyTournament[]=[]
 for(const row of rows){
  let run:AcademyTournament;try{run=JSON.parse(row.payload)}catch{continue}
  if(run.status!=='failed'||run.error!==RULES_SEASON_RESET||run.completed<=0||run.playerSessionId||row.id!==`tournaments:${run.id}`||!previousPlainCombatRules(run.rulesVersion)||state.tournaments?.some(existing=>existing.id===run.id)||replacement.previousSeasonId&&replacement.previousSeasonId!==run.id)continue
  await hydrateTournamentEvidence(db,uid,{tournaments:[run]})
  const copy=structuredClone(run)
  if(continueUnlearnedTournament(copy))candidates.push(copy)
 }
 if(candidates.length!==1)return false
 const previous=candidates[0],index=state.tournaments!.indexOf(replacement)
 previous.archiveSnapshotId=`tournaments:${previous.id}:continuation:${replacement.id}`
 previous.status=previous.completed===previous.total?'done':'running';delete previous.error;delete previous.activeMatch
 replacement.previousSeasonId=previous.id;replacement.status='archived';replacement.error='Пустой сезон сохранён после восстановления прежнего чемпионата из архива.'
 state.tournaments!.splice(index,0,previous)
 return true
}
/** Changed combat algorithms cannot silently inherit old proofs or mix a season. */
async function migrateAcademyRules(db:Db,uid:string,now:number):Promise<void>{
 if(!INTERNAL_LEARNING_ENABLED)return
 for(let attempt=0;attempt<3;attempt++){
  const state=await read(db,uid)
  if((state.evaluationLeaseUntil??0)>now||INTERNAL_LEARNING_ENABLED&&state.jobs.some(j=>j.state==='running'&&j.leaseUntil>now))return
  // Migration and career backfill are the rare consumers of historical proofs.
  await hydrateTournamentEvidence(db,uid,state,(season,bout)=>!tournamentRulesCompatible(season)||bout.fixture.index>=(state.careerBackfill?.[season.id]??0))
  let changed=await recoverArchivedTournament(db,uid,state,now);changed=migrateAcademyCurriculum(state,now)||changed;changed=migrateTournamentCompatibility(state,now)||changed;changed=bootstrapCareerHistory(state)||changed
  for(const lesson of state.lessons)if(!lesson.assignment){lesson.assignment=assignmentFor(lesson.serviceTask?'service':lesson.source.type==='battle'?'staff':'academy',lesson.kind,now);changed=true}
  for(const run of state.tournaments??[])if(['queued','running'].includes(run.status)&&!tournamentRulesCompatible(run)){
   if(run.completed===0&&!run.checkpoint){run.rulesVersion=ACADEMY_RULES;run.matchRules='objective-v1';run.horizonSeconds=0;delete run.policies;delete run.policyFingerprints;delete run.activeMatch;run.nextMatchAt=now}
   else{run.status='failed';run.error=RULES_SEASON_RESET;const next=createTournament(ACADEMY_DIFFICULTY,now>>>0,4);next.previousSeasonId=run.id;next.startedAt=now;next.nextMatchAt=now;state.tournaments!.push(next)}
   state.evaluationLeaseUntil=0;delete state.evaluationLeaseToken;changed=true
  }
  for(const run of state.benchmarks??[])if(['queued','running'].includes(run.status)&&run.rulesVersion!==ACADEMY_RULES){run.status='failed';run.error='Правила поведения изменились. Нужна новая контрольная серия.';changed=true}
  for(const job of [...state.jobs]){
   if(job.checkpoint&&job.checkpoint.rulesVersion!==ACADEMY_RULES&&['pending','running'].includes(job.state)){job.state='failed';job.error='Правила поведения изменились; старые результаты сохранены, назначено новое испытание.';job.leaseUntil=0;delete job.leaseToken;changed=true}
   const oldCompleted=job.state==='done'&&job.checkpoint?.result&&job.checkpoint.result.rulesVersion!==ACADEMY_RULES
   const outdatedCheckpoint=job.state==='failed'&&job.checkpoint?.rulesVersion!==ACADEMY_RULES&&job.error?.startsWith('Правила поведения изменились')
   if((oldCompleted||outdatedCheckpoint)&&queueHasRoom(state)&&!state.jobs.some(j=>j.id!==job.id&&j.commander===job.commander&&j.difficulty===ACADEMY_DIFFICULTY&&j.lessonId===job.lessonId&&(!j.checkpoint||j.checkpoint.rulesVersion===ACADEMY_RULES))){queue(state,job.commander,job.difficulty,job.lessonId,now).requestedByPlayer=job.requestedByPlayer;changed=true}
   if(job.state==='failed'&&!job.checkpoint&&job.error?.startsWith('Доступный вариант не меняет поведение')&&queueHasRoom(state)&&!state.jobs.slice(state.jobs.indexOf(job)+1).some(j=>j.commander===job.commander&&j.difficulty===job.difficulty&&j.lessonId===job.lessonId)){
    const lesson=state.lessons.find(l=>l.id===job.lessonId),base=await baselines(db,uid),before=academyTuning(base.values[job.commander][job.difficulty],operationalAcademy(state),job.commander,job.difficulty)
    const candidate=lesson&&selectTrainingCandidate(lesson.kind,before,base.locked[job.commander][job.difficulty],job.candidateIndex??0,verificationPlan(job.commander,job.difficulty,lesson.kind,before).key,rejectedTrainingPolicies(state,job.commander,job.difficulty,lesson.kind,before),job.commander)
    if(candidate){const retry=queue(state,job.commander,job.difficulty,job.lessonId,now);retry.candidateIndex=candidate.index;retry.requestedByPlayer=job.requestedByPlayer;changed=true}
   }
  }
  if(!changed)return
  try{await save(db,uid,state,now);return}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
}
/** Recover the historical first-version persistence bug only from a complete,
 * accepted saved trial on today's exact baseline. Never undo a rollback. */
async function recoverAcceptedVersions(db:Db,uid:string,now:number):Promise<void>{
 for(let attempt=0;attempt<3;attempt++){
  const state=await read(db,uid),candidates=state.jobs.filter(j=>j.state==='done'&&j.checkpoint?.defenseRules===2&&j.checkpoint.result?.accepted&&!state.commanders[j.commander].versions[j.difficulty]?.length)
  if(!candidates.length)return
  const base=await baselines(db,uid);let changed=false
  for(const job of candidates){
   if(state.commanders[job.commander].versions[job.difficulty]?.length)continue
   const cp=job.checkpoint!,original=base.values[job.commander][job.difficulty]
   if(cp.rows.length!==20||cp.result?.pairs!==20||cp.result.rulesVersion!==ACADEMY_RULES||!job.original||!job.patch||!state.lessons.some(l=>l.id===job.lessonId)||tuningFingerprint(job.original)!==tuningFingerprint(original)||tuningFingerprint({...cp.base,tacticalPlans:undefined})!==tuningFingerprint(original)||(job.tacticalFingerprint!==undefined&&job.tacticalFingerprint!==tacticalContextFingerprint(base.tacticalPlans,job.commander))||Object.keys(job.patch).some(field=>base.locked[job.commander][job.difficulty].includes(field)))continue
   acceptVerification(state,job,original,job.patch,cp.result,job.finishedAt??now);changed=true
   if(!cp.result.accepted)continue
   action(state,'academy','recover','executed',`${commanderName(job.commander)}: восстановлена запись подтверждённой версии по сохранённым 20 парным испытаниям. Новое улучшение не приписывается.`,now,`recovered:${job.id}`)
  }
  if(!changed)return
  try{await save(db,uid,state,now);return}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
}
/** Owner-requested intensive campaign, applied once without resetting evidence. */
export async function activateIntensiveTraining(db:Db,uid:string,now:number):Promise<void>{
 for(let attempt=0;attempt<3;attempt++){
  const state=await read(db,uid)
  if(state.trainingPlan?.revision===1)return
  state.trainingPlan={revision:1,activatedAt:now}
  applyInstitutionSettings(state,'academy',{scope:'current',settings:{enabled:true,background:true}},now)
  ensureAcademyCoverage(state,now)
  try{await save(db,uid,state,now);return}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
}
/** All sources share one request CPU envelope. Durable checkpoints retain the
 * remaining work; a request boundary never declares a winner or a learned skill. */
type AcademyWorkOptions={scheduled?:boolean;nativeScheduler?:boolean;deadline?:number;foreground?:boolean;tacticalOnly?:boolean;maxSlices?:number;budgetMs?:number;env?:any;storageMaintained?:boolean}
type AcademyWorkResult={completed:boolean;reason?:'global-capacity'|'paused'|'deadline'}
export async function runAcademyWork(db:Db,uid:string,now=Date.now(),options:AcademyWorkOptions={}):Promise<AcademyWorkResult>{
 const started=Date.now(),budget=options.scheduled||options.nativeScheduler?Math.min(25000,options.budgetMs??25000):6000
 options={...options,deadline:Math.min(started+Math.max(0,budget),options.deadline??Infinity)}
 if(!Number.isFinite(options.deadline)||options.deadline! <= started)return {completed:false,reason:'deadline'}
 options={...options,env:withAiAccount({...options.env,DB:db},uid)}
 registerAcademyArchiveStorage(db,options.env?.REPLAYS)
 // A timer continues already-authorized work. It must never undo a player pause
 // or apply the historical one-time intensive activation as a side effect.
 if(options.nativeScheduler){const state=await read(db,uid);if(!state.background||!institutionEnabled(state,'academy'))return {completed:false,reason:'paused'}}
 if(!options.storageMaintained)await recoverAcademyStorage(db,uid,options.env?.REPLAYS,now,{limit:128})
 if(Date.now()>=options.deadline!-100)return {completed:false,reason:'deadline'}
 const token=await claimAcademyWork(db,uid,now,options.foreground)
 if(!token)return {completed:false}
 let slot:{enabled:boolean;token:string|null;limit:number}|undefined
 try{
  slot=await claimBackgroundWork(db,uid,now,options.env)
  if(slot.enabled&&!slot.token)return {completed:false,reason:'global-capacity'}
  return await runClaimedAcademyWork(db,uid,now,options)
 }finally{
  // Both fences are released even if the other release or the quantum fails.
  try{await releaseBackgroundWork(db,uid,slot?.token)}finally{await releaseAcademyWork(db,uid,token)}
 }
}
async function runClaimedAcademyWork(db:Db,uid:string,now:number,options:AcademyWorkOptions):Promise<AcademyWorkResult>{
 const started=Date.now(),deadline=options.deadline!,remaining=()=>Math.max(0,deadline-Date.now())
 if(remaining()<=100)return {completed:false,reason:'deadline'}
 if(options.nativeScheduler){const state=await read(db,uid);if(!state.background||!institutionEnabled(state,'academy'))return {completed:false,reason:'paused'}}
 const stages:Record<string,{ms:number;runs:number}>={}
 const stage=async<T>(name:string,work:()=>Promise<T>):Promise<T>=>{const at=Date.now();try{return await work()}finally{const entry=stages[name]??={ms:0,runs:0};entry.ms+=Math.max(0,Date.now()-at);entry.runs++}}
 let workerSlices=0,completedScenarios=0,trainingTicks=0,workingBytes=0
 if(options.scheduled&&!options.nativeScheduler)await stage('activation',()=>activateIntensiveTraining(db,uid,now))
 if(options.scheduled||options.nativeScheduler)await stage('null-control',()=>scheduleNullControl(db,uid,now))
 await stage('saved-actions',()=>drainPendingChatActions(db,uid,now,deadline))
 if(remaining()>100)await stage('rules',()=>migrateAcademyRules(db,uid,now))
 if(remaining()>100)await stage('recovery',()=>recoverAcceptedVersions(db,uid,now))
 if(remaining()>100)await stage('assignments',()=>prepareAcademyAssignments(db,uid,now))
 let state=await read(db,uid)
 // A foreground request awakened solely by the independent plan queue
 // must not open another model discussion as a side effect.
 const tacticalOnly=options.tacticalOnly
 // A previous slice can exhaust its allowance before draining saved reports.
 // Give one pending consumer the first slot on the next pass.
 const previousStages=state.workDiagnostics?.stages
 if(previousStages&&!previousStages['report-projections']&&remaining()>100){
  await stage('report-projection-retry',()=>runReportProjectionMaintenance(db,uid,{now,limit:1,readModels:false}))
 }
 if(options.scheduled&&options.env?.INSTITUTION_ACCOUNT_UID===uid&&state.background&&institutionEnabled(state,'academy')&&academyTrainingAuthority(state)==='all'&&remaining()>100){
  try{await ensureCounterbatteryReferral(db,uid,state,now)}catch{console.warn('[academy] Qualified experiment referral deferred.')}
 }
 const served=new Set<string>()
 // Hard workload bounds complement the clock deadline on hosted Workers.
 // At most one training slice plus one different engine kind per request.
 for(let slice=0;slice<(options.scheduled?Math.min(2,options.maxSlices??2):1)&&remaining()>(options.scheduled?5000:100);slice++){
  state=await read(db,uid)
  if(!state.background||!institutionEnabled(state,'academy'))break
  const allowance=teachingAllowance(state,now)
  const [candidateReady,recheckReady]=await Promise.all([hasPendingTacticalCandidates(db,uid,now,state.trainingAuthority!=='respect_orders'),hasPendingTacticalObservations(db,uid,now)])
  const ready={
   tournament:!!state.tournaments?.some(t=>tournamentDue(t,now)),
   training:!!nextTrainingJob(state,now,allowance>0),
   tactic:candidateReady||recheckReady,
   benchmark:!!state.benchmarks?.some(j=>['queued','running'].includes(j.status)&&(!!j.checkpoint||allowance>0))||!!state.externalEvaluations?.some(j=>['queued','running'].includes(j.status)&&(!!j.checkpoint||allowance>0)),
  }
  // Alternate durable engine steps within the scheduled batch. Services cannot
  // consume the entire envelope before either teaching or a due match gets CPU.
  const next=nextAcademyEngine(state,ready,served)
  if(!next)break
  served.add(next)
  const previousVersion=state.version
  workingBytes=Math.max(workingBytes,new TextEncoder().encode(JSON.stringify(state)).length)
  await stage('engine:'+next,async()=>{
  if(next==='tactic'){
   // Both queues share one quantum and alternate when both have ready work.
   const work=recheckReady&&(!candidateReady||state.lastTacticWork==='candidate')?'recheck':'candidate'
   const result=await (work==='recheck'?processTacticalObservations:processTacticalCandidates)(db,uid,now,{env:options.env})
   if(!result.advanced)return
   for(let attempt=0;attempt<3;attempt++){const latest=await read(db,uid);latest.lastBackgroundKind='tactic';latest.lastTeachingKind='tactic';latest.lastTacticWork=work;try{await save(db,uid,latest,now);break}catch(error){if((error as any).status!==409||attempt===2)throw error}}
  }
  else if(next==='training')await runAcademyQueue(db,uid,now,{budgetMs:remaining(),maxNewScenarios:options.scheduled?8:4})
  else if(next)await runAcademyEvaluation(db,uid,now,remaining(),next,options.scheduled?2:1)
  })
  const after=await read(db,uid)
  if(after.version===previousVersion)break // another worker owns the lease
  workerSlices++;completedScenarios+=Math.max(0,after.simulations-state.simulations)
  for(const job of after.jobs){const before=state.jobs.find(j=>j.id===job.id);trainingTicks+=Math.max(0,(job.checkpoint?.executedTicks??0)-(before?.checkpoint?.executedTicks??0))}
 }
 if(remaining()>100)await stage('replay-watch',async()=>{try{await watchChampionship(db,uid,await read(db,uid),now)}catch{console.warn('[academy] Replay watch unavailable; pending work retained.')}})
 if(remaining()>100)await stage('report-projections',()=>runReportProjectionMaintenance(db,uid,{now,limit:3,readModels:true}))
 if(remaining()>100)await stage('championship-reviews',()=>syncTacticalChampionships(db,uid))
 if(remaining()>100)await stage('tactical-reviews',()=>processTacticalReviews(db,uid,tacticalOnly?{...options.env,OPENAI_API_KEY:undefined}:options.env,deadline,{requireBackground:options.nativeScheduler}))
 if(remaining()>100)await ingestServiceTraining(db,uid,now)
 if(remaining()>100)await ingestAcademyReports(db,uid,now,2,deadline)
 if(remaining()>100)await syncServiceTrainingReceipts(db,uid,now)
 if(remaining()>100){const latest=await read(db,uid),base=await baselines(db,uid);await reconcileServiceAccountability(db,uid,{academy:withCurrentBaselines(latest,base.values,base.locked,base.tacticalPlans),rulesVersion:ACADEMY_RULES,now})}
 if(remaining()>100)await publishServiceProgress(db,uid,now)
 if(remaining()>100)await prepareAcademyAssignments(db,uid,now,false)
 for(let attempt=0;attempt<3;attempt++){
  state=await read(db,uid)
  state.workStatus=academyWorkStatus(state,now,remaining()<=100)
  state.workDiagnostics={at:now,elapsedMs:Math.max(0,Date.now()-started),workerSlices,completedScenarios,trainingTicks,workingBytes,archiveDetails:'on-demand',stages}
  try{await save(db,uid,state,now);break}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
 return {completed:true}
}
/** Keep all 18 commanders represented, even when recent reports mention only
 * one faction. A baseline diagnostic is a hypothesis, never a granted upgrade. */
export function ensureAcademyCoverage(state:AcademyState,now:number):boolean{
 if(!state.background||!institutionEnabled(state,'academy'))return false
 let changed=false
 const priority=['skill-01','skill-13','skill-14','skill-18','skill-20','skill-23','skill-26','skill-32','skill-34','skill-43'];const kinds:LessonKind[]=[...CURRICULUM].sort((a,b)=>(priority.indexOf(a.id)<0?100:priority.indexOf(a.id))-(priority.indexOf(b.id)<0?100:priority.indexOf(b.id))).map(s=>s.id)
 for(const commander of COMMANDERS){
  // One concrete curriculum task can coexist with legacy report/retry work.
  // A manual or VSP skill assignment already supplies that slot; never add a
  // duplicate curriculum queue behind it or remove the commander's old duties.
  if(!queueHasRoom(state)||state.jobs.some(j=>j.commander===commander.id&&['pending','running'].includes(j.state)&&state.lessons.some(l=>l.id===j.lessonId&&l.source.commander===commander.id&&!!curriculumSkill(l.kind))))continue
  const kind=kinds.find(k=>!state.lessons.some(l=>l.id===`curriculum:${ACADEMY_RULES}:${commander.id}:${k}`))
  if(!kind)continue
  assignTraining(state,{id:`curriculum:${ACADEMY_RULES}:${commander.id}:${kind}`,kind,summary:`Плановая индивидуальная проверка: ${lessonName(kind)}. Исходная слабость и улучшение ещё не установлены.`,source:{type:'exercise',id:`curriculum:${ACADEMY_RULES}`,commander:commander.id},evidenceIds:[],at:now},'academy',ACADEMY_DIFFICULTY,now)
  changed=true
 }
 return changed
}
async function prepareAcademyAssignments(db:Db,uid:string,now:number,coverage=true):Promise<void>{
 for(let attempt=0;attempt<3;attempt++){
  const state=await read(db,uid)
  let changed=!!dispatchInstitutionPrograms(state,now,child=>{const {lesson,job}=assignTraining(state,{id:child.id,kind:child.kind,summary:child.summary,source:{type:'chat',id:child.id,commander:child.commander},evidenceIds:[],at:child.at},child.issuer,ACADEMY_DIFFICULTY,now);return {lessonId:lesson.id,jobId:job?.id}})
  if(institutionEnabled(state,'academy'))for(const lesson of state.lessons.filter(l=>l.queueRequested&&!state.jobs.some(j=>j.lessonId===l.id&&j.commander===l.source.commander)).slice(0,12)){if(!queueHasRoom(state))break;queue(state,lesson.source.commander,ACADEMY_DIFFICULTY,lesson.id,now);lesson.queueRequested=false;changed=true}
  if(coverage)changed=ensureAcademyCoverage(state,now)||changed
  changed=await appendWaitingMatchNotices(db,uid,state,now)||changed
  const currentBase=state.programs?.length?await baselines(db,uid):undefined
  const projected=currentBase?withCurrentBaselines(state,currentBase.values,currentBase.locked,currentBase.tacticalPlans):state
  for(const program of state.programs??[]){
   const notice=institutionProgramMessage(projected,program,now)
   if(notice){appendInstitutionMessage(state,program.institution,notice);changed=true}
   const receipt=state.actions.find(a=>a.id===program.id)
   if(receipt?.status==='pending'&&program.children.every(c=>!!c.jobId)){receipt.status='executed';receipt.detail='Программа сохранена; все индивидуальные задания переданы Академии. Результат обучения ещё проверяется.';changed=true}
  }
  if(!changed)return
  try{await save(db,uid,state,now);return}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
}
/** The model's structured action is written with its reply before execution.
 * Every later authenticated work step retries the same idempotency key. */
export async function drainPendingChatActions(db:Db,uid:string,now:number,deadline=Date.now()+6000):Promise<void>{
 const state=await read(db,uid)
 for(const item of (state.pendingChatActions??[]).filter(a=>a.state==='pending').slice(0,2)){
  if(Date.now()>=deadline-100)return
  let failure:string|undefined,transient=false
  try{await handleAcademy({db,uid,now,request:new Request('https://game.invalid/api/brigade/academy',{method:'POST'}),body:{institution:item.institution,action:item.action,requestId:item.id,commander:item.commander,kind:item.kind,lessonId:item.lessonId,text:item.text,...(item.reportId?{reportId:item.reportId,reportSource:item.reportSource}:{})}})}catch(error){const status=Number((error as any)?.status);transient=!status||status===409||status===429||status>=500;failure=error instanceof Error?error.message:'Не удалось исполнить сохранённое действие.'}
  for(let attempt=0;attempt<3;attempt++){
   const latest=await read(db,uid),pending=latest.pendingChatActions?.find(a=>a.id===item.id)
   if(!pending||pending.state!=='pending')break
   let receipt=latest.actions.find(a=>a.id===item.id)
   if(!receipt){const archived=await db.prepare("SELECT payload FROM academy_history WHERE uid=? AND kind='action' AND id=?").bind(uid,item.id).first();if(archived)receipt=JSON.parse(archived.payload)}
   if(receipt?.status==='executed')failure=undefined
   else if(receipt?.status==='rejected')failure=receipt.detail
   else if(transient||receipt?.status==='pending')break
   pending.state=failure?'failed':'done';pending.error=failure
   const parent=latest.actions.find(a=>a.id===item.parentId)
   if(parent?.status==='pending'){parent.status=failure?'rejected':'executed';if(failure)parent.detail=failure}
   if(failure)message(latest,item.institution,`Поручение сохранено, но не исполнено: ${failure}`,now,'assistant',`${item.id}-failure`)
   try{await save(db,uid,latest,now);break}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
  }
 }
}
export async function readAcademyProgress(db:Db,uid:string,now=Date.now()){
 const [state,base]=await Promise.all([read(db,uid),baselines(db,uid)])
 const progress=academyInstitutionState(withCurrentBaselines(state,base.values,base.locked,base.tacticalPlans),now)
 const stored=await db.prepare("SELECT length(CAST(payload AS BLOB)) AS bytes,json_extract(payload,'$._academyStorage.schema') AS storage_schema,json_array_length(payload,'$._academyStorage.entities') AS entity_count,json_extract(payload,'$._academyStorage.backup.id') AS backup_id FROM academy_accounts WHERE uid=?").bind(uid).first()
 Object.assign(progress.storageDiagnostics,{schemaVersion:stored?.storage_schema??1,independentEntities:stored?.entity_count??0,legacyBackupAvailable:!!stored?.backup_id,hydratedBytes:progress.storageDiagnostics.bytes,bytes:stored?.bytes??progress.storageDiagnostics.bytes,archivedBouts:state.tournaments?.reduce((n,s)=>n+s.results.filter(b=>b.evidenceRef).length,0)??0,playerBattles:state.playerGames?.filter(g=>g.status==='active').map(g=>({mode:g.mode,fixtureIndex:g.fixtureIndex,tick:g.runtime?.battle?.game.tick??g.runtime?.scenario?.game.tick,ackSeq:g.ackSeq}))??[]})
 const historyExists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='academy_history'").first()
 const digestPreview=historyExists?await previewReturnDigest(db,uid,state):undefined
 const archived=historyExists?(await db.prepare("SELECT id,payload,archived_at FROM academy_history WHERE uid=? AND kind='job' AND id LIKE 'tournaments:%' ORDER BY archived_at DESC LIMIT 3").bind(uid).all()).results??[]:[]
 const seasons=[...(state.tournaments??[]).map(run=>({run,source:'live',archiveId:null as string|null,archivedAt:null as number|null})),...archived.map((row:any)=>({run:JSON.parse(row.payload) as AcademyTournament,source:'archive',archiveId:row.id,archivedAt:row.archived_at}))]
 await hydrateTournamentEvidence(db,uid,{tournaments:seasons.filter(s=>s.source==='archive').map(s=>s.run)})
 const commanderRatings=await commanderRatingBoard(db,uid)
 return {...progress,commanderRatings,...(digestPreview?{digestPreview}:{}),verificationDiagnostics:state.jobs.filter(j=>j.state==='pending'||j.state==='running').map(j=>({jobId:j.id,commander:j.commander,lessonId:j.lessonId,...verificationProgress(j.checkpoint)})),championshipDiagnostics:seasons.slice(-6).map(({run,source,archiveId,archivedAt})=>{
  if(source==='live'&&tournamentRulesCompatible(run))return {id:run.id,source,archiveId,archivedAt,startedAt:run.startedAt??null,status:run.status,reason:'compatible',completed:run.completed,total:run.total,rulesVersion:run.rulesVersion,currentRules:ACADEMY_RULES,checkpointTicks:run.checkpoint?.ticks??null,field:championshipCheckpointDiagnostics(run.checkpoint)}
  let validationError:string|null=null
  try{if(run.checkpoint)validateTournamentCheckpoint(run.checkpoint)}catch(error){validationError=String((error as Error).message).slice(0,160)}
  const copy=structuredClone(run),canContinue=continueUnlearnedTournament(copy)
  return {id:run.id,source,archiveId,archivedAt,startedAt:run.startedAt??null,status:run.status,error:run.error??null,canContinue,validationError,...tournamentCompatibilityDiagnostics(run)}
 })}
}
/** Before/after timer receipts are account snapshots, not proof revalidation.
 * Saved version labels may predate a changed baseline; do not promote them to
 * newly learned/current behavior without the ordinary verification readers. */
export async function readAcademySchedulerProgress(db:Db,uid:string,now=Date.now()){
 const projection=await readAcademySchedulerFields(db,uid),state:AcademyState=projection?.state??emptyAcademy()
 const coachingTable=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tactical_coaching'").first()
 const coachingCounts=coachingTable?await db.prepare("SELECT COALESCE(SUM(status='pending'),0) AS pending,COALESCE(SUM(status='running' AND lease_until>?),0) AS running,COALESCE(SUM(status='done'),0) AS completed,COALESCE(SUM(status='running' AND lease_until<=?),0) AS interrupted,COALESCE(SUM(attempts),0) AS attempts,COALESCE(SUM(error IS NOT NULL AND error!=''),0) AS errors FROM tactical_coaching WHERE uid=?").bind(now,now,uid).first():null
 const jobs=state.jobs??[],tournament=state.tournaments?.find(t=>t.suiteVersion>=3&&['queued','running'].includes(t.status))??state.tournaments?.filter(t=>t.suiteVersion>=3).at(-1)
 const next=tournament?tournamentFixtures(tournament.seedOffset,tournament.suiteVersion,tournament.calendarVersion)[tournament.completed]:undefined
 return {background:state.background===true,savedVersionsOnly:true,currentBaselineChecked:false,coaching:coachingCounts?{scope:'account_snapshot',...coachingCounts}:null,
  policies:Object.fromEntries((['staff','academy','service'] as Institution[]).map(role=>[role,{enabled:institutionPreferences(state,role).enabled}])),
  training:{pending:jobs.filter(job=>job.state==='pending').length,running:jobs.filter(job=>job.state==='running'&&job.leaseUntil>now).length,simulations:state.simulations??0,completedTrials:state.cycles??0,dailyUsed:state.computeBudget?.day===Math.floor(now/86400000)?state.computeBudget.used:0,dailyLimit:teachingDailyLimit(state),teachingAvailable:teachingAllowance(state,now)},
  tournament:tournament?{id:tournament.id,status:tournament.status,completed:tournament.completed,total:tournament.total,ongoing:projection?.ongoingTournamentIds.includes(tournament.id)??false,awaitingPlayer:['queued','running'].includes(tournament.status)&&!!next&&(next.blue==='player'||next.red==='player')&&(tournament.nextMatchAt??0)<=now}:null,
  commanders:COMMANDERS.map(commander=>({id:commander.id,verified:Object.entries(state.commanders?.[commander.id]?.versions??{}).map(([difficulty,versions])=>{const version=currentBehavior(versions);return {difficulty,version:version?.version??0,lessons:version?.lessonIds.length??0}})})),
  workDiagnostics:state.workDiagnostics?Object.fromEntries(['at','elapsedMs','workerSlices','completedScenarios','trainingTicks','workingBytes'].map(key=>[key,(state.workDiagnostics as any)[key]??null])):null}
}
/** Owner-authorized maintenance and the explicit Start button share this path. */
export async function ensureChampionship(db:Db,uid:string,now=Date.now()):Promise<ReturnType<typeof academyInstitutionState>>{
 for(let attempt=0;attempt<3;attempt++){
  const state=await read(db,uid)
  const migrated=migrateAcademyCurriculum(state,now)
  const existing=state.tournaments?.find(t=>t.suiteVersion>=3&&['queued','running'].includes(t.status))
  if(existing&&state.background&&!migrated)return academyInstitutionState(state,now)
  state.background=true;state.tournaments??=[]
  if(!existing){const run=createTournament(ACADEMY_DIFFICULTY,now>>>0,4);run.startedAt=now;run.nextMatchAt=now;state.tournaments.push(run);action(state,'academy','tournament','executed','Глава Академии запустил личный чемпионат 20 участников: 380 матчей, включая игрока и ИИ-комбрига на максимальной сложности. Новые матчи запускаются каждый час; текущий бой продолжается до потери артиллерии. Результаты сохраняются только после реальных симуляций.',now)}
  try{await save(db,uid,state,now);return academyInstitutionState(state,now)}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
 }
 return fail(409,'Состояние чемпионата обновилось. Повторите действие.')
}
/** Receipts are separate from the bounded UI history. The source table is a
 * durable outbox: old reports cannot disappear behind a latest-N window. The
 * receipt is committed only after the account CAS, so a crash safely retries. */
export async function ingestAcademyReports(db:Db,uid:string,now=Date.now(),limit=2,deadline=Date.now()+6000):Promise<void>{
 await db.prepare(`CREATE TABLE IF NOT EXISTS academy_report_receipts (uid TEXT NOT NULL,mode TEXT NOT NULL,battle_id TEXT NOT NULL,processed_at INTEGER NOT NULL,status TEXT NOT NULL,error TEXT,PRIMARY KEY(uid,mode,battle_id))`).run()
 const rows=(await db.prepare(`SELECT e.id,e.mode,e.payload FROM commander_experience e LEFT JOIN academy_report_receipts r ON r.uid=e.uid AND r.mode=e.mode AND r.battle_id=e.id WHERE e.uid=? AND r.battle_id IS NULL ORDER BY e.finished_at ASC,e.mode ASC,e.id ASC LIMIT ?`).bind(uid,Math.max(1,Math.min(8,limit))).all()).results??[]
 for(const row of rows){
  if(Date.now()>=deadline-100)return
  let episode:any
  try{episode=JSON.parse(row.payload);if(!episode||typeof episode!=='object'||!['battalion','brigade'].includes(row.mode))throw new Error('Некорректная запись опыта боя')}
  catch(error){await db.prepare('INSERT OR IGNORE INTO academy_report_receipts(uid,mode,battle_id,processed_at,status,error) VALUES(?,?,?,?,?,?)').bind(uid,row.mode,row.id,now,'invalid',String((error as Error).message).slice(0,200)).run();continue}
  const key=`${row.mode}:${row.id}`
  for(let attempt=0;attempt<3;attempt++){
   const state=await read(db,uid),already=state.processedBattles.includes(key)
   // Legacy processed markers lack career events. Backfill their explicit
   // identities once, while avoiding duplicate assignments and notifications.
   if(already){
    const battle=await readInstitutionBattle(db,uid,row.id,row.mode==='brigade'?'reports':'enemy-reports')
    if(recordBattleCareer(state,{...episode,id:row.id,mode:row.mode},battle)){
     try{await save(db,uid,state,now)}catch(error){if((error as any)?.status===409&&attempt<2)continue;throw error}}
   }else{
  let assigned=0
  const reportSource=row.mode==='brigade'?'reports' as const:'enemy-reports' as const,battle=await readInstitutionBattle(db,uid,row.id,reportSource)
  recordBattleCareer(state,{...episode,id:row.id,mode:row.mode},battle)
  // Old battalion reports without a permanent identity cannot be assigned to a random officer.
  for(const c of institutionEnabled(state,'staff')?COMMANDERS:[]){const p=episode.sides?.[c.faction]?.[String(c.officer)];if(!p?.known)continue
   for(const kind of (['rear','flank','concentration','recon'] as const).filter(k=>p.pressure?.[k]>0).slice(0,2)){
    const id=`battle:${key}:${c.id}:${kind}`,at=Date.now(),difficulty=ACADEMY_DIFFICULTY
    const factual=(p.lessons??[]).find((l:any)=>l.fact)?.fact
    const observed=kind==='rear'?'В записи зафиксирована потеря орудия.':kind==='concentration'?'В записи отмечены неблагоприятные потери подразделений.':kind==='flank'?'В записи отмечена уязвимость при манёвре.':'В записи отмечено неудачное продвижение.'
    const {lesson,job}=assignTraining(state,{id,kind,summary:`${observed}${factual?' Эпизод: '+String(factual).slice(0,240):''} Причину проверяем; сам исход не доказывает вину.`,source:{type:'battle',mode:row.mode,...(typeof episode.rulesVersion==='string'?{rulesVersion:episode.rulesVersion}:{}),id:row.id,commander:c.id},evidenceIds:p.causes?.flatMap((h:any)=>h.evidenceIds??[]).slice(0,20)??[],at},'staff',difficulty,at,state.background)
    assigned++
    appendInstitutionMessage(state,'staff',{id:`staff-task:${key}:${c.id}:${kind}`,at,role:'assistant',presentation:'generated',presentationOriginals:[lesson.summary],text:assignmentReceipt(lesson,job),reportId:row.id,reportSource,card:{title:`Разбор: ${c.name}`,battle,action:'academy',actionLabel:'Задание и результат отработки',section:'learning',commander:c.id,difficulty,lessonId:lesson.id}})
   }
  }

    state.processedBattles.push(key);state.processedBattles=state.processedBattles.slice(-500)
    if(!assigned&&institutionEnabled(state,'staff'))appendInstitutionMessage(state,'staff',{id:`staff-battle:${key}`,at:now,role:'assistant',presentation:'generated',text:'В записи нет достаточно точного эпизода, чтобы назначить персональное исправление. Выберите момент в отчёте для сопоставления приказа, действия и последствий.',reportId:row.id,reportSource,card:{title:'Разбор Генштаба',battle,action:'report',actionLabel:'Открыть бой'}})
    const cases=(await db.prepare('SELECT payload FROM service_investigations WHERE uid=? AND battle_id=? AND mode=? ORDER BY updated_at DESC LIMIT 3').bind(uid,row.id,row.mode).all()).results??[]
    for(const item of cases){const c=JSON.parse(item.payload);appendInstitutionMessage(state,'service',serviceCaseMessage({...c,battleId:row.id,mode:row.mode},now,battle))}
    try{await save(db,uid,state,now)}catch(error){if((error as any)?.status===409&&attempt<2)continue;throw error}
   }
   await db.prepare('INSERT OR IGNORE INTO academy_report_receipts(uid,mode,battle_id,processed_at,status,error) VALUES(?,?,?,?,?,?)').bind(uid,row.mode,row.id,now,'processed',null).run()
   break
  }
 }
}
/** A lost waitUntil callback is recovered by the next work step's outbox scan. */
export async function academyAfterBattle(db:Db,uid:string,env?:any):Promise<void>{await runAcademyWork(db,uid,Date.now(),{env})}
export async function handleAcademy(context:Context){
 const {db,uid,body,request,now,waitUntil}=context
 if(request.method==='GET'){
  const url=new URL(request.url)
  if(url.searchParams.get('operational')==='1')return {operational:await readOperationalAcademy(db,uid),rulesVersion:ACADEMY_RULES}
  if(url.searchParams.get('workStatus')==='1'){
   const projected={...emptyAcademy(),...await readAcademyReadinessFields(db,uid)}
   if(academyHasForegroundWork(projected,now))return {hasWork:true}
   if(!projected.background||!institutionEnabled(projected,'academy')||!INTERNAL_LEARNING_ENABLED)return {hasWork:false}
   // Plan tests and rechecks live outside academy_accounts. A saved drill
   // is not a prerequisite for the visible-game pump to resume them.
   return {hasWork:await hasPendingTacticalCandidates(db,uid,now,projected.trainingAuthority!=='respect_orders')||await hasPendingTacticalObservations(db,uid,now)}
  }
 }
 if(!LESSONS_ENABLED&&request.method==='POST'){
  if(body.action==='edit_lesson'||body.action==='player-start'&&body.mode==='lesson')fail(410,'Экран прежних уроков закрыт. Внутреннюю отработку тактических задач ведёт Академия.')
 }

 if(request.method==='POST'&&body.requestId&&['staff','service','academy'].includes(body.institution)){
  const existing=await read(db,uid)
  if(existing.actions.some(a=>a.id===body.requestId)||await hasAcademyAction(db,uid,body.requestId)){
   if(INTERNAL_LEARNING_ENABLED&&existing.pendingChatActions?.some(a=>a.parentId===body.requestId&&a.state==='pending')){await drainPendingChatActions(db,uid,now);return view(db,uid,await read(db,uid))}
   return view(db,uid,existing)
  }
 }
 if(request.method==='POST'&&['session-new','session-resume'].includes(body.action)){
  const role=body.institution as Institution,id=String(body.requestId??'')
  if(!INSTITUTIONS[role]||!/^[A-Za-z0-9_-]{8,100}$/.test(id))fail(400,'Выберите службу и идентификатор запроса')
  for(let retry=0;retry<3;retry++){
   const current=await read(db,uid)
   if(current.actions.some(a=>a.id===id)||await hasAcademyAction(db,uid,id))return view(db,uid,current)
   changeInstitutionSession(current,role,body.action==='session-new'?id:String(body.sessionId),now,body.action==='session-new')
   action(current,role,body.action,'executed','Разговор открыт.',now,id,false)
   try{await save(db,uid,current,now);return view(db,uid,current)}catch(e){if((e as any)?.status!==409||retry===2)throw e}
  }
 }
 if(request.method==='POST'&&body.action==='chat'&&body.sessionId){const current=await read(db,uid);if(body.sessionId!==institutionSessions(current,body.institution).current)fail(409,'Активный разговор изменился. Обновите переписку.')}
 if(request.method==='POST'&&['chat','configure'].includes(body.action)){
  const change=body.action==='configure'?readInstitutionSettings(body.settings??{enabled:body.enabled},body.scope??'current'):parseInstitutionSettings(body.text)
  if(change){
   const role=body.institution as Institution,id=String(body.requestId??'')
   if(!['staff','service','academy'].includes(role)||!/^[A-Za-z0-9_-]{8,100}$/.test(id))fail(400,'Проверьте получателя и идентификатор сообщения.')
   for(let attempt=0;attempt<4;attempt++){
    const current=await read(db,uid)
    if(current.actions.some(a=>a.id===id)||await hasAcademyAction(db,uid,id))return view(db,uid,current)
    if(body.action==='chat'){
     if(typeof body.text!=='string'||!body.text.trim()||body.text.length>4000)fail(400,'Введите сообщение')
     const quote=body.replyToId===undefined?undefined:institutionReply(await readInstitutionMessage(db,uid,current,role,body.replyToId),role)
     recordInstitutionMessage(current,role,{id:`${id}-user`,at:now,role:'user',text:body.text.trim(),...(quote?{replyTo:quote}:{})})
    }
    const description=applyInstitutionSettings(current,role,change,now),detail=body.action==='configure'?'Настройки сохранены.':description
    current.actions.push({id,at:now,institution:role,type:body.action,status:'executed',detail})
    const user=current.chats[role].find(m=>m.id===`${id}-user`)
    if(body.action==='chat')recordInstitutionMessage(current,role,{id:`${id}-response`,at:now,role:'assistant',presentation:'generated',text:detail,delivery:{kind:'direct'},...(user?{replyTo:institutionReply(user,role)}:{})})
    try{await save(db,uid,current,now)}catch(error){if((error as any)?.status===409&&attempt<3)continue;throw error}
    if(change.settings.enabled===true||change.settings.background===true||change.settings.trainingAuthority==='all')waitUntil?.(runAcademyWork(db,uid,now,{env:context.env}))
    return view(db,uid,current)
   }
  }
 }
 if(request.method==='POST'&&['player-start','player-step','player-abandon'].includes(body.action)){await migrateAcademyRules(db,uid,now);return handleAcademyPlayer(context,{read,save,base:baselines,completed:(state,season,bout,at)=>{recordTournamentCareer(state,season,bout);learnFromChampionshipBout(state,season,bout,at)}})}
 if(request.method==='GET'&&new URL(request.url).searchParams.get('battleArchive')==='1'){
  return listAcademyBattles(db,uid,Object.fromEntries(new URL(request.url).searchParams))
 }
 if(request.method==='GET'){const url=new URL(request.url),replay=url.searchParams.get('digestReplay'),ref=url.searchParams.get('visual');if(replay)return readDigestReplay(db,uid,replay);if(ref)return readAcademyVisual(db,uid,ref,Number(url.searchParams.get('offset')??0))}
 if(request.method==='POST'&&body.action==='work'){
  if(body.institution!=='academy')fail(400,'Продолжение подготовки выполняет Академия.')
  const state=await read(db,uid)
  if(!state.background||!institutionEnabled(state,'academy'))return view(db,uid,state)
  if(waitUntil){
   // Finish the read-only response before starting the bounded worker. A slow
   // simulation/archive quantum must not hold the mobile request open; its
   // existing lease and durable checkpoints also serve scheduled continuation.
   const response=await view(db,uid,state)
   waitUntil(runAcademyWork(db,uid,now,{foreground:true,tacticalOnly:!academyHasForegroundWork(state,now),env:context.env}))
   return response
  }
  await runAcademyWork(db,uid,now,{foreground:true,tacticalOnly:!academyHasForegroundWork(state,now),env:context.env})
  return view(db,uid,await read(db,uid))
 }
 if(request.method!=='GET'&&body.institution==='service'&&['review','chat'].includes(body.action)){await ingestServiceTraining(db,uid,now,body.action==='review');await syncServiceTrainingReceipts(db,uid,now);await publishServiceProgress(db,uid,now)}
 if(request.method==='GET'&&new URL(request.url).searchParams.get('inbox')==='1'){
  // Notification-only CAS: no training, simulation, or match progression on polling.
  for(let attempt=0;attempt<3;attempt++){
   const state=await read(db,uid)
   const digest=await appendReturnDigest(db,uid,state,new URL(request.url).searchParams.get('digestVisit'),now)
   if(await appendWaitingMatchNotices(db,uid,state,now)||digest){
    try{await save(db,uid,state,now,{recoverStorage:false})}catch(error){
     // Do not display or acknowledge an invitation/digest that never committed.
     // Existing messages and badges remain readable while space is recovered by
     // an explicit write or the bounded worker, not by repeated inbox polling.
     if(isAcademyStorageCapacityError(error))return institutionInbox(db,uid,await read(db,uid),new URL(request.url))
     if((error as any)?.status===409&&attempt<2)continue;throw error
    }
   }
   return institutionInbox(db,uid,state,new URL(request.url))
  }
  return fail(409,'Академия обновилась. Повторите загрузку.')
 }
 if(request.method!=='GET')await migrateAcademyRules(db,uid,now)
 const state=request.method==='GET'&&new URL(request.url).searchParams.get('observe')==='1'?await read(db,uid):await reconcileInterruptedChats(db,uid,now,request.method==='GET')
 if(request.method==='GET'){const url=new URL(request.url),kind=url.searchParams.get('history');if(url.searchParams.has('message')){const role=url.searchParams.get('institution') as Institution;if(!['staff','service','academy'].includes(role))fail(400,'Выберите переписку');const original=await readInstitutionMessage(db,uid,state,role,url.searchParams.get('message'));return (await presentInstitutionMessages(db,uid,state,role,[original]))[0]};if(kind){const page=await readAcademyHistory(db,uid,{kind,before:url.searchParams.get('before')??undefined,limit:Number(url.searchParams.get('limit')??30)});if(['staff','service','academy'].includes(kind)){const messages=await presentInstitutionMessages(db,uid,state,kind as Institution,page.entries.map((entry:any)=>entry.payload));const visible=new Set(visibleInstitutionMessages(state,kind as Institution,page.entries.map((entry:any)=>entry.payload)).map(m=>m.id));page.entries=page.entries.map((entry:any,index:number)=>({...entry,payload:messages[index]})).filter((entry:any)=>visible.has(entry.id))}return page};if(url.searchParams.get('observe')!=='1')waitUntil?.(runAcademyWork(db,uid,now,{env:context.env}));return view(db,uid,state)}
 const institution=body.institution as Institution,type=String(body.action??'review'),requestId=String(body.requestId??'')
 if(!INSTITUTIONS[institution])fail(400,'Выберите институцию')
 if(!/^[A-Za-z0-9_-]{8,100}$/.test(requestId))fail(400,'Нужен идентификатор действия')
 if(state.actions.some(a=>a.id===requestId)||await hasAcademyAction(db,uid,requestId)){if((state.pendingChatActions??[]).some(p=>p.parentId===requestId&&p.state==='pending')){await drainPendingChatActions(db,uid,now);return view(db,uid,await read(db,uid))};return view(db,uid,state)}
 if(!INSTITUTIONS[institution].allowed.includes(type)){action(state,institution,type,'rejected','У этой институции нет полномочия на выбранное действие.',now,requestId,true,true);await save(db,uid,state,now);return view(db,uid,state)}
 let replyTo:import('../src/game/academy/domain').InstitutionReply|undefined
 if(type==='chat'&&body.replyToId!==undefined){
  const original=await readInstitutionMessage(db,uid,state,institution,body.replyToId)
  replyTo=institutionReply((await presentInstitutionMessages(db,uid,state,institution,[original]))[0],institution)
  if(body.reportId===undefined&&replyTo.reportId&&replyTo.reportSource){body.reportId=replyTo.reportId;body.reportSource=replyTo.reportSource}
 }
 const archiveReader=type==='chat'&&(institution==='academy'||body.reportId)?academyArchiveReader(db,context.env,uid,state):undefined
 if(body.archiveBattle&&(!archiveReader||institution!=='academy'))fail(400,'Архив Академии доступен в разговоре с её руководителем.')
 const archiveBattle=body.archiveBattle??(body.reportId?{id:body.reportId,source:body.reportSource}:replyTo?.archiveBattle)
 const archiveContext=archiveReader?await conversationArchive(db,uid,state,archiveReader,String(body.text??''),archiveBattle?validateAcademyBattle(archiveBattle):undefined,replyTo):undefined
 const selectedArchive=archiveContext&&'ref' in archiveContext?archiveContext.ref:undefined
 if(selectedArchive&&body.reportId&&(selectedArchive.id!==body.reportId||selectedArchive.source!==body.reportSource))fail(400,'Выбраны разные материалы боя.')
 if(body.reportId!==undefined&&(!validReportId(body.reportId)||!['reports','enemy-reports'].includes(body.reportSource)))fail(400,'Выберите отчёт для разбора.')
 if(typeof body.text==='string'&&body.text.trim()){
  message(state,institution,body.text.trim().slice(0,4000),now,'user',`${requestId}-user`)
  if(body.reportId)Object.assign(state.chats[institution].at(-1)!,{reportId:body.reportId,reportSource:body.reportSource})
  if(selectedArchive)state.chats[institution].at(-1)!.archiveBattle=selectedArchive
  if(replyTo)state.chats[institution].at(-1)!.replyTo=replyTo
 }
 const commander=validCommander(body.commander)?body.commander:state.selected,difficulty=ACADEMY_DIFFICULTY
 let detail=''
 const programIntent=INTERNAL_LEARNING_ENABLED&&['chat','program'].includes(type)?parseInstitutionProgram(body.text,institution,commander):undefined
 if(programIntent){
  const program=registerInstitutionProgram(state,{id:requestId,institution,text:body.text,intent:programIntent,at:now})
  const notice=institutionProgramMessage(state,program,now,true);if(notice)appendInstitutionMessage(state,institution,notice)
  state.actions.push({id:requestId,at:now,institution,type:'program',status:'pending',detail:'Поручение сохранено. Академия распределяет индивидуальные задания.'})
  // First CAS makes fan-out durable even if dispatch or the HTTP response dies.
  await save(db,uid,state,now);await prepareAcademyAssignments(db,uid,now,false)
  waitUntil?.(runAcademyWork(db,uid,now,{env:context.env}));return view(db,uid,await read(db,uid))
 }
 if(type==='program')fail(400,'Укажите адресатов и конкретную задачу программы подготовки.')
 const clarification=INTERNAL_LEARNING_ENABLED&&type==='chat'?institutionProgramClarification(body.text):undefined
 if(clarification){action(state,institution,type,'rejected',clarification,now,requestId,true,true);await save(db,uid,state,now);return view(db,uid,state)}
 if(type==='chat'){
  if(typeof body.text!=='string'||!body.text.trim()||body.text.length>4000)fail(400,'Введите сообщение')
  state.actions.push({id:requestId,at:now,institution,type:'chat',status:'pending',detail:'Ответ по материалам институции ещё не получен.'});await save(db,uid,state,now)
  try{
   // Explicitly addressed battlefield instructions bypass model/budget queues.
   // A selected UI default is not permission to command that unrelated officer.
   const radioReplies:any[]=[];
   for(const faction of ['friendly','enemy'] as const){
    const names=COMMANDERS.filter(c=>c.id.startsWith(faction+':')).map(c=>c.name),live=await readCommanderBattles(db,uid,faction,null,names,now);
    const orders=directBattleOrders(body.text,live);
    if(!orders.length)continue;
    const receipt=await deliverBattleOrders({db,uid,live,orders,text:body.text,requestId,now,env:context.env});
    if(receipt?.accepted?.length)radioReplies.push(...receipt.replies);
   }
   if(radioReplies.length){
    for(let retry=0;retry<3;retry++){
     const current=await read(db,uid),entry=current.actions.find(a=>a.id===requestId);
     const text='Передал указание в текущий бой: '+radioReplies.map(r=>r.officer).join(', ')+'. Оно сохранено для ближайшего решения комбата. Выполнение будет видно по новым приказам и движению подразделений.';
     if(entry){entry.status='executed';entry.detail=text}
     recordInstitutionMessage(current,institution,{id:`${requestId}-response`,at:now,role:'assistant',presentation:'generated',text,delivery:{kind:'direct'}});
     try{await save(db,uid,current,now)}catch(error){if((error as any)?.status===409&&retry<2)continue;throw error}
     waitUntil?.(wakeBattleRadio(db,uid,context.env));return view(db,uid,current);
    }
   }
   // The tactical editor is a specialized conversation. Normal replies,
   // attached reports, configuration and group drills keep the common contract.
   const tacticalChat=!LESSONS_ENABLED&&['academy','staff'].includes(institution)&&!replyTo&&!body.reportId&&!archiveContext
    &&/(?:тактик|схем|досье|условн.{0,12}ветв|план.{0,20}бо)/iu.test(body.text)
   if(tacticalChat){
    const targets=institutionMessageTargets(body.text)
    if(targets.ambiguous){
     const current=await read(db,uid),entry=current.actions.find(a=>a.id===requestId),text='Для изменения тактической схемы назови одного комбата. Для общей отработки укажи конкретный навык и адресатов: всех 18, своих, соперников или имена. Выбранному по умолчанию командиру схема не назначена.'
     if(entry?.status==='pending'){entry.status='rejected';entry.detail=text;const user=current.chats[institution].find(m=>m.id===`${requestId}-user`);recordInstitutionMessage(current,institution,{id:`${requestId}-response`,at:now,role:'assistant',presentation:'generated',text,delivery:{kind:'direct'},...(user?{replyTo:institutionReply(user,institution)}:{})});await save(db,uid,current,now)}
     return view(db,uid,current)
    }
    const tacticalCommander=targets.commanders[0]??commander,session=institutionSessions(state,institution).current
    const canCommit=async()=>{const current=await read(db,uid);return current.actions.find(a=>a.id===requestId)?.status==='pending'&&institutionSessions(current,institution).current===session}
    const dossier=await handleTactics({...context,body:{...body,commander:tacticalCommander,mode:institution==='staff'?'brigade':'battalion'},canCommit})
    if(dossier.canceled)return view(db,uid,await read(db,uid))
    const answer=dossier.history.find((item:any)=>item.id===requestId+':answer')
    if(!answer)fail(503,'Ответ по тактической схеме не сохранён. Повторите запрос.')
    for(let attempt=0;attempt<3;attempt++){
     const current=await read(db,uid),entry=current.actions.find(a=>a.id===requestId)
     if(!entry||entry.status!=='pending'||institutionSessions(current,institution).current!==session)return view(db,uid,current)
     entry.status='executed';entry.detail=answer.text
     const user=current.chats[institution].find(m=>m.id===`${requestId}-user`)
     recordInstitutionMessage(current,institution,{id:`${requestId}-response`,at:Math.max(now,Date.now()),role:'assistant',text:answer.text,delivery:{kind:'direct'},...(user?{replyTo:institutionReply(user,institution)}:{})})
     current.modelCalls++
     try{await save(db,uid,current,Date.now());return view(db,uid,current)}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
    }
   }
   const reports=body.reportId!==undefined||institution==='staff'?await institutionReports(db,uid,{reportId:body.reportId,reportSource:body.reportSource}):[]
   const attached=reports[0] as any,attachedMode=body.reportSource==='enemy-reports'||attached?.battleMode!=='brigade'&&attached?.count===1?'battalion':'brigade'
   const cases=institution==='service'?((await db.prepare(`SELECT payload FROM service_investigations WHERE uid=?${replyTo?.card?.caseId?' AND id=?':body.reportId?' AND battle_id=? AND mode=?':''} ORDER BY updated_at DESC LIMIT 6`).bind(uid,...(replyTo?.card?.caseId?[replyTo.card.caseId]:body.reportId?[body.reportId,attachedMode]:[])).all()).results??[]).map((r:any)=>JSON.parse(r.payload)):[]
   const history=await presentInstitutionMessages(db,uid,state,institution,visibleInstitutionMessages(state,institution,currentInstitutionMessages(state,institution)).filter(m=>m.id!==`${requestId}-user`).slice(-200))
   const reportLabels=await Promise.all(reports.map(async(report:any)=>({id:report.id,...await readInstitutionBattle(db,uid,report.id,body.reportId===report.id?body.reportSource:undefined)})))
   const dialogueBase=await baselines(db,uid),dialogueState=withCurrentBaselines(state,dialogueBase.values,dialogueBase.locked,dialogueBase.tacticalPlans)
   const lessonContext=state.lessons.filter(l=>state.commanders[commander].received.includes(l.id)).slice(-10),quotedLesson=state.lessons.find(l=>l.id===replyTo?.card?.lessonId)
   if(quotedLesson&&!lessonContext.some(l=>l.id===quotedLesson.id))lessonContext.unshift(quotedLesson)
   const response=await institutionalDialogue({archiveInspect:archiveReader?.inspect,archiveSelection:archiveContext,env:{...context.env,DB:db},uid,institution,text:body.text,history,replyTo,context:{lessonsIsolated:!INTERNAL_LEARNING_ENABLED,curriculum:(INTERNAL_LEARNING_ENABLED?CURRICULUM:[]).map(s=>({id:s.id,...lessonContract(s.id,state.lessonEditions?.[s.id])})),playerAttempts:LESSONS_ENABLED?state.playerGames?.filter(g=>g.mode==='lesson').slice(-6).map(g=>({kind:g.kind,opponent:g.opponentLabel,status:g.status,at:g.at,result:g.result?{title:g.result.title,reason:g.result.reason,checks:g.result.checks,facts:g.result.metric?.task?.skill?.facts}:null})):[],preferences:institutionPreferences(dialogueState,institution),institutionState:academyInstitutionState(dialogueState,now),programs:(dialogueState.programs??[]).slice(-8).map(p=>programSummary(dialogueState,p)),recommendation:academyOpponentRecommendation(dialogueState),commanderCareer:commanderCareer(dialogueState,commander),selectedCommander:commander,difficulty,commanders:COMMANDERS,profile:dialogueState.commanders[commander],lessons:INTERNAL_LEARNING_ENABLED?lessonContext:[],reports,reportLabels,cases,attachedReportId:body.reportId??null,completedActions:state.actions.filter(a=>a.institution===institution&&a.status==='executed').slice(-8)},now,fetcher:context.fetcher})
   if(!INTERNAL_LEARNING_ENABLED&&response.proposedAction&&['propose','train','assign','refer','benchmark','edit_lesson','rollback','program'].includes(response.proposedAction.type)){response.proposedAction=null;response.text+='\nПрежние уроки и учебные задания исключены из этой версии; новое задание обучения не создано.'}
   let updated=await read(db,uid)
   for(let attempt=0;attempt<3;attempt++){
    updated=await read(db,uid);const entry=updated.actions.find(a=>a.id===requestId)
    if(!entry||entry.status!=='pending')return view(db,uid,updated)
    const settings=response.proposedAction?.type==='configure'?readInstitutionSettings(response.proposedAction.settings,response.proposedAction.scope):undefined
    const edited=response.proposedAction?.type==='edit_lesson'
    const responseText=edited?editLesson(updated,response.proposedAction.kind,response.proposedAction.lessonEdit,now):settings?applyInstitutionSettings(updated,institution,settings,now):response.text
    entry.status=response.proposedAction&&!settings&&!edited?'pending':'executed';entry.detail=responseText;entry.ai={model:response.ai?.model,estimatedUsd:response.ai?.estimatedUsd,inputTokens:response.ai?.inputTokens,outputTokens:response.ai?.outputTokens}
    if(response.proposedAction&&!settings&&!edited){
     const proposal=response.proposedAction
     if(!INSTITUTIONS[institution].allowed.includes(proposal.type)||proposal.type==='chat')fail(400,'Предложение вне полномочий институции')
     const id=`${requestId.slice(0,93)}-action`
     updated.pendingChatActions??=[]
     if(!updated.pendingChatActions.some(p=>p.id===id))updated.pendingChatActions.push({id,parentId:requestId,institution,at:now,state:'pending',action:proposal.type,commander:proposal.commander??commander,kind:proposal.kind,lessonId:proposal.lessonId,...(body.reportId?{reportId:body.reportId,reportSource:body.reportSource}:{}),...(['propose','assign','program'].includes(proposal.type)?{text:body.text}:{})})
    }
    message(updated,institution,responseText,Math.max(now,Date.now()),'assistant',`${requestId}-response`,true,!!(edited||settings));updated.chats[institution].at(-1)!.replyTo=institutionReply({id:`${requestId}-user`,at:now,role:'user',text:body.text,...(body.reportId?{reportId:body.reportId,reportSource:body.reportSource}:{})},institution);if(selectedArchive)Object.assign(updated.chats[institution].at(-1)!,{archiveBattle:selectedArchive,...(response.archiveNext?{archiveNext:response.archiveNext}:{})})
    updated.modelCalls+=response.ai?.calls??1
    try{await save(db,uid,updated,Date.now());break}catch(error){if((error as any)?.status!==409||attempt===2)throw error}
   }
   if(INTERNAL_LEARNING_ENABLED&&response.proposedAction){await drainPendingChatActions(db,uid,Date.now());return view(db,uid,await read(db,uid))}
   return view(db,uid,updated)
  }catch(error){const updated=await read(db,uid),entry=updated.actions.find(a=>a.id===requestId);if(entry?.status==='pending'&&!updated.pendingChatActions?.some(p=>p.parentId===requestId&&p.state==='pending')){entry.status='rejected';entry.detail=(error as Error).message;await save(db,uid,updated,Date.now())}throw error}
 }
 if(type==='select'){state.selected=commander;detail=`${commanderName(commander)} выбран для следующего учебного боя. В бой попадёт назначенная ему редакция тактики.`}
 if(type==='edit_lesson'){if(institution!=='academy')fail(403,'Уроки редактирует Академия');detail=editLesson(state,body.kind,body.lessonEdit,now)}
 if(type==='assign'){
  const kind=body.kind as LessonKind;if(!ALL_LESSON_KINDS.includes(kind))fail(400,'Выберите отрабатываемый навык')
  const {lesson,job}=assignTraining(state,{id:`assignment:${requestId}`,kind,summary:String(body.text||'Персональное задание игрока.').slice(0,500),source:{type:'chat',id:requestId,commander},evidenceIds:[],at:now},institution,difficulty,now)
  detail=assignmentReceipt(lesson,job)
  appendInstitutionMessage(state,institution,{id:`assignment-receipt:${requestId}`,at:now,role:'assistant',presentation:'generated',presentationOriginals:[lesson.summary],delivery:{kind:'direct'},text:detail,card:{title:`${institution==='service'?'Условия передачи Академии':'Задание'}: ${commanderName(commander)}`,action:'academy',actionLabel:'Открыть задание и прогресс',section:'learning',commander,difficulty,lessonId:lesson.id}})
  if(institution!=='academy')appendInstitutionMessage(state,'academy',academyHandoffMessage(lesson,job,now,`academy-handoff:${requestId}`))
 }
 if(type==='benchmark'){state.benchmarks??=[];if(!state.benchmarks.some(j=>j.commander===commander&&j.difficulty===difficulty&&['queued','running'].includes(j.status)))state.benchmarks.push(createBenchmark(requestId,commander,difficulty));detail=`Для ${commanderName(commander)} поставлена серия из 100 разных контрольных сценариев на максимальной сложности. Прогресс сохраняется после каждой малой партии.`}
 if(type==='tournament'){
  state.tournaments??=[]
  if(!state.tournaments.some(j=>j.suiteVersion>=3&&['queued','running'].includes(j.status))){
   for(const old of state.tournaments)if(old.suiteVersion===2&&['queued','running'].includes(old.status)){old.status='failed';old.error='Серия остановлена при запуске общего личного чемпионата. Сыгранные матчи сохранены.';state.evaluationLeaseUntil=0;delete state.evaluationLeaseToken}
   const run=createTournament(difficulty,now>>>0,4);run.id=requestId;run.startedAt=now;run.nextMatchAt=now;state.tournaments.push(run)
  }
  detail='Личный чемпионат на максимальной сложности. 20 участников: вы, 18 ИИ-комбатов и ИИ-комбриг. Каждый с каждым один на один, два матча со сменой сторон. 380 матчей, 38 на участника. Перед вашим матчем чемпионат ждёт; закрытие игры сохраняет его для продолжения. Новые матчи начинаются не чаще одного раза в час; текущий бой продолжается до штатного завершения, а матч игрока ждёт его участия. После каждого матча сохраняются результат и личный рейтинг; по полным отчётам и повторам готовятся опытные редакции тактик.'
 }
 if(type==='background'){state.background=body.enabled===true;detail=state.background?'Включены ограниченные проверки после новых боёв: уроки и контрольные серии используют отдельный дневной запас проверок, чемпионат запускается ежечасно, без автоматических вызовов моделей. Очередь сохраняется; прерванная работа возобновляется при следующем обращении к игре.':'Автоматическое добавление проверок выключено. Уже запущенный ограниченный цикл завершится.'}
 if(!LESSONS_ENABLED&&type==='background')detail=state.background?'Внутреннее обучение и чемпионат включены. Тактические разборы учитывают отдельные настройки Академии и Генштаба.':'Внутреннее обучение и чемпионат приостановлены. Пауза разборов задаётся отдельно для каждой службы.'
 if(type==='rollback'){const versions=state.commanders[commander].versions[difficulty];const active=activeBehavior(versions);if(active){active.revokedAt=now;detail=`${commanderName(commander)}: восстановлена предыдущая проверенная версия для сложности ${difficulty}.`}else detail='Подтверждённых изменений для отката пока нет.'}
 if(type==='propose'){
  const kind=body.kind as LessonKind;if(!ALL_LESSON_KINDS.includes(kind))fail(400,'Выберите проверяемый навык')
  const {lesson,job}=assignTraining(state,{id:`chat:${requestId}`,kind,summary:String(body.text||'Контрольная учебная задача').slice(0,500),source:{type:body.text?'chat':'exercise',id:requestId,commander},evidenceIds:[],at:now},institution,difficulty,now);if(job)job.requestedByPlayer=true;detail=assignmentReceipt(lesson,job)
 }
 if(type==='train'){
  const lesson=state.lessons.find(l=>l.id===body.lessonId&&state.commanders[commander].received.includes(l.id));if(!lesson)fail(400,'У этого командира нет выбранного материала')
  queue(state,commander,difficulty,lesson.id,now).requestedByPlayer=true;detail=`Академия поставила проверку урока на максимальной сложности в очередь для ${commanderName(commander)}. Принятие зависит от результата его испытаний.`
 }
 if(type==='refer'){
  const selectedLesson=state.lessons.find(l=>l.id===body.lessonId),referred:string[]=[]
  if(selectedLesson){
   if(!state.commanders[commander].received.includes(selectedLesson.id))state.commanders[commander].received.push(selectedLesson.id)
   queue(state,commander,difficulty,selectedLesson.id,now).requestedByPlayer=true;referred.push(selectedLesson.id)
  }else if(body.reportId){
   const reports=await institutionReports(db,uid,{reportId:body.reportId,reportSource:body.reportSource}),report=reports[0] as any
   const mode=body.reportSource==='enemy-reports'||report.battleMode!=='brigade'&&report.count===1?'battalion':'brigade'
   const row=await db.prepare('SELECT payload FROM commander_experience WHERE uid=? AND id=? AND mode=?').bind(uid,body.reportId,mode).first()
   const episode=row?JSON.parse(row.payload):null
   for(const person of COMMANDERS){
    const observed=episode?.sides?.[person.faction]?.[String(person.officer)]
    if(!observed?.known)continue
    const kind=(['rear','flank','concentration','recon'] as const).find(k=>observed.pressure?.[k]>0)
    if(!kind)continue
    const id=`battle:${mode}:${body.reportId}:${person.id}:${kind}`
    const assignment=assignTraining(state,{id,kind,summary:`По наблюдениям выбранного боя назначена отработка: ${lessonName(kind)}. Причинный вывод проверяется отдельно.`,source:{type:'battle',mode,id:body.reportId,commander:person.id},evidenceIds:observed.causes?.flatMap((h:any)=>h.evidenceIds??[]).slice(0,20)??[],at:now},institution,difficulties.includes(episode.difficulty)?episode.difficulty:difficulty,now)
    if(assignment.job)assignment.job.requestedByPlayer=true
    referred.push(assignment.lesson.id)
   }
   if(!referred.length){detail='Отчёт прочитан, но в сохранённых наблюдениях нет привязанного к конкретному комбату проверяемого учебного эпизода. Причину нельзя назначить по одному исходу боя.';action(state,institution,type,'rejected',detail,now,requestId,true,true);await save(db,uid,state,now);return view(db,uid,state)}
  }else fail(400,'Выберите учебный материал или прикрепите сохранённый бой')
  detail=referred.map(id=>{const lesson=state.lessons.find(l=>l.id===id)!;return assignmentReceipt(lesson,state.jobs.find(j=>j.lessonId===id&&['pending','running'].includes(j.state)))}).join('\n\n')
  message(state,'academy',detail,now)
 }
 if(type==='review'){
  if(body.text&&!/(последн|обзор|статус|состояни|проверк|отч[её]т|разбор|урок|прогресс|истори|покажи|материал)/iu.test(body.text)){
   action(state,institution,type,'rejected','Кнопка обзора показывает только сохранённые материалы, состояние проверок или прогресс выбранного командира. Для свободного вопроса нажмите «Отправить»; для учебной гипотезы выберите навык и «Проверить совет».',now,requestId,true,true);await save(db,uid,state,now);return view(db,uid,state)
  }
  if(institution==='service'){
   const rows=(await db.prepare('SELECT payload FROM service_investigations WHERE uid=? ORDER BY updated_at DESC LIMIT 5').bind(uid).all()).results??[]
   detail=rows.length?(await Promise.all(rows.map(async(r:any)=>{const c=JSON.parse(r.payload),battle=await readInstitutionBattle(db,uid,c.battleId,c.mode==='brigade'?'reports':'enemy-reports');return `${battle?.title??'Завершённый бой'}${battle?.finishedAt?' · '+new Date(battle.finishedAt).toLocaleString('ru-RU',{timeZone:'Europe/Kyiv'}):''}: ${serviceCaseMessage(c,now).text}`}))).join('\n\n'):'В реестре нет проверок. Поражения проверяются автоматически; само поражение не доказывает вину. Полные дела — в личном деле.'
  }else if(institution==='staff'){
   const rows=await institutionReports(db,uid,{reportId:body.reportId,reportSource:body.reportSource})
   detail=rows.length?(await Promise.all(rows.map(async(p:any)=>{const label=await readInstitutionBattle(db,uid,p.id,body.reportId===p.id?body.reportSource:undefined);return `${label?.title??'Завершённый бой'}${label?.finishedAt?' · '+new Date(label.finishedAt).toLocaleString('ru-RU',{timeZone:'Europe/Kyiv'}):''}. ${typeof p.conclusion==='string'?p.conclusion:p.tactical?.investigation?.conclusion?.summary??'Выберите решающий эпизод в отчёте, чтобы сопоставить приказ, действие и последствия.'}`}))).join('\n'):'Завершённых боёв с доступными материалами пока нет. Прикрепите сохранённый бой кнопкой «Отчёты».'
  }else if(!LESSONS_ENABLED){const dossier=await handleTactics({...context,body:{commander,mode:'battalion'},request:new Request('https://internal/tactics')});detail=`Тактическое бюро: у ${commanderName(commander)} ${dossier.plans.length} планов по картам. Последняя редакция ${Math.max(...dossier.plans.map((p:any)=>p.version))}. Разборов в очереди: ${dossier.pending.length}. Приказы, карты и обсуждения доступны в досье. Учебные испытания работают внутри системы; принимаются только проверенные улучшения.`
  }else{const reviewBase=await baselines(db,uid),projected=withCurrentBaselines(state,reviewBase.values,reviewBase.locked,reviewBase.tacticalPlans),progress=academyInstitutionState(projected,now),season=progress.tournament,p=projected.commanders[commander],v=currentBehavior(p.versions[difficulty]);detail=`Я отвечаю за чемпионат и подготовку 18 комбатов. ${season?`${season.label}: ${season.completed} / ${season.total} матчей.${season.next?` Следующая пара: ${commanderName(season.next.blue)} — ${commanderName(season.next.red)}.`:''}`:'Чемпионат ещё не запущен.'} В учебной очереди ${progress.training.pending}, выполняется ${progress.training.running}.\n`+`${commanderName(commander)}: ${v?`версия поведения ${v.version}, ${v.lessonIds.length} принятых уроков`:'подтверждённых изменений ещё нет'}. Кандидатов: ${p.received.length}; отклонений: ${p.rejected.length}. Всего выполнено ${state.simulations} симуляций. Рост общего уровня не выводится из числа запусков.`}
 }
 action(state,institution,type,'executed',detail,now,requestId,type!=='assign',true);await save(db,uid,state,now)
 if(['assign','propose','train','refer','benchmark','tournament'].includes(type)||type==='background'&&state.background||type==='configure'&&body.enabled)waitUntil?.(runAcademyWork(db,uid,now,{env:context.env}))
 return view(db,uid,state)
}

/** A radio instruction wakes the same match executor; no synthetic result or budget increase. */
export async function wakeBattleRadio(db:Db,uid:string,env?:any):Promise<void>{
 const now=Date.now(),token=await claimAcademyWork(db,uid,now)
 if(!token)return
 let slot:{enabled:boolean;token:string|null;limit:number}|undefined
 try{
  slot=await claimBackgroundWork(db,uid,now,env)
  if(slot.enabled&&!slot.token)return
  await migrateAcademyRules(db,uid,now);await runAcademyEvaluation(db,uid,now,1500,'tournament')
 }finally{try{await releaseBackgroundWork(db,uid,slot?.token)}finally{await releaseAcademyWork(db,uid,token)}}
}

export async function syncTacticalChampionships(db:Db,uid:string){
 const state=await read(db,uid)
 await db.prepare('CREATE TABLE IF NOT EXISTS tactical_championship_archives(uid TEXT NOT NULL,id TEXT NOT NULL,PRIMARY KEY(uid,id))').run()
 const archived=(await db.prepare("SELECT h.id,h.payload FROM academy_history h LEFT JOIN tactical_championship_archives t ON t.uid=h.uid AND t.id=h.id WHERE h.uid=? AND h.kind='job' AND h.id LIKE 'tournaments:%' AND t.id IS NULL ORDER BY h.archived_at ASC LIMIT 2").bind(uid).all()).results??[]
 await tacticalTables(db)
 // Only enqueue previously undiscovered bouts. Reissuing a D1 batch for
 // each of hundreds of old results could consume the whole maintenance call.
 let remaining=8
 const seasons=[...(state.tournaments??[]).map(season=>({season,archiveId:null as string|null})),...archived.map((r:any)=>({season:JSON.parse(r.payload),archiveId:r.id as string}))]
 for(const {season,archiveId} of seasons){
  const bouts=(season.results??[]).filter((b:TournamentBout)=>b.endReason)
  const matchId=(b:TournamentBout)=>season.id+':'+b.fixture.index
  const known=await db.prepare('SELECT id FROM tactical_reviews WHERE uid=? AND id IN (SELECT value FROM json_each(?))').bind(uid,JSON.stringify(bouts.map(matchId))).all()
  const recorded=new Set((known.results??[]).map((r:any)=>r.id))
  const missing=bouts.filter((b:TournamentBout)=>!recorded.has(matchId(b)))
  let page=missing.slice(0,remaining)
  if(archiveId&&page.some((b:TournamentBout)=>b.evidenceRef)){
   const hydrated=await hydrateTournamentEvidence(db,uid,{tournaments:[{...season,results:page}]})
   page=hydrated.tournaments![0].results
  }
  for(const bout of page){
   const {visual,tacticalExecution,...report}=bout
   await enqueueTacticalReview(db,uid,matchId(bout),'battalion',{title:'Чемпионат · матч '+(bout.fixture.index+1),seasonId:season.id,index:bout.fixture.index,finishedAt:bout.completedAt,mapId:bout.fixture.mapId,visual,traces:tacticalExecution,source:'championship',result:report})
  }
  remaining-=page.length
  if(archiveId&&page.length===missing.length)await db.prepare('INSERT OR IGNORE INTO tactical_championship_archives(uid,id) VALUES(?,?)').bind(uid,archiveId).run()
  if(!remaining)break
 }
}

export {handleTactics} from './tactics'

// The emitted advisor routes reuse the same owner-scoped replay reader.
export {academyArchiveReader}
