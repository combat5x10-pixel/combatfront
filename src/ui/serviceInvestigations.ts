import { localeTag } from '../i18n'
import { auth } from '../firebase/config'
import { escapeHtml, formatBattleDate, formatDuration, pluralRu } from './commandUi'
import { withRequestDeadline } from '../game/requestDeadline'
import { fetchApiResponse, readApiJson } from '../game/apiRequest'
import { readEnemyReport } from '../game/enemy/reports'
import { syncCommanderExperience } from '../game/enemy/experience-sync'
import { readStaffReport } from '../game/brigade/report-access'
import { saveStaffReport } from '../game/brigade/reports'
import { pendingReportCount } from '../game/reportDelivery'
import {pendingReportEntries,type PendingReport} from '../game/reportOutbox'
import { runServiceReviewSync, serviceReportKey, serviceRequestError, type ServiceReviewState } from './serviceReviewSync'
import { SERVICE_CASE_STATUS_LABELS, serviceReviewSubjects, type ServiceCase, type ServiceCaseEvidence, type ServiceCaseFinding, type ServiceReviewSubject } from '../../shared/service-investigations.mjs'
import { serviceCaseSelection } from './serviceCaseRoute'
import { commanderName } from '../game/academy/domain'
import './serviceInvestigations.css'

type CaseView = ServiceCase & { version: number }
export type ServiceReportOption = { id: string; mode: 'battalion' | 'brigade'; source?: 'enemy' | 'staff'; unavailable?: boolean; reviewState?: ServiceReviewState; reviewError?: string; title: string; finishedAt: number; hasAnalysis: boolean; subjects?: ServiceReviewSubject[]; reviewReady?: boolean; outcome?: 'victory' | 'defeat' | 'draw' | 'abandoned' | null }
type ReportOption = ServiceReportOption
type CaseList = { syncPending?: boolean; syncProcessed?: number; cases: CaseView[]; reports: ReportOption[]; total?: number; openCount?: number; closedCount?: number; reportTotal?: number; offset?: number; reportOffset?: number; nextOffset?: number | null; reportNextOffset?: number | null }
/** Visible only inside the player's materials panel; permanent failures are
 * preserved with support diagnostics, not promised another identical retry. */
export function pendingReportDeliveryMarkup(entries:PendingReport[]):string{
 const retryable=entries.filter(e=>e.failure?.retryable!==false),stopped=entries.filter(e=>e.failure?.retryable===false)
 return `${retryable.length?`<p>Ожидают отправки: ${retryable.length}. Повторим доступные попытки при обновлении.</p>`:''}${stopped.length?`<p>Отправка остановлена для ${stopped.length} отчётов. Материалы сохранены на устройстве; требуется исправить причину отказа.</p>${stopped.map(e=>`<details class="service-materials"><summary>${escapeHtml(e.report.title||'Сохранённый бой')} · причина отказа</summary><p>${escapeHtml(e.failure!.message)}</p>${e.failure!.field?`<p>Поле: <code>${escapeHtml(e.failure!.field!)}</code></p>`:''}${e.failure!.requestId?`<p>Номер запроса для диагностики: <code>${escapeHtml(e.failure!.requestId!)}</code></p>`:''}</details>`).join('')}`:''}`
}
const outcomeNames = { victory: 'Победа', defeat: 'Поражение', draw: 'Ничья', abandoned: 'Бой прерван' }
const findingLabels = { supported: 'Есть подтверждение', contradicted: 'Есть противоречия', insufficient: 'Нужны сведения' }
const modeName = (mode: string) => mode === 'brigade' ? 'Комбриг' : mode === 'training' ? 'Учебный' : 'Комбат'
const isLegacy = (item: CaseView) => item.status === 'archived_legacy' || !item.subject
const isClosed = (item: CaseView) => item.status === 'closed_no_violation' || item.status === 'closed_training_required' || isLegacy(item)
const statusName = (item: CaseView) => isLegacy(item) ? 'Прежний формат' : item.status === 'closed_training_required' ? 'Разбор завершён · контроль обучения' : isClosed(item) ? 'Завершена' : item.status === 'awaiting_explanation' ? 'Ожидает пояснения' : item.status === 'review_open' ? item.explanations.length ? 'Пояснение получено' : 'В работе' : SERVICE_CASE_STATUS_LABELS[item.status]

