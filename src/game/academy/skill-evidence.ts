import {LESSON_REQUIREMENTS} from './lesson-contract'
import {baseSupplyStatus,hasSupplyRules} from '../../core/mechanics/mechanic1/base-supply'
import {currentContacts,observerSeesCell} from '../../core/mechanics/mechanic1/terrain-experiment'
import {isGroundPositionInContact} from '../../core/mechanics/mechanic1/update'
import type {GameState} from '../../core/mechanics/mechanic1/game-types'
import type {PlayerAction} from '../../core/types'
import {canSideObserveCell} from '../../core/mechanics/mechanic1/update'
import {getMapCell} from '../../core/maps/terrain'
import {curriculumSkill} from './curriculum'
import {subscribeTroopEvents,type TroopEvent} from '../../core/mechanics/mechanic1/troop-events'

interface AssemblyEvidence {
 /** Provenance distinguishes joining separate initial groups from splitting
  * and rejoining one group. Every transfer and casualty comes from the engine. */
 origins:Record<string,Record<string,number>>;formed:Record<string,number>;launches:Record<string,boolean>
 advances:Array<{cohort:Record<string,number>;formedAt:number;departedAt:number;force:number;guarded:boolean;from:{x:number;y:number}}>
 completedAt?:number;departureAt?:number;force?:number;guarded?:boolean;arrivalForce?:number;contactForce?:number
}

export interface SkillEvidence {
 assembly?:AssemblyEvidence
 /** Actual scout cohort follows engine transfers through movement and merging. */
 scoutCohort?:Record<string,number>;scoutInitial?:number;scoutObservedAt?:number;scoutObserverId?:string;reconCompletedAt?:number;reconScoutSurvivors?:number
 scoutParties?:Array<{at:number;initial:number;cohort:Record<string,number>;observedAt?:number;observerId?:string}>

 command?:{issued:boolean;fulfilled:boolean;violations:number}
 highObservation:boolean;difficultTransit:boolean;smallObservationSeconds:number;knownThreatAt?:number;threatAt?:number;initiallyUnknown:boolean;initialOwnSupply:number;totalOwnSupply:number;initialEnemySupply:number;minOwnSupply:number;lastOwnSupply:number;minEnemySupply:number
 everPinned:boolean;incomingThreat:boolean;gunMoved:boolean;initialGun:{x:number;y:number};contactAt?:number;releasedAt?:number;impactAt?:number;scoutAt?:number;assemblyAt?:number;changedRoute:boolean;lostContact:boolean;reacquired:boolean;lastContacts:string[];lostKeys?:string[]

 target:{x:number;y:number};initial:number;initialEnemy:number;observedAt?:number;arrivalAt?:number;targetSeconds:number
 supportedSeconds:number;exposedSeconds:number;coverSeconds:number;reserveSeconds:number;guardSeconds:number;contactSeconds:number
 shots:number;timelyShots:number;withdrawals:number;resumes:number;merges:number;violations:number;opportunities:number
 peakGroup:number;targetForce:number;gunObserved:boolean;orders:number;lastDestination?:string;repeatedOrders:number
}
export function createSkillEvidence(game:GameState,target:{x:number;y:number},kind?:string):SkillEvidence{
 const own=[...game.redBases,...game.outposts.filter(p=>p.side==='red')],enemy=[...game.blueBases,...game.outposts.filter(p=>p.side==='blue')]
 return {...(kind==='skill-13'?{assembly:{origins:Object.fromEntries(own.filter(p=>p.troops>0).map(p=>[p.id,{[p.id]:p.troops}])),formed:{},launches:{},advances:[]}}:{}),highObservation:false,difficultTransit:false,smallObservationSeconds:0,initiallyUnknown:!canSideObserveCell(game,'red',target.x,target.y),initialOwnSupply:baseSupplyStatus(game,'red').open,totalOwnSupply:baseSupplyStatus(game,'red').total,initialEnemySupply:baseSupplyStatus(game,'blue').open,minOwnSupply:baseSupplyStatus(game,'red').open,lastOwnSupply:baseSupplyStatus(game,'red').open,minEnemySupply:baseSupplyStatus(game,'blue').open,everPinned:false,incomingThreat:false,gunMoved:false,initialGun:{x:game.redArt.x,y:game.redArt.y},changedRoute:false,lostContact:false,reacquired:false,lastContacts:[],target,initial:own.reduce((n,p)=>n+p.troops,0),initialEnemy:enemy.reduce((n,p)=>n+p.troops,0),targetSeconds:0,supportedSeconds:0,exposedSeconds:0,coverSeconds:0,reserveSeconds:0,guardSeconds:0,contactSeconds:0,shots:0,timelyShots:0,withdrawals:0,resumes:0,merges:0,violations:0,opportunities:0,peakGroup:0,targetForce:0,gunObserved:false,orders:0,repeatedOrders:0}
}
function transferCohort(cohort:Record<string,number>,event:TroopEvent):void{
 if(event.type==='loss'){
  const own=cohort[event.id]??0;if(own>0)cohort[event.id]=event.before>0?own*Math.max(0,event.after)/event.before:0
 }else{
  const own=cohort[event.fromId]??0
  if(own>0){const moved=Math.min(own,event.sourceBefore>0?own*event.troops/event.sourceBefore:0);cohort[event.fromId]=Math.max(0,own-moved);cohort[event.toId]=(cohort[event.toId]??0)+moved}
 }
}
/** Accounting records actual losses and proportional transfers, so a scout
 * becoming an outpost or joining the main group is not mistaken for a death. */
