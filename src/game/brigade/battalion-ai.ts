import {rearSecurityPlan,rearSecurityAction} from './rear-security'
import {tacticalApproach} from './tactical-approach'
import {applyDoctrineTuning} from '../../../shared/commander-settings.mjs'
import { knownForce,experimental,fieldPath,observerSeesCell } from '../../core/mechanics/mechanic1/terrain-experiment'
import {experiencedTuning} from '../../core/commander-memory'
import {academyTuning} from '../academy/domain'
import {behaviorProvenance} from '../academy/provenance'
import {enemyTuning,enemyDecisionSeconds,enemyPlanning,type EnemyTuning} from '../../core/enemy-ai'
import {canonicalIndex} from './world'
import type { Side, GridCell, PlayerAction } from '../../core/types'
import type { Base, Outpost, GameState } from '../../core/mechanics/mechanic1/game-types'
import { createBotCtx, updateBot, type BotCtx } from '../../core/mechanics/mechanic1/bot'
import { deployTroops, isGroundPositionInContact } from '../../core/mechanics/mechanic1/update'
import { armyStrength } from '../../core/mechanics/mechanic1/army-strength'
import { getMapCell, getDirectDamageTakenMultiplier } from '../../core/maps/terrain'
import type { BrigadeState, Sector } from './model'
import { basesOf, reserveProgress, inReserveArea } from './model'
import { logisticsActionForBattalion, protectedIds } from './logistics'
import { defensiveCells, defenseBlocked, insideDefense } from './defense'
import { findPath } from '../../core/maps/pathfinding'
import { brigadeRoadOptions } from './road-logistics'
import {DEFAULT_DECISION_MS} from '../../../shared/operations.mjs'
import {operationAction,operationArtillery,emergencyScreenAction,observedThreats} from './operations'
import {recordBattalionArtilleryDecision,recordBattalionBehavior} from './debrief'

type Position = Base | Outpost
type AISector = Sector & { bots?: Partial<Record<Side, BotCtx>> }
const distance = (p: {x:number;y:number}, q:GridCell) => Math.abs(p.x-q.col)+Math.abs(p.y-q.row)
const at = (p:{x:number;y:number}, q:GridCell) => p.x===q.col && p.y===q.row
const stationary = (g:GameState,side:Side):Position[] => [...basesOf(g,side),...g.outposts.filter(p=>p.side===side&&p.ready)].filter(p=>p.troops>=1)

/** Exact troop counts still go through the ordinary combat engine. */
function deploy(g:GameState,side:Side,source:Position,target:GridCell,amount:number,blocked?:ReadonlySet<string>):PlayerAction|null {
  const count=Math.min(Math.floor(source.troops),Math.floor(amount))
  if(count<1||at(source,target)||source.withdrawalLocked)return null
  const percentage=count/source.troops*100
  if(!deployTroops(g,source.x,source.y,target.col,target.row,side,percentage,undefined,count,blocked))return null
  return {type:'deploy',payload:{fromX:source.x,fromY:source.y,toX:target.col,toY:target.row,percentage}}
}

function legalPoint(g:GameState,target:GridCell):GridCell|null {
  const candidates:GridCell[]=[]
  for(let row=0;row<20;row++)for(let col=0;col<10;col++){
    if(!getMapCell(g.match.mapId,col,row).layers.passable)continue
    if([...g.blueBases,...g.redBases].some(b=>b.x===col&&b.y===row))continue
    candidates.push({col,row})
  }
  candidates.sort((a,b)=>(Math.abs(a.col-target.col)+Math.abs(a.row-target.row))-(Math.abs(b.col-target.col)+Math.abs(b.row-target.row))
    || getDirectDamageTakenMultiplier(g.match.mapId,a.col,a.row)-getDirectDamageTakenMultiplier(g.match.mapId,b.col,b.row))
  return candidates[0]??null
}

