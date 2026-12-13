import { settlementStamp, WORKSHOP_COLS, WORKSHOP_ROWS } from '../core/maps/mapWorkshop'
import { CATALOG, itemById, matchTools, workshopTerms } from '../core/maps/workshopCatalog'
import {workshopWords} from '../core/maps/workshopLanguage'

export interface MapCommentStep { id: string; cells: number[]; region: string }
export interface MapCommentPlan { steps: MapCommentStep[]; message?: string }

type Side = 'left' | 'right' | 'top' | 'bottom' | 'center'
type Axis = 'column' | 'row'
interface Place { sides: Set<Side>; edge: boolean; axis?: Axis }

const sideWords: Record<Side, RegExp> = {
  left: /^(?:left|ліворуч|зліва|лів(?:а|ої|ий|у|ому)|слева|лев(?:о|ая|ой|ый|ую|ом|ого))$/,
  right: /^(?:right|праворуч|справа|прав(?:а|ої|ий|у|ому|о|ая|ой|ый|ую|ом|ого))$/,
  top: /^(?:top|upper|above|зверху|угорі|верхн(?:я|ій|ього)|сверху|наверху|вверху|верх|верхн(?:его|ем|ий|ей|яя|юю))$/,
  bottom: /^(?:bottom|lower|below|знизу|унизу|нижн(?:я|ій|ього)|снизу|внизу|низ|нижн(?:его|ем|ий|ей|яя|юю))$/,
  center: /^(?:center|centre|middle|посередині|центр(?:і|е|у|а)?|посередине|середин(?:і|е|у|ы|а))$/,
}
const labels: Record<Side,string> = {left:'слева',right:'справа',top:'сверху',bottom:'снизу',center:'в центре'}
const verbs = /^(?:нарисуй(?:те)?|провед(?:и|ите)|пролож(?:и|ите)|добав(?:ь|ьте|ить)|нанес(?:и|ите|ти)|размест(?:и|ите|ить)|постав(?:ь|ьте|ить)|посад(?:и|ите|ить)|созда(?:й|йте|ть)|постро(?:й|йте|ить)|провести|проложить|нарисовать|сдела(?:й|йте|ть))$/
const connectors = new Set(['в','во','по','на','к','у','вдоль','через','с','со','из','части','часть','половине','половину','стороне','стороны','сторону','выделение','выделении','выделенного','выделенной','участка','участке','района','области','полигоне','весь','всю','все','всей','всему','всем','целиком','полностью','углу','угол','угла'])
const edgeWords = new Set(['край','краю','крае','края','кромке','кромки','границе','границы','периметру','периметр'])
for(const word of ['the','a','an','at','on','in','to','of','along','through','from','side','part','area','half','selected','selection','all','whole','please','and','with','у','до','від','через','уздовж','вздовж','частині','половині','стороні','ділянці','ділянки','виділенні','всю','усю','увесь','куті'])connectors.add(word)
for(const word of ['edge','border','perimeter','краї','межі','краєм'])edgeWords.add(word)
const localizedVerb=/^(?:draw|add|place|put|build|create|paint|нарисуй|намалюй(?:те)?|проведи|проклади|додай(?:те)?|нанеси|розмісти|постав|посади|створи|побудуй|зроби)$/
const settlementIds = new Set(CATALOG.settlements.map(item=>item.id))
const siteIds = new Set(CATALOG.infrastructure.filter(item=>!item.linear).map(item=>item.id))
const col = (index:number) => index % WORKSHOP_COLS
const row = (index:number) => Math.floor(index / WORKSHOP_COLS)

function position(words: string[]): Place | null {
  const place: Place = {sides:new Set(), edge:false}
  for (const word of words) {
    const side = (Object.keys(sideWords) as Side[]).find(key => sideWords[key].test(word))
    if (side) { place.sides.add(side); continue }
    if (edgeWords.has(word)) { place.edge=true; continue }
    if (/^(?:горизонтально|вертикально|horizontal|horizontally|vertical|vertically)$/.test(word)) {
      const axis = /^(?:вертикально|vertical|vertically)$/.test(word) ? 'column' : 'row'
      if (place.axis && place.axis!==axis) return null
      place.axis=axis; continue
    }
    if (!connectors.has(word) && !verbs.test(word) && !localizedVerb.test(word)) return null
  }
  const {sides} = place
  if (sides.has('left') && sides.has('right') || sides.has('top') && sides.has('bottom')
    || sides.has('center') && (sides.size>1 || place.edge)) return null
  return place
}

