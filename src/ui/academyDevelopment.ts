import { localeTag } from '../i18n'
import {ACADEMY_RULES, COMMANDERS, currentBehavior, type BehaviorVersion, type CommanderId} from '../game/academy/domain'
import {comparableBattleGroups,type ComparisonObservation} from '../game/academy/comparison'
import {getMapDefinition,isMapId} from '../core/maps/catalog'
import {lessonFieldEvidence} from '../game/academy/career'
import type {AcademyResponse} from '../game/academy/store'
import {type TacticalMode,type TacticalMemory,type TacticalPlan} from '../game/tactics/domain'
import {INSTITUTION_SKILLS} from './institutionWorkControls'
import type {AcademyVisualTrace} from '../game/academy/visual-trace'
import {escapeHtml as esc} from './commandUi'

/** The operational projection is authoritative about applicability. A historical
 * acceptance or an initial version zero must never become a progress badge. */
export function acceptedCommanderVersion(response:AcademyResponse,id:CommanderId):BehaviorVersion|undefined {
 const saved=currentBehavior(response.state.commanders[id]?.versions.exam),runtime=response.operational.profiles[id]?.exam
 return saved&&saved.version>0&&saved.applicable===true&&runtime?.version===saved.version&&runtime.applicable===true&&!runtime.revokedAt&&runtime.rulesVersion===ACADEMY_RULES&&runtime.verification.rulesVersion===ACADEMY_RULES&&runtime.verification.defenseRules===2&&runtime.verification.accepted?saved:undefined
}
export function commanderDevelopment(response:AcademyResponse,mode:TacticalMode){
 return COMMANDERS.map(commander=>{
  const accepted=acceptedCommanderVersion(response,commander.id)
  const plans=(response.operational.tacticalPlans??[]).filter(p=>p.commander===commander.id&&p.mode===mode&&p.status==='assigned').sort((a,b)=>Number(b.mapId==='any')-Number(a.mapId==='any')||a.mapId.localeCompare(b.mapId))
  const plan=plans.find(p=>p.mapId==='any')??plans[0],planVerification=verifiedPlan(plan),pending=response.state.jobs.filter(j=>j.commander===commander.id&&['pending','running'].includes(j.state))
  const tacticalPending=response.tacticalPending?.filter(p=>p.commander===commander.id&&p.mode===mode).reduce((sum,p)=>sum+p.count,0)
  const specializations=accepted?[...new Set(accepted.lessonIds.flatMap(id=>{const lesson=response.state.lessons.find(l=>l.id===id);return lesson?[lesson.assignment?.objective??INSTITUTION_SKILLS[lesson.kind]?.label??'Проверенное изменение']:[]}))]:[]
  return {...commander,accepted,plan,plans,planVerification,pending,tacticalPending,specializations}
 })
}
export function commandersMarkup(response:AcademyResponse,mode:TacticalMode){
 return `<section aria-label="Командиры"><h2>18 комбатов</h2><div class="tc-commanders">${commanderDevelopment(response,mode).map(c=>`<article><details data-disclosure="commander-${c.id}" class="tc-roster-entry"><summary><span class="ac-eyebrow">${c.faction==='friendly'?'Своя сторона':'Соперники'}</span><h3>${esc(c.name)}</h3></summary><div class="tc-roster-detail">${c.plans.length?c.plans.map(commanderPlanMarkup).join(''):'<p>Назначенная схема ещё не загружена</p>'}<p>${c.accepted?`Проверка отдельных навыков: подтверждённая версия ${c.accepted.version}`:'Применимой проверенной версии отдельных навыков пока нет.'}</p><p class="ac-caption">${c.specializations.length?`Подтверждённые навыки: ${esc(c.specializations.slice(0,2).join('; '))}`:'Подтверждённая специализация пока не установлена.'}</p><p>Незавершённые проверки навыков: ${c.pending.length}</p><p>Незавершённые проверки схем в этом режиме: ${c.tacticalPending??'сводка ещё не загружена'}</p><div class="tc-main-actions">${c.plans.length?'':`<button data-commander-card="${c.id}" data-commander-section="plan">Тактика</button>`}<button data-commander-card="${c.id}" data-commander-section="dossier">Результаты</button></div></div></details></article>`).join('')}</div></section>`
}
function commanderPlanMarkup(plan:TacticalPlan){
 const proof=verifiedPlan(plan),map=plan.mapId==='any'?'Общий план':isMapId(plan.mapId)?getMapDefinition(plan.mapId).name:'Карта из сохранённой схемы'
 return `<div><p><strong>${esc(plan.name)}</strong> · редакция ${plan.version}</p><p class="ac-caption">${esc(map)}</p>${proof?`<p>Схема прошла проверку: ${proof.scope==='brigade_sector'?'район обороны под приказом комбрига':'самостоятельный Комбат'}.</p>`:'<p class="ac-caption">Назначение схемы само по себе не подтверждает улучшение.</p>'}<button data-commander-card="${plan.commander}" data-commander-section="plan" data-commander-map="${esc(plan.mapId)}">Тактика · ${esc(map)}</button></div>`
}

