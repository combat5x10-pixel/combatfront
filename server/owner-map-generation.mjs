import {validCrossingCenters,validLayoutReview,validPhotoReview,validReliefRows,validTerrainRows} from '../shared/workshop-art-grid.ts';
import {safeMapArtProviderError} from './map-art-provider-error.mjs';

// The caller obtains uid exclusively from the owner-verified Sites MCP binding.
async function latestOwnerMap(bucket,uid) {
  const prefix = 'workshop-art/v1/' + encodeURIComponent(uid) + '/';
  let cursor, newest, started = -1;
  do {
    const page = await bucket.list({prefix, cursor, limit: 500, include: ['customMetadata']});
    for (const object of page.objects) {
      if (!object.key.startsWith(prefix) || !/^[0-9a-f]{64}$/.test(object.key.slice(prefix.length))) continue;
      const time = Number(object.customMetadata?.startedAt) || new Date(object.uploaded).getTime();
      if (time > started) { newest = object; started = time; }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return newest && bucket.get(newest.key);
}
async function storedJson(object,maxBytes){
  if(!object||object.size>maxBytes)return null;
  try{const text=await object.text();return text.length<=maxBytes?JSON.parse(text):null;}catch{return null;}
}
function storedRetryCorrection(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||
    !/^[a-f0-9]{64}$/.test(value.sourceKey)||typeof value.sourceAttempt!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(value.sourceAttempt)||
    !['matches','mismatch','uncertain'].includes(value.layoutStatus)||!['photographic','diagrammatic','uncertain'].includes(value.photoStatus)||
    !['orthographic','directional'].includes(value.projection)||!Array.isArray(value.issues)||value.issues.length>6||
    value.issues.some(issue=>typeof issue!=='string'||!issue.trim()||issue.length>300||/data:image\/|https?:\/\/|blob:|file:/i.test(issue)))return null;
  // Only the fields submitted as correction context are diagnostic data. Never
  // spread stored objects: future or damaged records may include inline images.
  return{sourceKey:value.sourceKey,sourceAttempt:value.sourceAttempt,layoutStatus:value.layoutStatus,
    photoStatus:value.photoStatus,projection:value.projection,issues:value.issues};
}
async function savedOwnerSource(bucket,object){
  const meta=object.customMetadata??{};
  // Older direct jobs only added layout after success. Their failed/pending
  // source still exists; trust its format only after checking this attempt ID.
  if(meta.layout&&meta.layout!=='landscape-photo-v5'||!meta.layout&&!meta.attempt)
    return{status:'not-recorded',reason:'No supported immutable v5 source is recorded for this image.'};
  if(!meta.attempt)return{status:'unavailable',reason:'The image has no recorded attempt identity.'};
  const source=await bucket.get(object.key+'.blueprint-v5');
  if(!source)return meta.layout?{status:'missing',reason:'The immutable source for this image is missing.'}:
    {status:'not-recorded',reason:'No supported immutable v5 source is recorded for this image.'};
  if(source.customMetadata?.attempt!==meta.attempt||source.customMetadata?.layout!=='landscape-photo-v5')
    return{status:'unavailable',reason:'The stored source does not belong to this image attempt.'};
  const input=await storedJson(source,1400000);
  if(input?.layout!=='landscape-photo-v5'||typeof input.description!=='string'||input.description.length>64000||
    typeof input.guide!=='string'||!input.guide.startsWith('data:image/jpeg;base64,')||input.guide.length>500000||
    typeof input.style!=='string'||!input.style.startsWith('data:image/jpeg;base64,')||input.style.length>500000)
    return{status:'unavailable',reason:'The immutable source is corrupt or incomplete.'};
  let description;try{description=JSON.parse(input.description);}catch{return{status:'unavailable',reason:'The stored authored description is not valid JSON.'};}
  if(!description||typeof description!=='object'||Array.isArray(description))
    return{status:'unavailable',reason:'The stored authored description is not a structured map.'};
  // Return exactly the stored authored data and any plan actually submitted,
  // never recompile history with today's code or echo source image data URLs.
  if(/data:image\//i.test(input.description)||/data:image\//i.test(JSON.stringify(input.generationPlan??null)))
    return{status:'unavailable',reason:'The source contains unexpected inline image data in its description or plan.'};
  const submitted={layout:input.layout,guide:input.guide,style:input.style,description:input.description};
  const retryCorrection=storedRetryCorrection(input.retryCorrection);
  return{status:'ready',provenance:'stored-source',originalUserMap:true,layout:input.layout,
    renderMode:typeof input.renderMode==='string'?input.renderMode:null,
    generationRecipe:typeof input.generationRecipe==='string'&&/^[a-z][a-z0-9-]{0,63}$/.test(input.generationRecipe)?input.generationRecipe:null,
    guideRole:typeof input.guideRole==='string'&&/^[a-z][a-z0-9-]{0,63}$/.test(input.guideRole)?input.guideRole:null,
    retryCorrectionStatus:input.retryCorrection===undefined?'not-recorded':retryCorrection?'stored':'unavailable',
    ...(retryCorrection?{retryCorrection}:{}),
    inputSha256:await probeDigest(submitted),inputSha256Basis:'Exact stored layout, guide, style and description in that order.',
    description,descriptionEncoding:'parsed-json',
    generationPlanStatus:input.generationPlan&&typeof input.generationPlan==='object'?'stored':'not-recorded',
    ...(input.generationPlan&&typeof input.generationPlan==='object'?{generationPlan:input.generationPlan}:{})};
}
function storedReviewProgress(meta){
  if(meta.state==='failed')return{status:'failed',canRetry:true,reason:'The saved review failed. No automatic retry was started.'};
  if(meta.state!=='reviewing')return{status:'unavailable'};
  const resumable=typeof meta.providerId==='string'&&/^resp_[A-Za-z0-9_-]{1,200}$/.test(meta.providerId);
  if(!resumable&&Number.isFinite(Number(meta.until))&&Number(meta.until)<=Date.now())
    return{status:'unavailable',stage:'interrupted',canRetry:true,resumable:false};
  return{status:'pending',stage:resumable?(['queued','in_progress'].includes(meta.providerState)?meta.providerState:'processing'):'submitting',resumable};
}
async function savedOwnerReview(bucket,object){
  const meta=object.customMetadata??{};
  if(meta.layout!=='landscape-photo-v5'||!meta.attempt)return{status:'not-recorded'};
  const cached=await bucket.get(object.key+'.terrain-v5');
  if(!cached)return{status:'missing'};
  if(cached.customMetadata?.attempt!==meta.attempt)return{status:'unavailable',reason:'The cached review belongs to another attempt.'};
  if(['reviewing','failed'].includes(cached.customMetadata?.state))return storedReviewProgress(cached.customMetadata);
  const data=cached.customMetadata?.state==='ready'?await storedJson(cached,250000):null;
  if(!data||!validLayoutReview(data.layoutReview)||!validPhotoReview(data.photoReview)||!['orthographic','directional'].includes(data.projection))
    return{status:'unavailable',reason:'The saved review is incomplete or corrupt.'};
  return{status:'ready',provenance:'cached-review',layoutReview:data.layoutReview,photoReview:data.photoReview,projection:data.projection,
    ...(validTerrainRows(data.rows)?{rows:data.rows}:{}),...(validReliefRows(data.reliefRows)?{reliefRows:data.reliefRows}:{}),
    ...(validCrossingCenters(data.crossingCenters)?{crossingCenters:data.crossingCenters}:{})};
}
function storedProviderDiagnostic(meta){
  const error=safeMapArtProviderError({code:meta.providerCode,type:meta.providerErrorType,param:meta.providerParam},
    {get:()=>meta.providerRequestId});
  const status=Number(meta.providerHttpStatus),characters=Number(meta.promptCharacters),limit=Number(meta.providerPromptLimit);
  if(Number.isInteger(status)&&status>=400&&status<=599)error.httpStatus=status;
  if(Number.isInteger(characters)&&characters>0&&characters<=10000000)error.promptCharacters=characters;
  if(meta.providerReason==='prompt_too_long')error.reason=meta.providerReason;
  if(error.reason==='prompt_too_long'&&Number.isInteger(limit)&&limit>0&&limit<=10000000)error.promptLimit=limit;
  return Object.keys(error).length?{providerFailure:error}:{};
}
/** Strict storage-only diagnostics for the latest actual owner map. The frontend
 * retains normal job recovery; this MCP read cannot poll providers or write. */
export async function checkLatestMapGeneration(bucket, uid, _inspect) {
  const object=await latestOwnerMap(bucket,uid);
  if(!object)return{status:'missing'};
  const meta=object.customMetadata??{},startedAt=Number(meta.startedAt)||undefined;
  const sourceSummary=await savedOwnerSource(bucket,object),verification=await savedOwnerReview(bucket,object);
  const diagnostic={source:'original-user-map',observedFrom:'storage',sourceSummary,verification,
    ...(typeof meta.model==='string'?{providerModel:meta.model}:{}),
    ...storedProviderDiagnostic(meta)};
  if(!meta.state){
    const response=new Response(object.body,{headers:{'content-type':'image/webp','content-length':String(object.size),
      'x-map-art-duration-ms':meta.durationMs||'','x-map-art-first-frame-ms':meta.firstFrameMs||''}});
    return{...await readyImage(response,startedAt),...diagnostic};
  }
  if(meta.state==='failed'){
    const message=object.size>64000?'The saved failure message is too large.':await object.text();
    return{status:'failed',startedAt,message,...diagnostic};
  }
  return{status:'pending',startedAt,stage:meta.stage,providerState:meta.providerState,
    providerCheckedAt:Number(meta.providerCheckedAt)||undefined,lastProgressAt:Number(meta.lastProgressAt)||undefined,
    previewCount:Number(meta.previewVersion)||0,...diagnostic};
}

function dimensions(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const code=i=>String.fromCharCode(...bytes.subarray(i,i+4));
  if(bytes.length<30||code(0)!=='RIFF'||code(8)!=='WEBP'||view.getUint32(4,true)+8!==bytes.length)throw Error('Incomplete WebP in storage');
  const kind=code(12);
  if(kind==='VP8X') {
    const uint24=i=>bytes[i]|bytes[i+1]<<8|bytes[i+2]<<16;
    return {width:uint24(24)+1,height:uint24(27)+1};
  }
  if(kind==='VP8 ')return {width:view.getUint16(26,true)&16383,height:view.getUint16(28,true)&16383};
  if(kind==='VP8L'&&bytes[20]===47){
    const size=view.getUint32(21,true);
    return {width:1+(size&16383),height:1+((size>>>14)&16383)};
  }
  throw Error('Unsupported WebP in storage');
}
function base64(bytes){
  if(typeof bytes.toBase64==='function')return bytes.toBase64();
  // Each internal slice ends on a complete base64 group.
  const pieces=[];
  for(let i=0;i<bytes.length;i+=24576)pieces.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
  return pieces.join('');
}
async function readyImage(response,startedAt){
  const length=Number(response.headers.get('content-length'));
  if(!Number.isSafeInteger(length)||length<=0||length>15000000){await response.body?.cancel();throw Error('Invalid stored size');}
  const bytes=new Uint8Array(length),reader=response.body?.getReader();
  if(!reader)throw Error('Missing stored image');
  let received=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;
      if(received+value.byteLength>length){await reader.cancel();throw Error('Invalid stored size');}
      bytes.set(value,received);received+=value.byteLength;
    }
  }finally{reader.releaseLock();}
  if(received!==length)throw Error('Incomplete image from storage');
  return {status:'ready',startedAt,imageBytes:bytes.length,...dimensions(bytes),
    durationMs:Number(response.headers.get('x-map-art-duration-ms'))||undefined,
    firstFrameMs:Number(response.headers.get('x-map-art-first-frame-ms'))||undefined,
    image:{type:'image',mimeType:'image/webp',data:base64(bytes)}};
}
const testAttempt='a8bc1c11-1d6e-4058-845d-eea14e7504b1';
async function readRefs(providerId,apiKey,fetcher){
  if(!/^resp_[a-zA-Z0-9_-]{1,200}$/.test(providerId))return null;
  try {
    const url='https://api.openai.com/v1/responses/'+providerId+'/input_items?limit=10&order=asc&include%5B%5D=message.input_image.image_url';
    const response=await fetcher(url,{headers:{authorization:'Bearer '+apiKey},signal:AbortSignal.timeout(10000)});
    if(!response.ok){await response.body?.cancel();return null;}
    const reader=response.body.getReader(),decoder=new TextDecoder();
    let text='',size=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;if(size>1300000){await reader.cancel();return null;}
      text+=decoder.decode(value,{stream:true});
    }
    const items=JSON.parse(text+decoder.decode()).data;
    const message=items.find(i=>i.role==='user'&&Array.isArray(i.content));
    const images=message.content.filter(i=>i.type==='input_image').map(i=>i.image_url);
    if(images.length!==2||images.some(i=>typeof i!=='string'||i.length>500000||!i.startsWith('data:image/jpeg;base64,')))return null;
    const prompt=message.content.find(i=>i.type==='input_text')?.text;
    const split=prompt?.indexOf('\n')??-1;
    if(split<0)return null;
    const description=prompt.slice(split+1);
    if(!description||description.length>12000)return null;
    // Historical two-image jobs stored the authored guide first. The second
    // photograph must never return as the editable image for a fresh request.
    return {layout:'blueprint-layout-v4',guide:images[0],description};
  }catch{return null;}
}
async function originalInput(env,object,providerId,fetcher){
  if(object?.key && object.customMetadata?.attempt){
    const source=await env.REPLAYS.get(object.key+'.blueprint-v4');
    if(source?.customMetadata?.attempt===object.customMetadata.attempt &&
      source.customMetadata.layout==='blueprint-layout-v4' && !(source.size>1080000)){
      try{
        const text=await source.text();
        if(text.length>1080000)return null;
        const input=JSON.parse(text);
        if(input.layout==='blueprint-layout-v4' && input.style===undefined &&
          typeof input.guide==='string' && input.guide.startsWith('data:image/jpeg;base64,') && input.guide.length<=500000 &&
          typeof input.description==='string' && input.description.trim() && input.description.length<=64000)
          return {layout:input.layout,guide:input.guide,description:input.description};
      }catch{return null;}
    }
  }
  const meta=object?.customMetadata;
  if(providerId && (!object || ['job','failed'].includes(meta?.state) && Date.now()-Number(meta.startedAt)>600000))
    return readRefs(providerId,env.OPENAI_API_KEY,fetcher);
  return null;
}
const missingOriginal=source=>({status:'unavailable',...(source&&{source}),
  message:'Исходная схема этой карты недоступна. Платный запрос не отправлен. Откройте нужную карту в редакторе.'});
