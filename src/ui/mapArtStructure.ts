import {WORKSHOP_COLS as COLS,WORKSHOP_ROWS as ROWS,type EditorMap} from '../core/maps/mapWorkshop'
import {itemById,type WorkshopVisual} from '../core/maps/workshopCatalog'
import {crossingAxis} from '../core/maps/workshopCrossings'
import {surfaceCell} from './mapEditorSurface'

type Point={x:number;y:number}
type Route={kind:string;points:Point[];sourcePoints:Point[]}
type Tile=ReturnType<typeof surfaceCell>
type Footprint={kind:'settlement'|'facility';cells:number[]}
export type MapArtStructure={tiles:Tile[];footprints:Footprint[];barrierCells:number[];routes:Route[];seed:number}
type RGB=readonly[number,number,number]
const colors:Record<WorkshopVisual,RGB>={
  open:[153,163,127],field:[181,171,125],woods:[81,121,88],water:[80,139,157],
  wetland:[113,151,128],rock:[167,163,148],sand:[194,181,143],
  road:[153,163,127],trail:[153,163,127],rail:[153,163,127],bridge:[80,139,157],
  building:[153,163,127],industry:[153,163,127],
}
const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(n,hi))
const smooth=(n:number)=>{const t=clamp(n,0,1);return t*t*(3-2*t)}
const offsets=[[0,-1],[1,0],[0,1],[-1,0],[1,-1],[1,1],[-1,1],[-1,-1]] as const
const indexAt=(x:number,y:number)=>x>=0&&x<COLS&&y>=0&&y<ROWS?y*COLS+x:-1

function footprintRegions(tiles:Tile[]):Footprint[] {
  const facilities=tiles.map(tile=>{
    const item=tile.infrastructure&&itemById.get(tile.infrastructure)
    return !!item&&!item.linear&&(item.visual==='industry'||item.visual==='building'||item.id==='station')
  })
  const regions:Footprint[]=[]
  // Infrastructure and settlements are independent authored slots: a station
  // inside a village must not remove either semantic footprint.
  for(const kind of['settlement','facility'] as const){
    const present=kind==='settlement'?tiles.map(tile=>!!tile.settlement):facilities
    const seen=new Set<number>()
    present.forEach((occupied,first)=>{
      if(!occupied||seen.has(first))return
      const cells=[first];seen.add(first)
      for(const i of cells)for(const[dx,dy]of offsets){
        const next=indexAt(i%COLS+dx,Math.floor(i/COLS)+dy)
        if(next>=0&&!seen.has(next)&&present[next]){seen.add(next);cells.push(next)}
      }
      regions.push({kind,cells})
    })
  }
  return regions
}

// One continuous, seeded deformation is shared by the semantic land and its
// routes. Independent jitter would put roads in lakes or close the central pass.
// The two monotone shears preserve topology and frame contacts; their broad,
// non-repeating wavelengths give paired regions different silhouettes. This is
// only an approximate intent guide, never a proposed surveyed final boundary.
function terrainShift(point:Point,seed:number):number {
  const {x,y}=point,phase=(seed%997)/997*Math.PI*2
  const envelope=Math.sin(Math.PI*x/COLS)*Math.sin(Math.PI*y/ROWS)
  return envelope*(.72*Math.sin(.74*x+.25*y+phase*1.31)+.20*Math.sin(1.37*x+.47*y-phase))
}

function horizontalGain(y:number,seed:number):number {
  const phase=(seed%997)/997*Math.PI*2
  return Math.exp(.32*Math.sin(.55*y+phase)+.16*Math.sin(1.01*y+phase*2.1))
}

// A monotone projective stretch bends routes near the frame too, without
// pushing them outside it or leaving two almost straight edge rails. Its exact
// inverse also avoids a costly iterative lookup for every raster pixel.
export function mapArtGuidePoint(point:Point,seed:number):Point {
  const y=point.y+terrainShift(point,seed),gain=horizontalGain(y,seed)
  return{x:COLS*point.x*gain/(COLS+point.x*(gain-1)),y}
}

