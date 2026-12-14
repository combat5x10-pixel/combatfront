import type { BattleRecord } from '../types'
import type { TacticalDebrief, TacticalEpisode } from '../game/tacticalDebrief'
import { battleLocation } from '../game/battleLocation'
import { escapeHtml as esc, formatDuration as time } from './commandUi'
import { artillerySummaryHtml } from './artilleryReport'
import { requireLocalePack } from '../i18n'
import { doctrineLessonHtml, doctrineReviewHtml } from './doctrineReview'
// Report sentences are a separate translation pack, loaded with any screen that renders a report.
void requireLocalePack('reports')

/** Keep the explanation's evidence, then the most useful lesson. The full
 * analysis remains attached to the report for institutional review. */
export function playerReportEpisodes(report: TacticalDebrief): TacticalEpisode[] {
  const ordered = [...report.episodes].sort((a, b) => Number(!!b.supportsVerdict) - Number(!!a.supportsVerdict) || b.weight - a.weight)
  const selected: TacticalEpisode[] = []
  for (const episode of ordered) {
    if (selected.some(item => item.id === episode.id || (!episode.supportsVerdict && item.title === episode.title))) continue
    selected.push(episode)
    if (selected.length === 4) break
  }
  return selected
}

/** Four-phase review of a battalion battle. Reports saved before the phase
 * review existed have no `phases` and keep their original layout. The
 * doctrinal points are no longer interleaved with the phases: they form the
 * review grouped by principle (doctrineReviewHtml). */
export function battlePhasesHtml(phases: TacticalDebrief['phases'], level: 2 | 3 = 3, className = ''): string {
  if (!phases?.text) return ''
  const heading = `h${level + 1}`
  const part = (title: string, lines: string[]) => lines.length ? `<section class="battle-phase"><${heading}>${esc(title)}</${heading}>${lines.map(text => `<p>${esc(text)}</p>`).join('')}</section>` : ''
  return `<section data-i18n-system data-i18n-report class="battle-phases${className ? ` ${className}` : ''}"><h${level}>Ход боя по фазам</h${level}>
    ${part('Начало', phases.text.start)}${part('Первое столкновение', phases.text.opening)}${part('Переломные моменты', phases.text.turningPoints)}${part('Финал', phases.text.finale)}
  </section>`
}

/** Top of the report (owner feedback of 14 December 2026): outcome headline,
 * main conclusion, main doctrinal lesson and the task for the next battle. */
export function battalionReportHead(report: TacticalDebrief, record: BattleRecord): string {
  return `<section data-i18n-system data-i18n-report id="replay-instructor" class="command-card replay-instructor">
    <div class="replay-section-head"><strong>${record.outcome === 'victory' ? 'Почему вы победили' : record.outcome === 'defeat' ? 'Почему вы проиграли' : 'Итог боя'}</strong></div>
    <p class="tactical-conclusion">${esc(report.conclusion)}</p>
    <p>${esc(report.summary)}</p>
    ${doctrineLessonHtml(report.doctrine)}
  </section>`
}

/** Phase narrative, key moments, recommendations, artillery and balance: folded below the review. */
export function battalionReportDetails(report: TacticalDebrief, record: BattleRecord): string {
  const episodes = playerReportEpisodes(report)
  return `<details data-i18n-system data-i18n-report class="command-card replay-instructor tactical-details report-details"><summary>Ход боя, ключевые моменты и численность</summary>
    ${battlePhasesHtml(report.phases)}
    ${episodes.length ? `<section class="report-key-moments"><h3>Что изменило ход боя</h3>${episodes.map(episode => `<article class="tactical-episode ${episode.kind}">
      <p class="result-note">${time(episode.seconds)} · ${esc(battleLocation(episode.cell, record.side))}</p>
      <h3>${esc(episode.title)}</h3><p>${esc(episode.assessment || episode.consequence)}</p>
      <button class="replay-insight-jump" type="button" data-insight-seconds="${episode.seconds}" data-insight-col="${episode.cell.col}" data-insight-row="${episode.cell.row}" data-insight-id="${esc(episode.id)}">Смотреть этот момент ↗</button>
      <details><summary>Подробности эпизода</summary><p>${esc(episode.decision)}</p>${episode.assessment ? `<p>${esc(episode.consequence)}</p>` : ''}</details>
    </article>`).join('')}</section>` : ''}
    ${report.recommendations.length ? `<section class="tactical-summary"><h3>В следующем бою</h3><ol>${report.recommendations.slice(0, 3).map(text => `<li>${esc(text)}</li>`).join('')}</ol></section>` : ''}
    ${artillerySummaryHtml(record.artillery)}
    ${report.overview.balance.length ? `<table class="battle-balance"><thead><tr><th>Силы</th><th>Вы</th><th>Противник</th></tr></thead><tbody>${report.overview.balance.map(row => `<tr><th>${esc(row.label)}</th><td>${row.own}</td><td>${row.enemy}</td></tr>`).join('')}</tbody></table>` : ''}
    ${report.overview.course.map(text => `<p class="battle-course">${esc(text)}</p>`).join('')}
  </details>`
}

/** The whole battalion report without a replay map: head, review, details. */
export function battalionReportHtml(report: TacticalDebrief, record: BattleRecord): string {
  return battalionReportHead(report, record) + doctrineReviewHtml(report.doctrine, 'command-card') + battalionReportDetails(report, record)
}
