import { localeTag } from '../i18n'
import {ACADEMY_RULES,validCommander,type AcademyJob,type AcademyLesson,type AcademyState} from '../game/academy/domain'
import type {AcademyResponse} from '../game/academy/store'
import {INTERNAL_LEARNING_ENABLED,type TacticalCommander} from '../game/tactics/domain'
import {escapeHtml as esc} from './commandUi'
import {academyJobProgress,academyVerificationRows} from './academyEvidence'
import {INSTITUTION_SKILLS,institutionVerificationMarkup} from './institutionWorkControls'
import {acceptedCommanderVersion} from './academyDevelopment'

const title=(lesson:AcademyLesson|undefined)=>lesson?.assignment?.objective??(lesson&&INSTITUTION_SKILLS[lesson.kind]?.label)??'Отработка тактики'
const stamp=(at:number)=>new Date(at).toLocaleString(localeTag(),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const currentJob=(job:AcademyJob)=>!job.checkpoint||job.checkpoint.rulesVersion===ACADEMY_RULES

/** A view of saved work, never a trigger for simulations or an admission rule. */
export function tacticalLearningMarkup(response:AcademyResponse|undefined,commander:TacticalCommander):string{
 if(!INTERNAL_LEARNING_ENABLED||!response||!validCommander(commander))return ''
 const {state}=response,officer=state.commanders[commander]
 if(!officer)return ''
 // The server marks baseline-incompatible versions as inapplicable. Require
 // the same current version in the operational projection before claiming it
 // is the commander's present accepted behavior.
 const accepted=acceptedCommanderVersion(response,commander)
 const jobs=state.jobs.filter(job=>job.commander===commander&&job.difficulty==='exam')
 const pending=jobs.filter(job=>['pending','running'].includes(job.state)).sort((a,b)=>Number(!!b.checkpoint)-Number(!!a.checkpoint)||a.at-b.at)
 const recent=jobs.filter(job=>job.state==='done'&&job.checkpoint?.result).sort((a,b)=>(b.finishedAt??b.at)-(a.finishedAt??a.at)).slice(0,2)
 const paused=!state.background||state.institutionPolicies?.academy?.enabled===false
 const status=accepted?`Подтверждённый профиль · версия ${accepted.version}`:'Подтверждённого улучшения для текущих условий пока нет'
 return `<section class="tc-learning" aria-label="Отработка тактики"><h2>Отработка тактики</h2><p class="tc-learning-state"><strong>${esc(status)}</strong></p><p>Академия обобщает разборы боёв и задаёт конкретные упражнения. Изменение принимается после сравнения с прежним поведением и проверки сохранности освоенных навыков.</p>${paused?'<p>Самостоятельная подготовка приостановлена. Сохранённые задания и результаты остаются в досье.</p>':''}${accepted?`<details><summary>Доказательства принятой версии · максимальная сложность</summary>${institutionVerificationMarkup(accepted.verification,academyVerificationRows(state,commander,accepted.verification,undefined,'exam'))}</details>`:''}
 <details ${pending.length?'open':''}><summary>Назначенные задачи · ${pending.length}</summary>${pending.length?pending.slice(0,3).map(job=>taskMarkup(state,job)).join(''):'<p>Новых назначенных упражнений пока нет.</p>'}${pending.length>3?`<p>В очереди ещё ${pending.length-3}. Начатые проверки сохраняют свой ход.</p>`:''}</details>
 ${recent.length?`<details><summary>Последние заключения</summary>${recent.map(job=>{const proof=job.checkpoint!.result!,lesson=state.lessons.find(l=>l.id===job.lessonId),current=proof.rulesVersion===ACADEMY_RULES;return `<article><header><strong>${esc(title(lesson))}</strong><time>${stamp(job.finishedAt??job.at)}</time></header><p>${!current?'Историческая проверка. Для нынешних правил требуется новое испытание.':proof.accepted?'Испытание принято. Применимость результата к текущим условиям указана выше.':'Вариант не принят. Неподтверждённое изменение не применяется.'}</p><p>${esc(proof.reason)}</p>${proofLink(state,job)}</article>`}).join('')}</details>`:''}</section>`
}

function taskMarkup(state:AcademyState,job:AcademyJob):string{
 const lesson=state.lessons.find(item=>item.id===job.lessonId),assignment=lesson?.assignment,progress=academyJobProgress(job)
 return `<article class="tc-learning-task"><h3>${esc(title(lesson))}</h3>${assignment?`<dl><dt>Действие</dt><dd>${esc(assignment.requiredAction)}</dd><dt>Условие принятия</dt><dd>${esc(assignment.successCriterion)}</dd></dl>`:lesson?`<p>${esc(lesson.summary)}</p>`:''}<p><strong>${currentJob(job)?esc(progress.label):'Требуется повторная проверка по текущим правилам'}</strong>${currentJob(job)&&job.checkpoint?` · ${progress.completed} / ${progress.total} контрольных пар`:''}</p>${currentJob(job)&&job.checkpoint?`<p class="tc-learning-note">${esc(progress.detail)}</p>`:''}${proofLink(state,job)}</article>`
}

function proofLink(state:AcademyState,job:AcademyJob):string{
 const cp=job.checkpoint,trace=(v:any)=>v?.ref&&v.chunks>0
 const rows=[...(cp?.rows??[]),...(cp?.fullBattleRows??[]),...Object.values(cp?.regressionRows??{}).flatMap(r=>r??[])]
 const available=rows.some(row=>trace(row.before?.visual)||trace(row.after?.visual))||trace(cp?.active?.scenario?.visual)||trace(cp?.active?.battle?.visual)||trace(cp?.pendingBefore?.visual)
 return available?`<button class="tc-proof-link" data-training-proof="${state.jobs.indexOf(job)}">Сравнить записи до / после</button>`:''
}
