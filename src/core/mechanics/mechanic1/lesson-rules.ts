/** Hard lessons (lessonRules:2, owner decision of 18 December 2026): a learned
 * lesson is a hard constraint on every order of the AI commander — doctrine
 * plan, finale race, gun rescue, interception, endgame and routine alike. Every
 * candidate order passes `lessonGate` before the tempo budget and the engine:
 *
 * - a compliant order passes unchanged;
 * - a breaking order is first repaired — the gate looks for a compliant
 *   alternative target (П5.1: merge into a ready post next to it, attack the
 *   enemy cell itself, or a cell further back out of reach of the visible
 *   group; П4.1: a cell within a neighbour's fire range; П6.2: a gathering cell
 *   short of the enemy gun) — and only then vetoed;
 * - the single exception is a sudden situation outside doctrinal events, an
 *   emergency at the own gun (`lessonEmergency`): an order that serves it may
 *   break a lesson, and every such break is written to the commander's intent
 *   (`aiIntent.exceptions`) as a candidate for a future doctrinal principle.
 *
 * Strength semantics: lessons at or above `lessonHard` (0.5, recorded in the
 * controller) are hard; weaker ones act as soft value factors through the
 * doctrine hook (doctrine.ts: softLessons). The gate reads only this seat's
 * facts (the doctrine context) and never changes simulation rules. */
import {CONFIG,GRID} from './config'
import {getMapCell,getDirectDamageTakenMultiplier} from '../../maps/terrain'
import {linksActive} from './fortification'
import {captureSeconds} from './finale'
import {troopsToTier} from './unit-tier'
import {isMergeTarget,type OrderCandidate,type TempoStage} from './tempo'
import {DOCTRINE_CONFIG,DOCTRINE_PROFILES,depthOf,guardKeep,guardPolicy,knownEnemyWorks,lessonHard,lessonStrength,linkable,ownWorks,reserveFloorOf,strikeEstimate,
  type AiException,type DoctrineContext,type DoctrineMemory,type LessonGateTrack} from './doctrine'
import {LESSON_RULE_IDS,type LessonRule} from '../../../../shared/ai-lessons.mjs'

export const LESSON_RULES_V2=2 as const
export const LESSON_GATE_CONFIG={
  /** Emergency: an enemy group within this many cells of the own gun would capture it within this many seconds. */
  emergencyRadius:2,emergencySeconds:15,
  /** П5.1 (detector): a visible group of at least this size within this many cells of a new post. */
  postThreatRadius:3,postThreatTroops:3,
  /** П4.1 (detector): never create the third post outside every neighbour's fire range. */
  isolatedPosts:3,
  /** П7.2 (detector): at least this many merges and this share of the moves of a phase. */
  mergeOrders:4,mergeShare:.4,
  /** П10.2 (detector): this many small (<10) packets from bases to one lane within the window. */
  smallPacket:10,dripCount:4,dripWindow:30,
  /** П8.1: after this long without a shot at the seen enemy gun, the next shot goes there. */
  gunFireSeconds:15,
  /** The same rule broken in the same emergency is recorded once per this many seconds. */
  exceptionDedupe:10,outcomeSeconds:20,
  repairRadius:3,maxRepairs:30,
} as const

type Cell={x:number;y:number}
type Force={id:string;x:number;y:number;troops:number}
const cheb=(a:Cell,b:Cell)=>Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))
const laneOf=(x:number)=>x<=2?0:x>=7?2:1
const round1=(t:number)=>Math.round(t*10)/10
const ownGun=(ctx:DoctrineContext)=>ctx.side==='red'?ctx.state.redArt:ctx.state.blueArt
const ownBases=(ctx:DoctrineContext)=>ctx.side==='red'?ctx.state.redBases:ctx.state.blueBases
const ownPosts=(ctx:DoctrineContext)=>ctx.state.outposts.filter(p=>p.side===ctx.side&&p.troops>0)
const ownColumns=(ctx:DoctrineContext)=>ctx.state.columns.filter(c=>c.side===ctx.side&&!c.arrived&&c.troops>0)

/** Enemy groups on this commander's map: confirmed contacts and recent reports
 * (in the terrain modes `sightings` holds only confirmed contacts). */
