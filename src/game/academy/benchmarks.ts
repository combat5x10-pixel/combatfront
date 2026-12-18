import {battleHasHumanIntervention} from './battle-intervention'
import {controllerSupervision,type ControllerSupervision} from './controller-supervision'
import {validBattleDirective,battleDirectiveControl,recordBattleDirectiveActions,type BattleDirective,type BattleDirectiveRecord} from './battle-directives'
import {enableTrainingLimits,validBattleBudget,exhaustedGroundBattle,TRAINING_REINFORCEMENTS,type BattleBudget} from '../../core/mechanics/mechanic1/battle-limits'
import {updateDuelBrigadier,type DuelBrigadierMemory} from './duel-brigadier'
import {createVisualTrace,captureVisualFrame,captureVisualOrders,finishVisualTrace,type AcademyVisualTrace} from './visual-trace'
import { createMatchConfig, withFieldRules } from '../../core/match'
import { enemyDefaults, ENEMY_FIELDS, type EnemyNumericField,type EnemyTuning } from '../../core/enemy-ai'
import type { TrainingDifficulty } from '../../core/training'
import type { MapId } from '../../core/maps/types'
import type { Side, MatchEndReason } from '../../core/types'
import type { GameState } from '../../core/mechanics/mechanic1/game-types'
import type { BotCtx } from '../../core/mechanics/mechanic1/bot'
import { deterministicHash } from '../../core/deterministic'
import { initGameState } from '../../core/mechanics/mechanic1/init'
import { updateGameState } from '../../core/mechanics/mechanic1/update'
import { createBotCtx, updateBot } from '../../core/mechanics/mechanic1/bot'
import { armyStrength } from '../../core/mechanics/mechanic1/army-strength'
import { ACADEMY_RULES, ACADEMY_DIFFICULTY, COMMANDERS, activeBehavior, tuningFingerprint, tuningFingerprintMatches, validCommander,
  type AcademyState, type CommanderId, type LessonKind, type TrialMetric } from './domain'
import { ACADEMY_TASK_HORIZON_SECONDS, startAcademyScenario, advanceAcademyScenario, type AcademyScenarioCheckpoint } from './training'
import {AI_SCHOOL_MATCH_RULES,aiControllerSeed,applyMatchLessons,commanderDoctrine,type AiMatchKind} from '../../core/mechanics/mechanic1/ai-match-rules'
import type {LessonSnapshot} from '../../../shared/ai-lessons.mjs'
import {legacyTournamentContinuation,tournamentRulesCompatible,tournamentCheckpointRulesCompatible,type TournamentContinuation} from './tournament-compatibility'

export type TournamentParticipantId=CommanderId|'player'|'brigadier-ai'
export const tournamentRoster=(suiteVersion:number=4):TournamentParticipantId[]=>[...COMMANDERS.map(c=>c.id),...(suiteVersion===4?['brigadier-ai','player'] as const:[])]
export const playerFixture=(f: TournamentFixture|undefined)=>!!f&&(f.blue==='player'||f.red==='player')
export type AcademyRunStatus = 'queued' | 'running' | 'done' | 'failed' | 'archived'
export interface BenchmarkFixture { id: string; seed: number; kind: LessonKind; holdout: boolean; mapId: MapId }
export interface BenchmarkResult { fixture: BenchmarkFixture; metric: TrialMetric }
export interface AcademyBenchmark {
  defenseRules?:1|2
  id: string; commander: CommanderId; difficulty: TrainingDifficulty; seedOffset: number
  rulesVersion: string; suiteVersion: 2; horizonSeconds: number; status: AcademyRunStatus; completed: number; total: 100
  policy?: EnemyTuning; policyFingerprint?: string; controlPolicy: EnemyTuning; controlFingerprint: string
  /** score/losses/gunHp are means; other metrics are counts. Score is not win rate. */
  aggregates: TrialMetric; results: BenchmarkResult[]; checkpoint?: AcademyScenarioCheckpoint; startedScenarios?:number; error?: string
}
export interface TournamentStanding {
  commander: TournamentParticipantId; played: number; taskPoints: number; meanTaskScore: number
  combatWins: number; combatLosses: number; combatDraws: number; unfinished: number; errors: number
}
export type TournamentTeam = Omit<TournamentStanding, 'commander'>
export interface TournamentFixture {
  index: number; pair: number; leg: 0 | 1; seed: number; mapId: MapId; blue: TournamentParticipantId; red: TournamentParticipantId
  round?: number
  /** Rule mode of the bout; absent = classic (every existing calendar). */
  fieldRules?: import('../../core/types').FieldRulesMode
}
export interface TournamentBout {
  /** Observed automatic recovery, not an accepted lesson or a fabricated result. */
  supervision?:Partial<Record<Side,ControllerSupervision>>
  /** Server storage pointer; hydrated before gameplay/learning/UI reads. */
  evidenceRef?:string
  evidencePolicies?:{revision:1;blue:{sha256:string;kind:'plain'|'learned'|'invalid'};red:{sha256:string;kind:'plain'|'learned'|'invalid'}}
  tacticalExecution?:Record<string,import('../tactics/domain').TacticalMemory>
  liveOrders?:BattleDirectiveRecord[]
  battleLimits?:1
  exhaustion?:{groundRemaining:{blue:0;red:0}}
  battleBudget?:BattleBudget
  rulesVersion?:string
  visual?:AcademyVisualTrace
  fixture: TournamentFixture; seconds: number; winner: Side | 'draw' | null
  blue: TrialMetric; red: TrialMetric
  completedAt?: number
  /** Absent only on historical fixed-window exercises. */
  endReason?: MatchEndReason
  matchRules?: 'objective-v1'
  policyFingerprints?: Partial<Record<TournamentParticipantId, string>>
}
/** Entire deterministic match state, including perception and decision memory.
 * JSON round-trips resume the same bout rather than replaying or scoring a prefix. */
