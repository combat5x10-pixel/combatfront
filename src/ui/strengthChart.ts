import type { Side } from '@core/types'
import { compactStrengthTimeline, strengthAt, type StrengthTimeline } from '../game/strengthTimeline'
import './strengthChart.css'

export interface StrengthChartOptions {
  side?: Side
  /** Inspect a time, or seek an already-open replay; never use this to open one. */
  onSeek?: (seconds: number) => void
  /** Explicit action on an analysis moment, separate from scrubbing the chart. */
  onMomentSeek?: (seconds: number) => void
  seconds?: number
  /** Keep the counters visible while the graph is folded in a small replay panel. */
  compact?: boolean
}

export interface StrengthChartHandle {
  setTime(seconds: number): void
  destroy(): void
}

const WIDTH = 480
const HEIGHT = 206
const LEFT = 46
const RIGHT = WIDTH - 12
const TOP = 14
const BOTTOM = HEIGHT - 30

function escape(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!)
}

function time(seconds: number): string {
  const hundredth = Math.round(Math.max(0, seconds) * 100)
  const fraction = String(hundredth % 100).padStart(2, '0').replace(/0+$/, '')
  return `${Math.floor(hundredth / 6000)}:${String(Math.floor(hundredth / 100) % 60).padStart(2, '0')}${fraction ? `,${fraction}` : ''}`
}

function niceMaximum(value: number): number {
  if (value <= 5) return 5
  const magnitude = 10 ** Math.floor(Math.log10(value))
  return Math.ceil(value / magnitude * 2) / 2 * magnitude
}

