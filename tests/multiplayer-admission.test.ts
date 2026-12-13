import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {claimAdmission,enforceAdmission,handleAdmissionRequest} from '../server/admission.mjs'
import {admissionWaitCoordinator} from '../src/game/admissionWait'

function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync('drizzle/0027_multiplayer_admission.sql','utf8'))
 const statement=(text:string,values:any[]=[])=>{
  const q=sql.prepare(text)
  const execute=()=>/^\s*SELECT/i.test(text)?{results:q.all(...values)}:{meta:{changes:Number(q.run(...values).changes)},results:[]}
  return {bind:(...args:any[])=>statement(text,args),first:async()=>q.get(...values)??null,all:async()=>({results:q.all(...values)}),run:async()=>execute(),execute}
 }
 const db={prepare:statement,async batch(items:any[]){sql.exec('BEGIN');try{const results=items.map(x=>x.execute());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}}
 return {sql,db,close:()=>sql.close()}
}
const session=(n:number)=>`admission-session-${n}`
test('atomic claims cap sessions and preserve FIFO when later waiter polls first',async()=>{
 const f=fixture();try{
  const results=await Promise.all(Array.from({length:12},(_,i)=>claimAdmission(f.db,'player-'+i,session(i),2,1000)))
  assert.equal(results.filter(x=>x.admitted).length,2)
  assert.equal(results[2].position,1);assert.equal(results[11].position,10)
  await f.db.prepare('DELETE FROM multiplayer_admission_sessions WHERE session_id=?').bind(session(0)).run()
  assert.equal((await claimAdmission(f.db,'player-11',session(11),2,1100)).admitted,false)
  assert.equal((await claimAdmission(f.db,'player-2',session(2),2,1100)).admitted,true)
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM multiplayer_admission_sessions WHERE admitted_until>?').get(1100)!.n,2)
 }finally{f.close()}
})
test('heartbeat renews an admitted session even after capacity is reduced; no eviction',async()=>{
 const f=fixture();try{
  await claimAdmission(f.db,'a',session(1),2,1000);await claimAdmission(f.db,'b',session(2),2,1000)
  assert.equal((await claimAdmission(f.db,'a',session(1),1,10000)).admitted,true)
  assert.equal((await claimAdmission(f.db,'b',session(2),1,10000)).admitted,true)
  assert.equal((await claimAdmission(f.db,'c',session(3),1,10000)).admitted,false)
  assert.equal((await claimAdmission(f.db,'c',session(3),1,200001)).admitted,true)
 }finally{f.close()}
})
test('an expired queued tab no longer blocks live waiters and identities cannot steal leases',async()=>{
 const f=fixture();try{
  await claimAdmission(f.db,'host',session(1),1,1000)
  await claimAdmission(f.db,'stale',session(2),1,1000)
  await assert.rejects(()=>claimAdmission(f.db,'thief',session(1),1,2000),{status:403})
  await f.db.prepare('DELETE FROM multiplayer_admission_sessions WHERE uid=?').bind('host').run()
  assert.equal((await claimAdmission(f.db,'live',session(3),1,92000)).admitted,true)
 }finally{f.close()}
})
test('HTTP gate checks session owner and expiry, disabled gate performs no database work',async()=>{
 const f=fixture();try{
  const request=new Request('https://game.test/api/brigade/create',{headers:{'x-combat-session':session(1)}})
  await enforceAdmission(request,{},'owner',1000)
  await assert.rejects(()=>enforceAdmission(request,{DB:f.db,MULTIPLAYER_MAX_SESSIONS:'1'},'owner',1000),{status:429})
  await claimAdmission(f.db,'owner',session(1),1,1000)
  await enforceAdmission(request,{DB:f.db,MULTIPLAYER_MAX_SESSIONS:'1'},'owner',1000)
  await assert.rejects(()=>enforceAdmission(request,{DB:f.db,MULTIPLAYER_MAX_SESSIONS:'1'},'other',1000),{status:429})
  await assert.rejects(()=>enforceAdmission(request,{DB:f.db,MULTIPLAYER_MAX_SESSIONS:'1'},'owner',181001),{status:429})
 }finally{f.close()}
})
test('endpoint authenticates claims and releases only the callers own session',async()=>{
 const f=fixture();try{
  const env={DB:f.db,MULTIPLAYER_MAX_SESSIONS:'2'}
  const req=(uid:string,action:string,origin?:string)=>new Request('https://game.test/api/admission',{method:'POST',headers:{authorization:'Bearer test-admission-'+uid,...(origin?{origin}:{})},body:JSON.stringify({sessionId:session(77),action})})
  const deps={now:()=>1000,verifyPlayer:async(token:string)=>({uid:token})}
  assert.equal((await handleAdmissionRequest(req('alice','claim'),env,deps)).status,200)
  assert.equal((await handleAdmissionRequest(req('bob','claim'),env,deps)).status,403)
  assert.equal((await handleAdmissionRequest(req('bob','release'),env,deps)).status,200)
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM multiplayer_admission_sessions').get()!.n,1)
  assert.equal((await handleAdmissionRequest(req('alice','claim','https://foreign.test'),env,deps)).status,403)
  assert.equal((await handleAdmissionRequest(new Request('https://game.test/api/admission',{method:'POST'}),env,deps)).status,401)
  await handleAdmissionRequest(req('alice','release'),env,deps)
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM multiplayer_admission_sessions').get()!.n,0)
 }finally{f.close()}
})
test('off mode is compatible without schema/auth and malformed config fails closed',async()=>{
 const request=()=>new Request('https://game.test/api/admission',{method:'POST',body:'{}'})
 assert.deepEqual((await (await handleAdmissionRequest(request(),{})).json()).enabled,false)
 assert.equal((await handleAdmissionRequest(request(),{MULTIPLAYER_MAX_SESSIONS:'NaN'})).status,503)
 const source=readFileSync('src/scenes/LobbyScene.ts','utf8')
 const mount=source.slice(source.indexOf('  mount('),source.indexOf('  unmount('))
 assert.ok(!mount.includes('onWaitingRooms('),'idle lobby must not subscribe before admission')
 assert.ok(source.includes('waitForOnlineAdmission(activation.signal)'))
})
test('a new waiter after scene abort waits for old cleanup and receives its own admission result',async()=>{
 const first=new AbortController(),second=new AbortController();let calls=0,finishOld:(result:boolean)=>void=()=>{}
 const start=admissionWaitCoordinator(async()=>{calls++;if(calls===1)return new Promise<boolean>(resolve=>{finishOld=resolve});return true})
 const old=start(first.signal);assert.equal(start(first.signal),old);await Promise.resolve()
 first.abort();const next=start(second.signal);assert.equal(calls,1)
 finishOld(true);assert.equal(await old,false,'late success is canceled');assert.equal(await next,true);assert.equal(calls,2)
 assert.equal(await start(first.signal),false);assert.equal(calls,2)
})
test('explicit release cancels both an in-flight wait and its queued successor',async()=>{
 let calls=0,finishOld:(result:boolean)=>void=()=>{}
 const start=admissionWaitCoordinator(async()=>{calls++;return new Promise<boolean>(resolve=>{finishOld=resolve})})
 const old=start(undefined,'old-owner');await Promise.resolve()
 const successor=start(undefined,'new-owner');start.cancel();finishOld(true)
 assert.equal(await old,false);assert.equal(await successor,false);assert.equal(calls,1)
})
test('different scene signals and account owners never share an admitted wait',async()=>{
 const signal=new AbortController().signal;let calls=0,finishOld:(result:boolean)=>void=()=>{}
 const start=admissionWaitCoordinator(async()=>{calls++;return calls===1?new Promise<boolean>(resolve=>{finishOld=resolve}):true})
 const old=start(signal,'alice');await Promise.resolve()
 const next=start(signal,'bob');finishOld(true)
 assert.equal(await old,false);assert.equal(await next,true);assert.equal(calls,2)
 const third=await start(new AbortController().signal,'bob');assert.equal(third,true);assert.equal(calls,3)
})
test('expired verified JWT identity is never accepted from admission cache',async()=>{
 const f=fixture();try{
  let now=1000,verified=0
  const jwt='test.'+btoa(JSON.stringify({exp:2}))+'.signature'
  const req=()=>new Request('https://game.test/api/admission',{method:'POST',headers:{authorization:'Bearer '+jwt},body:JSON.stringify({action:'claim',sessionId:session(99)})})
  const deps={now:()=>now,verifyPlayer:async()=>{verified++;if(now>=2000)throw Object.assign(Error('Expired'),{status:401});return {uid:'expiry-user'}}}
  const env={DB:f.db,MULTIPLAYER_MAX_SESSIONS:'2'}
  assert.equal((await handleAdmissionRequest(req(),env,deps)).status,200)
  now=1500;assert.equal((await handleAdmissionRequest(req(),env,deps)).status,200);assert.equal(verified,1)
  now=2001;assert.equal((await handleAdmissionRequest(req(),env,deps)).status,401);assert.equal(verified,2)
 }finally{f.close()}
})