function parseClause(text: string): {id:string; place:Place} | null {
  const matches=matchTools(text)
  if (matches.length!==1) return null
  const id=matches[0], words=workshopWords(text)
  const terms=workshopTerms(itemById.get(id)!).map(workshopWords)
    .sort((a,b)=>b.length-a.length)
  for (let at=0; at<words.length; at++) {
    const term=terms.find(parts=>parts.every((part,i)=>words[at+i]?.startsWith(part)))
    if (!term) continue
    const place=position([...words.slice(0,at),...words.slice(at+term.length)])
    if (place) return {id,place}
  }
  return null
}

function bounds(cells: number[]) {
  const xs=cells.map(col), ys=cells.map(row)
  return {left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys)}
}

function closest(cells: number[], x: number, y: number): number {
  return cells.reduce((best,i)=>Math.hypot(col(i)-x,row(i)-y)<Math.hypot(col(best)-x,row(best)-y) ? i : best)
}

/** One selected cell per row or column keeps linear tools one cell wide even in a broad lasso. */
function trace(cells: number[], axis: Axis, sides: Set<Side>, center: number): number[] {
  const groups=new Map<number,number[]>()
  const vertical=axis==='column', position=vertical ? col : row
  for (const i of cells) {
    const key=vertical ? row(i) : col(i)
    const group=groups.get(key)
    if (group) group.push(i)
    else groups.set(key,[i])
  }
  const score=(i:number) => sides.has(vertical?'left':'top') ? position(i)
    : sides.has(vertical?'right':'bottom') ? -position(i) : Math.abs(position(i)-center)
  return [...groups.values()].map(group=>group.reduce((best,i)=>score(i)<score(best)?i:best))
}

function targets(id:string, place:Place, selection:number[], seed:number): number[] {
  const box=bounds(selection), x=(box.left+box.right)/2, y=(box.top+box.bottom)/2
  const {sides,edge}=place
  const xSide=sides.has('left') || sides.has('right'), ySide=sides.has('top') || sides.has('bottom')
  const region=selection.filter(i=>(!sides.has('left') || col(i)<=x) && (!sides.has('right') || box.right===box.left || col(i)>x)
    && (!sides.has('top') || row(i)<=y) && (!sides.has('bottom') || box.bottom===box.top || row(i)>y))
  if (!region.length) return []
  if (edge && !sides.size) {
    const selected=new Set(region)
    return region.filter(i=>col(i)===0 || col(i)===WORKSHOP_COLS-1
      || ![i-1,i+1,i-WORKSHOP_COLS,i+WORKSHOP_COLS].every(k=>selected.has(k)))
  }
  if (itemById.get(id)!.linear || (edge && sides.size===1)) {
    const axis=place.axis ?? (xSide ? 'column' : ySide ? 'row' : box.bottom-box.top>=box.right-box.left ? 'column' : 'row')
    return trace(region,axis,sides,axis==='column'?x:y)
  }
  const part=bounds(region)
  const mark=closest(region,(part.left+part.right)/2,(part.top+part.bottom)/2)
  if (settlementIds.has(id)) {
    const stamp=new Set(settlementStamp(mark,id,seed))
    return region.filter(i=>stamp.has(i))
  }
  if (siteIds.has(id)) return [mark]
  if (sides.has('center')) {
    const core=region.filter(i=>Math.abs(col(i)-x)<=(box.right-box.left+1)/5 && Math.abs(row(i)-y)<=(box.bottom-box.top+1)/5)
    return core.length ? core : [mark]
  }
  return region
}

// A path inside the lasso gives the road and its destination distinct cells,
// even where a concave selection has a notch or touches the edge of the map.
function routeFrom(start:number, cells:number[]): number[] {
  const allowed=new Set(cells), parents=new Map<number,number>([[start,start]]), queue=[start]
  for (let i=0; i<queue.length; i++) {
    const here=queue[i]
    for (const next of [here+1,here-1,here+WORKSHOP_COLS,here-WORKSHOP_COLS]) {
      if (Math.abs(col(next)-col(here))>1 || !allowed.has(next) || parents.has(next)) continue
      parents.set(next,here)
      queue.push(next)
    }
  }
  const path=[queue[queue.length-1]]
  while (path[0]!==start) path.unshift(parents.get(path[0])!)
  return path
}