export async function testOwnerMapGeneration(env,uid,_loadFixture,generate,fetcher=fetch){
  const bucket=env.REPLAYS, prefix='workshop-art/v1/'+encodeURIComponent(uid)+'/';
  // One stable, private verification record supports reconnect and double taps.
  const marker='workshop-art-tests/v1/'+encodeURIComponent(uid)+'/direct-flare';
  let saved=await bucket.get(marker);
  let chosen=saved?JSON.parse(await saved.text()):null,input;
  if(!chosen){
    const latest=await latestOwnerMap(bucket,uid), meta=latest?.customMetadata;
    if(!latest)return missingOriginal();
    input=await originalInput(env,latest,meta?.providerId,fetcher);
    // A completed result is still readable without its old source attachment.
    // Nothing may replace missing authored input with a generic test fixture.
    if(meta?.state && !input)return missingOriginal('original');
    chosen={source:'original',key:latest.key.slice(prefix.length),providerId:meta?.providerId};
    const inserted=await bucket.put(marker,JSON.stringify(chosen),{onlyIf:new Headers({'If-None-Match':'*'})});
    if(!inserted){saved=await bucket.get(marker);chosen=JSON.parse(await saved.text());input=undefined;}
  }
  if(!chosen || !/^[a-f0-9]{64}$/.test(chosen.key))return missingOriginal();
  const object=await bucket.get(prefix+chosen.key);
  let response;
  if(object&&!object.customMetadata?.state){
    response=new Response(object.body,{headers:{'content-type':'image/webp','content-length':String(object.size),
      'x-map-art-duration-ms':object.customMetadata?.durationMs||'','x-map-art-first-frame-ms':object.customMetadata?.firstFrameMs||''}});
  }else{
    if(chosen.source!=='original')return missingOriginal(chosen.source);
    input??=await originalInput(env,object,chosen.providerId,fetcher);
    if(!input)return missingOriginal(chosen.source);
    response=await generate(uid,chosen.key,input,{attempt:testAttempt,replaceProviderId:chosen.providerId});
  }
  if(response.status===200&&response.headers.get('content-type')==='image/webp') {
    return {...await readyImage(response,Number(object?.customMetadata?.startedAt)||undefined),source:chosen.source};
  }
  const info=await response.json();
  return {status:response.status===202?'pending':'failed',source:chosen.source,stage:info.stage,providerState:info.providerState,message:info.error||info.detail};
}

