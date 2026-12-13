import {createMapStorage} from './mapEditorStorage'
import {auth} from '../firebase/config'
import {canonicalProjectJson,projectHash,projectImageBytes,validateWorkshopProject,type WorkshopProjectMap,type WorkshopProjectPackage} from '../../shared/workshop-project'
export {MAX_WORKSHOP_PROJECT_BYTES,validateWorkshopProject} from '../../shared/workshop-project'
const mediaShelf=(owner:string)=>createMapStorage<{key:string;image:Blob}>('workshop-project-media:'+owner)
export async function readImportedMapPhoto(owner:string,key:string):Promise<Blob|null>{
 const shelf=mediaShelf(owner),row=(await shelf.list()).find(r=>(r.summary as {key?:string}|undefined)?.key===key)
 return row?(await shelf.load(row.id)).map.image:null
}
export async function installProjectMedia(owner:string,project:WorkshopProjectPackage){
 // The caller has validated the entire package before any durable write.
 for(const image of project.images){
  const previous=await readImportedMapPhoto(owner,image.key)
  if(previous){if(await projectHash(new Uint8Array(await previous.arrayBuffer()))!==image.sha256)throw Error('Снимок с этим идентификатором уже сохранён с другим содержимым. Исходная копия сохранена.');continue}
  const blob=new Blob([projectImageBytes(image.data) as BlobPart],{type:image.mime})
  await mediaShelf(owner).save({name:image.key,map:{key:image.key,image:blob},summary:{key:image.key},requestId:image.key})
 }
}
export async function exportWorkshopProject(name:string,map:WorkshopProjectMap,readImage:(key:string)=>Promise<Blob|null>,source?:{id:string;revision:number}):Promise<WorkshopProjectPackage>{
 const images:WorkshopProjectPackage['images']=[]
 for(const key of new Set([map.acceptedArt?.key,map.reviewedArt?.key].filter((k):k is string=>!!k))){
  const blob=await readImage(key)
  if(!blob)throw Error('Исходный снимок недоступен. Подключитесь к сети и откройте его перед экспортом.')
  const bytes=new Uint8Array(await blob.arrayBuffer());let binary=''
  for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768))
  images.push({key,mime:'image/webp',sha256:await projectHash(bytes),data:btoa(binary)})
 }
 const payload={format:'kombat-map-project' as const,version:1 as const,name,exportedAt:Date.now(),...(source&&{source}),map:structuredClone(map),images}
 return validateWorkshopProject({...payload,sha256:await projectHash(canonicalProjectJson(payload))})
}
export interface CloudProjectInfo {id:string;revision:number;name:string;updatedAt:number;sha256:string}
async function request(owner:string,path:string,init:RequestInit={}){
 const user=auth.currentUser
 if(!user||user.uid!==owner)throw Error('Войдите в профиль автора карты.')
 const token=await user.getIdToken()
 if(auth.currentUser?.uid!==owner)throw Error('Профиль автора изменился.')
 const result=await fetch('/api/workshop-projects'+path,{...init,signal:init.signal??AbortSignal.timeout(60000),cache:'no-store',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...init.headers}})
 if(!result.ok){
  if(result.status===409)throw Error('Облачная версия изменилась на другом устройстве. Скачайте её из списка; текущий черновик сохранён. «Облачная копия» создаст отдельный проект.')
  const data=await result.json().catch(()=>({}))
  throw Error(typeof data.error==='string'?data.error:'Не удалось прочитать облачные проекты ('+result.status+').')
 }
 return result.json()
}
export async function listCloudProjects(owner:string,after?:string):Promise<{projects:CloudProjectInfo[];next?:string}>{return request(owner,after?'?after='+encodeURIComponent(after):'')}
export async function readCloudProject(owner:string,id:string):Promise<{id:string;revision:number;project:WorkshopProjectPackage}>{
 const response=await request(owner,'/'+encodeURIComponent(id))
 return {...response,project:await validateWorkshopProject(response.project)}
}
export async function saveCloudProject(owner:string,id:string,expectedRevision:number,project:WorkshopProjectPackage,requestId:string){
 return request(owner,'/'+encodeURIComponent(id),{method:'POST',body:JSON.stringify({expectedRevision,project,requestId})}) as Promise<CloudProjectInfo>
}
type CloudLink={localId:string;id:string;revision:number}
const links=(owner:string)=>createMapStorage<CloudLink>('workshop-project-links:'+owner)
export async function readCloudProjectLink(owner:string,localId:string){
 const row=(await links(owner).list()).find(r=>r.name===localId)
 return row?(await links(owner).load(row.id)).map:undefined
}
export async function saveCloudProjectLink(owner:string,link:CloudLink){
 const store=links(owner),prior=(await store.list()).find(r=>r.name===link.localId)
 await store.save({id:prior?.id,expectedRevision:prior?.revision,name:link.localId,map:link,requestId:crypto.randomUUID()})
}

/** Persist the exact request before POST, so uncertain delivery can be retried without a new project or changed intent. */
export async function backupWorkshopProject(owner:string,localId:string,project:WorkshopProjectPackage,copy=false){
 type Pending={id:string;revision:number;requestId:string;project:WorkshopProjectPackage}
 const outbox=createMapStorage<Pending>('workshop-project-outbox:'+owner+':'+localId)
 const draft=await outbox.readDraft()
 let pending=copy?undefined:draft?.map
 if(!pending){
  const link=copy?undefined:await readCloudProjectLink(owner,localId)
  pending={id:link?.id??crypto.randomUUID(),revision:link?.revision??0,requestId:crypto.randomUUID(),project}
  await outbox.writeDraft({map:pending})
 }
 const saved=await saveCloudProject(owner,pending.id,pending.revision,pending.project,pending.requestId)
 await saveCloudProjectLink(owner,{localId,id:pending.id,revision:saved.revision})
 await outbox.clearDraft()
 // If the user edited after an uncertain request, first acknowledge that exact
 // snapshot and then upload the current one as the next guarded revision.
 if(project.sha256!==pending.project.sha256)return backupWorkshopProject(owner,localId,project)
 return saved
}
