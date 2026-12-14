import {INTERNAL_LEARNING_ENABLED,tacticTuning,learnedTacticalPlan,type TacticalPlan} from '../tactics/domain'
import {tacticalContentHash} from '../tactics/fingerprint'
import type {AcademyVisualTrace} from './visual-trace'
import presets from '../../core/enemy-presets.json'
import type { EnemyProfile, EnemyNumericField, EnemyTuning } from '../../core/enemy-ai'
import type { TrainingDifficulty } from '../../core/training'
import { RULES_REVISION } from '../../core/types'
import type {AcademyBenchmark,AcademyTournament} from './benchmarks'
import type {VerificationCheckpoint} from './training'
import type {InstitutionProgram} from './programs'
import type {CommanderCareerEvent,PlayerTrainingEvidence,CommanderCareerTotals} from './career'

export const ACADEMY_RULES = `rules:${RULES_REVISION}:terrain:2:logistics:1:artillery:1:academy:12:policy:12`
/** Academy training and ratings are kept separately per rule mode (ТЗ 14.12.2026,
 * раздел 1). Classic keeps the existing key, so stored ratings stay classic. */
export const academyRatingRules = (fieldRules?: import('../../core/types').FieldRulesChoice, rulesVersion: string = ACADEMY_RULES): string =>
  !fieldRules || fieldRules === 'classic' ? rulesVersion : `${rulesVersion}:field:${fieldRules}`
export const ACADEMY_DIFFICULTY = 'exam' as const
export const ACADEMY_TRAINING_DIFFICULTY = ACADEMY_DIFFICULTY
export type CommanderId = `friendly:${number}` | `enemy:${number}`
/** The only active institution: the Head of the Academy. */
export type Institution = 'academy'
/** Retired General Staff and Military Police. Their saved conversations,
 * actions and assignments remain readable; nothing new is written for them. */
export type LegacyInstitution = 'staff' | 'service'
export type StoredInstitution = Institution | LegacyInstitution
export const LEGACY_INSTITUTIONS:readonly LegacyInstitution[] = ['staff','service']
export const LEGACY_INSTITUTION_NAMES:Record<LegacyInstitution,string> = {staff:'Начальник Генштаба',service:'Руководитель ВСП'}
export const isLegacyInstitution = (value:unknown):value is LegacyInstitution => value==='staff'||value==='service'
export const isInstitution = (value:unknown):value is Institution => value==='academy'
export const isStoredInstitution = (value:unknown):value is StoredInstitution => isInstitution(value)||isLegacyInstitution(value)
export type LessonKind = import('./curriculum').LegacyLessonKind | import('./curriculum').CurriculumSkillId
export const FRIENDLY_NAMES = ['Верес','Сокол','Лис','Буря','Кедр','Орион','Гранит','Вектор','Север']
export const COMMANDERS = (['friendly','enemy'] as const).flatMap(faction => Array.from({length:9},(_,officer)=>({id:`${faction}:${officer}` as CommanderId,faction,officer,name:(faction==='friendly'?FRIENDLY_NAMES:presets.officers)[officer]})))
export const validCommander = (id: unknown): id is CommanderId => typeof id === 'string' && /^(friendly|enemy):[0-8]$/.test(id)
export const commanderName = (id: unknown) => id==='player'?'Вы':id==='brigadier-ai'?'Маршал':COMMANDERS.find(p=>p.id===id)?.name ?? 'Учебный соперник'
export interface TrialTaskEvidence { mapId?:string; metricVersion?:4|5;pendingShells?:number;resolvedShells?:number; policyFingerprint?:string; skill?:{checks?:Array<{label:string;met:boolean}>;score:number;opportunity:boolean;fulfilled:boolean;facts:Record<string,number>}; kind:LessonKind;mode:'battalion'|'brigade';objective:string;seconds:number;gunMoves:number;successfulEvasions:number;incomingShells:number;breachSeconds:number;enemyLosses:number;forwardTroops:number;observedCells:number;survivalFraction?:number }
export interface TrialMetric { visual?:AcademyVisualTrace; /** Full-battle artillery measurement; absent for old or partially tracked battles. */ artilleryCasualties?:number; score:number; losses:number; gunHp:number; actions:number; errors:number; won:number; defeats:number;gunLost:number;scenarios:number;victorySeconds?:number;task?:TrialTaskEvidence }
/** Saved, machine-readable reasons. These explain the existing gate; they do not
 * replace its paired evidence or claim that an unfinished control has failed. */
