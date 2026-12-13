import { artworkOverrides, type EditorMap } from '../core/maps/workshopRecipeSchema'
import { auth } from '../firebase/config'
import { mapArtTimingHistory, recordMapArtTiming } from './mapArtTiming'

import {validRouteRows,validCrossingCenters,validLayoutReview,validPhotoReview,validReliefRows,validTerrainRows} from '../../shared/workshop-art-grid'
import type {ArtworkTerrain} from '../core/maps/workshopArtworkTerrain'
type ArtMap = EditorMap & {acceptedArt?:{recipe:string;key:string;terrain?:ArtworkTerrain};reviewedArt?:{key:string;terrain:ArtworkTerrain};notes?:{text:string;cells:number[]}[]}
const cacheName='workshop-landscape-art-v1'
const path=(owner:string,key:string)=>'/__workshop-art/'+encodeURIComponent(owner)+'/'+key
async function digest(value:string){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
}
function recipeKey(map:ArtMap, version:1|2|3|4|5|6|7|8|9|10|11|12|13|14|15|16=16) {
  const cells=map.cells.map(tile=>{
    const painted=[tile.feature,tile.infrastructure,tile.settlement]
    // Keep historical fingerprints byte-for-byte stable while the new guide
    // includes passability and authored place labels in its geometry contract.
    const overrides=artworkOverrides(tile)
    return version===1 ? painted : [...painted,...(version<4?overrides.slice(0,7):overrides)]
  })
  const notes=map.notes?.map(n=>[n.text,[...n.cells].sort((a,b)=>a-b)])??[]
  return digest(JSON.stringify(['art-v'+version,map.schema,map.seed,map.baseId,cells,notes]))
}
export function mapArtKey(map:ArtMap) {
  return recipeKey(map)
}
export class MapArtJobError extends Error {
  constructor(message:string,readonly canRestart=false) {super(message)}
}
function author(owner:string) {
  const user=auth.currentUser
  if(!user || user.uid!==owner)throw new MapArtJobError('Войдите в профиль автора карты.')
  return user
}
async function request(owner:string,url:string,options:RequestInit){
  const token=await author(owner).getIdToken().catch(error=>{
    if(['auth/user-token-expired','auth/invalid-user-token','auth/user-disabled'].includes(error?.code))
      throw new MapArtJobError('Войдите в профиль автора карты и продолжите проверку.')
    throw error
  })
  author(owner)
  options.signal?.throwIfAborted()
  return fetch(url,{...options,cache:'no-store',headers:{Authorization:'Bearer '+token,...options.headers}})
}
// Safari can evict or refuse Cache Storage. The server copy remains authoritative.
async function cached(owner:string,key:string) {
  try {return await (await caches.open(cacheName)).match(path(owner,key))}
  catch {return undefined}
}
async function put(owner:string,key:string,value:Response) {
  try {await (await caches.open(cacheName)).put(path(owner,key),value)}
  catch { /* A cache write is optional after a successful request. */ }
}
const attempts=new Map<string,string>()
async function priorAttempt(owner:string,recipe:string) {
  const pointer='attempt/'+recipe,slot=path(owner,pointer)
  let key=attempts.get(slot)
  try {key??=localStorage.getItem(slot)??undefined} catch { /* private storage */ }
  key??=await (await cached(owner,pointer))?.text()
  return key && /^[a-f0-9]{64}$/.test(key)?key:undefined
}
async function rememberAttempt(owner:string,recipe:string,key:string) {
  const pointer='attempt/'+recipe,slot=path(owner,pointer)
  attempts.set(slot,key)
  try {localStorage.setItem(slot,key)} catch { /* private storage */ }
  await put(owner,pointer,new Response(key))
}
export async function findMapArtAttempt(owner:string,map:ArtMap & {reviewedArt?:{key:string}}) {
  const current=await priorAttempt(owner,await mapArtKey(map))
  if(current)return current
  // Each generation recipe has a separate key; every earlier paid attempt stays
  // readable without buying an automatic retry or relabelling its contract.
  for(const version of [15,14,13,12,11,10,9,8,7,6,5,4] as const){
    const previousBlueprint=await priorAttempt(owner,await recipeKey(map,version))
    if(previousBlueprint)return previousBlueprint
  }
  const hasNewConstraints=map.cells.some(tile=>tile.overrides?.layers?.passable!==undefined || tile.overrides?.label!==undefined)
  for(const version of [3,2] as const){
    const prior=await priorAttempt(owner,await recipeKey(map,version))
    if(!prior)continue
    if(!hasNewConstraints || map.acceptedArt?.key===prior || map.reviewedArt?.key===prior)return prior
    // An old fingerprint omits labels/passability. Recover pending paid work,
    // but never attach an unbound completed image to those new constraints.
    if((await lookup(owner,prior)).state==='pending')return prior
  }
  // Legacy keys omitted physical overrides. A completed old image belongs to the saved
  // acceptance; while an older paid job is still pending, keep its status recoverable.
  const legacy=await priorAttempt(owner,await recipeKey(map,1))
  if(!legacy || map.acceptedArt?.key===legacy || !map.cells.some(tile=>artworkOverrides(tile).some(v=>v!==undefined)))return legacy
  return (await lookup(owner,legacy)).state==='pending' ? legacy : undefined
}

