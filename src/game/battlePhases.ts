import { getDirectDamageTakenMultiplier } from '@core/maps/terrain'
import type { Side } from '@core/types'
import type { BattleRecord, ReplayForce, ReplayFrame, ReplayRecording } from '../types'

/**
 * Four-phase after-action review of a battalion battle (owner request of
 * 14 December 2026): start, opening engagement, turning points and finale.
 * Every finding is computed from recorded frames and engine events with the
 * thresholds below. The mandatory end condition (a gun captured or destroyed)
 * is never a finding: the finale explains how the winner got there.
 * The recording format is unchanged; old recordings without events simply
 * yield fewer causes.
 */
export const PHASE_RULES = {
  revision: 1,
  /** Cumulative casualties of both sides that mark the first contact. */
  contactLosses: 2,
  /** A side is "past midfield" when at least this many troops are there. */
  midfieldTroops: 5,
  /** Opening engagement lasts at most this long after first contact. */
  openingSeconds: 90,
  /** A lane takes part in the opening only with at least this many losses. */
  laneMinLosses: 4,
  /** Advance (rows) that makes a lane attack successful. */
  attackAdvanceRows: 2,
  /** Loss ratio the attacker may suffer and still be called successful. */
  attackLossRatio: 1.25,
  /** Time-averaged presence ratio counted as local superiority. */
  localSuperiority: 1.4,
  /** Share of the opponent's lane losses caused by artillery to count as a cause. */
  artilleryShare: .25,
  /** Damage multiplier at or below which defenders are "in cover". */
  coverMultiplier: .85,
  /** Arrivals that count as a reinforcement (troops, and share of start presence). */
  reinforcementTroops: 5,
  reinforcementShare: .2,
  /** Turning point: force-share swing in percentage points within the window. */
  swingShare: .08,
  swingWindowSeconds: 40,
  swingMinSeconds: 10,
  /** The favoured side must also win the loss exchange by this margin. */
  swingMinExchange: 8,
  /** Lead in total strength that counts (troops, or share of both armies). */
  leadDeadband: 5,
  leadDeadbandShare: .05,
  persistSeconds: 20,
  /** Lane control: presence ratio and minimum troops. */
  sectorRatio: 2,
  sectorTroops: 8,
  /** Artillery turning point: troops killed by one gun within the window. */
  artilleryWindowSeconds: 30,
  artilleryTroops: 12,
  artilleryLossShare: .4,
  /** Reserve commitment: base troops moved to the field within the window. */
  reserveWindowSeconds: 20,
  reserveTroops: 15,
  reserveShare: .25,
  reserveEffectSeconds: 40,
  maxTurningPoints: 4,
  /** Finale: attackers within this Chebyshev radius (cells) of the enemy gun. */
  gunRadius: 4,
  gunAttackers: 3,
  finaleGapSeconds: 6,
  finaleFallbackSeconds: 60,
  /** One cell is 500 m of the 5 x 10 km sector. */
  cellMetres: 500,
} as const

export type PhaseLane = 0 | 1 | 2
export type PhaseCause =
  | { kind: 'mass'; own: number; other: number }
  | { kind: 'tempo'; seconds: number }
  | { kind: 'concentration'; percent: number; lane: PhaseLane }
  | { kind: 'local-superiority'; own: number; other: number; lane?: PhaseLane }
  | { kind: 'artillery'; troops: number }
  | { kind: 'cover'; percent: number }
  | { kind: 'reinforcement'; troops: number }
  | { kind: 'weak-cover'; troops: number }
  | { kind: 'reserve'; troops: number }
  | { kind: 'gun-superiority'; own: number; other: number }
  | { kind: 'gun-uncovered'; troops: number }
  | { kind: 'overextended'; percent: number }
  | { kind: 'exhausted-reserves'; troops: number }
  | { kind: 'race'; seconds: number }
  | { kind: 'gun-fire'; hits: number }

export interface PhaseSideStart { total: number; field: number; fieldPercent: number; lane: PhaseLane | null; lanePercent: number; midfieldAt: number | null }
export interface PhaseLaneEngagement {
  lane: PhaseLane
  attacker: 'own' | 'enemy' | null
  result: 'success' | 'repelled' | 'contested'
  ownLosses: number
  enemyLosses: number
  advanceMetres: number
  attackerDropPercent: number
  defenderDropPercent: number
  causes: PhaseCause[]
}
export interface PhaseTurningPoint {
  kind: 'swing' | 'sector' | 'artillery' | 'reserve'
  favours: 'own' | 'enemy'
  startSeconds: number
  endSeconds: number
  ownLosses: number
  enemyLosses: number
  shareBefore?: number
  shareAfter?: number
  leadChange?: boolean
  lane?: PhaseLane
  ownTroops?: number
  enemyTroops?: number
  troops?: number
  totalLosses?: number
  causes: PhaseCause[]
}
export interface PhaseFinale {
  seconds: number
  winner: 'own' | 'enemy' | null
  ownTotal: number
  enemyTotal: number
  ownBases: number
  enemyBases: number
  /** Troops within the gun radius of each gun: [own, enemy]. */
  atOwnGun: [number, number]
  atEnemyGun: [number, number]
  approachLane: PhaseLane | null
  loserMainLane: PhaseLane | null
  /** Closest approach (metres) of each side to the opposing gun during the finale. */
  ownClosestMetres: number | null
  enemyClosestMetres: number | null
  interceptionOrders: number
  interceptionTroops: number
  causes: PhaseCause[]
}
export interface BattlePhases {
  revision: 1
  side: Side
  complete: boolean
  start: { seconds: number; contact: boolean; own: PhaseSideStart; enemy: PhaseSideStart; advantage: 'own' | 'enemy' | 'even'; causes: PhaseCause[] }
  opening: { startSeconds: number; endSeconds: number; ownLosses: number; enemyLosses: number; lanes: PhaseLaneEngagement[] } | null
  turningPoints: PhaseTurningPoint[]
  finale: PhaseFinale | null
  /** Russian prose; the report presentation localizes it sentence by sentence. */
  text: { start: string[]; opening: string[]; turningPoints: string[]; finale: string[] }
}

