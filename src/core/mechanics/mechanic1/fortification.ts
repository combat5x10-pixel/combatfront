import type { GridCell, MatchConfig, Side } from '../../types'
import { getConstructionTimeMultiplier, hasLineOfSight } from '../../maps/terrain'
import type { GameState, Outpost } from './game-types'
import type { Posture } from './terrain-experiment'

/** Field works: fortification of cells, command links and EW
 * (ТЗ «доктрина, окопы, разборы», 14.12.2026, разделы 3–4).
 *
 * Every number of the rule set is here so the test bench can tune it. A change
 * of any value is a rule change: it needs a new mode/version, never an edit of
 * the rules recorded battles were played with. */
export const FIELD_WORKS_CONFIG = {
  /** Fortification of a cell, points. */
  max: 100,
  /** Accrual grows linearly with the garrison up to this many troops. */
  troopCap: 22,
  /** Points per second for a garrison of `troopCap` on ground with construction
   * multiplier 1; divided by the terrain construction-time multiplier. */
  accrualPerSecond: 2,
  /** Points per second lost while no ready post of the owner stands on the cell. */
  decayPerSecond: 1,
  /** Protection stages: direct-fire damage taken and concealment (cells closer). */
  stages: [
    { threshold: 30, directDamage: 0.85, concealment: 1 },
    { threshold: 60, directDamage: 0.70, concealment: 2 },
  ],
  /** Terrain cover × fortification never goes below this damage multiplier. */
  coverFloor: 0.5,
  /** An enemy occupying the works gets this share of the protection. */
  occupierShare: 0.5,
  /** Points removed by every artillery shell landing on the cell. */
  shellRemoval: 15,
  /** EW: an own post on works ABOVE stage 2 jams the surrounding cells. */
  jamThreshold: 90,
  jamRadius: 1,
  /** Observation range lost by enemy observers inside the jammed zone. */
  jamObservationPenalty: 1,
  /** Deploy orders from/to a post without a command link execute after this delay. */
  linkDelaySeconds: 2,
  /** Revision 2 (17.12.2026, owner report «blind in the field modes»). Robotic,
   * sensor-rich units: concealment shortens detection moderately and never hides
   * a post from where it can hit; whoever engages a unit is reported; links of
   * every post reach 3 cells; EW cuts only links of units inside its zone; the
   * last report of an enemy stays on the commander's map until own observers
   * see that the place is empty. Revision 1 numbers above stay for old states. */
  revision2: {
    /** Cells closer per stage (stage 1, stage 2). */
    concealment: [0.5, 1],
    /** A concealed post is still seen from max(this, its own fire range). */
    detectionFloor: 1.5,
    /** Minimum link range of a post relaying the chain. */
    relayRange: 3,
  },
} as const

/** Rule revision of the field modes. New battles get the latest; a state keeps
 * the revision it was created with (snapshots, checkpoints, re-simulation). */
export const FIELD_WORKS_REVISION = 2
export type FieldWorksRevision = 1 | 2

export interface FortifiedCell { col: number; row: number; side: Side; value: number }
export interface DelayedDeploy {
  due: number; side: Side; fromX: number; fromY: number; toX: number; toY: number
  percentage: number; columnId: string; exactTroops?: number; forbidden?: string[]; posture?: Posture
}
export interface FieldWorks { revision: FieldWorksRevision; cells: FortifiedCell[]; orders: DelayedDeploy[] }

export const emptyFieldWorks = (): FieldWorks => ({ revision: FIELD_WORKS_REVISION, cells: [], orders: [] })
/** Revision 2 rules (see FIELD_WORKS_CONFIG.revision2) are active. */
export const fieldRevision2 = (s: Pick<GameState, 'match' | 'fieldWorks'>): boolean => fieldWorksActive(s) && s.fieldWorks!.revision >= 2
export const fieldWorksEnabled = (match: Pick<MatchConfig, 'fieldRules'>): boolean => match.fieldRules === 'entrench' || match.fieldRules === 'entrench-links'
export const linksEnabled = (match: Pick<MatchConfig, 'fieldRules'>): boolean => match.fieldRules === 'entrench-links'
/** Active only with the recorded mode AND its state: classic never enters these paths. */
export const fieldWorksActive = (s: Pick<GameState, 'match' | 'fieldWorks'>): boolean => !!s.fieldWorks && fieldWorksEnabled(s.match)
export const linksActive = (s: Pick<GameState, 'match' | 'fieldWorks'>): boolean => !!s.fieldWorks && linksEnabled(s.match)

