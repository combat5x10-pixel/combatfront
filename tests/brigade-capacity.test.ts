import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {handleBrigadeRequest} from '../server/brigade.mjs'
import {createBrigade,tickBrigade} from '../src/game/brigade/model'
import {compactBrigadeSnapshot} from '../src/game/brigade/snapshot'

const snapshotMarker='capacity-test-large-checkpoint-must-stay-in-database'

function fixture(environment:Record<string,unknown>={}){
 const sql=new DatabaseSync(':memory:')
 for(const name of readdirSync('drizzle').filter(name=>name.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+name,'utf8'))
 const prefix='capacity-'+crypto.randomUUID()+'-',verificationCalls=new Map<string,number>(),blobs=new Map<string,string>()
 const metrics={roundtrips:0,snapshotReturned:false,snapshotWithCommands:false,replayReads:0,replayWrites:0}
 let now=2_000_000_000_000,rejectVerification=false
 const execute=(query:string,values:any[],method:'first'|'all'|'run'|'raw')=>{
  const prepared=sql.prepare(query)
  if(prepared.columns().length){
   const results=prepared.all(...values)
   if(JSON.stringify(results).includes(snapshotMarker))metrics.snapshotReturned=true
   if(results.some(row=>typeof row.snapshot==='string'&&row.snapshot.includes(snapshotMarker)&&typeof row.commands_json==='string'&&row.commands_json!=='[]'))metrics.snapshotWithCommands=true
   if(method==='first')return results[0]??null
   if(method==='raw')return results.map(row=>Object.values(row))
   return {results,success:true,meta:{duration:.1,changes:0}}
  }
  const changed=prepared.run(...values)
  return {results:[],success:true,meta:{duration:.1,changes:Number(changed.changes)}}
 }
 type Statement={query:string;values:any[];bind:(...values:any[])=>Statement;first:()=>Promise<any>;all:()=>Promise<any>;run:()=>Promise<any>;raw:()=>Promise<any>}
 const statement=(query:string,values:any[]=[]):Statement=>({query,values,bind:(...bound:any[])=>statement(query,bound),
  async first(){metrics.roundtrips++;return execute(query,values,'first')},
  async all(){metrics.roundtrips++;return execute(query,values,'all')},
  async run(){metrics.roundtrips++;return execute(query,values,'run')},
  async raw(){metrics.roundtrips++;return execute(query,values,'raw')},
 })
 const DB={prepare:statement,async batch(statements:Statement[]){
  metrics.roundtrips++;sql.exec('BEGIN')
  try{const results=statements.map(s=>execute(s.query,s.values,'all'));sql.exec('COMMIT');return results}
  catch(error){sql.exec('ROLLBACK');throw error}
 }}
 const REPLAYS={
  async put(key:string,value:string){metrics.replayWrites++;blobs.set(key,value)},
  async get(key:string){metrics.replayReads++;const value=blobs.get(key);return value?{json:async()=>JSON.parse(value)}:null},
 }
 const uid=(user:string)=>prefix+user
 const callToken=async(path:string,token:string,body?:unknown,headers:Record<string,string>={})=>{
  const response=await handleBrigadeRequest(new Request('https://capacity.test/api/brigade/'+path,{
   method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json',
    'x-combat-tactical-rules':'1','x-combat-defense-rules':'2','x-combat-terrain-rules':'2','x-combat-reserve-intake':'1','x-combat-artillery-mobility':'1','x-combat-brigade-forces':'1',...headers},
   body:body===undefined?undefined:JSON.stringify(body),
  }),{...environment,DB,REPLAYS},{now:()=>now,verifyPlayer:async(token:string)=>{
   verificationCalls.set(token,(verificationCalls.get(token)??0)+1)
   if(rejectVerification)throw Object.assign(Error('revoked'),{status:401})
   return {uid:token}
  }})
  return {status:response.status,data:await response.json()}
 }
 const call=(path:string,user:string,body?:unknown,headers:Record<string,string>={})=>callToken(path,uid(user),body,headers)
 const create=async(side='blue',sector=-1,headers:Record<string,string>={})=>{
  const made=await call('create','host',{count:9,officers:'people',difficulty:'exam',seat:{side,sector}},headers)
  assert.equal(made.status,200)
  return made.data.code as string
 }
 const resetMetrics=()=>Object.assign(metrics,{roundtrips:0,snapshotReturned:false,snapshotWithCommands:false,replayReads:0,replayWrites:0})
 return {sql,call,callToken,create,uid,metrics,resetMetrics,blobs,verificationCalls,
  advance:(milliseconds:number)=>{now+=milliseconds},now:()=>now,rejectVerification:()=>{rejectVerification=true}}
}

