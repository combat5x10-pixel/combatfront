import { getDirectDamageTakenMultiplier } from '@core/maps/terrain'
import type { Side } from '@core/types'
import type { BattleRecord, ReplayForce, ReplayFrame, ReplayRecording } from '../../types'
import type { BattlePhases, PhaseLane } from '../battlePhases'
import { orderEntriesFromEvents, unpackOrderJournal } from '../orderJournal'
import { DOCTRINE_LIBRARY_REVISION, DOCTRINE_RULES, type DoctrinePhase } from './catalog'

/**
 * Doctrinal battle review (owner spec of 14 December 2026, section 9).
 * Detectors read the recorded frames and engine events used by the phase
 * review and evaluate the library rules for both sides. A decision is judged
 * by what its side could see at the time (`visibleCells` of the frame), not
 * by the outcome; the outcome only decides between «violated and costly» and
 * «violated but no harm» (the 2×2 of TC 25-20 / MCDP 1-3). Rules whose
 * mechanics are absent in the battle's rule mode are skipped. Texts are the
 * Russian source; the report catalog translates them sentence by sentence.
 */
export const DOCTRINE_DETECTORS = {
  revision: 1,
  maxPerPhase: 3,
  maxTotal: 8,
  coverMultiplier: .85,
  coverComply: .5, coverViolate: .25,
  warningComply: 5, warningViolate: 2,
  supportComply: .6, supportViolate: .25,
  fullBase: 40, idleBaseSeconds: 60,
  reserveComply: .15, reserveViolate: .1,
  smallGroup: 10, dripCount: 4, dripWindow: 30,
  feedWindow: 40, feedOrders: 3, counterWindow: 60,
  gunReaction: 12, gunThreatRadius: 4, gunThreatTroops: 5, guardRadius: 2,
  mergeOrders: 4, mergeShare: .4, rejected: 3,
} as const
const D = DOCTRINE_DETECTORS

export type DoctrineMark = 'complies' | 'violated-costly' | 'violated-ok' | 'deviation-worked'
export interface DoctrineFinding {
  rule: string
  principle: string
  phase: DoctrinePhase
  side: 'own' | 'enemy'
  mark: DoctrineMark
  seconds: number
  /** Ranking weight: troops won or lost by the decision, or its order of magnitude. */
  impact: number
  cells?: string[]
  /** Russian evidence with time, cells and numbers. */
  text: string
}
export interface DoctrineReview {
  revision: 1
  library: typeof DOCTRINE_LIBRARY_REVISION
  mechanics: { fortification: boolean; comms: boolean }
  evaluated: string[]
  skipped: string[]
  findings: DoctrineFinding[]
  enemy: { doctrine: 'offensive' | 'deep-defense' | 'active-defense' | 'deceptive' | null; source?: 'plan' | 'record'; text: string; mistakes: string[]; counterRule: string | null }
  lesson: { rule: string; principle: string } | null
  task: { rule: string } | null
}

const stamp = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const round = (n: number) => Math.round(Number.isFinite(n) ? n : 0)
const laneOf = (x: number): PhaseLane => x <= 2 ? 0 : x >= 7 ? 2 : 1
const cheb = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))
const progress = (p: { y: number }, side: Side) => side === 'blue' ? 19 - p.y : p.y
const other = (side: Side): Side => side === 'blue' ? 'red' : 'blue'
const field = (p: ReplayForce) => p.kind !== 'base' && p.troops > 0
const cellName = (x: number, y: number) => `${String.fromCharCode(65 + Math.round(x))}${Math.round(y) + 1}`
const tier = (troops: number) => troops < 20 ? 1 : troops < 50 ? 2 : troops < 75 ? 3 : 4
const CAPTURE = [0, 27, 15, 11, 9]
export const LANE_AT = ['на левом фланге', 'в центре', 'на правом фланге'] as const
const LANE_PAIR: Record<string, string> = { '0,1': 'на левом фланге и в центре', '0,2': 'на левом фланге и на правом фланге', '1,2': 'в центре и на правом фланге' }
const lanes = (list: PhaseLane[]) => list.length === 1 ? LANE_AT[list[0]] : LANE_PAIR[[...list].sort().join(',')] ?? 'ни на одном направлении'
const PHASE_NAME: Record<DoctrinePhase, string> = { start: 'Начало', opening: 'Первое столкновение', turning: 'Переломные моменты', finale: 'Финал' }
/** Rule mode of the battle: `fieldRules` of the recording or the battle record
 * (MatchConfig.fieldRules; absent = «Классика», ТЗ раздел 1). */
export function doctrineMechanics(recording: Pick<ReplayRecording, 'fieldRules'>, record?: Pick<BattleRecord, 'fieldRules'>): DoctrineReview['mechanics'] {
  const mode = recording.fieldRules ?? record?.fieldRules
  return { fortification: mode === 'entrench' || mode === 'entrench-links', comms: mode === 'entrench-links' }
}

/** AI side plan (aiIntent revision 1): doctrine id and phase transitions. Read tolerantly. */
export interface DoctrineAiIntent { revision: 1; doctrine: string; phases?: { t: number; phase: string; focus?: unknown }[] }
const AI_DOCTRINE: Record<string, { id: NonNullable<DoctrineReview['enemy']['doctrine']>; name: string }> = {
  'defense-in-depth': { id: 'deep-defense', name: 'оборона в глубину' },
  'active-defense': { id: 'active-defense', name: 'активная оборона' },
  offensive: { id: 'offensive', name: 'наступление' },
  deceptive: { id: 'deceptive', name: 'обман и отвлечение' },
}
function aiIntentOf(value: unknown, side: Side): DoctrineAiIntent | null {
  const read = (v: unknown): DoctrineAiIntent | null => {
    const x = v as Partial<DoctrineAiIntent> | null | undefined
    return x && typeof x === 'object' && x.revision === 1 && typeof x.doctrine === 'string' && AI_DOCTRINE[x.doctrine] ? x as DoctrineAiIntent : null
  }
  const v = value as Record<string, unknown> | null | undefined
  return read(v?.[side]) ?? (v && (v as { side?: unknown }).side === side ? read(v) : null)
}

