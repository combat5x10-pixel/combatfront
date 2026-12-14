import type { Side, MatchConfig, MatchWinner, MatchEndReason, GridCell } from '../../types'

import type { Posture, FieldIntel } from './terrain-experiment'

// Re-export for convenience inside the game module
export type { Side }

export interface Base {
  id: string
  side: Side
  x: number   // col (integer)
  y: number   // row (integer)
  troops: number
  lastRegen: number
  /** A base group that is covering a partial withdrawal cannot be split again
   * until the immediate ground contact ends. */
  withdrawalLocked: boolean
}

export interface Artillery {
  id: string
  side: Side
  x: number       // col (float) — moves along the rear/flank corridor
  y: number       // row (float) — rear row or an outer flank
  hp: number
  moving: boolean
  targetX: number | null
  targetY: number | null
  visible: boolean  // is this art detected by opponent's outposts/bases?
  suppressed: boolean
  redeployTimer: number
  mobilityPath?: GridCell[]
  neutralizedBy: 'shell' | 'capture' | null
}

export interface Outpost {
  posture?: Posture
  /** A bounded assault cohort keeps its mission through contact and deployment. */
  assaultMission?: AssaultMission
  id: string
  side: Side
  x: number
  y: number
  troops: number
  level: number   // 1-4, auto-synced from troops each tick
  range: number   // = level
  size: number    // visual size factor = level
  ready: boolean
  buildTimer: number
  buildDuration: number
  connected: boolean
  /** A rear guard that has already covered one partial withdrawal cannot
   * issue another withdrawal order until its current contact ends. */
  withdrawalLocked: boolean
}

export interface Column {
  posture?: Posture
  assaultMission?: AssaultMission
  id: string
  side: Side
  x: number   // current col (float)
  y: number   // current row (float)
  tx: number  // target col
  ty: number  // target row
  troops: number
  arrived: boolean
  path: GridCell[]
  pathIndex: number
  terrainExposure: number
  /** Command-network link. Losing it never removes immediate battlefield
   * vision, control of the group, or visibility of an enemy firing at it. */
  connected: boolean
  engagement: { type: 'base'; baseId: string } | null
  /** Enemy positions already in contact when this column left, encoded as
   * `kind:id`. They are ignored only until the column clears contact range. */
  disengagingFromContactIds: string[]
}

export interface AssaultMission {
  mode?: 'breakthrough'|'assault'
  orderAt: number
  target: GridCell
  troops: number
}

export interface Projectile {
  evidence?: string
  id: string
  side: Side
  x: number
  y: number
  tx: number
  ty: number
  targetType: 'artillery' | 'base' | 'outpost'
  arrived: boolean
  damage: number
}

export interface CombatFlash {
  fromX: number
  fromY: number
  toX: number
  toY: number
  alpha: number
}

export interface DamageNumber {
  x: number    // grid col
  y: number    // grid row (float, drifts upward)
  originX: number
  originY: number
  visibleTo: Side[]
  value: number
  alpha: number // 1 → 0
}

export interface GameStats {
  artillery?: Record<Side, import('../../artilleryMetrics').ArtilleryCounters>
  enemyKilled: number
  playerKilled: number
  casualties: Record<Side, number>
  artShots: number
  outpostsBuilt: number
  gameStartTime: number
}

export interface GameState {
  battleBudget?: import('./battle-limits').BattleBudget
  baseSupply?: import('./base-supply').BaseSupplyMemory
  fieldIntel?: FieldIntel
  /** Fortification, delayed orders (modes 'entrench' / 'entrench-links'); absent in classic. */
  fieldWorks?: import('./fortification').FieldWorks
  phase: 'playing' | 'ended'
  time: number
  gameTime: number
  tick: number
  mySide: Side
  match: MatchConfig
  blueBases: Base[]
  redBases: Base[]
  blueArt: Artillery
  redArt: Artillery
  outposts: Outpost[]
  columns: Column[]
  projectiles: Projectile[]
  blueArtReload: number
  redArtReload: number
  troopPercent: number  // 25 | 50 | 75 | 100
  stats: GameStats
  winner: MatchWinner | null
  endReason: MatchEndReason | null
  nextEntitySeq: Record<Side, number>
  damageNumbers: DamageNumber[]
  combatFlashes: CombatFlash[]
  dragFrom: { col: number; row: number } | null
  dragTo: { col: number; row: number } | null
  dragPath: GridCell[] | null
  dragPathBlocked: boolean
  selectedBaseId: string | null
  lastTap: { col: number; row: number; time: number } | null  // kept for future use
}
