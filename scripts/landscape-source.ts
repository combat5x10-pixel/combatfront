const ravinesUrl='', miningUrl='', floodplainUrl=''
import type {MapCell, MapDefinition, MapEdge, TerrainKnowledge} from '../src/core/maps/types'

type Point = readonly [number, number]
type Kind = 'forest' | 'buildings' | 'wet' | 'rough' | 'road' | 'water'
type Patch = {kind: Kind; contains: (x: number, y: number) => boolean; strength: number}
const clamp = (n: number) => Math.max(0, Math.min(1, n))
function distance(x: number, y: number, a: Point, b: Point): number {
  const dx=b[0]-a[0], dy=b[1]-a[1]
  const t=clamp(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy || 1))
  return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy)
}
function lineDistance(x:number,y:number,points:readonly Point[]) {
  return Math.min(...points.slice(1).map((p,i)=>distance(x,y,points[i],p)))
}
function band(kind:Kind,points:readonly Point[],radius:number,strength=1):Patch {
  return {kind,strength,contains:(x,y)=>lineDistance(x,y,points)<=radius}
}
function oval(kind:Kind,x:number,y:number,rx:number,ry:number,strength=1):Patch {
  return {kind,strength,contains:(a,b)=>((a-x)/rx)**2+((b-y)/ry)**2<=1}
}
function polygon(kind:Kind,points:readonly Point[],strength=1):Patch {
  return {kind,strength,contains:(x,y)=>{
    let inside=false
    for(let i=0,j=points.length-1;i<points.length;j=i++) {
      const [a,b]=points[i], [c,d]=points[j]
      if((b>y)!==(d>y) && x<(c-a)*(y-b)/(d-b)+a) inside=!inside
    }
    return inside
  }}
}
const known:TerrainKnowledge={elevation:'briefing',surface:'briefing',vegetation:'briefing',structures:'briefing',water:'briefing',road:'briefing',passability:'briefing',cover:'briefing',concealment:'briefing',movement:'briefing',observation:'briefing',communications:'briefing'}
const gully:readonly Point[]=[[1.4,1.8],[3,3.5],[4.1,5.5],[5.1,7.3],[3.8,9.3],[4,11],[6.4,13.1],[7.1,15.2]]
const sideGully:readonly Point[]=[[1,10.1],[2,11.5],[4,12.7],[5.3,14.7],[4.5,17],[6.3,18.8]]
const steppePatches:Patch[]=[
  band('rough',gully,.55,.55), band('forest',gully,.24,.55),
  band('rough',sideGully,.42,.45),band('forest',sideGully,.18,.55),
  band('forest',[[9.8,7],[7.3,7.5],[5.1,7.3]],.18,.7),
  oval('buildings',8.4,2.3,1.15,2,.5),oval('buildings',2.2,14.5,1,1.9,.55),
  oval('buildings',2.2,1.7,.5,.45,.55),
  oval('water',2.25,2.5,.3,.26),oval('wet',2.25,2.5,.45,.4,.6),
  oval('water',7.3,15.8,.29,.38),oval('wet',7.3,15.8,.45,.52,.65),
  oval('water',2.75,6.8,.15,.18),
  oval('forest',8.65,15.8,.8,.65,.85),oval('forest',4.55,15.65,.48,.8,.9),
  oval('forest',1,12.4,.6,.8,.7),
  band('road',[[.3,19.8],[1,17],[2,14],[1.6,11],[1.1,8],[1.8,5],[1.9,2]],.065),
  band('road',[[.2,.7],[3,1.5],[6,2],[8.4,2.8],[9.7,3]],.055),
  band('road',[[8,0],[8.2,2.5],[7.8,4.5],[9,6],[9.5,8.5]],.06),
  band('road',[[2.1,14],[4,12],[5.2,10.5],[7.6,9.4],[10,9]],.045),
]
// Narrow shelterbelts are sampled as fractions, never promoted to a whole forest square.
for(const points of [ [[.1,4.2],[2,5],[3,4.5]], [[.1,7.1],[2.6,7.6],[3.8,8]], [[3.4,0],[3.6,2]], [[5.5,0],[5.3,3]], [[5.2,4.5],[7.2,5.1]], [[5.8,8.3],[7.8,9.2]], [[6.4,10],[8.1,11],[10,11.8]], [[.2,16],[2.7,16.9],[3.5,18]], [[4.1,16],[4.4,19.8]], [[6.6,17],[8,17.8],[9.5,19]] ] as Point[][]) steppePatches.push(band('forest',points,.06,.8))
const miningPatches:Patch[]=[
  oval('buildings',7.3,1.9,1.3,1.4,.55),oval('buildings',1.8,7.8,1.7,1.8,.58),
  oval('buildings',2.7,10.2,.8,1.1,.6),oval('buildings',8.1,16.3,1.35,2.05,.6),
  oval('buildings',6.1,8.25,.52,1.2,.85),oval('buildings',6.7,5.7,.35,.5,.7),
  oval('rough',5.3,7.7,.62,.7),oval('rough',6.2,6.65,.59,.6),oval('rough',5.3,9,.7,.45,.85),
  band('forest',[[1.8,0],[2.4,2],[2.2,3.5],[3.8,4.6],[6.3,4.9]],.23,.7),
  band('rough',[[3.5,9],[4.8,11],[5.3,13],[5.7,15]],.4,.5),
  band('forest',[[3.5,9],[4.8,11],[5.3,13],[5.7,15]],.18,.6),
  oval('water',2.35,1.7,.3,.3),oval('wet',2.35,1.7,.5,.5,.7),
  oval('forest',8.6,12.4,.65,.7,.8),oval('forest',.8,16.2,.7,1,.6),
  band('road',[[0,18],[2,17],[4,14],[5.8,11],[7.1,8],[8.1,5.6],[10,4]],.07),
  band('road',[[6.5,0],[7.2,2],[7.7,4.1],[9,5.8]],.055),
  band('road',[[0,6.7],[2,7.1],[4.1,6.9],[6.9,6],[8.1,5.6]],.055),
  band('road',[[2,7],[2.4,10.5],[3.7,12.6],[4.5,14]],.055),
  band('road',[[9,7.3],[8.9,11],[8.3,14.4],[8.7,18.5],[9.8,20]],.06),
  band('road',[[3.5,15],[6,15.4],[8.3,14.4]],.055),
]
for(const points of [ [[.1,3],[2,3.5]], [[4.7,0],[4.6,3.7]], [[.1,9.8],[2.3,10.3]], [[7.2,10.2],[9.9,10.7]], [[1.8,12],[2.1,14.2]], [[5.9,16],[6.8,19.7]], [[.1,18.2],[2.2,19]], [[8.8,2.2],[9.7,2.4]] ] as Point[][]) miningPatches.push(band('forest',points,.07,.75))
const river:readonly Point[]=[[.55,0],[.3,.9],[.85,1.6],[1.1,2.2],[.25,3.2],[.35,4.3],[.15,5.7],[.9,6.3],[.9,7.4],[.3,8.8],[.6,10],[1.7,11.3],[1.7,12.6],[1.35,13.5],[1.8,14.7],[1.2,16],[1.65,17],[1,18.1],[1.5,20]]
const forestPatches:Patch[]=[
  polygon('forest',[[3.1,0],[7.5,0],[7,2.5],[7.8,4],[7.3,7],[8.1,8.8],[7.1,10.5],[7.5,13],[6.6,15.2],[6.3,17],[6.1,20],[3.5,20],[3.1,17],[2.5,14.5],[3,12],[2.4,9],[2.8,7],[2.5,4]],.88),
  band('forest',river,.38,.4),band('wet',river,.5,.65),band('water',river,.13),
  oval('rough',5.7,4.7,1.1,1.3,.8),oval('rough',4.5,8.7,.8,1.2,.7),
  oval('rough',6.2,11.9,.8,1.1,.8),oval('rough',4.3,17.2,.8,1.1,.65),
  oval('buildings',8.4,2.7,1.15,.65,.5),oval('buildings',7.9,17.3,1.2,1,.45),
  oval('water',1.4,5.8,.14,.38),oval('water',.7,10.6,.22,.24),
  band('road',[[2.1,0],[2.5,3],[2.1,6.4],[2.7,9.3],[2.6,13],[2.3,16],[2.4,20]],.06),
  band('road',[[8,0],[7.9,3],[8.5,5],[9,8],[8.9,10],[9.5,13],[8.4,16],[8.5,20]],.06),
  band('road',[[2.5,3],[4.5,3.8],[7.9,3]],.045),
  band('road',[[2.3,7],[5,7],[8.8,7]],.045),
  band('road',[[2.6,12.1],[5,12],[9.1,10.5]],.045),
  band('road',[[2.4,16.4],[4.5,16.8],[8.4,16]],.045),
]
function sample(patches:readonly Patch[],x:number,y:number,forest=false) {
  const v={forest:0,buildings:0,wet:0,rough:0,road:0,water:0}
  for(const patch of patches) if(patch.contains(x,y)) v[patch.kind]=Math.max(v[patch.kind],patch.strength)
  if(forest && v.rough) v.forest*=.3 // Burned/thinned canopy, with slower debris-covered ground.
  if(v.road) {v.forest*=.2;v.rough*=.3}
  return v
}
function cells(patches:readonly Patch[],height:(x:number,y:number)=>number,forest=false):MapCell[] {
  return Array.from({length:200},(_,i)=>{
    const col=i%10,row=Math.floor(i/10),count=64
    const composition={forest:0,buildings:0,wet:0,rough:0,road:0}
    let movement=0
    for(let dy=0;dy<8;dy++) for(let dx=0;dx<8;dx++) {
      const v=sample(patches,col+(dx+.5)/8,row+(dy+.5)/8,forest)
      for(const key of Object.keys(composition) as (keyof typeof composition)[]) composition[key]+=v[key]/count
      movement+=(1-.25*v.forest)*(1-.35*v.buildings)*(1-.42*v.wet)*(1-.22*v.rough)*(1+.25*v.road)/count
    }
    const c=composition,center=sample(patches,col+.5,row+.5,forest),passable=center.water===0
    const label=!passable?'Водоём':c.buildings>.2?'Застройка и дворы':c.rough>.35&& !forest?'Насыпь / пересечённый грунт':c.wet>.25?'Пойменная низина':c.forest>.55?'Лесной массив':forest&&c.rough>.25?'Повреждённый лес':c.forest>.04?'Поляна / поле с деревьями':'Открытое поле'
    return {
      elevationM:Math.round(height(col+.5,row+.5)),schemaVersion:2,knowledge:{...known},label,composition,
      effects:{movement:passable?movement:0,directDamage:1-.2*c.forest-.3*c.buildings,
        artilleryDamage:(1-.1*c.forest)*(1-.25*c.buildings),obstructionM:12*c.forest+7*c.buildings,
        construction:1+.5*c.wet+.15*c.rough+.15*c.buildings},
      layers:{surface:c.wet>.4?'waterlogged':c.rough>.35?'soft':'firm',vegetation:c.forest>.55?'forest':c.forest>.04?'sparse':'none',
        structures:c.buildings>.2?'ruins':'none',road:c.road>.02?'road':'none',water:c.wet>.25||!passable?'wetland':'none',passable,
        cover:c.buildings>.35?'strong':c.forest>.25||c.buildings>.1?'light':'none',concealment:c.forest>.55?'strong':c.forest>.08||c.buildings>.1?'light':'none',
        observation:'normal',communications:'normal'},
    }
  })
}
function riverEdges():MapEdge[] {
  const result:MapEdge[]=[]
  for(let row=0;row<20;row++) for(let col=0;col<10;col++) for(const [dx,dy] of [[1,0],[0,1]]) {
    if(col+dx>=10||row+dy>=20) continue
    // Sample the actual water footprint along a grid connection, including diagonals via cardinal traversal.
    let wet=false
    for(let k=0;k<=24;k++) if(lineDistance(col+.5+dx*k/24,row+.5+dy*k/24,river)<=.13) {wet=true;break}
    if(wet) result.push({a:{col,row},b:{col:col+dx,row:row+dy},barrier:'river',crossing:null,knowledge:'briefing'})
  }
  return result
}
const hill=(x:number,y:number,cx:number,cy:number,h:number,r:number)=>h*Math.exp(-((x-cx)**2+(y-cy)**2)/(r*r))
const make=(id:MapDefinition['id'],name:string,description:string,url:string,mapCells:MapCell[],briefing:string,edges:MapEdge[]=[]):MapDefinition=>({id,revision:4,name,shortName:name,description,backgroundUrl:url,cols:10,rows:20,cells:mapCells,edges,availability:'all',briefing})
export const NEW_LANDSCAPES:readonly MapDefinition[]=[
  make('ravines-v1','Балочная степь','Поля, ветвящиеся балки, лесополосы и два села',ravinesUrl,
    cells(steppePatches,(x,y)=>148+10*Math.sin(x*.7)+8*Math.cos(y*.37)-22*Math.exp(-(lineDistance(x,y,gully)**2)/.45)),
    'Широкие поля соединены через центр и оба фланга. Балки имеют пологие склоны, лесополосы занимают только часть квадратов. Пруды — локальные препятствия. Деревья, застройка и влажный грунт учитываются по доле площади; точные игровые значения видны при выборе квадрата.'),
  make('mining-v1','Шахтная окраина','Терриконы, промплощадка, посёлки и открытые поля',miningUrl,
    cells(miningPatches,(x,y)=>142+6*Math.sin(y*.35)+5*Math.cos(x*.5)+hill(x,y,5.3,7.7,48,.65)+hill(x,y,6.2,6.65,40,.6)+hill(x,y,5.3,9,18,.8)),
    'Терриконы дают локальные перепады высоты, а не поперечную преграду. Застройка перемежается дворами и полями. Железнодорожная насыпь проходима. Полевые участки слева и справа соединяются с центром; обязательного прохода через промплощадку нет.'),
  {...make('floodplain-v1','Лесная пойма','Речная окраина, сосновые участки, гари и поляны',floodplainUrl,
    cells(forestPatches,(x,y)=>83+17*clamp((x-1.6)/2.2)+3*Math.sin(y*.5)+2*Math.cos(x),true),
    'Река проходит вдоль западного края. Основная территория на восточном берегу соединена через лес, поляны и открытый восточный фланг. Через русло переправ нет. Гари имеют меньше древесного полога, но замедляют движение из-за завалов. Западный коридор артиллерии проходит по столбцу C, восточный — по J.',riverEdges()),artilleryFlankCols:[2,9] as const},
]
