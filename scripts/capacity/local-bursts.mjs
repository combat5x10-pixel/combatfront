// node --import tsx scripts/capacity/local-bursts.mjs
// Local handlers only. One serialized SQLite worker, synthetic auth and a
// fixed 3 ms response delay per database call. No production endpoint.
import assert from 'node:assert/strict'
import {Worker} from 'node:worker_threads'
import {once} from 'node:events'
import {handleBrigadeRequest} from '../../server/brigade.mjs'
import {handleAdmissionRequest} from '../../server/admission.mjs'

globalThis.fetch=async()=>{throw Error('Network forbidden')}
const worker=new Worker(new URL('./sqlite-worker.mjs',import.meta.url),{workerData:{database:':memory:',migrations:'drizzle'}})
const pending=new Map(),width=32,rounds=12,delayMs=3
let sequence=0,trips=0,sql=0,sqlMs=0,now=2000000000000
function call(op){
 const id=++sequence
 return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});worker.postMessage({...op,id})})
}
function prepare(sql,values=[]){
 return {sql,values,bind:(...args)=>prepare(sql,args),
  ...Object.fromEntries(['first','run','all'].map(method=>[method,()=>call({sql,values,method})]))}
}
const DB={prepare,batch:rows=>call({batch:rows.map(({sql,values})=>({sql,values,method:'run'}))})}
const deps={verifyPlayer:async uid=>({uid}),now:()=>now}
async function request(path,uid,body){
 const headers={authorization:'Bearer '+uid,'content-type':'application/json','x-combat-language':'ru','x-combat-tactical-rules':'1','x-combat-defense-rules':'2','x-combat-terrain-rules':'2','x-combat-reserve-intake':'1','x-combat-artillery-mobility':'1'}
 const req=new Request('https://local.invalid/api/'+path,{method:body?'POST':'GET',headers,body:JSON.stringify(body)})
 const res=path==='admission'?await handleAdmissionRequest(req,{DB,MULTIPLAYER_MAX_SESSIONS:width},deps):await handleBrigadeRequest(req,{DB},deps)
 const data=await res.json()
 assert.equal(res.status,200,JSON.stringify(data).slice(0,200))
 return data
}
const wave=(fn,n=width)=>Promise.all(Array.from({length:n},(_,i)=>fn(i)))
const admission=(i,action)=>request('admission','player-'+i,{action,sessionId:'session-local-test-'+i})
async function measure(label,fn){
 const samples=[]
 await wave(i=>fn(i,0))
 trips=sql=sqlMs=0
 for(let r=1;r<=rounds;r++)await wave(async i=>{
  const start=performance.now()
  await fn(i,r)
  samples.push(performance.now()-start)
 })
 samples.sort((a,b)=>a-b)
 const pct=p=>+samples[Math.ceil(samples.length*p)-1].toFixed(2)
 console.log({label,width,delayMs,n:samples.length,trips,sql,sqlMs:+sqlMs.toFixed(2),p50:pct(.5),p95:pct(.95),p99:pct(.99)})
}
try{
 assert.ok((await once(worker,'message'))[0].ready)
 worker.on('message',m=>{
  const p=pending.get(m.id)
  pending.delete(m.id)
  trips++;sql+=m.sqlOperations;sqlMs+=m.sqlMs
  setTimeout(()=>m.error?p.reject(Error(m.error)):p.resolve(m.value),delayMs)
 })
 const rooms=await wave(async i=>{
  const host='host-'+i
  const {code}=await request('brigade/create',host,{count:9,officers:'people',difficulty:'exam',seat:{side:'blue',sector:-1}})
  const path='brigade/'+code
  await request(path+'/join','guest-'+i,{side:'red',sector:-1,nickname:'Guest'})
  await request(path+'/start',host,{})
  return path
 })
 await measure('guest poll',async i=>assert.equal((await request(rooms[i]+'?version=0','guest-'+i)).snapshot,null))
 await measure('command',async(i,r)=>assert.ok((await request(rooms[i]+'/command','guest-'+i,{requestId:'local-command-'+r,command:{type:'cross',sector:0}})).accepted))
 await wave(async i=>assert.equal((await request(rooms[i],'host-'+i)).commands.length,rounds+1))
 await wave(async i=>assert.ok((await admission(i,'claim')).admitted))
 await wave(async i=>assert.equal((await admission(i+width,'claim')).admitted,false),128)
 now+=45000
 await measure('heartbeat',async i=>assert.ok((await admission(i,'heartbeat')).admitted))
}finally{await worker.terminate()}