const cellIndex = (col: number, row: number): number => row * 10 + col
export function fortificationAt(s: Pick<GameState, 'fieldWorks'>, col: number, row: number): FortifiedCell | undefined {
  const cells = s.fieldWorks?.cells
  if (!cells) return undefined
  for (const cell of cells) if (cell.col === col && cell.row === row) return cell
  return undefined
}
/** 0 below stage 1, otherwise the stage number (1 or 2). */
export function fortificationStage(value: number): 0 | 1 | 2 {
  const [one, two] = FIELD_WORKS_CONFIG.stages
  return value >= two.threshold ? 2 : value >= one.threshold ? 1 : 0
}

/** Protection a unit of `side` standing on the cell receives. */
export function fortificationProtection(s: Pick<GameState, 'match' | 'fieldWorks'>, side: Side, col: number, row: number): { directDamage: number; concealment: number } {
  if (!fieldWorksActive(s)) return { directDamage: 1, concealment: 0 }
  const cell = fortificationAt(s, col, row)
  const stage = cell ? fortificationStage(cell.value) : 0
  if (!cell || stage === 0) return { directDamage: 1, concealment: 0 }
  const full = FIELD_WORKS_CONFIG.stages[stage - 1]
  const share = cell.side === side ? 1 : FIELD_WORKS_CONFIG.occupierShare
  if (s.fieldWorks!.revision >= 2) return { directDamage: 1 - (1 - full.directDamage) * share, concealment: FIELD_WORKS_CONFIG.revision2.concealment[stage - 1] * share }
  return { directDamage: 1 - (1 - full.directDamage) * share, concealment: Math.floor(full.concealment * share) }
}

/** Terrain cover multiplied by fortification, floored at `coverFloor`. A terrain
 * value already below the floor is kept: fortification never weakens cover. */
export function fortifiedCover(s: Pick<GameState, 'match' | 'fieldWorks'>, target: { side: Side; x: number; y: number }, terrainCover: number): number {
  const { directDamage } = fortificationProtection(s, target.side, Math.round(target.x), Math.round(target.y))
  if (directDamage >= 1) return terrainCover
  return Math.max(Math.min(terrainCover, FIELD_WORKS_CONFIG.coverFloor), terrainCover * directDamage)
}

/** Concealment against observers of `observerSide`: an enemy post on the works
 * is seen only from this many cells closer. Empty works conceal nothing. */
export function cellConcealment(s: GameState, observerSide: Side, col: number, row: number): number {
  return cellDetection(s, observerSide, col, row).concealment
}
/** Concealment of the cell against observers of `observerSide` and, from
 * revision 2, the detection floor: a concealed post is still seen from its own
 * fire range (and from adjacent cells). Revision 1 has no floor. */
export function cellDetection(s: GameState, observerSide: Side, col: number, row: number): { concealment: number; floor: number } {
  if (!fieldWorksActive(s)) return { concealment: 0, floor: 0 }
  let best = 0, reach = 0
  for (const op of s.outposts) {
    if (op.side === observerSide || op.troops <= 0 || op.x !== col || op.y !== row) continue
    best = Math.max(best, fortificationProtection(s, op.side, col, row).concealment)
    reach = Math.max(reach, op.range)
  }
  if (best <= 0 || s.fieldWorks!.revision < 2) return { concealment: best, floor: 0 }
  return { concealment: best, floor: Math.max(FIELD_WORKS_CONFIG.revision2.detectionFloor, reach) }
}
/** Observation range after a penalty (concealment, EW), never below the floor
 * nor above the unpenalised range. */
