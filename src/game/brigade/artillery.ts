import type { Side, GridCell } from '../../core/types'
import type { BrigadeState, BrigadeSeat } from './model'
import { deterministicHash } from '../../core/deterministic'
import { getArtilleryDamageTakenMultiplier } from '../../core/maps/terrain'
import { experimental, knownForce } from '../../core/mechanics/mechanic1/terrain-experiment'
import { canSideObserveCell } from '../../core/mechanics/mechanic1/update'
import { applyBrigadeCellImpact, type BrigadeArtilleryCellImpact } from './artillery-impact'
import { ensureBrigadeRecording, recordBrigadeArtilleryEvent } from './debrief'

export const BRIGADE_ARTILLERY_RELOAD = 15
export const BRIGADE_ARTILLERY_RECENT_LIMIT = 64
export type BrigadeArtilleryMode = 'precision' | 'cross'
export interface BrigadeFireCommand {
  type: 'brigade-fire'
  sector: number
  to: GridCell
  mode: BrigadeArtilleryMode
  /** Strictly increasing per side; prevents replay even after recent IDs expire. */
  shot: number
  commandId: string
}
export interface BrigadeArtillerySideState {
  readyAt: number
  lastCommandId: string | null
  shotsFired: number
  shotsResolved: number
  effectiveShots: number
  troopCasualties: number
  confirmedTroopCasualties: number
  gunDamage: number
  enemyGunsDestroyed: number
}
export interface BrigadeArtilleryEvent {
  id: string
  commandId: string
  seconds: number
  side: Side
  sector: number
  mode: BrigadeArtilleryMode
  center: GridCell
  cells: BrigadeArtilleryCellImpact[]
  troopCasualties: number
  confirmedTroopCasualties: number
  gunDamage: number
  enemyGunsDestroyed: number
}
export interface BrigadeArtilleryState {
  revision: 1
  sides: Record<Side, BrigadeArtillerySideState>
  sequence: number
  /** A small live-animation window; full authoritative events live in recording. */
  events: BrigadeArtilleryEvent[]
  recentCommands: Array<{ side: Side; commandId: string; shot: number }>
}
type ArtilleryState = BrigadeState & { brigadeArtillery?: BrigadeArtilleryState }

export function createBrigadeArtilleryState(): BrigadeArtilleryState {
  const side = (): BrigadeArtillerySideState => ({ readyAt: 0, lastCommandId: null, shotsFired: 0,
    shotsResolved: 0, effectiveShots: 0, troopCasualties: 0, confirmedTroopCasualties: 0, gunDamage: 0, enemyGunsDestroyed: 0 })
  return { revision: 1, sides: { blue: side(), red: side() }, sequence: 0, events: [], recentCommands: [] }
}
/** Legacy snapshots gain the new independent resource without altering their local guns. */
export function ensureBrigadeArtillery(s: ArtilleryState): BrigadeArtilleryState {
  return s.brigadeArtillery ??= createBrigadeArtilleryState()
}
export function brigadeArtilleryReadyIn(s: ArtilleryState, side: Side): number {
  const remaining = (s.brigadeArtillery?.sides[side].readyAt ?? 0) - s.time
  // Use the engine's tolerance in the HUD too, so fixed-step rounding cannot
  // leave an already available battery disabled for another frame.
  return remaining <= 1e-7 ? 0 : remaining
}
export function nextBrigadeArtilleryShot(s: ArtilleryState, side: Side): number {
  return (s.brigadeArtillery?.sides[side].shotsFired ?? 0) + 1
}
const validCell = (p: GridCell): boolean => !!p && Number.isInteger(p.col) && Number.isInteger(p.row)
  && p.col >= 0 && p.col < 10 && p.row >= 0 && p.row < 20
export function brigadeArtilleryFootprint(center: GridCell, mode: BrigadeArtilleryMode): GridCell[] {
  if (!validCell(center)) return []
  const cells = [{ ...center }]
  if (mode === 'cross') cells.push({ col: center.col - 1, row: center.row }, { col: center.col + 1, row: center.row },
    { col: center.col, row: center.row - 1 }, { col: center.col, row: center.row + 1 })
  return cells.filter(validCell)
}

