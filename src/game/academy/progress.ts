import { localeTag } from '../../i18n'
import {extendLessons,legacyLesson} from './curriculum'
import { ACADEMY_RULES, COMMANDERS, commanderName, currentBehavior, activeBehavior, type AcademyState, type AcademyLesson, type CommanderId, type Verification,type LessonKind } from './domain'
import type { ChampionshipMatch } from './championship'
import type { TrainingDifficulty } from '../../core/training'
import { ENEMY_FIELDS, type EnemyNumericField } from '../../core/enemy-ai'
import {nextTrainingJob} from './scheduling'
import {teachingAllowance} from './compute-budget'

const number=(value:number)=>value.toLocaleString(localeTag(),{maximumFractionDigits:1})
export const LESSON_TITLES:Record<LessonKind,string>=extendLessons({rear:'Защита тыла и артиллерии',flank:'Прикрытие флангов',concentration:'Сосредоточение сил',recon:'Разведка и обходы'},s=>s.title)

/** Project the two old automatic battle templates; preserve genuine player advice verbatim. */
export function academyLessonSummary(lesson:AcademyLesson):string{
 if(lesson.source.type!=='battle')return lesson.summary
 const oldSkill={rear:'защиту тыла',flank:'прикрытие фланга',concentration:'сосредоточение сил',recon:'разведку'}[legacyLesson(lesson.kind)]
 if(lesson.summary===`Материал Генштаба по бою ${lesson.source.id}: проверить ${lesson.kind}. Гипотеза требует собственных испытаний.`)
  return `Материал Генштаба для ${commanderName(lesson.source.commander)}: «${LESSON_TITLES[lesson.kind]}». Требуется проверка в учебных боях.`
 if(lesson.summary===`Проверить ${oldSkill} после боя ${lesson.source.id}. Причина ещё не доказана.`)
  return `После разбора боя предложен приём «${LESSON_TITLES[lesson.kind]}» для ${commanderName(lesson.source.commander)}. Причина ещё не доказана.`
 return lesson.summary
}

/** Match facts explain the decision; they do not pretend to identify an unrecorded manoeuvre. */
export function championshipMatchSummary(match:ChampionshipMatch){
 const {bout,winner,reason}=match,blue=commanderName(bout.fixture.blue),red=commanderName(bout.fixture.red)
 const historical=reason==='assessment'
 const title=historical?'Историческое учебное упражнение':winner==='draw'&&bout.endReason==='exhausted'?'Ничья: наземные силы исчерпаны':winner==='draw'?'Одновременная потеря артиллерии':`${commanderName(bout.fixture[winner])} победил`
 const explanation=reason==='combat'?(bout.endReason==='captured'?'Победа: артиллерия соперника захвачена.':bout.endReason==='destroyed'?'Победа: артиллерия соперника уничтожена.':'Победа по сохранённому условию завершения боя.')
  :reason==='draw'?(bout.endReason==='exhausted'?'У обеих сторон исчерпаны наземные силы и пополнения. Артиллерия сохранена. Каждому — 0,5 очка.':bout.matchRules==='objective-v1'?'Оба орудия потеряны одновременно. Поражение обоих участников; победное очко не присуждается.':'Оба орудия потеряны в один момент — движок зафиксировал ничью.')
  :`Архив прежнего формата: фрагмент длился ${number(bout.seconds)} с. Бой не был завершён; оценки не доказывают победу в полном бою.`
 const own=winner==='draw'?null:bout[winner],other=winner==='draw'?null:bout[winner==='blue'?'red':'blue']
 const observation=`Потери: ${blue} — ${number(bout.blue.losses)}; ${red} — ${number(bout.red.losses)}. `+
  (bout.endReason==='exhausted'?'Ничья по исчерпанию наземных сил, без потери орудий.':historical?'Эта запись сохранена отдельно от чемпионата по полным правилам.':own&&other&&own.losses<other.losses?'Победитель сохранил больше войск.':'Решающий результат — потеря артиллерии, а не сумма оценочных баллов.')
 return {title,reason:explanation,blueScore:`${blue}: ${number(bout.blue.score)} из 100`,redScore:`${red}: ${number(bout.red.score)} из 100`,observation}
}

