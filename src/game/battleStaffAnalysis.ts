import type { GridCell, Side } from '@core/types'
import { CONFIG } from '@core/mechanics/mechanic1/config'
import { getMapDefinition } from '@core/maps/catalog'
import { getCellBriefing } from '@core/maps/cellBriefing'
import { battleLocation, gridReference } from './battleLocation'
import type { BattleRecord, ReplayForce, ReplayFrame, ReplayRecording } from '../types'
import type { TacticalEpisode } from './tacticalDebrief'
import { investigateBattle, type BattleInvestigation } from './battleInvestigation'

export type StaffCategory = 'objective' | 'maneuver' | 'attrition' | 'position'
export interface StaffFact { category: StaffCategory; cell: GridCell | null; favorable: boolean | null }
export interface StaffAnalysis { headline: string; episodes: TacticalEpisode[]; facts: StaffFact[] }
const stamp = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const cell = (p: { x: number; y: number }): GridCell => ({ col: Math.max(0, Math.min(9, Math.round(p.x))), row: Math.max(0, Math.min(19, Math.round(p.y))) })
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
const adjacent = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= 1.05
const family = (f: ReplayForce) => f.id?.replace(/:outpost$/, '')
const troops = (f: ReplayFrame, side: Side, field = false) => Math.round(f.forces.reduce((n, p) => n + (p.side === side && (!field || p.kind !== 'base') ? Math.max(0, p.troops) : 0), 0))
interface Sample { frame: ReplayFrame; force: ReplayForce }

/** Post-battle observations use both armies. They never claim the player saw a
 * hidden opponent, infer intention, or turn a transfer/merge into casualties. */