/** Exactly one resource with two selectable shot modes, owned by the commander.
 * Selection/cancellation have no engine command and therefore cannot spend it.
 * The command is resolved once in the shared district state, without a second
 * calculation on entering a district or playing a stored replay. */
export function applyBrigadeArtilleryCommand(s: ArtilleryState, seat: BrigadeSeat, c: BrigadeFireCommand): string | null {
  if (seat.sector !== -1 || !['blue', 'red'].includes(seat.side)) return 'Команда доступна комбригу'
  if (s.winner) return 'Бой завершён'
  if (!Number.isInteger(c.sector) || c.sector < 0 || c.sector >= s.sectors.length) return 'Неверный район'
  if (!validCell(c.to)) return 'Цель вне карты'
  if (!['precision', 'cross'].includes(c.mode)) return 'Неверный тип удара'
  if (typeof c.commandId !== 'string' || !/^[a-zA-Z0-9:_-]{8,96}$/.test(c.commandId)
    || !Number.isSafeInteger(c.shot) || c.shot < 1) return 'Неверный идентификатор выстрела'
  const g = s.sectors[c.sector].game
  if (g.phase !== 'playing') return 'Бой в районе завершён'
  const existing = s.brigadeArtillery?.sides[seat.side]
  const expected = (existing?.shotsFired ?? 0) + 1
  if (c.shot < expected || s.brigadeArtillery?.recentCommands.some(v => v.side === seat.side && v.commandId === c.commandId)) return 'Приказ уже выполнен'
  if (c.shot !== expected) return 'Обновите состояние артиллерии'
  if (brigadeArtilleryReadyIn(s, seat.side) > 1e-7) return 'Бригадная артиллерия перезаряжается'
  ensureBrigadeRecording(s)
  const state = ensureBrigadeArtillery(s), battery = state.sides[seat.side]
  const id = `brigade:${seat.side}:${c.shot}`
  // Randomness depends on accepted ordinal and battle seed, never a selectable
  // client UUID. Repeating requests cannot reroll damage or duplicate a shot.
  const cells = brigadeArtilleryFootprint(c.to, c.mode).map(cell => {
    const roll = deterministicHash(s.config.seed, id, c.sector, cell.col, cell.row, 'brigade-artillery')
    return applyBrigadeCellImpact(g, seat.side, cell, c.mode === 'precision' ? 9 + roll % 9 : 1 + roll % 7, id)
  })
  const total = (key: 'troopCasualties' | 'confirmedTroopCasualties' | 'gunDamage' | 'enemyGunsDestroyed') => cells.reduce((n, cell) => n + cell[key], 0)
  const event: BrigadeArtilleryEvent = { id, commandId: c.commandId, seconds: s.time, side: seat.side,
    sector: c.sector, mode: c.mode, center: { ...c.to }, cells, troopCasualties: total('troopCasualties'),
    confirmedTroopCasualties: total('confirmedTroopCasualties'), gunDamage: total('gunDamage'), enemyGunsDestroyed: total('enemyGunsDestroyed') }
  battery.readyAt = s.time + BRIGADE_ARTILLERY_RELOAD
  battery.lastCommandId = c.commandId
  battery.shotsFired++; battery.shotsResolved++
  if (event.troopCasualties + event.gunDamage > 0) battery.effectiveShots++
  battery.troopCasualties += event.troopCasualties
  battery.confirmedTroopCasualties += event.confirmedTroopCasualties
  battery.gunDamage += event.gunDamage
  battery.enemyGunsDestroyed += event.enemyGunsDestroyed
  state.sequence++
  state.events.push(event); state.events = state.events.slice(-BRIGADE_ARTILLERY_RECENT_LIMIT)
  state.recentCommands.push({ side: seat.side, commandId: c.commandId, shot: c.shot })
  state.recentCommands = state.recentCommands.slice(-BRIGADE_ARTILLERY_RECENT_LIMIT)
  recordBrigadeArtilleryEvent(s, event)
  return null
}