export interface TournamentBoutCheckpoint {
  liveOrders?:BattleDirectiveRecord[]
  brigadier?:Partial<Record<Side,DuelBrigadierMemory>>
  visual?:AcademyVisualTrace
  revision: 1; rulesVersion: string; fixture: TournamentFixture; difficulty: TrainingDifficulty
  game: GameState; bots: Record<Side, BotCtx>; initial: Record<Side, number>; actions: Record<Side, number>
  policies: Record<Side, EnemyTuning>; policyFingerprints: Record<Side, string>; ticks: number
  integrity: number
  /** `ai-school:1` — AI commanders of this bout carry doctrine markers and the
   * lesson snapshot (school + personal) in `bots`; absent on earlier bouts. */
  aiRules?: string
}
export interface AcademyTournament {
  defenseRules?:1|2
  /** Missing/1 preserves the exact historical calendar. */
  calendarVersion?:1|2;
  archiveSnapshotId?:string;
  combatContinuation?:TournamentContinuation
  combatContinuationExtensions?:TournamentContinuation[]
  id: string; difficulty: TrainingDifficulty; seedOffset: number; rulesVersion: string; suiteVersion: 2 | 3 | 4; roster?:TournamentParticipantId[]; previousSeasonId?:string; playerSessionId?:string; horizonSeconds: number
  status: AcademyRunStatus; completed: number; total: 162 | 306 | 380
  errors: number
  matchRules?: 'objective-v1'
  checkpoint?: TournamentBoutCheckpoint
  policies?: Record<TournamentParticipantId, EnemyTuning>; policyFingerprints?: Record<TournamentParticipantId, string>
  standings: Record<TournamentParticipantId, TournamentStanding>; teams: { friendly: TournamentTeam; enemy: TournamentTeam }
  results: TournamentBout[]; error?: string
  startedAt?: number; lastMatchAt?: number; nextMatchAt?: number
  activeMatch?: { index: number; startedAt: number; leaseUntil: number }
}
export interface MentoringCandidate {
  mentor: CommanderId; student: CommanderId; lessonId: string; improvement: number
  status: 'candidate'; reason: string
}

const KINDS: LessonKind[] = ['rear', 'flank', 'concentration', 'recon']
const MAPS: MapId[] = ['flat-v1', 'valley-v1', 'mining-v1', 'ravines-v1', 'floodplain-v1', 'highlands-v1']
const blankMetric = (): TrialMetric => ({ score: 0, losses: 0, gunHp: 0, actions: 0, errors: 0, won: 0, defeats: 0, gunLost: 0, scenarios: 0 })
const blankTeam = (): TournamentTeam => ({ played: 0, taskPoints: 0, meanTaskScore: 0, combatWins: 0, combatLosses: 0, combatDraws: 0, unfinished: 0, errors: 0 })
const difficultyValid = (value: unknown): value is TrainingDifficulty => ['basic', 'tactical', 'adaptive', 'exam'].includes(String(value))
const batchSize = (value: number, fallback: number, max: number) => Number.isFinite(value) ? Math.max(1, Math.min(max, Math.floor(value))) : fallback
const seedValue = (seed: number) => { if (!Number.isSafeInteger(seed)) throw new Error('Invalid scenario seed'); return seed >>> 0 }

function freezePolicy(tuning: EnemyTuning): EnemyTuning {
  const result = {} as EnemyTuning
  for (const key of Object.keys(ENEMY_FIELDS) as Array<EnemyNumericField>) {
    const value = tuning?.[key], range = ENEMY_FIELDS[key]
    if (!Number.isFinite(value) || value < range.min || value > range.max) throw new Error(`Invalid policy field: ${key}`)
    result[key] = value
  }
  if(tuning.academySkills)result.academySkills=structuredClone(tuning.academySkills)
  if(tuning.tacticalPlans)result.tacticalPlans=structuredClone(tuning.tacticalPlans)
  return result
}

export function benchmarkFixtures(seedOffset = 10000): BenchmarkFixture[] {
  const offset = seedValue(seedOffset)
  return Array.from({ length: 100 }, (_, index) => {
    const seed = (offset + index * 97 + Math.floor(index / 4)) >>> 0
    const kind = KINDS[index % KINDS.length], holdout = Math.floor(index / 8) % 2 === 1
    const maps: MapId[] = holdout ? ['highlands-v1', 'valley-v1'] : ['flat-v1', 'mining-v1']
    return { id: `scenario:${index}:${seed}`, seed, kind, holdout, mapId: maps[Math.floor(seed / 2) % maps.length] }
  })
}

export function createBenchmark(id: string, commander: CommanderId, difficulty: TrainingDifficulty, seedOffset = 10000): AcademyBenchmark {
  if (!id || !validCommander(commander) || !difficultyValid(difficulty)) throw new Error('Invalid benchmark request')
  difficulty=ACADEMY_DIFFICULTY
  const controlPolicy = freezePolicy(enemyDefaults(ACADEMY_DIFFICULTY))
  return { defenseRules:2,id, commander, difficulty, seedOffset: seedValue(seedOffset), rulesVersion: ACADEMY_RULES,
    suiteVersion: 2, horizonSeconds: ACADEMY_TASK_HORIZON_SECONDS, status: 'queued', completed: 0, total: 100, controlPolicy,
    controlFingerprint: tuningFingerprint(controlPolicy), aggregates: blankMetric(), results: [] }
}

