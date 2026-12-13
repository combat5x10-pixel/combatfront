import type { GridCell, Side } from '../core/types'
import type { ReplayRecording } from '../types'
import type { GroupLineage } from './battleInvestigation'

export const OPERATION_ANALYSIS_REVISION = 1
export interface SupplyChannelObservation {
  id: string
  side: Side
  open: boolean
  /** Engine witnesses on blocked routes, not a claim that one unit alone closes every route. */
  blockedBy: string[]
}
export interface OperationUnit { id: string; side: Side; kind: 'base' | 'outpost' | 'column'; x: number; y: number; troops: number; target?: GridCell }
export interface OperationFrame { seconds: number; sector: number; units: OperationUnit[]; supplyChannels?: SupplyChannelObservation[] }
export interface OperationEvent {
  id: string; seconds: number; sector: number; side?: Side
  kind: 'move' | 'arrival' | 'merge' | 'lost' | 'loss' | 'split'
  entityId?: string; targetId?: string; from?: GridCell; to?: GridCell; amount?: number
}
export interface ObservedOperation {
  id: string; side: Side; sector: number; unitIds: string[]
  startSeconds: number; endSeconds: number; from: GridCell; to: GridCell
  target?: GridCell
  startStrength: number; endStrength: number
  /** Lower bound from consecutive stable identity samples. Never whole-sector casualties. */
  observedLosses: number | null
  outcome: 'reached' | 'stopped' | 'lost' | 'merged' | 'unknown'
  evidenceEventIds: string[]
  lineage: Array<{ kind: 'split' | 'merge'; seconds: number; sourceId: string; targetId: string; eventId: string }>
  partialEffects: Array<{ kind: 'supply-restriction'; channelIds: string[]; startSeconds: number; endSeconds: number; durationSeconds: number; evidenceRefs: string[]; description: string }>
  concurrentOperationIds: string[]
  limitations: string[]
  observation: string
  consequence: string
  replay: { seconds: number; endSeconds: number; sector: number; cell: GridCell }
}
export interface OperationAnalysis {
  revision: typeof OPERATION_ANALYSIS_REVISION
  operations: ObservedOperation[]
  limitations: string[]
}
const family = (id: string) => id.replace(/:outpost$/, '')
const cell = (p: { x: number; y: number }): GridCell => ({ col: Math.round(p.x), row: Math.round(p.y) })
const dist = (a: { col: number; row: number }, b: { col: number; row: number }) => Math.hypot(a.col - b.col, a.row - b.row)
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const grid = (p: GridCell) => `${String.fromCharCode(65 + p.col)}${p.row + 1}`
const round = (n: number) => Math.round(n * 100) / 100

/** AAR facts are independent of declared plans. A group is a stable engine entity;
 * explicit splits/merges connect its history without assigning another group's
 * earlier losses or guessing a commander's intent. Separate routes stay separate. */
