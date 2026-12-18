/** Finale awareness (finaleRules:1): the battle ends only with the capture or
 * destruction of a gun, so once either gun is within reach the battalion runs
 * an explicit race. The model reads only this seat's facts: own forces, the
 * currently confirmed enemy contacts and the enemy gun position permitted by
 * the visibility rules. It never changes simulation rules; every effect still
 * comes from ordinary orders, travel and engine combat. */
import {CONFIG} from './config'
import {troopsToTier} from './unit-tier'

/** Controllers without this marker (saved battles, academy, championship and
 * brigade controllers) keep their historical decisions. */
export const FINALE_RULES = 1 as const
/** A race only matters when one side can finish within this horizon. */
export const FINALE_HORIZON_SECONDS = 40
/** An enemy group this close to our gun (Chebyshev cells) is a race threat. */
export const FINALE_THREAT_RANGE = 6
/** Minimum time before a chosen mode may be changed. */
export const FINALE_DWELL_SECONDS = 6
/** Enter the press only with a clear lead; keep pressing until clearly behind. */
export const PRESS_ENTER_RATIO = .95
export const PRESS_KEEP_RATIO = 1.35
/** Share of the raid strength an interceptor needs to stop it in contact. */
export const INTERCEPT_STRENGTH = .6
/** Troops per second a capable interceptor removes from a raid in contact
 * (ordinary ground fire plus the gun guard, measured on the training map).
 * Capture continues during that fight, so arriving before the capture ends is
 * not enough: the raid must be broken before it. */
export const FINALE_KILL_RATE = 3
const GUN_HP = 9

export type FinaleMode = 'press' | 'intercept' | 'hold'
export interface FinaleMemory {
  mode: FinaleMode
  /** When the current mode was chosen. */
  since: number
  /** Last decision that saw an active race. */
  at: number
  /** Estimated seconds to our capture of the enemy gun / loss of our gun. */
  win: number | null
  loss: number | null
}

type Cell = { x: number; y: number }
export type FinaleForce = Cell & { id: string; troops: number }
export type FinaleSource = FinaleForce & { free: number }
export interface FinaleColumn { x: number; y: number; tx: number; ty: number; troops: number }
export interface FinaleInput {
  time: number
  gun: Cell & { hp: number }
  /** Known enemy gun (visible or a confirmed recent report), otherwise undefined. */
  enemyGun?: Cell & { hp?: number }
  /** Current confirmed enemy contacts only: never remembered or hidden ones. */
  contacts: FinaleForce[]
  /** Own stationary positions that may legally receive an order. */
  sources: FinaleSource[]
  /** Own positions of any kind (for containment and capture in progress). */
  own: FinaleForce[]
  columns: FinaleColumn[]
  /** Seconds to march from a source to a cell; Infinity without a legal route. */
  route: (source: FinaleSource, to: Cell, stopAdjacent: boolean) => number
  /** Seconds for a known enemy group to close to contact range. */
  approach: (enemy: FinaleForce, to: Cell) => number
}
export interface FinaleOption { source: FinaleSource; seconds: number }
export interface FinaleRace {
  active: boolean
  win: number
  loss: number
  threat?: FinaleForce
  attackers: FinaleOption[]
  interceptors: FinaleOption[]
  pressExecuting: boolean
  interceptExecuting: boolean
}

const chebyshev = (a: Cell, b: Cell) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))
const inContact = (a: Cell, b: Cell) => chebyshev(a, b) <= CONFIG.artilleryContactRange + .05

/** Engine capture rate for one raiding group (updateArtilleryGroundRaid). */
export function captureSeconds(troops: number, hp: number): number {
  if (troops <= 0) return Infinity
  return Math.max(0, hp) / (CONFIG.artilleryRaidDamage[troopsToTier(troops)] * CONFIG.artilleryCaptureSpeedMultiplier)
}

