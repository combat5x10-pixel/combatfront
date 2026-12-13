import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade} from '../src/game/brigade/model'
import {finalizeBrigadeRecording,brigadeReplayField} from '../src/game/brigade/debrief'
import {brigadeReplayHeader,validBrigadeReplayHeader,loadCloudBrigadeReplay,brigadeReplayEpisodeAvailable,CLOUD_REPLAY_LIMITS} from '../src/game/brigade/cloud-replay'
import {readBrigadeReplayPlayback} from '../server/brigade-replay-playback'
import {handleTactics} from '../server/tactics'
import {compactBrigadeSnapshot} from '../src/game/brigade/snapshot'

function fixture(gameSpeed?:1|.75|.5|.25,legacy=false){
 const state=createBrigade({count:3,seed:4571,difficulty:'exam',officers:'ai',...(gameSpeed===undefined?{}:{gameSpeed})},legacy)
 state.time=10;state.winner='blue'
 const recording=finalizeBrigadeRecording(state)
 recording.archiveId='br-cloud-playback-fixture';recording.winner='blue';recording.durationSeconds=10
 recording.sampleInterval=10
 const owner='owner-a',id=recording.archiveId,prefix=`tactics/${owner}/${id}/`,generation='v3-fixture'
 const data=new Map<string,string>(),reads:string[]=[],report={id,count:3,side:'red'}
 const manifest=()=>({generation,chunks:1,start:recording.startSeconds,duration:recording.durationSeconds,metadata:{authoritative:true,playback:brigadeReplayHeader(recording)}})
 data.set(prefix+'manifest',JSON.stringify(manifest()))
 data.set(prefix+generation+'/0',JSON.stringify({frames:recording.frames,events:recording.events}))
 let room:any=null
 const db={prepare(sql:string){let bindings:any[]=[];return {bind(...args:any[]){bindings=args;return this},async run(){return {}},async first(){
  if(sql.includes('brigade_reports'))return bindings[0]===owner&&bindings[1]===id?{id,payload:JSON.stringify(report)}:null
  if(sql.includes('brigade_rooms'))return bindings[0]===owner&&bindings[1]===id?room:null
  throw Error('Unexpected query: '+sql)
 }}}}
 const env={REPLAYS:{async get(key:string){reads.push(key);const text=data.get(key);return text===undefined?null:{etag:'fixture-etag',size:new TextEncoder().encode(text).length,text:async()=>text,json:async()=>JSON.parse(text)}},async head(key:string){return data.has(key)?{}:null},async put(key:string,value:string){data.set(key,value);return {}}}}
 const reader={currentOwner:()=>owner,isActive:()=>true,read:(body:any)=>readBrigadeReplayPlayback(db,env,owner,body)}
 return {recording,owner,id,prefix,generation,data,reads,db,env,reader,manifest,setRoom:(value:any)=>{room=value}}
}

test('a second device replays the exact owned cloud tape with recorded field and quality',async()=>{
 const f=fixture(),loaded=await loadCloudBrigadeReplay(f.owner,f.id,f.reader)
 assert.deepEqual(loaded.recording,f.recording)
 assert.equal(loaded.complete,true)
 const restored=brigadeReplayField(loaded.recording,1,5,'red')!,local=brigadeReplayField(f.recording,1,5,'red')!
 restored.stats.gameStartTime=local.stats.gameStartTime
 assert.deepEqual(restored,local)
 assert.equal(f.reads.filter(key=>key.endsWith('/0')).length,1)
})

for(const [gameSpeed,legacy] of [[1,false],[.75,false],[.5,false],[.5,true],[.25,true]] as const)test(`a cloud replay preserves the recorded ${gameSpeed}× ${legacy?'legacy':'current'} clock on another device`,async()=>{
 const f=fixture(gameSpeed,legacy),header=brigadeReplayHeader(f.recording)
 assert.ok(validBrigadeReplayHeader(header,f.id))
 const loaded=await loadCloudBrigadeReplay(f.owner,f.id,f.reader)
 assert.equal(loaded.recording.config.gameSpeed??1,gameSpeed)
 assert.equal(loaded.recording.config.speedRules,!legacy&&gameSpeed!==1?2:undefined)
 assert.deepEqual(loaded.recording,f.recording)
 assert.equal(loaded.complete,true)
})

