import type {Side} from '../../core/types'
import type {BrigadeState,SectorSignal} from './model'
import {sectorNumber} from './model'
import {reserveIntel} from './reserve-intel'
export interface DistrictIndicator {index:number;number:string;signal:SectorSignal;incoming:number;size:'small'|'medium'|'large'|null}
/** Same observed enemy-entry event and size bands as the strategic reserve
 * display. Future destinations and merely waiting/moving reserves are not entry. */
export function districtIndicators(s:BrigadeState,side:Side,current:number):DistrictIndicator[]{
 return s.sectors.flatMap((sector,index)=>{
  if(index===current)return []
  const incoming=reserveIntel(s,index,side).filter(info=>info.stage>=3).reduce((n,info)=>n+info.amount,0)
  return [{index,number:sectorNumber(index,s.config.count),signal:sector.signals?.[side]??'normal',incoming,size:incoming<=0?null:incoming<100?'small':incoming<250?'medium':'large'}]
 })
}
