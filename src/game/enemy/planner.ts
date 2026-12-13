import {staffTacticPlan,STAFF_REQUEST_TIMEOUT_MS} from '../../../shared/staff-tactics.mjs'
import {brigadeApi} from '../brigade/network'
import {enemyTuning,type EnemyTuning,type EnemyAdvice} from '../../core/enemy-ai'
import type {TrainingDifficulty} from '../../core/training'
import type {GameState} from '../../core/mechanics/mechanic1/game-types'
import type {BotCtx} from '../../core/mechanics/mechanic1/bot'
import {canSideObserveCell} from '../../core/mechanics/mechanic1/update'
import type {Side} from '../../core/types'
import type {BrigadeState} from '../brigade/model'
import {canonicalIndex} from '../brigade/world'
import {staffOptions} from './staff-options'
import {experimental,reportedTroops,reportedGun} from '../../core/mechanics/mechanic1/terrain-experiment'

type Faction='friendly'|'enemy'
type StaffResult={mainEffort:number;plans:EnemyAdvice[];observedAt?:number;ai?:{configured?:boolean}}
type Requester=(code:string,body:unknown,timeout:number)=>Promise<StaffResult>
type Channel={next:number;pending:boolean;requests:number;failures:number;lastKey:string;lastRequest:number;remote:boolean;retryAt:number;preferred:Record<number,EnemyAdvice>}
const channel=(next:number):Channel=>({next,pending:false,requests:0,failures:0,lastKey:'',lastRequest:-100,remote:true,retryAt:0,preferred:{}})

