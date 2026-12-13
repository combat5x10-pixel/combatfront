import {withRequestGameLocale} from '../shared/language.mjs';
import {reviewStoredArtwork} from './map-art-review.mjs';
export {reviewStoredArtwork};
import { verifyPlayer } from './access.mjs';
import { readMapArtEvent, storeMapArtPreview } from './map-art-events.mjs';
import { consumeImageEdit } from './map-image-edit-stream.mjs';
import { buildMapSemanticPlan } from './map-art-semantic-plan.mjs';
import { readMapArtProviderError, mapArtProviderErrorMetadata } from './map-art-provider-error.mjs';
import { readMapArtRetryFeedback } from './map-art-retry-feedback.mjs';

const model = 'gpt-image-2.6-sunburst';
const responsesUrl = 'https://api.openai.com/v1/responses';
const directModel = 'gpt-image-2.6-flare';
// Only models with documented support for portrait 1:2, high quality and WebP edits.
const editModels=[directModel,'gpt-image-2.5-flare','gpt-image-2.5-flare-2026-09-08',
  'gpt-image-2','gpt-image-2-2026-04-21','gpt-image-2.6-sunburst',
  'gpt-image-2.5-sunburst','gpt-image-2.5-sunburst-2026-09-08'];
const modelsUrl='https://api.openai.com/v1/models';
const legacyAccessMessage='У проекта генератора нет доступа к модели изображений.';
const directTimeout = 180000;
const directLease = directTimeout + 15000;
const editsUrl = 'https://api.openai.com/v1/images/edits';
const registrationLease = 60000;
const pollTimeout = 4000;
const statusInterval = 15000;
const timingProfile = 'sunburst-2.6-max-1024x2048-v1';
const downloadTimeout = 30000;
const readLease = downloadTimeout + 10000;
const legacyLease = 300000;
const prefix = 'data:image/jpeg;base64,';
// The owner selected the v181 recipe: material atlas plus semantic plan.
// The guide is retained for review, never supplied to the image renderer.
// https://developers.openai.com/api/reference/resources/images/methods/edit
// The endpoint limits the compiled prompt, not the much smaller authored source.
export const MAP_ART_PROMPT_MAX_CHARS = 32000;
export function buildMapPhotoPrompt(description,retryCorrection) {
  const plan=buildMapSemanticPlan(description);
  return [
    'Create one NEW continuous photorealistic satellite orthophoto, portrait 1:2, covering 5 km west–east by 10 km north–south. Satisfy the complete geographic plan before photographic style. No game terrain, diorama or textured diagram.',
    'FIXED SCREEN ORIENTATION: TOP is NORTH, BOTTOM is SOUTH, LEFT is WEST, RIGHT is EAST. Horizontal is image LEFT–RIGHT; vertical is TOP–BOTTOM, not elevation. Obey screenOrientationContract, passage axes and relativeOrder. A pair specified side by side must remain side by side; never stack it top to bottom. Do not rotate, mirror, transpose or globally rearrange the plan. Approximate centers locate features; they do not constrain its exact shoreline, ridge silhouette or footprint. Natural asymmetry cannot change geography.',
    'REQUIRED GEOGRAPHY: preserve all regions, features, elevations, passages and connections. Resolve criticalTerrainRequirements first: never close a required gap, merge obstacles across it, drop a connection or move water across its escarpment. A walking passage must be dry traversable ground from its entrance to its exit, with a narrow path, never an unbroken cliff. Each elevated-landmass is one broad continuous area of high ground. Keep its extent and position; do not rotate it into the perpendicular axis or move it to the center. Follow its notes: plateau or плоскогорье means a broad comparatively level upland interior with irregular margins, not a cone, spoil heap, quarry or isolated peaks. Other highlands need not be flat. Include every settlement with roofs, yards and access.',
    // Serialize the full plan exactly once. Previously orientation, landmasses
    // and critical requirements were repeated, exceeding the API's 32k limit.
    'INVENTORY AND CONNECTION CHECK: include every authored region and feature as a distinct identifiable part of the landscape, including small settlements, facilities and short railway branches. Preserve every route connection, the separate flank bypasses and dry passages, and each object’s intended broad neighborhood and side of barriers. Do not omit or merge required objects for a prettier composition. Natural outlines, local road bends and asymmetry remain free; no tracing of cells or schematic silhouettes.',
    'SEMANTIC LANDSCAPE PLAN:',
    JSON.stringify(plan),
    ...(retryCorrection?[
      'PREVIOUS SAME-MAP REVIEW: repair these reported omissions while retaining all required objects and natural forms. Keep the current semantic plan authoritative when an observation conflicts with it.',
      JSON.stringify({issues:retryCorrection.issues.slice(0,3).map(issue=>issue.slice(0,240))}),
    ]:[]),
    'IMAGE 1 — PHOTOGRAPHIC MATERIAL SAMPLES ONLY: an atlas of disconnected SAME-SCALE CROPS from existing KOMBAT aerial maps. Match roofs, vegetation, soil, roads, restrained colour and fine detail. Atlas layout and landmarks have NO geographic meaning. Never reconstruct its tiles or import unrequested mines, quarries, factories or railways.',
    'TRUE VERTICAL SATELLITE CAMERA: nadir orthorectified, directly overhead at one ground scale. There is no foreground, horizon, perspective convergence, camera tilt or scale gradient. Show roofs and crowns, no façades. Vertical cliff faces cannot be seen front-on from directly overhead; only horizontal projected widths, narrow irregular rock rims, ledges, scree, gullies and vegetation transitions. Retain cliff elevation and impassability without a front-facing rock façade or cinematic rock wall. Use diffuse overcast light with nearly shadowless ground, short soft contact shadows; no side lighting, long shadows, light gradient or miniature shading.',
    'NATURAL GEOMETRY: infer coherent landmass, slopes and drainage. Preserve inventory and relative north/south and east/west relationships, but give each lake, hill, cliff section and settlement its own physically plausible asymmetric shape, proportions and alignment. Vary coves, banks, cliff setbacks, eroded spurs and drainage cuts at large scale. Avoid mirrored ridges, matching rectangular lakes, equal-width strips or repeated stamps. Allow unequal distances and local contours without closing passages. Photographic grass on artificial geometric landforms is a failed result.',
    'ROUTE GRAPH, NOT DRAWN ALIGNMENT: every graph edge is a required connection; every shared node is the same physical junction. Preserve route kinds, widths, frame entrances and bypass sides, including every transverse road and central trail through a passage. Fit junctions and route alignments naturally to contours, valley floors, saddles and settlements. Avoid rectangular road frames and ladders. Allow a straight engineered segment on flat ground; do not force arbitrary wiggles. Do not add an unplanned through route, shortcut, bridge or barrier crossing. Vehicle-road connections stay vehicle roads through their junctions with footpaths.',
    'PHYSICAL ROUTE SCALE: a footpath is a 1–2 metre SINGLE-FILE walking path, one thin worn line, no paired wheel ruts, vehicle clearing, road shoulders or engineered trench. Keep the narrow footpath visibly narrower than a vehicle road, Do not widen a footpath to make it easier to see. Retain listed vehicle/rail widths and surfaces.',
    'Use irregular settlement outskirts, continuous varied forests and realistic farmland parcels, never the planning grid. No text, labels, numbers, contours, grid lines, cell seams, symbols, coloured overlays, collage edges or interface. Recheck all required regions, screen directions, passages, connections and widths.',
  ].join('\n');
}
const json = (body,status=200) => Response.json(body,{status,headers:{'cache-control':'private, no-store'}});
const fail = (status,message) => Object.assign(new Error(message),{status});
const invalidArt = message => Object.assign(new Error(message),{invalidMapArt:true});
// Bound transient allocations even on runtimes without native base64 decoding.
export function decodeMapBase64(data) {
  if (typeof data !== 'string' || !data.length || data.length % 4 !== 0 || data.length > 20000000) throw new Error('Неполное изображение.');
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array(data.length / 4 * 3 - padding);
  let offset = 0;
  for (let i = 0; i < data.length; i += 32768) {
    const chunk = atob(data.slice(i, i + 32768));
    for (let j = 0; j < chunk.length; j++) bytes[offset++] = chunk.charCodeAt(j);
  }
  if (offset !== bytes.length) throw new Error('Неполное изображение.');
  return bytes;
}
// Yield only complete base64 quartets, across arbitrary transport chunk boundaries.
// The first decoded block contains at least the 12-byte WebP container header.
async function* webPBlocks(reader,onTiming) {
  const decoder=new TextDecoder();
  let prefixText='',inside=false,rest='',first=true,received=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done){
      if(!inside){
        let record;
        try{record=JSON.parse(prefixText+decoder.decode());}catch{}
        if(record && typeof record.status==='string'){
          const item=record.output?.find(item=>item?.type==='image_generation_call');
          throw Object.assign(new Error('В ответе генератора ещё нет изображения.'),{
            providerStatus:record.status,toolStatus:item?.status,providerStartedAt:epochMs(record.created_at),
            providerCode:record.error?.code||item?.error?.code||record.incomplete_details?.reason,
          });
        }
      }
      throw new Error('Неполный ответ генератора.');
    }
    received+=value.length;
    if(received>22000000)throw invalidArt('Слишком большой ответ генератора.');
    for(let i=0;i<value.length;i+=32768){
      let part=decoder.decode(value.subarray(i,i+32768),{stream:true});
      if(!inside){
        prefixText+=part;
        const field=/"(?:b64_json|result)"\s*:\s*"/.exec(prefixText);
        if(!field){
          if(prefixText.length>131072)throw new Error('Отсутствует изображение.');
          continue;
        }
        // Only trust timing fields from the top-level Responses envelope before output.
        // Some responses put these fields later; leave timing absent in that case.
        if(onTiming){
          const beforeOutput=prefixText.slice(0,field.index).split(/"output"\s*:/,1)[0];
          const created=/"created_at"\s*:\s*(\d+)\s*[,}]/.exec(beforeOutput);
          const completed=/"completed_at"\s*:\s*(\d+)\s*[,}]/.exec(beforeOutput);
          onTiming(epochMs(Number(created?.[1])),epochMs(Number(completed?.[1])));
        }
        part=prefixText.slice(field.index+field[0].length);
        prefixText='';
        inside=true;
      }
      const end=part.indexOf('"');
      // A legal base64 JSON string may contain an escaped slash.
      rest+=(end<0?part:part.slice(0,end)).replace(/\\/g,'');
      const span=rest.length-rest.length%4;
      if(span>=(first?16:4)){
        const block=decodeMapBase64(rest.slice(0,span));
        rest=rest.slice(span);
        first=false;
        yield block;
      }
      if(end>=0){
        if(first||rest.length)throw new Error('Неполное изображение.');
        return;
      }
    }
  }
}

