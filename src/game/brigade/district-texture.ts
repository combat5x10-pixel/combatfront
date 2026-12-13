import type { MapId } from '../../core/maps/types'

// URL-only imports keep nine detailed surfaces off the network until requested.
export const districtTextureUrls=[
 new URL('../../assets/brigade/tactical-v42/district-01.webp',import.meta.url).href,
 new URL('../../assets/brigade/tactical-v42/district-02.webp',import.meta.url).href,
 new URL('../../assets/brigade/tactical-v42/district-03.webp',import.meta.url).href,
 new URL('../../assets/brigade/tactical-v42/district-04.webp',import.meta.url).href,
 new URL('../../assets/brigade/tactical-v42/district-05.webp',import.meta.url).href,
 new URL('../../assets/brigade/tactical-v42/district-06.webp',import.meta.url).href,
 new URL('../../assets/brigade/tactical-v42/district-07.webp',import.meta.url).href,
 new URL('../../assets/brigade/tactical-v42/district-08.webp',import.meta.url).href,
 new URL('../../assets/brigade/tactical-v42/district-09.webp',import.meta.url).href,
]
interface Detail {image:HTMLImageElement;ready:boolean;stamp:number;revision:number}
const cache=new Map<string,Detail>()
let stamp=0,revision=0
const urlFor=(mapId:MapId)=>{
 const match=/^brigade-([0-8])$/.exec(mapId)
 return match?districtTextureUrls[Number(match[1])]:undefined
}
export function getDistrictTexture(mapId:MapId):{image:HTMLImageElement;revision:number}|null{
 const url=urlFor(mapId);if(!url||typeof Image==='undefined')return null
 let detail=cache.get(mapId)
 if(!detail){
  const image=new Image();image.decoding='async'
  detail={image,ready:false,stamp:++stamp,revision:0};cache.set(mapId,detail)
  const entry=detail
  image.onload=()=>{entry.ready=image.naturalWidth>0;entry.revision=++revision}
  image.onerror=()=>{entry.ready=false}
  image.src=url
  // Bound decoded memory on phones; a returned image remains alive in the caller.
  if(cache.size>3){const oldest=[...cache.entries()].filter(([id])=>id!==mapId).sort((a,b)=>a[1].stamp-b[1].stamp)[0];if(oldest)cache.delete(oldest[0])}
 }
 detail.stamp=++stamp
 return detail.ready?{image:detail.image,revision:detail.revision}:null
}
export function preloadDistrictTexture(mapId:MapId):void{getDistrictTexture(mapId)}
