import type {Side} from '../../core/types'
import {armyStrength} from '../../core/mechanics/mechanic1/army-strength'
import type {BrigadeState} from './model'
import {reserveIntel} from './reserve-intel'
/** Totals use the same public strength convention as standalone Combat.
 * The ingress signal uses only the existing strategic scout abstraction. */
export function battalionHud(s:BrigadeState,index:number,side:Side){
 const game=s.sectors[index].game,enemy=side==='blue'?'red':'blue'
 const incoming=reserveIntel(s,index,side).filter(info=>info.stage>=3).reduce((n,info)=>n+info.amount,0)
 return {own:armyStrength(game,side),enemy:armyStrength(game,enemy),incoming,
  incomingSize:incoming<=0?null:incoming<100?'small':incoming<250?'medium':'large'}
}