export async function storeMapWebP(response,bucket,path,options,createPipe=size=>new FixedLengthStream(size),onTiming){
  const reader=response.body?.getReader();
  if(!reader)throw new Error('Пустой ответ генератора.');
  const blocks=webPBlocks(reader,onTiming);
  try {
    const {value:head}=await blocks.next();
    const size=new DataView(head.buffer,head.byteOffset,head.byteLength).getUint32(4,true)+8;
    if(String.fromCharCode(...head.subarray(0,4))!=='RIFF' || String.fromCharCode(...head.subarray(8,12))!=='WEBP' ||
      size<12 || size>15000000)throw invalidArt('Повреждён заголовок WebP.');
    console.info('map_art_webp_header',size);
    const {readable,writable}=createPipe(size);
    let first=head,written=0;
    const source=new ReadableStream({
      async pull(controller){
        const block=first??(await blocks.next()).value;
        first=null;
        if(!block){
          if(written!==size)throw new Error('Неполное изображение.');
          controller.close();
          return;
        }
        written+=block.length;
        if(written>size)throw invalidArt('Некорректная длина изображения.');
        controller.enqueue(block);
      },
      cancel(){return reader.cancel();}
    },{highWaterMark:0});
    const cancel=new AbortController();
    const transfer=source.pipeTo(writable,{signal:cancel.signal});
    const save=Promise.resolve().then(()=>bucket.put(path,readable,options));
    const stopTransfer=()=>{
      cancel.abort();
      if(!readable.locked)void readable.cancel().catch(()=>{});
    };
    const pending=save.then(result=>{
      // A failed conditional write may finish before R2 consumes any bytes.
      if(!result)stopTransfer();
      return result;
    },error=>{stopTransfer();throw error;});
    const [saved,stream]=await Promise.allSettled([pending,transfer]);
    if(saved.status==='rejected')throw saved.reason;
    if(!saved.value)return null;
    if(stream.status==='rejected')throw stream.reason;
    return size;
  } finally {
    await reader.cancel().catch(()=>{});
    await blocks.return();
  }
}