/** One count per side; a troop changing location does not change this graph. */
export function mountStrengthChart(
  container: HTMLElement,
  timeline: StrengthTimeline,
  options: StrengthChartOptions = {},
): StrengthChartHandle {
  const abort = new AbortController()
  const ownSide = options.side ?? 'blue'
  const enemySide: Side = ownSide === 'blue' ? 'red' : 'blue'
  const labels: Record<Side, string> = options.side
    ? { [ownSide]: 'Вы', [enemySide]: 'Противник' } as Record<Side, string>
    : { blue: 'Синие', red: 'Красные' }
  const samples = timeline.samples
  // Keep every recorded sample for numerical inspection; bound only the SVG geometry.
  const plotSamples = samples.length > 512 ? compactStrengthTimeline(timeline).samples : samples
  const gaps = timeline.coverage?.gaps ?? []
  const start = samples[0]?.seconds ?? timeline.startSeconds ?? 0
  const recordedEnd = samples[samples.length - 1]?.seconds ?? timeline.endSeconds ?? start
  const end = gaps.reduce((value, gap) => Math.max(value, gap.endSeconds), recordedEnd)
  const span = Math.max(.1, end - start)
  const x = (seconds: number) => LEFT + Math.max(0, Math.min(1, (seconds - start) / span)) * (RIGHT - LEFT)
  const maximum = niceMaximum(samples.reduce((max, sample) => Math.max(max, sample.blue, sample.red), 0))
  const y = (value: number) => BOTTOM - Math.max(0, value) / maximum * (BOTTOM - TOP)
  const brokenBetween = (from: number, to: number) => gaps.some(gap => from < gap.endSeconds && to > gap.startSeconds)
  const path = (side: Side) => plotSamples.map((sample, index) => {
    const previous = plotSamples[index - 1]
    const move = !previous || brokenBetween(previous.seconds, sample.seconds)
    return `${move ? 'M' : 'L'}${x(sample.seconds).toFixed(2)},${y(sample[side]).toFixed(2)}`
  }).join(' ')
  const series = (['blue', 'red'] as const).map(side => `<path class="strength-line ${side}" d="${path(side)}"/>`).join('')
  const ticks = Array.from({ length: 4 }, (_, index) => index * maximum / 3).map(value => `
    <line class="strength-grid" x1="${LEFT}" y1="${y(value)}" x2="${RIGHT}" y2="${y(value)}"/>
    <text class="strength-axis" x="${LEFT - 7}" y="${y(value) + 4}" text-anchor="end">${Math.round(value)}</text>
  `).join('')
  const timeTicks = [start, start + span / 2, end].map((seconds, index) => `
    <text class="strength-axis" x="${x(seconds)}" y="${HEIGHT - 7}" text-anchor="${index === 0 ? 'start' : index === 2 ? 'end' : 'middle'}">${time(seconds)}</text>
  `).join('')
  const gapMarkup = gaps.map(gap => `<rect class="strength-gap" x="${x(gap.startSeconds)}" y="${TOP}" width="${Math.max(1, x(gap.endSeconds) - x(gap.startSeconds))}" height="${BOTTOM - TOP}"/>`).join('')
  const moments = timeline.moments.map((moment, index) => `
    <article class="strength-moment">
      <button type="button" data-strength-moment="${index}"><time>${time(moment.seconds)}</time><strong>${escape(moment.title)}</strong><span aria-hidden="true">↗</span></button>
      <p>${escape(moment.description)}</p>
      <small>${options.onMomentSeek || options.onSeek ? 'Смотреть предпосылки' : 'Окно разбора'}: ${time(moment.evidenceStartSeconds ?? moment.startSeconds)}–${time(moment.evidenceEndSeconds ?? moment.endSeconds)}</small>
      ${moment.events.length ? `<details class="strength-events"><summary>События рядом с изменением</summary>${moment.eventsOmitted > 0 ? `<p class="strength-data-note">Показано ${moment.events.length} из ${moment.eventsAvailable} событий в этом окне.</p>` : ''}<ol>${moment.events.map(event => `<li><time>${time(event.seconds)}</time> ${escape(event.label)}</li>`).join('')}</ol></details>` : ''}
      ${moment.limitedEvidence ? '<p class="strength-data-note">Сводка окна ограничена. Причины изменения требуют проверки по доступному повтору.</p>' : ''}
    </article>
  `).join('')
  const content = `
    <p class="strength-explanation">Все бойцы стороны: на базе, в поле и в пути.</p>
    <div class="strength-plot-wrap">
      <svg class="strength-plot" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Общая численность обеих сторон за время боя. Точные числа доступны под графиком.">
        ${ticks}${gapMarkup}${series}
        ${timeline.moments.map(moment => `<line class="strength-moment-marker" x1="${x(moment.seconds)}" y1="${TOP}" x2="${x(moment.seconds)}" y2="${BOTTOM}"/>`).join('')}
        <line class="strength-cursor" x1="${LEFT}" y1="${TOP}" x2="${LEFT}" y2="${BOTTOM}"/>
        <circle class="strength-point blue" r="4"/><circle class="strength-point red" r="4"/>
        ${timeTicks}
      </svg>
    </div>
    <input class="strength-range" type="range" min="${start}" max="${end > start ? end : start + .1}" step="0.1" value="${start}" aria-label="Время на графике общей численности" ${samples.length < 2 ? 'disabled' : ''}>
    <p class="strength-data-note">${timeline.compacted ? 'В отчёте показана выборка сохранённых замеров с пиками и отмеченными изменениями. ' : ''}Линии соединяют сохранённые замеры. Числа — из сохранённого кадра.${gaps.length ? ' Затенённые участки — пробелы записи.' : ''}</p>
    ${timeline.coverage?.notes.length ? `<p class="strength-coverage">${timeline.coverage.notes.map(escape).join(' ')}</p>` : ''}
    ${moments ? `<details class="strength-moments"><summary>Изменения для разбора · ${timeline.moments.length}</summary><p class="strength-data-note">Отметки выделяют изменения численности. Причины проверяются по событиям до и после них.</p>${moments}</details>` : '<p class="strength-data-note">В доступных замерах резких изменений соотношения не выделено.</p>'}
  `
  container.innerHTML = `
    <section class="strength-chart${options.compact ? ' compact' : ''}" aria-label="Общая численность войск">
      <h3>Общая численность</h3>
      <div class="strength-totals">
        ${[ownSide, enemySide].map(side => `<div class="strength-total ${side}"><span><i aria-hidden="true"></i>${labels[side]}</span><strong data-strength-side="${side}">—</strong></div>`).join('')}
        <div class="strength-balance"><span>Разница</span><strong data-strength-difference>—</strong></div>
      </div>
      <p class="strength-snapshot" data-strength-snapshot></p>
      ${samples.length ? (options.compact ? `<details class="strength-graph-details"><summary>График и изменения</summary>${content}</details>` : content) : '<p class="strength-data-note">В этой записи нет замеров общей численности.</p>'}
    </section>
  `
  const root = container.querySelector<HTMLElement>('.strength-chart')!
  const blue = root.querySelector<HTMLElement>('[data-strength-side="blue"]')!
  const red = root.querySelector<HTMLElement>('[data-strength-side="red"]')!
  const difference = root.querySelector<HTMLElement>('[data-strength-difference]')!
  const snapshot = root.querySelector<HTMLElement>('[data-strength-snapshot]')!
  const range = root.querySelector<HTMLInputElement>('.strength-range')
  const cursor = root.querySelector<SVGLineElement>('.strength-cursor')
  const bluePoint = root.querySelector<SVGCircleElement>('.strength-point.blue')
  const redPoint = root.querySelector<SVGCircleElement>('.strength-point.red')
  let current = Number.NaN

  function setTime(seconds: number): void {
    if (abort.signal.aborted) return
    const at = Number.isFinite(seconds) ? Math.max(0, seconds) : start
    if (at === current) return
    current = at
    const sample = strengthAt(timeline, at)
    blue.textContent = sample ? String(sample.blue) : '—'
    red.textContent = sample ? String(sample.red) : '—'
    const delta = sample ? sample[ownSide] - sample[enemySide] : 0
    difference.textContent = sample ? `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${Math.abs(delta)}` : '—'
    difference.title = options.side ? 'Ваша численность минус численность противника' : 'Численность синих минус численность красных'
    const gap = gaps.find(item => at > item.startSeconds && at < item.endSeconds)
    snapshot.textContent = sample
      ? `Время ${time(at)} · замер ${time(sample.seconds)}${gap ? ' · пробел записи' : ''}${at > recordedEnd ? ' · конец доступной записи' : ''}`
      : `Время ${time(at)} · первый замер ${samples.length ? time(start) : 'недоступен'}`
    if (range) {
      range.value = String(Math.max(start, Math.min(end, at)))
      range.setAttribute('aria-valuetext', sample ? `${time(at)}. ${labels.blue}: ${sample.blue}, ${labels.red}: ${sample.red}. Замер ${time(sample.seconds)}.` : `${time(at)}. Замер недоступен.`)
    }
    if (cursor) {
      cursor.setAttribute('x1', String(x(at)))
      cursor.setAttribute('x2', String(x(at)))
    }
    for (const [point, side] of [[bluePoint, 'blue'], [redPoint, 'red']] as const) {
      if (!point) continue
      point.style.display = sample ? '' : 'none'
      if (sample) {
        point.setAttribute('cx', String(x(sample.seconds)))
        point.setAttribute('cy', String(y(sample[side])))
      }
    }
  }

  function seek(seconds: number): void {
    const at = Math.max(start, Math.min(end, seconds))
    setTime(at)
    options.onSeek?.(at)
  }

  range?.addEventListener('input', () => seek(Number(range.value)), { signal: abort.signal })
  const plot = root.querySelector<SVGSVGElement>('.strength-plot')
  plot?.addEventListener('pointerdown', event => {
    const bounds = plot.getBoundingClientRect()
    if (!bounds.width) return
    const fraction = Math.max(0, Math.min(1, ((event.clientX - bounds.left) / bounds.width * WIDTH - LEFT) / (RIGHT - LEFT)))
    seek(start + fraction * span)
  }, { signal: abort.signal })
  root.querySelectorAll<HTMLButtonElement>('[data-strength-moment]').forEach(button => {
    button.addEventListener('click', () => {
      const moment = timeline.moments[Number(button.dataset.strengthMoment)]
      if (moment) {
        const at = Math.max(start, Math.min(end, moment.evidenceStartSeconds ?? moment.startSeconds))
        seek(at)
        options.onMomentSeek?.(at)
      }
    }, { signal: abort.signal })
  })
  setTime(options.seconds ?? start)
  return {
    setTime,
    destroy() {
      abort.abort()
      root.remove()
    },
  }
}
