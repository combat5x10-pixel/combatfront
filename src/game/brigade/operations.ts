import type {EnemyTuning} from '../../core/enemy-ai'
import {tacticalApproach} from './tactical-approach'
import { knownForce } from '../../core/mechanics/mechanic1/terrain-experiment'
import {operationCells} from '../../../shared/operations.mjs'
import type {GridCell,Side,PlayerAction} from '../../core/types'
import type {Base,Outpost,GameState} from '../../core/mechanics/mechanic1/game-types'
import {getMapCell,getDirectDamageTakenMultiplier} from '../../core/maps/terrain'
import {findPath} from '../../core/maps/pathfinding'
import {deployTroops,isGroundPositionInContact} from '../../core/mechanics/mechanic1/update'
import {fireArtillery} from '../../core/mechanics/mechanic1/update'
import {armyStrength} from '../../core/mechanics/mechanic1/army-strength'
import type {Sector} from './model'
import {defenseBlocked,insideDefense} from './defense'

export interface OperationProgress {id:string;phase:'deploy'|'hold'|'attack';requested:number;reachable:number;occupied:number;moving:number;shortage:number;blocked:number;startedAt:number|null;reachedAt:number|null;bestOccupied:number;lastContact:number|null;emergencyUntil:number;interruptions:number;lastReason:string;cells:GridCell[]}
type Position=Base|Outpost
type ScreeningSector=Sector&{earlyScreens?:Partial<Record<Side,{threatId:string;target:GridCell;expiresAt:number;limit:number;committed:number}>>}
const dist=(a:{x:number;y:number},b:GridCell)=>Math.abs(a.x-b.col)+Math.abs(a.y-b.row)
const same=(a:{x:number;y:number},b:GridCell)=>a.x===b.col&&a.y===b.row
const bases=(g:GameState,side:Side)=>side==='blue'?g.blueBases:g.redBases
const units=(g:GameState,side:Side):Position[]=>[...bases(g,side),...g.outposts.filter(p=>p.side===side&&p.ready)].filter(p=>p.troops>=1)
const countAt=(g:GameState,side:Side,p:GridCell)=>g.outposts.filter(o=>o.side===side&&o.ready&&same(o,p)).reduce((n,o)=>n+o.troops,0)
const enRoute=(g:GameState,side:Side,p:GridCell)=>g.columns.filter(o=>o.side===side&&!o.arrived&&o.tx===p.col&&o.ty===p.row).reduce((n,o)=>n+o.troops,0)
function send(g:GameState,side:Side,source:Position,to:GridCell,amount:number,blocked?:ReadonlySet<string>):PlayerAction|null{
 if(source.withdrawalLocked||same(source,to))return null
 const inContact=isGroundPositionInContact(g,source),count=Math.floor(Math.min(amount,source.troops*(inContact?.75:1)))
 if(count<1)return null
 const percentage=count/source.troops*100
 if(!deployTroops(g,source.x,source.y,to.col,to.row,side,percentage,undefined,count,blocked))return null
 return {type:'deploy',payload:{fromX:source.x,fromY:source.y,toX:to.col,toY:to.row,percentage}}
}
export function operationProgress(sec:Sector,side:Side):OperationProgress|null{
 const plan=sec.operations?.[side];if(!plan)return null
 const g=sec.game
 sec.operationProgress??={}
 let progress=sec.operationProgress[side]
 if(!progress||progress.id!==plan.id){
  const candidates=operationCells(plan),boundary=sec.orders[side].defend,blocked=boundary?defenseBlocked(boundary,side):undefined
  const passable=candidates.filter(p=>getMapCell(g.match.mapId,p.col,p.row).layers.passable&&![...g.blueBases,...g.redBases].some(b=>same(b,p)))
  const requested=Math.ceil((plan.coverageBasis==='passable'?passable.length:candidates.length)*plan.coveragePercent/100)
  const reachable=passable.filter(p=>(!boundary||insideDefense(boundary,p,side))&&bases(g,side).some(b=>findPath(g.match.mapId,{col:b.x,row:b.y},p,blocked)))
  // Spread across lanes before adding depth. These choices stay stable for the life of the plan.
  const cells:GridCell[]=[]
  while(cells.length<requested&&reachable.length){
   const score=(p:GridCell)=>getDirectDamageTakenMultiplier(g.match.mapId,p.col,p.row)*2+Math.min(...bases(g,side).map(b=>dist(b,p)))*.05-(cells.length?Math.min(...cells.map(q=>Math.abs(q.col-p.col)*2+Math.abs(q.row-p.row))):0)
   reachable.sort((a,b)=>score(a)-score(b)||a.col-b.col||a.row-b.row);cells.push(reachable.shift()!)
  }
  progress={id:plan.id,phase:'deploy',requested,reachable:cells.length,occupied:0,moving:0,shortage:0,blocked:requested-cells.length,startedAt:null,reachedAt:null,bestOccupied:0,lastContact:null,emergencyUntil:0,interruptions:0,lastReason:'Развёртывание',cells};sec.operationProgress[side]=progress
 }
 progress.occupied=progress.cells.filter(p=>countAt(g,side,p)>=plan.squadMin-.01).length
 progress.moving=progress.cells.filter(p=>countAt(g,side,p)<plan.squadMin-.01&&enRoute(g,side,p)>0).length
 progress.shortage=Math.max(0,progress.requested*plan.squadMin-Math.floor(armyStrength(g,side).total))
 progress.bestOccupied=Math.max(progress.bestOccupied,progress.occupied)
 if(progress.requested>0&&progress.occupied>=progress.requested){progress.reachedAt??=g.time;if(progress.phase==='deploy')progress.phase='hold'}
 return progress
}
export function observedThreats(sec:Sector,side:Side){
 const g=sec.game,gun=side==='blue'?g.blueArt:g.redArt,assets=[...bases(g,side),gun]
 return [...g.columns,...g.outposts].filter(e=>e.side!==side&&e.troops>0&&knownForce(g,side,e)&&assets.some(a=>Math.abs(a.x-e.x)+Math.abs(a.y-e.y)<=3)
  // A superior covering group already binding this enemy is not an unopposed breach.
  &&g.outposts.filter(o=>o.side===side&&o.troops>0&&Math.max(Math.abs(o.x-e.x),Math.abs(o.y-e.y))<=1).reduce((n,o)=>n+o.troops,0)<e.troops*1.25)
}
/** A learned screen is a bounded part of an existing order, not a replacement
 * for it. Detect only currently observed approaches; higher defensive priority
 * buys earlier interception, never extra vision or stronger units. */