export function observeSkillTransfers(game:GameState,e:SkillEvidence):()=>void{
 return subscribeTroopEvents(game,event=>{
  if(e.scoutCohort)transferCohort(e.scoutCohort,event)
  for(const party of e.scoutParties??[])transferCohort(party.cohort,event)
  const assembly=e.assembly;if(!assembly)return
  for(const advance of assembly.advances)transferCohort(advance.cohort,event)
  if(event.type==='loss'){
   const source=assembly.origins[event.id];if(source)for(const origin of Object.keys(source))source[origin]*=event.before>0?Math.max(0,event.after)/event.before:0
   return
  }
  const source=assembly.origins[event.fromId];if(!source)return
  const destination=assembly.origins[event.toId]??={}
  for(const [origin,amount] of Object.entries(source)){
   const moved=Math.min(amount,event.sourceBefore>0?amount*event.troops/event.sourceBefore:0)
   source[origin]=Math.max(0,amount-moved);destination[origin]=(destination[origin]??0)+moved
  }
  const distinct=Object.values(destination).filter(n=>n>=1).length
  if(distinct<2)return
  const receiver=game.outposts.find(p=>p.side==='red'&&p.id===event.toId&&p.troops>0)
  if(receiver&&receiver.troops+event.troops>=35)assembly.formed[event.toId]??=game.time
  else if(event.troops>=35&&assembly.formed[event.fromId]!==undefined)assembly.formed[event.toId]=assembly.formed[event.fromId]
  const departing=game.outposts.find(p=>p.side==='red'&&p.id===event.fromId&&p.ready)
  if(departing&&event.troops>=35&&assembly.formed[event.fromId]!==undefined){
   assembly.launches[event.toId]=!isGroundPositionInContact(game,departing)&&Math.hypot(departing.x-e.target.x,departing.y-e.target.y)>2
  }
 })
}
export function survivingScoutTroops(game:GameState,e:SkillEvidence):number{
 const alive=new Map([...game.redBases,...game.outposts.filter(p=>p.side==='red'),...game.columns.filter(p=>p.side==='red'&&!p.arrived)].map(p=>[p.id,p.troops]))
 return Object.entries(e.scoutCohort??{}).reduce((n,[id,troops])=>n+Math.min(troops,alive.get(id)??0),0)
}
/** Capture observation at the engine boundary, before an order can move the
 * observer away. Sampling after orders can miss the very report used by AI. */
