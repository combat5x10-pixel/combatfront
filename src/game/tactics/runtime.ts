import {experimental,reportedGun} from '../../core/mechanics/mechanic1/terrain-experiment'
import type {GameState} from '../../core/mechanics/mechanic1/game-types'
import type {BotCtx,BotControl} from '../../core/mechanics/mechanic1/bot'
import type {PlayerAction} from '../../core/types'
import {getMapCell} from '../../core/maps/terrain'
import {reinforcementRemaining,trainingReserve} from '../../core/mechanics/mechanic1/battle-limits'
import {CONDITIONS,type TacticalBranch,type TacticalMemory,type TacticalPlan,type TacticalEvent} from './domain'

type Force={id:string;x:number;y:number;troops:number}
const push=(m:TacticalMemory,event:TacticalEvent)=>{m.events.push(event);if(m.events.length>600){m.events.shift();m.dropped++}}
type Situation={side:'blue'|'red';depth:(y:number)=>number;gun:GameState['redArt'];own:Array<{id:string;x:number;y:number;troops:number;withdrawalLocked?:boolean}>;total:number;known:number;near:Force[];knownGun?:{x:number;y:number};visibleGun:boolean;losses:number}
/** Facts for branch conditions, from own state and visibility-filtered contacts only. */
function tacticalSituation(game:GameState,enemies:Force[],control:BotControl):Situation{
 const side=control.side??'red',depth=(y:number)=>side==='red'?y:19-y
 const gun=side==='red'?game.redArt:game.blueArt,other=side==='red'?game.blueArt:game.redArt
 const own=[...(side==='red'?game.redBases:game.blueBases),...game.outposts.filter(p=>p.side===side&&p.ready)]
 const total=own.reduce((n,p)=>n+p.troops,0)+game.columns.filter(p=>p.side===side&&!p.arrived).reduce((n,p)=>n+p.troops,0),known=enemies.reduce((n,p)=>n+p.troops,0)
 const near=enemies.filter(p=>Math.hypot(p.x-gun.x,p.y-gun.y)<=5)
 // Enemy artillery may only be used if the controller actually sees it.
 const knownGun=experimental(game)?reportedGun(game,side):other.visible&&other.hp>0?other:undefined
 return {side,depth,gun,own,total,known,near,knownGun,visibleGun:!!knownGun,losses:game.stats.casualties[side]}
}
function conditionHolds(game:GameState,b:TacticalBranch,s:Situation,enemies:Force[],lastProgress:number):boolean{
 const budget=game.battleBudget as any
 switch(b.when){case 'rear':return s.near.length>0||s.gun.suppressed;case 'flank':return enemies.some(e=>(e.x<2||e.x>7)&&s.depth(e.y)<10);case 'pressure':return s.known>s.total*b.threshold/100;case 'opening':return game.time<=b.threshold;case 'no_contact':return !enemies.length;case 'losses':return s.losses>=(s.total+s.losses)*b.threshold/100;case 'stalled':return game.time-lastProgress>=b.threshold;case 'advantage':return s.known>0&&s.total>=s.known*b.threshold/100;case 'gun_seen':return s.visibleGun;case 'exhausted':return game.match.scenario?reinforcementRemaining(game,s.side)===0:!!budget&&budget.used?.[s.side]>=trainingReserve(game.match);default:return true}
}
const activePlan=(game:GameState,control:BotControl)=>{const plans=control.tuning?.tacticalPlans?.filter(p=>p.mode===(control.tacticalMode??'battalion'));return plans?.find(p=>p.mapId===game.match.mapId)??plans?.find(p=>p.mapId==='any')}
/** The branch whose conditional values apply to this decision: the first
 * branch carrying values whose condition holds now. Pure, evaluated once per
 * decision; plans without conditional values return undefined without work. */
export function activeConditionalBranch(game:GameState,bot:BotCtx,enemies:Force[],control:BotControl):TacticalBranch|undefined{
 const plan=activePlan(game,control)
 if(!plan||!plan.branches.some(b=>b.settings&&Object.keys(b.settings).length))return undefined
 const s=tacticalSituation(game,enemies,control),m=bot.tactics,lastProgress=m&&m.planId===plan.id&&m.version===plan.version?m.lastProgress:game.time
 return plan.branches.find(b=>!!b.settings&&Object.keys(b.settings).length>0&&game.time>=b.after&&conditionHolds(game,b,s,enemies,lastProgress))
}
/** Runs on the existing decision clock, after emergency and explicit orders.
 * Enemy inputs are already visibility-filtered by the canonical controller. */
