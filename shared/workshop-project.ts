import {isEditorMap,type EditorMap} from '../src/core/maps/workshopRecipeSchema'
import {validArtworkTerrain,type ArtworkTerrain} from '../src/core/maps/workshopArtworkTerrain'
export const MAX_WORKSHOP_PROJECT_BYTES=24*1024*1024
const MAX_MEDIA_BYTES=16*1024*1024
const hex=/^[a-f0-9]{64}$/
export type WorkshopProjectMap=EditorMap & {notes?:{text:string;cells:number[]}[];acceptedArt?:{recipe:string;key:string;terrain?:ArtworkTerrain};reviewedArt?:{key:string;terrain:ArtworkTerrain}}
export interface WorkshopProjectPackage {format:'kombat-map-project';version:1;name:string;exportedAt:number;source?:{id:string;revision:number};map:WorkshopProjectMap;images:{key:string;mime:'image/webp';sha256:string;data:string}[];sha256:string}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const keys=(v:object,allowed:string[])=>Object.keys(v).every(k=>allowed.includes(k))
export function validWorkshopProjectMap(value:unknown):value is WorkshopProjectMap {
 if(!isEditorMap(value)||!keys(value,['schema','seed','baseId','cells','projection','notes','acceptedArt','reviewedArt']))return false
 const v=value as WorkshopProjectMap
 if(v.notes!==undefined&&(!Array.isArray(v.notes)||v.notes.length>200||v.notes.some(n=>!object(n)||!keys(n,['text','cells'])||typeof n.text!=='string'||!n.text.trim()||n.text.length>500||!Array.isArray(n.cells)||!n.cells.length||n.cells.length>200||n.cells.some(i=>!Number.isInteger(i)||i<0||i>=200))))return false
 if(v.acceptedArt!==undefined&&(!object(v.acceptedArt)||!keys(v.acceptedArt,['recipe','key','terrain'])||!hex.test(v.acceptedArt.recipe)||!hex.test(v.acceptedArt.key)||v.acceptedArt.terrain!==undefined&&!validArtworkTerrain(v.acceptedArt.terrain)))return false
 if(v.reviewedArt!==undefined&&(!object(v.reviewedArt)||!keys(v.reviewedArt,['key','terrain'])||!hex.test(v.reviewedArt.key)||!validArtworkTerrain(v.reviewedArt.terrain)))return false
 return true
}
export function canonicalProjectJson(value:unknown):string {
 if(Array.isArray(value))return '['+value.map(canonicalProjectJson).join(',')+']'
 if(value&&typeof value==='object')return '{'+Object.keys(value).filter(k=>(value as Record<string,unknown>)[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canonicalProjectJson((value as Record<string,unknown>)[k])).join(',')+'}'
 return JSON.stringify(value)
}
export async function projectHash(value:string|Uint8Array){
 const bytes=typeof value==='string'?new TextEncoder().encode(value):value
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes as BufferSource)),n=>n.toString(16).padStart(2,'0')).join('')
}
export function projectImageBytes(data:string):Uint8Array {
 const padding=data.endsWith('==')?2:data.endsWith('=')?1:0
 if(!data.length||data.length%4!==0||data.length>Math.ceil(MAX_MEDIA_BYTES/3)*4||/[^A-Za-z0-9+/]/.test(data.slice(0,data.length-padding)))throw Error('Повреждены данные снимка проекта.')
 return Uint8Array.from(atob(data),c=>c.charCodeAt(0))
}
/** Checks encoded dimensions without allocating a decoded image. */
export function webpDimensions(bytes:Uint8Array):{width:number;height:number}|null {
 const text=(a:number,b:number)=>String.fromCharCode(...bytes.slice(a,b))
 if(bytes.length<30||text(0,4)!=='RIFF'||text(8,12)!=='WEBP')return null
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 if(view.getUint32(4,true)+8!==bytes.length)return null
 const u24=(p:number)=>bytes[p]+bytes[p+1]*256+bytes[p+2]*65536
 const tag=text(12,16)
 if(tag==='VP8X')return {width:u24(24)+1,height:u24(27)+1}
 if(tag==='VP8 '&&text(23,26)==='\x9d\x01\x2a')return {width:view.getUint16(26,true)&16383,height:view.getUint16(28,true)&16383}
 if(tag==='VP8L'&&bytes[20]===47)return {width:1+((bytes[21]|bytes[22]<<8)&16383),height:1+((bytes[22]>>6|bytes[23]<<2|bytes[24]<<10)&16383)}
 return null
}
export async function validateWorkshopProject(value:unknown):Promise<WorkshopProjectPackage> {
 if(!object(value)||!keys(value,['format','version','name','exportedAt','source','map','images','sha256'])||value.format!=='kombat-map-project'||value.version!==1||typeof value.name!=='string'||!value.name.trim()||value.name.length>100||!Number.isSafeInteger(value.exportedAt)||Number(value.exportedAt)<=0||!validWorkshopProjectMap(value.map)||!Array.isArray(value.images)||value.images.length>2||typeof value.sha256!=='string'||!hex.test(value.sha256))throw Error('Неверный формат проекта карты.')
 if(value.source!==undefined&&(!object(value.source)||!keys(value.source,['id','revision'])||typeof value.source.id!=='string'||value.source.id.length>120||!Number.isSafeInteger(value.source.revision)||Number(value.source.revision)<1))throw Error('Повреждена ссылка на версию проекта.')
 const required=new Set([value.map.acceptedArt?.key,value.map.reviewedArt?.key].filter((k):k is string=>!!k)),found=new Set<string>()
 let mediaBytes=0
 for(const image of value.images){
  if(!object(image)||!keys(image,['key','mime','sha256','data'])||typeof image.key!=='string'||!hex.test(image.key)||found.has(image.key)||!required.has(image.key)||image.mime!=='image/webp'||typeof image.data!=='string'||typeof image.sha256!=='string'||!hex.test(image.sha256))throw Error('Неверный снимок проекта карты.')
  const bytes=projectImageBytes(image.data),size=webpDimensions(bytes)
  mediaBytes+=bytes.length
  if(mediaBytes>MAX_MEDIA_BYTES||!size||size.width<1||size.height<1||size.width>8192||size.height>8192||size.width*size.height>16777216)throw Error('Снимок проекта повреждён или слишком велик.')
  if(await projectHash(bytes)!==image.sha256)throw Error('Контрольная сумма снимка не совпадает.')
  found.add(image.key)
 }
 if([...required].some(k=>!found.has(k)))throw Error('В проекте отсутствует принятый или проверенный снимок.')
 const {sha256,...payload}=value
 const canonical=canonicalProjectJson(payload)
 if(new TextEncoder().encode(canonical).length>MAX_WORKSHOP_PROJECT_BYTES)throw Error('Проект карты слишком велик.')
 if(await projectHash(canonical)!==sha256)throw Error('Контрольная сумма проекта не совпадает.')
 return value as unknown as WorkshopProjectPackage
}
