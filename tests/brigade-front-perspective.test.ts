import test from 'node:test'
import assert from 'node:assert/strict'
import {BrigadeScene} from '../src/scenes/BrigadeScene'
import {createBrigade} from '../src/game/brigade/model'
import {frontGeometry,frontRowIndex,frontToSector,sectorToFront} from '../src/game/brigade/front'
import {projectWorld,unprojectWorld} from '../src/game/brigade/world'
import {frontSideColors} from '../src/game/brigade/front-colors'
import {drawWorldTerrain} from '../src/game/brigade/world-texture'

function context(){
 const fills:Array<{color:unknown;arc:number[]|null}>=[],texts:Array<{text:string;x:number;y:number}>=[],images:any[]=[],stack:any[]=[]
 let arc:number[]|null=null,matrix={x:0,y:0,sx:1,sy:1}
 const target:any={fillStyle:'',strokeStyle:'',save(){stack.push({...matrix})},restore(){matrix=stack.pop()??matrix},translate(x:number,y:number){matrix.x+=x*matrix.sx;matrix.y+=y*matrix.sy},scale(x:number,y:number){matrix.sx*=x;matrix.sy*=y},
  beginPath(){arc=null},arc(...v:number[]){arc=v},fill(){fills.push({color:target.fillStyle,arc})},fillText(text:string,x:number,y:number){texts.push({text,x,y})},measureText(text:string){return {width:String(text).length*8}},
  drawImage(...args:any[]){images.push({args,matrix:{...matrix}})},createLinearGradient(){return {addColorStop(){}}}}
 const ctx=new Proxy(target,{get:(o,k)=>k in o?o[k]:(()=>{})}) as CanvasRenderingContext2D
 return {ctx,fills,texts,images}
}

test('front and tactical view preserve flank handedness for both sides on every district',()=>{
 for(const count of [3,5,7,9])for(const side of ['blue','red']as const)for(let sector=0;sector<count;sector++){
  const scene=new BrigadeScene() as any;scene.width=390;scene.height=780;scene.seat={side,sector:-1}
  const points=[{col:0,row:9},{col:9,row:9},{col:4,row:side==='blue'?17:2},{col:4,row:side==='blue'?2:17}]
  const tactical=points.map(p=>scene.point(p)),front=points.map(p=>sectorToFront(sector,count,side,{x:p.col,y:p.row},390,780))
  assert.ok(tactical[0].x<tactical[1].x)
  assert.ok(tactical[2].y>tactical[3].y,'own rear lies below the enemy in tactical view')
  // Looking toward the enemy: blue's front points east, red's front points west.
  assert.ok(side==='blue'?front[0].y<front[1].y:front[0].y>front[1].y,'left tactical flank is the same physical front flank')
  assert.ok(side==='blue'?front[2].x<front[3].x:front[2].x>front[3].x)
  for(let i=0;i<points.length;i++)assert.deepEqual(frontToSector(sector,count,side,front[i],390,780),points[i])
 }
})

test('actual strategic renderer uses canonical side colours for own dots and reserves; enemy intelligence uses opposing colour',()=>{
 for(const side of ['blue','red']as const){
  const scene=new BrigadeScene() as any;scene.state=createBrigade({count:9,seed:42,difficulty:'basic',officers:'ai'});scene.width=390;scene.height=780;scene.seat={side,sector:-1};scene.terrainLayer=()=>({});
  const {ctx,fills,texts}=context();scene.drawFront(ctx)
  const dots=fills.filter(f=>f.arc?.[2]===2.1)
  assert.equal(dots.length,36);assert.ok(dots.every(f=>f.color===frontSideColors[side].dot))
  assert.ok(fills.some(f=>f.color===frontSideColors[side].fill),'rear reserve marker fill follows owner side')
  const enemy=side==='blue'?'red':'blue'
  assert.ok(fills.some(f=>f.color===frontSideColors[enemy].intel),'enemy reserve intelligence follows enemy side')
  const labels=texts.filter(t=>/^0[1-9]$/.test(t.text)).sort((a,b)=>a.y-b.y).map(t=>t.text)
  assert.deepEqual(labels,side==='blue'?['01','02','03','04','05','06','07','08','09']:['09','08','07','06','05','04','03','02','01'])
  for(const mark of scene.marks){const bounds=frontGeometry(9,390,780,side);assert.equal(Math.floor((mark.y-bounds.top)/bounds.height*9),frontRowIndex(mark.index,9,side))}
 }
})

