import { provideBrigadeMaps, registerBrigadeMap } from '../../core/maps/catalog'
import type { MapId, MapDefinition } from '../../core/maps/types'
import terrain from './terrain-world.json'
import masterUrl from '../../assets/brigade/rear.webp'
import { canonicalIndex, canonicalCrop } from './world'
export { masterUrl }
export function brigadeMapId(index:number,count:number):MapId {
 return `brigade-${canonicalIndex(index,count)}` as MapId
}
// Every tactical field is a geographical crop of the exact same world texture.
// Registered on the first brigade map lookup; the Worker build substitutes a
// lazily loaded data module for this JSON import (scripts/emit-worker.mjs).
provideBrigadeMaps(()=>{
 for(const map of terrain as MapDefinition[]){
  const index=Number(map.id.split('-')[1])
  registerBrigadeMap({...map,backgroundUrl:masterUrl,backgroundCrop:canonicalCrop(index)})
 }
})