/** `all` returns every finding before selection (tests and diagnostics). */
export function reviewDoctrine(recording: ReplayRecording, record: BattleRecord, phases: BattlePhases, options: { all?: boolean; journal?: unknown; aiIntent?: unknown } = {}): DoctrineReview {
  const limit = Math.min(recording.durationSeconds, recording.recoveredFromSeconds ?? Infinity)
  const frames = recording.frames.filter(f => f.seconds <= limit + 1e-6).sort((a, b) => a.seconds - b.seconds)
  const events = (recording.events ?? []).filter(e => e.seconds <= limit + 1e-6)
  const mechanics = doctrineMechanics(recording, record)
  const own = record.side, enemyS = other(own)
  const rel = (s: Side): 'own' | 'enemy' => s === own ? 'own' : 'enemy'
  const say = (s: Side, ownText: string, enemyText: string) => s === own ? ownText : enemyText
  const last = frames.at(-1)!
  const at = (seconds: number): ReplayFrame => {
    let lo = 0, hi = frames.length - 1
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (frames[mid].seconds <= seconds + 1e-6) lo = mid; else hi = mid - 1 }
    return frames[lo]
  }
  const visible = new WeakMap<ReplayFrame, Partial<Record<Side, Set<string>>>>()
  /** null: the recording has no visibility for this side (old recordings). */
  const sees = (f: ReplayFrame, s: Side, x: number, y: number): boolean | null => {
    const cells = f.visibleCells?.[s]
    if (!cells) return null
    let cache = visible.get(f)
    if (!cache) visible.set(f, cache = {})
    const set = cache[s] ??= new Set(cells)
    return set.has(`${Math.round(x)},${Math.round(y)}`)
  }
  const hasVisibility = frames.some(f => f.visibleCells?.blue && f.visibleCells?.red)
  const hasReady = frames.some(f => f.forces.some(p => p.kind === 'outpost' && p.ready !== undefined))
  const losses = (f: ReplayFrame, s: Side) => f.casualties?.[s] ?? 0
  const lossBetween = (s: Side, a: number, b: number) => round(Math.max(0, losses(at(b), s) - losses(at(a), s)))
  const gun = (f: ReplayFrame, s: Side) => f.artillery.find(a => a.side === s)
  const bases = (f: ReplayFrame, s: Side) => f.forces.filter(p => p.side === s && p.kind === 'base')
  const baseProgress = (s: Side) => Math.max(0, ...bases(frames[0], s).map(b => progress(b, s)))
  const troopsOf = (id: string | undefined, t: number) => id ? at(t).forces.find(p => p.id === id)?.troops ?? 0 : 0
  const dispatches = (s: Side, a: number, b: number) => events.filter(e => e.type === 'movement-start' && e.side === s && !e.note && e.seconds >= a && e.seconds <= b && e.to)
  const won = (s: Side) => (record.outcome === 'victory' && s === own) || (record.outcome === 'defeat' && s === enemyS)
  const finale = phases.finale
  const contactT = phases.start.contact ? phases.start.seconds : null
  const openingEnd = phases.opening?.endSeconds ?? contactT ?? last.seconds
  const finaleT = finale?.seconds ?? null
  const phaseOf = (t: number): DoctrinePhase => contactT === null || t <= contactT ? 'start' : t <= openingEnd ? 'opening' : finaleT !== null && t >= finaleT ? 'finale' : 'turning'
  const windows: [DoctrinePhase, number, number][] = [['start', 0, contactT ?? last.seconds], ...(phases.opening ? [['opening', phases.opening.startSeconds, phases.opening.endSeconds] as [DoctrinePhase, number, number]] : []),
    ...(finaleT !== null && finaleT > openingEnd ? [['turning', openingEnd, finaleT] as [DoctrinePhase, number, number]] : []), ...(finaleT !== null ? [['finale', finaleT, last.seconds] as [DoctrinePhase, number, number]] : [])]

  const findings: DoctrineFinding[] = []
  const evaluated = new Set<string>(), skipped = new Set<string>()
  const add = (rule: string, s: Side, mark: DoctrineMark, seconds: number, impact: number, text: string, cells?: string[], phase?: DoctrinePhase) => {
    findings.push({ rule, principle: DOCTRINE_RULES[rule].principle, phase: phase ?? (DOCTRINE_RULES[rule].phase === 'start' && contactT !== null && seconds <= contactT + 3 ? 'start' : phaseOf(seconds)), side: rel(s), mark, seconds: Math.round(seconds * 10) / 10, impact: round(impact), ...(cells?.length ? { cells } : {}), text })
  }
  /** Violation mark: costly by the consequence, otherwise a deviation only when the information at the time justified it. */
  const verdict = (costly: boolean, justified = false): DoctrineMark => costly ? 'violated-costly' : justified ? 'deviation-worked' : 'violated-ok'
  const rule = (id: string, needs: boolean, body: () => void) => {
    const meta = DOCTRINE_RULES[id]
    if (!meta || (meta.mechanics === 'fortification' && !mechanics.fortification) || (meta.mechanics === 'comms' && !mechanics.comms) || !needs) { skipped.add(id); return }
    evaluated.add(id); body()
  }
  const sides: Side[] = [own, enemyS]
  const openingLanes = phases.opening?.lanes ?? []
  const laneSide = (l: { attacker: 'own' | 'enemy' | null }) => l.attacker === null ? null : l.attacker === 'own' ? own : enemyS

  // ---- Start: deployment at first contact ------------------------------------
  const contactFrame = contactT === null ? null : at(contactT)
  rule('P3.1', !!contactFrame, () => {
    for (const s of sides) {
      const front = baseProgress(s) + .5
      const posts = contactFrame!.forces.filter(p => p.side === s && p.kind === 'outpost' && p.troops > 0 && progress(p, s) > front)
      const missing = ([0, 1, 2] as const).filter(l => !posts.some(p => laneOf(p.x) === l))
      const T = stamp(contactT!)
      if (!missing.length) { add('P3.1', s, 'complies', contactT!, 6, say(s, `К первому контакту в ${T} ваши посты стояли впереди баз на всех трёх направлениях.`, `К первому контакту в ${T} посты противника стояли впереди баз на всех трёх направлениях.`)); continue }
      const o = other(s)
      const intruders = contactFrame!.forces.filter(p => p.side === o && field(p) && missing.includes(laneOf(p.x)) && progress(p, o) >= 10).reduce((n, p) => n + p.troops, 0)
      const breached = openingLanes.some(l => laneSide(l) === o && l.result === 'success' && missing.includes(l.lane))
      const own1 = phases.start.own.midfieldAt, en1 = phases.start.enemy.midfieldAt
      const [sm, om] = s === own ? [own1, en1] : [en1, own1]
      const attacking = sm !== null && (om === null || sm < om)
      add('P3.1', s, verdict(intruders >= 5 || breached, attacking && phases.start.advantage === rel(s)), contactT!, 8 + intruders,
        say(s, `К первому контакту в ${T} у вас не было поста впереди баз ${lanes(missing)}.`, `К первому контакту в ${T} у противника не было поста впереди баз ${lanes(missing)}.`))
    }
  })
  rule('P3.2', !!contactFrame && hasVisibility, () => {
    for (const s of sides) {
      const o = other(s)
      const seen = frames.find(f => f.seconds <= contactT! + 1e-6 && f.forces.some(p => p.side === o && field(p) && p.troops >= 3 && progress(p, o) >= 3 && sees(f, s, p.x, p.y)))
      const warning = round(contactT! - (seen?.seconds ?? contactT!))
      if (warning >= D.warningComply) add('P3.2', s, 'complies', contactT!, 4, say(s, `Первую колонну противника вы заметили за ${warning} с до контакта.`, `Противник заметил вашу первую колонну за ${warning} с до контакта.`))
      else if (warning < D.warningViolate) add('P3.2', s, verdict(phases.start.advantage === rel(o)), contactT!, 6, say(s, `Колонна противника появилась в поле зрения лишь за ${warning} с до контакта.`, `Ваша колонна появилась в поле зрения противника лишь за ${warning} с до контакта.`))
    }
  })
  rule('P2.1', !!contactFrame, () => {
    const f = at(contactT! + 1)
    for (const s of sides) {
      const posts = f.forces.filter(p => p.side === s && p.kind === 'outpost' && p.troops > 0)
      const w = posts.reduce((n, p) => n + p.troops, 0)
      if (w < 10) continue
      const cover = (x: number, y: number) => x >= 0 && x <= 9 && y >= 0 && y <= 19 && getDirectDamageTakenMultiplier(recording.mapId, x, y) <= D.coverMultiplier
      const c = posts.filter(p => cover(Math.round(p.x), Math.round(p.y))).reduce((n, p) => n + p.troops, 0)
      const share = c / w, pct = round(share * 100)
      const nearby = posts.some(p => [-1, 0, 1].some(dx => [-1, 0, 1].some(dy => cover(Math.round(p.x) + dx, Math.round(p.y) + dy))))
      const [sl, ol] = s === own ? [phases.opening?.ownLosses ?? 0, phases.opening?.enemyLosses ?? 0] : [phases.opening?.enemyLosses ?? 0, phases.opening?.ownLosses ?? 0]
      if (share >= D.coverComply) add('P2.1', s, 'complies', contactT!, 3 + c / 6, say(s, `К первому контакту в укрытии стояло ${pct}% бойцов ваших постов (${round(c)} из ${round(w)}).`, `К первому контакту в укрытии стояло ${pct}% бойцов постов противника (${round(c)} из ${round(w)}).`))
      else if (share < D.coverViolate && nearby) add('P2.1', s, verdict(sl > ol), contactT!, 4 + (w - c) / 6, say(s, `К первому контакту в укрытии стояло лишь ${pct}% бойцов ваших постов (${round(c)} из ${round(w)}), хотя клетки с укрытием были рядом.`, `К первому контакту в укрытии стояло лишь ${pct}% бойцов постов противника (${round(c)} из ${round(w)}), хотя клетки с укрытием были рядом.`))
    }
  })
  rule('P4.1', !!contactFrame, () => {
    const f = at(contactT! + 3)
    for (const s of sides) {
      const posts = f.forces.filter(p => p.side === s && p.kind === 'outpost' && p.troops > 0 && p.ready !== false)
      if (posts.length < 3) continue
      const covers = (q: ReplayForce, p: ReplayForce) => q !== p && (Math.hypot(q.x - p.x, q.y - p.y) <= tier(q.troops) || cheb(q, p) <= 1.05)
      const isolated = posts.filter(p => !posts.some(q => covers(q, p)))
      const k = posts.length - isolated.length, n = posts.length
      const lostIds = new Set(events.filter(e => e.type === 'position-lost' && e.side === s && e.seconds >= contactT! && e.seconds <= openingEnd + 1e-6).map(e => e.entityId))
      const lost = isolated.filter(p => lostIds.has(p.id)).reduce((m, p) => m + p.troops, 0)
      if (k / n >= D.supportComply) add('P4.1', s, 'complies', contactT!, 4 + k, say(s, `К первому контакту ${k} из ${n} ваших постов были прикрыты огнём соседнего поста.`, `К первому контакту ${k} из ${n} постов противника были прикрыты огнём соседнего поста.`))
      else if (k / n <= D.supportViolate && isolated.length >= 3) add('P4.1', s, verdict(lost >= 5), contactT!, 4 + Math.min(lost, 20) / 2, say(s, `К первому контакту ${isolated.length} из ${n} ваших постов стояли вне огня соседних постов; из них в первом столкновении потеряно бойцов: ${round(lost)}.`, `К первому контакту ${isolated.length} из ${n} постов противника стояли вне огня соседних постов; из них в первом столкновении потеряно бойцов: ${round(lost)}.`),
        isolated.slice(0, 3).map(p => cellName(p.x, p.y)))
    }
  })
  rule('P4.2', !!contactFrame, () => {
    for (const s of sides) {
      const o = other(s), sp = s === own ? phases.start.own : phases.start.enemy, op = s === own ? phases.start.enemy : phases.start.own
      const defending = sp.midfieldAt === null || (op.midfieldAt !== null && op.midfieldAt < sp.midfieldAt)
      const posts = contactFrame!.forces.filter(p => p.side === s && p.kind === 'outpost' && p.troops > 0 && progress(p, s) < 9.5)
      if (!defending || posts.length < 3) continue
      const depth = Math.max(...posts.map(p => progress(p, s))) - Math.min(...posts.map(p => progress(p, s)))
      const breached = openingLanes.some(l => laneSide(l) === o && l.result === 'success')
      if (depth >= 2) add('P4.2', s, 'complies', contactT!, 5, say(s, `К контакту ваши посты на своей половине стояли в глубину на ${round(depth * 500)} м.`, `К контакту посты противника на его половине стояли в глубину на ${round(depth * 500)} м.`))
      else if (depth <= .5) add('P4.2', s, verdict(breached), contactT!, breached ? 12 : 5, say(s, `К контакту все ваши посты на своей половине (${posts.length}) стояли в одну линию.`, `К контакту все посты противника на его половине (${posts.length}) стояли в одну линию.`))
    }
  })
  rule('P10.1', !!contactFrame, () => {
    for (const s of sides) {
      const all = contactFrame!.forces.filter(p => p.side === s && p.troops > 0)
      const total = all.reduce((n, p) => n + p.troops, 0), reserve = bases(contactFrame!, s).reduce((n, p) => n + p.troops, 0)
      if (total < 20) continue
      const share = reserve / total, pct = round(share * 100), T = stamp(contactT!)
      const text = say(s, `К первому контакту в ${T} в резерве на базах у вас было ${pct}% сил (${round(reserve)} из ${round(total)}).`, `К первому контакту в ${T} в резерве на базах у противника было ${pct}% сил (${round(reserve)} из ${round(total)}).`)
      const o = other(s)
      const punished = openingLanes.some(l => laneSide(l) === o && l.result === 'success')
        || phases.turningPoints.some(tp => tp.favours === rel(o) && tp.startSeconds <= contactT! + 60 + openingEnd - contactT!)
      const mass = phases.start.advantage === rel(s) && phases.start.causes.some(c => c.kind === 'mass')
      if (share >= D.reserveComply) add('P10.1', s, 'complies', contactT!, 5, text)
      else if (share < D.reserveViolate) add('P10.1', s, verdict(punished, mass), contactT!, punished ? 14 : 6, text)
    }
  })
  // Sparse field evidence (recording.fieldEvidence): the state at t is the last sample at or before t.
  const evidence = recording.fieldEvidence?.revision === 1 ? recording.fieldEvidence.samples : null
  const evidenceAt = (t: number) => { let found; for (const x of evidence ?? []) { if (x.t > t + 1e-6) break; found = x } return found }
  rule('P12.1', !!contactFrame && !!evidence && !!(recording.terrainRules ?? frames[0]?.terrainRules), () => {
    const stealth = new Set(evidenceAt(contactT!)?.stealth ?? [])
    for (const s of sides) {
      const front = baseProgress(s) + .5
      const small = contactFrame!.forces.filter(p => p.side === s && p.kind === 'outpost' && p.troops > 0 && p.troops <= 7 && progress(p, s) > front)
      if (small.length < 2) continue
      const hidden = small.filter(p => !!p.id && stealth.has(p.id)).length
      const lostIds = new Set(events.filter(e => e.type === 'position-lost' && e.side === s && e.seconds <= openingEnd + 1e-6).map(e => e.entityId))
      if (hidden * 2 >= small.length) add('P12.1', s, 'complies', contactT!, 3 + hidden, say(s, `К контакту ${hidden} из ${small.length} ваших малых передовых постов стояли скрытно.`, `К контакту ${hidden} из ${small.length} малых передовых постов противника стояли скрытно.`))
      else if (!hidden && small.length >= 3) add('P12.1', s, verdict(small.some(p => lostIds.has(p.id))), contactT!, 4, say(s, `К контакту ни один из ${small.length} ваших малых передовых постов не стоял скрытно.`, `К контакту ни один из ${small.length} малых передовых постов противника не стоял скрытно.`))
    }
  })
  rule('P5.3', !!contactFrame && !!evidence, () => {
    const works = new Map<string, number>()
    const w = evidenceAt(contactT!)?.works ?? []
    for (let i = 0; i + 3 < w.length; i += 4) works.set(`${w[i]},${w[i + 1]},${w[i + 2]}`, w[i + 3])
    const stage = (p: ReplayForce) => works.get(`${Math.round(p.x)},${Math.round(p.y)},${p.side === 'blue' ? 0 : 1}`) ?? 0
    for (const s of sides) {
      const posts = contactFrame!.forces.filter(p => p.side === s && p.kind === 'outpost' && p.troops > 0)
      const old = posts.filter(p => frames.some(f => f.seconds <= contactT! - 20 && f.forces.some(q => q.id === p.id)))
      if (!old.length) continue
      const bare = old.filter(p => stage(p) <= 0)
      if (!bare.length) add('P5.3', s, 'complies', contactT!, 5, say(s, `К контакту все ваши посты, простоявшие больше 20 с (${old.length}), стояли на укреплённых клетках.`, `К контакту все посты противника, простоявшие больше 20 с (${old.length}), стояли на укреплённых клетках.`))
      else add('P5.3', s, verdict(openingLanes.some(l => laneSide(l) === other(s) && l.result === 'success')), contactT!, 6, say(s, `Ваши посты, простоявшие до контакта больше 20 с (${bare.length}), остались без укрепления.`, `Посты противника, простоявшие до контакта больше 20 с (${bare.length}), остались без укрепления.`), bare.slice(0, 3).map(p => cellName(p.x, p.y)))
    }
  })

  // ---- Opening -----------------------------------------------------------------
  rule('P5.1', !!contactFrame && hasReady && hasVisibility, () => {
    for (const s of sides) {
      const o = other(s)
      let ready = 0, worst: { t: number; p: ReplayForce; loss: number } | null = null
      const seen = new Set<string>()
      for (const e of events.filter(e => e.type === 'contact' && e.note === 'Контакт начат')) {
        const f = at(e.seconds)
        for (const id of [e.entityId, e.targetId]) {
          const p = f.forces.find(q => q.id === id && q.side === s && q.kind === 'outpost')
          if (!p?.id || seen.has(p.id)) continue
          seen.add(p.id)
          if (p.ready !== false) { ready++; continue }
          const start = events.find(m => m.type === 'movement-start' && m.entityId === p.id!.replace(/:outpost$/, ''))
          if (!start?.to) continue
          const g = at(start.seconds)
          const threat = g.forces.some(q => q.side === o && field(q) && q.troops >= 3 && cheb(q, { x: start.to!.col, y: start.to!.row }) <= 3 && sees(g, s, q.x, q.y))
          if (!threat) continue
          const after = at(e.seconds + 20).forces.find(q => q.id === p.id)
          const loss = p.troops - (after?.troops ?? 0)
          if (!worst || loss > worst.loss) worst = { t: e.seconds, p, loss }
        }
      }
      if (worst) add('P5.1', s, verdict(worst.loss >= 5), worst.t, 6 + worst.loss, say(s, `В ${stamp(worst.t)} ваш пост на ${cellName(worst.p.x, worst.p.y)} вступил в бой неразвёрнутым: его выставили, когда противник уже был виден рядом с этой клеткой.`,
        `В ${stamp(worst.t)} пост противника на ${cellName(worst.p.x, worst.p.y)} вступил в бой неразвёрнутым: его выставили, когда ваши группы уже были видны рядом с этой клеткой.`), [cellName(worst.p.x, worst.p.y)])
      else if (ready >= 2) add('P5.1', s, 'complies', contactT!, 3 + ready, say(s, `Ваши посты, вступившие в бой (${ready}), были развёрнуты к моменту контакта.`, `Посты противника, вступившие в бой (${ready}), были развёрнуты к моменту контакта.`), undefined, 'opening')
    }
  })
  rule('P7.1', !!phases.opening, () => {
    const mass = (s: Side) => phases.start.advantage === rel(s) && phases.start.causes.some(c => c.kind === 'mass')
    for (const s of sides) {
      const attacks = openingLanes.filter(l => laneSide(l) === s)
      const success = attacks.filter(l => l.result === 'success'), repelled = attacks.filter(l => l.result === 'repelled')
      const t = phases.opening!.startSeconds
      if (attacks.length >= 3 && success.length < attacks.length) add('P7.1', s, verdict(repelled.length > 0, success.length >= 2 && mass(s)), t, 10 + repelled.reduce((n, l) => n + (s === own ? l.ownLosses : l.enemyLosses), 0),
        say(s, `В первом столкновении вы атаковали на всех трёх направлениях: успешных атак — ${success.length}, отбитых — ${repelled.length}, безрезультатных — ${attacks.length - success.length - repelled.length}.`, `В первом столкновении противник атаковал на всех трёх направлениях: успешных атак — ${success.length}, отбитых — ${repelled.length}, безрезультатных — ${attacks.length - success.length - repelled.length}.`), undefined, 'opening')
      else if (attacks.length && success.length && !repelled.length) {
        const [mine, theirs] = attacks.reduce(([a, b], l) => s === own ? [a + l.ownLosses, b + l.enemyLosses] : [a + l.enemyLosses, b + l.ownLosses], [0, 0])
        add('P7.1', s, 'complies', t, 6 + theirs / 2, say(s, `В первом столкновении ваш удар шёл ${lanes(attacks.map(l => l.lane))} и удался: потери противника — ${round(theirs)}, ваши — ${round(mine)}.`, `В первом столкновении удар противника шёл ${lanes(attacks.map(l => l.lane))} и удался: ваши потери — ${round(theirs)}, его — ${round(mine)}.`), undefined, 'opening')
      }
    }
  })
  rule('P9.1', !!phases.opening || !!finale, () => {
    for (const l of openingLanes) {
      const s = laneSide(l)
      if (!s || l.result !== 'repelled') continue
      const why = l.causes.some(c => c.kind === 'cover') ? 'укрытую оборону' : l.causes.some(c => c.kind === 'local-superiority') ? 'более сильную оборону' : null
      if (!why) continue
      const [a, b] = s === own ? [l.ownLosses, l.enemyLosses] : [l.enemyLosses, l.ownLosses]
      const t = phases.opening!.startSeconds
      add('P9.1', s, 'violated-costly', t, 8 + a, say(s, `Ваша атака ${LANE_AT[l.lane]} в ${stamp(t)} шла в лоб на ${why} и была отбита: ваши потери — ${a}, потери противника — ${b}.`,
        `Атака противника ${LANE_AT[l.lane]} в ${stamp(t)} шла в лоб на ${why} и была отбита: его потери — ${a}, ваши — ${b}.`), undefined, 'opening')
    }
    if (finale?.winner && finale.approachLane !== null && finale.loserMainLane !== null && finale.approachLane !== finale.loserMainLane) {
      const s = finale.winner === 'own' ? own : enemyS
      add('P9.1', s, 'complies', finale.seconds, 12, say(s, `В ${stamp(finale.seconds)} вы вышли к орудию противника ${LANE_AT[finale.approachLane]}, в стороне от его основных сил (${LANE_AT[finale.loserMainLane]}).`,
        `В ${stamp(finale.seconds)} противник вышел к вашему орудию ${LANE_AT[finale.approachLane]}, в стороне от ваших основных сил (${LANE_AT[finale.loserMainLane]}).`))
    }
  })
  rule('P11.1', !!phases.opening, () => {
    for (const l of openingLanes) {
      const s = laneSide(l)
      if (!s || l.result !== 'repelled') continue
      const from = phases.opening!.endSeconds - 10, to = phases.opening!.endSeconds + D.feedWindow
      const k = dispatches(s, from, to).filter(e => laneOf(e.to!.col) === l.lane && progress({ y: e.to!.row }, s) >= 9.5).length
      const a = lossBetween(s, from, to), b = lossBetween(other(s), from, to), T = stamp(to)
      if (k >= D.feedOrders) add('P11.1', s, verdict(a > b), from, 6 + a, say(s, `После отбитой атаки ${LANE_AT[l.lane]} новых выдвижений туда до ${T}: ${k}; потери за это время: ваши — ${a}, противника — ${b}.`,
        `После отбитой атаки противника ${LANE_AT[l.lane]} его новых выдвижений туда до ${T}: ${k}; потери за это время: его — ${a}, ваши — ${b}.`), undefined, 'opening')
      else if (!k) add('P11.1', s, 'complies', from, 4, say(s, `После отбитой к ${stamp(phases.opening!.endSeconds)} атаки ${LANE_AT[l.lane]} вы не посылали туда новых групп.`, `После отбитой к ${stamp(phases.opening!.endSeconds)} атаки ${LANE_AT[l.lane]} противник не посылал туда новых групп.`), undefined, 'opening')
    }
  })

  // ---- Turning points ------------------------------------------------------------
  rule('P11.2', !!phases.opening, () => {
    for (const l of openingLanes) {
      const attacker = laneSide(l)
      if (!attacker || l.result !== 'repelled') continue
      const s = other(attacker), from = phases.opening!.endSeconds, to = from + D.counterWindow
      const pushed = dispatches(s, from - 5, to).some(e => laneOf(e.to!.col) === l.lane && progress({ y: e.to!.row }, s) >= 10)
        || phases.turningPoints.some(tp => tp.kind === 'sector' && tp.lane === l.lane && tp.favours === rel(s) && tp.endSeconds <= to)
      if (pushed) add('P11.2', s, 'complies', from, 8, say(s, `После отбитой к ${stamp(from)} атаки противника ${LANE_AT[l.lane]} вы в течение минуты пошли вперёд на этом направлении.`, `После отбитой к ${stamp(from)} вашей атаки ${LANE_AT[l.lane]} противник в течение минуты пошёл вперёд на этом направлении.`))
      else {
        const regained = phases.turningPoints.some(tp => tp.favours === rel(attacker) && tp.startSeconds >= from && (tp.lane === undefined || tp.lane === l.lane))
        add('P11.2', s, verdict(regained), from, regained ? 10 : 5, say(s, `Атака противника ${LANE_AT[l.lane]} была отбита к ${stamp(from)}, но ответного продвижения в течение минуты не было.`, `Ваша атака ${LANE_AT[l.lane]} была отбита к ${stamp(from)}, но противник в течение минуты не воспользовался этим.`))
      }
    }
  })
  rule('P6.1', !recording.logisticsRules && !frames.some(f => f.logisticsRules) && frames.length > 2, () => {
    const until = finaleT ?? last.seconds
    for (const s of sides) {
      const o = other(s), idle = new Map<string, { seconds: number; from: number }>()
      let sum = 0, samples = 0
      for (let i = 1; i < frames.length && frames[i].seconds <= until; i++) {
        const f = frames[i], dt = f.seconds - frames[i - 1].seconds
        for (const b of bases(f, s)) {
          sum += b.troops; samples++
          if (b.troops < D.fullBase || f.forces.some(p => p.side === o && field(p) && cheb(p, b) <= 3)) continue
          const entry = idle.get(b.id ?? `${b.x},${b.y}`) ?? { seconds: 0, from: f.seconds }
          entry.seconds += dt; idle.set(b.id ?? `${b.x},${b.y}`, entry)
        }
      }
      if (!samples || until < 60) continue
      const worst = [...idle.values()].sort((a, b) => b.seconds - a.seconds)[0]
      const total = [...idle.values()].reduce((n, e) => n + e.seconds, 0)
      if (worst && worst.seconds >= D.idleBaseSeconds) {
        const lost = round(total * (1 / 4 - 1 / 10))
        add('P6.1', s, verdict(lost >= 10), worst.from, 4 + lost, say(s, `Ваша база простояла без угрозы на 40 бойцах и выше ${round(worst.seconds)} с; при численности ниже 20 прибавка была бы больше примерно на ${lost}.`,
          `База противника простояла без угрозы на 40 бойцах и выше ${round(worst.seconds)} с; при численности ниже 20 прибавка была бы больше примерно на ${lost}.`))
      } else if (!worst || worst.seconds < 20) add('P6.1', s, 'complies', until, 4, say(s, `Ваши базы вне угрозы держались ниже 40 бойцов: средняя численность базы — ${round(sum / samples)}.`, `Базы противника вне угрозы держались ниже 40 бойцов: средняя численность базы — ${round(sum / samples)}.`))
    }
  })
  rule('P7.2', true, () => {
    for (const [phase, a, b] of windows) {
      if (phase === 'finale') continue
      for (const s of sides) {
        const merges = events.filter(e => e.type === 'merge' && e.side === s && e.seconds >= a && e.seconds <= b).length
        const moves = dispatches(s, a, b).length
        if (merges < D.mergeOrders || merges / Math.max(1, moves) < D.mergeShare) continue
        const lost = lossBetween(s, a, b) > lossBetween(other(s), a, b)
        add('P7.2', s, verdict(lost), (a + b) / 2, 3 + merges, say(s, `В фазе «${PHASE_NAME[phase]}» ${merges} из ${moves} ваших выдвижений закончились слиянием с другими группами: огневых позиций стало меньше.`,
          `В фазе «${PHASE_NAME[phase]}» ${merges} из ${moves} выдвижений противника закончились слиянием с другими группами: огневых позиций у него стало меньше.`))
      }
    }
  })
  rule('P10.2', contactT !== null, () => {
    for (const s of sides) {
      const baseList = bases(frames[0], s)
      const small = dispatches(s, contactT!, finaleT ?? last.seconds).filter(e => e.from && baseList.some(b => cheb(b, { x: e.from!.col, y: e.from!.row }) <= 1))
        .map(e => ({ t: e.seconds, lane: laneOf(e.to!.col), troops: troopsOf(e.entityId, e.seconds) })).filter(d => d.troops > 0 && d.troops < D.smallGroup)
      let drip: { t: number; lane: PhaseLane; k: number; n: number } | null = null
      for (const d of small) {
        const group = small.filter(x => x.lane === d.lane && x.t >= d.t && x.t <= d.t + D.dripWindow)
        if (group.length >= D.dripCount) { drip = { t: d.t, lane: d.lane, k: group.length, n: group.reduce((n, x) => n + x.troops, 0) }; break }
      }
      const tp = phases.turningPoints.find(x => x.kind === 'reserve' && x.favours === rel(s))
      if (drip) add('P10.2', s, verdict(lossBetween(s, drip.t, drip.t + 40) > lossBetween(other(s), drip.t, drip.t + 40)), drip.t, 5 + drip.n, say(s, `С ${stamp(drip.t)} в течение 30 с вы по частям вводили резерв ${LANE_AT[drip.lane]}: малых групп из баз — ${drip.k}, бойцов в них — ${round(drip.n)}.`,
        `С ${stamp(drip.t)} в течение 30 с противник по частям вводил резерв ${LANE_AT[drip.lane]}: малых групп из баз — ${drip.k}, бойцов в них — ${round(drip.n)}.`))
      else if (tp) add('P10.2', s, 'complies', tp.startSeconds, 6 + (tp.troops ?? 0) / 3, say(s, `В ${stamp(tp.startSeconds)} вы ввели резерв одним пакетом: из баз выдвинуто ${tp.troops}; затем ваши потери — ${tp.ownLosses}, потери противника — ${tp.enemyLosses}.`,
        `В ${stamp(tp.startSeconds)} противник ввёл резерв одним пакетом: из баз выдвинуто ${tp.troops}; затем его потери — ${tp.enemyLosses}, ваши — ${tp.ownLosses}.`))
    }
  })
  const fires = (s: Side, a: number, b: number) => events.filter(e => e.type === 'artillery-fire' && e.side === s && e.to && e.seconds >= a && e.seconds <= b)
  rule('P8.1', hasVisibility, () => {
    for (const s of sides) {
      const o = other(s)
      const first = frames.find(f => { const g = gun(f, o), mine = gun(f, s); return !!g && g.hp > 0 && !!mine && mine.hp > 0 && sees(f, s, g.x, g.y) === true })
      if (!first) continue
      const tv = first.seconds, g = gun(first, o)!
      const window = fires(s, tv, tv + D.gunReaction)
      const hit = window.find(e => cheb({ x: e.to!.col, y: e.to!.row }, g) <= 1.05)
      const T = stamp(tv)
      if (hit) add('P8.1', s, 'complies', tv, 10, say(s, `Орудие противника стало видно в ${T}, и ваше орудие выстрелило по нему через ${round(hit.seconds - tv)} с.`, `Ваше орудие стало видно противнику в ${T}, и его орудие выстрелило по нему через ${round(hit.seconds - tv)} с.`), [cellName(g.x, g.y)])
      else if (window.length) {
        const punished = events.some(e => e.type === 'artillery-impact' && e.side === o && e.seconds > tv && ((e.targetKind === 'artillery' && (e.amount ?? 0) > 0)))
          || events.filter(e => e.type === 'artillery-impact' && e.side === o && e.targetKind === 'troops' && e.seconds > tv).reduce((n, e) => n + (e.amount ?? 0), 0) >= 5
        add('P8.1', s, verdict(punished), tv, punished ? 14 : 7, say(s, `Орудие противника было видно с ${T}, но ваше орудие в следующие 12 с стреляло по другим целям.`, `Ваше орудие было видно противнику с ${T}, но его орудие в следующие 12 с стреляло по другим целям.`), [cellName(g.x, g.y)])
      }
    }
  })
  rule('P8.2', hasVisibility, () => {
    const dealt = new Map<string, number>()
    for (const e of events) if (e.type === 'artillery-impact' && e.entityId) dealt.set(e.entityId, (dealt.get(e.entityId) ?? 0) + (e.amount ?? 0))
    for (const s of sides) {
      const o = other(s), shots = fires(s, 0, last.seconds)
      if (shots.length < 5) continue
      // Observed: an enemy force or gun was seen within one cell of the aim point during the previous 6 s.
      const observed = (e: (typeof shots)[number]) => {
        const c = { x: e.to!.col, y: e.to!.row }
        return frames.some(f => f.seconds >= e.seconds - 6 && f.seconds <= e.seconds + 1e-6 && (f.forces.some(p => p.side === o && p.troops > 0 && cheb(p, c) <= 1.05 && sees(f, s, p.x, p.y)) || (() => { const g = gun(f, o); return !!g && cheb(g, c) <= 1.05 && sees(f, s, g.x, g.y) === true })()))
      }
      const blindShots = shots.filter(e => !observed(e)), blind = blindShots.length, seen = shots.length - blind
      const blindDamage = round(blindShots.reduce((n, e) => n + (dealt.get(e.entityId ?? '') ?? 0), 0))
      const t = shots[Math.floor(shots.length / 2)].seconds
      if (blind / shots.length >= .6) add('P8.2', s, verdict(blindDamage < blind), t, 3 + Math.min(blind, 20), say(s, `Из ${shots.length} выстрелов вашего орудия ${blind} ушли по клеткам, где противника не было видно в предыдущие 6 с; урон от этих выстрелов — ${blindDamage}.`,
        `Из ${shots.length} выстрелов орудия противника ${blind} ушли по клеткам, где ваших сил ему не было видно в предыдущие 6 с; урон от этих выстрелов — ${blindDamage}.`))
      else if (seen / shots.length >= .8) add('P8.2', s, 'complies', t, 3 + Math.min(seen, 20) / 2, say(s, `Из ${shots.length} выстрелов вашего орудия ${seen} пришлись по клеткам с замеченным противником.`, `Из ${shots.length} выстрелов орудия противника ${seen} пришлись по клеткам с вашими замеченными силами.`))
    }
  })
  rule('P14.2', true, () => {
    for (const s of sides) {
      const o = other(s)
      const near = events.find(e => e.type === 'artillery-impact' && e.side === o && e.targetKind !== 'artillery' && e.to && (() => { const g = gun(at(e.seconds), s); return !!g && g.hp > 0 && !g.moving && cheb(g, { x: e.to!.col, y: e.to!.row }) <= 1.05 })())
      if (!near) continue
      const g0 = gun(at(near.seconds), s)!, tn = near.seconds
      const moved = frames.find(f => f.seconds >= tn + .5 && f.seconds <= tn + D.gunReaction && (() => { const g = gun(f, s); return !!g && (g.moving || cheb(g, g0) >= 1) })())
      const hits = events.filter(e => e.type === 'artillery-impact' && e.side === o && e.targetKind === 'artillery' && (e.amount ?? 0) > 0 && e.seconds > tn && e.seconds <= tn + 40).length
      const T = stamp(tn)
      if (moved) add('P14.2', s, 'complies', tn, 8, say(s, `После разрыва рядом с вашим орудием в ${T} оно сменило позицию через ${round(moved.seconds - tn)} с.`, `После разрыва рядом с орудием противника в ${T} оно сменило позицию через ${round(moved.seconds - tn)} с.`), [cellName(g0.x, g0.y)])
      else add('P14.2', s, verdict(hits > 0), tn, hits ? 16 : 6, say(s, `После разрыва рядом с вашим орудием в ${T} оно осталось на месте; прямых попаданий за следующие 40 с — ${hits}.`, `После разрыва рядом с орудием противника в ${T} оно осталось на месте; прямых попаданий за следующие 40 с — ${hits}.`), [cellName(g0.x, g0.y)])
    }
  })
  // Orders: the full order journal of the report when given, else the recording's command events.
  const orders = (options.journal ? unpackOrderJournal(options.journal) : null) ?? orderEntriesFromEvents(events)
  rule('P13.1', orders.length > 0, () => {
    for (const [phase, a, b] of windows) for (const s of sides) {
      const k = orders.filter(o => !o.accepted && o.side === s && o.seconds >= a && o.seconds <= b).length
      if (k >= D.rejected) add('P13.1', s, verdict(k >= 2 * D.rejected), (a + b) / 2, 2 + k, say(s, `В фазе «${PHASE_NAME[phase]}» ваших приказов, отклонённых правилами: ${k}.`, `В фазе «${PHASE_NAME[phase]}» приказов противника, отклонённых правилами: ${k}.`))
    }
  })
  rule('P13.2', frames.some(f => f.forces.some(p => p.connected !== undefined)), () => {
    for (const s of sides) {
      const fighting = new Map<string, boolean>(), lost = new Set(events.filter(e => e.type === 'position-lost' && e.side === s).map(e => e.entityId))
      let t0 = Infinity
      for (const e of events.filter(e => e.type === 'contact' && e.note === 'Контакт начат')) {
        for (const p of at(e.seconds).forces) if (p.side === s && p.kind === 'outpost' && p.id && (p.id === e.entityId || p.id === e.targetId)) {
          fighting.set(p.id, (fighting.get(p.id) ?? false) || p.connected === false)
          if (p.connected === false) t0 = Math.min(t0, e.seconds)
        }
      }
      const cut = [...fighting].filter(([, c]) => c).map(([id]) => id)
      if (cut.length >= 2) add('P13.2', s, verdict(cut.some(id => lost.has(id))), t0, 4 + cut.length * 2, say(s, `Без связи с базой вели бой ваши посты: ${cut.length}.`, `Без связи с базой вели бой посты противника: ${cut.length}.`))
      else if (fighting.size >= 2 && !cut.length) add('P13.2', s, 'complies', contactT ?? 0, 4, say(s, `Ваши посты в бою (${fighting.size}) оставались на связи с базой.`, `Посты противника в бою (${fighting.size}) оставались на связи с базой.`))
    }
  })

  // ---- Finale ------------------------------------------------------------------------
  rule('P6.2', !!finale, () => {
    for (const s of sides) {
      const o = other(s)
      let best = 0, t = finaleT!
      for (const f of frames.filter(f => f.seconds >= finaleT! - 1e-6)) {
        const g = gun(f, o)
        if (!g) continue
        for (const p of f.forces) if (p.side === s && field(p) && cheb(p, g) <= 1.05 && p.troops > best) { best = p.troops; t = f.seconds }
      }
      if (best <= 0) continue
      const n = Math.floor(best), c = CAPTURE[tier(best)]
      if (best >= 50) add('P6.2', s, 'complies', t, 8 + n / 5, say(s, `К орудию противника вышла ваша группа численностью ${n}: захват занимает около ${c} с.`, `К вашему орудию вышла группа противника численностью ${n}: захват занимает около ${c} с.`))
      else if (best < 20) add('P6.2', s, verdict(!won(s)), t, won(s) ? 6 : 12, say(s, `К орудию противника вышла ваша группа численностью лишь ${n}: захват такой группой занимает около 27 с.`, `К вашему орудию вышла группа противника численностью лишь ${n}: захват такой группой занимает около 27 с.`))
    }
  })
  rule('P9.2', !!finale, () => {
    for (const s of sides) {
      const o = other(s)
      const f = frames.find(f => f.seconds >= finaleT! - 1e-6 && (() => { const g = gun(f, o); return !!g && f.forces.filter(p => p.side === s && field(p) && cheb(p, g) <= 2).reduce((n, p) => n + p.troops, 0) >= 5 })())
      if (!f) continue
      const g = gun(f, o)!
      const away = (p: ReplayForce) => cheb(p, g) > 4
      const enemyField = f.forces.filter(p => p.side === o && field(p) && away(p))
      const engaged = enemyField.filter(q => f.forces.some(p => p.side === s && field(p) && away(p) && cheb(p, q) <= 1.5))
      const fixed = round(engaged.reduce((n, p) => n + p.troops, 0)), free = round(enemyField.reduce((n, p) => n + p.troops, 0)) - fixed
      const T = stamp(f.seconds)
      if (fixed >= 5) add('P9.2', s, 'complies', f.seconds, 8 + fixed / 4, say(s, `Во время броска к орудию в ${T} ваши группы держали в бою на других участках силы противника численностью ${fixed}.`, `Во время броска противника к вашему орудию в ${T} его группы держали в бою на других участках ваши силы численностью ${fixed}.`))
      else if (free >= 10) add('P9.2', s, verdict(!won(s)), f.seconds, won(s) ? 6 : 12, say(s, `Бросок к орудию в ${T} начался, когда вне района орудия оставались свободными от боя силы противника численностью ${free}.`, `Бросок противника к вашему орудию в ${T} начался, когда вне района орудия оставались свободными от боя ваши силы численностью ${free}.`))
    }
  })
  rule('P14.1', hasVisibility, () => {
    for (const s of sides) {
      const o = other(s)
      const f = frames.find(f => { const g = gun(f, s); return !!g && g.hp > 0 && f.forces.filter(p => p.side === o && field(p) && cheb(p, g) <= D.gunThreatRadius && sees(f, s, p.x, p.y)).reduce((n, p) => n + p.troops, 0) >= D.gunThreatTroops })
      if (!f) continue
      const g = gun(f, s)!
      const threat = f.forces.filter(p => p.side === o && field(p) && cheb(p, g) <= D.gunThreatRadius)
      const n = round(threat.reduce((m, p) => m + p.troops, 0)), metres = round(Math.min(...threat.map(p => cheb(p, g))) * 500)
      const guard = f.forces.filter(p => p.side === s && field(p) && p.troops >= 3 && cheb(p, g) <= D.guardRadius).reduce((m, p) => m + p.troops, 0)
      const later = gun(at(f.seconds + 30), s)
      const harmed = !later || later.hp < g.hp
      const T = stamp(f.seconds)
      if (guard > 0) add('P14.1', s, 'complies', f.seconds, 10, say(s, `Когда в ${T} группа противника (${n}) подошла к вашему орудию, на подступе стоял ваш пост (${round(guard)}).`, `Когда в ${T} ваша группа (${n}) подошла к орудию противника, на подступе стоял его пост (${round(guard)}).`), [cellName(g.x, g.y)])
      else add('P14.1', s, verdict(harmed), f.seconds, harmed ? 18 : 8, say(s, `В ${T} группа противника (${n}) подошла к вашему орудию на ${metres} м, а прикрытия на подступах не было.`, `В ${T} ваша группа (${n}) подошла к орудию противника на ${metres} м, а прикрытия на подступах у него не было.`), [cellName(g.x, g.y)])
    }
  })

  // ---- Selection: 2–3 points per phase, 6–8 in all, by impact ----------------------
  const weight = (f: DoctrineFinding) => f.impact + (f.mark === 'violated-costly' ? 10 : f.mark === 'deviation-worked' ? 6 : f.mark === 'violated-ok' ? 2 : 0) + (f.side === 'own' ? 3 : 0)
  const ranked = [...findings].sort((a, b) => weight(b) - weight(a) || a.seconds - b.seconds)
  const chosen: DoctrineFinding[] = []
  const fits = (f: DoctrineFinding) => chosen.length < D.maxTotal && chosen.filter(c => c.phase === f.phase).length < D.maxPerPhase && !chosen.some(c => c.rule === f.rule && c.side === f.side)
  const take = (f: DoctrineFinding | undefined) => { if (f && !chosen.includes(f) && fits(f)) chosen.push(f) }
  // The loser sees at least one sound decision, the winner at least one mistake (research report, AAR section).
  const ownWon = won(own), ownLost = record.outcome !== 'draw' && record.outcome !== 'abandoned' && !ownWon
  if (ownWon) take(ranked.find(f => f.side === 'own' && f.mark.startsWith('violated')))
  if (ownLost) take(ranked.find(f => f.side === 'own' && (f.mark === 'complies' || f.mark === 'deviation-worked')))
  take(ranked.find(f => f.side === 'enemy' && f.mark.startsWith('violated')))
  for (const f of ranked) take(f)
  const order: DoctrinePhase[] = ['start', 'opening', 'turning', 'finale']
  chosen.sort((a, b) => order.indexOf(a.phase) - order.indexOf(b.phase) || a.seconds - b.seconds)

  // ---- The enemy's design ----------------------------------------------------------------
  const es = phases.start.enemy, os = phases.start.own
  const enemyPosts = contactFrame?.forces.filter(p => p.side === enemyS && p.kind === 'outpost' && p.troops > 0 && progress(p, enemyS) < 9.5) ?? []
  const enemyDepth = enemyPosts.length >= 2 ? Math.max(...enemyPosts.map(p => progress(p, enemyS))) - Math.min(...enemyPosts.map(p => progress(p, enemyS))) : 0
  const counter = openingLanes.find(l => l.attacker === 'enemy' && l.result === 'success') ?? (phases.turningPoints.find(tp => tp.favours === 'enemy' && tp.lane !== undefined))
  let doctrine: DoctrineReview['enemy']['doctrine'] = null, enemyText = 'Выраженного замысла противника по записи не установлено: ни наступления до контакта, ни эшелонированной обороны.'
  if (es.midfieldAt !== null && (os.midfieldAt === null || es.midfieldAt <= os.midfieldAt) && es.fieldPercent >= 50) {
    doctrine = 'offensive'; enemyText = `Замысел противника по записи — наступательный: к первому контакту он вывел в поле ${es.fieldPercent}% сил и первым перешёл середину поля.`
  } else if (es.midfieldAt === null && counter) {
    const lane = 'lane' in counter ? counter.lane! : 1
    doctrine = 'active-defense'; enemyText = `Замысел противника по записи — активная оборона: он встретил вас на своей половине, а в ${stamp('startSeconds' in counter ? counter.startSeconds : phases.opening!.startSeconds)} перешёл в контратаку ${LANE_AT[lane]}.`
  } else if (es.midfieldAt === null && enemyDepth >= 1) {
    doctrine = 'deep-defense'; enemyText = `Замысел противника по записи — оборона в глубину: до контакта он не переходил середину поля, его посты стояли на своей половине в глубину на ${round(enemyDepth * 500)} м.`
  }
  const intent = aiIntentOf(options.aiIntent, enemyS) ?? aiIntentOf((recording as { aiIntent?: unknown }).aiIntent, enemyS) ?? aiIntentOf((record as { aiIntent?: unknown }).aiIntent, enemyS)
  let source: 'plan' | 'record' = 'record'
  if (intent) {
    const plan = AI_DOCTRINE[intent.doctrine], at = (name: string) => intent.phases?.find(x => x?.phase === name && Number.isFinite(x.t))?.t
    const engage = at('engagement'), final = at('finale')
    doctrine = plan.id; source = 'plan'
    enemyText = [`Замысел противника по его плану — ${plan.name}.`, ...(engage !== undefined ? [`К столкновению противник перешёл в ${stamp(engage)}.`] : []), ...(final !== undefined ? [`К финальному броску противник перешёл в ${stamp(final)}.`] : [])].join(' ')
  }
  const enemyMistakes = findings.filter(f => f.side === 'enemy' && f.mark.startsWith('violated')).sort((a, b) => weight(b) - weight(a))
  const lessonFinding = ranked.find(f => f.side === 'own' && f.mark === 'violated-costly') ?? ranked.find(f => f.side === 'own' && f.mark === 'violated-ok')
    ?? ranked.find(f => f.side === 'own' && f.mark === 'deviation-worked') ?? ranked.find(f => f.side === 'own')
  return {
    revision: 1, library: DOCTRINE_LIBRARY_REVISION, mechanics,
    evaluated: [...evaluated].sort(), skipped: [...skipped].sort(),
    findings: options.all ? [...findings].sort((a, b) => a.seconds - b.seconds) : chosen,
    enemy: { doctrine, source, text: enemyText, mistakes: [...new Set(enemyMistakes.map(f => f.rule))].slice(0, 3), counterRule: enemyMistakes[0]?.rule ?? null },
    lesson: lessonFinding ? { rule: lessonFinding.rule, principle: lessonFinding.principle } : null,
    task: lessonFinding ? { rule: lessonFinding.rule } : null,
  }
}
