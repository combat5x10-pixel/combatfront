/** Commander intent (doctrineRules:1, ТЗ 14.12.2026, раздел 7). A layer above
 * the training opponent: a three-phase plan (start, engagement, finale) under
 * one of four doctrines decides which orders serve the battle. It reads only
 * this seat's facts — own forces, the enemy contacts the caller supplies (the
 * commander's map) and cells this side observes — and gives only ordinary
 * orders through the existing controller. Simulation rules are never changed.
 *
 * Every number lives in DOCTRINE_PROFILES / DOCTRINE_CONFIG; changing them is
 * a new revision of the controller rules, saved battles keep their revision. */
import {GRID,CONFIG} from './config'
import type {GameState,Outpost,Base} from './game-types'
import type {Side} from '../../types'
import type {TrainingDifficulty} from '../../training'
import {deterministicHash} from '../../deterministic'
import {getMapCell,getDirectDamageTakenMultiplier} from '../../maps/terrain'
import {canSideObserveCell,isGroundPositionInContact} from './update'
import {fortificationAt,jammers,fieldWorksActive,linksActive} from './fortification'
import {experimental,type Posture} from './terrain-experiment'
import type {LessonRule,LessonSnapshot} from '../../../../shared/ai-lessons.mjs'
import {troopsToTier} from './unit-tier'
import type {OrderCandidate,OrderValueHook,TempoStage} from './tempo'
import {estimateGunStrike,type StrikeEstimate} from './finale'

import {matchForces} from '../../match'
import {DEFAULT_BASE_TROOPS} from '../../types'

/** Controllers without this marker (saved battles, academy proofs, tournament
 * ladders, championship and brigade controllers) keep their decisions. */
export const DOCTRINE_RULES=1 as const
export const DOCTRINES=['defense-in-depth','active-defense','offensive','deceptive'] as const
export type DoctrineId=typeof DOCTRINES[number]
export type DoctrinePhase='start'|'engagement'|'finale'
export type ReserveTrigger='penetration'|'exploit'|'gun'
export interface IntentCell {col:number;row:number}
/** Versioned record of the AI commander's plan for reviews (section 9). */
export interface AiIntent {
  revision:1
  side:Side
  doctrine:DoctrineId
  phases:Array<{t:number;phase:DoctrinePhase;focus?:IntentCell}>
  /** Reserve commitments with their trigger. */
  reserve?:Array<{t:number;trigger:ReserveTrigger;cell:IntentCell}>
  /** lessonRules:2 — orders that broke a learned lesson in an emergency outside
   * doctrinal events (candidates for a future doctrinal principle). */
  exceptions?:AiException[]
}
/** Sudden situations in which a learned lesson may be broken (lessonRules:2):
 * `gun-capture` — a visible enemy group stands within 2 cells of the own gun,
 * is not held by an equal own force and would capture it within 15 s. */
export const AI_EXCEPTION_SITUATIONS=['gun-capture'] as const
export type AiExceptionSituation=typeof AI_EXCEPTION_SITUATIONS[number]
export interface AiException {
  t:number
  rule:LessonRule
  situation:AiExceptionSituation
  /** Target of the order, then the threatening group. */
  cells:IntentCell[]
  /** 20 s later: the own gun still stands (held) or not (lost). */
  outcome?:'held'|'lost'
}

export interface DoctrineProfile {
  /** Start phase lasts at least / at most (seconds, exam quality). */
  startMin:number;startMax:number
  /** No finale before this time unless the gun race begins. */
  earliestFinale:number
  /** Strike group / known enemy in the focus sector needed for the finale. */
  finaleRatio:number
  minStrike:number
  /** Smallest group that may move toward the enemy (screens/recon excepted). */
  minGroup:number
  /** Reserve strikes an enemy group this many times weaker (exploitable success). */
  exploitRatio:number
  reserveCooldown:number
  /** Routine advances beyond midfield are allowed before the finale. */
  earlyAdvance:boolean
  feint:boolean
  /** Base garrison kept when surplus goes to the strike group. */
  baseKeep:number
}
export const DOCTRINE_PROFILES:Readonly<Record<DoctrineId,DoctrineProfile>>={
  'defense-in-depth':{startMin:30,startMax:90,earliestFinale:210,finaleRatio:1.8,minStrike:50,minGroup:10,exploitRatio:2.2,reserveCooldown:25,earlyAdvance:false,feint:false,baseKeep:10},
  'active-defense':{startMin:25,startMax:60,earliestFinale:150,finaleRatio:1.5,minStrike:40,minGroup:10,exploitRatio:1.4,reserveCooldown:12,earlyAdvance:false,feint:false,baseKeep:8},
  offensive:{startMin:15,startMax:40,earliestFinale:75,finaleRatio:1.25,minStrike:35,minGroup:12,exploitRatio:1.8,reserveCooldown:20,earlyAdvance:true,feint:false,baseKeep:8},
  deceptive:{startMin:25,startMax:60,earliestFinale:120,finaleRatio:1.4,minStrike:40,minGroup:10,exploitRatio:1.8,reserveCooldown:20,earlyAdvance:false,feint:true,baseKeep:8},
}
export const DOCTRINE_CONFIG={
  /** Minimum time before the focus sector or the phase may change again. */
  planDwell:30,
  finaleMinSeconds:20,
  engagementMinSeconds:20,
  refocusSeconds:45,
  /** Finale ends when the strike group falls below this share of its entry strength. */
  finaleCollapse:.35,
  /** …or makes no progress for this long while outnumbered (culmination). */
  culminationSeconds:30,
  screenTroops:5,screenDepth:6,
  reconTroops:5,reconInterval:30,
  feintTroops:12,feintInterval:60,feintLimit:3,
  maxIntent:48,maxExceptions:32,
} as const
/** Bench-only ablation switches (ТЗ раздел 10: every principle is a flag). The
 * game never sets them; scripts/doctrine-bench.mjs --ablate=a,b fills the set in
 * its worker processes. Order kinds, 'fire', 'trickle', 'depthlimit'. */
export const DOCTRINE_ABLATION=new Set<string>()
const off=(flag:string)=>DOCTRINE_ABLATION.size>0&&DOCTRINE_ABLATION.has(flag)
/** Execution quality by level: lower levels plan with simplifications and noise. */
export const DOCTRINE_QUALITY:Readonly<Record<TrainingDifficulty,number>>={basic:.4,tactical:.6,adaptive:.8,exam:1}

type Cell={x:number;y:number}
export type Force={id:string;x:number;y:number;troops:number}
export interface DoctrineMemory {
  id:DoctrineId
  phase:DoctrinePhase
  since:number
  /** Main-effort sector: 0 left (cols 0–2), 1 centre (3–6), 2 right (7–9). */
  sector:0|1|2
  sectorSince:number
  assembly?:Cell
  strikeAtEntry?:number
  progressAt?:number;progressDepth?:number
  reserveAt?:number
  reconAt?:number;reconFlank?:0|1
  feintAt?:number;feints?:number
  intent:AiIntent
  /** lessonRules:1 only: sector observations the corrective behaviours need. */
  lesson?:LessonTrack
  /** lessonRules:2: bookkeeping of the hard lesson constraints (lesson-rules.ts). */
  gate?:LessonGateTrack
}
export interface LessonGateTrack {
  /** Small packets from bases: [time, lane] (П10.2). */
  packets:Array<[number,number]>
  /** Merges and moves since `phaseAt` (П7.2). */
  merges:number;moves:number;phaseAt:number
  /** Last shot at the enemy gun (П8.1). */
  gunFireAt?:number
}
/** Per sector (0 left, 1 centre, 2 right); -1 = never. */
export interface LessonTrack {
  /** Peak own troops beyond midfield since the last repulse, and when it was repulsed (П11.1). */
  ownPeak:number[];repelled:number[]
  /** Peak visible enemy troops on our half, and when that attack was repelled (П11.2). */
  enemyPeak:number[];counterAt:number[]
  /** Last shot at the visible enemy gun (П8.1). */
  gunFireAt?:number
}
export interface DoctrineContext {
  state:GameState
  side:Side
  difficulty:TrainingDifficulty
  /** The commander's map: confirmed and last reported enemy groups. */
  enemies:ReadonlyArray<Force>
  /** Current confirmed contacts only (triggers react to these). */
  sightings:ReadonlyArray<Force>
  enemyGun?:Cell
  /** The finaleRules race is pressing the enemy gun (bot.finale mode 'press'). */
  race:boolean
  reservesLeft:number
  /** lessonRules:1 — strengths of the lessons this controller was created with. */
  lessons?:LessonSnapshot
  /** Lesson rules revision: 1 acts with probability = strength; 2 acts always and
   * from `lessonHard` on is a hard constraint on every order (lesson-rules.ts). */
  lessonRules?:1|2
  lessonHard?:number
}
export interface DoctrineOrder {
  kind:'screen'|'recon'|'assembly'|'reserve'|'feint'|'fix'|'strike'|'raid'|'follow'
    /** Corrective orders of learned lessons (lessonRules:1). */
    |'guard'|'support'|'depth'|'cover'|'drain'|'counter'
  from:string
  to:Cell
  /** Troops to move; Infinity = the whole group in one move. */
  count:number
  trigger?:ReserveTrigger
  /** Concealed posture of a small forward post (П12.1 lesson, terrain rules only). */
  posture?:Posture
}