export function mapArtSourcePoint(point:Point,seed:number):Point {
  const gain=horizontalGain(point.y,seed)
  const x=COLS*point.x/(COLS*gain-point.x*(gain-1))
  let y=point.y
  // This shear's own-axis derivative is below .4, so inversion is stable.
  for(let i=0;i<10;i++)y=point.y-terrainShift({x,y},seed)
  return{x,y}
}

// Connected routes are paths, not independent cell symbols. First relax brush
// corners without moving shared junctions, then deform the entire geographic
// graph coherently. Logical source coordinates remain available as rough
// corridor hints; neither set of points commands exact photographic tracing.
function routePaths(tiles:Tile[]):Route[] {
  const items=tiles.map(tile=>{
    const item=tile.infrastructure&&itemById.get(tile.infrastructure)
    return item&&(item.linear||item.id==='station')?item:undefined
  })
  const nodes:Point[]=tiles.map((_,i)=>({x:i%COLS+.5,y:Math.floor(i/COLS)+.5}))
  type Edge={a:number;b:number;kind:string}
  const edges:Edge[]=[],adjacency:Map<number,number[]>=new Map()
  const add=(a:number,b:number,kind:string)=>{
    const id=edges.push({a,b,kind})-1
    for(const n of[a,b])adjacency.set(n,[...(adjacency.get(n)??[]),id])
  }
  const kindAt=(i:number,dx=0,dy=0)=>{
    const item=items[i]!
    // A cell has only one infrastructure slot. Painting a walking branch over
    // an existing road junction must not insert two footpath-width breaks in
    // the vehicle carriageway. Infer continuity only on the direction whose
    // opposite neighbors are the same road class, on dry passable ground.
    if(item.id==='footpath'&&(dx||dy)&&!tiles[i].blocked&&tiles[i].cell.layers.water==='none'){
      const before=items[indexAt(i%COLS-dx,Math.floor(i/COLS)-dy)]
      const after=items[indexAt(i%COLS+dx,Math.floor(i/COLS)+dy)]
      if(before&&after&&before.id===after.id&&['road','dirt-road','highway'].includes(before.id))return before.id
    }
    if(item.visual!=='bridge')return item.id==='station'?'railway':item.id
    const[ax,ay]=crossingAxis(tiles,i)
    for(const sign of[-1,1]){
      const other=items[indexAt(i%COLS+ax*sign,Math.floor(i/COLS)+ay*sign)]
      if(other&&other.visual!=='bridge')return other.id==='station'?'railway':other.id
    }
    return 'road'
  }
  const connects=(i:number,dx:number,dy:number)=>{
    const next=indexAt(i%COLS+dx,Math.floor(i/COLS)+dy)
    const a=items[i],b=items[next]
    if(!a||!b)return false
    if(a.visual!=='bridge'&&b.visual!=='bridge'&&(a.visual==='rail')!==(b.visual==='rail'))return false
    for(const [n,item]of[[i,a],[next,b]] as const)if(item.visual==='bridge'){
      const[ax,ay]=crossingAxis(tiles,n)
      if(!(dx===ax&&dy===ay||dx===-ax&&dy===-ay))return false
    }
    return true
  }
  items.forEach((item,i)=>{
    if(!item)return
    for(const[dx,dy]of offsets){
      const next=indexAt(i%COLS+dx,Math.floor(i/COLS)+dy)
      if(next<=i||!connects(i,dx,dy)||dx&&dy&&(connects(i,dx,0)||connects(i,0,dy)))continue
      const a=kindAt(i,dx,dy),b=kindAt(next,-dx,-dy)
      if(a===b)add(i,next,a)
      else{
        const middle=nodes.push({x:(nodes[i].x+nodes[next].x)/2,y:(nodes[i].y+nodes[next].y)/2})-1
        add(i,middle,a);add(middle,next,b)
      }
    }
  })
  // Only a route endpoint continues to the nearest frame edge. A road running
  // alongside the frame must not grow a spur at every boundary cell.
  items.forEach((item,i)=>{
    if(!item)return
    const links=adjacency.get(i)??[],{x,y}=nodes[i]
    if(links.length>1)return
    const candidates:Point[]=[]
    if(x===.5)candidates.push({x:0,y})
    if(x===COLS-.5)candidates.push({x:COLS,y})
    if(y===.5)candidates.push({x,y:0})
    if(y===ROWS-.5)candidates.push({x,y:ROWS})
    if(candidates.length){
      const edge=links.length?edges[links[0]]:undefined
      const other=edge&&nodes[edge.a===i?edge.b:edge.a]
      candidates.sort((a,b)=>other?Math.hypot(b.x-other.x,b.y-other.y)-Math.hypot(a.x-other.x,a.y-other.y):0)
      add(i,nodes.push(candidates[0])-1,kindAt(i))
    }else if(!links.length){
      add(nodes.push({x:x-.24,y:y+.04})-1,i,kindAt(i))
      add(i,nodes.push({x:x+.24,y:y-.04})-1,kindAt(i))
    }
  })
  const used=new Set<number>(),routes:Route[]=[]
  const terminal=(n:number,kind:string)=>{
    const links=adjacency.get(n)??[]
    return links.length!==2||links.some(e=>edges[e].kind!==kind)
  }
  function walk(first:number,start:number){
    const kind=edges[first].kind,indices=[start]
    let edgeId=first,at=start
    while(!used.has(edgeId)){
      used.add(edgeId)
      const edge=edges[edgeId]
      at=edge.a===at?edge.b:edge.a
      indices.push(at)
      if(terminal(at,kind))break
      const next=adjacency.get(at)!.find(e=>!used.has(e))
      if(next===undefined)break
      edgeId=next
    }
    const raw=indices.map(i=>nodes[i])
    let points=raw.map(p=>({...p}))
    for(let pass=0;pass<3;pass++)points=points.map((point,i)=>{
      if(!i||i===points.length-1)return point
      const a=points[i-1],b=points[i+1],origin=raw[i]
      const dx=(a.x+b.x)/4+point.x/2-origin.x,dy=(a.y+b.y)/4+point.y/2-origin.y
      const scale=Math.min(1,.30/Math.max(.0001,Math.hypot(dx,dy)))
      return{x:origin.x+dx*scale,y:origin.y+dy*scale}
    })
    routes.push({kind,points,sourcePoints:raw.map(point=>({...point}))})
  }
  edges.forEach((edge,i)=>{
    if(used.has(i))return
    if(terminal(edge.a,edge.kind))walk(i,edge.a)
    else if(terminal(edge.b,edge.kind))walk(i,edge.b)
  })
  edges.forEach((edge,i)=>{if(!used.has(i))walk(i,edge.a)})
  return routes
}

