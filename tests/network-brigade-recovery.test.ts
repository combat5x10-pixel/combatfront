import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {handleBrigadeRequest} from '../server/brigade.mjs'
import {BrigadeScene} from '../src/scenes/BrigadeScene'
import {auth} from '../src/firebase/config'
import {brigadeCommandReceipts} from '../src/game/brigade/commandReceipts'
import {networkDiagnostics} from '../src/game/networkDiagnostics'

function fixture(){
 const sql=new DatabaseSync(':memory:'),queries:string[]=[]
 for(const name of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+name,'utf8'))
 const statement=(query:string,values:any[]=[]):any=>({bind:(...args:any[])=>statement(query,args),async first(){queries.push(query);return sql.prepare(query).get(...values)},async all(){queries.push(query);return {results:sql.prepare(query).all(...values)}},async run(){queries.push(query);return {meta:sql.prepare(query).run(...values)}}})
 const DB={prepare:statement,async batch(statements:any[]){sql.exec('BEGIN');try{const results=[];for(const statement of statements)results.push(await statement.run());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}}
 const blobs=new Map(),REPLAYS={async put(k:string,v:string){blobs.set(k,v)},async get(k:string){return blobs.has(k)?{json:async()=>JSON.parse(blobs.get(k))}:null}}
 const route=(request:Request)=>handleBrigadeRequest(request,{DB,REPLAYS},{verifyPlayer:async(token:string)=>({uid:token})})
 const call=async(path:string,uid:string,body?:unknown,modern=true)=>{
  const res=await route(new Request('https://game.test/api/brigade/'+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+uid,'x-combat-terrain-rules':'2','x-combat-reserve-intake':'1','x-combat-artillery-mobility':'1',...(modern?{'x-combat-tactical-rules':'1'}:{})},body:body===undefined?undefined:JSON.stringify(body)}));return {status:res.status,data:await res.json()}
 }
 return {sql,queries,route,call}
}
const settle=()=>new Promise<void>(resolve=>setImmediate(resolve))