// This is an explicit controlled regression, never a fallback for a missing
// author's map. A release has exactly one immutable claim and one paid attempt.
const photoProbeRevision='landscape-photo-v5-v181-refined-2026-11-23';
const photoProbeAttempt='43651aa4-cd5c-4bd7-8a55-04b55b9c7c92';
// Random immutable namespace key, exactly the generator's 64 hex digits.
const photoProbeKey='73e9f732860e6f12cd0ba75128b8718542a810701ff90b1d6998c070784137dc';
const photoProbeIdentity={source:'photorealism-regression',revision:photoProbeRevision,
  fixture:'authored-plateau-before-settlements-snapshot',fixtureOrigin:'authored-map-snapshot',originalUserMap:false};
const photoProbeHistory=[{revision:photoProbeRevision,key:photoProbeKey,authoredSnapshot:true},
  {revision:'landscape-photo-v5-natural-composition-2026-11-23',key:'8d7399c52f8a9de0b8a43f121870d3f1d61599047393b7fc5f8efb7b61dbb12d',authoredSnapshot:true},
  {revision:'landscape-photo-v5-composition-2026-11-23',key:'463042e2c0b2732512d82c1173991678fd6d727866ddf01f19c62552857424c2',authoredSnapshot:true},
  {revision:'landscape-photo-v5-orientation-2026-11-23',key:'18c944479443e126aad6f1fedf34c94ad619e7762d71dc4c6ec4e4b16d76f7f0'},
  {revision:'landscape-photo-v5-passages-2026-11-23',key:'39745e98b8f9091756cdd46863bbcbd0e937fb922b78f28c657457041b82eeac'},
  {revision:'landscape-photo-v5-semantic-2026-11-23',key:'2a8e6572c9a8a5c3a522307898d76b984482a1ed9ceeeaf674d0c6936166bce7'},
  {revision:'landscape-photo-v5-natural-2026-11-23',key:'be87e68173aa743addcd8d92f479648e1e975ee3525d9cdaf093687581428346'},
  {revision:'landscape-photo-v5-routes-2026-11-23',key:'265532ddf59b2a5bc656d47a29251b4cb942843604b44fc4255e3674254cd0d9'},
  {revision:'landscape-photo-v5-relief-2026-11-23',key:'1bf7e7823d0ebd887f9ed80bad48ceb810aff08a025436fedb4778fb6cd75ccb'},
  {revision:'landscape-photo-v5-plateau-2026-11-23',key:'69198177cd79fa76001943fbce24dcac7800ee03d0ea8daba792bc6c3ee4858f'}];