export function lessonProgress(state:AcademyState,lesson:AcademyLesson,commander:CommanderId,difficulty:TrainingDifficulty){
 const officer=state.commanders[commander],versions=officer?.versions[difficulty]??[],current=currentBehavior(versions)
 const jobs=state.jobs.filter(j=>j.lessonId===lesson.id&&j.commander===commander&&j.difficulty===difficulty)
 const active=jobs.find(j=>j.state==='pending'||j.state==='running'),last=jobs.at(-1)
 const proof=jobs.slice().reverse().find(j=>j.state==='done'&&j.checkpoint?.result?.rulesVersion===ACADEMY_RULES)
 const acceptedProof=jobs.slice().reverse().find(j=>j.state==='done'&&j.checkpoint?.result?.rulesVersion===ACADEMY_RULES&&j.checkpoint.result.accepted)
 const historical=versions.some(v=>v.lessonIds.includes(lesson.id)&&v.rulesVersion!==ACADEMY_RULES)||lesson.rulesVersion!==ACADEMY_RULES
 const accepted=!!current?.lessonIds.includes(lesson.id)
 // A later accepted lesson inherits earlier lessons. Its total profile result is
 // not substituted for the earlier lesson's own verification.
 const firstProof=versions.find(v=>v.lessonIds.includes(lesson.id)&&v.rulesVersion===ACADEMY_RULES&&v.verification.rulesVersion===ACADEMY_RULES&&v.verification.defenseRules===2&&v.verification.accepted&&!v.revokedAt)
 const verification:Verification|undefined=accepted?firstProof?.verification??acceptedProof?.checkpoint?.result:proof?.checkpoint?.result??firstProof?.verification
 const rejection=officer?.rejected.slice().reverse().find(r=>r.lessonId===lesson.id&&(r.experiment?.difficulty===difficulty&&r.experiment.rulesVersion===ACADEMY_RULES||r.verification?.rulesVersion===ACADEMY_RULES||r.verificationSummary?.rulesVersion===ACADEMY_RULES))
 const stateName=accepted?'confirmed':active?'testing':activeBehavior(versions)?.applicable===false?'incompatible':last?.state==='failed'?'interrupted':(verification&&!verification.accepted||rejection)?'rejected':historical?'historical':'candidate'
 const label={confirmed:'Подтверждён',incompatible:'Настройки изменены — нужна перепроверка',testing:'На проверке',interrupted:'Нужна новая проверка',rejected:'Не принят',historical:'Требует перепроверки',candidate:'Кандидат'}[stateName]
 const checkpoint=(accepted?acceptedProof:active??proof??last)?.checkpoint
 const changes=checkpoint?Object.entries(checkpoint.candidate).flatMap(([key,value])=>{
  const k=key as EnemyNumericField,old=checkpoint.base[k]
  if(key==='academySkills')return ['Условные решения для проверяемого навыка']
  if(typeof value!=='number'||!ENEMY_FIELDS[k])return []
  return value===old?[]:[`${ENEMY_FIELDS[k].label}: ${value>old?'повышен приоритет':'снижен приоритет'}`]
 }):[]
 return {state:stateName,label,accepted,active,last,verification,rejectionReason:rejection?.reason,changes,pairs:active?.checkpoint?.rows.length??0,historical}
}

export function academyProgressOverview(state:AcademyState,difficulty:TrainingDifficulty='exam',now=Date.now()){
 let confirmed=0,trainedCommanders=0,historical=0
 for(const commander of COMMANDERS){
  let trained=false
  for(const [level,versions] of Object.entries(state.commanders[commander.id]?.versions??{})){
   const current=currentBehavior(versions)
   if(current&&level===difficulty){confirmed+=current.lessonIds.length;trained=trained||current.lessonIds.length>0}
   if(versions.some(v=>v.rulesVersion!==ACADEMY_RULES))historical++
  }
  if(trained)trainedCommanders++
 }
 const pending=state.jobs.filter(j=>j.state==='pending'||j.state==='running')
 // Show the claimed worker while its lease is live, then the exact next proof
 // chosen by the shared scheduler. An older partial trial is not necessarily
 // the one receiving work, and an expired claim must not mask the current focus.
 const currentJob=pending.find(j=>j.state==='running'&&j.leaseUntil>=now)??nextTrainingJob(state,now,teachingAllowance(state,now)>0)??pending.find(j=>j.state==='running')??nextTrainingJob(state,now)
 const rejected=state.jobs.filter(j=>j.state==='done'&&j.checkpoint?.result?.rulesVersion===ACADEMY_RULES&&!j.checkpoint.result.accepted).length
 return {confirmed,trainedCommanders,historical,pending:pending.length,rejected,currentJob,pairs:currentJob?.checkpoint?.rows.length??0}
}