export function playerDevelopment(response:AcademyResponse){
 const state=response.state,personal=[...new Map((state.playerTrainingEvidence??[]).map(e=>[`${e.reportSource}:${e.reportId}`,e])).values()].sort((a,b)=>b.at-a.at)
 const accepted=COMMANDERS.flatMap(c=>{const version=acceptedCommanderVersion(response,c.id);return version?[{commander:c.id,version}]:[]})
 const checks=accepted.flatMap(({commander,version})=>version.lessonIds.map(id=>lessonFieldEvidence(state,commander,id)))
 const applied=accepted.filter(({commander,version})=>(state.careerEvents??[]).some(e=>e.commander===commander&&e.kind==='battle'&&e.at>version.at&&e.behaviorProvenance?.version===version.version&&e.behaviorProvenance.rulesVersion===version.rulesVersion&&e.behaviorProvenance.baselineFingerprint===version.baseline&&!e.behaviorProvenance.projected&&!e.behaviorProvenance.mixed&&(version.tacticalFingerprint===undefined||e.behaviorProvenance.tacticalFingerprint===version.tacticalFingerprint)))
 const personalComparison=comparableBattleGroups(personal),subordinateComparisons=COMMANDERS.flatMap(c=>comparableBattleGroups((state.careerEvents??[]).filter(e=>e.commander===c.id&&e.kind==='battle')).groups.map(g=>({...g,commanderName:c.name})))
 return {personal,personalComparison,subordinateComparisons,verifiedSchemes:(response.operational.tacticalPlans??[]).filter(p=>p.status==='assigned'&&verifiedPlan(p)).length,accepted:accepted.length,applied:applied.length,observedSkills:checks.filter(c=>c.observed).length,pending:state.jobs.filter(j=>['pending','running'].includes(j.state)).length,tacticalPending:response.tacticalPending?.reduce((sum,p)=>sum+p.count,0)}
}
export function playerDevelopmentMarkup(response:AcademyResponse){
 const p=playerDevelopment(response)
 return `<details class="tc-player-development" data-disclosure="development"><summary>Ваше развитие · личное мастерство и подчинённые</summary><div class="tc-development-columns"><article><h3>Личное мастерство</h3><p>Сохранённые наблюдения по вашим боям: <strong>${p.personal.length}</strong></p>${p.personal.length?`<ul>${p.personal.slice(0,3).map(e=>`<li><strong>${esc(e.title)}</strong>${e.facts.map(f=>`<p>${esc(f)}</p>`).join('')}<button data-development-report="${esc(e.reportId)}" data-report-source="${e.reportSource}">Открыть разбор</button></li>`).join('')}</ul>`:'<p>После разбора собственного боя здесь появятся конкретные наблюдения.</p>'}${comparisonMarkup(p.personalComparison.groups)}<p class="ac-caption">${p.personalComparison.unavailable?`Недостаточно контекста или измерений у ${p.personalComparison.unavailable} записей. `:''}Сравнение относится к загруженной истории; старые записи без правил и условий не считаются сопоставимыми.</p></article><article><h3>Развитие подчинённых</h3><dl><dt>Назначенные проверенные схемы</dt><dd>${p.verifiedSchemes}</dd><dt>Командиры с применимым проверенным профилем поведения</dt><dd>${p.accepted} из 18</dd><dt>Командиры с этой версией в последующих боях</dt><dd>${p.applied}</dd><dt>Навыки с зафиксированными наблюдениями в бою</dt><dd>${p.observedSkills}</dd><dt>Незавершённые проверки навыков</dt><dd>${p.pending}</dd><dt>Незавершённые проверки схем</dt><dd>${p.tacticalPending??'Сводка ещё не загружена'}</dd></dl>${comparisonMarkup(p.subordinateComparisons)}<p class="ac-caption">Использование версии и улучшение результата — разные факты. Кампания, звания и награды учитываются отдельно; автономные испытания не добавляют вам побед или боевой силы.</p></article></div></details>`
}

