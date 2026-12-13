import {validRouteRows,routeKindCodes,validCrossingCenters, validReliefRows, validTerrainRows, validLayoutReview, validPhotoReview, type LayoutReview, type PhotoReview, terrainCodes, waterCodes, routeCodes} from '../../../shared/workshop-art-grid'
export {validLayoutReview, validPhotoReview, type LayoutReview, type PhotoReview} from '../../../shared/workshop-art-grid'
import {validTileEdits, type TileOverrides} from './workshopParameterSchema'
import type {EditorTile} from './mapWorkshop'
import type {ReliefKind, TerrainLayers} from './types'

export interface ArtworkTerrain {
  schema:1
  rows:string[]
  routeRows?:string[]
  routeEdits?:Record<string,keyof typeof routeKindCodes>
  crossingCenters?:number[]
  reliefRows?:string[]
  /** Project-rendered art uses the authored objects and elevations directly. */
  source?:'project'
  projection?:'orthographic'|'directional'
  shorelineVersion?:2
  edits?:Record<string,TileOverrides>
  layoutReview?:LayoutReview
  photoReview?:PhotoReview
  /** Semantic acceptance policy copied from the saved generation source. */
  landscapeIntent?:'natural-terrain-v1'
}
export function validArtworkTerrain(value:unknown):value is ArtworkTerrain {
  if(!value||typeof value!=='object')return false
  const v=value as ArtworkTerrain
  if(v.routeRows!==undefined&&!validRouteRows(v.routeRows))return false
  if(v.routeEdits!==undefined&&(!v.routeEdits||typeof v.routeEdits!=='object'||Array.isArray(v.routeEdits)||Object.entries(v.routeEdits).some(([i,k])=>!Number.isInteger(Number(i))||String(Number(i))!==i||Number(i)<0||Number(i)>=200||!Object.hasOwn(routeKindCodes,k))))return false
  if(v.crossingCenters!==undefined && !validCrossingCenters(v.crossingCenters))return false
  if(v.reliefRows!==undefined && !validReliefRows(v.reliefRows))return false
  if(v.projection!==undefined && v.projection!=='orthographic' && v.projection!=='directional')return false
  if(v.layoutReview!==undefined && !validLayoutReview(v.layoutReview))return false
  if(v.photoReview!==undefined && !validPhotoReview(v.photoReview))return false
  if(v.landscapeIntent!==undefined && (v.landscapeIntent!=='natural-terrain-v1' ||
    !validLayoutReview(v.layoutReview) || !validPhotoReview(v.photoReview)))return false
  return v.schema===1 && (v.source===undefined || v.source==='project') && (v.shorelineVersion===undefined || v.shorelineVersion===2) && validTerrainRows(v.rows) && (v.edits===undefined || validTileEdits(v.edits))
}
export function combineOverrides(base:TileOverrides,delta?:TileOverrides):TileOverrides {
  if(!delta)return base
  const result={...base,...delta}
  for(const field of ['layers','effects','composition','knowledge'] as const){
    if(delta[field])Object.assign(result,{[field]:{...base[field],...delta[field]}})
  }
  return result
}
const features: Record<keyof typeof terrainCodes,string>={O:'meadow',A:'crop',F:'wood',S:'grove',H:'hill',G:'gully',C:'cliff',M:'marsh',I:'meadow',V:'meadow'}
const waterRelief=new Set(['L','R'])
export function artworkTile(terrain:ArtworkTerrain,index:number,height:number,manual?:TileOverrides):EditorTile {
  const code=terrain.rows[Math.floor(index/10)].slice(index%10*3,index%10*3+3)
  const land=code[0] as keyof typeof terrainCodes, water=code[1] as keyof typeof waterCodes, way=code[2] as keyof typeof routeCodes
  const blockedWater=waterRelief.has(water)
  const kind=terrain.routeEdits?.[index]??terrain.routeRows?.[Math.floor(index/10)]?.[index%10] as keyof typeof routeKindCodes|undefined
  const typed=kind!==undefined
  const road=typed?['R','B','V','D','U'].includes(kind):way!=='N'
  const crossing=typed?['B','F','V','D'].includes(kind)||kind==='?'&&way==='X':way==='X'
  const layers:Pick<TerrainLayers,'surface'|'vegetation'|'structures'|'road'|'water'|'passable'>={
    surface:blockedWater||land==='M'?'waterlogged':['C','H','G'].includes(land)?'rough':['A','F','S'].includes(land)?'soft':'firm',
    vegetation:land==='F'?'forest':land==='S'||land==='M'?'sparse':'none',
    structures:land==='V'?'buildings':land==='I'?'industrial':'none',
    road:road?'road':'none',water:water==='L'?'pond':water==='R'?'river':land==='M'?'wetland':water==='B'?'wetland':'none',
    passable:crossing||kind==='U'||(!blockedWater&&land!=='C')
  }
  const relief:ReliefKind=blockedWater?'water':land==='G'?'gully':land==='H'||land==='C'?'slope':land==='M'||water==='B'?'floodplain':'plain'
  const label=[blockedWater?waterCodes[water]:terrainCodes[land],water==='B'?'Берег':'',typed?routeKindCodes[kind]:way==='N'?'':routeCodes[way]].filter(Boolean).join(' · ')
  const tile:EditorTile={feature:water==='L'?'lake':water==='R'?'river':features[land],
    overrides:combineOverrides(combineOverrides({layers,relief,label,elevationM:height},manual),terrain.edits?.[index])}
  if(typed){
    const infrastructure:Partial<Record<keyof typeof routeKindCodes,string>>={R:'road',T:'dirt-road',P:'footpath',L:'railway',B:'bridge',F:'ford',V:'viaduct',D:'dam',U:'tunnel'}
    tile.infrastructure=infrastructure[kind]
    if(kind==='?'&&way==='X')tile.infrastructure='crossing'
    if(!tile.infrastructure&&land==='I')tile.infrastructure='plant'
    if(kind==='L')tile.overrides!.layers!.surface='rough'
    else if(kind==='P'||kind==='T')tile.overrides!.layers!.surface='firm'
  }else if(way==='X')tile.infrastructure='bridge'
  else if(land==='I')tile.infrastructure='plant'
  else if(way==='T')tile.infrastructure='road'
  if(land==='V')tile.settlement='village'
  return tile
}