export function detectionRange(range: number, penalty: number, floor: number): number {
  if (penalty <= 0) return range
  return floor > 0 ? Math.max(range - penalty, Math.min(range, floor)) : range - penalty
}

/** Revision 2: an enemy force on the cell that is engaging a unit of `side` —
 * in contact (adjacent) with it, or a ready post able to fire on it (the fire
 * geometry of updateCombat) — or an enemy gun in contact, is reported
 * to `side` whatever its concealment, EW or the link of the unit it engages. Sensor-rich units always detect who
 * hits them, and "under fire from there" reaches command by any means. */
export function engagementRevealed(s: GameState, side: Side, col: number, row: number): boolean {
  if (!fieldRevision2(s)) return false
  const enemyGun = side === 'blue' ? s.redArt : s.blueArt
  const here = (f: { x: number; y: number }) => Math.round(f.x) === col && Math.round(f.y) === row
  // Most cells hold no enemy: answer them before collecting own units.
  if (!s.outposts.some(e => e.side !== side && e.troops > 0 && e.x === col && e.y === row)
    && !s.columns.some(c => c.side !== side && c.troops > 0 && !c.arrived && here(c))
    && !(enemyGun.hp > 0 && here(enemyGun))) return false
  const at = (f: { x: number; y: number }) => ({ col: Math.round(f.x), row: Math.round(f.y) })
  const own: Array<{ x: number; y: number; target: boolean }> = []
  for (const op of s.outposts) if (op.side === side && op.troops > 0) own.push({ x: op.x, y: op.y, target: op.ready })
  for (const c of s.columns) if (c.side === side && c.troops > 0 && !c.arrived) own.push({ x: c.x, y: c.y, target: true })
  for (const b of side === 'blue' ? s.blueBases : s.redBases) if (b.troops > 0) own.push({ x: b.x, y: b.y, target: false })
  const gun = side === 'blue' ? s.blueArt : s.redArt
  if (gun.hp > 0) own.push({ x: gun.x, y: gun.y, target: false })
  if (!own.length) return false
  const contact = (e: { x: number; y: number }) => own.some(o => Math.max(Math.abs(o.x - e.x), Math.abs(o.y - e.y)) <= 1.05)
  for (const e of s.outposts) {
    if (e.side === side || e.troops <= 0 || e.x !== col || e.y !== row) continue
    if (contact(e)) return true
    if (e.ready && own.some(o => o.target && Math.hypot(o.x - e.x, o.y - e.y) <= e.range
      && hasLineOfSight(s.match.mapId, { col: e.x, row: e.y }, at(o), s.match.terrainRules))) return true
  }
  for (const c of s.columns) {
    if (c.side === side || c.troops <= 0 || c.arrived || !here(c)) continue
    if (contact(c)) return true
  }
  // An enemy gun is found by an own unit in contact with it. Its fire does not
  // reveal it: a measured counter-battery variant ended every battle in an
  // artillery duel within 100 s (17.12.2026), not a contest of potentials.
  return enemyGun.hp > 0 && here(enemyGun) && contact(enemyGun)
}

export function fortificationRate(mapId: MatchConfig['mapId'], col: number, row: number, troops: number): number {
  const c = FIELD_WORKS_CONFIG
  const garrison = Math.max(0, Math.min(troops, c.troopCap)) / c.troopCap
  return c.accrualPerSecond * garrison / getConstructionTimeMultiplier(mapId, col, row)
}

