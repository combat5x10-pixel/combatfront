import type {GameState,Base,Outpost} from './game-types'
import {resolveField} from '../../../game/tactics/domain'
import type {BotControl,BotCtx} from './bot'
import type {PlayerAction} from '../../types'
import {canSideObserveCell,isGroundPositionInContact} from './update'
import {getMapCell,getDirectDamageTakenMultiplier,getCellMovementMultiplier,getConstructionTimeMultiplier,hasLineOfSight} from '../../maps/terrain'
import {troopsToTier} from './unit-tier'
import {curriculumSkill} from '../../../game/academy/curriculum'
import {fieldPath,observerSeesCell,pathSeconds} from './terrain-experiment'
import {CONFIG} from './config'
import {tacticalApproach} from '../../../game/brigade/tactical-approach'

type Position=Base|Outpost
type Enemy={id:string;x:number;y:number;troops:number}
export interface AcademyAssembly {
 goal:{x:number;y:number};rally:{x:number;y:number;id:string};required:number
 phase:'gathering'|'advancing'|'done'|'aborted';cohorts:Array<{id:string;troops:number}>
 mainId?:string;deadline:number;keepers?:Record<string,number>
}
export interface AcademyDecisionMemory {assembly?:AcademyAssembly;applied?:Record<string,number>;lastContact?:{x:number;y:number;at:number};lastFire?:number;lastOrder?:{x:number;y:number;at:number};scoutId?:string;scoutHome?:{x:number;y:number};reconReport?:{x:number;y:number;at:number};reconAdvance?:{x:number;y:number;id?:string;phase:'moving'|'done'|'aborted'};heldSince?:number;reason?:string;skill?:string}

/** One optional formation owns its rally and already dispatched reinforcements
 * until it really assembles or safely aborts. It never reserves a second army. */
