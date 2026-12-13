import type {GameState} from '../../core/mechanics/mechanic1/game-types'
import {canSideObserveCell} from '../../core/mechanics/mechanic1/update'
import type {Side} from '../../core/types'
import type {CareerSkillCheck} from './provenance'

type Candidate={kind:'flank'|'concentration'|'recon';id:string;at:number;x:number;y:number;troops:number;targetX:number;targetY:number;supported:boolean}
export interface CommanderFieldObservation {revision:1;startedAt:number;lastAt:number;candidates:Candidate[];checks:CareerSkillCheck[]}
const family=(id:string)=>id.replace(/:outpost$/,'')
const distance=(a:{x:number;y:number},b:{x:number;y:number})=>Math.hypot(a.x-b.x,a.y-b.y)
/** Bounded, JSON-safe observations of real controller opportunities. The helper
 * never chooses an order and never infers a success from a missing unit/event.
 * Positive and negative examples remain distinct from causal responsibility. */
export function observeCommanderField(game:GameState,side:Side,prior?:CommanderFieldObservation):CommanderFieldObservation {
 const state=prior??{revision:1,startedAt:game.time,lastAt:-1,candidates:[],checks:[]}
 if(game.time-state.lastAt<.9)return state
 state.lastAt=game.time
 const foe=side==='blue'?'red':'blue',gun=side==='blue'?game.blueArt:game.redArt
 const all=[...game.blueBases,...game.redBases,...game.outposts,...game.columns]
 const own=all.filter(p=>p.side===side&&p.troops>0),seen=all.filter(p=>p.side===foe&&p.troops>0&&canSideObserveCell(game,side,Math.round(p.x),Math.round(p.y)))
 const rear=(y:number)=>side==='red'?y<=7:y>=12
 const checked=(kind:Candidate['kind'],recurrence:boolean)=>state.checks.some(c=>c.kind===kind&&c.recurrence===recurrence)
 const finish=(c:Candidate,recurrence:boolean,reason:string)=>{
  if(!checked(c.kind,recurrence))state.checks.push({kind:c.kind,eligible:true,recurrence,evidenceIds:[`entity:${c.id}:seconds:${c.at.toFixed(2)}`,`entity:${c.id}:seconds:${game.time.toFixed(2)}`],reason})
 }
 state.candidates=state.candidates.filter(c=>{
  const unit=all.find(p=>family(p.id)===family(c.id)),age=game.time-c.at
  if(!unit||age>90)return false // disappearance/merge is not proof of failure
  if(c.kind==='flank'){
   const screen=own.filter(p=>distance(p,unit)<=3).reduce((n,p)=>n+p.troops,0)
   if(rear(unit.y)&&distance(unit,gun)<=2.2&&gun.hp>0){finish(c,true,'Наблюдавшийся обход достиг непосредственных подходов к орудию. Требуется разбор флангового прикрытия.');return false}
   if(age>=2&&screen>0&&(!rear(unit.y)||unit.troops<c.troops*.5)){finish(c,false,'После наблюдаемого обхода на фланге зафиксированы свои силы; группа противника отступила из тыла либо потеряла больше половины состава.');return false}
  }else{
   const target={x:c.targetX,y:c.targetY},advanced=distance(unit,c)>=2
   const supporting=own.filter(p=>family(p.id)!==family(c.id)&&(distance(p,target)<=3||'tx'in p&&distance({x:p.tx,y:p.ty},target)<=2)).reduce((n,p)=>n+p.troops,0)
   c.supported||=supporting>=c.troops*.5
   const visible=canSideObserveCell(game,side,Math.round(c.targetX),Math.round(c.targetY))
   if(c.kind==='concentration'){
    if(c.supported&&unit.troops>0&&distance(unit,target)<=1.1&&advanced){finish(c,false,'Группа вошла в район наблюдавшегося противника с зафиксированной поддержкой и достигла назначенной клетки.');return false}
    if(!c.supported&&unit.troops<c.troops*.5&&distance(unit,target)>1.1){finish(c,true,'Группа без зафиксированной местной поддержки потеряла больше половины состава до достижения цели.');return false}
   }else{
    if(c.troops<=25&&visible&&advanced&&unit.troops>=c.troops*.5){finish(c,false,'Малая группа продвинулась к ранее ненаблюдаемому участку, открыла назначенную клетку и сохранила не менее половины состава.');return false}
    if(!visible&&unit.troops<c.troops*.5){finish(c,true,'Группа потеряла больше половины состава, пока назначенная клетка оставалась ненаблюдаемой.');return false}
   }
  }
  return true
 })
 const add=(candidate:Candidate)=>{if(state.candidates.length<18&&!state.candidates.some(c=>c.kind===candidate.kind&&c.id===candidate.id)&&!(checked(candidate.kind,true)&&checked(candidate.kind,false)))state.candidates.push(candidate)}
 for(const enemy of seen)if((enemy.x<=2||enemy.x>=7)&&rear(enemy.y)&&enemy.troops>=5)add({kind:'flank',id:enemy.id,at:game.time,x:enemy.x,y:enemy.y,troops:enemy.troops,targetX:gun.x,targetY:gun.y,supported:false})
 for(const column of game.columns.filter(p=>p.side===side&&!p.arrived&&p.troops>0)){
  const target={x:column.tx,y:column.ty},enemies=seen.filter(p=>distance(p,target)<=2),support=own.filter(p=>p.id!==column.id&&(distance(p,target)<=3||'tx'in p&&distance({x:p.tx,y:p.ty},target)<=2)).reduce((n,p)=>n+p.troops,0)
  const candidate={id:column.id,at:game.time,x:column.x,y:column.y,troops:column.troops,targetX:target.x,targetY:target.y,supported:support>=column.troops*.5}
  if(enemies.length)add({...candidate,kind:'concentration'})
  if(!canSideObserveCell(game,side,Math.round(target.x),Math.round(target.y)))add({...candidate,kind:'recon'})
 }
 return state
}