const metricKeys = ['score','losses','gunHp','actions','errors','won','defeats','gunLost','scenarios'] as const
function finiteMetric(metric: TrialMetric): boolean {
  return metricKeys.map(key=>metric[key]).every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0)
    && metric.score <= 100 && metric.gunHp <= 9 && metric.scenarios === 1 && metric.errors === 0
    && [metric.won, metric.defeats, metric.gunLost].every(value => value === 0 || value === 1)
    && metric.won + metric.defeats <= 1
}
function aggregateMetrics(rows: TrialMetric[]): TrialMetric {
  const aggregate = blankMetric()
  for (const row of rows) for (const key of metricKeys) aggregate[key] += row[key]
  for (const key of ['score', 'losses', 'gunHp'] as const) aggregate[key] /= Math.max(1, rows.length)
  return aggregate
}

/** Batches return a new durable value. Later tuning changes cannot alter this run. */
export function advanceBenchmark(job: AcademyBenchmark, tuning: EnemyTuning, batch = 1, options:{budgetMs?:number}={}): AcademyBenchmark {
  const next = structuredClone(job)
  if (next.status === 'failed' || next.status === 'archived') return next
  try {
    if (next.rulesVersion !== ACADEMY_RULES || next.suiteVersion !== 2 || next.horizonSeconds !== ACADEMY_TASK_HORIZON_SECONDS || next.difficulty !== ACADEMY_DIFFICULTY) throw new Error('Rules changed; create a new benchmark')
    if (next.total !== 100 || next.completed !== next.results.length || !Number.isInteger(next.completed) || next.completed < 0 || next.completed > 100 || next.status === 'done' && next.completed !== 100) throw new Error('Invalid benchmark progress')
    if (tuningFingerprint(freezePolicy(next.controlPolicy)) !== next.controlFingerprint) throw new Error('Control policy changed')
    const fixtures = benchmarkFixtures(next.seedOffset)
    for (let i = 0; i < next.results.length; i++) if (JSON.stringify(next.results[i].fixture) !== JSON.stringify(fixtures[i]) || !finiteMetric(next.results[i].metric)) throw new Error('Invalid benchmark evidence')
    if (!next.policy) {
      if (next.completed) throw new Error('Missing frozen policy')
      next.policy = freezePolicy(tuning); next.policyFingerprint = tuningFingerprint(next.policy)
    }
    if (tuningFingerprint(freezePolicy(next.policy)) !== next.policyFingerprint) throw new Error('Frozen policy changed')
    next.status = 'running'
    const end = Math.min(100, next.completed + batchSize(batch, 1, 2)),deadline=Date.now()+Math.max(1,options.budgetMs??1500)
    while (next.completed < end&&Date.now()<deadline) {
      const fixture = fixtures[next.completed]
      if(!next.checkpoint){next.checkpoint=startAcademyScenario(next.policy,fixture.seed,fixture.kind,fixture.holdout,next.controlPolicy,next.horizonSeconds,undefined,{defenseRules:next.defenseRules??0});next.startedScenarios=(next.startedScenarios??next.completed)+1}
      if(next.checkpoint.seed!==fixture.seed||next.checkpoint.kind!==fixture.kind||tuningFingerprint(next.checkpoint.bot.tuning!)!==next.policyFingerprint)throw new Error('Benchmark checkpoint belongs to another scenario')
      const step=advanceAcademyScenario(next.checkpoint,1200,Math.max(1,deadline-Date.now()));next.checkpoint=step.checkpoint
      if(!step.result)break
      const metric=step.result
      if (!finiteMetric(metric)) throw new Error(`Invalid simulation result: ${fixture.id}`)
      next.results.push({ fixture, metric }); next.completed++;delete next.checkpoint
    }
    next.aggregates = aggregateMetrics(next.results.map(row => row.metric))
    if (next.completed === 100) next.status = 'done'
  } catch (error) {
    next.status = 'failed'; next.error = error instanceof Error ? error.message : 'Benchmark failed'
    next.aggregates = aggregateMetrics(next.results.map(row => row.metric)); next.aggregates.errors++
  }
  return next
}

export function tournamentFixtures(seedOffset = 20000, suiteVersion: 2 | 3 | 4 = 3, calendarVersion:1|2=1): TournamentFixture[] {
  if(calendarVersion!==1&&calendarVersion!==2)throw new Error('Unknown championship calendar')
  const offset = seedValue(seedOffset)
  if (suiteVersion === 3 || suiteVersion === 4) {
    // Circle schedule: nine independent 1v1 matches per round, every identity
    // exactly once. The second leg repeats the seed/map with sides exchanged.
    const ring = tournamentRoster(suiteVersion), rounds=ring.length-1, first: TournamentFixture[] = []
    for (let round = 0; round < ring.length - 1; round++) {
      for (let slot = 0; slot < ring.length / 2; slot++) {
        const pair = first.length, a = ring[slot], b = ring[ring.length - 1 - slot]
        first.push({ index: pair, pair, leg: 0, round: round + 1,
          seed: (offset + pair * 97) >>> 0, mapId: MAPS[(calendarVersion===2?round:pair) % MAPS.length],
          blue: round % 2 ? b : a, red: round % 2 ? a : b })
      }
      ring.splice(1, 0, ring.pop()!)
    }
    return [...first, ...first.map(f => ({ ...f, index: f.index + first.length,
      leg: 1 as const, round: f.round! + rounds, blue: f.red, red: f.blue }))]
  }
  return Array.from({ length: 162 }, (_, index) => {
    const pair = Math.floor(index / 2), leg = index % 2 as 0 | 1
    const friendly = `friendly:${Math.floor(pair / 9)}` as CommanderId, enemy = `enemy:${pair % 9}` as CommanderId
    return { index, pair, leg, seed: (offset + pair * 97) >>> 0, mapId: MAPS[pair % MAPS.length],
      blue: leg === 0 ? friendly : enemy, red: leg === 0 ? enemy : friendly }
  })
}

