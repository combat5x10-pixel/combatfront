import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {handleBrigadeRequest,validBrigadeSnapshot} from '../server/brigade.mjs'
import {BrigadeScene} from '../src/scenes/BrigadeScene'
import {auth} from '../src/firebase/config'
import {tickBrigade,createBrigade} from '../src/game/brigade/model'
import {recordingSnapshot,publishReplayBlocks,restoreNetworkRecording} from '../src/game/brigade/replay-network'
import {compactBrigadeSnapshot,restoreBrigadeSnapshot} from '../src/game/brigade/snapshot'
import {brigadeApi,type BrigadeRoom} from '../src/game/brigade/network'
import {COMMANDERS,emptyAcademy,operationalAcademy} from '../src/game/academy/domain'
import {defaultTactic} from '../src/game/tactics/domain'

function fixture(beforeReplay?:()=>Promise<void>){
 const sql=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+file,'utf8'))
 const statement=(query:string,values:any[]=[]):any=>({bind:(...args:any[])=>statement(query,args),
  async first(){return sql.prepare(query).get(...values)},async all(){return {results:sql.prepare(query).all(...values)}},
  async run(){return {meta:sql.prepare(query).run(...values)}}})
 const DB={prepare:statement,async batch(statements:any[]){sql.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}}
 const blobs=new Map<string,string>(),REPLAYS={async put(key:string,value:string){await beforeReplay?.();blobs.set(key,value)},async get(key:string){const raw=blobs.get(key);return raw?{json:async()=>JSON.parse(raw)}:null}}
 // A developed account has plans for multiple commanders and maps. This is
 // actual operational data, copied by the old client into both configs.
 const academy=operationalAcademy(emptyAcademy())
 academy.tacticalPlans=COMMANDERS.flatMap(c=>['any',...Array.from({length:9},(_,i)=>'brigade-'+i)].flatMap(map=>['battalion','brigade'].map(mode=>defaultTactic(c.id,mode as 'brigade'|'battalion',map))))
 const route=(request:Request)=>handleBrigadeRequest(request,{DB,REPLAYS},{verifyPlayer:async(token:string)=>({uid:token}),academyOperational:async()=>academy})
 const call=async(path:string,user:string,body?:unknown,forces=false,speed:boolean|2=false,tactical=false)=>{
  const response=await route(new Request('https://game.test/api/brigade/'+path,{method:body===undefined?'GET':'POST',
   headers:{...(forces?{'x-combat-brigade-forces':'1'}:{}),...(speed?{'x-combat-brigade-speed':speed===2?'2':'1'}:{}),...(tactical?{'x-combat-tactical-rules':'1'}:{}),authorization:'Bearer '+user,'x-combat-terrain-rules':'2','x-combat-reserve-intake':'1','x-combat-artillery-mobility':'1'},body:body===undefined?undefined:JSON.stringify(body)}))
  return {status:response.status,data:await response.json()}
 }
 return {sql,route,call}
}

