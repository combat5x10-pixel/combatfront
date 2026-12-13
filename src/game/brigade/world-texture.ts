import extensionUrl from '../../assets/brigade/world-extension-v47.webp'
import {projectWorld,worldProjection,worldViewBounds,worldRoadGraph} from './world'
import enemyRearUrl from '../../assets/brigade/enemy-rear-v44.webp'
import { districtTextureUrls } from './district-texture'
import masterUrl from '../../assets/brigade/rear.webp'
import band01x1 from '../../assets/brigade/world-v41/band-01@1x.webp'
import band01x2 from '../../assets/brigade/world-v41/band-01@2x.webp'
import band02x1 from '../../assets/brigade/world-v41/band-02@1x.webp'
import band02x2 from '../../assets/brigade/world-v41/band-02@2x.webp'
import band03x1 from '../../assets/brigade/world-v41/band-03@1x.webp'
import band03x2 from '../../assets/brigade/world-v41/band-03@2x.webp'
import band04x1 from '../../assets/brigade/world-v41/band-04@1x.webp'
import band04x2 from '../../assets/brigade/world-v41/band-04@2x.webp'
import band05x1 from '../../assets/brigade/world-v41/band-05@1x.webp'
import band05x2 from '../../assets/brigade/world-v41/band-05@2x.webp'
import band06x1 from '../../assets/brigade/world-v41/band-06@1x.webp'
import band06x2 from '../../assets/brigade/world-v41/band-06@2x.webp'
import band07x1 from '../../assets/brigade/world-v41/band-07@1x.webp'
import band07x2 from '../../assets/brigade/world-v41/band-07@2x.webp'
import band08x1 from '../../assets/brigade/world-v41/band-08@1x.webp'
import band08x2 from '../../assets/brigade/world-v41/band-08@2x.webp'
import band09x1 from '../../assets/brigade/world-v41/band-09@1x.webp'
import band09x2 from '../../assets/brigade/world-v41/band-09@2x.webp'

// Bands wider than 1600 px ship as @2x (full) and @1x (half width). The atlas
// canvas and its coordinates are unchanged; only the source resolution follows
// the screen: full detail for screens wider than 1600 device pixels.
const fullBands=typeof screen==='undefined'||Math.max(screen.width,screen.height)*(globalThis.devicePixelRatio||1)>1600
const urls=fullBands?[band01x2,band02x2,band03x2,band04x2,band05x2,band06x2,band07x2,band08x2,band09x2]:[band01x1,band02x1,band03x1,band04x1,band05x1,band06x1,band07x1,band08x1,band09x1]
const tops=[0,83,274,464,655,846,1037,1227,1309]
// Texture transitions follow matching landscape, independently of district borders.
const cuts=[0,1717/9,1717*2/9,1717*3/9,1717*4/9,910,1717*6/9,1717*7/9,1717*8/9,1717]
export interface WorldTexture {image:CanvasImageSource;width:number;height:number;revision:number}
let master:HTMLImageElement|null=null,atlas:HTMLCanvasElement|null=null,revision=0,atlasStarted=false

/** One immutable high-detail surface, shared by overview and EVERY tactical crop. */
export function getWorldTexture(loadAtlas=true):WorldTexture{
 if(!master){
  master=new Image();master.decoding='async';master.src=masterUrl;master.onload=()=>revision++
 }
 if(loadAtlas&&!atlasStarted){
  atlasStarted=true
  void composeAtlas().then(value=>{atlas=value;revision++}).catch(()=>{atlasStarted=false})
 }
 return atlas?{image:atlas,width:atlas.width,height:atlas.height,revision}:{image:master,width:master.naturalWidth,height:master.naturalHeight,revision}
}