export function observeReconnaissance(game:GameState,e:SkillEvidence):void{
 if(e.reconCompletedAt!==undefined)return
 const own=[...game.redBases,...game.outposts.filter(p=>p.side==='red'),...game.columns.filter(p=>p.side==='red'&&!p.arrived)]
 if(e.observedAt===undefined&&canSideObserveCell(game,'red',e.target.x,e.target.y))e.observedAt=game.time
 if(own.filter(p=>p.y>=4&&Math.hypot(p.x-e.target.x,p.y-e.target.y)<=2).reduce((n,p)=>n+p.troops,0)>=12)e.arrivalAt??=game.time
 // A small rear guard is not automatically the reconnaissance party. Follow
 // every actual candidate and select only one that itself observed the goal
 // before passage and is still represented by living troops at that moment.
 for(const party of e.scoutParties??[]){
  const observer=own.find(p=>p.troops<=7&&(party.cohort[p.id]??0)>=1&&observerSeesCell(game,p,e.target.x,e.target.y))
  if(observer){party.observedAt??=game.time;party.observerId??=observer.id}
 }
 const party=e.scoutParties?.filter(p=>p.observedAt!==undefined&&p.at<p.observedAt&&(e.arrivalAt===undefined||p.observedAt<=e.arrivalAt)&&own.reduce((n,o)=>n+Math.min(o.troops,p.cohort[o.id]??0),0)>=1).sort((a,b)=>a.observedAt!-b.observedAt!||a.at-b.at)[0]
 if(party){e.scoutAt=party.at;e.scoutInitial=party.initial;e.scoutCohort={...party.cohort};e.scoutObservedAt=party.observedAt;e.scoutObserverId=party.observerId}
 const scout=own.find(p=>p.troops<=7&&(e.scoutCohort?.[p.id]??0)>=1&&observerSeesCell(game,p,e.target.x,e.target.y))
 if(scout&&e.scoutAt!==undefined){e.scoutObservedAt??=game.time;e.scoutObserverId??=scout.id}
 const alive=survivingScoutTroops(game,e)
 if(e.reconCompletedAt===undefined&&e.scoutAt!==undefined&&e.scoutObservedAt!==undefined&&e.arrivalAt!==undefined&&e.scoutAt<e.scoutObservedAt&&e.scoutObservedAt<=e.arrivalAt&&alive>=1){e.reconCompletedAt=e.arrivalAt;e.reconScoutSurvivors=alive}
}
/** Evaluation may see hidden state, unlike the controller. It measures actual
 * world outcomes and records opportunity; issuing an order is not achievement. */
