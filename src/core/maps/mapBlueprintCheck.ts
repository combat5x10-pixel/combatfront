import {WORKSHOP_COLS, WORKSHOP_ROWS, tileInfo, type EditorMap} from './mapWorkshop'
import {workshopCrossings} from './workshopCrossings'
import {itemById} from './workshopCatalog'
import type {ArtworkTerrain} from './workshopArtworkTerrain'

export interface BlueprintDifference {reason:string; cells:number[]}
const featureLandform:Record<string,string>={hill:'H',ridge:'H',spoil:'H',basin:'L',pit:'L',gully:'L'}
const terrainCover:Record<string,string>={
  wood:'F', grove:'FS', scrub:'SF', orchard:'FS', meadow:'O', crop:'A', marsh:'M',
  hill:'HC', ridge:'HC', cliff:'C', gully:'G', quarry:'GHCI', pit:'GH',
  embankment:'H', spoil:'H', boulder:'HC',
}

function sampledRing(index:number, distance:number) {
  const positions:number[]=[]
  const col=index%WORKSHOP_COLS, row=Math.floor(index/WORKSHOP_COLS)
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
    const x=col+distance*dx, y=row+distance*dy
    if((dx || dy) && x>=0 && x<WORKSHOP_COLS && y>=0 && y<WORKSHOP_ROWS)positions.push(y*WORKSHOP_COLS+x)
  }
  return positions
}

// Two grid steps are 1 km. Use the project's heights to locate a pronounced
// local summit or depression, then compare shapes, never estimated metres.
function checkProminentHeights(map:EditorMap,terrain:ArtworkTerrain,mark:(reason:string,index:number)=>void) {
  if(terrain.projection!=='orthographic' || !terrain.reliefRows)return
  const relief=terrain.reliefRows.join('')
  const tiles=map.cells.map((_,i)=>tileInfo(map,i))
  tiles.forEach((tile,i)=>{
    const layers=tile.cell.layers
    const code=terrain.rows[Math.floor(i/WORKSHOP_COLS)].slice(i%WORKSHOP_COLS*3,i%WORKSHOP_COLS*3+3)
    if(relief[i]==='?' || ['F','I','V'].includes(code[0]) || code[1]!=='D' ||
      layers.structures!=='none' || layers.vegetation==='forest' || layers.water!=='none')return
    const adjacent=sampledRing(i,1), ring=sampledRing(i,2)
    if(ring.length<5)return // outside the field there is no observed landform
    const far=ring.map(j=>tile.elevationM-tiles[j].elevationM)
    const near=adjacent.map(j=>tile.elevationM-tiles[j].elevationM)
    const majority=Math.floor(far.length/2)+1
    const summit=near.every(d=>d>=0) && far.filter(d=>d>=40).length>=majority
    const basin=near.every(d=>d<=0) && far.filter(d=>d<=-40).length>=majority
    if(!summit && !basin)return
    const area=[i,...adjacent], expected=summit?'H':'L'
    if(area.some(j=>relief[j]===expected) || area.filter(j=>relief[j]!=='?').length<Math.ceil(area.length/2))return
    mark(summit?'Не подтверждена вершина по сетке высот':'Не подтверждена впадина по сетке высот',i)
  })
}

type Mark = (reason:string, index:number) => void
const distance = (a:number,b:number) => Math.max(Math.abs(a % WORKSHOP_COLS - b % WORKSHOP_COLS),
  Math.abs(Math.floor(a / WORKSHOP_COLS) - Math.floor(b / WORKSHOP_COLS)))
const near = (cell:number, area:readonly number[]) => area.some(other => distance(cell,other)<=1)

function regions(cells:readonly number[]):number[][] {
  const remaining=new Set(cells), result:number[][]=[]
  for(const first of remaining){
    const part=[first]
    remaining.delete(first)
    for(let pos=0;pos<part.length;pos++){
      for(const next of sampledRing(part[pos],1))if(remaining.delete(next))part.push(next)
    }
    result.push(part)
  }
  return result
}

// Report one representative position for each affected stretch or district.
function center(cells:readonly number[]):number {
  const col=cells.reduce((sum,i)=>sum+i%WORKSHOP_COLS,0)/cells.length
  const row=cells.reduce((sum,i)=>sum+Math.floor(i/WORKSHOP_COLS),0)/cells.length
  const score=(i:number)=>(i%WORKSHOP_COLS-col)**2+(Math.floor(i/WORKSHOP_COLS)-row)**2
  return cells.reduce((best,i)=>score(i)<score(best)?i:best)
}