/** A planner sees only observed targets. Hidden entities cannot affect its choice
 * of cell or mode; the actual impact may still hit an unobserved adjacent group. */
export function chooseBrigadeArtilleryTarget(s: ArtilleryState, side: Side): BrigadeFireCommand | null {
  if (s.winner || brigadeArtilleryReadyIn(s, side) > 1e-7) return null
  let best: { sector: number; cell: GridCell; mode: BrigadeArtilleryMode; score: number; tie: number } | null = null
  s.sectors.forEach(({ game: g }, sector) => {
    if (g.phase !== 'playing') return
    const enemy: Side = side === 'blue' ? 'red' : 'blue'
    const gun = enemy === 'blue' ? g.blueArt : g.redArt
    const targets = [...(enemy === 'blue' ? g.blueBases : g.redBases), ...g.outposts.filter(p => p.side === enemy),
      ...g.columns.filter(p => p.side === enemy && !p.arrived), ...(gun.hp > 0 ? [gun] : [])]
      .filter(p => ('troops' in p ? p.troops > 0 : p.hp > 0)
        && (experimental(g) ? knownForce(g, side, p) : canSideObserveCell(g, side, p.x, p.y)))
    if (!targets.length) return
    const byCell = new Map<string, number[]>()
    const candidates = new Map<string, GridCell>()
    for (const target of targets) {
      const cell = { col: Math.round(target.x), row: Math.round(target.y) }, key = `${cell.col}:${cell.row}`
      const amounts = byCell.get(key) ?? []
      amounts.push('troops' in target ? target.troops : target.hp); byCell.set(key, amounts)
      for (const center of brigadeArtilleryFootprint(cell, 'cross')) candidates.set(`${center.col}:${center.row}`, center)
    }
    for (const cell of candidates.values()) for (const mode of ['precision', 'cross'] as const) {
      const score = brigadeArtilleryFootprint(cell, mode).reduce((n, hit) => {
        const amounts = byCell.get(`${hit.col}:${hit.row}`) ?? []
        if (!amounts.length) return n
        const damage = (mode === 'precision' ? 13 : 4) * getArtilleryDamageTakenMultiplier(g.match.mapId, hit.col, hit.row) / amounts.length
        return n + amounts.reduce((sum, amount) => sum + Math.min(amount, damage), 0)
      }, 0)
      const tie = deterministicHash(s.config.seed, side, sector, cell.col, cell.row, mode)
      if (score > 0 && (!best || score > best.score || score === best.score && tie < best.tie)) best = { sector, cell, mode, score, tie }
    }
  })
  if (!best) return null
  const target = best as { sector: number; cell: GridCell; mode: BrigadeArtilleryMode }
  const shot = nextBrigadeArtilleryShot(s, side)
  return { type: 'brigade-fire', sector: target.sector, to: target.cell, mode: target.mode, shot, commandId: `brigade-ai:${side}:${shot}` }
}

export function tickBrigadeArtilleryAI(s: ArtilleryState, side: Side): boolean {
  const command = chooseBrigadeArtilleryTarget(s, side)
  return command !== null && applyBrigadeArtilleryCommand(s, { side, sector: -1 }, command) === null
}

/** The live HUD exposes confirmed casualties only. Full counters are for AAR. */
export function brigadeArtilleryLiveMetrics(s: ArtilleryState, side: Side): { shots: number; casualties: number; efficiency: number; readyIn: number } {
  const battery = s.brigadeArtillery?.sides[side]
  const shots = battery?.shotsFired ?? 0, casualties = battery?.confirmedTroopCasualties ?? 0
  return { shots, casualties, efficiency: shots ? casualties / shots : 0, readyIn: brigadeArtilleryReadyIn(s, side) }
}
