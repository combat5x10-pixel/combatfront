import { getMapDefinition, isMapId, registerWorkshopMap } from '../core/maps/catalog'
import {attachMapPhoto,registerMapPhotoLoader} from '../core/maps/render'
import { isEditorMap, materializeWorkshopTerrain, toMapDefinition, type EditorMap } from '../core/maps/mapWorkshop'
import { isWorkshopMapId, type WorkshopMapId } from '../core/maps/types'
import {isWorkshopRoomRecipe, type WorkshopRoomRecipe} from '../core/maps/workshopRecipeSchema'
import type {ArtworkTerrain} from '../core/maps/workshopArtworkTerrain'
import { createMapStorage, type EditorMapRecord } from './mapEditorStorage'

type StoredRecipe = EditorMap & {acceptedArt?:{key:string;terrain?:ArtworkTerrain}}
type Publication = {roomOnly?:boolean; id: WorkshopMapId; recipe: StoredRecipe; image: Blob; sourceId?:string; sourceRevision?:number; scenarioLayout?:string; publishedAt?:number }
const shelf = (owner: string) => createMapStorage<Publication>('workshop-play:' + owner)
export const workshopShelfMarker = (owner: string) => 'combat:workshop-play:' + owner

function publicationSummary({image:_,...summary}:Publication){return summary}
function installPublication(record:EditorMapRecord<Omit<Publication,'image'>>, owner:string, image?:Blob) {
  const {id,recipe,sourceId,sourceRevision,scenarioLayout}=record.map
  const installed=isMapId(id)
  const definition=installed?getMapDefinition(id):toMapDefinition(recipe,id,record.name)
  const release=sourceId&&sourceRevision ? {sourceId,sourceRevision,publishedAt:record.map.publishedAt??record.updatedAt,scenarioLayout}:undefined
  registerWorkshopMap(definition,release,record.map.roomOnly===true)
  // Retain a lightweight locator, never a Blob captured by every registry entry.
  const recordId=record.id
  registerMapPhotoLoader(id,async()=>{
    const stored=await shelf(owner).load(recordId)
    if(stored.map.image.type==='image/webp')return stored.map.image
    await recoverPhoto(owner,stored)
    const recovered=await shelf(owner).load(recordId)
    return recovered.map.image.type==='image/webp'?recovered.map.image:null
  })
  if(image?.type==='image/webp')attachMapPhoto(id,image)
  return definition
}

async function digest(bytes: BufferSource) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('')
}

export async function publishForPractice(owner: string, record: Pick<EditorMapRecord<EditorMap>,'map'|'name'|'id'|'revision'>, art: {key: string; blob: Blob}) {
  if(art.blob.type!=='image/webp')throw Error('Для боя нужен исходный снимок местности. Откройте его в конструкторе.')
  const imageHash = await digest(await art.blob.arrayBuffer())
  // The display name/revision can change while the authored grid and image remain identical.
  const scenarioLayout=await digest(new TextEncoder().encode(JSON.stringify([record.map,imageHash])))
  const content = JSON.stringify([record.id, record.revision, art.key, imageHash])
  const id: WorkshopMapId = `workshop-map-${await digest(new TextEncoder().encode(content))}`
  const map:Publication={id,recipe:record.map,image:art.blob,sourceId:record.id,sourceRevision:record.revision,scenarioLayout}
  const snapshot = await shelf(owner).save({name: record.name,map,summary:publicationSummary(map),requestId:id})
  snapshot.map.scenarioLayout ??= scenarioLayout
  try {localStorage.setItem(workshopShelfMarker(owner), id)} catch { /* Stored in IndexedDB. */ }
  return installPublication(snapshot,owner,art.blob)
}

async function saveRestoredPhoto(owner:string, record:EditorMapRecord<Publication>, photo:Blob) {
  if(photo.type!=='image/webp')throw Error('Неверный формат исходного снимка.')
  const map={...record.map,image:photo,publishedAt:record.map.publishedAt??record.updatedAt}
  // The map ID, recipe, scenario assignment and prior shelf revision remain
  // valid for previously played matches. Parallel restores share one write.
  const restored={...record,map}
  installPublication(restored,owner,photo)
  await shelf(owner).save({id:record.id,name:record.name,expectedRevision:record.revision,map,summary:publicationSummary(map),
    requestId:'original-photo/'+map.id})
}

async function recoverPhoto(owner:string,record:EditorMapRecord<Publication>) {
  let photo:Blob|null=null
  const {map}=record
  if(map.roomOnly) {
    const {workshopRoomResponse}=await import('./workshopRoomClient')
    const response=await workshopRoomResponse(map.id+'/art')
    if(response.ok)photo=await response.blob()
  } else if(map.recipe.acceptedArt?.key) {
    const {readMapArt}=await import('./mapArt')
    photo=await readMapArt(owner,map.recipe.acceptedArt.key)
  }
  if(photo)await saveRestoredPhoto(owner,record,photo)
}

