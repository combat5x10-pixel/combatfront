import { reinforcementRemaining } from './battle-limits'
import {observeFiringLine,type CounterBatteryMemory} from '../../../game/tactics/counterbattery'
import {tacticalDecision,activeConditionalBranch} from '../../../game/tactics/runtime'
import {resolveField,type TacticalBranch} from '../../../game/tactics/domain'
import {academyDecision,type AcademyDecisionMemory} from './academy-policy'
import {troopsToTier} from './unit-tier'
import {enemyDefaults,enemyDecisionSeconds,enemyPlanning,type EnemyTuning,type EnemyAdvice} from '../../enemy-ai'
import { getMapDefinition } from '../../maps/catalog'
/** Deterministic training opponent. Uses the same orders and sight as a player. */
import { CONFIG, GRID, BRIGADE_ARTILLERY_FLANK_DEPTH } from './config'
import type { GameState, Base, Outpost } from './game-types'
import { canSideObserveCell, deployTroops, fireArtillery, isArtilleryRouteClear, isGroundPositionInContact, moveArtillery } from './update'
import { deterministicHash } from '../../deterministic'
import type { PlayerAction, Side } from '../../types'
import { getMapCell, getCellMovementMultiplier, getDirectDamageTakenMultiplier,getObservationRangeBonus,hasLineOfSight } from '../../maps/terrain'
import { getTrainingLevel, type TrainingDifficulty } from '../../training'
import { findPath } from '../../maps/pathfinding'
import { brigadeGunPath } from './artillery-mobility'
import { currentContacts, experimental, knownForce, reportedTroops, reportedGun, fieldPath } from './terrain-experiment'
import { TEMPO_RULES, admitOrder, beginTempoDecision, finishTempoDecision, isMergeTarget, noteTempoEvent, restoreTempoMemory, tempoExhausted, tempoHold, tempoLimit, type OrderCandidate, type OrderValueHook, type TempoDecision, type TempoMemory, type TempoStage } from './tempo'
import { FINALE_RULES, FINALE_DWELL_SECONDS, chooseFinaleMode, evaluateFinaleRace, restoreFinaleMemory, type FinaleMemory, type FinaleSource } from './finale'
import { DOCTRINE_RULES, DOCTRINE_PROFILES, advanceDoctrine, chooseDoctrine, createDoctrineMemory, doctrineFireTargets, doctrineKeep, doctrineOrderHook, doctrineOrders, isDoctrineId, lessonActive, coverSnap, noteLessonOrder, restoreDoctrineMemory, type DoctrineContext, type DoctrineId, type DoctrineMemory, type DoctrineOrder } from './doctrine'
import { restoreLessonHard, restoreLessons, type LessonSnapshot } from './lessons'
import { lessonGate, needsLessonGate, updateExceptionOutcomes, type LessonGateVerdict } from './lesson-rules'
import type { Posture } from './terrain-experiment'

type Strategy = 'defensive' | 'balanced' | 'aggressive'
type Position = Base | Outpost
type Enemy = Pick<Position, 'id' | 'x' | 'y' | 'troops'>
type Cell = { x: number; y: number }
const AIM_REACTION_SECONDS = 1
const targetKey = (enemy: Enemy) => `force:${enemy.id.replace(/:outpost$/, '')}`

interface ArtilleryMemory extends CounterBatteryMemory {
  shots?:Array<{id:string;x:number;y:number;at:number}>
  warnedShots?:string[]
  spotters?:string[]
  lastHp: number | null
  compromised: Array<Cell & {at?:number}>
  evacuatedAt?:number
  reliefSources: string[]
  targets: Array<{ key: string; seenAt: number }>
}

/** Optional brigade controls. The ordinary training opponent uses the defaults. */
export interface BotControl {
  /** Present only in new brigade battles; old saved controllers retain their decisions. */
  tacticalRules?: 1
  /** Decision-time facts from this controller, never hidden enemy state. */
  onArtilleryDecision?: (decision: BotArtilleryDecision) => void
  tuning?:EnemyTuning
  /** Active plan branch for this decision; its six conditional values override the global ones. */
  conditionalBranch?:TacticalBranch
  sourceKeep?:ReadonlyMap<string,number>
  /** Captured once per v2 decision; never supplied by a player or serialized. */
  movementSafety?:{enemies:ReadonlyArray<Enemy>;pressure:Map<string,number>}
  side?: Side
  /** Configurable in seconds, minimum 0.1; all successful orders share it. */
  actionInterval?: number
  /** Full tactical judgement at the selected human command cadence. */
  tactical?: boolean
  tacticalMode?: 'battalion'|'brigade'
  /** Sources reserved for logistics/assembly must be omitted from this set. */
  allowedSourceIds?: ReadonlySet<string>
  /** Immediate gun rescue may use guards held out of routine maneuvers, never protected transfers. */
  emergencySourceIds?: ReadonlySet<string>
  /** Execute at most one commander-directed order; return it only if accepted. */
  priorityOrder?: (held:ReadonlySet<string>) => PlayerAction | null
  urgentOrder?: () => PlayerAction | null
  ordersFirst?: boolean
  holdFire?: boolean
  /** A standing defensive or reserve order can suppress autonomous advances. */
  holdPosition?: boolean
  forbiddenCells?: ReadonlySet<string>
  objective?: Cell
  /** Internal to one finaleRules decision; never supplied by a caller. */
  finaleRace?: true
  /** Internal to one tempoRules decision; never supplied by a caller. */
  tempo?: TempoDecision
  /** Doctrine layer: re-ranks orders before tempoRules spends budget on them. */
  orderValue?: OrderValueHook
  /** Internal to one doctrineRules decision; never supplied by a caller. */
  doctrine?: DoctrineContext
  /** Internal (П13.1 lesson): stop trying further orders after an engine refusal in this decision. */
  stopOnReject?: true
  /** Internal (П12.1 lesson): small new forward posts (≤7) go out concealed. */
  concealSmall?: true
  /** Internal (lessonRules:2): hard lessons checked, repaired or vetoed for every order. */
  lessonGate?: (candidate:OrderCandidate,stage:TempoStage)=>LessonGateVerdict
}
export interface BotArtilleryDecision {
  decision:'move'|'blocked'|'cover';reason:'evacuate_exposed'|'already_moving'|'suppressed'|'redeploying'|'no_observed_route'|'engine_rejected'|'relieve_contact'|'no_available_cover';
  seconds:number;hp:number;suppressed:boolean;moving:boolean;redeploySeconds:number;
  candidateCount?:number;attemptedCount?:number;target?:{col:number;row:number}
}
function artilleryDecision(state:GameState,control:BotControl,decision:BotArtilleryDecision['decision'],reason:BotArtilleryDecision['reason'],extra:Partial<BotArtilleryDecision>={}):void{
 if(!control.onArtilleryDecision)return
 const gun=ownArt(state,control)
 control.onArtilleryDecision({seconds:state.time,decision,reason,hp:gun.hp,suppressed:gun.suppressed,moving:gun.moving,redeploySeconds:gun.redeployTimer,...extra})
}
const botSide = (control: BotControl): Side => control.side ?? 'red'
const opposingSide = (control: BotControl): Side => botSide(control) === 'red' ? 'blue' : 'red'
const ownBases = (state: GameState, control: BotControl) => botSide(control) === 'red' ? state.redBases : state.blueBases
const enemyBases = (state: GameState, control: BotControl) => botSide(control) === 'red' ? state.blueBases : state.redBases
const ownArt = (state: GameState, control: BotControl) => botSide(control) === 'red' ? state.redArt : state.blueArt
const enemyArt = (state: GameState, control: BotControl) => botSide(control) === 'red' ? state.blueArt : state.redArt
const observedGun = (state: GameState, control: BotControl): Cell | undefined => {
  if(experimental(state)) return reportedGun(state,botSide(control))
  const gun=enemyArt(state,control)
  return gun.hp>0&&gun.visible ? gun : undefined
}
const depth = (y: number, control: BotControl) => botSide(control) === 'red' ? y : GRID.rows - 1 - y
const worldRow = depth
const allowed = (p: Position, control: BotControl) => !control.allowedSourceIds || control.allowedSourceIds.has(p.id)
const interval = (bot: BotCtx, control: BotControl) => Math.max(.1, Number.isFinite(control.actionInterval) ? control.actionInterval! : enemyDecisionSeconds(control.tuning??bot.tuning??enemyDefaults(bot.difficulty)))

export interface BotCtx {
  defenseRules?:1|2
  /** Present only in controllers created for new training battles. Older saved
   * controllers, academy proofs, championship and brigade controllers omit it. */
  finaleRules?:1
  /** Hysteresis memory of the gun race (finaleRules:1 only). */
  finale?:FinaleMemory
  /** Order budget per sliding 10 s window and reaction delay (see tempo.ts).
   * Present only in controllers created for new training battles or opted in
   * explicitly; its absence keeps the historical unlimited tempo. */
  tempoRules?:1
  tempo?:TempoMemory
  /** Commander intent layer (see doctrine.ts). Present only in controllers
   * created for new training battles or opted in explicitly. */
  doctrineRules?:1
  /** Doctrine chosen for this commander; when absent it follows from the seed. */
  doctrineId?:DoctrineId
  doctrine?:DoctrineMemory
  /** Learned lessons (see lessons.ts): the snapshot of the AI commander's
   * lesson strengths this controller was created with. Recorded with the
   * controller, so a restored or re-simulated battle plays the same lessons.
   * Acts only through the doctrine layer (doctrineRules:1). lessonRules:1 —
   * a lesson acts with probability = strength; lessonRules:2 — every lesson acts,
   * from `lessonHard` on as a hard constraint on every order (lesson-rules.ts). */
  lessonRules?:1|2
  lessons?:LessonSnapshot
  lessonHard?:number
  /** endgameRules:1 — remnants without bases or replacements consolidate and hunt the
   * enemy gun: they keep its last report, never "search" the cell they stand on, and
   * fall back to the next search cell when one is unreachable. */
  endgameRules?:1
  /** Bounded continuation memory for exhausted battalions. Progress means a
   * changed physical observation, never merely another decision or order. */
  endgameRecovery?: BotEndgameRecovery
  tactics?:import('../../../game/tactics/domain').TacticalMemory
  objectiveSearch?:Array<Cell&{at:number}>
  academy?:AcademyDecisionMemory
  tuning?:EnemyTuning
  advice?:{plan:EnemyAdvice;until:number}
  adviceStage?:{until:number;depth:number}
  rearThreat?:{x:number;y:number;troops:number;until:number}
  maneuver?: {axis:number;until:number}
  recentManeuvers?:Array<{key:string;at:number}>
  decision?:{at:number;alternatives:number;score:number;reason:string}
  difficulty: TrainingDifficulty
  strategy: Strategy
  lastAction: number
  lastStrategy: number
  lastAdvance: number
  artillery: ArtilleryMemory
}

export interface BotEndgameRecovery {
  signature:string;positions:string;lastProgressAt:number
  attempts:number;acceptedOrders:number
  firstDetectedAt?:number;lastAttemptAt?:number;lastOrderAt?:number;lastMovementAt?:number
  reason?:'regroup'|'search'|'engage'|'no_legal_route'
  /** endgameRules:1 — last reported enemy gun position, kept until seen empty. */
  lastGun?:{x:number;y:number;at:number}
}
export const ENDGAME_RULES=1 as const

function validLastGun(v:unknown):{x:number;y:number;at:number}|undefined {
 const p=v as {x?:unknown;y?:unknown;at?:unknown}|undefined
 return p&&Number.isInteger(p.x)&&Number.isInteger(p.y)&&(p.x as number)>=0&&(p.x as number)<GRID.cols&&(p.y as number)>=0&&(p.y as number)<GRID.rows&&Number.isFinite(p.at)?{x:p.x as number,y:p.y as number,at:p.at as number}:undefined
}

/** New training battles opt in. A restored controller keeps its own revision. */
export function createDefenseBotCtx(difficulty: TrainingDifficulty = 'basic', restored?: unknown):BotCtx {
  return createBotCtx(difficulty,restored??{defenseRules:2,finaleRules:FINALE_RULES,tempoRules:TEMPO_RULES,doctrineRules:DOCTRINE_RULES,endgameRules:ENDGAME_RULES})
}