async function providerErrorCode(response) {
  return (await readMapArtProviderError(response)).code??'';
}
function jpeg(value,role='guide') {
  if (typeof value!=='string' || !value.startsWith(prefix) || value.length>500000) throw fail(400,'Недопустимый файл схемы или образца.');
  let bytes;
  try {bytes=decodeMapBase64(value.slice(prefix.length));} catch {throw fail(400,'Повреждено изображение схемы.');}
  if(bytes[0]!==255 || bytes[1]!==216) throw fail(400,'Нужна схема в формате JPEG.');
  const view=new DataView(bytes.buffer);
  for(let i=2;i+9<bytes.length && bytes[i]===255;){
    const marker=bytes[i+1],len=view.getUint16(i+2);
    if(len<2 || i+2+len>bytes.length)break;
    if([192,193,194].includes(marker)){
      const h=view.getUint16(i+5),w=view.getUint16(i+7);
      if(w>0 && h>0 && w<=1024 && h<=(role==='style'?1024:2048))return value;
      break;
    }
    i+=2+len;
  }
  throw fail(400,'Недопустимое разрешение схемы.');
}
async function readBody(request){
  const reader=request.body?.getReader();
  if(!reader)throw fail(400,'Отсутствует схема.');
  const decoder=new TextDecoder();let length=0,text='';
  for(;;){
    const {done,value}=await reader.read();if(done)break;
    length+=value.length;
    // Two bounded JPEG data URIs plus a 64k-character Unicode specification.
    if(length>1400000){await reader.cancel();throw fail(413,'Схема слишком большая.');}
    text+=decoder.decode(value,{stream:true});
  }
  try{return JSON.parse(text+decoder.decode());}catch{throw fail(400,'Повреждён запрос конструктора.');}
}
function imageResponse(object){
  const headers={'content-type':object.httpMetadata?.contentType || 'image/webp','cache-control':'private, no-store','x-content-type-options':'nosniff'};
  if(Number.isSafeInteger(object.size))headers['content-length']=String(object.size);
  if(Number(object.customMetadata?.durationMs)>0){
    headers['x-map-art-duration-ms']=object.customMetadata.durationMs;
    headers['x-map-art-timing-profile']=object.customMetadata.timingProfile||timingProfile;
  }
  if(Number(object.customMetadata?.firstFrameMs)>0)headers['x-map-art-first-frame-ms']=object.customMetadata.firstFrameMs;
  if(object.customMetadata?.costMicroUsd)headers['x-map-art-cost-microusd']=object.customMetadata.costMicroUsd;
  return new Response(object.body,{headers});
}
function pending(meta,detail){
  return json({
    pending:true,stage:meta.stage||'submitting',
    startedAt:Number(meta.startedAt)||undefined,checkedAt:Number(meta.checkedAt)||undefined,
    providerState:meta.providerState,providerCheckedAt:Number(meta.providerCheckedAt)||undefined,
    lastProgressAt:Number(meta.lastProgressAt)||undefined,registeredAt:Number(meta.registeredAt)||undefined,
    providerStartedAt:Number(meta.providerStartedAt)||undefined,previewAt:Number(meta.previewAt)||undefined,
    previewVersion:Number(meta.previewVersion)||undefined,detail,
  },202);
}
function messageFor(code,status,reason){
  if(reason==='prompt_too_long')return 'Ошибка подготовки карты: описание для генератора превысило допустимую длину. Схема сохранена. Обновите игру перед новой попыткой.';
  if(code==='insufficient_quota')return 'На счёте сервиса изображений OpenAI закончились средства.';
  if(['moderation_blocked','content_policy_violation','image_content_policy_violation'].includes(code))return 'Сервис изображений отклонил содержание запроса. Измените описание карты.';
  if(code==='model_not_found')return legacyAccessMessage;
  if(code==='unsupported_country_region_territory')return 'Сервис изображений отклонил регион серверного запроса.';
  if(status===403)return 'Сервис изображений запретил этот запрос приложения (HTTP 403).';
  if(status===401)return 'Сервис изображений отклонил ключ приложения.';
  if(status===429)return 'Генератор сейчас ограничивает частоту запросов. Повторите позже.';
  return status ? 'Генератор отклонил запрос (HTTP '+status+').' : 'Генератор завершил задачу без изображения.';
}
function snapshot(bucket,path,prior,metadata){
  return bucket.put(path,crypto.randomUUID(),{
    onlyIf:prior ? {etagMatches:prior.etag} : new Headers({'If-None-Match':'*'}),
    customMetadata:metadata,
  });
}
async function latest(bucket,path){
  const object=await bucket.get(path);
  if(!object)return json({missing:true},404);
  if(!object.customMetadata?.state)return imageResponse(object);
  if(object.customMetadata.state==='failed')return json({failed:true,error:await object.text()},422);
  return pending(object.customMetadata);
}
async function terminal(bucket,path,prior,message,status=422){
  const saved=await bucket.put(path,message,{onlyIf:{etagMatches:prior.etag},customMetadata:{...prior.customMetadata,state:'failed'}});
  return saved ? json({failed:true,error:message},status) : latest(bucket,path);
}
const uncertain='Сервис не подтвердил регистрацию задания. Состояние этой попытки неизвестно. Новый запуск может быть оплачен отдельно.';
async function providerFetch(deps,env,url,init,timeout){
  return (deps.fetcher??fetch)(url,{...init,headers:{authorization:'Bearer '+env.OPENAI_API_KEY,...init.headers},signal:init.signal??AbortSignal.timeout(timeout)});
}
// Listing model IDs does not submit an image. Keys restricted to image writes
// can legitimately lack models.read, so listing failure alone is inconclusive.
async function imageModelAccess(env,deps,history) {
  if(!env.OPENAI_API_KEY)return {status:'unconfigured'};
  try {
    const response=await providerFetch(deps,env,modelsUrl,{method:'GET',headers:{accept:'application/json'}},6000);
    if(!response.ok){
      const code=await providerErrorCode(response);
      return {status:'unverified',httpStatus:response.status,...(/^[a-z0-9_]{1,80}$/i.test(code)&&{providerCode:code})};
    }
    const {data}=await response.json();
    if(!Array.isArray(data))return {status:'unverified'};
    const ids=new Set(data.map(row=>row?.id));
    const available=editModels.filter(name=>ids.has(name));
    const [selected]=editCandidates(available,history);
    return {status:selected?'listed':available.length?'edits_denied':'no_compatible_model',available,...(selected&&{selected})};
  } catch {return {status:'unverified'};}
}
const deniedMessage='Сервис отклонил доступ к совместимым моделям изображений. Проверьте права API-проекта. Доступ проверяется заново через 5 минут.';
function modelHistory(meta,message) {
  let stored={};
  try {stored=JSON.parse(meta?.deniedModelTimes??'{}')??{};} catch {}
  const cutoff=Date.now()-300000;
  const denied=Object.fromEntries(editModels.filter(name=>Number(stored[name])>cutoff).map(name=>[name,stored[name]]));
  // v169 stored just this translation for either a generic 403 or model_not_found.
  const soft=!meta?.model && message===legacyAccessMessage ? 'gpt-image-2.6-flare' : undefined;
  return {denied,soft};
}
function editCandidates(allowed,{denied,soft}) {
  const names=allowed.filter(name=>!denied[name]);
  if(!soft||!names.includes(soft))return names;
  return [...names.filter(name=>name!==soft),soft];
}
function hasSpatialAnchors(description){
  let anchors;
  try{
    const source=JSON.parse(description);
    // Old v5 clients still describe exact footprint tracing. Reject before the
    // lease/source write/provider call instead of billing a contradictory recipe.
    if(source?.landscapeIntent!=='natural-terrain-v1')return false;
    anchors=source.spatialAnchors;
  }catch{return false;}
  if(!anchors || typeof anchors!=='object' || Array.isArray(anchors) ||
    typeof anchors.coordinates!=='string' || !anchors.coordinates.trim() || anchors.coordinates.length>500 ||
    !Array.isArray(anchors.regions) || anchors.regions.length>400 ||
    !Array.isArray(anchors.northToSouth) || !Array.isArray(anchors.elevationOrder) ||
    !Array.isArray(anchors.routes) || anchors.routes.length>1000)return false;
  const ids=new Set();
  for(const region of anchors.regions){
    if(!region || typeof region.id!=='string' || !region.id.length || region.id.length>100 || ids.has(region.id) ||
      typeof region.kind!=='string' || !region.kind.length || region.kind.length>100 || region.mustBeVisible!==true ||
      !Array.isArray(region.bounds) || region.bounds.length!==4 || !region.bounds.every(n=>Number.isFinite(n)&&n>=0&&n<=1) ||
      !(region.bounds[0]<region.bounds[2]&&region.bounds[1]<region.bounds[3]) ||
      !Array.isArray(region.center) || region.center.length!==2 || !region.center.every(Number.isFinite) ||
      region.center[0]<region.bounds[0] || region.center[0]>region.bounds[2] || region.center[1]<region.bounds[1] || region.center[1]>region.bounds[3] ||
      !Number.isFinite(region.areaFraction) || region.areaFraction<=0 || region.areaFraction>1 ||
      !Array.isArray(region.elevationMetres) || region.elevationMetres.length!==2 || !region.elevationMetres.every(Number.isFinite) ||
      region.elevationMetres[0]>region.elevationMetres[1])return false;
    ids.add(region.id);
  }
  for(const [relations,first,second]of[[anchors.northToSouth,'north','south'],[anchors.westToEast??[],'west','east'],[anchors.elevationOrder,'lower','higher']]){
    if(!Array.isArray(relations) || relations.length>40000 || !relations.every(pair=>pair && ids.has(pair[first])&&ids.has(pair[second])&&pair[first]!==pair[second]))return false;
  }
  const widths={footpath:[1,2],road:[5,8],tunnel:[5,8],'dirt-road':[3,4],highway:[10,18],railway:[3,5]};
  const routeIds=new Set();
  for(const route of anchors.routes){
    const width=route && Object.hasOwn(widths,route.kind) && widths[route.kind];
    if(!route || typeof route.id!=='string' || !route.id.length || route.id.length>100 || routeIds.has(route.id) || !width ||
      !Array.isArray(route.widthMetres) || route.widthMetres.length!==2 || route.widthMetres[0]!==width[0] || route.widthMetres[1]!==width[1] ||
      typeof route.surface!=='string' || !route.surface.trim() || route.surface.length>200 ||
      !Array.isArray(route.points) || route.points.length<2 || route.points.length>1000 ||
      !route.points.every(point=>Array.isArray(point)&&point.length===2&&point.every(n=>Number.isFinite(n)&&n>=0&&n<=1)))return false;
    routeIds.add(route.id);
  }
  return true;
}
function editBody(input) {
  if(input?.layout!=='landscape-photo-v5' || typeof input.guide!=='string' || typeof input.style!=='string')
    throw fail(409,'Обновите игру: для генерации нужны актуальная схема и образец фотоснимка. Платный запрос не отправлен.');
  if(input.guideRole!=='composition-reference-v2'||input.generationRecipe!=='natural-v181-refined-v1')
    throw fail(409,'Обновите игру: изменён режим генерации естественного ландшафта. Платный запрос не отправлен.');
  if(typeof input.description!=='string' || !input.description.trim() || input.description.length>64000)
    throw fail(400,'Нужно описание схемы длиной до 64 000 символов.');
  if(!hasSpatialAnchors(input.description))
    throw fail(409,'Обновите игру: для генерации нужен актуальный план естественного ландшафта, его объектов и связей маршрутов. Платный запрос не отправлен.');
  if(input.guide===input.style)
    throw fail(400,'Схема и образец фотоснимка должны быть разными изображениями. Платный запрос не отправлен.');
  const prompt=buildMapPhotoPrompt(input.description);
  if(prompt.length>MAP_ART_PROMPT_MAX_CHARS)
    throw fail(413,'Описание карты после подготовки превышает предел генератора в 32 000 символов. Платный запрос не отправлен.');
  jpeg(input.guide); // Retain and validate the guide for review only.
  return {
    images:[{image_url:jpeg(input.style,'style')}],
    prompt,n:1,size:'1024x2048',quality:'high',
    output_format:'webp',stream:true,partial_images:1,
  };
}
async function stopDirect(bucket,path,lease,meta,message){
  const saved=await bucket.put(path,message,{onlyIf:{etagMatches:lease.etag},
    customMetadata:{...meta,state:'failed'}});
  return saved ? json({failed:true,error:message},422) : latest(bucket,path);
}
async function runDirect(bucket,path,previous,body,env,deps,attempt,blueprint,history) {
  const started=Date.now();
  let meta={state:'direct',attempt:attempt||crypto.randomUUID(),stage:'submitting',
    layout:blueprint.layout,renderMode:blueprint.renderMode,
    startedAt:String(started),checkedAt:String(started),until:String(started+directLease),deniedModelTimes:JSON.stringify(history.denied)};
  let lease=await snapshot(bucket,path,previous,meta);
  if(!lease)return latest(bucket,path);
  async function update(next){
    const saved=await snapshot(bucket,path,lease,next);
    if(!saved)throw new Error('Generation superseded');
    lease=saved;meta=next;
  }
  const abort=AbortSignal.timeout(directTimeout);
  let sourceReady=false;
  try{
    // Persist both exact source images and the actual derived semantic plan
    // before the billable request. Only photographic material samples reach
    // rendering; review still reads this exact geography and source contract.
    const source=await bucket.put(path+'.blueprint-v5',JSON.stringify(blueprint),{
      httpMetadata:{contentType:'application/json'},
      customMetadata:{attempt:meta.attempt,layout:blueprint.layout,renderMode:blueprint.renderMode},
    });
    if(!source)throw new Error('Original blueprint was not saved');
    sourceReady=true;
    const access=await imageModelAccess(env,deps,history);
    if(access.httpStatus===401||access.providerCode==='unsupported_country_region_territory')
      return stopDirect(bucket,path,lease,{...meta,providerHttpStatus:String(access.httpStatus),
        ...(access.providerCode&&{providerCode:access.providerCode})},messageFor(access.providerCode,access.httpStatus));
    if(access.status==='no_compatible_model')return stopDirect(bucket,path,lease,meta,'В проекте OpenAI нет доступной модели для редактирования карт 1024×2048. Проверьте доступ к моделям изображений.');
    let response;
    for(const candidate of editCandidates(access.available??editModels,history)){
      meta={...meta,model:candidate};
      console.info('map_art_direct_started',candidate);
      response=await providerFetch(deps,env,editsUrl,{
        method:'POST',signal:abort,headers:{'content-type':'application/json',accept:'text/event-stream, application/json','x-client-request-id':meta.attempt},
        body:JSON.stringify({...body,model:candidate,...(candidate.startsWith('gpt-image-2.6-')&&{complexity:'high'})}),
      },directTimeout);
      if(response.ok)break;
      const error=await readMapArtProviderError(response),code=error.code??'';
      const safeCode=/^[a-z0-9_]{1,80}$/i.test(code)?code:'unknown';
      const safeError=mapArtProviderErrorMetadata(error);
      console.warn('map_art_edit_rejected',{httpStatus:response.status,...safeError,promptCharacters:body.prompt.length});
      const diagnostic={...meta,...safeError,providerCode:safeCode,providerHttpStatus:String(response.status),promptCharacters:String(body.prompt.length)};
      // Only a definite model lookup refusal on the submission HTTP response
      // proves no edit started. Never submit again after acceptance or ambiguity.
      if(code!=='model_not_found'||![400,403,404].includes(response.status))
        return stopDirect(bucket,path,lease,diagnostic,messageFor(code,response.status,error.reason));
      history.denied[candidate]=Date.now();
      await update({...meta,deniedModelTimes:JSON.stringify(history.denied)});
      if(abort.aborted)throw new Error('Deadline expired');
    }
    if(!response?.ok)return stopDirect(bucket,path,lease,{...meta,providerCode:'model_not_found',
      ...(response&&{providerHttpStatus:String(response.status)})},deniedMessage);
    const selected=meta.model;
    // An HTTP acknowledgement is distinct from the arrival of a real frame.
    await update(observe({...meta,registeredAt:String(Date.now()),providerStartedAt:String(started)},'processing'));
    return await consumeImageEdit(response,{
      async onPreview(blob){
        const version=Number(meta.previewVersion||0)+1;
        await bucket.put(path+'.'+meta.attempt+'.preview'+version,blob,{httpMetadata:{contentType:blob.type}});
        await update(observe({...meta,previewVersion:String(version),firstFrameMs:meta.firstFrameMs||String(Date.now()-started)},'drawing',true));
        console.info('map_art_edit_preview',version,Date.now()-started);
      },
      async onFinal(blob){
        const durationMs=String(Math.max(1,Date.now()-started));
        await update(observe(meta,'completed'));
        const saved=await bucket.put(path,blob,{onlyIf:{etagMatches:lease.etag},httpMetadata:{contentType:'image/webp'},
          customMetadata:{attempt:meta.attempt,model:selected,timingProfile:selected===directModel?'flare-2.6-high-1024x2048-v181-refined-v1':selected+'-high-1024x2048',startedAt:meta.startedAt,
            layout:blueprint.layout,renderMode:blueprint.renderMode,
            durationMs,firstFrameMs:meta.firstFrameMs||durationMs,previewVersion:meta.previewVersion||'0'}});
        if(saved)console.info('map_art_edit_saved',blob.size,durationMs);
        return latest(bucket,path);
      },
    });
  }catch(error){
    console.warn('map_art_edit_failed',abort.aborted?'timeout':error.providerCode?'provider':'transfer');
    const message=!sourceReady?'Не удалось сохранить схему. Платный запрос не отправлен.'
      :abort.aborted?'Генератор не передал готовую карту за 3 минуты. Можно повторить попытку.'
      :error.providerCode?messageFor(error.providerCode):'Передача изображения прервалась до сохранения карты. Можно запустить новую попытку.';
    return stopDirect(bucket,path,lease,error.providerCode?{...meta,providerCode:error.providerCode}:meta,message);
  }
}
// The caller supplies an authenticated uid. Reusing a key cannot buy another image
// unless the editor explicitly chooses a new attempt after a recorded failure.
export async function generateDirectMapArt(env,uid,key,input,deps={}) {
  if(!uid || !/^[a-f0-9]{64}$/.test(key))throw fail(400,'Недопустимый ключ карты.');
  const bucket=env.REPLAYS,path='workshop-art/v1/'+encodeURIComponent(uid)+'/'+key;
  const prior=await bucket.get(path),prev=prior?.customMetadata;
  if(prior){
    const explicitRetry=prev?.state==='failed' && deps.attempt && prev.attempt!==deps.attempt;
    const expiredLegacy=prev?.state==='working' && Number(prev.until)<=Date.now();
    const replaceLegacy=prev?.state==='job' && deps.replaceProviderId && prev.providerId===deps.replaceProviderId &&
      Date.now()-Number(prev.startedAt)>=600000 && !(Number(prev.readUntil)>Date.now());
    if(!explicitRetry&&!expiredLegacy&&!replaceLegacy)return existing(bucket,path,prior,env,deps);
  }
  if(!env.OPENAI_API_KEY)throw fail(503,'Сервис генерации не настроен.');
  const body=editBody(input);
  const retryCorrection=await readMapArtRetryFeedback(bucket,uid,input.previousKey,input.description);
  if(retryCorrection){
    body.prompt=buildMapPhotoPrompt(input.description,retryCorrection);
    if(body.prompt.length>MAP_ART_PROMPT_MAX_CHARS)
      throw fail(413,'Описание карты вместе с замечаниями превышает предел генератора в 32 000 символов. Платный запрос не отправлен.');
  }
  const blueprint={layout:'landscape-photo-v5',guide:input.guide,
    style:input.style,description:input.description,
    guideRole:input.guideRole,generationRecipe:input.generationRecipe,renderMode:'semantic-plan-v1',generationPlan:buildMapSemanticPlan(input.description),...(retryCorrection&&{retryCorrection})};
  const history=modelHistory(prev,prev?.state==='failed'?await prior.text():'');
  return runDirect(bucket,path,prior,body,env,deps,deps.attempt,blueprint,history);
}
function epochMs(seconds){
  return Number.isFinite(seconds) && seconds>0 && seconds<1e11 ? seconds*1000 : undefined;
}
const providerPhases=['queued','processing','drawing','completed'];
function observe(meta,state,frame=false){
  const now=String(Date.now()), next={...meta,checkedAt:now,providerCheckedAt:now};
  // Stored SSE can replay events older than the latest direct status check.
  if(providerPhases.indexOf(state)>providerPhases.indexOf(meta.providerState)){
    next.providerState=state;
    next.lastProgressAt=now;
    next.stage=state==='queued'?'queued':state==='completed'?'saving':'rendering';
  }
  if(frame){next.lastProgressAt=now;next.previewAt=now;}
  return next;
}
async function saveJob(bucket,path,prior,meta,detail){
  const saved=await snapshot(bucket,path,prior,meta);
  return saved ? pending(meta,detail) : latest(bucket,path);
}
async function retrieveResult(bucket,path,prior,meta,env,deps){
  // A second open tab can inspect progress while one reader downloads a multi-MB result.
  // A worker termination only expires this short read lease; the paid job ID is durable.
  const claim={...meta,readUntil:String(Date.now()+readLease)};
  const owner=await snapshot(bucket,path,prior,claim);
  if(!owner)return latest(bucket,path);
  const unlocked={...meta,readUntil:'0',snapshotAt:String(Date.now())};
  const expired=Date.now()-Number(meta.startedAt)>=600000;
  const expiredMessage='Старая задача за 10 минут не передала готовую карту. Нажмите «Повторить попытку» для прямой генерации по этой схеме.';
  const retry=detail=>expired ? terminal(bucket,path,owner,expiredMessage) : saveJob(bucket,path,owner,unlocked,detail);
  try{
    const response=await providerFetch(deps,env,responsesUrl+'/'+meta.providerId,{
      method:'GET',headers:{accept:'application/json','cache-control':'no-cache'},
    },downloadTimeout);
    if(!response.ok){
      const code=await providerErrorCode(response);
      if(response.status===404||response.status===410){
        if(response.status===404&&Date.now()-Number(meta.startedAt)<60000)return retry('Генератор ещё не открыл это задание для проверки.');
        return terminal(bucket,path,owner,'Сервис больше не хранит это задание. Можно запустить новую генерацию.');
      }
      if([400,401,403].includes(response.status))return terminal(bucket,path,owner,messageFor(code,response.status));
      console.warn('map_art_status_http',response.status);
      return retry('Не удалось уточнить состояние у генератора. Повторяем проверку.');
    }
    const finalMeta={model,attempt:meta.attempt,previewVersion:meta.previewVersion||'0'};
    function recordDuration(start,end){
      const ms=(end||Number(meta.providerCompletedAt))-(start||Number(meta.providerStartedAt));
      if(Number.isSafeInteger(ms)&&ms>0)finalMeta.durationMs=String(ms);
    }
    recordDuration();
    const size=await storeMapWebP(response,bucket,path,{
      onlyIf:{etagMatches:owner.etag},httpMetadata:{contentType:'image/webp'},customMetadata:finalMeta,
    },deps.createPipe,recordDuration);
    if(size!==null)console.info('map_art_saved',size);
    return latest(bucket,path);
  }catch(error){
    if(error.toolStatus==='failed')return terminal(bucket,path,owner,messageFor(error.providerCode));
    if(['queued','in_progress'].includes(error.providerStatus)){
      const drawing=['in_progress','generating'].includes(error.toolStatus);
      if(expired)return terminal(bucket,path,owner,expiredMessage);
      const state=drawing ? 'drawing' : error.providerStatus==='queued' ? 'queued' : 'processing';
      const next=observe(unlocked,state);
      if(error.providerStartedAt)next.providerStartedAt=String(error.providerStartedAt);
      console.info('map_art_provider_status',error.providerStatus,error.toolStatus||'no_image_tool');
      return saveJob(bucket,path,owner,next);
    }
    if(error.providerStatus)return terminal(bucket,path,owner,messageFor(error.providerCode));
    if(error.invalidMapArt){
      const count=Number(meta.invalidReads||0)+1;
      if(count>=3)return terminal(bucket,path,owner,'Генератор вернул повреждённый файл изображения. Можно запустить новый вариант.');
      unlocked.invalidReads=String(count);
    }
    console.warn('map_art_read_retry');
    return retry('Не удалось получить ответ генератора. Та же попытка будет проверена снова.');
  }
}
async function advance(bucket,path,prior,env,deps){
  const meta=prior.customMetadata;
  if(!meta.providerId){
    if(Date.now()-Number(meta.startedAt)<registrationLease)return pending(meta);
    return terminal(bucket,path,prior,uncertain);
  }
  if(Number(meta.readUntil)>Date.now())return pending(meta);
  // Fetch the authoritative stored result on the first visit to an older job and
  // regularly even while SSE keeps replaying data. Never wait out a backlog for a final.
  if(meta.stage==='saving'||Date.now()-Number(meta.startedAt)>=600000||!meta.snapshotAt||Date.now()-Number(meta.snapshotAt)>=statusInterval)
    return retrieveResult(bucket,path,prior,meta,env,deps);
  const cursor=Number(meta.sequence);
  const url=responsesUrl+'/'+meta.providerId+'?stream=true'+(Number.isSafeInteger(cursor)&&cursor>=0?'&starting_after='+cursor:'');
  const cancel=new AbortController();
  let timer=setTimeout(()=>cancel.abort(),pollTimeout);
  try{
    const response=await providerFetch(deps,env,url,{method:'GET',signal:cancel.signal,
      headers:{accept:'text/event-stream','cache-control':'no-cache'}},pollTimeout);
    if(!response.ok){
      await response.body?.cancel();
      return retrieveResult(bucket,path,prior,meta,env,deps);
    }
    const version=Number(meta.previewVersion||0)+1;
    const event=await readMapArtEvent(response,{
      afterSequence:Number.isSafeInteger(cursor)?cursor:-1,
      onImageStart(){
        clearTimeout(timer);
        timer=setTimeout(()=>cancel.abort(),downloadTimeout);
      },
      savePreview:part=>storeMapArtPreview(part,bucket,path+'.'+meta.attempt+'.preview'+version),
    });
    if(event.kind==='failed')return terminal(bucket,path,prior,messageFor(event.code));
    if(event.kind==='created'&&event.responseId!==meta.providerId)return pending(meta);
    if(event.sequence==null&&event.kind!=='completed')return retrieveResult(bucket,path,prior,meta,env,deps);
    const next=event.providerState ? observe(meta,event.providerState,event.kind==='preview') : {...meta};
    if(Number.isSafeInteger(event.sequence))next.sequence=String(event.sequence);
    if(event.providerCompletedAt)next.providerCompletedAt=String(event.providerCompletedAt);
    if(event.providerCreatedAt)next.providerStartedAt=String(event.providerCreatedAt);
    if(event.kind==='preview'){
      next.previewVersion=String(version);
      console.info('map_art_partial_ready',version);
    }
    if(event.providerState&&event.providerState!==meta.providerState)console.info('map_art_provider_event',event.providerState);
    return saveJob(bucket,path,prior,next);
  }catch{
    // This cheap fallback also shows whether the image tool is active while its
    // stream has no frame yet. The phone can always reconnect by provider ID.
    return retrieveResult(bucket,path,prior,meta,env,deps);
  }finally{clearTimeout(timer);}
}
async function existing(bucket,path,prior,env,deps){
  if(!prior)return json({missing:true},404);
  const meta=prior.customMetadata||{};
  if(!meta.state)return imageResponse(prior);
  if(meta.state==='failed')return json({failed:true,error:await prior.text()},422);
  if(meta.state==='direct'){
    if(Number(meta.until)>Date.now())return pending(meta);
    return stopDirect(bucket,path,prior,meta,'Соединение завершилось до сохранения карты. Можно запустить новую попытку.');
  }
  if(meta.state==='job'){
    if(!env.OPENAI_API_KEY)throw fail(503,'Сервис генерации не настроен.');
    return advance(bucket,path,prior,env,deps);
  }
  if(meta.state==='working'&&Number(meta.until)>Date.now())return pending({stage:'submitting',startedAt:Number(meta.until)-legacyLease});
  return json({failed:true,error:'Предыдущая версия не сохранила номер задания генератора. Для этой схемы нужен новый запуск.'},422);
}
// The caller has already authenticated the owner and supplied an R2 object from that owner's prefix.
// This read-only recovery path can poll or finish saving a registered job. It cannot submit a new one.
export async function inspectExistingMapArt(env,object,deps={}){
  if(!object)return json({missing:true},404);
  const meta=object.customMetadata;
  if(deps.checkModelAccess && meta?.state==='failed'){
    const message=await object.text();
    const access=await imageModelAccess(env,deps,modelHistory(meta,message));
    return json({failed:true,error:message,providerModel:meta.model,providerCode:meta.providerCode,
      providerHttpStatus:Number(meta.providerHttpStatus)||undefined,modelAccess:access},422);
  }
  return existing(env.REPLAYS,object.key,object,env,deps);
}
export async function handleMapArt(request,env,deps={}){
  env=withRequestGameLocale(env,request);
  try{
    const url=new URL(request.url),key=url.pathname.split('/').pop();
    if(!/^[a-f0-9]{64}$/.test(key))return json({error:'Некорректная версия карты.'},400);
    if(!['GET','POST'].includes(request.method))return json({error:'Метод недоступен.'},405);
    if(request.headers.has('origin') && request.headers.get('origin')!==url.origin)return json({error:'Недопустимый источник.'},403);
    const {uid}=await (deps.verifyPlayer??verifyPlayer)(request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1],Date.now());
    const path='workshop-art/v1/'+encodeURIComponent(uid)+'/'+key;
    const bucket=env.REPLAYS;
    const previous=await bucket.get(path);
    if(url.searchParams.has('terrain-review')){
      return await reviewStoredArtwork(env,path,previous,deps.fetcher,{start:request.method==='POST',
        retryAttempt:request.method==='POST'?request.headers.get('x-map-review-attempt'):undefined});
    }
    const meta=previous?.customMetadata||{};
    const version=url.searchParams.get('preview');
    if(version!==null){
      if(request.method!=='GET'||!['1','2'].includes(version)||!meta.attempt||Number(version)>Number(meta.previewVersion||0))return json({missing:true},404);
      const part=await bucket.get(path+'.'+meta.attempt+'.preview'+version);
      return part ? imageResponse(part) : json({missing:true},404);
    }
    if(previous&&(!meta.state||meta.state==='direct'||meta.state==='job'||meta.state==='working'&&Number(meta.until)>Date.now()||request.method==='GET'))
      return await existing(bucket,path,previous,env,deps);
    if(request.method==='GET'){
      const legacyError=await bucket.get(path+'.error');
      if(legacyError)return json({failed:true,error:await legacyError.text()},422);
      return json({missing:true},404);
    }
    if(!env.OPENAI_API_KEY)throw fail(503,'Сервис генерации не настроен.');
    const attempt=request.headers.get('x-map-art-attempt')||undefined;
    if(attempt&&!/^[0-9a-f-]{36}$/i.test(attempt))return json({error:'Некорректный номер попытки.'},400);
    return await generateDirectMapArt(env,uid,key,await readBody(request),{...deps,attempt});
  }catch(error){return json({error:error.status ? error.message : 'Сервис карт временно недоступен.'},error.status||503);}
}