const sectorOf=(x:number):0|1|2=>x<=2?0:x>=7?2:1
const SECTOR_COLS:ReadonlyArray<ReadonlyArray<number>>=[[1,0,2],[4,5,3,6],[8,9,7]]
export const depthOf=(side:Side,y:number)=>side==='red'?y:GRID.rows-1-y
export const rowAt=(side:Side,d:number)=>side==='red'?d:GRID.rows-1-d
const cheb=(a:Cell,b:Cell)=>Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))
const roll=(state:GameState,side:Side,what:string,bucket:number)=>deterministicHash(state.match.seed,'doctrine',side,what,bucket)/0x1_0000_0000
const cell=(c:Cell):IntentCell=>({col:Math.round(c.x),row:Math.round(c.y)})

// ---- Lessons (lessonRules:1) -------------------------------------------------
/** Strength of a learned lesson in this decision's controller (0 = none). */
export const lessonStrength=(ctx:Pick<DoctrineContext,'lessons'>,rule:LessonRule):number=>ctx.lessons?.[rule]??0
/** A lesson acts in this battle with probability = its strength, decided once
 * per battle and seat (deterministic by the seed); strength 1 always acts.
 * Without a lesson every corrective behaviour is skipped, so controllers
 * without lessons keep their decisions exactly. */
export function lessonActive(ctx:Pick<DoctrineContext,'lessons'|'state'|'side'|'lessonRules'>,rule:LessonRule):boolean {
  const s=lessonStrength(ctx,rule)
  // lessonRules:2 — every learned lesson acts; its strength decides soft or hard.
  if(ctx.lessonRules===2)return s>0
  return s>0&&(s>=1||roll(ctx.state,ctx.side,`lesson:${rule}`,0)<s)
}
/** lessonRules:2: strength from which a lesson is a hard constraint (recorded in the controller). */
export const LESSON_HARD_THRESHOLD=.5
/** A hard lesson (lessonRules:2): no order of any branch may break it, except in an emergency. */
export function lessonHard(ctx:Pick<DoctrineContext,'lessons'|'lessonRules'|'lessonHard'>,rule:LessonRule):boolean {
  return ctx.lessonRules===2&&lessonStrength(ctx,rule)>=(ctx.lessonHard??LESSON_HARD_THRESHOLD)
}
const LESSON_CONFIG_DOCTRINE={
  /** Rows the early-warning screens move toward the enemy (П3.2). */
  warningRows:2,
  /** Minimum strength of a raid at the gun at full lesson strength (П6.2). */
  raidTroops:50,
  /** Base share of all own troops kept as a reserve before contact (П10.1). */
  reserveShare:.18,
  /** Seconds an axis stays closed after an own attack there was repelled (П11.1). */
  repelSeconds:60,
  /** Seconds to answer a repelled enemy attack with an own advance (П11.2). */
  counterSeconds:60,
  /** A base above this many troops with no threat is drained to `drainKeep` (П6.1). */
  idleBase:34,drainKeep:20,
  guardTroops:8,supportTroops:5,
} as const
export {LESSON_CONFIG_DOCTRINE}
function restoreLessonTrack(v:unknown):LessonTrack|undefined {
  const t=v as Partial<LessonTrack>|undefined
  const three=(a:unknown):a is number[]=>Array.isArray(a)&&a.length===3&&a.every(n=>typeof n==='number'&&Number.isFinite(n))
  if(!t||typeof t!=='object'||!three(t.ownPeak)||!three(t.repelled)||!three(t.enemyPeak)||!three(t.counterAt))return undefined
  return {ownPeak:[...t.ownPeak],repelled:[...t.repelled],enemyPeak:[...t.enemyPeak],counterAt:[...t.counterAt],...(Number.isFinite(t.gunFireAt)?{gunFireAt:t.gunFireAt}:{})}
}
/** Sector observations for П11.1/П11.2: an own advance beyond midfield that
 * lost half its strength in sight of the enemy was repelled; an enemy attack on
 * our half that lost half its visible strength was repelled by us. */
export function observeLessons(memory:DoctrineMemory,ctx:DoctrineContext):void {
  if(!lessonActive(ctx,'P11.1')&&!lessonActive(ctx,'P11.2'))return
  const t=memory.lesson??={ownPeak:[0,0,0],repelled:[-1,-1,-1],enemyPeak:[0,0,0],counterAt:[-1,-1,-1]}
  const own=[0,0,0],enemy=[0,0,0]
  for(const p of ctx.state.outposts)if(p.side===ctx.side&&p.troops>0&&depthOf(ctx.side,p.y)>=10)own[sectorOf(p.x)]+=p.troops
  for(const c of ctx.state.columns)if(c.side===ctx.side&&!c.arrived&&c.troops>0&&depthOf(ctx.side,c.y)>=9.5)own[sectorOf(Math.round(c.x))]+=c.troops
  for(const e of ctx.sightings)if(depthOf(ctx.side,e.y)<=9)enemy[sectorOf(Math.round(e.x))]+=e.troops
  for(const s of [0,1,2]){
    if(own[s]>t.ownPeak[s])t.ownPeak[s]=own[s]
    else if(t.ownPeak[s]>=10&&own[s]<=t.ownPeak[s]*.5&&ctx.enemies.some(e=>sectorOf(Math.round(e.x))===s&&depthOf(ctx.side,e.y)>=9)){t.repelled[s]=ctx.state.time;t.ownPeak[s]=own[s]}
    if(enemy[s]>t.enemyPeak[s])t.enemyPeak[s]=enemy[s]
    else if(t.enemyPeak[s]>=10&&enemy[s]<=t.enemyPeak[s]*.5){t.counterAt[s]=ctx.state.time;t.enemyPeak[s]=enemy[s]}
  }
}
/** Bookkeeping of a corrective order that was given. */
export function noteLessonOrder(memory:DoctrineMemory,order:DoctrineOrder,time:number):void {
  if(order.kind==='counter'&&memory.lesson)memory.lesson.counterAt[sectorOf(order.to.x)]=-1
  void time
}
/** Early-warning screens stand further forward with the П3.2 lesson. */
export function screenDepthOf(ctx:DoctrineContext):number {
  return DOCTRINE_CONFIG.screenDepth+(lessonActive(ctx,'P3.2')?Math.max(1,Math.round(LESSON_CONFIG_DOCTRINE.warningRows*lessonStrength(ctx,'P3.2'))):0)
}

/** Deterministic doctrine for a seat when none is set. */
export function chooseDoctrine(seed:number,side:Side):DoctrineId {
  return DOCTRINES[deterministicHash(seed,'doctrine-choice',side)%DOCTRINES.length]
}
export const isDoctrineId=(v:unknown):v is DoctrineId=>typeof v==='string'&&(DOCTRINES as readonly string[]).includes(v)

/** A controller that first decides after the start window (restored or late
 * scenario) begins with the engagement; its sector is chosen on the first step. */
export function createDoctrineMemory(id:DoctrineId,side:Side,time:number):DoctrineMemory {
  const phase:DoctrinePhase=time>=DOCTRINE_PROFILES[id].startMax?'engagement':'start'
  return {id,phase,since:time,sector:1,sectorSince:phase==='start'?time:time-DOCTRINE_CONFIG.planDwell,intent:{revision:1,side,doctrine:id,phases:[{t:round(time),phase}]}}
}
const round=(t:number)=>Math.round(t*10)/10

export function restoreDoctrineMemory(value:unknown):DoctrineMemory|undefined {
  const v=value as Partial<DoctrineMemory>|undefined
  if(!v||typeof v!=='object'||!isDoctrineId(v.id)||!['start','engagement','finale'].includes(v.phase as string))return undefined
  if(!Number.isFinite(v.since)||!Number.isFinite(v.sectorSince)||![0,1,2].includes(v.sector as number))return undefined
  const intent=validAiIntent(v.intent)?structuredClone(v.intent):undefined
  if(!intent)return undefined
  const okCell=(c:unknown):c is Cell=>!!c&&typeof c==='object'&&Number.isInteger((c as Cell).x)&&Number.isInteger((c as Cell).y)&&(c as Cell).x>=0&&(c as Cell).x<GRID.cols&&(c as Cell).y>=0&&(c as Cell).y<GRID.rows
  const num=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)
  const out:DoctrineMemory={id:v.id!,phase:v.phase!,since:v.since!,sector:v.sector!,sectorSince:v.sectorSince!,intent}
  if(okCell(v.assembly))out.assembly={x:v.assembly.x,y:v.assembly.y}
  for(const k of ['strikeAtEntry','progressAt','progressDepth','reserveAt','reconAt','feintAt','feints'] as const)if(num(v[k]))(out as unknown as Record<string,number>)[k]=v[k] as number
  if(v.reconFlank===0||v.reconFlank===1)out.reconFlank=v.reconFlank
  const track=restoreLessonTrack(v.lesson);if(track)out.lesson=track
  const g=v.gate as Partial<LessonGateTrack>|undefined
  if(g&&typeof g==='object'&&Array.isArray(g.packets)&&num(g.merges)&&num(g.moves)&&num(g.phaseAt))out.gate={packets:g.packets.filter(x=>Array.isArray(x)&&x.length===2&&num(x[0])&&[0,1,2].includes(x[1])).slice(-16).map(x=>[x[0],x[1]] as [number,number]),
    merges:g.merges!,moves:g.moves!,phaseAt:g.phaseAt!,...(num(g.gunFireAt)?{gunFireAt:g.gunFireAt}:{})}
  return out
}