export function analyzeBattleStaff(recording: ReplayRecording, record: BattleRecord, investigation?: BattleInvestigation): StaffAnalysis {
  const end = Math.min(record.durationSeconds, recording.durationSeconds, recording.recoveredFromSeconds ?? Infinity)
  const frames = recording.frames.filter(f => f.seconds <= end)
  if (frames.length < 2) return { headline: '', episodes: [], facts: [] }
  const own = record.side, enemy: Side = own === 'blue' ? 'red' : 'blue'
  const events = (recording.events ?? []).filter(e => e.seconds <= end)
  const tracks = new Map<string, Sample[]>()
  const gaps = [0]
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i]
    if (i) gaps[i] = gaps[i - 1] + (frame.seconds - frames[i - 1].seconds > 2 ? 1 : 0)
    for (const force of frame.forces) {
      const id = family(force)
      if (!id || force.troops <= 0 || force.kind === 'base') continue
      const key = `${force.side}:${id}`
      const samples = tracks.get(key) ?? []
      samples.push({ frame, force }); tracks.set(key, samples)
    }
  }
  const place = (c: GridCell) => `${gridReference(c)} (${battleLocation(c, own)})`
  const terrain = (c: GridCell) => {
    // Old recordings must not inherit newly audited terrain coefficients.
    if (recording.mapRevision !== getMapDefinition(recording.mapId).revision) return ''
    const info = getCellBriefing(recording.mapId, c.col, c.row)
    return ` ${info.reference}: ${info.title}; защита от прямого огня ${info.directProtection}%, скорость ${info.movementPercent}%.`
  }
  const candidates: Array<{ episode: TacticalEpisode; fact: StaffFact }> = []
  function add(category: StaffCategory, favorable: boolean | null, episode: Omit<TacticalEpisode, 'kind'>) {
    candidates.push({ episode: { ...episode, kind: favorable === null ? 'observation' : favorable ? 'success' : 'improvement' }, fact: { category, cell: category === 'attrition' ? null : episode.cell, favorable } })
  }
  function continuous(a: Sample, b: Sample): boolean {
    const dt = b.frame.seconds - a.frame.seconds
    return dt > 0 && dt <= 2 && distance(a.force, b.force) <= CONFIG.troopSpeed * 1.25 * dt + .25
  }

  // Artillery contact and the actually observed approach, including fast raids.
  // The neutralisation alone is not described as the maneuver that caused it.
  for (const defender of [own, enemy]) {
    const attacker: Side = defender === own ? enemy : own
    const destroyedIndex = frames.findIndex((f, i) => i > 0 && f.artillery.some(a => a.side === defender && a.hp <= 0)
      && frames[i - 1].artillery.some(a => a.side === defender && a.hp > 0))
    if (destroyedIndex < 0) continue
    const finished = frames[destroyedIndex], gun = finished.artillery.find(a => a.side === defender)!
    if (finished.seconds - frames[destroyedIndex - 1].seconds > 2) continue
    const raiders = finished.forces.filter(p => p.side === attacker && p.troops > 0 && p.kind === 'outpost' && p.ready !== false && adjacent(p, gun))
      .sort((a, b) => b.troops - a.troops)
    const raider = raiders.find(p => family(p) && (tracks.get(`${attacker}:${family(p)}`) ?? []).some(s => {
      const liveGun = s.frame.artillery.find(a => a.side === defender && a.hp > 0)
      return s.frame.seconds < finished.seconds && s.frame.seconds >= finished.seconds - 2
        && liveGun && s.force.kind === 'outpost' && s.force.ready !== false && adjacent(s.force, liveGun)
    }))
    if (!raider) continue
    const samples = tracks.get(`${attacker}:${family(raider)}`)!.filter(s => s.frame.seconds <= finished.seconds)
    let touch = samples.length - 1
    while (touch > 0) {
      const prev = samples[touch - 1], current = samples[touch]
      const priorGun = prev.frame.artillery.find(a => a.side === defender)
      if (!continuous(prev, current) || !priorGun || priorGun.hp <= 0 || !adjacent(prev.force, priorGun)
        || prev.force.kind !== 'outpost' || prev.force.ready === false) break
      touch--
    }
    const contact = samples[touch]
    if (!contact || !contact.frame.artillery.some(a => a.side === defender && a.hp > 0)) continue
    let start = touch
    while (start > 0 && contact.frame.seconds - samples[start - 1].frame.seconds <= 15 && continuous(samples[start - 1], samples[start])) start--
    const approach = samples[start]
    const moved = start < touch && distance(approach.force, contact.force) >= 1.5
    const atContactGun = contact.frame.artillery.find(a => a.side === defender) ?? gun
    const cover = contact.frame.forces.filter(p => p.side === defender && p.troops > 0 && distance(p, atContactGun) <= 3)
      .reduce((n, p) => n + p.troops, 0)
    const favorable = attacker === own
    const terminal = record.reason === 'captured' && finished.seconds >= record.durationSeconds - 1
      && ((record.outcome === 'victory' && favorable) || (record.outcome === 'defeat' && !favorable))
    const source = place(cell(approach.force)), destination = place(cell(contact.force))
    add('objective', favorable, {
      id: `staff-objective-${defender}-${finished.tick}`, title: moved ? 'Подход к артиллерии' : 'Наземный контакт у артиллерии',
      seconds: moved ? approach.frame.seconds : contact.frame.seconds, cell: cell(contact.force), weight: terminal ? 250 : 110,
      decision: moved
        ? `${stamp(approach.frame.seconds)}–${stamp(contact.frame.seconds)}: группа ${favorable ? 'вашей стороны' : 'противника'} прошла из ${source} в ${destination}. На подходе — ${Math.round(approach.force.troops)} бойцов, при выходе к орудию — ${Math.round(contact.force.troops)}. В радиусе трёх клеток от орудия находилось ${Math.round(cover)} бойцов прикрытия.`
        : `С ${stamp(contact.frame.seconds)} у ${destination} наблюдается наземный контакт ${favorable ? 'вашей группы' : 'группы противника'} с артиллерией. При начале этого отрезка рядом находилось ${Math.round(cover)} бойцов обороняющейся стороны.`,
      // The terminal gun loss is the end condition itself; explain the local
      // balance at the gun instead of restating that the battle ended.
      consequence: terminal
        ? `${Math.round(contact.force.troops) > Math.round(cover) ? `У орудия группа имела местный перевес: ${Math.round(contact.force.troops)} против ${Math.round(cover)} бойцов прикрытия.` : `Группа вышла к орудию без численного перевеса над прикрытием: ${Math.round(contact.force.troops)} против ${Math.round(cover)}.`}${record.ownLosses > record.enemyLosses && favorable ? ' Суммарные потери вашей стороны были выше; исход решило положение у орудия, а не общий размен.' : ''} ${moved ? 'Запись показывает направление подхода и последовавший контакт.' : ''}`.trim()
        : `К ${stamp(finished.seconds)} артиллерия ${favorable ? 'противника' : 'вашей стороны'} была нейтрализована. У этой стороны прекратилась огневая поддержка. ${moved ? 'Запись показывает направление подхода и последовавший контакт, а не только финальный результат.' : ''}`,
      alternative: favorable
        ? `В похожей расстановке проверяйте направление ${gridReference(cell(approach.force))} → ${gridReference(cell(contact.force))}: в этом бою оно позволило выйти к орудию. Перед повторением манёвра разведайте прикрытие — его численность и положение могут измениться.`
        : `При распределении сил оставляйте прикрытие подхода ${gridReference(cell(contact.force))} к орудию. Проверьте в повторе промежуток ${stamp(approach.frame.seconds)}–${stamp(contact.frame.seconds)}: здесь группа вошла в наземный контакт с артиллерией.`,
      evidenceEventIds: events.filter(e => e.type === 'artillery-hit' && e.side === defender && e.seconds >= contact.frame.seconds && e.seconds <= finished.seconds).map(e => e.id),
    })
  }

  // Measured loss windows: cumulative casualty counters survive splitting,
  // reinforcements and merges. Never substitute changes in group size for them.
  let left = 0
  let best: { a: ReplayFrame; b: ReplayFrame; ownLoss: number; enemyLoss: number; score: number } | undefined
  for (let right = 1; right < frames.length; right++) {
    while (left + 1 < right && frames[right].seconds - frames[left + 1].seconds >= 15) left++
    const a = frames[left], b = frames[right]
    if (!a.casualties || !b.casualties || b.seconds - a.seconds < 3 || b.seconds - a.seconds > 17 || gaps[left] !== gaps[right]) continue
    const ownLoss = b.casualties[own] - a.casualties[own], enemyLoss = b.casualties[enemy] - a.casualties[enemy]
    if (ownLoss < 0 || enemyLoss < 0 || ownLoss + enemyLoss < 5) continue
    const score = Math.abs(ownLoss - enemyLoss) + (ownLoss + enemyLoss) * .2
    if (!best || score > best.score) best = { a, b, ownLoss, enemyLoss, score }
  }
  if (best) {
    const { a, b, ownLoss, enemyLoss } = best
    // Locate a real concentration, never average two distant fronts into an
    // imaginary central contact. Loss counts below remain explicitly global.
    const field = a.forces.filter(p => p.kind !== 'base' && p.troops > 0)
    const focus = [...field].sort((p, q) => {
      const pressure = (f: ReplayForce) => field.some(other => other.side !== f.side && distance(other, f) <= 4) ? f.troops + 1000 : f.troops
      return pressure(q) - pressure(p)
    })[0]
    if (focus) {
      const c = cell(focus), favorable = Math.abs(enemyLoss - ownLoss) < 1 ? null : enemyLoss > ownLoss
      const ownBefore = troops(a, own, true), enemyBefore = troops(a, enemy, true)
      const ownAfter = troops(b, own, true), enemyAfter = troops(b, enemy, true)
      add('attrition', favorable, {
        id: `staff-attrition-${a.tick}`, title: favorable === null ? 'Основной размен потерь' : favorable ? 'Наиболее выгодный размен' : 'Самый затратный отрезок', seconds: a.seconds, cell: c, weight: 40 + best.score,
        decision: `${stamp(a.seconds)}–${stamp(b.seconds)}: по всему полю ваша сторона потеряла ${Math.round(ownLoss)}, противник — ${Math.round(enemyLoss)} бойцов. В начале отрезка в поле было ${ownBefore} ваших против ${enemyBefore}; одна из главных групп стояла на ${place(c)}.`,
        consequence: `К концу отрезка в поле осталось ${ownAfter} ваших против ${enemyAfter}. ${Math.abs(enemyLoss - ownLoss) < 1 ? 'Потери были равными.' : `Разница потерь на этом отрезке — ${Math.round(Math.abs(enemyLoss - ownLoss))} ${favorable ? 'в вашу пользу' : 'в пользу противника'}.`} Это оценка размена по всему полю; она не приписывает все потери одной клетке.${terrain(c)}`,
        alternative: `Контекст эпизода: ${Math.round(ownLoss)} ваших потерь против ${Math.round(enemyLoss)} вражеских по всему полю. Причины и вклад групп оцениваются отдельно по траекториям, приказам и локальной расстановке; этот показатель сам по себе не является тактическим выводом.`,
        evidenceEventIds: events.filter(e => e.type === 'casualties' && e.seconds >= a.seconds && e.seconds <= b.seconds).map(e => e.id),
      })
    }
  }

  // A lost position followed by observed enemy occupation is a concrete change
  // of control. A disappearing ID alone is not proof of casualties or a capture.
  for (const event of events.filter(e => e.type === 'position-lost' && e.from && e.side)) {
    const c = event.from!, owner = event.side!, successor: Side = owner === own ? enemy : own
    let low = 0, high = frames.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (frames[middle].seconds < event.seconds) low = middle + 1
      else high = middle
    }
    const beforeIndex = low - 1
    if (beforeIndex < 0) continue
    const before = frames[beforeIndex]
    const departed = before.forces.find(p => p.id === event.entityId && p.side === owner)
    if (!departed || event.seconds - before.seconds > 2) continue
    let occupied: Sample | undefined
    for (let i = beforeIndex + 1; i < frames.length && frames[i].seconds <= event.seconds + 8; i++) {
      if (gaps[i] !== gaps[beforeIndex]) break
      const force = frames[i].forces.find(p => p.side === successor && p.kind === 'outpost' && p.ready !== false
        && p.troops >= 5 && Math.round(p.x) === c.col && Math.round(p.y) === c.row)
      const contested = frames[i].forces.some(p => p.side === owner && p.troops > 0
        && Math.round(p.x) === c.col && Math.round(p.y) === c.row)
      if (force && !contested) { occupied = { frame: frames[i], force }; break }
    }
    if (!occupied) continue
    add('position', successor === own, {
      id: `staff-position-${event.id}`, title: 'Смена контроля над позицией', seconds: event.seconds, cell: c,
      weight: 55 + Math.min(35, departed.troops),
      decision: `В ${stamp(event.seconds)} позиция ${owner === own ? 'вашей стороны' : 'противника'} на ${place(c)} исчезла. К ${stamp(occupied.frame.seconds)} здесь развернулась группа ${successor === own ? 'вашей стороны' : 'противника'} численностью ${Math.round(occupied.force.troops)}.`,
      consequence: `Квадрат перешёл под контроль другой стороны и перестал быть её противостоящей опорной позицией.${terrain(c)}`,
      alternative: successor === own
        ? `После занятия ${gridReference(c)} проверяйте соседние подходы и возможность усиления новой позиции: в этой записи она сменила владельца в ${stamp(occupied.frame.seconds)}.`
        : `При потере ${gridReference(c)} перестраивайте прикрытие соседних клеток: в этом бою к ${stamp(occupied.frame.seconds)} противник уже развернулся на бывшей позиции.`,
      evidenceEventIds: [event.id],
    })
  }

  // Significant recorded movement is useful even when order matching fails.
  // Keep a sliding 10-second contiguous track and choose its strongest change.
  let maneuver: { a: Sample; b: Sample; score: number; lateral: boolean } | undefined
  for (const samples of tracks.values()) {
    let start = 0
    for (let i = 1; i < samples.length; i++) {
      if (!continuous(samples[i - 1], samples[i])) start = i
      while (start < i && samples[i].frame.seconds - samples[start].frame.seconds > 10) start++
      const a = samples[start], b = samples[i]
      if (a.force.side !== own || Math.min(a.force.troops, b.force.troops) < 8) continue
      const forward = (a.force.y - b.force.y) * (own === 'blue' ? 1 : -1)
      const lateral = Math.abs(a.force.x - b.force.x)
      if (forward < 3 && lateral < 3) continue
      const score = Math.max(forward, lateral) * Math.min(a.force.troops, b.force.troops)
      if (!maneuver || score > maneuver.score) maneuver = { a, b, score, lateral: lateral > forward }
    }
  }
  if (maneuver) {
    const { a, b, lateral } = maneuver, c = cell(b.force)
    const objective = candidates.find(p => p.fact.category === 'objective' && p.fact.favorable)
    if (!objective || Math.abs(objective.episode.seconds - a.frame.seconds) > 15) add('maneuver', null, {
      id: `staff-maneuver-${a.frame.tick}-${family(a.force)}`, title: lateral ? 'Перенос группы между направлениями' : 'Продвижение ударной группы',
      seconds: a.frame.seconds, cell: c, weight: 25 + Math.min(55, maneuver.score / 5),
      decision: `${stamp(a.frame.seconds)}–${stamp(b.frame.seconds)}: ваша группа переместилась из ${place(cell(a.force))} в ${place(c)}. В начале движения — ${Math.round(a.force.troops)} бойцов, в конце — ${Math.round(b.force.troops)}.`,
      consequence: `${lateral ? 'Сосредоточение этой группы сместилось на другое направление.' : 'Группа сократила расстояние до тыла противника.'} Изменение её численности не считается потерями: во время движения возможны разделение и пополнение.${terrain(c)}`,
      alternative: `Оцените прикрытие и возможность усиления ${gridReference(c)} после ${stamp(b.frame.seconds)}. При повторении этого перемещения согласуйте прибытие поддержки с развёртыванием группы, а не только с началом её движения.`, evidenceEventIds: [],
    })
  }

  const chosen = candidates.sort((a, b) => Number(a.fact.category === 'attrition') - Number(b.fact.category === 'attrition') || b.episode.weight - a.episode.weight).slice(0, 3)
  // Completion and aggregate casualties remain observable context. Neither is
  // promoted to an explanation of victory merely because its weight is large.
  const inquiry = investigation ?? investigateBattle(recording, record)
  const headline = inquiry.headline || ''
  return { headline, episodes: chosen.map(p => p.episode).sort((a, b) => a.seconds - b.seconds), facts: chosen.map(p => p.fact) }
}