const groundIds=new Set(CATALOG.features.map(item=>item.id))
const laneIds=new Set(['road','highway','dirt-road','footpath','railway'])

function connectedLayout(text:string, cells:number[], seed:number): MapCommentStep[] | null {
  // A settlement may sit in a ground feature and connect to a named site.
  // Parse each noun phrase using the same catalog and spatial vocabulary as a brush.
  const [site,link,...extraLinks]=text.split(/\s+(?:с|со|з|із|with)\s+/)
  if (extraLinks.length || !site) return null
  const [settlement,ground,...extraGround]=site.split(/\s+(?:в|на|у|in|on)\s+/)
  if (extraGround.length || (!link && !ground)) return null
  const origin=parseClause(settlement)
  if (!origin || !settlementIds.has(origin.id)) return null
  const settlementCells=targets(origin.id,origin.place,cells,seed)
  if (!settlementCells.length) return null
  const steps:MapCommentStep[]=[]
  if (ground) {
    const terrain=parseClause(ground)
    if (!terrain || !groundIds.has(terrain.id)) return null
    steps.push({id:terrain.id,cells:targets(terrain.id,terrain.place,cells,seed),region:''})
  }
  steps.push({id:origin.id,cells:settlementCells,region:''})
  if (!link) return steps
  const [lane,destination,...extra]=link.split(/\s+(?:к|ко|до|to)\s+/)
  if (!destination || extra.length) return null
  const line=parseClause(lane), end=parseClause(destination)
  if (!line || !laneIds.has(line.id) || !end || !(siteIds.has(end.id) || end.id==='tunnel')) return null
  if (line.place.sides.size || end.place.sides.size || end.place.edge || line.place.edge || line.place.axis || end.place.axis) return null
  const box=bounds(settlementCells)
  const path=routeFrom(closest(settlementCells,(box.left+box.right)/2,(box.top+box.bottom)/2),cells)
  if (path.length<2) return null
  const endpoint=path.pop()!
  // Give a tunnel portal a hillside; the editor's terrain rules require it.
  if (end.id==='tunnel') steps.push({id:'hill',cells:[endpoint],region:'у входа в тоннель'})
  steps.push({id:line.id,cells:path,region:''},{id:end.id,cells:[endpoint],region:''})
  return steps
}

const fallback: MapCommentPlan = {steps:[],message:'Уточните объект и место: например, «дорога вдоль левого края, лес справа». Можно выбрать объект из каталога или сохранить заметку.'}

export function planMapComment(text:string, selection:readonly number[], seed=0): MapCommentPlan {
  const cells=[...new Set(selection)].filter(i=>Number.isInteger(i) && i>=0 && i<WORKSHOP_ROWS*WORKSHOP_COLS).sort((a,b)=>a-b)
  const source=text.trim().toLowerCase().replace(/ё/g,'е')
  if (!cells.length || !source || /[^\p{L}\s,;.!?'’\-—–]/u.test(source)) return fallback
  const clauses=source.split(/\s*[,.;!\n]+\s*|\s+(?:и|а|затем|потом|і|та|потім|and|then)\s+/u).map(s=>s.replace(/^(?:и|а|затем|потом|і|та|потім|and|then)\s+/u,'').trim()).filter(Boolean)
  const steps:MapCommentStep[]=[]
  const painted=new Set<string>()
  for (const clause of clauses) {
    const parsed=parseClause(clause)
    if (!parsed) {
      const connected=connectedLayout(clause,cells,seed)
      if (!connected) return fallback
      steps.push(...connected)
      continue
    }
    const {id,place}=parsed, indices=targets(id,place,cells,seed)
    if (!indices.length) return fallback
    const item=itemById.get(id)!
    if (place.axis && !item.linear) return fallback
    const slot=settlementIds.has(id) ? 'settlement' : CATALOG.infrastructure.some(i=>i.id===id) ? 'infrastructure' : 'feature'
    // Conflicting descriptions must not silently replace an earlier object in the same layer.
    for (const i of indices) {
      const key=slot+':'+i
      if (painted.has(key)) return fallback
      painted.add(key)
    }
    const region=[...place.sides].map(side=>labels[side]).join(' ')
      || (place.edge?'по краю':place.axis==='column'?'вертикально':place.axis==='row'?'горизонтально':'')
    steps.push({id,cells:indices,region})
  }
  return steps.length ? {steps} : fallback
}