export interface DevelopmentTaskView {
 executionCheck?:{reasonCode:string;reason:string;matchId?:string;at?:number;mode?:string;mapId?:string};
 taskId:string;commanderId:string;sourceInstitution:string;sourceMode?:string;sourceMatchId?:string|null;sourceReplayRef?:string|null;sourceReportSource?:string;
 status:string;objective:string;requiredAction:string;successCriterion:string;blockReason?:string|null;attempts?:number;
 verificationResult?:{defenseRules?:0|1|2;accepted:boolean;pairs:number;reason:string;rulesVersion:string}|null;appliedVersionId?:string|null;
 proposedChange?:{version?:number};observation?:{matchId:string;eventId:string;versionId:string;reportSource?:string;sector?:number;tactic?:{version:number;seconds:number}};
 createdAt:number;updatedAt:number
}
export interface DevelopmentPage {available?:boolean;tasks:DevelopmentTaskView[];next:string|null}
const statuses:Record<string,string>={created:'Поставлено',analyzing:'Разбирается',testing:'Проверяется',verified:'Проверено',applied:'Назначено для боя',observed:'Есть наблюдение в бою',completed:'Завершено с доказательством',rejected:'Отклонено',blocked:'Приостановлено',cancelled:'Отменено'}
function confirmedObservation(task:DevelopmentTaskView){
 const o=task.observation
 return ['applied','observed','completed'].includes(task.status)&&task.verificationResult?.rulesVersion===ACADEMY_RULES&&task.verificationResult.defenseRules===2&&task.verificationResult.accepted&&o?.versionId===task.appliedVersionId&&o?.matchId&&o.eventId?o:undefined
}
function confirmedExecution(task:DevelopmentTaskView){
 const o=confirmedObservation(task),tactic=o?.tactic
 return tactic&&Number.isSafeInteger(tactic.version)&&tactic.version>0&&tactic.version===task.proposedChange?.version&&Number.isFinite(tactic.seconds)&&tactic.seconds>=0?o:undefined
}
type DevelopmentEvidenceLink={kind:'report';id:string;source:'reports'|'enemy-reports';seconds?:number;sector?:number}|{kind:'championship';seasonId:string;matchIndex:number;seconds?:number}
function evidenceLink(id:string|null|undefined,source:string|undefined,seconds?:number,sector?:number):DevelopmentEvidenceLink|undefined{
 if(typeof id!=='string'||!id.trim()||id.length>512)return
 const seek=typeof seconds==='number'&&Number.isFinite(seconds)&&seconds>=0?{seconds}:{}
 if(source==='reports'||source==='enemy-reports')return {kind:'report',id,source,...seek,...(Number.isInteger(sector)&&sector!>=0&&sector!<9?{sector}:{})}
 if(source==='championship'||(!source&&id.startsWith('tournament:'))){
  const match=id.replace(/^tournament:/,'').match(/^(.+):(\d+)$/)
  if(match&&Number.isSafeInteger(Number(match[2])))return {kind:'championship',seasonId:match[1],matchIndex:Number(match[2]),...seek}
 }
 return undefined
}
/** A report id alone cannot identify its collection. Do not redirect old
 * receipts to a different battle merely because its mode looks compatible. */