/** A defensive budget stays behind the line, with a garrison and local reserve. */
export function defenseAssignments(sec:Sector,side:Side,excluded:ReadonlySet<string>=new Set(),tuning?:EnemyTuning):Array<{cell:GridCell;troops:number}> {
 const g=sec.game,points=defensiveCells(sec,side)
 const protectedCount=[...basesOf(g,side),...g.outposts.filter(p=>p.side===side),...g.columns.filter(p=>p.side===side&&!p.arrived)].filter(p=>excluded.has(p.id)).reduce((n,p)=>n+p.troops,0)
 const available=Math.max(0,armyStrength(g,side).total-protectedCount-reserveProgress(sec,side).requested)
 const fraction=sec.doctrine?.[side]?.reservePercent??25
 const budget=Math.floor(available*Math.max(.35,(70-fraction/2)/100)),count=Math.min(points.length,Math.max(1,Math.floor(budget/10)))
 const chosen=points.filter(p=>tuning?.flankDefense!==0||(p.col>1&&p.col<8)).slice(0,count).map(cell=>({cell,weight:1+(cell.col<=1||cell.col>=8?(tuning?.flankDefense??0)/50:0)}))
 if(tuning&&tuning.rearDefense>0&&budget>=20){
  const gun=side==='blue'?g.blueArt:g.redArt,blocked=defenseBlocked(sec.orders[side].defend,side)
  const rear=[{col:Math.round(gun.x),row:Math.round(gun.y)+(side==='blue'?-1:1)},{col:Math.round(gun.x)-1,row:Math.round(gun.y)},{col:Math.round(gun.x)+1,row:Math.round(gun.y)}]
   .find(p=>p.col>=0&&p.col<10&&p.row>=0&&p.row<20&&!blocked.has(`${p.col},${p.row}`)&&getMapCell(g.match.mapId,p.col,p.row).layers.passable&&![...g.blueBases,...g.redBases].some(b=>at(b,p))&&!chosen.some(c=>c.cell.col===p.col&&c.cell.row===p.row)&&basesOf(g,side).some(b=>findPath(g.match.mapId,{col:b.x,row:b.y},p,blocked)))
  if(rear)chosen.push({cell:rear,weight:tuning.rearDefense/50})
 }
 const total=chosen.reduce((n,p)=>n+p.weight,0)
 const allocated=chosen.map((p,i)=>({...p,index:i,exact:budget*p.weight/total,troops:Math.floor(budget*p.weight/total)}))
 let remainder=budget-allocated.reduce((n,p)=>n+p.troops,0)
 for(const p of [...allocated].sort((a,b)=>(b.exact-b.troops)-(a.exact-a.troops)||a.index-b.index)){if(remainder--<=0)break;p.troops++}
 return allocated.filter(p=>p.troops>0).map(({cell,troops})=>({cell,troops}))
}