test('heartbeat renews only live owned leases and cannot reoccupy a released slot',async()=>{
 const f=fixture();try{
  const env={DB:f.db,MULTIPLAYER_MAX_SESSIONS:'1'}
  const send=(uid:string,action:string,now:number)=>handleAdmissionRequest(new Request('https://game.test/api/admission',{
   method:'POST',headers:{authorization:'Bearer '+uid},body:JSON.stringify({sessionId:session(10),action}),
  }),env,{now:()=>now,verifyPlayer:async(token:string)=>({uid:token})})
  const lease=()=>f.sql.prepare('SELECT admitted_until FROM multiplayer_admission_sessions WHERE session_id=?').get(session(10))?.admitted_until
  assert.equal((await send('a','claim',1000)).status,200)
  assert.equal((await send('b','heartbeat',2000)).status,429)
  assert.equal(lease(),181000)
  assert.equal((await send('a','heartbeat',46000)).status,200)
  assert.equal((await send('a','heartbeat',45000)).status,200)
  assert.equal(lease(),226000)
  assert.equal((await send('a','heartbeat',226000)).status,429)
  assert.equal((await send('a','claim',230000)).status,200)
  assert.equal((await send('a','release',231000)).status,200)
  assert.equal((await send('a','heartbeat',232000)).status,429)
  assert.equal(lease(),undefined)
 }finally{f.close()}
})