/** Legacy constructor remains available for historical fixtures and recovery. */
export function createTournament(difficulty: TrainingDifficulty, seedOffset = 20000, suiteVersion:3|4=3, calendarVersion:1|2=1): AcademyTournament {
  if (!difficultyValid(difficulty)) throw new Error('Invalid tournament difficulty')
  difficulty=ACADEMY_DIFFICULTY
  const seed = seedValue(seedOffset)
  return { defenseRules:2,id: `tournament:${difficulty}:${seed}${suiteVersion===4?':20':''}`, difficulty, seedOffset: seed, rulesVersion: ACADEMY_RULES,
    ...(calendarVersion===2?{calendarVersion}:{}),suiteVersion, roster:tournamentRoster(suiteVersion), matchRules: 'objective-v1', horizonSeconds: 0, status: 'queued', completed: 0, total: suiteVersion===4?380:306, errors: 0,
    standings: Object.fromEntries(tournamentRoster(suiteVersion).map(id => [id, { commander:id, ...blankTeam() }])) as Record<TournamentParticipantId, TournamentStanding>,
    teams: { friendly: blankTeam(), enemy: blankTeam() }, results: [] }
}

/** New seasons only. No migration may change an existing calendar. */
export const createCurrentTournament=(difficulty:TrainingDifficulty,seedOffset=20000,suiteVersion:3|4=4)=>createTournament(difficulty,seedOffset,suiteVersion,2)

/** A work quantum, not a match time limit. Unfinished bouts retain every tick. */
export const TOURNAMENT_QUANTUM_TICKS = 60 * 20
export const checkpointIntegrity = (checkpoint: Omit<TournamentBoutCheckpoint, 'integrity'> | TournamentBoutCheckpoint): number => {
  const { integrity: _ignored, visual: _visual, ...body } = checkpoint as TournamentBoutCheckpoint
  return deterministicHash(0x7c29, JSON.stringify(body))
}
/** `rules.tempoRules` (order budget, see mechanic1/tempo.ts) and
 * `rules.doctrineRules` (commander intent, mechanic1/doctrine.ts) are opt-in:
 * ladders, seasons and admission evidence keep the historical controller until
 * a new verification version records the marker. Both bots carry it in the checkpoint. */
export interface TournamentAiRules {kind:AiMatchKind;lessons?:Partial<Record<TournamentParticipantId,LessonSnapshot>>}
/** Ticks of one persisted quantum of an `ai-school:1` bout: doctrine controllers
 * cost several times more CPU per tick than the historical controller. */