test('concurrent retries of the same brigade order all acknowledge one row',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const code=await f.create()
 assert.equal((await f.call(code+'/start','host',{})).status,200)
 const order={requestId:'same-command-0001',command:{type:'cross',sector:0}}
 const replies=await Promise.all(Array.from({length:16},()=>f.call(code+'/command','host',order)))
 const rows=f.sql.prepare('SELECT id FROM brigade_commands WHERE room=?').all(code)
 assert.equal(rows.length,1)
 for(const reply of replies){
  assert.equal(reply.status,200)
  assert.deepEqual(reply.data,{accepted:true,id:rows[0].id,requestId:order.requestId})
 }
})

test('brigade hot command and replay routes retain access and deduplication without loading the old checkpoint',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const code=await f.create()
 assert.equal((await f.call(code+'/join','guest',{side:'red',sector:-1,nickname:'Guest'})).status,200)
 assert.equal((await f.call(code+'/start','host',{})).status,200)
 const key='archive-block-0001'
 f.sql.prepare('UPDATE brigade_rooms SET snapshot=? WHERE code=?').run(JSON.stringify({recording:{replayBlocks:[key]},padding:snapshotMarker+'x'.repeat(250_000)}),code)
 const command={requestId:'capacity-command-0001',command:{type:'cross',sector:0}}
 f.resetMetrics()
 const accepted=await f.call(code+'/command','guest',command)
 assert.equal(accepted.status,200);assert.equal(accepted.data.accepted,true)
 assert.equal(f.metrics.snapshotReturned,false,'command authorization must not transfer the existing checkpoint')
 assert.equal(f.metrics.roundtrips,2,'one context read and one durable insert with receipt')
 const duplicate=await f.call(code+'/command','guest',command)
 assert.equal(duplicate.status,200);assert.equal(duplicate.data.id,accepted.data.id)
 assert.equal((await f.call(code+'/command','guest',{...command,command:{type:'cross',sector:1}})).status,409)
 assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM brigade_commands WHERE room=?').get(code)!.n,1)
 assert.equal((await f.call(code+'/command','stranger',command)).status,403)

 const block={key,start:0,frames:[{seconds:0}],events:[]}
 f.resetMetrics()
 assert.equal((await f.call(code+'/replay','host',block)).status,200)
 assert.equal(f.metrics.snapshotReturned,false,'R2 upload authorization must not transfer the existing checkpoint')
 assert.equal(f.metrics.replayWrites,1)
 assert.ok(f.metrics.roundtrips<=1,'replay upload should require one database context read')
 assert.equal((await f.call(code+'/replay','guest',block)).status,403)
 assert.equal((await f.call(code+'/replay','stranger',block)).status,403)
 assert.equal(f.metrics.replayWrites,1,'unauthorized uploads cannot overwrite a stored block')
 assert.equal((await f.call(code+'/replay','guest')).status,403)
 assert.equal((await f.call(code+'/replay','stranger')).status,403)
 assert.equal(f.metrics.replayReads,0,'unauthorized reads must not reach R2')

 f.resetMetrics()
 const restored=await f.call(code+'/replay','host')
 assert.equal(restored.status,200);assert.deepEqual(restored.data.blocks,[block])
 assert.equal(f.metrics.snapshotReturned,false,'replay reads need the manifest, not the live checkpoint')
 f.sql.prepare("UPDATE brigade_rooms SET status='finished' WHERE code=?").run(code)
 assert.deepEqual((await f.call(code+'/replay','guest')).data.blocks,[block],'members retain completed replay access')
 assert.equal((await f.call(code+'/replay','stranger')).status,403)
})