export function developmentTaskEvidence(task:DevelopmentTaskView){
 const observation=confirmedObservation(task),execution=confirmedExecution(task)
 return {source:evidenceLink(task.sourceMatchId,task.sourceReportSource),observation:observation&&(!observation.tactic||execution)?evidenceLink(observation.matchId,observation.reportSource,execution?.tactic?.seconds,observation.sector):undefined}
}
function evidenceMarkup(task:DevelopmentTaskView){
 const links=developmentTaskEvidence(task)
 const button=(link:DevelopmentEvidenceLink,label:string)=>`<button class="ac-button" ${link.kind==='report'?`data-development-report="${esc(link.id)}" data-report-source="${link.source}"${link.sector!==undefined?` data-replay-sector="${link.sector}"`:''}`:`data-development-tournament="${esc(link.seasonId)}" data-development-match="${link.matchIndex}"`}${link.seconds!==undefined?` data-replay-seconds="${link.seconds}"`:''}>${label}</button>`
 return `<div class="tc-main-actions">${links.source?button(links.source,'Исходный бой'):''}${links.observation?button(links.observation,links.observation.seconds!==undefined?'Посмотреть исполнение в бою':'Бой с подтверждённым наблюдением'):''}</div>${task.observation&&!links.observation&&confirmedObservation(task)&&!task.observation.reportSource?'<p class="ac-caption">Наблюдение сохранено; точная ссылка на исходный архив пока не восстановлена.</p>':''}`
}
export function developmentExecutionLabel(task:DevelopmentTaskView){
 const tactic=confirmedExecution(task)?.tactic
 if(tactic){
  const clock=Math.floor(tactic.seconds/60)+':'+String(Math.floor(tactic.seconds%60)).padStart(2,'0')
  return `Исполнение редакции ${tactic.version} подтверждено сохранённым приказом в бою · ${clock}. Сам факт исполнения не доказывает улучшения результата.`
 }
 if(task.executionCheck)return task.executionCheck.reason
 return task.status==='applied'?'Изменение назначено. Наблюдение его исполнения в реальном бою ещё требуется.':task.status==='verified'?'Испытание пройдено; назначение и исполнение отслеживаются отдельно.':''
}
export function developmentTasksMarkup(page:DevelopmentPage|undefined,error='',loading=false){
 if(error)return `<section class="tc-learning"><h2>Задачи развития</h2><p role="status">${esc(error)}</p><button data-development-refresh>Повторить загрузку</button></section>`
 if(page?.available===false)return `<section class="tc-learning"><h2>Задачи развития</h2><p>Реестр ещё не готов. Сохранённые проверки и разборы показаны ниже.</p></section>`
 if(!page)return `<section class="tc-learning"><h2>Задачи развития</h2><p>${loading?'Загружаем сохранённые задачи…':'Реестр ещё не загружен.'}</p></section>`
 return `<section class="tc-learning" aria-label="Задачи развития"><h2>Задачи развития</h2><p class="ac-caption">Поставлено → проверяется → проверено → назначено → наблюдение в бою. Закрытое расследование само по себе не закрывает исправление.</p>${page.tasks.length?page.tasks.map(task=>`<article><header><strong>${esc(task.objective)}</strong><span>${esc(statuses[task.status]??'Статус уточняется')}</span></header><dl><dt>Что изменить</dt><dd>${esc(task.requiredAction)}</dd><dt>Как проверить</dt><dd>${esc(task.successCriterion)}</dd></dl>${task.blockReason?`<p>${esc(task.blockReason)}</p>`:''}${task.verificationResult?`<p><strong>${task.verificationResult.rulesVersion!==ACADEMY_RULES||task.verificationResult.defenseRules!==2?'Историческая проверка · применимость требует нового испытания':task.verificationResult.accepted?'Проверка принята':'Проверка не принята'}</strong> · ${task.verificationResult.pairs} пар. ${esc(task.verificationResult.reason)}</p>`:''}<p class="ac-caption">${esc(developmentExecutionLabel(task))}</p>${evidenceMarkup(task)}</article>`).join(''):'<p>Задач для выбранного командира пока нет.</p>'}${page.next?'<button data-development-more>Более ранние задачи</button>':''}</section>`
}