/** Shape check shared with report validation (shared/report-schema.mjs mirrors it). */
export function validAiIntent(v:unknown):v is AiIntent {
  const i=v as AiIntent
  const okCell=(c:IntentCell|undefined)=>c===undefined||!!c&&Number.isInteger(c.col)&&Number.isInteger(c.row)&&c.col>=0&&c.col<GRID.cols&&c.row>=0&&c.row<GRID.rows
  return !!i&&typeof i==='object'&&i.revision===1&&(i.side==='blue'||i.side==='red')&&isDoctrineId(i.doctrine)
    &&Array.isArray(i.phases)&&i.phases.length>=1&&i.phases.length<=DOCTRINE_CONFIG.maxIntent
    &&i.phases.every(p=>!!p&&Number.isFinite(p.t)&&p.t>=0&&['start','engagement','finale'].includes(p.phase)&&okCell(p.focus))
    &&(i.reserve===undefined||Array.isArray(i.reserve)&&i.reserve.length<=DOCTRINE_CONFIG.maxIntent&&i.reserve.every(r=>!!r&&Number.isFinite(r.t)&&r.t>=0&&['penetration','exploit','gun'].includes(r.trigger)&&okCell(r.cell)&&!!r.cell))
    &&(i.exceptions===undefined||Array.isArray(i.exceptions)&&i.exceptions.length<=DOCTRINE_CONFIG.maxExceptions&&i.exceptions.every(validAiException))
}
const LESSON_RULE_SET=new Set(['P2.1','P3.1','P3.2','P4.1','P4.2','P5.1','P5.3','P6.1','P6.2','P7.1','P7.2','P8.1','P8.2','P9.1','P9.2','P10.1','P10.2','P11.1','P11.2','P12.1','P13.1','P13.2','P14.1','P14.2'])
export function validAiException(v:unknown):v is AiException {
  const e=v as AiException
  return !!e&&typeof e==='object'&&Number.isFinite(e.t)&&e.t>=0&&LESSON_RULE_SET.has(e.rule)&&(AI_EXCEPTION_SITUATIONS as readonly string[]).includes(e.situation)
    &&Array.isArray(e.cells)&&e.cells.length<=4&&e.cells.every(c=>!!c&&Number.isInteger(c.col)&&Number.isInteger(c.row)&&c.col>=0&&c.col<GRID.cols&&c.row>=0&&c.row<GRID.rows)
    &&(e.outcome===undefined||e.outcome==='held'||e.outcome==='lost')
}

function profileOf(memory:DoctrineMemory):DoctrineProfile { return DOCTRINE_PROFILES[memory.id] }
const ownPosts=(ctx:DoctrineContext)=>ctx.state.outposts.filter(p=>p.side===ctx.side&&p.troops>0)
const ownBases=(ctx:DoctrineContext)=>ctx.side==='red'?ctx.state.redBases:ctx.state.blueBases
const ownGun=(ctx:DoctrineContext)=>ctx.side==='red'?ctx.state.redArt:ctx.state.blueArt
const enemySide=(ctx:DoctrineContext):Side=>ctx.side==='red'?'blue':'red'
const passable=(ctx:DoctrineContext,x:number,y:number)=>x>=0&&x<GRID.cols&&y>=0&&y<GRID.rows&&getMapCell(ctx.state.match.mapId,x,y).layers.passable
  &&![...ctx.state.blueBases,...ctx.state.redBases].some(b=>b.x===x&&b.y===y)
const cover=(ctx:DoctrineContext,x:number,y:number)=>getDirectDamageTakenMultiplier(ctx.state.match.mapId,x,y)

/** Known enemy fortification on an observed cell (fog of war: unseen works are unknown). */
export function knownEnemyWorks(ctx:Pick<DoctrineContext,'state'|'side'>,x:number,y:number):number {
  if(!fieldWorksActive(ctx.state))return 0
  const c=fortificationAt(ctx.state,Math.round(x),Math.round(y))
  if(!c||c.side===ctx.side||!canSideObserveCell(ctx.state,ctx.side,x,y))return 0
  return c.value
}

/** Enemy strength opposing each sector (enemy half of the field), with fortified
 * cells counted heavier and unobserved ground as a risk premium. */
export function sectorCosts(ctx:DoctrineContext):number[] {
  const costs=[0,0,0]
  for(const e of ctx.enemies){
    const d=depthOf(ctx.side,e.y);if(d<6)continue
    const works=knownEnemyWorks(ctx,e.x,e.y)
    costs[sectorOf(Math.round(e.x))]+=e.troops*(works>=60?1.6:works>=30?1.3:1)/Math.max(.5,cover(ctx,Math.round(e.x),Math.round(e.y)))
  }
  for(const s of [0,1,2] as const){
    let unknown=0,blocked=0,total=0
    for(const x of SECTOR_COLS[s])for(const d of [8,11,14]){
      const y=rowAt(ctx.side,d);total++
      if(!getMapCell(ctx.state.match.mapId,x,y).layers.passable)blocked++
      else if(!canSideObserveCell(ctx.state,ctx.side,x,y))unknown++
    }
    costs[s]+=unknown*1.5+blocked/total*30+(s===1?4:0)
    if(ctx.enemyGun&&sectorOf(Math.round(ctx.enemyGun.x))===s)costs[s]-=25
  }
  return costs
}

function chooseSector(ctx:DoctrineContext,exclude?:number):0|1|2 {
  const q=DOCTRINE_QUALITY[ctx.difficulty],costs=sectorCosts(ctx)
  const order=([0,1,2] as const).filter(s=>s!==exclude).sort((a,b)=>costs[a]-costs[b]||a-b)
  // Lower levels sometimes misjudge the weak sector.
  if(roll(ctx.state,ctx.side,'focus',Math.floor(ctx.state.time/30))<(1-q)*.5)return order[order.length-1]
  return order[0]
}

/** Concealed assembly area in the focus sector, out of reach of known enemies. */
export function chooseAssembly(ctx:DoctrineContext,sector:0|1|2):Cell|undefined {
  const options:Array<Cell&{score:number}>=[]
  for(const x of SECTOR_COLS[sector])for(const d of [4,5,6]){
    const y=rowAt(ctx.side,d)
    if(!passable(ctx,x,y))continue
    const threat=ctx.enemies.some(e=>Math.hypot(e.x-x,e.y-y)<=troopsToTier(e.troops)+2)
    options.push({x,y,score:cover(ctx,x,y)*4+(threat?10:0)+Math.abs(d-5)*.5+SECTOR_COLS[sector].indexOf(x)*.3})
  }
  options.sort((a,b)=>a.score-b.score||a.x-b.x||a.y-b.y)
  return options[0]&&{x:options[0].x,y:options[0].y}
}

/** Objective of the main effort: the known enemy gun, else its likely line in the focus sector. */
export function focusObjective(memory:DoctrineMemory,ctx:DoctrineContext):Cell {
  if(ctx.enemyGun)return {x:Math.round(ctx.enemyGun.x),y:Math.round(ctx.enemyGun.y)}
  for(const x of SECTOR_COLS[memory.sector])for(const d of [17,18,16,15]){const y=rowAt(ctx.side,d);if(passable(ctx,x,y))return {x,y}}
  return {x:SECTOR_COLS[memory.sector][0],y:rowAt(ctx.side,17)}
}

/** Own troops of the main effort: everything at or beyond the assembly depth in
 * the focus sector except screens. */
export function strikeStrength(memory:DoctrineMemory,ctx:DoctrineContext):number {
  let n=0
  for(const p of ownPosts(ctx))if(sectorOf(p.x)===memory.sector&&depthOf(ctx.side,p.y)>=4&&p.troops>7)n+=p.troops
  for(const c of ctx.state.columns)if(c.side===ctx.side&&!c.arrived&&c.troops>7&&sectorOf(Math.round(c.tx))===memory.sector&&depthOf(ctx.side,c.ty)>=4)n+=c.troops
  return n
}
/** Known enemy force the strike group would meet in the focus sector. */
export function focusOpposition(memory:DoctrineMemory,ctx:DoctrineContext):number {
  let n=0
  for(const e of ctx.enemies)if(sectorOf(Math.round(e.x))===memory.sector&&depthOf(ctx.side,e.y)>=7)n+=e.troops*(knownEnemyWorks(ctx,e.x,e.y)>=30?1.3:1)
  return n
}

function pushPhase(memory:DoctrineMemory,ctx:DoctrineContext,phase:DoctrinePhase):void {
  memory.phase=phase;memory.since=ctx.state.time
  const focus=phase==='start'?undefined:cell(focusObjective(memory,ctx))
  memory.intent.phases.push({t:round(ctx.state.time),phase,...(focus?{focus}:{})})
  if(memory.intent.phases.length>DOCTRINE_CONFIG.maxIntent)memory.intent.phases.splice(1,1)
}