function knownGroups(ctx:DoctrineContext):Force[] {
  const ids=new Set(ctx.sightings.map(e=>e.id))
  return [...ctx.sightings,...ctx.enemies.filter(e=>!ids.has(e.id))]
}
/** Any lesson that is hard in this controller (the gate is installed only then). */
export function hasHardLessons(ctx:DoctrineContext):boolean {
  return ctx.lessonRules===2&&LESSON_RULE_IDS.some(rule=>lessonHard(ctx,rule))
}
/** The gate has work: a hard lesson or a guard policy of the own gun. */
export function needsLessonGate(memory:DoctrineMemory,ctx:DoctrineContext):boolean {
  return hasHardLessons(ctx)||!!guardPolicy(memory,ctx)
}

// ---- Emergency ----------------------------------------------------------------------
export interface LessonEmergency {situation:AiException['situation'];threat:Cell&{troops:number};seconds:number}
/** The only sudden situation in which a hard lesson may be broken: a visible
 * enemy group (≥3) within 2 cells of the own gun, not held in contact by an
 * equal own force, would capture it within 15 s (march to contact plus capture
 * at the gun's hit points: a group of 20+ at an undamaged gun, any group at a
 * badly damaged one). */
export function lessonEmergency(ctx:DoctrineContext):LessonEmergency|undefined {
  const gun=ownGun(ctx),C=LESSON_GATE_CONFIG
  if(gun.hp<=0)return undefined
  let best:LessonEmergency|undefined
  for(const e of knownGroups(ctx)){
    const d=cheb(e,gun)
    if(e.troops<3||d>C.emergencyRadius)continue
    const held=ownPosts(ctx).filter(p=>cheb(p,e)<=1.05).reduce((n,p)=>n+p.troops,0)+ownColumns(ctx).filter(k=>cheb(k,e)<=1.05).reduce((n,k)=>n+k.troops,0)
    if(held>=e.troops)continue
    const seconds=Math.max(0,d-1)/CONFIG.troopSpeed+captureSeconds(e.troops,gun.hp)
    if(seconds<=C.emergencySeconds&&(!best||seconds<best.seconds))best={situation:'gun-capture',threat:{x:Math.round(e.x),y:Math.round(e.y),troops:e.troops},seconds}
  }
  return best
}
/** An order serves the emergency: it goes to the own gun or the threatening group, or presses the enemy gun (the race). */
function servesEmergency(ctx:DoctrineContext,em:LessonEmergency,c:OrderCandidate):boolean {
  const gun=ownGun(ctx)
  return cheb(c.to,gun)<=LESSON_GATE_CONFIG.emergencyRadius||cheb(c.to,em.threat)<=1.5||!!ctx.enemyGun&&cheb(c.to,ctx.enemyGun)<=1.5
}

// ---- Violations ------------------------------------------------------------------------
/** П4.1: would a new post at `to` stand outside every neighbour's fire range and
 * become the third such post (the detector's breach)? Columns count as the posts they become. */
function isolatedAfter(ctx:DoctrineContext,to:Cell,count:number):boolean {
  type Unit={x:number;y:number;troops:number}
  const units:Unit[]=[...ownPosts(ctx).map(p=>({x:p.x,y:p.y,troops:p.troops})),...ownColumns(ctx).map(k=>({x:k.tx,y:k.ty,troops:k.troops}))]
  const p={x:to.x,y:to.y,troops:count}
  const covers=(q:Unit,u:Unit)=>q!==u&&(Math.hypot(q.x-u.x,q.y-u.y)<=troopsToTier(q.troops)||cheb(q,u)<=1.05)
  if(units.some(q=>covers(q,p)))return false
  const all=[...units,p]
  return all.filter(u=>!all.some(q=>covers(q,u))).length>=LESSON_GATE_CONFIG.isolatedPosts
}
/** П5.1: visible enemy field groups (bases excepted, as in the detector) within reach of a new post at `to`. */
export function postThreats(ctx:DoctrineContext,to:Cell):Force[] {
  const bases=[...ctx.state.blueBases,...ctx.state.redBases],C=LESSON_GATE_CONFIG
  return knownGroups(ctx).filter(e=>e.troops>=C.postThreatTroops&&cheb(e,to)<=C.postThreatRadius&&!bases.some(b=>b.x===Math.round(e.x)&&b.y===Math.round(e.y)))
}
const enemyAt=(ctx:DoctrineContext,c:Cell)=>ctx.enemies.some(e=>Math.round(e.x)===c.x&&Math.round(e.y)===c.y)||!!ctx.enemyGun&&cheb(ctx.enemyGun,c)<.5

/** Hard lessons this order would break (empty: compliant). Each predicate
 * measures what the rule's detector measures, at the moment of the order. */
