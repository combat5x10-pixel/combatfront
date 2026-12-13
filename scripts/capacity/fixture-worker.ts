import {handleBrigadeRequest} from 'capacity-source/server/brigade.mjs'
import {handleAdmissionRequest} from 'capacity-optional-admission'
import {handleWorkshopRoom} from 'capacity-source/server/workshop-rooms'
import {FIXTURE} from './fixture-config.mjs'
declare const __CAPACITY_BUILD__:any
const build=__CAPACITY_BUILD__
const answer=(data:unknown,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}})
const noExternal=async()=>{throw Error('External provider calls are disabled in load-test staging')}
export default {
 async fetch(request:Request,env:any,ctx:any){
  const url=new URL(request.url)
  if(url.hostname==='combatfront.com'||url.hostname==='combat-sector-5x10-test.nickolafeldman.chatgpt.site')return answer({error:'Staging worker cannot run on production'},503)
  if(!env.LOADTEST_KEY||request.headers.get('x-loadtest-key')!==env.LOADTEST_KEY)return answer({error:'Private load-test fixture'},403)
  if(!env.DB||!env.REPLAYS)return answer({error:'Isolated DB and REPLAYS bindings required'},503)
  if(url.pathname==='/__loadtest/health'){
   const schema=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('brigade_rooms','workshop_rooms')").all()
   return answer({isolated:true,...build,version:FIXTURE.sourceVersion,tables:schema.results.map((r:any)=>r.name)})
  }
  if(url.pathname==='/__loadtest/stats'){
   const brigade=await env.DB.prepare('SELECT status,COUNT(*) n FROM brigade_rooms GROUP BY status').all()
   const workshop=await env.DB.prepare('SELECT status,COUNT(*) n FROM workshop_rooms GROUP BY status').all()
   return answer({brigade:brigade.results,workshop:workshop.results})
  }
  const uid=request.headers.get('authorization')?.replace(/^Bearer /,'')
  if(!uid||!/^loadtest-v193-[A-Za-z0-9-]{1,100}$/.test(uid))return answer({error:'Synthetic isolated identity required'},403)
  if(url.pathname==='/api/admission')return handleAdmissionRequest(request,env,{verifyPlayer:async(token:string)=>({uid:token}),fetcher:noExternal})
  if(url.pathname==='/__loadtest/fixture'&&request.method==='POST'){
   const input=await request.json() as any
   if(input.fixtureId!==FIXTURE.id||!['brigade','workshop'].includes(input.mode)||typeof input.code!=='string')return answer({error:'Pinned fixture required'},400)
   const isBrigade=input.mode==='brigade',table=isBrigade?'brigade_rooms':'workshop_rooms',owner=isBrigade?'host_uid':'owner'
   const row=await env.DB.prepare(`SELECT config FROM ${table} WHERE code=? AND ${owner}=? AND status='waiting'`).bind(input.code,uid).first()
   if(!row)return answer({error:'Only owned waiting test fixtures may be seeded'},409)
   const config=JSON.parse(row.config);config.seed=FIXTURE.seed
   if(!isBrigade)config.hostSide='blue'
   await env.DB.prepare(`UPDATE ${table} SET config=? WHERE code=? AND ${owner}=? AND status='waiting'`).bind(JSON.stringify(config),input.code,uid).run()
   return answer({fixtureId:FIXTURE.id,config})
  }
  if(url.pathname.startsWith('/api/brigade/')){
   // Restrict to actual room lifecycle/sync: no institutional or paid AI routes.
   if(!/^\/api\/brigade\/(?:create|B[A-HJ-NP-Z2-9]{5})(?:\/(?:join|select-side|start|command|sync|replay|leave))?$/.test(url.pathname))return answer({error:'Room workload only'},403)
   return handleBrigadeRequest(request,env,{verifyPlayer:async(token:string)=>({uid:token}),fetcher:noExternal,waitUntil:(p:Promise<unknown>)=>ctx.waitUntil(p)})
  }
  if(url.pathname.startsWith('/api/workshop-rooms/'))return handleWorkshopRoom(request,env,{identify:async(token:string)=>token})
  return answer({error:'Not found'},404)
 }
}