for(const hostSide of ['blue','red'] as const)test(`${hostSide} host and guest start nine districts with developed accounts, publish orders and restore the same checkpoint`,async t=>{
 const {sql,route,call}=fixture();t.after(()=>sql.close())
 const originalFetch=globalThis.fetch,originalUser=auth.currentUser
 t.after(()=>{globalThis.fetch=originalFetch;Object.assign(auth,{currentUser:originalUser})})
 const host='online-start-host',guest='online-start-guest',guestSide=hostSide==='blue'?'red':'blue'
 const created=await call('create',host,{count:9,difficulty:'exam',officers:'people',seat:{side:hostSide,sector:-1}})
 assert.equal(created.status,200);const code=created.data.code
 assert.equal((await call(code+'/join',guest,{side:guestSide,sector:4})).status,200)
 assert.equal((await call(code+'/start',host,{})).status,200)
 const use=(user:string)=>Object.assign(auth,{currentUser:{uid:user,getIdToken:async()=>user}})
 const syncSizes:number[]=[],statuses:number[]=[]
 globalThis.fetch=async(input:any,options:any)=>{
  const request=new Request(new URL(String(input),'https://game.test'),options)
  if(request.url.endsWith('/sync'))syncSizes.push(Buffer.byteLength(String(options.body)))
  const response=await route(request);statuses.push(response.status);return response
 }
 const scene=()=>{
  const s=new BrigadeScene() as any
  Object.assign(s,{data:{code,offline:false},abort:new AbortController(),root:{querySelector:()=>({textContent:''})},layout:'waiting'})
  s.renderBattle=()=>{s.layout='battle'};s.message=(message:string)=>{throw Error(message)}
  return s
 }
 const leading=scene(),joining=scene()
 use(host);await leading.poll()
 use(guest);await joining.poll();assert.equal(joining.state,null)
 const initial={...leading.state,recording:recordingSnapshot(leading.state.recording)}
 assert.ok(Buffer.byteLength(JSON.stringify({snapshot:initial,version:0,ack:0}))>800000,'regression must reproduce the published request limit')
 use(host);await leading.publish();await leading.replayPublishing
 assert.equal(leading.version,1);assert.ok(syncSizes[0]<100000)
 use(guest);await joining.poll()
 assert.equal(joining.layout,'battle');assert.equal(joining.state.sectors.length,9)
 assert.deepEqual(joining.state.config,leading.state.config)
 assert.deepEqual(joining.state.recording.config,leading.state.recording.config)
 assert.equal((await call(code+'/command',guest,{requestId:'guest-order-001',command:{type:'signal',sector:4,level:'critical'}})).status,200)
 use(host);await leading.poll();assert.equal(leading.state.sectors[4].signals[guestSide],'critical')
 for(let i=0;i<80;i++)tickBrigade(leading.state,.05,new Set([guestSide+':4']),[guestSide])
 await leading.publish();await leading.replayPublishing
 use(guest);await joining.poll()
 assert.equal(joining.state.tick,80);assert.equal(joining.state.sectors[4].signals[guestSide],'critical')
 assert.deepEqual(joining.state.sectors,JSON.parse(JSON.stringify(leading.state.sectors)))
 const reconnected=scene();use(host);await reconnected.poll()
 assert.equal(reconnected.state.tick,80);assert.equal(reconnected.ack,leading.ack)
 const fullFrames=(frames:any[])=>{let channels:any;return frames.map(frame=>({...frame,supplyChannels:channels=frame.supplyChannels??channels}))}
 assert.deepEqual(fullFrames(reconnected.state.recording.frames),JSON.parse(JSON.stringify(fullFrames(leading.state.recording.frames))))
 // v144 clients can send their full checkpoint during a rolling publication.
 const legacy={...leading.state,recording:recordingSnapshot(leading.state.recording)}
 const saved=await call(code+'/sync',host,{snapshot:legacy,version:2,ack:leading.ack})
 assert.equal(saved.status,200)
 const legacyRead=await call(code+'?version=-1',guest)
 assert.deepEqual(legacyRead.data.snapshot,JSON.parse(JSON.stringify(legacy)))
 const stale=await call(code+'/sync',host,{snapshot:legacy,version:2,ack:leading.ack})
 assert.equal(stale.status,409);assert.equal((await call(code,guest)).data.version,3)
 const oversized=await call(code+'/sync',host,{snapshot:{...legacy,notices:[{text:'x'.repeat(1800000)}]},version:3,ack:leading.ack})
 assert.equal(oversized.status,413);assert.equal((await call(code,guest)).data.version,3,'rejected checkpoint must leave the previous save intact')
 // Restored hosts continue from identical controls, timers and AI memory.
 const continued=restoreBrigadeSnapshot(JSON.parse(JSON.stringify(compactBrigadeSnapshot(legacy))),legacy.config)!
 tickBrigade(continued,.05,new Set([guestSide+':4']),[guestSide]);tickBrigade(legacy,.05,new Set([guestSide+':4']),[guestSide])
 assert.deepEqual(JSON.parse(JSON.stringify({...continued,recording:undefined})),JSON.parse(JSON.stringify({...legacy,recording:undefined})))
 assert.equal((await call(code+'/sync',guest,{snapshot:compactBrigadeSnapshot(legacy),version:3,ack:0})).status,403)
 assert.ok(statuses.every(status=>status===200));assert.ok(syncSizes.every(size=>size<800000))
 t.diagnostic(JSON.stringify({legacyBytes:Buffer.byteLength(JSON.stringify(initial)),syncBytes:syncSizes,restoredTick:reconnected.state.tick}))
})

