import {WORKSHOP_COLS as COLS,WORKSHOP_ROWS as ROWS,type EditorMap} from '../core/maps/mapWorkshop'
import {createMapArtStructure} from './mapArtStructure'

type Anchor={id:string;kind:string;bounds:[number,number,number,number];center:[number,number];areaFraction:number;elevationMetres:[number,number];mustBeVisible:true}
type RouteAnchor={id:string;kind:string;points:[number,number][];widthMetres:[number,number];surface:string}
const round=(n:number)=>Math.round(n*10000)/10000

function connected(indices:number[]):number[][] {
  const remaining=new Set(indices),groups:number[][]=[]
  for(const first of indices){
    if(!remaining.delete(first))continue
    const group=[first]
    for(const i of group)for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
      const x=i%COLS+dx,y=Math.floor(i/COLS)+dy,next=y*COLS+x
      if(x>=0&&x<COLS&&y>=0&&y<ROWS&&remaining.delete(next))group.push(next)
    }
    groups.push(group)
  }
  return groups
}

// These are coarse semantic anchors, not a land survey. Bounds, centers and
// areas describe the author's intended neighborhood and scale. Topology,
// inventory and relative height/order matter; literal rectangular outlines and
// pointwise route coordinates do not.
export function mapArtSpatialAnchors(map:EditorMap){
  const structure=createMapArtStructure(map),{tiles}=structure,regions:Anchor[]=[]
  const counters=new Map<string,number>()
  function add(kind:string,cells:number[]){
    const count=(counters.get(kind)??0)+1;counters.set(kind,count)
    const xs=cells.map(i=>i%COLS),ys=cells.map(i=>Math.floor(i/COLS)),zs=cells.map(i=>tiles[i].elevationM)
    regions.push({id:kind+'-'+count,kind,
      bounds:[Math.min(...xs)/COLS,Math.min(...ys)/ROWS,(Math.max(...xs)+1)/COLS,(Math.max(...ys)+1)/ROWS].map(round) as Anchor['bounds'],
      center:[round(xs.reduce((n,x)=>n+x+.5,0)/cells.length/COLS),round(ys.reduce((n,y)=>n+y+.5,0)/cells.length/ROWS)],
      areaFraction:round(cells.length/(COLS*ROWS)),elevationMetres:[Math.min(...zs),Math.max(...zs)],mustBeVisible:true})
  }
  for(const water of['pond','river'] as const){
    const cells=tiles.flatMap((tile,i)=>tile.cell.layers.water===water?[i]:[])
    for(const group of connected(cells))add(water==='pond'?'lake':'river',group)
  }
  for(const group of connected(structure.barrierCells))add('cliff-barrier',group)
  for(const footprint of structure.footprints)add(footprint.kind,footprint.cells)
  const dry=tiles.filter(t=>t.cell.layers.water==='none').map(t=>t.elevationM)
  if(dry.length){
    const low=Math.min(...dry),high=Math.max(...dry),span=high-low
    // Relative height alone must not turn a small ordinary undulation into a
    // plateau. Only genuinely elevated, flat authored ground forms this region.
    if(span>=40){
      const highFlat=tiles.flatMap((tile,i)=>tile.cell.layers.water==='none'&&tile.elevationM>=low+span*.7&&tile.cell.visual?.relief==='plain'?[i]:[])
      for(const cells of connected(highFlat))if(cells.length>=3)add(map.baseId==='plateau'?'plateau':'elevated-flat-ground',cells)
    }
  }
  // Explicit terrain tools are intent, even on a steppe base. A painted
  // southern mountain has ridge relief, so the flat-summit detector above
  // cannot represent it. Do not promote procedural base undulations.
  const authoredHighland=map.cells.flatMap((cell,i)=>
    ['hill','ridge'].includes(cell.feature??'')||cell.overrides?.relief==='ridge'?[i]:[])
  for(const cells of connected(authoredHighland)){
    if(cells.length<3)continue
    const represented=regions.some(region=>['plateau','elevated-flat-ground','elevated-landmass'].includes(region.kind)&&
      cells.filter(i=>{const x=(i%COLS+.5)/COLS,y=(Math.floor(i/COLS)+.5)/ROWS;return x>=region.bounds[0]&&x<=region.bounds[2]&&y>=region.bounds[1]&&y<=region.bounds[3]}).length>=cells.length*.8)
    if(!represented)add('elevated-landmass',cells)
  }
  regions.sort((a,b)=>a.bounds[1]-b.bounds[1]||a.bounds[0]-b.bounds[0])
  const overlapsX=(a:Anchor,b:Anchor)=>Math.min(a.bounds[2],b.bounds[2])>Math.max(a.bounds[0],b.bounds[0])
  const northToSouth:{north:string;south:string}[]=[]
  for(const north of regions){
    const south=regions.filter(a=>a.id!==north.id&&a.bounds[1]>=north.bounds[3]&&overlapsX(north,a))
    const nearest=Math.min(...south.map(a=>a.bounds[1]))
    for(const a of south)if(a.bounds[1]===nearest)northToSouth.push({north:north.id,south:a.id})
  }
  const overlapsY=(a:Anchor,b:Anchor)=>Math.min(a.bounds[3],b.bounds[3])>Math.max(a.bounds[1],b.bounds[1])
  const westToEast:{west:string;east:string}[]=[]
  for(const west of regions){
    const east=regions.filter(a=>a.id!==west.id&&a.bounds[0]>=west.bounds[2]&&overlapsY(west,a))
    const nearest=Math.min(...east.map(a=>a.bounds[0]))
    for(const a of east)if(a.bounds[0]===nearest)westToEast.push({west:west.id,east:a.id})
  }
  const elevationOrder:{lower:string;higher:string}[]=[]
  for(const higher of regions.filter(r=>r.kind==='plateau'||r.kind==='elevated-flat-ground'||r.kind==='elevated-landmass')){
    const below=regions.filter(a=>a.id!==higher.id&&overlapsX(a,higher)&&a.elevationMetres[1]+20<higher.elevationMetres[0])
    for(const lower of below)elevationOrder.push({lower:lower.id,higher:higher.id})
  }
  const routes:RouteAnchor[]=structure.routes.map(({kind,sourcePoints},i)=>({
    id:'route-'+(i+1),kind,points:sourcePoints.map(p=>[round(p.x/COLS),round(p.y/ROWS)]),
    widthMetres:kind==='footpath'?[1,2]:kind==='dirt-road'?[3,4]:kind==='railway'?[3,5]:kind==='highway'?[10,18]:[5,8],
    surface:kind==='footpath'?'single-file footpath; one worn line, no paired wheel ruts'
      :kind==='dirt-road'?'unpaved vehicle road':kind==='railway'?'railway track':kind==='highway'?'highway':'vehicle road',
  }))
  return{coordinates:'Normalized [0,1], origin top-left; x increases east, y increases south; bounds are [west,north,east,south]. Coordinates are coarse schematic location and scale hints, not surveyed boundaries or mandatory waypoints.',
    interpretation:'Realize all named regions in their broad intended neighborhoods, with plausible independent shapes and sizes. Bounds, centers and areaFraction are approximate placement and scale hints, never clipping rectangles or exact silhouettes. Shores, ridge crests, plateau rims, settlement margins and route alignments may extend across source cell boundaries and beyond the schematic bounds. Preserve regional identity, relative north-to-south and side relationships, elevation hierarchy, dry passages and separate bypasses. A plateau is broad elevated ground, not a little isolated hill. Give neighboring lakes and cliff sections distinct eroded outlines and locally different widths; do not reproduce parallel strips or mirrored twins. Routes specify the complete logical graph: preserve each connection, including transverse roads, and shared junction identities, but reposition junctions and reshape alignments naturally around terrain, drainage and settlement access. Route points show approximate corridors, not mandatory points to trace. Preserve frame side connections and intentional barrier crossings, do not create extra through-roads or close designed gaps. Natural curved roads and paths must have a plausible terrain reason; legitimate straight field roads and engineered alignments are allowed. Follow route kind and physical widthMetres rather than guide stroke width. A footpath is a single narrow worn line for people, without a vehicle carriageway or paired wheel ruts.',
    regions,northToSouth,westToEast,elevationOrder,routes}
}