export function hardViolations(memory:DoctrineMemory,ctx:DoctrineContext,c:OrderCandidate):LessonRule[] {
  if(ctx.lessonRules!==2)return []
  const out:LessonRule[]=[],H=(rule:LessonRule)=>lessonHard(ctx,rule),C=LESSON_GATE_CONFIG
  const t=ctx.state.time,gate=memory.gate&&memory.gate.phaseAt===memory.since?memory.gate:undefined
  if(c.type==='artillery'){
    const atGun=!!ctx.enemyGun&&cheb(c.to,ctx.enemyGun)<=1.05
    // П8.1: the seen enemy gun is the first target; П8.2: fire only at seen enemies.
    if(H('P8.1')&&ctx.enemyGun&&!atGun&&t-(memory.gate?.gunFireAt??-1e9)>C.gunFireSeconds)out.push('P8.1')
    if(H('P8.2')&&!atGun&&!ctx.sightings.some(e=>cheb(e,c.to)<=1.05))out.push('P8.2')
    return out
  }
  if(c.type!=='deploy')return out
  const side=ctx.side,p=DOCTRINE_PROFILES[memory.id],count=c.count??0,to=c.to
  const dTo=depthOf(side,to.y),dFrom=c.from?depthOf(side,c.from.y):dTo,forward=dTo>dFrom
  const base=c.from&&ownBases(ctx).find(b=>b.x===c.from!.x&&b.y===c.from!.y)
  const source=c.from&&ownPosts(ctx).find(o=>o.x===c.from!.x&&o.y===c.from!.y)
  const newPost=!c.merge&&!enemyAt(ctx,to)
  // П5.1: no new post where a visible enemy group stands within 3 cells — it would enter combat undeployed.
  // Striking a remnant on the cell is still a new post; only an outnumbered group on the cell itself is an attack.
  if(H('P5.1')&&!c.merge&&postThreats(ctx,to).some(e=>!(cheb(e,to)<.5&&count>=e.troops*1.2)))out.push('P5.1')
  // П4.1: no third post outside every neighbour's fire range.
  if(H('P4.1')&&newPost&&dTo>=3&&isolatedAfter(ctx,to,count))out.push('P4.1')
  // П6.2: no launch at the enemy gun that the strike estimate says will fail.
  if(H('P6.2')&&ctx.enemyGun&&c.from&&cheb(to,ctx.enemyGun)<=1.5&&!strikeEstimate(ctx,c.from,count)?.wins)out.push('P6.2')
  // П14.1: the guard of the own gun is not moved below its strength (guard policy).
  const guard=guardKeep(memory,ctx)
  if(guard&&source&&source.id===guard.id&&source.troops-count<guard.count-1e-9)out.push('P14.1')
  // П7.1: at most two attack axes beyond midfield.
  if(H('P7.1')&&forward&&dTo>=10){
    const axes=new Set<number>()
    for(const o of ownPosts(ctx))if(o.troops>=5&&depthOf(side,o.y)>=10)axes.add(laneOf(o.x))
    for(const k of ownColumns(ctx))if(k.troops>=5&&depthOf(side,k.ty)>=10)axes.add(laneOf(Math.round(k.tx)))
    if(axes.size>=2&&!axes.has(laneOf(to.x)))out.push('P7.1')
  }
  // П7.2: merges stay below the detector's share of the phase's moves (finale excepted).
  if(H('P7.2')&&c.merge&&memory.phase!=='finale'){
    const merges=(gate?.merges??0)+1,moves=(gate?.moves??0)+1
    if(merges>=C.mergeOrders&&merges/moves>=C.mergeShare)out.push('P7.2')
  }
  // П9.1: no frontal attack on a covered or fortified enemy without a clear superiority (the gun is П6.2's).
  if(H('P9.1')&&forward&&dTo>=8&&!(ctx.enemyGun&&cheb(to,ctx.enemyGun)<=1.5)){
    const e=ctx.enemies.filter(e=>cheb(e,to)<=1.5&&(getDirectDamageTakenMultiplier(ctx.state.match.mapId,Math.round(e.x),Math.round(e.y))<=.85||knownEnemyWorks(ctx,e.x,e.y)>=30)).sort((a,b)=>b.troops-a.troops)[0]
    if(e&&count<e.troops*(1.5+lessonStrength(ctx,'P9.1')))out.push('P9.1')
  }
  // П10.1: before contact the bases keep a reserve.
  if(H('P10.1')&&base){const floor=reserveFloorOf(ctx);if(floor&&ownBases(ctx).reduce((n,b)=>n+b.troops,0)-count<floor)out.push('P10.1')}
  // П10.2: no fourth small packet from the bases to one lane within 30 s.
  if(H('P10.2')&&base&&count<C.smallPacket&&forward&&dTo>=5){
    const lane=laneOf(to.x),recent=(memory.gate?.packets??[]).filter(([at,l])=>l===lane&&t-at<=C.dripWindow).length
    if(recent+1>=C.dripCount)out.push('P10.2')
  }
  // П11.1: a repelled axis is not fed with new groups for a while.
  if(H('P11.1')&&forward&&dTo>=10&&count<p.minStrike&&memory.lesson){
    const at=memory.lesson.repelled[laneOf(to.x)]
    if(at>=0&&t-at<=60*lessonStrength(ctx,'P11.1'))out.push('P11.1')
  }
  // П5.3: a post on its own works stays there until contact.
  if(H('P5.3')&&source&&source.ready&&count>=source.troops*.9&&memory.phase!=='finale'&&ownWorks(ctx,source.x,source.y)>=30&&!ctx.sightings.some(e=>cheb(e,source)<=3))out.push('P5.3')
  // П13.2: a new post keeps a command link (links mode).
  if(H('P13.2')&&newPost&&linksActive(ctx.state)&&!linkable(ctx,to))out.push('P13.2')
  return out
}