test('red terrain pixels and road coordinates use the same vertical reflection, with positive image dimensions',()=>{
 const oldImage=globalThis.Image,oldDocument=globalThis.document
 class ImageStub{naturalWidth=1024;naturalHeight=1717;decoding='';src='';onload:any;onerror:any}
 Object.assign(globalThis,{Image:ImageStub,document:{createElement(){const c=context();return {width:1024,height:1717,getContext:()=>c.ctx}}}})
 try{
  for(const side of ['blue','red']as const){
   const {ctx,images}=context();drawWorldTerrain(ctx,390,780,9,side)
   assert.ok(images.length>0)
   for(const {args,matrix}of images){assert.ok(args.at(-1)>0&&args.at(-2)>0);assert.equal(Math.sign(matrix.sy),side==='red'?-1:1)}
   const a=projectWorld({x:.6,y:0},9,390,780,side),b=projectWorld({x:.6,y:1},9,390,780,side)
   assert.ok(side==='red'?a.y>b.y:a.y<b.y)
   const restored=unprojectWorld(a,9,390,780,side);assert.ok(Math.abs(restored.x-.6)<1e-10&&Math.abs(restored.y)<1e-10)
  }
 }finally{Object.assign(globalThis,{Image:oldImage,document:oldDocument})}
})

test('a strategic tap opens the actual projected district for red and blue, not its mirrored neighbour',()=>{
 for(const side of ['blue','red']as const)for(let sector=0;sector<9;sector++){
  const scene=new BrigadeScene()as any;scene.state=createBrigade({count:9,seed:42,difficulty:'basic',officers:'ai'});scene.width=390;scene.height=780;scene.seat={side,sector:-1};scene.pointers=new Map([[1,{}]]);scene.view='front'
  const p=sectorToFront(sector,9,side,{x:4,y:9},390,780);scene.local=()=>p;scene.press={...p,at:0};let opened=-1;scene.openView=(_view:string,index:number)=>opened=index
  scene.pointerUp({pointerId:1});assert.equal(opened,sector)
 }
})

test('live tactical HUD binds the actual viewer faction and keeps own/enemy numbers aligned on side changes',()=>{
 const element=()=>({dataset:{} as Record<string,string>,hidden:false,textContent:'',title:'',setAttribute(){},getAttribute(){return ''},remove(){}})
 const nodes=new Map(['[data-total]','[data-bases]','[data-field]','[data-enemy]','.br-artillery-count','[data-incoming]','[data-stop]','.br-mapnumber'].map(key=>[key,element()]))
 const scene=new BrigadeScene()as any
 scene.state=createBrigade({count:9,seed:42,difficulty:'basic',officers:'ai'});scene.state.sectors[0].game.redBases.forEach((base:any)=>base.troops=50)
 scene.layout='battle';scene.view='sector';scene.selected=0
 scene.root={dataset:{},classList:{toggle(){},remove(){}},querySelector:(key:string)=>nodes.get(key)??null,querySelectorAll:()=>[]}
 scene.districtPanel={dataset:{},querySelectorAll:()=>[]};scene.layoutDistrictSignals=()=>{};scene.updateNetworkStatus=()=>{}
 for(const side of ['blue','red','blue']as const){
  scene.seat={side,sector:-1};scene.updateHud()
  assert.equal(scene.root.dataset.viewerSide,side);assert.equal(scene.districtPanel.dataset.viewerSide,side)
  assert.equal(nodes.get('[data-total]')!.textContent,side==='red'?'200':'100')
  assert.equal(nodes.get('[data-enemy]')!.textContent,side==='red'?'100':'200')
 }
})