/** Phase machine with explicit conditions and hysteresis. */
export function advanceDoctrine(memory:DoctrineMemory,ctx:DoctrineContext):void {
  const t=ctx.state.time,p=profileOf(memory),q=DOCTRINE_QUALITY[ctx.difficulty],slow=2-q
  const inPhase=t-memory.since
  if(ctx.lessons)observeLessons(memory,ctx)
  if(memory.phase==='start'){
    const depth=screenDepthOf(ctx)
    const screens=ownPosts(ctx).filter(o=>o.ready&&o.troops<=8&&Math.abs(depthOf(ctx.side,o.y)-depth)<=1).length
    const contact=ctx.sightings.some(e=>depthOf(ctx.side,e.y)<=10)
    // П3.1 lesson: the start lasts until a screen stands on every axis.
    if(inPhase>=p.startMin*slow&&(screens>=(lessonActive(ctx,'P3.1')?3:2)||contact)||inPhase>=p.startMax*slow){
      memory.sector=chooseSector(ctx);memory.sectorSince=t;memory.assembly=chooseAssembly(ctx,memory.sector)
      pushPhase(memory,ctx,'engagement')
    }
    return
  }
  if(memory.phase==='engagement'){
    // A plan is kept at least planDwell; the focus may then move to a cheaper sector.
    if(t-memory.sectorSince>=DOCTRINE_CONFIG.planDwell){
      const costs=sectorCosts(ctx),best=chooseSector(ctx)
      if(best!==memory.sector&&costs[best]<costs[memory.sector]*.7-3){
        memory.sector=best;memory.sectorSince=t;memory.assembly=chooseAssembly(ctx,best)
        memory.intent.phases.push({t:round(t),phase:'engagement',focus:cell(focusObjective(memory,ctx))})
        if(memory.intent.phases.length>DOCTRINE_CONFIG.maxIntent)memory.intent.phases.splice(1,1)
      }else memory.sectorSince=t
      if(!memory.assembly)memory.assembly=chooseAssembly(ctx,memory.sector)
    }
    const strike=strikeStrength(memory,ctx),opposition=focusOpposition(memory,ctx)
    const ratio=strike/Math.max(8,opposition)
    // Hysteresis: a fresh plan gets time to assemble; after a failed finale, longer.
    const settle=memory.intent.phases.some(x=>x.phase==='finale')?DOCTRINE_CONFIG.refocusSeconds:DOCTRINE_CONFIG.engagementMinSeconds
    const ready=t>=p.earliestFinale*slow&&strike>=p.minStrike&&ratio>=p.finaleRatio&&inPhase>=settle
    // Nothing more can arrive: waiting for a better ratio only loses time.
    const exhausted=ctx.reservesLeft===0&&strike>=Math.min(p.minStrike,20)&&t>=p.earliestFinale&&inPhase>=settle
    if(ready||ctx.race||exhausted){
      if(ctx.enemyGun&&sectorOf(Math.round(ctx.enemyGun.x))!==memory.sector&&(ctx.race||t-memory.sectorSince>=10)){memory.sector=sectorOf(Math.round(ctx.enemyGun.x));memory.sectorSince=t;memory.assembly=chooseAssembly(ctx,memory.sector)}
      memory.strikeAtEntry=Math.max(strike,1);memory.progressAt=t;memory.progressDepth=frontDepth(memory,ctx)
      pushPhase(memory,ctx,'finale')
    }
    return
  }
  // Finale: watch for collapse or culmination of the main effort.
  const front=frontDepth(memory,ctx)
  if(front>(memory.progressDepth??0)+.5){memory.progressDepth=front;memory.progressAt=t}
  if(inPhase<DOCTRINE_CONFIG.finaleMinSeconds||ctx.race)return
  const strike=strikeStrength(memory,ctx)
  const collapsed=strike<Math.max(10,(memory.strikeAtEntry??0)*DOCTRINE_CONFIG.finaleCollapse)
  const culminated=t-(memory.progressAt??t)>=DOCTRINE_CONFIG.culminationSeconds&&strike<focusOpposition(memory,ctx)
  if((collapsed||culminated)&&ctx.reservesLeft>0){
    memory.sector=chooseSector(ctx,memory.sector);memory.sectorSince=t;memory.assembly=chooseAssembly(ctx,memory.sector)
    delete memory.strikeAtEntry;delete memory.progressAt;delete memory.progressDepth
    pushPhase(memory,ctx,'engagement')
  }
}
/** Deepest own group of the main effort (culmination detector, П11). */
function frontDepth(memory:DoctrineMemory,ctx:DoctrineContext):number {
  let best=0
  for(const p of ownPosts(ctx))if(p.troops>7&&sectorOf(p.x)===memory.sector)best=Math.max(best,depthOf(ctx.side,p.y))
  for(const c of ctx.state.columns)if(c.side===ctx.side&&!c.arrived&&c.troops>7&&sectorOf(Math.round(c.x))===memory.sector)best=Math.max(best,depthOf(ctx.side,c.y))
  return best
}

/** Rescuers of the enemy gun: known enemy groups that could reach it in time. */
export function gunRescuers(ctx:Pick<DoctrineContext,'enemies'>,gun:Cell):Force[] {
  return ctx.enemies.filter(e=>e.troops>=4&&cheb(e,gun)<=4)
}
/** A rescuer is pinned when an own group is in contact with it or a column is on its way to contact. */
export function pinned(ctx:Pick<DoctrineContext,'state'|'side'>,enemy:Force):boolean {
  const near=(c:Cell)=>cheb(c,enemy)<=1.05
  return ctx.state.outposts.some(p=>p.side===ctx.side&&p.troops>=4&&near(p))
    ||ctx.state.columns.some(c=>c.side===ctx.side&&!c.arrived&&c.troops>=4&&near({x:c.tx,y:c.ty}))
}
/** Raid on the gun (П9): a big enough group, and every known rescuer pinned. */
export function raidConditions(ctx:DoctrineContext,raider:Force,minTroops=20):{ready:boolean;unpinned:Force[]} {
  if(!ctx.enemyGun)return {ready:false,unpinned:[]}
  const gun={x:Math.round(ctx.enemyGun.x),y:Math.round(ctx.enemyGun.y)}
  const unpinned=gunRescuers(ctx,gun).filter(e=>!pinned(ctx,e)&&cheb(e,raider)>1.05)
  const defenders=ctx.enemies.filter(e=>cheb(e,gun)<=1.5).reduce((n,e)=>n+e.troops,0)
  return {ready:raider.troops>=minTroops&&raider.troops>defenders*1.2&&unpinned.length===0,unpinned}
}

/** Standing positions the routine logic must not march away while the plan needs them. */
export function doctrineKeep(memory:DoctrineMemory,ctx:DoctrineContext):Map<string,number> {
  const keep=new Map<string,number>()
  // lessonRules:2 — the guard of the own gun by the commander's guard policy, even without replacements.
  if(ctx.lessonRules===2){const g=guardKeep(memory,ctx);if(g)keep.set(g.id,g.count)}
  if(ctx.reservesLeft===0)return keep
  // П14.1 lesson: the gun guard stays where it is in every phase.
  if(ctx.lessonRules!==2&&lessonActive(ctx,'P14.1')){const gun=ownGun(ctx);if(gun.hp>0)for(const p of ownPosts(ctx))if(p.troops<=LESSON_CONFIG_DOCTRINE.guardTroops+4&&cheb(p,gun)<=2)keep.set(p.id,p.troops)}
  if(memory.phase==='finale')return keep
  const depth=screenDepthOf(ctx)
  for(const p of ownPosts(ctx))if(p.ready&&p.troops<=8&&Math.abs(depthOf(ctx.side,p.y)-depth)<=1)keep.set(p.id,p.troops)
  return keep
}

/** Guard policy of the own gun (lessonRules:2, П14.1). Not a global rule: a
 * learned (hard) П14.1 lesson makes the guard inviolable for any commander; a
 * weak lesson keeps it inviolable under the defensive doctrines, while the
 * offensive and deceptive doctrines may take it into the finale strike. */
export type GuardPolicy='inviolable'|'flexible'
export function guardPolicy(memory:Pick<DoctrineMemory,'id'>,ctx:DoctrineContext):GuardPolicy|undefined {
  if(ctx.lessonRules!==2||lessonStrength(ctx,'P14.1')<=0)return undefined
  return lessonHard(ctx,'P14.1')||memory.id==='defense-in-depth'||memory.id==='active-defense'?'inviolable':'flexible'
}
/** The own post guarding the gun: within 2 cells (detector radius), ≥3 troops; nearest, then largest. */
export function guardPost(ctx:DoctrineContext):Outpost|undefined {
  const gun=ownGun(ctx);if(gun.hp<=0)return undefined
  return ownPosts(ctx).filter(p=>p.troops>=3&&cheb(p,gun)<=2).sort((a,b)=>cheb(a,gun)-cheb(b,gun)||b.troops-a.troops||a.id.localeCompare(b.id))[0]
}
/** Troops of the guard that no branch may move (sourceKeep). */
export function guardKeep(memory:DoctrineMemory,ctx:DoctrineContext):{id:string;count:number}|undefined {
  const policy=guardPolicy(memory,ctx)
  if(!policy||policy==='flexible'&&(memory.phase==='finale'||ctx.race))return undefined
  const p=guardPost(ctx)
  return p&&{id:p.id,count:Math.min(p.troops,LESSON_CONFIG_DOCTRINE.guardTroops)}
}
/** Strike estimate of a launch at the known enemy gun from this seat's map (П6.2, lessonRules:2). */
export function strikeEstimate(ctx:DoctrineContext,from:Cell,count:number):StrikeEstimate|undefined {
  const gun=ctx.enemyGun;if(!gun)return undefined
  const speed=CONFIG.troopSpeed,eta=(c:Cell)=>Math.max(0,cheb(c,gun)-1)/speed
  const same=(c:Cell)=>Math.round(c.x)===Math.round(from.x)&&Math.round(c.y)===Math.round(from.y)
  const joining=[...ownPosts(ctx).filter(p=>cheb(p,gun)<=1.05&&!same(p)).map(p=>({troops:p.troops,eta:0})),
    ...ctx.state.columns.filter(k=>k.side===ctx.side&&!k.arrived&&k.troops>0&&cheb({x:k.tx,y:k.ty},gun)<=1.05).map(k=>({troops:k.troops,eta:eta(k)}))]
  const defenders=ctx.enemies.filter(e=>cheb(e,gun)<=1.5).reduce((n,e)=>n+e.troops,0)
  const rescuers=ctx.enemies.filter(e=>e.troops>=4&&cheb(e,gun)>1.5&&cheb(e,gun)<=8&&!pinned(ctx,e)).map(e=>({troops:e.troops,eta:eta(e)+.5}))
  return estimateGunStrike({gun,launch:{from,count},joining,defenders,rescuers,speed})
}