test('joined room context preserves private rosters, durable sides and legacy membership backfill',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const code=await f.create('red',8)
 assert.equal((await f.call(code+'/join','red-friend',{side:'red',sector:2,nickname:'Red secret'})).status,200)
 assert.equal((await f.call(code+'/join','blue-member',{side:'blue',sector:1,nickname:'Blue visible'})).status,200)
 assert.equal((await f.call(code+'/select-side','blue-visitor',{side:'blue'})).status,200)
 f.resetMetrics()
 const own=await f.call(code,'blue-visitor')
 assert.equal(own.status,200);assert.equal(own.data.me,null);assert.equal(own.data.ownSide,'blue')
 assert.deepEqual(own.data.members.map((m:any)=>m.nickname),['Blue visible'])
 assert.ok(own.data.members.every((m:any)=>m.uid===undefined))
 assert.equal(own.data.controlledSeats,undefined);assert.equal(own.data.config.briefings,undefined)
 assert.ok(!JSON.stringify(own.data).includes('Red secret'))
 assert.ok(f.metrics.roundtrips<=1,'room, membership and durable side should share the context read')
 const outsider=await f.call(code,'unknown')
 assert.deepEqual(outsider.data.members,[]);assert.equal(outsider.data.ownSide,null)

 assert.equal((await f.call(code+'/join','probe',{side:'red',sector:2})).status,409)
 assert.equal((await f.call(code+'/join','probe',{side:'blue',sector:3})).status,403,'failed occupied join still fixes the side')
 assert.equal((await f.call(code+'/leave','blue-member',{})).status,200)
 assert.equal((await f.call(code+'/join','blue-member',{side:'red',sector:3})).status,403)
 assert.equal((await f.call(code+'/join','blue-member',{side:'blue',sector:1})).status,200)

 f.sql.prepare('DELETE FROM brigade_sides WHERE room=? AND uid=?').run(code,f.uid('host'))
 const legacy=await f.call(code,'host')
 assert.equal(legacy.status,200);assert.equal(legacy.data.ownSide,'red')
 assert.equal(f.sql.prepare('SELECT side FROM brigade_sides WHERE room=? AND uid=?').get(code,f.uid('host'))!.side,'red')
 assert.equal((await f.call(code+'/start','host',{})).status,200)
 const playing=await f.call(code,'host')
 assert.equal(playing.data.controlledSeats.length,3)
 assert.ok(playing.data.controlledSeats.every((s:any)=>s.uid===undefined&&s.nickname===undefined))
 assert.equal((await f.call(code,'blue-member')).data.controlledSeats,undefined)
})