export function createBotCtx(difficulty: TrainingDifficulty = 'basic', restored?: unknown): BotCtx {
  const saved = restored && typeof restored === 'object' ? restored as Partial<BotCtx> : {}
  const memory = saved.artillery
  return {
    difficulty: getTrainingLevel(difficulty).id,
    ...([1,2].includes(saved.defenseRules??0)?{defenseRules:saved.defenseRules}:{}),
    ...(saved.finaleRules===FINALE_RULES?{finaleRules:FINALE_RULES}:{}),
    ...(saved.finaleRules===FINALE_RULES&&restoreFinaleMemory(saved.finale)?{finale:restoreFinaleMemory(saved.finale)}:{}),
    ...(saved.tempoRules===TEMPO_RULES?{tempoRules:TEMPO_RULES,tempo:restoreTempoMemory(saved.tempo)}:{}),
    ...(saved.doctrineRules===DOCTRINE_RULES?{doctrineRules:DOCTRINE_RULES,...(isDoctrineId(saved.doctrineId)?{doctrineId:saved.doctrineId}:{}),...(restoreDoctrineMemory(saved.doctrine)?{doctrine:restoreDoctrineMemory(saved.doctrine)}:{})}:{}),
    ...(saved.lessonRules===1?{lessonRules:1 as const,lessons:restoreLessons(saved.lessons)}:{}),
    ...(saved.lessonRules===2?{lessonRules:2 as const,lessons:restoreLessons(saved.lessons),lessonHard:restoreLessonHard(saved.lessonHard)}:{}),
    ...(saved.endgameRules===ENDGAME_RULES?{endgameRules:ENDGAME_RULES}:{}),
    ...(saved.endgameRecovery&&typeof saved.endgameRecovery.signature==='string'&&saved.endgameRecovery.signature.length<=16000
      &&typeof saved.endgameRecovery.positions==='string'&&saved.endgameRecovery.positions.length<=32000
      &&Number.isFinite(saved.endgameRecovery.lastProgressAt)&&saved.endgameRecovery.lastProgressAt>=0
      &&Number.isSafeInteger(saved.endgameRecovery.attempts)&&saved.endgameRecovery.attempts>=0
      &&Number.isSafeInteger(saved.endgameRecovery.acceptedOrders)&&saved.endgameRecovery.acceptedOrders>=0
      ?{endgameRecovery:(({lastGun,...rest})=>({...rest,...(validLastGun(lastGun)?{lastGun:validLastGun(lastGun)}:{})}))(saved.endgameRecovery)}:{}),
    ...(Array.isArray(saved.objectiveSearch)?{objectiveSearch:saved.objectiveSearch.filter(p=>Number.isInteger(p.x)&&p.x>=0&&p.x<10&&Number.isInteger(p.y)&&p.y>=0&&p.y<20&&Number.isFinite(p.at)).slice(-40).map(p=>({...p}))}:{}),
    ...(saved.tuning?{tuning:{...enemyDefaults(getTrainingLevel(difficulty).id),...saved.tuning}}:{}),
    ...(saved.tactics?{tactics:structuredClone(saved.tactics)}:{}),
    ...(saved.academy?{academy:structuredClone(saved.academy)}:{}),
    ...(saved.advice?{advice:saved.advice}:{}),
    ...(saved.adviceStage&&Number.isFinite(saved.adviceStage.until)&&Number.isFinite(saved.adviceStage.depth)?{adviceStage:{...saved.adviceStage}}:{}),
    ...(saved.rearThreat&&Number.isFinite(saved.rearThreat.until)?{rearThreat:{...saved.rearThreat}}:{}),
    strategy: ['defensive', 'balanced', 'aggressive'].includes(saved.strategy ?? '') ? saved.strategy! : 'balanced',
    lastAction: typeof saved.lastAction === 'number' && Number.isFinite(saved.lastAction) && saved.lastAction >= 0 ? saved.lastAction : 0,
    lastStrategy: typeof saved.lastStrategy === 'number' && Number.isFinite(saved.lastStrategy) && saved.lastStrategy >= 0 ? saved.lastStrategy : 0,
    lastAdvance: typeof saved.lastAdvance === 'number' && Number.isFinite(saved.lastAdvance) && saved.lastAdvance >= 0 ? saved.lastAdvance : 0,
    ...(saved.recentManeuvers?{recentManeuvers:saved.recentManeuvers.filter(p=>typeof p.key==='string'&&p.key.length<80&&Number.isFinite(p.at)).slice(-12).map(p=>({...p}))}:{}),
    ...(saved.decision&&Number.isFinite(saved.decision.at)&&Number.isFinite(saved.decision.score)?{decision:{...saved.decision}}:{}),
    ...(saved.maneuver && Number.isInteger(saved.maneuver.axis) && saved.maneuver.axis>=0 && saved.maneuver.axis<10 && Number.isFinite(saved.maneuver.until) ? {maneuver:{...saved.maneuver}} : {}),
    artillery: {
      ...(Array.isArray(memory?.shots)?{shots:memory.shots.filter(p=>p&&typeof p.id==='string'&&p.id.length<140&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.at)).slice(-100).map(p=>({...p}))}:{}),
      ...(Array.isArray(memory?.warnedShots)?{warnedShots:memory.warnedShots.filter(id=>typeof id==='string'&&id.length<140).slice(-100)}:{}),
      ...(Array.isArray(memory?.spotters)?{spotters:memory.spotters.filter(id=>typeof id==='string'&&id.length<200).slice(-200)}:{}),
      lastHp: typeof memory?.lastHp === 'number' && Number.isFinite(memory.lastHp) && memory.lastHp >= 0 ? memory.lastHp : null,
      compromised: Array.isArray(memory?.compromised) ? memory.compromised.filter(p => p
        && Number.isInteger(p.x) && Number.isInteger(p.y)
        && p.x >= 0 && p.x < GRID.cols && p.y >= 0 && p.y < GRID.rows)
        .slice(-GRID.cols * GRID.rows).map(p => ({ x: p.x, y: p.y, at:Number.isFinite(p.at)?p.at!:0 })) : [],
      evacuatedAt:Number.isFinite(memory?.evacuatedAt)?memory!.evacuatedAt!:-1,
      reliefSources: Array.isArray(memory?.reliefSources)
        ? memory.reliefSources.filter(id => typeof id === 'string').slice(-GRID.cols * GRID.rows) : [],
      targets: Array.isArray(memory?.targets) ? memory.targets.filter(p => p && typeof p.key === 'string'
        && typeof p.seenAt === 'number' && Number.isFinite(p.seenAt) && p.seenAt >= 0)
        .slice(-400).map(p => ({ key: p.key, seenAt: p.seenAt })) : [],
    },
  }
}

function observedEnemies(state: GameState, control: BotControl, current?:ReturnType<typeof currentContacts>): Enemy[] {
  if(experimental(state))return reportedTroops(state,botSide(control),current)
  return [...enemyBases(state, control), ...state.outposts.filter(p => p.side === opposingSide(control)),
    ...state.columns.filter(p => p.side === opposingSide(control) && !p.arrived)]
    .filter(p => p.troops > 0 && (canSideObserveCell(state, botSide(control), p.x, p.y)
      // Direct contact with our own gun is observable even without a spotter.
      || ownArt(state, control).hp > 0 && inGunContact(ownArt(state, control), p)))
    .map(p => ({ id: p.id, x: p.x, y: p.y, troops: p.troops }))
}

export function updateBot(state: GameState, bot: BotCtx, control: BotControl = {}): PlayerAction[] {
  if (state.phase !== 'playing') return []
  control={...control,tuning:control.tuning??bot.tuning??enemyDefaults(bot.difficulty)}
  const plans=control.tuning!.tacticalPlans?.filter(p=>p.mode===(control.tacticalMode??'battalion'))
  control={...control,tuning:{...control.tuning!,tacticalPlans:plans}}
  const tacticalPlan=plans?.find(p=>p.mapId===state.match.mapId)??plans?.find(p=>p.mapId==='any')
  if(tacticalPlan)control={...control,tuning:{...control.tuning!,...tacticalPlan.settings}}
  // Caller (player/commander) constraints, before staff advice adds its own.
  const commanded:Pick<BotControl,'objective'|'forbiddenCells'>={objective:control.objective,forbiddenCells:control.forbiddenCells}
  if(bot.advice&&bot.advice.until>state.time&&!control.objective){
   const a=bot.advice.plan,defensive=a.posture==='hold'||a.posture==='support';
   if(bot.adviceStage?.until!==bot.advice.until)bot.adviceStage={until:bot.advice.until,depth:a.depth};
   const stage=bot.adviceStage;
   // A cloud attack axis is a maneuver, not a permanent stop at its first waypoint.
   if(a.posture==='attack'&&state.outposts.some(p=>p.side===botSide(control)&&p.ready&&p.troops>=6&&depth(p.y,control)>=stage.depth&&Math.abs(p.x-a.axis)<=1))bot.adviceStage.depth=Math.min(18,bot.adviceStage.depth+3);
   control={...control,objective:{x:a.axis,y:worldRow(defensive?Math.min(a.depth,7):bot.adviceStage.depth,control)}};
   if(defensive){const blocked=new Set(control.forbiddenCells);for(let y=0;y<20;y++)for(let x=0;x<10;x++)if(depth(y,control)>9)blocked.add(`${x},${y}`);control.forbiddenCells=blocked}
  }
  // Own damage/contact are known every tick, including between decision cycles.
  const gun = ownArt(state, control)
  // Older saved battles have no memory; a damaged gun is conservatively exposed.
  if (gun.suppressed || gun.hp < (bot.artillery.lastHp ?? 9)) {
    rememberGunPosition(bot, gun, state.time)
  }
  const tempo=bot.tempoRules===TEMPO_RULES?bot.tempo??=restoreTempoMemory(undefined):undefined
  // Own gun damage is a new event the moment it is felt.
  if(tempo&&gun.hp<(bot.artillery.lastHp??gun.hp))noteTempoEvent(tempo,state.time)
  bot.artillery.lastHp = gun.hp
  const counterBranch=tacticalPlan?.branches.find(b=>b.counterBattery&&b.when==='gun_seen'&&state.time>=b.after)
  if(counterBranch)observeFiringLine(state,botSide(control),bot.artillery)
  observeIncomingArtillery(state,bot,control)
  // An exhausted order budget leaves nothing to decide: skip observation until
  // the oldest counted order leaves the window, then decide at once.
  if(tempo&&tempoExhausted(tempo,tempoLimit(bot.difficulty),state.time))return []
  const level = getTrainingLevel(bot.difficulty)
  const strategyDue = state.time - bot.lastStrategy >= Math.min(level.strategyInterval,interval(bot,control))
  const actionDue = state.time - bot.lastAction + 1e-9 >= interval(bot, control)
  // Observation only informs a decision; avoid rescanning every simulation tick.
  if (!strategyDue && !actionDue) return []
  const contacts=!!bot.defenseRules&&experimental(state)?currentContacts(state,botSide(control)):undefined
  const enemies = observedEnemies(state, control,contacts)
  const sightings=contacts?.filter(c=>c.kind==='troops'&&c.confidence==='confirmed').map(c=>({id:c.key,x:c.x,y:c.y,troops:c.estimate}))??enemies
  if(bot.defenseRules===2){
    control={...control,movementSafety:{enemies,pressure:new Map()}}
    if(!control.priorityOrder&&!control.ordersFirst)control.sourceKeep=mergeSourceKeep(control.sourceKeep,standingScreenKeep(state,control))
  }
  observeEndgameProgress(state,bot,enemies,control)
  observeGunSpotters(state,bot,enemies,control)
  // A newly observed target does not give a same-tick shot. Refresh acquisition
  // on observation cycles; an observed loss of sight clears it. Movement keeps
  // the same ID. Do not add expensive sight scans to every simulation tick.
  const seen = new Map(bot.artillery.targets.map(p => [p.key, p.seenAt]))
  const targets = new Set(enemies.map(targetKey))
  if (observedGun(state,control)) targets.add(`artillery:${opposingSide(control)}`)
  bot.artillery.targets = [...targets].map(key => ({ key, seenAt: seen.get(key) ?? state.time }))
  if(tempo&&[...targets].some(key=>!seen.has(key)))noteTempoEvent(tempo,state.time)
  if (enemies.some(p => Math.hypot(p.x - gun.x, p.y - gun.y) <= CONFIG.artilleryGroundDetectRange)) {
    rememberGunPosition(bot, gun, state.time)
  }
  if (strategyDue) {
    const own = [...ownBases(state, control), ...state.outposts.filter(p => p.side === botSide(control))]
      .reduce((sum, p) => sum + p.troops, 0)
    const knownEnemy = enemies.reduce((sum, p) => sum + p.troops, 0)
    bot.strategy = enemies.length === 0 ? 'balanced' : own < knownEnemy * (bot.defenseRules===2?1.15:.7) ? 'defensive' : 'aggressive'
    bot.lastStrategy = state.time
  }
  if (state.time - bot.lastAction + 1e-9 < interval(bot, control)) return []
  // A new contact or hit is answered no earlier than the reaction delay.
  if(tempo&&tempoHold(tempo,state.time))return []
  // One shared command clock for infantry, firing, gun movement and rescue.
  // Reset to now, never catch up by issuing orders missed during a pause.
  bot.lastAction = state.time
  // doctrineRules:1 — commander intent; explicit commander orders keep their authority.
  if(bot.doctrineRules===DOCTRINE_RULES&&!control.priorityOrder&&!control.ordersFirst&&!control.urgentOrder&&!commanded.objective)control=doctrineStep(state,bot,control,enemies,sightings)
  if(!tempo&&!control.doctrine)return decideOrders(state,bot,control,enemies,sightings,gun,commanded,tacticalPlan,counterBranch)
  // A doctrine without an order budget still filters orders through its hook.
  if(!tempo)return decideOrders(state,bot,{...control,tempo:beginTempoDecision({orders:[]},1e6,state.time,control.orderValue)},enemies,sightings,gun,commanded,tacticalPlan,counterBranch)
  const decision=beginTempoDecision(tempo,tempoLimit(bot.difficulty),state.time,control.orderValue)
  const actions=decideOrders(state,bot,{...control,tempo:decision},enemies,sightings,gun,commanded,tacticalPlan,counterBranch)
  finishTempoDecision(tempo,decision,actions.length,state.time)
  return actions
}

/** Mark which branch is about to spend an order (tempoRules value ranking). */
function tempoStage(control:BotControl,stage:TempoStage):void { if(control.tempo)control.tempo.stage=stage }