export interface TacticalCandidateView {labPairs?:number;labImproved?:number;mapId?:string;sourceMatchId?:string|null;variant?:'before'|'after'|null;seconds?:number|null;id:string;status:string;baseVersion:number;candidateName:string;pairs:number;totalPairs:number;reason?:string|null;scope?:string;recheckStatus?:'queued'|'testing'|'verified'|'rolled_back'|'retained'|'blocked';recheckReason?:string;createdAt:number;updatedAt:number;appliedVersion?:number|null}
function candidateOrigin(c:TacticalCandidateView){
 const labels:string[]=[]
 if(c.labPairs===8)labels.push('Предварительная проверка на сохранённом профиле пройдена в 8 парах')
 if(c.mapId==='any')labels.push('Все карты')
 else if(c.mapId&&isMapId(c.mapId))labels.push(getMapDefinition(c.mapId).name)
 const match=c.sourceMatchId?.match(/^tournament:[^ ]+:(\d+)$/)
 if(match)labels.push('Матч чемпионата №'+(Number(match[1])+1))
 return labels.length?'<p class="ac-caption">'+esc(labels.join(' · '))+'</p>':''
}
function currentTrialLabel(c:TacticalCandidateView){
 if(c.status!=='testing'||!c.variant||typeof c.seconds!=='number'||!Number.isFinite(c.seconds))return ''
 const clock=Math.floor(c.seconds/60)+':'+String(Math.floor(c.seconds%60)).padStart(2,'0')
 return '<p class="ac-caption">Пара '+(c.pairs+1)+' · '+(c.variant==='before'?'исходная тактика':'предложенная тактика')+' · '+clock+' игрового времени</p>'
}
export function tacticalCandidatesMarkup(candidates:TacticalCandidateView[]=[]){
 const labels:Record<string,string>={queued:'Ожидает проверки',testing:'Сравнивается с действующей схемой',verified:'Проверка пройдена',applied:'Проверено и назначено',rejected:'Отклонено',blocked:'Приостановлено'}
 return candidates.length?`<section class="tc-learning" aria-label="Проверки схем"><h2>Проверки предложенных схем</h2>${candidates.map(c=>`<article><h3>${esc(c.candidateName)}</h3>${candidateOrigin(c)}<p><strong>${esc(c.recheckStatus==='rolled_back'?'Назначение отменено после повторной проверки':labels[c.status]??'Статус уточняется')}</strong> · ${c.pairs} / ${c.totalPairs} пар</p>${currentTrialLabel(c)}<p>${esc(tacticalReason(c.reason??'Предложение сохранено и ожидает первого вычислительного шага.'))}</p>${c.scope&&c.scope!=='battalion'?'<p class="ac-caption">Проверяется один район обороны под приказом комбрига. Это не проверка всей бригады.</p>':''}${c.pairs>0?`<label>Контрольная пара<select data-candidate-pair>${Array.from({length:c.pairs},(_,i)=>`<option value="${i}">Пара ${i+1}</option>`).join('')}</select></label><button class="ac-button" data-candidate-evidence="${esc(c.id)}">Сравнить запись и решения</button>`:''}${c.recheckReason?`<p>Повторная проверка: ${esc(tacticalReason(c.recheckReason))}</p>`:''}${c.recheckStatus==='rolled_back'?'<p>После проверки восстановлена предыдущая схема. Исходная проверка сохранена в истории.</p>':c.recheckStatus==='retained'?'<p>Повторная проверка завершена; оснований для автоматического отката не установлено.</p>':''}${c.appliedVersion?`<p>${c.recheckStatus==='rolled_back'?'Ранее назначалась':'Назначена'} редакция ${c.appliedVersion}. Наблюдение в реальном бою учитывается отдельно.</p>`:'<p class="ac-caption">Предложение само по себе не заменяет действующую схему.</p>'}</article>`).join('')}<button class="ac-button" data-work>Продолжить проверку</button></section>`:''
}

