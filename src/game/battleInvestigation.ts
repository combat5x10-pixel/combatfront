import type { GridCell, Side } from '@core/types'
import { CONFIG } from '@core/mechanics/mechanic1/config'
import type { BattleRecord, ReplayEvent, ReplayForce, ReplayFrame, ReplayRecording } from '../types'
import { gridReference } from './battleLocation'

export const INVESTIGATION_REVISION = 3
export type HypothesisStatus = 'supported' | 'contradicted' | 'insufficient'
export type BattleMechanism = 'concentration' | 'uncovered-approach' | 'blocked-concentration' | 'artillery-preparation' | 'advancing-disengagement' | 'withdrawal' | 'lateral-disengagement' | 'flanking-manoeuvre' | 'sector-breakthrough' | 'artillery-attrition'
export interface InvestigationEvidence {
  id: string
  kind: 'trajectory' | 'local-balance' | 'lineage' | 'objective' | 'artillery-impact' | 'global-losses' | 'observation'
  scope: 'group' | 'local' | 'battle'
  seconds: number
  endSeconds?: number
  entityIds: string[]
  eventIds: string[]
  description: string
}
export interface BattleHypothesis {
  id: string
  mechanism: BattleMechanism
  side: Side
  favorable: boolean | null
  startSeconds: number
  endSeconds: number
  status: HypothesisStatus
  claim: string
  reason: string
  evidenceIds: string[]
  counterEvidenceIds: string[]
  missingEvidence: string[]
  episodeId?: string
  impact: number
  /** An observed chain reaches the terminal objective; not a simulated counterfactual. */
  outcomeLinked: boolean
  /** Confidence in the link to the result, separately from evidence for the local mechanism. */
  outcomeConfidence?: 'direct' | 'likely' | 'episode'
  measurements?: { committed?: number; contactStrength?: number; defenders?: number; remaining?: number; artilleryLosses?: number; opposingArtilleryLosses?: number; forwardBefore?: number; forwardAfter?: number }
}
export interface InvestigationEpisode {
  id: string
  startSeconds: number
  endSeconds: number
  side: Side
  entityIds: string[]
  cell: GridCell
  mechanism: BattleMechanism
  observation: string
  consequence: string
  recommendation: string
  evidenceIds: string[]
}
export interface GroupLineage {
  id: string
  kind: 'split' | 'merge'
  seconds: number
  side: Side
  sourceId: string
  targetId: string
  percentage?: number
  evidenceEventIds: string[]
}
export interface BattleInvestigation {
  revision: typeof INVESTIGATION_REVISION
  headline: string
  mainHypothesisId?: string
  outcomeFactorIds?: string[]
  hypotheses: BattleHypothesis[]
  evidence: InvestigationEvidence[]
  episodes: InvestigationEpisode[]
  lineages: GroupLineage[]
  limitations: string[]
}
interface Sample { frame: ReplayFrame; force: ReplayForce }
const family = (id = '') => id.replace(/:outpost$/, '')
const key = (side: Side, id: string) => `${side}:${family(id)}`
const place = (p: { x: number; y: number }): GridCell => ({ col: Math.round(p.x), row: Math.round(p.y) })
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
const same = (p: { x: number; y: number }, c: GridCell) => Math.round(p.x) === c.col && Math.round(p.y) === c.row
const direction = (side: Side) => side === 'blue' ? 1 : -1
const advance = (a: { y: number }, b: { y: number }, side: Side) => (a.y - b.y) * direction(side)
const stamp = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const total = (forces: ReplayForce[]) => forces.reduce((n, p) => n + Math.max(0, p.troops), 0)
const unique = <T>(values: T[]) => [...new Set(values)]

/** The command's withdrawal percentage is a mechanic, not the purpose of the maneuver. */
export function disengagementDirection(from: GridCell, to: GridCell, side: Side): 'advance' | 'retreat' | 'lateral' {
  const forward = (from.row - to.row) * direction(side)
  return forward >= 1 ? 'advance' : forward <= -1 ? 'retreat' : 'lateral'
}

/** Replay-only causal investigation. Observed mechanisms are supported or
 * challenged by local facts; a favorable global loss ratio is never proof.
 * No intent, unavailable decision-time intel or unrun counterfactual is inferred. */
