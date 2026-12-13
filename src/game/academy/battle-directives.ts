import type {BotControl} from '../../core/mechanics/mechanic1/bot'
import type {EnemyTuning} from '../../core/enemy-ai'
import type {Side,PlayerAction} from '../../core/types'
import type {CommanderId} from './domain'

export type BattleDirectiveKind='attack'|'defend'|'recon'|'autonomous'
/** Human radio advice is an explicit intervention, never a learned policy. */
export interface BattleDirective {
 id:string
 commander:CommanderId|'brigadier-ai'
 fixtureIndex:number
 kind:BattleDirectiveKind
 issuedAt:number
 text:string
 target?:{x:number;y:number}
}
export interface BattleDirectiveRecord extends BattleDirective {
 acceptedTick:number
 appliedTick?:number
 firstActionTick?:number
 lastActionTick?:number
 actions:number
 /** Keep concrete first actions, rather than claiming that a new posture won. */
 firstActions?:Array<{tick:number;type:PlayerAction['type'];payload:PlayerAction['payload']}>
}
export function validBattleDirective(value:unknown):value is BattleDirective {
 const d=value as BattleDirective
 return !!d&&typeof d==='object'&&typeof d.id==='string'&&d.id.length>0&&d.id.length<=180
  &&typeof d.commander==='string'&&(d.commander==='brigadier-ai'||/^(friendly|enemy):[0-8]$/.test(d.commander))
  &&Number.isSafeInteger(d.fixtureIndex)&&d.fixtureIndex>=0&&d.fixtureIndex<380
  &&['attack','defend','recon','autonomous'].includes(d.kind)
  &&Number.isFinite(d.issuedAt)&&d.issuedAt>=0&&typeof d.text==='string'&&d.text.length<=1000
  &&(d.target===undefined||!!d.target&&Number.isInteger(d.target.x)&&d.target.x>=0&&d.target.x<10&&Number.isInteger(d.target.y)&&d.target.y>=0&&d.target.y<20)
}
/** Input order is server queue order. Wall-clock timestamps do not reorder it. */
export function activeBattleDirective(records:BattleDirectiveRecord[]|undefined,commander:string){
 for(let i=(records?.length??0)-1;i>=0;i--)if(records![i].commander===commander)return records![i]
 return undefined
}
export function battleDirectiveControl(records:BattleDirectiveRecord[]|undefined,commander:string,side:Side,tuning:EnemyTuning,tick:number):BotControl {
 const record=activeBattleDirective(records,commander)
 if(!record)return {side}
 record.appliedTick??=tick
 if(record.kind==='autonomous')return {side}
 const effective={...tuning}
 if(record.kind==='attack'){
  effective.aggression=Math.max(effective.aggression,85)
  effective.caution=Math.min(effective.caution,50)
  effective.reservePercent=Math.min(effective.reservePercent,10)
  effective.concentration=Math.min(effective.concentration,130)
 }else if(record.kind==='defend'){
  effective.caution=Math.max(effective.caution,85)
  effective.flankDefense=Math.max(effective.flankDefense,85)
  effective.rearDefense=Math.max(effective.rearDefense,85)
 }else{
  effective.recon=Math.max(effective.recon,95)
  effective.caution=Math.max(effective.caution,70)
 }
 return {side,tuning:effective,...(record.kind==='defend'?{holdPosition:true}:{}),...(record.target?{objective:{...record.target}}:{})}
}
export function recordBattleDirectiveActions(records:BattleDirectiveRecord[]|undefined,commander:string,tick:number,actions:PlayerAction[]):void {
 const record=activeBattleDirective(records,commander)
 if(!record||record.appliedTick===undefined||!actions.length)return
 record.firstActionTick??=tick;record.lastActionTick=tick;record.actions+=actions.length
 const first=record.firstActions??=[]
 for(const action of actions)if(first.length<4)first.push({tick,type:action.type,payload:structuredClone(action.payload)})
}