const R = PHASE_RULES
const stamp = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const round = (n: number) => Math.round(Number.isFinite(n) ? n : 0)
const laneOf = (x: number): PhaseLane => x <= 2 ? 0 : x >= 7 ? 2 : 1
const cheb = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))
const field = (p: ReplayForce) => p.kind !== 'base' && p.troops > 0
/** Rows advanced from the side's own baseline; midfield lies at 9.5. */
const progress = (p: { y: number }, side: Side) => side === 'blue' ? 19 - p.y : p.y
const other = (side: Side): Side => side === 'blue' ? 'red' : 'blue'

interface Strength { total: number; field: number; bases: number; lanes: [number, number, number] }
function strength(frame: ReplayFrame, side: Side): Strength {
  const result: Strength = { total: 0, field: 0, bases: 0, lanes: [0, 0, 0] }
  for (const p of frame.forces) {
    if (p.side !== side || p.troops <= 0) continue
    result.total += p.troops
    if (p.kind === 'base') result.bases += p.troops
    else { result.field += p.troops; result.lanes[laneOf(p.x)] += p.troops }
  }
  return result
}
const front = (frame: ReplayFrame, side: Side, lane: PhaseLane) => frame.forces
  .filter(p => p.side === side && field(p) && p.troops >= 3 && laneOf(p.x) === lane)
  .reduce((best, p) => Math.max(best, progress(p, side)), -Infinity)
const gunOf = (frame: ReplayFrame, side: Side) => frame.artillery.find(a => a.side === side)
function nearGun(frame: ReplayFrame, gunSide: Side, troopsSide: Side, radius: number = R.gunRadius): number {
  const gun = gunOf(frame, gunSide)
  if (!gun) return 0
  return frame.forces.filter(p => p.side === troopsSide && field(p) && cheb(p, gun) <= radius).reduce((n, p) => n + p.troops, 0)
}
function closest(frame: ReplayFrame, gunSide: Side, troopsSide: Side): number {
  const gun = gunOf(frame, gunSide)
  if (!gun) return Infinity
  return frame.forces.filter(p => p.side === troopsSide && field(p)).reduce((n, p) => Math.min(n, cheb(p, gun)), Infinity)
}

/** Losses of one side between two frames, split by lane. The exact recorded
 * casualty counter is distributed over observed reductions of stable groups;
 * dispatching a column from a position is movement, not a loss. */
function laneLosses(a: ReplayFrame, b: ReplayFrame, side: Side): [number, number, number] {
  const decrease: [number, number, number] = [0, 0, 0]
  const before = new Map<string, ReplayForce>(), after = new Map<string, ReplayForce>()
  for (const p of a.forces) if (p.side === side && p.id) before.set(p.id, p)
  for (const p of b.forces) if (p.side === side && p.id) after.set(p.id, p)
  for (const [id, p] of before) {
    if (p.troops <= 0) continue
    const next = after.get(id)
    if (next) { decrease[laneOf(p.x)] += Math.max(0, p.troops - next.troops); continue }
    if (p.kind === 'base') continue
    if (p.kind === 'column') {
      if (after.has(`${id}:outpost`)) continue
      const target = { x: p.targetX ?? p.x, y: p.targetY ?? p.y }
      const absorbed = [...after.values()].some(q => q.kind === 'outpost' && (cheb(q, p) <= 1.1 || cheb(q, target) <= 1.1)
        && q.troops >= (before.get(q.id!)?.troops ?? 0) + p.troops * .5)
      if (absorbed) continue
    }
    decrease[laneOf(p.x)] += p.troops
  }
  for (const [id, p] of after) {
    if (before.has(id) || p.troops <= 0) continue
    if (id.endsWith(':outpost') && before.has(id.slice(0, -':outpost'.length))) continue
    const lane = laneOf(p.x)
    decrease[lane] = Math.max(0, decrease[lane] - p.troops)
  }
  const observed = decrease[0] + decrease[1] + decrease[2]
  if (!a.casualties || !b.casualties) return decrease
  const exact = Math.max(0, (b.casualties[side] ?? 0) - (a.casualties[side] ?? 0))
  if (exact <= 0) return [0, 0, 0]
  if (observed <= 0) return [0, 0, 0]
  return decrease.map(d => exact * d / observed) as [number, number, number]
}