test('snapshot references preserve distinct historical replay configs and reject malformed references',()=>{
 const config:any={count:9,seed:51,difficulty:'exam',officers:'people',briefings:{blue:{name:'Начальный приказ'}}}
 const snapshot:any={config,recording:{config:{...config,seed:50},frames:[]},sectors:[]}
 const wire=JSON.parse(JSON.stringify(compactBrigadeSnapshot(snapshot)))
 assert.deepEqual(restoreBrigadeSnapshot(wire,config),snapshot)
 assert.deepEqual(restoreBrigadeSnapshot(snapshot,config),snapshot)
 assert.notEqual(restoreBrigadeSnapshot(wire,config)!.config,config)
 assert.equal(validBrigadeSnapshot(restoreBrigadeSnapshot({...wire,config:{roomConfig:1,seed:55}},config),config),false)
})

test('slow or failing replay storage does not block live ticks or discard reconnect history',async t=>{
 let release!:()=>void,gate=new Promise<void>(resolve=>{release=resolve}),rejectArchive=false
 const {sql,route,call}=fixture(async()=>{await gate;if(rejectArchive)throw Error('Archive offline')})
 const originalFetch=globalThis.fetch,originalUser=auth.currentUser
 t.after(()=>{globalThis.fetch=originalFetch;Object.assign(auth,{currentUser:originalUser});sql.close()})
 const host='slow-replay-host',guest='slow-replay-guest'
 const created=await call('create',host,{count:9,difficulty:'exam',officers:'people',seat:{side:'blue',sector:-1}}),code=created.data.code
 assert.equal((await call(code+'/join',guest,{side:'red',sector:4})).status,200)
 assert.equal((await call(code+'/start',host,{})).status,200)
 Object.assign(auth,{currentUser:{uid:host,getIdToken:async()=>host}})
 let syncCalls=0,replayCalls=0,archiveStarted!:()=>void
 const archiveStart=new Promise<void>(resolve=>{archiveStarted=resolve})
 globalThis.fetch=async(input:any,options:any)=>{
  const request=new Request(new URL(String(input),'https://game.test'),options)
  if(request.method==='POST'&&request.url.endsWith('/sync'))syncCalls++
  if(request.method==='POST'&&request.url.endsWith('/replay')){replayCalls++;archiveStarted()}
  return route(request)!
 }
 const makeScene=()=>{
  const scene=new BrigadeScene() as any
  Object.assign(scene,{data:{code,offline:false},abort:new AbortController(),root:{querySelector:()=>({textContent:''})},layout:'waiting'})
  scene.renderBattle=()=>{scene.layout='battle'};scene.message=()=>{}
  return scene
 }
 const leading=makeScene();await leading.poll()
 const advance=()=>{for(let i=0;i<20;i++)tickBrigade(leading.state,.05,new Set(['red:4']),['red'])}
 advance();await leading.publish()
 assert.equal(syncCalls,1,'live state must publish while the archive promise is unresolved')
 await archiveStart
 assert.equal(replayCalls,1)
 advance();await leading.publish()
 assert.equal(syncCalls,2);assert.equal(replayCalls,1,'only one archive upload may be in flight')
 const rejoined=makeScene();await rejoined.poll()
 assert.equal(rejoined.state.tick,40)
 assert.deepEqual(rejoined.state.recording.frames,JSON.parse(JSON.stringify(leading.state.recording.frames)))
 assert.deepEqual(rejoined.state.recording.events,JSON.parse(JSON.stringify(leading.state.recording.events)))
 assert.equal(leading.syncConflict,false)
 release();await leading.replayPublishing
 // A failed archive is retried without resetting the live host/version.
 rejectArchive=true;advance();await leading.publish()
 await leading.replayPublishing?.catch(()=>{})
 assert.equal(leading.syncConflict,false);assert.equal(leading.version,3)
 const afterFailure=makeScene();await afterFailure.poll()
 assert.equal(afterFailure.state.tick,60)
 const expand=(frames:any[])=>{let channels:any;return frames.map(f=>({...f,supplyChannels:channels=f.supplyChannels??channels}))}
 assert.deepEqual(expand(afterFailure.state.recording.frames),JSON.parse(JSON.stringify(expand(leading.state.recording.frames))))
 rejectArchive=false
 // Completion of an upload from a discarded host state cannot acknowledge
 // the new state's history, and must release the single-flight slot.
 gate=new Promise<void>(resolve=>{release=resolve})
 const old=leading.state,oldJob=leading.publishRecording()
 leading.state=structuredClone(old)
 release();await oldJob
 assert.equal(leading.replayPublishing,null)
 assert.deepEqual(leading.state.recording,old.recording)
 // The final archive is mandatory before publishing the terminal snapshot.
 advance();leading.state.winner='blue'
 gate=new Promise<void>(resolve=>{release=resolve})
 const final=leading.publish()
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(syncCalls,3,'terminal checkpoint must wait for its full archive')
 release();await final
 const room=await call(code+'?version=-1',guest)
 assert.equal(room.data.status,'finished');assert.equal(room.data.snapshot.tick,80)
 assert.equal(leading.lastPublishedTick,80);assert.equal(leading.syncConflict,false)
 t.diagnostic(JSON.stringify({liveCheckpointsWhileArchiveBlocked:2,maxConcurrentArchives:1,reconnectedTicks:[40,60],terminalTick:80}))
})

