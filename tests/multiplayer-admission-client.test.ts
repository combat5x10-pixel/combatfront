import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {createRequire as createTestRequire} from 'node:module'
import {resolve} from 'node:path'
import {runInNewContext} from 'node:vm'
import {admissionWaitCoordinator} from '../src/game/admissionWait'
import {withRequestDeadline} from '../src/game/requestDeadline'
import {readApiJson} from '../src/game/apiRequest'
const ts=createTestRequire(import.meta.url)(resolve('node_modules/typescript/lib/typescript.js'))
const code=ts.transpileModule(readFileSync('src/game/admission.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const user=(uid:string)=>({uid,getIdToken:async()=>uid+'-token'})
async function until(check:()=>boolean){for(let i=0;i<30&&!check();i++)await new Promise(resolve=>setImmediate(resolve));assert.ok(check(),'Expected asynchronous request')}
function client(configResponse?:()=>Promise<Response>){
 const auth={currentUser:user('alice')};let counter=0,configRequests=0,heartbeatTimers=0
 const claims:{session:string;token:string;resolve:(response:Response)=>void}[]=[],releases:string[]=[]
 const modules:Record<string,unknown>={
  '../ui/modalFocus':{activateModalFocus:()=>{throw Error('Unexpected modal in lease race test')}},
  '../firebase/config':{auth},'./requestDeadline':{withRequestDeadline},'./admissionWait':{admissionWaitCoordinator},
  './apiRequest':{readApiJson,fetchApiResponse:async(_path:string,init:RequestInit)=>{
   if(!init.method){configRequests++;return configResponse?configResponse():Response.json({enabled:true})}
   const body=JSON.parse(String(init.body)),token=(init.headers as Record<string,string>).authorization
   if(body.action==='release'){releases.push(body.sessionId);return Response.json({released:true})}
   assert.equal(body.action,'claim','No unexpected heartbeat request')
   // Deliberately ignore AbortSignal: some transports finish after cancellation.
   return new Promise<Response>(resolve=>claims.push({session:body.sessionId,token,resolve}))
  }},
 }
 const exports:Record<string,any>={}
 runInNewContext(code,{exports,require:(id:string)=>{assert.ok(id in modules,id);return modules[id]},AbortController,AbortSignal,Date,crypto:{randomUUID:()=>`browser-session-${++counter}`},setTimeout,clearTimeout,setInterval:()=>++heartbeatTimers,clearInterval:()=>{}})
 return {auth,exports,claims,releases,getConfigRequests:()=>configRequests,getHeartbeatTimers:()=>heartbeatTimers}
}
const admitted=()=>Response.json({enabled:true,admitted:true,position:0,leaseMs:180000,retryAfterMs:5000})
test('explicit release rejects a late claim and cannot release or renew its successor',async()=>{
 const c=client(),old=c.exports.waitForOnlineAdmission();await until(()=>c.claims.length===1)
 const oldId=c.claims[0].session;c.exports.releaseOnlineAdmission()
 const next=c.exports.waitForOnlineAdmission();assert.equal(await old,false);await until(()=>c.claims.length===2)
 const newId=c.claims[1].session;assert.notEqual(newId,oldId)
 c.claims[0].resolve(admitted());await new Promise(resolve=>setImmediate(resolve));assert.equal(c.getHeartbeatTimers(),0)
 c.claims[1].resolve(admitted());assert.equal(await next,true);assert.equal(c.getHeartbeatTimers(),1)
 assert.equal(c.exports.admissionHeaders()['x-combat-session'],newId)
 assert.ok(c.releases.includes(oldId));assert.ok(!c.releases.includes(newId));assert.equal(c.getConfigRequests(),1,'Successful config reused within 60 seconds')
 c.exports.releaseOnlineAdmission();await until(()=>c.releases.includes(newId))
})
test('account change during claim binds successor token, identity and cleanup to its own account',async()=>{
 const c=client(),signal=new AbortController().signal,old=c.exports.waitForOnlineAdmission(signal);await until(()=>c.claims.length===1)
 c.auth.currentUser=user('bob');const next=c.exports.waitForOnlineAdmission(signal)
 assert.equal(await old,false);await until(()=>c.claims.length===2)
 assert.equal(c.claims[0].token,'Bearer alice-token');assert.equal(c.claims[1].token,'Bearer bob-token')
 c.claims[0].resolve(admitted());c.claims[1].resolve(admitted());assert.equal(await next,true)
 assert.equal(c.getHeartbeatTimers(),1);assert.equal(c.exports.admissionHeaders()['x-combat-session'],c.claims[1].session)
 assert.ok(!c.releases.includes(c.claims[1].session));c.exports.releaseOnlineAdmission()
})

test('account change during config discovery never admits or claims for the successor account',async()=>{
 for(const enabled of [true,false]){
  let finish:(response:Response)=>void=()=>{}
  const c=client(()=>new Promise<Response>(resolve=>{finish=resolve})),old=c.exports.waitForOnlineAdmission()
  await until(()=>c.getConfigRequests()===1);c.auth.currentUser=user('bob');finish(Response.json({enabled}))
  assert.equal(await old,false);assert.equal(c.claims.length,0);assert.equal(c.getHeartbeatTimers(),0)
 }
})
