// Shell-only types: Firebase rooms, presence, and scene activation data.
// Game-domain types live in src/core/types.ts.

import type { ArtilleryBattleMetrics } from './core/artilleryMetrics'
import type {BehaviorProvenance,CareerSkillCheck} from './game/academy/provenance'
export type { ArtilleryBattleMetrics } from './core/artilleryMetrics'

import type { CampaignResult } from './game/campaign/progress'

import type {
  Side,
  MechanicId,
  M2Mode,
  IMechanic,
  MatchConfig,
  MatchWinner,
  MatchEndReason,
  MapId,
  ActionType,
} from './core/types'

// --- Firebase room structure ---

export type RoomStatus = 'waiting' | 'playing' | 'finished'

export interface Room {
  status: RoomStatus
  createdAt: number
  createdBy: string
  nickname: string
  creatorSide: Side
  mechanic: MechanicId
  maxTroops?: M2Mode
  config: MatchConfig
  result?: RoomResult | null
  players: {
    blue?: PlayerPresence
    red?: PlayerPresence
  }
}

export interface RoomResult {
  winner: MatchWinner
  reason: MatchEndReason
  tick: number
  finishedAt: number
  summary?: RoomBattleSummary
}

export interface RoomBattleSummary {
  artillery?: Record<Side, ArtilleryBattleMetrics>
  authoritative: boolean
  mapId: MapId
  durationSeconds: number
  blueLosses: number
  redLosses: number
  blueNickname: string
  redNickname: string
  replayAvailable: boolean
}

export type BattleOutcome = 'victory' | 'defeat' | 'draw' | 'abandoned'
export type BattleMode = 'online' | 'training'
import type { TrainingDifficulty } from './core/training'
export type { TrainingDifficulty } from './core/training'

export interface BattleRecord {
  academySkillChecks?:CareerSkillCheck[]
  academyCommanderId?: string
  behaviorProvenance?: BehaviorProvenance
  /** Missing on historical battles; never interpret absence as zero. */
  artillery?: ArtilleryBattleMetrics
  id: string
  roomCode: string
  side: Side
  opponentName: string
  mapId: MapId
  outcome: BattleOutcome
  reason: MatchEndReason
  ownLosses: number
  enemyLosses: number
  durationSeconds: number
  finishedAt: number
  replayAvailable: boolean
  /** Missing on revision-1 records and therefore treated as online. */
  mode?: BattleMode
  difficulty?: TrainingDifficulty
  replayRevision?: number
  /** Pre-battle rule mode; absent = «Классика» (all historical battles). */
  fieldRules?: import('./core/types').FieldRulesMode
}

export interface ReplayForce {
  posture?: 'normal' | 'stealth' | 'observe'
  id?: string
  side: Side
  x: number
  y: number
  troops: number
  kind: 'base' | 'outpost' | 'column'
  ready?: boolean
  connected?: boolean
  targetX?: number
  targetY?: number
  path?: Array<{ col: number; row: number }>
}

export interface ReplayArtillery {
  id?: string
  side: Side
  x: number
  y: number
  hp: number
  moving?: boolean
  targetX?: number | null
  targetY?: number | null
  suppressed?: boolean
  /** Remaining relocation lock; absent in old recordings and never assumed zero. */
  redeployTimer?: number
  neutralizedBy?: 'shell' | 'capture' | null
}

export interface ReplayProjectile {
  id: string
  side: Side
  x: number
  y: number
  tx: number
  ty: number
}

export type ReplayEventType =
  | 'command'
  | 'command-rejected'
  | 'movement-start'
  | 'arrival'
  | 'merge'
  | 'contact'
  | 'casualties'
  | 'artillery-fire'
  | 'artillery-hit'
  | 'artillery-impact'
  | 'terrain-effect'
  | 'position-lost'
  | 'match-end'

export interface ReplayEvent {
  terrain?: import('./core/mechanics/mechanic1/terrain-events').TerrainCombatEvidence
  /** Exact engine impact attribution; distinct from generic observed gun HP loss. */
  targetKind?: 'troops' | 'artillery'
  id: string
  /** Numeric recorder order; unlike the display id it sorts correctly after 9. */
  seq?: number
  tick: number
  seconds: number
  type: ReplayEventType
  side?: Side
  entityId?: string
  targetId?: string
  from?: { col: number; row: number }
  to?: { col: number; row: number }
  percentage?: number
  amount?: number
  accepted?: boolean
  action?: ActionType
  note?: string
}

export interface ReplayFrame {
  logisticsRules?: 1
  /** Exact terrain resolver used to produce this checkpoint; absent on historical recordings. */
  terrainRules?: 1 | 2
  /** Post-battle engine evidence. Never use this omniscient snapshot as live player intelligence. */
  supplyChannels?: import('./game/operationAnalysis').SupplyChannelObservation[]
  artilleryMetrics?: Record<Side, ArtilleryBattleMetrics>
  /** Revision persists even when storage omits empty contact arrays. */
  intel?: { revision: 1; presentation?: 'units'; contacts: import('./core/mechanics/mechanic1/terrain-experiment').Contact[] }
  tick: number
  seconds: number
  /** Checksum of this sampled checkpoint, excluding this field itself. */
  stateHash?: string
  forces: ReplayForce[]
  artillery: ReplayArtillery[]
  projectiles?: ReplayProjectile[]
  visibleCells?: Partial<Record<Side, string[]>>
  casualties?: Record<Side, number>
}

