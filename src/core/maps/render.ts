import { t as translateText } from '../../i18n'
import { redWorkshopPhoto, releaseRedWorkshopPhoto } from './workshopPhotoLight'
import { getMapDefinition } from './catalog'
import { isWorkshopMapId, type MapId } from './types'
import { getDistrictTexture } from '../../game/brigade/district-texture'
import { getWorldTexture } from '../../game/brigade/world-texture'

const textures = new Map<MapId, { url:string; image:HTMLImageElement }>()
const photoLoaders=new Map<MapId,()=>Promise<Blob|null>>()
const photoJobs=new Map<MapId,Promise<string>>()
const photoUrls=new Map<MapId,string>()
const photoRetryAfter=new Map<MapId,number>()
export const MAX_WORKSHOP_PHOTOS=3
function releaseTexture(mapId:MapId){
  const cached=textures.get(mapId)
  if(cached){releaseRedWorkshopPhoto(cached.image);cached.image.removeAttribute?.('src');textures.delete(mapId)}
}
/** Durable recipes remain registered; only disposable decoded media is bounded. */
export function registerMapPhotoLoader(mapId:MapId,loader:()=>Promise<Blob|null>){photoLoaders.set(mapId,loader);photoRetryAfter.delete(mapId)}
export function attachMapPhoto(mapId:MapId,blob:Blob):string {
  const map=getMapDefinition(mapId),prior=photoUrls.get(mapId)
  if(prior){photoUrls.delete(mapId);photoUrls.set(mapId,prior);return prior}
  const url=URL.createObjectURL(blob);map.backgroundUrl=url;photoUrls.set(mapId,url)
  const texture=textures.get(mapId)
  if(texture){texture.url=url;texture.image.src=url}
  while(photoUrls.size>MAX_WORKSHOP_PHOTOS){
    const [old,oldUrl]=photoUrls.entries().next().value!
    photoUrls.delete(old);releaseTexture(old)
    if(getMapDefinition(old).backgroundUrl===oldUrl)getMapDefinition(old).backgroundUrl=''
    URL.revokeObjectURL(oldUrl)
  }
  return url
}
export async function loadMapPhoto(mapId:MapId):Promise<string>{
  const current=photoUrls.get(mapId)
  if(current){photoUrls.delete(mapId);photoUrls.set(mapId,current);return current}
  const loader=photoLoaders.get(mapId)
  if(!loader)return getMapDefinition(mapId).backgroundUrl
  if((photoRetryAfter.get(mapId)??0)>Date.now())return ''
  let job=photoJobs.get(mapId)
  if(!job){job=loader().then(blob=>{if(blob)return attachMapPhoto(mapId,blob);photoRetryAfter.set(mapId,Date.now()+15000);return ''}).catch(error=>{photoRetryAfter.set(mapId,Date.now()+15000);throw error}).finally(()=>photoJobs.delete(mapId));photoJobs.set(mapId,job)}
  return job
}

export function getMapTexture(mapId: MapId): HTMLImageElement {
  const url = getMapDefinition(mapId).backgroundUrl
  const cached = textures.get(mapId)
  if(photoLoaders.has(mapId))void loadMapPhoto(mapId).catch(()=>{})
  if (cached?.url === url) {textures.delete(mapId);textures.set(mapId,cached);return cached.image}
  const image = new Image()
  image.decoding = 'async'
  if (url) image.src = url
  textures.set(mapId, {url, image})
  while(textures.size>8)releaseTexture(textures.keys().next().value!)
  return image
}

/** Invalidates retained terrain when the sharper geographic level finishes loading. */
export function getMapSurfaceRevision(mapId:MapId):string {
 const texture=getMapTexture(mapId)
 const map=getMapDefinition(mapId)
 if(!map.backgroundCrop)return String(texture.naturalWidth)
 const detail=getDistrictTexture(mapId);if(detail)return `detail:${detail.revision}`
 const world=getWorldTexture(false)
 return `atlas:${world.revision}:${world.width}`
}

