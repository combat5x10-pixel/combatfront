import {Worker} from 'node:worker_threads'
import {performance,monitorEventLoopDelay} from 'node:perf_hooks'
import {writeFileSync,mkdirSync,renameSync,appendFileSync} from 'node:fs'
import {FIXTURE,DEFAULT_SLO,Samples,assertStagingOrigin,positiveNumber,evaluateSlo,boundedMap,fingerprint} from './support.mjs'
declare const __CAPACITY_BUILD__:any
declare const __CAPACITY_SOURCE__:string
const BUILD=__CAPACITY_BUILD__
import {join,resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {cpus,totalmem} from 'node:os'
import {execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {fetch as httpFetch,EnvHttpProxyAgent} from 'undici'
import worker from './fixture-worker'
import {createBrigade,tickBrigade} from 'capacity-source/src/game/brigade/model'
import {recordingSnapshot} from 'capacity-source/src/game/brigade/replay-network'
import {compactBrigadeSnapshot} from 'capacity-source/src/game/brigade/snapshot'
import {createGameSnapshot} from 'capacity-source/src/core/mechanics/mechanic1/snapshot'
import {updateGameState} from 'capacity-source/src/core/mechanics/mechanic1/update'
import {createBotCtx,updateBot} from 'capacity-source/src/core/mechanics/mechanic1/bot'
import {initGameState} from 'capacity-source/src/core/mechanics/mechanic1/init'
const root=dirname(fileURLToPath(import.meta.url))
const source=__CAPACITY_SOURCE__
const flags=Object.fromEntries(process.argv.slice(2).map(s=>{const [k,...v]=s.replace(/^--/,'').split('=');return[k,v.join('=')||'true']}))
const config:any={wire:flags.wire??'legacy',targetLabel:flags.targetLabel??'candidate',expectedSourceHash:flags.expectedSourceHash??null,setupConcurrency:Number(flags.setupConcurrency??4),replayReadbackRooms:Number(flags.replayReadbackRooms??1),mode:flags.mode??'brigade',transport:flags.transport??'direct',rooms:Number(flags.rooms??1),playersPerRoom:Number(flags.players??2),durationSeconds:Number(flags.seconds??30),snapshotSeconds:Number(flags.snapshotSeconds??30),commandSeconds:Number(flags.commandSeconds??5),maxRps:Number(flags.maxRps??1000),timeoutMs:Number(flags.timeoutMs??12000),prefix:flags.prefix??Date.now().toString(36),dbDelayMs:Number(flags.dbDelayMs??0),database:flags.database??':memory:',out:resolve(flags.out??join(root,'result.json')),url:flags.url??'https://isolated-loadtest.invalid'}
if(!['direct','http'].includes(config.transport)||!['brigade','workshop','lobby'].includes(config.mode))throw Error('Invalid mode or transport')

if(!['legacy','packed'].includes(config.wire))throw Error('wire must be legacy or packed')
const snapshotFormat=config.wire==='packed'?'packed':'compact'
const wireSnapshot=(snapshot:any,roomConfig:any=snapshot.config)=>compactBrigadeSnapshot(snapshot,roomConfig,config.wire==='packed')
const target=new URL(config.url)
if(config.transport==='http')assertStagingOrigin(config.url)
for(const [field,min,max]of[['rooms',1,1000],['playersPerRoom',2,20],['durationSeconds',1,14400],['snapshotSeconds',0,120],['commandSeconds',1,60],['maxRps',.1,3000],['timeoutMs',100,60000],['setupConcurrency',1,8],['replayReadbackRooms',0,3]])positiveNumber(config[field],field,min,max)
for(const key of['rooms','playersPerRoom','setupConcurrency','replayReadbackRooms'])if(!Number.isInteger(config[key]))throw Error(key+' must be an integer')
const slo={...DEFAULT_SLO,...(flags.slo?JSON.parse(flags.slo):{})}
for(const key of Object.keys(DEFAULT_SLO))positiveNumber(slo[key],key,0,key.toLowerCase().includes('rate')?1:60000)
const stopRules={minimumSeconds:30,maxErrorRate:.05,maxErrors:20,maxSkippedRate:.5,consecutiveWindows:3}
let stopRequested=false;const cancellation=new AbortController();for(const signal of['SIGINT','SIGTERM'])process.on(signal,()=>{stopRequested=true;cancellation.abort()})
const atomicJson=(path:string,data:unknown)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path+'.tmp',JSON.stringify(data,null,2)+'\n');renameSync(path+'.tmp',path)}
if(flags.credentialsStdin&&process.stdin.isTTY){execFileSync('stty',['-echo'],{stdio:['inherit','ignore','ignore']});console.log('Ready for load-test credential JSON on stdin (input is hidden).')}
const credentials=flags.credentialsStdin?JSON.parse(await new Promise<string>(resolve=>{const lines=createInterface({input:process.stdin,terminal:false});lines.once('line',line=>{lines.close();resolve(line)})})):{}
const key=credentials.key??process.env.LOADTEST_KEY??(config.transport==='direct'?'isolated-local-test-only':null)
const rawBypass=credentials.bypass??process.env.SITES_SERVICE_TOKEN??process.env.SITES_BYPASS
const bypass=rawBypass?(rawBypass.startsWith('Bearer ')?rawBypass:'Bearer '+rawBypass):undefined
if(!key)throw Error('LOADTEST_KEY required securely through stdin or environment')
const proxyAgent=config.transport==='http'?new EnvHttpProxyAgent():undefined
const uid=(s:string)=>'loadtest-v193-'+config.prefix+'-'+s
const dbStats={operations:0,roundtrips:0,sqlMs:0},pendingDb=new Map(),background=new Set<Promise<unknown>>()
let sqlWorker:Worker|undefined,requestId=0
const dbCall=(item:any)=>new Promise((resolve,reject)=>{const id=++requestId;pendingDb.set(id,{resolve,reject});sqlWorker!.postMessage({...item,id})})
function statement(sql:string,values:any[]=[]):any{return {sql,values,bind:(...next:any[])=>statement(sql,next),first:()=>dbCall({sql,values,method:'first'}),all:()=>dbCall({sql,values,method:'all'}),run:()=>dbCall({sql,values,method:'run'})}}
const memoryR2=new Map<string,string>()
const env={LOADTEST_KEY:key,DB:{prepare:statement,batch:(rows:any[])=>dbCall({batch:rows.map(r=>({sql:r.sql,values:r.values,method:'run'}))})},REPLAYS:{put:async(k:string,v:string)=>{memoryR2.set(k,v)},get:async(k:string)=>memoryR2.has(k)?{json:async()=>JSON.parse(memoryR2.get(k)!)}:null,head:async(k:string)=>memoryR2.has(k)}}
if(config.transport==='direct'){
 globalThis.fetch=async()=>{throw Error('Direct load test forbids every network request')}
 sqlWorker=new Worker(join(root,'sqlite-worker.mjs'),{workerData:{database:config.database,migrations:join(source,'drizzle')}})
 await new Promise<void>((resolve,reject)=>{sqlWorker!.once('error',reject);sqlWorker!.once('message',m=>{if(!m.ready)reject(Error('SQLite startup failed'));else resolve()})})
 sqlWorker.on('message',m=>{if(m.ready)return;const p=pendingDb.get(m.id);pendingDb.delete(m.id);dbStats.roundtrips++;dbStats.operations+=m.sqlOperations??0;dbStats.sqlMs+=m.sqlMs??0;const reply=()=>m.error?p.reject(Error(m.error)):p.resolve(m.value);config.dbDelayMs?setTimeout(reply,config.dbDelayMs):reply()})
}
const headers=(user:string)=>({'authorization':'Bearer '+user,'x-loadtest-key':key,'x-combat-tactical-rules':'1','x-combat-terrain-rules':'2','x-combat-reserve-intake':'1','x-combat-artillery-mobility':'1','x-combat-brigade-forces':'1',...(bypass?{'OAI-Sites-Authorization':bypass}:{}),'content-type':'application/json','user-agent':'KOMBATCapacityAudit/193 (private-owner-staging)'})
const latency=new Samples(),endToEnd=new Samples(),queueDelay=new Samples(),serverMs=new Samples(),queryCounts=new Samples(),dbMs=new Samples(),dbSqlMs=new Samples(),dbExecMs=new Samples(),dbSqlSamples=new Samples(),dbExecSamples=new Samples()
const endpoints:Record<string,any>={},errors:any[]=[];let requestBytes=0,responseBytes=0,completed=0,failed=0,started=0,active=0,maxActive=0,measuring=false
async function call(path:string,user:string,body?:unknown,label='setup',planned=performance.now()){
 if(stopRequested)throw new DOMException('Capacity run cancelled','AbortError')
 const sent=performance.now(),payload=body===undefined?undefined:JSON.stringify(body),record=measuring
 if(record){started++;active++;maxActive=Math.max(active,maxActive);requestBytes+=payload?Buffer.byteLength(payload):0;queueDelay.push(sent-planned)}
 try{
  const request=new Request(config.url+path,{method:payload===undefined?'GET':'POST',headers:headers(user),body:payload,signal:AbortSignal.any([AbortSignal.timeout(config.timeoutMs),cancellation.signal])})
  const res=config.transport==='http'?await httpFetch(request.url,{method:request.method,headers:headers(user),body:payload,signal:request.signal,dispatcher:proxyAgent,redirect:'error'}):await worker.fetch(request,env,{waitUntil:(p:Promise<unknown>)=>{background.add(p);p.finally(()=>background.delete(p))}})
  const text=await res.text(),elapsed=performance.now()-sent
  if(record){
   completed++;latency.push(elapsed);endToEnd.push(performance.now()-planned);responseBytes+=Buffer.byteLength(text)
   const e=endpoints[label]??={requests:0,failed:0,latency:new Samples(),bytes:0,queries:new Samples()};e.requests++;e.latency.push(elapsed);e.bytes+=Buffer.byteLength(text)
   const timing=res.headers.get('server-timing')??'',app=Number(timing.match(/app;dur=([\d.]+)/)?.[1]),db=Number(timing.match(/db;dur=([\d.]+)/)?.[1]),q=Number(timing.match(/db-queries;desc="(\d+)"/)?.[1]);
   const sql=Number(timing.match(/db-sql;dur=([\d.]+)/)?.[1]),exec=Number(timing.match(/db-exec;dur=([\d.]+)/)?.[1]),sqlN=Number(timing.match(/sql-samples;desc="(\d+)"/)?.[1]),execN=Number(timing.match(/exec-samples;desc="(\d+)"/)?.[1]);if(Number.isFinite(sql))dbSqlMs.push(sql);if(Number.isFinite(exec))dbExecMs.push(exec);if(Number.isFinite(sqlN))dbSqlSamples.push(sqlN);if(Number.isFinite(execN))dbExecSamples.push(execN);
   if(Number.isFinite(app))serverMs.push(app);if(Number.isFinite(db))dbMs.push(db);if(Number.isFinite(q)){queryCounts.push(q);e.queries.push(q)}
   if(!res.ok){failed++;e.failed++;if(errors.length<10)errors.push({label,status:res.status,error:text.slice(0,200)})}
  }
  if(!res.ok)throw Object.assign(Error(label+' returned '+res.status+': '+text.slice(0,200)),{httpStatus:res.status})
  return text?JSON.parse(text):null
 }catch(error:any){if(!record)console.error(JSON.stringify({event:'setup-request-failed',endpoint:path.split('?')[0],method:payload===undefined?'GET':'POST',elapsedMs:performance.now()-sent,error:error.name,code:error.cause?.code??error.code,message:String(error.message).slice(0,200)}));if(record&&!error.httpStatus){failed++;const elapsed=performance.now()-sent;latency.push(elapsed);endToEnd.push(performance.now()-planned);const e=endpoints[label]??={requests:0,failed:0,latency:new Samples(),bytes:0,queries:new Samples()};e.requests++;e.failed++;e.latency.push(elapsed);e.timeouts=(e.timeouts??0)+(error.name==='TimeoutError'||error.name==='AbortError'?1:0);if(errors.length<10)errors.push({label,error:error.name+': '+error.message.slice(0,200)})}throw error}
 finally{if(record)active--}
}
try {
const health=await call('/__loadtest/health',uid('health'))
if(!health.isolated||health.fixture?.id!==FIXTURE.id||health.tables.length!==2)throw Error('Wrong pinned fixture identity or missing schema')
if(BUILD.sourceHash!==health.sourceHash)throw Error('Runner/source target mismatch; rebuild runner from the same game source')
if(config.expectedSourceHash&&health.sourceHash!==config.expectedSourceHash)throw Error('Wrong target sourceHash')
if(config.transport==='http'&&!config.expectedSourceHash)throw Error('HTTP requires --expectedSourceHash=<hash from private fixture build.json>')
console.log(JSON.stringify({event:'fixture-setup',mode:config.mode,rooms:config.rooms,transport:config.transport}))
const setupAt=performance.now(),rooms:any[]=[];let brigadeTemplate:any=null,brigadeTrajectory:any[]=[],workshopTrajectory:any[]=[]
const semanticErrors:any[]=[]
function semantic(ok:boolean,reason:string,room:string){if(!ok&&semanticErrors.length<30)semanticErrors.push({reason,room})}
async function setupRoom(i:number){
 if(stopRequested)throw new DOMException('Capacity setup cancelled','AbortError')
 const host=uid('room'+i+'-host'),guest=uid('room'+i+'-guest')
 if(config.mode==='brigade'||config.mode==='lobby'){
  const made=await call('/api/brigade/create',host,{count:9,difficulty:'exam',officers:'people',startingSectorTroops:300,startingReserve:1500,seat:{side:'blue',sector:-1},nickname:'Load host'})
  const code=made.code,members=[{uid:host,side:'blue',sector:-1},{uid:guest,side:'red',sector:-1}]
  await call('/__loadtest/fixture',host,{fixtureId:FIXTURE.id,mode:'brigade',code})
  await call('/api/brigade/'+code+'/join',guest,{side:'red',sector:-1,nickname:'Load guest'})
  for(let n=2;n<config.playersPerRoom;n++){const member={uid:uid('room'+i+'-p'+n),side:n%2?'red':'blue',sector:Math.floor((n-2)/2)};members.push(member);await call('/api/brigade/'+code+'/join',member.uid,{...member,nickname:'Load participant'})}
  if(config.mode==='brigade')await call('/api/brigade/'+code+'/start',host,{})
  const room=await call('/api/brigade/'+code+'?version=-1&snapshot='+snapshotFormat,host)
  if(!brigadeTemplate&&config.mode==='brigade'){
   brigadeTemplate=createBrigade(room.config,true)
   for(let n=0;n<Math.round(config.snapshotSeconds*20);n++)tickBrigade(brigadeTemplate,.05)
   if(brigadeTemplate.winner)throw Error('Fixture battle ended before requested sample age')
   for(let frame=0;frame<Math.ceil(Math.min(config.durationSeconds,FIXTURE.windowSeconds)/1.2)+3;frame++){
    if(brigadeTemplate.winner)throw Error('Representative brigade trajectory ended before timed window')
    brigadeTemplate.recording!.persistedThrough=Math.max(0,brigadeTemplate.time-1.2)
    brigadeTemplate.recording!.replayBlocks=[]
    const snapshot=structuredClone({...brigadeTemplate,recording:recordingSnapshot(brigadeTemplate.recording,true)})
    brigadeTrajectory.push(snapshot)
    for(let n=0;n<24;n++)tickBrigade(brigadeTemplate,.05)
   }
  }
  const snapshot=config.mode==='brigade'?structuredClone(brigadeTrajectory[0]):undefined
  if(snapshot){snapshot.config=room.config;if(snapshot.recording){snapshot.recording.config=room.config;snapshot.recording.persistedThrough=Math.max(0,snapshot.time-1.2);snapshot.recording.replayBlocks=[];snapshot.recording=recordingSnapshot(snapshot.recording,true)}}
  const record={code,host,guest,members,config:room.config,configKey:room.configKey,version:0,ack:0,snapshot,guestVersions:new Map(),commandSeq:0,replaySeq:0,snapshotSeq:0,replayBlocks:[],replayExpected:new Map(),submitted:new Map(),delivered:new Set()}
  if(snapshot){const res=await call('/api/brigade/'+code+'/sync',host,{snapshot:wireSnapshot(snapshot),version:0,ack:0});record.version=res.version}
  rooms.push(record)
 }else{
  const scenario={version:1,mapId:'flat-v1',placements:[{side:'blue',cell:192,troops:100},{side:'blue',cell:197,troops:100},{side:'red',cell:2,troops:100},{side:'red',cell:7,troops:100}],reserves:{blue:300,red:300},objective:'capture'}
  let made=await call('/api/workshop-rooms/create',host,{requestId:crypto.randomUUID(),nickname:'Load host',name:'Равнина',mapId:'flat-v1',mapRevision:2,scenario})
  await call('/__loadtest/fixture',host,{fixtureId:FIXTURE.id,mode:'workshop',code:made.code})
  made={...made,room:await call('/api/workshop-rooms/'+made.code,host)}
  await call('/api/workshop-rooms/'+made.code+'/join',guest,{nickname:'Load guest'})
  const state=initGameState(made.room.creatorSide,{match:made.room.config})
  if(!workshopTrajectory.length){const blue=createBotCtx('exam'),red=createBotCtx('exam');for(let n=0;n<1200;n++){updateGameState(state,.05);updateBot(state,blue,{side:'blue'});updateBot(state,red,{side:'red'})}
   for(let frame=0;frame<Math.ceil(Math.min(config.durationSeconds,FIXTURE.windowSeconds)*5)+3;frame++){if(state.winner)throw Error('Workshop trajectory ended before timed window');workshopTrajectory.push(createGameSnapshot(state));for(let n=0;n<4;n++){updateGameState(state,.05);updateBot(state,blue,{side:'blue'});updateBot(state,red,{side:'red'})}}}
  const sampled=structuredClone(workshopTrajectory[0]);sampled.match=made.room.config
  const cp={tick:sampled.tick,state:sampled,lastMoveKey:null,lastSideSeq:{blue:0,red:0},updatedAt:Date.now()}
  await call('/api/workshop-rooms/'+made.code+'/checkpoint',host,cp)
  rooms.push({code:made.code,host,guest,config:made.room.config,checkpoint:cp,lastTick:-1,lastMove:0,commandSeq:0,snapshotSeq:0,submitted:new Map(),delivered:new Set()})
 }
}
// Generate trajectory once before concurrent setup; other rooms reuse the pinned state.
await setupRoom(0)
await boundedMap(Array.from({length:config.rooms-1},(_,i)=>i+1),config.setupConcurrency,setupRoom)
rooms.sort((a,b)=>a.host.localeCompare(b.host))
function sampledTrajectory(frames:any[],sequence:number,stepSeconds:number){
 const span=Math.min(frames.length,Math.round(FIXTURE.windowSeconds/stepSeconds)),index=sequence%span,cycles=Math.floor(sequence/span),offset=cycles*span*stepSeconds
 const state=structuredClone(frames[index])
 if(offset){state.time+=offset;state.tick+=Math.round(offset*20);if(state.recording){state.recording.durationSeconds+=offset;state.recording.persistedThrough+=offset;for(const frame of state.recording.frames)frame.seconds+=offset;for(const event of state.recording.events)event.seconds+=offset}}
 return state
}
const tasks:any[]=[]
function task(label:string,interval:number,run:(planned:number)=>Promise<unknown>,phase:number){tasks.push({label,interval,run,phase,busy:false,next:0,due:0,started:0,skipped:0})}
for(let r=0;r<rooms.length;r++){
 const room=rooms[r],phase=r/rooms.length
 if(config.mode==='brigade'||config.mode==='lobby'){
  for(let p=0;p<room.members.length;p++){
   const member=room.members[p]
   task('brigade-poll',1100,async planned=>{
    const version=p===0?room.version:(room.guestVersions.get(member.uid)??-1)
    const data=await call(`/api/brigade/${room.code}?after=${room.ack}&version=${version}&snapshot=${snapshotFormat}${room.configKey?'&configKey='+room.configKey:''}`,member.uid,undefined,'brigade-poll',planned)
    semantic(data.status===(config.mode==='lobby'?'waiting':'playing'),'unexpected-room-status',room.code);semantic(Number.isSafeInteger(data.version)&&data.version>=version,'non-monotonic-version',room.code);if(data.snapshot)semantic(data.snapshot.tick>=0,'invalid-snapshot',room.code)
    room.configKey=data.configKey;if(p!==0)room.guestVersions.set(member.uid,data.version)
    if(p===0)for(const cmd of data.commands??[]){room.ack=Math.max(room.ack,cmd.id);room.delivered.add(cmd.requestId)}
   },(phase+p/room.members.length)%1)
  }
  if(config.mode==='brigade'){
   task('brigade-sync',1200,async planned=>{const snap=sampledTrajectory(brigadeTrajectory,++room.snapshotSeq,1.2);snap.config=room.config;snap.recording.config=room.config;snap.recording.replayBlocks=[...room.replayBlocks];room.snapshot=snap;const sentVersion=room.version;const data=await call('/api/brigade/'+room.code+'/sync',room.host,{snapshot:wireSnapshot(snap),version:sentVersion,ack:room.ack},'brigade-sync',planned);semantic(data.version===sentVersion+1,'sync-version-not-incremented',room.code);room.version=data.version},phase)
   task('brigade-replay',1200,async planned=>{const seq=++room.replaySeq,key=crypto.randomUUID();const payload={key,start:Math.round(room.snapshot.recording.frames[0].seconds*1000),frames:room.snapshot.recording.frames,events:room.snapshot.recording.events};const data=await call('/api/brigade/'+room.code+'/replay',room.host,payload,'brigade-replay',planned);if(r<config.replayReadbackRooms&&room.replayExpected.size<3)room.replayExpected.set(key,fingerprint(payload));semantic(data.saved===true,'replay-not-confirmed',room.code);room.replayBlocks.push(key);return data},(phase+.3)%1)
   for(let p=1;p<room.members.length;p++){const member=room.members[p];task('brigade-command',config.commandSeconds*1000,async planned=>{const requestId=crypto.randomUUID();const data=await call('/api/brigade/'+room.code+'/command',member.uid,{requestId,command:member.sector===-1?{type:'cross',sector:0}:{type:'signal',sector:member.sector,level:'danger'}},'brigade-command',planned);semantic(data.accepted===true&&data.requestId===requestId,'command-receipt-mismatch',room.code);room.submitted.set(requestId,data.id);return data},(phase+p/room.members.length)%1)}
  }
 }else{
  task('checkpoint-read',500,async planned=>{const cp=await call(`/api/workshop-rooms/${room.code}/checkpoint?afterTick=${Math.max(0,room.lastTick)}`,room.guest,undefined,'checkpoint-read',planned);if(cp){semantic(cp.tick>room.lastTick&&cp.state.tick===cp.tick,'checkpoint-order-invalid',room.code);room.lastTick=cp.tick}},phase)
  task('checkpoint-write',200,async planned=>{const state=sampledTrajectory(workshopTrajectory,++room.snapshotSeq,.2);state.match=room.config;room.checkpoint.tick=state.tick;room.checkpoint.state=state;room.checkpoint.updatedAt=Date.now();return call('/api/workshop-rooms/'+room.code+'/checkpoint',room.host,room.checkpoint,'checkpoint-write',planned)},(phase+.2)%1)
  task('moves-read',350,async planned=>{const data=await call(`/api/workshop-rooms/${room.code}/moves?after=${room.lastMove}`,room.host,undefined,'moves-read',planned);for(const move of data){semantic(Number(move.id)>room.lastMove,'move-order-invalid',room.code);room.lastMove=Math.max(room.lastMove,Number(move.id));room.delivered.add(move.sideSeq)}},phase)
  for(const user of [room.host,room.guest]){let cached:any=null;const readMetadata=(planned:number)=>{if(cached&&performance.now()<cached.until)return cached.request;const request=call('/api/workshop-rooms/'+room.code,user,undefined,'room-metadata',planned).then(value=>{cached.until=performance.now()+800;return value},error=>{cached=null;throw error});cached={until:Infinity,request};return request};for(const interval of [3000,4000])task('metadata-reader',interval,readMetadata,phase);task('presence',5000,planned=>call('/api/workshop-rooms/'+room.code+'/presence',user,{},'presence',planned),phase);task('presence-connection',10000,planned=>call('/api/workshop-rooms/'+room.code+'/presence',user,{},'presence-connection',planned),phase)}
  task('move-write',config.commandSeconds*1000,async planned=>{const seq=++room.commandSeq;const data=await call('/api/workshop-rooms/'+room.code+'/moves',room.guest,{protocolRevision:2,side:room.config.hostSide==='blue'?'red':'blue',sideSeq:seq,issuedTick:room.checkpoint.tick,timestamp:Date.now(),type:'deploy',payload:{fromX:2,fromY:0,toX:3,toY:0,percentage:25}},'move-write',planned);room.submitted.set(seq,data);return data},phase)
 }
}
const expectedRps=tasks.reduce((sum,t)=>sum+1000/t.interval,0)
if(expectedRps>config.maxRps)throw Error('Planned '+expectedRps.toFixed(1)+' RPS exceeds explicit maxRps '+config.maxRps)
const percentiles=(xs:any)=>xs.summary()
const hist=monitorEventLoopDelay({resolution:20});hist.enable()
const start=performance.now(),cpu=process.cpuUsage(),dbBefore={...dbStats},memoryBefore=process.memoryUsage(),startWall=new Date().toISOString()
for(const t of tasks)t.next=start+t.phase*t.interval
measuring=true
const running=new Set<Promise<unknown>>();let stopReason='duration-complete',nextProgress=start+10000,unhealthyWindows=0
const progress=()=>({schema:2,sourceHash:health.sourceHash,fixtureId:FIXTURE.id,targetLabel:config.targetLabel,elapsedSeconds:(performance.now()-start)/1000,started,completed,failed,latency:percentiles(latency),server:percentiles(serverMs),due:tasks.reduce((s,t)=>s+t.due,0),skipped:tasks.reduce((s,t)=>s+t.skipped,0),active,rss:process.memoryUsage().rss})
console.log(JSON.stringify({event:'load-start',players:config.rooms*(config.mode==='workshop'?2:config.playersPerRoom),expectedRps,seconds:config.durationSeconds,setupSeconds:(start-setupAt)/1000}))
while(performance.now()-start<config.durationSeconds*1000){
 const now=performance.now()
 if(stopRequested){stopReason='operator-stop';break}
 if(failed>=stopRules.maxErrors||(started>30&&failed/started>stopRules.maxErrorRate)){stopReason='error-circuit-breaker';break}
 if(now>=nextProgress){const p=progress();atomicJson(config.out+'.progress.json',p);appendFileSync(config.out+'.progress.ndjson',JSON.stringify(p)+'\n');console.log(JSON.stringify({event:'load-progress',...p}));nextProgress=now+10000;unhealthyWindows=p.elapsedSeconds>=stopRules.minimumSeconds&&p.skipped/Math.max(1,p.due)>stopRules.maxSkippedRate?unhealthyWindows+1:0;if(unhealthyWindows>=stopRules.consecutiveWindows){stopReason='cadence-circuit-breaker';break}}
 for(const t of tasks){if(t.next>now)continue;const planned=t.next;t.next+=t.interval;t.due++;if(t.busy){t.skipped++;continue}t.busy=true;t.started++;const work=t.run(planned).catch(()=>{}).finally(()=>{t.busy=false;running.delete(work)});running.add(work)}
 await new Promise(r=>setTimeout(r,5))
}
const scheduledEnd=performance.now();await Promise.all(running);await Promise.all(background);const measuredEnd=performance.now(),cpuUsed=process.cpuUsage(cpu),dbMeasured={...dbStats},memoryMeasured=process.memoryUsage();measuring=false;hist.disable()
const deliveredWithinTimedWindow=rooms.reduce((s,r)=>s+(r.delivered?.size??0),0),verificationStarted=performance.now();let replayBlocksVerified=0
for(const room of rooms){
 if(stopRequested)break
 try{if(config.mode==='brigade'){for(let n=0;n<10;n++){const data=await call(`/api/brigade/${room.code}?after=${room.ack}&version=${room.version}&snapshot=${snapshotFormat}&configKey=${room.configKey}`,room.host);for(const cmd of data.commands??[]){room.ack=Math.max(room.ack,cmd.id);room.delivered.add(cmd.requestId)}if((data.commands??[]).length<100)break}}
 else if(config.mode==='workshop'){for(let n=0;n<10;n++){const data=await call(`/api/workshop-rooms/${room.code}/moves?after=${room.lastMove}`,room.host);for(const move of data){room.lastMove=Math.max(room.lastMove,Number(move.id));room.delivered.add(move.sideSeq)}if(data.length<100)break}}
 if(config.mode==='brigade'&&room.replayExpected.size){
  // The final manifest write is verification setup, not measured throughput.
  const snap=structuredClone(room.snapshot);snap.recording.replayBlocks=[...room.replayBlocks];const synced=await call('/api/brigade/'+room.code+'/sync',room.host,{snapshot:wireSnapshot(snap),version:room.version,ack:room.ack},'verify-manifest');room.version=synced.version
  const page=await call('/api/brigade/'+room.code+'/replay',room.host,undefined,'verify-replay');for(const block of page.blocks??[]){const expected=room.replayExpected.get(block.key);if(expected){semantic(fingerprint(block)===expected,'replay-readback-mismatch',room.code);replayBlocksVerified++;room.replayExpected.delete(block.key)}}
  semantic(room.replayExpected.size===0,'replay-readback-missing',room.code)
 }
 if(room.submitted)for(const id of room.submitted.keys())semantic(room.delivered.has(id),'submitted-command-not-delivered',room.code)
 }catch(error:any){semantic(false,'final-drain-failed:'+error.message,room.code)}
}
const elapsed=(measuredEnd-start)/1000
const result:any={schema:2,sourceCommit:health.sourceCommit,sourceHash:health.sourceHash,runnerBuild:BUILD,version:FIXTURE.sourceVersion,startedAt:startWall,finishedAt:new Date().toISOString(),config:{...config,url:target.origin},environment:{node:process.version,cpu:cpus()[0]?.model,logicalCpus:cpus().length,totalMemory:totalmem()},fixture:{...FIXTURE,trajectoryRepeated:config.durationSeconds>FIXTURE.windowSeconds,maxInitialTroops:config.mode==='workshop'?100:300,maxReserve:config.mode==='workshop'?300:1500,ageSeconds:config.mode==='brigade'?config.snapshotSeconds:config.mode==='workshop'?60:0,trajectoryFrames:config.mode==='brigade'?brigadeTrajectory.length:workshopTrajectory.length,clonedRepresentativeState:config.mode==='brigade',workshopUsesCustomScenario:config.mode==='workshop',syntheticAuthentication:true,rendering:false,hostSimulationTimed:false,cloudAi:false},load:{players:config.rooms*(config.mode==='workshop'?2:config.playersPerRoom),rooms:config.rooms,expectedRps,achievedRps:completed/elapsed,elapsedSeconds:elapsed,scheduledSeconds:(scheduledEnd-start)/1000,drainSeconds:(measuredEnd-scheduledEnd)/1000,started,completed,failed,errorRate:failed/Math.max(1,started),maxInflight:maxActive,skippedBackpressure:tasks.reduce((s,t)=>s+t.skipped,0),stopReason},timing:{handlerOrHttpMs:percentiles(latency),scheduledToCompleteMs:percentiles(endToEnd),schedulerLagMs:percentiles(queueDelay),serverMs:percentiles(serverMs),databaseMs:percentiles(dbMs),databaseSqlMs:percentiles(dbSqlMs),databaseExecutionMs:percentiles(dbExecMs),databaseSqlSamplesPerRequest:percentiles(dbSqlSamples),databaseExecutionSamplesPerRequest:percentiles(dbExecSamples),queriesPerRequest:percentiles(queryCounts),eventLoopP95Ms:hist.percentile(95)/1e6,eventLoopMaxMs:hist.max/1e6},traffic:{requestBytes,responseBytes,uploadBytesPerSecond:requestBytes/elapsed,downloadBytesPerSecond:responseBytes/elapsed},local:{processCpuMs:(cpuUsed.user+cpuUsed.system)/1000,cpuCoresUsed:(cpuUsed.user+cpuUsed.system)/(elapsed*1e6),rssBefore:memoryBefore.rss,rssAfter:memoryMeasured.rss,dbOperations:dbMeasured.operations-dbBefore.operations,dbRoundtrips:dbMeasured.roundtrips-dbBefore.roundtrips,dbExecutionMs:dbMeasured.sqlMs-dbBefore.sqlMs},endpoints:Object.fromEntries(Object.entries(endpoints).map(([k,v])=>[k,{requests:v.requests,failed:v.failed,timeouts:v.timeouts??0,latencyMs:percentiles(v.latency),averageBytes:v.bytes/v.requests,queries:percentiles(v.queries)}])),correctness:{verificationSkipped:stopRequested,verificationSeconds:(performance.now()-verificationStarted)/1000,deliveredWithinTimedWindow,replayBlocksVerified,submitted:rooms.reduce((s,r)=>s+(r.submitted?.size??0),0),delivered:rooms.reduce((s,r)=>s+(r.delivered?.size??0),0),errors:semanticErrors},scheduling:Object.fromEntries([...new Set(tasks.map(t=>t.label))].map(label=>[label,{due:tasks.filter(t=>t.label===label).reduce((s,t)=>s+t.due,0),started:tasks.filter(t=>t.label===label).reduce((s,t)=>s+t.started,0),skipped:tasks.filter(t=>t.label===label).reduce((s,t)=>s+t.skipped,0)}])),errors,limitations:config.transport==='direct'?['Single Node process with one SQLite worker thread; NOT measured Cloudflare D1 capacity','Firebase authentication verification mocked; no mobile rendering, Internet RTT or real R2 latency','Representative battle snapshots cloned per room; host simulation excluded from timed phase','Commands verified on host delivery, not applied to subsequent simulation; no command-to-state latency','Long runs repeat a 60-second trajectory with increasing outer tick/time; backend soak only']:['Separate private staging project/database, not production load','Synthetic authentication; excludes Firebase RTDB, real player login, browser rendering and LLM calls','Representative battle snapshots cloned per room; real handlers, D1 and R2 exercised','Commands verified on host delivery, not applied to subsequent simulation; no command-to-state latency','Long runs repeat a 60-second trajectory with increasing outer tick/time; backend soak only']}
result.slo=evaluateSlo(result,slo);result.stopRules=stopRules;atomicJson(config.out,result)
console.log(JSON.stringify({event:'load-result',file:config.out,load:result.load,latency:result.timing.handlerOrHttpMs,dbMs:result.timing.databaseMs,errors}))
if(sqlWorker)await sqlWorker.terminate()
if(proxyAgent)await proxyAgent.close()
process.exitCode=failed||semanticErrors.length?2:result.slo.passed?0:3

} catch(error:any){atomicJson(config.out,{schema:2,status:'setup-or-run-failed',config:{...config,url:target.origin},runnerBuild:BUILD,error:{name:error.name,message:String(error.message).slice(0,500)},finishedAt:new Date().toISOString()});console.error(JSON.stringify({event:'capacity-failed',file:config.out,error:error.message}));if(sqlWorker)await sqlWorker.terminate();if(proxyAgent)await proxyAgent.close();process.exitCode=2}