const correctiveStatus = {pending:'Ожидает передачи в Академию',queued:'Академия получила: испытания в очереди',monitoring:'Навык проверен · ВСП наблюдает следующие бои',verified:'Условие выполнено: испытания и последующие бои',rejected:'Условие не выполнено · требуется отработка'}
export function serviceResolutionMarkup(item: ServiceCase): string {
  const account = item.commanderAccount, inquiry = item.commanderInquiry, tasks = item.correctiveTasks ?? []
  const assessment = item.supplementalReview?.controllerAssessment ?? item.resolution?.controllerAssessment
  const labels = {recorded:'Подтверждено журналом',statement:'Архивное заявление',unknown:'Не установлено',acknowledged:'Условие зафиксировано'}
  const difficulty = (value: string | null | undefined) => ({basic:'Лёгкая',tactical:'Тактическая',adaptive:'Адаптивная',exam:'Экзамен'}[value ?? ''] ?? 'Сложность уточняется')
  const conclusion = item.resolution?.factualConclusion
  const finalSummary = conclusion === 'order_breach_supported' ? `${item.subject?.consequence ?? ''} Подтверждено неисполнение конкретного принятого и выполнимого приказа. ВСП передаёт условие исправления Академии и контролирует следующие бои.`
    : conclusion === 'no_violation' ? 'Проверяемый приказ выполнен либо его исполнение было объективно недоступно. Нарушение не установлено; обязательное исправление не назначено.'
    : conclusion === 'insufficient_evidence' ? `${item.subject?.consequence ?? ''} Для вывода о нарушении данных недостаточно. Академия проверит конкретный навык; ВСП сверит применение изменения в следующих боях.`
    : item.resolution?.reason && item.resolution.reason.length < 700 ? item.resolution.reason
    : item.resolution ? `${item.subject?.consequence ?? ''} ${item.resolution.kind === 'no_violation_established' ? 'Нарушение не установлено.' : 'Нарушение и личная вина не установлены. Назначена корректирующая подготовка; результат проверяется отдельно.'}` : ''
  return `${inquiry ? `<section class="service-inquiry"><h3 class="service-section-title">ВСП → ${escapeHtml(commanderName(inquiry.commanderId))}</h3><p class="service-inquiry-meta">${escapeHtml(difficulty(inquiry.difficulty))} · район комбата · запрос ${escapeHtml(formatBattleDate(inquiry.requestedAt))}</p><strong>${inquiry.state === 'answered' ? 'Аудит контроллера получен' : inquiry.state === 'error' ? 'Ответ пока не получен' : inquiry.state === 'pending' ? 'Ожидается отправка запроса' : 'Запрос направлен комбату'}</strong>${inquiry.error ? `<p class="service-review-error">${escapeHtml(inquiry.error)} Повтор запроса сохраняет того же адресата и материалы.</p>` : ''}${inquiry.response ? `<p class="service-muted">${escapeHtml(inquiry.response.limitation)}</p><details class="service-materials"><summary>Вопросы ВСП и аудит контроллера <span aria-hidden="true">⌄</span></summary><div>${inquiry.questions.map(question => { const answer = inquiry.response!.answers.find(row => row.questionId === question.id); return `<article class="service-inquiry-answer"><h4>${escapeHtml(question.text)}</h4>${answer ? `<span class="service-answer-status ${answer.status}">${labels[answer.status]}</span><p>${escapeHtml(answer.text)}</p>` : '<p>Ответ не получен.</p>'}</article>` }).join('')}</div></details>` : '<p>Получение и сопоставление ответа — отдельный этап. До него разбор не завершается.</p>'}</section>` : ''}
    ${item.resolution ? `<section class="service-resolution"><h3 class="service-section-title">Заключение ВСП</h3><p>${escapeHtml(finalSummary)}</p>${assessment?.findings.length ? `<h4>Что подтверждено записью</h4><ul class="service-checks">${assessment.findings.map(finding => `<li>${escapeHtml(finding.claim)}</li>`).join('')}</ul>` : ''}${item.supplementalReview ? `<p class="service-muted">${escapeHtml(formatBattleDate(item.supplementalReview.at))}: ${escapeHtml(item.supplementalReview.summary)}</p>` : ''}</section>` : ''}
    ${tasks.length ? `<section class="service-corrective-tasks"><h3 class="service-section-title">Что должен изменить комбат</h3>${tasks.map(task => `<article class="service-duty"><span class="service-inquiry-meta">${escapeHtml(commanderName(task.obligation?.commanderId ?? (task.commanderTarget ? `${task.commanderTarget.faction}:${task.commanderTarget.officer}` : undefined)))} · ${escapeHtml(difficulty(task.difficulty))}</span><strong>${escapeHtml(correctiveStatus[task.status])}</strong><p>${escapeHtml(task.obligation?.instruction ?? task.summary)}</p>${task.obligation?.acknowledgedAt ? `<p class="service-muted">Условие для комбата зафиксировано ${escapeHtml(formatBattleDate(task.obligation.acknowledgedAt))}. ${task.status === 'verified' ? 'Условие подтверждено в последующих боях.' : task.status === 'monitoring' ? 'Академия подтвердила навык; ВСП ждёт его применения в бою.' : 'Условие исправления ещё не выполнено.'}</p>` : ''}${task.resultReason ? `<p>${escapeHtml(task.resultReason)}</p>` : ''}${task.academyReport ? `<p class="service-muted">Доклад Академии: ${escapeHtml(commanderName(task.academyReport.commander))} · ${escapeHtml(difficulty(task.academyReport.difficulty))} · принято ${escapeHtml(formatBattleDate(task.academyReport.acceptedAt))}. Проверяется этот личный навык.</p>` : ''}${task.monitoring?.observations.length ? `<details class="service-materials"><summary>Применение в следующих боях <span aria-hidden="true">⌄</span></summary><ul class="service-checks">${task.monitoring.observations.map(row => `<li>${escapeHtml(formatBattleDate(row.at))}: ${row.recurrence ? 'ошибка повторилась' : 'нужное действие подтверждено'}. ${escapeHtml(row.reason)}</li>`).join('')}</ul></details>` : ''}<details class="service-materials"><summary>Как проверяется исполнение <span aria-hidden="true">⌄</span></summary><ul class="service-checks">${task.acceptanceCriteria.map(criterion => `<li>${escapeHtml(criterion)}</li>`).join('')}</ul></details>${task.accountabilityHistory?.length ? `<details class="service-materials"><summary>Предыдущие этапы контроля <span aria-hidden="true">⌄</span></summary><ul class="service-checks">${task.accountabilityHistory.slice(-6).map(stage => `<li>${escapeHtml(formatBattleDate(stage.at))}: ${escapeHtml(correctiveStatus[stage.status])}. ${escapeHtml(stage.resultReason ?? 'Сохранён прежний этап; актуальное условие показано выше.')}</li>`).join('')}</ul></details>` : ''}</article>`).join('')}</section>` : ''}
    ${account ? `<details class="service-materials service-commander-account"><summary>${account.actualStatementAvailable ? 'Архивные пояснения и наблюдения' : 'Исходные наблюдения журнала'} <span aria-hidden="true">⌄</span></summary><div><p>${escapeHtml(account.limitation)}</p>${account.statements?.map(statement => `<article><h4>Архивный ответ комбата · ${escapeHtml(formatBattleDate(statement.at))}</h4><p>${escapeHtml(statement.text)}${statement.truncated ? '…' : ''}</p></article>`).join('') ?? ''}<ul class="service-checks">${account.observations.map(row => `<li>${escapeHtml(row.text)}</li>`).join('')}</ul></div></details>` : ''}
    ${item.resolution?.reviewedStatements?.length || item.resolution?.unresolvedChecks?.length ? `<details class="service-materials"><summary>Пояснения и оставшиеся вопросы <span aria-hidden="true">⌄</span></summary><div>${item.resolution.reviewedStatements?.map(statement => `<article><h4>${statement.source === 'player_statement' ? 'Позиция игрока' : 'Архивное пояснение ИИ-комбата'}</h4><p>«${escapeHtml(statement.excerpt)}${statement.truncated ? '…' : ''}»</p><p>${escapeHtml(statement.reason)}</p></article>`).join('') ?? ''}${item.resolution.unresolvedChecks?.length ? `<h4>Что осталось неустановленным</h4><ul class="service-checks">${item.resolution.unresolvedChecks.map(check => `<li>${escapeHtml(check)}</li>`).join('')}</ul>` : ''}</div></details>` : ''}`
}

/** Only a specific, available subject can become a case; a report by itself cannot. */
export function serviceSubjectSelection(reports: ReportOption[], reportIndex: number, subjectId: string): { report: ReportOption; subject: ServiceReviewSubject } | null {
  const report = reports[reportIndex]
  if (!report?.reviewReady) return null
  const subject = report.subjects?.find(item => item.id === subjectId)
  return subject ? { report, subject } : null
}