test('cloud replay headers reject invalid speeds while historical tapes keep their absent default',()=>{
 const f=fixture(),header=brigadeReplayHeader(f.recording)
 assert.equal(header.config.gameSpeed,undefined)
 assert.ok(validBrigadeReplayHeader(header,f.id))
 assert.ok(validBrigadeReplayHeader({...header,config:{...header.config,gameSpeed:1}},f.id))
 for(const config of [{gameSpeed:.75,speedRules:2},{gameSpeed:.5,speedRules:2},{gameSpeed:.5},{gameSpeed:.25}])assert.ok(validBrigadeReplayHeader({...header,config:{...header.config,...config}},f.id))
 for(const config of [{gameSpeed:.75},{gameSpeed:.25,speedRules:2},{gameSpeed:.5,speedRules:1},{gameSpeed:.5,speedRules:'2'},{gameSpeed:.5,speedRules:null}])assert.equal(validBrigadeReplayHeader({...header,config:{...header.config,...config}},f.id),false)

 for(const gameSpeed of [0,-1,.75,2,'0.5',null,[],{},NaN,Infinity]){
  assert.equal(validBrigadeReplayHeader({...header,config:{...header.config,gameSpeed}},f.id),false)
 }
})

test('published tactics handler routes playback before unrelated tactical table work',async()=>{
 const f=fixture()
 const info=await handleTactics({db:f.db,env:f.env,uid:f.owner,body:{action:'replay-playback',id:f.id},request:new Request('https://game.test/api/brigade/tactics',{method:'POST'})})
 assert.equal(info.header.archiveId,f.id)
 assert.equal(info.chunks,1)
})

test('a foreign owner cannot read headers, frames or room fallback',async()=>{
 const f=fixture()
 await assert.rejects(readBrigadeReplayPlayback(f.db,f.env,'owner-b',{id:f.id}),{status:404})
 assert.equal(f.reads.length,0)
 let calls=0
 await assert.rejects(loadCloudBrigadeReplay(f.owner,f.id,{...f.reader,currentOwner:()=> 'owner-b',read:async selection=>{calls++;return f.reader.read(selection)}}),{code:'REPLAY_OWNER_CHANGED'})
 assert.equal(calls,0)
})

test('missing chunks fail without inventing a replay and partial quality stays partial',async()=>{
 const f=fixture();f.data.delete(f.prefix+f.generation+'/0')
 await assert.rejects(loadCloudBrigadeReplay(f.owner,f.id,f.reader),{code:'REPLAY_CHUNK_UNAVAILABLE'})
 f.recording.startSeconds=3;f.recording.droppedEvents=7;f.recording.frames=f.recording.frames.filter(frame=>frame.seconds>=3)
 f.data.set(f.prefix+'manifest',JSON.stringify(f.manifest()))
 f.data.set(f.prefix+f.generation+'/0',JSON.stringify({frames:f.recording.frames,events:[]}))
 const partial=await loadCloudBrigadeReplay(f.owner,f.id,f.reader)
 assert.equal(partial.complete,false)
 assert.equal(partial.recording.startSeconds,3)
 assert.equal(partial.recording.droppedEvents,7)
})

test('historical room header repairs playback, but an offline missing header is never guessed',async()=>{
 const f=fixture(),manifest=f.manifest();delete (manifest.metadata as any).playback
 f.data.set(f.prefix+'manifest',JSON.stringify(manifest))
 await assert.rejects(loadCloudBrigadeReplay(f.owner,f.id,f.reader),{code:'REPLAY_HEADER_MISSING'})
 f.setRoom({code:'ROOM12',version:11,snapshot:JSON.stringify({recording:f.recording})})
 const recovered=await loadCloudBrigadeReplay(f.owner,f.id,f.reader)
 assert.deepEqual(recovered.recording,f.recording)
 assert.equal(recovered.complete,true)
 f.setRoom({code:'ROOM12',version:12,config:JSON.stringify(f.recording.config),snapshot:JSON.stringify(compactBrigadeSnapshot({config:f.recording.config,recording:f.recording} as any))})
 const compact=await loadCloudBrigadeReplay(f.owner,f.id,f.reader)
 assert.deepEqual(compact.recording.config,f.recording.config)
})