export const AI_SCHOOL_QUANTUM_TICKS=300
export function startTournamentBout(fixture: TournamentFixture, policies: Partial<Record<TournamentParticipantId, EnemyTuning>>, difficulty: TrainingDifficulty, defenseRules:0|1|2=2, rules:{tempoRules?:1;doctrineRules?:1;ai?:TournamentAiRules}={}): TournamentBoutCheckpoint {
  difficulty=ACADEMY_DIFFICULTY
  const game = initGameState('blue', { match: withFieldRules(createMatchConfig(fixture.mapId, 'blue', fixture.seed), fixture.fieldRules) })
  // This is metadata, not a source of engine randomness; stable values make
  // uninterrupted and persisted runs exactly comparable.
  enableTrainingLimits(game)
  game.stats.gameStartTime = 0
  const create = (difficulty:TrainingDifficulty)=>createBotCtx(difficulty,defenseRules||rules.tempoRules||rules.doctrineRules?{...(defenseRules?{defenseRules}:{}),...(rules.tempoRules?{tempoRules:rules.tempoRules}:{}),...(rules.doctrineRules?{doctrineRules:rules.doctrineRules}:{})}:undefined)
  // ai-school:1 — every Academy commander seat gets the doctrine markers, its
  // doctrine style and its lessons; player and brigadier seats stay historical.
  const seat=(side:Side)=>{
    const id=fixture[side]
    if(!rules.ai||!validCommander(id))return create(difficulty)
    return applyMatchLessons(createBotCtx(difficulty,aiControllerSeed(rules.ai.kind,defenseRules,commanderDoctrine(id))),rules.ai.lessons?.[id],rules.ai.kind)
  }
  const blue = seat('blue'), red = seat('red')
  const frozen = { blue: freezePolicy(policies[fixture.blue]??enemyDefaults(difficulty)), red: freezePolicy(policies[fixture.red]??enemyDefaults(difficulty)) }
  blue.tuning = {...frozen.blue}; red.tuning = {...frozen.red}
  const checkpoint: TournamentBoutCheckpoint = {
    revision: 1, rulesVersion: ACADEMY_RULES, fixture: {...fixture}, difficulty, game, bots: {blue, red},
    initial: { blue: armyStrength(game, 'blue').total, red: armyStrength(game, 'red').total },
    actions: {blue: 0, red: 0}, policies: frozen,
    policyFingerprints: {blue: tuningFingerprint(frozen.blue), red: tuningFingerprint(frozen.red)}, ticks: 0, integrity: 0,
    ...(rules.ai?{aiRules:AI_SCHOOL_MATCH_RULES}:{}),
  }
  checkpoint.visual=createVisualTrace(game)
  checkpoint.integrity = checkpointIntegrity(checkpoint)
  return checkpoint
}
export function validateTournamentCheckpoint(checkpoint: TournamentBoutCheckpoint): void {
  const { game, fixture } = checkpoint
  if(checkpoint.liveOrders&&(!Array.isArray(checkpoint.liveOrders)||checkpoint.liveOrders.length>128||checkpoint.liveOrders.some(r=>!validBattleDirective(r)||r.fixtureIndex!==fixture.index||![fixture.blue,fixture.red].includes(r.commander)||!Number.isSafeInteger(r.acceptedTick)||r.acceptedTick<0||r.acceptedTick>checkpoint.ticks||!Number.isSafeInteger(r.actions)||r.actions<0)))throw new Error('Сохранённые указания боя повреждены')
  if (game.match.battleLimits===1&&!validBattleBudget(game.battleBudget))throw new Error('Сохранённый резерв повреждён; результат не засчитан')
  if (checkpoint.revision !== 1 || !tournamentCheckpointRulesCompatible(checkpoint) || checkpoint.integrity !== checkpointIntegrity(checkpoint)
    || !Number.isSafeInteger(checkpoint.ticks) || checkpoint.ticks < 0 || game.tick !== checkpoint.ticks
    || Math.abs(game.time - checkpoint.ticks / 20) > .00001
    || game.match.mapId !== fixture.mapId || game.match.seed !== fixture.seed || !difficultyValid(checkpoint.difficulty)
    || !['playing', 'ended'].includes(game.phase)) throw new Error('Сохранённый ход матча повреждён; результат не засчитан')
  for (const side of ['blue', 'red'] as const) {
    if (!tuningFingerprintMatches(freezePolicy(checkpoint.policies[side]),checkpoint.policyFingerprints[side])
      || !tuningFingerprintMatches(freezePolicy(checkpoint.bots[side].tuning!),checkpoint.policyFingerprints[side])
      || checkpoint.bots[side].difficulty !== checkpoint.difficulty) throw new Error('Профиль участника изменился внутри матча')
  }
}
/** Intake occurs at a persisted quantum boundary. Initial profiles stay immutable. */
export function enqueueTournamentDirectives(input:TournamentBoutCheckpoint,directives:BattleDirective[]):TournamentBoutCheckpoint {
  validateTournamentCheckpoint(input)
  if(input.game.phase!=='playing')throw new Error('Бой уже завершён; указание не принято')
  const checkpoint=structuredClone(input),records=checkpoint.liveOrders??=[]
  for(const directive of directives){
    if(!validBattleDirective(directive)||directive.fixtureIndex!==checkpoint.fixture.index||![checkpoint.fixture.blue,checkpoint.fixture.red].includes(directive.commander))throw new Error('Указание относится к другому бою или командиру')
    const existing=records.find(record=>record.id===directive.id)
    if(existing){
      if(existing.commander!==directive.commander||existing.fixtureIndex!==directive.fixtureIndex||existing.kind!==directive.kind||existing.issuedAt!==directive.issuedAt||existing.text!==directive.text||existing.target?.x!==directive.target?.x||existing.target?.y!==directive.target?.y)throw new Error('Повторный идентификатор указания с другим содержанием')
      continue
    }
    if(records.length>=128)throw new Error('Для этого боя уже сохранено 128 указаний')
    records.push({...structuredClone(directive),acceptedTick:checkpoint.ticks,actions:0})
  }
  checkpoint.liveOrders=records;checkpoint.integrity=checkpointIntegrity(checkpoint)
  return checkpoint
}
/** Advance the real match using normal regeneration, sight and victory rules.
 * A worker may stop at any quantum boundary; only the engine can finish it. */