export function serviceReportOptionsMarkup(reports: ReportOption[], busy: boolean): string {
  const eligible = reports.map((report, index) => ({ report, index })).filter(({ report }) => report.reviewReady && report.subjects?.length)
  const cleared = reports.filter(report => report.reviewReady && !report.subjects?.length).length
  const pending = reports.filter(report => !report.reviewReady)
  const reportMeta = (report: ReportOption) => `<div class="service-report-meta"><span>${modeName(report.mode)}</span>${report.outcome ? `<span class="service-outcome ${report.outcome}">${outcomeNames[report.outcome]}</span>` : ''}<time>${formatBattleDate(report.finishedAt)}</time></div>`
  const pendingLabel = (report: ReportOption) => report.reviewState === 'processing' ? 'Служба анализирует запись…' : report.reviewState === 'error' ? report.reviewError || 'Не удалось загрузить запись. Повторите попытку.' : report.reviewState === 'unavailable' ? 'Недостаточно записи для проверки. Основания пока не установлены; это не заключение об их отсутствии.' : 'Ожидает автоматического анализа.'
  return `<div class="service-report-options">${eligible.map(({ report, index }) => `<article class="service-report-group">${reportMeta(report)}<h4>${escapeHtml(report.title || 'Завершённый бой')}</h4>${report.subjects!.map(subject => `<button type="button" class="service-subject-option" data-service-report="${index}" data-service-subject="${escapeHtml(subject.id)}" ${busy ? 'disabled' : ''}><strong>${escapeHtml(subject.title)}</strong><span>${escapeHtml(subject.consequence)}</span><span class="service-subject-link">Перейти к делу службы <span aria-hidden="true">›</span></span></button>`).join('')}</article>`).join('')}</div>
    ${!eligible.length ? `<div class="profile-panel-empty"><h3>${pending.length ? 'Проверка материалов не завершена' : cleared ? 'В разобранных боях оснований нет' : 'Материалы боёв пока не получены'}</h3><p>${pending.length ? `По ${pending.length} ${pluralRu(pending.length, 'бою ещё нет заключения', 'боям ещё нет заключения', 'боям ещё нет заключения')}. Служба получает и анализирует записи автоматически.` : cleared ? `В ${cleared} ${pluralRu(cleared, 'разобранном бою', 'разобранных боях', 'разобранных боях')} не обнаружено событий, требующих служебной проверки.` : 'После сохранения боя служба проверит его запись и при наличии конкретного эпизода запросит ваше пояснение.'}</p></div>` : ''}
    ${cleared && (eligible.length || pending.length) ? `<p class="service-muted">Разобрано без оснований для проверки: ${cleared}. По остальным боям вывод делается отдельно.</p>` : ''}
    ${pending.length ? `<details class="service-materials service-pending-reports" open><summary>Ожидают заключения: ${pending.length}<span aria-hidden="true">⌄</span></summary><ul class="service-pending-list">${pending.map(report => `<li><strong>${escapeHtml(report.title || 'Завершённый бой')}</strong>${reportMeta(report)}<p class="${report.reviewState === 'error' ? 'service-review-error' : 'service-muted'}">${escapeHtml(pendingLabel(report))}</p></li>`).join('')}</ul></details>` : ''}`
}

async function serviceApi<T>(body: unknown | undefined, signal: AbortSignal, query = ''): Promise<T> {
  return withRequestDeadline(async deadline => {
    const user = auth.currentUser
    if (!user) throw new Error('Войдите в аккаунт')
    const token = await user.getIdToken(); deadline.throwIfAborted()
    if (auth.currentUser?.uid !== user.uid) throw new Error('Аккаунт изменился')
    const response = await fetchApiResponse(`/api/service-investigations${query}`, { method: body === undefined ? 'GET' : 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: deadline })
    const value = await readApiJson<T>(response)
    if (auth.currentUser?.uid !== user.uid) throw new Error('Аккаунт изменился')
    return value
  }, 15000, signal)
}

