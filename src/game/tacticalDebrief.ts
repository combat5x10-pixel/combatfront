import { getDirectDamageTakenMultiplier, hasLineOfSight } from '@core/maps/terrain'
import { findPath } from '@core/maps/pathfinding'
import { battleOverview, type BattleOverview } from './battleOverview'
import { battleLessons } from './battleLessons'
import { analyzeBattleStaff, type StaffFact } from './battleStaffAnalysis'
import { investigateBattle, disengagementDirection, type BattleInvestigation } from './battleInvestigation'
import { buildBattleVerdict, explainBattleFactor, type BattleVerdict } from './battleVerdict'
import { battleLocation, gridReference } from './battleLocation'
import { troopsToTier } from '@core/mechanics/mechanic1/unit-tier'
import type { GridCell, Side } from '@core/types'
import type { BattleRecord, ReplayForce, ReplayFrame, ReplayRecording } from '../types'
import type { ServiceReviewSubject } from '../../shared/service-investigations.mjs'
import { detectServiceReviewSubjects } from './serviceReviewSubjects'
import { analyzeBattalionOperations, type OperationAnalysis } from './operationAnalysis'
import { terrainFacts, type TerrainFact } from './terrainEvidence'
import { analyzeBattlePhases, type BattlePhases } from './battlePhases'
import { reviewDoctrine, type DoctrineReview } from './doctrine/detectors'

export interface TacticalEpisode {
  id: string
  kind: 'success' | 'improvement' | 'observation'
  title: string
  seconds: number
  cell: GridCell
  decision: string
  consequence: string
  alternative: string
  evidenceEventIds: string[]
  weight: number
  assessment?: string
  supportsVerdict?: boolean
  attack?: { unitId: string; sent: number; losses: number; defenders: number; support: number; endSeconds: number }
}
export interface TacticalDebrief {
  terrainEvidence?: TerrainFact[]
  /** Four-phase review (start, opening, turning points, finale). Absent on reports saved before 14 December 2026. */
  phases?: BattlePhases
  /** Doctrinal review against the doctrine library (revision 1). Absent on reports saved before it existed; never added to saved reports. */
  doctrine?: DoctrineReview
  operationAnalysis?: OperationAnalysis
  summary: string
  conclusion: string
  episodes: TacticalEpisode[]
  recommendations: string[]
  overview: BattleOverview
  staffFacts: StaffFact[]
  investigation: BattleInvestigation
  verdict?: BattleVerdict
  reviewSubjectsRevision?: 1 | 2
  reviewSubjects?: ServiceReviewSubject[]
}
const cell = (p: { x: number; y: number }): GridCell => ({ col: Math.round(p.x), row: Math.round(p.y) })
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
const at = (p: { x: number; y: number }, c: GridCell) => Math.round(p.x) === c.col && Math.round(p.y) === c.row
const stamp = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const count = (forces: ReplayForce[]) => Math.round(forces.reduce((sum, p) => sum + p.troops, 0))

/** Decisions are judged against information visible when they were issued.
 * Alternatives are reachable grid positions, not invented counterfactual wins. */