/** A battalion sends one bounded contingent for each yellow order, not repeated percentages. */
export function attackAction(sec:Sector,side:Side,excluded:ReadonlySet<string>,tuning?:EnemyTuning,sourceKeep:ReadonlyMap<string,number>=new Map()):PlayerAction|null {
 const order=sec.orders[side].attack;if(!order)return null
 const g=sec.game,target=legalPoint(g,order.to);if(!target)return null
 const boundary=sec.orders[side].defend
 if(boundary&&!insideDefense(boundary,target,side))return null
 const blocked=boundary?defenseBlocked(boundary,side):undefined
 const breakthrough=order.shape!=='area'
 const observed=[...g.outposts,...g.columns,...basesOf(g,side==='blue'?'red':'blue')].filter(p=>p.side!==side&&p.troops>0&&knownForce(g,side,p))
 const skills=tuning?.academySkills??{}
 type AssaultPlan=NonNullable<NonNullable<Sector['assaults']>[Side]>&{assembly?:{rally:GridCell;released:boolean;began:number}}
 let plan=sec.assaults?.[side] as AssaultPlan|undefined
 const ensurePlan=():AssaultPlan=>{
  sec.assaults??={}
  if(!plan||plan.at!==order.at){plan={startedAt:g.time,impactBaseline:g.stats.artillery?.[side].effectiveShots??0,at:order.at,remaining:Math.floor(armyStrength(g,side).total*Math.min(order.percent,sec.doctrine?.[side]?.attackPercent??50)/100),sources:[]};sec.assaults[side]=plan}
  return plan
 }
 const eligible=(p:Position)=>!excluded.has(p.id)&&!p.withdrawalLocked&&!at(p,target)&&!(sec.orders[side].reserve&&inReserveArea(p,sec.orders[side].reserve!))
 const scouting=skills['skill-01']||skills['skill-08']||skills['skill-18']
 if(scouting){
  const mission=ensurePlan()
  const observer=[...g.columns.filter(c=>!c.arrived),...g.outposts].find(c=>c.side===side&&c.troops>0&&c.troops<=7&&(c.id===mission.scoutId||c.id===`${mission.scoutId}:outpost`||c.assaultMission?.orderAt===order.at))
  if(observer&&observerSeesCell(g,observer,target.col,target.row))mission.scoutReportAt??=g.time
 }
 if(skills['skill-13']&&!ensurePlan().assembly){
  // A learned assembly changes the approach, never the commander's destination,
  // protected units or authorized contingent. Only assigned troops continue on.
  const rally=g.outposts.filter(p=>p.side===side&&p.ready&&eligible(p)&&distance(p,target)<=5&&!isGroundPositionInContact(g,p)&&(!boundary||insideDefense(boundary,{col:p.x,row:p.y},side)))
   .sort((a,b)=>distance(a,target)-distance(b,target)||b.troops-a.troops)[0]
  const stage=rally?{col:rally.x,row:rally.y}:legalPoint(g,{col:target.col,row:Math.max(0,Math.min(19,target.row+(side==='red'?-3:3)))})
  if(stage&&!at({x:stage.col,y:stage.row},target)&&(!boundary||insideDefense(boundary,stage,side)))plan!.assembly={rally:stage,released:false,began:g.time}
 }
 const assembly=skills['skill-13']?plan?.assembly:undefined
 if(assembly&&!assembly.released){
  const waiting=g.outposts.filter(p=>p.side===side&&at(p,assembly.rally)&&p.assaultMission?.orderAt===order.at)
  const incoming=g.columns.filter(p=>p.side===side&&!p.arrived&&p.assaultMission?.orderAt===order.at&&p.tx===assembly.rally.col&&p.ty===assembly.rally.row)
  const ready=waiting.reduce((n,p)=>n+Math.min(p.troops,p.assaultMission!.troops),0)
  const fresh=stationary(g,side).some(p=>eligible(p)&&!at(p,assembly.rally)&&!plan!.sources.includes(p.id)&&p.troops>=2)
  // Release a real assembled group, or the surviving contingent once no support
  // can arrive. A newly observed threat also ends optional assembly immediately.
  if(ready>=35+5*(skills['skill-13']??1)||ready>0&&!incoming.length&&(plan!.remaining<1||!fresh)||observed.some(p=>Math.hypot(p.x-assembly.rally.col,p.y-assembly.rally.row)<=2))assembly.released=true
 }
 const send=(source:Position,count:number):PlayerAction|null=>{
  if(plan&&[skills['skill-19'],skills['skill-29']].some(Boolean)&&observed.length&&count>7&&(g.stats.artillery?.[side].effectiveShots??0)<=(plan.impactBaseline??0)&&g.time-(plan.startedAt??g.time)<10)return null
  if(scouting&&plan?.scoutReportAt===undefined){
   // A stopped observer remains the same scout; do not spend the whole attack
   // allowance on repeated small waves while it is still observing the approach.
   const observer=[...g.columns.filter(c=>!c.arrived),...g.outposts].find(c=>c.side===side&&c.troops>0&&c.troops<=7&&(c.id===plan?.scoutId||c.id===`${plan?.scoutId}:outpost`||c.assaultMission?.orderAt===order.at))
   if(observer&&observer.id!==source.id)return null
   count=Math.min(count,4+(skills['skill-01']??skills['skill-08']??skills['skill-18']??3))
  }
  if(count>7&&skills['skill-14']){
   const approaching=g.columns.filter(c=>c.side===side&&!c.arrived&&c.assaultMission?.orderAt===order.at)
   const farthest=Math.max(0,...approaching.map(c=>Math.abs(c.x-target.col)+Math.abs(c.y-target.row)))
   if(farthest>distance(source,target)+2)return null
  }
  count=Math.min(count,Math.floor(source.troops-(sourceKeep.get(source.id)??0)))
  if(count<1)return null
  const destination=assembly&&!assembly.released?assembly.rally:target
  if(at(source,destination))return null
  const bypass=new Set(blocked)
  if(breakthrough)for(const enemy of observed)for(let row=Math.max(0,Math.floor(enemy.y)-1);row<=Math.min(19,Math.ceil(enemy.y)+1);row++)for(let col=Math.max(0,Math.floor(enemy.x)-1);col<=Math.min(9,Math.ceil(enemy.x)+1);col++){
   // Initial contacts are handled by the engine's rear-guard rule. Avoid entering new contacts en route.
   if(Math.max(Math.abs(col-source.x),Math.abs(row-source.y))>1&&Math.max(Math.abs(col-destination.col),Math.abs(row-destination.row))>1)bypass.add(`${col},${row}`)
  }
  const approach=tuning?tacticalApproach(g,side,source,destination,count,tuning,blocked,breakthrough?bypass:undefined):null
  const action=approach?deploy(g,side,source,destination,count,approach.blocked):deploy(g,side,source,destination,count,bypass)??deploy(g,side,source,destination,count,blocked)
  if(action){const column=g.columns.at(-1)!;column.assaultMission={mode:breakthrough?'breakthrough':'assault',orderAt:order.at,target:{...target},troops:column.troops};if(scouting&&plan?.scoutReportAt===undefined)plan!.scoutId=column.id;if('assaultMission'in source)delete source.assaultMission}
  return action
 }
 const share=(source:Position)=>{
  const pressure=observed.filter(p=>Math.max(Math.abs(p.x-source.x),Math.abs(p.y-source.y))<=2).reduce((n,p)=>n+p.troops,0)
  return !isGroundPositionInContact(g,source)?('lastRegen'in source?.5:1):pressure<source.troops*.5?.75:pressure>source.troops? .25:.5
 }
 // A contact creates a stationary fighting group, but does not cancel its original mission.
 for(const source of g.outposts.filter(p=>p.side===side&&p.ready&&p.assaultMission?.orderAt===order.at&&!excluded.has(p.id)&&!p.withdrawalLocked)){
  if(scouting&&plan?.scoutReportAt!==undefined&&source.troops<=7&&(source.id===plan.scoutId||source.id===`${plan.scoutId}:outpost`))continue
  if(at(source,target)||distance(source,target)<=2&&observed.some(p=>Math.round(p.x)===target.col&&Math.round(p.y)===target.row)){delete source.assaultMission;continue}
  if(!breakthrough&&isGroundPositionInContact(g,source))continue
  const count=Math.floor(Math.min(source.troops,source.assaultMission!.troops)*share(source))
  const action=send(source,count);if(action)return action
 }
 plan=ensurePlan()
 if(plan.remaining<1)return null
 const sources=stationary(g,side).filter(p=>eligible(p)&&!plan!.sources.includes(p.id)&&!(scouting&&plan!.scoutReportAt!==undefined&&(p.id===plan!.scoutId||p.id===`${plan!.scoutId}:outpost`))&&!(assembly&&!assembly.released&&at(p,assembly.rally)))
  .sort((a,b)=>(distance(a,target)*2-a.troops)-(distance(b,target)*2-b.troops))
 for(const source of sources){
  const count=Math.min(plan.remaining,Math.floor(source.troops*share(source)))
  const action=send(source,count)
  if(action){const sent=g.columns.at(-1)!.troops;plan.remaining-=sent;if(sent>=count)plan.sources.push(source.id);return action}
 }
 return null
}