// ---- Repair ------------------------------------------------------------------------
const REPAIRABLE:ReadonlySet<LessonRule>=new Set(['P5.1','P4.1','P6.2','P13.2'])
/** Compliant alternatives for a breaking deploy, best first: merge into a ready
 * own post next to the target, attack the visible group itself when strong
 * enough (contact makes the post ready at once), gather short of the enemy gun,
 * then nearby cells no deeper toward the enemy than the target. */
function repairCells(ctx:DoctrineContext,c:OrderCandidate,rules:LessonRule[]):Cell[] {
  const side=ctx.side,to=c.to,dTo=depthOf(side,to.y),count=c.count??0,C=LESSON_GATE_CONFIG,out:Cell[]=[],seen=new Set<string>()
  const bases=[...ctx.state.blueBases,...ctx.state.redBases]
  const add=(x:number,y:number)=>{
    const k=`${x},${y}`
    if(seen.has(k)||x<0||x>=GRID.cols||y<0||y>=GRID.rows||c.from&&c.from.x===x&&c.from.y===y)return
    seen.add(k)
    if(!getMapCell(ctx.state.match.mapId,x,y).layers.passable||bases.some(b=>b.x===x&&b.y===y))return
    out.push({x,y})
  }
  const ready=ownPosts(ctx).filter(o=>o.ready&&!(c.from&&o.x===c.from.x&&o.y===c.from.y))
  for(const o of ready.filter(o=>cheb(o,to)<=1).sort((a,b)=>cheb(a,to)-cheb(b,to)||b.troops-a.troops||a.id.localeCompare(b.id)))add(o.x,o.y)
  if(rules.includes('P5.1'))for(const e of postThreats(ctx,to).filter(e=>cheb(e,to)<=1.05&&count>=e.troops*1.2).sort((a,b)=>b.troops-a.troops))add(Math.round(e.x),Math.round(e.y))
  const gun=ctx.enemyGun
  if(rules.includes('P6.2')&&gun&&c.from){
    const from=c.from,ring=(q:Cell)=>cheb(q,gun)>=3&&cheb(q,gun)<=4
    for(const o of ready.filter(ring).sort((a,b)=>cheb(a,from)-cheb(b,from)||a.id.localeCompare(b.id)))add(o.x,o.y)
    const cells:Cell[]=[]
    for(let y=0;y<GRID.rows;y++)for(let x=0;x<GRID.cols;x++)if(ring({x,y})&&cheb({x,y},from)<cheb(gun,from))cells.push({x,y})
    cells.sort((a,b)=>cheb(a,gun)-cheb(b,gun)||cheb(a,from)-cheb(b,from)||a.x-b.x||a.y-b.y)
    for(const q of cells)add(q.x,q.y)
  }
  const near:Cell[]=[]
  for(let dy=-C.repairRadius;dy<=C.repairRadius;dy++)for(let dx=-C.repairRadius;dx<=C.repairRadius;dx++){
    const q={x:to.x+dx,y:to.y+dy}
    if((dx||dy)&&q.y>=0&&q.y<GRID.rows&&depthOf(side,q.y)<=dTo)near.push(q)
  }
  near.sort((a,b)=>cheb(a,to)-cheb(b,to)||depthOf(side,b.y)-depthOf(side,a.y)||Math.abs(a.x-to.x)-Math.abs(b.x-to.x)||a.x-b.x)
  // Never onto a known enemy: a weak group would only be thrown at it.
  for(const q of near)if(!enemyAt(ctx,q))add(q.x,q.y)
  return out.slice(0,C.maxRepairs)
}