export function summarizeTacticalReplay(recording: ReplayRecording, record: BattleRecord): TacticalDebrief {
  const frames = recording.frames.filter(f => f.seconds <= Math.min(recording.durationSeconds, recording.recoveredFromSeconds ?? Infinity))
  const side = record.side, enemy: Side = side === 'blue' ? 'red' : 'blue'
  const label = (p: GridCell) => `${gridReference(p)} (${battleLocation(p, side)})`
  const overview = battleOverview(recording, record)
  const gaps = frames.flatMap((f, i) => i > 0 && f.seconds - frames[i - 1].seconds > 2
    ? [{ start: frames[i - 1].seconds, end: f.seconds }] : [])
  const continuous = (start: number, end: number) => !gaps.some(g => g.start < end && g.end > start)
  const events = (recording.events ?? []).filter(e => e.seconds <= recording.durationSeconds)
  const orders = events.filter(e => e.type === 'command' && e.side === side && e.accepted !== false)
  const movements = events.filter(e => e.type === 'movement-start' && e.side === side)
  const episodes: TacticalEpisode[] = []
  const tracks = new Map<string, { frame: ReplayFrame; force: ReplayForce }[]>()
  for (const frame of frames) for (const force of frame.forces) {
    if (!force.id) continue
    const track = tracks.get(force.id) ?? []
    track.push({ frame, force }); tracks.set(force.id, track)
  }
  function before(seconds: number): ReplayFrame | undefined {
    let lo = 0, hi = frames.length - 1, chosen = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (frames[mid].seconds < seconds - 1e-6) { chosen = mid; lo = mid + 1 } else hi = mid - 1
    }
    return frames[chosen]
  }
  function after(seconds: number): ReplayFrame | undefined {
    let lo = 0, hi = frames.length - 1
    while (lo < hi) { const mid = (lo + hi) >> 1; if (frames[mid].seconds < seconds) lo = mid + 1; else hi = mid }
    return frames[lo]
  }
  const knownCache = new WeakMap<ReplayFrame, ReplayForce[]>()
  function known(frame: ReplayFrame): ReplayForce[] {
    const cached = knownCache.get(frame)
    if (cached) return cached
    const visible = new Set(frame.visibleCells?.[side] ?? [])
    const result = frame.forces.filter(p => p.side === enemy && p.troops > 0 && visible.has(`${Math.round(p.x)},${Math.round(p.y)}`))
    knownCache.set(frame, result)
    return result
  }
  function firesAt(shooter: ReplayForce, target: { x: number; y: number }): boolean {
    if (shooter.kind === 'column' || shooter.ready === false) return false
    const range = shooter.kind === 'base' ? 3 : troopsToTier(shooter.troops)
    return (distance(shooter, target) <= range || Math.max(Math.abs(shooter.x - target.x), Math.abs(shooter.y - target.y)) <= 1)
      && hasLineOfSight(recording.mapId, cell(shooter), cell(target), recording.terrainRules)
  }
  function alternative(frame: ReplayFrame, source: ReplayForce, target: GridCell, retreat = false): GridCell | null {
    const enemies = known(frame)
    const bases = frame.forces.filter(p => p.kind === 'base')
    const blocked = new Set(enemies.map(p => `${Math.round(p.x)},${Math.round(p.y)}`))
    const choices: { cell: GridCell; score: number }[] = []
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const candidate = { col: target.col + dx, row: target.row + dy }
      if (!dx && !dy || candidate.col < 0 || candidate.col >= 10 || candidate.row < 0 || candidate.row >= 20) continue
      if (bases.some(p => at(p, candidate)) || enemies.some(p => at(p, candidate))) continue
      const point = { x: candidate.col, y: candidate.row }
      const pressure = enemies.filter(p => firesAt(p, point)).length
      const currentPressure = enemies.filter(p => firesAt(p, source)).length
      if (retreat && pressure >= currentPressure) continue
      const cover = getDirectDamageTakenMultiplier(recording.mapId, candidate.col, candidate.row)
      choices.push({ cell: candidate, score: pressure * 8 + cover * 5 + distance(source, point) * .15 })
    }
    choices.sort((a, b) => a.score - b.score)
    return choices.slice(0, 5).find(choice => findPath(recording.mapId, cell(source), choice.cell, blocked))?.cell ?? null
  }
  function add(episode: TacticalEpisode) {
    const duplicate = episodes.find(p => !episode.attack && p.title === episode.title && Math.abs(p.seconds - episode.seconds) < 25)
    if (duplicate) { if (duplicate.weight < episode.weight) Object.assign(duplicate, episode); return }
    episodes.push(episode)
  }
  function measuredLoss(id: string, start: number, end: number): number {
    const entries = [...(tracks.get(id) ?? []), ...(tracks.get(`${id}:outpost`) ?? [])]
      .filter(p => p.frame.seconds >= start && p.frame.seconds <= end).sort((a, b) => a.frame.seconds - b.frame.seconds)
    let loss = 0
    for (let i = 1; i < entries.length; i++) {
      const a = entries[i - 1], b = entries[i]
      // Splitting a group is a movement order, not a casualty.
      if (orders.some(e => e.action === 'deploy' && e.from && at(a.force, e.from)
        && e.seconds >= a.frame.seconds && e.seconds <= b.frame.seconds)) continue
      if (a.force.id === b.force.id) loss += Math.max(0, a.force.troops - b.force.troops)
    }
    const last = entries.at(-1)
    if (last && events.some(e => e.type === 'position-lost' && e.entityId === last.force.id
      && e.seconds >= last.frame.seconds && e.seconds <= end)) loss += last.force.troops
    return Math.round(loss)
  }

  for (const order of orders) {
    if (order.action !== 'deploy' || !order.from || !order.to) continue
    const frame = before(order.seconds)
    if (!frame || order.seconds - frame.seconds > 1.1) continue
    const source = frame.forces.find(p => p.side === side && at(p, order.from!) && p.kind !== 'column')
    if (!source) continue
    const move = movements.find(e => e.entityId && e.from && e.to && at(source, e.from)
      && e.to.col === order.to!.col && e.to.row === order.to!.row && e.seconds >= order.seconds - .05 && e.seconds <= order.seconds + .15)
    const track = move?.entityId ? tracks.get(move.entityId) : undefined
    const sent = Math.round(track?.[0]?.force.troops ?? source.troops * (order.percentage ?? 100) / 100)
    if (sent < 3) continue
    const materialGroup = sent >= Math.max(8, (record.ownLosses + record.enemyLosses) * .025)
    const threats = known(frame)
    const point = { x: order.to.col, y: order.to.row }
    const defenders = threats.filter(p => firesAt(p, point))
    const friendly = frame.forces.filter(p => p.side === side && p.troops > 0 && p.kind !== 'base' && p.id !== source.id && distance(p, point) <= 2)
    const losses = move?.entityId ? measuredLoss(move.entityId, order.seconds, order.seconds + 20) : 0
    const lossEnd = Math.min(order.seconds + 20, frames.at(-1)?.seconds ?? order.seconds)
    const observedSeconds = Math.max(0, Math.round(lossEnd - order.seconds))
    const evidence = [order.id, ...(move ? [move.id] : [])]
    const arrival = move && events.find(e => (e.type === 'arrival' || e.type === 'merge') && e.entityId === move.entityId)

    if (defenders.length > 0 && count(defenders) > (sent + count(friendly)) * 1.4 && losses >= Math.max(3, sent * .2)) {
      const staging = alternative(frame, source, order.to)
      if (staging) add({ id: `attack-${order.id}`, kind: 'improvement', title: 'Атака без достаточной поддержки', seconds: order.seconds, cell: order.to,
        decision: `Вы отправили ${sent} бойцов из ${label(order.from)} на ${label(order.to)}. Уже были видны ${count(defenders)} бойцов противника на ${defenders.length} огневых позициях; поддержка рядом — ${count(friendly)}.`,
        consequence: `За следующие ${observedSeconds} с у отправленной группы зафиксировано ${losses} потерь. Отправленных сил и поддержки рядом не хватало для численного перевеса над обнаруженными огневыми позициями.`,
        alternative: `Сначала собрать ударную группу на ${label(staging)}, затем атаковать совместно с поддержкой. Эта клетка доступна из ${label(order.from)} и выбрана с учётом обнаруженных огневых позиций и укрытия.`, evidenceEventIds: evidence, weight: losses + 15,
        attack: { unitId: move!.entityId!, sent, losses, defenders: count(defenders), support: count(friendly), endSeconds: lossEnd } })
    }

    const existing = frame.forces.find(p => p.side === side && p.kind === 'outpost' && at(p, order.to!))
    if (materialGroup && existing && defenders.length > 0 && arrival && arrival.seconds - order.seconds <= 12) {
      const arrived = after(arrival.seconds)
      const merged = arrived?.forces.find(p => p.side === side && at(p, order.to!) && p.kind === 'outpost')
      if (merged && merged.troops >= existing.troops + sent * .5) add({ id: `support-${order.id}`, kind: 'success', title: 'Своевременное усиление позиции', seconds: order.seconds, cell: order.to,
        decision: `На ${label(order.to)} находилось ${Math.round(existing.troops)} ваших бойцов против ${count(defenders)} обнаруженных в зоне огня. Вы направили сюда ещё ${sent}.`,
        consequence: `Через ${Math.max(1, Math.round(arrival.seconds - order.seconds))} с подкрепление дошло; в позиции стало ${Math.round(merged.troops)} бойцов. Силы усилили действующую группу, не создавая отдельную уязвимую позицию.`,
        alternative: `Правильно было усиливать именно ${label(order.to)}. Следующее подкрепление стоит направлять туда до нового падения численности, пока маршрут из ${label(order.from)} остаётся открытым.`, evidenceEventIds: [...evidence, arrival.id], weight: sent * .4 + 8 })
    }

    const sourceThreats = threats.filter(p => Math.max(Math.abs(p.x - source.x), Math.abs(p.y - source.y)) <= 1.05)
    if (materialGroup && sourceThreats.length && order.percentage === 75 && track) {
      const escaped = track.find(p => p.frame.seconds > order.seconds && p.frame.seconds <= order.seconds + 12
        && sourceThreats.every(threat => distance(p.force, threat) > 2))
      const direction = disengagementDirection(order.from, order.to, side)
      if (escaped && escaped.force.troops >= sent * .6) add({ id: `withdraw-${order.id}`, kind: direction === 'lateral' ? 'observation' : 'success', title: direction === 'advance' ? 'Выход из контакта продолжил наступление' : direction === 'retreat' ? 'Отход сохранил основную группу' : 'Манёвр с оставлением части сил', seconds: order.seconds, cell: order.from,
        decision: `Из связанной боем позиции ${label(order.from)} вы вывели 75% сил на ${label(order.to)}, оставив четверть для прикрытия.`,
        consequence: `${Math.round(escaped.force.troops)} бойцов вышли из ближнего контакта. ${direction === 'advance' ? 'Группа продолжила движение к тылу противника; механика выхода из контакта здесь использована для развития наступления.' : direction === 'retreat' ? 'Группа переместилась к своему тылу с сохранением основной численности.' : 'Группа сменила направление поперёк фронта.'} Изменение численности — ${Math.max(0, sent - Math.round(escaped.force.troops))}; общий размен поля ей не приписывается.`,
        alternative: direction === 'advance' ? `Контролируйте продвижение основной группы после ${label(order.from)} и положение оставшейся части. Оценивайте продолжение манёвра, а не только сохранённую численность.` : `После выхода к ${label(order.to)} сопоставляйте сохранённую группу с изменением положения и возможностью усиления. Сам процент вывода не определяет цель или полезность манёвра.`, evidenceEventIds: evidence, weight: sent * .5 })
    }

    if (materialGroup && arrival && move && !existing && losses <= sent * .15 && (order.to.col <= 1 || order.to.col >= 8)) {
      const rear = side === 'blue' ? order.to.row < 5 : order.to.row > 14
      const groupAfter = after(arrival.seconds)?.forces.find(p => p.side === side && at(p, order.to!))
      if (rear && groupAfter && defenders.length === 0 && frame.visibleCells?.[side]?.includes(`${order.to.col},${order.to.row}`)) add({
        id: `flank-${order.id}`, kind: 'success', title: 'Использован разведанный свободный фланг', seconds: order.seconds, cell: order.to,
        decision: `Вы направили ${sent} бойцов из ${label(order.from)} на ${label(order.to)}. В разведанной точке назначения не было обнаруженных огневых позиций.`,
        consequence: `Группа дошла в тыл противника; на этом перемещении зафиксировано ${losses} потерь. Вместо лобового размена появился отряд за передним рубежом.`,
        alternative: `Правильным был выбор направления ${label(order.to)}. Развивать этот выход стоит второй группой по тому же проверенному маршруту, пока первая удерживает тыловую позицию.`, evidenceEventIds: [...evidence, arrival.id], weight: sent * .5 + 12 })
    }

    if (losses >= 4 && defenders.length > 0 && getDirectDamageTakenMultiplier(recording.mapId, order.to.col, order.to.row) >= .99) {
      const covered = alternative(frame, source, order.to)
      if (covered && getDirectDamageTakenMultiplier(recording.mapId, covered.col, covered.row) < .9
        && threats.filter(p => firesAt(p, { x: covered.col, y: covered.row })).length <= defenders.length) add({
        id: `terrain-${order.id}`, kind: 'improvement', title: 'Открытая позиция при доступном укрытии', seconds: order.seconds, cell: order.to,
        decision: `Для ${sent} бойцов выбрана открытая клетка ${label(order.to)} в зоне обнаруженного противника.`,
        consequence: `В следующие 20 с группа потеряла ${losses}. Доступная клетка ${label(covered)} даёт ${Math.round((1 - getDirectDamageTakenMultiplier(recording.mapId, covered.col, covered.row)) * 100)}% защиты от прямого огня и не попадает под большее число известных позиций.`,
        alternative: `Перед развёртыванием выбрать ${label(covered)} вместо ${label(order.to)}. Укрытие уменьшает входящий прямой урон; оно не гарантирует победы и не отменяет необходимость поддержки.`, evidenceEventIds: evidence, weight: losses + 4 })
    }
  }

  // Assess idle reserves during an actual, sustained loss of a forward position.
  let lastReserveEpisode = -Infinity
  let nextReserveCheck = 0
  for (const start of frames) {
    if (start.seconds < lastReserveEpisode + 25 || start.seconds < nextReserveCheck) continue
    nextReserveCheck = start.seconds + 2
    const end = after(start.seconds + 10)
    if (!end || end.seconds - start.seconds < 8 || end.seconds - start.seconds > 11 || !continuous(start.seconds, end.seconds)) continue
    const losses = (end.casualties?.[side] ?? 0) - (start.casualties?.[side] ?? 0)
    if (losses < 7) continue
    const threats = known(start)
    const group = start.forces.find(p => p.side === side && p.kind === 'outpost' && p.troops > 0
      && threats.filter(e => firesAt(e, p)).length >= 1
      && !orders.some(e => e.action === 'deploy' && e.from && at(p, e.from) && e.seconds >= start.seconds && e.seconds <= end.seconds)
      && (tracks.get(p.id ?? '') ?? []).some(t => t.frame === end && t.force.troops < p.troops - 5))
    if (!group) continue
    const reserve = start.forces.filter(p => p.side === side && p.kind === 'base' && p.troops >= 20 && distance(p, group) <= 6
      && !threats.some(e => distance(e, p) <= 1.5))
      .sort((a, b) => b.troops - a.troops)[0]
    if (!reserve || orders.some(e => e.from && at(reserve, e.from) && e.seconds >= start.seconds && e.seconds <= end.seconds)) continue
    const route = findPath(recording.mapId, cell(reserve), cell(group), new Set(threats.map(p => `${Math.round(p.x)},${Math.round(p.y)}`)))
    if (!route) continue
    const endGroup = end.forces.find(p => p.id === group.id)!
    add({ id: `reserve-${start.tick}`, kind: 'improvement', title: 'Резерв простаивал во время потерь на фронте', seconds: start.seconds, cell: cell(group),
      decision: `На ${label(cell(group))} группа сократилась с ${Math.round(group.troops)} до ${Math.round(endGroup.troops)} за 10 с. В это время на базе ${label(cell(reserve))} оставалось ${Math.round(reserve.troops)} бойцов, приказов на их выдвижение не было.`,
      consequence: 'Передовая позиция несла потери без усиления, хотя резерв и проходимый маршрут к ней уже были доступны.',
      alternative: `В ${stamp(start.seconds)} направить 50% резерва из ${label(cell(reserve))} на усиление ${label(cell(group))}, оставив половину на базе. Если удержание участка не требовалось, вывести 75% передовой группы вместо продолжения размена.`,
      evidenceEventIds: [], weight: group.troops - endGroup.troops + 10 })
    lastReserveEpisode = start.seconds
  }

  // A silent gun is only criticized when a known stationary target remains in
  // sight, and movement/suppression cannot explain the missed firing window.
  const fires = events.filter(e => e.type === 'artillery-fire' && e.side === side)
  let lastIdle = -Infinity
  let nextIdleCheck = 0
  for (const start of frames) {
    if (start.seconds < lastIdle + 30 || start.seconds < nextIdleCheck) continue
    nextIdleCheck = start.seconds + 5
    const end = after(start.seconds + 20)
    if (!end || end.seconds - start.seconds < 19 || !continuous(start.seconds, end.seconds)) continue
    const span = frames.filter(f => f.seconds >= start.seconds && f.seconds <= end.seconds)
    if (fires.some(e => e.seconds >= start.seconds - 12 && e.seconds <= end.seconds)) continue
    const target = known(start).find(p => p.kind === 'outpost' && p.troops >= 20 && p.ready !== false)
    if (!target || span.some(f => !known(f).some(p => p.id === target.id && at(p, cell(target))))) continue
    if (span.some(f => {
      const gun = f.artillery.find(a => a.side === side)
      return !gun || gun.hp <= 0 || gun.moving || gun.suppressed || f.forces.some(p => p.side === enemy && p.troops > 0 && distance(p, gun) <= 1.5)
    })) continue
    add({ id: `idle-${start.tick}`, kind: 'improvement', title: 'Пропущено окно артиллерийской поддержки', seconds: start.seconds, cell: cell(target),
      decision: `Позиция ${label(cell(target))} с ${Math.round(target.troops)} бойцами оставалась обнаруженной и неподвижной не менее 20 с. Ваша артиллерия не перемещалась, не была подавлена и не стреляла.`,
      consequence: 'Обнаруженная позиция сохранялась весь этот период, огневой поддержки по ней в записи нет.',
      alternative: `Начать огонь по ${label(cell(target))} в ${stamp(start.seconds)} и проверять положение цели перед следующим залпом. Наземную атаку синхронизировать с попаданием, а не отправлять группу под неподавленный огонь.`,
      evidenceEventIds: [], weight: 12 })
    lastIdle = start.seconds
  }

  // Keep a useful range of decisions, not five copies of the same error.
  const selected: TacticalEpisode[] = []
  for (const candidate of episodes.sort((a, b) => b.weight - a.weight)) {
    if (candidate.weight < Math.max(12, (record.ownLosses + record.enemyLosses) * .04)) continue
    if (selected.filter(p => p.title === candidate.title).length >= 2) continue
    if (selected.some(p => Math.abs(p.seconds - candidate.seconds) < 1 && p.cell.col === candidate.cell.col && p.cell.row === candidate.cell.row)) continue
    selected.push(candidate)
    if (selected.length === 3) break
  }
  const analysis = battleLessons(recording, record, episodes)
  const investigation = investigateBattle(recording, record)
  const staff = analyzeBattleStaff(recording, record, investigation)
  const verdict = buildBattleVerdict(investigation, record)
  const causalEpisodes: TacticalEpisode[] = investigation.episodes.map((e): TacticalEpisode => ({
    id: e.id, kind: e.mechanism === 'blocked-concentration' ? (e.side === side ? 'improvement' : 'success') : e.side === side ? 'success' : 'improvement',
    title: ({ concentration: 'Местный перевес ударной группы', 'artillery-preparation': 'Огневая подготовка перед продвижением', 'uncovered-approach': 'Использован разрыв в расположении сил', 'blocked-concentration': 'Сосредоточение не обеспечило продвижения', 'advancing-disengagement': 'Выход из контакта продолжил наступление', withdrawal: 'Отход сохранил группу', 'lateral-disengagement': 'Перенос группы после контакта', 'flanking-manoeuvre': 'Фланговый манёвр перенёс угрозу в глубину', 'sector-breakthrough': 'Местный перевес на направлении продвижения', 'artillery-attrition': 'Преимущество в применении артиллерии' })[e.mechanism],
    seconds: e.startSeconds, cell: e.cell, decision: e.observation, consequence: e.consequence, alternative: e.recommendation,
    evidenceEventIds: [...new Set(investigation.evidence.filter(proof => e.evidenceIds.includes(proof.id)).flatMap(proof => proof.eventIds))],
    weight: investigation.hypotheses.find(h => h.episodeId === e.id && h.status === 'supported')?.impact ?? 0,
  })).sort((a, b) => Number(investigation.hypotheses.find(h => h.id === investigation.mainHypothesisId)?.episodeId === b.id) - Number(investigation.hypotheses.find(h => h.id === investigation.mainHypothesisId)?.episodeId === a.id) || Number(investigation.hypotheses.some(h => h.episodeId === b.id && h.outcomeLinked && h.status === 'supported')) - Number(investigation.hypotheses.some(h => h.episodeId === a.id && h.outcomeLinked && h.status === 'supported')) || b.weight - a.weight)
  for (const episode of causalEpisodes) {
    const factors = investigation.hypotheses.filter(h => h.episodeId === episode.id && verdict.factorIds.includes(h.id))
    const supported = investigation.hypotheses.find(h => h.episodeId === episode.id && h.status === 'supported'
      && h.mechanism === investigation.episodes.find(e => e.id === episode.id)?.mechanism)
    const judged = factors.length ? factors : supported ? [supported] : []
    episode.assessment = judged.map(h => { const text = explainBattleFactor(h, investigation, record); return `${text[0].toUpperCase()}${text.slice(1)}.` }).join(' ')
    episode.supportsVerdict = verdict.episodeIds.includes(episode.id)
    if (factors.length) episode.consequence = factors.map(h => h.reason).join(' ')
    const action = judged[0]
    if (action && action.side !== side) {
      episode.alternative = action.mechanism === 'blocked-concentration'
        ? 'Сохраняйте поддержку участка, на котором удалось остановить вражескую группу; используйте её ослабление, проверив оставшиеся силы противника.'
        : ['artillery-preparation', 'artillery-attrition'].includes(action.mechanism)
          ? 'Сокращайте время нахождения крупных групп под повторными попаданиями: меняйте позиции и поддерживайте их своей артиллерией.'
          : ['flanking-manoeuvre', 'uncovered-approach'].includes(action.mechanism)
            ? 'Усилите прикрытие фланга и держите резерв для перехвата обходящей группы. Переносите силы вслед за изменением угрозы, а не только к основному бою.'
            : 'При сосредоточении противника усиливайте угрожаемый участок до его прорыва. Согласуйте ввод резерва с огневой поддержкой и прикрытием подходов.'
    }
  }
  // The conclusion's evidence comes first. Reserve space for a real mistake in
  // a victory and a useful decision in a defeat; neither is invented for balance.
  const pool = [...causalEpisodes, ...selected, ...staff.episodes.filter(e => !e.id.startsWith('staff-attrition-'))]
  const combined: TacticalEpisode[] = []
  const include = (episode?: TacticalEpisode) => {
    if (!episode || combined.some(e => e.id === episode.id)) return
    combined.push(episode)
  }
  for (const id of verdict.episodeIds) include(causalEpisodes.find(e => e.id === id))
  const ranked = [...causalEpisodes, ...selected].sort((a, b) => b.weight - a.weight)
  include(ranked.find(e => e.kind === 'improvement' && !combined.some(p => p.id === e.id)))
  include(ranked.find(e => e.kind === 'success' && !combined.some(p => p.id === e.id)))
  for (const e of pool.sort((a, b) => b.weight - a.weight)) { if (combined.length >= 6) break; include(e) }
  const conclusion = verdict.text
  const phases = analyzeBattlePhases(recording, record)
  const doctrine = phases ? reviewDoctrine(recording, record, phases) : null
  investigation.headline = conclusion
  investigation.outcomeFactorIds = verdict.factorIds
  if (verdict.factorIds[0]) investigation.mainHypothesisId = verdict.factorIds[0]
  return {
    operationAnalysis: analyzeBattalionOperations(recording, investigation.lineages),
    terrainEvidence: terrainFacts(events),
    ...(phases ? { phases } : {}),
    ...(doctrine ? { doctrine } : {}),
    summary: `${record.outcome === 'victory' ? 'Победа' : record.outcome === 'defeat' ? 'Поражение' : record.outcome === 'draw' ? 'Ничья' : 'Бой прекращён'}. Потери: ваши ${Math.round(record.ownLosses)}, противника ${Math.round(record.enemyLosses)}.`,
    conclusion,
    overview,
    episodes: combined,
    staffFacts: staff.facts,
    investigation,
    verdict,
    reviewSubjectsRevision: 2,
    reviewSubjects: detectServiceReviewSubjects(recording, record, episodes),
    recommendations: [...new Set([...combined.map(e => e.alternative), ...analysis.recommendations])].slice(0, 3),
  }
}
