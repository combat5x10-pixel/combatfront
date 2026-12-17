import type { Side } from '@core/types'
import type { BattlePhases } from '../game/battlePhases'
import type { DoctrineFinding } from '../game/doctrine/detectors'
import { compactStrengthTimeline, strengthAt, type StrengthTimeline } from '../game/strengthTimeline'
import { DOCTRINE_MARK_LABEL, DOCTRINE_VERDICT, PHASE_TITLE, doctrineStart, phaseSpans } from './doctrineReview'
import { escapeHtml as esc, formatDuration as time } from './commandUi'

/**
 * Combined battle timeline (owner feedback of 17 December 2026): the four
 * phases as a band along the time axis, the doctrinal moments of each side on
 * its own lane, and both sides' total strength, under one cursor. Dragging
 * anywhere on it seeks; a moment marker focuses that moment. Used next to the
 * replay map and, without a map, in saved reports.
 */
export interface BattleTimelineOptions {
  side: Side
  duration: number
  timeline?: StrengthTimeline | null
  phases?: BattlePhases
  findings?: readonly DoctrineFinding[]
  seconds?: number
  onSeek?: (seconds: number) => void
  onFocus?: (index: number) => void
}
export interface BattleTimelineHandle { setTime(seconds: number): void; setFocus(index: number | null): void; layout(): void; destroy(): void }

const SIDE_LABEL: Record<Side, string> = { blue: 'синие', red: 'красные' }