async function loadAtlasImage(url:string):Promise<HTMLImageElement>{
 const image=new Image();image.decoding='async'
 await new Promise<void>(resolve=>{image.onload=()=>resolve();image.onerror=()=>resolve();image.src=url})
 if(image.naturalWidth&&image.decode)await image.decode().catch(()=>{})
 return image
}
async function composeAtlas():Promise<HTMLCanvasElement>{
 // Decode only two adjacent bands, then one tactical district at a time.
 // Eighteen full-size decoded surfaces together exhaust mobile canvas memory.
 const breathe=()=>new Promise<void>(resolve=>setTimeout(resolve,0))
 const canvas=document.createElement('canvas');canvas.width=1880;canvas.height=Math.round(1717*1880/916)
 const ctx=canvas.getContext('2d')!,scale=canvas.width/916
 ctx.imageSmoothingQuality='high'
 if(master?.naturalWidth)ctx.drawImage(master,0,0,canvas.width,canvas.height)
 const paint=(target:CanvasRenderingContext2D,image:HTMLImageElement,index:number,from:number,to:number,destY:number)=>{
  if(!image.naturalWidth)return
  target.drawImage(image,0,(from-tops[index])/408*image.naturalHeight,image.naturalWidth,(to-from)/408*image.naturalHeight,0,destY,canvas.width,(to-from)*scale)
 }
 const strip=document.createElement('canvas');strip.width=canvas.width;strip.height=Math.ceil(20*scale)
 const sc=strip.getContext('2d')!
 let previous:HTMLImageElement|null=null
 for(let i=0;i<9;i++){
  const image=await loadAtlasImage(urls[i]);paint(ctx,image,i,cuts[i],cuts[i+1],cuts[i]*scale)
  if(previous?.naturalWidth&&image.naturalWidth){
   const from=cuts[i]-10,to=cuts[i]+10
   paint(ctx,previous,i-1,from,to,from*scale)
   sc.clearRect(0,0,strip.width,strip.height);sc.globalCompositeOperation='source-over';paint(sc,image,i,from,to,0)
   const gradient=sc.createLinearGradient(0,0,0,20*scale);gradient.addColorStop(0,'#0000');gradient.addColorStop(1,'#000')
   sc.globalCompositeOperation='destination-in';sc.fillStyle=gradient;sc.fillRect(0,0,strip.width,strip.height);sc.globalCompositeOperation='source-over'
   ctx.drawImage(strip,0,from*scale)
  }
  if(previous)previous.src=''
  previous=image;await breathe()
 }
 if(previous)previous.src='';previous=null;strip.width=strip.height=0
 for(let i=0;i<9;i++){
  const image=await loadAtlasImage(districtTextureUrls[i])
  if(image.naturalWidth){ctx.save();ctx.translate(canvas.width,i*canvas.height/9);ctx.rotate(Math.PI/2);ctx.drawImage(image,0,0,canvas.height/9,canvas.width*.46);ctx.restore()}
  image.src='';await breathe()
 }
 return canvas
}