function probeInput(input){
  const jpeg=value=>typeof value==='string'&&value.length<=500000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
  if(!input||input.layout!=='landscape-photo-v5'||input.generationRecipe!=='natural-v181-refined-v1'||input.guideRole!=='composition-reference-v2'||!jpeg(input.guide)||!jpeg(input.style)||
    typeof input.description!=='string'||!input.description.trim()||input.description.length>64000)return null;
  let description;try{description=JSON.parse(input.description);}catch{return null;}
  if(description?.landscapeIntent!=='natural-terrain-v1')return null;
  return {layout:input.layout,generationRecipe:input.generationRecipe,guideRole:input.guideRole,guide:input.guide,style:input.style,description:input.description};
}
async function probeDigest(input){
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(input))));
  return Array.from(digest,value=>value.toString(16).padStart(2,'0')).join('');
}
function probeStorage(bucket,uid,prefix){
  const original='workshop-art/v1/'+encodeURIComponent(uid)+'/';
  const path=key=>{
    if(typeof key!=='string'||!key.startsWith(original)||!new RegExp('^'+photoProbeKey+'(?:\\.[a-zA-Z0-9.-]+)?$').test(key.slice(original.length)))
      throw Error('Probe storage escaped its namespace');
    return prefix+key.slice(original.length);
  };
  return {get:(key,...args)=>bucket.get(path(key),...args),put:(key,...args)=>bucket.put(path(key),...args)};
}
async function probeResponse(response,claim){
  const identity={...photoProbeIdentity,inputSha256:claim.inputSha256,startedAt:claim.startedAt};
  if(response.status===200&&response.headers.get('content-type')==='image/webp')
    return {...await readyImage(response,claim.startedAt),...identity};
  const info=await response.json();
  return {...identity,status:response.status===202?'pending':'failed',stage:info.stage,
    providerState:info.providerState,message:info.error||info.detail};
}
async function reviewedProbe(response,claim,bucket,path,review){
  const result=await probeResponse(response,claim);
  if(result.status!=='ready'||!review)return result;
  try{
    // The image response has consumed its R2 body. Give the real review gate a
    // fresh object from the same immutable physical path and its saved source.
    const object=await bucket.get(path);
    if(!object)throw Error('The saved regression image is unavailable for review.');
    const response=await review(object),data=await response.json();
    if(response.ok&&response.status!==202&&(!validLayoutReview(data.layoutReview)||!validPhotoReview(data.photoReview)||
      !['orthographic','directional'].includes(data.projection)))throw Error('Incomplete v5 review');
    const verification=response.status===202?{status:'pending',
      ...(Number.isFinite(data.retryAfterMs)&&data.retryAfterMs>=0&&data.retryAfterMs<=60000&&{retryAfterMs:data.retryAfterMs})}:response.ok?
      {status:'ready',layoutReview:data.layoutReview,photoReview:data.photoReview,projection:data.projection}:
      {status:'failed',httpStatus:response.status,message:data.error};
    return {...result,verification};
  }catch{
    // An audit failure must not discard the artifact or cause another image edit.
    return {...result,verification:{status:'unavailable',message:'Could not verify the saved regression image.'}};
  }
}
/** Uses the production image path with a private storage adapter. Later calls
 * can only read/inspect the claim; absence, expiry or failure never buys a retry. */