test('oversized pending replay waits for storage without rewinding authoritative state',async t=>{
 let release!:()=>void
 const gate=new Promise<void>(resolve=>{release=resolve}),{sql,route,call}=fixture(()=>gate)
 const originalFetch=globalThis.fetch,originalUser=auth.currentUser
 t.after(()=>{globalThis.fetch=originalFetch;Object.assign(auth,{currentUser:originalUser});sql.close()})
 const host='replay-budget-host',created=await call('create',host,{count:9,difficulty:'exam',officers:'people',seat:{side:'blue',sector:-1}}),code=created.data.code
 await call(code+'/start',host,{})
 Object.assign(auth,{currentUser:{uid:host,getIdToken:async()=>host}})
 let syncCalls=0
 globalThis.fetch=async(input:any,options:any)=>{
  const request=new Request(new URL(String(input),'https://game.test'),options)
  if(request.url.endsWith('/sync'))syncCalls++
  return route(request)!
 }
 const scene=new BrigadeScene() as any
 Object.assign(scene,{data:{code,offline:false},abort:new AbortController(),root:{querySelector:()=>({textContent:''})},layout:'waiting'})
 scene.renderBattle=()=>{scene.layout='battle'};scene.message=()=>{}
 await scene.poll()
 const state=scene.state
 // Many individually valid-size frames create an oversized accumulated tail.
 state.recording.frames=Array.from({length:30},(_,i)=>({...state.recording.frames[0],seconds:i/10,convoyInfo:{padding:String(i)+'x'.repeat(70000)}}))
 await scene.publish()
 assert.equal(syncCalls,0);assert.equal(scene.state,state);assert.equal(scene.syncConflict,false)
 assert.equal(scene.version,0);assert.equal(scene.ack,0)
 release();await scene.replayPublishing
 assert.ok(state.recording.replayBlocks.length>0)
 await scene.publish();await scene.replayPublishing
 assert.equal(syncCalls,1);assert.equal(scene.version,1);assert.equal(scene.syncConflict,false)
})

test('room freezes starting forces through start, snapshots and reconnect; old clients retain default games',async t=>{
 const {call,sql}=fixture();t.after(()=>sql.close())
 const host='forces-host',guest='forces-guest',base={count:9,difficulty:'basic',officers:'people'}
 for(const invalid of [{startingSectorTroops:201},{startingReserve:1200},{startingReserve:'1500'}]){
  assert.equal((await call('create',host,{...base,...invalid},true)).status,400)
 }
 const request={...base,startingSectorTroops:300,startingReserve:1500}
 assert.equal((await call('create',host,request)).status,409)
 const created=await call('create',host,request,true);assert.equal(created.status,200)
 const code=created.data.code
 assert.equal((await call(code+'/join',guest,{side:'red',sector:-1})).status,409)
 assert.equal((await call(code+'/join',guest,{side:'red',sector:-1},true)).status,200)
 assert.equal((await call(code+'/start',host,{},true)).status,200)
 const {config}= (await call(code,host,undefined,true)).data
 const state=createBrigade(config,true)
 assert.equal(state.sectors[8].game.redBases[0].troops,75);assert.equal(state.reserve.red[4],1500)
 assert.ok(validBrigadeSnapshot(state,config))
 assert.equal(validBrigadeSnapshot({...state,config:{...config,startingReserve:500}},config),false)
 assert.equal((await call(code+'/sync',host,{snapshot:compactBrigadeSnapshot({...state,recording:recordingSnapshot(state.recording,true)}),version:0,ack:0},true)).status,200)
 const saved=(await call(code,guest,undefined,true)).data
 assert.equal(saved.snapshot.config.startingSectorTroops,300);assert.equal(saved.snapshot.reserve.blue[4],1500)
 const defaults=await call('create',host,{...base,startingSectorTroops:100,startingReserve:500})
 assert.equal(defaults.status,200);assert.equal((await call(defaults.data.code,guest)).status,200)
})

