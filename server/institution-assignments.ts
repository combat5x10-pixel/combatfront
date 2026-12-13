import {CURRICULUM,ALL_LESSON_KINDS,extendLessons,legacyLesson,curriculumSkill,namedSkills} from '../src/game/academy/curriculum'
import {ACADEMY_RULES,ACADEMY_DIFFICULTY,commanderName,tuningFingerprint, type AcademyLesson, type AcademyState, type CommanderId, type Institution, type LessonKind, type AcademyJob, type InstitutionMessage} from '../src/game/academy/domain'
import type {EnemyNumericField,EnemyTuning} from '../src/core/enemy-ai'
import type {TrainingDifficulty} from '../src/core/training'
import {lessonCandidates} from '../src/game/academy/training'
export {nextTrainingJob,markTrainingTurn} from '../src/game/academy/scheduling'

/** Find an executable alternative without overriding an explicit player order.
 * Filtering can collapse different approaches into the same patch; skip those
 * already considered, including earlier indices when resuming after a refusal.
 * Selection only proposes a change: the full independent trial is still required. */
export function selectTrainingCandidate(kind:LessonKind,base:EnemyTuning,locked:readonly string[],startIndex=0,personalKey?:string,excludedPolicies:readonly string[]=[],commander?:CommanderId):{index:number;label:string;patch:Partial<EnemyTuning>}|undefined{
 if(!Number.isInteger(startIndex)||startIndex<0)return undefined
 const protectedFields=new Set(locked),seen=new Set([tuningFingerprint(base),...excludedPolicies])
 const candidates=lessonCandidates(kind,base,personalKey||commander?{...(personalKey?{personalKey}:{}),...(commander?{commander,locked}:{})}:undefined)
 for(let index=0;index<candidates.length;index++){
  const candidate=candidates[index]
  const entries=Object.entries(candidate.patch).filter(([field,value])=>!protectedFields.has(field)&&value!==base[field as EnemyNumericField]).sort(([a],[b])=>a.localeCompare(b))
  if(!entries.length)continue
  // A copied skill map can be the same policy despite having a new object
  // identity or key order. Do not spend a proof on an unchanged decision set.
  const patch=Object.fromEntries(entries),fingerprint=tuningFingerprint({...base,...patch})
  if(seen.has(fingerprint))continue
  seen.add(fingerprint)
  if(index>=startIndex)return {index,label:candidate.label,patch}
 }
 return undefined
}

/** Racing field: up to `limit` distinct executable candidates from `startIndex`. */
export function trainingCandidates(kind:LessonKind,base:EnemyTuning,locked:readonly string[],startIndex=0,personalKey?:string,excludedPolicies:readonly string[]=[],commander?:CommanderId,limit=20){
 const out:Array<{index:number;label:string;patch:Partial<EnemyTuning>}>=[]
 for(let next=startIndex;out.length<limit;){const c=selectTrainingCandidate(kind,base,locked,next,personalKey,excludedPolicies,commander);if(!c)break;out.push(c);next=c.index+1}
 return out
}
/** A new report is new evidence for the task, not permission to draw another
 * trial for a policy already rejected on this commander's exact baseline. */
export function rejectedTrainingPolicies(state:AcademyState,commander:CommanderId,difficulty:TrainingDifficulty,kind:LessonKind,base:EnemyTuning):string[]{
 const baseline=tuningFingerprint(base),policies=new Set<string>()
 for(const rejection of state.commanders[commander]?.rejected??[]){
  const saved=rejection.experiment,proof=rejection.verification
  if(saved){
   if(saved.difficulty===difficulty&&saved.kind===kind&&saved.rulesVersion===ACADEMY_RULES&&saved.baseline===baseline)policies.add(saved.policyFingerprint)
  }else if(difficulty===ACADEMY_DIFFICULTY&&proof?.rulesVersion===ACADEMY_RULES&&!proof.accepted&&proof.target?.kind===kind&&proof.training.before.task?.policyFingerprint===baseline){
   const candidate=proof.training.after.task?.policyFingerprint
   if(candidate)policies.add(candidate)
  }
 }
 for(const job of state.jobs){
  const cp=job.checkpoint
  if(job.commander===commander&&job.difficulty===difficulty&&job.state==='done'&&cp?.rulesVersion===ACADEMY_RULES&&cp.kind===kind&&cp.result?.rulesVersion===ACADEMY_RULES&&!cp.result.accepted&&tuningFingerprint(cp.base)===baseline)policies.add(tuningFingerprint(cp.candidate))
 }
 return [...policies]
}

