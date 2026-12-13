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
const code=ts.transpileModule(readFileSync('src/game/admission.ts','utf8'),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText
const user=(uid:string)=>({uid,getIdToken:async()=>`${uid}-token`})
async function until(check:()=>boolean){for(let i=0;i<30&&!check();i++)await new Promise(resolve=>setImmediate(resolve));assert.ok(check(),'Expected asynchronous client state')}
class Element {
 dataset:Record<string,string>={};style={cssText:''};textContent='';hidden=false;removed=false
 children:Element[]=[];onclick:(()=>void)|null=null
 setAttribute(){}focus(){}append(element:Element){this.children.push(element)}remove(){this.removed=true}
 querySelector(selector:string){const key=selector==='[data-admission-status]'?'admissionStatus':'admissionRetry';return this.children.find(child=>key in child.dataset)}
}
function client(config:()=>Promise<Response>){
 const auth={currentUser:user('alice')},panels:Element[]=[],claims:{session:string;token:string}[]=[]
 let configRequests=0,sequence=0
 const modules:Record<string,unknown>={
  '../ui/modalFocus':{activateModalFocus:()=>()=>{}},
  '../firebase/config':{auth},'./requestDeadline':{withRequestDeadline},'./admissionWait':{admissionWaitCoordinator},
  './apiRequest':{readApiJson,fetchApiResponse:async(_path:string,init:RequestInit)=>{
   if(!init.method){configRequests++;return config()}
   const body=JSON.parse(String(init.body))
   if(body.action==='release')return Response.json({released:true})
   assert.equal(body.action,'claim')
   claims.push({session:body.sessionId,token:(init.headers as Record<string,string>).authorization})
   return Response.json({enabled:true,admitted:true,position:0,leaseMs:180000,retryAfterMs:5000})
  }},
 }
 const exports:Record<string,any>={}
 runInNewContext(code,{exports,require:(id:string)=>{assert.ok(id in modules,id);return modules[id]},
  AbortController,AbortSignal,Date,crypto:{randomUUID:()=>`browser-session-${++sequence}`},
  setTimeout,clearTimeout,setInterval:()=>1,clearInterval:()=>{},
  document:{createElement:()=>new Element(),body:{append:(panel:Element)=>panels.push(panel)}},
 })
 return {auth,exports,claims,panels,configRequests:()=>configRequests}
}

test('invalid admission config stays blocked and retry fetches a fresh valid config before claiming',async()=>{
 let calls=0
 const c=client(async()=>Response.json(++calls===1?{}:{enabled:true}))
 let settled=false
 const pending=c.exports.waitForOnlineAdmission().then((result:boolean)=>{settled=true;return result})
 await until(()=>!!c.panels[0]?.querySelector('[data-admission-retry]')?.onclick)
 assert.equal(settled,false);assert.equal(c.claims.length,0);assert.equal(c.configRequests(),1)
 assert.match(c.panels[0].querySelector('[data-admission-status]')!.textContent,/Повторите попытку/)
 c.panels[0].querySelector('[data-admission-retry]')!.onclick!()
 assert.equal(await pending,true)
 assert.equal(c.configRequests(),2,'Invalid config must never be treated as cached disabled mode')
 assert.equal(c.claims.length,1);assert.equal(c.claims[0].token,'Bearer alice-token')
 assert.equal(c.panels[0].removed,true)
 c.exports.releaseOnlineAdmission()
})