const free=(p:Outpost|Base)=>Math.floor(p.troops)
const isBase=(p:Outpost|Base):p is Base=>'lastRegen'in p

/** Orders that serve the current phase, best first. The caller gives at most
 * one per decision through the ordinary command path. */
export function doctrineOrders(memory:DoctrineMemory,ctx:DoctrineContext):DoctrineOrder[] {
  const all=planOrders(memory,ctx)
  return DOCTRINE_ABLATION.size?all.filter(o=>!off(o.kind)):all
}
function planOrders(memory:DoctrineMemory,ctx:DoctrineContext):DoctrineOrder[] {
  const out:DoctrineOrder[]=[],t=ctx.state.time,p=profileOf(memory),q=DOCTRINE_QUALITY[ctx.difficulty]
  const side=ctx.side,bases=ownBases(ctx).filter(b=>b.troops>0)
  const posts=ownPosts(ctx).filter(o=>o.ready)
  const idle=(o:Outpost|Base)=>!o.withdrawalLocked&&!isGroundPositionInContact(ctx.state,o)
  const inbound=(c:Cell)=>ctx.state.columns.some(k=>k.side===side&&!k.arrived&&cheb({x:k.tx,y:k.ty},c)<=1)
  const exhausted=ctx.reservesLeft===0
  const L=(rule:LessonRule)=>lessonActive(ctx,rule),S=(rule:LessonRule)=>lessonStrength(ctx,rule)
  // П10.1 lesson: bases keep a reserve share of all own troops until contact.
  const reserveFloor=L('P10.1')?reserveFloorOf(ctx):0,baseTotal=bases.reduce((n,b)=>n+b.troops,0)
  const screenDepth=screenDepthOf(ctx)
  // lessonRules:2 — a missing guard of the own gun is placed first, in every phase.
  if(ctx.lessonRules===2&&guardKeepNeeded(memory,ctx)){const g=guardOrder(ctx,{posts,bases,idle,inbound,fromBase:(to,count,keep=0)=>bases.filter(b=>idle(b)&&b.troops-keep>=count+2).sort((a,b)=>cheb(a,to)-cheb(b,to)||b.troops-a.troops||a.id.localeCompare(b.id))[0]});if(g)out.push(g)}
  // Screens on the approaches (start; restored later if lost).
  const screenCells=([0,1,2] as const).map(s=>{
    let best:Cell&{score:number}|undefined
    for(const x of SECTOR_COLS[s])for(const d of [screenDepth,screenDepth-1,screenDepth+1]){
      const y=rowAt(side,d);if(!passable(ctx,x,y))continue
      let score=cover(ctx,x,y)*3+Math.abs(d-screenDepth)+SECTOR_COLS[s].indexOf(x)*.2
      // Lessons: cover (П2.1), standing works (П5.3), a command link (П13.2).
      if(ctx.lessons){
        if(L('P2.1'))score+=cover(ctx,x,y)*12*S('P2.1')
        if(L('P5.3'))score-=ownWorks(ctx,x,y)/25
        if(L('P13.2')&&!linkable(ctx,{x,y}))score+=10
      }
      if(!best||score<best.score)best={x,y,score}
    }
    return best
  })
  const screenNeeded=(c:Cell)=>!posts.some(o=>cheb(o,c)<=1)&&!inbound(c)&&!ctx.sightings.some(e=>cheb(e,c)<=troopsToTier(e.troops)+1)
  const fromBase=(to:Cell,count:number,keep=0)=>bases.filter(b=>idle(b)&&b.troops-keep>=count+2&&(!reserveFloor||baseTotal-count>=reserveFloor)).sort((a,b)=>cheb(a,to)-cheb(b,to)||b.troops-a.troops||a.id.localeCompare(b.id))[0]
  // П3.1 lesson: every axis gets its screen; a base may give one down to 4 troops.
  const allAxes=L('P3.1'),screenKeep=allAxes?Math.max(4,8-Math.round(4*S('P3.1'))):8
  const stealth=L('P12.1')&&experimental(ctx.state)
  if(!exhausted&&memory.phase!=='finale')for(const c of screenCells){
    if(!c||!screenNeeded(c))continue
    const b=fromBase(c,DOCTRINE_CONFIG.screenTroops,screenKeep);if(b)out.push({kind:'screen',from:b.id,to:{x:c.x,y:c.y},count:DOCTRINE_CONFIG.screenTroops,...(stealth?{posture:'stealth' as const}:{})})
    if(memory.phase==='start'&&!allAxes)break
  }
  if(ctx.lessons&&!exhausted)out.push(...lessonOrders(memory,ctx,{posts,bases,idle,inbound,fromBase}))
  if(memory.phase==='start')return out

  const assembly=memory.assembly
  // Reserve by trigger only, committed in one move (П10).
  const strikeGroup=assembly?posts.filter(o=>cheb(o,assembly)<=1&&o.troops>=p.minGroup&&idle(o)).sort((a,b)=>b.troops-a.troops)[0]:undefined
  if(memory.phase==='engagement'&&strikeGroup&&t-(memory.reserveAt??-1e9)>=p.reserveCooldown*(2-q)){
    const gun=ownGun(ctx)
    const threats:Array<{e:Force;trigger:ReserveTrigger;score:number}>=[]
    for(const e of ctx.sightings){
      const d=depthOf(side,e.y)
      if(gun.hp>0&&cheb(e,gun)<=3)threats.push({e,trigger:'gun',score:0})
      else if(d<=3)threats.push({e,trigger:'penetration',score:1})
      else if(d<=9&&e.troops*p.exploitRatio<=strikeGroup.troops&&cheb(e,strikeGroup)<=4)threats.push({e,trigger:'exploit',score:2})
    }
    threats.sort((a,b)=>a.score-b.score||b.e.troops-a.e.troops||a.e.id.localeCompare(b.e.id))
    const target=threats.find(x=>x.trigger!=='exploit'||x.e.troops>=4)
    if(target&&(target.trigger!=='penetration'||target.e.troops>=4))out.push({kind:'reserve',from:strikeGroup.id,to:{x:Math.round(target.e.x),y:Math.round(target.e.y)},count:Infinity,trigger:target.trigger})
  }

  if(memory.phase==='engagement'){
    // Build the strike group in the concealed area from base surplus and rear groups.
    if(assembly&&!exhausted){
      for(const b of [...bases].sort((a,b)=>b.troops-a.troops||a.id.localeCompare(b.id))){
        const surplus=reserveFloor?Math.min(free(b)-p.baseKeep,Math.floor(baseTotal-reserveFloor)):free(b)-p.baseKeep
        if(surplus>=p.minGroup&&idle(b)){out.push({kind:'assembly',from:b.id,to:assembly,count:surplus});break}
      }
      const rear=posts.filter(o=>o.troops>=p.minGroup&&depthOf(side,o.y)<=3&&cheb(o,assembly)>1&&idle(o)&&cheb(o,ownGun(ctx))>2)
        .sort((a,b)=>b.troops-a.troops||a.id.localeCompare(b.id))[0]
      if(rear)out.push({kind:'assembly',from:rear.id,to:assembly,count:Infinity})
    }
    // Reconnaissance of the enemy rear for the gun and the weak sector.
    if(q>=.6&&!ctx.enemyGun&&t-(memory.reconAt??-1e9)>=DOCTRINE_CONFIG.reconInterval){
      const flank=memory.reconFlank??(memory.sector===0?0:1)
      const xs=flank===0?[0,1,2]:[9,8,7]
      let target:Cell|undefined
      for(const d of [14,13,15,12])for(const x of xs){const y=rowAt(side,d);if(!target&&passable(ctx,x,y))target={x,y}}
      const b=target&&fromBase(target,DOCTRINE_CONFIG.reconTroops,10)
      if(target&&b)out.push({kind:'recon',from:b.id,to:target,count:DOCTRINE_CONFIG.reconTroops})
    }
    // Deception: a real group draws the reserve to the other flank (П12).
    if(p.feint&&t-memory.since>=20&&(memory.feints??0)<DOCTRINE_CONFIG.feintLimit&&t-(memory.feintAt??-1e9)>=DOCTRINE_CONFIG.feintInterval){
      const sector=memory.sector===0?2:memory.sector===2?0:(roll(ctx.state,side,'feint',memory.feints??0)<.5?0:2)
      let target:Cell|undefined
      for(const x of SECTOR_COLS[sector])for(const d of [9,10,8]){const y=rowAt(side,d);if(!target&&passable(ctx,x,y))target={x,y}}
      const src=target&&[...bases,...posts.filter(o=>sectorOf(o.x)===sector&&depthOf(side,o.y)<=5)].filter(o=>idle(o)&&free(o)-(isBase(o)?p.baseKeep-4:0)>=DOCTRINE_CONFIG.feintTroops)
        .sort((a,b)=>cheb(a,target!)-cheb(b,target!)||b.troops-a.troops||a.id.localeCompare(b.id))[0]
      if(target&&src)out.push({kind:'feint',from:src.id,to:target,count:isBase(src)?Math.max(DOCTRINE_CONFIG.feintTroops,Math.min(20,free(src)-p.baseKeep)):Infinity})
    }
    return out
  }

  // Finale: fix along the front, strike/raid with the main effort, follow-on echelon.
  const objective=focusObjective(memory,ctx)
  const lead=posts.filter(o=>sectorOf(o.x)===memory.sector&&o.troops>=p.minGroup&&depthOf(side,o.y)>=3&&!isGroundPositionInContact(ctx.state,o))
    .sort((a,b)=>b.troops-a.troops||depthOf(side,b.y)-depthOf(side,a.y)||a.id.localeCompare(b.id))[0]
  const fixers=(e:Force)=>posts.filter(o=>o.id!==lead?.id&&o.troops>=p.minGroup&&idle(o)&&cheb(o,e)<=5&&cheb(o,e)>1.05)
    .sort((a,b)=>cheb(a,e)-cheb(b,e)||b.troops-a.troops||a.id.localeCompare(b.id))
  // П6.2 lesson: only a strong group goes for the gun; П9.2: free enemy groups are pinned first.
  const minRaid=L('P6.2')?Math.round(20+(LESSON_CONFIG_DOCTRINE.raidTroops-20)*S('P6.2')):20
  let holdRaid=false
  if(lead&&ctx.enemyGun&&L('P9.2')){
    const gun=ctx.enemyGun,loose=ctx.sightings.filter(e=>e.troops>=4&&cheb(e,gun)>4&&!pinned(ctx,e)).sort((a,b)=>b.troops-a.troops||a.id.localeCompare(b.id))
    const looseTroops=loose.reduce((n,e)=>n+e.troops,0)
    if(looseTroops>=10&&lead.troops<looseTroops*3){
      holdRaid=true
      for(const e of loose){const f=fixers(e).filter(o=>o.troops>=Math.min(e.troops*.6,p.minGroup))[0];if(f){out.push({kind:'fix',from:f.id,to:{x:Math.round(e.x),y:Math.round(e.y)},count:Infinity});break}}
    }
  }
  if(lead&&ctx.enemyGun&&!holdRaid&&ctx.lessonRules===2&&L('P6.2')){
    // lessonRules:2 — no fixed minimum: the lead goes when the estimate says it
    // wins the race; otherwise the plan improvises: pin the rescuers, bring a
    // second group onto the lead, keep the follow-on echelon coming.
    if(strikeEstimate(ctx,lead,lead.troops)?.wins)out.push({kind:'raid',from:lead.id,to:objective,count:Infinity})
    else{
      for(const e of raidConditions(ctx,{id:lead.id,x:lead.x,y:lead.y,troops:lead.troops},1).unpinned){const f=fixers(e)[0];if(f){out.push({kind:'fix',from:f.id,to:{x:Math.round(e.x),y:Math.round(e.y)},count:Infinity});break}}
      const partner=posts.filter(o=>o.id!==lead.id&&o.troops>=p.minGroup&&idle(o)&&cheb(o,lead)<=5&&cheb(o,ctx.enemyGun!)>1.05)
        .sort((a,b)=>cheb(a,lead)-cheb(b,lead)||b.troops-a.troops||a.id.localeCompare(b.id))[0]
      if(partner)out.push({kind:'follow',from:partner.id,to:{x:lead.x,y:lead.y},count:Infinity})
    }
  }else if(lead&&ctx.enemyGun&&!holdRaid){
    const raid=raidConditions(ctx,{id:lead.id,x:lead.x,y:lead.y,troops:lead.troops},minRaid)
    if(raid.ready||q<.6&&lead.troops>=minRaid)out.push({kind:'raid',from:lead.id,to:objective,count:Infinity})
    else for(const e of raid.unpinned){const f=fixers(e)[0];if(f){out.push({kind:'fix',from:f.id,to:{x:Math.round(e.x),y:Math.round(e.y)},count:Infinity});break}}
    // No fixer available: an overwhelming group raids anyway.
    if(!raid.ready&&raid.unpinned.reduce((n,e)=>n+e.troops,0)*2<=lead.troops&&lead.troops>=minRaid)out.push({kind:'raid',from:lead.id,to:objective,count:Infinity})
  }
  if(lead&&!ctx.enemyGun)out.push({kind:'strike',from:lead.id,to:objective,count:Infinity})
  // Pin enemy groups elsewhere on the front so they cannot shift to the focus.
  const unpinnedFront=ctx.sightings.filter(e=>sectorOf(Math.round(e.x))!==memory.sector&&depthOf(side,e.y)>=6&&depthOf(side,e.y)<=13&&e.troops>=4&&!pinned(ctx,e))
    .sort((a,b)=>b.troops-a.troops||a.id.localeCompare(b.id))
  for(const e of unpinnedFront.slice(0,2)){const f=fixers(e).filter(o=>o.troops>=e.troops*.6)[0];if(f){out.push({kind:'fix',from:f.id,to:{x:Math.round(e.x),y:Math.round(e.y)},count:Infinity});break}}
  // Follow-on echelon: base surplus joins the lead group, never in small packets.
  if(lead&&!exhausted)for(const b of [...bases].sort((a,b)=>b.troops-a.troops||a.id.localeCompare(b.id))){
    const surplus=free(b)-p.baseKeep
    if(surplus>=p.minGroup&&idle(b)){out.push({kind:'follow',from:b.id,to:{x:lead.x,y:lead.y},count:surplus});break}
  }
  return out
}

