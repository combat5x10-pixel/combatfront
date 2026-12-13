import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {attachBattalionReplay,attachBrigadeReplay,prepareCommanderReportReplay} from '../src/game/academy/attach-replay'
import {handleTactics} from '../server/tactics'
import {academyArchiveReader} from '../server/academy-battle-archive'
import {createBrigade} from '../src/game/brigade/model'
import {finalizeBrigadeRecording} from '../src/game/brigade/debrief'

const uid='player-owner',id='RF6Y'
function fixture(){
 const sql=new DatabaseSync(':memory:')
 for(const name of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+name,'utf8'))
 const statement=(query:string,args:any[]=[]):any=>({bind:(...values:any[])=>statement(query,values),first:async()=>sql.prepare(query).get(...args)??null,all:async()=>({results:sql.prepare(query).all(...args)}),run:async()=>({meta:{changes:Number(sql.prepare(query).run(...args).changes)}})})
 const db={prepare:statement,batch:async(statements:any[])=>{const results=[];for(const s of statements)results.push(await s.run());return results}},objects=new Map<string,string>()
 const bucket={get:async(k:string)=>{const value=objects.get(k);return value?{json:async()=>JSON.parse(value),text:async()=>value}:null},head:async(k:string)=>objects.has(k)?{}:null,put:async(k:string,value:string,options?:any)=>{if(options?.onlyIf?.etagDoesNotMatch==='*'&&objects.has(k))return null;objects.set(k,value);return {}}}
 sql.prepare('INSERT INTO brigade_reports(uid,id,payload,updated_at) VALUES(?,?,?,?)').run(uid,id,JSON.stringify({id,count:1,battleMode:'battalion',title:'Онлайн-бой',battleEvents:[{seconds:400,action:'late-only'}]}),1)
 const calls:any[]=[]
 const request:any=async(_path:string,body:any)=>{calls.push(body);return handleTactics({db,env:{REPLAYS:bucket},uid,request:new Request('https://fixture.test/api/brigade/tactics',{method:'POST'}),body})}
 return {sql,db,bucket,objects,calls,request}
}
const tape=():any=>({revision:2,authoritative:true,mapId:'flat-v1',tickMs:20,durationSeconds:61,blueNickname:'Blue',redNickname:'Red',frames:Array.from({length:62},(_,seconds)=>({seconds,units:[]})),events:[{seconds:1,type:'command',side:'red',action:'dispatch',percentage:50,from:{x:5,y:0},to:{x:5,y:5},accepted:true},{seconds:6,type:'command',side:'red',action:'split',percentage:50,from:{x:5,y:5},to:{x:4,y:5},accepted:true},{seconds:61,type:'command',side:'blue',action:'hold',accepted:true}]})
// Transport tests need a real replay header: abbreviated {seconds} stubs cannot
// represent a portable brigade recording with exact maps, rules and counters.
function brigadeTape(archiveId:string){
 const state=createBrigade({count:9,seed:71,difficulty:'basic',officers:'people'})
 state.time=3;state.winner='blue'
 const recording=finalizeBrigadeRecording(state)
 recording.archiveId=archiveId
 return recording
}