export function investigateBattle(recording: ReplayRecording, record: BattleRecord): BattleInvestigation {
  const end = Math.min(record.durationSeconds, recording.durationSeconds, recording.recoveredFromSeconds ?? Infinity)
  const frames = recording.frames.filter(f => f.seconds <= end).sort((a, b) => a.seconds - b.seconds)
  const events = (recording.events ?? []).filter(e => e.seconds <= end)
  const commandKey = (side: Side, from: GridCell, to: GridCell) => `${side}:${from.col},${from.row}:${to.col},${to.row}`
  const commandsByRoute = new Map<string, ReplayEvent[]>()
  for (const event of events) if (event.type === 'command' && event.accepted !== false && event.action === 'deploy' && event.side && event.from && event.to) {
    const route = commandKey(event.side, event.from, event.to), list = commandsByRoute.get(route) ?? []
    list.push(event); commandsByRoute.set(route, list)
  }
  const strengthCache = new WeakMap<ReplayFrame, Record<Side, number>>()
  const sideStrength = (frame: ReplayFrame, side: Side) => {
    let values = strengthCache.get(frame)
    if (!values) { values = { blue: 0, red: 0 }; for (const force of frame.forces) values[force.side] += Math.max(0, force.troops); strengthCache.set(frame, values) }
    return values[side]
  }
  const hypotheses: BattleHypothesis[] = [], evidence: InvestigationEvidence[] = [], episodes: InvestigationEpisode[] = [], lineages: GroupLineage[] = [], limitations: string[] = []
  const result: BattleInvestigation = { revision: INVESTIGATION_REVISION, headline: '', hypotheses, evidence, episodes, lineages, limitations }
  if (frames.length < 2) { limitations.push('Не записана последовательность положения групп; итоговые потери не устанавливают причины исхода.'); return result }
  if (frames[0].seconds > 1) limitations.push(`Начало до ${stamp(frames[0].seconds)} отсутствует: происхождение уже собранных групп неизвестно.`)
  if (recording.recoveredFromSeconds != null || frames.at(-1)!.seconds < record.durationSeconds - 1) limitations.push('Завершение непрерывной записи отсутствует; связь наблюдаемого эпизода с исходом не подтверждается.')
  const gaps = frames.flatMap((f, i) => i && f.seconds - frames[i - 1].seconds > 2 ? [{ start: frames[i - 1].seconds, end: f.seconds }] : [])
  if (gaps.length) limitations.push('Внутри пробелов запись не доказывает маршруты, бездействие или непрерывность манёвра.')
  limitations.push('Локальная численность — наблюдаемая расстановка в повторе, а не расчёт доступного огня. Контрфактические варианты не симулировались.')
  const tracks = new Map<string, Sample[]>()
  for (const frame of frames) for (const force of frame.forces) {
    if (!force.id || force.troops <= 0) continue
    const k = key(force.side, force.id), samples = tracks.get(k) ?? []
    // The engine derives :outpost from its arriving column. A simultaneous
    // alias would be ambiguous; do not double count it as one group.
    if (samples.at(-1)?.frame === frame) continue
    samples.push({ frame, force }); tracks.set(k, samples)
  }
  const frameBefore = (t: number): ReplayFrame | undefined => {
    let lo = 0, hi = frames.length
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (frames[mid].seconds < t - 1e-6) lo = mid + 1; else hi = mid }
    return frames[lo - 1]
  }
  const continuous = (a: Sample, b: Sample) => b.frame.seconds > a.frame.seconds && b.frame.seconds - a.frame.seconds <= 2
    && distance(a.force, b.force) <= CONFIG.troopSpeed * 1.25 * (b.frame.seconds - a.frame.seconds) + .25
  function addEvidence(item: InvestigationEvidence) { if (!evidence.some(e => e.id === item.id)) evidence.push(item); return item.id }

  // Directed lineage: only explicit recorder merges or a unique command and
  // newly created column with a matching source and conserved troop transfer.
  for (const event of events) {
    if (event.type === 'merge' && event.entityId && event.targetId && event.side && event.amount != null && event.amount > 0) {
      if (family(event.entityId) !== family(event.targetId)) lineages.push({ id: `lineage-${event.id}`, kind: 'merge', side: event.side, seconds: event.seconds, sourceId: family(event.entityId), targetId: family(event.targetId), evidenceEventIds: [event.id] })
      continue
    }
    if (event.type !== 'movement-start' || !event.entityId || !event.side || !event.from || !event.to) continue
    const child = tracks.get(key(event.side, event.entityId))?.[0]
    if (!child || child.force.kind !== 'column' || Math.abs(child.frame.seconds - event.seconds) > 1.1) continue
    const commands = (commandsByRoute.get(commandKey(event.side, event.from, event.to)) ?? [])
      .filter(e => e.seconds <= event.seconds + .05 && e.seconds >= event.seconds - .15)
    if (commands.length !== 1) continue
    const command = commands[0], before = frameBefore(command.seconds)
    if (!before || command.seconds - before.seconds > 1.1) continue
    const sources = before.forces.filter(p => p.side === event.side && p.kind !== 'column' && p.id && same(p, event.from!))
    if (sources.length !== 1) continue
    const source = sources[0], expected = source.troops * (command.percentage ?? 100) / 100
    if (child.force.troops > expected + 1 || child.force.troops < expected * .9 || family(source.id) === family(event.entityId)) continue
    lineages.push({ id: `lineage-${event.id}`, kind: 'split', side: event.side, seconds: event.seconds, sourceId: family(source.id), targetId: family(event.entityId), percentage: command.percentage ?? 100, evidenceEventIds: [command.id, event.id] })
  }
  for (const link of lineages) addEvidence({ id: link.id, kind: 'lineage', scope: 'group', seconds: link.seconds, entityIds: [link.sourceId, link.targetId], eventIds: link.evidenceEventIds,
    description: link.kind === 'split' ? `Из ${link.sourceId} выделена группа ${link.targetId} (${link.percentage}%).` : `${link.sourceId} объединилась с ${link.targetId}; дальнейший результат принадлежит объединённой группе.` })

  // Follow the main branch after a 50–100% split; minor detachments stay their
  // own episodes. Merges preserve both IDs but never attribute the target's
  // earlier actions or all subsequent casualties to the arriving component.
  const outgoing = new Map<string, GroupLineage[]>()
  for (const link of lineages) { const k = key(link.side, link.sourceId), list = outgoing.get(k) ?? []; list.push(link); outgoing.set(k, list) }
  const traces: Array<{ samples: Sample[]; links: GroupLineage[]; broken: boolean }> = []
  for (const [trackKey, track] of tracks) {
    if (track[0].force.kind === 'base') continue
    const firstMaterial = track.findIndex(s => s.force.troops >= Math.max(3, Math.min(12, sideStrength(s.frame, s.force.side) * .06)))
    if (firstMaterial < 0) continue
    let current = track, index = firstMaterial, currentKey = trackKey
    const samples: Sample[] = [], links: GroupLineage[] = [], visited = new Set<string>([trackKey])
    let broken = false
    while (index < current.length) {
      const sample = current[index]
      if (samples.length && !continuous(samples.at(-1)!, sample)) { broken = true; break }
      samples.push(sample)
      const next = current[index + 1]
      const branch = (outgoing.get(currentKey) ?? []).filter(l => l.seconds > sample.frame.seconds && l.seconds <= (next?.frame.seconds ?? sample.frame.seconds + 2)
        && (l.kind === 'merge' || (l.percentage ?? 0) >= 50)).sort((a, b) => a.seconds - b.seconds)[0]
      const targetKey = branch && key(branch.side, branch.targetId), target = targetKey && tracks.get(targetKey)
      const targetIndex = branch && target ? target.findIndex(s => s.frame.seconds >= branch.seconds) : -1
      if (branch && target && targetKey && targetIndex >= 0 && !visited.has(targetKey) && continuous(sample, target[targetIndex])) {
        links.push(branch); visited.add(targetKey); current = target; index = targetIndex; currentKey = targetKey; continue
      }
      index++
    }
    if (samples.length >= 2) traces.push({ samples, links, broken })
  }

  const examined = new Set<string>()
  for (const trace of traces.sort((a, b) => b.samples[0].force.troops - a.samples[0].force.troops || a.samples[0].frame.seconds - b.samples[0].frame.seconds)) {
    const { samples, links, broken } = trace
    const origin = samples[0], finish = samples.at(-1)!, side = origin.force.side, enemy: Side = side === 'blue' ? 'red' : 'blue'
    if (finish.frame.seconds - origin.frame.seconds < 1.5) continue
    const identity = key(side, family(finish.force.id))
    if (examined.has(identity)) continue
    examined.add(identity)
    // Skip idle preparation before the movement, retaining the concentration
    // checkpoint and the full connected episode afterwards.
    const firstMove = samples.findIndex(s => advance(origin.force, s.force, side) >= .5)
    const approach = firstMove > 0 ? samples.slice(Math.max(0, firstMove - 1)) : samples
    const start = approach[0]
    const forward = advance(start.force, finish.force, side)
    const ids = unique(approach.map(s => family(s.force.id)))
    const prefix = `investigation-${side}-${family(origin.force.id)}-${start.frame.tick}`
    const trajectoryId = addEvidence({ id: `${prefix}-track`, kind: 'trajectory', scope: 'group', seconds: start.frame.seconds, endSeconds: finish.frame.seconds, entityIds: ids,
      eventIds: unique(links.flatMap(l => l.evidenceEventIds)), description: `${stamp(start.frame.seconds)}–${stamp(finish.frame.seconds)}: ${gridReference(place(start.force))} → ${gridReference(place(finish.force))}; ${Math.round(start.force.troops)} → ${Math.round(finish.force.troops)} бойцов. ${links.length ? 'Продолжение прослежено по зарегистрированным разделениям/объединениям.' : 'Прослежена одна идентифицируемая группа.'}` })
    const local = approach.map(s => ({ sample: s, opponents: s.frame.forces.filter(p => p.side === enemy && p.troops > 0 && distance(p, s.force) <= 4) }))
    const encounter = local.find(l => l.opponents.length > 0 && l.opponents.some(p => advance(l.sample.force, p, side) >= -.5))
    const mass = start.force.troops >= Math.max(8, sideStrength(start.frame, side) * .12)
    const opposition = encounter ? total(encounter.opponents) : 0
    const numerical = !!encounter && encounter.sample.force.troops >= opposition * 1.3
    const barrier = encounter?.opponents.filter(p => advance(encounter.sample.force, p, side) >= -.5)
    const barrierIds = new Set((barrier ?? []).map(p => family(p.id)).filter(Boolean))
    const groupIds = new Set(ids)
    const metResistance = approach.some(s => s.frame.forces.some(p => p.side === enemy && barrierIds.has(family(p.id))
      && p.troops > 0 && Math.max(Math.abs(p.x - s.force.x), Math.abs(p.y - s.force.y)) <= 1.05))
      || events.some(e => e.type === 'contact' && e.note !== 'Контакт завершён' && e.seconds >= start.frame.seconds && e.seconds <= finish.frame.seconds
        && ((groupIds.has(family(e.entityId)) && barrierIds.has(family(e.targetId))) || (groupIds.has(family(e.targetId)) && barrierIds.has(family(e.entityId)))))
    const crossed = metResistance && !!barrier?.length && barrier.some(p => advance(p, finish.force, side) >= 1)
      && forward >= 3 && finish.force.troops >= 8
    const wentRear = (side === 'blue' ? finish.force.y < 5 && start.force.y >= 5 : finish.force.y > 14 && start.force.y <= 14) && forward >= 3
    const localId = addEvidence({ id: `${prefix}-balance`, kind: 'local-balance', scope: 'local', seconds: (encounter?.sample ?? start).frame.seconds, entityIds: unique([family((encounter?.sample ?? start).force.id), ...(encounter?.opponents ?? []).map(p => family(p.id)).filter(Boolean)]), eventIds: [],
      description: encounter ? `При сближении: ${Math.round(encounter.sample.force.troops)} бойцов в прослеженной группе; в радиусе четырёх клеток — ${Math.round(opposition)} противника. Это численность в окрестности, не оценка их огневой доступности.` : 'В наблюдаемом подходе противостоящие силы в радиусе четырёх клеток не зафиксированы.' })
    const terminalIndex = approach.findIndex((s, i) => i > 0 && s.frame.artillery.some(g => g.side === enemy && g.hp <= 0)
      && approach[i - 1].frame.artillery.some(g => g.side === enemy && g.hp > 0)
      && s.force.kind !== 'column' && s.force.ready !== false
      && s.frame.artillery.some(g => g.side === enemy && Math.max(Math.abs(g.x - s.force.x), Math.abs(g.y - s.force.y)) <= 1.05)
      && approach[i - 1].frame.artillery.some(g => g.side === enemy && Math.max(Math.abs(g.x - approach[i - 1].force.x), Math.abs(g.y - approach[i - 1].force.y)) <= 1.05))
    const terminal = terminalIndex >= 0 && recording.recoveredFromSeconds == null && record.reason === 'captured'
      && approach[terminalIndex].frame.seconds >= record.durationSeconds - 1
      && !events.some(e => e.type === 'artillery-impact' && e.targetKind === 'artillery' && e.side === side && (e.amount ?? 0) > 0
        && e.seconds > approach[terminalIndex - 1].frame.seconds && e.seconds <= approach[terminalIndex].frame.seconds)
      && ((record.outcome === 'victory' && side === record.side) || (record.outcome === 'defeat' && side !== record.side))
    const evidenceIds = [trajectoryId, localId, ...links.map(l => l.id)]
    if (terminal) evidenceIds.push(addEvidence({ id: `${prefix}-objective`, kind: 'objective', scope: 'group', seconds: approach[terminalIndex - 1].frame.seconds, endSeconds: approach[terminalIndex].frame.seconds, entityIds: ids, eventIds: [], description: 'Та же прослеженная группа находилась в наземном контакте у орудия до и во время его нейтрализации в конце боя.' }))
    const who = side === record.side ? 'вашей группы' : 'группы противника'
    const casualtyTransfer = events.some(e => e.type === 'command' && e.action === 'deploy' && e.side === side && e.accepted !== false && e.from && approach.some(s => Math.abs(s.frame.seconds - e.seconds) <= 1.1 && same(s.force, e.from!)))
      || links.length > 0
    const materialReduction = !casualtyTransfer && finish.force.troops < start.force.troops * .7
    const attemptedAdvance = approach.some(s => s.force.kind === 'column' && s.force.targetY != null && advance(s.force, { y: s.force.targetY }, side) >= 1)
      || approach.some(s => advance(start.force, s.force, side) >= 1)
      || events.some(e => e.type === 'movement-start' && e.side === side && groupIds.has(family(e.entityId)) && e.from && e.to
        && e.seconds >= start.frame.seconds - 1 && e.seconds <= finish.frame.seconds && (e.from.row - e.to.row) * direction(side) >= 1)
    const missing = [ ...(broken ? ['Непрерывный след группы обрывается.'] : []), ...(links.some(l => l.kind === 'merge') ? ['После объединения индивидуальный вклад прибывшей части не отделяется от вклада принимающей группы.'] : []) ]
    const baseHypothesis = { side, favorable: side === record.side, startSeconds: start.frame.seconds, endSeconds: finish.frame.seconds, evidenceIds, counterEvidenceIds: [] as string[], missingEvidence: missing, episodeId: prefix, impact: start.force.troops + Math.max(0, forward) * 3, outcomeLinked: terminal,
      measurements: { committed: Math.round(start.force.troops), contactStrength: Math.round(encounter?.sample.force.troops ?? start.force.troops), defenders: Math.round(opposition), remaining: Math.round(finish.force.troops) } }
    let mechanism: BattleMechanism | undefined
    if (mass) {
      const success = numerical && crossed
      const rejected = !broken && attemptedAdvance && forward < 1 && materialReduction
      hypotheses.push({ ...baseHypothesis, id: `${prefix}-concentration`, mechanism: 'concentration', status: success ? 'supported' : rejected ? 'contradicted' : 'insufficient',
        claim: `Сосредоточение сил обеспечило местный численный перевес и преодоление рубежа ${who}.`,
        reason: success ? `Группа из ${Math.round(start.force.troops)} бойцов подошла с перевесом ${Math.round(encounter!.sample.force.troops)} против ${Math.round(opposition)} в окрестности и затем прошла за расположение встреченных защитников.`
          : rejected ? 'Крупная группа не продвинулась за рубеж, а её численность существенно сократилась. Сам факт сосредоточения не подтверждает успешный прорыв.'
            : !encounter ? 'Сосредоточение наблюдается, но преодоление сопоставимого сопротивления не установлено: возможно, решающим было расположение противника.'
              : !numerical ? 'Крупная численность группы не создала подтверждённого местного численного перевеса.' : !metResistance ? 'Численный перевес в окрестности наблюдается, но контакта с защитниками этого рубежа нет: движение мимо их ряда может быть обходом, а не силовым прорывом.' : 'Перевес наблюдается, но успешное преодоление обороняемого рубежа в непрерывной записи не подтверждено.',
        counterEvidenceIds: rejected ? [trajectoryId] : [], missingEvidence: [...missing, ...(!success && !rejected ? ['Нет полной цепочки «сосредоточение → местный перевес → преодоление рубежа».'] : [])] })
      if (success) mechanism = 'concentration'
      if (rejected) {
        mechanism = 'blocked-concentration'
        hypotheses.push({ ...baseHypothesis, favorable: side !== record.side, outcomeLinked: false, id: `${prefix}-blocked`, mechanism, status: 'supported', claim: `Сосредоточение ${who} не превратилось в продвижение.`, reason: `Группа осталась у исходного рубежа: ${Math.round(start.force.troops)} → ${Math.round(finish.force.troops)} бойцов. Запись не показывает разделения или пополнения; причина снижения численности не распределяется между отдельными огневыми средствами.` })
      }
    }
    const away = approach.map(s => {
      const field = s.frame.forces.filter(p => p.side === enemy && p.kind !== 'base' && p.troops > 0)
      return { all: total(field), distant: total(field.filter(p => distance(p, s.force) > 6)) }
    })
    const maxCover = Math.max(...local.map(l => total(l.opponents)))
    const minGroup = Math.min(...approach.map(s => s.force.troops))
    // Defenders destroyed before first sight/contact still belong to the causal
    // story. Match an exact hit to the prior target position and the later route.
    const preparationStart = Math.max(start.frame.seconds - 15, frames[0].seconds)
    const routeImpacts = events.filter(e => e.type === 'artillery-impact' && e.side === side && e.targetKind === 'troops' && e.targetId && (e.amount ?? 0) > 0
      && e.seconds >= preparationStart && e.seconds <= finish.frame.seconds).flatMap(event => {
      const before = frameBefore(event.seconds) ?? frames.find(f => f.seconds === event.seconds)
      const defender = before?.forces.find(p => p.side === enemy && family(p.id) === family(event.targetId))
      if (!before || !defender || event.seconds - before.seconds > 2) return []
      const pass = approach.find(s => s.frame.seconds >= event.seconds && Math.max(Math.abs(s.force.x - defender.x), Math.abs(s.force.y - defender.y)) <= 1.05)
      if (!pass || advance(defender, finish.force, side) < 1) return []
      const after = frames.find(f => f.seconds >= event.seconds)
      const removed = !!after && after.seconds - event.seconds <= 2 && !after.forces.some(p => p.side === enemy && family(p.id) === family(event.targetId) && p.troops > 0)
        && (event.amount ?? 0) >= defender.troops - 1
      return [{ event, defender, pass, removed }]
    })
    const preparationDamage = routeImpacts.reduce((n, p) => n + (p.event.amount ?? 0), 0)
    const createdOpening = routeImpacts.some(p => p.removed)
    const impactEvidence = routeImpacts.length ? addEvidence({ id: `${prefix}-preparation`, kind: 'artillery-impact', scope: 'local', seconds: routeImpacts[0].event.seconds, endSeconds: routeImpacts.at(-1)!.event.seconds,
      entityIds: unique(routeImpacts.map(p => family(p.defender.id))), eventIds: routeImpacts.map(p => p.event.id), description: `До прохода группы артиллерия нанесла ${Math.round(preparationDamage)} подтверждённых потерь защитникам на её последующем маршруте.${createdOpening ? ' Зафиксировано полное уничтожение защитника ещё до сближения группы.' : ''} Остальные потери поля сюда не отнесены.` }) : undefined
    const uncovered = !createdOpening && forward >= 3 && (wentRear || crossed) && maxCover < minGroup * .5
      && away.every(a => a.all >= 8 && a.distant >= a.all * .65)
    if (forward >= 3) {
      hypotheses.push({ ...baseHypothesis, id: `${prefix}-corridor`, mechanism: 'uncovered-approach', status: uncovered ? 'supported' : createdOpening || maxCover >= minGroup && !broken ? 'contradicted' : 'insufficient',
        claim: `Продвижению ${who} помогло неприкрытое направление при удалённых основных силах противника.`,
        reason: uncovered ? `Группа из ${Math.round(start.force.troops)} бойцов продвинулась с ${gridReference(place(start.force))} на ${gridReference(place(finish.force))}. На всём наблюдаемом подходе прикрытие рядом с группой не превышало ${Math.round(maxCover)} бойцов; не менее ${Math.floor(Math.min(...away.map(a => a.distant / a.all)) * 100)}% полевых сил противостоящей стороны находилось дальше шести клеток. Преимущество возникло в выборе направления и расположении сил.`
          : createdOpening ? 'Проход не был изначально пустым: точные попадания уничтожили защитника перед подходом группы. Объяснение только выбором свободного направления пропускает создание прохода огнём.'
            : maxCover >= minGroup ? 'Рядом с маршрутом имелась сопоставимая численность противника; считать подход неприкрытым нельзя.' : 'Не подтверждено устойчивого отсутствия прикрытия при удалении основных сил.',
        counterEvidenceIds: createdOpening && impactEvidence ? [impactEvidence] : maxCover >= minGroup ? [localId] : [] })
      if (uncovered && !mechanism) mechanism = 'uncovered-approach'
    }
    // Source-resolved impacts are the only admissible link between artillery
    // damage and these defenders. A shot or a global casualty spike is not one.
    if ((encounter || routeImpacts.length) && forward >= 3) {
      const material = preparationDamage >= Math.max(5, (opposition + preparationDamage) * .2)
      const supported = material && (crossed || createdOpening) && !gaps.some(g => g.start < finish.frame.seconds && g.end > preparationStart)
      hypotheses.push({ ...baseHypothesis, id: `${prefix}-preparation-hypothesis`, mechanism: 'artillery-preparation', status: supported ? 'supported' : 'insufficient',
        measurements: { ...baseHypothesis.measurements, artilleryLosses: Math.round(preparationDamage) },
        claim: `Предварительный артиллерийский огонь ослабил защитников перед продвижением ${who}.`,
        reason: supported ? `Перед проходом группы защитникам её маршрута нанесено ${Math.round(preparationDamage)} потерь артиллерией.${createdOpening ? ' Защитник был полностью уничтожен до подхода группы; огонь создал проход.' : ` При сближении рядом оставалось ${Math.round(opposition)} бойцов.`} Затем группа прошла за этот рубеж. Это подтверждает вклад огневой подготовки, но не её незаменимость.`
          : routeImpacts.length ? 'Есть точные попадания по защитникам, но существенный вклад предварительного огня в последующее продвижение не подтверждён.' : 'Нет точных событий попаданий с идентификаторами этих защитников. Стрельба и общие потери не доказывают огневую подготовку данного участка.',
        evidenceIds: [...evidenceIds, ...(impactEvidence ? [impactEvidence] : [])], missingEvidence: [...missing, ...(!routeImpacts.length ? ['Нет привязанных к защитникам событий артиллерийского урона.'] : [])] })
      if (supported && !mechanism) mechanism = 'artillery-preparation'
    }
    // Bypassing a defended sector is meaningful even when the raiding group is
    // small. It does not require the same ID to survive until the final gun hit.
    const enemyField = start.frame.forces.filter(p => p.side === enemy && p.kind !== 'base' && p.troops > 0)
    const bypassed = enemyField.filter(p => advance(start.force, p, side) >= 0
      && advance(p, finish.force, side) >= 1.5
      && approach.every(s => Math.abs(s.force.x - p.x) > 1.5))
    const bypassedTroops = total(bypassed), enemyFieldTroops = total(enemyField)
    const separated = approach.every(s => {
      const field = s.frame.forces.filter(p => p.side === enemy && p.kind !== 'base' && p.troops > 0)
      return total(field.filter(p => Math.abs(p.x - s.force.x) > 1.5)) >= total(field) * .5
    })
    const flanked = separated && forward >= 3 && enemyFieldTroops >= 8 && bypassedTroops >= enemyFieldTroops * .5
      && finish.force.troops >= Math.max(3, start.force.troops * .4)
    if (flanked) {
      const flankEvidence = addEvidence({ id: `${prefix}-flank`, kind: 'local-balance', scope: 'local', seconds: start.frame.seconds, endSeconds: finish.frame.seconds,
        entityIds: unique([...ids, ...bypassed.map(p => family(p.id)).filter(Boolean)]), eventIds: [],
        description: `На исходном рубеже ${Math.round(bypassedTroops)} из ${Math.round(enemyFieldTroops)} полевых бойцов противника находились в стороне от маршрута. Группа прошла за их исходный рубеж, сохранив ${Math.round(finish.force.troops)} из ${Math.round(start.force.troops)} бойцов.` })
      hypotheses.push({ ...baseHypothesis, id: `${prefix}-flank-hypothesis`, mechanism: 'flanking-manoeuvre', status: 'supported',
        claim: `${side === record.side ? 'Ваш фланговый манёвр' : 'Фланговый манёвр противника'} перенёс угрозу за основной рубеж обороны.`,
        reason: `В ${stamp(start.frame.seconds)}–${stamp(finish.frame.seconds)} группа из ${Math.round(start.force.troops)} бойцов обошла участок с ${Math.round(bypassedTroops)} бойцами противника и вышла с ${gridReference(place(start.force))} на ${gridReference(place(finish.force))}. Основные силы противостоящей стороны оставались в стороне от её маршрута; за их рубежом сохранилось ${Math.round(finish.force.troops)} бойцов группы.`,
        evidenceIds: [...evidenceIds, flankEvidence] })
      if (!mechanism) mechanism = 'flanking-manoeuvre'
    }
    if (!mechanism) continue
    const selected = hypotheses.find(h => h.episodeId === prefix && h.mechanism === mechanism && h.status === 'supported')!
    episodes.push({ id: prefix, startSeconds: start.frame.seconds, endSeconds: finish.frame.seconds, side, entityIds: ids, cell: place(start.force), mechanism,
      observation: evidence.find(e => e.id === trajectoryId)!.description,
      consequence: selected.reason,
      recommendation: mechanism === 'concentration' ? 'В похожей расстановке сначала создавайте местный перевес, затем сохраняйте продвижение основной группы. Проверяйте сопротивление и доступные подкрепления на новом участке; размер группы сам по себе не гарантирует успех.'
        : mechanism === 'uncovered-approach' ? 'Перед повторением проверяйте расстановку прикрытия и положение основных сил: полезен выбор слабо прикрытого направления, а не неизменные координаты маршрута.'
          : mechanism === 'artillery-preparation' ? 'Согласуйте сближение группы с подтверждёнными попаданиями по защитникам; проверяйте состояние целей после залпа.'
            : mechanism === 'flanking-manoeuvre' ? 'Сохраняйте темп на свободном фланге и проверяйте реакцию противника. Приём работает, пока его основные силы не перекрыли новый подход.'
          : 'Перед следующей попыткой измените условия ввода группы: численность и поддержку относительно сопротивления. Само повторение крупной атаки здесь не обеспечило продвижения.', evidenceIds })
  }

  // Explain leaving contact by its actual observed destination, with a retained
  // force at the source. Never claim that the covering force tied down an enemy
  // unless contact evidence itself exists.
  for (const link of lineages.filter(l => l.kind === 'split' && (l.percentage ?? 100) < 100)) {
    const source = frameBefore(link.seconds)?.forces.find(p => p.side === link.side && family(p.id) === link.sourceId)
    const track = tracks.get(key(link.side, link.targetId))
    if (!source || !track) continue
    const start = track[0], early = track.filter(s => s.frame.seconds <= link.seconds + 12)
    const nearby = start.frame.forces.filter(p => p.side !== link.side && p.troops > 0 && Math.max(Math.abs(p.x - source.x), Math.abs(p.y - source.y)) <= 1.05)
    const retained = start.frame.forces.find(p => p.side === link.side && family(p.id) === link.sourceId && p.troops > 0)
    if (!nearby.length || !retained || early.some((s, i) => i && !continuous(early[i - 1], s))) continue
    const escaped = early.find(s => distance(s.force, source) >= 2 && nearby.every(p => distance(p, s.force) > 2))
    if (!escaped || escaped.force.troops < start.force.troops * .6) continue
    const kind = disengagementDirection(place(source), place(escaped.force), link.side)
    const mechanism: BattleMechanism = kind === 'advance' ? 'advancing-disengagement' : kind === 'retreat' ? 'withdrawal' : 'lateral-disengagement'
    const id = `investigation-${link.id}-disengagement`
    const ev = addEvidence({ id: `${id}-track`, kind: 'trajectory', scope: 'group', seconds: link.seconds, endSeconds: escaped.frame.seconds, entityIds: [link.sourceId, link.targetId], eventIds: link.evidenceEventIds,
      description: `${link.percentage}% (${Math.round(start.force.troops)} бойцов) вышли из ${gridReference(place(source))} к ${gridReference(place(escaped.force))}; в исходной позиции остались ${Math.round(retained.troops)}. Наблюдаемое направление — ${kind === 'advance' ? 'вперёд, к тылу противника' : kind === 'retreat' ? 'к собственному тылу' : 'поперёк фронта'}.` })
    const claim = kind === 'advance' ? 'Основная группа продолжила наступление после выхода из контакта.' : kind === 'retreat' ? 'Выход из контакта сохранил группу при движении к своему тылу.' : 'Группа сменила направление после выхода из контакта.'
    hypotheses.push({ id, mechanism, side: link.side, favorable: kind === 'advance' ? link.side === record.side : null, startSeconds: link.seconds, endSeconds: escaped.frame.seconds, status: 'supported', claim, reason: 'Направление и сохранение движущейся группы подтверждены кадрами и связанным приказом; намерение игрока не выводится из процента перемещения.', evidenceIds: [link.id, ev], counterEvidenceIds: [], missingEvidence: [], episodeId: id, impact: start.force.troops, outcomeLinked: false })
    episodes.push({ id, mechanism, side: link.side, entityIds: [link.sourceId, link.targetId], cell: place(source), startSeconds: link.seconds, endSeconds: escaped.frame.seconds,
      observation: evidence.find(e => e.id === ev)!.description, consequence: claim,
      recommendation: kind === 'advance' ? 'Оценивайте этот приказ как развитие наступления с оставлением части сил: контролируйте положение продолжающей движение группы и оставшегося прикрытия.' : 'Оценивайте сохранённые силы вместе с изменением положения; сам выход из контакта не определяет полезность всего манёвра.', evidenceIds: [link.id, ev] })
  }

  // Formation-level evidence survives merges and old recordings without unit
  // IDs. Compare actual occupied areas; never invent individual trajectories or
  // assign the battle's aggregate casualties to the forces in this corridor.
  const checkpoints = frames.filter((f, i) => !i || Math.floor(f.seconds) > Math.floor(frames[i - 1].seconds))
  const impossibleTransitions = new Map<Side, number[]>()
  for (const side of ['blue', 'red'] as const) impossibleTransitions.set(side, checkpoints.flatMap((frame, i) => {
    if (!i) return []
    const previous = checkpoints[i - 1], elapsed = frame.seconds - previous.seconds
    if (elapsed > 2) return []
    const sources = previous.forces.filter(p => p.side === side && p.troops > 0)
    return frame.forces.some(p => p.side === side && p.kind !== 'base' && p.troops > 0
      && !sources.some(source => distance(source, p) <= CONFIG.troopSpeed * 1.25 * elapsed + .5)) ? [frame.seconds] : []
  }))
  for (const side of ['blue', 'red'] as const) for (const lane of [0, 1, 2]) {
    const enemy: Side = side === 'blue' ? 'red' : 'blue'
    const inLane = (p: ReplayForce) => (p.x < 3 ? 0 : p.x > 6 ? 2 : 1) === lane
    const depth = (p: ReplayForce) => side === 'blue' ? p.y : 19 - p.y
    let candidate: { start: ReplayFrame; finish: ReplayFrame; boundary: number; gathered: number; cover: number; before: number; after: number; mechanism: BattleMechanism; score: number } | undefined
    for (let i = 0; i < checkpoints.length; i++) {
      const start = checkpoints[i]
      for (const boundary of [5, 9, 13]) {
        const gathered = total(start.forces.filter(p => p.side === side && p.kind !== 'base' && inLane(p) && depth(p) > boundary && depth(p) <= boundary + 4))
        const minimum = Math.max(6, Math.min(20, sideStrength(start, side) * .07))
        if (gathered < minimum) continue
        const before = total(start.forces.filter(p => p.side === side && p.kind !== 'base' && inLane(p) && depth(p) <= boundary))
        const cover = total(start.forces.filter(p => p.side === enemy && inLane(p) && depth(p) >= boundary - 3 && depth(p) <= boundary + 4))
        const enemyField = start.forces.filter(p => p.side === enemy && p.kind !== 'base' && p.troops > 0)
        const distant = total(enemyField.filter(p => !inLane(p)))
        const localSuperiority = cover >= 5 && gathered >= cover * 1.3
        const weakFlank = lane !== 1 && cover < gathered * .5 && total(enemyField) >= 8 && distant >= total(enemyField) * .65
        if (!localSuperiority && !weakFlank) continue
        for (let j = i + 1; j < checkpoints.length && checkpoints[j].seconds <= start.seconds + 15; j++) {
          const finish = checkpoints[j]
          if (finish.seconds - start.seconds < 3 || gaps.some(g => g.start < finish.seconds && g.end > start.seconds)
            || impossibleTransitions.get(side)!.some(t => t > start.seconds && t <= finish.seconds)) continue
          const after = total(finish.forces.filter(p => p.side === side && p.kind !== 'base' && inLane(p) && depth(p) <= boundary - 1))
          if (after - before < minimum || after < gathered * .35) continue
          // The new forward presence must survive a second observation. A
          // single arrival/split snapshot is not a captured sector.
          const previous = checkpoints[j - 1]
          if (finish.seconds - previous.seconds > 2 || total(previous.forces.filter(p => p.side === side && p.kind !== 'base' && inLane(p) && depth(p) <= boundary - .5)) < after * .65) continue
          const score = (after - before) * .6 + gathered * .25 + (14 - boundary) * 2
          if (!candidate || score > candidate.score) candidate = { start, finish, boundary, gathered, cover, before, after,
            mechanism: localSuperiority ? 'sector-breakthrough' : 'flanking-manoeuvre', score }
        }
      }
    }
    if (!candidate) continue
    const { start, finish, boundary, gathered, cover, before, after, mechanism, score } = candidate
    const id = `investigation-sector-${side}-${lane}-${start.tick}`, own = side === record.side
    const laneLabel = lane === 0 ? 'левом фланге карты' : lane === 2 ? 'правом фланге карты' : 'центральном направлении'
    const cell = { col: [1, 4, 8][lane], row: side === 'blue' ? boundary : 19 - boundary }
    const claim = mechanism === 'flanking-manoeuvre'
      ? `${own ? 'Ваши силы использовали' : 'Противник использовал'} слабо прикрытый фланг для продвижения в глубину.`
      : `${own ? 'Ваше сосредоточение' : 'Сосредоточение противника'} на одном направлении сопровождалось продвижением за рубеж обороны.`
    const reason = `В ${stamp(start.seconds)} на ${laneLabel} было сосредоточено ${Math.round(gathered)} ${own ? 'ваших' : 'вражеских'} бойцов перед рубежом ${gridReference(cell)}; ближайшее прикрытие противоположной стороны — ${Math.round(cover)}. К ${stamp(finish.seconds)} численность наступающей стороны за рубежом выросла с ${Math.round(before)} до ${Math.round(after)}.${mechanism === 'flanking-manoeuvre' ? ' Основная часть полевых сил обороняющейся стороны находилась на других направлениях.' : ' Местный перевес позволял усилить давление именно на этом участке.'}`
    const proof = addEvidence({ id: `${id}-formation`, kind: 'observation', scope: 'local', seconds: start.seconds, endSeconds: finish.seconds,
      entityIds: unique([...start.forces, ...finish.forces].filter(p => inLane(p)).map(p => family(p.id)).filter(Boolean)), eventIds: [], description: reason })
    hypotheses.push({ id, mechanism, side, favorable: own, startSeconds: start.seconds, endSeconds: finish.seconds, status: 'supported', claim, reason,
      measurements: { committed: Math.round(gathered), defenders: Math.round(cover), forwardBefore: Math.round(before), forwardAfter: Math.round(after) },
      evidenceIds: [proof], counterEvidenceIds: [], missingEvidence: ['Подтверждено изменение расстановки на направлении; вклад каждой группы и её потери при объединениях отдельно не определяются.'],
      episodeId: id, impact: score, outcomeLinked: false })
    episodes.push({ id, mechanism, side, entityIds: [], cell, startSeconds: start.seconds, endSeconds: finish.seconds, observation: claim, consequence: reason,
      recommendation: mechanism === 'flanking-manoeuvre' ? 'Развивайте продвижение, пока противник держит основные силы на других направлениях; следите за переброской его прикрытия.' : 'Перед вводом следующей группы проверяйте соотношение сил именно на выбранном направлении и поддерживайте достигнутый местный перевес.', evidenceIds: [proof] })
  }

  const first = frames[0], last = frames.at(-1)!
  // Source-attributed damage is a causal contribution to attrition. Shot counts
  // and the global exchange alone are not evidence of effective artillery.
  for (const side of ['blue', 'red'] as const) {
    const enemy: Side = side === 'blue' ? 'red' : 'blue'
    const own = last.artilleryMetrics?.[side], opposing = last.artilleryMetrics?.[enemy]
    if (!own?.complete || !opposing?.complete || first.seconds > 1 || recording.recoveredFromSeconds != null) continue
    const damage = own.troopCasualties, against = opposing.troopCasualties
    if (damage < 15 || damage - against < 10 || damage < against * 1.3) continue
    const hits = events.filter(e => e.type === 'artillery-impact' && e.side === side && e.targetKind === 'troops' && (e.amount ?? 0) > 0)
    const id = `investigation-artillery-${side}`
    const gun = first.artillery.find(g => g.side === side)
    const location = hits[0]?.to ?? (gun ? place(gun) : { col: 4, row: side === 'blue' ? 19 : 0 })
    const reason = `Артиллерия ${side === record.side ? 'вашей стороны' : 'противника'} нанесла ${Math.round(damage)} потерь войскам, противоположная — ${Math.round(against)}. Огневой вклад по уничтоженным бойцам оказался выше на ${Math.round(damage - against)}. Это потери, привязанные движком к попаданиям, а не общий размен боя.`
    const proof = addEvidence({ id: `${id}-damage`, kind: 'artillery-impact', scope: 'battle', seconds: first.seconds, endSeconds: last.seconds, entityIds: [], eventIds: hits.map(e => e.id), description: reason })
    hypotheses.push({ id, mechanism: 'artillery-attrition', side, favorable: side === record.side, status: 'supported', claim: 'Эффективное применение артиллерии создало преимущество в нанесении потерь.', reason,
      startSeconds: first.seconds, endSeconds: last.seconds, evidenceIds: [proof], counterEvidenceIds: [], missingEvidence: [], episodeId: id, impact: damage - against, outcomeLinked: false,
      measurements: { artilleryLosses: Math.round(damage), opposingArtilleryLosses: Math.round(against) } })
    episodes.push({ id, mechanism: 'artillery-attrition', side, entityIds: [], cell: location, startSeconds: hits[0]?.seconds ?? first.seconds, endSeconds: last.seconds,
      observation: reason, consequence: 'Подтверждённый урон артиллерии уменьшал силы другой стороны и повышал цену удержания её позиций.',
      recommendation: 'Сохраняйте огневую поддержку наступления: проверяйте результат попаданий и переносите огонь вслед за изменением расположения целей.', evidenceIds: [proof] })
  }
  if (first.casualties && last.casualties) addEvidence({ id: 'investigation-global-losses', kind: 'global-losses', scope: 'battle', seconds: first.seconds, endSeconds: last.seconds, entityIds: [], eventIds: [],
    description: `Общие потери в записанном интервале: ваши ${Math.round(last.casualties[record.side] - first.casualties[record.side])}, противника ${Math.round(last.casualties[record.side === 'blue' ? 'red' : 'blue'] - first.casualties[record.side === 'blue' ? 'red' : 'blue'])}. Не приписываются отдельным группам и не являются доказательством причины успеха.` })
  const winner: Side | undefined = record.outcome === 'victory' ? record.side : record.outcome === 'defeat' ? (record.side === 'blue' ? 'red' : 'blue') : undefined
  const finalObserved = recording.recoveredFromSeconds == null && last.seconds >= record.durationSeconds - 1
  for (const hypothesis of hypotheses) {
    const resultAligned = finalObserved && winner != null && hypothesis.favorable === (record.outcome === 'victory')
    hypothesis.outcomeConfidence = hypothesis.outcomeLinked ? 'direct'
      : hypothesis.status === 'supported' && resultAligned && ['concentration', 'uncovered-approach', 'flanking-manoeuvre', 'sector-breakthrough', 'artillery-preparation', 'artillery-attrition'].includes(hypothesis.mechanism) ? 'likely' : 'episode'
  }
  const explainsResult = (h: BattleHypothesis) => h.outcomeConfidence !== 'episode'
  // A direct terminal link increases confidence, but a tiny final detachment
  // must not automatically outrank the concentration that opened the front.
  const contributionScore = (h: BattleHypothesis) => h.impact + (h.outcomeLinked ? 25 : 0)
  const supported = hypotheses.filter(h => h.status === 'supported').sort((a, b) => Number(explainsResult(b)) - Number(explainsResult(a)) || contributionScore(b) - contributionScore(a))
  const main = supported[0]
  if (main) {
    result.mainHypothesisId = main.id
    result.headline = `${main.outcomeConfidence === 'likely' ? `Вероятный ключевой фактор — ${main.claim[0].toLowerCase()}${main.claim.slice(1)}` : main.claim} ${main.reason}`
    if (main.outcomeConfidence === 'likely') main.missingEvidence.push('Расположение и развитие эпизода подтверждены; его первенство среди причин итогового результата — аналитическая оценка, без симуляции альтернатив.')
  }
  return compactInvestigation(result)
}