/** Outer terrain is outpainted from this exact atlas; authoritative central textures stay unchanged. */
let enemyRear:HTMLImageElement|null=null,extension:HTMLImageElement|null=null
// Blend only the remote outer edge of each rear. The tactical districts, trunk roads,
// and their coordinate transforms remain the original high-detail pixels.
const rearBlend=.04
let blendedRear:{master:CanvasImageSource;enemy:CanvasImageSource;left:HTMLCanvasElement;right:HTMLCanvasElement;leftWidth:number;rightWidth:number}|null=null
function rearEdges(master:WorldTexture,enemy:HTMLImageElement){
 if(blendedRear?.master===master.image&&blendedRear.enemy===enemy)return blendedRear
 const edge=(source:CanvasImageSource,iw:number,ih:number,right:boolean,sourceWidth:number)=>{
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(sourceWidth));canvas.height=ih
  const c=canvas.getContext('2d')!;c.drawImage(source,right?iw-sourceWidth:0,0,sourceWidth,ih,0,0,canvas.width,ih)
  const mask=c.createLinearGradient(0,0,canvas.width,0);mask.addColorStop(0,right?'#000':'#0000');mask.addColorStop(1,right?'#0000':'#000')
  c.globalCompositeOperation='destination-in';c.fillStyle=mask;c.fillRect(0,0,canvas.width,ih)
  return canvas
 }
 const leftWidth=master.width*rearBlend,rightWidth=(enemy.naturalWidth-738)*rearBlend/.54
 return blendedRear={master:master.image,enemy,left:edge(master.image,master.width,master.height,false,leftWidth),right:edge(enemy,enemy.naturalWidth,enemy.naturalHeight,true,rightWidth),leftWidth,rightWidth}
}
export function drawWorldTerrain(ctx:CanvasRenderingContext2D,w:number,h:number,count:number,view:'blue'|'red'|'full'='full'):number{
 const master=getWorldTexture(),frame=worldProjection(count,w,h,view),bounds=worldViewBounds(9)
 if(!enemyRear){enemyRear=new Image();enemyRear.src=enemyRearUrl;enemyRear.onload=()=>revision++}
 if(!extension){extension=new Image();extension.src=extensionUrl;extension.onload=()=>revision++}
 ctx.save();ctx.fillStyle='#091b1d';ctx.fillRect(0,0,w,h);ctx.beginPath();ctx.rect(frame.left,frame.top,frame.width,frame.height);ctx.clip()
 const paint=(image:CanvasImageSource,iw:number,ih:number,x:number,y:number,width:number,height:number,sx=0,sw=iw)=>{
  const a=projectWorld({x,y},count,w,h,view),b=projectWorld({x:x+width,y:y+height},count,w,h,view)
  ctx.save();ctx.translate(a.x,a.y);ctx.scale(b.x<a.x?-1:1,b.y<a.y?-1:1);ctx.drawImage(image,sx,0,sw,ih,0,0,Math.abs(b.x-a.x),Math.abs(b.y-a.y));ctx.restore()
 }
 if(extension.naturalWidth)paint(extension,extension.naturalWidth,extension.naturalHeight,bounds.x,0,bounds.width,1)
 if(extension.naturalWidth&&master.width&&enemyRear.naturalWidth){
  const edges=rearEdges(master,enemyRear)
  const within=(from:number,to:number,draw:()=>void)=>{
   const a=projectWorld({x:from,y:0},count,w,h,view),b=projectWorld({x:to,y:1},count,w,h,view)
   ctx.save();ctx.beginPath();ctx.rect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(b.x-a.x),Math.abs(b.y-a.y));ctx.clip();draw();ctx.restore()
  }
  within(rearBlend,bounds.x+bounds.width,()=>paint(master.image,master.width,master.height,0,0,1,1))
  paint(edges.left,edges.left.width,edges.left.height,0,0,rearBlend,1)
  within(bounds.x,1.54-rearBlend,()=>paint(enemyRear!,enemyRear!.naturalWidth,enemyRear!.naturalHeight,1,0,.54,1,738,enemyRear!.naturalWidth-738))
  paint(edges.right,edges.right.width,edges.right.height,1.54-rearBlend,0,rearBlend,1)
 }else{
  if(master.width)paint(master.image,master.width,master.height,0,0,1,1)
  if(enemyRear.naturalWidth)paint(enemyRear,enemyRear.naturalWidth,enemyRear.naturalHeight,1,0,.54,1,738,enemyRear.naturalWidth-738)
 }
 if(count===3){
  // These are functional road centerlines from the logistics graph, including marked bridges.
  for(const edge of worldRoadGraph.edges.filter(e=>e.road.startsWith('inner-'))){
   const a=projectWorld(worldRoadGraph.nodes[edge.a],count,w,h,view),b=projectWorld(worldRoadGraph.nodes[edge.b],count,w,h,view)
   ctx.lineCap='round';ctx.strokeStyle='#403e31';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.strokeStyle=edge.bridge?'#d8d6c6':'#bbb59b';ctx.lineWidth=1.4;ctx.stroke()
  }
 }
 ctx.restore();return revision
}

/** Saved pre-v45 drawings keep their original coordinate transform. */
export function drawLegacyWorldTerrain(ctx:CanvasRenderingContext2D,w:number,h:number,extent:number):void{
 const t=getWorldTexture();if(t.width)ctx.drawImage(t.image,0,0,w/extent,h)
 if(enemyRear?.naturalWidth&&extent>1)ctx.drawImage(enemyRear,738,0,enemyRear.naturalWidth-738,enemyRear.naturalHeight,w/extent,0,.54*w/extent,h)
}