function decideOrders(state:GameState,bot:BotCtx,control:BotControl,enemies:Enemy[],sightings:Enemy[],gun:ReturnType<typeof ownArt>,commanded:Pick<BotControl,'objective'|'forbiddenCells'>,tacticalPlan:NonNullable<EnemyTuning["tacticalPlans"]>[number]|undefined,counterBranch:TacticalBranch|undefined):PlayerAction[] {
  // Determined once per decision from visible state; read via resolveField.
  const conditionalBranch=activeConditionalBranch(state,bot,enemies,control)
  if(conditionalBranch)control={...control,conditionalBranch}
  if(bot.tactics?.pending?.observeUntil!==undefined&&(enemies.length||observedGun(state,control)||gun.suppressed||control.objective||control.holdPosition))delete bot.tactics.pending.observeUntil
  if(control.ordersFirst&&(gunNeedsEvacuation(bot,gun)||gun.suppressed)){
    // Gun rescue gets the same command clock as ordinary attack/assembly orders.
    // Legacy guns need relief; mobile brigade guns can evacuate contact.
    tempoStage(control,'rescue')
    const rescue=protectArtillery(state,bot,enemies,{...control,allowedSourceIds:control.emergencySourceIds??control.allowedSourceIds})
    if(rescue!==null){
      // A pinned gun may have no nearby stationary rescuers. Its battalion can
      // still recall an advancing column on this same command slot.
      if(!rescue.length){const urgent=control.urgentOrder?.();if(urgent){if(bot.tactics?.pending?.observeUntil!==undefined)delete bot.tactics.pending.observeUntil;return [urgent]}}
      return rescue
    }
  }
  tempoStage(control,'command')
  const urgent=control.urgentOrder?.();if(urgent){if(bot.tactics?.pending?.observeUntil!==undefined)delete bot.tactics.pending.observeUntil;return [urgent]}
  if(control.ordersFirst){const directed=control.priorityOrder?.(new Set());if(directed){if(bot.tactics?.pending?.observeUntil!==undefined)delete bot.tactics.pending.observeUntil;return [directed]}}
  if(bot.finaleRules===FINALE_RULES){
    // The battle ends only at a gun. Race it explicitly before a hopeless rescue
    // can hold every command slot or a stale raid report can pull the attack away.
    tempoStage(control,'finale')
    const finale=finaleDecision(state,bot,sightings,enemies,control,commanded)
    if(finale.actions)return finale.actions
    control=finale.control
  }
  tempoStage(control,'rescue')
  const protection = protectArtillery(state, bot, enemies, control)
  // During a finale race an empty rescue does not freeze the battalion.
  if (protection !== null && !(control.finaleRace&&!protection.length)) return protection
  // doctrineRules: a triggered reserve answers a penetration whole, before the
  // piecemeal interception of the perimeter logic.
  if(control.doctrine){
    tempoStage(control,'doctrine')
    const reserve=doctrineAct(state,bot,control,enemies,true)
    if(reserve)return [reserve]
  }
  // Consult fresh sightings before optional fire, recovery or a learned advance.
  // Brigade controllers already have their own bounded, multi-contact planner.
  if(!!bot.defenseRules&&!control.priorityOrder&&!control.ordersFirst&&(sightings.some(e=>depth(e.y,control)<=8)||bot.rearThreat&&bot.rearThreat.until>state.time)){
    tempoStage(control,'threat')
    const threat=perimeterDefense(state,bot,sightings,control,true)
    if(threat.action)return [threat.action]
    control={...control,sourceKeep:mergeSourceKeep(control.sourceKeep,threat.keep)}
  }
  const origin=bot.artillery.counterOrigin
  if(counterBranch && tacticalPlan && origin && state.time-origin.at>=AIM_REACTION_SECONDS && state.time-origin.at<=10 &&
     !control.holdFire && !control.objective && !observedGun(state,control) &&
     !enemies.some(e=>Math.hypot(e.x-gun.x,e.y-gun.y)<=4)){
    tempoStage(control,'fire')
    const action=botFire(state,origin.x,origin.y,control)
    if(action){
     const memory=bot.tactics
     if(memory?.planId===tacticalPlan.id&&memory.version===tacticalPlan.version){
      memory.events.push({seconds:state.time,planId:tacticalPlan.id,version:tacticalPlan.version,commander:tacticalPlan.commander,branch:counterBranch.id,condition:'observed_shell',status:'ordered',reason:'Ответный огонь по предполагаемой позиции. Через два наблюдаемых положения снаряда проходит линия к одной клетке огневой полосы.',target:{x:origin.x,y:origin.y},action:structuredClone(action),counterBattery:origin})
      if(memory.events.length>600){memory.events.shift();memory.dropped++}
     }
     delete bot.artillery.counterOrigin
     return [action]
    }
  }
  if(control.doctrine){
    // The plan's orders outrank optional fire support and routine placement.
    tempoStage(control,'doctrine')
    const planned=doctrineAct(state,bot,control,enemies)
    if(planned)return [planned]
  }
  if(!control.holdFire&&!Object.keys(control.tuning!.academySkills??{}).some(k=>['skill-26','skill-27','skill-28'].includes(k))&&(enemies.length||observedGun(state,control))){
    tempoStage(control,'fire')
    const support=doAction(state,bot,enemies,{...control,holdPosition:true,allowedSourceIds:new Set()})
    if(support){if(support.type==='artillery'){bot.academy??={};bot.academy.lastFire=state.time}return [support]}
  }
  // An exhausted battalion cannot wait for an impossible minimum attack
  // group forever. Re-plan through ordinary legal orders before optional
  // learned waits, while emergency rescue and explicit commands retain priority.
  tempoStage(control,'recovery')
  const recovery=control.finaleRace?null:recoverEndgame(state,bot,enemies,control)
  if(recovery)return [recovery]
  const reconSkills=Object.fromEntries(Object.entries(control.tuning!.academySkills??{}).filter(([id])=>['skill-01','skill-08','skill-18'].includes(id)))
  if(Object.keys(reconSkills).length&&!control.holdPosition&&!control.priorityOrder&&!control.ordersFirst){
    // Observed raids are an immediate safety obligation. The learned scouting
    // sequence may precede routine garrison placement, but never interception.
    tempoStage(control,'threat')
    const threat=perimeterDefense(state,bot,sightings,control,true)
    if(threat.action)return [threat.action]
    // Reconnaissance must have a command slot before routine infantry advances
    // reveal the approach themselves. Safety, fire support and explicit orders
    // retain priority; this only changes a verified reconnaissance policy.
    const reconControl={...control,sourceKeep:mergeSourceKeep(control.sourceKeep,threat.keep),holdPosition:control.holdPosition,tuning:{...control.tuning!,academySkills:reconSkills}}
    tempoStage(control,'reconnaissance')
    const scout=reconControl.holdPosition?undefined:academyDecision(state,bot,enemies,reconControl,(p,x,y,percent,blocked)=>deployFrom(state,p,x,y,percent,blocked?{...reconControl,forbiddenCells:blocked}:reconControl),(x,y)=>botFire(state,x,y,reconControl))
    if(scout!==undefined){
      if(scout)return [scout]
      // Waiting for observation is not a suspension of rear protection. Use
      // the normal command slot for garrisons while keeping the scout itself
      // out of those assignments; routine advances still wait for its report.
      const id=bot.academy?.scoutId
      const home=bot.academy?.scoutHome
      const guardControl={...control,allowedSourceIds:new Set([...ownBases(state,control),...state.outposts.filter(p=>p.side===botSide(control))].filter(p=>allowed(p,control)&&p.id!==id&&p.id!==`${id}:outpost`&&!(home&&p.x===home.x&&p.y===home.y)).map(p=>p.id))}
      tempoStage(control,'perimeter')
      const guard=perimeterDefense(state,bot,sightings,guardControl)
      return guard.action?[guard.action]:[]
    }
    if(bot.academy?.scoutId){
      const id=bot.academy.scoutId
      control={...control,allowedSourceIds:new Set([...ownBases(state,control),...state.outposts.filter(p=>p.side===botSide(control))].filter(p=>allowed(p,control)&&p.id!==id&&p.id!==`${id}:outpost`).map(p=>p.id))}
    }
  }
  const assembly=bot.academy?.assembly
  if(control.tuning!.academySkills?.['skill-13']&&assembly&&['gathering','advancing'].includes(assembly.phase)){
    if(control.holdPosition||control.priorityOrder||control.ordersFirst)assembly.phase='aborted'
    else{
      // A formation already being assembled owns its rally. Routine perimeter
      // placement must not march that core away while contributors are in flight.
      // The real raid interceptor still precedes every optional assembly step.
      tempoStage(control,'threat')
      const threat=perimeterDefense(state,bot,sightings,control,true)
      if(threat.action){assembly.phase='aborted';return [threat.action]}
      if(bot.rearThreat&&bot.rearThreat.until>state.time)assembly.phase='aborted'
      else{
        tempoStage(control,'assembly')
        const assemblyControl={...control,sourceKeep:mergeSourceKeep(control.sourceKeep,threat.keep),tuning:{...control.tuning!,academySkills:{'skill-13':control.tuning!.academySkills['skill-13']}}}
        const action=academyDecision(state,bot,enemies,assemblyControl,(p,x,y,percent,blocked)=>deployFrom(state,p,x,y,percent,blocked?{...assemblyControl,forbiddenCells:blocked}:assemblyControl),(x,y)=>botFire(state,x,y,assemblyControl))
        if(action!==undefined)return action?[action]:[]
      }
    }
  }
  tempoStage(control,'perimeter')
  const perimeter = !control.ordersFirst ? perimeterDefense(state,bot,sightings,control) : {action:null,held:new Set<string>(),keep:new Map<string,number>()}
  if(perimeter.action)return [perimeter.action]
  tempoStage(control,'command')
  const directed = !control.ordersFirst&&control.priorityOrder?.(perimeter.held)
  if (directed){if(bot.tactics?.pending?.observeUntil!==undefined)delete bot.tactics.pending.observeUntil;return [directed]}
  const permitted = new Set([...ownBases(state,control),...state.outposts.filter(p=>p.side===botSide(control))].filter(p=>allowed(p,control)&&(!perimeter.held.has(p.id)||p.troops>=(perimeter.keep.get(p.id)??0)+(reservesExhausted(state,control)?1:6))).map(p=>p.id))
  const learnedControl={...control,allowedSourceIds:permitted,sourceKeep:mergeSourceKeep(control.sourceKeep,perimeter.keep),holdPosition:control.holdPosition||!control.finaleRace&&!!bot.rearThreat&&bot.rearThreat.until>state.time}
  tempoStage(control,'plan')
  const tactical=tacticalDecision(state,bot,enemies,learnedControl,(p,x,y,percent)=>deployFrom(state,p,x,y,percent,learnedControl))
  if(tactical!==undefined)return tactical?[tactical]:[]
  const learned=academyDecision(state,bot,enemies,learnedControl,(p,x,y,percent,blocked)=>deployFrom(state,p,x,y,percent,blocked?{...learnedControl,forbiddenCells:blocked}:learnedControl),(x,y)=>botFire(state,x,y,learnedControl))
  if(learned!==undefined)return learned?[learned]:[]
  tempoStage(control,'routine')
  const action = doAction(state, bot, enemies, learnedControl)
  return action ? [action] : []
}

/** A learned maneuver may add defensive minima, never lower the caller's. */
function mergeSourceKeep(explicit:BotControl['sourceKeep'],defence:ReadonlyMap<string,number>):Map<string,number>{
 const merged=new Map(explicit)
 for(const [id,count] of defence)merged.set(id,Math.max(merged.get(id)??0,count))
 return merged
}

/** Exhaustion of replacements alone does not turn a full battalion into remnants. */
function smallFiniteArmy(state:GameState,control:BotControl):boolean {
 return [...ownBases(state,control),...state.outposts.filter(p=>p.side===botSide(control)),...state.columns.filter(p=>p.side===botSide(control)&&!p.arrived)].reduce((n,p)=>n+p.troops,0)<=50
}

/** Preserve existing flank observation while an assault assembles elsewhere.
 * Only one foremost post on each flank is retained, not every scattered fragment. */
function standingScreenKeep(state:GameState,control:BotControl):Map<string,number>{
 const keep=new Map<string,number>()
 if(reservesExhausted(state,control)&&smallFiniteArmy(state,control))return keep
 const own=state.outposts.filter(p=>p.side===botSide(control)&&p.ready&&p.troops>0)
 const total=[...ownBases(state,control),...own,...state.columns.filter(p=>p.side===botSide(control)&&!p.arrived)].reduce((n,p)=>n+p.troops,0)
 if(control.tuning!.flankDefense>0)for(const right of [false,true]){
  const post=own.filter(p=>(right?p.x>=7:p.x<=2)&&depth(p.y,control)>=2&&depth(p.y,control)<=7)
   .sort((a,b)=>depth(b.y,control)-depth(a.y,control)||b.troops-a.troops||a.id.localeCompare(b.id))[0]
  if(post)keep.set(post.id,Math.min(post.troops,Math.max(4,Math.min(16,Math.floor(total*.06)))))
 }
 const gun=ownArt(state,control)
 if(gun.hp>0&&control.tuning!.rearDefense>0){
  const post=own.filter(p=>Math.max(Math.abs(p.x-gun.x),Math.abs(p.y-gun.y))<=2)
   .sort((a,b)=>Math.hypot(a.x-gun.x,a.y-gun.y)-Math.hypot(b.x-gun.x,b.y-gun.y)||b.troops-a.troops||a.id.localeCompare(b.id))[0]
  if(post)keep.set(post.id,Math.max(keep.get(post.id)??0,Math.min(post.troops,Math.max(4,Math.min(12,Math.floor(total*.04))))))
 }
 return keep
}

/** Reject a march through a known, materially stronger firing position. The
 * fallback and learned maneuvers use this same admission check. Retreats and
 * own-half emergency relief remain available; concealed forces are never read. */
function safeAdvance(state:GameState,source:Position,target:Cell,count:number,control:BotControl):boolean {
 if(depth(target.y,control)<=depth(source.y,control)||depth(target.y,control)<=7)return true
 const enemies=control.movementSafety!.enemies
 if(!enemies.length)return true
 const route=experimental(state)?fieldPath(state.match.mapId,{col:source.x,row:source.y},{col:target.x,row:target.y},count,control.forbiddenCells)
  :findPath(state.match.mapId,{col:source.x,row:source.y},{col:target.x,row:target.y},control.forbiddenCells)
 if(!route)return false
 const friendly=[...ownBases(state,control),...state.outposts.filter(p=>p.side===botSide(control)&&p.ready)]
 for(const cell of route.slice(1)){
  const key=`${cell.col},${cell.row}`,cache=control.movementSafety!.pressure
  let pressure=cache.get(key)
  if(pressure===undefined){
   const defenders=enemies.filter(e=>(Math.hypot(e.x-cell.col,e.y-cell.row)<=troopsToTier(e.troops)||Math.max(Math.abs(e.x-cell.col),Math.abs(e.y-cell.row))<=1.05)&&hasLineOfSight(state.match.mapId,{col:Math.round(e.x),row:Math.round(e.y)},cell,state.match.terrainRules))
   pressure=defenders.reduce((n,e)=>n+e.troops/Math.max(.25,getDirectDamageTakenMultiplier(state.match.mapId,Math.round(e.x),Math.round(e.y))),0)
   cache.set(key,pressure)
  }
  if(!pressure)continue
  const support=friendly.filter(p=>p.id!==source.id&&Math.hypot(p.x-cell.col,p.y-cell.row)<=2&&hasLineOfSight(state.match.mapId,{col:p.x,row:p.y},cell,state.match.terrainRules)).reduce((n,p)=>n+p.troops*.5,0)
  const own=(count+support)/Math.max(.25,getDirectDamageTakenMultiplier(state.match.mapId,cell.col,cell.row))
  // Local numerical equality in open ground is not an excuse for repeatedly
  // feeding small groups into a prepared defender; assemble or change axis.
  if(pressure*Math.max(1.1,(resolveField(control.tuning,'concentration',control.conditionalBranch)??110)/100)>own)return false
 }
 return true
}