function returnToDefense(sec:Sector,side:Side,excluded:ReadonlySet<string>):PlayerAction|null {
 const order=sec.orders[side].defend;if(!order)return null
 const g=sec.game,targets=defensiveCells(sec,side)
 for(const source of stationary(g,side).filter(p=>!excluded.has(p.id)&&!insideDefense(order,{col:p.x,row:p.y},side))){
  const target=[...targets].sort((a,b)=>distance(source,a)-distance(source,b))[0];if(!target)continue
  const blocked=defenseBlocked(order,side)
  for(const k of blocked){const row=Number(k.split(',')[1]);if(side==='blue'?row>=source.y:row<=source.y)blocked.delete(k)}
  const action=deploy(g,side,source,target,source.troops*(isGroundPositionInContact(g,source)?.5:1),blocked);if(action)return action
 }
 return null
}

function retreatAction(sec:Sector,side:Side,excluded:ReadonlySet<string>):PlayerAction|null {
  const order=sec.orders[side].retreat;if(!order)return null
  const g=sec.game,target=legalPoint(g,order.to);if(!target)return null
  const reserve=sec.orders[side].reserve
  const sources=stationary(g,side).filter(p=>!excluded.has(p.id)&&!(reserve&&inReserveArea(p,reserve))&&!at(p,target))
    .sort((a,b)=>Number(isGroundPositionInContact(g,b))-Number(isGroundPositionInContact(g,a))||distance(b,target)-distance(a,target))
  for(const source of sources){
    const amount=source.troops*(isGroundPositionInContact(g,source)?0.75:1)
    const action=deploy(g,side,source,target,amount,sec.orders[side].defend?defenseBlocked(sec.orders[side].defend,side):undefined);if(action)return action
  }
  return null
}