/** Deterministic phase analysis from the perspective of `record.side`. */
export function analyzeBattlePhases(recording: ReplayRecording, record: BattleRecord): BattlePhases | null {
  const limit = Math.min(recording.durationSeconds, recording.recoveredFromSeconds ?? Infinity)
  const frames = recording.frames.filter(f => f.seconds <= limit + 1e-6).sort((a, b) => a.seconds - b.seconds)
  if (frames.length < 3) return null
  const own = record.side, enemy = other(own)
  const sideOf = (s: Side): 'own' | 'enemy' => s === own ? 'own' : 'enemy'
  const events = (recording.events ?? []).filter(e => e.seconds <= limit + 1e-6)
  const first = frames[0], last = frames.at(-1)!
  const complete = recording.recoveredFromSeconds == null && first.seconds <= 1 && last.seconds >= record.durationSeconds - 1
  const losses = (f: ReplayFrame, s: Side) => f.casualties?.[s] ?? 0
  const at = (seconds: number): ReplayFrame => {
    let lo = 0, hi = frames.length - 1
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (frames[mid].seconds <= seconds + 1e-6) lo = mid; else hi = mid - 1 }
    return frames[lo]
  }
  const indexAt = (seconds: number) => frames.indexOf(at(seconds))
  // Cumulative lane losses per side, index-aligned with frames.
  const cumulative: Record<Side, [number, number, number][]> = { blue: [[0, 0, 0]], red: [[0, 0, 0]] }
  for (let i = 1; i < frames.length; i++) for (const s of ['blue', 'red'] as const) {
    const step = laneLosses(frames[i - 1], frames[i], s), prev = cumulative[s][i - 1]
    cumulative[s].push([prev[0] + step[0], prev[1] + step[1], prev[2] + step[2]])
  }
  const laneLoss = (s: Side, lane: PhaseLane, from: number, to: number) => cumulative[s][indexAt(to)][lane] - cumulative[s][indexAt(from)][lane]
  const lossBetween = (s: Side, from: number, to: number) => Math.max(0, losses(at(to), s) - losses(at(from), s))
  // Troops killed by each side's gun (engine impact attribution), by lane.
  const impacts = events.filter(e => e.type === 'artillery-impact' && e.targetKind === 'troops' && e.side && (e.amount ?? 0) > 0)
  const artilleryLoss = (shooter: Side, from: number, to: number, lane?: PhaseLane) => impacts
    .filter(e => e.side === shooter && e.seconds > from && e.seconds <= to && (lane === undefined || (e.to && laneOf(e.to.col) === lane)))
    .reduce((n, e) => n + (e.amount ?? 0), 0)

  // ---- Start ----------------------------------------------------------------
  const contactEvent = events.find(e => e.type === 'contact' && e.note === 'Контакт начат')
  const lossFrame = frames.find(f => losses(f, 'blue') + losses(f, 'red') >= R.contactLosses)
  const contactSeconds = Math.min(contactEvent?.seconds ?? Infinity, lossFrame?.seconds ?? Infinity)
  const contact = Number.isFinite(contactSeconds)
  const startSeconds = contact ? contactSeconds : Math.min(last.seconds, first.seconds + 60)
  const startFrame = at(startSeconds)
  const midfield = (s: Side) => frames.find(f => f.seconds <= startSeconds + 1e-6 && f.forces
    .filter(p => p.side === s && field(p) && progress(p, s) >= 10).reduce((n, p) => n + p.troops, 0) >= R.midfieldTroops)?.seconds ?? null
  const startSide = (s: Side): PhaseSideStart => {
    const st = strength(startFrame, s)
    const lane = st.field > 0 ? st.lanes.indexOf(Math.max(...st.lanes)) as PhaseLane : null
    return { total: round(st.total), field: round(st.field), fieldPercent: st.total ? round(st.field / st.total * 100) : 0,
      lane, lanePercent: lane === null || !st.field ? 0 : round(st.lanes[lane] / st.field * 100), midfieldAt: midfield(s) }
  }
  const ownStart = startSide(own), enemyStart = startSide(enemy)
  const startCauses: PhaseCause[] = []
  let startAdvantage: 'own' | 'enemy' | 'even' = 'even'
  const ratio = (ownStart.field + 1) / (enemyStart.field + 1)
  if (ratio >= 1.25 || ratio <= .8) {
    startAdvantage = ratio > 1 ? 'own' : 'enemy'
    const [a, b] = startAdvantage === 'own' ? [ownStart, enemyStart] : [enemyStart, ownStart]
    startCauses.push({ kind: 'mass', own: a.field, other: b.field })
  }
  const tempo = (ownStart.midfieldAt ?? Infinity) - (enemyStart.midfieldAt ?? Infinity)
  const tempoSide = Number.isFinite(tempo) ? (tempo <= -10 ? 'own' : tempo >= 10 ? 'enemy' : null)
    : ownStart.midfieldAt !== null ? 'own' : enemyStart.midfieldAt !== null ? 'enemy' : null
  if (tempoSide && (startAdvantage === 'even' || startAdvantage === tempoSide)) {
    startAdvantage = tempoSide
    const lead = Number.isFinite(tempo) ? Math.abs(tempo) : Math.max(0, startSeconds - (tempoSide === 'own' ? ownStart.midfieldAt! : enemyStart.midfieldAt!))
    if (lead >= 1) startCauses.push({ kind: 'tempo', seconds: round(lead) })
  }
  const concentrated = (s: PhaseSideStart) => s.lane !== null && s.field >= 10 && s.lanePercent >= 60 ? s.lanePercent : 0
  const concentration = concentrated(ownStart) - concentrated(enemyStart)
  if (Math.abs(concentration) >= 20) {
    const side = concentration > 0 ? 'own' : 'enemy', s = side === 'own' ? ownStart : enemyStart
    if (startAdvantage === 'even' || startAdvantage === side) {
      startAdvantage = side
      startCauses.push({ kind: 'concentration', percent: s.lanePercent, lane: s.lane! })
    }
  }

  // ---- Finale window (needed to bound the other phases) --------------------
  const winnerSide: Side | null = record.outcome === 'victory' ? own : record.outcome === 'defeat' ? enemy : null
  let finaleSeconds: number | null = null
  if (record.outcome !== 'abandoned') {
    if (winnerSide) {
      const loser = other(winnerSide)
      let candidate: number | null = null
      for (let i = frames.length - 1; i >= 0; i--) {
        const f = frames[i]
        if (nearGun(f, loser, winnerSide) >= R.gunAttackers) { candidate = f.seconds; continue }
        if ((candidate ?? last.seconds) - f.seconds > R.finaleGapSeconds) break
      }
      finaleSeconds = candidate
    }
    if (finaleSeconds === null) finaleSeconds = Math.max(first.seconds, last.seconds - R.finaleFallbackSeconds)
  }

  // ---- Opening engagement ---------------------------------------------------
  let opening: BattlePhases['opening'] = null
  const openingEnd = contact ? Math.min(contactSeconds + R.openingSeconds, Math.max(contactSeconds, finaleSeconds ?? last.seconds), last.seconds) : contactSeconds
  if (contact && openingEnd - contactSeconds >= 10) {
    const window = frames.filter(f => f.seconds >= contactSeconds - 1e-6 && f.seconds <= openingEnd + 1e-6)
    const lanes: PhaseLaneEngagement[] = []
    for (const lane of [0, 1, 2] as const) {
      const lossOwn = laneLoss(own, lane, contactSeconds, openingEnd), lossEnemy = laneLoss(enemy, lane, contactSeconds, openingEnd)
      if (lossOwn + lossEnemy < R.laneMinLosses) continue
      const presence = (s: Side) => window.map(f => strength(f, s).lanes[lane])
      const pOwn = presence(own), pEnemy = presence(enemy)
      const peakFront = (s: Side) => window.reduce((n, f) => Math.max(n, front(f, s, lane)), -Infinity)
      const depth = { own: peakFront(own) - 9.5, enemy: peakFront(enemy) - 9.5 }
      const advance = (s: Side) => {
        const a = front(window[0], s, lane), b = front(window.at(-1)!, s, lane)
        return Number.isFinite(a) && Number.isFinite(b) ? b - a : Number.isFinite(b) ? 0 : -Infinity
      }
      let attacker: 'own' | 'enemy' | null = null
      if (depth.own > 0 || depth.enemy > 0) attacker = depth.own >= depth.enemy ? 'own' : 'enemy'
      else if (Math.max(advance(own), advance(enemy)) >= 1) attacker = advance(own) >= advance(enemy) ? 'own' : 'enemy'
      const engagement: PhaseLaneEngagement = { lane, attacker, result: 'contested', ownLosses: round(lossOwn), enemyLosses: round(lossEnemy), advanceMetres: 0, attackerDropPercent: 0, defenderDropPercent: 0, causes: [] }
      if (attacker) {
        const aSide = attacker === 'own' ? own : enemy, dSide = other(aSide)
        const pA = attacker === 'own' ? pOwn : pEnemy, pD = attacker === 'own' ? pEnemy : pOwn
        const lossA = attacker === 'own' ? lossOwn : lossEnemy, lossD = attacker === 'own' ? lossEnemy : lossOwn
        const moved = advance(aSide)
        const peakA = Math.max(...pA), endA = pA.at(-1)!
        if (lossA <= lossD * R.attackLossRatio + 1 && (moved >= R.attackAdvanceRows || (pD[0] > 0 && pD.at(-1)! <= pD[0] * .5))) engagement.result = 'success'
        else if (lossA > lossD * R.attackLossRatio && endA <= peakA * .6) engagement.result = 'repelled'
        engagement.advanceMetres = Math.max(0, round(moved * R.cellMetres))
        engagement.attackerDropPercent = peakA > 0 ? round((1 - endA / peakA) * 100) : 0
        engagement.defenderDropPercent = pD[0] > 0 ? Math.max(0, round((1 - pD.at(-1)! / pD[0]) * 100)) : 0
        if (engagement.result !== 'contested') {
          const winner = engagement.result === 'success' ? aSide : dSide
          const pW = winner === own ? pOwn : pEnemy, pL = winner === own ? pEnemy : pOwn
          const avg = (values: number[]) => values.reduce((n, v) => n + v, 0) / Math.max(1, values.length)
          const lossL = winner === own ? lossEnemy : lossOwn
          if (avg(pW) >= Math.max(3, avg(pL) * R.localSuperiority)) engagement.causes.push({ kind: 'local-superiority', own: round(avg(pW)), other: round(avg(pL)) })
          const fire = artilleryLoss(winner, contactSeconds, openingEnd, lane)
          if (fire >= 3 && fire >= lossL * R.artilleryShare) engagement.causes.push({ kind: 'artillery', troops: round(fire) })
          if (winner === dSide) {
            const mid = window[Math.floor(window.length / 2)]
            const defenders = mid.forces.filter(p => p.side === winner && field(p) && laneOf(p.x) === lane)
            const weight = defenders.reduce((n, p) => n + p.troops, 0)
            const multiplier = weight ? defenders.reduce((n, p) => n + p.troops * getDirectDamageTakenMultiplier(recording.mapId, p.x, p.y), 0) / weight : 1
            if (multiplier <= R.coverMultiplier) engagement.causes.push({ kind: 'cover', percent: round((1 - multiplier) * 100) })
          } else if (pD[0] <= 5) engagement.causes.push({ kind: 'weak-cover', troops: round(pD[0]) })
          const arrived = events.filter(e => e.side === winner && e.seconds >= contactSeconds && e.seconds <= openingEnd && e.to && laneOf(e.to.col) === lane
            && (e.type === 'merge' || e.type === 'arrival')).reduce((n, e) => {
            if (e.type === 'merge') return n + (e.amount ?? 0)
            const joined = at(e.seconds).forces.find(p => p.id === (e.targetId ?? e.entityId))
            return n + (joined?.troops ?? 0)
          }, 0)
          if (arrived >= R.reinforcementTroops && arrived >= pW[0] * R.reinforcementShare) engagement.causes.push({ kind: 'reinforcement', troops: round(arrived) })
          engagement.causes = engagement.causes.slice(0, 2)
        }
      }
      lanes.push(engagement)
    }
    opening = { startSeconds: contactSeconds, endSeconds: openingEnd, ownLosses: round(lossBetween(own, contactSeconds, openingEnd)), enemyLosses: round(lossBetween(enemy, contactSeconds, openingEnd)), lanes }
  }

  // ---- Turning points -------------------------------------------------------
  const turningPoints: PhaseTurningPoint[] = []
  const tpFrom = opening ? opening.endSeconds : contact ? contactSeconds : last.seconds
  const tpTo = last.seconds
  if (tpTo - tpFrom >= R.swingMinSeconds) {
    const grid: { seconds: number; frame: ReplayFrame; own: Strength; enemy: Strength }[] = []
    for (let t = tpFrom; t <= tpTo + 1e-6; t += 2) { const f = at(t); grid.push({ seconds: t, frame: f, own: strength(f, own), enemy: strength(f, enemy) }) }
    if (grid.at(-1)!.seconds < tpTo) { const f = at(tpTo); grid.push({ seconds: tpTo, frame: f, own: strength(f, own), enemy: strength(f, enemy) }) }
    const share = (g: typeof grid[number]) => g.own.total + g.enemy.total ? g.own.total / (g.own.total + g.enemy.total) : .5
    const lead = (g: typeof grid[number]) => {
      const d = g.own.total - g.enemy.total, band = Math.max(R.leadDeadband, (g.own.total + g.enemy.total) * R.leadDeadbandShare)
      return d > band ? 1 : d < -band ? -1 : 0
    }
    const candidates: PhaseTurningPoint[] = []
    // Force-share swings backed by a won loss exchange.
    for (let i = 0; i < grid.length; i++) {
      let best: { j: number; delta: number } | null = null
      for (let j = i + 1; j < grid.length && grid[j].seconds - grid[i].seconds <= R.swingWindowSeconds; j++) {
        if (grid[j].seconds - grid[i].seconds < R.swingMinSeconds) continue
        const delta = share(grid[j]) - share(grid[i])
        if (!best || Math.abs(delta) > Math.abs(best.delta)) best = { j, delta }
      }
      if (!best || Math.abs(best.delta) < R.swingShare) continue
      const a = grid[i], b = grid[best.j]
      const lossOwn = lossBetween(own, a.seconds, b.seconds), lossEnemy = lossBetween(enemy, a.seconds, b.seconds)
      const favours = best.delta > 0 ? 'own' : 'enemy'
      const exchange = favours === 'own' ? lossEnemy - lossOwn : lossOwn - lossEnemy
      if (exchange < R.swingMinExchange) continue
      const after = grid.filter(g => g.seconds >= b.seconds && g.seconds <= b.seconds + R.persistSeconds)
      const before = lead(a), now = lead(b)
      const leadChange = now !== 0 && now !== before && after.every(g => lead(g) === now) && b.seconds + R.persistSeconds <= tpTo + 2
      candidates.push({ kind: 'swing', favours, startSeconds: a.seconds, endSeconds: b.seconds, ownLosses: round(lossOwn), enemyLosses: round(lossEnemy),
        shareBefore: round(share(a) * 100), shareAfter: round(share(b) * 100), leadChange, causes: [] })
    }
    // Lane control changing hands and staying there.
    const control = (g: typeof grid[number], lane: PhaseLane): 1 | -1 | 0 => {
      const o = g.own.lanes[lane], e = g.enemy.lanes[lane]
      return o >= R.sectorTroops && o >= e * R.sectorRatio ? 1 : e >= R.sectorTroops && e >= o * R.sectorRatio ? -1 : 0
    }
    for (const lane of [0, 1, 2] as const) {
      let holder: 1 | -1 | 0 = 0
      for (let i = 0; i < grid.length; i++) {
        const c = control(grid[i], lane)
        if (c === 0 || c === holder) continue
        const persists = grid.filter(g => g.seconds >= grid[i].seconds && g.seconds <= grid[i].seconds + R.persistSeconds).every(g => control(g, lane) === c)
          && grid[i].seconds + R.persistSeconds <= tpTo + 2
        if (!persists) continue
        if (holder !== 0) {
          const from = Math.max(tpFrom, grid[i].seconds - 20)
          candidates.push({ kind: 'sector', favours: c === 1 ? 'own' : 'enemy', startSeconds: from, endSeconds: grid[i].seconds, lane,
            ownLosses: round(lossBetween(own, from, grid[i].seconds)), enemyLosses: round(lossBetween(enemy, from, grid[i].seconds)),
            ownTroops: round(grid[i].own.lanes[lane]), enemyTroops: round(grid[i].enemy.lanes[lane]), causes: [] })
        }
        holder = c
      }
    }
    // A window in which one gun inflicted a large share of the opponent's losses.
    for (const shooter of [own, enemy]) {
      let best: PhaseTurningPoint | null = null
      for (const g of grid) {
        const end = g.seconds + R.artilleryWindowSeconds
        if (end > tpTo + 1e-6) break
        const fire = artilleryLoss(shooter, g.seconds, end), total = lossBetween(other(shooter), g.seconds, end)
        if (fire < R.artilleryTroops || fire < total * R.artilleryLossShare) continue
        if (!best || fire > (best.troops ?? 0)) best = { kind: 'artillery', favours: sideOf(shooter), startSeconds: g.seconds, endSeconds: end, troops: round(fire), totalLosses: round(total),
          ownLosses: round(lossBetween(own, g.seconds, end)), enemyLosses: round(lossBetween(enemy, g.seconds, end)), causes: [] }
      }
      if (best) candidates.push(best)
    }
    // Reserve commitment: bases emptied into the field, not lost.
    for (const s of [own, enemy]) {
      for (let i = 0; i < grid.length; i++) {
        const a = grid[i], b = grid.find(g => g.seconds >= a.seconds + R.reserveWindowSeconds)
        if (!b) break
        const baseA = (s === own ? a.own : a.enemy).bases, baseB = (s === own ? b.own : b.enemy).bases
        const moved = baseA - baseB - lossBetween(s, a.seconds, b.seconds)
        if (moved < Math.max(R.reserveTroops, baseA * R.reserveShare)) continue
        const effectEnd = Math.min(tpTo, b.seconds + R.reserveEffectSeconds)
        const ownL = lossBetween(own, b.seconds, effectEnd), enemyL = lossBetween(enemy, b.seconds, effectEnd)
        const favourable = s === own ? enemyL > ownL : ownL > enemyL
        if (favourable) candidates.push({ kind: 'reserve', favours: sideOf(s), startSeconds: a.seconds, endSeconds: effectEnd, troops: round(moved), ownLosses: round(ownL), enemyLosses: round(enemyL), causes: [] })
        i = grid.indexOf(b)
      }
    }
    // Causes of each swing: the lane where the loser bled, artillery and reserves.
    for (const tp of candidates.filter(c => c.kind === 'swing')) {
      const gainer = tp.favours === 'own' ? own : enemy, loser = other(gainer)
      const lane = ([0, 1, 2] as const).reduce((m, l) => laneLoss(loser, l, tp.startSeconds, tp.endSeconds) > laneLoss(loser, m, tp.startSeconds, tp.endSeconds) ? l : m, 0 as PhaseLane)
      const window = frames.filter(f => f.seconds >= tp.startSeconds && f.seconds <= tp.endSeconds)
      const avg = (s: Side) => window.reduce((n, f) => n + strength(f, s).lanes[lane], 0) / Math.max(1, window.length)
      if (avg(gainer) >= Math.max(3, avg(loser) * R.localSuperiority)) tp.causes.push({ kind: 'local-superiority', own: round(avg(gainer)), other: round(avg(loser)), lane })
      const fire = artilleryLoss(gainer, tp.startSeconds, tp.endSeconds)
      const loserLoss = loser === own ? tp.ownLosses : tp.enemyLosses
      if (fire >= 3 && fire >= loserLoss * R.artilleryShare) tp.causes.push({ kind: 'artillery', troops: round(fire) })
      const reserve = candidates.find(c => c.kind === 'reserve' && c.favours === tp.favours && c.startSeconds <= tp.endSeconds && c.startSeconds >= tp.startSeconds - R.reserveWindowSeconds)
      if (reserve) tp.causes.push({ kind: 'reserve', troops: reserve.troops! })
      tp.causes = tp.causes.slice(0, 2)
    }
    const score = (tp: PhaseTurningPoint) => tp.kind === 'swing' ? Math.abs((tp.shareAfter ?? 0) - (tp.shareBefore ?? 0)) * 3 + Math.abs(tp.ownLosses - tp.enemyLosses) + (tp.leadChange ? 20 : 0)
      : tp.kind === 'sector' ? 25 + (tp.ownTroops ?? 0) / 4 + (tp.enemyTroops ?? 0) / 4 : tp.kind === 'artillery' ? (tp.troops ?? 0) * 1.5 : (tp.troops ?? 0) / 2 + 10
    // Equal evidence: the shortest interval locates the turn most precisely.
    for (const tp of candidates.sort((a, b) => score(b) - score(a) || (a.endSeconds - a.startSeconds) - (b.endSeconds - b.startSeconds) || a.startSeconds - b.startSeconds)) {
      if (turningPoints.length >= R.maxTurningPoints) break
      // One turning point per interval: overlapping detections of the same kind describe one swing.
      if (turningPoints.some(p => p.kind === tp.kind && p.lane === tp.lane && p.startSeconds < tp.endSeconds && tp.startSeconds < p.endSeconds)) continue
      if (tp.kind === 'reserve' && turningPoints.some(p => p.kind === 'swing' && p.causes.some(c => c.kind === 'reserve') && p.startSeconds < tp.endSeconds && tp.startSeconds < p.endSeconds)) continue
      turningPoints.push(tp)
    }
    turningPoints.sort((a, b) => a.startSeconds - b.startSeconds)
  }

  // ---- Finale ---------------------------------------------------------------
  let finale: PhaseFinale | null = null
  if (finaleSeconds !== null) {
    const f = at(finaleSeconds)
    const so = strength(f, own), se = strength(f, enemy)
    const winner = winnerSide ? sideOf(winnerSide) : null
    const span = frames.filter(x => x.seconds >= finaleSeconds! - 1e-6)
    const minDistance = (gunSide: Side, troops: Side) => span.reduce((n, x) => Math.min(n, closest(x, gunSide, troops)), Infinity)
    const metres = (cells: number) => Number.isFinite(cells) ? round(cells * R.cellMetres) : null
    const result: PhaseFinale = {
      seconds: round(f.seconds), winner, ownTotal: round(so.total), enemyTotal: round(se.total), ownBases: round(so.bases), enemyBases: round(se.bases),
      atOwnGun: [round(nearGun(f, own, own)), round(nearGun(f, own, enemy))], atEnemyGun: [round(nearGun(f, enemy, own)), round(nearGun(f, enemy, enemy))],
      approachLane: null, loserMainLane: null, ownClosestMetres: metres(minDistance(enemy, own)), enemyClosestMetres: metres(minDistance(own, enemy)),
      interceptionOrders: 0, interceptionTroops: 0, causes: [],
    }
    if (winnerSide) {
      const loser = other(winnerSide), lStrength = loser === own ? so : se
      const gun = gunOf(f, loser)
      if (gun) {
        const attackers = f.forces.filter(p => p.side === winnerSide && field(p) && cheb(p, gun) <= R.gunRadius)
        if (attackers.length) {
          const lanes = [0, 0, 0]
          for (const p of attackers) lanes[laneOf(p.x)] += p.troops
          result.approachLane = lanes.indexOf(Math.max(...lanes)) as PhaseLane
        }
      }
      if (lStrength.field > 0) result.loserMainLane = lStrength.lanes.indexOf(Math.max(...lStrength.lanes)) as PhaseLane
      // Interception: the loser's orders into its own gun area during the finale.
      const orders = events.filter(e => e.type === 'command' && e.side === loser && e.accepted !== false && e.to && e.seconds >= finaleSeconds!)
        .filter(e => { const g = gunOf(at(e.seconds), loser); return !!g && cheb({ x: e.to!.col, y: e.to!.row }, g) <= 3 })
      result.interceptionOrders = orders.length
      result.interceptionTroops = round(orders.reduce((n, e) => {
        const source = e.from && at(e.seconds).forces.find(p => p.side === loser && Math.round(p.x) === e.from!.col && Math.round(p.y) === e.from!.row)
        return n + (source ? source.troops * (e.percentage ?? 100) / 100 : 0)
      }, 0))
      const peakAttack = span.reduce((n, x) => Math.max(n, nearGun(x, loser, winnerSide)), 0)
      const defenders = nearGun(f, loser, loser)
      if (record.reason === 'destroyed') {
        // Shell impacts on the gun; ground-raid damage also lowers its HP but is not fire.
        const hits = events.filter(e => e.type === 'artillery-impact' && e.side === winnerSide && e.targetKind === 'artillery' && (e.amount ?? 0) > 0).length
        if (hits) result.causes.push({ kind: 'gun-fire', hits })
      }
      if (peakAttack >= 5 && defenders < 3) result.causes.push({ kind: 'gun-uncovered', troops: round(defenders) })
      else if (peakAttack >= 5 && peakAttack >= defenders * 2) result.causes.push({ kind: 'gun-superiority', own: round(peakAttack), other: round(defenders) })
      const forward = lStrength.field ? f.forces.filter(p => p.side === loser && field(p) && progress(p, loser) >= 10).reduce((n, p) => n + p.troops, 0) / lStrength.field : 0
      if (lStrength.field >= 10 && forward >= .5) result.causes.push({ kind: 'overextended', percent: round(forward * 100) })
      const reach = (gunSide: Side, troops: Side) => span.find(x => closest(x, gunSide, troops) <= 2)?.seconds ?? null
      const winnerReach = reach(loser, winnerSide), loserReach = reach(winnerSide, loser)
      if (winnerReach !== null && loserReach !== null && loserReach - winnerReach >= 1) result.causes.push({ kind: 'race', seconds: round(loserReach - winnerReach) })
      const baseStart = strength(first, loser).bases
      if (baseStart > 0 && lStrength.bases <= Math.max(5, baseStart * .1)) result.causes.push({ kind: 'exhausted-reserves', troops: round(lStrength.bases) })
      result.causes = result.causes.slice(0, 2)
    }
    finale = result
  }

  const phases: BattlePhases = {
    revision: 1, side: own, complete,
    start: { seconds: Math.round(startSeconds * 10) / 10, contact, own: ownStart, enemy: enemyStart, advantage: startAdvantage, causes: startCauses.slice(0, 2) },
    opening, turningPoints, finale, text: { start: [], opening: [], turningPoints: [], finale: [] },
  }
  phases.text = battlePhaseText(phases, record)
  return phases
}

