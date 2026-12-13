// A photograph retains the light from the day it was taken. Reflecting its rows
// reverses the apparent lighting on north/south slopes. Estimate that component
// from the photo and known elevations before reflecting it. No pixels move here.
import type { MapCell } from './types'

type Ground = Pick<MapCell, 'elevationM' | 'layers'>

export function redPhotoGains(cells:readonly Ground[], luma:readonly number[], cols:number, rows:number):Float32Array|null {
  const count=cols*rows
  if(cells.length!==count || luma.length!==count || cols<3 || rows<3)return null
  const sample=(x:number,y:number)=>cells[Math.max(0,Math.min(rows-1,y))*cols+Math.max(0,Math.min(cols-1,x))].elevationM
  const terrain=cells.map((cell,i)=>{
    const x=i%cols,y=Math.floor(i/cols),{layers}=cell
    const usable=!(layers.water==='river'||layers.water==='pond'||layers.structures!=='none')
    return {dx:(sample(x+1,y)-sample(x-1,y))*.5, dy:(sample(x,y+1)-sample(x,y-1))*.5,
      z:Math.log(Math.max(1,luma[i])), group:usable?[layers.vegetation,layers.surface].join('/'):''}
  })
  // Compare neighboring patches of similar ground. Subtracting their brightness
  // cancels much of the material colour and broad geographic variation.
  const pairs:{x:number;y:number;z:number}[]=[]
  for(let i=0;i<count;i++){
    const a=terrain[i]
    if(!a.group)continue
    for(const j of [i%cols<cols-1?i+1:-1,i+cols]){
      const b=terrain[j]
      if(b?.group!==a.group)continue
      pairs.push({x:a.dx-b.dx,y:a.dy-b.dy,z:a.z-b.z})
    }
  }
  if(pairs.length<16)return null
  let xx=0,xy=0,xz=0,yy=0,yz=0
  for(const p of pairs){xx+=p.x*p.x;xy+=p.x*p.y;xz+=p.x*p.z;yy+=p.y*p.y;yz+=p.y*p.z}
  // Remove any east/west lighting before fitting the component that changes
  // sign in red view. Near-collinear slopes cannot identify that component.
  const yResidual=yy-(xx>0?xy*xy/xx:0)
  if(yResidual<Math.max(5,.06*yy))return null
  const slope=(yz-(xx>0?xy*xz/xx:0))/yResidual
  if(slope<=0)return null // already lit from the screen top after reflection
  let signal=0,noise=0,consistent=0,influential=0
  for(const p of pairs){
    const expected=slope*(p.y-(xx>0?p.x*xy/xx:0))
    const observed=p.z-(xx>0?p.x*xz/xx:0)
    signal+=expected*expected;noise+=(expected-observed)**2
    if(Math.abs(expected)>.012){influential++;if(expected*observed>0)consistent++}
  }
  if(influential<8 || consistent/influential<.65 || signal<.18*noise)return null
  return Float32Array.from(terrain,p=>p.group?Math.exp(Math.max(-.42,Math.min(.42,-2*slope*p.dy))):1)
}

// Keep only the currently used red photograph in memory. Retained battle
// layers reuse it. Opening another map releases the previous processed canvas.
let cached:{image:HTMLImageElement;cells:readonly Ground[];surface:HTMLImageElement|HTMLCanvasElement}|undefined
export function releaseRedWorkshopPhoto(image:HTMLImageElement){
  if(cached?.image!==image)return
  if(cached.surface!==image && 'width' in cached.surface){cached.surface.width=1;cached.surface.height=1}
  cached=undefined
}
export function redWorkshopPhoto(image:HTMLImageElement,cells:readonly Ground[],cols:number,rows:number):HTMLImageElement|HTMLCanvasElement {
  if(cached?.image===image && cached.cells===cells)return cached.surface
  if(!image.naturalWidth || !image.naturalHeight || typeof document==='undefined')return image
  const canvas=document.createElement('canvas')
  // First measure cell averages on a thumbnail. Only a confirmed directional
  // slope calls for processing the full resolution photograph.
  const n=6
  canvas.width=cols*n;canvas.height=rows*n
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  let surface:HTMLImageElement|HTMLCanvasElement=image
  if(ctx)try{
    ctx.drawImage(image,0,0,canvas.width,canvas.height)
    const samples=ctx.getImageData(0,0,canvas.width,canvas.height).data
    const luma=new Array<number>(cols*rows).fill(0)
    for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){
      const i=(y*canvas.width+x)*4
      luma[Math.floor(y/n)*cols+Math.floor(x/n)]+=(samples[i]*.2126+samples[i+1]*.7152+samples[i+2]*.0722)/(n*n)
    }
    const gains=redPhotoGains(cells,luma,cols,rows)
    if(gains){
      canvas.width=image.naturalWidth;canvas.height=image.naturalHeight
      ctx.drawImage(image,0,0)
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),data=pixels.data
      const left=new Uint16Array(canvas.width),right=new Uint16Array(canvas.width),fraction=new Float32Array(canvas.width)
      for(let x=0;x<canvas.width;x++){
        const u=Math.max(0,Math.min(cols-1,(x+.5)*cols/canvas.width-.5))
        left[x]=Math.floor(u);right[x]=Math.ceil(u);fraction[x]=u-left[x]
      }
      const row=new Float32Array(cols)
      for(let y=0;y<canvas.height;y++){
        const v=Math.max(0,Math.min(rows-1,(y+.5)*rows/canvas.height-.5))
        const top=Math.floor(v)*cols,bottom=Math.min(rows-1,Math.ceil(v))*cols,fy=v-Math.floor(v)
        for(let col=0;col<cols;col++)row[col]=gains[top+col]*(1-fy)+gains[bottom+col]*fy
        for(let x=0;x<canvas.width;x++){
          const start=row[left[x]]
          const gain=start+(row[right[x]]-start)*fraction[x]
          const i=(y*canvas.width+x)*4
          data[i]*=gain;data[i+1]*=gain;data[i+2]*=gain
        }
      }
      ctx.putImageData(pixels,0,0)
      surface=canvas
    }
  }catch{ /* Keep the original photograph if pixel readback is unavailable. */ }
  if(surface===image){canvas.width=1;canvas.height=1}
  cached={image,cells,surface}
  return surface
}