/** Terrain-aware standing flank screens and a gun guard, independent of the attack axis. */
export function perimeterAssignments(state:GameState,control:BotControl):Array<Cell&{troops:number}> {
 const tuning=control.tuning!,side=botSide(control),gun=ownArt(state,control)
 const total=[...ownBases(state,control),...state.outposts.filter(p=>p.side===side),...state.columns.filter(p=>p.side===side&&!p.arrived)].reduce((n,p)=>n+p.troops,0)
 const chosen:Array<Cell&{troops:number}>=[]
 const requests=[{x:1,d:4,strength:tuning.flankDefense,kind:'left'},{x:8,d:4,strength:tuning.flankDefense,kind:'right'},{x:Math.round(gun.x),d:Math.min(2,depth(gun.y,control)+1),strength:tuning.rearDefense,kind:'rear'}]
 for(const request of requests){
  const troops=Math.min(45,Math.floor(total*(request.kind==='rear'?.12:.2)*request.strength/100));if(troops<4)continue
  const cells:Array<Cell&{score:number}>=[]
  for(let d=1;d<=6;d++)for(let x=0;x<10;x++){
   const y=worldRow(d,control)
   if(request.kind==='left'&&(x>2||d<3)||request.kind==='right'&&(x<7||d<3)||request.kind==='rear'&&(d>3||Math.abs(x-request.x)>2))continue
   if(!getMapCell(state.match.mapId,x,y).layers.passable||control.forbiddenCells?.has(`${x},${y}`)||[...state.blueBases,...state.redBases].some(b=>b.x===x&&b.y===y)||chosen.some(p=>p.x===x&&p.y===y))continue
   cells.push({x,y,score:Math.abs(x-request.x)*2+Math.abs(d-request.d)+getDirectDamageTakenMultiplier(state.match.mapId,x,y)*.5})
  }
  cells.sort((a,b)=>a.score-b.score||a.x-b.x||a.y-b.y)
  if(cells[0])chosen.push({x:cells[0].x,y:cells[0].y,troops})
 }
 return chosen
}

function reservesExhausted(state:GameState,control:BotControl):boolean {
 return reinforcementRemaining(state,botSide(control))===0
}

/** Watch only facts available to this seat. Gun repositioning, cooldowns and
 * command counters do not disguise a motionless ground force as progress. */
function observeEndgameProgress(state:GameState,bot:BotCtx,enemies:Enemy[],control:BotControl):void {
 if(!reservesExhausted(state,control))return
 const side=botSide(control)
 const own=[...ownBases(state,control),...state.outposts.filter(p=>p.side===side),...state.columns.filter(p=>p.side===side&&!p.arrived)].filter(p=>p.troops>0)
 if(!own.length)return
 const position=(p:Cell)=>`${Math.round(p.x*100)},${Math.round(p.y*100)}`
 const cells=new Map<string,number>()
 for(const p of own){const key=position(p);cells.set(key,(cells.get(key)??0)+p.troops)}
 const locations=[...cells.keys()].sort()
 // Track bounded identities solely to confirm movement. A casualty removing
 // a position, or an order changing an outpost into a column at the same
 // coordinates, must not be reported as a completed maneuver.
 const movement=own.map(p=>[p.id.replace(/:outpost$/,''),Math.round(p.x*100),Math.round(p.y*100)] as const)
  .sort((a,b)=>a[0].localeCompare(b[0])).slice(0,128)
 const positions=JSON.stringify(movement)
 const observed=enemies.map(p=>`${position(p)}:${Math.round(p.troops*1000)}`).sort().join('|')
 const signature=String(deterministicHash(state.match.seed,'endgame-field',locations.map(k=>`${k}:${Math.round(cells.get(k)!*1000)}`).join('|'),observed,ownArt(state,control).hp))
 const memory=bot.endgameRecovery
 if(!memory){bot.endgameRecovery={signature,positions,lastProgressAt:state.time,attempts:0,acceptedOrders:0};return}
 if(memory.signature!==signature){memory.signature=signature;memory.lastProgressAt=state.time}
 if(memory.positions!==positions){
  try{
   const previous:unknown=JSON.parse(memory.positions)
   if(Array.isArray(previous)){
    const previousPositions=new Map(previous.filter(p=>Array.isArray(p)&&p.length===3&&typeof p[0]==='string').map(p=>[p[0],p] as [string,unknown[]]))
    if(movement.some(([id,x,y])=>{const before=previousPositions.get(id);return before&&(before[1]!==x||before[2]!==y)}))memory.lastMovementAt=state.time
   }
  }catch{/* Older or malformed optional movement evidence is not an observation. */}
  memory.positions=positions
 }
}

/** No force-size or coordination threshold may strand the last legal troops.
 * This is a recovery of command execution, not a result timer: every effect
 * still comes from deployTroops, physical travel and ordinary combat. */
function recoverEndgame(state:GameState,bot:BotCtx,enemies:Enemy[],control:BotControl):PlayerAction|null {
 const memory=bot.endgameRecovery
 if(!memory||!reservesExhausted(state,control)||state.time-memory.lastProgressAt<(bot.endgameRules===ENDGAME_RULES?10:30)
   ||state.time-(memory.lastAttemptAt??-Infinity)<5||control.holdPosition||control.priorityOrder||control.ordersFirst
   ||bot.advice&&bot.advice.until>state.time&&['hold','support'].includes(bot.advice.plan.posture))return null
 memory.firstDetectedAt??=state.time;memory.lastAttemptAt=state.time;memory.attempts++
 const side=botSide(control)
 const own:Position[]=[...ownBases(state,control),...state.outposts.filter(p=>p.side===side&&p.ready)]
 const free=(p:Position)=>Math.max(0,Math.floor(p.troops-(control.sourceKeep?.get(p.id)??0)))
 const sources=own.filter(p=>allowed(p,control)&&free(p)>=1&&!p.withdrawalLocked&&!isGroundPositionInContact(state,p))
  .sort((a,b)=>free(b)-free(a)||depth(b.y,control)-depth(a.y,control)||a.x-b.x||a.id.localeCompare(b.id))
 const bases=[...state.blueBases,...state.redBases]
 const valid=(p:Cell)=>Number.isInteger(p.x)&&Number.isInteger(p.y)&&p.x>=0&&p.x<GRID.cols&&p.y>=0&&p.y<GRID.rows
  &&getMapCell(state.match.mapId,p.x,p.y).layers.passable&&!control.forbiddenCells?.has(`${p.x},${p.y}`)
  &&!bases.some(b=>b.x===p.x&&b.y===p.y)
 const accepted=(source:Position,target:Cell,reason:NonNullable<BotEndgameRecovery['reason']>)=>{
  if(!valid(target)||source.x===target.x&&source.y===target.y)return null
  if(state.columns.some(c=>c.side===side&&!c.arrived&&c.tx===target.x&&c.ty===target.y))return null
  const blocked=new Set(control.forbiddenCells)
  // Avoid routes dominated by observed superior forces. Hidden opponents are
  // handled by normal sight/contact in the engine, never consulted here.
  for(const enemy of enemies)if(enemy.troops>free(source)*1.25){
   const range=troopsToTier(enemy.troops)
   for(let y=0;y<GRID.rows;y++)for(let x=0;x<GRID.cols;x++)if(Math.hypot(x-enemy.x,y-enemy.y)<=range+.1)blocked.add(`${x},${y}`)
  }
  const path=experimental(state)?fieldPath(state.match.mapId,{col:source.x,row:source.y},{col:target.x,row:target.y},free(source),blocked)
    :findPath(state.match.mapId,{col:source.x,row:source.y},{col:target.x,row:target.y},blocked)
  if(!path||path.length<2)return null
  const committed=free(source)
  const action=deployFrom(state,source,target.x,target.y,100,{...control,forbiddenCells:blocked})
  if(action){
   memory.acceptedOrders++;memory.lastOrderAt=state.time;memory.reason=reason
   bot.lastAdvance=state.time
   bot.decision={at:state.time,alternatives:sources.length,score:committed,reason:reason==='regroup'?'Перегруппировать оставшиеся силы после исчерпания резерва':reason==='engage'?'Продолжить движение к наблюдаемой цели оставшимися силами':'Продолжить поиск цели оставшимися силами'}
  }
  return action
 }
 if(!control.objective&&sources.length>1){
  // A deterministic anchor prevents equal fragments from trading places.
  // Distance changes travel time, not whether two remnants may ever regroup.
  const anchor=sources[0]
  if(!('lastRegen'in anchor))for(const source of sources.slice(1,9)){
   const action=accepted(source,anchor,'regroup');if(action)return action
  }
 }
 const hunting=bot.endgameRules===ENDGAME_RULES,seen=observedGun(state,control)
 // endgameRules:1 — the last report of the enemy gun stays the objective until
 // the cell is seen (or reached) without it.
 if(hunting){
  if(seen)memory.lastGun={x:Math.round(seen.x),y:Math.round(seen.y),at:state.time}
  else if(memory.lastGun&&(canSideObserveCell(state,side,memory.lastGun.x,memory.lastGun.y)||own.some(p=>p.troops>0&&Math.max(Math.abs(p.x-memory.lastGun!.x),Math.abs(p.y-memory.lastGun!.y))<=1)))delete memory.lastGun
 }
 const gun=seen??(hunting?memory.lastGun:undefined),search=!control.objective&&!gun?searchEnemyRear(state,bot,control):undefined
 for(const source of sources.slice(0,8)){
  const objective=control.objective??(gun?{x:Math.round(gun.x),y:Math.round(gun.y)}:search)
  const known=enemies.filter(e=>e.troops<=free(source)*1.25).sort((a,b)=>Math.hypot(a.x-source.x,a.y-source.y)-Math.hypot(b.x-source.x,b.y-source.y))[0]
  const target=objective??(known?{x:Math.round(known.x),y:Math.round(known.y)}:{x:source.x,y:worldRow(19,control)})
  const fallback=[1,8,4,0,9].map(x=>({x,y:worldRow(19,control)}))
  // endgameRules:1 — never "search" the own cell; an unreachable objective falls back to the rear row.
  const candidates=hunting?[target,...fallback].filter(c=>Math.max(Math.abs(c.x-source.x),Math.abs(c.y-source.y))>1)
   :[target,...(!objective?fallback:[])]
  for(const cell of candidates){const action=accepted(source,cell,gun||known?'engage':'search');if(action)return action}
 }
 memory.reason='no_legal_route'
 return null
}

/** finaleRules:1. Orders for the gun race, or the control the ordinary logic
 * continues with. Only visible contacts and the permitted enemy gun report are read. */
function finaleDecision(state:GameState,bot:BotCtx,sightings:Enemy[],enemies:Enemy[],control:BotControl,commanded:Pick<BotControl,'objective'|'forbiddenCells'>):{actions?:PlayerAction[];control:BotControl} {
 // Explicit player/commander orders keep their existing authority.
 if(commanded.objective||control.holdPosition||control.priorityOrder||control.ordersFirst)return {control}
 const side=botSide(control),gun=ownArt(state,control),enemyGun=observedGun(state,control)
 const free=(p:Position)=>Math.floor(p.troops-(control.sourceKeep?.get(p.id)??0))
 const sources:FinaleSource[]=[...ownBases(state,control),...state.outposts.filter(p=>p.side===side&&p.ready)]
  .filter(p=>allowed(p,control)&&!p.withdrawalLocked&&p.troops>0&&free(p)>=1&&!isGroundPositionInContact(state,p))
  .map(p=>({id:p.id,x:p.x,y:p.y,troops:p.troops,free:free(p)}))
 const forbidden=commanded.forbiddenCells
 const route=(source:FinaleSource,to:Cell,stopAdjacent:boolean)=>{
  const target={col:Math.round(to.x),row:Math.round(to.y)}
  const path=experimental(state)?fieldPath(state.match.mapId,{col:source.x,row:source.y},target,source.free,forbidden)
   :findPath(state.match.mapId,{col:source.x,row:source.y},target,forbidden)
  if(!path||path.length<2)return Infinity
  const steps=path.slice(1,stopAdjacent?-1:undefined)
  return steps.reduce((n,c)=>n+1/(CONFIG.troopSpeed*Math.max(.1,getCellMovementMultiplier(state.match.mapId,c.col,c.row))),0)
 }
 const approach=(enemy:Cell,to:Cell)=>Math.max(0,(experimental(state)?Math.abs(enemy.x-to.x)+Math.abs(enemy.y-to.y):Math.max(Math.abs(enemy.x-to.x),Math.abs(enemy.y-to.y)))-CONFIG.artilleryContactRange)/CONFIG.troopSpeed
 const own=[...ownBases(state,control),...state.outposts.filter(p=>p.side===side)].filter(p=>p.troops>0).map(p=>({id:p.id,x:p.x,y:p.y,troops:p.troops}))
 const columns=state.columns.filter(c=>c.side===side&&!c.arrived&&c.troops>0).map(c=>({x:c.x,y:c.y,tx:c.tx,ty:c.ty,troops:c.troops}))
 const race=evaluateFinaleRace({time:state.time,gun,enemyGun:enemyGun?{x:Math.round(enemyGun.x),y:Math.round(enemyGun.y),...(!experimental(state)&&'hp'in enemyGun?{hp:(enemyGun as {hp:number}).hp}:{})}:undefined,
  contacts:sightings,sources,own,columns,route,approach})
 if(!race.active){
  if(bot.finale&&state.time-bot.finale.at>FINALE_DWELL_SECONDS)delete bot.finale
  return {control}
 }
 const mode=chooseFinaleMode(bot.finale,state.time,race)
 const finite=(n:number)=>Number.isFinite(n)?Math.round(n*10)/10:null
 if(bot.finale?.mode!==mode)bot.finale={mode,since:state.time,at:state.time,win:finite(race.win),loss:finite(race.loss)}
 else Object.assign(bot.finale,{at:state.time,win:finite(race.win),loss:finite(race.loss)})
 // Staff advice is not a player order: during a race its hold square and depth
 // limit would only pull the attack away from the gun.
 const raceControl:BotControl={...control,objective:undefined,forbiddenCells:forbidden,finaleRace:true}
 const used=new Set<string>()
 const order=(option:{source:FinaleSource},target:Cell,reason:string,score:number)=>{
  const position=[...ownBases(state,control),...state.outposts].find(p=>p.id===option.source.id)
  if(!position)return null
  const tx=Math.round(target.x),ty=Math.round(target.y)
  const cells:Cell[]=[{x:tx,y:ty}]
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if((dx||dy)&&tx+dx>=0&&tx+dx<GRID.cols&&ty+dy>=0&&ty+dy<GRID.rows)cells.push({x:tx+dx,y:ty+dy})
  cells.sort((a,b)=>Number(b.x===tx&&b.y===ty)-Number(a.x===tx&&a.y===ty)||Math.hypot(a.x-position.x,a.y-position.y)-Math.hypot(b.x-position.x,b.y-position.y)||a.x-b.x||a.y-b.y)
  for(const cell of cells){
   if(cell.x===position.x&&cell.y===position.y)continue
   const action=deployFrom(state,position,cell.x,cell.y,100,raceControl)
   if(action){
    used.add(position.id);bot.lastAdvance=state.time
    bot.decision={at:state.time,alternatives:race.attackers.length+race.interceptors.length,score,reason}
    return action
   }
  }
  return null
 }
 const press=()=>{
  if(race.pressExecuting||!enemyGun)return null
  for(const option of race.attackers)if(!used.has(option.source.id)){const a=order(option,enemyGun,'Финал: наш захват орудия противника опережает угрозу своему орудию',option.seconds);if(a)return a}
  return null
 }
 const intercept=()=>{
  if(race.interceptExecuting||!race.threat)return null
  for(const option of race.interceptors)if(!used.has(option.source.id)){const a=order(option,race.threat,'Финал: перехват группы, угрожающей своему орудию, до завершения захвата',option.seconds);if(a)return a}
  return null
 }
 // One order per command slot: the mode decides which task gets the shared group;
 // the other task uses spare forces when they can still matter.
 const action=mode==='press'?press()??intercept():mode==='intercept'?intercept()??press():null
 if(action)return {actions:[action],control:raceControl}
 // Nearby relief or evacuation of our gun stays available, never the committed attack.
 const rescue=protectArtillery(state,bot,enemies,{...raceControl,allowedSourceIds:new Set(sources.filter(p=>!(enemyGun&&Math.max(Math.abs(p.x-enemyGun.x),Math.abs(p.y-enemyGun.y))<=2)).map(p=>p.id))})
 if(rescue?.length)return {actions:rescue,control:raceControl}
 if(!control.holdFire){
  const support=doAction(state,bot,enemies,{...raceControl,holdPosition:true,allowedSourceIds:new Set()})
  if(support)return {actions:[support],control:raceControl}
 }
 // The race is being run by the committed groups: no regrouping or patrols to
 // squares that cannot affect either gun before the battle is decided.
 if(Number.isFinite(race.loss)&&(race.pressExecuting||race.interceptExecuting))return {actions:[],control:raceControl}
 return {control:raceControl}
}