export function mountBattleTimeline(container: HTMLElement, options: BattleTimelineOptions): BattleTimelineHandle {
  const abort = new AbortController()
  const own = options.side, enemy: Side = own === 'blue' ? 'red' : 'blue'
  const duration = Math.max(1, options.duration)
  const pct = (seconds: number) => `${(Math.max(0, Math.min(1, seconds / duration)) * 100).toFixed(3)}%`
  const spans = phaseSpans(options.phases, duration)
  const findings = options.findings ?? []
  const source = options.timeline?.samples.length ? (options.timeline.samples.length > 600 ? compactStrengthTimeline(options.timeline, 600) : options.timeline) : null
  const maximum = Math.max(1, ...(source?.samples ?? []).map(s => Math.max(s.blue, s.red)))
  const path = (side: Side) => (source?.samples ?? []).map((s, i) => `${i ? 'L' : 'M'}${(s.seconds / duration * 1000).toFixed(1)},${(100 - s[side] / maximum * 92).toFixed(1)}`).join(' ')
  const marker = (f: DoctrineFinding, i: number) => `<button type="button" class="bt-mark mark-${f.mark}" style="left:${pct(doctrineStart(f))}" data-bt-focus="${i}" title="${esc(`${time(doctrineStart(f))} · ${DOCTRINE_VERDICT[f.side][f.mark]} · ${DOCTRINE_MARK_LABEL[f.mark]}`)}" aria-label="${esc(`${time(doctrineStart(f))} · ${DOCTRINE_VERDICT[f.side][f.mark]}`)}"></button>`
  const lane = (who: 'own' | 'enemy') => findings.map((f, i) => f.side === who ? marker(f, i) : '').join('')
  container.innerHTML = `<div class="bt" data-i18n-system>
    <div class="bt-labels" aria-hidden="true">
      <span class="bt-l-phase"></span>
      ${findings.length ? `<span class="bt-l-lane side-${own}"><i></i>Вы</span><span class="bt-l-lane side-${enemy}"><i></i>Противник</span>` : ''}
      <span class="bt-l-plot"><b class="side-${own}" data-bt-count="${own}">—</b><b class="side-${enemy}" data-bt-count="${enemy}">—</b></span>
    </div>
    <div class="bt-tracks">
      <div class="bt-phases">${spans.map(s => `<span class="bt-phase phase-${s.phase}" style="left:${pct(s.start)};width:${pct(s.end - s.start)}" title="${esc(`${PHASE_TITLE[s.phase]} · ${time(s.start)}–${time(s.end)}`)}"></span>`).join('')}
        <span class="bt-phase-labels">${spans.map(s => `<span class="bt-phase-label phase-${s.phase}" data-bt-phase-start="${s.start}">${esc(PHASE_TITLE[s.phase])}</span>`).join('')}</span></div>
      ${findings.length ? `<div class="bt-lane side-${own}">${lane('own')}</div><div class="bt-lane side-${enemy}">${lane('enemy')}</div>` : ''}
      <div class="bt-plot">${source ? `<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        ${spans.slice(1).map(s => `<line class="bt-boundary" x1="${(s.start / duration * 1000).toFixed(1)}" x2="${(s.start / duration * 1000).toFixed(1)}" y1="0" y2="100"/>`).join('')}
        <path class="bt-line side-${enemy}" d="${path(enemy)}"/><path class="bt-line side-${own}" d="${path(own)}"/></svg>` : '<p class="bt-empty">Замеров численности нет</p>'}</div>
      <span class="bt-window" hidden></span>
      <span class="bt-cursor"></span>
      <div class="bt-axis"><span>0:00</span><span>${time(duration / 2)}</span><span>${time(duration)}</span></div>
    </div>
    <p class="bt-key"><span class="side-${own}"><i></i>Вы</span> <span class="bt-key-side">${esc(SIDE_LABEL[own])}</span> <span class="side-${enemy}"><i></i>Противник</span> <span class="bt-key-side">${esc(SIDE_LABEL[enemy])}</span> <span class="bt-key-note">Численность, все бойцы стороны</span></p>
  </div>`
  const root = container.querySelector<HTMLElement>('.bt')!
  const tracks = root.querySelector<HTMLElement>('.bt-tracks')!
  const cursor = root.querySelector<HTMLElement>('.bt-cursor')!
  const windowBand = root.querySelector<HTMLElement>('.bt-window')!
  const counts = { [own]: root.querySelector<HTMLElement>(`[data-bt-count="${own}"]`)!, [enemy]: root.querySelector<HTMLElement>(`[data-bt-count="${enemy}"]`)! } as Record<Side, HTMLElement>

  // Phase names sit under their band; a short phase pushes the next name right instead of overlapping it.
  function layout(): void {
    const width = tracks.clientWidth
    if (!width) return
    const labels = Array.from(root.querySelectorAll<HTMLElement>('.bt-phase-label'))
    let right = -Infinity
    const lefts = labels.map(label => { const left = Math.max(Number(label.dataset.btPhaseStart) / duration * width, right + 8); right = left + label.offsetWidth; return left })
    for (let i = labels.length - 1, limit = width; i >= 0; i--) { lefts[i] = Math.min(lefts[i], limit - labels[i].offsetWidth); limit = lefts[i] - 8 }
    labels.forEach((label, i) => { label.style.left = `${Math.max(0, lefts[i])}px` })
  }
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => layout())
  resize?.observe(tracks)
  requestAnimationFrame(layout)

  let dragging = false
  const seekAt = (clientX: number) => {
    const box = tracks.getBoundingClientRect()
    if (!box.width) return
    const at = Math.max(0, Math.min(1, (clientX - box.left) / box.width)) * duration
    setTime(at)
    options.onSeek?.(at)
  }
  tracks.addEventListener('pointerdown', event => {
    if ((event.target as HTMLElement).closest('[data-bt-focus]')) return
    dragging = true
    tracks.setPointerCapture?.(event.pointerId)
    seekAt(event.clientX)
  }, { signal: abort.signal })
  tracks.addEventListener('pointermove', event => { if (dragging) seekAt(event.clientX) }, { signal: abort.signal })
  for (const type of ['pointerup', 'pointercancel'] as const) tracks.addEventListener(type, () => { dragging = false }, { signal: abort.signal })
  root.addEventListener('click', event => {
    const mark = (event.target as HTMLElement).closest<HTMLElement>('[data-bt-focus]')
    if (mark) options.onFocus?.(Number(mark.dataset.btFocus))
  }, { signal: abort.signal })

  let current = Number.NaN
  function setTime(seconds: number): void {
    if (abort.signal.aborted || seconds === current) return
    current = seconds
    cursor.style.left = pct(seconds)
    const sample = options.timeline ? strengthAt(options.timeline, seconds) : null
    for (const side of [own, enemy]) counts[side].textContent = sample ? String(sample[side]) : '—'
  }
  function setFocus(index: number | null): void {
    root.querySelectorAll('.bt-mark.active').forEach(item => item.classList.remove('active'))
    const f = index === null ? undefined : findings[index]
    windowBand.hidden = !f
    if (!f) return
    root.querySelector(`[data-bt-focus="${index}"]`)?.classList.add('active')
    const [t0, t1] = f.window ?? [f.seconds - 5, f.seconds + 15]
    windowBand.style.left = pct(Math.max(0, t0)); windowBand.style.width = pct(Math.max(0, Math.min(duration, t1) - Math.max(0, t0)))
  }
  setTime(options.seconds ?? 0)
  return {
    setTime, setFocus, layout,
    destroy() { abort.abort(); resize?.disconnect(); root.remove() },
  }
}
