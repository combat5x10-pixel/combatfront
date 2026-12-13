import type {ArtworkTerrain} from '../core/maps/workshopArtworkTerrain'

/** Anchor the model's lake to pixels in this generated plate. Only expand or
 * retract a named lake near its own shoreline; do not classify unrelated roofs,
 * shadows, rivers or marshes from color alone.
 */
export function registerLakeShore(terrain:ArtworkTerrain,data:Uint8ClampedArray,width:number,height:number):ArtworkTerrain {
  if(!terrain.rows.some(row=>row.match(/.[L]./g)) || !width||!height||data.length!==width*height*4)return terrain
  const codes=terrain.rows.flatMap(row=>row.match(/.{3}/g)!)
  const lakes=codes.map((code,index)=>code[1]==='L'?index:-1).filter(i=>i!==-1)
  const cells=codes.map((_,i)=>{
    const col=i%10,row=Math.floor(i/10),left=Math.round(width*col/10),right=Math.round(width*(col+1)/10)
    const top=Math.round(height*row/20),bottom=Math.round(height*(row+1)/20)
    let blue=0,foliage=0,rough=0,sampled=0
    for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
      const k=(y*width+x)*4,r=data[k],g=data[k+1],b=data[k+2]
      if(g>1.07*r && b>1.1*r && b>.94*g && r+g+b>90)blue++
      if(g>b*1.25 && g>r*.93)foliage++
      if(x>left && x+1<right && y>top && y+1<bottom){
        sampled++
        // At 30 samples per cell, dappled foliage, roofs and rock edges
        // contrast strongly with their neighbours; still water rarely does.
        if([k-4,k+4,k-width*4,k+width*4].some(n=>
          Math.max(Math.abs(r-data[n]),Math.abs(g-data[n+1]),Math.abs(b-data[n+2]))>=30))rough++
      }
    }
    const total=(right-left)*(bottom-top)
    return {blue:blue/total,foliage:foliage/total,rough:rough/Math.max(1,sampled)}
  })
  const nearby=(a:number,b:number)=>Math.abs(a%10-b%10)<=1&&Math.abs(Math.floor(a/10)-Math.floor(b/10))<=1
  // Brown lakes do not produce a reliable blue-green signal. Require a
  // majority-water anchor within one square of the model's own lake first.
  const anchors=lakes.filter(i=>cells.some((sample,k)=>sample.blue>=.54&&nearby(i,k)))
  const rows=terrain.rows.map((row,y)=>row.replace(/.{3}/g,(code,offset)=>{
    const i=y*10+offset/3
    if(code[1]==='R'||code[2]==='X')return code
    const {blue,foliage,rough}=cells[i]
    // Without a local blue-water anchor, contradict a lake only when both
    // land-like colors and dense high-contrast texture cover most of it.
    // Turbid, shadowed, neutral or green lakes can be smooth and non-blue.
    if(code[1]==='L' && blue<.07 && foliage>.45 && rough>.50)return code[0]+'D'+code[2]
    if(!anchors.some(k=>nearby(i,k)))return code
    if(blue>=.54)return 'OL'+code[2]
    if(code[1]==='L'&&blue<.33)return code[0]+(blue<.07?'D':'B')+code[2]
    return code
  }))
  return rows.every((row,i)=>row===terrain.rows[i])?terrain:{...terrain,rows}
}
export async function checkGeneratedLake(terrain:ArtworkTerrain,blob:Blob):Promise<ArtworkTerrain> {
  if(!terrain.rows.some(row=>row.match(/.[L]./g)))return terrain
  const url=URL.createObjectURL(blob)
  try{
    const image=new Image();image.src=url;await image.decode()
    const canvas=document.createElement('canvas');canvas.width=300;canvas.height=600
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    if(!ctx)return terrain
    ctx.drawImage(image,0,0,300,600)
    return registerLakeShore(terrain,ctx.getImageData(0,0,300,600).data,300,600)
  }finally{URL.revokeObjectURL(url)}
}