/** doctrineRules:1. Advance the commander's plan from this seat's facts and
 * attach its order filter and standing positions to the decision. */
function doctrineStep(state:GameState,bot:BotCtx,control:BotControl,enemies:Enemy[],sightings:Enemy[]):BotControl {
 const side=botSide(control),gun=observedGun(state,control)
 const ctx:DoctrineContext={state,side,difficulty:bot.difficulty,enemies,sightings,...(gun?{enemyGun:{x:Math.round(gun.x),y:Math.round(gun.y)}}:{}),
  race:bot.finale?.mode==='press'&&state.time-bot.finale.at<=FINALE_DWELL_SECONDS,reservesLeft:reinforcementRemaining(state,side),
  ...(bot.lessonRules&&bot.lessons&&Object.keys(bot.lessons).length?{lessons:bot.lessons,lessonRules:bot.lessonRules,...(bot.lessonRules===2?{lessonHard:restoreLessonHard(bot.lessonHard)}:{})}:{})}
 if(!bot.doctrine||bot.doctrine.intent.side!==side)bot.doctrine=createDoctrineMemory(bot.doctrineId??chooseDoctrine(state.match.seed,side),side,state.time)
 advanceDoctrine(bot.doctrine,ctx)
 // П14.2 lesson: a shell bursting next to the own gun compromises its position;
 // the ordinary evacuation (protectArtillery) moves it on the next decision.
 const own=ownArt(state,control)
 if(ctx.lessons&&own.hp>0&&!own.moving&&lessonActive(ctx,'P14.2')&&(state.damageNumbers.some(d=>d.visibleTo.includes(side)&&d.alpha>.5&&Math.max(Math.abs(d.originX-own.x),Math.abs(d.originY-own.y))<=1.05)
  ||state.projectiles.some(p=>p.side!==side&&!p.arrived&&Math.hypot(p.x-own.x,p.y-own.y)<=1.5&&canSideObserveCell(state,side,p.x,p.y))))rememberGunPosition(bot,own,state.time)
 const hook=doctrineOrderHook(bot.doctrine,side,reservesExhausted(state,control)&&smallFiniteArmy(state,control),ctx),outer=control.orderValue
 // lessonRules:2 — hard lessons constrain every order of every branch below.
 const memory=bot.doctrine
 if(ctx.lessonRules===2)updateExceptionOutcomes(memory,ctx)
 const gate=ctx.lessonRules===2&&needsLessonGate(memory,ctx)?{lessonGate:(c:OrderCandidate,stage:TempoStage)=>lessonGate(memory,ctx,c,stage)}:{}
 return {...control,doctrine:ctx,...gate,sourceKeep:mergeSourceKeep(control.sourceKeep,doctrineKeep(bot.doctrine,ctx)),
  ...(ctx.lessons&&lessonActive(ctx,'P13.1')?{stopOnReject:true as const}:{}),
  ...(ctx.lessons&&experimental(state)&&lessonActive(ctx,'P12.1')?{concealSmall:true as const}:{}),
  orderValue:outer?(c,v,s,stage)=>outer(c,hook(c,v,s,stage),s,stage):hook}
}

/** One order of the current plan: priority fire, then the plan's moves. */
function doctrineAct(state:GameState,bot:BotCtx,control:BotControl,enemies:Enemy[],reserveOnly=false):PlayerAction|null {
 const memory=bot.doctrine!,ctx=control.doctrine!,side=botSide(control)
 if(!reserveOnly&&!control.holdFire&&(side==='red'?state.redArtReload:state.blueArtReload)<=0){
  const acquired=(key:string)=>bot.artillery.targets.some(p=>p.key===key&&state.time-p.seenAt+1e-9>=AIM_REACTION_SECONDS)
  for(const target of doctrineFireTargets(memory,ctx)){
   const isGun=ctx.enemyGun&&Math.round(ctx.enemyGun.x)===target.x&&Math.round(ctx.enemyGun.y)===target.y
   const enemy=enemies.find(e=>Math.round(e.x)===target.x&&Math.round(e.y)===target.y)
   if(isGun?!acquired(`artillery:${opposingSide(control)}`):!enemy||!acquired(targetKey(enemy)))continue
   const shot=botFire(state,target.x,target.y,control)
   if(shot){bot.academy??={};bot.academy.lastFire=state.time;return shot}
  }
 }
 const positions:Position[]=[...ownBases(state,control),...state.outposts.filter(p=>p.side===side&&p.ready)]
 const keep=DOCTRINE_PROFILES[memory.id].baseKeep
 for(const order of doctrineOrders(memory,ctx)){
  if(reserveOnly&&order.kind!=='reserve')continue
  const source=positions.find(p=>p.id===order.from)
  if(!source||source.troops<1)continue
  const base='lastRegen'in source,contact=isGroundPositionInContact(state,source)
  const count=Number.isFinite(order.count)?order.count:base?source.troops-keep:source.troops
  if(count<1)continue
  const percentage=contact?Math.min(75,Math.ceil(count/source.troops*100)):Math.min(100,Math.ceil(count/source.troops*100-1e-9))
  // Deliberate contact (reserve, fix, raid) and concealed reconnaissance are not
  // admitted through the march-safety filter meant for routine advances.
  const deliberate=order.kind==='reserve'||order.kind==='fix'||order.kind==='raid'||order.kind==='recon'
  const orderControl={...control,...(deliberate?{movementSafety:undefined}:{})}
  const cells:Cell[]=[order.to]
  if(order.kind==='reserve'||order.kind==='fix'||order.kind==='raid'||order.kind==='strike')
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if((dx||dy)&&order.to.x+dx>=0&&order.to.x+dx<GRID.cols&&order.to.y+dy>=0&&order.to.y+dy<GRID.rows)cells.push({x:order.to.x+dx,y:order.to.y+dy})
  cells.sort((a,b)=>Number(b===order.to)-Number(a===order.to)||Math.hypot(a.x-source.x,a.y-source.y)-Math.hypot(b.x-source.x,b.y-source.y)||a.x-b.x||a.y-b.y)
  for(const cell of cells){
   if(cell.x===source.x&&cell.y===source.y)continue
   const action=deployFrom(state,source,cell.x,cell.y,percentage,orderControl,order.posture)
   if(action){noteDoctrineOrder(state,bot,order,cell);return action}
  }
 }
 return null
}

const DOCTRINE_REASONS:Record<DoctrineOrder['kind'],string>={screen:'Доктрина: охранение на подступе',recon:'Доктрина: разведка тыла противника',assembly:'Доктрина: сбор ударной группы в скрытом районе',
 reserve:'Доктрина: ввод резерва по сигналу',feint:'Доктрина: отвлекающий удар',fix:'Доктрина: сковывание группы противника',strike:'Доктрина: удар ударной группой',raid:'Доктрина: рейд на орудие при скованных спасателях',follow:'Доктрина: второй эшелон за ударной группой',
 guard:'Урок: охрана своего орудия',support:'Урок: взаимная поддержка постов',depth:'Урок: пост в глубине обороны',cover:'Урок: пост в укрытие',drain:'Урок: избыток базы в дело',counter:'Урок: ответное продвижение после отбитой атаки'}
function noteDoctrineOrder(state:GameState,bot:BotCtx,order:DoctrineOrder,cell:Cell):void {
 const memory=bot.doctrine!,t=state.time
 bot.decision={at:t,alternatives:1,score:0,reason:DOCTRINE_REASONS[order.kind]}
 if(order.kind==='reserve'&&order.trigger){
  memory.reserveAt=t
  const list=memory.intent.reserve??=[]
  list.push({t:Math.round(t*10)/10,trigger:order.trigger,cell:{col:cell.x,row:cell.y}})
  if(list.length>48)list.shift()
 }
 noteLessonOrder(memory,order,t)
 if(order.kind==='recon'){memory.reconAt=t;memory.reconFlank=memory.reconFlank===0?1:0}
 if(order.kind==='feint'){memory.feintAt=t;memory.feints=(memory.feints??0)+1}
 if(order.kind==='strike'||order.kind==='raid'||order.kind==='reserve')bot.lastAdvance=t
}

function perimeterDefense(state:GameState,bot:BotCtx,enemies:Enemy[],control:BotControl,threatsOnly=false):{action:PlayerAction|null;held:Set<string>;keep:Map<string,number>} {
 const tuning=control.tuning!,side=botSide(control),positions=[...ownBases(state,control),...state.outposts.filter(p=>p.side===side&&p.ready)]
 const assignments=perimeterAssignments(state,control),held=new Set<string>(),keep=new Map<string,number>()
 const modern=!!bot.defenseRules
 const gun=ownArt(state,control)
 const risk=(e:Enemy)=>Math.min(gun.hp>0?Math.hypot(gun.x-e.x,gun.y-e.y)-1:Infinity,...ownBases(state,control).map(b=>Math.hypot(b.x-e.x,b.y-e.y)))
 // A historical contact is still useful for aiming, but must never renew its
 // own lifetime or pin the battalion indefinitely. Use only current reports.
 const raid=modern?enemies.filter(e=>depth(e.y,control)<=Math.max(6,4+tuning.rearDefense*.04)||risk(e)<=4)
  .sort((a,b)=>risk(a)-risk(b)||b.troops-a.troops)[0]:enemies.filter(e=>depth(e.y,control)<=4+tuning.rearDefense*.04&&(depth(e.y,control)<=4||e.x<=2||e.x>=7))
  .sort((a,b)=>depth(a.y,control)-depth(b.y,control)||b.troops-a.troops)[0]
 if(raid&&tuning.rearDefense>0)bot.rearThreat={...raid,until:state.time+(modern?10:8+tuning.rearDefense*.3)}
 const remembered=bot.rearThreat&&bot.rearThreat.until>state.time?bot.rearThreat:undefined
 // A quiet flank keeps a screen, not the entire initial contingent forever.
 // Release surplus for the current maneuver; restore the full screen on a real raid.
 if(!remembered&&resolveField(tuning,'aggression',control.conditionalBranch)>=65&&state.time>12)for(const a of assignments)a.troops=Math.min(a.troops,Math.max(8,Math.floor(a.troops*.4)))
 // Once no more troops can arrive, four reserve-producing base garrisons and
 // full flank screens cannot remain untouchable. Keep small lookouts while the
 // rest can regroup and pursue the objective. A seen raid restores defence.
 const finiteEndgame=reservesExhausted(state,control)&&(!control.movementSafety||smallFiniteArmy(state,control))&&!remembered&&!control.holdPosition
 if(finiteEndgame)for(const a of assignments)a.troops=Math.min(a.troops,Math.max(1,Math.floor(a.troops*.25)))
 for(const p of positions){
  const guard=assignments.find(a=>a.x===p.x&&a.y===p.y)
  const minimum='lastRegen'in p?(finiteEndgame?0:Math.ceil(tuning.rearDefense/20)):guard?.troops??0
  keep.set(p.id,minimum)
  if(!('lastRegen'in p)&&(guard||remembered&&depth(p.y,control)<=7))held.add(p.id)
 }
 const result=(action:PlayerAction|null)=>({action,held,keep})
 // Intercept a seen raid before contact with the gun, with the same command clock.
 if(remembered){
  if(raid&&(side==='red'?state.redArtReload:state.blueArtReload)<=0&&bot.artillery.targets.some(p=>p.key===targetKey(raid)&&state.time-p.seenAt>=AIM_REACTION_SECONDS)){
   const shot=botFire(state,raid.x,raid.y,control);if(shot)return result(shot)
  }
  const tx=Math.round(remembered.x),d=Math.max(1,Math.min(modern?6:4,Math.floor(depth(remembered.y,control))-1))
  const cells:Cell[]=[]
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const x=tx+dx,y=worldRow(d+dy,control);if(x>=0&&x<10&&y>=0&&y<20&&getMapCell(state.match.mapId,x,y).layers.passable&&!control.forbiddenCells?.has(`${x},${y}`)&&![...state.blueBases,...state.redBases].some(b=>b.x===x&&b.y===y))cells.push({x,y})}
  cells.sort((a,b)=>Math.abs(a.x-tx)+Math.abs(depth(a.y,control)-d)-Math.abs(b.x-tx)-Math.abs(depth(b.y,control)-d))
  const target=cells[0]
  if(target){
   const near=(p:Cell)=>Math.max(Math.abs(p.x-target.x),Math.abs(p.y-target.y))<=1
   // Do not march a covering group away to fill a quiet flank. An incoming
   // column still across the map cannot stop this contact in time.
   if(modern)for(const p of positions)if(near(p))keep.set(p.id,Math.max(keep.get(p.id)??0,Math.min(p.troops,Math.ceil(remembered.troops*1.25))))
   const incoming=state.columns.filter(p=>p.side===side&&!p.arrived&&near({x:p.tx,y:p.ty}))
   const delayed=modern&&incoming.length>0&&incoming.every(c=>Math.hypot(c.x-target.x,c.y-target.y)>5)
   const covering=positions.filter(p=>near(p)).reduce((n,p)=>n+p.troops,0)+(delayed?0:incoming.reduce((n,p)=>n+p.troops,0))
   const need=Math.ceil(Math.min(120,remembered.troops*(1+tuning.rearDefense/200)+10)-covering)
   if(modern&&need<4)delete bot.rearThreat
   // finaleRules: during a gun race interception is chosen by the race model;
   // a march toward a stale report could only end on an empty square.
   if(need>=4&&!control.finaleRace){
    const sources=positions.filter(p=>allowed(p,control)&&!near(p)&&(!delayed||Math.hypot(p.x-target.x,p.y-target.y)<=4)&&!p.withdrawalLocked&&(!held.has(p.id)||Math.abs(p.x-tx)<=3)).sort((a,b)=>Math.hypot(a.x-target.x,a.y-target.y)-Math.hypot(b.x-target.x,b.y-target.y))
    for(const source of sources){const count=Math.min(need,Math.floor(source.troops*(isGroundPositionInContact(state,source)?.5:1))-(keep.get(source.id)??0));if(count<Math.min(need,modern?2:8))continue;const action=deployFrom(state,source,target.x,target.y,count/source.troops*100,control);if(action)return result(action)}
   }
  }
 }
 // No flank screens or garrison shuffles while a gun race decides the battle.
 if(threatsOnly||control.finaleRace)return result(null)
 const countAt=(p:Cell)=>state.outposts.filter(o=>o.side===side&&o.x===p.x&&o.y===p.y).reduce((n,o)=>n+o.troops,0)+state.columns.filter(c=>c.side===side&&!c.arrived&&c.tx===p.x&&c.ty===p.y).reduce((n,c)=>n+c.troops,0)
 const needs=assignments.map(p=>({...p,need:p.troops-countAt(p)})).filter(p=>p.need>=4).sort((a,b)=>b.need/b.troops-a.need/a.troops)
 for(const target of needs){
  const sources=positions.filter(p=>allowed(p,control)&&!p.withdrawalLocked&&!isGroundPositionInContact(state,p)&&!(p.x===target.x&&p.y===target.y))
   .sort((a,b)=>(Math.abs(a.x-target.x)+Math.abs(a.y-target.y))-(Math.abs(b.x-target.x)+Math.abs(b.y-target.y))||b.troops-a.troops)
  for(const source of sources){const count=Math.floor(Math.min(target.need,source.troops-(keep.get(source.id)??0)));if(count<4)continue;const action=deployFrom(state,source,target.x,target.y,count/source.troops*100,control);if(action)return result(action)}
 }
 return result(null)
}