export function advanceTournamentBout(input: TournamentBoutCheckpoint, ticks = TOURNAMENT_QUANTUM_TICKS, maxRuntimeMs = Number.POSITIVE_INFINITY, execute?: (game:GameState,bot:BotCtx,side:Side)=>import('../../core/types').PlayerAction[]): { checkpoint: TournamentBoutCheckpoint; result?: TournamentBout } {
  validateTournamentCheckpoint(input)
  const checkpoint = structuredClone(input), {game, fixture, actions} = checkpoint
  enableTrainingLimits(game)
  checkpoint.visual??=createVisualTrace(game)
  const until = checkpoint.ticks + batchSize(ticks, TOURNAMENT_QUANTUM_TICKS, 2*TOURNAMENT_QUANTUM_TICKS)
  const deadline = Date.now() + Math.max(1, maxRuntimeMs), firstTick = checkpoint.ticks
  while (checkpoint.ticks < until && game.phase === 'playing' && (checkpoint.ticks === firstTick || Date.now() < deadline)) {
    updateGameState(game, .05)
    for (const side of (checkpoint.ticks % 2 ? ['red', 'blue'] : ['blue', 'red']) as Side[]) {
      const control=battleDirectiveControl(checkpoint.liveOrders,fixture[side],side,checkpoint.policies[side],game.tick)
      const orders=execute?execute(game,checkpoint.bots[side],side):fixture[side]==='brigadier-ai'?updateDuelBrigadier(game,checkpoint.bots[side],side,(checkpoint.brigadier??={})[side]??=(({} as DuelBrigadierMemory)),control):updateBot(game, checkpoint.bots[side], control);actions[side]+=orders.length
      recordBattleDirectiveActions(checkpoint.liveOrders,fixture[side],game.tick,orders)
      captureVisualOrders(checkpoint.visual,game,side,orders)
    }
    checkpoint.ticks=game.tick;captureVisualFrame(checkpoint.visual,game)
    for (const side of ['blue', 'red'] as const) {
      const strength = armyStrength(game, side).total, gun = side === 'blue' ? game.blueArt : game.redArt
      if (!Number.isFinite(strength) || strength < 0 || !Number.isFinite(gun.hp) || gun.hp < 0 || gun.hp > 9) throw new Error(`Non-finite tournament state: ${fixture.index}/${side}`)
    }
  }
  // Departed reserves receive new entity IDs. The rescue suppression list is
  // consulted only against current bases/outposts, so extinct IDs cannot affect
  // a future order. Drop only those inert references before durable storage;
  // keep every live source and all tactical observations intact.
  for (const side of ['blue', 'red'] as const) {
    const liveSources = new Set([
      ...(side === 'blue' ? game.blueBases : game.redBases).map(base => base.id),
      ...game.outposts.filter(unit => unit.side === side).map(unit => unit.id),
    ])
    checkpoint.bots[side].artillery.reliefSources = checkpoint.bots[side].artillery.reliefSources.filter(id => liveSources.has(id))
  }
  checkpoint.integrity = checkpointIntegrity(checkpoint)
  return {checkpoint,...(tournamentBoutResult(checkpoint)?{result:tournamentBoutResult(checkpoint)}:{})}
}
export function tournamentBoutResult(checkpoint:TournamentBoutCheckpoint):TournamentBout|undefined{
  const {game,fixture,actions,initial}=checkpoint
  if (game.phase !== 'ended') return undefined
  if (!game.winner || !['captured', 'destroyed', 'simultaneous', 'exhausted'].includes(game.endReason ?? '')
    || (game.endReason==='exhausted' ? game.winner!=='draw'||!exhaustedGroundBattle(game) : game.blueArt.hp > 0 && game.redArt.hp > 0)) throw new Error('Движок не подтвердил завершение боя')
  const metric = (side: Side): TrialMetric => {
    const remaining = armyStrength(game, side).total, gun = side === 'blue' ? game.blueArt : game.redArt
    const artillery = game.stats.artillery?.[side]
    const forward = [...game.outposts, ...game.columns].filter(unit => unit.side === side && (side === 'red' ? unit.y >= 6 : unit.y <= 13)).reduce((sum, unit) => sum + unit.troops, 0)
    const score = Math.max(0, Math.min(100, remaining / Math.max(1, initial[side]) * 40 + gun.hp / 9 * 40 + Math.min(1, forward / 40) * 20))
    return { score, losses: game.stats.casualties[side], ...(artillery && !artillery.partial && artillery.trackingStartedAtSeconds === 0 ? {artilleryCasualties:artillery.troopCasualties} : {}), gunHp: gun.hp, actions: actions[side], errors: 0,
      won: Number(game.winner === side), defeats: Number(game.winner === (side === 'blue' ? 'red' : 'blue')), gunLost: Number(gun.hp <= 0), scenarios: 1, ...(game.winner===side?{victorySeconds:game.time}:{}) }
  }
  const supervision=Object.fromEntries((['blue','red'] as const).flatMap(side=>{const receipt=controllerSupervision(checkpoint.bots[side],game.time);return receipt?.attempts?[[side,receipt]]:[]}))
  return { ...(Object.keys(supervision).length?{supervision}:{}),...(game.endReason==='exhausted'?{exhaustion:{groundRemaining:{blue:0 as const,red:0 as const}}}:{}),tacticalExecution:Object.fromEntries((['blue','red'] as const).flatMap(side=>checkpoint.bots[side].tactics?[[fixture[side],structuredClone(checkpoint.bots[side].tactics!)]]:[])),...(checkpoint.liveOrders?.length?{liveOrders:structuredClone(checkpoint.liveOrders)}:{}),battleLimits:game.match.battleLimits,battleBudget:game.battleBudget?structuredClone(game.battleBudget):undefined,rulesVersion:checkpoint.rulesVersion,visual:finishVisualTrace(checkpoint.visual??createVisualTrace(game),game),fixture: { ...fixture }, seconds: game.time, winner: game.winner, endReason: game.endReason!,
    matchRules: 'objective-v1', policyFingerprints: {[fixture.blue]: checkpoint.policyFingerprints.blue, [fixture.red]: checkpoint.policyFingerprints.red},
    blue: metric('blue'), red: metric('red') }
}