function checkCorridors(planned:number[], observed:number[], name:'Русло'|'Дорога', mark:Mark) {
  const found=regions(observed)
  const coveredTraces=new Set<string>()
  for(const route of regions(planned)){
    const inCorridor=observed.filter(i=>near(i,route))
    // The strip allows bends. One continuous trace in that strip must still
    // reach all the planned portions: disconnected pieces cannot pass as a route.
    const missing=route.filter(i=>!near(i,inCorridor))
    if(missing.length){
      for(const gap of regions(missing))mark(name==='Русло'?'Русло проходит в другом месте':'Не найдена запланированная дорога',center(gap))
    }else{
      const connected=regions(inCorridor).find(trace=>route.every(i=>near(i,trace)))
      if(!connected){
        mark(name==='Русло'?'Русло прерывается':'Участки дороги не связаны',center(route))
      }else{
        // A single observed line halfway between two separate parallel routes
        // cannot account for both. A natural junction can share a few cells.
        const signature=connected.sort((a,b)=>a-b).join(',')
        if(coveredTraces.has(signature))mark(name==='Русло'?'Не видно отдельного русла':'Не видно отдельной дороги',center(route))
        coveredTraces.add(signature)
      }
    }
  }
  for(const trace of found){
    const outside=trace.filter(i=>!near(i,planned))
    for(const part of regions(outside)){
      // Small access tracks can naturally emerge around farms and villages.
      if(name==='Русло' || part.length>=3)mark(name==='Русло'?'Русло вне проектного коридора':'Дополнительная дорога',center(part))
    }
  }
}

// Match individual crossings one-to-one. Nearest candidates go first; allow
// reassignment if two adjacent design anchors compete for one observed deck.
function checkCrossings(anchors:number[][], actual:number[], mark:Mark) {
  const candidates=anchors.map(anchor=>actual.map((cell,index)=>({index,d:Math.min(...anchor.map(i=>distance(cell,i)))}))
    .filter(item=>item.d<=1).sort((a,b)=>a.d-b.d))
  const owner=new Map<number,number>()
  function match(anchor:number,visited:Set<number>):boolean {
    for(const {index} of candidates[anchor]){
      if(visited.has(index))continue
      visited.add(index)
      const previous=owner.get(index)
      if(previous===undefined || match(previous,visited)){
        owner.set(index,anchor)
        return true
      }
    }
    return false
  }
  const order=anchors.map((_,i)=>i).sort((a,b)=>candidates[a].length-candidates[b].length ||
    (candidates[a][0]?.d??Infinity)-(candidates[b][0]?.d??Infinity))
  for(const i of order)if(!match(i,new Set()))mark('Не видна запланированная переправа',center(anchors[i]))
  actual.forEach((cell,i)=>{if(!owner.has(i))mark('Дополнительная переправа',cell)})
}

/** Compare the intended geography with independently observed pixels. The
 * actual 200-cell review remains unchanged for movement and combat rules. */