/** Private dossiers: the profile is an entrance, the evidence and explanation live inside a case. */
export function mountServiceInvestigations(root: HTMLElement, signal: AbortSignal, options: {caseId?:string} = {}): void {
  let requestedCaseId = options.caseId, exactCaseOnly = false
  const ownerUid = auth.currentUser?.uid
  let state: CaseList = { cases: [], reports: [] }, busy = false, loaded = false, error = ''
  let loadingMore: 'cases' | 'reports' | null = null
  let reviewing = false, reviewStopped = false, deliverySyncing = false, reviewProgress = '', deliveryWarning = '', reviewController: AbortController | null = null
  const reviewStates = new Map<string, { reviewState: ServiceReviewState; reviewError?: string }>()
  const reportState = (report: ReportOption): ReportOption => report.reviewReady ? report : { ...report, ...(report.unavailable ? { reviewState: 'unavailable' as const } : {}), ...reviewStates.get(serviceReportKey(report)) }
  const applyReportStates = () => { state.reports = state.reports.map(reportState) }
  const pendingCount = () => state.reports.filter(report => !report.reviewReady).length
  let selectedId: string | null = null, filter: 'open' | 'closed' = 'open', chooser = false, composer = false
  let chooserScroll: { element: HTMLElement; overflowY: string; top: number } | null = null
  let chooserFocus: { report?: string; subject?: string; more?: boolean; dismiss?: boolean } | null = null
  const drafts = new Map<string, string>(), expanded = new Set<string>()
  const alive = () => !signal.aborted && auth.currentUser?.uid === ownerUid
  const draftKey = (id: string) => `combat_service_draft:${ownerUid ?? 'anonymous'}:${id}`
  const draft = (id: string) => {
    if (!drafts.has(id)) { try { drafts.set(id, sessionStorage.getItem(draftKey(id)) ?? '') } catch { drafts.set(id, '') } }
    return drafts.get(id) ?? ''
  }
  const saveDraft = (id: string, text: string) => { drafts.set(id, text); try { if (text) sessionStorage.setItem(draftKey(id), text); else sessionStorage.removeItem(draftKey(id)) } catch { /* In-memory draft remains available. */ } }
  const reportFor = (item: CaseView) => state.reports.find(report => report.id === item.battleId && report.mode === (item.mode === 'brigade' ? 'brigade' : 'battalion'))
  const caseTitle = (item: CaseView) => item.subject?.title || reportFor(item)?.title || item.title || 'Материалы прежнего формата'
  const shortDate = (at: number) => new Date(at).toLocaleDateString(localeTag(), { day: 'numeric', month: 'short' })
  const evidenceMarkup = (evidence: ServiceCaseEvidence[]) => evidence.length ? `<ul class="service-evidence-list">${evidence.map(e => `<li>${e.seconds === null ? '' : `<span class="service-time">${formatDuration(e.seconds)}${e.endSeconds !== null && e.endSeconds !== e.seconds ? `–${formatDuration(e.endSeconds)}` : ''}</span>`}<span>${escapeHtml(e.description)}</span></li>`).join('')}</ul>` : '<p class="service-muted">В материалах нет отдельных подтверждающих наблюдений.</p>'
  const findingMarkup = (item: CaseView, finding: ServiceCaseFinding) => {
    const key = `finding:${item.id}:${finding.id}`
    const evidence = item.evidence.filter(e => finding.evidenceIds.includes(e.id))
    const counter = item.evidence.filter(e => finding.counterEvidenceIds.includes(e.id))
    const confidence = finding.status !== 'supported' ? '' : finding.outcomeConfidence === 'likely' ? 'Вероятный вклад в исход' : finding.outcomeConfidence === 'episode' ? 'Подтверждён эффект эпизода' : ''
    return `<details class="service-finding" data-service-expand="${escapeHtml(key)}" ${expanded.has(key) ? 'open' : ''}><summary><span class="service-finding-status ${finding.status}">${findingLabels[finding.status]}</span><strong>${escapeHtml(finding.claim || 'Проверяемое решение')}</strong><span class="service-disclosure" aria-hidden="true">⌄</span></summary><div class="service-finding-body">${confidence ? `<p class="service-muted">${confidence}</p>` : ''}${finding.reason ? `<p>${escapeHtml(finding.reason)}</p>` : ''}<h4>Наблюдения</h4>${evidenceMarkup(evidence)}${counter.length ? `<h4>Что противоречит версии</h4>${evidenceMarkup(counter)}` : ''}${finding.missingEvidence.length ? `<h4>Что ещё нужно выяснить</h4><ul>${finding.missingEvidence.map(text => `<li>${escapeHtml(text)}</li>`).join('')}</ul>` : ''}</div></details>`
  }
  const timelineMarkup = (item: CaseView) => {
    const items = [{ at: item.openedAt, title: isLegacy(item) ? 'Созданы материалы прежнего формата' : 'Служба открыла проверку', text: item.subject ? item.subject.title : 'Сохранены первоначальный разбор и пояснения.', type: 'opened' }, ...(item.commanderInquiry ? [{ at: item.commanderInquiry.requestedAt, title: 'Запрошен ответ ИИ-комбата', text: commanderName(item.commanderInquiry.commanderId), type: 'inquiry' }, ...(item.commanderInquiry.answeredAt ? [{ at: item.commanderInquiry.answeredAt, title: 'Получен аудит контроллера', text: 'Аудит по журналу и условие для Академии сохранены отдельно от личных пояснений.', type: 'inquiry' }] : [])] : []), ...item.explanations.map(explanation => ({ at: explanation.at, title: 'Ваше пояснение', text: explanation.text, type: 'explanation' })), ...(item.resolution ? [{ at: item.resolution.at, title: isLegacy(item) ? 'Прежняя запись о завершении' : 'Проверка завершена', text: item.resolution.kind === 'no_violation_established' ? 'Нарушение не установлено.' : 'Назначена корректирующая подготовка. Её исполнение показано выше.', type: 'resolution' }] : [])].sort((a, b) => a.at - b.at)
    return `<ol class="service-timeline">${items.map(event => `<li class="${event.type}"><div><strong>${event.title}</strong><time>${formatBattleDate(event.at)}</time></div><p>${escapeHtml(event.text)}</p></li>`).join('')}</ol>`
  }
  const caseMarkup = (item: CaseView) => {
    const subject = item.subject, legacy = isLegacy(item), detailsKey = `materials:${item.id}`
    const canExplain = !legacy && (item.status === 'review_open' || item.status === 'awaiting_explanation')
    const report = reportFor(item)
    const content = subject && !legacy ? `
      <p class="service-dossier-summary">${escapeHtml(subject.summary)}</p>
      <div class="service-dossier-question"><h3>${isClosed(item) ? 'Вопрос проверки' : 'Служба правопорядка запросила пояснение'}</h3><p>${escapeHtml(subject.question)}</p></div>
      <dl class="service-facts"><div><dt>Ущерб</dt><dd>${escapeHtml(subject.consequence)}</dd></div><div><dt>Проверяемое действие</dt><dd>${escapeHtml(subject.action)}</dd></div><div><dt>Доступная возможность</dt><dd>${escapeHtml(subject.opportunity)}</dd></div></dl>
      <h3 class="service-section-title">Что нужно выяснить</h3><ul class="service-checks">${subject.checks.map(check => `<li>${escapeHtml(check)}</li>`).join('')}</ul>
      <details class="service-materials" data-service-expand="${escapeHtml(detailsKey)}" ${expanded.has(detailsKey) ? 'open' : ''}><summary>Наблюдения из записи боя <span aria-hidden="true">⌄</span></summary><div>${evidenceMarkup(subject.evidence)}</div></details>` : `
      <div class="service-legacy-note"><h3>Материалы прежнего формата</h3><p>В этом досье не был выделен конкретный предмет проверки. Материалы и ваши пояснения сохранены в архиве. Это не решение о нарушении или его отсутствии.</p></div>
      <details class="service-materials" data-service-expand="${escapeHtml(detailsKey)}" ${expanded.has(detailsKey) ? 'open' : ''}><summary>Ранее собранные материалы <span aria-hidden="true">⌄</span></summary><div>${item.summary ? `<p>${escapeHtml(item.summary)}</p>` : ''}${item.findings.map(finding => findingMarkup(item, finding)).join('')}${item.evidence.length ? `<h4>Наблюдения</h4>${evidenceMarkup(item.evidence)}` : ''}${item.plan.length ? `<h4>Прежний план проверки</h4><ol class="service-plan">${item.plan.map(step => `<li><strong>${escapeHtml(step.title)}</strong><p>${escapeHtml(step.detail)}</p></li>`).join('')}</ol>` : ''}${item.limitations.length ? `<h4>Непроверенные обстоятельства</h4><ul class="service-checks">${item.limitations.map(text => `<li>${escapeHtml(text)}</li>`).join('')}</ul>` : ''}</div></details>`
    return `<button type="button" class="profile-text-button service-list-back" data-service-list>‹ К списку проверок</button><div class="service-dossier-heading"><span class="service-case-status ${legacy ? 'legacy' : isClosed(item) ? 'closed' : ''}">${statusName(item)}</span><h2 tabindex="-1" data-service-case-title>${escapeHtml(caseTitle(item))}</h2><p class="service-dossier-context">${modeName(item.mode)} · ${report ? `${escapeHtml(report.title || 'Завершённый бой')} · ${formatBattleDate(report.finishedAt)}` : `Проверка открыта ${shortDate(item.openedAt)}`}${subject ? `<br>Эпизод ${formatDuration(subject.startSeconds)}–${formatDuration(subject.endSeconds)}` : ''}</p></div>
      ${content}
      ${serviceResolutionMarkup(item)}
      ${canExplain ? composer || draft(item.id) ? `<form class="service-composer" data-service-explain="${escapeHtml(item.id)}"><label for="service-explanation">Ваше пояснение</label><p>${escapeHtml(subject!.question)}</p><textarea id="service-explanation" name="explanation" maxlength="4000" rows="5" required placeholder="Объясните своё решение и обстоятельства…" ${busy ? 'disabled' : ''}>${escapeHtml(draft(item.id))}</textarea><div class="service-composer-footer"><small data-service-draft-status>${draft(item.id) ? 'Черновик сохранён на устройстве' : 'До 4 000 символов'}</small><button type="submit" class="service-primary" ${busy ? 'disabled' : ''}>${busy ? 'Сохраняем…' : 'Приобщить пояснение'}</button></div></form>` : '<button type="button" class="service-primary service-explain-button" data-service-compose>Дать пояснение</button>' : ''}
      <h3 class="service-section-title">${legacy ? 'Сохранённые записи' : 'Ход проверки'}</h3>${timelineMarkup(item)}
      <p class="service-privacy-note">Материалы проверки видны только вам.</p>`
  }
  const listMarkup = () => {
    const closed = state.closedCount ?? state.cases.filter(isClosed).length, open = state.openCount ?? state.cases.filter(item => !isClosed(item)).length
    const cases = state.cases.filter(item => filter === 'closed' ? isClosed(item) : !isClosed(item))
    const moreOutsideWindow = (filter === 'closed' ? closed : open) > cases.length
    return `<div class="service-section-intro"><span class="service-insignia" aria-hidden="true"><svg viewBox="0 0 32 36"><path d="M16 2 29 7v10c0 8-6 13-13 17C9 30 3 25 3 17V7Z"/><path d="M10 14h12M10 19h8"/></svg></span><p>Служба правопорядка автоматически проверяет записи боёв. Если обнаружен конкретный эпизод, она запрашивает ответ конкретного ИИ-комбата, сопоставляет его с журналом и вашим пояснением, затем назначает проверяемое исправление. Проверка навыка продолжается в Академии до подтверждённого результата.</p></div>
      <button type="button" class="service-primary service-open-chooser" data-service-choose ${busy ? 'disabled' : ''}><span>Материалы боёв</span><span aria-hidden="true">›</span></button>
      <div class="profile-mode-chips service-filter" role="group" aria-label="Состояние проверок"><button type="button" data-service-filter="open" class="${filter === 'open' ? 'active' : ''}" aria-pressed="${filter === 'open'}">В работе <span>${open}</span></button><button type="button" data-service-filter="closed" class="${filter === 'closed' ? 'active' : ''}" aria-pressed="${filter === 'closed'}">Архив <span>${closed}</span></button></div>
      <div class="service-case-list">${cases.length ? cases.map(item => `<button type="button" class="service-case-row" data-service-case="${escapeHtml(item.id)}"><span class="service-case-status ${isLegacy(item) ? 'legacy' : isClosed(item) ? 'closed' : ''}">${statusName(item)}</span><time>${shortDate(item.updatedAt)}</time><strong>${escapeHtml(caseTitle(item))}</strong>${item.subject ? `<span class="service-case-question">${escapeHtml(item.subject.question)}</span>` : ''}<span class="service-case-row-meta">${modeName(item.mode)} · ${item.explanations.length} ${pluralRu(item.explanations.length, 'пояснение', 'пояснения', 'пояснений')}</span><span class="service-case-arrow" aria-hidden="true">›</span></button>`).join('') : error && !loaded ? '' : loaded ? `<div class="profile-panel-empty"><span class="profile-empty-icon" aria-hidden="true">${filter === 'closed' ? '◇' : '—'}</span><h3>${moreOutsideWindow ? 'Среди последних дел не найдено' : filter === 'closed' ? 'Архив пуст' : pendingCount() || state.syncPending || state.reportNextOffset != null || pendingReportCount(ownerUid ?? '') || deliverySyncing || deliveryWarning ? 'Материалы ещё проверяются' : 'Открытых проверок нет'}</h3><p>${moreOutsideWindow ? `В списке показаны последние ${state.cases.length} проверок. Загрузите более ранние дела, чтобы продолжить.` : filter === 'closed' ? 'Здесь сохраняются завершённые проверки и материалы прежнего формата.' : pendingCount() || state.syncPending || state.reportNextOffset != null || pendingReportCount(ownerUid ?? '') || deliverySyncing || deliveryWarning ? 'Часть записей ещё не получена или не разобрана. Откройте материалы боёв, чтобы увидеть ход обработки и ошибки.' : 'В показанных полученных материалах открытых дел нет. Служба открывает дело по конкретному эпизоду; поражение само по себе не доказывает нарушение.'}</p></div>` : '<div class="registry-skeleton" aria-hidden="true"></div>'.repeat(3)}</div>
      ${state.nextOffset != null ? `<button type="button" class="profile-text-button" data-service-more-cases ${busy ? 'disabled' : ''}>${loadingMore === 'cases' ? 'Загружаем…' : 'Показать ещё проверки'}</button>` : ''}
      <div class="service-list-footer"><span>${(state.total ?? 0) > state.cases.length ? `Показано ${state.cases.length} из ${state.total} проверок` : 'Личные материалы'}</span><button type="button" class="profile-text-button" data-service-refresh ${busy ? 'disabled' : ''}>Обновить</button></div>`
  }
  const reviewStatusMarkup = () => `<div class="service-review-status" role="status" aria-live="polite">${reviewing ? `<p>${escapeHtml(reviewProgress || 'Служба проверяет последние записи…')}</p><button type="button" class="profile-text-button" data-service-stop-review>Остановить обработку</button>` : pendingCount() || state.syncPending ? `<p>${pendingCount() ? `Ожидают заключения: ${pendingCount()}.` : 'Проверка более ранних материалов ещё продолжается.'}</p><button type="button" class="profile-text-button" data-service-retry-review ${busy ? 'disabled' : ''}>Продолжить анализ / повторить загрузку</button>` : ''}${deliverySyncing ? '<p>Получаем последние завершённые бои и повторяем отправку сохранённых отчётов…</p>' : ''}${pendingReportDeliveryMarkup(pendingReportEntries(ownerUid??''))}${deliveryWarning ? `<p class="service-review-error">${escapeHtml(deliveryWarning)}</p><button type="button" class="profile-text-button" data-service-refresh ${busy || reviewing ? 'disabled' : ''}>Обновить материалы</button>` : ''}</div>`
  const chooserContent = () => `<div class="profile-sheet-handle" aria-hidden="true"></div><button type="button" class="profile-icon-button profile-sheet-close" data-service-dismiss aria-label="Закрыть">×</button><span class="profile-eyebrow">Военная служба правопорядка</span><h3 id="service-report-title">Материалы боёв</h3><p class="service-muted">Служба открывает дела автоматически. Здесь видны полученные записи, ход анализа и выявленные эпизоды.</p>${reviewStatusMarkup()}${serviceReportOptionsMarkup(state.reports, busy || reviewing)}${error ? `<p class="service-request-status is-error" role="alert">${escapeHtml(error)}</p><button type="button" class="profile-text-button" data-service-refresh ${busy || reviewing ? 'disabled' : ''}>Повторить загрузку</button>` : ''}${state.reportNextOffset != null ? `<button type="button" class="profile-text-button" data-service-more-reports ${busy || reviewing ? 'disabled' : ''}>${loadingMore === 'reports' ? 'Загружаем…' : 'Показать ещё бои'}</button>` : ''}${(state.reportTotal ?? 0) > state.reports.length ? `<p class="service-muted">Показано ${state.reports.length} из ${state.reportTotal} отчётов. Выводы выше относятся к показанным боям.</p>` : ''}`
  const chooserMarkup = () => `<dialog class="profile-sheet service-report-sheet" aria-labelledby="service-report-title">${chooserContent()}</dialog>`
  function releaseChooserScroll(): void {
    if (!chooserScroll) return
    chooserScroll.element.style.overflowY = chooserScroll.overflowY
    chooserScroll.element.scrollTop = chooserScroll.top
    chooserScroll = null
  }
  function render(): void {
    if (!alive()) return
    const existingDialog = root.querySelector<HTMLDialogElement>('dialog')
    if (chooser && existingDialog?.open) {
      // Append pages without replacing the modal or jumping its reading position.
      const top = existingDialog.scrollTop
      const active = document.activeElement as HTMLElement | null
      const focusedReport = active?.dataset.serviceReport, focusedSubject = active?.dataset.serviceSubject
      const focusMore = active?.hasAttribute('data-service-more-reports')
      if (focusMore || focusedSubject || active?.hasAttribute('data-service-dismiss')) chooserFocus = { report: focusedReport, subject: focusedSubject, more: focusMore, dismiss: active?.hasAttribute('data-service-dismiss') }
      const pendingOpen = existingDialog.querySelector<HTMLDetailsElement>('.service-pending-reports')?.open
      existingDialog.innerHTML = chooserContent()
      const pending = existingDialog.querySelector<HTMLDetailsElement>('.service-pending-reports')
      if (pending && pendingOpen) pending.open = true
      existingDialog.scrollTop = top
      const focusTarget = chooserFocus?.more ? existingDialog.querySelector<HTMLElement>('[data-service-more-reports]') : chooserFocus?.dismiss ? existingDialog.querySelector<HTMLElement>('[data-service-dismiss]') : Array.from(existingDialog.querySelectorAll<HTMLElement>('[data-service-subject]')).find(button => button.dataset.serviceReport === chooserFocus?.report && button.dataset.serviceSubject === chooserFocus?.subject)
      focusTarget?.focus({ preventScroll: true })
      return
    }
    const activeExplanation = root.querySelector<HTMLTextAreaElement>('[name="explanation"]')
    const restoreExplanation = activeExplanation === document.activeElement
    const start = activeExplanation?.selectionStart ?? 0, end = activeExplanation?.selectionEnd ?? 0
    const item = state.cases.find(entry => entry.id === selectedId)
    root.classList.add('service-cases')
    root.innerHTML = `<div class="service-request-status ${error ? 'is-error' : ''}" role="status" aria-live="polite">${escapeHtml(error || (busy ? loaded ? 'Обновляем материалы…' : 'Загружаем дела…' : ''))}${error ? '<button type="button" class="profile-text-button" data-service-refresh>Повторить</button>' : ''}</div>${item ? caseMarkup(item) : `${reviewStatusMarkup()}${listMarkup()}`}${chooser ? chooserMarkup() : ''}`
    if (restoreExplanation) { const input = root.querySelector<HTMLTextAreaElement>('[name="explanation"]'); input?.focus({ preventScroll: true }); input?.setSelectionRange(start, end) }
    const dialog = root.querySelector<HTMLDialogElement>('dialog')
    if (dialog) {
      const scroll = root.closest<HTMLElement>('.command-scroll')
      if (scroll && !chooserScroll) { chooserScroll = { element: scroll, top: scroll.scrollTop, overflowY: scroll.style.overflowY }; scroll.style.overflowY = 'hidden' }
      dialog.showModal()
      dialog.addEventListener('cancel', event => { event.preventDefault(); closeChooser() }, { once: true })
      dialog.addEventListener('click', event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeChooser() } })
    }
  }
  function closeChooser(): void { chooser = false; chooserFocus = null; root.querySelector<HTMLDialogElement>('dialog')?.close(); releaseChooserScroll(); render(); root.querySelector<HTMLButtonElement>('[data-service-choose]')?.focus({ preventScroll: true }) }
  const scrollTop = () => { const scroll = root.closest('.command-scroll'); if (scroll) scroll.scrollTop = 0 }
  const focusCase = () => { scrollTop(); root.querySelector<HTMLElement>('[data-service-case-title]')?.focus({ preventScroll: true }) }
  function applyList(result: CaseList, preservePages = false): void {
    const selected = state.cases.find(item => item.id === selectedId)
    const previous = state
    state = { ...result, cases: result.cases.map(item => { const existing = previous.cases.find(entry => entry.id === item.id); return existing && existing.version > item.version ? existing : item }) }
    if (preservePages) {
      state.cases = [...new Map([...previous.cases, ...state.cases].map(item => [item.id, item])).values()].sort((a, b) => b.updatedAt - a.updatedAt)
      state.reports = [...new Map([...previous.reports, ...result.reports].map(item => [serviceReportKey(item), item])).values()].sort((a, b) => b.finishedAt - a.finishedAt)
      state.offset = previous.offset; state.nextOffset = previous.offset ? previous.nextOffset : result.nextOffset
      state.reportOffset = previous.reportOffset; state.reportNextOffset = previous.reportOffset ? previous.reportNextOffset : result.reportNextOffset
    }
    if (selected && !state.cases.some(item => item.id === selected.id)) state.cases.push(selected)
    applyReportStates(); loaded = true; exactCaseOnly = false
  }
  async function reviewReports(retry = false): Promise<void> {
    if (busy || reviewing || reviewStopped || !alive()) return
    reviewing = true; reviewController = new AbortController(); error = ''
    const controller = reviewController
    const cancel = () => controller.abort()
    signal.addEventListener('abort', cancel, { once: true })
    if (retry) {
      for (const [key, value] of reviewStates) if (value.reviewState === 'error') reviewStates.delete(key)
      state.reports.forEach(report => { if (report.reviewState === 'error') { delete report.reviewState; delete report.reviewError } })
    }
    const candidates = state.reports.filter(report => !report.reviewReady && !report.unavailable && !reviewStates.has(serviceReportKey(report)))
    render()
    try {
      await runServiceReviewSync(candidates, {
        signal: controller.signal,
        process: async report => {
          if (!alive() || controller.signal.aborted) return false
          const fresh = report.source === 'enemy' || (!report.source && report.mode === 'battalion')
            ? await readEnemyReport('battalion', report.id)
            : await readStaffReport(ownerUid!, report.id)
          if (!alive() || controller.signal.aborted) return false
          // Readers can return a local archive; persist it before asking the
          // service to reconcile cases so a failed upload never looks reviewed.
          if (report.source === 'staff' || report.mode === 'brigade') await saveStaffReport(fresh)
          const analysis = fresh as typeof fresh & { syncWarning?: string; reviewSubjectsRevision?: number; tactical?: { reviewSubjectsRevision?: number } }
          if (analysis.syncWarning) throw new Error(analysis.syncWarning)
          const ready = analysis.reviewSubjectsRevision === 2 || analysis.tactical?.reviewSubjectsRevision === 2
          const local = state.reports.find(item => serviceReportKey(item) === serviceReportKey(report))
          if (ready && local) { local.reviewReady = true; local.subjects = serviceReviewSubjects(fresh); local.hasAnalysis = true; delete local.reviewState; delete local.reviewError }
          return ready
        },
        onProgress: progress => {
          if (!alive()) return
          reviewProgress = `Разбор последних записей: ${progress.completed} из ${progress.total}. ${progress.state === 'processing' ? progress.report.title || 'Завершённый бой' : ''}`
          const key = serviceReportKey(progress.report)
          if (progress.state === 'ready') {
            reviewStates.delete(key)
            const completed = state.reports.find(report => serviceReportKey(report) === key)
            if (completed) { delete completed.reviewState; delete completed.reviewError }
          }
          else reviewStates.set(key, { reviewState: progress.state, reviewError: progress.error })
          applyReportStates(); render()
        },
      })
      if (!alive()) return
      // GET reconciles service-initiated cases, including previously saved
      // analyses. Each response carries its own backlog marker.
      for (let page = 0; page < 4; page++) {
        const result = await serviceApi<CaseList>(undefined, signal)
        if (!alive()) return
        applyList(result, true); render()
        if (!result.syncPending || controller.signal.aborted) break
        reviewProgress = 'Служба сопоставляет более ранние материалы с делами…'; render()
      }
    } catch (e) { if (alive()) error = serviceRequestError(e) }
    finally {
      signal.removeEventListener('abort', cancel)
      for (const [key, value] of reviewStates) if (value.reviewState === 'processing') reviewStates.delete(key)
      state.reports.forEach(report => { if (report.reviewState === 'processing') { delete report.reviewState; delete report.reviewError } })
      reviewing = false; reviewController = null; reviewProgress = ''; applyReportStates(); render()
      // Continue automatically in bounded batches. Failed or unavailable
      // records keep their status and never cause an automatic retry loop.
      if (alive() && !reviewStopped && !controller.signal.aborted && !error && (state.syncPending || state.reports.some(report => !report.reviewReady && !report.unavailable && !reviewStates.has(serviceReportKey(report))))) queueMicrotask(() => { void reviewReports() })
    }
  }
  async function catchUpReports(): Promise<void> {
    if (deliverySyncing || !alive()) return
    deliverySyncing = true; deliveryWarning = ''; render()
    try {
      await syncCommanderExperience({ maxReports: 2, signal })
      if (!alive()) return
      const result = await serviceApi<CaseList>(undefined, signal)
      if (alive()) applyList(result, true)
    } catch (e) { if (alive()) deliveryWarning = `Не все записи боёв удалось получить. ${serviceRequestError(e)}` }
    finally { deliverySyncing = false; render() }
    if (alive() && !reviewStopped) void reviewReports()
  }
  async function load(): Promise<void> {
    if (busy || reviewing || !alive()) return
    busy = true; error = ''; reviewStopped = false; render()
    let success = false
    try {
      // Existing cases are shown immediately; archive recovery must not block
      // the whole section behind several independent network deadlines.
      if (requestedCaseId) {
        const id = requestedCaseId
        const result = await serviceApi<{case:CaseView}>(undefined, signal, `?caseId=${encodeURIComponent(id)}`)
        if (!alive()) return
        const selection = serviceCaseSelection(id, [result.case])
        if (!selection) throw new Error('Проверка из сообщения не найдена в вашем личном деле')
        state.cases = [selection.item, ...state.cases.filter(item => item.id !== id)]
        exactCaseOnly = true
        selectedId = id; filter = selection.filter; requestedCaseId = undefined; loaded = true
        render(); focusCase()
        // Opening a message reads the saved dossier. Returning to the list or
        // explicitly refreshing uses the existing reconciliation workflow.
        return
      }
      const result = await serviceApi<CaseList>(undefined, signal)
      if (alive()) { applyList(result); success = true }
    }
    catch (e) { if (alive()) error = serviceRequestError(e) }
    finally { busy = false; render() }
    if (success && alive()) { void catchUpReports(); void reviewReports(true) }
  }
  async function loadMore(kind: 'cases' | 'reports'): Promise<void> {
    if (busy || reviewing || !alive()) return
    const cursor = kind === 'cases' ? state.nextOffset : state.reportNextOffset
    if (cursor == null) return
    const offset = kind === 'cases' ? cursor : state.offset ?? 0
    const reportOffset = kind === 'reports' ? cursor : state.reportOffset ?? 0
    busy = true; loadingMore = kind; error = ''; render()
    try {
      const result = await serviceApi<CaseList>(undefined, signal, `?offset=${offset}&reportOffset=${reportOffset}`)
      if (!alive()) return
      if (kind === 'cases') {
        state.cases = [...new Map([...state.cases, ...result.cases].map(item => [item.id, item])).values()]
        state.offset = result.offset; state.nextOffset = result.nextOffset
        state.total = result.total; state.openCount = result.openCount; state.closedCount = result.closedCount
      } else {
        state.reports = [...new Map([...state.reports, ...result.reports].map(item => [`${item.mode}:${item.id}`, item])).values()]
        state.reportOffset = result.reportOffset; state.reportNextOffset = result.reportNextOffset; state.reportTotal = result.reportTotal
      }
    } catch (e) { if (alive()) error = serviceRequestError(e) }
    finally { busy = false; loadingMore = null; applyReportStates(); render() }
    if (kind === 'reports' && alive()) void reviewReports()
  }
  async function mutate(body: unknown, draftId?: string): Promise<void> {
    if (busy || !alive()) return
    const reopenChooserOnError = chooser
    busy = true; error = ''; chooser = false; root.querySelector<HTMLDialogElement>('dialog')?.close(); releaseChooserScroll(); render()
    let saved = false
    try {
      const result = await serviceApi<{ case: CaseView }>(body, signal)
      if (!alive()) return
      if (draftId) saveDraft(draftId, '')
      selectedId = result.case.id; composer = false; saved = true
      const index = state.cases.findIndex(item => item.id === result.case.id)
      if (index >= 0) state.cases[index] = result.case
      else { state.cases.unshift(result.case); state.openCount = (state.openCount ?? state.cases.length - 1) + 1 }
      // Keep the successful response visible even if the subsequent list refresh fails.
      try { const resultList = await serviceApi<CaseList>(undefined, signal); if (alive()) { applyList(resultList, true); if (!state.cases.some(item => item.id === result.case.id)) state.cases.push(result.case) } } catch { /* The saved case remains authoritative. */ }
      scrollTop()
    } catch (e) { if (alive()) { error = serviceRequestError(e); chooser = reopenChooserOnError } }
    finally { busy = false; render(); if (saved && alive()) focusCase() }
  }
  root.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button')
    if (!button || !root.contains(button)) return
    if (button.hasAttribute('data-service-stop-review')) { reviewStopped = true; reviewController?.abort(); reviewProgress = 'Завершаем текущую загрузку…'; render(); return }
    if (button.hasAttribute('data-service-retry-review')) { reviewStopped = false; void reviewReports(true); return }
    if (button.hasAttribute('data-service-more-cases')) { void loadMore('cases'); return }
    if (button.hasAttribute('data-service-more-reports')) { void loadMore('reports'); return }
    if (button.hasAttribute('data-service-refresh')) { void load(); return }
    if (button.hasAttribute('data-service-choose')) { chooser = true; render(); return }
    if (button.hasAttribute('data-service-dismiss')) { closeChooser(); return }
    if (button.dataset.serviceFilter) { filter = button.dataset.serviceFilter as 'open' | 'closed'; render(); return }
    if (button.dataset.serviceCase) { selectedId = button.dataset.serviceCase; composer = false; render(); focusCase(); return }
    if (button.hasAttribute('data-service-list')) { selectedId = null; composer = false; render(); scrollTop(); if (exactCaseOnly) void load(); return }
    if (button.hasAttribute('data-service-compose')) { composer = true; render(); root.querySelector<HTMLTextAreaElement>('textarea')?.focus(); return }
    if (button.dataset.serviceReport !== undefined && !busy) {
      const selection = serviceSubjectSelection(state.reports, Number(button.dataset.serviceReport), button.dataset.serviceSubject ?? '')
      if (!selection) return
      const { report, subject } = selection
      const existing = state.cases.find(item => item.battleId === report.id && (item.mode === 'brigade' ? 'brigade' : 'battalion') === report.mode && item.subject?.id === subject.id && !isLegacy(item))
      if (existing) { selectedId = existing.id; chooser = false; root.querySelector<HTMLDialogElement>('dialog')?.close(); releaseChooserScroll(); render(); focusCase() }
      else void (async () => {
        await load()
        if (!alive()) return
        const initiated = state.cases.find(item => item.battleId === report.id && (item.mode === 'brigade' ? 'brigade' : 'battalion') === report.mode && item.subject?.id === subject.id && !isLegacy(item))
        if (initiated) { selectedId = initiated.id; chooser = false; root.querySelector<HTMLDialogElement>('dialog')?.close(); releaseChooserScroll(); render(); focusCase() }
        else { error ||= 'Служба ещё обрабатывает этот эпизод. Обновите материалы после завершения анализа.'; render() }
      })()
    }
  }, { signal })
  root.addEventListener('input', event => {
    const input = event.target as HTMLTextAreaElement, form = input.closest<HTMLFormElement>('[data-service-explain]')
    if (input.name !== 'explanation' || !form) return
    saveDraft(form.dataset.serviceExplain!, input.value)
    const note = form.querySelector<HTMLElement>('[data-service-draft-status]')
    if (note) note.textContent = input.value ? 'Черновик сохранён на устройстве' : 'До 4 000 символов'
  }, { signal })
  root.addEventListener('submit', event => {
    const form = event.target as HTMLFormElement
    if (!form.matches('[data-service-explain]')) return
    event.preventDefault()
    const item = state.cases.find(entry => entry.id === form.dataset.serviceExplain), text = new FormData(form).get('explanation')
    if (item && typeof text === 'string' && text.trim()) void mutate({ action: 'explain', id: item.id, version: item.version, text }, item.id)
  }, { signal })
  root.addEventListener('toggle', event => {
    const details = event.target as HTMLDetailsElement, key = details.dataset.serviceExpand
    if (key) { if (details.open) expanded.add(key); else expanded.delete(key) }
  }, { signal, capture: true })
  const workspace = root.closest('.profile-section-view')
  workspace?.classList.add('service-workspace')
  signal.addEventListener('abort', () => { reviewController?.abort(); root.querySelector<HTMLDialogElement>('dialog')?.close(); releaseChooserScroll(); workspace?.classList.remove('service-workspace') }, { once: true })
  void load()
}