function reserveAction(sec:Sector,side:Side,excluded:ReadonlySet<string>,sourceKeep?:ReadonlyMap<string,number>):PlayerAction|null {
  const order=sec.orders[side].reserve;if(!order)return null
  const g=sec.game,progress=reserveProgress(sec,side)
  const moving=g.columns.filter(p=>p.side===side&&!p.arrived&&!excluded.has(p.id)&&inReserveArea({x:p.tx,y:p.ty},order)).reduce((n,p)=>n+p.troops,0)
  const needed=Math.floor(progress.requested-progress.actual-moving+1e-7);if(needed<1)return null
  const target=legalPoint(g,order.to);if(!target)return null
  const sources=stationary(g,side).filter(p=>!excluded.has(p.id)&&!inReserveArea(p,order)&&!isGroundPositionInContact(g,p)&&!p.withdrawalLocked)
    .sort((a,b)=>Number('lastRegen'in b)-Number('lastRegen'in a)||distance(a,target)-distance(b,target)||b.troops-a.troops)
  for(const source of sources){const action=deploy(g,side,source,target,Math.min(needed,source.troops-(sourceKeep?.get(source.id)??0)),sec.orders[side].defend?defenseBlocked(sec.orders[side].defend,side):defenseBlocked(undefined,side));if(action)return action}
  return null
}

function defenseAction(sec:Sector,side:Side,excluded:ReadonlySet<string>,assignments:Array<{cell:GridCell;troops:number}>):PlayerAction|null {
  const g=sec.game,reserve=sec.orders[side].reserve
  // During a remembered raid all routine redistribution yields to the rear screen.
  if(observedThreats(sec,side).length)return null
  const countAt=(cell:GridCell)=>g.outposts.filter(p=>p.side===side&&at(p,cell)).reduce((n,p)=>n+p.troops,0)
    +g.columns.filter(p=>p.side===side&&!p.arrived&&p.tx===cell.col&&p.ty===cell.row).reduce((n,p)=>n+p.troops,0)
  // Fill the most under-strength section first; count troops already on their way.
  const needs=assignments.map(a=>({...a,need:Math.floor(a.troops-countAt(a.cell))})).filter(a=>a.need>=1).sort((a,b)=>b.need/b.troops-a.need/a.troops)
  const sources=stationary(g,side).filter(p=>!excluded.has(p.id)&&!(reserve&&inReserveArea(p,reserve))&&!(sec.orders[side].attack&&at(p,sec.orders[side].attack!.to))&&!isGroundPositionInContact(g,p)&&!p.withdrawalLocked)
  for(const target of needs){
    const ranked=[...sources].sort((a,b)=>(distance(a,target.cell)-distance(b,target.cell))*.5+(b.troops-a.troops)*.05)
    for(const source of ranked){
      const ownAssignment=assignments.find(a=>at(source,a.cell))
      const keep=ownAssignment?.troops??('lastRegen'in source?Math.max(5,Math.floor(source.troops*.3)):Math.floor(source.troops*.5))
      const available=Math.floor(source.troops-keep);if(available<1)continue
      const action=deploy(g,side,source,target.cell,Math.min(target.need,available),defenseBlocked(sec.orders[side].defend,side));if(action)return action
    }
  }
  return null
}