test('polls page host commands after the durable ack without transferring unchanged checkpoints or repeating context reads',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const code=await f.create()
 assert.equal((await f.call(code+'/join','guest',{side:'red',sector:-1})).status,200)
 assert.equal((await f.call(code+'/start','host',{})).status,200)
 f.sql.prepare('UPDATE brigade_rooms SET snapshot=?,version=7,ack=10 WHERE code=?').run(JSON.stringify({padding:snapshotMarker+'x'.repeat(250_000)}),code)
 const insert=f.sql.prepare('INSERT INTO brigade_commands(room,uid,side,sector,payload,request_id) VALUES (?,?,?,?,?,?)')
 for(let i=1;i<=130;i++)insert.run(code,f.uid('guest'),'red',-1,JSON.stringify({type:'cross',sector:i%9}),'poll-command-'+String(i).padStart(4,'0'))
 const path=(after:number)=>`${code}?version=7&after=${after}&snapshot=compact`

 f.resetMetrics()
 const first=await f.call(path(5),'host'),hostReads=f.metrics.roundtrips
 assert.equal(first.status,200);assert.equal(first.data.snapshot,null)
 assert.deepEqual(first.data.commands.map((command:any)=>command.id),Array.from({length:100},(_,i)=>i+11),'saved ack takes precedence over an older client cursor and the page is ordered and bounded')
 assert.deepEqual(first.data.commands[0].command,{type:'cross',sector:11%9})
 assert.equal(first.data.commands[0].requestId,'poll-command-0011')
 assert.equal(f.metrics.snapshotReturned,false,'an unchanged version must not return the stored checkpoint from D1')
 assert.ok(hostReads<=1,'host metadata, roster and command page share one round trip')

 f.resetMetrics()
 const later=await f.call(path(115),'host')
 assert.deepEqual(later.data.commands.map((command:any)=>command.id),Array.from({length:15},(_,i)=>i+116),'a newer client cursor takes precedence over the saved ack')
 assert.ok(f.metrics.roundtrips<=1)
 f.resetMetrics()
 const guest=await f.call(path(0),'guest'),guestReads=f.metrics.roundtrips
 assert.equal(guest.status,200);assert.deepEqual(guest.data.commands,[]);assert.equal(guest.data.snapshot,null)
 assert.equal(f.metrics.snapshotReturned,false)
 assert.ok(guestReads<=1,'guest polling also uses one context read')

 f.resetMetrics()
 const recovery=await f.call(`${code}?version=-1&snapshot=packed`,'host'),recoveryReads=f.metrics.roundtrips
 assert.equal(recovery.status,200)
 assert.equal(recovery.data.snapshot.padding,snapshotMarker+'x'.repeat(250_000))
 assert.deepEqual(recovery.data.commands.map((command:any)=>command.id),Array.from({length:100},(_,i)=>i+11))
 assert.equal(f.metrics.snapshotReturned,true,'host recovery must actually retrieve its saved checkpoint')
 assert.equal(f.metrics.snapshotWithCommands,false,'a large checkpoint must not share one D1 result row with the command backlog')
 assert.equal(recoveryReads,2,'host recovery reads the checkpoint and command backlog separately')

 f.advance(5_000)
 const heartbeatReads:number[]=[]
 for(const user of ['host','guest']){
  f.resetMetrics()
  const polled=await f.call(path(115),user)
  assert.equal(polled.status,200);assert.equal(polled.data.snapshot,null)
  assert.equal(f.metrics.snapshotReturned,false)
  assert.ok(f.metrics.roundtrips<=2,'a due heartbeat adds at most one write to the context read')
  assert.equal(f.sql.prepare('SELECT seen FROM brigade_members WHERE room=? AND uid=?').get(code,f.uid(user))!.seen,f.now())
  heartbeatReads.push(f.metrics.roundtrips)
 }
 t.diagnostic(`D1 round trips: host poll ${hostReads}, guest poll ${guestReads}, recovery ${recoveryReads}, due heartbeat host/guest ${heartbeatReads.join('/')}`)
})

test('snapshot writes preserve host-only access, optimistic concurrency, monotonic ack and full legacy payloads',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const code=await f.create()
 assert.equal((await f.call(code+'/join','guest',{side:'red',sector:-1})).status,200)
 assert.equal((await f.call(code+'/start','host',{})).status,200)
 const initial=(await f.call(code,'host')).data,state=createBrigade(initial.config,true)
 const cmd=await f.call(code+'/command','guest',{requestId:'capacity-cas-command',command:{type:'cross',sector:0}})
 assert.equal(cmd.status,200)
 const first={snapshot:compactBrigadeSnapshot(state),version:0,ack:cmd.data.id}
 assert.equal((await f.call(code+'/sync','guest',first)).status,403)
 const racing=await Promise.all([f.call(code+'/sync','host',first),f.call(code+'/sync','host',first)])
 assert.deepEqual(racing.map(r=>r.status).sort(),[200,409])
 const saved=(await f.call(code+'?version=-1&snapshot=compact','guest')).data
 assert.equal(saved.version,1);assert.equal(saved.ack,cmd.data.id);assert.equal(saved.snapshot.tick,state.tick)
 assert.equal((await f.call(code+'?version=1&snapshot=compact','guest')).data.snapshot,null,'unchanged version omits the checkpoint')
 assert.equal((await f.call(code+'/sync','host',{...first,version:1,ack:0})).status,400)

 tickBrigade(state,.05)
 const oldClient=await f.call(code+'/sync','host',{snapshot:state,version:1,ack:cmd.data.id})
 assert.equal(oldClient.status,200);assert.equal(oldClient.data.version,2)
 const resumed=(await f.call(code+'?version=1','guest')).data
 assert.equal(resumed.snapshot.config.seed,initial.config.seed)
 assert.equal(resumed.snapshot.tick,state.tick);assert.equal(resumed.ack,cmd.data.id)
 assert.equal((await f.call(code+'/sync','host',{snapshot:state,version:1,ack:cmd.data.id})).status,409)
 assert.equal((await f.call(code,'stranger')).data.snapshot,undefined)
})