function doAction(state: GameState, bot: BotCtx, enemies: Enemy[], control: BotControl): PlayerAction | null {
  const level = {...getTrainingLevel(bot.difficulty),planning:enemyPlanning(control.tuning??enemyDefaults(bot.difficulty))}
  const advanced = true
  const maximum = true
  const tuning=control.tuning??enemyDefaults(bot.difficulty)
  // A visible gun is the victory objective. Its current observed position may
  // supersede a habitual axis, but never an explicit brigade objective.
  const objectiveGun=observedGun(state,control)
  if(!control.objective&&objectiveGun)control={...control,objective:{x:Math.round(objectiveGun.x),y:Math.round(objectiveGun.y)}}
  if(!control.objective&&!control.holdPosition){const search=searchEnemyRear(state,bot,control);if(search)control={...control,objective:search}}
  const ready = state.outposts.filter(p => p.side === botSide(control) && p.ready && p.troops > 0 && allowed(p, control))

  // Support and gun orders must not starve every advancing group indefinitely.
  if (!control.holdPosition && maximum && state.time - bot.lastAdvance >= interval(bot, control) * 4) {
    bot.lastAdvance = state.time
    const assault = level.planning>0 ? maneuverAction(state,bot,enemies,control) : advanceAssault(state, ready, enemies, control)
    if (assault) return assault
  }

  // Escape a losing engagement while the mandatory rear guard remains in battle.
  if (maximum) {
    for (const source of ready) {
      const nearby = enemies.filter(p => Math.hypot(source.x - p.x, source.y - p.y) <= 2)
      const support = ready.filter(p => p.id !== source.id && Math.hypot(p.x - source.x, p.y - source.y) <= 2)
        .reduce((sum, p) => sum + p.troops, 0)
      if (!source.withdrawalLocked && source.troops >= 8 && isGroundPositionInContact(state, source)
        && nearby.reduce((sum, p) => sum + p.troops, 0) > (source.troops + support) * (2.05-resolveField(tuning,'caution',control.conditionalBranch)/100)) {
        const retreat = deployFrom(state, source, source.x, worldRow(Math.max(4, depth(source.y, control) - 2), control), 75, control)
        if (retreat) return retreat
      }
    }
  }

  const fireChance = 1
  if ((botSide(control) === 'red' ? state.redArtReload : state.blueArtReload) <= 0 && botRoll(state, 'fire') < fireChance) {
    const acquired = (key: string) => bot.artillery.targets.some(p => p.key === key
      && state.time - p.seenAt + 1e-9 >= AIM_REACTION_SECONDS)
    const observedArt=observedGun(state,control)
    if (observedArt && acquired(`artillery:${opposingSide(control)}`)) {
      const action = botFire(state, Math.round(observedArt.x), Math.round(observedArt.y), control)
      if (action) return action
    }
    const aimedEnemies = enemies.filter(p => acquired(targetKey(p)))
    if (aimedEnemies.length > 0) {
      const target = advanced
        ? aimedEnemies.reduce((best, p) => artilleryValue(state,p,ready,control,level.planning) > artilleryValue(state,best,ready,control,level.planning) ? p : best)
        : aimedEnemies[Math.floor(botRoll(state, 'target') * aimedEnemies.length)]
      const action = botFire(state, target.x, target.y, control)
      if (action) return action
    }
  }

  if (control.holdPosition) return null

  const assembled=control.finaleRace?null:consolidateFragments(state,ready,enemies,control)
  if(assembled)return assembled

  // Reinforce threatened positions in either direction, including our rear.
  if (advanced && tuning.coordination>=20) {
    const threatened = ready.filter(p => !state.columns.some(c=>c.side===botSide(control)&&!c.arrived&&c.tx===p.x&&c.ty===p.y&&c.troops>=p.troops)&&enemies.some(enemy => Math.hypot(p.x - enemy.x, p.y - enemy.y) <= 3
      && enemy.troops > p.troops * 1.2)).sort((a, b) => a.troops - b.troops)
    for (const target of threatened) {
      const reserves = [...ownBases(state, control), ...ready].filter(p => allowed(p, control) && p.id !== target.id && p.troops >= 12
        && !p.withdrawalLocked
        && !isGroundPositionInContact(state, p)).sort((a, b) => b.troops - a.troops)
      for (const source of reserves) {
        const action = deployFrom(state, source, target.x, target.y, 75, control)
        if (action) return action
      }
    }
  }

  if (level.planning > 0 || tuning.flank>=40 || resolveField(tuning,'recon',control.conditionalBranch)>=40) {
    const planned = maneuverAction(state,bot,enemies,control)
    if (planned) return planned
  }

  // Advance field groups as well as bases. The previous bot permanently stopped
  // every group at midfield; no difficulty could ever develop an attack.
  const candidatesSources:Position[]=[...ownBases(state,control),...ready]
  const minimumAdvance=reservesExhausted(state,control)?Math.min(6,Math.max(1,Math.floor(candidatesSources.filter(p=>allowed(p,control)).reduce((n,p)=>n+Math.max(0,p.troops-(control.sourceKeep?.get(p.id)??0)),0)))):bot.difficulty==='basic'?8:6
  const sources: Position[] = candidatesSources
    .filter(p => allowed(p, control) && p.troops >= minimumAdvance && !p.withdrawalLocked
      && !isGroundPositionInContact(state, p))
    .sort((a, b) => sourceScore(b) - sourceScore(a))
  function sourceScore(p: Position): number {
    return p.troops + (depth(p.y, control) > 3 ? depth(p.y, control) * (advanced ? 2 : 1) : 0)
  }
  for (const source of sources) {
    if(control.objective&&source.x===control.objective.x&&source.y===control.objective.y&&!enemies.some(p=>Math.abs(p.x-source.x)+Math.abs(p.y-source.y)<=2))continue
    const target = enemies.length > 0
      ? enemies.reduce((best, p) => Math.hypot(source.x - p.x, source.y - p.y) < Math.hypot(source.x - best.x, source.y - best.y) ? p : best)
      : null
    let tx = control.objective?.x ?? target?.x ?? (control.tactical ? mainEffort(state) : maximum ? (botRoll(state, 'flank') < 0.5 ? 1 : 8) : source.x)
    let ty = control.objective?.y ?? target?.y ?? worldRow(Math.min(GRID.rows - 3, depth(source.y, control) + level.advance), control)
    if (maximum && target && botRoll(state, 'flank-contact') < 0.35) {
      tx = target.x + (source.x < target.x ? -2 : 2)
    }
    // On approach use nearby cells, so relay positions remain useful. Once the
    // enemy is observed, the normal ground-contact rules stop the attack.
    ty = worldRow(Math.min(depth(ty, control), depth(source.y, control) + level.advance), control)
    if (!target && !control.objective && depth(source.y, control) >= GRID.rows - 4) {
      tx = 5
      ty = worldRow(GRID.rows - 3, control)
    }
    const candidates = [
      { x: tx, y: ty },
      { x: tx - 1, y: ty },
      { x: tx + 1, y: ty },
      { x: source.x, y: worldRow(Math.min(GRID.rows - 2, depth(source.y, control) + 2), control) },
    ]
    if (control.tactical || level.planning>0) candidates.sort((a, b) => tacticalCost(state, source, a, enemies, control) - tacticalCost(state, source, b, enemies, control))
    for (const cell of candidates) {
      const x = Math.max(0, Math.min(GRID.cols - 1, Math.round(cell.x)))
      const y = Math.max(1, Math.min(GRID.rows - 2, Math.round(cell.y)))
      // Do not repeatedly dispatch groups to an already sufficient garrison.
      const friendly = ready.find(p => p.x === x && p.y === y)
      if (friendly && friendly.troops >= source.troops) continue
      if (state.columns.some(c => c.side === botSide(control) && !c.arrived && c.tx === x && c.ty === y)) continue
      // Keep a field group together; repeated splits exhaust a finite battalion.
      const commitment = 'lastRegen' in source ? 100-(resolveField(control.tuning,'reservePercent',control.conditionalBranch)??25) : control.tactical || level.planning>0 ? 100 : level.commitment
      const action = deployFrom(state, source, x, y, commitment, control)
      if (action) return action
    }
  }
  return null
}

/** Rejoin depleted groups before asking them to cross the field alone. Only
 * our own groups and currently observed enemy pressure enter this decision. */
function consolidateFragments(state:GameState,ready:Outpost[],enemies:Enemy[],control:BotControl):PlayerAction|null {
 if((control.tuning?.coordination??0)<50)return null
 const exhausted=reservesExhausted(state,control)
 const own:Position[]=exhausted?[...ownBases(state,control),...state.outposts.filter(p=>p.side===botSide(control)&&p.ready)]:ready
 const free=(p:Position)=>Math.floor(p.troops-(control.sourceKeep?.get(p.id)??0))
 const sources=own.filter(p=>allowed(p,control)&&free(p)>=1&&free(p)<10&&!p.withdrawalLocked&&!isGroundPositionInContact(state,p))
 // Equal fragments can elect one rally by a stable ordering; no pre-existing
 // six-man group is required. Reverse transfers cannot continually undo it.
 const rank=(p:Position)=>Math.floor(p.troops)*100+depth(p.y,control)*2+(9-p.x)*.01
 for(const source of sources){
  const targets=own.filter(p=>p.id!==source.id&&p.troops>=1&&rank(p)>rank(source)&&!control.forbiddenCells?.has(`${p.x},${p.y}`)
   &&(exhausted||depth(p.y,control)>=depth(source.y,control)-1)&&Math.abs(p.x-source.x)+Math.abs(p.y-source.y)<= (exhausted?12:6)
   &&!enemies.some(e=>Math.max(Math.abs(e.x-p.x),Math.abs(e.y-p.y))<=2&&e.troops>p.troops+free(source)))
   .sort((a,b)=>Math.abs(a.x-source.x)+Math.abs(a.y-source.y)-Math.abs(b.x-source.x)-Math.abs(b.y-source.y)||rank(b)-rank(a))
  for(const target of targets){
   const order=deployFrom(state,source,target.x,target.y,100,control)
   if(order)return order
  }
  // Several depleted bases can have no field group to merge into yet. Start a
  // reachable common rally; the other equal remnants can then join it.
  if(exhausted&&'lastRegen'in source){
   const rallyY=worldRow(Math.min(18,Math.max(...ownBases(state,control).map(p=>depth(p.y,control)))+1),control)
   const rally=Array.from({length:10},(_,x)=>({x,y:rallyY})).filter(p=>getMapCell(state.match.mapId,p.x,p.y).layers.passable&&!control.forbiddenCells?.has(`${p.x},${p.y}`)&&!enemies.some(e=>Math.max(Math.abs(e.x-p.x),Math.abs(e.y-p.y))<=2))
    .sort((a,b)=>Math.abs(a.x-5)-Math.abs(b.x-5)||a.x-b.x)
   for(const p of rally){const order=deployFrom(state,source,p.x,p.y,100,control);if(order)return order}
  }
 }
 return null
}

function inGunContact(gun: Cell, enemy: Cell): boolean {
  return Math.max(Math.abs(gun.x - enemy.x), Math.abs(gun.y - enemy.y)) <= CONFIG.artilleryContactRange + 0.05
}