export function observeSkill(game:GameState,e:SkillEvidence,orders:PlayerAction[],kind:string,dt=.05):void{
 const skill=curriculumSkill(kind);if(!skill)return
 const own=[...game.redBases,...game.outposts.filter(p=>p.side==='red'),...game.columns.filter(p=>p.side==='red'&&!p.arrived)]
 const deployed=own.filter(p=>p.y>=4),enemy=[...game.blueBases,...game.outposts.filter(p=>p.side==='blue'),...game.columns.filter(p=>p.side==='blue'&&!p.arrived)]
 const dist=(a:{x:number;y:number},b:{x:number;y:number})=>Math.hypot(a.x-b.x,a.y-b.y)
 if(dt>0){
 const at=deployed.filter(p=>dist(p,e.target)<=2),force=at.reduce((n,p)=>n+p.troops,0)
 e.targetForce=force;e.peakGroup=Math.max(e.peakGroup,...deployed.map(p=>p.troops),0)
 if(canSideObserveCell(game,'red',e.target.x,e.target.y))e.observedAt??=game.time
 if(force>=12){e.arrivalAt??=game.time;e.targetSeconds+=dt}
 const assembly=e.assembly
 if(assembly&&assembly.completedAt===undefined){
  for(const advance of assembly.advances){
   if(!advance.guarded||game.time<=advance.departedAt)continue
   const arrived=own.filter(p=>dist(p,e.target)<=2&&dist(p,e.target)<dist(advance.from,e.target)-.25)
    .reduce((n,p)=>n+Math.min(p.troops,advance.cohort[p.id]??0),0)
   // The decisive action may begin against a screen before the objective.
   // Count only this assembled contingent after a full cell of progress toward
   // its goal, using the same contact predicate that actually stops the engine.
   const contact=own.filter(p=>('ready'in p||'lastRegen'in p)&&dist(p,e.target)<=dist(advance.from,e.target)-1&&isGroundPositionInContact(game,p))
    .reduce((n,p)=>n+Math.min(p.troops,advance.cohort[p.id]??0),0)
   if(arrived>=12||contact>=12){assembly.completedAt=game.time;assembly.departureAt=advance.departedAt;assembly.force=advance.force;assembly.guarded=advance.guarded;assembly.arrivalForce=arrived;assembly.contactForce=contact;break}
  }
 }
 // The scout itself must see the objective before the main body enters.
 // A report from an unrelated guard cannot substitute for reconnaissance.
 if(['skill-01','skill-08','skill-18'].includes(kind))observeReconnaissance(game,e)
 const scout=own.find(p=>p.troops<=7&&(e.scoutCohort?.[p.id]??0)>=1&&observerSeesCell(game,p,e.target.x,e.target.y))
 if(scout&&e.scoutAt!==undefined){e.scoutObservedAt??=game.time;e.scoutObserverId??=scout.id}
 const scoutAlive=survivingScoutTroops(game,e)
 if(e.reconCompletedAt===undefined&&e.scoutAt!==undefined&&e.scoutObservedAt!==undefined&&e.arrivalAt!==undefined&&e.scoutAt<e.scoutObservedAt&&e.scoutObservedAt<=e.arrivalAt&&scoutAlive>=1){e.reconCompletedAt=e.arrivalAt;e.reconScoutSurvivors=scoutAlive}
 if(at.length>=2||force>=35)e.supportedSeconds+=dt
 if(deployed.some(p=>p.troops>=12&&enemy.filter(q=>dist(q,p)<=2).reduce((n,q)=>n+q.troops,0)>own.filter(q=>dist(q,p)<=3).reduce((n,q)=>n+q.troops,0)))e.exposedSeconds+=dt
 if(deployed.some(p=>getMapCell(game.match.mapId,Math.round(p.x),Math.round(p.y)).layers.cover!=='none'))e.coverSeconds+=dt
 if(own.filter(p=>p.y<=4).reduce((n,p)=>n+p.troops,0)>=12)e.reserveSeconds+=dt
 if(own.some(p=>dist(p,game.redArt)<=3&&p.troops>=8))e.guardSeconds+=dt
 if(enemy.some(p=>dist(p,game.redArt)<=5)){e.contactSeconds+=dt;e.opportunities++}
 const contacts=currentContacts(game,'red'),keys=contacts.map(c=>c.key)
 for(const contact of contacts){const observer=own.find(p=>p.id===contact.observerId);if(!observer)continue
  const cell=getMapCell(game.match.mapId,Math.round(observer.x),Math.round(observer.y))
  if(cell.elevationM>getMapCell(game.match.mapId,contact.x,contact.y).elevationM)e.highObservation=true
  if(observer.troops<=7&&cell.layers.cover!=='none')e.smallObservationSeconds+=dt
  if(dist(contact,game.redArt)<=7)e.knownThreatAt??=game.time
 }
 if(enemy.some(p=>dist(p,game.redArt)<=5))e.threatAt??=game.time
 if(game.columns.some(p=>p.side==='red'&&!p.arrived&&getMapCell(game.match.mapId,Math.round(p.x),Math.round(p.y)).layers.surface!=='firm'))e.difficultTransit=true
 if(contacts.length)e.opportunities++
 const lost=e.lastContacts.filter(k=>!keys.includes(k));if(lost.length){e.lostContact=true;e.lostKeys=[...new Set([...(e.lostKeys??[]),...lost])]}
 if(e.lostContact&&keys.some(k=>e.lostKeys?.includes(k)))e.reacquired=true
 if(keys.length)e.lastContacts=keys
 e.gunObserved ||= contacts.some(c=>c.kind==='artillery')
 e.everPinned ||= game.redArt.suppressed
 e.incomingThreat ||= game.projectiles.some(p=>p.side==='blue'&&!p.arrived&&dist({x:p.tx,y:p.ty},game.redArt)<2)
 e.gunMoved ||= dist(e.initialGun,game.redArt)>1
 const engaged=game.outposts.some(p=>p.side==='red'&&isGroundPositionInContact(game,p))
 if(engaged)e.contactAt??=game.time
 if(e.contactAt!==undefined&&!engaged)e.releasedAt??=game.time
 if((game.stats.artillery?.red.effectiveShots??0)>0)e.impactAt??=game.time
 if(e.peakGroup>=35)e.assemblyAt??=game.time
 if(hasSupplyRules(game)&&skill.direction===11){e.lastOwnSupply=baseSupplyStatus(game,'red').open;e.minOwnSupply=Math.min(e.minOwnSupply,e.lastOwnSupply);e.minEnemySupply=Math.min(e.minEnemySupply,baseSupplyStatus(game,'blue').open)}
 }
 for(const a of orders){e.orders++
  if(a.type==='artillery'){e.shots++;if(canSideObserveCell(game,'red',Number(a.payload.toX),Number(a.payload.toY)))e.timelyShots++}
  if(a.type==='deploy'){
   const p=a.payload
   if(kind==='skill-13'&&e.assembly){
    const assembly=e.assembly,column=game.columns.find(c=>c.side==='red'&&!c.arrived&&c.troops>=35&&c.x===Number(p.fromX)&&c.y===Number(p.fromY)&&c.tx===Number(p.toX)&&c.ty===Number(p.toY))
    if(column&&assembly.launches[column.id]&&assembly.formed[column.id]!==undefined&&!assembly.advances.some(a=>a.cohort[column.id]!==undefined)&&dist({x:column.tx,y:column.ty},e.target)<dist(column,e.target)){
     const retained=[...game.redBases,...game.outposts.filter(o=>o.side==='red'&&o.ready)]
     assembly.advances.push({cohort:{[column.id]:column.troops},formedAt:assembly.formed[column.id],departedAt:game.time,force:column.troops,guarded:retained.some(o=>dist(o,game.redArt)<=3&&o.troops>=8),from:{x:column.x,y:column.y}})
    }
   }
   if(['skill-01','skill-08','skill-18'].includes(kind)&&e.arrivalAt===undefined){
    // The command is already executed. Register its actual small column, never
    // an intended percentage or a fabricated group that failed to deploy.
    const scout=game.columns.find(c=>c.side==='red'&&!c.arrived&&c.troops>=1&&c.troops<=7&&c.x===Number(p.fromX)&&c.y===Number(p.fromY)&&c.tx===Number(p.toX)&&c.ty===Number(p.toY)&&dist(c,e.target)>dist({x:c.tx,y:c.ty},e.target))
    if(scout&&!(e.scoutParties??[]).some(p=>(p.cohort[scout.id]??0)>=1)){
     (e.scoutParties??=[]).push({at:game.time,initial:scout.troops,cohort:{[scout.id]:scout.troops}})
     if(e.scoutInitial===undefined){e.scoutAt=game.time;e.scoutInitial=scout.troops;e.scoutCohort={[scout.id]:scout.troops}}
    }
   }else if(!['skill-01','skill-08','skill-18'].includes(kind)&&Number(p.percentage)<=25)e.scoutAt??=game.time
   if(e.lastDestination&&e.lastDestination!==`${p.fromX},${p.fromY}:${p.toX},${p.toY}`&&e.opportunities>0)e.changedRoute=true;if(Number(p.toY)<Number(p.fromY))e.withdrawals++;else e.resumes++
   const key=`${p.fromX},${p.fromY}:${p.toX},${p.toY}`;if(key===e.lastDestination)e.repeatedOrders++;e.lastDestination=key
   if(own.some(o=>o.x===p.toX&&o.y===p.toY))e.merges++
   if(Number(p.percentage)>100||Number(p.percentage)<=0)e.violations++
  }
 }
}
export function skillAchievement(kind:string,e:SkillEvidence,game:GameState): {score:number;opportunity:boolean;fulfilled:boolean;facts:Record<string,number>;checks:Array<{label:string;met:boolean}>}{
 const n=Number(kind.slice(6)),time=Math.max(1,game.time),clamp=(n:number)=>Math.max(0,Math.min(1,n))
 const survival=clamp(1-game.stats.casualties.red/Math.max(1,e.initial)),safe=game.redArt.hp>0&&game.redArt.neutralizedBy===null
 const prior=Number(e.observedAt!==undefined&&(e.arrivalAt===undefined||e.observedAt<=e.arrivalAt)),support=clamp(e.supportedSeconds/8),cover=clamp(e.coverSeconds/8),reserve=clamp(e.reserveSeconds/time),guard=clamp(e.guardSeconds/time)
 const enemyGone=game.phase==='ended'&&game.winner==='red'&&['captured','destroyed'].includes(game.endReason??'')
 const progressed=e.targetForce>=12&&e.arrivalAt!==undefined,passage=e.arrivalAt!==undefined,scoutSurvivors=survivingScoutTroops(game,e),scoutPreserved=e.reconCompletedAt!==undefined&&e.scoutAt!==undefined&&e.scoutObservedAt!==undefined&&e.arrivalAt!==undefined&&e.scoutAt<e.scoutObservedAt&&e.scoutObservedAt<=e.arrivalAt&&(e.reconScoutSurvivors??0)>=1,shot=(game.stats.artillery?.red.effectiveShots??0)>0
 const afterImpact=e.impactAt!==undefined&&e.arrivalAt!==undefined&&e.arrivalAt>e.impactAt
 const safeAdvance=progressed&&e.exposedSeconds<time*.2&&survival>=.65
 const sequence=e.scoutAt!==undefined&&e.observedAt!==undefined&&e.assemblyAt!==undefined&&e.arrivalAt!==undefined&&e.scoutAt<e.observedAt&&e.observedAt<=e.arrivalAt&&e.assemblyAt<=e.arrivalAt
 const goals:Record<number,boolean>={
  1:e.initiallyUnknown&&prior===1&&passage&&scoutPreserved,2:e.knownThreatAt!==undefined&&e.threatAt!==undefined&&e.knownThreatAt<e.threatAt&&guard>.5,3:e.gunObserved&&survival>=.8,4:e.smallObservationSeconds>=5&&survival>=.9,
  5:e.lostContact&&e.reacquired,6:safeAdvance&&support>.5,7:e.contactSeconds>0&&guard>.5&&safeAdvance,8:e.initiallyUnknown&&prior===1&&passage,
  9:safeAdvance&&cover>.5,10:progressed&&e.highObservation,11:safeAdvance&&e.difficultTransit,12:e.changedRoute&&safeAdvance,
  13:e.assembly?.completedAt!==undefined&&e.assembly.guarded===true,14:support>.75&&safeAdvance,15:progressed&&guard>.75&&reserve>.75,16:e.merges>0&&e.peakGroup>=25&&survival>=.8,
  17:safeAdvance,18:sequence&&safeAdvance,19:afterImpact&&shot&&safeAdvance,20:e.contactAt!==undefined&&e.releasedAt!==undefined&&e.arrivalAt!==undefined&&e.arrivalAt>e.releasedAt,
  21:e.targetSeconds>=8&&e.targetForce>=12,22:e.contactSeconds>0&&guard>.5&&safe,23:e.contactSeconds>0&&safe&&e.contactSeconds<time*.5,24:e.targetSeconds>=12&&guard>.5,
  25:e.contactAt!==undefined&&e.releasedAt!==undefined&&progressed&&guard>.5,26:shot&&e.opportunities>0&&survival>=.8,27:e.contactAt!==undefined&&afterImpact&&e.releasedAt!==undefined,28:shot&&e.timelyShots===e.shots&&e.shots>0,29:afterImpact&&safeAdvance,
  30:e.incomingThreat&&e.gunMoved&&game.redArt.hp>=6,31:(e.incomingThreat||e.contactSeconds>0)&&e.gunMoved&&game.redArt.hp>=6,32:e.everPinned&&!game.redArt.suppressed&&e.gunMoved,33:e.gunMoved&&guard>.6,
  34:e.contactAt!==undefined&&e.withdrawals>0&&e.releasedAt!==undefined&&survival>=.65,35:e.withdrawals>0&&cover>.5&&survival>=.75,36:e.withdrawals>0&&e.resumes>0&&progressed,
  37:reserve>.85&&progressed,38:e.contactAt!==undefined&&support>.7&&progressed,39:e.opportunities>0&&guard>.7&&support>.5,
  40:hasSupplyRules(game)&&e.contactSeconds>0&&e.minOwnSupply>=e.initialOwnSupply&&survival>=.8,41:hasSupplyRules(game)&&e.minOwnSupply<e.totalOwnSupply&&e.lastOwnSupply>e.minOwnSupply,42:hasSupplyRules(game)&&e.minEnemySupply<e.initialEnemySupply&&survival>=.7,
  43:progressed&&reserve>.5,44:e.targetSeconds>=10&&guard>.5,45:e.withdrawals>0&&e.releasedAt!==undefined&&survival>=.65,46:reserve>.95&&guard>.6,
  47:e.changedRoute&&safeAdvance,48:e.changedRoute&&safeAdvance,49:e.repeatedOrders===0&&progressed,50:e.contactAt!==undefined&&e.withdrawals>0&&survival>=.75,
  51:enemyGone,52:e.contactSeconds>0&&enemyGone&&safe,53:enemyGone,
 }
 const opportunity=[30,31].includes(n)?e.incomingThreat||e.contactSeconds>0:n===32?e.everPinned:[7,23,33,34,38,40,41,45,50,52].includes(n)?e.contactSeconds>0||e.contactAt!==undefined:e.opportunities>0||[1,8,9,10,11,13,14,15,16,37,43,44,46,49].includes(n)
 const fulfilled=!!goals[n]&&(!(n>=43&&n<=46)||!!e.command?.issued&&e.command.fulfilled&&!e.command.violations)&&safe&&!e.violations&&opportunity
 const checks=[{label:LESSON_REQUIREMENTS[kind],met:!!goals[n]},
 ...(n===1?[{label:'Цель изначально не наблюдалась',met:e.initiallyUnknown},{label:'Отправлена разведгруппа из 1–7 бойцов',met:e.scoutAt!==undefined},{label:'Разведчик сам увидел цель до подхода основных сил',met:e.scoutObservedAt!==undefined&&(e.arrivalAt===undefined||e.scoutObservedAt<=e.arrivalAt)},{label:'К цели подошли не менее 12 бойцов, разведчик дожил до их подхода',met:scoutPreserved}]:[]),
 {label:[30,31].includes(n)?'Был входящий снаряд у орудия или наземный противник в радиусе 5 клеток':n===32?'Орудие было подавлено':[7,23,33,34,38,40,41,45,50,52].includes(n)?'Возник наземный контакт или противник подошёл на 5 клеток к орудию':[1,8,9,10,11,13,14,15,16,37,43,44,46,49].includes(n)?'Упражнение допускает проверку без контакта с противником':'Был наблюдаемый противник либо наземная угроза в радиусе 5 клеток от орудия',met:opportunity},
 {label:'Своё орудие сохранено',met:safe},{label:'Приказы не нарушают ограничений упражнения',met:!e.violations&&(!(n>=43&&n<=46)||!!e.command?.issued&&e.command.fulfilled&&!e.command.violations)}]
 return {checks,score:fulfilled?100:0,opportunity,fulfilled,facts:{fulfilled:Number(fulfilled),assemblyCompletedAt:e.assembly?.completedAt??-1,assemblyDepartureAt:e.assembly?.departureAt??-1,assembledForce:e.assembly?.force??0,assemblyGuardPreserved:Number(e.assembly?.guarded===true),assemblyArrivalForce:e.assembly?.arrivalForce??0,assemblyContactForce:e.assembly?.contactForce??0,scoutSurvivors,scoutSurvivorsAtPassage:e.reconScoutSurvivors??0,reconCompletedAt:e.reconCompletedAt??-1,scoutObservedAt:e.scoutObservedAt??-1,scoutInitial:e.scoutInitial??0,targetForce:e.targetForce,heldSeconds:e.targetSeconds,supportedSeconds:e.supportedSeconds,exposedSeconds:e.exposedSeconds,observedBeforeAdvance:prior,gunObserved:Number(e.gunObserved),guardSeconds:e.guardSeconds,reserveSeconds:e.reserveSeconds,coverSeconds:e.coverSeconds,timelyShots:e.timelyShots,violations:e.violations,opportunities:e.opportunities}}
}