// ---- Corrective behaviours of lessons (lessonRules:1) ---------------------------
/** Base troops kept back until contact by the П10.1 lesson. */
/** П2.1 lesson: a new post on its own half in the open goes to the adjacent
 * free cell with cover instead (not deeper towards the enemy). */
export function coverSnap(ctx:DoctrineContext,to:Cell):Cell|undefined {
  if(!lessonActive(ctx,'P2.1')||cover(ctx,to.x,to.y)<=.85||depthOf(ctx.side,to.y)>=10)return
  const s=ctx.state,taken=(x:number,y:number)=>s.outposts.some(o=>o.troops>0&&o.x===x&&o.y===y)||[...s.blueBases,...s.redBases].some(b=>b.x===x&&b.y===y)
  return [[0,-1],[-1,0],[1,0],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]].map(([dx,dy])=>({x:to.x+dx,y:to.y+dy}))
    .filter(c=>passable(ctx,c.x,c.y)&&!taken(c.x,c.y)&&cover(ctx,c.x,c.y)<=.85&&depthOf(ctx.side,c.y)<=depthOf(ctx.side,to.y)+.5&&!ctx.sightings.some(e=>cheb(e,c)<=1))
    .sort((a,b)=>cover(ctx,a.x,a.y)-cover(ctx,b.x,b.y)||a.x-b.x||a.y-b.y)[0]
}
export function reserveFloorOf(ctx:DoctrineContext):number {
  if(memoryContact(ctx))return 0
  const total=[...ownBases(ctx),...ownPosts(ctx),...ctx.state.columns.filter(c=>c.side===ctx.side&&!c.arrived)].reduce((n,p)=>n+p.troops,0)
  return total*LESSON_CONFIG_DOCTRINE.reserveShare*lessonStrength(ctx,'P10.1')
}
const memoryContact=(ctx:DoctrineContext)=>ctx.sightings.some(e=>depthOf(ctx.side,e.y)<=10)
/** Own fortification of a cell (fortification modes only). */
export function ownWorks(ctx:Pick<DoctrineContext,'state'|'side'>,x:number,y:number):number {
  if(!fieldWorksActive(ctx.state))return 0
  const c=fortificationAt(ctx.state,Math.round(x),Math.round(y))
  return c&&c.side===ctx.side?c.value:0
}
/** A new post at `c` would have a command link: near a base or a linked ready post (links mode). */
export function linkable(ctx:Pick<DoctrineContext,'state'|'side'>,c:Cell):boolean {
  const bases=(ctx.side==='red'?ctx.state.redBases:ctx.state.blueBases).filter(b=>b.troops>0)
  return bases.some(b=>Math.hypot(b.x-c.x,b.y-c.y)<=3)
    ||ctx.state.outposts.some(p=>p.side===ctx.side&&p.troops>0&&p.ready&&p.connected&&Math.hypot(p.x-c.x,p.y-c.y)<=Math.max(2,p.range+1))
}
/** A neighbour covers `p` when `p` is within its fire range or next to it (detector П4.1). */
const supported=(posts:ReadonlyArray<Outpost>,p:Outpost)=>posts.some(q=>q!==p&&q.troops>0&&(Math.hypot(q.x-p.x,q.y-p.y)<=troopsToTier(q.troops)||cheb(q,p)<=1.05))
interface LessonHelpers {
  posts:Outpost[];bases:Base[]
  idle:(o:Outpost|Base)=>boolean
  inbound:(c:Cell)=>boolean
  fromBase:(to:Cell,count:number,keep?:number)=>Base|undefined
}
const guardKeepNeeded=(memory:DoctrineMemory,ctx:DoctrineContext)=>{const p=guardPolicy(memory,ctx);return !!p&&!(p==='flexible'&&(memory.phase==='finale'||ctx.race))}
/** lessonRules:2 — a guard post next to the own gun when none stands there: from
 * a base, else troops taken from the nearest field group that can spare them. */