export function rebuildStandings(job: AcademyTournament): void {
  job.standings = Object.fromEntries(tournamentRoster(job.suiteVersion).map(id => [id, { commander:id, ...blankTeam() }])) as Record<TournamentParticipantId, TournamentStanding>
  job.teams = { friendly: blankTeam(), enemy: blankTeam() }
  for (const bout of job.results) for (const side of ['blue', 'red'] as const) {
    const id = bout.fixture[side], metric = bout[side], standing = job.standings[id]
    standing.played++; standing.taskPoints += metric.score; standing.meanTaskScore = standing.taskPoints / standing.played
    standing.errors += metric.errors
    if (bout.winner === side) standing.combatWins++
    else if (bout.winner === 'draw') standing.combatDraws++
    else if (bout.winner === null) standing.unfinished++
    else standing.combatLosses++
  }
  for (const standing of Object.values(job.standings)) {
    if(!validCommander(standing.commander))continue
    const team = job.teams[standing.commander.startsWith('friendly:') ? 'friendly' : 'enemy']
    for (const key of ['played', 'taskPoints', 'combatWins', 'combatLosses', 'combatDraws', 'unfinished', 'errors'] as const) team[key] += standing[key]
    team.meanTaskScore = team.taskPoints / Math.max(1, team.played)
  }
}

export function isExhaustionBout(bout:TournamentBout):boolean {
 return bout.endReason==='exhausted'&&bout.winner==='draw'&&bout.battleLimits===1&&validBattleBudget(bout.battleBudget)
  &&(['blue','red'] as const).every(side=>bout.battleBudget?.used?.[side]===TRAINING_REINFORCEMENTS
    &&bout.exhaustion?.groundRemaining?.[side]===0&&bout[side]?.gunHp>0&&bout[side]?.gunLost===0)
}

export function validBout(bout: TournamentBout, fixture: TournamentFixture): boolean {
  return JSON.stringify(bout.fixture) === JSON.stringify(fixture) && finiteMetric(bout.blue) && finiteMetric(bout.red)
    && Number.isFinite(bout.seconds) && bout.seconds >= 0
    && (bout.matchRules === 'objective-v1' ? !!bout.winner && ['captured','destroyed','simultaneous','exhausted'].includes(bout.endReason ?? '') && (bout.endReason==='exhausted'?isExhaustionBout(bout):(bout.blue.gunLost === 1 || bout.red.gunLost === 1)) : bout.seconds <= 60 + .000001)
    && (bout.winner === null || bout.winner === 'draw' || bout.winner === 'blue' || bout.winner === 'red')
    && bout.blue.won === Number(bout.winner === 'blue') && bout.red.won === Number(bout.winner === 'red')
    && bout.blue.defeats === Number(bout.winner === 'red') && bout.red.defeats === Number(bout.winner === 'blue')
}

/** Certify an unchanged, unlearned old combat prefix without rewriting it.
 * Invalid or learned legacy evidence must retain the ordinary migration path. */
export function continueUnlearnedTournament(run:AcademyTournament):boolean{
  if(tournamentRulesCompatible(run))return true
  let continuation: TournamentContinuation|undefined
  try{continuation=legacyTournamentContinuation(run)}catch{return false}
  if(!continuation||run.total!==380||!Number.isSafeInteger(run.completed)||run.completed<0||run.completed>run.total)return false
  const fixtures=tournamentFixtures(run.seedOffset,run.suiteVersion,run.calendarVersion)
  if(run.results.some((bout,index)=>!validBout(bout,fixtures[index])||bout.matchRules!=='objective-v1'))return false
  if(run.checkpoint){
    try{validateTournamentCheckpoint(run.checkpoint)}catch{return false}
    if(JSON.stringify(run.checkpoint.fixture)!==JSON.stringify(fixtures[run.completed])||run.checkpoint.difficulty!==run.difficulty)return false
  }
  if(run.combatContinuation)(run.combatContinuationExtensions??=[]).push(continuation)
  else run.combatContinuation=continuation
  return true
}

/** `aiLessons` (ai-school:1): when given, a new bout of the season is created with the AI commanders' lesson snapshots; bouts already started
 * keep the controllers in their checkpoints. */