function assemble(state:GameState,bot:BotCtx,enemies:Enemy[],control:BotControl,objective:{x:number;y:number},variant:number,
 deploy:(p:Position,x:number,y:number,percent:number)=>PlayerAction|null):PlayerAction|null|undefined{
 const side=control.side??'red',mem=bot.academy??={},same=(a:{x:number;y:number},b:{x:number;y:number})=>a.x===b.x&&a.y===b.y
 const own=[...(side==='red'?state.redBases:state.blueBases),...state.outposts.filter(p=>p.side===side&&p.troops>0)]
 const available=(p:Position)=>!control.allowedSourceIds||control.allowedSourceIds.has(p.id)
 const keep=(p:Position)=>Math.max(control.sourceKeep?.get(p.id)??0,mem.assembly?.keepers?.[p.id]??0,'lastRegen'in p?Math.ceil(p.troops*resolveField(control.tuning!,'reservePercent',control.conditionalBranch)/100):0)
 const free=(p:Position)=>Math.max(0,Math.floor(p.troops-keep(p)))
 const usable=(p:Position)=>available(p)&&(!('ready'in p)||p.ready)&&!p.withdrawalLocked&&!isGroundPositionInContact(state,p)
 const threat=(p:{x:number;y:number})=>enemies.some(e=>Math.max(Math.abs(e.x-p.x),Math.abs(e.y-p.y))<=2)
 const path=(p:Position,to:{x:number;y:number},troops:number)=>fieldPath(state.match.mapId,{col:p.x,row:p.y},{col:to.x,row:to.y},troops,control.forbiddenCells)
 let plan=mem.assembly
 if(plan&&control.objective&&!same(plan.goal,control.objective)){plan=undefined;delete mem.assembly}
 if(control.holdPosition||control.priorityOrder||control.ordersFirst){if(plan)plan.phase='aborted';return undefined}
 if(!plan){
  const rally=own.filter(p=>usable(p)&&(side==='red'?p.y:19-p.y)>=5&&!same(p,objective)&&!threat(p)&&free(p)>=8)
   .sort((a,b)=>free(b)-free(a)||Math.hypot(a.x-objective.x,a.y-objective.y)-Math.hypot(b.x-objective.x,b.y-objective.y))[0]
  if(!rally)return undefined
  const donors=own.filter(p=>p.id!==rally.id&&usable(p)&&free(p)>0&&path(p,rally,free(p)))
  const required=35+5*variant,total=free(rally)+donors.reduce((n,p)=>n+free(p),0)
  const eta=Math.max(0,...donors.map(p=>pathSeconds(state.match.mapId,path(p,rally,free(p))!,free(p))))
  plan=mem.assembly={goal:{...objective},rally:{x:rally.x,y:rally.y,id:rally.id},required,cohorts:[],phase:total>=required?'gathering':'aborted',keepers:Object.fromEntries(own.map(p=>[p.id,keep(p)])),deadline:state.time+Math.max(12,eta+CONFIG.buildTime+donors.length*control.tuning!.decisionMs/500+4)}
 }
 if(plan.phase==='done'||plan.phase==='aborted')return undefined
 const abort=()=>{plan!.phase='aborted';return undefined}
 if(state.time>plan.deadline)return abort()
 const locate=(id:string)=>own.find(p=>p.id===id||p.id===`${id}:outpost`)
 const moving=(id:string)=>state.columns.find(p=>p.side===side&&p.id===id&&!p.arrived&&p.troops>0)
 const send=(source:Position,to:{x:number;y:number},amount:number)=>{
  const count=Math.min(free(source),Math.floor(amount));if(count<1||!usable(source)||same(source,to)||!path(source,to,count))return null
  const percent=count>=source.troops?100:Math.min(Math.ceil(count/source.troops*100-1e-8),Math.floor((source.troops-keep(source))/source.troops*100+1e-8))
  const action=deploy(source,to.x,to.y,percent)
  if(action){mem.lastOrder={...to,at:state.time};(mem.applied??={})['skill-13']=state.time;mem.skill='skill-13';mem.reason='Собрать ударную группу';bot.decision={at:state.time,alternatives:1,score:count,reason:mem.reason}}
  return action
 }
 if(plan.phase==='advancing'){
  const column=plan.mainId&&moving(plan.mainId),main=plan.mainId&&locate(plan.mainId)
  const force=column||main
  if(force&&Math.hypot(force.x-plan.goal.x,force.y-plan.goal.y)<=2){plan.phase='done';return undefined}
  if(column)return null
  if(!main||free(main)<plan.required||!available(main)||main.withdrawalLocked||isGroundPositionInContact(state,main))return abort()
  if('ready'in main&&!main.ready)return null
  const action=send(main,plan.goal,plan.required)
  if(action){plan.mainId=state.columns.at(-1)!.id;return action}
  return abort()
 }
 const rally=locate(plan.rally.id)
 if(!rally||!same(rally,plan.rally)||!available(rally)||threat(rally)||rally.withdrawalLocked||isGroundPositionInContact(state,rally))return abort()
 // Arrival and losses are read from the engine. A missing column is never
 // counted as a successful merge; only the current rally's real troops count.
 plan.cohorts=plan.cohorts.filter(c=>{
  const column=moving(c.id),post=locate(c.id)
  if(column){c.troops=column.troops;return true}
  if(post&&!same(post,plan!.rally)){c.troops=Math.min(c.troops,post.troops);return true}
  return false
 })
 for(const cohort of plan.cohorts){
  const post=locate(cohort.id);if(!post)continue
  if(!usable(post)){if('ready'in post&&!post.ready)continue;return abort()}
  const action=send(post,plan.rally,cohort.troops)
  if(action){const column=state.columns.at(-1)!;cohort.id=column.id;cohort.troops=column.troops;return action}
  return abort()
 }
 if(free(rally)>=plan.required&&(!('ready'in rally)||rally.ready)){
  const action=send(rally,plan.goal,plan.required)
  if(action){plan.phase='advancing';plan.mainId=state.columns.at(-1)!.id;return action}
  return abort()
 }
 const assigned=plan.cohorts.reduce((n,p)=>n+p.troops,0),need=Math.max(0,plan.required-free(rally)-assigned)
 const donors=own.filter(p=>p.id!==rally.id&&usable(p)&&free(p)>0&&!plan!.cohorts.some(c=>c.id===p.id||`${c.id}:outpost`===p.id)&&path(p,plan!.rally,free(p)))
  .sort((a,b)=>Math.hypot(a.x-rally.x,a.y-rally.y)-Math.hypot(b.x-rally.x,b.y-rally.y)||free(b)-free(a))
 if(free(rally)+assigned+donors.reduce((n,p)=>n+free(p),0)<plan.required)return abort()
 if(need>0)for(const donor of donors){
  const action=send(donor,plan.rally,Math.min(need,free(donor)))
  if(action){const column=state.columns.at(-1)!;plan.cohorts.push({id:column.id,troops:column.troops});return action}
 }
 return assigned>0?null:abort()
}
/** Conditional policies are proposed by the Academy and installed only after
 * paired verification. Inputs contain own units and observed enemies only.
 * The caller retains its one-order clock, engine validation and brigade limits. */
