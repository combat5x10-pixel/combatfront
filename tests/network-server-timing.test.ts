import test from 'node:test'
import assert from 'node:assert/strict'
import {measureNetworkRequest} from '../server/network-timing.mjs'
import {networkResponse,networkDiagnostics,networkRequestStarted} from '../src/game/networkDiagnostics'

test('server timing sums DB awaits, unwraps batches, and reports route duration without SQL or user data',async()=>{
 let clock=0;const originals=new Set<object>()
 const stmt=()=>{const value={bind:(_secret:string)=>stmt(),async first(){clock+=3;return {n:1}},async run(){clock+=7;return {changes:1}}};originals.add(value);return value}
 const env={DB:{prepare:(_sql:string)=>stmt(),async batch(statements:any[]){assert.ok(statements.every(s=>originals.has(s)));return Promise.all(statements.map(s=>s.run()))}}}
 const response=await measureNetworkRequest(env,async(measured:any)=>{
  const one=await measured.DB.prepare('SELECT private FROM secret WHERE uid=?').bind('secret-user').first();assert.equal(one.n,1)
  await measured.DB.batch([measured.DB.prepare('private INSERT').bind('one'),measured.DB.prepare('private UPDATE').bind('two')]);clock+=13
  return Response.json({ok:true})
 },()=>clock)
 assert.equal(response.headers.get('server-timing'),'app;dur=30.00, db;dur=17.00, db-queries;desc="2"')
 assert.doesNotMatch(response.headers.get('server-timing')!,/private|secret|INSERT|uid/)
 networkResponse(200,40,response.headers.get('server-timing'))
 const metrics=networkDiagnostics();assert.equal(metrics.serverRoute!.p50,30);assert.equal(metrics.serverDatabase!.p50,17);assert.equal(metrics.requestRoundTrip!.p50,40)
 const end=networkRequestStarted();assert.equal(networkDiagnostics().pendingRequests,1);end();end();assert.equal(networkDiagnostics().pendingRequests,0)
})

test('native SQL metadata is separate from awaited round trips and reports partial coverage',async()=>{
 let clock=0
 const statement=(result:any,wait:number):any=>({bind(){return this},async all(){clock+=wait;return result},async run(){clock+=wait;return result},async first(){clock+=wait;return {meta:{timings:{sql_duration_ms:999}},value:'row metadata is user data'}}})
 const first=statement({results:[{n:1}],meta:{duration:4,timings:{sql_duration_ms:1.25}}},100)
 const second=statement({results:[],meta:{duration:3,timings:{sql_duration_ms:0}}},70)
 const legacy=statement({results:[],meta:{duration:2}},50)
 const missing=statement({results:[],meta:{duration:null,timings:{sql_duration_ms:NaN}}},20)
 const env={DB:{prepare(name:string){return ({first,second,legacy,missing} as any)[name]},async batch(rows:any[]){const result=[];for(const row of rows)result.push(await row.run());return result}}}
 const response=await measureNetworkRequest(env,async(measured:any)=>{
  assert.equal((await measured.DB.prepare('first').all()).results[0].n,1)
  await measured.DB.batch([measured.DB.prepare('second'),measured.DB.prepare('legacy')])
  await measured.DB.prepare('missing').all()
  await measured.DB.prepare('first').first()
  return Response.json({ok:true})
 },()=>clock)
 assert.equal(response.headers.get('server-timing'),'app;dur=340.00, db;dur=340.00, db-queries;desc="4", db-sql;dur=1.25, db-sql-samples;desc="2", db-exec;dur=9.00, db-exec-samples;desc="3"')
 assert.doesNotMatch(response.headers.get('server-timing')!,/999|NaN|user|metadata/)
})

test('failed database awaits are timed without inventing native SQL durations',async()=>{
 let clock=0
 const env={DB:{prepare(){return {async all(){clock+=75;throw Error('private database failure')}}}}}
 const response=await measureNetworkRequest(env,async(measured:any)=>{
  await assert.rejects(measured.DB.prepare('private statement').all(),/private database failure/)
  return Response.json({error:'unavailable'},{status:503})
 },()=>clock)
 assert.equal(response.headers.get('server-timing'),'app;dur=75.00, db;dur=75.00, db-queries;desc="1"')
})