test('admission gates new rooms and members without interrupting existing seats, battle traffic or replay saves',async t=>{
 const f=fixture({MULTIPLAYER_MAX_SESSIONS:'2'});t.after(()=>f.sql.close())
 const createBody={count:9,officers:'people',difficulty:'exam',seat:{side:'blue',sector:-1}}
 const missing=await f.call('create','host',createBody)
 assert.equal(missing.status,429);assert.equal(missing.data.code,'admission_required')
 assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM brigade_rooms').get()!.n,0)
 const lease=(user:string)=>{
  const session=crypto.randomUUID()
  f.sql.prepare('INSERT INTO multiplayer_admission_sessions(session_id,uid,queued_at,expires_at,admitted_until) VALUES (?,?,?,?,?)')
   .run(session,f.uid(user),f.now(),f.now()+90_000,f.now()+180_000)
  return {'x-combat-session':session}
 }
 const hostLease=lease('host')
 assert.equal((await f.call('create','stranger',createBody,hostLease)).status,429,'a lease cannot be used by another verified identity')
 const code=await f.create('blue',-1,hostLease)
 const guestSeat={side:'red',sector:-1}
 assert.equal((await f.call(code+'/join','guest',guestSeat)).status,429)
 assert.equal((await f.call(code+'/join','guest',guestSeat,hostLease)).status,429)
 assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM brigade_members WHERE room=?').get(code)!.n,1)
 assert.equal((await f.call(code+'/join','guest',guestSeat,lease('guest'))).status,200)

 // Once admitted, the battle must survive a missing/expired lease service.
 f.sql.exec('DELETE FROM multiplayer_admission_sessions')
 assert.equal((await f.call(code+'/join','host',{side:'blue',sector:3})).status,200,'an existing member may change seats without a session header')
 assert.equal((await f.call(code+'/join','host',{side:'blue',sector:-1})).status,200)
 assert.equal((await f.call(code,'guest')).status,200)
 assert.equal((await f.call(code+'/start','host',{})).status,200)
 const room=await f.call(code,'host')
 assert.equal(room.status,200);assert.equal(room.data.status,'playing')
 const command=await f.call(code+'/command','guest',{requestId:'admission-existing-command',command:{type:'cross',sector:0}})
 assert.equal(command.status,200)
 assert.equal((await f.call(code,'host')).data.commands[0].requestId,'admission-existing-command')
 const state=createBrigade(room.data.config,true)
 const sync=await f.call(code+'/sync','host',{snapshot:compactBrigadeSnapshot(state),version:0,ack:command.data.id})
 assert.equal(sync.status,200);assert.equal(sync.data.version,1)
 assert.equal((await f.call(code+'?version=-1','guest')).data.version,1)
 const replay=await f.call(code+'/replay','host',{key:'admission-existing-replay',start:0,frames:[{seconds:0}],events:[]})
 assert.equal(replay.status,200);assert.equal(replay.data.saved,true)
 assert.equal(f.blobs.size,1)
})