/** A known observer with a public range/line of sight is evidence of exposure; enemy intel itself is private. */
function observeGunSpotters(state:GameState,bot:BotCtx,enemies:Enemy[],control:BotControl):void{
 const memory=bot.artillery,gun=ownArt(state,control)
 if((control.tuning?.artilleryEarlyMove??1)!==1||gun.hp<=0){delete memory.spotters;return}
 const target={col:Math.round(gun.x),row:Math.round(gun.y)}
 const watched=enemies.filter(enemy=>{
  const from={col:Math.round(enemy.x),row:Math.round(enemy.y)}
  const base=enemyBases(state,control).some(b=>b.id===enemy.id),range=(base?3:troopsToTier(enemy.troops)+1)+getObservationRangeBonus(state.match.mapId,enemy.x,enemy.y,target.col,target.row)
  return Math.hypot(enemy.x-gun.x,enemy.y-gun.y)<=range&&hasLineOfSight(state.match.mapId,from,target,state.match.terrainRules)
 }).map(enemy=>`${enemy.id}:${Math.round(enemy.x)},${Math.round(enemy.y)}`)
 if(watched.some(id=>!memory.spotters?.includes(id)))rememberGunPosition(bot,gun,state.time)
 // The same stationary observer does not cause endless switches between equally exposed positions.
 if(watched.length||memory.spotters)memory.spotters=watched.slice(-200)
}

/** Track only shell positions visible to this side, never its private aim or damage. */
function observeIncomingArtillery(state:GameState,bot:BotCtx,control:BotControl):void{
 const memory=bot.artillery,side=botSide(control),gun=ownArt(state,control)
 if((control.tuning?.artilleryEarlyMove??1)!==1||gun.hp<=0){delete memory.shots;delete memory.warnedShots;return}
 const incoming=state.projectiles.filter(p=>p.side!==side&&!p.arrived),active=new Set(incoming.map(p=>p.id))
 if(memory.warnedShots)memory.warnedShots=memory.warnedShots.filter(id=>active.has(id))
 const previous=new Map((memory.shots??[]).map(p=>[p.id,p])),seen:Array<{id:string;x:number;y:number;at:number}>=[]
 for(const shell of incoming){
  if(!canSideObserveCell(state,side,shell.x,shell.y))continue
  const prior=previous.get(shell.id);seen.push({id:shell.id,x:shell.x,y:shell.y,at:state.time})
  if(!prior||state.time<=prior.at||state.time-prior.at>.25||memory.warnedShots?.includes(shell.id))continue
  const dx=shell.x-prior.x,dy=shell.y-prior.y,speed=Math.hypot(dx,dy);if(speed<1e-6)continue
  const gx=gun.x-shell.x,gy=gun.y-shell.y,along=(gx*dx+gy*dy)/speed,miss=Math.abs(gx*dy-gy*dx)/speed
  if(along<0||along>6||miss>.55)continue
  // Repeated frames of one shell cannot keep rearming a completed escape.
  (memory.warnedShots??=[]).push(shell.id);rememberGunPosition(bot,gun,state.time)
 }
 if(seen.length||memory.shots)memory.shots=seen.slice(-100)
}

function gunNeedsEvacuation(bot:BotCtx,point:Cell):boolean{
 return bot.artillery.compromised.some(p=>p.x===Math.round(point.x)&&p.y===Math.round(point.y)&&(p.at??0)>(bot.artillery.evacuatedAt??-1))
}
function rememberGunPosition(bot: BotCtx, point: Cell, at:number): void {
 const cell=bot.artillery.compromised.find(p=>p.x===Math.round(point.x)&&p.y===Math.round(point.y))
 if(cell)cell.at=at
 else bot.artillery.compromised.push({x:Math.round(point.x),y:Math.round(point.y),at})
}

/** null permits ordinary orders; an empty array holds the rescue mission. */
function protectArtillery(state: GameState, bot: BotCtx, enemies: Enemy[], control: BotControl): PlayerAction[] | null {
  const gun = ownArt(state, control)
  // Destruction ends this rescue mission; a saved suppression flag must not
  // consume every subsequent command slot after there is no gun left to save.
  if(gun.hp<=0){bot.artillery.reliefSources=[];return null}
  if(experimental(state))enemies=[...enemyBases(state,control),...state.outposts,...state.columns.filter(c=>!c.arrived)]
    .filter(p=>p.side===opposingSide(control)&&p.troops>0&&knownForce(state,botSide(control),p))
    .map(p=>({id:p.id,x:p.x,y:p.y,troops:p.troops}))
  const threats = enemies.filter(p => Math.hypot(p.x - gun.x, p.y - gun.y) <= 3)
    .sort((a, b) => Number(inGunContact(gun, b)) - Number(inGunContact(gun, a))
      || b.troops - a.troops)
  const underAttack = gun.suppressed || threats.some(p => inGunContact(gun, p))
  if (!underAttack && threats.length === 0) bot.artillery.reliefSources = []

  // Legacy guns need relief while pinned; mobile brigade guns can evacuate.
  if (!underAttack || control.tacticalRules===1 && state.match.artilleryMobility===1) {
    const move = relocateArtillery(state, bot, enemies, control)
    if (move) return [move]
  }
  if (threats.length > 0) {
    const sources: Position[] = [...ownBases(state, control), ...state.outposts.filter(p => p.side === botSide(control) && p.ready)]
    const available = sources.filter(p => allowed(p, control) && p.troops >= 4 && !p.withdrawalLocked
      && !bot.artillery.reliefSources.includes(p.id)
      // Arrived relief groups acquire new IDs. Keep those already fighting the
      // raider in place instead of repeatedly splitting them into new columns.
      && ('lastRegen' in p || !threats.some(enemy => inGunContact(p, enemy)))
      && Math.hypot(p.x - gun.x, p.y - gun.y) <= 6)
      .sort((a, b) => Math.hypot(a.x - gun.x, a.y - gun.y) - Math.hypot(b.x - gun.x, b.y - gun.y)
        || b.troops - a.troops)
    for (const source of available) {
      for (const target of threats) {
        const targetCell = { x: Math.round(target.x), y: Math.round(target.y) }
        const cells: Cell[] = []
        for (let y = targetCell.y - 1; y <= targetCell.y + 1; y++) {
          for (let x = targetCell.x - 1; x <= targetCell.x + 1; x++) {
            if (x >= 0 && x < GRID.cols && y >= 0 && y < GRID.rows) cells.push({ x, y })
          }
        }
        // Attack the raider; contact-bound reserves use a legal adjacent cell.
        cells.sort((a, b) => Number(b.x === targetCell.x && b.y === targetCell.y) - Number(a.x === targetCell.x && a.y === targetCell.y)
          || Math.hypot(a.x - source.x, a.y - source.y) - Math.hypot(b.x - source.x, b.y - source.y))
        let order: PlayerAction | null = null
        for (const cell of cells) {
          const percentage = isGroundPositionInContact(state, source) || 'lastRegen' in source ? 75 : 100
          order = deployFrom(state, source, cell.x, cell.y, percentage, control)
          if (order) break
        }
        if (order) {
          bot.artillery.reliefSources.push(source.id)
          artilleryDecision(state,control,'cover','relieve_contact')
          // The remaining reserves are reconsidered at the next command slot.
          // Rescue has priority but cannot bypass the human command cadence.
          return [order]
        }
      }
    }
  }
  if(underAttack)artilleryDecision(state,control,'blocked','no_available_cover')
  return underAttack ? [] : null
}

function relocateArtillery(state: GameState, bot: BotCtx, enemies: Enemy[], control: BotControl): PlayerAction | null {
  const gun = ownArt(state, control)
  if (gun.hp <= 0) return null
  const mobile=control.tacticalRules===1&&state.match.artilleryMobility===1
  if(!mobile&&(gun.moving||gun.suppressed||gun.redeployTimer>0)){
    if(gunNeedsEvacuation(bot,gun)||gun.suppressed)artilleryDecision(state,control,'blocked',gun.suppressed?'suppressed':gun.moving?'already_moving':'redeploying')
    return null
  }
  const known = (p: Cell) => bot.artillery.compromised.some(cell => cell.x === Math.round(p.x) && cell.y === Math.round(p.y))
  const exposed = gunNeedsEvacuation(bot,gun)
  const advanced = (resolveField(control.tuning,'caution',control.conditionalBranch)??0)>=60 || control.tactical || bot.difficulty === 'adaptive' || bot.difficulty === 'exam'
  if (!exposed && !(advanced && enemies.some(p => Math.hypot(p.x - gun.x, p.y - gun.y) <= 4))) return null
  const positions: Cell[] = Array.from({ length: GRID.cols }, (_, x) => ({ x, y: worldRow(0, control) }))
  const [left, right] = getMapDefinition(state.match.mapId).artilleryFlankCols ?? [0, GRID.cols - 1]
  for (let y = 1; y <= (mobile?BRIGADE_ARTILLERY_FLANK_DEPTH:CONFIG.artilleryFlankDepth); y++) positions.push({ x: left, y: worldRow(y, control) }, { x: right, y: worldRow(y, control) })
  const clearance = (p: Cell) => enemies.length
    ? Math.min(...enemies.map(enemy => Math.hypot(p.x - enemy.x, p.y - enemy.y))) : GRID.rows
  const currentClearance = clearance(gun)
  const safeMobilePath=(path:readonly {col:number;row:number}[])=>path.every(point=>enemies.every(enemy=>
    Math.hypot(point.col-enemy.x,point.row-enemy.y)+.05>=Math.min(1.5,Math.hypot(gun.x-enemy.x,gun.y-enemy.y))))
  // Keep an escape already in progress unless a newly observed threat makes
  // its remaining route unsafe. Avoid repeatedly spending the command clock.
  if(mobile&&gun.moving&&gun.mobilityPath?.length&&safeMobilePath(gun.mobilityPath))return null
  const candidates = positions.filter(p => (p.x !== Math.round(gun.x) || p.y !== Math.round(gun.y))
    // A historical shell hit is a preference, not a permanent ban on a legal escape.
    && (exposed || clearance(p) >= currentClearance + .05)
    && (mobile ? (()=>{
      // The engine owns physical contact and route legality. Planning uses
      // observed enemies only; a gun already being captured cannot evacuate.
      const path=brigadeGunPath(state.match.mapId,gun,{col:p.x,row:p.y})
      return !!path?.length && (!enemies.length||clearance(p)>currentClearance+.05) && safeMobilePath(path)
    })() : isArtilleryRouteClear(gun, p.x, p.y, enemies)))
  const hitAt=(p:Cell)=>bot.artillery.compromised.find(c=>c.x===p.x&&c.y===p.y)?.at??0
  candidates.sort((a, b) => Number(known(a)) - Number(known(b))
    || hitAt(a)-hitAt(b)
    || clearance(b) - clearance(a)
    || Math.hypot(a.x - gun.x, a.y - gun.y) - Math.hypot(b.x - gun.x, b.y - gun.y))
  for (const target of candidates) {
    const order = botMoveArtillery(state, target.x, target.y, control)
    if (order) {bot.artillery.evacuatedAt=state.time;artilleryDecision(state,control,'move','evacuate_exposed',{candidateCount:candidates.length,attemptedCount:candidates.indexOf(target)+1,target:{col:target.x,row:target.y}});return order}
  }
  artilleryDecision(state,control,'blocked',candidates.length?'engine_rejected':'no_observed_route',{candidateCount:candidates.length,attemptedCount:candidates.length})
  return null
}

function advanceAssault(state: GameState, ready: Outpost[], enemies: Enemy[], control: BotControl): PlayerAction | null {
  const sources: Position[] = [...ready, ...ownBases(state, control)]
    .filter(p => allowed(p, control) && p.troops >= 12 && !p.withdrawalLocked && !isGroundPositionInContact(state, p))
    .sort((a, b) => (depth(b.y, control) * 3 + b.troops) - (depth(a.y, control) * 3 + a.troops))
  for (const source of sources) {
    if(control.objective&&source.x===control.objective.x&&source.y===control.objective.y&&!enemies.some(p=>Math.abs(p.x-source.x)+Math.abs(p.y-source.y)<=2))continue
    const y = worldRow(Math.min(GRID.rows - 2, depth(source.y, control) + 4), control)
    const candidates = [source.x, source.x - 2, source.x + 2, 1, 8]
      .map(x => ({ x: Math.max(0, Math.min(9, x)), y }))
    // Beyond the main line, converge on the known base perimeter / observed gun.
    if (depth(source.y, control) >= 15) {
      const gun = observedGun(state, control)
      candidates.unshift({ x: gun ? Math.round(gun.x) : 5, y: worldRow(18, control) })
    }
    const pressure = (point: { x: number; y: number }) => enemies
      .filter(p => Math.hypot(p.x - point.x, p.y - point.y) <= 2)
      .reduce((sum, p) => sum + p.troops, 0)
    if (control.objective) candidates.unshift(control.objective)
    candidates.sort((a, b) => (control.tactical ? tacticalCost(state, source, a, enemies, control) - tacticalCost(state, source, b, enemies, control) : pressure(a) - pressure(b))
      || Math.abs(a.x - source.x) - Math.abs(b.x - source.x))
    for (const target of candidates) {
      if (target.x === source.x && target.y === source.y) continue
      if (state.columns.some(p => p.side === botSide(control) && !p.arrived && p.tx === target.x && p.ty === target.y)) continue
      if (ready.some(p => p.id !== source.id && p.x === target.x && p.y === target.y && p.troops >= source.troops)) continue
      // Unpinned field groups commit together; ordinary contact still stops them.
      const action = deployFrom(state, source, target.x, target.y, 'lastRegen' in source ? 75 : 100, control)
      if (action) return action
    }
  }
  return null
}

function deployFrom(state: GameState, source: Position, toX: number, toY: number, percentage: number, control: BotControl, posture?: Posture): PlayerAction | null {
  if (!allowed(source, control)) return null
  if (control.stopOnReject && control.tempo && control.tempo.rejected > 0) return null
  const keep=control.sourceKeep?.get(source.id)??0
  const count=Math.min(Math.floor(source.troops*percentage/100),Math.floor(source.troops-keep))
  if(count<1)return null
  if(control.movementSafety&&!safeAdvance(state,source,{x:toX,y:toY},count,control))return null
  // Preserve a full-field move as 100%. Converting the already-rounded count
  // back to a floored percentage rounded twice and left 1–2 troops at every
  // waypoint, eventually scattering a battalion into immobile fragments.
  if(keep>0)percentage=Math.min(percentage,Math.ceil((Math.floor(source.troops-keep)+1)/source.troops*100-1e-8)-1)
  let merge=isMergeTarget(state,botSide(control),toX,toY)
  // П2.1 lesson: a new post in the open on the own half takes the adjacent cover.
  if(control.doctrine?.lessons&&!merge&&count<=40){const c=coverSnap(control.doctrine,{x:toX,y:toY});if(c&&(c.x!==source.x||c.y!==source.y)){toX=c.x;toY=c.y;merge=isMergeTarget(state,botSide(control),toX,toY)}}
  // lessonRules:2 — a hard lesson: the order passes, takes a compliant target, or is not given.
  let verdict:LessonGateVerdict|undefined
  if(control.lessonGate){
    verdict=control.lessonGate({type:'deploy',side:botSide(control),from:{x:source.x,y:source.y},to:{x:toX,y:toY},count,merge},control.tempo?.stage??'routine')
    if(!verdict.allow){if(control.tempo)control.tempo.declined++;return null}
    if(verdict.to){toX=verdict.to.x;toY=verdict.to.y;merge=isMergeTarget(state,botSide(control),toX,toY)}
  }
  if(control.concealSmall&&posture===undefined&&count<=7&&!merge&&(source.x!==toX||source.y!==toY))posture='stealth'
  if(control.tempo&&!admitOrder(state,control.tempo,{type:'deploy',side:botSide(control),from:{x:source.x,y:source.y},to:{x:toX,y:toY},count,merge}))return null
  const result = deployTroops(state, source.x, source.y, toX, toY, botSide(control), percentage, undefined, undefined, control.forbiddenCells, posture)
  tempoResult(control,!!result)
  if(result)verdict?.commit?.()
  return result ? { type: 'deploy', payload: { fromX: source.x, fromY: source.y, toX, toY, percentage, ...(posture ? { posture } : {}) } } : null
}