// ---- Presentation (Russian source; catalog rows translate each sentence) ----
const LANE_AT = ['на левом фланге', 'в центре', 'на правом фланге'] as const
const LANE_OVER = ['над левым флангом', 'над центром', 'над правым флангом'] as const
/** Dative cause phrases, used after «благодаря». */
function causeText(c: PhaseCause): string {
  switch (c.kind) {
    case 'mass': return `большему числу сил в поле (${c.own} против ${c.other})`
    case 'tempo': return `более быстрому выходу к середине поля (на ${c.seconds} с раньше)`
    case 'concentration': return `сосредоточению ${c.percent}% полевых сил ${LANE_AT[c.lane]}`
    case 'local-superiority': return c.lane === undefined ? `местному перевесу (${c.own} против ${c.other})` : `местному перевесу ${LANE_AT[c.lane]} (${c.own} против ${c.other})`
    case 'artillery': return `огню артиллерии (потери от него — ${c.troops})`
    case 'cover': return `укрытию на позициях (защита от прямого огня ${c.percent}%)`
    case 'reinforcement': return `своевременному подкреплению (прибыло: ${c.troops})`
    case 'weak-cover': return `слабому прикрытию участка (в обороне было лишь ${c.troops})`
    case 'reserve': return `вводу резерва (из баз выдвинуто: ${c.troops})`
    case 'gun-superiority': return `местному перевесу у орудия (${c.own} против ${c.other})`
    case 'gun-uncovered': return `отсутствию прикрытия у орудия (защитников: ${c.troops})`
    case 'overextended': return `выносу основных сил проигравшей стороны вперёд (${c.percent}% её полевых сил на чужой половине)`
    case 'exhausted-reserves': return `исчерпанным резервам проигравшей стороны (на базах: ${c.troops})`
    case 'race': return `более быстрому выходу к орудию (на ${c.seconds} с раньше)`
    case 'gun-fire': return `огню артиллерии по орудию (попаданий: ${c.hits})`
  }
}
const thanks = (causes: PhaseCause[]) => causes.length >= 2 ? `благодаря ${causeText(causes[0])} и ${causeText(causes[1])}` : `благодаря ${causeText(causes[0])}`