/** Reports are uploaded twice (both perspectives), alongside the map and event
 * journal. Keep the strongest investigated cases and their actual references,
 * rather than silently letting a long battle exceed the archive size limit. */
function compactInvestigation(result: BattleInvestigation): BattleInvestigation {
  const originalCounts = { hypotheses: result.hypotheses.length, episodes: result.episodes.length, evidence: result.evidence.length }
  const evidenceById = new Map(result.evidence.map(e => [e.id, e]))
  const ordered = [...result.hypotheses].sort((a, b) => Number(b.id === result.mainHypothesisId) - Number(a.id === result.mainHypothesisId)
    || Number(b.outcomeLinked && b.status === 'supported') - Number(a.outcomeLinked && a.status === 'supported')
    || Number(b.status === 'supported') - Number(a.status === 'supported') || b.impact - a.impact)
  let shortened = false
  function boundedIds(ids: string[], maximum: number): string[] {
    if (ids.length <= maximum) return ids
    shortened = true
    const direct = ids.filter(id => evidenceById.get(id)?.kind !== 'lineage')
    const chain = ids.filter(id => evidenceById.get(id)?.kind === 'lineage')
    return unique([...direct, ...chain.slice(0, 3), ...chain.slice(-3)]).slice(0, maximum)
  }
  let retained = ordered.slice(0, 24).map(h => ({ ...h, evidenceIds: boundedIds(h.evidenceIds, 12), counterEvidenceIds: boundedIds(h.counterEvidenceIds, 6) }))
  function assemble(): BattleInvestigation {
    const episodeIds = new Set(retained.map(h => h.episodeId))
    const selectedEpisodes = [...result.episodes].filter(e => episodeIds.has(e.id)).sort((a, b) =>
      Number(retained.find(h => h.id === result.mainHypothesisId)?.episodeId === b.id) - Number(retained.find(h => h.id === result.mainHypothesisId)?.episodeId === a.id)
      || Math.max(0, ...retained.filter(h => h.episodeId === b.id).map(h => h.impact)) - Math.max(0, ...retained.filter(h => h.episodeId === a.id).map(h => h.impact))).slice(0, 8)
      .map(e => ({ ...e, evidenceIds: boundedIds(e.evidenceIds, 12), entityIds: e.entityIds.slice(0, 48) }))
    const wanted = new Set([...retained.flatMap(h => [...h.evidenceIds, ...h.counterEvidenceIds]), ...selectedEpisodes.flatMap(e => e.evidenceIds), 'investigation-global-losses'])
    const selectedEvidence = result.evidence.filter(e => wanted.has(e.id)).map(e => ({ ...e, entityIds: e.entityIds.slice(0, 48), eventIds: e.eventIds.slice(0, 80) }))
    return { ...result, hypotheses: retained, episodes: selectedEpisodes, evidence: selectedEvidence,
      lineages: result.lineages.filter(l => wanted.has(l.id)), limitations: [...result.limitations] }
  }
  let compact = assemble()
  while (JSON.stringify(compact).length > 65000 && retained.length > 1) { retained = retained.slice(0, -1); compact = assemble(); shortened = true }
  if (shortened || compact.hypotheses.length < originalCounts.hypotheses || compact.episodes.length < originalCounts.episodes || compact.evidence.length < originalCounts.evidence)
    compact.limitations.push(`В отчёте оставлены ${compact.hypotheses.length} из ${originalCounts.hypotheses} проверенных версий и ${compact.episodes.length} из ${originalCounts.episodes} эпизодов. Длинные цепочки событий сокращены для чтения; полная запись боя сохранена в повторе.`)
  return compact
}
