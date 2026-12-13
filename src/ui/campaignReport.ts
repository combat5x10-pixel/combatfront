import type { CampaignResult } from '../game/campaign/progress'
import { campaignReport } from '../game/campaign/report'
import { missionReward } from './campaignAwards'
import { campaignDialog } from './campaignDialog'
import { escapeHtml, formatDuration } from './commandUi'
import { companyNumber, isCompanyMission } from '../game/campaign/company'
import { requireLocalePack } from '../i18n'
// Report sentences are a separate translation pack, loaded with any screen that renders a report.
void requireLocalePack('reports')

/** Reused after completion, from campaign history, and when returning from the recording. */
export function campaignReportContent(result: CampaignResult, completed: readonly string[], includeReward = true): string {
  const report = campaignReport(result, completed)
  const events = result.events ?? []
  return `${result.success ? `<p class="campaign-result-congratulations">${isCompanyMission(report.id)?'Приказ выполнен, командир.':'Поздравляем, комбат. Приказ выполнен.'}</p>` : ''}
    <p data-i18n-system data-i18n-report class="campaign-quote">${escapeHtml(result.success ? report.mission.closing : result.reason || 'Задача миссии не выполнена. Полученные ранее звания и награды сохранены.')}</p>
    <dl class="campaign-result"><div><dt>Время</dt><dd>${formatDuration(result.duration)}</dd></div><div><dt>Наши потери</dt><dd>${Math.round(result.losses)}</dd></div><div><dt>Потери врага</dt><dd>${Math.round(result.enemyLosses)}</dd></div></dl>
    ${includeReward && report.reward ? `<p class="campaign-reward">${report.reward.newlyEarned ? report.reward.kind === 'promotion' ? 'Присвоено звание' : 'Награда получена' : 'Уже получено за эту миссию'}</p>${missionReward(report.id)}<p class="campaign-small">Ваше звание: ${report.rank}.${report.reward.newlyEarned ? '' : ' Повторное прохождение не дублирует награды.'}</p>` : ''}
    <details data-i18n-system data-i18n-report class="campaign-report-details"><summary>Ход выполнения и решения</summary>
      ${report.facts.length ? `<ul class="campaign-debrief">${report.facts.map(fact => `<li>${escapeHtml(fact)}</li>`).join('')}</ul>` : ''}
      ${result.completedStages?.length ? `<ol class="campaign-debrief">${result.completedStages.map(stage => `<li>${escapeHtml(stage)}</li>`).join('')}</ol>` : ''}
      ${events.length ? `<ol class="campaign-event-list">${events.slice(-12).map(event => `<li><time>${formatDuration(event.time)}</time> · ${escapeHtml(event.text)}</li>`).join('')}</ol>` : ''}
      ${report.recommendations.length ? `<h3>Следующая попытка</h3><ul>${report.recommendations.map(text => `<li>${escapeHtml(text)}</li>`).join('')}</ul>` : ''}
    </details>
    ${result.replayAvailable ? '' : '<p class="campaign-small">Итог сохранён. Запись повтора пока недоступна.</p>'}`
}

export function showCampaignReport(result: CampaignResult, completed: readonly string[], actions: {
  accept: () => void; replay: () => void; retry: () => void; another: () => void; checkpoint?: () => void; onClose?: () => void
}): () => void {
  const report = campaignReport(result, completed)
  return campaignDialog({
    title: result.success ? 'Миссия выполнена' : 'Миссия не выполнена',
    eyebrow: `ДОНЕСЕНИЕ · ${companyNumber(report.id)} · ${report.mission.title}`,
    className: 'campaign-result-dialog', dismissible: false, onClose: actions.onClose,
    content: campaignReportContent(result, completed),
    buttons: [
      { text: 'Принять!', action: actions.accept },
      ...(result.replayAvailable ? [{ text: 'Повтор и ключевые решения', secondary: true, action: actions.replay }] : []),
      ...(!result.success ? [
        ...(actions.checkpoint ? [{ text: 'Повторить этап', secondary: true, action: actions.checkpoint }] : []),
        { text: 'Повторить миссию', secondary: true, action: actions.retry },
        { text: 'Другой вариант', secondary: true, action: actions.another },
      ] : []),
    ],
  })
}
