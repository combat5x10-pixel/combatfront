// One fictional fixture, physically separate from every player's artwork.
const uid='smoke-fixture';
const key='8cca342732a7e57a8ef98006a92d62c802417432061a9b60b96501b4dc56bc5a';
const attempt='62ded982-b4cc-4dff-9db1-479a5d9c13d0';
const generatorPath='workshop-art/v1/'+uid+'/'+key;
const smokePath='workshop-smoke/v1/direct-edit/landscape-photo-v5/'+key;
const json=(status,error,headers={})=>Response.json({error},{status,headers:{'cache-control':'no-store',...headers}});

async function authorized(secret,authorization,now) {
  const expiry=typeof secret==='string' && /^(\d{10})\.[A-Za-z0-9_-]{43,128}$/.exec(secret);
  if(!expiry || Number(expiry[1])<=now || Number(expiry[1])>now+3600)return false;
  const candidate=/^Bearer (\d{10}\.[A-Za-z0-9_-]{43,128})$/.exec(authorization||'')?.[1];
  if(!candidate)return false;
  const bytes=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',bytes.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  const signature=await crypto.subtle.sign('HMAC',key,bytes.encode(secret));
  return crypto.subtle.verify('HMAC',key,signature,bytes.encode(candidate));
}
function isolatedBucket(bucket) {
  function scoped(path) {
    if(path===generatorPath)return smokePath;
    if(path===generatorPath+'.blueprint-v5')return smokePath+'.blueprint-v5';
    if(path===generatorPath+'.'+attempt+'.preview1')return smokePath+'.preview1';
    throw Error('Invalid fixture object');
  }
  return {
    get:async path=>{
      const object=await bucket.get(scoped(path));
      // inspectExistingMapArt uses object.key when checking a stale lease.
      if(!object)return null;
      return {key:path,etag:object.etag,size:object.size,body:object.body,httpMetadata:object.httpMetadata,customMetadata:object.customMetadata,text:()=>object.text()};
    },
    put:(path,...args)=>bucket.put(scoped(path),...args),
  };
}
export async function handleMapGenerationSmoke(request,env,{loadArt,loadFixture,loadRooms,loadRoomSmoke},now=Math.floor(Date.now()/1000)) {
  const url=new URL(request.url);
  if(url.protocol!=='https:' || !await authorized(env.MAP_ART_SMOKE_TOKEN,request.headers.get('authorization'),now))return json(404,'Not found');
  if(request.headers.has('origin') && request.headers.get('origin')!==url.origin || request.headers.get('sec-fetch-site')==='cross-site')return json(403,'Invalid origin');
  if(!['GET','POST'].includes(request.method))return json(405,'Unsupported method',{allow:'GET, POST'});
  if(url.search || Number(request.headers.get('content-length')||0)!==0)return json(400,'This check accepts no input');
  // The hosting proxy forwards an empty POST as an open body stream.
  if(request.body){
    const reader=request.body.getReader();
    try{
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        if(value.byteLength){await reader.cancel();return json(400,'This check accepts no input');}
      }
    }finally{reader.releaseLock();}
  }
  if(!env.REPLAYS)return json(503,'Storage unavailable');
  try {
    if(url.pathname==='/api/workshop-smoke/online'){
      if(request.method!=='POST')return json(405,'Use POST',{allow:'POST'});
      const [{handleWorkshopRoom},{runRoomSmoke}]=await Promise.all([loadRooms(),loadRoomSmoke()]);
      return runRoomSmoke(env,handleWorkshopRoom,smokePath);
    }
    const scopedEnv={OPENAI_API_KEY:env.OPENAI_API_KEY,REPLAYS:isolatedBucket(env.REPLAYS)};
    const art=await loadArt();
    const client=request.headers.get('user-agent')==='kombat-map-check/1.0'?'kombat-map-check':'other';
    if(url.pathname==='/api/workshop-smoke/map-review'){
      if(request.method!=='POST')return json(405,'Use POST',{allow:'POST'});
      const fixture=await env.REPLAYS.get(smokePath);
      if(!fixture || fixture.customMetadata?.state)return json(404,'Saved fixture not available');
      return await art.reviewStoredArtwork(env,smokePath,fixture);
    }
    const response=request.method==='GET'
      ?await art.inspectExistingMapArt(scopedEnv,await scopedEnv.REPLAYS.get(generatorPath))
      :await art.generateDirectMapArt(scopedEnv,uid,key,await loadFixture(),{attempt});
    console.info('map_art_smoke',request.method,client,response.status);
    return response;
  } catch {
    console.warn('map_art_smoke_unavailable',request.method);
    return json(503,'Direct edit verification unavailable');
  }
}