test('v2 header repair requires the exact original tape and cannot replace full data by a partial copy',async()=>{
 const f=fixture(),original='v2-original-tape-2-0',header=brigadeReplayHeader(f.recording)
 const prior={generation:original,chunks:1,start:0,duration:10,metadata:{authoritative:true,durationSeconds:10,droppedFrames:0,droppedEvents:0,droppedCommands:0}}
 f.data.set(f.prefix+'manifest',JSON.stringify(prior))
 const request=new Request('https://game.test/api/brigade/tactics',{method:'POST'})
 const body={action:'replay-finish',id:f.id,generation:f.generation,chunks:1,start:0,duration:10,metadata:{...prior.metadata,playback:header,dataGeneration:'v2-other-tape-2-0'}}
 await assert.rejects(handleTactics({db:f.db,env:f.env,uid:f.owner,request,body}),{status:409})
 assert.deepEqual(JSON.parse(f.data.get(f.prefix+'manifest')!),prior)
 body.metadata.dataGeneration=original
 assert.deepEqual(await handleTactics({db:f.db,env:f.env,uid:f.owner,request,body}),{saved:true})
 assert.deepEqual(JSON.parse(f.data.get(f.prefix+'manifest')!).metadata.playback,header)
 const repaired=f.data.get(f.prefix+'manifest')
 const legacy={...body,metadata:{...prior.metadata}}
 await assert.rejects(handleTactics({db:f.db,env:f.env,uid:f.owner,request,body:legacy}),{status:409})
 assert.equal(f.data.get(f.prefix+'manifest'),repaired,'an older open client must not remove the repaired field header')
 const partial={...body,start:3,metadata:{...body.metadata,playback:{...header,startSeconds:3},recoveredFromSeconds:3}}
 await assert.rejects(handleTactics({db:f.db,env:f.env,uid:f.owner,request,body:partial}),{status:409})
 assert.equal(JSON.parse(f.data.get(f.prefix+'manifest')!).start,0)
 const wrongField={...body,metadata:{...body.metadata,playback:{...header,config:{...header.config,seed:999}}}}
 await assert.rejects(handleTactics({db:f.db,env:f.env,uid:f.owner,request,body:wrongField}),{status:409})
 const wrongSpeed={...body,metadata:{...body.metadata,playback:{...header,config:{...header.config,gameSpeed:.5}}}}
 await assert.rejects(handleTactics({db:f.db,env:f.env,uid:f.owner,request,body:wrongSpeed}),{status:409})
 assert.equal(f.data.get(f.prefix+'manifest'),repaired,'a different game speed must not replace the original replay')
 const wrongSpeedRules={...body,metadata:{...body.metadata,playback:{...header,config:{...header.config,speedRules:2}}}}
 await assert.rejects(handleTactics({db:f.db,env:f.env,uid:f.owner,request,body:wrongSpeedRules}),{status:409})
 assert.equal(f.data.get(f.prefix+'manifest'),repaired,'different shell flight rules must not replace the original replay')
 const invalidSpeed={...body,metadata:{...body.metadata,playback:{...header,config:{...header.config,gameSpeed:'0.5'}}}}
 await assert.rejects(handleTactics({db:f.db,env:f.env,uid:f.owner,request,body:invalidSpeed}),{status:400})
})

