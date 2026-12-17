// Core game types — framework-agnostic, no DOM or Firebase coupling.
// Anything here must be safe to import from a headless test/sandbox app.

// ── Sides & identifiers ─────────────────────────────────────────────────────

import type { BattleScenario } from './scenario'
import type { MapId } from './maps/types'
import type { TrainingDifficulty } from './training'
import type {BehaviorProvenance} from '../game/academy/provenance'

export type Side = 'blue' | 'red'
export type MatchWinner = Side | 'draw'
export type MatchEndReason = 'destroyed' | 'captured' | 'simultaneous' | 'exhausted' | 'abandoned' | 'eliminated' | 'time-limit'
export type ActionType = 'deploy' | 'artillery' | 'upgrade' | 'art_move'

export type MechanicId = 'mechanic1' | 'mechanic2'
export type M2Mode = 150 | 300 | 500

// ── Move payloads (wire format for online sync) ─────────────────────────────

export const PROTOCOL_REVISION = 2
export const RULES_REVISION = 12
export const FIXED_TICK_MS = 50

/** Field rule mode chosen before a battle (ТЗ 14.12.2026, раздел 1).
 * Absent in the match config means «Классика»: historical battles and classic
 * battles never carry the field, so their state and hashes stay unchanged. */
export type FieldRulesMode = 'entrench' | 'entrench-links'
export type FieldRulesChoice = 'classic' | FieldRulesMode
export const FIELD_RULES_MODES: readonly FieldRulesChoice[] = ['classic', 'entrench', 'entrench-links']
export const isFieldRulesMode = (value: unknown): value is FieldRulesMode => value === 'entrench' || value === 'entrench-links'

/** Starting forces chosen on the «Условия боя» screen (17.12.2026). Both sides
 * get the same forces. Absent in the match config = 4 bases × 25 troops and 300
 * replacements per side: every earlier battle keeps its state and hashes. */
export interface MatchForces {
  revision: 1
  /** Troops on each of the four bases at the start (base capacity is 50). */
  baseTroops: number
  /** Replacements per side for the whole battle (counted when battleLimits is on). */
  reserve: number
}
export const DEFAULT_BASE_TROOPS = 25
export const DEFAULT_RESERVE = 300
export const BASE_TROOP_CHOICES = [15, 25, 35, 50] as const
export const RESERVE_CHOICES = [150, 300, 450, 600] as const
export function isMatchForces(value: unknown): value is MatchForces {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const forces = value as Partial<MatchForces>
  return Object.keys(forces).every(key => key === 'revision' || key === 'baseTroops' || key === 'reserve')
    && forces.revision === 1
    && (BASE_TROOP_CHOICES as readonly unknown[]).includes(forces.baseTroops)
    && (RESERVE_CHOICES as readonly unknown[]).includes(forces.reserve)
    // The default pair is never written: such a config would differ from a classic one.
    && !(forces.baseTroops === DEFAULT_BASE_TROOPS && forces.reserve === DEFAULT_RESERVE)
}

export interface MatchConfig {
  scenario?: BattleScenario
  protocolRevision: typeof PROTOCOL_REVISION
  rulesRevision: typeof RULES_REVISION
  mapId: MapId
  mapRevision: number
  seed: number
  tickMs: typeof FIXED_TICK_MS
  hostSide: Side
  /** Versioned terrain/camouflage rules. Missing only in historical or unmigrated network matches. */
  terrainRules?: 1 | 2
  logisticsRules?: 1
  /** Field fortification (and, in 'entrench-links', command links and EW). Absent = classic. */
  fieldRules?: FieldRulesMode
  /** Starting forces of a training battle; absent = 4 × 25 on bases + 300 replacements. */
  forces?: MatchForces
  /** Brigade rear-corridor mobility; absent in historical battles. */
  artilleryMobility?: 1
  /** Finite training/championship: 100 initial + 300 replacements (or `forces`); no time limit. */
  battleLimits?: 1
  academyCommanderId?: string
  behaviorProvenance?: BehaviorProvenance
}

export interface GameInitContext {
  match: MatchConfig
}

export interface MoveMeta {
  sideSeq: number
  issuedTick: number
}

export interface DeployPayload {
  posture?: 'normal' | 'stealth' | 'observe'
  fromX: number
  fromY: number
  toX: number
  toY: number
  percentage: number
}