test('ordinary officer report preparation mirrors full four-character online tape before chat can read opening orders',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const recording=tape(),reads:any[]=[]
 const dependencies={owner:()=>uid,request:f.request,readReplay:async(key:string,mode:any,options:any)=>{reads.push({key,mode,localOnly:options.localOnly,remoteOnly:options.remoteOnly});return {recording,remoteAvailable:true}}}
 const warning=await prepareCommanderReportReplay(uid,{id,count:1},'reports',dependencies)
 assert.equal(warning,'');assert.deepEqual(reads,[{key:id,mode:'online',localOnly:true,remoteOnly:undefined}])
 assert.deepEqual(f.calls.map(c=>c.action),['replay-status','replay-chunk','replay-chunk','replay-chunk','replay-finish'])
 const uploaded=f.calls.filter(c=>c.action==='replay-chunk').flatMap(c=>c.block.events);assert.deepEqual(uploaded,recording.events)
 assert.ok(f.calls.every(c=>c.id===id&&c.archiveSource==='reports'))
 const reader=academyArchiveReader(f.db,{REPLAYS:f.bucket},uid),opening=await reader.inspect({kind:'replay',source:'reports',id,seconds:0})
 assert.equal(opening.orders.value[0].percentage,50);assert.deepEqual(opening.orders.value[0].to,{x:5,y:5});assert.equal(opening.orders.value[1].action,'split')
 assert.equal(JSON.parse(f.sql.prepare('SELECT payload FROM brigade_reports WHERE uid=? AND id=?').get(uid,id)!.payload as string).battleEvents[0].action,'late-only','original report is preserved')
 await assert.rejects(()=>academyArchiveReader(f.db,{REPLAYS:f.bucket},'other').inspect({kind:'replay',source:'reports',id,seconds:0}),/не найден/)
 await prepareCommanderReportReplay(uid,{id,count:1},'reports',dependencies)
 assert.equal(reads.length,1,'already available full tape is not downloaded or reuploaded')
})

test('failed replay transfer preserves report, commits no manifest, and retries on next preparation',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let fail=true
 const dependencies={owner:()=>uid,request:async(path:string,body:any,...rest:any[])=>{if(fail&&body.action==='replay-chunk')throw new Error('Связь прервана');return f.request(path,body,...rest)},readReplay:async()=>({recording:tape(),remoteAvailable:true})}
 const warning=await prepareCommanderReportReplay(uid,{id,count:1},'reports',dependencies as any)
 assert.match(warning,/повтор пока не передан/);assert.match(warning,/Перенос повторится/)
 assert.equal([...f.objects.keys()].some(k=>k.endsWith('/manifest')),false)
 assert.ok(f.sql.prepare('SELECT id FROM brigade_reports WHERE uid=? AND id=?').get(uid,id))
 fail=false;assert.equal(await prepareCommanderReportReplay(uid,{id,count:1},'reports',dependencies as any),'')
 assert.equal([...f.objects.keys()].some(k=>k.endsWith('/manifest')),true)
})

test('missing recording is explicit and does not fabricate an uploaded tape',async()=>{
 const calls:any[]=[]
 const warning=await prepareCommanderReportReplay(uid,{id,count:1},'reports',{owner:()=>uid,request:async(_path,body)=>{calls.push(body);return {available:false} as any},readReplay:async()=>({recording:null,remoteAvailable:false})})
 assert.match(warning,/Полный повтор не найден/);assert.deepEqual(calls.map(c=>c.action),['replay-status'])
})

test('account switch during status or replay loading aborts before any chunk can reach the new owner',async()=>{
 for(const point of ['status','load']){
  let owner=uid;const calls:any[]=[]
  await assert.rejects(()=>prepareCommanderReportReplay(uid,{id,count:1},'reports',{owner:()=>owner,request:async(_path,body)=>{calls.push(body);if(point==='status')owner='other';return {available:point==='status'} as any},readReplay:async()=>{owner='other';return {recording:tape(),remoteAvailable:true}}}),/Аккаунт изменился/)
  assert.deepEqual(calls.map(c=>c.action),['replay-status'])
 }
})

test('enemy training source stays separate and a recovered partial tape retains its gap metadata',async()=>{
 const calls:any[]=[],recording={...tape(),authoritative:false,recoveredFromSeconds:42}
 const result=await attachBattalionReplay(uid,{id:'TRAIN-example',source:'enemy-reports'},{owner:()=>uid,request:async(_path,body)=>{calls.push(body);return {available:false,saved:true} as any},readReplay:async(_id,mode)=>{assert.equal(mode,'training');return {recording,remoteAvailable:true}}})
 assert.equal(result.uploaded,true);assert.ok(calls.every(c=>c.archiveSource==='enemy-reports'))
 const manifest=calls.at(-1);assert.equal(manifest.metadata.authoritative,false);assert.equal(manifest.metadata.recoveredFromSeconds,42)
})