export async function runPhotorealismProbe(env,uid,loadFixture,generate,inspect,review){
  const bucket=env.REPLAYS,prefix='workshop-art-probes/v1/'+encodeURIComponent(uid)+'/'+photoProbeRevision+'/';
  const marker=prefix+'claim',path=prefix+photoProbeKey;
  const submit=async(input,claim)=>{
    let response;
    try{response=await generate(uid,photoProbeKey,input,{attempt:photoProbeAttempt},probeStorage(bucket,uid,prefix));}
    catch(reason){throw Object.assign(new Error('Could not start the claimed image generation.'),{
      probeStage:'generation_start',status:Number(reason?.status)||undefined,
    });}
    return reviewedProbe(response,claim,bucket,path,review);
  };
  let saved=await bucket.get(marker),claim=saved?JSON.parse(await saved.text()):null;
  if(!claim){
    const input=probeInput(await loadFixture());
    if(!input)return {...photoProbeIdentity,status:'unavailable',message:'Контрольная схема v5 недоступна. Платный запрос не отправлен.'};
    claim={...photoProbeIdentity,startedAt:Date.now(),inputSha256:await probeDigest(input),generatorKey:photoProbeKey};
    const inserted=await bucket.put(marker,JSON.stringify(claim),{
      onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{contentType:'application/json'},
    });
    if(inserted)return submit(input,claim);
    saved=await bucket.get(marker);claim=saved?JSON.parse(await saved.text()):null;
  }
  if(!claim||claim.source!==photoProbeIdentity.source||claim.revision!==photoProbeRevision||
    claim.fixture!==photoProbeIdentity.fixture||claim.fixtureOrigin!==photoProbeIdentity.fixtureOrigin||claim.originalUserMap!==false||
    !/^[a-f0-9]{64}$/.test(claim.inputSha256)||!Number.isFinite(claim.startedAt)||
    claim.generatorKey!==photoProbeKey)
    return {...photoProbeIdentity,status:'unavailable',message:'Контрольная запись повреждена. Повторный платный запрос не отправлен.'};
  const object=await bucket.get(path);
  if(!object)return {...photoProbeIdentity,inputSha256:claim.inputSha256,startedAt:claim.startedAt,
    status:Date.now()-claim.startedAt<240000?'pending':'unavailable',stage:'claimed',
    message:'Контрольный запуск уже зарегистрирован; результат ещё не сохранён. Повторный платный запрос не отправлен.'};
  return reviewedProbe(await inspect(object),claim,bucket,path,review);
}

