import type {GameState} from '../../core/mechanics/mechanic1/game-types'
import {canSideObserveCell} from '../../core/mechanics/mechanic1/update'
import {getMapDefinition} from '../../core/maps/catalog'
import type {Side} from '../../core/types'

export interface ShellSighting {id:string;x:number;y:number;at:number}
export interface InferredBattery {id:string;x:number;y:number;at:number;first:ShellSighting;second:ShellSighting}
export interface CounterBatteryMemory {counterOrigin?:InferredBattery;counterSamples?:ShellSighting[]}

/** Two sightings constrain the possible firing cell. A second intersection
 * makes the solution ambiguous, even if one of the cells is more likely. */
export function inferFiringCell(first:ShellSighting,second:ShellSighting,observingSide:Side,flanks:readonly number[]){
 if(first.id!==second.id||second.at<=first.at||second.at-first.at>.25)return
 const dx=second.x-first.x,dy=second.y-first.y,length=Math.hypot(dx,dy)
 if(length<.02)return
 let cell:{x:number;y:number}|undefined
 for(let depth=0;depth<=4;depth++)for(let x=0;x<10;x++){
  if(depth&&!flanks.includes(x))continue
  const y=observingSide==='blue'?depth:19-depth,ox=first.x-x,oy=first.y-y
  if((ox*dx+oy*dy)/length<-.01||Math.abs(ox*dy-oy*dx)/length>.04)continue
  if(cell)return
  cell={x,y}
 }
 return cell
}

/** This reader receives only the positions a player could see. The privately
 * stored aim, enemy gun position and future trajectory are never inspected. */
export function observeFiringLine(state:GameState,side:Side,memory:CounterBatteryMemory){
 const previous=memory.counterSamples??[],samples:ShellSighting[]=[]
 for(const projectile of state.projectiles){
  if(projectile.side===side||projectile.arrived||!canSideObserveCell(state,side,projectile.x,projectile.y))continue
  const second={id:projectile.id,x:projectile.x,y:projectile.y,at:state.time}
  samples.push(second)
  const first=previous.find(sample=>sample.id===second.id)
  if(!first||memory.counterOrigin?.id===second.id)continue
  const cell=inferFiringCell(first,second,side,getMapDefinition(state.match.mapId).artilleryFlankCols??[0,9])
  if(cell)memory.counterOrigin={...cell,id:second.id,at:second.at,first,second}
 }
 if(samples.length||memory.counterSamples)memory.counterSamples=samples
}