test('brigade preparation uses the owner archive and refuses an entry for another account',async()=>{
 const recording:any={winner:'blue',frames:[{seconds:0}]};const calls:any[]=[]
 await attachBrigadeReplay(uid,'brigade-record',{owner:()=>uid,request:async()=>({available:false}) as any,loadBrigade:async(owner,key)=>{calls.push([owner,key]);return {ownerId:owner,id:key,recording} as any},uploadBrigade:async(value,owner)=>{calls.push([value,owner])}})
 assert.deepEqual(calls,[[uid,'brigade-record'],[recording,uid]])
 await assert.rejects(()=>attachBrigadeReplay(uid,'brigade-record',{owner:()=>uid,request:async()=>({available:false}) as any,loadBrigade:async()=>({ownerId:'other',id:'brigade-record',recording} as any),uploadBrigade:async()=>{throw Error('must not upload')}}),/не соответствует/)
})

test('brigade uploader cannot finalize under a changed account after the final chunk',async()=>{
 const {uploadTacticalReplay}=await import('../src/game/tactics/replay-upload'),{auth}=await import('../src/firebase/config')
 const previousUser=auth.currentUser,previousFetch=globalThis.fetch,actions:string[]=[]
 try{
  ;(auth as any).currentUser={uid,getIdToken:async()=> 'fixture-token'}
  globalThis.fetch=async(_path,init)=>{const body=JSON.parse(init!.body as string);actions.push(body.action);if(body.action==='replay-chunk')(auth as any).currentUser={uid:'other',getIdToken:async()=> 'fixture-other-token'};return Response.json({saved:false})}
  await assert.rejects(()=>uploadTacticalReplay(brigadeTape('brigade-switch'),uid),/Аккаунт изменился/)
  assert.deepEqual(actions,['replay-status','replay-chunk'])
 }finally{(auth as any).currentUser=previousUser;globalThis.fetch=previousFetch}
})

test('complete server brigade tape is usable on a new device without reading IndexedDB',async()=>{
 let reads=0
 const result=await attachBrigadeReplay(uid,'brigade-cloud',{owner:()=>uid,request:async()=>({available:true,complete:true}) as any,loadBrigade:async()=>{reads++;throw Error('device has no archive')}})
 assert.equal(reads,0);assert.equal(result.available,true);assert.equal(result.uploaded,false)
})

test('explicit report battle identity and mode locate legacy training tape without an id-prefix guess',async()=>{
 const reads:any[]=[],calls:any[]=[]
 const warning=await prepareCommanderReportReplay(uid,{id:'staff-copy',count:1,battle:{id:'legacy-training',mode:'training'}},'reports',{owner:()=>uid,request:async(_path,body)=>{calls.push(body);return {available:false} as any},readReplay:async(id,mode,options)=>{reads.push({id,mode,local:options?.localOnly});return {recording:tape(),remoteAvailable:false}}})
 assert.equal(warning,'');assert.deepEqual(reads,[{id:'legacy-training',mode:'training',local:true}]);assert.ok(calls.every(c=>c.id==='staff-copy'))
})

test('partial device tape prefers complete cloud tape while preserving original owner guard',async()=>{
 const reads:any[]=[],calls:any[]=[]
 await attachBattalionReplay(uid,{source:'reports',id},{owner:()=>uid,request:async(_path,body)=>{calls.push(body);return {available:false} as any},readReplay:async(_id,_mode,options)=>{reads.push(options);return {recording:options?.localOnly?{...tape(),authoritative:false,recoveredFromSeconds:30}:tape(),remoteAvailable:!!options?.remoteOnly}}})
 assert.equal(reads.length,2);assert.equal(reads[0].localOnly,true);assert.equal(reads[1].remoteOnly,true);assert.equal(calls.at(-1).metadata.recoveredFromSeconds,undefined)
})

