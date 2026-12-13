import type {EnemyTuning} from '../../core/enemy-ai'
import type {Side,GridCell,PlayerAction} from '../../core/types'
import type {Base,Outpost} from '../../core/mechanics/mechanic1/game-types'
import {perimeterAssignments} from '../../core/mechanics/mechanic1/bot'
import {deployTroops,isGroundPositionInContact} from '../../core/mechanics/mechanic1/update'
import {currentContacts,experimental,fieldPath,knownForce} from '../../core/mechanics/mechanic1/terrain-experiment'
import {findPath} from '../../core/maps/pathfinding'
import {getMapCell} from '../../core/maps/terrain'
import {armyStrength} from '../../core/mechanics/mechanic1/army-strength'
import type {Sector} from './model'
import {basesOf,inReserveArea} from './model'
import {defenseBlocked,insideDefense} from './defense'
import {operationCells} from '../../../shared/operations.mjs'

type Position=Base|Outpost
type Contact={id:string;x:number;y:number;troops:number;until:number}
export interface RearSecurityMemory {contacts:Contact[]}
export interface RearSecurityPlan {defenseRules?:1|2;guards:Array<GridCell&{troops:number}>;intercepts:Array<GridCell&{troops:number}>;keep:Map<string,number>;held:Set<string>;threatened:boolean}
const distance=(a:{x:number;y:number},b:GridCell)=>Math.abs(a.x-b.col)+Math.abs(a.y-b.row)
const same=(a:{x:number;y:number},b:GridCell)=>a.x===b.col&&a.y===b.row
const positions=(sec:Sector,side:Side):Position[]=>[...basesOf(sec.game,side),...sec.game.outposts.filter(p=>p.side===side&&p.ready)].filter(p=>p.troops>0)

/** Only observed contacts refresh memory. Loss of sight preserves the last report
 * briefly, never tracks a hidden enemy's subsequent movement. */
