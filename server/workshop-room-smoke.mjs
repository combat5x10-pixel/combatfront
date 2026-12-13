// Called only by the expiring, authenticated fixture route. The operation accepts no
// external identifiers, commands, images, or user accounts.
const host = 'workshop-fixture:host';
const guest = 'workshop-fixture:guest';
const artKey = '8cca342732a7e57a8ef98006a92d62c802417432061a9b60b96501b4dc56bc5a';
const mapId = 'workshop-map-' + artKey;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function check(test, name) { if (!test) throw Error(name); }

async function imageReceipt(response) {
  check(response.headers.get('content-type') === 'image/webp','art-format');
  const bytes = await response.arrayBuffer();
  check(bytes.byteLength >= 30 && bytes.byteLength <= 15_000_000,'art-size');
  const head = new DataView(bytes);
  check(head.getUint32(0) === 0x52494646 && head.getUint32(8) === 0x57454250 && head.getUint32(4,true) + 8 === bytes.byteLength,'art-header');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return {bytes:bytes.byteLength,sha256:Array.from(hash, x=>x.toString(16).padStart(2,'0')).join('')};
}

export async function runRoomSmoke(env, handler, fixturePath) {
  const runId = crypto.randomUUID();
  const media = env.REPLAYS, db = env.DB;
  const scratch = 'workshop-smoke/v1/room-test/' + runId;
  const reference = 'workshop-art/v1/' + encodeURIComponent(host) + '/' + artKey;
  let written = false, roomCode, stage = 'fixture';
  function location(path) {
    if (path === reference) return fixturePath;
    check(/^workshop-room-art\/v1\/workshop-map-[0-9a-f]{64}$/.test(path),'fixture-object-path');
    return scratch;
  }
  const bucket = {
    get:path=>media.get(location(path)),
    head:path=>media.head(location(path)),
    put:async(path, body, options)=>{
      check(location(path) === scratch,'fixture-write-path');
      written=true;
      return media.put(scratch, body, options);
    },
  };
  // Synthetic waiting rooms are outside the public directory and join window.
  const clock = Date.now() - 86_400_000;
  async function request(user, route, body, expect=200) {
    stage=route.split('/').at(-1);
    const init={method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+user,'content-type':'application/json'}};
    if(body!==undefined)init.body=JSON.stringify(body);
    const reply=await handler(new Request('https://fixture.invalid/api/workshop-rooms/'+route,init),{DB:db,REPLAYS:bucket},{
      now:()=>clock,
      identify:async identity=>{
        check(identity === host || identity === guest,'fixture-identity');
        return identity;
      },
    });
    check(reply.status===expect,stage+'-http-'+reply.status);
    return reply;
  }
  const json=async(...args)=>(await request(...args)).json();
  const cells=Array.from({length:200},()=>({}));
  cells[65]={feature:'lake',overrides:{layers:{passable:false,water:'pond'}}};
  cells[85]={infrastructure:'road',overrides:{layers:{passable:true}}};
  const recipe={schema:1,seed:143,baseId:'steppe',cells};
  const scenario={version:1,mapId,placements:[{side:'blue',cell:43,troops:8},{side:'red',cell:51,troops:3}],
    reserves:{blue:17,red:5},objective:'timed',timeLimitSeconds:60};
  try {
    const original=await media.get(fixturePath);
    check(original && !original.customMetadata?.state,'missing-saved-fixture');
    const ref=await imageReceipt(new Response(original.body,{headers:{'content-type':original.httpMetadata?.contentType||''}}));
    const offered=await json(host,'create',{requestId:runId,nickname:'Test host',name:'Test terrain',mapId,mapRevision:3,artKey,recipe,scenario});
    roomCode=offered.code;
    const config=offered.room.config;
    check(config.mapId!==mapId && same(config.scenario,{...scenario,mapId:config.mapId}),'immutable-scenario');
    const prejoin=await json(guest,roomCode+'/offer');
    check(same(prejoin.scenario,config.scenario),'offer');
    const denied=await request(guest,roomCode+'/art',undefined,403);await denied.body?.cancel();
    const joined=await json(guest,roomCode+'/join',{nickname:'Test guest'});
    check(joined.status==='playing' && same(joined.config,config),'join');
    for(const user of [host,guest]) {
      const board=await json(user,roomCode+'/recipe');
      check(same(board.recipe,recipe),'grid');
      const art=await imageReceipt(await request(user,roomCode+'/art'));
      check(same(art,ref),'art-digest');
    }
    const side=config.hostSide==='blue'?'red':'blue',cell=scenario.placements.find(p=>p.side===side).cell;
    const command={side,type:'deploy',payload:{fromX:cell%10,fromY:Math.floor(cell/10),toX:cell%10+1,toY:Math.floor(cell/10),percentage:50},
      sideSeq:1,issuedTick:1,protocolRevision:config.protocolRevision,timestamp:clock};
    const seq=await json(guest,roomCode+'/moves',command);
    check(await json(guest,roomCode+'/moves',command)===seq,'command-retry');
    const moves=await json(host,roomCode+'/moves?after=0');
    check(moves.length===1 && moves[0].id===seq && moves[0].side===side && same(moves[0].payload,command.payload),'command');
    const tick=60_000/config.tickMs;
    const summary={authoritative:true,mapId:config.mapId,durationSeconds:60,blueLosses:0,redLosses:0,
      blueNickname:joined.players.blue.nickname,redNickname:joined.players.red.nickname,replayAvailable:false};
    const result=await json(host,roomCode+'/finish',{winner:'blue',reason:'time-limit',tick,summary});
    for(const user of [host,guest]) {
      const after=await json(user,roomCode+'/room');
      check(after.status==='finished' && same(after.result,result) && same(after.config,config),'reconnect');
    }
    return Response.json({status:'ready',participants:2,cells:cells.length,imageBytes:ref.bytes,sha256:ref.sha256,
      sameArtwork:true,sameGrid:true,commandCount:moves.length,objective:scenario.objective,reserves:scenario.reserves,
      finishReason:result.reason,restoredPeers:2},{headers:{'cache-control':'no-store'}});
  } catch(error) {
    console.warn('workshop_room_verification_failed',stage);
    const message=String(error.message);
    return Response.json({status:'failed',stage,detail:/^[a-z0-9-]{1,45}$/.test(message)?message:'fixture operation failed'},
      {status:502,headers:{'cache-control':'no-store'}});
  } finally {
    if(roomCode)await db.prepare('DELETE FROM workshop_rooms WHERE code=? AND owner=? AND request_id=?').bind(roomCode,host,runId).run();
    if(written)await media.delete(scratch);
  }
}