test('server status resolves existing owner tape without requiring a duplicate mirrored manifest',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const training='TRAIN-native-existing'
 f.sql.prepare('INSERT INTO brigade_reports(uid,id,payload,updated_at) VALUES(?,?,?,?)').run(uid,training,JSON.stringify({id:training,count:1,battleMode:'battalion'}),2)
 f.objects.set(`training-v2/${uid}/${training}/manifest`,JSON.stringify({complete:true,generationId:'native-generation',chunkCount:2,durationSeconds:90,authoritative:true}))
 const result=await attachBattalionReplay(uid,{source:'reports',id:training},{owner:()=>uid,request:f.request,readReplay:async()=>{throw Error('must not download tape')}})
 assert.equal(result.available,true);assert.equal(result.uploaded,false);assert.deepEqual(f.calls.map(c=>c.action),['replay-status'])
})

test('background import stops before writing the next block when a battle begins',async()=>{
 let allowed=true;const calls:any[]=[]
 await assert.rejects(()=>attachBattalionReplay(uid,{source:'reports',id},{owner:()=>uid,canContinue:()=>allowed,request:async(_path,body)=>{calls.push(body);if(body?.action==='replay-chunk')allowed=false;return {available:false} as any},readReplay:async()=>({recording:tape(),remoteAvailable:false})}),(error:any)=>error.code==='REPLAY_BACKGROUND_PAUSED')
 assert.deepEqual(calls.map(c=>c.action),['replay-status','replay-chunk'])
})

test('partial server tape with no device copy remains explicit and is not acknowledged as a complete transfer',async()=>{
 const warning=await prepareCommanderReportReplay(uid,{id:'partial-brigade',count:9},'reports',{owner:()=>uid,request:async()=>({available:true,complete:false}) as any,loadBrigade:async()=>null})
 assert.match(warning,/частичная запись/);assert.match(warning,/перенос будет повторён/)
})

test('a brigade tape with dropped commands never becomes complete on a later status probe',async t=>{
 const f=fixture();t.after(()=>f.sql.close());f.sql.prepare('UPDATE brigade_reports SET payload=? WHERE uid=? AND id=?').run(JSON.stringify({id,count:9,battleMode:'brigade'}),uid,id)
 const {uploadTacticalReplay}=await import('../src/game/tactics/replay-upload'),{auth}=await import('../src/firebase/config')
 const previousUser=auth.currentUser,previousFetch=globalThis.fetch
 const recording={...brigadeTape(id),droppedCommands:2}
 try{
  ;(auth as any).currentUser={uid,getIdToken:async()=> 'fixture-token'}
  globalThis.fetch=async(_path,init)=>Response.json(await f.request('tactics',JSON.parse(init!.body as string)))
  const deps={owner:()=>uid,request:f.request,loadBrigade:async()=>({ownerId:uid,id,recording} as any),uploadBrigade:uploadTacticalReplay}
  for(let attempt=0;attempt<2;attempt++){
   assert.match(await prepareCommanderReportReplay(uid,{id,count:9},'reports',deps),/частичная запись/)
   const status=await f.request('tactics',{action:'replay-status',id,generation:'probe'})
   assert.equal(status.available,true);assert.equal(status.complete,false)
  }
  assert.equal(JSON.parse(f.objects.get(`tactics/${uid}/${id}/manifest`)!).metadata.droppedCommands,2)
 }finally{(auth as any).currentUser=previousUser;globalThis.fetch=previousFetch}
})

test('authoritative tape starting late remains partial, then a complete original can replace its manifest',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let recording={...tape(),frames:tape().frames.filter((frame:any)=>frame.seconds>=20)}
 const deps={owner:()=>uid,request:f.request,readReplay:async()=>({recording,remoteAvailable:true})}
 assert.match(await prepareCommanderReportReplay(uid,{id,count:1},'reports',deps),/частичная запись/)
 recording=tape();assert.equal(await prepareCommanderReportReplay(uid,{id,count:1},'reports',deps),'')
 const status=await f.request('tactics',{action:'replay-status',archiveSource:'reports',id,generation:'probe'})
 assert.equal(status.complete,true)
})

