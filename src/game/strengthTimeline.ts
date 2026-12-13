import type {AcademyVisualTrace,VisualFrame,VisualOrder} from './academy/visual-trace'
import type { ReplayEvent, ReplayRecording } from '../types'
import { unpackForces, type BrigadeRecording } from './brigade/debrief'

type Side = 'blue' | 'red'
export interface StrengthSample {
  seconds: number
  blue: number
  red: number
  /** Cumulative recorded casualties, not the change in current strength. */
  blueLosses?: number
  redLosses?: number
}
export interface StrengthEvent { seconds: number; label: string; side?: Side; kind?: string }
export interface StrengthMoment {
  id: string
  startSeconds: number
  seconds: number
  endSeconds: number
  before: StrengthSample
  after: StrengthSample
  title: string
  description: string
  events: StrengthEvent[]
  evidenceStartSeconds: number
  evidenceEndSeconds: number
  eventsAvailable: number
  eventsOmitted: number
  limitedEvidence: boolean
}
export interface StrengthGap { startSeconds: number; endSeconds: number; reason: string }
export interface StrengthTimeline {
  revision: 1
  scope: 'total-troops'
  samples: StrengthSample[]
  moments: StrengthMoment[]
  sourceFrames: number
  startSeconds: number
  endSeconds: number
  maxGapSeconds: number
  sampleIntervalSeconds: number
  counting: 'floor-sum-of-recorded-troops'
  compacted?: boolean
  coverage: {
    complete: boolean
    notes: string[]
    gaps: StrengthGap[]
    droppedFrames?: number
    droppedEvents?: number
    eventsAvailable: number
    eventsComplete: boolean
  }
}