export type MapArtStage='preparing'|'submitting'|'queued'|'rendering'|'saving'|'downloading'|'reconnecting'|'ready'
export type MapArtProviderState='queued'|'processing'|'drawing'|'completed'
export interface MapArtEvent {at:number; label:string}
export interface MapArtProgress {
  stage:MapArtStage
  key?:string
  startedAt:number
  lastContactAt?:number
  providerState?:MapArtProviderState
  providerStartedAt?:number
  registeredAt?:number
  providerCheckedAt?:number
  lastProgressAt?:number
  previewAt?:number
  events?:readonly MapArtEvent[]
  timingSamples?:readonly number[]
  downloadStartedAt?:number
  receivedBytes?:number
  totalBytes?:number
  preview?:Blob
  partialIndex?:number
  message?:string
}
type ProgressListener=(value:MapArtProgress)=>void
type ArtResult={key:string;blob:Blob}
type Pending={state:'pending';progress:MapArtProgress;previewVersion?:number}
type Lookup=Pending | {state:'ready';ready:ArtResult;contactAt?:number} | {state:'missing';message?:string} | {state:'failed';message?:string}

const endpoint=(key:string)=>'/api/map-art/'+key
const pollingMs=3500
function startTime(owner:string,key:string,reset=false) {
  const slot=path(owner,key)+'/started'
  const now=Date.now()
  try {
    const saved=Number(localStorage.getItem(slot))
    if(!reset && saved>0 && saved<=now)return saved
    if(reset)localStorage.setItem(slot,String(now))
  } catch { /* The authoritative start time comes from the server. */ }
  return now
}
async function deadline<T>(parent:AbortSignal|undefined,ms:number,read:(signal:AbortSignal)=>Promise<T>):Promise<T> {
  parent?.throwIfAborted()
  const local=new AbortController()
  const abort=()=>local.abort()
  parent?.addEventListener('abort',abort,{once:true})
  const timer=setTimeout(abort,ms)
  const interrupted=new Promise<never>((_,reject)=>{
    local.signal.addEventListener('abort',()=>reject(local.signal.reason),{once:true})
  })
  // Token refresh on a suspended phone can outlive fetch's signal. The request
  // helper also checks the signal before sending once a token becomes available.
  try {return await Promise.race([read(local.signal),interrupted])}
  finally {clearTimeout(timer);parent?.removeEventListener('abort',abort)}
}
class TemporaryError extends Error {}
async function completeWebP(blob:Blob) {
  const header=new DataView(await blob.slice(0,12).arrayBuffer())
  return header.byteLength===12 && header.getUint32(0)===0x52494646 && header.getUint32(8)===0x57454250 &&
    header.getUint32(4,true)+8===blob.size
}
async function completePreview(blob:Blob,type:string) {
  if(type==='image/webp')return completeWebP(blob)
  if(type==='image/jpeg' && blob.size>=5){
    const head=new Uint8Array(await blob.slice(0,3).arrayBuffer())
    const tail=new DataView(await blob.slice(-2).arrayBuffer())
    return head[0]===255 && head[1]===216 && head[2]===255 && tail.getUint16(0)===0xffd9
  }
  if(type==='image/png' && blob.size>=33){
    const head=new DataView(await blob.slice(0,8).arrayBuffer())
    const tail=new DataView(await blob.slice(-12).arrayBuffer())
    return head.getUint32(0)===0x89504e47 && head.getUint32(4)===0x0d0a1a0a &&
      tail.getUint32(0)===0 && tail.getUint32(4)===0x49454e44 && tail.getUint32(8)===0xae426082
  }
  return false
}
async function responseError(res:Response) {
  const body=await res.json().catch(()=>null)
  const message=typeof body?.error==='string'?body.error:'Сервер вернул ошибку HTTP '+res.status+'.'
  if(body?.failed || res.status===422)return new MapArtJobError(message,true)
  if(res.status===408 || res.status===425 || res.status===429 || res.status>=500)return new TemporaryError(message)
  return new MapArtJobError(message)
}
// Use confirmed bytes from the response stream. Several browser/proxy combinations
// omit Content-Length; in that case the monitor can still show the byte count.
async function remember(owner:string,key:string,res:Response,progress?:ProgressListener):Promise<Blob>{
  if(!res.headers.get('content-type')?.startsWith('image/webp'))
    throw new TemporaryError('Сервер ещё не передал изображение в формате WebP.')
  const length=Number(res.headers.get('content-length'))
  const totalBytes=length>0 && !res.headers.has('content-encoding')?length:undefined
  let receivedBytes=0,lastEmit=0
  const reader=res.body?.getReader()
  if(!reader)throw new TemporaryError('Сервер вернул пустое изображение.')
  const chunks:Uint8Array<ArrayBuffer>[]=[]
  const startedAt=startTime(owner,key)
  const downloadStartedAt=Date.now()
  const emit=()=>progress?.({key,stage:'downloading',startedAt,downloadStartedAt,lastContactAt:Date.now(),receivedBytes,totalBytes})
  emit()
  try {
    for(;;) {
      const {done,value}=await reader.read()
      if(done)break
      chunks.push(value as Uint8Array<ArrayBuffer>)
      receivedBytes+=value.byteLength
      if(Date.now()-lastEmit>=160){lastEmit=Date.now();emit()}
    }
  } finally {reader.releaseLock()}
  if(receivedBytes===0 || (totalBytes && receivedBytes!==totalBytes))
    throw new TemporaryError('Передача изображения прервалась. Повторяем загрузку готовой карты.')
  emit()
  author(owner)
  const blob=new Blob(chunks,{type:'image/webp'})
  if(!await completeWebP(blob))
    throw new TemporaryError('Изображение получено не полностью. Повторяем загрузку готовой карты.')
  recordMapArtTiming(owner,key,res)
  await put(owner,key,new Response(blob))
  return blob
}
async function inspect(owner:string,key:string,res:Response,download?:ProgressListener):Promise<Lookup> {
  if(res.status===404)return {state:'missing'}
  if(res.status===202) {
    const info=await res.json().catch(()=>null)
    if(!info || typeof info!=='object')throw new TemporaryError('Сервер ещё не передал статус задания.')
    const stages=['submitting','queued','rendering','saving']
    const stage:MapArtStage=stages.includes(info?.stage)?info.stage:'queued'
    const startedAt=Number(info?.startedAt)>0?Number(info.startedAt):startTime(owner,key)
    author(owner)
    const progress:MapArtProgress={key,stage,startedAt,lastContactAt:Date.now(),message:typeof info.detail==='string'?info.detail:undefined}
    // checkedAt in older versions can be the time a storage lease was written.
    // Only explicit provider fields constitute evidence that the generator replied.
    if(['queued','processing','drawing','completed'].includes(info.providerState))progress.providerState=info.providerState
    for(const field of ['registeredAt','providerStartedAt','providerCheckedAt','lastProgressAt','previewAt'] as const){
      if(Number.isSafeInteger(info[field]) && info[field]>0)progress[field]=info[field]
    }
    return {state:'pending',progress,
      previewVersion:Number.isSafeInteger(info?.previewVersion) && info.previewVersion>0?info.previewVersion:undefined}
  }
  if(res.status===422)return {state:'failed',message:(await responseError(res)).message}
  if(!res.ok)throw await responseError(res)
  const blob=await remember(owner,key,res,download)
  return {state:'ready',ready:{key,blob},contactAt:Date.now()}
}
async function lookup(owner:string,key:string,signal?:AbortSignal,download?:ProgressListener):Promise<Lookup>{
  const imported=await import('./workshopProjects').then(api=>api.readImportedMapPhoto(owner,key)).catch(()=>null)
  if(imported)return {state:'ready',ready:{key,blob:imported}}
  author(owner)
  const entry=await cached(owner,key)
  if(entry)return {state:'ready',ready:{key,blob:await entry.blob()}}
  return deadline(signal,80000,async current=>{
    const res=await request(owner,endpoint(key),{method:'GET',signal:current})
    return inspect(owner,key,res,download)
  })
}
export async function readMapArt(owner:string,key:string):Promise<Blob|null>{
  const item=await lookup(owner,key)
  return item.state==='ready'?item.ready.blob:null
}
export async function acceptedMapArt(owner:string,map:ArtMap){
  const art=map.acceptedArt
  if(!art||!/^[a-f0-9]{64}$/.test(art.key))return null
  const recipes=await Promise.all(([16,15,14,13,12,11,10,9,8,7,6,5,4,3,2,1] as const).map(version=>recipeKey(map,version)))
  if(!recipes.includes(art.recipe))return null
  // All generations retain the original WebP under this key, including the
  // versions whose local play shelf once contained a reconstructed JPEG.
  const blob=await readMapArt(owner,art.key)
  return blob?{key:art.key,blob}:null
}
export async function lookupMapArt(owner:string,map:ArtMap){
  const recipe=await mapArtKey(map),prior=await priorAttempt(owner,recipe)
  return {key:prior??recipe,attempted:!!prior,item:await lookup(owner,prior??recipe)}
}