/** One simulation step of digging and decay. Deterministic: depends only on state. */
export function updateFortification(s: GameState, dt: number): void {
  const works = s.fieldWorks
  if (!works || !fieldWorksEnabled(s.match) || dt <= 0) return
  const c = FIELD_WORKS_CONFIG
  const garrison = new Map<number, { blue: number; red: number }>()
  for (const op of s.outposts) {
    if (!op.ready || op.troops <= 0 || !Number.isInteger(op.x) || !Number.isInteger(op.y)) continue
    const key = cellIndex(op.x, op.y), entry = garrison.get(key) ?? { blue: 0, red: 0 }
    entry[op.side] += op.troops
    garrison.set(key, entry)
  }
  const next: FortifiedCell[] = []
  const known = new Set<number>()
  for (const cell of works.cells) {
    const key = cellIndex(cell.col, cell.row)
    known.add(key)
    const owner = garrison.get(key)?.[cell.side] ?? 0
    if (owner > 0) cell.value = Math.min(c.max, cell.value + fortificationRate(s.match.mapId, cell.col, cell.row, owner) * dt)
    else cell.value -= c.decayPerSecond * dt
    if (cell.value > 0) next.push(cell)
  }
  for (const [key, troops] of garrison) {
    if (known.has(key)) continue
    // Contested ground is fought over, not dug.
    if (troops.blue > 0 && troops.red > 0) continue
    const side: Side = troops.blue > 0 ? 'blue' : 'red', col = key % 10, row = Math.floor(key / 10)
    const value = Math.min(c.max, fortificationRate(s.match.mapId, col, row, troops[side]) * dt)
    if (value > 0) next.push({ col, row, side, value })
  }
  next.sort((a, b) => cellIndex(a.col, a.row) - cellIndex(b.col, b.row))
  works.cells = next
}

/** Every shell that lands on the cell removes part of the works. */
export function shellHitsFortification(s: GameState, col: number, row: number): void {
  const works = s.fieldWorks
  if (!works || !fieldWorksEnabled(s.match)) return
  const cell = fortificationAt(s, col, row)
  if (!cell) return
  cell.value -= FIELD_WORKS_CONFIG.shellRemoval
  if (cell.value <= 0) works.cells = works.cells.filter(item => item !== cell)
}

/** Cells of own ready posts on works above stage 2 (EW sources of `side`). */
export function jammers(s: GameState, side: Side): GridCell[] {
  if (!linksActive(s)) return []
  const result: GridCell[] = []
  for (const op of s.outposts) {
    if (op.side !== side || !op.ready || op.troops <= 0) continue
    const cell = fortificationAt(s, op.x, op.y)
    if (cell && cell.side === side && cell.value > FIELD_WORKS_CONFIG.jamThreshold
      && !result.some(item => item.col === op.x && item.row === op.y)) result.push({ col: op.x, row: op.y })
  }
  return result
}
/** Is a point of `victim` inside a zone jammed by the opposing side? */
export function inJammedZone(zones: readonly GridCell[], x: number, y: number): boolean {
  const col = Math.round(x), row = Math.round(y), r = FIELD_WORKS_CONFIG.jamRadius
  for (const z of zones) if (Math.abs(z.col - col) <= r && Math.abs(z.row - row) <= r) return true
  return false
}
/** A link hop is broken when any point of its straight segment is in the zone
 * (revision 1) or, from revision 2 (`local`), when either end is in the zone:
 * jamming acts on receivers near the jammer, not on a link passing by. */
export function linkThroughJam(zones: readonly GridCell[], a: { x: number; y: number }, b: { x: number; y: number }, local = false): boolean {
  if (!zones.length) return false
  if (local) return inJammedZone(zones, a.x, a.y) || inJammedZone(zones, b.x, b.y)
  const length = Math.hypot(b.x - a.x, b.y - a.y), steps = Math.max(1, Math.ceil(length / 0.25))
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    if (inJammedZone(zones, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return true
  }
  return false
}

/** Command-link status of an observer for the commander's map. Bases and the gun
 * are the command post itself; posts and columns rely on their `connected` link. */
export function commandLinked(force: object): boolean {
  if ('lastRegen' in force || 'hp' in force) return true
  return (force as { connected?: boolean }).connected === true
}

/** Orders from or to a post without a link wait `linkDelaySeconds`. */
export function deployNeedsDelay(s: GameState, side: Side, source: Outpost | undefined, toX: number, toY: number): boolean {
  if (!linksActive(s)) return false
  if (source && !source.connected) return true
  return s.outposts.some(op => op.side === side && op.troops > 0 && op.x === toX && op.y === toY && !op.connected)
}
