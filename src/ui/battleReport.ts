import type { BattleRecord } from '../types'
import type { TacticalDebrief, TacticalEpisode } from '../game/tacticalDebrief'
import { battleLocation } from '../game/battleLocation'
import { escapeHtml as esc, formatDuration as time } from './commandUi'
import { artillerySummaryHtml } from './artilleryReport'
import { requireLocalePack } from '../i18n'
import { doctrineEnemyHtml, doctrineLessonHtml, doctrineReviewHtml, doctrineVerdictHtml, readableDoctrine, type DoctrineRenderOptions } from './doctrineReview'
import './battleReport.css'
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
 * key moments of the report (doctrineReviewHtml). */
export function battlePhasesHtml(phases: TacticalDebrief['phases'], level: 2 | 3 = 3, className = ''): string {
  if (!phases?.text) return ''
  const heading = `h${level + 1}`
  const part = (title: string, lines: string[]) => lines.length ? `<section class="battle-phase"><${heading}>${esc(title)}</${heading}>${lines.map(text => `<p>${esc(text)}</p>`).join('')}</section>` : ''
  return `<section data-i18n-system data-i18n-report class="battle-phases${className ? ` ${className}` : ''}"><h${level}>Ход боя по фазам</h${level}>
    ${part('Начало', phases.text.start)}${part('Первое столкновение', phases.text.opening)}${part('Переломные моменты', phases.text.turningPoints)}${part('Финал', phases.text.finale)}
  </section>`
}

export const OUTCOME_TITLE: Record<BattleRecord['outcome'], string> = { victory: 'Победа', defeat: 'Поражение', draw: 'Ничья', abandoned: 'Бой прекращён' }

/** Top of the report (owner feedback of 17 December 2026): the outcome and
 * «Бой решили:» — the 2–3 decisive moments of both sides as links to their
 * cards — and the enemy design. Reports without a doctrinal review keep their
 * written conclusion here. */
export function battalionReportHead(report: TacticalDebrief, record: BattleRecord, meta = ''): string {
  const review = readableDoctrine(report.doctrine)
  const verdict = doctrineVerdictHtml(review, { side: record.side })
  return `<section data-i18n-system data-i18n-report id="replay-instructor" class="report-hero replay-instructor outcome-${record.outcome}">
    ${meta ? `<p class="hero-eyebrow">${meta}</p>` : ''}
    <h1 class="hero-outcome">${esc(OUTCOME_TITLE[record.outcome] ?? 'Итог боя')}</h1>
    <p class="hero-facts">${esc(`Потери: ваши ${Math.round(record.ownLosses)}, противника ${Math.round(record.enemyLosses)}.`)}</p>
    ${verdict || `<p class="tactical-conclusion">${esc(report.conclusion)}</p>`}
    ${doctrineEnemyHtml(review)}
  </section>`
}

/** Phase narrative, earlier key moments, recommendations, artillery and balance: folded below the review. */
export function battalionReportDetails(report: TacticalDebrief, record: BattleRecord, open = false): string {
  const episodes = playerReportEpisodes(report)
  const review = readableDoctrine(report.doctrine)
  return `<details data-i18n-system data-i18n-report class="replay-instructor tactical-details report-details"${open ? ' open' : ''}><summary>Ход боя, ключевые моменты и численность</summary>
    ${review ? `<p class="tactical-conclusion">${esc(report.conclusion)}</p>` : ''}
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

/** Reading column of the report: key moments by phase, the AI lessons slot,
 * the main lesson and task, then the folded details. */
export function battalionReportBody(report: TacticalDebrief, record: BattleRecord, options: DoctrineRenderOptions = {}): string {
  const review = readableDoctrine(report.doctrine)
  return doctrineReviewHtml(review, '', { side: record.side, phases: report.phases, duration: record.durationSeconds, ...options })
    + doctrineLessonHtml(review) + battalionReportDetails(report, record, !review)
}

/** The whole battalion report without a replay map: head, moments, details. */
export function battalionReportHtml(report: TacticalDebrief, record: BattleRecord): string {
  return battalionReportHead(report, record) + battalionReportBody(report, record)
}