export function rearSecurityPlan(sec:Sector,side:Side,excluded:ReadonlySet<string>,tuning:EnemyTuning,standing:boolean,defenseRules?:1|2):RearSecurityPlan {
 const g=sec.game,gun=side==='blue'?g.blueArt:g.redArt,assets=[...basesOf(g,side),gun]
 const depth=(y:number)=>side==='blue'?19-y:y
 sec.rearSecurity??={};const memory=sec.rearSecurity[side]??={contacts:[]}
 // Reports use a stable force key across column -> outpost conversion, a
 // rounded cell and a public estimate. Never follow a concealed unit's path.
 const observed=defenseRules&&experimental(g)?currentContacts(g,side).filter(c=>c.kind==='troops'&&c.confidence==='confirmed').map(c=>({id:c.key,x:c.x,y:c.y,troops:c.estimate})) : [...g.outposts,...g.columns].filter(e=>e.side!==side&&e.troops>0&&!('arrived'in e&&e.arrived)&&knownForce(g,side,e))
 const seen=observed.filter(e=>e.troops>0
  &&(assets.some(a=>Math.abs(a.x-e.x)+Math.abs(a.y-e.y)<=4)||depth(e.y)<=6&&(defenseRules||e.x<=2||e.x>=7))
  &&(defenseRules||g.outposts.filter(p=>p.side===side&&p.troops>0&&Math.max(Math.abs(p.x-e.x),Math.abs(p.y-e.y))<=1).reduce((n,p)=>n+p.troops,0)<e.troops*1.25))
 // A fresh report that the same group moved out of the danger zone
 // supersedes stale coordinates. Lost sight alone never reveals its movement.
 const contacts=new Map(memory.contacts.filter(c=>c.until>g.time&&(!defenseRules||!observed.some(e=>e.id===c.id))).map(c=>[c.id,c]))
 for(const e of seen)contacts.set(e.id,{id:e.id,x:e.x,y:e.y,troops:e.troops,until:g.time+10})
 const urgency=(c:Contact)=>Math.min(...assets.map(p=>Math.abs(p.x-c.x)+Math.abs(p.y-c.y)-(defenseRules&&p===gun&&gun.hp>0?2:0)))
 memory.contacts=[...contacts.values()].sort((a,b)=>urgency(a)-urgency(b)||(defenseRules?b.troops-a.troops:0)||a.id.localeCompare(b.id)).slice(0,8)
 // The brigadier's reinforcement planner consumes the same last observed
 // report as the local battalion, including its expiry rather than hidden state.
 sec.rearThreat??={}
 if(memory.contacts.length){const force=memory.contacts.reduce((n,c)=>n+c.troops,0);sec.rearThreat[side]={until:Math.max(...memory.contacts.map(c=>c.until)),axis:Math.round(memory.contacts.reduce((n,c)=>n+c.x*c.troops,0)/force),force}}
 else delete sec.rearThreat[side]
 const boundary=sec.orders[side].defend,blocked=boundary?defenseBlocked(boundary,side):undefined
 const reserve=sec.orders[side].reserve,inReserve=(p:{x:number;y:number})=>!!reserve&&inReserveArea(p,reserve)
 const total=armyStrength(g,side).total
 const available=[...positions(sec,side),...g.columns.filter(p=>p.side===side&&!p.arrived)].filter(p=>!excluded.has(p.id)&&!inReserve(p)).reduce((n,p)=>n+p.troops,0)
 const exhausted=g.match.battleLimits===1&&(g.battleBudget?.used[side]??0)>=300
 const guards=standing?perimeterAssignments(g,{side,tuning:{...tuning,flankDefense:Math.max(40,tuning.flankDefense),rearDefense:Math.max(40,tuning.rearDefense)},forbiddenCells:blocked})
  .map(p=>({col:p.x,row:p.y,troops:p.troops})).filter(p=>!inReserve({x:p.col,y:p.row})):[]
 // Keep a finite part of the army, never a fixed army-sized garrison. In an
 // exhausted endgame retain observation while releasing the surviving force.
 const guardBudget=Math.floor(available*(exhausted?.08:.25)),guardSum=guards.reduce((n,p)=>n+p.troops,0)
 for(const p of guards)p.troops=Math.floor(p.troops*Math.min(1,guardBudget/Math.max(1,guardSum)))
 const intercepts:RearSecurityPlan['intercepts']=[]
 let responseBudget=Math.ceil(available*.65)
 const coveredContacts=new Set<string>()
 for(const contact of memory.contacts){
  if(coveredContacts.has(contact.id)||responseBudget<1)continue
  const group=memory.contacts.filter(c=>defenseRules?!coveredContacts.has(c.id)&&Math.hypot(c.x-contact.x,c.y-contact.y)<=1.5:Math.hypot(c.x-contact.x,c.y-contact.y)<=3)
  group.forEach(c=>coveredContacts.add(c.id))
  const pressure=group.reduce((n,c)=>n+c.troops,0)
  const asset=defenseRules&&gun.hp>0&&Math.hypot(gun.x-contact.x,gun.y-contact.y)<=4?gun:[...assets].sort((a,b)=>Math.abs(a.x-contact.x)+Math.abs(a.y-contact.y)-Math.abs(b.x-contact.x)-Math.abs(b.y-contact.y))[0]
  const targets:GridCell[]=[]
  for(let row=Math.max(0,Math.floor(contact.y)-2);row<=Math.min(19,Math.ceil(contact.y)+2);row++)for(let col=Math.max(0,Math.floor(contact.x)-2);col<=Math.min(9,Math.ceil(contact.x)+2);col++){
   const p={col,row}
   if(distance(contact,p)<1||distance(contact,p)>2||distance(asset,p)>Math.abs(asset.x-contact.x)+Math.abs(asset.y-contact.y)+(defenseRules?1:0)
    ||blocked?.has(`${col},${row}`)||!getMapCell(g.match.mapId,col,row).layers.passable||[...g.blueBases,...g.redBases].some(b=>same(b,p))||inReserve({x:col,y:row}))continue
   targets.push(p)
  }
  targets.sort((a,b)=>distance(contact,a)-distance(contact,b)||distance(asset,a)-distance(asset,b)||a.col-b.col||a.row-b.row)
  const target=targets[0];if(!target)continue
  const troops=Math.min(responseBudget,Math.ceil(pressure*1.25)+4)
  intercepts.push({...target,troops});responseBudget-=troops
 }
 const keep=new Map<string,number>(),held=new Set<string>()
 const formation=defenseRules===2?sec.operations?.[side]:undefined,formationCells=formation?operationCells(formation):undefined
 for(const p of positions(sec,side)){
  const guard=guards.find(a=>same(p,a)),intercept=intercepts.find(a=>Math.max(Math.abs(a.col-p.x),Math.abs(a.row-p.y))<=1)
  // An intercept may use surplus and mobile reserves, not erase another lane.
  // Preserve the actual assigned small squads; an incoming column is not yet a replacement.
  const assigned=defenseRules===2&&!!formationCells?.some(c=>same(p,c))
  const screen=defenseRules===2&&!('lastRegen'in p)&&depth(p.y)<=9&&insideDefense(boundary,{col:p.x,row:p.y},side)
   &&(boundary||assigned)&&!p.assaultMission
   ?Math.min(p.troops,assigned?formation!.squadMin:4):0
  const minimum=Math.max(screen,guard?.troops??0,intercept?Math.min(p.troops,intercept.troops):0,'lastRegen'in p&&standing&&!exhausted?Math.min(2,Math.floor(total*.02)):0)
  if(minimum>0){keep.set(p.id,minimum);if(p.troops<=minimum+1)held.add(p.id)}
 }
 return {defenseRules,guards:guards.filter(p=>p.troops>=2),intercepts,keep,held,threatened:memory.contacts.length>0}
}