/** Strictly storage-only: does not import or call either generation or review.
 * The completed first probe remains available after the active fixture changes. */
export async function readPhotorealismProbe(bucket,uid){
  for(const {revision,key,authoredSnapshot} of photoProbeHistory){
    const prefix='workshop-art-probes/v1/'+encodeURIComponent(uid)+'/'+revision+'/',path=prefix+key;
    const saved=await bucket.get(prefix+'claim');
    if(!saved)continue;
    const isCurrentRevision=revision===photoProbeRevision;
    const identity={...photoProbeIdentity,revision,currentRevision:photoProbeRevision,isCurrentRevision,
      ...(!authoredSnapshot&&{fixture:'plateau-two-bypasses-central-footpath',fixtureOrigin:'synthetic-regression-fixture'})};
    let claim;
    try{claim=JSON.parse(await saved.text());}catch{}
    if(!claim||claim.source!==identity.source||claim.revision!==revision||claim.fixture!==identity.fixture||
      (authoredSnapshot&&claim.fixtureOrigin!==identity.fixtureOrigin)||
      claim.originalUserMap!==false||claim.generatorKey!==key||!/^[a-f0-9]{64}$/.test(claim.inputSha256)||!Number.isFinite(claim.startedAt))
      return {...identity,status:'unavailable',message:'Контрольная запись повреждена. Выполнено только чтение хранилища.'};
    const summary={...identity,inputSha256:claim.inputSha256,startedAt:claim.startedAt};
    const object=await bucket.get(path);
    if(!object)return {...summary,status:Date.now()-claim.startedAt<240000?'pending':'unavailable',stage:'claimed'};
    const meta=object.customMetadata??{};
    if(meta.state)return {...summary,status:meta.state==='failed'?'failed':'pending',stage:meta.stage,
      ...(meta.state==='failed'&&{message:await object.text()})};
    const response=new Response(object.body,{headers:{'content-type':'image/webp','content-length':String(object.size),
      'x-map-art-duration-ms':meta.durationMs||'','x-map-art-first-frame-ms':meta.firstFrameMs||''}});
    const image=await readyImage(response,claim.startedAt);
    const cached=await bucket.get(path+'.terrain-v5');
    let verification={status:'missing'};
    if(cached){
      verification=meta.attempt&&cached.customMetadata?.attempt===meta.attempt?
        storedReviewProgress(cached.customMetadata):{status:'unavailable'};
      if(meta.attempt&&cached.customMetadata?.state==='ready'&&cached.customMetadata.attempt===meta.attempt){
        let data;try{data=JSON.parse(await cached.text());}catch{}
        if(data&&validLayoutReview(data.layoutReview)&&validPhotoReview(data.photoReview)&&['orthographic','directional'].includes(data.projection))
          verification={status:'ready',layoutReview:data.layoutReview,photoReview:data.photoReview,projection:data.projection};
      }
    }
    return {...image,...summary,verification};
  }
  return {...photoProbeIdentity,status:'missing'};
}