test('room speed rejects malformed values and preserves default games for older clients',async t=>{
 const {call,sql}=fixture();t.after(()=>sql.close())
 const host='speed-default-host',base={count:9,difficulty:'basic',officers:'people'}
 for(const gameSpeed of [0,-1,.25,2,'0.5',null,[],{}]){
  assert.equal((await call('create',host,{...base,gameSpeed},false,true)).status,400,`invalid speed ${JSON.stringify(gameSpeed)}`)
 }
 for(const gameSpeed of [.75,.5])for(const speed of [false,true] as const)assert.equal((await call('create',host,{...base,gameSpeed},false,speed)).status,409)
 for(const speedRules of [0,1,3,'2',null])assert.equal((await call('create',host,{...base,gameSpeed:.5,speedRules},false,2)).status,400)
 for(const settings of [{},{gameSpeed:1}]){
  const created=await call('create',host,{...base,...settings});assert.equal(created.status,200)
  const {config}=(await call(created.data.code,host)).data
  assert.equal(Object.hasOwn(config,'gameSpeed'),false,'1× retains the legacy config shape')
  assert.equal(Object.hasOwn(config,'speedRules'),false)
  const state=createBrigade(config,true)
  assert.ok(validBrigadeSnapshot(state,config))
  assert.ok(validBrigadeSnapshot({...state,config:{...config,gameSpeed:1}},config))
  assert.ok(validBrigadeSnapshot({...state,recording:{...state.recording,config:{...config,gameSpeed:1}}},config))
  assert.equal(validBrigadeSnapshot({...state,config:{...config,gameSpeed:.5}},config),false)
  assert.equal(validBrigadeSnapshot({...state,config:{...config,gameSpeed:null}},config),false)
  assert.equal(validBrigadeSnapshot({...state,recording:{...state.recording,config:{...config,gameSpeed:null}}},config),false)
  tickBrigade(state,.05)
  assert.equal(state.time,.05,'old saved configurations keep the original clock')
 }
})