export function analyzeObservedOperations(input: { frames: OperationFrame[]; events: OperationEvent[]; endSeconds: number; incomplete?: boolean; exactLosses?: boolean }): OperationAnalysis {
  const frames = [...input.frames].filter(f => f.seconds <= input.endSeconds).sort((a, b) => a.seconds - b.seconds || a.sector - b.sector)
  const events = input.events.filter(e => e.seconds <= input.endSeconds)
  const operations: ObservedOperation[] = [], limitations: string[] = []
  if (input.incomplete) limitations.push('Запись неполна; отсутствие события не доказывает отсутствие действия.')
  if (!frames.some(f => f.units.some(u => u.kind !== 'base' && u.id))) limitations.push('Нет устойчивых идентификаторов действующих групп.')
  if (!frames.some(f => f.supplyChannels)) limitations.push('Состояния каналов пополнения не записаны; влияние групп на логистику не установлено.')
  type Point = { frame: OperationFrame; unit: OperationUnit }
  const tracks = new Map<string, Point[]>()
  for (const frame of frames) {
    const seen = new Set<string>()
    for (const unit of frame.units) {
      if (!unit.id || unit.kind === 'base' || unit.troops <= 0) continue
      const id = `${frame.sector}:${unit.side}:${family(unit.id)}`
      // Simultaneous column/outpost aliases are not two independent forces.
      if (seen.has(id)) continue
      seen.add(id)
      const points = tracks.get(id) ?? []; points.push({ frame, unit }); tracks.set(id, points)
    }
  }
  for (const [trackKey, points] of tracks) {
    const first = points[0], last = points.at(-1)!, id = family(first.unit.id), side = first.unit.side, sector = first.frame.sector
    const localEvents = events.filter(e => e.sector === sector && (e.side === undefined || e.side === side))
    const related = localEvents.filter(e => e.entityId && family(e.entityId) === id || e.targetId && family(e.targetId) === id)
    const move = related.find(e => e.kind === 'move')
    const moved = points.some(p => dist(cell(p.unit), cell(first.unit)) >= 1)
    if (!moved && !move && first.unit.kind !== 'column') continue
    const creation = related.find(e => e.kind === 'split' && e.targetId && family(e.targetId) === id)
    const startSeconds = move?.seconds ?? creation?.seconds ?? first.frame.seconds
    const target = move?.to ?? first.unit.target
    const lineage = related.filter(e => (e.kind === 'merge' || e.kind === 'split') && e.entityId && e.targetId).map(e => ({
      kind: e.kind as 'merge' | 'split', seconds: e.seconds, sourceId: family(e.entityId!), targetId: family(e.targetId!), eventId: e.id,
    }))
    const merge = related.find(e => e.kind === 'merge' && e.entityId && family(e.entityId) === id)
    const disappearance = related.find(e => e.kind === 'lost' && e.entityId && family(e.entityId) === id
      && (input.exactLosses || !lineage.some(l => l.sourceId === id && Math.abs(l.seconds - e.seconds) <= 1.1)))
    const arrival = related.find(e => e.kind === 'arrival' && e.entityId && family(e.entityId) === id && (!target || e.to && dist(e.to, target) === 0))
    const endSeconds = Math.min(input.endSeconds, merge?.seconds ?? disappearance?.seconds ?? last.frame.seconds)
    const gap = points.some((p, i) => i > 0 && p.frame.seconds - points[i - 1].frame.seconds > 2.1)
    const missingEnd = !merge && !disappearance && last.frame.seconds < input.endSeconds - 2.1
    const reached = !!target && (arrival || points.some(p => dist(cell(p.unit), target) === 0 && p.unit.kind === 'outpost'))
    const outcome: ObservedOperation['outcome'] = gap || missingEnd ? 'unknown' : reached ? 'reached' : merge ? 'merged' : disappearance ? 'lost' : target ? 'stopped' : 'unknown'
    let losses = 0
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i]
      if (b.frame.seconds - a.frame.seconds > 2.1) continue
      if (lineage.some(l => l.seconds >= a.frame.seconds && l.seconds <= b.frame.seconds)) continue
      losses += Math.max(0, a.unit.troops - b.unit.troops)
    }
    if (disappearance && disappearance.seconds - last.frame.seconds <= 2.1) losses += last.unit.troops
    if (input.exactLosses) losses = related.filter(e => (e.kind === 'loss' || e.kind === 'lost') && e.entityId && family(e.entityId) === id).reduce((total, e) => total + (e.amount ?? 0), 0)
    const lossesKnown = !gap || !!input.exactLosses
    const startStrength = creation?.amount ?? first.unit.troops
    const unitIds = [...new Set(points.map(p => p.unit.id))]
    const partialEffects: ObservedOperation['partialEffects'] = []
    const sectorFrames = frames.filter(f => f.sector === sector && f.seconds >= startSeconds && f.seconds <= endSeconds)
    // Each channel is counted once per interval. Multiple blockers share the
    // observed effect; their contributions are not additive or counterfactual.
    const active = new Map<string, { start: number; last: number; refs: string[] }>()
    const finish = (channelId: string) => {
      const span = active.get(channelId); if (!span) return
      if (span.last > span.start) partialEffects.push({ kind: 'supply-restriction', channelIds: [channelId], startSeconds: span.start, endSeconds: span.last,
        durationSeconds: round(span.last - span.start), evidenceRefs: span.refs,
        description: `Канал ${channelId} был закрыт в наблюдаемых кадрах ${clock(span.start)}–${clock(span.last)}; эта группа зафиксирована среди препятствий на маршруте. Это совместный эффект препятствий, а не доказательство единоличной блокады базы.` })
      active.delete(channelId)
    }
    for (const frame of sectorFrames) {
      const witnessed = new Set<string>()
      for (const channel of frame.supplyChannels ?? []) {
        if (channel.side === side || channel.open || !channel.blockedBy.some(blocker => family(blocker) === id)) continue
        witnessed.add(channel.id)
        const previous = active.get(channel.id)
        if (previous && frame.seconds - previous.last > 2.1) finish(channel.id)
        const span = active.get(channel.id) ?? { start: frame.seconds, last: frame.seconds, refs: [] }
        span.last = frame.seconds
        // Endpoints plus channel ID resolve the complete source interval.
        const ref = `frame:${sector}:${frame.seconds}:channel:${channel.id}`
        span.refs = span.refs.length ? [span.refs[0], ref] : [ref]
        active.set(channel.id, span)
      }
      for (const channelId of [...active.keys()]) if (!witnessed.has(channelId)) finish(channelId)
    }
    for (const channelId of [...active.keys()]) finish(channelId)
    const ownLimitations = [
      'Указанная клетка — наблюдаемая цель перемещения; стратегический замысел не установлен.',
      ...(gap ? ['В траектории есть пробелы; её непрерывность и итог не подтверждены.'] : []),
      ...(missingEnd ? ['Исчезновение группы не связано с событием потери или объединения.'] : []),
      ...(lineage.length ? ['Изменения численности в моменты разделения/объединения исключены из оценки потерь.'] : []),
    ]
    const resultText = { reached: 'Группа достигла указанной клетки.', stopped: 'До конца наблюдаемого эпизода группа не достигла указанной клетки.', lost: 'Группа потеряна до достижения указанной клетки.', merged: 'Группа объединилась с другой; дальнейший результат принадлежит объединённому составу.', unknown: 'Локальный итог по имеющимся данным не установлен.' }[outcome]
    operations.push({ id: `observed-${trackKey}`, side, sector, unitIds, startSeconds, endSeconds,
      from: move?.from ?? creation?.from ?? cell(first.unit), to: cell(last.unit), ...(target ? { target } : {}), startStrength: round(startStrength), endStrength: disappearance ? 0 : round(last.unit.troops),
      observedLosses: lossesKnown ? round(losses) : null, outcome, evidenceEventIds: [...new Set(related.map(e => e.id))], lineage, partialEffects, concurrentOperationIds: [], limitations: ownLimitations,
      observation: `Группа ${id}: ${clock(startSeconds)}–${clock(endSeconds)}, ${grid(move?.from ?? creation?.from ?? cell(first.unit))} → ${grid(cell(last.unit))}${target ? `, указанная цель ${grid(target)}` : ''}. Численность ${Math.round(startStrength)} → ${disappearance ? 0 : Math.round(last.unit.troops)}.`,
      consequence: `${resultText}${!lossesKnown ? ' Потери группы достоверно не установлены.' : input.exactLosses ? ` Боевые потери группы по событиям движка: ${Math.round(losses)}.` : ` Наблюдаемое сокращение вне разделений и объединений: не менее ${Math.round(losses)}.`}${partialEffects.length ? ` Частичный полезный эффект подтверждён: ограничение ${partialEffects.length} интервалов каналов пополнения; детали приведены отдельно.` : ' Отдельный полезный эффект на пополнение по записи не подтверждён.'}`,
      replay: { seconds: startSeconds, endSeconds, sector, cell: move?.from ?? creation?.from ?? cell(first.unit) },
    })
  }
  operations.sort((a, b) => a.startSeconds - b.startSeconds || a.sector - b.sector || a.id.localeCompare(b.id))
  for (const operation of operations) if (operation.partialEffects.length) {
    operation.concurrentOperationIds = operations.filter(other => other !== operation && other.side === operation.side
      && (other.sector !== operation.sector || dist(other.from, operation.from) >= 3)
      && operation.partialEffects.some(effect => other.startSeconds < effect.endSeconds && other.endSeconds > effect.startSeconds)).map(other => other.id)
    if (operation.concurrentOperationIds.length) operation.consequence += ` В это время действовали отдельные группы (${operation.concurrentOperationIds.length}); намеренное взаимодействие не доказано.`
  }
  return { revision: OPERATION_ANALYSIS_REVISION, operations, limitations }
}