test('online repeated boundaries and compact final tails replace the same samples without losing the archive',async()=>{
 const f=fixture();f.data.delete(f.prefix+'manifest')
 const [first,last]=f.recording.frames,middle={...first,seconds:5},updated={...middle,supplyChannels:[[],[],[]]}
 const event={id:1,seconds:5,sector:0,kind:'command',actor:'battalion',label:'Первоначальная запись'}
 f.data.set('brigade/ROOM12/block-0000000',JSON.stringify({frames:[first,middle],events:[event]}))
 f.data.set('brigade/ROOM12/block-0000001',JSON.stringify({frames:[middle,last],events:[]}))
 f.setRoom({code:'ROOM12',version:10,config:JSON.stringify(f.recording.config),snapshot:JSON.stringify({recording:{...f.recording,sampleInterval:5,frames:[updated,last],events:[{...event,label:'Уточнённая запись того же тика'}],replayBlocks:['block-0000000','block-0000001']}})})
 const loaded=await loadCloudBrigadeReplay(f.owner,f.id,f.reader)
 assert.deepEqual(loaded.recording.frames,[first,updated,last])
 assert.equal(loaded.recording.events.length,1)
 assert.equal(loaded.recording.events[0].label,'Уточнённая запись того же тика')
 assert.equal(loaded.complete,true)
})

test('generation changes and account switches stop a paginated read',async()=>{
 const f=fixture()
 await assert.rejects(readBrigadeReplayPlayback(f.db,f.env,f.owner,{id:f.id,index:0,generation:'old-generation'}),{status:409})
 let owner=f.owner,calls=0
 await assert.rejects(loadCloudBrigadeReplay(f.owner,f.id,{...f.reader,currentOwner:()=>owner,read:async selection=>{calls++;const result=await f.reader.read(selection);owner='owner-b';return result}}),{code:'REPLAY_OWNER_CHANGED'})
 assert.equal(calls,1)
})

test('missing sampling intervals cannot be described as full coverage or used as exact episode links',async()=>{
 const f=fixture();f.recording.sampleInterval=.1
 f.data.set(f.prefix+'manifest',JSON.stringify(f.manifest()))
 const loaded=await loadCloudBrigadeReplay(f.owner,f.id,f.reader)
 assert.equal(loaded.complete,false)
 assert.equal(brigadeReplayEpisodeAvailable(loaded.recording,5,1),false)
 assert.equal(brigadeReplayEpisodeAvailable(loaded.recording,10,1),true)
 assert.equal(brigadeReplayEpisodeAvailable(loaded.recording,10,8),false)
 assert.equal(brigadeReplayEpisodeAvailable(loaded.recording,11,1),false)
})

test('per-block and total allocation budgets stop oversized playback',async()=>{
 const f=fixture()
 f.data.set(f.prefix+f.generation+'/0',' '.repeat(CLOUD_REPLAY_LIMITS.blockBytes+1))
 await assert.rejects(loadCloudBrigadeReplay(f.owner,f.id,f.reader),{code:'REPLAY_PLAYBACK_BUDGET'})
 const header=brigadeReplayHeader(f.recording),frame={...f.recording.frames[0],packedForces:['x'.repeat(1_200_000),'','']}
 let calls=0
 await assert.rejects(loadCloudBrigadeReplay(f.owner,f.id,{...f.reader,read:async selection=>{
  calls++
  const info={id:f.id,generation:f.generation,chunks:100,complete:true}
  if(selection.index===undefined)return {...info,header}
  return {...info,index:selection.index,block:{frames:[{...frame,seconds:selection.index/100}],events:[]}}
 }}),{code:'REPLAY_PLAYBACK_BUDGET'})
 assert.ok(calls<60,'must stop before fetching the rest of the tape')
})

test('compact-route headers accept revision two while legacy and unknown formats remain distinct',()=>{
 const f=fixture(),header={...brigadeReplayHeader(f.recording),revision:2 as const}
 assert.equal(f.recording.config.defenseRules,2)
 assert.ok(validBrigadeReplayHeader(header,f.id))
 assert.equal(validBrigadeReplayHeader({...header,revision:3},f.id),false)
 assert.equal(validBrigadeReplayHeader({...header,revision:2,config:{...header.config,defenseRules:1}},f.id),false)
 const legacy=fixture(undefined,true);assert.equal(legacy.recording.revision,1);assert.ok(validBrigadeReplayHeader(brigadeReplayHeader(legacy.recording),legacy.id))
})