test('opening a chat takes over its paused background transfer once and shares the single foreground upload',async()=>{
 const {joinReplayTransfer}=await import('../src/game/academy/attach-replay')
 let release!:()=>void,uploads=0
 const background=joinReplayTransfer('pause-race-owner:reports:2K73',true,async()=>{await new Promise<void>(resolve=>release=resolve);throw Object.assign(Error('paused'),{code:'REPLAY_BACKGROUND_PAUSED'})})
 const rejected=assert.rejects(background,(error:any)=>error.code==='REPLAY_BACKGROUND_PAUSED')
 const upload=async()=>{uploads++;await new Promise(resolve=>setTimeout(resolve,0));return {available:true,uploaded:true,complete:true}}
 const first=joinReplayTransfer('pause-race-owner:reports:2K73',false,upload),second=joinReplayTransfer('pause-race-owner:reports:2K73',false,upload)
 release();await rejected
 assert.equal((await first).complete,true);assert.equal((await second).complete,true);assert.equal(uploads,1)
})

test('foreground takeover never retries account, network or archive validation failures',async()=>{
 const {joinReplayTransfer}=await import('../src/game/academy/attach-replay')
 for(const failure of [Object.assign(Error('Аккаунт изменился'),{status:401}),Object.assign(Error('connection lost'),{status:503}),Object.assign(Error('block changed'),{status:409})]){
  const key='no-retry:'+failure.status;let release!:()=>void,uploads=0
  const background=joinReplayTransfer(key,true,async()=>{await new Promise<void>(resolve=>release=resolve);throw failure})
  const rejected=assert.rejects(background,error=>error===failure)
  const foreground=joinReplayTransfer(key,false,async()=>{uploads++;return {uploaded:true,available:true,complete:true}})
  const unchanged=assert.rejects(foreground,error=>error===failure);release();await Promise.all([rejected,unchanged]);assert.equal(uploads,0)
 }
})

test('brigade uploads report typed background pause before finalization at either status or chunk boundary',async()=>{
 const {uploadTacticalReplay}=await import('../src/game/tactics/replay-upload'),{auth}=await import('../src/firebase/config')
 const previousUser=auth.currentUser,previousFetch=globalThis.fetch
 try{
  ;(auth as any).currentUser={uid,getIdToken:async()=> 'fixture-token'}
  for(const stopAt of ['replay-status','replay-chunk']){
   let allowed=true;const actions:string[]=[]
   globalThis.fetch=async(_path,init)=>{const body=JSON.parse(init!.body as string);actions.push(body.action);if(body.action===stopAt)allowed=false;return Response.json({saved:false})}
   await assert.rejects(()=>uploadTacticalReplay(brigadeTape('pause-at-'+stopAt),uid,()=>allowed),(error:any)=>error.code==='REPLAY_BACKGROUND_PAUSED')
   assert.equal(actions.includes('replay-finish'),false)
  }
 }finally{(auth as any).currentUser=previousUser;globalThis.fetch=previousFetch}
})

test('a catalog-only staff report uses the owner report battle id and mode returned by replay-status',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 f.sql.prepare('UPDATE brigade_reports SET payload=? WHERE uid=? AND id=?').run(JSON.stringify({id,count:1,battle:{id:'TRAIN-linked',mode:'training'}}),uid,id)
 const reads:string[]=[]
 const result=await attachBattalionReplay(uid,{id,source:'reports'},{owner:()=>uid,request:f.request,readReplay:async(key,mode)=>{reads.push(mode+':'+key);return {recording:tape(),remoteAvailable:false}}})
 assert.deepEqual(reads,['training:TRAIN-linked']);assert.equal(result.complete,true)
})