export function analyzeBattalionOperations(recording: ReplayRecording, lineages: GroupLineage[] = []): OperationAnalysis {
  const endSeconds = Math.min(recording.durationSeconds, recording.recoveredFromSeconds ?? Infinity)
  const kinds: Partial<Record<NonNullable<ReplayRecording['events']>[number]['type'], OperationEvent['kind']>> = { 'movement-start': 'move', arrival: 'arrival', merge: 'merge', 'position-lost': 'lost' }
  return analyzeObservedOperations({ endSeconds, incomplete: recording.recoveredFromSeconds !== undefined,
    frames: recording.frames.map(f => ({ seconds: f.seconds, sector: 0, supplyChannels: f.supplyChannels,
      units: f.forces.filter(p => p.id).map(p => ({ ...p, id: p.id!, ...(p.targetX != null && p.targetY != null ? { target: { col: p.targetX, row: p.targetY } } : {}) })) })),
    events: [...(recording.events ?? []).filter(e => kinds[e.type]).map(e => ({ ...e, sector: 0, kind: kinds[e.type]! })),
      ...lineages.filter(l => l.kind === 'split').map(l => ({ id: l.id, seconds: l.seconds, sector: 0, side: l.side, kind: 'split' as const, entityId: l.sourceId, targetId: l.targetId }))],
  })
}