/** All counts and observations are side-specific; gun visibility is not a global player flag. */
export function enemyObservation(g:GameState,district:number,tuning:EnemyTuning,side:Side='red',withOptions=true){
 const foe=side==='red'?'blue':'red',bases=side==='red'?g.redBases:g.blueBases,foeBases=foe==='red'?g.redBases:g.blueBases
 const gun=side==='red'?g.redArt:g.blueArt,otherGun=side==='red'?g.blueArt:g.redArt
 const point=(p:{x:number;y:number;troops:number})=>({x:Math.round(p.x*10)/10,y:Math.round(p.y*10)/10,troops:Math.floor(p.troops)})
 const own=[...bases,...g.outposts.filter(p=>p.side===side),...g.columns.filter(p=>p.side===side&&!p.arrived)].filter(p=>p.troops>0).map(point)
 const visible=experimental(g)?reportedTroops(g,side).map(point):[...foeBases,...g.outposts.filter(p=>p.side===foe),...g.columns.filter(p=>p.side===foe&&!p.arrived)].filter(p=>p.troops>0&&canSideObserveCell(g,side,Math.round(p.x),Math.round(p.y))).map(point)
 const options=withOptions?staffOptions(g,district,tuning,side):null
 const danger=Math.round(visible.filter(p=>(side==='red'?p.y:19-p.y)<=7).reduce((n,p)=>n+p.troops/(1+Math.hypot(p.x-gun.x,p.y-gun.y)),0))
 const report=reportedGun(g,side)
 const enemyGun=experimental(g)?report?{x:report.x,y:report.y,hp:9}:null:canSideObserveCell(g,side,Math.round(otherGun.x),Math.round(otherGun.y))?{x:otherGun.x,y:otherGun.y,hp:otherGun.hp}:null
 return {district,side,map:g.match.mapId,tuning,own,visible,gun:{x:gun.x,y:gun.y,hp:gun.hp,suppressed:gun.suppressed},enemyGun,candidates:options?.options??[],danger}
}
export type Observation=ReturnType<typeof enemyObservation>
export function staffStateKey(sectors:Observation[]):string{
 return JSON.stringify(sectors.map(s=>[s.district,s.gun.hp,s.danger>5,Math.floor(Math.max(0,...s.own.map(p=>s.side==='red'?p.y:19-p.y))/3),s.own.reduce((n,p)=>n+p.troops,0)>>4,s.visible.reduce((n,p)=>n+p.troops,0)>>4,...[0,1,2].map(lane=>Math.round(s.visible.filter(p=>Math.min(2,Math.floor(p.x/3.34))===lane).reduce((n,p)=>Math.max(n,s.side==='red'?19-p.y:p.y),0)/3))]))
}
export function freshStaffPlan(before:Observation[],after:Observation[],age:number):boolean{
 return age>=0&&age<=18&&before.length===after.length&&before.every((a,i)=>{
  const b=after[i],total=(s:Observation)=>s.own.reduce((n,p)=>n+p.troops,0)
  return b?.district===a.district&&b.gun.hp===a.gun.hp&&!(b.danger>Math.max(5,a.danger*1.5))&&total(b)>=total(a)*.7
 })
}
/** Slow review is event-driven; the local command clock never waits for the network. */
export class EnemyPlanner {
 private channels={enemy:channel(1),friendly:channel(3)};private closed=false
 constructor(private readonly send:Requester=(code,body,timeout)=>brigadeApi<StaffResult>(code,body,timeout)){}
 dispose():void{this.closed=true}
 private review(faction:Faction,seconds:number,observe:(withOptions?:boolean)=>Observation[],situation:Record<string,unknown>,current:()=>{time:number;active:boolean;revision:string},revision:string,accept:(r:StaffResult)=>void):void{
  const c=this.channels[faction]
  if(this.closed||!c.remote||c.pending||c.requests>=24||seconds<c.next||seconds<c.retryAt)return
  const sectors=observe(false),key=staffStateKey(sectors)+revision
  c.next=seconds+2
  if(seconds-c.lastRequest<6||key===c.lastKey)return
  c.lastKey=key
  // The tested local bot and saved executable orders keep running independently.
  // Candidate scores alone are not authority to replace their deployment.
  const prepared=observe(true),local=staffTacticPlan({seconds,sectors:prepared},c.preferred)
  if(!local.ambiguous)return
  c.lastRequest=seconds;c.pending=true;c.requests++
  void this.send('staff-plan',{situation:{...situation,faction,seconds,sectors:prepared}},STAFF_REQUEST_TIMEOUT_MS).then(r=>{
   const now=current()
   if(!this.closed&&now.active&&now.revision===revision&&freshStaffPlan(sectors,observe(false),now.time-seconds)){if(r.plans.length)accept(r);c.preferred=Object.fromEntries(r.plans.map(p=>[p.district,p]))}
   if(r.ai?.configured===false)c.remote=false
   c.failures=0
  },()=>{c.failures++;c.retryAt=current().time+Math.min(60,10*2**(c.failures-1))})
   .finally(()=>{c.pending=false})
 }
 brigade(s:BrigadeState):void{
  if(s.winner||this.closed)return
  for(const faction of ['enemy','friendly'] as const){
   const c=this.channels[faction];if(!c.remote||c.pending||c.requests>=24||s.time<c.next||s.time<c.retryAt)continue
   const side:Side=faction==='enemy'?'red':'blue'
   const revision=()=>faction==='friendly'?JSON.stringify(s.sectors.map(sec=>[sec.operations?.blue?.id,sec.orders.blue])):''
   const observe=(withOptions=true)=>s.sectors.map((sec,i)=>({...enemyObservation(sec.game,i,enemyTuning(faction==='enemy'?s.config.enemyProfile:undefined,'brigade',s.config.difficulty,canonicalIndex(i,s.config.count)),side,withOptions),officer:canonicalIndex(i,s.config.count),orders:sec.orders[side],operation:sec.operations?.[side]}))
   this.review(faction,s.time,observe,{mode:'brigade',difficulty:s.config.difficulty,reserve:s.reserve[side],transit:s.convoys.filter(c=>c.side===side).map(c=>({to:c.final??c.to,amount:c.amount,eta:Math.round(c.duration-c.elapsed)}))},()=>({time:s.time,active:!s.winner,revision:revision()}),revision(),r=>{
    if(faction==='enemy'){if(s.commanderBots?.red?.operation)s.commanderBots.red.operation.reconsiderAt=s.time;s.enemyMainEffort={sector:r.mainEffort,until:s.time+30}}
    for(const plan of r.plans){const sec=s.sectors[plan.district];if(!sec)continue;if(faction==='enemy')sec.enemyAdvice={plan,until:s.time+30};else sec.friendlyAdvice={plan,until:s.time+30}}
   })
  }
 }
 battalion(g:GameState,bot:BotCtx,difficulty:TrainingDifficulty):void{
  if(g.phase!=='playing'||this.closed)return
  this.review('enemy',g.time,(withOptions=true)=>[enemyObservation(g,0,bot.tuning??enemyTuning(undefined,'battalion',difficulty),'red',withOptions)],{mode:'battalion',difficulty},()=>({time:g.time,active:g.phase==='playing',revision:''}),'',r=>{if(r.plans[0])bot.advice={plan:r.plans[0],until:g.time+30}})
 }
}
