import {CURRICULUM,extendLessons} from '../game/academy/curriculum'
import {COMMANDERS,type AcademyLesson,type Institution,type InstitutionAction,type LessonKind,type TrialMetric,type Verification} from '../game/academy/domain'
import {verificationExplanation} from '../game/academy/trial-presentation'
import {escapeHtml as esc} from './commandUi'

export const INSTITUTION_WORK:Record<Institution,{label:string;description:string}>={
 staff:{label:'Самостоятельный разбор',description:'Разбирать новые бои, находить недостатки конкретных комбатов и назначать им отработку.'},
 academy:{label:'Самостоятельная подготовка',description:'Проводить назначенные испытания. Применять изменения поведения только после подтверждённого улучшения.'},
 service:{label:'Самостоятельные проверки',description:'Запрашивать пояснения, устанавливать нарушения и условия ответственности. Отработку поручать Академии; исполнение проверять по её отчёту.'},
}
export const INSTITUTION_SKILLS:Record<LessonKind,{label:string;goal:string}>=extendLessons({
 rear:{label:'Сохранение артиллерии',goal:'Отработать сохранение орудия: своевременно реагировать на угрозу и сохранять огневую поддержку.'},
 flank:{label:'Защита фланга',goal:'Отработать прикрытие фланга и реакцию на обход, не оставляя открытым путь к орудию.'},
 concentration:{label:'Сосредоточение сил',goal:'Отработать сосредоточение сил перед столкновением и сократить потери от разрозненных атак.'},
 recon:{label:'Разведка и продвижение',goal:'Отработать разведку перед продвижением и учитывать обнаруженные угрозы при выборе действия.'},
},s=>({label:s.title,goal:s.action}))

/** Show only a receipt belonging to this exact operation. A changed checkbox or
 * an unrelated later message is never confirmation that an order was saved. */
export function institutionWorkReceipt(institution:Institution,id:string,actions:InstitutionAction[]):InstitutionAction|undefined{
 return actions.find(action=>action.id===id&&action.institution===institution&&['assign','configure'].includes(action.type))
}

export function institutionAssignmentMarkup(assignment:AcademyLesson['assignment']):string{
 if(!assignment)return ''
 const issuer={staff:'Генштаба',academy:'Академии',service:'ВСП'}[assignment.issuer]
 return `<section class="ac-assignment" aria-label="Персональное поручение"><h4>Поручение ${esc(issuer)}</h4><p>${esc(assignment.objective)}</p><dl><dt>Что изменить</dt><dd>${esc(assignment.requiredAction)}</dd><dt>Как проверим</dt><dd>${esc(assignment.successCriterion)}</dd></dl></section>`
}

export function institutionVerificationMarkup(verification:Verification,rows?:Array<{holdout:boolean;before:TrialMetric;after:TrialMetric}>):string{
 if(!verification.holdout?.before||!verification.holdout?.after)return `<section class="ac-proof"><p>${esc(verification.reason??'Сводка прежней проверки сохранилась без подробных показателей.')}</p><p class="ac-caption">Архивная запись. Подробного сравнения недостаточно для подтверждения улучшения по нынешним правилам.</p></section>`
 const proof=verificationExplanation(verification,rows)
 return `<section class="ac-proof" aria-label="Результат проверки приёма"><div class="ac-proof-verdict">${verification.target?.label?`<h4>${esc(verification.target.label)}</h4>`:''}<strong>${esc(proof.headline)}</strong><p>${esc(proof.summary)}</p></div>
 <div class="ac-proof-modes"><table><caption>Независимая проверка · ${verification.holdout.after.scenarios} задач</caption><thead><tr><th scope="col">Что проверяли</th><th scope="col">До</th><th scope="col">После</th></tr></thead><tbody>${proof.facts.map(fact=>`<tr><th scope="row">${esc(fact.label)}</th><td>${esc(fact.before)}</td><td>${esc(fact.after)}</td></tr>`).join('')}</tbody></table></div>
 <p class="ac-proof-decision">${esc(proof.decision)}</p>
 ${proof.safeguards.length?`<div class="ac-proof-modes"><p>Сохранились ли остальные навыки</p><ul>${proof.safeguards.map(item=>`<li><strong>${esc(INSTITUTION_SKILLS[item.kind as LessonKind]?.label??item.kind)}</strong><span>${item.pairs} контрольных пар · ${item.safe?'ухудшения по критериям проверки нет':'найдено ухудшение'}</span></li>`).join('')}</ul></div>`:''}
 ${verification.modes?`<div class="ac-proof-modes"><p>Проверка по режимам</p><ul>${(['battalion','brigade'] as const).flatMap(mode=>{const result=verification.modes?.[mode];return result?[`<li><strong>${mode==='battalion'?'Самостоятельный комбат':'Комбат в бригаде — под приказом комбрига'}</strong><span>${result.pairs} контрольных пар · ${result.safe?'ограничения по потерям соблюдены':'есть ухудшение — изменение не допускается'}</span></li>`]:[]}).join('')}</ul></div>`:''}
 <details class="ac-proof-method"><summary>Как рассчитан результат проверки</summary><p>${verification.pairs} парных сравнений: в каждой паре совпадают карта, противник и исходные условия; меняется только проверяемое поведение.</p><p>${esc(proof.score.label)}: <strong>${esc(proof.score.before)} → ${esc(proof.score.after)}</strong> (${esc(proof.score.delta)}).</p><p>${esc(proof.score.explanation)}</p><p>${esc(proof.score.formula)}</p><p>Это проверка отдельного приёма, а не результат матча чемпионата.</p></details>
 <p class="ac-caption">${esc(proof.playerAction)}</p></section>`
}