/** Executable curriculum: each order names the behavior tested by the engine,
 * not a desired result which a narrator could simply declare achieved. */
export const TRAINING_DUTIES:Record<LessonKind,{objective:string;requiredAction:string;successCriterion:string}>=extendLessons({
 rear:{objective:'Сохранить артиллерию под угрозой',requiredAction:'Отработать своевременную смену позиции орудия при повторном обстреле и защиту подходов к нему.',successCriterion:'На одинаковых контрольных эпизодах сохранить орудие лучше прежнего поведения, без роста поражений и сопоставимых потерь.'},
 flank:{objective:'Прикрыть уязвимый фланг',requiredAction:'Отработать перехват обходящей группы и прикрытие пути к орудию, сохраняя силы на основном направлении.',successCriterion:'На новых обходных атаках улучшить защиту фланга без роста потерь орудия и поражений.'},
 concentration:{objective:'Сосредоточить силы для атаки',requiredAction:'Отработать сбор подразделений перед атакой и не вводить малые группы поодиночке против превосходящих сил.',successCriterion:'На контрольных атаках улучшить результат сосредоточения без роста поражений и сопоставимых потерь.'},
 recon:{objective:'Продвигаться с разведкой',requiredAction:'Отработать разведку направления до ввода основных сил и выбор продвижения по доступным сведениям.',successCriterion:'На незнакомых контрольных позициях улучшить результат разведки без роста поражений и потерь орудия.'},
},s=>({objective:s.title,requiredAction:s.action,successCriterion:s.criterion}))
export const institutionEnabled=(state:AcademyState,institution:Institution)=>state.institutionPolicies?.[institution]?.enabled!==false
export function assignmentFor(issuer:Institution,kind:LessonKind,now:number):NonNullable<AcademyLesson['assignment']>{return {issuer,...TRAINING_DUTIES[kind],assignedAt:now}}
export function assignmentReceipt(lesson:AcademyLesson,job:AcademyJob|undefined):string{
 const duty=lesson.assignment??assignmentFor('academy',lesson.kind,lesson.at)
 const command=commanderName(job?.commander??lesson.source.commander)
 const role=duty.issuer==='service'?`Передаю ${command} на поруки Академии. Условие исправления: ${duty.objective}. ВСП контролирует выполнение; обучение и контрольные испытания проводит Академия.`
  :duty.issuer==='staff'?`${command} — ${duty.objective}. Генштаб ставит задачу; Академия отвечает за отработку и проверку.`:`${command} — ${duty.objective}. Академия отвечает за отработку и проверку.`
 return `${role}\n${lesson.summary}\nЧто отработать: ${duty.requiredAction}\nКак подтвердить исправление: ${duty.successCriterion}\n${job?`Академии назначено испытание на максимальной сложности: ${job.checkpoint?.rows.length??0} из 20 парных сравнений. После проверки Академия представит результат игроку${duty.issuer==='service'?' и ВСП':''}.`:'Условие сохранено, испытание Академии пока не поставлено в очередь. Требуется свободное место в очереди.'}`
}
/** Separate institutional voices: the issuer sets a duty, the Academy owns its execution. */
export function academyHandoffMessage(lesson:AcademyLesson,job:AcademyJob|undefined,now:number,id:string):InstitutionMessage{
 const duty=lesson.assignment??assignmentFor('academy',lesson.kind,lesson.at)
 const commander=job?.commander??lesson.source.commander
 return {id,at:now,role:'assistant',presentation:'generated',text:`${commanderName(commander)}: ${job?'принят на отработку':'материалы приняты, ожидается место в учебной очереди'}${duty.issuer==='service'?' по условиям ВСП':duty.issuer==='staff'?' по задаче Генштаба':''}.\nЦель: ${duty.objective}.\n${duty.requiredAction}\nПроверю на максимальной сложности в одинаковых условиях до и после изменения. ${duty.successCriterion}\n${duty.issuer==='service'?'Представлю игроку и ВСП сохранённый результат; до подтверждения условие исправления не считается выполненным.':'Представлю игроку конкретный результат и объясню, какое поведение допущено в следующие бои.'}`,card:{title:'Академия приняла задание',action:'academy',actionLabel:'Отработка и результат',section:'learning',commander,difficulty:'exam',lessonId:lesson.id}}
}