test('bounded auth cache evicts cold entries without clearing active players and reverifies expired or revoked identities',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const lookup=(user:string)=>f.call('BABCDE',user)
 assert.equal((await lookup('oldest')).status,404)
 assert.equal((await lookup('hot')).status,404)
 for(let i=0;i<198;i++)assert.equal((await lookup('filler-'+i)).status,404)
 assert.equal((await lookup('hot')).status,404,'a hit refreshes only recency, not the verification TTL')
 assert.equal((await lookup('overflow')).status,404)
 assert.equal((await lookup('hot')).status,404)
 assert.equal(f.verificationCalls.get(f.uid('hot')),1,'adding another player must not flush a recently used verification')
 assert.equal((await lookup('oldest')).status,404)
 assert.equal(f.verificationCalls.get(f.uid('oldest')),2,'the least recently used entry is evicted at capacity')

 f.advance(60_001)
 assert.equal((await lookup('hot')).status,404)
 assert.equal(f.verificationCalls.get(f.uid('hot')),2)
 f.advance(60_001);f.rejectVerification()
 assert.equal((await lookup('hot')).status,401)
 assert.equal((await lookup('hot')).status,401,'failed reverification is never cached as a successful identity')
 assert.equal(f.verificationCalls.get(f.uid('hot')),4)
})

test('sync reuses a validated packed envelope without repacking or bypassing decoder and size limits',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const code=await f.create();assert.equal((await f.call(code+'/start','host',{})).status,200)
 const config=(await f.call(code,'host')).data.config,state=createBrigade(config,true)
 for(let i=0;i<8;i++)tickBrigade(state,.05)
 const wire=JSON.parse(JSON.stringify(compactBrigadeSnapshot(state)))
 // Full replacement rows are valid but deliberately not the encoder's chosen
 // smallest representation. Retaining them proves the server did not repack.
 const frames={format:'brigade-frames-v1',rows:wire.recording.frames.map((frame:any)=>[0,frame]),ignored:'not persisted'}
 wire.recording.frames=frames
 const accepted=await f.call(code+'/sync','host',{snapshot:wire,version:0,ack:0})
 assert.equal(accepted.status,200)
 const stored=JSON.parse(f.sql.prepare('SELECT snapshot FROM brigade_rooms WHERE code=?').get(code)!.snapshot as string)
 assert.deepEqual(stored.recording.frames,{format:frames.format,rows:frames.rows})
 assert.deepEqual(stored.config,{roomConfig:1})
 assert.ok(Array.isArray((await f.call(code+'?snapshot=compact','host')).data.snapshot.recording.frames),'old clients still receive ordinary arrays')
 const malformed=structuredClone(wire);malformed.recording.frames.rows.push([1,{constructor:[0,{}]},[]])
 assert.equal((await f.call(code+'/sync','host',{snapshot:malformed,version:1,ack:0})).status,400)
 const tooLarge=structuredClone(wire);tooLarge.recording.frames.rows[0][1].padding='x'.repeat(1_810_000)
 assert.equal((await f.call(code+'/sync','host',{snapshot:tooLarge,version:1,ack:0})).status,413)
 assert.equal(f.sql.prepare('SELECT version FROM brigade_rooms WHERE code=?').get(code)!.version,1,'rejected envelopes cannot advance the saved state')
})

test('auth cache expires at verified token expiry even when the ordinary cache TTL is longer',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const token=[Buffer.from(JSON.stringify({alg:'test'})).toString('base64url'),Buffer.from(JSON.stringify({exp:Math.floor(f.now()/1000)+5,jti:crypto.randomUUID()})).toString('base64url'),'test-signature'].join('.')
 assert.equal((await f.callToken('BABCDE',token)).status,404)
 f.advance(4_000)
 assert.equal((await f.callToken('BABCDE',token)).status,404)
 assert.equal(f.verificationCalls.get(token),1)
 f.advance(1_001)
 assert.equal((await f.callToken('BABCDE',token)).status,404)
 assert.equal(f.verificationCalls.get(token),2)
})