test('real brigade command path recovers a lost reply silently on success and reports a saved host rejection',async t=>{
 const {sql,route,call,queries}=fixture();const savedUser=auth.currentUser,savedFetch=globalThis.fetch,savedStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
 const storage=new Map<string,string>();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v)}})
 t.after(()=>{sql.close();Object.assign(auth,{currentUser:savedUser});globalThis.fetch=savedFetch;if(savedStorage)Object.defineProperty(globalThis,'localStorage',savedStorage);else delete (globalThis as any).localStorage})
 const created=await call('create','host',{count:9,officers:'people',difficulty:'exam',seat:{side:'blue',sector:-1}}),code=created.data.code
 assert.equal(created.status,200);assert.equal((await call(code,'host',undefined,false)).status,409,'old clients must not simulate the new tactical policy')
 assert.equal((await call(code+'/join','guest',{side:'red',sector:4})).status,200)
 assert.equal((await call(code+'/start','host',{})).status,200)
 const use=(uid:string)=>Object.assign(auth,{currentUser:{uid,getIdToken:async()=>uid}})
 let dropReply=false
 globalThis.fetch=async(input:any,options:any)=>{const request=new Request(new URL(String(input),'https://game.test'),options),response=await route(request);if(dropReply&&request.url.endsWith('/command')){dropReply=false;throw Error('response lost after commit')}return response}
 const make=()=>{const scene=new BrigadeScene() as any;scene.messages=[];Object.assign(scene,{data:{code,offline:false},abort:new AbortController(),root:{querySelector:()=>({textContent:''})},layout:'waiting'});scene.renderBattle=()=>{scene.layout='battle'};scene.message=(message:string)=>scene.messages.push(message);return scene}
 use('host');const host=make();await host.poll();await host.publish();assert.equal(host.version,1)
 use('guest');const guest=make();await guest.poll();assert.equal(guest.state.config.tacticalRules,1)
 dropReply=true;assert.equal(await guest.command({type:'signal',sector:4,level:'critical'}),true);await settle()
 const pending=guest.commandOutbox.entries[0];assert.ok(pending);assert.equal(pending.remoteId,undefined)
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM brigade_commands').get()!.n,1)
 use('host');await host.poll();assert.equal(host.state.sectors[4].signals.red,'critical');assert.equal(host.lastPublish,0,'processed commands request a snapshot on the next active frame')
 use('guest');await guest.poll();assert.equal(guest.commandOutbox.entries.length,1,'an unsaved host action is not acknowledged')
 const noticesBeforeAck=[...guest.messages]
 use('host');await host.publish()
 use('guest');await guest.poll();assert.equal(guest.commandOutbox.entries.length,0,'stable request ID acknowledges an action even without a transport reply')
 assert.deepEqual(guest.messages,noticesBeforeAck,'successful command processing must not cover the battlefield with a popup');assert.equal(networkDiagnostics().commands.find(x=>x.id===pending.id)?.phase,'applied')
 assert.equal(brigadeCommandReceipts(guest.state)[0].accepted,true)
 const key=guest.room.configKey,version=guest.version,config=guest.room.config
 const unchanged=await call(`${code}?version=${version}&configKey=${key}&snapshot=compact`,'guest')
 assert.equal(unchanged.status,200);assert.equal(unchanged.data.snapshot,null);assert.equal(unchanged.data.config,null)
 assert.ok(queries.some(query=>query.includes('CASE WHEN r.version>? AND m.uid IS NOT NULL THEN r.snapshot ELSE NULL END')),'unchanged snapshots are excluded in SQL, before transfer/parse')
 await guest.poll();assert.equal(guest.room.config,config,'null wire config resolves from the matching local config key')
 // The public protocol accepts this valid cell command; the authoritative game
 // rejects its effect because there are no friendly troops at the source.
 assert.equal(await guest.command({type:'deploy',sector:4,from:{col:0,row:10},to:{col:1,row:10},percent:25}),true);await settle()
 const rejected=guest.commandOutbox.entries[0];assert.ok(rejected.remoteId)
 use('host');await host.poll();await host.publish()
 use('guest');await guest.poll();assert.equal(guest.commandOutbox.entries.length,0)
 assert.equal(networkDiagnostics().commands.find(x=>x.id===rejected.id)?.phase,'rejected')
 assert.equal(brigadeCommandReceipts(guest.state).find(r=>r.requestId===rejected.id)?.accepted,false)
 assert.equal(guest.messages.length,noticesBeforeAck.length+1,'an authoritative rejection is still recorded (diagnostics only, never over the field)')
 assert.ok(guest.messages.at(-1))
 // HTTP success by itself cannot disguise a stalled host snapshot stream.
 guest.lastHostSnapshotAt=performance.now()-9000;await guest.poll()
 assert.equal(guest.commandConnectionReady(),false);assert.equal(await guest.command({type:'signal',sector:4,level:'danger'}),false)
 for(const scene of [guest,host]){scene.commandOutbox.close();scene.abort.abort()}
})

test('brigade retry is idempotent, rejects reused identity with different payload, and guards terminal rooms',async t=>{
 const {sql,call}=fixture();t.after(()=>sql.close())
 const created=await call('create','host',{count:9,officers:'people',difficulty:'exam',seat:{side:'blue',sector:0}}),code=created.data.code
 await call(code+'/start','host',{})
 const first={requestId:'same-request-001',command:{type:'signal',sector:0,level:'danger'}}
 const accepted=await call(code+'/command','host',first),retry=await call(code+'/command','host',first)
 assert.equal(accepted.status,200);assert.deepEqual(retry.data,accepted.data)
 assert.equal((await call(code+'/command','host',{...first,command:{...first.command,level:'critical'}})).status,409)
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM brigade_commands').get()!.n,1)
 await call(code+'/leave','host',{})
 assert.equal((await call(code+'/command','host',{...first,requestId:'new-request-002'})).status,409)
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM brigade_commands').get()!.n,1)
})