export function createMapArtStructure(map:EditorMap):MapArtStructure {
  const tiles=map.cells.map((_,i)=>surfaceCell(map,i))
  const barrierCells=tiles.flatMap((tile,i)=>tile.blocked&&tile.cell.layers.water==='none'&&tile.underlay==='rock'?[i]:[])
  return{tiles,footprints:footprintRegions(tiles),barrierCells,routes:routePaths(tiles).map(route=>({...route,points:route.points.map(point=>mapArtGuidePoint(point,map.seed))})),seed:map.seed}
}

// A smooth material/elevation field is a geometry guide only. There are no
// survey-grid edges, per-cell texture changes, contour ink, building stamps,
// labels or passability symbols for the image model to reproduce.
export function mapArtStructurePixels(structure:MapArtStructure,width:number,height:number):Uint8ClampedArray {
  const {tiles,footprints,seed}=structure
  const pixels=new Uint8ClampedArray(width*height*4)
  const settlements=new Set(footprints.filter(p=>p.kind==='settlement').flatMap(p=>p.cells))
  const facilities=new Set(footprints.filter(p=>p.kind==='facility').flatMap(p=>p.cells))
  const barriers=new Set(structure.barrierCells)
  const elevations=tiles.map(t=>t.elevationM),minimum=Math.min(...elevations),span=Math.max(40,Math.max(...elevations)-minimum)
  for(let py=0;py<height;py++)for(let px=0;px<width;px++){
    const x=(px+.5)/width*COLS,y=(py+.5)/height*ROWS
    const source=mapArtSourcePoint({x,y},seed)
    const sx=clamp(source.x-.5,0,COLS-1)
    const sy=clamp(source.y-.5,0,ROWS-1)
    const col=Math.floor(sx),row=Math.floor(sy),tx=smooth(sx-col),ty=smooth(sy-row)
    const ids=[row*COLS+col,row*COLS+Math.min(COLS-1,col+1),Math.min(ROWS-1,row+1)*COLS+col,Math.min(ROWS-1,row+1)*COLS+Math.min(COLS-1,col+1)]
    const weights=[(1-tx)*(1-ty),tx*(1-ty),(1-tx)*ty,tx*ty]
    let z=0,town=0,facility=0,water=0,barrier=0
    const rgb=[0,0,0]
    ids.forEach((i,k)=>{
      const weight=weights[k]
      z+=elevations[i]*weight
      town+=Number(settlements.has(i))*weight
      facility+=Number(facilities.has(i))*weight
      barrier+=Number(barriers.has(i))*weight
      water+=Number(tiles[i].underlay==='water')*weight
      const color=colors[tiles[i].underlay]
      for(let c=0;c<3;c++)rgb[c]+=color[c]*weight
    })
    const relativeHeight=clamp((z-minimum)/span,0,1)
    const shade=(relativeHeight*50-12)*(1-water)
    // One continuous soft footprint per settlement, including contiguous
    // cells of different settlement sizes; the model supplies realistic roofs.
    const occupied=smooth((town-.24)/.42),industrial=smooth((facility-.27)/.44),cliff=smooth((barrier-.24)/.42)
    const at=(py*width+px)*4
    for(let c=0;c<3;c++){
      const land=rgb[c]+shade
      // Purple is an explicit non-photographic barrier class. It cannot be
      // confused with warm occupied footprints or ordinary grey rock. These
      // semantic colors are discarded when the photograph is synthesized.
      const escarpment=land*(1-cliff)+([111,76,136][c]+relativeHeight*10)*cliff
      const populated=escarpment*(1-occupied)+([208,120,96][c]+shade*.15)*occupied
      pixels[at+c]=populated*(1-industrial)+[157,153,155][c]*industrial
    }
    pixels[at+3]=255
  }
  return pixels
}