export function institutionWorkMarkup(role:Institution):string{
 const work=INSTITUTION_WORK[role]
 return `<details class="ic-context ic-work"><summary><span><strong>${role==='service'?'Условия исправления':'Работа с комбатом'}</strong><span data-context-title>Выберите командира</span></span><span class="ic-context-chevron" aria-hidden="true">⌄</span></summary>
 <div class="ic-work-body"><div class="ic-context-fields"><label>Комбат<select data-commander>${COMMANDERS.map(c=>`<option value="${c.id}">${c.faction==='friendly'?'Свои':'Соперники'} · ${esc(c.name)}</option>`).join('')}</select></label><div class="ic-study-level"><span>Подготовка Академии</span><strong>4 · Максимальная</strong><small>Единый уровень для всех испытаний</small></div></div>
 <label class="ic-work-skill">${role==='service'?'Условие исправления':'Что отработать'}<select data-work-skill>${curriculumOptions()}</select></label>
 <p class="ic-work-goal" data-work-goal>${esc(INSTITUTION_SKILLS.rear.goal)}</p>
 <label class="ic-work-note">Уточнение задачи <span>необязательно</span><textarea data-work-note maxlength="500" rows="2" placeholder="Какого изменения вы ждёте от этого комбата?"></textarea></label>
 <div class="ic-work-actions"><button data-work-assign disabled>${role==='service'?'Передать Академии':'Назначить отработку'}</button><button data-academy-section="learning" disabled>Результаты комбата</button></div>
 <p class="ic-work-explanation">${role==='service'?'ВСП устанавливает условие исправления. Академия обучает комбата, сообщает результат игроку и передаёт отчёт ВСП. Одно назначение не означает исполнение взыскания.':'Академия проверит задание на максимальной сложности и покажет, что изменилось в поведении комбата. Совет и приём требуют проверки, а не автоматического принятия.'}</p>
 <div class="ic-work-policy"><label><input type="checkbox" data-work-enabled disabled><span>${esc(work.label)}<small data-work-policy-state>Загружаем настройку…</small></span></label><p>${esc(work.description)}</p></div>
 <p class="ic-work-status" data-work-status role="status"></p><button class="ic-work-retry" data-work-retry hidden>Проверить и повторить отправку</button>
 </div></details>`
}

export function curriculumOptions():string{return [...new Set(CURRICULUM.map(s=>s.direction))].map(d=>`<optgroup label="${esc(CURRICULUM.find(s=>s.direction===d)!.directionTitle)}">${CURRICULUM.filter(s=>s.direction===d).map(s=>`<option value="${s.id}">${esc(s.title)}</option>`).join('')}</optgroup>`).join('')+'<optgroup label="Прежние комплексные упражнения">'+(['rear','flank','concentration','recon'] as const).map(kind=>`<option value="${kind}">${esc(INSTITUTION_SKILLS[kind].label)}</option>`).join('')+'</optgroup>'}