// ---- Gate ------------------------------------------------------------------------------
export interface LessonGateVerdict {
  allow:boolean
  /** Rules the original order would have broken. */
  rules:LessonRule[]
  /** Repaired target (the order goes there instead). */
  to?:Cell
  /** Broken in an emergency: recorded as an exception when the engine accepts the order. */
  exception?:boolean
  /** Call after the engine accepted the order: bookkeeping and exception record. */
  commit?:()=>void
}
export function lessonGate(memory:DoctrineMemory,ctx:DoctrineContext,c:OrderCandidate,stage:TempoStage):LessonGateVerdict {
  void stage
  const rules=hardViolations(memory,ctx,c)
  if(!rules.length)return {allow:true,rules,commit:()=>noteGateOrder(memory,ctx,c)}
  const em=lessonEmergency(ctx)
  if(em&&servesEmergency(ctx,em,c))return {allow:true,rules,exception:true,commit:()=>{noteGateOrder(memory,ctx,c);recordExceptions(memory,ctx,c,rules,em)}}
  if(c.type==='deploy'&&rules.every(r=>REPAIRABLE.has(r)))for(const to of repairCells(ctx,c,rules)){
    const alt:OrderCandidate={...c,to,merge:isMergeTarget(ctx.state,ctx.side,to.x,to.y)}
    if(!hardViolations(memory,ctx,alt).length)return {allow:true,rules,to,commit:()=>noteGateOrder(memory,ctx,alt)}
  }
  return {allow:false,rules}
}

function gateTrack(memory:DoctrineMemory):LessonGateTrack {
  const g=memory.gate??={packets:[],merges:0,moves:0,phaseAt:memory.since}
  if(g.phaseAt!==memory.since){g.phaseAt=memory.since;g.merges=0;g.moves=0}
  return g
}
/** Bookkeeping of an accepted order (П7.2 merges, П10.2 packets, П8.1 shots at the gun). */
export function noteGateOrder(memory:DoctrineMemory,ctx:DoctrineContext,c:OrderCandidate):void {
  const g=gateTrack(memory),t=ctx.state.time
  if(c.type==='artillery'){if(ctx.enemyGun&&cheb(c.to,ctx.enemyGun)<=1.05)g.gunFireAt=t;return}
  if(c.type!=='deploy')return
  g.moves++
  if(c.merge)g.merges++
  const base=c.from&&ownBases(ctx).some(b=>b.x===c.from!.x&&b.y===c.from!.y)
  if(base&&(c.count??0)<LESSON_GATE_CONFIG.smallPacket&&c.from&&depthOf(ctx.side,c.to.y)>depthOf(ctx.side,c.from.y)){
    g.packets.push([t,laneOf(c.to.x)])
    g.packets=g.packets.filter(([at])=>t-at<=LESSON_GATE_CONFIG.dripWindow).slice(-16)
  }
}
function recordExceptions(memory:DoctrineMemory,ctx:DoctrineContext,c:OrderCandidate,rules:LessonRule[],em:LessonEmergency):void {
  const list=memory.intent.exceptions??=[],t=ctx.state.time
  for(const rule of rules){
    if(list.some(e=>e.rule===rule&&e.situation===em.situation&&t-e.t<LESSON_GATE_CONFIG.exceptionDedupe))continue
    list.push({t:round1(t),rule,situation:em.situation,cells:[{col:Math.round(c.to.x),row:Math.round(c.to.y)},{col:em.threat.x,row:em.threat.y}]})
  }
  if(list.length>DOCTRINE_CONFIG.maxExceptions)list.splice(0,list.length-DOCTRINE_CONFIG.maxExceptions)
}
/** 20 s after an exception: did the own gun hold? */
export function updateExceptionOutcomes(memory:DoctrineMemory,ctx:DoctrineContext):void {
  const gun=ownGun(ctx)
  for(const e of memory.intent.exceptions??[])if(!e.outcome&&ctx.state.time-e.t>=LESSON_GATE_CONFIG.outcomeSeconds)e.outcome=gun.hp>0?'held':'lost'
}