type WakeListener=(owner:string,key?:string)=>void
const wakeListeners=new Set<WakeListener>()
export function refreshMapArt(owner:string,key?:string) {
  for(const wake of wakeListeners)wake(owner,key)
}
function pollWake(owner:string,key:string,signal:AbortSignal,offline:()=>void) {
  let requested=false,release:(()=>void)|undefined
  function wake() {requested=true;release?.()}
  const manual:WakeListener=(o,k)=>{if(o===owner && (!k || k===key))wake()}
  const visible=()=>{if(document.visibilityState==='visible')wake()}
  wakeListeners.add(manual)
  signal.addEventListener('abort',wake,{once:true})
  if(typeof window!=='undefined') {
    window.addEventListener('online',wake)
    window.addEventListener('offline',offline)
    if(typeof navigator!=='undefined' && navigator.onLine===false)offline()
  }
  if(typeof document!=='undefined')document.addEventListener('visibilitychange',visible)
  return {
    async wait(ms:number) {
      signal.throwIfAborted()
      if(!requested)await new Promise<void>(resolve=>{
        const timer=setTimeout(resolve,ms)
        release=()=>{clearTimeout(timer);resolve()}
      })
      release=undefined;requested=false
      signal.throwIfAborted()
    },
    dispose() {
      wakeListeners.delete(manual)
      signal.removeEventListener('abort',wake)
      if(typeof window!=='undefined') {
        window.removeEventListener('online',wake)
        window.removeEventListener('offline',offline)
      }
      if(typeof document!=='undefined')document.removeEventListener('visibilitychange',visible)
    },
  }
}
function monitor(owner:string,key:string,signal:AbortSignal,onProgress?:ProgressListener) {
  let state:MapArtProgress={key,stage:'queued',startedAt:startTime(owner,key),timingSamples:mapArtTimingHistory(owner)}
  let events:MapArtEvent[]=[]
  function log(at:number,label:string) {
    events=[...events,{at,label}].sort((a,b)=>a.at-b.at).slice(-14)
  }
  function update(change:Partial<MapArtProgress>) {
    if(change.registeredAt && !state.registeredAt)log(change.registeredAt,'Генератор принял задание')
    if(change.providerState && change.providerState!==state.providerState){
      const label={queued:'Карта в очереди',processing:'Генератор обрабатывает задание',drawing:'Генератор отрисовывает местность',completed:'Генератор закончил изображение'}[change.providerState]
      const at=change.lastProgressAt??change.providerCheckedAt
      if(at)log(at,label)
    }
    if(change.partialIndex && change.partialIndex!==state.partialIndex)
      log(Date.now(),'Получен промежуточный кадр '+change.partialIndex)
    if(change.stage && change.stage!==state.stage){
      if(change.stage==='downloading')log(change.downloadStartedAt??Date.now(),'Начата загрузка готовой карты')
      if(change.stage==='reconnecting')log(Date.now(),'Проверяем соединение с игрой')
      if(change.stage==='ready')log(Date.now(),'Карта готова к просмотру')
    }
    state={...state,...change,events}
    if(!signal.aborted)onProgress?.(state)
  }
  return {
    update,
    async pending(item:Pending) {
      update(item.progress)
      if(!onProgress || !item.previewVersion || item.previewVersion===(state.partialIndex??0))return
      const index=item.previewVersion
      try {
        const image=await deadline(signal,25000,async current=>{
          const res=await request(owner,endpoint(key)+'?preview='+index,{method:'GET',signal:current})
          const type=res.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
          if(!res.ok || !type || !['image/webp','image/png','image/jpeg'].includes(type))return null
          const blob=await res.blob()
          const declared=Number(res.headers.get('content-length'))
          if(declared>0 && !res.headers.has('content-encoding') && blob.size!==declared)return null
          return await completePreview(blob,type)?blob:null
        })
        if(image?.size){author(owner);update({preview:image,partialIndex:index})}
      } catch {signal.throwIfAborted()} // A temporary preview is optional. Continue following the final image.
    },
    download:(v:MapArtProgress)=>update({...v,startedAt:state.startedAt,message:undefined}),
    reconnect:(error:unknown)=>update({stage:'reconnecting',message:error instanceof TemporaryError?error.message:undefined}),
  }
}
type Monitor=ReturnType<typeof monitor>
async function follow(owner:string,key:string,signal:AbortSignal,tracking:Monitor,initial?:Lookup,
  observingPost=false):Promise<ArtResult> {
  const wake=pollWake(owner,key,signal,()=>tracking.reconnect(undefined))
  let item=initial,failures=0,missing=0
  try {
    if(observingPost)await wake.wait(1500)
    for(;;) {
      signal.throwIfAborted()
      try {
        item??=await lookup(owner,key,signal,tracking.download)
        if(item.state==='ready') {
          tracking.update({stage:'ready',...(item.contactAt && {lastContactAt:item.contactAt}),message:undefined})
          return item.ready
        }
        if(item.state==='failed') {
          // Until the new POST attaches, a GET can still see the previous failed attempt.
          if(!observingPost)throw new MapArtJobError(item.message??'Генерация остановилась.',true)
        } else if(item.state==='missing') {
          if(!observingPost) {
            if(++missing>=2)throw new MapArtJobError('Сервер не нашёл эту попытку. Можно запустить генерацию по сохранённой схеме.',true)
            tracking.update({stage:'reconnecting',lastContactAt:Date.now(),message:'Проверяем, зарегистрирована ли попытка.'})
          }
        } else {
          missing=0
          await tracking.pending(item)
        }
        failures=0
      } catch(error) {
        signal.throwIfAborted()
        if(error instanceof MapArtJobError)throw error
        failures++
        tracking.reconnect(error)
      }
      item=undefined
      await wake.wait(Math.min(20000,pollingMs*2**Math.min(3,Math.max(0,failures-1))))
    }
  } finally {wake.dispose()}
}
export async function waitForMapArt(owner:string,key:string,signal:AbortSignal,onProgress?:ProgressListener) {
  const tracking=monitor(owner,key,signal,onProgress)
  return follow(owner,key,signal,tracking)
}
export type MapArtReviewProgress={state:'checking'|'reconnecting';message:string}
export class MapArtReviewError extends MapArtJobError {
  constructor(message:string,readonly canRetryReview=false) {super(message)}
}
const submittedReviews=new Set<string>()
const reviewSubmissionSlot=(owner:string,key:string)=>path(owner,key)+'/review-submitted'
function reviewWasSubmitted(owner:string,key:string) {
  const slot=reviewSubmissionSlot(owner,key)
  if(submittedReviews.has(slot))return true
  try {return localStorage.getItem(slot)==='1'} catch {return false}
}
function rememberReviewSubmission(owner:string,key:string) {
  const slot=reviewSubmissionSlot(owner,key)
  submittedReviews.add(slot)
  try {localStorage.setItem(slot,'1')} catch { /* The in-session guard still prevents a second POST. */ }
}
function reviewTerrain(data:any):ArtworkTerrain {
  if(data?.routeRows!==undefined&&!validRouteRows(data.routeRows))throw new MapArtJobError('Получена неполная сетка типов путей.')
  if(!validTerrainRows(data?.rows))throw new MapArtJobError('Получена неполная сетка карты.')
  const projection=data.projection
  if(data.reliefRows!==undefined && !validReliefRows(data.reliefRows))throw new MapArtJobError('Получена неполная сетка рельефа.')
  if(data.crossingCenters!==undefined && !validCrossingCenters(data.crossingCenters))throw new MapArtJobError('Не удалось прочитать расположение переправ.')
  if(data.layoutReview!==undefined && !validLayoutReview(data.layoutReview))throw new MapArtJobError('Не удалось проверить соответствие исходной схеме.')
  if(data.photoReview!==undefined && !validPhotoReview(data.photoReview))throw new MapArtJobError('Не удалось проверить фотореализм снимка.')
  if(data.landscapeIntent!==undefined && (data.landscapeIntent!=='natural-terrain-v1' || !validLayoutReview(data.layoutReview) || !validPhotoReview(data.photoReview)))throw new MapArtJobError('Не удалось проверить естественность ландшафта и замысел схемы.')
  return {schema:1,rows:data.rows,...(data.routeRows&&{routeRows:data.routeRows}),...(data.landscapeIntent && {landscapeIntent:data.landscapeIntent}),...(data.layoutReview && {layoutReview:data.layoutReview}),...(data.photoReview && {photoReview:data.photoReview}),...(data.crossingCenters && {crossingCenters:data.crossingCenters}),...(data.reliefRows && {reliefRows:data.reliefRows}),...((projection==='orthographic'||projection==='directional') && {projection})}
}
type ReviewResponse={state:'missing'}|{state:'pending';retryAfterMs:number}|{state:'ready';data:unknown}
async function readReview(owner:string,key:string,method:'GET'|'POST',signal:AbortSignal,retryAttempt?:string):Promise<ReviewResponse> {
  return deadline(signal,25000,async current=>{
    const res=await request(owner,endpoint(key)+'?terrain-review=1',{method,signal:current,
      ...(method==='POST'&&retryAttempt&&{headers:{'x-map-review-attempt':retryAttempt}})})
    let data:any
    try {data=await res.json()} catch {throw new TemporaryError('Не удалось получить ответ проверки. Восстанавливаем связь.')}
    if(res.status===404 && data?.missing===true)return {state:'missing'}
    if(res.status===202 && data?.pending===true)return {state:'pending',retryAfterMs:Math.min(10000,Math.max(1000,Number(data.retryAfterMs)||2000))}
    if(!res.ok){
      const message=typeof data?.error==='string'?data.error:'Сервер проверки ответил HTTP '+res.status+'.'
      if(data?.reviewFailed || res.status<500 && ![408,425,429].includes(res.status))
        throw new MapArtReviewError(message,data?.reviewFailed===true&&data?.canRetry===true)
      throw new TemporaryError(message)
    }
    if(res.status!==200)throw new TemporaryError('Сервер ещё не передал результат проверки.')
    return {state:'ready',data}
  })
}
export async function reviewMapArtwork(owner:string,key:string,signal:AbortSignal,
  onProgress?:(progress:MapArtReviewProgress)=>void,retryAttempt?:string):Promise<ArtworkTerrain> {
  if(retryAttempt!==undefined&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(retryAttempt))
    throw new MapArtReviewError('Некорректный номер повторной проверки.')
  const update=(state:MapArtReviewProgress['state'],message:string)=>{
    if(!signal.aborted)onProgress?.({state,message})
  }
  const reconnect=()=>update('reconnecting','Связь с проверкой прервалась. Получаем состояние той же проверки…')
  const wake=pollWake(owner,key,signal,reconnect)
  let submitted=reviewWasSubmitted(owner,key),retrySubmitted=false,failures=0,missing=0
  update('checking','Сверяем снимок со схемой…')
  try {
    for(;;){
      signal.throwIfAborted()
      let delay=2000
      try {
        let item:ReviewResponse
        try {item=await readReview(owner,key,'GET',signal)}
        catch(error){
          if(!(error instanceof MapArtReviewError && error.canRetryReview && retryAttempt && !retrySubmitted))throw error
          // A new paid review is a separate user action, authorized only by a
          // confirmed retryable server state. Active/ready reviews win above.
          retrySubmitted=true
          rememberReviewSubmission(owner,key);submitted=true
          item=await readReview(owner,key,'POST',signal,retryAttempt)
        }
        if(item.state==='missing'){
          if(retryAttempt && !retrySubmitted){
            // The user chose a new attempt after confirmed absence. The server
            // claims the image atomically before billing, including late POSTs.
            retrySubmitted=true
            rememberReviewSubmission(owner,key);submitted=true
            item=await readReview(owner,key,'POST',signal,retryAttempt)
          }else if(submitted){
            if(++missing>=2)throw new MapArtReviewError('Сервер не подтвердил запуск проверки. Повторный платный запрос не отправлен. Принятие снимка недоступно.',true)
            update('reconnecting','Уточняем, сохранилась ли проверка на сервере…')
          }else{
            // Persist before sending: a lost acknowledgement or page reload
            // must never turn a status check into another billable review.
            rememberReviewSubmission(owner,key);submitted=true
            item=await readReview(owner,key,'POST',signal)
          }
        }
        if(item.state==='ready')return reviewTerrain(item.data)
        if(item.state==='pending'){
          rememberReviewSubmission(owner,key);submitted=true;missing=0
          delay=item.retryAfterMs
          update('checking','Сервер проверяет этот снимок. Ожидаем результат…')
        }
        failures=0
      }catch(error){
        signal.throwIfAborted()
        if(error instanceof MapArtJobError)throw error
        failures++
        reconnect()
        delay=Math.min(20000,2000*2**Math.min(3,failures-1))
      }
      await wake.wait(delay)
    }
  }finally{wake.dispose()}
}
export async function withAcceptedMapArt(map:ArtMap,key:string):Promise<ArtMap>{
  return {...map,acceptedArt:{recipe:await mapArtKey(map),key}}
}
export async function createMapArt(owner:string,map:ArtMap,newVariant:boolean,signal:AbortSignal,onProgress?:ProgressListener){
  author(owner)
  const recipe=await mapArtKey(map)
  // A deliberate new variant can learn from the last reviewed image. Send only
  // its identity: the server verifies ownership, exact source and cached review.
  // Recovery and ordinary submissions never turn into automatic correction runs.
  const previousKey=newVariant?(await findMapArtAttempt(owner,map)??map.reviewedArt?.key??map.acceptedArt?.key):undefined
  const key=newVariant?await digest(recipe+crypto.randomUUID()):await priorAttempt(owner,recipe)??recipe
  const entry=await cached(owner,key)
  if(entry)return {key,blob:await entry.blob()}
  const tracking=monitor(owner,key,signal,onProgress)
  tracking.update({stage:'preparing',startedAt:startTime(owner,key,true)})
  let body:string
  try {
    const {buildMapArtInput}=await import('../ui/mapArtGuide')
    body=JSON.stringify({...await buildMapArtInput(map),...(previousKey&&{previousKey})})
  } catch(error) {
    signal.throwIfAborted()
    throw new MapArtJobError(error instanceof Error?error.message:'Не удалось подготовить схему карты.',true)
  }
  signal.throwIfAborted()
  await rememberAttempt(owner,recipe,key)
  tracking.update({stage:'submitting',message:undefined})
  // Once submitted, keep the direct provider connection alive when the editor closes
  // or minimises. Only the progress reader belongs to the editor's lifetime.
  const attempt=crypto.randomUUID()
  const watching=new AbortController()
  const stopWatching=()=>watching.abort()
  signal.addEventListener('abort',stopWatching,{once:true})
  if(signal.aborted)watching.abort()
  let item:Lookup|undefined
  try {
    let stopPollingStatus=false
    const submission=deadline(undefined,240000,async current=>{
      const res=await request(owner,endpoint(key),{method:'POST',headers:{'content-type':'application/json','x-map-art-attempt':attempt},body,signal:current})
      // The server committed the result before sending the final image. End the
      // sibling poll first so a late status cannot overwrite the download stage.
      if(res.ok && res.status!==202)stopPollingStatus=true
      return inspect(owner,key,res,tracking.download)
    })
    const status=follow(owner,key,watching.signal,{
      ...tracking,
      pending:async item=>{if(!stopPollingStatus)await tracking.pending(item)},
    },undefined,true).then((ready):Lookup=>({state:'ready',ready}))
    item=await Promise.race([submission,status])
  } catch(error) {
    signal.throwIfAborted()
    if(error instanceof MapArtJobError)throw error
    tracking.reconnect(error)
  } finally {
    stopWatching()
    signal.removeEventListener('abort',stopWatching)
  }
  signal.throwIfAborted()
  // A transport error is ambiguous. Recovery reads the existing attempt; only
  // an explicit tap can submit a second image request.
  return follow(owner,key,signal,tracking,item)

}

export async function requestMapSketch(owner:string,comment:string,cells:readonly number[],signal:AbortSignal) {
  const res=await request(owner,'/api/map-sketch',{method:'POST',signal,headers:{'content-type':'application/json'},body:JSON.stringify({comment,cells})})
  if(!res.ok)throw await responseError(res)
  const {steps}=await res.json()
  const {CATALOG}=await import('../core/maps/workshopCatalog')
  const ids=new Set([...CATALOG.features,...CATALOG.infrastructure,...CATALOG.settlements].map(tool=>tool.id))
  const zone=new Set(cells)
  if(!Array.isArray(steps)||!steps.length||steps.length>64||!steps.every(step=>step && ids.has(step.id) && Array.isArray(step.cells) &&
    step.cells.length>0 && step.cells.length<=200 && step.cells.every((i:number)=>zone.has(i))))throw new Error('Сервис вернул эскиз за пределами выделения или неизвестный объект.')
  return steps.map((step:{id:string;cells:number[]})=>({id:step.id,cells:step.cells,region:''}))
}
