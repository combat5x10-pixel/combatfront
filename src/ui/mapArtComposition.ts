// An unwarped composition reference. These flat semantic swatches are neither
// a photograph nor a height render: no cell raster, lighting, icons or grid.
import {CATALOG} from '../core/maps/workshopCatalog'
import {naturalRoutePoints} from '../../shared/map-art-route-geometry.mjs'
type Point=[number,number]
type Region={id:string;kind:string;bounds:number[];center:number[]}
type Route={id:string;kind:string;points:Point[]}
type Description={spatialAnchors:{regions:Region[];routes:Route[]};places?:{kind:string;areas:string[]}[];corridors?:{kind:string;networks:{through:string}[]}[];groundCover?:{kind:string;near:string}[]}
type Area={id:string;kind:string;color:string;opacity:number;outlines:Point[][]}
type Line={id:string;kind:string;color:string;widthMetres:number;points:Point[]}
export type MapArtComposition={widthMetres:5000;heightMetres:10000;areas:Area[];ridges:Line[];routes:Line[]}
const extent:Point=[5000,10000]
const hash=(text:string)=>{let n=2166136261;for(const c of text)n=Math.imul(n^c.charCodeAt(0),16777619);n=Math.imul(n^(n>>>16),0x85ebca6b);n=Math.imul(n^(n>>>13),0xc2b2ae35);return(n^(n>>>16))>>>0}
const pointKey=(p:Point)=>p.join(',')
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const inside=(p:Point,b:number[])=>p[0]>=b[0]&&p[0]<=b[2]&&p[1]>=b[1]&&p[1]<=b[3]
export function compositionCells(text:string):number[]{
  const cells=new Set<number>()
  for(const match of String(text).matchAll(/([A-J])(\d{1,2})(?:[–-]([A-J])(\d{1,2}))?/g)){
    const a=(+match[2]-1)*10+match[1].charCodeAt(0)-65,b=match[3]?(+match[4]-1)*10+match[3].charCodeAt(0)-65:a
    if(a<0||b>=200||a>b)continue
    for(let i=a;i<=b;i++)cells.add(i)
  }
  return [...cells]
}
function boundaryLoops(cells:number[]):Point[][]{
  const occupied=new Set(cells),edges:{a:Point;b:Point}[]=[]
  for(const cell of cells){
    const x=cell%10,y=Math.floor(cell/10)
    if(!occupied.has(cell-10))edges.push({a:[x,y],b:[x+1,y]})
    if(x===9||!occupied.has(cell+1))edges.push({a:[x+1,y],b:[x+1,y+1]})
    if(!occupied.has(cell+10))edges.push({a:[x+1,y+1],b:[x,y+1]})
    if(x===0||!occupied.has(cell-1))edges.push({a:[x,y+1],b:[x,y]})
  }
  const starts=new Map<string,number[]>()
  edges.forEach((edge,i)=>{const key=pointKey(edge.a);starts.set(key,[...(starts.get(key)??[]),i])})
  const used=new Set<number>(),loops:Point[][]=[]
  for(let start=0;start<edges.length;start++){
    if(used.has(start))continue
    let next:number|undefined=start;const loop:Point[]=[]
    while(next!==undefined&&!used.has(next)){
      used.add(next);const edge:{a:Point;b:Point}=edges[next];loop.push([edge.a[0]*500,edge.a[1]*500])
      if(pointKey(edge.b)===pointKey(edges[start].a))break
      // At a diagonal touching vertex, turn right to retain separate lobes.
      const candidates:number[]=(starts.get(pointKey(edge.b))??[]).filter(i=>!used.has(i))
      const direction:Point=[edge.b[0]-edge.a[0],edge.b[1]-edge.a[1]]
      candidates.sort((a,b)=>{
        const score=(i:number)=>{const e=edges[i],dx=e.b[0]-e.a[0],dy=e.b[1]-e.a[1];return direction[0]*dy-direction[1]*dx}
        return score(b)-score(a)
      })
      next=candidates[0]
    }
    if(loop.length>=3)loops.push(loop)
  }
  return loops
}
function naturalOutline(points:Point[],seed:number):Point[]{
  const phase=seed/4294967296*Math.PI*2,dense:Point[]=[]
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),amplitude=Math.min(180,(Math.min(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys)))*.18)
  // Work at landform scale before resampling. The old 100 m sampling plus
  // 45 m noise preserved each square and merely made its edge wobble.
  points=points.filter((p,i)=>{const a=points[(i+points.length-1)%points.length],b=points[(i+1)%points.length];return Math.abs((p[0]-a[0])*(b[1]-p[1])-(p[1]-a[1])*(b[0]-p[0]))>.01})
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length],count=Math.max(1,Math.ceil(distance(a,b)/400))
    for(let n=0;n<count;n++){
      const t=n/count,x=a[0]+(b[0]-a[0])*t,y=a[1]+(b[1]-a[1])*t
      const margin=Math.min(1,x/250,(5000-x)/250,y/250,(10000-y)/250),length=distance(a,b)||1
      const bend=amplitude*(Math.sin(x/1100+y/1400+phase)+.35*Math.sin(x/1700-y/900+phase*1.7))*margin
      dense.push([x-(b[1]-a[1])/length*bend,y+(b[0]-a[0])/length*bend])
    }
  }
  let result=dense
  for(let pass=0;pass<3;pass++)result=result.flatMap((p,i)=>{const b=result[(i+1)%result.length];return[[.75*p[0]+.25*b[0],.75*p[1]+.25*b[1]],[.25*p[0]+.75*b[0],.25*p[1]+.75*b[1]]] as Point[]})
  return result
}
function outlineBounds(outlines:Point[][]):number[]{
  const points=outlines.flat(),xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
  return[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]
}
function outlineCenter(outlines:Point[][]):Point{
  let area=0,x=0,y=0
  for(const points of outlines)for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length],cross=a[0]*b[1]-b[0]*a[1]
    area+=cross;x+=(a[0]+b[0])*cross;y+=(a[1]+b[1])*cross
  }
  return[x/(3*area),y/(3*area)]
}
function organicLake(points:Point[],seed:number):Point[]{
  const [w,n,e,s]=outlineBounds([points]),phase=seed/4294967296*Math.PI*2,result:Point[]=[]
  for(let i=0;i<96;i++){
    const angle=i/96*Math.PI*2,d=Math.atan2(Math.sin(angle-phase),Math.cos(angle-phase))
    const cove=1-.23*Math.exp(-d*d/.24),radius=cove*(1+.13*Math.sin(3*angle+phase)+.09*Math.cos(2*angle+phase*1.7))
    result.push([Math.cos(angle)*radius,Math.sin(angle)*radius+.14*Math.cos(angle+phase)**2])
  }
  const bounds=outlineBounds([result]),sx=(e-w)*(1.02+.06*Math.sin(phase))/(bounds[2]-bounds[0]),sy=(s-n)*(1.14+.08*Math.cos(phase))/(bounds[3]-bounds[1])
  return result.map(([x,y])=>[(w+e)/2+x*sx,(n+s)/2+y*sy])
}
function regionRoom(region:Region,description:Description):number[]{
  const b=region.bounds.map((v,i)=>v*extent[i%2]),room=[Math.max(0,b[0]-250),Math.max(0,b[1]-250),Math.min(5000,b[2]+250),Math.min(10000,b[3]+250)]
  if(!['lake','river','cliff-barrier'].includes(region.kind))return room
  // Dry bypasses and the gap between barriers have priority over shoreline
  // embellishment. This constrains the whole shape, never clips a flat bank.
  for(const route of description.spatialAnchors.routes){
    const points=route.points.map(p=>[p[0]*5000,p[1]*10000]),vertical=points.filter(p=>p[1]>=b[1]&&p[1]<=b[3]),horizontal=points.filter(p=>p[0]>=b[0]&&p[0]<=b[2])
    if(vertical.length&&vertical.every(p=>p[0]<b[0]))room[0]=Math.max(room[0],Math.max(...vertical.map(p=>p[0]))+150)
    if(vertical.length&&vertical.every(p=>p[0]>b[2]))room[2]=Math.min(room[2],Math.min(...vertical.map(p=>p[0]))-150)
    if(horizontal.length&&horizontal.every(p=>p[1]<b[1]))room[1]=Math.max(room[1],Math.max(...horizontal.map(p=>p[1]))+150)
    if(horizontal.length&&horizontal.every(p=>p[1]>b[3]))room[3]=Math.min(room[3],Math.min(...horizontal.map(p=>p[1]))-150)
  }
  return room
}
function fitRegion(outlines:Point[][],region:Region,description:Description):Point[][]{
  const b=outlineBounds(outlines),room=regionRoom(region,description),center=outlineCenter(outlines),phase=hash(region.id)/4294967296*Math.PI*2
  const scale=[0,1].map(axis=>Math.min(1,(room[axis+2]-room[axis])/(b[axis+2]-b[axis]),(region.bounds[axis+2]-region.bounds[axis])*extent[axis]*1.28/(b[axis+2]-b[axis])))
  const desired:Point=[region.center[0]*5000+(region.kind==='lake'?55*Math.sin(phase):0),region.center[1]*10000+(region.kind==='lake'?70*Math.cos(phase):0)]
  const target=desired.map((v,axis)=>Math.max(room[axis]-(b[axis]-center[axis])*scale[axis],Math.min(room[axis+2]-(b[axis+2]-center[axis])*scale[axis],v)))
  return outlines.map(points=>points.map(p=>[(p[0]-center[0])*scale[0]+target[0],(p[1]-center[1])*scale[1]+target[1]]))
}
function regionCells(region:Region,description:Description):number[]{
  const kinds=region.kind==='lake'?['lake','pond']:region.kind==='river'?['river','stream']:region.kind==='cliff-barrier'?['cliff']
    :region.kind==='settlement'?CATALOG.settlements.map(item=>item.id)
    :region.kind==='facility'?CATALOG.infrastructure.filter(item=>!item.linear).map(item=>item.id)
    :region.kind==='elevated-landmass'?['hill','ridge']:null
  const cells=kinds?[...(description.places??[]).filter(p=>kinds.includes(p.kind)).flatMap(p=>p.areas.flatMap(compositionCells)),
    ...(description.corridors??[]).filter(p=>kinds.includes(p.kind)).flatMap(p=>p.networks.flatMap(n=>compositionCells(n.through)))]:[]
  const remaining=new Set(cells),components:number[][]=[]
  for(const first of cells){
    if(!remaining.delete(first))continue
    const group=[first]
    for(const cell of group)for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
      const x=cell%10+dx,y=Math.floor(cell/10)+dy
      if(x>=0&&x<10&&y>=0&&y<20&&remaining.delete(y*10+x))group.push(y*10+x)
    }
    components.push(group)
  }
  const matching=components.filter(group=>group.some(i=>inside([(i%10+.5)/10,(Math.floor(i/10)+.5)/20],region.bounds)))
  if(matching.length){
    const score=(group:number[])=>{
      const xs=group.map(i=>i%10),ys=group.map(i=>Math.floor(i/10))
      const bounds=[Math.min(...xs)/10,Math.min(...ys)/20,(Math.max(...xs)+1)/10,(Math.max(...ys)+1)/20]
      const center:Point=[(xs.reduce((sum,x)=>sum+x,0)/group.length+.5)/10,(ys.reduce((sum,y)=>sum+y,0)/group.length+.5)/20]
      return Math.hypot((center[0]-region.center[0])*5000,(center[1]-region.center[1])*10000)+
        bounds.reduce((sum,value,i)=>sum+Math.abs(value-region.bounds[i])*extent[i%2],0)
    }
    // Nested same-kind regions can share a bounding box neighbourhood without
    // sharing cells. Match the authored component before selecting its shape.
    matching.sort((a,b)=>score(a)-score(b))
    return matching[0]
  }
  return Array.from({length:200},(_,i)=>i).filter(i=>inside([(i%10+.5)/10,(Math.floor(i/10)+.5)/20],region.bounds))
}
function barrierChain(cells:number[]):Point[]|null{
  const occupied=new Set(cells),neighbors=new Map<number,number[]>()
  for(const cell of cells){
    const x=cell%10,y=Math.floor(cell/10),adjacent:number[]=[]
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
      if((!dx&&!dy)||x+dx<0||x+dx>=10||y+dy<0||y+dy>=20)continue
      const next=(y+dy)*10+x+dx
      if(!occupied.has(next))continue
      // A diagonal only bridges a diagonal chain; it cannot cut an L corner.
      if(dx&&dy&&(occupied.has(y*10+x+dx)||occupied.has((y+dy)*10+x)))continue
      adjacent.push(next)
    }
    neighbors.set(cell,adjacent)
  }
  const ends=cells.filter(cell=>neighbors.get(cell)!.length===1)
  if(ends.length!==2||cells.some(cell=>neighbors.get(cell)!.length>2))return null
  const order=[ends[0]];let previous=-1,current=ends[0]
  while(order.length<cells.length){
    const next=neighbors.get(current)!.find(cell=>cell!==previous)
    if(next===undefined||order.includes(next))break
    order.push(next);previous=current;current=next
  }
  if(order.length!==cells.length)return null
  const centers:Point[]=order.map(cell=>[(cell%10+.5)*500,(Math.floor(cell/10)+.5)*500])
  const a=centers[0],b=centers[1],z=centers.at(-1)!,y=centers.at(-2)!
  // Extend terminal tips half a sample to retain the original barrier reach.
  return [[a[0]+(a[0]-b[0])/2,a[1]+(a[1]-b[1])/2],...centers,
    [z[0]+(z[0]-y[0])/2,z[1]+(z[1]-y[1])/2]]
}
export function compositionRoutePoints(route:Route,regions:Region[]=[]):Point[]{
  return naturalRoutePoints(route,regions).map(([x,y])=>[x*5000,y*10000])
}
export function buildMapArtComposition(input:string|Description):MapArtComposition{
  const description:Description=typeof input==='string'?JSON.parse(input):input
  const areas:Area[]=[],ridges:Line[]=[],regions=description.spatialAnchors.regions
  const add=(id:string,kind:string,cells:number[],color:string,opacity=1,region?:Region)=>{
    const loops=boundaryLoops(cells),box=loops.length?outlineBounds(loops):[0,0,0,0],solid=cells.length*250000>=(box[2]-box[0])*(box[3]-box[1])*.9
    let outlines=loops.map((loop,i)=>kind==='lake'&&loops.length===1&&solid?organicLake(loop,hash(id)):naturalOutline(loop,hash(id+':'+i)))
    if(region&&outlines.length)outlines=fitRegion(outlines,region,description)
    if(outlines.length)areas.push({id,kind,color,opacity,outlines})
  }
  for(const r of regions.filter(r=>['plateau','elevated-flat-ground','elevated-landmass'].includes(r.kind)))add(r.id,r.kind,regionCells(r,description),'#d9cd9a',1,r)
  for(const [i,cover]of(description.groundCover??[]).entries()){
    const color=cover.kind==='woods'?'#7c9b79':cover.kind==='wetland'?'#a3b9aa':cover.kind==='field'?'#d6cea5':'#bcb8aa'
    add('cover-'+i,cover.kind,compositionCells(cover.near),color,.3)
  }
  for(const r of regions){
    if(['plateau','elevated-flat-ground','elevated-landmass'].includes(r.kind))continue
    if(r.kind==='cliff-barrier'){
      const cells=regionCells(r,description),rows=new Set(cells.map(cell=>Math.floor(cell/10))),columns=new Set(cells.map(cell=>cell%10))
      if(rows.size>1&&columns.size>1){
        const chain=barrierChain(cells)
        if(chain){
          const points=compositionRoutePoints({id:r.id,kind:r.kind,points:chain.map(([x,y])=>[x/5000,y/10000])})
          ridges.push({id:r.id,kind:r.kind,color:'#8f759c',widthMetres:90,points})
        }else{
          // Branched/broad barriers retain their connected footprint and holes;
          // reducing them to a single axis would silently remove whole arms.
          add(r.id,r.kind,cells,'#8f759c',.7,r)
        }
        continue
      }
      const [w,n,e,s]=r.bounds.map((v,i)=>v*extent[i%2]),horizontal=e-w>=s-n,points:Point[]=[],phase=hash(r.id)/4294967296*Math.PI*2,room=regionRoom(r,description)
      const main=horizontal?0:1,cross=1-main,source=[w,n,e,s],mid=(source[main]+source[main+2])/2
      const span=Math.min((source[main+2]-source[main])*(.97+.07*Math.sin(phase)),room[main+2]-room[main]),start=Math.max(room[main],Math.min(room[main+2]-span,mid-span/2))
      for(let i=0;i<=48;i++){
        const t=i/48,bend=(hash(r.id)&1?-1:1)*(Math.sin(t*Math.PI*1.3+phase)+.42*Math.sin(t*Math.PI*2.1+phase*1.7))
        points.push(horizontal?[start+span*t,bend]:[bend,start+span*t])
      }
      const values=points.map(p=>p[cross]),low=Math.min(...values),high=Math.max(...values),mean=values.reduce((sum,v)=>sum+v,0)/values.length
      const breadth=(source[cross+2]-source[cross])*(.74+.08*Math.cos(phase)),center=r.center[cross]*extent[cross]+40*Math.sin(phase*1.3)
      for(const p of points)p[cross]=center+(p[cross]-mean)*breadth/(high-low)
      ridges.push({id:r.id,kind:r.kind,color:'#8f759c',widthMetres:60,points})
      continue
    }
    const color=['lake','river'].includes(r.kind)?'#79adb9':r.kind==='settlement'?'#cfa58e':'#999ba3'
    add(r.id,r.kind,regionCells(r,description),color,1,r)
  }
  const routes=description.spatialAnchors.routes.map(r=>({id:r.id,kind:r.kind,
    color:r.kind==='railway'?'#525865':r.kind==='footpath'?'#785b46':'#f1e4ba',
    widthMetres:r.kind==='footpath'?2:r.kind==='railway'?4:r.kind==='highway'?14:r.kind==='dirt-road'?4:8,
    points:compositionRoutePoints(r,regions)}))
  return{widthMetres:5000,heightMetres:10000,areas,ridges,routes}
}
export function drawMapArtComposition(ctx:CanvasRenderingContext2D,description:string):void{
  const scene=buildMapArtComposition(description),{width,height}=ctx.canvas
  ctx.save();ctx.fillStyle='#c0c5b4';ctx.fillRect(0,0,width,height);ctx.scale(width/5000,height/10000)
  for(const area of scene.areas){
    ctx.fillStyle=area.color;ctx.globalAlpha=area.opacity;ctx.beginPath()
    for(const points of area.outlines){ctx.moveTo(...points[0]);for(const p of points.slice(1))ctx.lineTo(...p);ctx.closePath()}
    ctx.fill('evenodd')
  }
  ctx.globalAlpha=1;ctx.lineCap='round';ctx.lineJoin='round'
  for(const line of [...scene.ridges,...scene.routes]){ctx.strokeStyle=line.color;ctx.lineWidth=line.widthMetres;ctx.beginPath();ctx.moveTo(...line.points[0]);for(const p of line.points.slice(1))ctx.lineTo(...p);ctx.stroke()}
  ctx.restore()
}
export function mapArtCompositionSvg(scene:MapArtComposition,width=1000,height=2000):string{
  const path=(points:Point[])=>'M'+points.map(p=>p.map(n=>n.toFixed(2)).join(',')).join('L')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 5000 10000"><rect width="5000" height="10000" fill="#c0c5b4"/>`+
    scene.areas.map(a=>`<path fill="${a.color}" opacity="${a.opacity}" fill-rule="evenodd" d="${a.outlines.map(points=>path(points)+'Z').join('')}"/>`).join('')+
    [...scene.ridges,...scene.routes].map(l=>`<path fill="none" stroke="${l.color}" stroke-width="${l.widthMetres}" stroke-linejoin="round" stroke-linecap="round" d="${path(l.points)}"/>`).join('')+'</svg>'
}