/** Field works and concealment state, revision 1 (14.12.2026). A sample is the
 * complete state from its time `t` (battle seconds) until the next sample; one
 * is written only when that state changes. `works` lists fortified cells as
 * flat quadruples [col, row, side (0 blue, 1 red), stage] with stage 1 ≥ 30,
 * 2 ≥ 60, 3 above the EW threshold (FIELD_WORKS_CONFIG); `stealth` lists the
 * ids of posts and columns in the stealth posture. */
export interface FieldEvidenceSample { t: number; works?: number[]; stealth?: string[] }
export interface FieldEvidence { revision: 1; samples: FieldEvidenceSample[] }

/** ai-school:1 — the Academy school part of an AI controller's lesson snapshot,
 * recorded with the battle so the report can tell school lessons (adopted on a
 * date after an Academy check) from personal ones and lessons under check. */
export interface AiLessonsSchool {
  version: number
  lessons: Partial<Record<import('../shared/ai-lessons.mjs').LessonRule, { strength: number; adoptedAt: number; pairs?: number; violationsOn?: number; violationsOff?: number }>>
  checking?: import('../shared/ai-lessons.mjs').LessonRule[]
}
export interface ReplayRecording {
  tacticalExecution?:Record<string,import('./game/tactics/domain').TacticalMemory>
  academySkillChecks?:CareerSkillCheck[]
  logisticsRules?: 1
  academyCommanderId?: string
  behaviorProvenance?: BehaviorProvenance
  /** Missing on historical files; never infer current rules for an old battle. */
  terrainRules?: 1 | 2
  /** Pre-battle rule mode; absent = «Классика». */
  fieldRules?: import('./core/types').FieldRulesMode
  /** Chosen starting forces (MatchConfig.forces); absent = 4 × 25 on bases + 300 replacements.
   * Local and server archives only: stripped from the Firebase replay representation. */
  forces?: import('./core/types').MatchForces
  /** doctrineRules:1 — training opponent's plan per side, for the doctrinal
   * review. Local only: stripped from Firebase replays. */
  aiIntent?: Partial<Record<Side, import('./core/mechanics/mechanic1/doctrine').AiIntent>>
  /** lessonRules:1 — the AI commander's lesson snapshot its controller was
   * created with (`before`), for «Выводы ИИ-комбата». Local only: stripped from Firebase replays. */
  aiLessons?: { revision: 1; side: Side; commander: string; before: import('../shared/ai-lessons.mjs').LessonSnapshot; school?: AiLessonsSchool }
  /** Sparse field evidence for the doctrinal review (see FieldEvidence). Local
   * and server archives only: never part of the Firebase replay representation. */
  fieldEvidence?: FieldEvidence
  artillery?: Record<Side, ArtilleryBattleMetrics>
  revision: 1 | 2
  authoritative: boolean
  mapId: MapId
  tickMs: number
  durationSeconds: number
  blueNickname: string
  redNickname: string
  frames: ReplayFrame[]
  events?: ReplayEvent[]
  protocolRevision?: number
  rulesRevision?: number
  mapRevision?: number
  seed?: number
  startedAt?: number
  finishedAt?: number
  /**
   * If present, the live recorder stopped at this point and only the canonical
   * terminal result was recovered afterwards. The interval from this value to
   * `durationSeconds` must be presented as an explicit gap, never as observed
   * movement.
   */
  recoveredFromSeconds?: number
}

export interface PlayerPresence {
  uid: string
  connected: boolean
  lastSeen: number
  nickname?: string
}

// --- Room list ---

export interface WaitingRoom {
  workshopName?: string
  code: string
  createdAt: number
  nickname: string
  mechanic: MechanicId
  maxTroops?: M2Mode
  config: MatchConfig
}

// --- Scene activation data ---

export interface SceneWaitingData {
  roomCode: string
  side: Side
  nickname: string
  config: MatchConfig
}

export interface SceneGameData {
  academyPlayer?:import('./game/academy/player-runtime').AcademyPlayerGame
  campaignCheckpoint?: import('./game/replayStore').ReplayDraft
  campaign?: import('./game/campaign/progress').CampaignAttempt
  roomCode: string
  side: Side
  nickname?: string
  offline?: boolean
  /**
   * The game mechanic to run. Defaults to mechanic1 when omitted.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mechanic?: IMechanic<any, any>
  /** Mechanic id — used to persist the session so it can be restored. */
  mechanicId?: MechanicId
  /** maxTroops for mechanic2 modes — persisted to session. */
  maxTroops?: M2Mode
  config: MatchConfig
  isHost: boolean
  trainingId?: string
  trainingStartedAt?: number
  trainingDifficulty?: TrainingDifficulty
}

export interface SceneEndData {
  winner: MatchWinner
  reason: MatchEndReason
  mySide: Side
  roomCode: string
  summary: RoomBattleSummary
  record: BattleRecord | null
  recordSaved: boolean
  profileVictories: number
  previousVictories: number
  mode?: BattleMode
}

export interface SceneReplayData {
  record: BattleRecord
  campaignResult?: CampaignResult
  startSeconds?: number
  /** Doctrinal point to open in the replay (a link from a saved report). */
  doctrineFocus?: { rule: string; side: 'own' | 'enemy' }
  /** Development preview only: an inline fixture recording (never set in production). */
  devRecording?: ReplayRecording
}

export interface SceneBattleRegistryData {
  mode?: BattleMode | 'brigade'
}

export interface SceneMapBriefingData {
  workshop?: { id: string; revision: number }
  brigade?: boolean
  frontCount?: number
  campaignMission?: string
  returnTo?: 'campaign'
  mapId: MapId
}