function botFire(state: GameState, toX: number, toY: number, control: BotControl): PlayerAction | null {
  if(control.holdFire)return null
  toX = Math.round(toX)
  toY = Math.round(toY)
  const fromX = Math.round(ownArt(state, control).x)
  const fromY = Math.round(ownArt(state, control).y)
  const verdict=control.lessonGate?.({type:'artillery',side:botSide(control),from:{x:fromX,y:fromY},to:{x:toX,y:toY}},control.tempo?.stage??'fire')
  if(verdict&&!verdict.allow){if(control.tempo)control.tempo.declined++;return null}
  if(control.tempo&&!admitOrder(state,control.tempo,{type:'artillery',side:botSide(control),from:{x:fromX,y:fromY},to:{x:toX,y:toY}}))return null
  const fired=fireArtillery(state, botSide(control), toX, toY)
  tempoResult(control,fired)
  if(fired)verdict?.commit?.()
  return fired ? {
    type: 'artillery', payload: { fromX, fromY, toX, toY },
  } : null
}

function botMoveArtillery(state: GameState, toX: number, toY: number, control: BotControl): PlayerAction | null {
  if(control.tempo&&!admitOrder(state,control.tempo,{type:'art_move',side:botSide(control),to:{x:toX,y:toY}}))return null
  const moved=moveArtillery(state, botSide(control), toX, toY)
  tempoResult(control,moved)
  return moved ? { type: 'art_move', payload: { toX, toY } } : null
}

/** Engine verdict on an admitted order (tempoRules accounting). */
function tempoResult(control:BotControl,accepted:boolean):void {
  if(!control.tempo)return
  if(accepted)control.tempo.accepted++
  else control.tempo.rejected++
}

function botRoll(state: GameState, decision: string): number {
  return deterministicHash(state.match.seed, 'training-bot', state.tick, decision) / 0x1_0000_0000
}

/** A stable initial axis per battalion; observed threats and commander objectives supersede it. */
function mainEffort(state: GameState): number {
  return deterministicHash(state.match.seed, 'brigade-main-effort') % 2 ? 1 : 8
}

/** Prefer cover, useful heights and covered/quick approaches, avoiding superior observed opposition. */
function tacticalCost(state: GameState, source: Position, point: Cell, enemies: Enemy[], control: BotControl): number {
  const x = Math.max(0, Math.min(GRID.cols - 1, Math.round(point.x)))
  const y = Math.max(0, Math.min(GRID.rows - 1, Math.round(point.y)))
  const cell = getMapCell(state.match.mapId, x, y)
  if (!cell.layers.passable) return 10000
  const pressure = enemies.filter(e => Math.abs(e.x - x) + Math.abs(e.y - y) <= 2).reduce((sum, e) => sum + e.troops, 0)
  const objective = control.objective
  const progress = objective ? -(Math.abs(x - objective.x) + Math.abs(y - objective.y)) : depth(y, control)
  return pressure / Math.max(1, source.troops) * 8 + getDirectDamageTakenMultiplier(state.match.mapId, x, y) * 4
    - getCellMovementMultiplier(state.match.mapId, x, y) * 2 - cell.elevationM / 80
    - progress * .6 + (Math.abs(x - source.x) + Math.abs(y - source.y)) * .15
    + (objective || enemies.length ? 0 : Math.abs(x - mainEffort(state)) * .2)
}

/** Priority is based on visible tactical effect, never undiscovered enemy positions. */
function artilleryValue(state:GameState,enemy:Enemy,own:Position[],control:BotControl,planning:number):number {
 if(!planning)return enemy.troops
 const gun=ownArt(state,control),danger=Math.hypot(enemy.x-gun.x,enemy.y-gun.y)<5?80:0
 const pinning=own.filter(p=>Math.max(Math.abs(p.x-enemy.x),Math.abs(p.y-enemy.y))<=1.1).reduce((n,p)=>n+p.troops,0)
 return Math.min(enemy.troops,40)*getDirectDamageTakenMultiplier(state.match.mapId,enemy.x,enemy.y)+danger+Math.min(100,pinning)*((resolveField(control.tuning,'artillery',control.conditionalBranch)??60)/100)
}

/** Sweep legal enemy rear positions after a breakthrough instead of orbiting
 * one favourite axis forever. This reads our sight, never the hidden gun. */
function searchEnemyRear(state:GameState,bot:BotCtx,control:BotControl):Cell|undefined {
 const side=botSide(control),forward=state.outposts.filter(p=>p.side===side&&p.ready&&p.troops>=1&&allowed(p,control)&&depth(p.y,control)>=14)
 if(!forward.length)return
 const candidates:Cell[]=Array.from({length:GRID.cols},(_,x)=>({x,y:worldRow(19,control)}))
 const [left,right]=getMapDefinition(state.match.mapId).artilleryFlankCols??[0,9]
 for(let d=1;d<=CONFIG.artilleryFlankDepth;d++)for(const x of [left,right])candidates.push({x,y:worldRow(19-d,control)})
 const memory=bot.objectiveSearch??=[]
 // endgameRules:1 — a cell next to an own group has been searched by it.
 const own=bot.endgameRules===ENDGAME_RULES?[...state.outposts.filter(p=>p.side===side&&p.troops>0),...state.columns.filter(c=>c.side===side&&!c.arrived&&c.troops>0)]:[]
 for(const cell of candidates)if(canSideObserveCell(state,side,cell.x,cell.y)||own.some(p=>Math.max(Math.abs(p.x-cell.x),Math.abs(p.y-cell.y))<=1.05)){
  const known=memory.find(p=>p.x===cell.x&&p.y===cell.y)
  if(known)known.at=state.time;else memory.push({...cell,at:state.time})
 }
 const age=(p:Cell)=>memory.find(m=>m.x===p.x&&m.y===p.y)?.at??-1e9
 return candidates.filter(p=>getMapCell(state.match.mapId,p.x,p.y).layers.passable&&!control.forbiddenCells?.has(`${p.x},${p.y}`)&&state.time-age(p)>5)
  .sort((a,b)=>Math.floor(age(a)/30)-Math.floor(age(b)/30)||Math.min(...forward.map(p=>Math.abs(p.x-a.x)+Math.abs(p.y-a.y)))-Math.min(...forward.map(p=>Math.abs(p.x-b.x)+Math.abs(p.y-b.y)))||a.x-b.x)[0]
}

/** Compare reachable positions AND approaches; retain the chosen axis between decisions. */
function maneuverAction(state:GameState,bot:BotCtx,enemies:Enemy[],control:BotControl):PlayerAction|null {
 const tuning=control.tuning??enemyDefaults(bot.difficulty),skill=enemyPlanning(tuning)
 const side=botSide(control),own=[...ownBases(state,control),...state.outposts.filter(p=>p.side===side&&p.ready)]
 const pressure=(x:number,y:number)=>enemies.reduce((n,e)=>n+(Math.max(Math.abs(e.x-x),Math.abs(e.y-y))<=2?e.troops:0),0)
 if(!bot.maneuver||bot.maneuver.until<state.time){
  const axes=[1,3,6,8].map(x=>({x,cost:enemies.reduce((n,e)=>n+e.troops/(1+Math.abs(e.x-x)),0)+getDirectDamageTakenMultiplier(state.match.mapId,x,worldRow(10,control))*8}))
  axes.sort((a,b)=>a.cost-b.cost||a.x-b.x)
  bot.maneuver={axis:axes[0].x,until:state.time+(skill===3?25:15)}
 }
 const choices:Array<{source:Position;x:number;y:number;score:number;fraction:number;blocked:Set<string>;key:string}>=[]
 bot.recentManeuvers=(bot.recentManeuvers??[]).filter(p=>state.time-p.at<20).slice(-12)
 const sources=own.filter(p=>allowed(p,control)&&p.troops>=10&&!p.withdrawalLocked)
  .sort((a,b)=>b.troops-a.troops||depth(b.y,control)-depth(a.y,control))
 for(const source of sources.slice(0,8)){
  if(control.objective&&source.x===control.objective.x&&source.y===control.objective.y)continue
  const contact=isGroundPositionInContact(state,source),near=pressure(source.x,source.y)
  if(contact&&skill<2)continue
  const probing=bot.advice?.plan.posture==='probe'&&bot.advice.until>state.time
  const fraction=contact?(near<source.troops*.5?75:near>source.troops?25:50):probing?35:'lastRegen'in source?100-resolveField(tuning,'reservePercent',control.conditionalBranch):100
  const contingent=Math.min(Math.floor(source.troops*fraction/100),Math.floor(source.troops-(control.sourceKeep?.get(source.id)??0)))
  if(contingent<6)continue
  const candidates:Array<{x:number;y:number;score:number}>=[]
  for(let y=0;y<20;y++)for(let x=0;x<10;x++){
   const advance=depth(y,control)-depth(source.y,control),dist=Math.abs(x-source.x)+Math.abs(y-source.y)
   if(dist<1||dist>4+skill||advance< -1||advance>3+skill||control.forbiddenCells?.has(`${x},${y}`))continue
   const cell=getMapCell(state.match.mapId,x,y)
   if(!cell.layers.passable||[...state.blueBases,...state.redBases].some(p=>p.x===x&&p.y===y))continue
   const supporting=own.filter(p=>p.id!==source.id&&Math.hypot(p.x-x,p.y-y)<=2.5).reduce((n,p)=>n+p.troops,0)
   const arriving=state.columns.filter(c=>c.side===side&&!c.arrived&&c.tx===x&&c.ty===y).reduce((n,c)=>n+c.troops,0)
   const defender=pressure(x,y)
   if(own.some(p=>p.id!==source.id&&p.x===x&&p.y===y&&p.troops>=Math.max(10,defender*resolveField(tuning,'concentration',control.conditionalBranch)/100)))continue
   if(defender*resolveField(tuning,'concentration',control.conditionalBranch)/100>(contingent+supporting*.5+arriving)&&advance>0)continue
   if(arriving>Math.max(40,defender*1.4))continue
   const goal=control.objective?Math.abs(x-control.objective.x)+Math.abs(y-control.objective.y):20-depth(y,control)
   const unknown=canSideObserveCell(state,side,x,y)?0:resolveField(tuning,'recon',control.conditionalBranch)/100
   const score=goal*(.65+resolveField(tuning,'aggression',control.conditionalBranch)/100)+unknown*2+getDirectDamageTakenMultiplier(state.match.mapId,x,y)*5-cell.elevationM/120
    +defender/Math.max(1,contingent+supporting*.5)*12+dist*.2+Math.abs(x-bot.maneuver.axis)*tuning.flank/100
    -(defender>0?Math.min(supporting,contingent)*.025:0)
   candidates.push({x,y,score})
  }
  candidates.sort((a,b)=>a.score-b.score||a.y-b.y||a.x-b.x)
  const approaches=candidates.slice(0,skill===3?8:skill===2?5:2).flatMap(p=>{
   const blocked=new Set(control.forbiddenCells)
   if(skill>=2)for(const e of enemies){if(Math.max(Math.abs(e.x-source.x),Math.abs(e.y-source.y))<=1.1)blocked.add(`${Math.round(e.x)},${Math.round(e.y)}`)}
   const route=experimental(state)?fieldPath(state.match.mapId,{col:source.x,row:source.y},{col:p.x,row:p.y},source.troops,blocked):findPath(state.match.mapId,{col:source.x,row:source.y},{col:p.x,row:p.y},blocked)
   if(!route)return []
   const risk=route.slice(1).reduce((n,c)=>n+pressure(c.col,c.row)/Math.max(10,contingent)*getDirectDamageTakenMultiplier(state.match.mapId,c.col,c.row),0)
   // One counter-response: nearby observed enemies can reach the destination
   // during our march; reject a locally empty square whose approaches are dominated.
   const response=enemies.reduce((n,e)=>n+(Math.abs(e.x-p.x)+Math.abs(e.y-p.y)<=Math.min(5,route.length)?e.troops:0),0)
   const support=own.filter(o=>o.id!==source.id&&Math.abs(o.x-p.x)+Math.abs(o.y-p.y)<=3).reduce((n,o)=>n+o.troops,0)
   const exposure=Math.max(0,response-(contingent+support)*100/resolveField(tuning,'concentration',control.conditionalBranch))/Math.max(10,contingent)
   const key=`${source.x},${source.y}>${p.x},${p.y}`
   const reverse=`${p.x},${p.y}>${source.x},${source.y}`
   const cycle=bot.recentManeuvers!.some(m=>m.key===key||m.key===reverse)?20:0
   return [{...p,score:p.score+risk*(.5+tuning.flank/40)+exposure*(skill>=2?8:2)+cycle+route.length*.15,blocked,key}]
  }).sort((a,b)=>a.score-b.score)
  for(const target of approaches.slice(0,2))choices.push({...target,source,fraction})
 }
 choices.sort((a,b)=>a.score-b.score||b.source.troops-a.source.troops)
 for(const target of choices){
  const action=deployFrom(state,target.source,target.x,target.y,target.fraction,{...control,forbiddenCells:target.blocked})
  if(action){bot.lastAdvance=state.time;bot.recentManeuvers.push({key:target.key,at:state.time});bot.decision={at:state.time,alternatives:choices.length,score:target.score,reason:'Сравнение маршрутов, поддержки и возможного ответа наблюдаемого противника'};return action}
 }
 return null
}