export interface CandidateEvidence {beforeVisual?:AcademyVisualTrace;afterVisual?:AcademyVisualTrace;beforeExecution?:TacticalMemory;afterExecution?:TacticalMemory;reason:string;pairs:number;totalPairs:number;scope?:string;index:number;holdout:boolean}
export function candidateVisualChoices(evidence:CandidateEvidence){
 return (['before','after'] as const).flatMap(side=>{
  const trace=evidence[`${side}Visual`],execution=evidence[`${side}Execution`]
  if(!trace||(!trace.frames.length&&!(trace.ref&&trace.chunks)))return []
  return [{label:`Пара ${evidence.index+1}${evidence.holdout?' · независимый контроль':''} · ${side==='before'?'прежняя схема':'предложенная схема'}`,trace,summary:`${evidence.scope==='brigade_sector'?'Район обороны под приказом комбрига.':'Самостоятельный бой Комбат.'} ${tacticalReason(evidence.reason)}${execution?.dropped?` Сохранены последние решения; более ранних записей не показано: ${execution.dropped}.`:''} Принятый приказ и достигнутая цель показаны раздельно.`,decisions:execution?.events??[]}]
 })
}

function verifiedPlan(plan:TacticalPlan|undefined){
 const proof=(plan as (TacticalPlan&{verification?:{candidateId:string;accepted:boolean;at:number;rulesVersion:string;scope:string}})|undefined)?.verification
 return proof?.candidateId&&proof.accepted===true&&proof.rulesVersion===ACADEMY_RULES&&proof.defenseRules===2?proof:undefined
}

function comparisonMarkup(groups:Array<ReturnType<typeof comparableBattleGroups>['groups'][number]&{commanderName?:string}>):string{
 if(!groups.length)return '<p class="ac-caption">Для сопоставления нужны хотя бы четыре завершённых боя с одинаковыми сохранёнными картой, правилами, стороной, сложностью и соперником. Пока такой группы нет.</p>'
 const link=(event:ComparisonObservation)=>event.reportId&&event.reportSource?`<button class="ac-button" data-development-report="${esc(event.reportId)}" data-report-source="${event.reportSource}">Бой ${new Date(event.at).toLocaleDateString(localeTag())}</button>`:''
 return `<div class="tc-comparisons">${groups.slice(0,3).map(g=>`<details><summary>${g.commanderName?esc(g.commanderName)+' · ':''}${esc(isMapId(g.context.mapId)?getMapDefinition(g.context.mapId).name:'Карта из отчёта')} · ${g.context.side==='blue'?'синие':'красные'}</summary><p>Одинаковые сохранённые правила, карта, сторона, сложность и соперник${g.context.opponentId==='account-player'?' — игрок этого аккаунта':''}.</p><table><thead><tr><th>Наблюдение</th><th>Раньше</th><th>Позже</th></tr></thead><tbody><tr><th>Боёв</th><td>${g.before.count}</td><td>${g.after.count}</td></tr><tr><th>Побед</th><td>${g.before.wins}</td><td>${g.after.wins}</td></tr><tr><th>Средние потери</th><td>${g.before.losses.toFixed(1)}</td><td>${g.after.losses.toFixed(1)}</td></tr></tbody></table><p class="ac-caption">Это наблюдаемое различие, не доказательство причины или роста мастерства. Решения игрока и случайные начальные условия могли меняться.</p><div>${[...g.before.events,...g.after.events].slice(-4).map(link).join('')}</div></details>`).join('')}</div>`
}

/** Keep the saved thresholds, but present verifier identifiers as player terms. */
function tacticalReason(reason:string):string{
 const labels:Record<string,string>={completed_pairs:'завершённые пары',fixture_identity:'совпадение условий',wins:'победы',defeats:'поражения',gun_losses:'потери орудия',execution_errors:'ошибки исполнения',comparable_losses:'потери при одинаковом исходе',comparable_victory_seconds:'время победы при одинаковом исходе',finite_metrics:'корректность измерений',execution_observed:'подтверждённое исполнение ветви',terminal_evidence:'завершение боя по правилам',holdout_pairs:'независимые пары',improved_pairs:'пары с улучшением',side_improvement:'улучшение за эту сторону'}
 return reason.replace(/(?:training|holdout):\d+/g,s=>`${s.startsWith('holdout')?'Независимая':'Учебная'} пара ${Number(s.split(':')[1])+1}`).replace(/\b(suite|holdout|blue|red)\//g,(_,scope:string)=>({suite:'Вся проверка',holdout:'Независимый контроль',blue:'Синие',red:'Красные'}[scope]+' / ')).replace(/\b[a-z_]+\b/g,s=>labels[s]??({lte:'не больше',gte:'не меньше',eq:'равно'}[s]??s))
}