// At 50 guide pixels per 500m sample this is a half-pixel footpath, not the
// broad stripe that previously encouraged a vehicle road through the pass.
// Physical widths in spatialAnchors, rather than guide stroke widths, govern
// the photograph's scale.
export const mapArtRouteWidth=(kind:string)=>kind==='footpath'?.010:kind==='dirt-road'?.045:kind==='railway'?.04:kind==='highway'?.09:.065

export function drawMapArtStructure(ctx:CanvasRenderingContext2D,map:EditorMap):void {
  const structure=createMapArtStructure(map),{width,height}=ctx.canvas
  const image=ctx.createImageData(width,height)
  image.data.set(mapArtStructurePixels(structure,width,height))
  ctx.putImageData(image,0,0)
  ctx.save()
  ctx.scale(width/COLS,height/ROWS)
  ctx.lineCap='round';ctx.lineJoin='round'
  for(const{kind,points}of structure.routes){
    if(points.length<2)continue
    ctx.strokeStyle=kind==='railway'?'#77766d':kind==='footpath'?'#d4c39b':'#e1d3b0'
    ctx.lineWidth=mapArtRouteWidth(kind)
    ctx.beginPath();ctx.moveTo(points[0].x,points[0].y)
    for(let i=1;i<points.length-1;i++){
      const point=points[i],next=points[i+1]
      ctx.quadraticCurveTo(point.x,point.y,(point.x+next.x)/2,(point.y+next.y)/2)
    }
    const last=points[points.length-1]
    ctx.lineTo(last.x,last.y);ctx.stroke()
  }
  ctx.restore()
}