export interface VerificationCheck {code:string;scope:string;passed:boolean;actual:number;required:number;comparison:'gte'|'lte'|'eq';before?:number}
export interface Verification { defenseRules?:0|1|2; baselineFinding?:'already_satisfied'; checks?:VerificationCheck[];scope?:'skill_diagnostic'|'complete_policy'; alreadyCompetent?:boolean; regression?:Partial<Record<LessonKind,{pairs:number;before:TrialMetric;after:TrialMetric;safe:boolean}>>;fullBattles?:{evidence?:Array<{seed:number;mapId:string;side:'blue'|'red';before:{winner:'blue'|'red'|'draw';endReason:string;seconds:number};after:{winner:'blue'|'red'|'draw';endReason:string;seconds:number}}>;pairs:number;before:TrialMetric;after:TrialMetric;safe:boolean;comparableVictoryTime:{pairs:number;before:number;after:number}};criterion?:string; comparableVictoryTime?:{pairs:number;before:number;after:number}; rulesVersion:string; suiteVersion:1|2|3|4|5; /** Suite 5: admission decision (ladder Elo) and its explanation (score delta). */ elo?:{before:number;after:number;gain:number;pairs:number;ladder:{rulesVersion:string;calibrated:boolean;frozenAt:number};meanSeconds:{before:number;after:number};timeouts:{before:number;after:number};degeneration:boolean}; scoreDelta?:number; opponents?:Partial<Record<'control'|'archive'|'roster',number>>;metricVersion?:2|3|4|5;target?:{kind:LessonKind;label:string;unit:string};modes?:Partial<Record<'battalion'|'brigade',{pairs:number;before:TrialMetric;after:TrialMetric;improvement:number;safe:boolean}>>;comparableLosses?:{training:{pairs:number;before:number;after:number};holdout:{pairs:number;before:number;after:number}}; pairs:number; training: {before:TrialMetric;after:TrialMetric}; holdout:{before:TrialMetric;after:TrialMetric}; improvement:number; accepted:boolean; reason:string; durationMs:number; seeds:number[] }
export interface BehaviorVersion { /** Closed holdout result; history only, never a search input. */ holdoutTest?:import('./holdout').HoldoutTest; /** Set when rules changed; the version stays readable. */ supersededBy?:string; sourceJobId?:string;candidateFingerprint?:string; tacticalFingerprint?:string;applicable?:boolean;revokedAt?:number; version:number; lessonIds:string[]; rulesVersion:string; baseline:string; patch:Partial<EnemyTuning>; verification:Verification; at:number }
export interface AcademyCommander { /** Opponent archive (≤8): current, starting and evenly spaced versions. */ archive?:import('./opponent-pool').ArchivedPolicy[]; id:CommanderId; versions:Partial<Record<TrainingDifficulty,BehaviorVersion[]>>; received:string[]; rejected:Array<{lessonId:string;reason:string;at:number;verification?:Verification;verificationRef?:string;verificationSummary?:{rulesVersion:string;accepted:boolean;reason:string};experiment?:{difficulty:TrainingDifficulty;kind:LessonKind;rulesVersion:string;baseline:string;policyFingerprint:string}}> }
export interface AcademyLesson { sourceRefs?:Array<{assignmentId:string;source:AcademyLesson['source'];evidenceIds:string[];at:number}>; searchState?:{status:'needs_new_method'|'baseline_satisfied';baseline:string;rulesVersion:string;at:number;reason:string}; queueRequested?:boolean;assignment?:{issuer:StoredInstitution;objective:string;requiredAction:string;successCriterion:string;assignedAt:number};serviceTask?:{caseId:string;taskId:string;difficulties:TrainingDifficulty[]};id:string;kind:LessonKind;summary:string;source:{mode?:'battalion'|'brigade';rulesVersion?:string;type:'battle'|'chat'|'exercise'|'shared';id:string;commander:CommanderId};evidenceIds:string[];at:number;status:'candidate'|'verified'|'rejected';rulesVersion:string;verifiedBy:CommanderId[] }
export type InstitutionReply = Pick<InstitutionMessage,'id'|'at'|'text'|'reportId'|'reportSource'|'archiveBattle'|'card'> & {speaker:string}
/** Generated marks canonical templates; absent metadata preserves original conversation text. */
export interface InstitutionMessage { archiveNext?:import('./archive').AcademyBattleRef & {kind:'orders'|'replay';chunk:number;revision?:string;offset?:number;frameOffset?:number;eventOffset?:number;seconds?:number;untilSeconds?:number;side?:'red'|'blue';sector?:number}; presentation?:'generated'; presentationOriginals?:string[]; archiveBattle?:import('./archive').AcademyBattleRef;sessionId?:string; auditText?:string; delivery?:import('./communication').InstitutionDelivery; replyTo?:InstitutionReply;id:string;at:number;role:'user'|'assistant';text:string;actionId?:string;reportId?:string;reportSource?:'reports'|'enemy-reports';card?:{digestStories?:Array<{battleId:string;title:string;seconds:number}>;digestClips?:Array<{battleId:string;title:string;seconds:number}>;programId?:string;title:string;caseId?:string;battle?:{title:string;finishedAt?:number;mode:'battalion'|'brigade'};action?:'report'|'academy'|'investigations';actionLabel?:string;commander?:CommanderId;difficulty?:TrainingDifficulty;section?:'learning'|'trials'|'history';lessonId?:string} }
export interface InstitutionAction { ai?:{model?:string;estimatedUsd?:number;inputTokens?:number;outputTokens?:number};id:string;at:number;institution:StoredInstitution;type:string;status:'pending'|'executed'|'rejected';detail:string;commander?:CommanderId;lessonId?:string }
export interface AcademyJob { /** Daily null-patch admission self-test run id. */ nullControl?:string; race?:import('./racing').RaceCheckpoint; mechanismEvidence?:import('./mechanism-evidence').MechanismEvidence; tacticalFingerprint?:string;requestedByPlayer?:boolean;candidateIndex?:number;leaseToken?:string;finishedAt?:number;checkpoint?:VerificationCheckpoint;original?:EnemyTuning;patch?:Partial<EnemyTuning>;testedVersion?:number; id:string;commander:CommanderId;difficulty:TrainingDifficulty;lessonId:string;state:'pending'|'running'|'done'|'failed';at:number;leaseUntil:number;error?:string }
export interface AcademyState { nullControl?:import('./null-control').NullControlState; eloLadder?:import('./elo').FrozenLadder; league?:import('./league').AcademyLeague; holdoutRuns?:import('./holdout').HoldoutRun[]; externalEvaluations?:import('./external-evaluation').ExternalEvaluation[]; workDiagnostics?:{at:number;elapsedMs:number;workerSlices:number;completedScenarios:number;trainingTicks:number;workingBytes:number;archiveDetails:'on-demand';stages:Record<string,{ms:number;runs:number}>}; lessonEditions?:Record<string,import("./lesson-contract").LessonEdition>; conversationSessions?:Partial<Record<StoredInstitution,{current:string;items:Array<{id:string;at:number;title:string}>}>>; trainingPlan?:{revision:1;activatedAt:number}; battleRadioReceipts?:Array<{id:string;commander:CommanderId|'brigadier-ai';status:'expired';at:number;reason:string}>; pendingBattleOrders?:Array<{seasonId:string;directive:import('./battle-directives').BattleDirective}>; communicationRevision?:1; trainingAuthority?:'all'|'respect_orders';communication?:{seen:Record<string,number>;lastAt:Record<string,number>}; playerGames?:import('./player-runtime').AcademyPlayerGame[];playerOpponent?:CommanderId|'strongest'; careerBackfill?:Record<string,number>;pendingChatActions?:Array<{id:string;parentId:string;institution:StoredInstitution;at:number;state:'pending'|'done'|'failed';action:string;commander:CommanderId;kind?:LessonKind;lessonId?:string;reportId?:string;reportSource?:'reports'|'enemy-reports';text?:string;error?:string}>;workStatus?:{at:number;reason:'time_budget'|'daily_budget'|'idle'|'working';message:string}; programs?:InstitutionProgram[];scheduling?:import('./scheduling').AcademyScheduling; careerArchive?:Partial<Record<CommanderId,CommanderCareerTotals>>;careerEvents?:CommanderCareerEvent[];playerTrainingEvidence?:PlayerTrainingEvidence[]; institutionPolicies?:Partial<Record<StoredInstitution,Partial<import('./preferences').InstitutionPreferences>>>;lastTeachingKind?:'training'|'tactic';lastBackgroundKind?:'training'|'benchmark'|'tournament'|'tactic';lastTacticWork?:'candidate'|'recheck';computeBudget?:{day:number;used:number};benchmarks?:AcademyBenchmark[];tournaments?:AcademyTournament[];evaluationLeaseUntil?:number;evaluationLeaseToken?:string;dailyEvaluation?:{day:number;scenarios:number};revision:1;version:number;selected:CommanderId;commanders:Record<string,AcademyCommander>;lessons:AcademyLesson[];chats:Record<Institution,InstitutionMessage[]>&Partial<Record<LegacyInstitution,InstitutionMessage[]>>;actions:InstitutionAction[];jobs:AcademyJob[];processedBattles:string[];background:boolean;cycles:number;simulations:number;modelCalls:number }
export interface AcademyOperational { internalLearningEnabled?:boolean;lessonsEnabled?:boolean;tacticalPlans?:TacticalPlan[]; trainingAuthority?:'all'|'respect_orders'; trainingBaselines?:Record<string,Partial<Record<TrainingDifficulty,EnemyTuning>>>;protectedFields?:Record<string,Partial<Record<TrainingDifficulty,string[]>>>; rulesVersion:string; selected:CommanderId; profiles:Record<string,Partial<Record<TrainingDifficulty,BehaviorVersion>>>;friendlyBaselines?:Partial<Record<TrainingDifficulty,Record<number,EnemyTuning>>> }
export const INSTITUTIONS:Record<Institution,{name:string;role:string;allowed:string[]}> = {
 // The union of the former General Staff, Military Police and Academy powers:
 // proposals that were valid for any of them must not start being rejected.
 academy:{name:'Глава Академии',role:'Разбор боёв, обобщение тактического опыта, адресная отработка схем и приём только проверенного улучшения поведения 18 комбатов',allowed:['program','review','refer','propose','train','assign','configure','rollback','select','background','benchmark','tournament','edit_lesson','chat']},
}
export function emptyAcademy():AcademyState{return {revision:1,version:0,selected:'enemy:4',commanders:Object.fromEntries(COMMANDERS.map(p=>[p.id,{id:p.id,versions:{},received:[],rejected:[]}])),lessons:[],chats:{academy:[]},actions:[],jobs:[],processedBattles:[],background:true,cycles:0,simulations:0,modelCalls:0}}
export function tuningFingerprint(tuning:EnemyTuning):string{return Object.keys(presets.fields).sort().map(k=>`${k}:${tuning[k as EnemyNumericField]}`).join('|')+(tuning.tacticalPlans?'|tactics-sha256:'+tacticalContentHash(tuning.tacticalPlans):'')+(tuning.academySkills?'|skills:'+JSON.stringify(Object.entries(tuning.academySkills).sort(([a],[b])=>a.localeCompare(b))):'')}
/** Older matches retain their original full-plan fingerprint and checksum. */
export function tuningFingerprintMatches(tuning:EnemyTuning,fingerprint:string|undefined):boolean{
 const current=tuningFingerprint(tuning)
 return fingerprint===current||!!tuning.tacticalPlans&&fingerprint===current.replace('|tactics-sha256:'+tacticalContentHash(tuning.tacticalPlans),'|tactics:'+JSON.stringify(tuning.tacticalPlans))
}
/** Exact assigned plans form part of a paired proof's execution context. */
export function tacticalContextFingerprint(plans:TacticalPlan[]|undefined,id:CommanderId):string{
 return 'sha256:'+tacticalContentHash((plans??[]).filter(p=>p.commander===id&&p.status==='assigned').sort((a,b)=>a.mode.localeCompare(b.mode)||a.mapId.localeCompare(b.mapId)))
}
export const activeBehavior=(versions:BehaviorVersion[]|undefined):BehaviorVersion|undefined=>versions?[...versions].reverse().find(v=>!v.revokedAt):undefined
/** Historical trials remain visible in history but are not proof for today's engine. */
export const currentBehavior=(versions:BehaviorVersion[]|undefined):BehaviorVersion|undefined=>{const v=activeBehavior(versions);return v?.applicable!==false&&v?.rulesVersion===ACADEMY_RULES&&v.verification.rulesVersion===ACADEMY_RULES&&v.verification.defenseRules===2&&v.verification.accepted?v:undefined}
export function operationalAcademy(state:AcademyState):AcademyOperational{return {rulesVersion:ACADEMY_RULES,selected:state.selected,profiles:Object.fromEntries(COMMANDERS.map(p=>[p.id,Object.fromEntries(Object.entries(state.commanders[p.id]?.versions??{}).flatMap(([d,versions])=>{const v=currentBehavior(versions);return v?[[d,v]]:[]}))]))}}
/** A verified policy is a patch to this exact personal baseline, never a stat bonus. */
export function academyTuning(base:EnemyTuning,academy:AcademyOperational|undefined,id:CommanderId,difficulty:TrainingDifficulty,defenseRules:0|1|2=2):EnemyTuning{
 return tacticTuning(learnedTuning(base,academy,id,difficulty,defenseRules),academy?.tacticalPlans,id,'brigade')
}
function learnedTuning(base:EnemyTuning,academy:AcademyOperational|undefined,id:CommanderId,difficulty:TrainingDifficulty,defenseRules:0|1|2=2):EnemyTuning{
 if(!INTERNAL_LEARNING_ENABLED||academy?.internalLearningEnabled===false)return {...base,academySkills:undefined}
 const v=academy?.profiles[id]?.[difficulty]
 if(v?.tacticalFingerprint!==undefined&&v.tacticalFingerprint!==tacticalContextFingerprint(academy?.tacticalPlans,id))return base
 if(academy?.rulesVersion!==ACADEMY_RULES)return base
 if(!v&&difficulty!==ACADEMY_DIFFICULTY)return academyChallengeTuning(base,academy,id,difficulty,defenseRules)
 if(v?.applicable===false||v?.revokedAt||v?.rulesVersion!==ACADEMY_RULES||v.verification?.rulesVersion!==ACADEMY_RULES||defenseRules===2&&v.verification.defenseRules!==2||!v.verification.accepted||v.baseline!==tuningFingerprint(base))return base
 // A newly explicit order can equal the old baseline while its fingerprint
 // stays unchanged. The complete tested policy is then no longer applicable.
 const protectedFields=new Set(academy.protectedFields?.[id]?.[difficulty]??[])
 if(Object.entries(v.patch).some(([key,value])=>protectedFields.has(key)&&value!==base[key as EnemyNumericField]))return base
 const next={...base};for(const [key,value] of Object.entries(v.patch)){const k=key as EnemyNumericField,range=presets.fields[k];if(range&&typeof value==='number'&&Number.isFinite(value))next[k]=Math.round(Math.max(range.min,Math.min(range.max,value)))}if(v.patch.academySkills)next.academySkills=structuredClone(v.patch.academySkills);const learned=v.patch.tacticalPlans?.filter(learnedTacticalPlan);if(learned?.length&&!protectedFields.has('tacticalPlans'))next.tacticalPlans=structuredClone(learned);return next
}
/** Training always proves the full-strength policy. A player can ask for a
 * slower, simpler opponent while retaining a reduced expression of that
 * commander's learned choices. This projection is not a new verified lesson.
 * Both baselines must still match; explicit orders and difficulty capabilities
 * take precedence over the projection. */