/** Called every simulation tick. updateBot owns the sole command clock. */
export function tickBattalion(s:BrigadeState,index:number,side:Side,options:{record?:boolean;trainingTuning?:EnemyTuning}={}):PlayerAction[] {
  const sec=s.sectors[index] as AISector,g=sec.game
  sec.bots??={}
  const orders=sec.orders[side]
  const briefing=s.config.briefings?.[side]
  const hostileProfile=side==='red'&&!briefing?s.config.enemyProfile:undefined
  const baseTuning=enemyTuning(hostileProfile,'brigade',s.config.difficulty,canonicalIndex(index,s.config.count),true,s.config.defenseRules??0)
  const doctrine=briefing?{decisionMs:DEFAULT_DECISION_MS,...briefing.group,...briefing.personal?.[canonicalIndex(index,s.config.count)]}:undefined
  const learned=hostileProfile?baseTuning:briefing?.academy?academyTuning(applyDoctrineTuning(baseTuning,doctrine),briefing.academy,`friendly:${canonicalIndex(index,s.config.count)}`,s.config.difficulty,s.config.defenseRules??0):experiencedTuning(baseTuning,briefing?.memory,canonicalIndex(index,s.config.count))
  const tuningBase=options.trainingTuning??(briefing?.academy?.trainingAuthority==='all'?learned:applyDoctrineTuning(learned,doctrine))
  const tacticalPlans=tuningBase.tacticalPlans?.filter(p=>p.mode==='brigade')
  const plan=tacticalPlans?.find(p=>p.mapId===g.match.mapId)??tacticalPlans?.find(p=>p.mapId==='any')
  const tuning={...tuningBase,...plan?.settings,tacticalPlans}
  const commanded=side==='blue'||!!s.config.briefings?.[side]
  const actionInterval=commanded?Math.max(.1,Math.min(10,(briefing?.academy?.trainingAuthority==='all'?tuning.decisionMs:sec.doctrine?.[side]?.decisionMs??DEFAULT_DECISION_MS)/1000)):enemyDecisionSeconds(tuning)
  const bot=sec.bots[side]??=createBotCtx(s.config.difficulty,{lastAction:0,...(s.config.defenseRules===2?{defenseRules:2}:{})})
  // Building the directive plan only when a decision is due avoids scanning nine maps every frame.
  if(g.time-bot.lastAction+1e-9<actionInterval)return updateBot(g,bot,{side,actionInterval,tuning,tactical:true,tacticalMode:'brigade',tacticalRules:s.config.tacticalRules,allowedSourceIds:new Set(),holdPosition:true})
  bot.tuning=tuning
  const commanderIndex=canonicalIndex(index,s.config.count)
  const policyBase=hostileProfile?enemyTuning(hostileProfile,'brigade',s.config.difficulty,commanderIndex,false,s.config.defenseRules??0):applyDoctrineTuning(baseTuning,doctrine)
  if(options.record!==false)recordBattalionBehavior(s,index,side,behaviorProvenance(policyBase,tuning,hostileProfile?.academy??briefing?.academy,`${hostileProfile?'enemy':'friendly'}:${commanderIndex}`,s.config.difficulty,{mode:'brigade',mapId:g.match.mapId,defenseRules:s.config.defenseRules??0}))
  if(side==='red'&&sec.enemyAdvice)bot.advice=sec.enemyAdvice
  if(side==='blue'&&sec.friendlyAdvice&&!sec.operations?.blue&&!orders.attack)bot.advice=sec.friendlyAdvice
  const excluded=protectedIds(s,index,side)
  if(!commanded){sec.doctrine??={};sec.doctrine[side]={reservePercent:tuning.reservePercent,attackPercent:tuning.aggression>=65?75:tuning.aggression>=35?50:25}}
  const boundary=orders.defend
  // Autonomous tactical battalions use the same full-field planner as training.
  // Only a real defense order (or a subordinate awaiting the player's order)
  // constrains them to their half; the absence of an attack is not a ceasefire.
  const tacticalInitiative=!!tuning.tacticalPlans?.length&&!orders.retreat&&!orders.defend&&!sec.operations?.[side]
  const blocked=boundary||!orders.attack&&(!tacticalInitiative&&commanded||enemyPlanning(tuning)===0)?defenseBlocked(boundary,side):undefined
  if(boundary){
   for(const c of g.columns.filter(c=>c.side===side&&!c.arrived&&!excluded.has(c.id))){
    if(!c.path.slice(c.pathIndex).some(p=>!insideDefense(boundary,p,side)))continue
    const target=defensiveCells(sec,side)[0];if(!target)continue
    const returnBlocked=new Set(blocked);for(const k of returnBlocked){const row=Number(k.split(',')[1]);if(side==='blue'?row>=Math.round(c.y):row<=Math.round(c.y))returnBlocked.delete(k)}
    const path=experimental(g)?fieldPath(g.match.mapId,{col:Math.round(c.x),row:Math.round(c.y)},target,c.troops,returnBlocked):findPath(g.match.mapId,{col:Math.round(c.x),row:Math.round(c.y)},target,returnBlocked)
    if(path?.length){c.path=path;c.pathIndex=path.length>1?1:0;c.tx=target.col;c.ty=target.row}
   }
  }
  const security=rearSecurityPlan(sec,side,excluded,tuning,commanded&&!orders.retreat&&!orders.defend&&!orders.reserve&&(!!orders.attack||tacticalInitiative),s.config.defenseRules)
  const assignments=sec.operations?.[side]?[]:defenseAssignments(sec,side,excluded,tuning)
  const allowedSourceIds=new Set(stationary(g,side).filter(p=>!excluded.has(p.id)
    &&!(orders.reserve&&inReserveArea(p,orders.reserve))
    &&!(orders.defend&&assignments.some(a=>at(p,a.cell)))).map(p=>p.id))
  const objective=orders.attack?legalPoint(g,orders.attack.to):null
  const emergencyProtected=protectedIds(s,index,side)
  if(s.config.defenseRules&&orders.reserve){
   const reserve=orders.reserve
   for(const p of stationary(g,side))if(inReserveArea(p,reserve))emergencyProtected.add(p.id)
   for(const c of g.columns)if(c.side===side&&inReserveArea({x:c.tx,y:c.ty},reserve))emergencyProtected.add(c.id)
  }
  const actions=updateBot(g,bot,{
    tacticalRules:s.config.tacticalRules,
    onArtilleryDecision:options.record===false?undefined:decision=>recordBattalionArtilleryDecision(s,index,side,decision),
    ordersFirst:commanded,
    sourceKeep:security.keep,
    emergencySourceIds:new Set(stationary(g,side).filter(p=>!emergencyProtected.has(p.id)).map(p=>p.id)),
    urgentOrder:()=>rearSecurityAction(sec,side,emergencyProtected,security,true)??(commanded&&!security.threatened?emergencyScreenAction(sec,side,emergencyProtected,tuning,s.config.defenseRules===2?security.keep:undefined):null),
    holdFire:sec.operations?.[side]?.artillery==='hold',
    side,actionInterval,tactical:true,tacticalMode:'brigade',allowedSourceIds:sec.operations?.[side]?new Set():allowedSourceIds,
    holdPosition:commanded&&!tacticalInitiative,forbiddenCells:blocked,tuning,
    objective:objective?{x:objective.col,y:objective.row}:undefined,
    priorityOrder:held=>{
      const reserved=new Set([...excluded,...held,...security.held])
      const constraint=returnToDefense(sec,side,excluded)
      if(constraint)return constraint
      // A selected task owns execution even while waiting or holding its goal.
      // Falling through on null used to restart an older operation after retreat.
      if(orders.retreat)return retreatAction(sec,side,excluded)
      const logistics=logisticsActionForBattalion(s,index,side,brigadeRoadOptions(s),boundary?blocked:undefined)
      if(logistics)return logistics
      const screen=rearSecurityAction(sec,side,emergencyProtected,security)
      if(screen)return screen
      if(orders.attack)return attackAction(sec,side,reserved,tuning,security.keep)??reserveAction(sec,side,reserved,s.config.defenseRules===2?security.keep:undefined)
      return reserveAction(sec,side,reserved,s.config.defenseRules===2?security.keep:undefined)
        ??operationArtillery(sec,side)
        ??operationAction(sec,side,reserved,tuning,s.config.defenseRules===2?security.keep:undefined,s.config.defenseRules!==2||!security.threatened)
        ??(!sec.operations?.[side]&&(!tacticalInitiative&&commanded||orders.defend)?defenseAction(sec,side,reserved,assignments):null)
    },
  })
  sec.nextAction[side]=bot.lastAction+actionInterval
  return actions
}