export function battlePhaseText(p: BattlePhases, record: Pick<BattleRecord, 'outcome'>): BattlePhases['text'] {
  const start: string[] = [], opening: string[] = [], turning: string[] = [], finale: string[] = []
  const s = p.start
  start.push(s.contact
    ? `До первого контакта в ${stamp(s.seconds)} в поле было выведено: у вас — ${s.own.field} (${s.own.fieldPercent}% сил), у противника — ${s.enemy.field} (${s.enemy.fieldPercent}%).`
    : `Наземного контакта в записи не было; к ${stamp(s.seconds)} в поле было выведено: у вас — ${s.own.field}, у противника — ${s.enemy.field}.`)
  if (s.own.lane !== null && s.enemy.lane !== null) start.push(`Основные полевые силы вы сосредоточили ${LANE_AT[s.own.lane]} (${s.own.lanePercent}%), противник — ${LANE_AT[s.enemy.lane]} (${s.enemy.lanePercent}%).`)
  if (s.own.midfieldAt !== null && s.enemy.midfieldAt !== null) start.push(`За середину поля ваши группы вышли в ${stamp(s.own.midfieldAt)}, группы противника — в ${stamp(s.enemy.midfieldAt)}.`)
  else if (s.own.midfieldAt !== null) start.push(`За середину поля ваши группы вышли в ${stamp(s.own.midfieldAt)}; группы противника до контакта туда не выходили.`)
  else if (s.enemy.midfieldAt !== null) start.push(`Группы противника вышли за середину поля в ${stamp(s.enemy.midfieldAt)}; ваши группы до контакта туда не выходили.`)
  if (s.advantage === 'even' || !s.causes.length) start.push('Старт прошёл без явного преимущества: силы в поле и темп выхода к середине поля были близки.')
  else start.push(`${s.advantage === 'own' ? 'Преимущество на старте получили вы' : 'Преимущество на старте получил противник'} ${thanks(s.causes)}.`)

  if (!p.opening) opening.push(s.contact ? 'Первое столкновение сразу перешло в финал; отдельной фазы встречного боя в записи нет.' : 'Столкновения наземных сил в записи не было.')
  else {
    const o = p.opening
    opening.push(`Первое столкновение, ${stamp(o.startSeconds)}–${stamp(o.endSeconds)}: вы потеряли ${o.ownLosses}, противник — ${o.enemyLosses}.`)
    for (const lane of o.lanes) {
      const where = LANE_AT[lane.lane]
      const advanced = lane.advanceMetres >= PHASE_RULES.attackAdvanceRows * PHASE_RULES.cellMetres
      if (lane.result === 'success' && lane.attacker === 'own') opening.push(advanced
        ? `Ваша атака ${where} удалась: передний край продвинулся на ${lane.advanceMetres} м, ваши потери — ${lane.ownLosses}, потери противника — ${lane.enemyLosses}.`
        : `Ваша атака ${where} удалась: оборона противника на участке сократилась на ${lane.defenderDropPercent}%, ваши потери — ${lane.ownLosses}, потери противника — ${lane.enemyLosses}.`)
      else if (lane.result === 'success') opening.push(advanced
        ? `Атака противника ${where} удалась: его передний край продвинулся на ${lane.advanceMetres} м, ваши потери — ${lane.ownLosses}, потери противника — ${lane.enemyLosses}.`
        : `Атака противника ${where} удалась: ваша оборона на участке сократилась на ${lane.defenderDropPercent}%, ваши потери — ${lane.ownLosses}, потери противника — ${lane.enemyLosses}.`)
      else if (lane.result === 'repelled' && lane.attacker === 'own') opening.push(`Ваша атака ${where} отбита: ударная группа сократилась на ${lane.attackerDropPercent}%, ваши потери — ${lane.ownLosses}, потери противника — ${lane.enemyLosses}.`)
      else if (lane.result === 'repelled') opening.push(`Атака противника ${where} отбита: его ударная группа сократилась на ${lane.attackerDropPercent}%, ваши потери — ${lane.ownLosses}, потери противника — ${lane.enemyLosses}.`)
      else opening.push(`Встречный бой ${where} не дал перевеса: ваши потери — ${lane.ownLosses}, потери противника — ${lane.enemyLosses}.`)
      if (lane.result === 'contested') continue
      if (lane.causes.length) {
        const defended = lane.result === 'repelled'
        const winnerOwn = (lane.result === 'success') === (lane.attacker === 'own')
        opening.push(defended
          ? `${winnerOwn ? 'Ваша оборона устояла' : 'Оборона противника устояла'} ${thanks(lane.causes)}.`
          : `Это удалось ${thanks(lane.causes)}.`)
      } else opening.push('Перевеса в силах, огня артиллерии, укрытия или подкреплений выше порогов разбора здесь не зафиксировано; результат определил размен в ближнем бою.')
    }
    if (!o.lanes.length) opening.push('Потери распределились без выраженного участка: ни на одном направлении размен не превысил порог разбора.')
  }

  if (!p.turningPoints.length) turning.push(p.opening || s.contact
    ? `Существенных переломов не зафиксировано: соотношение сил не менялось на ${Math.round(PHASE_RULES.swingShare * 100)} пунктов и более с выигрышем размена, контроль направлений не переходил.`
    : 'Переломов не было: стороны не вступали в бой.')
  for (const tp of p.turningPoints) {
    const range = `${stamp(tp.startSeconds)}–${stamp(tp.endSeconds)}`
    const ownFavour = tp.favours === 'own'
    if (tp.kind === 'swing') {
      turning.push(ownFavour
        ? `В ${range} соотношение сил изменилось в вашу пользу: ваша доля выросла с ${tp.shareBefore}% до ${tp.shareAfter}%, ваши потери — ${tp.ownLosses}, потери противника — ${tp.enemyLosses}.`
        : `В ${range} соотношение сил изменилось в пользу противника: ваша доля снизилась с ${tp.shareBefore}% до ${tp.shareAfter}%, ваши потери — ${tp.ownLosses}, потери противника — ${tp.enemyLosses}.`)
      if (tp.leadChange) turning.push(ownFavour ? 'Перевес в общей численности перешёл к вам.' : 'Перевес в общей численности перешёл к противнику.')
      turning.push(tp.causes.length ? `Перелом произошёл ${thanks(tp.causes)}.` : 'Перелом сложился из размена в ближнем бою без выраженного местного перевеса, огня артиллерии или ввода резерва.')
    } else if (tp.kind === 'sector') {
      turning.push(ownFavour
        ? `В ${stamp(tp.endSeconds)} контроль ${LANE_OVER[tp.lane!]} перешёл к вам: ваши силы там — ${tp.ownTroops}, силы противника — ${tp.enemyTroops}.`
        : `В ${stamp(tp.endSeconds)} контроль ${LANE_OVER[tp.lane!]} перешёл к противнику: его силы там — ${tp.enemyTroops}, ваши — ${tp.ownTroops}.`)
    } else if (tp.kind === 'artillery') {
      turning.push(ownFavour
        ? `В ${range} решающим был огонь вашей артиллерии: потери противника от него — ${tp.troops} из ${tp.totalLosses} за этот период.`
        : `В ${range} решающим был огонь артиллерии противника: ваши потери от него — ${tp.troops} из ${tp.totalLosses} за этот период.`)
    } else {
      turning.push(ownFavour ? `В ${stamp(tp.startSeconds)} вы ввели резерв: из баз в поле выдвинуто ${tp.troops}.` : `В ${stamp(tp.startSeconds)} противник ввёл резерв: из баз в поле выдвинуто ${tp.troops}.`)
      turning.push(`До ${stamp(tp.endSeconds)} ваши потери — ${tp.ownLosses}, потери противника — ${tp.enemyLosses}.`)
    }
  }

  const f = p.finale
  if (!f || record.outcome === 'abandoned') finale.push('Бой прекращён до финала; оценка финала не проводится.')
  else {
    finale.push(`К финалу, в ${stamp(f.seconds)}, общая численность составляла ${f.ownTotal} у вас и ${f.enemyTotal} у противника, из них на базах — ${f.ownBases} и ${f.enemyBases}.`)
    const radius = PHASE_RULES.gunRadius * PHASE_RULES.cellMetres
    finale.push(`В радиусе ${radius} м от вашего орудия: ваших сил — ${f.atOwnGun[0]}, сил противника — ${f.atOwnGun[1]}.`)
    finale.push(`В радиусе ${radius} м от орудия противника: его сил — ${f.atEnemyGun[1]}, ваших — ${f.atEnemyGun[0]}.`)
    if (f.winner && f.approachLane !== null) {
      const own = f.winner === 'own'
      const differs = f.loserMainLane !== null && f.loserMainLane !== f.approachLane
      finale.push(own
        ? differs ? `Вы вышли к орудию противника ${LANE_AT[f.approachLane]}, пока его основные полевые силы находились ${LANE_AT[f.loserMainLane!]}.` : `Вы вышли к орудию противника ${LANE_AT[f.approachLane]}, на направлении его основных полевых сил.`
        : differs ? `Противник вышел к вашему орудию ${LANE_AT[f.approachLane]}, пока ваши основные полевые силы находились ${LANE_AT[f.loserMainLane!]}.` : `Противник вышел к вашему орудию ${LANE_AT[f.approachLane]}, на направлении ваших основных полевых сил.`)
    }
    if (f.ownClosestMetres !== null && f.enemyClosestMetres !== null && Math.max(f.ownClosestMetres, f.enemyClosestMetres) <= radius)
      finale.push(`Финал стал встречной гонкой к орудиям: ваши группы подошли к орудию противника на ${f.ownClosestMetres} м, группы противника к вашему — на ${f.enemyClosestMetres} м.`)
    if (f.winner) {
      const loserOwn = f.winner === 'enemy'
      finale.push(f.interceptionOrders
        ? loserOwn ? `Для перехвата у своего орудия вы отдали приказов: ${f.interceptionOrders}, направлено сил: ${f.interceptionTroops}.` : `Для перехвата у своего орудия противник отдал приказов: ${f.interceptionOrders}, направлено сил: ${f.interceptionTroops}.`
        : loserOwn ? 'Приказов на перехват у вашего орудия в финале не было.' : 'Приказов противника на перехват у его орудия в финале не было.')
      finale.push(f.causes.length
        ? `${f.winner === 'own' ? 'Финал выиграли вы' : 'Финал выиграл противник'} ${thanks(f.causes)}.`
        : f.winner === 'own' ? 'Победа досталась вам; выраженного перевеса у орудия, выноса сил противника или исчерпания его резервов по записи не установлено.' : 'Победа досталась противнику; выраженного перевеса у орудия, выноса ваших сил или исчерпания ваших резервов по записи не установлено.')
    } else finale.push('Ни одна из сторон не создала у орудия противника перевеса, достаточного для победы.')
  }
  return { start, opening, turningPoints: turning, finale }
}