function guardOrder(ctx:DoctrineContext,h:LessonHelpers):DoctrineOrder|undefined {
  const gun=ownGun(ctx),side=ctx.side,C=LESSON_CONFIG_DOCTRINE
  if(gun.hp<=0||guardPost(ctx)||ctx.state.columns.some(k=>k.side===side&&!k.arrived&&k.troops>=3&&cheb({x:k.tx,y:k.ty},gun)<=2))return undefined
  const g={x:Math.round(gun.x),y:Math.round(gun.y)},options:Cell[]=[]
  for(const dy of [1,0,-1])for(const dx of [0,-1,1]){
    const c={x:g.x+dx,y:rowAt(side,depthOf(side,g.y)+dy)}
    if((dx||dy)&&passable(ctx,c.x,c.y)&&!ownPosts(ctx).some(o=>o.x===c.x&&o.y===c.y)&&!ctx.sightings.some(e=>cheb(e,c)<=1))options.push(c)
  }
  const to=options[0];if(!to)return undefined
  const b=h.fromBase(to,C.guardTroops,4);if(b)return {kind:'guard',from:b.id,to,count:C.guardTroops}
  const p=h.posts.filter(o=>h.idle(o)&&o.troops>=C.guardTroops+3&&cheb(o,gun)<=8&&!(ctx.enemyGun&&cheb(o,ctx.enemyGun)<=2))
    .sort((a,b)=>cheb(a,to)-cheb(b,to)||b.troops-a.troops||a.id.localeCompare(b.id))[0]
  return p&&{kind:'guard',from:p.id,to,count:C.guardTroops}
}
/** Orders of the corrective behaviours, in priority order. Each acts only with
 * its lesson; the caller gives at most one order per decision. */
function lessonOrders(memory:DoctrineMemory,ctx:DoctrineContext,h:LessonHelpers):DoctrineOrder[] {
  const out:DoctrineOrder[]=[],side=ctx.side,p=profileOf(memory),t=ctx.state.time
  const L=(rule:LessonRule)=>lessonActive(ctx,rule)
  const free=(c:Cell)=>passable(ctx,c.x,c.y)&&!ownPosts(ctx).some(o=>o.x===c.x&&o.y===c.y)&&!h.inbound(c)
  const safe=(c:Cell,r=2)=>!ctx.sightings.some(e=>cheb(e,c)<=r)
  const C=LESSON_CONFIG_DOCTRINE
  const gun=ownGun(ctx)
  // П14.1: a guard post next to the own gun, toward the enemy (lessonRules:2: guardOrder).
  if(ctx.lessonRules!==2&&L('P14.1')&&gun.hp>0&&!ctx.state.outposts.some(o=>o.side===side&&o.troops>=3&&cheb(o,gun)<=2)&&!h.inbound(gun)){
    const g={x:Math.round(gun.x),y:Math.round(gun.y)},options:Cell[]=[]
    for(const dy of [1,0,-1])for(const dx of [0,-1,1]){const c={x:g.x+dx,y:rowAt(side,depthOf(side,g.y)+dy)};if((dx||dy)&&free(c))options.push(c)}
    const to=options[0],b=to&&h.fromBase(to,C.guardTroops,4)
    if(to&&b)out.push({kind:'guard',from:b.id,to,count:C.guardTroops})
  }
  if(memory.phase!=='finale'){
    // П4.1: an isolated small forward post gets a neighbour within mutual fire range.
    if(L('P4.1')){
      const lonely=h.posts.filter(o=>o.troops<=20&&depthOf(side,o.y)>=3&&h.idle(o)&&!supported(ctx.state.outposts.filter(q=>q.side===side),o))
        .sort((a,b)=>depthOf(side,b.y)-depthOf(side,a.y)||a.x-b.x)
      for(const o of lonely){
        const back=depthOf(side,o.y)-1,to=[{x:o.x,y:rowAt(side,back)},{x:o.x-1,y:o.y},{x:o.x+1,y:o.y},{x:o.x-1,y:rowAt(side,back)},{x:o.x+1,y:rowAt(side,back)}].find(c=>c.x>=0&&c.x<GRID.cols&&free(c)&&safe(c))
        const b=to&&h.fromBase(to,C.supportTroops,8)
        if(to&&b){out.push({kind:'support',from:b.id,to,count:C.supportTroops});break}
      }
    }
    // П4.2: posts on the own half in one line get a post in depth behind the middle one.
    const defending=!ctx.state.outposts.some(o=>o.side===side&&o.troops>=10&&depthOf(side,o.y)>=10)
    const half=h.posts.filter(o=>depthOf(side,o.y)<9.5&&depthOf(side,o.y)>=3)
    if(L('P4.2')&&defending&&half.length>=3){
      const ds=half.map(o=>depthOf(side,o.y))
      if(Math.max(...ds)-Math.min(...ds)<=.5){
        const m=[...half].sort((a,b)=>a.x-b.x||a.y-b.y)[half.length>>1],d=depthOf(side,m.y)-2
        const to=[m.x,m.x-1,m.x+1].map(x=>({x,y:rowAt(side,d)})).find(c=>c.x>=0&&c.x<GRID.cols&&d>=2&&free(c))
        const b=to&&h.fromBase(to,C.supportTroops,8)
        if(to&&b)out.push({kind:'depth',from:b.id,to,count:C.supportTroops})
      }
    }
    // П2.1: a post standing in the open moves to the adjacent cover before contact.
    if(L('P2.1'))for(const o of h.posts){
      if(o.troops<3||o.troops>40||!h.idle(o)||cover(ctx,o.x,o.y)<=.85||!safe(o,4)||memory.assembly&&cheb(o,memory.assembly)<=1)continue
      const to=[[0,-1],[-1,0],[1,0],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]].map(([dx,dy])=>({x:o.x+dx,y:o.y+dy}))
        .filter(c=>c.x>=0&&c.x<GRID.cols&&c.y>=0&&c.y<GRID.rows&&free(c)&&cover(ctx,c.x,c.y)<=.85&&depthOf(side,c.y)<=depthOf(side,o.y)+.5)
        .sort((a,b)=>cover(ctx,a.x,a.y)-cover(ctx,b.x,b.y)||a.x-b.x||a.y-b.y)[0]
      if(to){out.push({kind:'cover',from:o.id,to,count:Infinity});break}
    }
    // П6.1: a full base without a threat sends its surplus forward instead of idling.
    // Thresholds scale with the battle's starting base strength (MatchConfig.forces).
    const forceScale=Math.max(1,matchForces(ctx.state.match).baseTroops/DEFAULT_BASE_TROOPS),idleBase=C.idleBase*forceScale,drainKeep=C.drainKeep*forceScale
    if(L('P6.1'))for(const b of [...h.bases].sort((a,b)=>b.troops-a.troops||a.id.localeCompare(b.id))){
      if(b.troops<idleBase||!h.idle(b)||!safe(b,3))continue
      const count=Math.floor(b.troops-drainKeep)
      const to=memory.phase==='engagement'&&memory.assembly?memory.assembly
        :[b.x,b.x-1,b.x+1].map(x=>({x,y:rowAt(side,Math.max(4,depthOf(side,b.y)+2))})).find(c=>c.x>=0&&c.x<GRID.cols&&passable(ctx,c.x,c.y))
      if(to&&count>=p.minGroup){out.push({kind:'drain',from:b.id,to,count});break}
    }
  }
  // П11.2: a repelled enemy attack is answered on that axis within a minute.
  if(L('P11.2')&&memory.phase==='engagement'&&memory.lesson)for(const s of [0,1,2] as const){
    const at=memory.lesson.counterAt[s]
    if(at<0||t-at>C.counterSeconds)continue
    let to:Cell|undefined
    for(const x of SECTOR_COLS[s])for(const d of [10,9,11]){const y=rowAt(side,d);if(!to&&passable(ctx,x,y))to={x,y}}
    const src=h.posts.filter(o=>sectorOf(o.x)===s&&o.troops>=p.minGroup&&h.idle(o)&&depthOf(side,o.y)<10).sort((a,b)=>b.troops-a.troops||a.id.localeCompare(b.id))[0]
    if(to&&src&&!ctx.sightings.some(e=>cheb(e,to!)<=2&&e.troops>src.troops)){out.push({kind:'counter',from:src.id,to,count:Infinity});break}
  }
  return out
}

/** Value factor of the corrective lessons for an order of the ordinary
 * controller (1 = unchanged, 0 = veto). Explicit commands and the rescue of
 * the own gun are never touched. */