for(const gameSpeed of [.75,.5] as const)test(`a ${gameSpeed}× room freezes speed through checkpoints, cached config and host reconnect`,async t=>{
 const {call,sql,route}=fixture(),host='slow-host',guest='slow-guest'
 const originalFetch=globalThis.fetch,originalUser=auth.currentUser
 t.after(()=>{globalThis.fetch=originalFetch;Object.assign(auth,{currentUser:originalUser});sql.close()})
 const use=(uid:string)=>Object.assign(auth,{currentUser:{uid,getIdToken:async()=>uid}})
 globalThis.fetch=async(path:any,options:any)=>{
  const request=new Request(new URL(String(path),'https://game.test'),options)
  assert.equal(request.headers.get('x-combat-brigade-speed'),'2','the actual client must advertise compatible simulation')
  return route(request)!
 }
 use(host)
 const {code}=await brigadeApi<{code:string}>('create',{count:9,difficulty:'basic',officers:'people',gameSpeed})
 assert.equal((await call(code,host,undefined,false,false,true)).status,409,'cached clients cannot poll slow rooms')
 assert.equal((await call(code+'/join',guest,{side:'red',sector:4},false,false,true)).status,409)
 assert.equal((await call(code+'/start',host,{},false,false,true)).status,409)
 assert.equal((await call(code,host,undefined,false,true,true)).status,409,'v200 clients cannot use the revised shell flight')
 use(guest);await brigadeApi(code+'/join',{side:'red',sector:4})
 use(host);await brigadeApi(code+'/start',{})
 const room=await brigadeApi<BrigadeRoom>(code)
 assert.equal(room.config.gameSpeed,gameSpeed);assert.equal(room.config.speedRules,2)
 const state=createBrigade(room.config,true)
 for(let i=0;i<8;i++)tickBrigade(state,.05)
 assert.ok(Math.abs(state.time-.4*gameSpeed)<1e-10)
 assert.ok(validBrigadeSnapshot(state,room.config))
 for(const altered of [undefined,1,gameSpeed===.5?.75:.5,0,'0.5',null]){
  const snapshot={...state,config:{...state.config,gameSpeed:altered}}
  assert.equal(validBrigadeSnapshot(snapshot,room.config),false)
  await assert.rejects(brigadeApi(code+'/sync',{snapshot,version:0,ack:0}),/Неверное состояние боя/)
  const replayMismatch={...state,recording:{...state.recording!,config:{...state.recording!.config,gameSpeed:altered}}}
  assert.equal(validBrigadeSnapshot(replayMismatch,room.config),false)
  // The main config becomes a room reference; the differing replay config
  // remains explicit and must still be checked after packed-frame restoration.
  const packed=compactBrigadeSnapshot(replayMismatch as typeof state,state.config,true)
  await assert.rejects(brigadeApi(code+'/sync',{snapshot:packed,version:0,ack:0}),/Неверное состояние боя/)
 }
 for(const speedRules of [undefined,1,3,'2',null]){
  const changed={...state.config,speedRules}
  for(const snapshot of [{...state,config:changed},{...state,recording:{...state.recording!,config:changed}}]){
   assert.equal(validBrigadeSnapshot(snapshot,room.config),false)
   await assert.rejects(brigadeApi(code+'/sync',{snapshot:compactBrigadeSnapshot(snapshot as typeof state,state.config,true),version:0,ack:0}),/Неверное состояние боя/)
  }
 }
 const checkpoint=compactBrigadeSnapshot({...state,recording:recordingSnapshot(state.recording,true)},state.config,true)
 assert.equal((await call(code+'/sync',host,{snapshot:checkpoint,version:0,ack:0},false,false,true)).status,409)
 await brigadeApi(code+'/sync',{snapshot:checkpoint,version:0,ack:0})
 use(guest)
 const guestRoom=await brigadeApi<BrigadeRoom>(code+'?version=-1&snapshot=packed')
 assert.equal(guestRoom.config.gameSpeed,gameSpeed)
 assert.equal(guestRoom.configKey,room.configKey)
 const restored=restoreBrigadeSnapshot(guestRoom.snapshot,guestRoom.config)!
 assert.equal(restored.config.gameSpeed,gameSpeed);assert.equal(restored.recording!.config.gameSpeed,gameSpeed)
 assert.equal(restored.config.speedRules,2);assert.equal(restored.recording!.config.speedRules,2)
 const cached=await brigadeApi<BrigadeRoom>(`${code}?version=-1&snapshot=packed&configKey=${guestRoom.configKey}`)
 assert.equal(cached.config,null)
 assert.equal(restoreBrigadeSnapshot(cached.snapshot,guestRoom.config)!.config.gameSpeed,gameSpeed)
 const scene=new BrigadeScene() as any
 Object.assign(scene,{data:{code,offline:false},abort:new AbortController(),root:{querySelector:()=>({textContent:''})},layout:'waiting'})
 scene.renderBattle=()=>{scene.layout='battle'};scene.message=(message:string)=>{throw Error(message)}
 use(host);await scene.poll()
 assert.equal(scene.state.config.gameSpeed,gameSpeed);assert.equal(scene.state.time,state.time)
 tickBrigade(scene.state,.05);tickBrigade(state,.05)
 assert.deepEqual(JSON.parse(JSON.stringify({...scene.state,recording:undefined})),JSON.parse(JSON.stringify({...state,recording:undefined})))
})