export function tacticalDecision(game:GameState,bot:BotCtx,enemies:Force[],control:BotControl,deploy:(source:any,x:number,y:number,percent:number)=>PlayerAction|null):PlayerAction|null|undefined {
 const plan=activePlan(game,control)
 if(!plan||control.holdPosition)return undefined
 const situation=tacticalSituation(game,enemies,control),{side,depth,gun,own,near,knownGun,visibleGun}=situation,world=(d:number)=>side==='red'?d:19-d
 const mobile=own.filter(p=>p.troops>1&&!p.withdrawalLocked&&(!control.allowedSourceIds||control.allowedSourceIds.has(p.id)))
 let m=bot.tactics
 if(!m||m.planId!==plan.id||m.version!==plan.version)m=bot.tactics={side,planId:plan.id,version:plan.version,lastDecision:-1,lastProgress:game.time,progress:0,lastOrders:{},events:[],dropped:0}
 if(m.lastDecision===game.time)return undefined
 m.lastDecision=game.time
 const emit=(b:string,status:TacticalEvent['status'],reason:string,target?:{x:number;y:number},action?:unknown)=>push(m!,{seconds:game.time,planId:plan.id,version:plan.version,commander:plan.commander,branch:b,condition:plan.branches.find(r=>r.id===b)?.when??'',status,reason,...(target?{target}:{}),...(action?{action}:{})})
 const progress=Math.max(0,...own.filter(p=>p.troops>=4).map(p=>depth(p.y)))
 if(progress>m.progress+.5){m.progress=progress;m.lastProgress=game.time}
 if(m.pending&&own.some(p=>p.id===m!.pending!.columnId+':outpost'&&p.troops>0&&Math.hypot(p.x-m!.pending!.target.x,p.y-m!.pending!.target.y)<.6)){emit(m.pending.branch,'reached','Отправленный отряд занял назначенную клетку.',m.pending.target);delete m.pending}
 // A new scout branch may reserve ordinary manoeuvre slots until the scout
 // arrives. Fire, emergency defence and explicit orders precede this decision.
 const pending=m.pending
 if(pending?.observeUntil!==undefined){
  const travelling=game.columns.some(column=>column.id===pending.columnId&&column.side===side&&!column.arrived&&column.troops>0)
  if(game.time<pending.observeUntil&&travelling&&!enemies.length&&!visibleGun&&!gun.suppressed&&!control.objective){
   if(!pending.waitRecorded){
    emit(pending.branch,'waiting','Разведгруппа в пути. Основные силы ожидают её подхода или первого контакта.',pending.target)
    pending.waitRecorded=true
   }
   return null
  }
  delete pending.observeUntil
 }

 const match=(b:TacticalPlan['branches'][number])=>conditionHolds(game,b,situation,enemies,m!.lastProgress)
 const branch=plan.branches.find(b=>game.time>=b.after&&game.time-(m!.lastOrders[b.id]??-Infinity)>=b.cooldown&&match(b))
 if(!branch)return undefined
 m.lastOrders[branch.id]=game.time
 let axis=branch.axis,d=branch.depth
 if(branch.action==='defend'&&near.length){axis=Math.round(near[0].x);d=depth(Math.round(near[0].y))}
 if(branch.action==='regroup')d=Math.min(branch.depth,Math.max(2,progress-3))
 if(branch.action==='press')d=Math.min(18,Math.max(d,progress+3))
 if(branch.action==='flank')axis=enemies.filter(e=>e.x<5).reduce((n,p)=>n+p.troops,0)>enemies.filter(e=>e.x>=5).reduce((n,p)=>n+p.troops,0)?8:1
 let target={x:axis,y:world(d)}
 if(branch.when==='gun_seen'&&visibleGun)target={x:Math.round(knownGun!.x),y:Math.round(knownGun!.y)}
 emit(branch.id,'applied',CONDITIONS[branch.when],target)
 const sources=mobile.filter(p=>p.troops-(control.sourceKeep?.get(p.id)??0)>= (branch.action==='scout'?2:5)).sort((a,b)=>Math.hypot(a.x-target.x,a.y-target.y)-Math.hypot(b.x-target.x,b.y-target.y)||b.troops-a.troops)
 for(const source of sources){
  const targets=[target,...(branch.fallback==='alternate'?[{x:Math.max(0,axis-1),y:target.y},{x:Math.min(9,axis+1),y:target.y}]:[])]
  for(const t of targets){
   if(!getMapCell(game.match.mapId,t.x,t.y).layers.passable||control.forbiddenCells?.has(`${t.x},${t.y}`)||Math.hypot(source.x-t.x,source.y-t.y)<1||game.columns.some(p=>p.side===side&&!p.arrived&&p.tx===t.x&&p.ty===t.y))continue
   const before=game.columns.length,action=deploy(source,t.x,t.y,branch.percent)
   if(action){m.pending={...(game.columns.length>before?{columnId:game.columns.at(-1)!.id}:{}),branch:branch.id,target:t,at:game.time}
    if(branch.action==='scout'&&branch.observeSeconds&&m.pending.columnId&&!enemies.length&&!visibleGun&&!control.objective){
     m.pending.observeUntil=game.time+Math.min(15,branch.observeSeconds)
    }
    emit(branch.id,'ordered','Движок принял приказ на перемещение.',t,structuredClone(action));return action}
  }
 }
 emit(branch.id,'blocked','Нет доступного отряда или допустимого маршрута; продолжается обычное управление.',target)
 return undefined
}