const nonnegative = (n: number) => Number.isFinite(n) ? Math.max(0, n) : 0
// Round only after summing all locations: moving a fractional force between
// a base, an outpost and a column must not create an apparent casualty.
const count = (n: number) => Math.floor(nonnegative(n) + 1e-7)
const clock = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`
const balance = (p: StrengthSample) => p.blue - p.red
const share = (p: StrengthSample) => p.blue + p.red ? p.blue / (p.blue + p.red) : .5

/** Last observed value, with its real timestamp. Never invent interpolated troops. */
export function strengthAt(timeline: StrengthTimeline, seconds: number): StrengthSample | null {
  if (!Number.isFinite(seconds) || !timeline.samples.length || seconds < timeline.samples[0].seconds) return null
  let lo = 0, hi = timeline.samples.length - 1
  while (lo < hi) {
    const middle = Math.ceil((lo + hi) / 2)
    if (timeline.samples[middle].seconds <= seconds) lo = middle
    else hi = middle - 1
  }
  return timeline.samples[lo]
}

function eventLabel(event: ReplayEvent): string {
  const names: Record<ReplayEvent['type'], string> = {
    command: 'Принят приказ', 'command-rejected': 'Приказ отклонён',
    'movement-start': 'Начало перемещения', arrival: 'Прибытие отряда', merge: 'Объединение отрядов',
    contact: 'Контакт', casualties: 'Потери', 'artillery-fire': 'Выстрел артиллерии',
    'terrain-effect': 'Влияние местности на огонь', 'artillery-impact': 'Результат артиллерийского удара', 'artillery-hit': 'Попадание по артиллерии', 'position-lost': 'Потеря позиции', 'match-end': 'Конец боя',
  }
  const route = [event.from, event.to].filter(Boolean).map(p => `${String.fromCharCode(65 + p!.col)}${p!.row + 1}`).join(' → ')
  return [names[event.type], route, event.amount === undefined ? '' : `${Math.round(event.amount)} ед.`, event.note?.slice(0, 140)].filter(Boolean).join(' · ')
}

export function buildBattleStrengthTimeline(recording: ReplayRecording): StrengthTimeline {
  // Recovery may copy the last forces into a synthetic terminal frame. That
  // checkpoint contains no new observation of strength and must not be plotted.
  const samples = recording.frames.filter(frame => recording.recoveredFromSeconds === undefined || frame.seconds <= recording.recoveredFromSeconds).map(frame => {
    const totals = { blue: 0, red: 0 }
    for (const force of frame.forces) totals[force.side] += nonnegative(force.troops)
    return { seconds: frame.seconds, blue: count(totals.blue), red: count(totals.red),
      ...(frame.casualties ? { blueLosses: nonnegative(frame.casualties.blue), redLosses: nonnegative(frame.casualties.red) } : {}) }
  })
  const gaps: StrengthGap[] = recording.recoveredFromSeconds === undefined ? [] : [{
    startSeconds: recording.recoveredFromSeconds, endSeconds: recording.durationSeconds,
    reason: 'После остановки записи восстановлен только итог боя',
  }]
  const events = (recording.events ?? []).map(event => ({ seconds: event.seconds, kind: event.type, label: eventLabel(event), ...(event.side ? { side: event.side } : {}) }))
  return buildTimeline(samples, events, { start: 0, end: recording.durationSeconds, gaps,
    notes: recording.events?.length ? [] : ['Журнал приказов и событий отсутствует; причины изменений нельзя восстановить по численности.'] })
}

export function buildBrigadeStrengthTimeline(recording: BrigadeRecording): StrengthTimeline {
  const samples = recording.frames.map(frame => {
    const totals = [0, 0]
    for (const sector of frame.packedForces) for (const force of unpackForces(sector)) totals[force[0]] += nonnegative(force[4])
    for (let side = 0; side < 2; side++) for (const troops of frame.reserve[side] ?? []) totals[side] += nonnegative(troops)
    // captureBrigadeFrame quantizes convoy amount with q(amount), just like troops.
    // Transfer tasks and incoming-reserve promises refer to these same entities.
    for (const convoy of frame.convoys) totals[convoy[0]] += nonnegative(convoy[3])
    const losses = frame.casualties?.reduce((total, sector) => [total[0] + nonnegative(sector[0]), total[1] + nonnegative(sector[1])], [0, 0])
    return { seconds: frame.seconds, blue: count(totals[0] / 100), red: count(totals[1] / 100),
      ...(losses ? { blueLosses: losses[0] / 100, redLosses: losses[1] / 100 } : {}) }
  })
  const district = (sector: number) => `РО-${String(sector + (9 - recording.config.count) / 2 + 1).padStart(2, '0')}`
  const cell = (p: { col: number; row: number }) => `${String.fromCharCode(65 + p.col)}${p.row + 1}`
  const events = recording.events.map(event => ({ seconds: event.seconds, kind: event.kind,
    label: [event.sector >= 0 ? district(event.sector) : '', event.label,
      event.from && event.to ? `${cell(event.from)} → ${cell(event.to)}` : event.to ? `Цель ${cell(event.to)}` : '',
      event.targetSector === undefined ? '' : `Направление ${district(event.targetSector)}`,
      event.amount === undefined ? '' : `${Math.round(event.amount)} ед.`,
    ].filter(Boolean).join(' · ').slice(0, 300), ...(event.side ? { side: event.side } : {}) }))
  return buildTimeline(samples, events, { start: recording.startSeconds, end: recording.durationSeconds,
    interval: recording.sampleInterval, droppedFrames: recording.droppedFrames,
    droppedEvents: recording.droppedEvents + recording.droppedCommands })
}

/** Counts come from the same saved frames as the Academy map, never from ratings. */
export function buildAcademyStrengthTimeline(trace:AcademyVisualTrace,frames:VisualFrame[],orders:VisualOrder[]):StrengthTimeline {
  const samples=frames.map(frame=>{
    const totals={blue:0,red:0}
    for(const unit of frame.units)if(unit[2]!=='gun')totals[unit[1]]+=nonnegative(unit[5])
    return {seconds:frame.seconds,blue:frame.strength?.blue??count(totals.blue),red:frame.strength?.red??count(totals.red),
      ...(frame.casualties?{blueLosses:frame.casualties.blue,redLosses:frame.casualties.red}:{})}
  })
  const names:Record<string,string>={deploy:'Перемещение группы',art_move:'Смена позиции орудия',artillery:'Огонь артиллерии',upgrade:'Укрепление позиции'}
  const events:StrengthEvent[]=orders.map(o=>({seconds:o.seconds,side:o.side,kind:'command',label:names[o.type]??'Приказ'}))
  const notes=['Численность взята из сохранённых кадров. Приказы рядом с изменением сами по себе не доказывают его причину.']
  if(frames.some(f=>!f.strength))notes.push('В старой записи численность подсчитана по округлённым значениям подразделений.')
  return buildTimeline(samples,events,{start:trace.fromSeconds,end:trace.toSeconds,interval:trace.sampleSeconds,notes})
}

interface TimelineOptions {
  start: number; end: number; interval?: number; gaps?: StrengthGap[]; notes?: string[]
  droppedFrames?: number; droppedEvents?: number
}
function buildTimeline(input: StrengthSample[], events: StrengthEvent[], options: TimelineOptions): StrengthTimeline {
  // A terminal checkpoint may replace a provisional checkpoint at the same time.
  const samples = [...new Map(input.filter(p => Number.isFinite(p.seconds)).map(p => [p.seconds, p])).values()].sort((a, b) => a.seconds - b.seconds)
  const intervals = samples.slice(1).map((p, i) => p.seconds - samples[i].seconds)
  const sortedIntervals = [...intervals].sort((a, b) => a - b)
  const interval = options.interval ?? sortedIntervals[Math.floor(sortedIntervals.length / 2)] ?? 0
  const maxGapSeconds = (options.gaps ?? []).reduce((maximum, gap) => Math.max(maximum, gap.endSeconds - gap.startSeconds),
    intervals.reduce((maximum, current) => Math.max(maximum, current), 0))
  const gaps = [...(options.gaps ?? [])]
  const notes = [...(options.notes ?? [])]
  for (let i = 1; i < samples.length; i++) {
    if (samples[i].seconds - samples[i - 1].seconds > Math.max(2, interval * 3) + .001
      && !gaps.some(g => samples[i - 1].seconds >= g.startSeconds && samples[i].seconds <= g.endSeconds)) {
      gaps.push({ startSeconds: samples[i - 1].seconds, endSeconds: samples[i].seconds, reason: 'Нет промежуточных кадров' })
    }
  }
  const start = samples[0]?.seconds ?? options.start, end = samples.at(-1)?.seconds ?? options.start
  if (!samples.length) notes.push('Кадры численности отсутствуют.')
  if (start > options.start + .15) notes.push(`Запись численности начинается с ${clock(start)}.`)
  if (end < options.end - .15) notes.push(`После ${clock(end)} кадров численности нет.`)
  if (interval > 2) notes.push(`Разреженная запись: типичный интервал кадров ${Math.round(interval * 10) / 10} с. Точный момент изменения внутри интервала неизвестен.`)
  if (gaps.length) notes.push('В записи есть пропуски: изменения внутри них и их причины не наблюдались.')
  if (options.droppedFrames) notes.push(`Не сохранено кадров: ${options.droppedFrames}.`)
  if (options.droppedEvents) notes.push(`Не сохранено событий/приказов: ${options.droppedEvents}.`)
  const timeline: StrengthTimeline = {
    revision: 1, scope: 'total-troops', counting: 'floor-sum-of-recorded-troops', samples, moments: [],
    sourceFrames: input.length, startSeconds: start, endSeconds: end, maxGapSeconds, sampleIntervalSeconds: interval,
    coverage: { complete: !!samples.length && start <= options.start + .15 && end >= options.end - .15
      && !gaps.length && !options.droppedFrames && interval <= 2,
      notes, gaps, ...(options.droppedFrames ? { droppedFrames: options.droppedFrames } : {}),
      ...(options.droppedEvents ? { droppedEvents: options.droppedEvents } : {}),
      eventsAvailable: events.length, eventsComplete: events.length > 0 && !options.droppedEvents },
  }
  timeline.moments = findMoments(timeline, events)
  return timeline
}

function findMoments(timeline: StrengthTimeline, inputEvents: StrengthEvent[]): StrengthMoment[] {
  const samples = timeline.samples
  const candidates: Array<{ before: StrengthSample; after: StrengthSample; score: number; attrition: boolean }> = []
  // Windows identify observed changes, not a winning probability or a proven cause.
  for (const window of [5, 15, 30]) {
    let left = 0
    for (let right = 1; right < samples.length; right++) {
      while (left + 1 < right && samples[left + 1].seconds <= samples[right].seconds - window) left++
      const before = samples[left], after = samples[right], elapsed = after.seconds - before.seconds
      if (elapsed <= 0 || elapsed > window * 1.75) continue
      const total = Math.max(1, before.blue + before.red), change = Math.abs(balance(after) - balance(before))
      const shareChange = Math.abs(share(after) - share(before))
      const decrease = Math.max(0, total - after.blue - after.red)
      const shift = change >= Math.max(12, total * .06) && shareChange >= .025
      const attrition = decrease >= Math.max(20, total * .18)
      if (!shift && !attrition) continue
      candidates.push({ before, after, attrition: !shift, score: change / total + shareChange * 2 + decrease / total * .3 })
    }
  }
  candidates.sort((a, b) => b.score - a.score || (a.after.seconds - a.before.seconds) - (b.after.seconds - b.before.seconds))
  const selected: typeof candidates = []
  for (const candidate of candidates) {
    if (selected.some(existing => {
      const intersection = Math.min(existing.after.seconds, candidate.after.seconds) - Math.max(existing.before.seconds, candidate.before.seconds)
      return Math.abs(existing.after.seconds - candidate.after.seconds) < 12 || intersection > .5 * Math.min(existing.after.seconds - existing.before.seconds, candidate.after.seconds - candidate.before.seconds)
    })) continue
    selected.push(candidate)
    if (selected.length === 6) break
  }
  const events = [...inputEvents].filter(e => Number.isFinite(e.seconds)).sort((a, b) => a.seconds - b.seconds)
  return selected.sort((a, b) => a.after.seconds - b.after.seconds).map(({ before, after, attrition }, index) => {
    const evidenceStartSeconds = Math.max(timeline.startSeconds, before.seconds - 25)
    const evidenceEndSeconds = Math.min(timeline.endSeconds, after.seconds + 25)
    const available = events.filter(e => e.seconds >= evidenceStartSeconds && e.seconds <= evidenceEndSeconds)
    const phases = [available.filter(e => e.seconds < before.seconds), available.filter(e => e.seconds >= before.seconds && e.seconds <= after.seconds), available.filter(e => e.seconds > after.seconds)]
    const selectedEvents = phases.flatMap((phase, i) => evidenceEvents(phase, [3, 3, 2][i])).sort((a, b) => a.seconds - b.seconds)
    const delta = balance(after) - balance(before)
    const limitedEvidence = !timeline.coverage.complete || !timeline.coverage.eventsComplete || !available.length || available.length > selectedEvents.length
    return {
      id: `strength-${index}-${after.seconds}`, startSeconds: before.seconds, seconds: after.seconds, endSeconds: after.seconds,
      before, after, title: attrition ? 'Резкое сокращение общих сил' : `Сдвиг соотношения в пользу ${delta > 0 ? 'синих' : 'красных'}`,
      description: `${clock(before.seconds)}–${clock(after.seconds)}: синие ${before.blue} → ${after.blue}, красные ${before.red} → ${after.red}. Разница численности ${signed(balance(before))} → ${signed(balance(after))}. Это окно для проверки предшествующих манёвров и последствий; численность сама по себе не доказывает причину.`,
      events: selectedEvents, evidenceStartSeconds, evidenceEndSeconds,
      eventsAvailable: available.length, eventsOmitted: available.length - selectedEvents.length, limitedEvidence,
    }
  })
}

function signed(n: number) { return n > 0 ? `+${n}` : String(n) }
function evenlySelect<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items
  if (limit === 1) return [items[0]]
  return Array.from({ length: limit }, (_, i) => items[Math.round(i * (items.length - 1) / (limit - 1))])
}
function evidenceEvents(events: StrengthEvent[], limit: number): StrengthEvent[] {
  // Repeated casualty ticks must not crowd every recorded order out of the
  // evidence. Still show all omissions explicitly on the surrounding window.
  const maneuver = events.filter(event => ['command', 'movement-start', 'arrival', 'merge', 'position-lost'].includes(event.kind ?? ''))
  const selected = evenlySelect(maneuver, Math.min(limit, maneuver.length))
  if (selected.length < limit) selected.push(...evenlySelect(events.filter(event => !selected.includes(event)), limit - selected.length))
  return selected
}

/** Bounded report plot. Retains exact samples at selected shifts, gaps and extrema. */
export function compactStrengthTimeline(timeline: StrengthTimeline, maxSamples = 256): StrengthTimeline {
  const samples = timeline.samples
  const budget = Math.max(32, Math.floor(maxSamples))
  if (samples.length <= budget) return timeline
  const selected = new Set<number>([0, samples.length - 1])
  const byTime = new Map(samples.map((sample, index) => [sample.seconds, index]))
  const keepTime = (seconds: number) => { const index = byTime.get(seconds); if (index !== undefined) selected.add(index) }
  for (const moment of timeline.moments) { keepTime(moment.before.seconds); keepTime(moment.after.seconds) }
  // Four endpoint dimensions protect a high or low plateau as well as an isolated spike.
  for (const read of [(p: StrengthSample) => p.blue, (p: StrengthSample) => p.red, balance, share]) {
    let minimum = 0, maximum = 0
    for (let i = 1; i < samples.length; i++) {
      if (read(samples[i]) < read(samples[minimum])) minimum = i
      if (read(samples[i]) > read(samples[maximum])) maximum = i
    }
    selected.add(minimum); selected.add(maximum)
  }
  // Gap metadata remains authoritative even if many gap boundaries exceed budget.
  for (const gap of timeline.coverage.gaps) if (selected.size + 2 <= budget) { keepTime(gap.startSeconds); keepTime(gap.endSeconds) }
  // Iteratively retain the point with greatest deviation from the surrounding
  // retained observations. Both army lines AND their balance contribute, so a
  // narrow peak cannot disappear merely because it falls between uniform bins.
  interface Segment { left: number; right: number; index: number; error: number }
  const segment = (left: number, right: number): Segment => {
    let index = -1, error = -1
    const a = samples[left], b = samples[right], span = b.seconds - a.seconds
    for (let i = left + 1; i < right; i++) {
      const p = samples[i], fraction = span ? (p.seconds - a.seconds) / span : 0
      const blue = Math.abs(p.blue - (a.blue + (b.blue - a.blue) * fraction))
      const red = Math.abs(p.red - (a.red + (b.red - a.red) * fraction))
      const diff = Math.abs(balance(p) - (balance(a) + (balance(b) - balance(a)) * fraction))
      const value = Math.max(blue, red, diff)
      if (value > error || value === error && Math.abs(i - (left + right) / 2) < Math.abs(index - (left + right) / 2)) { index = i; error = value }
    }
    return { left, right, index, error }
  }
  const initial = [...selected].sort((a, b) => a - b)
  const segments = initial.slice(1).map((right, i) => segment(initial[i], right))
  while (selected.size < budget) {
    let best = -1
    for (let i = 0; i < segments.length; i++) if (segments[i].index >= 0 && (best < 0 || segments[i].error > segments[best].error || segments[i].error === segments[best].error && segments[i].right - segments[i].left > segments[best].right - segments[best].left)) best = i
    if (best < 0) break
    const chosen = segments.splice(best, 1)[0]
    selected.add(chosen.index)
    segments.push(segment(chosen.left, chosen.index), segment(chosen.index, chosen.right))
  }
  return { ...timeline, compacted: true, samples: [...selected].sort((a, b) => a - b).map(index => samples[index]) }
}