/** Shared by battle and map study: same image geometry and obstacle marks. */
export function drawMapSurface(ctx: CanvasRenderingContext2D, mapId: MapId, w: number, h: number, flip = false): void {
  const map = getMapDefinition(mapId), texture = getMapTexture(mapId)
  const detail=map.backgroundCrop?getDistrictTexture(mapId):null
  const surface = map.backgroundCrop ? getWorldTexture(false) : {image:texture,width:texture.naturalWidth,height:texture.naturalHeight}
  ctx.save()
  if (flip) { ctx.translate(0, h); ctx.scale(1, -1) }
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high'
  if(detail)ctx.drawImage(detail.image,0,0,w,h)
  else if (surface.width > 0) {
    const crop = map.backgroundCrop
    if (crop) {
      ctx.save(); ctx.translate(0,h); ctx.rotate(-Math.PI/2)
      ctx.drawImage(surface.image,crop.x*surface.width,crop.y*surface.height,crop.width*surface.width,crop.height*surface.height,0,0,h,w)
      ctx.restore()
    } else {
      const plate=flip&&isWorkshopMapId(mapId)?redWorkshopPhoto(texture,map.cells,map.cols,map.rows):texture
      ctx.drawImage(plate,0,0,w,h)
    }
  }
  else { ctx.fillStyle = '#283022'; ctx.fillRect(0, 0, w, h) }
  drawMapMarks(ctx,mapId,w,h)
  ctx.restore()
  if (isWorkshopMapId(mapId) && !map.backgroundUrl) {
    ctx.save()
    ctx.font = '14px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = '#eceadf'
    ctx.fillText(translateText('Для загрузки исходного снимка нужна связь'), w / 2, h / 2, w - 12)
    ctx.restore()
  }
}

export function drawMapMarks(ctx:CanvasRenderingContext2D,mapId:MapId,w:number,h:number):void {
  const map=getMapDefinition(mapId),cw=w/map.cols,ch=h/map.rows
  ctx.save()
  for (let i = 0; i < map.cells.length; i++) {
    if (map.cells[i].layers.passable) continue
    const x = (i % map.cols) * cw, y = Math.floor(i / map.cols) * ch
    ctx.fillStyle = 'rgba(36,22,15,.35)'; ctx.fillRect(x, y, cw, ch)
    ctx.strokeStyle = 'rgba(240,179,140,.8)'; ctx.lineWidth = 1.3
    ctx.beginPath(); ctx.moveTo(x + cw * .25, y + ch * .25); ctx.lineTo(x + cw * .75, y + ch * .75)
    ctx.moveTo(x + cw * .75, y + ch * .25); ctx.lineTo(x + cw * .25, y + ch * .75); ctx.stroke()
  }
  for (const edge of map.edges) {
    if (!edge.crossing && mapId !== 'highlands-v1' && mapId !== 'floodplain-v1') continue
    const horizontal = edge.a.row !== edge.b.row
    const x = horizontal ? (edge.a.col + .5) * cw : Math.max(edge.a.col, edge.b.col) * cw
    const y = horizontal ? Math.max(edge.a.row, edge.b.row) * ch : (edge.a.row + .5) * ch
    ctx.strokeStyle = edge.crossing === 'bridge' ? 'rgba(255,214,92,.88)'
      : edge.crossing === 'ford' ? 'rgba(114,219,255,.78)' : mapId === 'floodplain-v1' ? 'rgba(114,219,255,.65)' : 'rgba(233,173,132,.8)'
    ctx.lineWidth = edge.crossing === 'bridge' ? 4 : 2.5
    ctx.setLineDash(edge.crossing === 'ford' ? [5, 4] : edge.crossing ? [] : [4, 3])
    const half = edge.crossing ? .32 : .48
    ctx.beginPath(); ctx.moveTo(x - (horizontal ? cw * half : 0), y - (horizontal ? 0 : ch * half))
    ctx.lineTo(x + (horizontal ? cw * half : 0), y + (horizontal ? 0 : ch * half)); ctx.stroke()
  }
  ctx.restore()
}

export function drawMapGrid(ctx: CanvasRenderingContext2D, w: number, h: number, flip = false): void {
  const cw = w / 10, ch = h / 20
  ctx.save()
  for (let x = 0; x <= 10; x++) {
    ctx.strokeStyle = x % 2 === 0 ? 'rgba(235,242,232,.27)' : 'rgba(235,242,232,.13)'
    ctx.lineWidth = x % 2 === 0 ? 1.35 : .8
    ctx.beginPath(); ctx.moveTo(x * cw, 0); ctx.lineTo(x * cw, h); ctx.stroke()
  }
  for (let y = 0; y <= 20; y++) {
    ctx.strokeStyle = y % 2 === 0 ? 'rgba(235,242,232,.27)' : 'rgba(235,242,232,.13)'
    ctx.lineWidth = y % 2 === 0 ? 1.35 : .8
    ctx.beginPath(); ctx.moveTo(0, y * ch); ctx.lineTo(w, y * ch); ctx.stroke()
  }
  ctx.font = 'bold 13px sans-serif'; ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.fillStyle = '#e3eeea'
  for (let col = 0; col < 10; col++) ctx.fillText(String.fromCharCode(65 + col), col * cw + cw / 2 - 4, 3)
  for (let row = 0; row < 20; row++) ctx.fillText(String(row + 1), 3, (flip ? 19 - row : row) * ch + 3)
  ctx.restore()
}