/** Time-to-capture for both guns from visible information only. */
export function evaluateFinaleRace(input: FinaleInput): FinaleRace {
  const { gun, enemyGun } = input
  // Our gun: the most dangerous visible group that is not already held in contact
  // by an equal or stronger own position.
  let loss = Infinity, threat: FinaleForce | undefined
  if (gun.hp > 0) for (const enemy of input.contacts) {
    if (enemy.troops <= 0 || chebyshev(enemy, gun) > FINALE_THREAT_RANGE) continue
    const held = input.own.filter(p => chebyshev(p, enemy) <= 1.05).reduce((n, p) => n + p.troops, 0)
    if (held >= enemy.troops) continue
    const seconds = (inContact(enemy, gun) ? 0 : input.approach(enemy, gun)) + captureSeconds(enemy.troops, gun.hp)
    if (seconds < loss || seconds === loss && threat && enemy.troops > threat.troops) { loss = seconds; threat = enemy }
  }
  // Enemy gun: march to contact plus capture, slowed by visible defenders.
  const attackers: FinaleOption[] = []
  let win = Infinity, pressExecuting = false
  if (enemyGun) {
    const hp = enemyGun.hp ?? GUN_HP
    const defenders = input.contacts.filter(e => chebyshev(e, enemyGun) <= 1.5).reduce((n, e) => n + e.troops, 0)
    const delay = (troops: number) => defenders > 0 ? 3 + 8 * defenders / troops : 0
    const capturing = input.own.filter(p => inContact(p, enemyGun)).reduce((n, p) => n + p.troops, 0)
    if (capturing > defenders) { pressExecuting = true; win = Math.min(win, captureSeconds(capturing - defenders * .5, hp) + delay(capturing)) }
    for (const c of input.columns) if (c.troops > defenders && chebyshev({ x: c.tx, y: c.ty }, enemyGun) <= 1.05) {
      pressExecuting = true
      win = Math.min(win, Math.max(0, chebyshev(c, enemyGun) - 1) / CONFIG.troopSpeed + captureSeconds(c.troops - defenders * .5, hp) + delay(c.troops))
    }
    for (const source of input.sources) {
      if (source.free < 4 || source.free <= defenders || inContact(source, enemyGun)) continue
      const travel = input.route(source, enemyGun, true)
      if (!Number.isFinite(travel)) continue
      attackers.push({ source, seconds: travel + captureSeconds(source.free - defenders * .5, hp) + delay(source.free) })
    }
    attackers.sort((a, b) => a.seconds - b.seconds || b.source.free - a.source.free || a.source.id.localeCompare(b.source.id))
    if (attackers[0]) win = Math.min(win, attackers[0].seconds)
  }
  const interceptors: FinaleOption[] = []
  let interceptExecuting = false
  if (threat) {
    const need = Math.max(4, Math.ceil(threat.troops * INTERCEPT_STRENGTH))
    interceptExecuting = input.columns.some(c => c.troops >= need && (chebyshev({ x: c.tx, y: c.ty }, threat!) <= 1.05 || chebyshev({ x: c.tx, y: c.ty }, gun) <= 1.05))
    for (const source of input.sources) {
      if (source.free < need || chebyshev(source, threat) <= 1.05) continue
      const seconds = input.route(source, threat, false)
      // An interceptor arriving after the capture is a walk to an empty square.
      if (Number.isFinite(seconds) && seconds + threat.troops / FINALE_KILL_RATE < loss) interceptors.push({ source, seconds })
    }
    interceptors.sort((a, b) => a.seconds - b.seconds || b.source.free - a.source.free || a.source.id.localeCompare(b.source.id))
  }
  const active = loss <= FINALE_HORIZON_SECONDS || win <= FINALE_HORIZON_SECONDS
  return { active, win, loss, threat, attackers, interceptors, pressExecuting, interceptExecuting }
}

// ---- Strike estimate (lessonRules:2, П6.2) ---------------------------------------
/** A launch at the enemy gun must finish its capture this many seconds before
 * rescuers could break it, and within this horizon at all (beyond it unseen
 * reinforcements decide). */