export function advanceTournament(job: AcademyTournament, profiles: Partial<Record<TournamentParticipantId, EnemyTuning>>, _batch = 1, maxRuntimeMs=2000, maxTicks=TOURNAMENT_QUANTUM_TICKS, aiLessons?: Partial<Record<TournamentParticipantId, LessonSnapshot>>): AcademyTournament {
  const next = structuredClone(job)
  if (next.status === 'failed' || next.status === 'archived') return next
  try {
    if (!tournamentRulesCompatible(next) || ![3,4].includes(next.suiteVersion) || next.matchRules !== 'objective-v1' || next.horizonSeconds !== 0 || next.difficulty !== ACADEMY_DIFFICULTY) throw new Error('Прежняя серия коротких упражнений сохранена в истории. Нужен чемпионат по полным правилам боя.')
    if (next.total !== (next.suiteVersion===4?380:306) || next.completed !== next.results.length || !Number.isInteger(next.completed) || next.completed < 0 || next.completed > next.total || next.status === 'done' && next.completed !== next.total) throw new Error('Invalid tournament progress')
    const fixtures = tournamentFixtures(next.seedOffset, next.suiteVersion, next.calendarVersion)
    for (let i = 0; i < next.results.length; i++) if (!validBout(next.results[i], fixtures[i]) || next.results[i].matchRules !== 'objective-v1') throw new Error('Invalid tournament evidence')
    if (next.status === 'done') return next
    next.status = 'running'
    if(playerFixture(fixtures[next.completed]))return next
    if (!next.checkpoint) {
      // Learning may affect the next match. During a match both policies and
      // decision memories remain frozen in its durable checkpoint.
      next.policies = Object.fromEntries(tournamentRoster(next.suiteVersion).map(id => [id, freezePolicy(profiles[id]??enemyDefaults('exam'))])) as Record<TournamentParticipantId, EnemyTuning>
      next.policyFingerprints = Object.fromEntries(tournamentRoster(next.suiteVersion).map(id => [id, tuningFingerprint(next.policies![id])])) as Record<TournamentParticipantId, string>
      next.checkpoint = startTournamentBout(fixtures[next.completed], next.policies, next.difficulty,next.defenseRules??0,aiLessons?{ai:{kind:'tournament',lessons:aiLessons}}:{})
    }
    if (Object.values(next.checkpoint.bots).some(b=>b.defenseRules!==next.defenseRules)||JSON.stringify(next.checkpoint.fixture) !== JSON.stringify(fixtures[next.completed]) || next.checkpoint.difficulty !== next.difficulty) throw new Error('Checkpoint belongs to another match')
    const {checkpoint, result} = advanceTournamentBout(next.checkpoint, Math.max(1,Math.min(next.checkpoint.aiRules?AI_SCHOOL_QUANTUM_TICKS:2*TOURNAMENT_QUANTUM_TICKS,Math.floor(maxTicks))), maxRuntimeMs)
    next.checkpoint = checkpoint
    if (result) {
      if (!validBout(result, fixtures[next.completed])) throw new Error(`Invalid tournament result: ${next.completed}`)
      next.results.push(result); next.completed++; delete next.checkpoint
      rebuildStandings(next)
      if (next.completed === next.total) next.status = 'done'
    }
  } catch (error) {
    next.status = 'failed'; next.errors = (next.errors ?? 0) + 1
    next.error = error instanceof Error ? error.message : 'Tournament failed'
    if (next.results.every(bout => validCommander(bout.fixture?.blue) && validCommander(bout.fixture?.red) && finiteMetric(bout.blue) && finiteMetric(bout.red))) rebuildStandings(next)
  }
  return next
}

/** Evidence-based referrals only. Each recipient must independently verify the lesson. */
export function mentoringCandidates(state: AcademyState, tournament: AcademyTournament): MentoringCandidate[] {
  const total = tournament.suiteVersion===4?380:tournament.suiteVersion === 3 ? 306 : 162, played = tournament.suiteVersion===4?38:tournament.suiteVersion === 3 ? 34 : 18
  if (tournament.status !== 'done' || tournament.errors || ![2,3,4].includes(tournament.suiteVersion) || (tournament.matchRules === 'objective-v1' ? tournament.horizonSeconds !== 0 : tournament.horizonSeconds !== 60) || tournament.completed !== total || tournament.total !== total || tournament.results.length !== total || tournament.rulesVersion !== ACADEMY_RULES || !tournament.policies) return []
  const fixtures = tournamentFixtures(tournament.seedOffset, tournament.suiteVersion, tournament.calendarVersion)
  if (tournament.results.some((bout, i) => !validBout(bout, fixtures[i]))) return []
  // Derive rankings from the saved bouts, not a user-editable score summary.
  const evidence = structuredClone(tournament); rebuildStandings(evidence)
  const intervened=new Set(tournament.results.filter(battleHasHumanIntervention).flatMap(bout=>[bout.fixture.blue,bout.fixture.red]))
  const ordered = Object.values(evidence.standings).filter((row):row is TournamentStanding & {commander:CommanderId} => validCommander(row.commander)&&row.played === played && !row.errors&&!intervened.has(row.commander))
    .sort((a, b) => b.meanTaskScore - a.meanTaskScore || a.commander.localeCompare(b.commander))
  const candidates = new Map<string, MentoringCandidate>()
  for (const mentor of ordered) {
    const version = activeBehavior(state.commanders[mentor.commander]?.versions[tournament.difficulty])
    if (!version || version.rulesVersion !== ACADEMY_RULES || !version.verification.accepted) continue
    const policy = tournament.policies[mentor.commander]
    if (tournament.matchRules === 'objective-v1' && tournament.results.some(bout=>(bout.fixture.blue===mentor.commander||bout.fixture.red===mentor.commander) && bout.policyFingerprints?.[mentor.commander]!==tournament.policyFingerprints?.[mentor.commander])) continue
    if (!policy || tuningFingerprint(policy) !== tournament.policyFingerprints?.[mentor.commander]
      || Object.entries(version.patch).some(([key, value]) => policy[key as EnemyNumericField] !== value)) continue
    for (const student of ordered) {
      const improvement = (mentor.meanTaskScore - student.meanTaskScore) / Math.max(1, student.meanTaskScore) * 100
      if (student.commander === mentor.commander || improvement < 10) continue
      const studentVersion = activeBehavior(state.commanders[student.commander]?.versions[tournament.difficulty])
      for (const id of version.lessonIds) {
        const lesson = state.lessons.find(item => item.id === id)
        if (!lesson || lesson.status !== 'verified' || lesson.rulesVersion !== ACADEMY_RULES || !lesson.verifiedBy.includes(mentor.commander) || studentVersion?.lessonIds.includes(id)) continue
        const key = `${student.commander}/${id}`
        if (!candidates.has(key)) candidates.set(key, { mentor: mentor.commander, student: student.commander,
          lessonId: id, improvement, status: 'candidate',
          reason: `Средний результат учебных задач наставника выше на ${improvement.toFixed(1)}%. Урок требует отдельной проверки у получателя; это не преимущество по победам в боях.` })
      }
    }
  }
  return [...candidates.values()]
}