export interface ArtilleryPayload {
  fromX: number
  fromY: number
  toX: number
  toY: number
}

export interface UpgradePayload {
  outpostId: string
}

export interface ArtMovePayload {
  toX: number
  toY: number
}

export type MovePayload = DeployPayload | ArtilleryPayload | UpgradePayload | ArtMovePayload

export interface GameMove {
  id?: string
  side: Side
  type: ActionType
  payload: MovePayload
  sideSeq: number
  issuedTick: number
  protocolRevision: number
  timestamp: number
}

// ── Input contract ──────────────────────────────────────────────────────────

export interface GridCell {
  col: number
  row: number
}

export interface PlayerAction {
  type: string
  payload: Record<string, unknown>
}

// ── Mechanic contract ───────────────────────────────────────────────────────

/**
 * S = game state type, B = bot context type.
 * Defaults to `any` so shell code can hold IMechanic without knowing concrete types.
 * Concrete mechanic implementations are fully typed internally.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface IMechanic<S = any, B = any> {
  readonly id: string
  readonly orientation: 'portrait' | 'landscape'
  /** Logical engine canvas size for this mechanic */
  readonly engineSize: { w: number; h: number }
  /** Bottom HTML panel height (px, in logical coordinates) */
  readonly panelH: number
  /** Top HTML bar height (px, in logical coordinates) */
  readonly topBarH: number

  // ── Game lifecycle ────────────────────────────────────────────────────────
  init(side: Side, context?: GameInitContext): S
  update(state: S, dt: number, options?: { exhaustionDraw?: boolean }): void
  render(ctx: CanvasRenderingContext2D, state: S, w: number, h: number, options?: {columnPositions?:ReadonlyMap<string,{x:number;y:number}>}): void
  getWinner(state: S): MatchWinner | null

  // ── Input ─────────────────────────────────────────────────────────────────
  /** Convert pointer world coords → grid cell */
  worldToGrid(wx: number, wy: number, canvasW: number, canvasH: number, mySide: Side, mapId?: MapId): GridCell
  /** Called on pointer move — mechanic updates drag preview inside state */
  onDragMove(state: S, from: GridCell, to: GridCell): void
  /** Clear drag preview inside state */
  clearDrag(state: S): void
  /**
   * Called on drag end. Applies the action to state locally AND returns
   * a PlayerAction to encode+send to Firebase. Returns null if not applicable.
   */
  handleDrag(state: S, from: GridCell, to: GridCell): PlayerAction | null
  /** Called on tap. Returns PlayerAction or null. */
  handleTap(state: S, cell: GridCell): PlayerAction | null
  /** Called on double-tap (optional). Returns PlayerAction or null. */
  handleDoubleTap?(state: S, cell: GridCell): PlayerAction | null

  // ── Bot ───────────────────────────────────────────────────────────────────
  createBotCtx(difficulty?: TrainingDifficulty, restored?: unknown): B
  /** Apply one bot decision cycle and return the orders that were accepted. */
  updateBot(state: S, bot: B): PlayerAction[]

  // ── HUD ───────────────────────────────────────────────────────────────────
  /** Show and wire up HTML HUD elements. state is passed by reference for button callbacks. */
  showHud(side: Side, isOffline: boolean, state: S): void
  hideHud(): void
  updateHud(state: S, side: Side): void

  // ── Firebase sync ─────────────────────────────────────────────────────────
  encodeMove(action: PlayerAction, side: Side, meta?: MoveMeta): GameMove
  /** Returns false when a syntactically valid network command is rejected by
   * the canonical current state. Older mechanics may omit a result. */
  applyOpponentMove(state: S, move: GameMove): boolean | void

  /** Optional canonical state helpers used by host-authoritative online play. */
  createSnapshot?(state: S): unknown
  hydrateSnapshot?(state: S, snapshot: unknown, side: Side): void

  /**
   * Optional: show a mechanic-specific end-game overlay.
   * If implemented and returns true, GameScene skips the default EndScene.
   * onExit should navigate away from the game (e.g. goToScene('lobby')).
   */
  showEndOverlay?(state: S, winner: MatchWinner, mySide: Side, onExit: () => void): boolean
  hideEndOverlay?(): void
}

export type { MapId } from './maps/types'