const restoring=new Map<string,Promise<void>>()
export async function restoreWorkshopMaps(owner: string, backgroundPhotos=false) {
  const store = shelf(owner)
  const jobs:Promise<void>[]=[]
  for (const item of await store.list()) {
    const summary=item.summary as Omit<Publication,'image'>|undefined
    if(summary && isWorkshopMapId(summary.id) && isEditorMap(summary.recipe)){
      installPublication({...item,map:summary},owner)
      continue
    }
    // Older shelves have no metadata index. Read their recipe once, but leave
    // original WebP bytes undecoded until the chosen map or replay requests them.
    const record = await store.load(item.id,item.revision),{map}=record
    if(!isWorkshopMapId(map.id)||!isEditorMap(map.recipe)||!(map.image instanceof Blob))continue
    if(map.sourceId&&!map.scenarioLayout){
      const imageHash=await digest(await map.image.arrayBuffer())
      map.scenarioLayout=await digest(new TextEncoder().encode(JSON.stringify([map.recipe,imageHash])))
    }
    installPublication(record,owner)
    if(map.image.type==='image/webp')continue
    const key=owner+'/'+map.id
    let job=restoring.get(key)
    if(!job){
      job=recoverPhoto(owner,record).catch(error=>console.warn('[workshop] Original photograph unavailable',error)).finally(()=>restoring.delete(key))
      restoring.set(key,job)
    }
    jobs.push(job)
  }
  // Restore the playable/replay registry immediately at startup even when an
  // archived original requires a network read. Retry when connectivity returns.
  if(!backgroundPhotos)await Promise.all(jobs)
}

// Use only the active player's shelf. Other accounts may share this browser.
export async function tacticMapPublications(owner:string) {
  const store=shelf(owner)
  const publications:Array<{id:WorkshopMapId,recordId:string,name:string,revision:number}>=[]
  for(const entry of await store.list()){
    const item=entry.summary as Omit<Publication,'image'>|undefined
    const map=item??(await store.load(entry.id,entry.revision)).map
    if(map.sourceId&&map.sourceRevision&&!map.roomOnly&&isWorkshopMapId(map.id)&&isMapId(map.id)){
      publications.push({id:map.id,recordId:entry.id,name:entry.name,revision:map.sourceRevision})
    }
  }
  return publications
}

export async function tacticMapPublication(owner:string,recordId:string,expected:WorkshopMapId){
  const {name,map}=await shelf(owner).load(recordId)
  if(map.id!==expected||map.roomOnly||!map.sourceId||!map.sourceRevision||!map.recipe.acceptedArt?.key)throw Error('Редакция карты недоступна на этом устройстве.')
  const imageHash=await digest(await map.image.arrayBuffer())
  return {name,sourceId:map.sourceId,revision:map.sourceRevision,artKey:map.recipe.acceptedArt.key,imageHash,recipe:materializeWorkshopTerrain(map.recipe)}
}

export async function workshopRoomSource(owner:string,id:WorkshopMapId) {
  const store=shelf(owner)
  for(const row of await store.list()){
    const {map}=await store.load(row.id,row.revision)
    if(map.id!==id)continue
    const accepted=map.recipe.acceptedArt
    if(!accepted?.key)break
    return {name:row.name,recipe:materializeWorkshopTerrain(map.recipe),artKey:accepted.key}
  }
  throw new Error('Откройте собственную опубликованную версию этой карты в конструкторе.')
}

export async function installWorkshopRoomMap(owner:string,id:WorkshopMapId,name:string,recipe:WorkshopRoomRecipe,image:Blob) {
  if(!isWorkshopRoomRecipe(recipe)||image.type!=='image/webp')throw Error('Не удалось прочитать карту комнаты.')
  if(recipe.projectArtEdits){
    // v168 rooms stored authored cells plus later gameplay edits separately.
    // Preserve the recorded simulation while displaying the original room WebP.
    const {projectArtworkTerrain}=await import('../core/maps/projectArtwork')
    const terrain=projectArtworkTerrain(recipe,recipe.projectArtEdits)
    recipe=materializeWorkshopTerrain({...recipe,acceptedArt:{terrain}})
  }
  const map:Publication={id,recipe,image,roomOnly:true}
  const snapshot=await shelf(owner).save({name,map,summary:publicationSummary(map),requestId:id})
  if(snapshot.map.image.type==='image/webp')installPublication(snapshot,owner,image)
  else await saveRestoredPhoto(owner,snapshot,image)
}