export function academyChallengeTuning(base:EnemyTuning,academy:AcademyOperational,id:CommanderId,difficulty:TrainingDifficulty,defenseRules:0|1|2=2):EnemyTuning{
 const v=academy.profiles[id]?.[ACADEMY_DIFFICULTY],baselines=academy.trainingBaselines?.[id]
 const exam=baselines?.exam,selected=baselines?.[difficulty]
 if(v?.tacticalFingerprint!==undefined&&v.tacticalFingerprint!==tacticalContextFingerprint(academy.tacticalPlans,id))return base
 if(academy.rulesVersion!==ACADEMY_RULES||difficulty===ACADEMY_DIFFICULTY||!exam||!selected||!v||v.applicable===false||v.revokedAt||v.rulesVersion!==ACADEMY_RULES||v.verification.rulesVersion!==ACADEMY_RULES||defenseRules===2&&v.verification.defenseRules!==2||!v.verification.accepted||v.baseline!==tuningFingerprint(exam)||tuningFingerprint(base)!==tuningFingerprint(selected))return base
 const examOrders=new Set(academy.protectedFields?.[id]?.exam??[])
 if(Object.entries(v.patch).some(([key,value])=>examOrders.has(key)&&value!==exam[key as EnemyNumericField]))return base
 const scale={basic:.25,tactical:.5,adaptive:.75}[difficulty]
 const protectedFields=new Set(academy.protectedFields?.[id]?.[difficulty]??[])
 const capabilities=new Set(['decisionMs','commanderDecisionMs','tacticalDepth','artilleryEarlyMove'])
 const next={...base}
 for(const [key,value] of Object.entries(v.patch)){
  const k=key as EnemyNumericField,range=presets.fields[k]
  if(!range||typeof value!=='number'||protectedFields.has(key)||capabilities.has(key)||!Number.isFinite(value))continue
  next[k]=Math.round(Math.max(range.min,Math.min(range.max,base[k]+(value-exam[k])*scale)))
 }
 // Skill values identify tested decision variants, not numerical strength.
 // Keep the exact choices; the selected difficulty still owns its capabilities
 // and decision clock, and this transfer remains a projection of the exam proof.
 if(v.patch.academySkills&&!protectedFields.has('academySkills'))next.academySkills=structuredClone(v.patch.academySkills)
 const learned=v.patch.tacticalPlans?.filter(learnedTacticalPlan)
 if(learned?.length&&!protectedFields.has('tacticalPlans'))next.tacticalPlans=structuredClone(learned)
 return next
}
export function trainingCommanderTuning(profile:EnemyProfile,difficulty:TrainingDifficulty,id:unknown):EnemyTuning{
 const commander=validCommander(id)?id:profile.academy?.selected??'enemy:4'
 const level=profile.levels.brigade[difficulty],officer=Number(commander.split(':')[1])
 const base={...presets.levels[difficulty],...(commander.startsWith('enemy')?{...level.staff,...level.officers[officer]}:profile.academy?.friendlyBaselines?.[difficulty]?.[officer])}
 const {tacticalPlans,...result}=academyTuning(base,profile.academy,commander,difficulty),learned=tacticalPlans?.filter(learnedTacticalPlan)
 return tacticTuning(learned?.length?{...result,tacticalPlans:learned}:result,profile.academy?.tacticalPlans,commander,'battalion')
}
export function proposeLesson(state:AcademyState,input:Omit<AcademyLesson,'status'|'rulesVersion'|'verifiedBy'>):AcademyLesson{
 const existing=state.lessons.find(l=>l.id===input.id);if(existing)return existing
 const lesson:AcademyLesson={...input,status:'candidate',rulesVersion:ACADEMY_RULES,verifiedBy:[]};state.lessons.push(lesson);state.commanders[input.source.commander].received.push(lesson.id);return lesson
}
/** Sharing transfers the lesson, not battle observations or an untested policy. */
export function acceptVerification(state:AcademyState,job:AcademyJob,base:EnemyTuning,patch:Partial<EnemyTuning>,verification:Verification,now:number):void{
 const p=state.commanders[job.commander],lesson=state.lessons.find(l=>l.id===job.lessonId)!
 const candidateFingerprint=tuningFingerprint(job.checkpoint?.candidate??{...base,...patch})
 const applied=p.versions[job.difficulty]?.find(v=>v.sourceJobId===job.id)
 if(applied){
  if(applied.candidateFingerprint!==candidateFingerprint||applied.baseline!==tuningFingerprint(base)||!applied.lessonIds.includes(job.lessonId))throw Object.assign(new Error('Задание уже применено с другим содержимым.'),{status:409})
  return
 }
 if(verification.accepted&&verification.defenseRules!==2){verification.accepted=false;verification.reason='Проверка сохранена для прежней версии обороны. Назначение требует новой проверки.'}
 if(verification.accepted&&job.testedVersion!==undefined&&job.testedVersion!==(activeBehavior(p.versions[job.difficulty])?.version??0)){
  verification.accepted=false;verification.reason='Принятая версия изменилась во время проверки. Кандидат сохранён, требуется проверка на новом исходном поведении.'
 }
 // Admission is the final boundary: a completed task cannot silently erase a
 // previously mastered skill or skip its full-battle control. Normalize the
 // shared verdict before receipts/history are written by the caller.
 if(verification.accepted&&verification.suiteVersion>=4){
  const previous=activeBehavior(p.versions[job.difficulty])
  const compatible=previous?.rulesVersion===ACADEMY_RULES&&previous.verification.defenseRules===2&&previous.baseline===tuningFingerprint(base)&&previous.tacticalFingerprint===job.tacticalFingerprint?previous:undefined
  const priorKinds=[...new Set((compatible?.lessonIds??[]).map(id=>state.lessons.find(l=>l.id===id)?.kind).filter((kind):kind is LessonKind=>!!kind&&kind!==lesson.kind))]
  const missing=priorKinds.filter(kind=>verification.regression?.[kind]?.pairs!==4||!verification.regression[kind]?.safe)
  if(verification.fullBattles?.pairs!==2||!verification.fullBattles.safe||missing.length){
   verification.accepted=false
   verification.reason=missing.length?'Прежние освоенные навыки не прошли обязательную повторную проверку. Поведение сохранено.':'Полные контрольные бои ещё не подтвердили безопасность изменения. Поведение сохранено.'
  }
 }
 if(!verification.accepted||verification.rulesVersion!==ACADEMY_RULES||verification.defenseRules!==2){
  const cp=job.checkpoint,experiment=cp&&cp.rulesVersion===verification.rulesVersion&&cp.kind===lesson.kind?{difficulty:job.difficulty,kind:lesson.kind,rulesVersion:cp.rulesVersion,baseline:tuningFingerprint(cp.base),policyFingerprint:tuningFingerprint(cp.candidate)}:undefined
  p.rejected.push({lessonId:lesson.id,reason:verification.reason,at:now,verification,...(experiment?{experiment}:{})});if(!lesson.verifiedBy.length)lesson.status='rejected';return
 }
 const versions=p.versions[job.difficulty]??=[],current=activeBehavior(versions),compatible=current?.rulesVersion===ACADEMY_RULES&&current.verification.defenseRules===2&&current.baseline===tuningFingerprint(base)&&current.tacticalFingerprint===job.tacticalFingerprint?current:undefined;versions.push({sourceJobId:job.id,candidateFingerprint,...(job.tacticalFingerprint!==undefined?{tacticalFingerprint:job.tacticalFingerprint}:{}),version:(versions.at(-1)?.version??0)+1,lessonIds:[...new Set([...(compatible?.lessonIds??[]),lesson.id])],rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(base),patch:{...compatible?.patch,...structuredClone(patch)},verification:structuredClone(verification),at:now})
 p.versions[job.difficulty]=versions
 if(lesson.rulesVersion!==ACADEMY_RULES)lesson.verifiedBy=[]
 lesson.status='verified';lesson.rulesVersion=ACADEMY_RULES;if(!lesson.verifiedBy.includes(p.id))lesson.verifiedBy.push(p.id)
 for(const other of Object.values(state.commanders))if(!other.received.includes(lesson.id))other.received.push(lesson.id)
}
