import flat from '../assets/combat/expressive-v1/flat-v1.webp'
import floodplain from '../assets/combat/expressive-v1/floodplain-v1.webp'
import ravines from '../assets/combat/expressive-v1/ravines-v1.webp'
import valley from '../assets/combat/expressive-v1/valley-v1.webp'
import {MAP_ART_STYLE_ATLAS,MAP_ART_STYLE_CROPS,mapArtStyleDestination} from '../../shared/map-art-style'

const sources={flat,floodplain,ravines,valley}

export async function drawMapArtStyle(canvas:HTMLCanvasElement):Promise<void> {
  canvas.width=MAP_ART_STYLE_ATLAS.width
  canvas.height=MAP_ART_STYLE_ATLAS.height
  const ctx=canvas.getContext('2d')
  if(!ctx)throw new Error('Не удалось подготовить образцы аэрофотосъёмки.')
  const images=await Promise.all(Object.entries(sources).map(async([name,src])=>{
    const image=new Image()
    image.src=src
    await image.decode()
    if(!image.naturalWidth||!image.naturalHeight)throw new Error('Не удалось загрузить образцы аэрофотосъёмки.')
    return [name,image] as const
  }))
  const loaded=Object.fromEntries(images)
  ctx.fillStyle='#c9c8c1'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.imageSmoothingEnabled=true
  ctx.imageSmoothingQuality='high'
  MAP_ART_STYLE_CROPS.forEach((crop,index)=>{
    const source=loaded[crop.asset],dest=mapArtStyleDestination(index)
    ctx.drawImage(source,crop.x*source.naturalWidth,crop.y*source.naturalHeight,
      crop.width*source.naturalWidth,crop.height*source.naturalHeight,dest.x,dest.y,dest.width,dest.height)
  })
}
