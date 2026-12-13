import type {AcademyState} from './domain'

export const ACADEMY_FOREGROUND_INTERVAL_MS=15000
export const ACADEMY_FOREGROUND_IDLE_MS=5000
const IDLE_INTERVAL_MS=60000

export function academyBackgroundSceneAllowed(scene:string|null):boolean{
 return scene!==null&&!['game','brigade','replay','waiting','end','map-briefing'].includes(scene)
}

/** One visible-game continuation, independent of opening the Academy screen.
 * Observation is read-only. Only a saved, enabled work queue can cause a POST;
 * visibility and account are rechecked after the network response. */
export function createAcademyForegroundPump<State=AcademyState>(dependencies:{
 owner:()=>string|undefined
 eligible:()=>boolean
 observe:()=>Promise<{state:State}>
 hasWork:(state:State,now:number)=>boolean
 advance:()=>Promise<unknown>
 now?:()=>number
}):()=>Promise<void>{
 const now=dependencies.now??Date.now
 let running=false,nextAt=0,lastOwner:string|undefined,failures=0
 return async()=>{
  const owner=dependencies.owner()
  if(!owner||!dependencies.eligible())return
  if(owner!==lastOwner){lastOwner=owner;nextAt=0;failures=0}
  if(running||now()<nextAt)return
  running=true;nextAt=now()+ACADEMY_FOREGROUND_INTERVAL_MS
  try{
   const result=await dependencies.observe()
   if(owner!==dependencies.owner()||!dependencies.eligible())return
   if(dependencies.hasWork(result.state,now())){await dependencies.advance();nextAt=now()+ACADEMY_FOREGROUND_INTERVAL_MS}
   else nextAt=now()+IDLE_INTERVAL_MS
   failures=0
  }catch{
   // The saved queue survives connection failures. Retry quietly on a later
   // tick; do not restart a slow or canceled worker on every UI event.
   nextAt=now()+Math.min(300000,IDLE_INTERVAL_MS*2**Math.min(failures++,3))
  }finally{running=false}
 }
}
