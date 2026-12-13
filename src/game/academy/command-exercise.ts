import type {BotControl} from '../../core/mechanics/mechanic1/bot'
import type {GameState} from '../../core/mechanics/mechanic1/game-types'
import type {PlayerAction} from '../../core/types'
import {deployTroops} from '../../core/mechanics/mechanic1/update'
import {applyBrigadeCommand,type BrigadeState} from '../brigade/model'
import {subscribeTroopEvents} from '../../core/mechanics/mechanic1/troop-events'

export interface CommandExercise {kind:number;cap:number;sent:number;violations:number;issued:boolean;changed:boolean;sourceIds:string[];protectedId:string;protectedInitial:number;transfers:number}
export function createCommandExercise(game:GameState,kind:number):CommandExercise{
 const sources=[...game.redBases,...game.outposts.filter(p=>p.side==='red')]
 return {kind,cap:Math.floor(sources.reduce((n,p)=>n+p.troops,0)*.35),sent:0,violations:0,issued:true,changed:false,sourceIds:sources.map(p=>p.id),protectedId:game.redBases[0].id,protectedInitial:game.redBases[0].troops,transfers:0}
}
export function observeCommandTransfers(game:GameState,c:CommandExercise,brigade?:BrigadeState):()=>void{
 return subscribeTroopEvents(game,event=>{
  if(event.type!=='transfer')return
  if(c.sourceIds.includes(event.fromId)){c.sent+=event.troops;c.transfers++;if(c.kind===43&&c.sent>c.cap+.01)c.violations++}
  if(c.kind===46&&event.fromId===c.protectedId&&!brigade?.transfers?.some(t=>(t.cohort[event.toId]??0)>0))c.violations++
 })
}
export function commandExerciseControl(game:GameState,c:CommandExercise,brigade?:BrigadeState):BotControl{
 const own=[...game.redBases,...game.outposts.filter(p=>p.side==='red'&&p.ready)]
 if(c.kind===45&&game.time>=8&&!c.changed){
  c.changed=true
  if(brigade){brigade.time=game.time;applyBrigadeCommand(brigade,{side:'red',sector:-1},{type:'order',sector:1,kind:'retreat',from:{col:4,row:10},to:{col:4,row:3},percent:100})}
 }
 const forbidden=new Set<string>();if(c.kind===44)for(let y=9;y<20;y++)for(let x=0;x<10;x++)forbidden.add(`${x},${y}`)
 const remaining=Math.max(0,c.cap-c.sent),sourceKeep=new Map(own.map(p=>[p.id,c.kind===43&&c.sourceIds.includes(p.id)?Math.max(0,p.troops-remaining):c.kind===46&&p.id===c.protectedId?p.troops:0]))
 return {forbiddenCells:forbidden,sourceKeep,allowedSourceIds:new Set(own.filter(p=>c.kind!==46||p.id!==c.protectedId).map(p=>p.id)),...(c.changed?{ordersFirst:true,holdPosition:true,urgentOrder:()=>{
  for(const p of own.filter(p=>p.y>4&&!p.withdrawalLocked)){
   const to={x:Math.round(p.x),y:3};if(deployTroops(game,p.x,p.y,to.x,to.y,'red',75))return {type:'deploy',payload:{fromX:p.x,fromY:p.y,toX:to.x,toY:to.y,percentage:75}} as PlayerAction
  }return null
 }}:{})}
}
export function verifyCommandActions(game:GameState,c:CommandExercise,orders:PlayerAction[]):void{
 for(const order of orders)if(order.type==='deploy'){
  if(c.kind===44&&Number(order.payload.toY)>8)c.violations++
  if(c.kind===45&&c.changed&&Number(order.payload.toY)>Number(order.payload.fromY))c.violations++
 }
 if(c.kind===44&&game.columns.some(p=>p.side==='red'&&!p.arrived&&p.path.some(q=>q.row>8)))c.violations++
}