function earlyScreenAction(sec:Sector,side:Side,excluded:ReadonlySet<string>,tuning:EnemyTuning|undefined,sourceKeep?:ReadonlyMap<string,number>):PlayerAction|null{
 if(!tuning||sec.orders[side].retreat)return null
 // An optional forward screen cannot precede the reconnaissance ordered for
 // that same approach. Actual penetrations still use emergencyScreenAction's
 // immediate rescue branch; only this speculative advance waits for a report.
 if(sec.orders[side].attack&&(['skill-01','skill-08','skill-18'] as const).some(id=>tuning.academySkills?.[id])
  &&sec.assaults?.[side]?.scoutReportAt===undefined)return null
 const g=sec.game,gun=side==='blue'?g.blueArt:g.redArt,assets=[...bases(g,side),gun],boundary=sec.orders[side].defend
 const blocked=boundary?defenseBlocked(boundary,side):undefined,reserve=sec.orders[side].reserve
 const threats=[...g.columns,...g.outposts].filter(e=>e.side!==side&&e.troops>0&&knownForce(g,side,e)
  &&(side==='blue'?e.y>=10:e.y<=9)
  &&!('arrived'in e&&e.arrived)
  &&assets.some(a=>{
   const distance=Math.abs(a.x-e.x)+Math.abs(a.y-e.y),flank=e.x<=2||e.x>=7
   return distance<=3+Math.floor(tuning.rearDefense/25)||flank&&distance<=4+Math.floor(tuning.flankDefense/25)
  })
  &&g.outposts.filter(o=>o.side===side&&o.troops>0&&Math.max(Math.abs(o.x-e.x),Math.abs(o.y-e.y))<=1).reduce((n,o)=>n+o.troops,0)<e.troops*1.25)
 threats.sort((a,b)=>Math.min(...assets.map(p=>Math.abs(p.x-a.x)+Math.abs(p.y-a.y)))-Math.min(...assets.map(p=>Math.abs(p.x-b.x)+Math.abs(p.y-b.y)))||b.troops-a.troops||a.id.localeCompare(b.id))
 const threat=threats[0];if(!threat)return null
 const asset=[...assets].sort((a,b)=>Math.abs(a.x-threat.x)+Math.abs(a.y-threat.y)-Math.abs(b.x-threat.x)-Math.abs(b.y-threat.y))[0]
 const points:GridCell[]=[]
 for(let row=Math.max(0,Math.round(threat.y)-2);row<=Math.min(19,Math.round(threat.y)+2);row++)for(let col=Math.max(0,Math.round(threat.x)-2);col<=Math.min(9,Math.round(threat.x)+2);col++){
  const p={col,row},toThreat=dist(threat,p),toAsset=dist(asset,p)
  if(toThreat<1||toThreat>2||toAsset>=Math.abs(asset.x-threat.x)+Math.abs(asset.y-threat.y)||blocked?.has(`${col},${row}`)
   ||!getMapCell(g.match.mapId,col,row).layers.passable||[...g.blueBases,...g.redBases].some(b=>same(b,p)))continue
  points.push(p)
 }
 points.sort((a,b)=>dist(threat,a)-dist(threat,b)||getDirectDamageTakenMultiplier(g.match.mapId,a.col,a.row)-getDirectDamageTakenMultiplier(g.match.mapId,b.col,b.row)||dist(asset,a)-dist(asset,b)||a.col-b.col||a.row-b.row)
 let target=points[0];if(!target)return null
 const inReserve=(p:{x:number;y:number})=>!!reserve&&Math.hypot(p.x-reserve.to.col,p.y-reserve.to.row)<=(reserve.radius??1.4)
 const total=units(g,side).filter(p=>!excluded.has(p.id)&&!inReserve(p)).reduce((n,p)=>n+p.troops,0)+g.columns.filter(p=>p.side===side&&!p.arrived&&!excluded.has(p.id)).reduce((n,p)=>n+p.troops,0)
 // Leave most of the battalion available for its attack or deployment. Once
 // this screen is filled (including approaching troops), the order continues.
 const memory=sec as ScreeningSector
 memory.earlyScreens??={}
 let screen=memory.earlyScreens[side]
 if(screen&&screen.expiresAt>g.time&&screen.threatId!==threat.id)return null
 if(!screen||screen.expiresAt<=g.time){screen={threatId:threat.id,target:{...target},expiresAt:g.time+20,limit:Math.min(40,Math.floor(total*.25),Math.ceil(threat.troops*(.5+Math.max(tuning.flankDefense,tuning.rearDefense)/200))),committed:0};memory.earlyScreens[side]=screen}
 // Track the issued screen across saves and short changes of the observed
 // approach. A moving enemy cannot draw another quarter of the battalion on
 // every decision, nor can casualties silently expand the assigned contingent.
 target=screen.target
 if(blocked?.has(`${target.col},${target.row}`))return null
 const desired=Math.min(screen.limit,Math.floor(total*.25))
 const needed=desired-countAt(g,side,target)-enRoute(g,side,target)
 if(needed<4)return null
 const plan=sec.operations?.[side],formation=plan?operationCells(plan):[]
 const sources=units(g,side).filter(p=>!excluded.has(p.id)&&!inReserve(p)&&!p.withdrawalLocked&&!same(p,target)&&!isGroundPositionInContact(g,p)
  &&!('assaultMission'in p&&p.assaultMission)).sort((a,b)=>dist(a,target)-dist(b,target)||b.troops-a.troops)
 for(const source of sources){
  const keep=Math.max(sourceKeep?.get(source.id)??0,formation.some(p=>same(source,p))?plan!.squadMin:'lastRegen'in source?5:0)
  const amount=Math.floor(Math.min(needed,screen.limit-screen.committed,source.troops-keep));if(amount<4)continue
  const action=send(g,side,source,target,amount,blocked)
  if(action){screen.committed+=amount;const progress=operationProgress(sec,side);if(progress){if(progress.emergencyUntil<=g.time)progress.interruptions++;progress.emergencyUntil=g.time+3;progress.lastReason='Выделен ограниченный заслон против наблюдаемого обхода; основной приказ сохранён'};return action}
 }
 return null
}
/** Cover physical approach cells, not an aggregate count within a large radius. */
export function emergencyScreenAction(sec:Sector,side:Side,excluded:ReadonlySet<string>,tuning?:EnemyTuning,sourceKeep?:ReadonlyMap<string,number>):PlayerAction|null{
 const g=sec.game,enemies=observedThreats(sec,side),progress=operationProgress(sec,side)
 if(!enemies.length){const early=earlyScreenAction(sec,side,excluded,tuning,sourceKeep);if(early)return early;if(progress&&progress.emergencyUntil<=g.time)progress.lastReason=progress.phase==='attack'?'Давление после развёртывания':'Продолжение приказа';return null}
 if(progress){if(progress.emergencyUntil<=g.time)progress.interruptions++;progress.emergencyUntil=g.time+3;progress.lastReason='Наблюдаемый прорыв к базе или артиллерии'}
 const gun=side==='blue'?g.blueArt:g.redArt,assets=[...bases(g,side),gun],points=new Map<string,GridCell>()
 for(const asset of assets)for(const [dx,dy] of [[0,-1],[0,1],[-1,0],[1,0]]){
  const p={col:asset.x+dx,row:asset.y+dy}
  if(p.col<0||p.col>=10||p.row<0||p.row>=20||!getMapCell(g.match.mapId,p.col,p.row).layers.passable||[...g.blueBases,...g.redBases].some(b=>same(b,p)))continue
  if(enemies.some(e=>dist(e,p)<=5))points.set(`${p.col},${p.row}`,p)
 }
 const ordered=[...points.values()].sort((a,b)=>Number(countAt(g,side,a)+enRoute(g,side,a)>0)-Number(countAt(g,side,b)+enRoute(g,side,b)>0)||Math.min(...enemies.map(e=>dist(e,a)))-Math.min(...enemies.map(e=>dist(e,b))))
 for(const target of ordered){
  const pressure=enemies.filter(e=>dist(e,target)<=3).reduce((n,e)=>n+e.troops,0)
  const desired=Math.max(5,Math.min(30+Math.floor((tuning?.rearDefense??0)/5),Math.ceil(pressure*.5))),needed=desired-countAt(g,side,target)-enRoute(g,side,target)
  if(needed<1)continue
  const reserve=sec.orders[side].reserve
  const sources=units(g,side).filter(p=>!excluded.has(p.id)&&!p.withdrawalLocked&&!same(p,target)&&!(reserve&&Math.hypot(p.x-reserve.to.col,p.y-reserve.to.row)<=(reserve.radius??1.4))).sort((a,b)=>dist(a,target)-dist(b,target)||b.troops-a.troops)
  for(const source of sources){
   const keep=Math.max(sourceKeep?.get(source.id)??0,points.has(`${source.x},${source.y}`)?5:0),amount=Math.min(needed,source.troops-keep)
   const action=send(g,side,source,target,amount,sec.orders[side].defend?defenseBlocked(sec.orders[side].defend,side):undefined)
   if(action)return action
  }
 }
 return null
}
export function operationAction(sec:Sector,side:Side,excluded:ReadonlySet<string>,tuning?:EnemyTuning,sourceKeep?:ReadonlyMap<string,number>,allowAdvance=true):PlayerAction|null{
 const plan=sec.operations?.[side],p=operationProgress(sec,side);if(!plan||!p)return null
 const g=sec.game
 const contacts=g.outposts.filter(o=>o.side===side&&o.ready&&isGroundPositionInContact(g,o))
 if(contacts.length)p.lastContact=g.time
 const canAdvance=plan.advanceAfter==='deployment'?p.reachedAt!==null:plan.advanceAfter==='first-wave'&&p.lastContact!==null&&g.time-p.lastContact>=6&&p.occupied>=Math.min(p.requested,Math.max(1,Math.floor(p.reachable*.5)))
 if(allowAdvance&&canAdvance&&p.emergencyUntil<=g.time&&p.phase!=='attack'){
  const enemy=bases(g,side==='blue'?'red':'blue'),suggested=plan.target??{col:enemy[0].x,row:enemy[0].y+(side==='blue'?1:-1)}
  const candidates:Array<GridCell>=[];for(let row=0;row<20;row++)for(let col=0;col<10;col++)if(getMapCell(g.match.mapId,col,row).layers.passable&&![...g.blueBases,...g.redBases].some(b=>b.x===col&&b.y===row))candidates.push({col,row})
  candidates.sort((a,b)=>Math.abs(a.col-suggested.col)+Math.abs(a.row-suggested.row)-Math.abs(b.col-suggested.col)-Math.abs(b.row-suggested.row))
  const target=candidates.find(t=>!sec.orders[side].defend||insideDefense(sec.orders[side].defend,t,side))
  if(target){sec.orders[side].attack={kind:'attack',from:p.cells[0]??target,to:target,at:g.time,percent:plan.attackPercent,shape:'line'};sec.doctrine![side]!.attackPercent=plan.attackPercent;p.phase='attack';p.lastReason='Переход к давлению по условию плана'}
 }
 if(p.phase==='attack')return null
 const blocked=sec.orders[side].defend?defenseBlocked(sec.orders[side].defend,side):undefined
 // Complete small squads across the whole assigned frontage before thickening any one position.
 const strength=p.cells.map(cell=>({cell,have:countAt(g,side,cell)+enRoute(g,side,cell)}))
 const minimumMissing=strength.some(t=>t.have<plan.squadMin-.01)
 const desired=minimumMissing?plan.squadMin:Math.max(plan.squadMin,Math.min(plan.squadMax,Math.floor(armyStrength(g,side).total/Math.max(1,p.cells.length))))
 const needs=strength.filter(t=>t.have<desired-.01)
 for(const target of needs){
  const reserve=sec.orders[side].reserve
  const sources=units(g,side).filter(s=>!excluded.has(s.id)&&!s.withdrawalLocked&&!same(s,target.cell)&&!(reserve&&Math.hypot(s.x-reserve.to.col,s.y-reserve.to.row)<=(reserve.radius??1.4))).sort((a,b)=>dist(a,target.cell)-dist(b,target.cell)||b.troops-a.troops)
  const freeTotal=sources.reduce((n,s)=>n+Math.max(0,s.troops-(p.cells.some(c=>same(s,c))?desired:0)),0)
  for(const source of sources){
   const gun=side==='blue'?g.blueArt:g.redArt
   const guarding=p.emergencyUntil>g.time&&[...bases(g,side),gun].some(a=>Math.abs(a.x-source.x)+Math.abs(a.y-source.y)<=1)
   const keep=Math.max(sourceKeep?.get(source.id)??0,guarding?Math.min(30,source.troops):p.cells.some(c=>same(source,c))?desired:0)
   const available=Math.floor(source.troops-keep),needed=Math.ceil(desired-target.have)
   if(available<1)continue
   // Do not create lone fragments unless the destination already contains an assigned squad.
   if(target.have===0&&available<Math.min(plan.squadMin,needed)&&freeTotal<needed)continue
   const count=Math.min(needed,available),approach=tuning?tacticalApproach(g,side,source,target.cell,count,tuning,blocked):null
   const action=send(g,side,source,target.cell,count,approach?.blocked??blocked)
   if(action){p.startedAt??=g.time;return action}
  }
 }
 if(needs.length){p.lastReason=!minimumMissing?'Усиление назначенных позиций':p.shortage?'Выполняется доступная часть, ожидается пополнение':p.blocked?'Часть клеток недоступна, доступные удерживаются':'Подход, контакт или маршрут временно ограничивает развёртывание'}
 return null
}
export function operationArtillery(sec:Sector,side:Side):PlayerAction|null{
 const plan=sec.operations?.[side];if(plan?.artillery!=='enemy-base')return null
 const g=sec.game,enemy=side==='blue'?'red':'blue'
 const seen=[...g.outposts,...g.columns].filter(e=>e.side===enemy&&e.troops>0&&knownForce(g,side,e))
 if(seen.length)return null
 // Base coordinates are public map geometry, not hidden troop information.
 const target=bases(g,enemy)[Math.floor(g.time/7)%bases(g,enemy).length]
 if(!fireArtillery(g,side,target.x,target.y))return null
 const gun=side==='blue'?g.blueArt:g.redArt
 return {type:'artillery',payload:{fromX:gun.x,fromY:gun.y,toX:target.x,toY:target.y}}
}