export const STRIKE_MARGIN_SECONDS = 2
export const STRIKE_HORIZON_SECONDS = 45
export interface StrikeEstimateInput {
  gun: Cell
  hp?: number
  launch: { from: Cell; count: number }
  /** Own troops already capturing (eta 0) or marching to the gun. */
  joining: ReadonlyArray<{ troops: number; eta: number }>
  /** Known enemy troops at the gun (within 1.5 cells). */
  defenders: number
  /** Known enemy groups that can reach the gun and are not pinned, with their arrival time. */
  rescuers: ReadonlyArray<{ troops: number; eta: number }>
  speed?: number
}
export interface StrikeEstimate {
  wins: boolean
  /** Seconds from now until the capture ends (march + capture + delay by defenders + margin). */
  finish: number
  /** Arrival of the rescue that breaks the group (Infinity: none known). */
  failAt: number
  /** Troops capturing after the defenders' share. */
  strength: number
  travel: number
}
/** Will a launch of `count` troops capture the enemy gun before known rescuers
 * break it? March (Chebyshev cells to contact), capture by troops tier
 * (27/15/11/9 s at 9 hp, `captureSeconds`), the defenders' delay of the race
 * model, then the rescuers earliest first: they break the group when their
 * combined strength reaches INTERCEPT_STRENGTH of it and they are in contact
 * long enough to kill half of it at FINALE_KILL_RATE before the capture ends. */
export function estimateGunStrike(input: StrikeEstimateInput): StrikeEstimate {
  const hp = input.hp ?? GUN_HP, speed = input.speed ?? CONFIG.troopSpeed
  const travel = Math.max(0, chebyshev(input.launch.from, input.gun) - 1) / speed
  const joint = input.launch.count + input.joining.filter(j => j.eta <= travel + 3).reduce((n, j) => n + j.troops, 0)
  const strength = joint - input.defenders * .5
  if (strength < 1) return { wins: false, finish: Infinity, failAt: 0, strength, travel }
  const delay = input.defenders > 0 ? 3 + 8 * input.defenders / joint : 0
  const finish = travel + captureSeconds(strength, hp) + delay + STRIKE_MARGIN_SECONDS
  let arrived = 0, failAt = Infinity
  for (const r of [...input.rescuers].sort((a, b) => a.eta - b.eta || b.troops - a.troops)) {
    if (r.eta >= finish) break
    arrived += r.troops
    if (arrived >= Math.max(4, strength * INTERCEPT_STRENGTH) && (finish - r.eta) * FINALE_KILL_RATE >= strength * .5) { failAt = r.eta; break }
  }
  return { wins: failAt === Infinity && finish <= STRIKE_HORIZON_SECONDS, finish, failAt, strength, travel }
}

/** Mode with hysteresis: a clear lead to start pressing, a clear deficit to stop,
 * and a minimum dwell, so a group is not turned around by small estimate noise. */
export function chooseFinaleMode(previous: FinaleMemory | undefined, time: number, race: FinaleRace): FinaleMode {
  const canPress = Number.isFinite(race.win) || race.pressExecuting
  const canIntercept = race.interceptors.length > 0 || race.interceptExecuting
  let mode: FinaleMode
  if (!Number.isFinite(race.loss)) mode = canPress ? 'press' : 'hold'
  else if (!canPress) mode = canIntercept ? 'intercept' : 'hold'
  else {
    const ratio = previous?.mode === 'press' ? PRESS_KEEP_RATIO : PRESS_ENTER_RATIO
    // Behind in the race with no feasible interception: pressing is the only chance.
    mode = race.win < race.loss * ratio || !canIntercept ? 'press' : 'intercept'
  }
  if (previous && previous.mode !== mode && time - previous.since < FINALE_DWELL_SECONDS
    && (previous.mode === 'press' ? canPress : previous.mode === 'intercept' ? canIntercept : false)) return previous.mode
  return mode
}

export function restoreFinaleMemory(value: unknown): FinaleMemory | undefined {
  const v = value as Partial<FinaleMemory> | undefined
  if (!v || typeof v !== 'object' || !['press', 'intercept', 'hold'].includes(v.mode as string)) return undefined
  if (!Number.isFinite(v.since) || !Number.isFinite(v.at)) return undefined
  const num = (n: unknown) => typeof n === 'number' && Number.isFinite(n) ? n : null
  return { mode: v.mode as FinaleMode, since: v.since!, at: v.at!, win: num(v.win), loss: num(v.loss) }
}