export function academyDecision(state:GameState,bot:BotCtx,enemies:Enemy[],control:BotControl,
 deploy:(p:Position,x:number,y:number,percent:number,blocked?:ReadonlySet<string>)=>PlayerAction|null,
 fire:(x:number,y:number)=>PlayerAction|null):PlayerAction|null|undefined{
 const learned=control.tuning?.academySkills;if(!learned||!Object.keys(learned).length)return undefined
 const side=control.side??'red',depth=(y:number)=>side==='red'?y:19-y,row=depth
 const own=[...(side==='red'?state.redBases:state.blueBases),...state.outposts.filter(p=>p.side===side&&p.ready&&p.troops>0)]
 const available=own.filter(p=>!control.allowedSourceIds||control.allowedSourceIds.has(p.id))
 const gun=side==='red'?state.redArt:state.blueArt,mem=bot.academy??={}
 const distance=(a:{x:number;y:number},b:{x:number;y:number})=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y)
 const pressure=(p:{x:number;y:number})=>enemies.filter(e=>distance(e,p)<=3).reduce((n,e)=>n+e.troops,0)
 const support=(p:{x:number;y:number})=>own.filter(e=>distance(e,p)<=3).reduce((n,e)=>n+e.troops,0)
 const near=enemies.slice().sort((a,b)=>distance(a,gun)-distance(b,gun))[0]
 const contact=near&&distance(near,gun)<=5
 if(enemies.length)mem.lastContact={x:enemies[0].x,y:enemies[0].y,at:state.time}
 const objective=control.objective??{x:near?.x??4,y:row(16)}
 // Order of policy evaluation is deterministic; critical response precedes
 // optional reconnaissance and attacks, never privileged over an explicit order.
 const entries=Object.entries(learned).filter(([id,v])=>curriculumSkill(id)&&Number.isInteger(v)&&v!>=1&&v!<=3)
 entries.sort(([a],[b])=>{const priority=(id:string)=>contact&&['skill-07','skill-23','skill-32','skill-52'].includes(id)?-100:mem.applied?.[id]??-1;return priority(a)-priority(b)||a.localeCompare(b)})
 for(const [id,variant] of entries.slice(0,8)){
  const n=Number(id.slice(6)),v=variant!,skill=curriculumSkill(id)!,reserve=Math.max(6,resolveField(control.tuning!,'reservePercent',control.conditionalBranch)/2)
  if(n===13){const action=assemble(state,bot,enemies,control,objective,v,deploy);if(action!==undefined)return action;continue}
  let target={...objective},small=false,retreat=false,merge=false,wait=false,active=true,mainAdvance=false,reason=skill.title,selectedSource:string|undefined
  const strongest=available.slice().sort((a,b)=>b.troops-a.troops)[0];if(!strongest)continue
  const fronts=available.filter(p=>depth(p.y)>=5),front=fronts.slice().sort((a,b)=>depth(b.y)-depth(a.y))[0]??strongest
  const incoming=state.columns.filter(c=>c.side===side&&!c.arrived&&distance(c,front)<=6)
  const thin=fronts.slice().sort((a,b)=>a.troops-b.troops)[0]
  const recentlyFired=mem.lastFire!==undefined&&state.time-mem.lastFire<5+v
  const losing=pressure(front)>support(front)*(1+.15*v)
  switch(n){
   case 1: case 8: small=true;target={...objective};active=!canSideObserveCell(state,side,target.x,target.y);break
   case 2: case 22: target={x:near?.x??(gun.x<5?1:8),y:row(5)};active=!own.some(p=>distance(p,target)<2&&p.troops>=6);break
   case 3: small=true;target={x:strongest.x<5?1:8,y:row(Math.min(18,depth(front.y)+4))};break
   case 4: small=true;retreat=pressure(front)>7;target=retreat?{x:front.x,y:row(Math.max(4,depth(front.y)-2))}:{x:front.x,y:front.y};active=front.troops<=8&&retreat;break
   case 5: small=true;active=!!mem.lastContact&&state.time-mem.lastContact.at>2;target=mem.lastContact??target;break
   case 6: wait=losing&&incoming.length>0;active=losing;merge=true;target={x:front.x,y:row(Math.max(4,depth(front.y)-1))};break
   case 7: case 23: case 32: case 52: active=!!contact;target=near?{x:Math.round((near.x+gun.x)/2),y:Math.round((near.y+gun.y)/2)}:target;break
   case 9: case 10: case 11: break // Terrain utility below, applied to reachable next stages.
   case 12: case 48: active=!!near;target={x:near&&near.x<5?8:1,y:row(Math.min(16,depth(front.y)+2))};break
   case 16: merge=true;target={x:strongest.x,y:strongest.y};active=available.length>1&&!!thin&&thin.troops<12;break
   case 14: wait=incoming.length>0&&incoming.reduce((s,p)=>s+p.troops,0)>front.troops*.4;active=wait;break
   case 15: case 24: target=thin??target;active=!!thin&&pressure(thin)>thin.troops;merge=true;break
   case 17: case 18: target=n===18?{...objective}:{x:near&&near.x<5?8:1,y:row(Math.min(17,depth(front.y)+4))};small=n===18&&!canSideObserveCell(state,side,target.x,target.y);break
   case 19: case 29: wait=!!near&&!recentlyFired&&losing;active=!!near;if(recentlyFired)target={x:near!.x,y:row(Math.min(18,depth(near!.y)+1))};break
   case 20: active=depth(front.y)>5&&!isGroundPositionInContact(state,front);break
   case 21: target={...objective};merge=true;active=own.some(p=>distance(p,target)<=1)&&!own.some(p=>distance(p,target)<=1&&p.troops>=40);break
   case 25: active=!!near&&!losing&&state.time>(mem.heldSince??0)+2;target=near??target;break
   case 26: case 27: case 28: {
    if(control.holdFire)continue
    const targets=enemies.filter(e=>canSideObserveCell(state,side,Math.round(e.x),Math.round(e.y))&&bot.artillery.targets.some(t=>t.key===`force:${e.id.replace(/:outpost$/,'')}`&&state.time-t.seenAt>=1))
    targets.sort((a,b)=>n===27?distance(a,front)-distance(b,front):n===26?distance(a,gun)-distance(b,gun)||b.troops-a.troops:b.troops-a.troops)
    const t=targets[0];if(!t)continue
    const action=fire(Math.round(t.x),Math.round(t.y));if(action){mem.lastFire=state.time;mem.skill=id;mem.reason=reason;(mem.applied??={})[id]=state.time;return action}continue
   }
   case 30: case 31: continue // Existing safety executor moves the gun before this hook.
   case 33: target={x:Math.round(gun.x),y:row(2)};active=!own.some(p=>distance(p,gun)<=2&&p.troops>=reserve);merge=true;break
   case 34: case 35: retreat=true;active=losing&&front.troops>=8&&!front.withdrawalLocked;target={x:front.x,y:row(Math.max(3,depth(front.y)-3))};break
   case 36: active=front.troops>=20&&!losing&&depth(front.y)<10;break
   case 37: active=strongest.troops<reserve*2;wait=active;break
   case 38: active=!!near&&support(front)<pressure(front)*1.5;target=front;merge=true;break
   case 39: active=!!near;target={x:Math.round(near?.x??4),y:row(Math.max(3,depth(front.y)-2))};break
   case 40: case 41: active=!!near&&depth(near.y)<5;target={x:Math.round(near?.x??4),y:row(3)};break
   case 42: target={x:strongest.x<5?1:8,y:row(16)};active=!losing;break
   case 43: case 44: case 45: case 46: continue // Hard commander constraints remain authoritative in the executor.
   case 47: active=!!mem.lastOrder&&canSideObserveCell(state,side,mem.lastOrder.x,mem.lastOrder.y)&&pressure(mem.lastOrder)===0;target=objective;break
   case 49: active=!!mem.lastOrder&&state.time-mem.lastOrder.at<8;target={x:front.x<5?8:1,y:row(Math.min(16,depth(front.y)+2))};break
   case 50: active=losing&&!incoming.length;retreat=active;target={x:front.x,y:row(Math.max(3,depth(front.y)-2))};break
   case 51: case 53: active=!losing;target=objective;break
   default: active=false
  }
  if([1,8,18].includes(n)){
   const visible=canSideObserveCell(state,side,objective.x,objective.y)
   const trackedObserver=[...state.columns.filter(p=>!p.arrived),...state.outposts].find(p=>p.side===side&&(p.id===mem.scoutId||p.id===`${mem.scoutId}:outpost`)&&p.troops>0)
   if(visible&&(n!==1||!mem.scoutId||trackedObserver&&trackedObserver.troops<=7&&observerSeesCell(state,trackedObserver,objective.x,objective.y)))mem.reconReport={...objective,at:state.time}
   const reported=mem.reconReport&&mem.reconReport.x===objective.x&&mem.reconReport.y===objective.y&&state.time-mem.reconReport.at<=20
   const advance=mem.reconAdvance?.x===objective.x&&mem.reconAdvance.y===objective.y?mem.reconAdvance:undefined
   if(reported||advance){
    const observer=state.outposts.find(p=>p.side===side&&(p.id===mem.scoutId||p.id===`${mem.scoutId}:outpost`)&&p.ready&&p.troops>0)
    // Keep observation during passage, then recover the party toward its
    // departure area. Contact or depletion can require an earlier withdrawal.
    if(observer&&(advance?.phase==='done'||observer.troops<=2||isGroundPositionInContact(state,observer))&&mem.scoutHome&&available.some(p=>p.id===observer.id)&&!observer.withdrawalLocked&&distance(observer,mem.scoutHome)>2){
     active=true;small=true;retreat=true;selectedSource=observer.id;target={...mem.scoutHome}
    }else{
     // A reconnaissance order has a second phase: use its report to pass the
     // main group through the checked approach. Follow one committed group,
     // never draft another percentage every time the command clock fires.
     const atGoal=[...own,...state.columns.filter(p=>p.side===side&&!p.arrived)].filter(p=>Math.hypot(p.x-objective.x,p.y-objective.y)<=2).reduce((n,p)=>n+p.troops,0)
     if(atGoal>=12){mem.reconAdvance={...objective,phase:'done'};active=false}
     else if(advance&&advance.phase!=='moving')active=false
     else{
      const moving=advance?.id&&state.columns.find(p=>p.side===side&&p.id===advance.id&&!p.arrived&&p.troops>0)
      const arrived=advance?.id&&state.outposts.find(p=>p.side===side&&(p.id===advance.id||p.id===`${advance.id}:outpost`)&&p.troops>0)
      if(moving||arrived&&!arrived.ready)active=false
      else{
       const keep=(p:Position)=>Math.max(control.sourceKeep?.get(p.id)??0,'lastRegen'in p?Math.ceil(p.troops*resolveField(control.tuning!,'reservePercent',control.conditionalBranch)/100):0)
       const candidates=available.filter(p=>p.id!==observer?.id&&!p.withdrawalLocked&&(!isGroundPositionInContact(state,p)||!!advance&&p.id===(arrived&&arrived.id)&&Math.floor(p.troops*.75)>=12)&&p.troops-keep(p)>=12&&(!advance||p.id===(arrived&&arrived.id)))
        .sort((a,b)=>distance(a,objective)-distance(b,objective)||b.troops-a.troops)
       const main=candidates[0]
       if(main){active=true;small=false;mainAdvance=true;selectedSource=main.id;target={...objective}}
       else {
        active=false
        // A committed group that has been destroyed or can no longer pass as
        // a main body has failed its mission. Release it to ordinary defence;
        // neither wait forever nor silently draft another army into the fight.
        if(advance&&!moving&&(!arrived||arrived.troops-keep(arrived)<12))mem.reconAdvance={...objective,phase:'aborted'}
       }
      }
     }
    }
   }
  }
  if(!active)continue
  if(small&&[1,8,18].includes(n)&&mem.scoutId){
   const moving=state.columns.find(p=>p.side===side&&p.id===mem.scoutId&&!p.arrived&&p.troops>0)
   const observer=state.outposts.find(p=>p.side===side&&(p.id===mem.scoutId||p.id===`${mem.scoutId}:outpost`)&&p.troops>0)
   // Resume the same observer after arrival. Repeatedly drafting a small party
   // every command slot consumed the whole army before any report could arrive.
   if(moving||observer&&!observer.ready)return null
   if(observer){if(!available.some(p=>p.id===observer.id)||observer.withdrawalLocked)continue;selectedSource=observer.id}
   else delete mem.scoutId
  }
  if(wait&&!control.holdPosition){mem.heldSince??=state.time;if(state.time-mem.heldSince<3+v){mem.skill=id;mem.reason=`${reason}: ожидается поддержка`;return null}continue}
  if(control.holdPosition&&!([2,7,15,22,23,24,32,33,38,39,40,41,52].includes(n)))continue
  const candidates:Array<{source:Position;x:number;y:number;percent:number;score:number;blocked?:ReadonlySet<string>}>=[]
  const recon=[1,8,18].includes(n)
  const approachPressure=(p:{x:number;y:number})=>{
   if(!recon)return pressure(p)
   const cell=getMapCell(state.match.mapId,p.x,p.y)
   const concealed=small&&(cell.layers.concealment!=='none'||cell.visual?.relief==='gully')&&!own.some(o=>Math.round(o.x)===p.x&&Math.round(o.y)===p.y&&o.troops>7)
   return enemies.filter(e=>{
    const d=Math.hypot(e.x-p.x,e.y-p.y)
    return (concealed?d<1:d<=troopsToTier(e.troops))&&hasLineOfSight(state.match.mapId,{col:Math.round(e.x),row:Math.round(e.y)},{col:p.x,row:p.y},state.match.terrainRules)
   }).reduce((total,e)=>total+e.troops,0)
  }
  for(const source of available.slice().sort((a,b)=>b.troops-a.troops).slice(0,8)){
   const keep=Math.max(control.sourceKeep?.get(source.id)??0,'lastRegen'in source?(mainAdvance?Math.ceil(source.troops*resolveField(control.tuning!,'reservePercent',control.conditionalBranch)/100):reserve):0)
   if(selectedSource&&source.id!==selectedSource)continue
   if(source.troops-keep<(small?(retreat?1:3):8)||merge&&(n===13?source.x===target.x&&source.y===target.y:source.id===strongest.id&&n!==15&&n!==24))continue
   if(retreat&&!selectedSource&&source.id!==front.id)continue
   const percent=Math.min(small?Math.min(7,4+v)/source.troops*100:100,isGroundPositionInContact(state,source)?75:100,(source.troops-keep)/source.troops*100)
   if(mainAdvance){
    // Follow the reported approach as one continuous order. Stopping the main
    // body at the scout's observation post used to expose it during another
    // construction delay and then abort the mission when it took fire.
    const route=tacticalApproach(state,side,source,{col:target.x,row:target.y},source.troops*percent/100,control.tuning!,control.forbiddenCells)
    if(route)candidates.push({source,x:target.x,y:target.y,percent,score:route.score,blocked:route.blocked})
    continue
   }
   const extendedScout=small&&recon&&!retreat
   for(let y=extendedScout?0:Math.max(0,Math.floor(source.y)-4);y<=(extendedScout?19:Math.min(19,Math.ceil(source.y)+4));y++)for(let x=extendedScout?0:Math.max(0,Math.floor(source.x)-4);x<=(extendedScout?9:Math.min(9,Math.ceil(source.x)+4));x++){
    const p={x,y},dist=distance(source,p);if(dist<1||!extendedScout&&dist>5||control.forbiddenCells?.has(`${x},${y}`))continue
    const cell=getMapCell(state.match.mapId,x,y);if(!cell.layers.passable)continue
    const danger=approachPressure(p),troops=source.troops*percent/100
    if(small&&danger>troops||!retreat&&danger>troops+support(p)*.5)continue
    let score=distance(p,target)*2+dist*.2+danger/Math.max(1,troops)*5
    if(small&&[1,8,18].includes(n)){
     // Scouts need a useful observation point, not physical occupation of the
     // objective. Score the route the engine will actually take: Manhattan
     // proximity hid long detours into exposed approaches behind obstacles.
     const observer:Outpost={id:'planned-observer',side,x,y,troops,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false}
     const seesGoal=!retreat&&observerSeesCell(state,observer,target.x,target.y)
     if(dist>5&&!seesGoal)continue
     const path=fieldPath(state.match.mapId,{col:source.x,row:source.y},{col:x,row:y},troops,control.forbiddenCells)
     if(!path)continue
     if(!retreat&&path.slice(1).some(c=>approachPressure({x:c.col,y:c.row})>troops))continue
     score=(seesGoal?0:distance(p,target)*2)+pathSeconds(state.match.mapId,path,troops)+danger/Math.max(1,troops)*5
     // Adjacent cells are seen on arrival; a distant observation post must
     // finish deploying before it can report. Include that real delay.
     if(seesGoal&&Math.max(Math.abs(x-target.x),Math.abs(y-target.y))>1)score+=CONFIG.buildTime*getConstructionTimeMultiplier(state.match.mapId,x,y)
     if(!retreat)score+=getDirectDamageTakenMultiplier(state.match.mapId,x,y)
    }
    if([4,9,12,18,34,35,48,50].includes(n))score+=getDirectDamageTakenMultiplier(state.match.mapId,x,y)*(3+v)
    if(n===10)score-=cell.elevationM/60
    if(n===11)score+=1/Math.max(.1,getCellMovementMultiplier(state.match.mapId,x,y))*4
    if([3,5].includes(n))score-=Number(!canSideObserveCell(state,side,x,y))*3
    if(n===49&&mem.lastOrder)score+=Math.max(0,3-distance(p,mem.lastOrder))*5
    candidates.push({source,x,y,percent,score})
   }
  }
  candidates.sort((a,b)=>a.score-b.score||a.source.id.localeCompare(b.source.id)||a.y-b.y||a.x-b.x)
  for(const c of candidates.slice(0,8)){const action=deploy(c.source,c.x,c.y,c.percent,c.blocked);if(action){if(small&&[1,8,18].includes(n)){mem.scoutHome??={x:c.source.x,y:c.source.y};mem.scoutId=state.columns.at(-1)?.id}if(mainAdvance)mem.reconAdvance={...objective,id:state.columns.at(-1)?.id,phase:'moving'};mem.lastOrder={x:c.x,y:c.y,at:state.time};delete mem.heldSince;(mem.applied??={})[id]=state.time;mem.skill=id;mem.reason=reason;bot.decision={at:state.time,alternatives:candidates.length,score:c.score,reason};return action}}
 }
 return undefined
}
