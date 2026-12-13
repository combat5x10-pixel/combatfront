import type {BrigadeSeat} from './model'
import type {Side} from '../../core/types'
/** The same seat ownership rules apply to local play and the online host. */
export function brigadeControllers(seats:ReadonlyArray<BrigadeSeat&{seen:number}>,now:number){
 const active=seats.filter(s=>now-s.seen<20000)
 return {
  humans:new Set(active.filter(s=>s.sector>=0).map(s=>`${s.side}:${s.sector}`)),
  aiCommanders:(['blue','red'] as Side[]).filter(side=>!active.some(s=>s.side===side&&s.sector===-1)),
 }
}