for(const gameSpeed of [.5,.25] as const)test(`legacy ${gameSpeed}× rooms retain their original rules for old and revised clients`,async t=>{
 const {call,sql}=fixture();t.after(()=>sql.close())
 const host='legacy-speed-host',guest='legacy-speed-guest'
 const created=await call('create',host,{count:9,difficulty:'basic',officers:'people'})
 const code=created.data.code,waitingConfig={...(await call(code,host)).data.config,gameSpeed}
 sql.prepare('UPDATE brigade_rooms SET config=? WHERE code=?').run(JSON.stringify(waitingConfig),code)
 assert.equal((await call(code,host)).status,409)
 for(const capability of [true,2] as const){
  const room=await call(code,host,undefined,false,capability)
  assert.equal(room.status,200);assert.equal(room.data.config.gameSpeed,gameSpeed);assert.equal(room.data.config.speedRules,undefined)
 }
 assert.equal((await call(code+'/join',guest,{side:'red',sector:4},false,2)).status,200)
 assert.equal((await call(code+'/start',host,{},false,true)).status,200)
 const config=(await call(code,host,undefined,false,true)).data.config
 const state=createBrigade(config,true)
 tickBrigade(state,.05)
 assert.equal(state.time,.05*gameSpeed);assert.equal(state.config.speedRules,undefined)
 assert.ok(validBrigadeSnapshot(state,config))
 assert.equal(validBrigadeSnapshot({...state,config:{...config,speedRules:2}},config),false)
 assert.equal(validBrigadeSnapshot({...state,recording:{...state.recording,config:{...config,speedRules:2}}},config),false)
 const snapshot=compactBrigadeSnapshot(state,config,true)
 assert.equal((await call(code+'/sync',host,{snapshot,version:0,ack:0},false,true)).status,200)
 const recovered=(await call(code+'?version=-1&snapshot=packed',guest,undefined,false,2)).data
 const restored=restoreBrigadeSnapshot(recovered.snapshot,recovered.config)!
 assert.equal(restored.config.speedRules,undefined);assert.equal(restored.recording!.config.speedRules,undefined)
 tickBrigade(restored,.05);tickBrigade(state,.05)
 assert.deepEqual(JSON.parse(JSON.stringify(restored)),JSON.parse(JSON.stringify(state)))
})

test('a guest reconnecting after defeat receives the confirmed outcome and the complete replay',async t=>{
 const {call,sql,route}=fixture(),host='finish-host',guest='finish-guest'
 const oldFetch=globalThis.fetch,oldUser=auth.currentUser
 t.after(()=>{globalThis.fetch=oldFetch;Object.assign(auth,{currentUser:oldUser});sql.close()})
 const use=(uid:string)=>Object.assign(auth,{currentUser:{uid,getIdToken:async()=>uid}})
 globalThis.fetch=async(path:any,options:any)=>route(new Request(new URL(String(path),'https://game.test'),options))!
 const created=await call('create',host,{count:9,difficulty:'basic',officers:'people',seat:{side:'red',sector:-1},startingSectorTroops:300,startingReserve:1500},true)
 const code=created.data.code
 assert.equal((await call(code+'/join',guest,{side:'blue',sector:-1},true)).status,200)
 assert.equal((await call(code+'/start',host,{},true)).status,200)
 const {config}=(await call(code,host,undefined,true)).data,state=createBrigade(config,true)
 for(let i=0;i<45;i++)tickBrigade(state,.05)
 use(host);await publishReplayBlocks(code,state.recording!)
 state.sectors[3].game.blueArt.hp=0;tickBrigade(state,.05);assert.equal(state.winner,'red')
 await publishReplayBlocks(code,state.recording!)
 const sync=await call(code+'/sync',host,{snapshot:compactBrigadeSnapshot({...state,recording:recordingSnapshot(state.recording,true)}),version:0,ack:0},true)
 assert.equal(sync.status,200)
 use(guest);const finished=(await call(code,guest,undefined,true)).data
 assert.equal(finished.status,'finished');assert.equal(finished.snapshot.winner,'red')
 const recovered=await restoreNetworkRecording(code,finished.snapshot.recording)
 assert.equal(recovered.winner,'red');assert.deepEqual(recovered.lostSectors,[3])
 assert.deepEqual(recovered.frames.map(f=>f.seconds),state.recording!.frames.map(f=>f.seconds))
 assert.deepEqual(recovered.events.map(e=>e.id),state.recording!.events.map(e=>e.id))
})
