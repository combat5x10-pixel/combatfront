/** Commander intent (doctrineRules:1, ТЗ 14.12.2026, раздел 7). A layer above
 * the training opponent: a three-phase plan (start, engagement, finale) under
 * one of four doctrines decides which orders serve the battle. It reads only
 * this seat's facts — own forces, the enemy contacts the caller supplies (the
 * commander's map) and cells this side observes — and gives only ordinary
 * orders through the existing controller. Simulation rules are never changed.
 *
 * Every number lives in DOCTRINE_PROFILES / DOCTRINE_CONFIG; changing them is
 * a new revision of the controller rules, saved battles keep their revision. */
import {GRID} from './config'
import type {GameState,Outpost,Base} from './game-types'
import type {Side} from '../../types'
import type {TrainingDifficulty} from '../../training'
import {deterministicHash} from '../../deterministic'
import {getMapCell,getDirectDamageTakenMultiplier} from '../../maps/terrain'
import {canSideObserveCell,isGroundPositionInContact} from './update'
import {fortificationAt,jammers,fieldWorksActive} from './fortification'
import {troopsToTier} from './unit-tier'
import type {OrderValueHook,TempoStage} from './tempo'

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
  maxIntent:48,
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
}
export interface DoctrineOrder {
  kind:'screen'|'recon'|'assembly'|'reserve'|'feint'|'fix'|'strike'|'raid'|'follow'
  from:string
  to:Cell
  /** Troops to move; Infinity = the whole group in one move. */
  count:number
  trigger?:ReserveTrigger
}

const sectorOf=(x:number):0|1|2=>x<=2?0:x>=7?2:1
const SECTOR_COLS:ReadonlyArray<ReadonlyArray<number>>=[[1,0,2],[4,5,3,6],[8,9,7]]
export const depthOf=(side:Side,y:number)=>side==='red'?y:GRID.rows-1-y
export const rowAt=(side:Side,d:number)=>side==='red'?d:GRID.rows-1-d
const cheb=(a:Cell,b:Cell)=>Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))
const roll=(state:GameState,side:Side,what:string,bucket:number)=>deterministicHash(state.match.seed,'doctrine',side,what,bucket)/0x1_0000_0000
const cell=(c:Cell):IntentCell=>({col:Math.round(c.x),row:Math.round(c.y)})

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
  if(memory.phase==='start'){
    const screens=ownPosts(ctx).filter(o=>o.ready&&o.troops<=8&&Math.abs(depthOf(ctx.side,o.y)-DOCTRINE_CONFIG.screenDepth)<=1).length
    const contact=ctx.sightings.some(e=>depthOf(ctx.side,e.y)<=10)
    if(inPhase>=p.startMin*slow&&(screens>=2||contact)||inPhase>=p.startMax*slow){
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
export function raidConditions(ctx:DoctrineContext,raider:Force):{ready:boolean;unpinned:Force[]} {
  if(!ctx.enemyGun)return {ready:false,unpinned:[]}
  const gun={x:Math.round(ctx.enemyGun.x),y:Math.round(ctx.enemyGun.y)}
  const unpinned=gunRescuers(ctx,gun).filter(e=>!pinned(ctx,e)&&cheb(e,raider)>1.05)
  const defenders=ctx.enemies.filter(e=>cheb(e,gun)<=1.5).reduce((n,e)=>n+e.troops,0)
  return {ready:raider.troops>=20&&raider.troops>defenders*1.2&&unpinned.length===0,unpinned}
}

/** Standing positions the routine logic must not march away while the plan needs them. */
export function doctrineKeep(memory:DoctrineMemory,ctx:DoctrineContext):Map<string,number> {
  const keep=new Map<string,number>()
  if(ctx.reservesLeft===0||memory.phase==='finale')return keep
  for(const p of ownPosts(ctx))if(p.ready&&p.troops<=8&&Math.abs(depthOf(ctx.side,p.y)-DOCTRINE_CONFIG.screenDepth)<=1)keep.set(p.id,p.troops)
  return keep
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
  // Screens on the approaches (start; restored later if lost).
  const screenCells=([0,1,2] as const).map(s=>{
    let best:Cell&{score:number}|undefined
    for(const x of SECTOR_COLS[s])for(const d of [DOCTRINE_CONFIG.screenDepth,DOCTRINE_CONFIG.screenDepth-1,DOCTRINE_CONFIG.screenDepth+1]){
      const y=rowAt(side,d);if(!passable(ctx,x,y))continue
      const score=cover(ctx,x,y)*3+Math.abs(d-DOCTRINE_CONFIG.screenDepth)+SECTOR_COLS[s].indexOf(x)*.2
      if(!best||score<best.score)best={x,y,score}
    }
    return best
  })
  const screenNeeded=(c:Cell)=>!posts.some(o=>cheb(o,c)<=1)&&!inbound(c)&&!ctx.sightings.some(e=>cheb(e,c)<=troopsToTier(e.troops)+1)
  const fromBase=(to:Cell,count:number,keep=0)=>bases.filter(b=>idle(b)&&b.troops-keep>=count+2).sort((a,b)=>cheb(a,to)-cheb(b,to)||b.troops-a.troops||a.id.localeCompare(b.id))[0]
  if(!exhausted&&memory.phase!=='finale')for(const c of screenCells){
    if(!c||!screenNeeded(c))continue
    const b=fromBase(c,DOCTRINE_CONFIG.screenTroops,8);if(b)out.push({kind:'screen',from:b.id,to:{x:c.x,y:c.y},count:DOCTRINE_CONFIG.screenTroops})
    if(memory.phase==='start')break
  }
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
        const surplus=free(b)-p.baseKeep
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
  if(lead&&ctx.enemyGun){
    const raid=raidConditions(ctx,{id:lead.id,x:lead.x,y:lead.y,troops:lead.troops})
    if(raid.ready||q<.6&&lead.troops>=20)out.push({kind:'raid',from:lead.id,to:objective,count:Infinity})
    else for(const e of raid.unpinned){const f=fixers(e)[0];if(f){out.push({kind:'fix',from:f.id,to:{x:Math.round(e.x),y:Math.round(e.y)},count:Infinity});break}}
    // No fixer available: an overwhelming group raids anyway.
    if(!raid.ready&&raid.unpinned.reduce((n,e)=>n+e.troops,0)*2<=lead.troops)out.push({kind:'raid',from:lead.id,to:objective,count:Infinity})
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
export function doctrineOrderHook(memory:DoctrineMemory,side:Side,exhausted:boolean):OrderValueHook {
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