export function compareMapBlueprint(map:EditorMap, terrain:ArtworkTerrain):BlueprintDifference[] {
  if(terrain.source==='project')return []
  const differences=new Map<string,Set<number>>()
  function mark(reason:string,i:number) {
    if(!differences.has(reason))differences.set(reason,new Set())
    differences.get(reason)!.add(i)
  }
  const tiles=map.cells.map((_,i)=>tileInfo(map,i))
  const codes=terrain.rows.flatMap(row=>row.match(/.{3}/g)!)
  const where=(accept:(i:number)=>boolean)=>map.cells.flatMap((_,i)=>accept(i)?[i]:[])
  const plannedRivers=where(i=>tiles[i].cell.layers.water==='river')
  const channels=where(i=>codes[i][1]==='R')
  const streams=where(i=>map.cells[i].feature==='stream')
  const observedRivers=where(i=>codes[i][1]==='R' || codes[i][1]==='B' &&
    (near(i,streams) || near(i,channels) && near(i,plannedRivers)))
  checkCorridors(plannedRivers,observedRivers,'Русло',mark)

  const crossings=workshopCrossings(map).map(group=>group.cells)
  const crossingCells=new Set(crossings.flat())
  checkCrossings(crossings,terrain.crossingCenters??where(i=>codes[i][2]==='X'),mark)
  const routes=where(i=>tiles[i].cell.layers.road==='road' || !!itemById.get(tiles[i].infrastructure??'')?.linear)
  // Include crossings in the road network; a single planned bridge with no
  // connecting road is already checked separately as a landmark.
  if(routes.some(i=>!crossingCells.has(i))){
    checkCorridors(routes,where(i=>codes[i][2]!=='N'),'Дорога',mark)
  }
  const lakes=where(i=>tiles[i].cell.layers.water==='pond')
  const visibleLakes=where(i=>codes[i][1]==='L')
  for(const lake of regions(lakes))if(lake.filter(i=>near(i,visibleLakes)).length<Math.ceil(lake.length/2))
    mark('Не виден запланированный водоём',center(lake))
  for(const lake of regions(visibleLakes))if(!lake.some(i=>near(i,lakes)))mark('Водоём вне проекта',center(lake))

  function checkAreas(planned:number[], matches:(i:number)=>boolean, reason:string){
    const visible=where(matches)
    for(const area of regions(planned)){
      // One surviving corner must not stand in for a whole lake, cliff band
      // or settlement. Permit natural boundaries within the survey-cell margin,
      // while requiring at least half of the authored area to be represented.
      const represented=area.filter(i=>near(i,visible)).length
      if(represented<Math.ceil(area.length/2))mark(reason,center(area))
    }
  }
  checkAreas(where(i=>!!tiles[i].settlement || tiles[i].cell.layers.structures==='buildings'),
    i=>codes[i][0]==='V' || codes[i][0]==='I','Не видна застройка в районе поселения')
  checkAreas(where(i=>tiles[i].cell.layers.structures==='industrial'),i=>codes[i][0]==='I' || codes[i][0]==='V',
    'Не видна промышленная площадка')
  const designedBuildings=where(i=>tiles[i].cell.layers.structures!=='none' || !!tiles[i].settlement)
  const designedIndustry=where(i=>tiles[i].cell.layers.structures==='industrial')
  for(const area of regions(where(i=>codes[i][0]==='V' && !near(i,designedBuildings))))
    mark('Поселение вне проекта',center(area))
  for(const area of regions(where(i=>codes[i][0]==='I' && !near(i,designedIndustry))))
    mark('Промышленная площадка вне проекта',center(area))
  const relief=terrain.reliefRows?.join('')
  for(const [feature,covers] of Object.entries(terrainCover)){
    const planned=where(i=>map.cells[i].feature===feature && tiles[i].cell.layers.structures==='none' &&
      !['river','pond'].includes(tiles[i].cell.layers.water))
    if(!planned.length)continue
    const shape=featureLandform[feature]
    checkAreas(planned,i=>{
      const cover=codes[i][0]
      if(covers.includes(cover))return true
      // Under dense canopies and buildings, absence of visible relief is
      // inconclusive. Grassy mountains do not have to turn into bare rock.
      if(shape && (['F','V','I'].includes(cover) || relief &&
        (terrain.projection!=='orthographic' || relief[i]===shape || relief[i]==='?')))return true
      return false
    },'Не подтверждён район «'+itemById.get(feature)!.label+'»')
  }
  checkProminentHeights(map,terrain,mark)
  return Array.from(differences,([reason,cells])=>({reason,cells:[...cells].sort((a,b)=>a-b)}))
}

/** Advisory review only: the player may accept an image with findings.
 * Geography and photographic appearance remain separate observations;
 * manual gameplay edits never constitute evidence about image pixels. */
export function assessMapArtwork(map:EditorMap, terrain:ArtworkTerrain) {
  const {source:_source,edits:_edits,...observed}=terrain
  const localDifferences=compareMapBlueprint(map,observed)
  const layout=terrain.layoutReview
  // A schematic survey is not a cadastral outline. For the new source policy,
  // the independent visual verdict checks landmarks and route topology; cell
  // deviations remain diagnostics and the observed grid remains authoritative
  // for gameplay. Historical sources retain their previous local checks.
  const semantic=terrain.landscapeIntent==='natural-terrain-v1'
  const differences=semantic?[]:localDifferences.slice()
  if(semantic && (!layout || !terrain.photoReview))
    differences.push({reason:'Не завершена проверка географии и естественности ландшафта.',cells:[]})
  // Camera orientation is an independent observation. A contradictory generic
  // photographic verdict must not override a visibly directional projection.
  if(semantic && terrain.projection==='directional')
    differences.push({reason:'Ракурс или направленное освещение искажают рельеф при перевороте карты.',cells:[]})
  if(layout && layout.status!=='matches'){
    for(const issue of layout.issues)differences.push({reason:issue,cells:[]})
  }
  const photo=terrain.photoReview
  const photoRejected=!!photo && photo.status!=='photographic'
  if(photoRejected){
    for(const issue of photo.issues)differences.push({reason:issue,cells:[]})
  }
  return {differences,localDifferences,photoRejected,reviewPassed:differences.length===0 && (!layout || layout.status==='matches') && !photoRejected}
}
