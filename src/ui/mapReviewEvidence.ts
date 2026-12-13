import {mapArtSpatialAnchors} from './mapArtSpatialAnchors'
import {routeKindCodes,terrainCodes,waterCodes} from '../../shared/workshop-art-grid'
import type {EditorMap} from '../core/maps/mapWorkshop'
import type {ArtworkTerrain} from '../core/maps/workshopArtworkTerrain'
const label:Record<string,string>={lake:'Озеро',river:'Река','cliff-barrier':'Обрыв',settlement:'Поселение',facility:'Промышленная площадка',plateau:'Плато','elevated-flat-ground':'Высокое ровное место','elevated-landmass':'Возвышенность',road:'Дорога','dirt-road':'Просёлочная дорога',footpath:'Тропа',railway:'Железная дорога',highway:'Шоссе'}
export const workshopCellRef=(i:number)=>String.fromCharCode(65+i%10)+(Math.floor(i/10)+1)
/** An inventory and transparent sample, not a new verdict or coordinate constraint. */
export function mapReviewEvidence(map:EditorMap,terrain:ArtworkTerrain){
 return reviewAnchorEvidence(mapArtSpatialAnchors(map),terrain)
}
export function reviewAnchorEvidence(anchors:ReturnType<typeof mapArtSpatialAnchors>,terrain:ArtworkTerrain){
 const observed=(cells:number[])=>{
  const counts=new Map<string,number>()
  for(const i of cells){
   const code=terrain.rows[Math.floor(i/10)].slice(i%10*3,i%10*3+3)
   const name=code[1]==='L'||code[1]==='R'?waterCodes[code[1]]:terrainCodes[code[0] as keyof typeof terrainCodes]
   counts.set(name,(counts.get(name)??0)+1)
  }
  return [...counts].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([k,n])=>k+' · '+n+' кл.').join(', ')
 }
 const verdict=(id:string)=>{
  const issues=terrain.layoutReview?.issues.filter(issue=>new RegExp('(^|[^a-zA-Z0-9-])'+id+'([^a-zA-Z0-9-]|$)','i').test(issue))??[]
  return issues.length?issues.join(' '):'Отдельный вердикт не сохранён; см. общие замечания.'
 }
 return [...anchors.regions.map(region=>{
  const [x0,y0,x1,y1]=region.bounds
  const cells=Array.from({length:200},(_,i)=>i).filter(i=>(i%10+.5)/10>=x0&&(i%10+.5)/10<=x1&&(Math.floor(i/10)+.5)/20>=y0&&(Math.floor(i/10)+.5)/20<=y1)
  return {id:region.id,label:label[region.kind]??region.kind,cells,observed:observed(cells),verdict:verdict(region.id)}
 }),...anchors.routes.map(route=>{
  const cells=[...new Set(route.points.map(([x,y])=>Math.min(19,Math.max(0,Math.floor(y*20)))*10+Math.min(9,Math.max(0,Math.floor(x*10)))))]
  const kinds=[...new Set(cells.map(i=>terrain.routeRows?.[Math.floor(i/10)]?.[i%10]??'?'))]
  return {id:route.id,label:label[route.kind]??route.kind,cells,observed:terrain.routeRows?kinds.map(k=>routeKindCodes[k as keyof typeof routeKindCodes]).join(', '):'Историческая проверка: тип пути не различался.',verdict:verdict(route.id)}
 })]
}
export function mapCellProvenance(map:EditorMap,terrain:ArtworkTerrain,i:number){
 const edits=terrain.edits?.[i],route=terrain.routeEdits?.[i]
 return {
  cover:terrain.source==='project'?'Историческое изображение по проекту':edits?.layers?'Снимок + ручные правки автора':'Распознано по снимку',
  route:route!==undefined?'Тип пути указан автором':terrain.routeRows?'Тип пути распознан по снимку':'Историческая проверка без различения типов',
  height:edits?.elevationM!==undefined?'Высота задана автором после проверки':map.cells[i].overrides?.elevationM!==undefined?'Высота задана автором в проекте':'Высота рассчитана из основы проекта',
  relief:({H:'Видно высокое место',L:'Видно низкое место',P:'Видна равнина','?':'Форма не определена'} as Record<string,string>)[terrain.reliefRows?.[Math.floor(i/10)]?.[i%10]??'?'],
 }
}
