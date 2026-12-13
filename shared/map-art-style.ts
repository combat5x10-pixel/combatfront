// The client canvas and server review reference use precisely the same crops.
// All source plates are 887 × 1774: these crops have one shared pixel scale.
// Deliberately disconnected pieces provide photographic materials, not a map
// composition that could displace the author's landscape.
export const MAP_ART_STYLE_CROPS = [
  {asset:'ravines',x:.69,y:.04,width:.25,height:.125,material:'rural roofs and gardens'},
  {asset:'valley',x:.15,y:.035,width:.25,height:.125,material:'natural rock and hillside trees'},
  {asset:'floodplain',x:0,y:.12,width:.25,height:.125,material:'water and irregular vegetated banks'},
  {asset:'ravines',x:.13,y:.30,width:.25,height:.125,material:'fields and hedgerows'},
  {asset:'flat',x:0,y:.23,width:.25,height:.125,material:'forest canopy and meadow edge'},
  {asset:'ravines',x:.27,y:.62,width:.25,height:.125,material:'grass slopes, ravine and narrow tracks'},
] as const

// Match the portrait frame of the generated map without rotating or stretching
// any sample. The spacing separates material crops from a geographic layout.
export const MAP_ART_STYLE_ATLAS = {columns:2,rows:3,tile:224,gap:16,rowGap:80,width:496,height:992} as const

export function mapArtStyleDestination(index:number) {
  const {columns,tile,gap,rowGap}=MAP_ART_STYLE_ATLAS
  return {x:gap+(index%columns)*(tile+gap),y:rowGap+Math.floor(index/columns)*(tile+rowGap),width:tile,height:tile}
}