/** One decision recalls or deploys one group. Existing and incoming defenders
 * satisfy the same finite requirement, so one raid cannot drain every battalion. */
export function rearSecurityAction(sec:Sector,side:Side,excluded:ReadonlySet<string>,plan:RearSecurityPlan,emergencyOnly=false):PlayerAction|null {
 const g=sec.game,boundary=sec.orders[side].defend,blocked=boundary?defenseBlocked(boundary,side):undefined,reserve=sec.orders[side].reserve
 const available=(p:{id:string;x:number;y:number})=>!excluded.has(p.id)&&!(reserve&&inReserveArea(p,reserve))
 for(const [targets,urgent] of [[plan.intercepts,true],[emergencyOnly?[]:plan.guards,false]] as const)for(const target of targets){
  const near=(p:{x:number;y:number})=>urgent?Math.max(Math.abs(p.x-target.col),Math.abs(p.y-target.row))<=1:same(p,target)
  const approaching=g.columns.filter(p=>p.side===side&&!p.arrived&&near({x:p.tx,y:p.ty}))
  // A far-away column cannot substitute for a local defender. Only a
  // materially closer group may supplement a delayed interception.
  const delayed=!!plan.defenseRules&&urgent&&approaching.length>0&&approaching.every(c=>distance(c,target)>5)
  const closer=(p:{x:number;y:number})=>!delayed||distance(p,target)<=4
  const covering=g.outposts.filter(p=>p.side===side&&p.troops>0&&near(p)).reduce((n,p)=>n+p.troops,0)
   +(delayed?0:approaching.reduce((n,p)=>n+p.troops,0))
  const needed=Math.ceil(target.troops-covering);if(needed<2)continue
  const sources=positions(sec,side).filter(p=>available(p)&&closer(p)&&!p.withdrawalLocked&&!near(p)&&(urgent||!isGroundPositionInContact(g,p)))
   .map(p=>({p,free:Math.floor(p.troops*(isGroundPositionInContact(g,p)?.5:1)-(plan.keep.get(p.id)??0))})).filter(p=>p.free>=2)
   .sort((a,b)=>distance(a.p,target)-distance(b.p,target)||b.free-a.free)
  // A nearby marching group must be recallable even when every ready position
  // is at the front. Retain its original assault mission for resumption later.
  const columns=urgent?g.columns.filter(p=>p.side===side&&!p.arrived&&!p.engagement&&available(p)&&closer(p)&&(!plan.defenseRules||!plan.intercepts.some(t=>Math.max(Math.abs(t.col-p.tx),Math.abs(t.row-p.ty))<=1))&&!near({x:p.tx,y:p.ty})&&p.troops>=2
   &&(p.troops<=Math.max(needed*1.5,8)||!sources.length)).sort((a,b)=>distance(a,target)-distance(b,target)||a.troops-b.troops):[]
  const column=columns.find(c=>!sources.length||distance(c,target)+1<distance(sources[0].p,target))
  if(column){
   const start={col:Math.round(column.x),row:Math.round(column.y)}
   const path=experimental(g)?fieldPath(g.match.mapId,start,target,column.troops,blocked):findPath(g.match.mapId,start,target,blocked)
   if(path?.length){column.path=path;column.pathIndex=path.length>1?1:0;column.tx=target.col;column.ty=target.row
    return {type:'redirect',payload:{columnId:column.id,fromX:column.x,fromY:column.y,toX:target.col,toY:target.row,percentage:100,reason:'rear_interception'}}}
  }
  for(const {p,free} of sources){
   const count=Math.min(needed,free),percentage=count/p.troops*100
   const mission='assaultMission'in p&&p.assaultMission?{...p.assaultMission,troops:Math.min(count,p.assaultMission.troops*count/p.troops)}:undefined
   if(!deployTroops(g,p.x,p.y,target.col,target.row,side,percentage,undefined,count,blocked))continue
   const column=g.columns.at(-1)!
   if(mission)column.assaultMission=mission
   return {type:'deploy',payload:{fromX:p.x,fromY:p.y,toX:target.col,toY:target.row,percentage,reason:urgent?'rear_interception':'rear_screen'}}
  }
 }
 return null
}