export function lessonOrderFactor(memory:DoctrineMemory,ctx:DoctrineContext,c:OrderCandidate,state:GameState,stage:TempoStage):number {
  if(stage==='command'||stage==='rescue')return 1
  const side=ctx.side,L=(rule:LessonRule)=>lessonActive(ctx,rule),S=(rule:LessonRule)=>lessonStrength(ctx,rule)
  let k=1
  if(c.type==='artillery'){
    const g=ctx.enemyGun,atGun=!!g&&cheb(c.to,g)<=1.05
    if(atGun){if(memory.lesson||L('P8.1'))(memory.lesson??={ownPeak:[0,0,0],repelled:[-1,-1,-1],enemyPeak:[0,0,0],counterAt:[-1,-1,-1]}).gunFireAt=state.time;return 1}
    // П8.1: the seen enemy gun is the first target.
    if(g&&L('P8.1')&&state.time-(memory.lesson?.gunFireAt??-1e9)>15)k*=1-S('P8.1')
    // П8.2: fire only at enemies seen near the aim point.
    if(L('P8.2')&&!ctx.sightings.some(e=>cheb(e,c.to)<=1.05))k*=1-S('P8.2')
    return k
  }
  if(c.type!=='deploy')return 1
  const p=profileOf(memory),count=c.count??0,dTo=depthOf(side,c.to.y),dFrom=c.from?depthOf(side,c.from.y):dTo,forward=dTo>dFrom
  const routine=stage==='perimeter'||stage==='routine'||stage==='plan'||stage==='recovery'||stage==='assembly'||stage==='reconnaissance'
  const bases=ownBases(ctx),base=c.from&&bases.find(b=>b.x===c.from!.x&&b.y===c.from!.y)
  const source=c.from&&state.outposts.find(o=>o.side===side&&o.troops>0&&o.x===c.from!.x&&o.y===c.from!.y)
  const gun=ownGun(ctx),keyPoint=(cc:Cell)=>gun.hp>0&&cheb(cc,gun)<=2||bases.some(b=>cheb(cc,b)<=2)
  // П6.2: no small group to a defended enemy gun (lessonRules:2: no launch the estimate says will fail).
  if(L('P6.2')&&ctx.enemyGun&&cheb(c.to,ctx.enemyGun)<=1.05){
    if(ctx.lessonRules===2){if(c.from&&!strikeEstimate(ctx,c.from,count)?.wins)k*=1-S('P6.2')}
    else if(count<20){
      const defenders=ctx.enemies.filter(e=>cheb(e,ctx.enemyGun!)<=2).reduce((n,e)=>n+e.troops,0)
      if(defenders>=Math.max(5,count*.5))k*=1-S('P6.2')
    }
  }
  if(stage==='finale'||stage==='doctrine')return k
  // П5.1: no new post next to a seen enemy group it cannot beat.
  if(L('P5.1')&&!c.merge&&(routine||stage==='threat'&&!keyPoint(c.to))){
    const e=ctx.sightings.filter(e=>e.troops>=3&&cheb(e,c.to)<=3).sort((a,b)=>b.troops-a.troops)[0]
    if(e&&count<e.troops*1.5)k*=1-S('P5.1')
  }
  // П10.2: no small packets from the bases into the field.
  if(L('P10.2')&&base&&count<p.minGroup&&forward&&dTo>=5&&(routine||stage==='threat'&&!keyPoint(c.to)))k*=1-S('P10.2')
  // П10.1: before contact the bases keep a reserve.
  if(L('P10.1')&&base&&routine){const floor=reserveFloorOf(ctx);if(floor&&bases.reduce((n,b)=>n+b.troops,0)-count<floor)k*=1-S('P10.1')}
  if(!routine)return k
  // П7.2: fewer merges into standing groups.
  if(L('P7.2')&&c.merge){
    const target=state.outposts.find(o=>o.side===side&&o.troops>0&&o.x===c.to.x&&o.y===c.to.y)
    k*=count<p.minGroup&&!(target&&isGroundPositionInContact(state,target))?1-S('P7.2'):1-.8*S('P7.2')
  }
  // П7.1: at most two attack axes beyond midfield.
  if(L('P7.1')&&forward&&dTo>=10){
    const axes=new Set<number>()
    for(const o of state.outposts)if(o.side===side&&o.troops>=5&&depthOf(side,o.y)>=10)axes.add(sectorOf(o.x))
    for(const col of state.columns)if(col.side===side&&!col.arrived&&col.troops>=5&&depthOf(side,col.ty)>=10)axes.add(sectorOf(Math.round(col.tx)))
    if(axes.size>=2&&!axes.has(sectorOf(c.to.x)))k*=1-S('P7.1')
  }
  // П9.1: no frontal attack on a covered or fortified enemy without a clear superiority.
  if(L('P9.1')&&forward&&dTo>=8){
    const e=ctx.enemies.filter(e=>cheb(e,c.to)<=1.5&&(cover(ctx,Math.round(e.x),Math.round(e.y))<=.85||knownEnemyWorks(ctx,e.x,e.y)>=30)).sort((a,b)=>b.troops-a.troops)[0]
    if(e&&count<e.troops*(1.5+S('P9.1')))k*=1-S('P9.1')
  }
  // П11.1: a repelled axis is not fed with new groups for a while.
  if(L('P11.1')&&forward&&dTo>=10&&count<p.minStrike&&memory.lesson){
    const at=memory.lesson.repelled[sectorOf(c.to.x)]
    if(at>=0&&state.time-at<=LESSON_CONFIG_DOCTRINE.repelSeconds*S('P11.1'))k*=1-S('P11.1')
  }
  // П5.3: a post on its own works stays there until contact.
  if(L('P5.3')&&source&&source.ready&&count>=source.troops*.9&&memory.phase!=='finale'&&ownWorks(ctx,source.x,source.y)>=30&&!ctx.sightings.some(e=>cheb(e,source)<=3))k*=1-S('P5.3')
  // П13.2: a new post keeps a command link (links mode).
  if(L('P13.2')&&!c.merge&&linksActive(state)&&!linkable(ctx,c.to))k*=1-S('P13.2')
  return k
}

/** Artillery priorities of the plan: enemy gun, EW nodes (links mode),
 * fortified strongpoints, then preparation fire in the focus sector. */
export function doctrineFireTargets(memory:DoctrineMemory,ctx:DoctrineContext):Cell[] {
  const out:Cell[]=[]
  if(off('fire'))return out
  if(ctx.enemyGun)out.push({x:Math.round(ctx.enemyGun.x),y:Math.round(ctx.enemyGun.y)})
  const q=DOCTRINE_QUALITY[ctx.difficulty]
  if(q>=.8)for(const j of jammers(ctx.state,enemySide(ctx)))if(canSideObserveCell(ctx.state,ctx.side,j.col,j.row)&&ctx.sightings.some(e=>Math.round(e.x)===j.col&&Math.round(e.y)===j.row))out.push({x:j.col,y:j.row})
  const scored=ctx.sightings.map(e=>{
    const works=knownEnemyWorks(ctx,e.x,e.y),d=depthOf(ctx.side,e.y)
    const focus=memory.phase!=='start'&&sectorOf(Math.round(e.x))===memory.sector
    const score=(works>=30?40+works/2:0)+(focus&&memory.phase==='finale'?30:focus?10:0)+(d<=5?25:0)+Math.min(e.troops,40)*.5
    return {e,score,works}
  }).filter(s=>s.works>=30||memory.phase==='finale'&&s.score>=30||s.score>=45)
    .sort((a,b)=>b.score-a.score||a.e.id.localeCompare(b.e.id))
  for(const s of scored)out.push({x:Math.round(s.e.x),y:Math.round(s.e.y)})
  return out
}

/** Re-rank orders of the ordinary controller (tempo order-value hook). A value
 * of 0 is a veto: the order does not serve the plan and is not given at all. */
export function doctrineOrderHook(memory:DoctrineMemory,side:Side,exhausted:boolean,ctx?:DoctrineContext):OrderValueHook {
  const base=planHook(memory,side,exhausted)
  // lessonRules:1 — corrective lessons scale the plan's value; without lessons the hook is unchanged.
  if(!ctx?.lessons||!Object.keys(ctx.lessons).length)return base
  // lessonRules:2 — hard lessons are enforced by the order gate (lesson-rules.ts);
  // the hook scales orders by the soft lessons only.
  const soft=ctx.lessonRules===2?softLessons(ctx):undefined
  if(soft&&!Object.keys(soft).length)return base
  const lctx=soft?{...ctx,lessons:soft}:ctx
  return (c,value,state,stage)=>{
    const k=lessonOrderFactor(memory,lctx,c,state,stage)
    if(k<=0)return 0
    const v=base(c,value,state,stage)
    return k===1?v:v*k
  }
}
/** Lessons below the hard threshold (lessonRules:2). */
export function softLessons(ctx:Pick<DoctrineContext,'lessons'|'lessonHard'>):LessonSnapshot {
  const limit=ctx.lessonHard??LESSON_HARD_THRESHOLD
  return Object.fromEntries(Object.entries(ctx.lessons??{}).filter(([,s])=>(s??0)>0&&(s??0)<limit)) as LessonSnapshot
}
function planHook(memory:DoctrineMemory,side:Side,exhausted:boolean):OrderValueHook {
  const p=profileOf(memory)
  return (c,value,state,stage:TempoStage)=>{
    if(stage==='doctrine')return Math.max(value,.8)
    if(c.type!=='deploy'||exhausted)return value
    if(stage==='command'||stage==='rescue'||stage==='finale'||stage==='threat'||stage==='reconnaissance')return value
    const count=c.count??0,dTo=depthOf(side,c.to.y),dFrom=c.from?depthOf(side,c.from.y):dTo
    const forward=dTo>dFrom
    if(memory.assembly&&cheb(c.to,memory.assembly)<=1&&memory.phase!=='start')return value
    const small=count<p.minGroup
    // A field group is not split into small detachments (screens and garrisons
    // come from bases; the main effort is committed whole).
    const source=c.from&&state.outposts.find(o=>o.side===side&&o.x===c.from!.x&&o.y===c.from!.y)
    if(!off('trickle')&&source&&small&&count<source.troops*.5&&source.troops>=p.minGroup&&depthOf(side,source.y)>=10&&!forward)return 0
    if(stage==='perimeter')return small&&forward&&dTo>5&&memory.phase!=='start'?0:value
    // Trickle: small packets fed forward into a fight. (Small groups crossing
    // midfield alone are scouts: concealed, they find the enemy gun — kept.)
    if(!off('trickle')&&small&&forward&&c.merge){
      const target=state.outposts.find(o=>o.side===side&&o.troops>0&&o.x===c.to.x&&o.y===c.to.y)
      if(target&&isGroundPositionInContact(state,target))return 0
    }
    if(c.merge)value*=.6
    if(off('depthlimit'))return value
    if(memory.phase==='start'&&dTo>8&&!p.earlyAdvance)return 0
    if(memory.phase==='engagement'&&forward&&dTo>=10&&!p.earlyAdvance)return count>=p.minStrike?value*.5:0
    if(memory.phase==='finale'&&dTo>=8&&sectorOf(c.to.x)!==memory.sector)value*=.5
    return value
  }
}
