import type {PackedBrigadeFrames} from './replay-wire'
import type {StoredBrigadeFrame} from './debrief'
type Result=StoredBrigadeFrame[]|PackedBrigadeFrames
type Job={frames:StoredBrigadeFrame[];resolve:(value:Result)=>void;reject:(reason:unknown)=>void;remove:()=>void}
/** Transport compression never shares the simulation's animation thread. */
export class BrigadeReplayEncoder{
 private worker:Worker|null=null
 private unavailable=false
 private sequence=0
 private pending=new Map<number,Job>()
 async pack(frames:StoredBrigadeFrame[],signal?:AbortSignal):Promise<Result>{
  signal?.throwIfAborted()
  if(!this.worker&&!this.unavailable&&typeof Worker!=='undefined'){
   try{
    this.worker=new Worker(new URL('./replay-wire.worker.ts',import.meta.url),{type:'module'})
    this.worker.onmessage=event=>{
     const {id,frames,error}=event.data,job=this.pending.get(id)
     if(!job)return
     this.pending.delete(id);job.remove()
     if(error){job.resolve(job.frames);this.fallback()}
     else job.resolve(frames)
    }
    this.worker.onerror=()=>this.fallback()
   }catch{this.unavailable=true}
  }
  // Unavailable or failed workers use the compatible full-frame wire format.
  // Compression must never fall back onto the simulation's animation thread.
  if(!this.worker)return frames
  const worker=this.worker,id=++this.sequence
  return new Promise<Result>((resolve,reject)=>{
   const cancel=()=>{const job=this.pending.get(id);if(job){this.pending.delete(id);job.remove();reject(signal?.reason??new DOMException('Aborted','AbortError'))}}
   const timeout=setTimeout(()=>this.fallback(),8000)
   this.pending.set(id,{frames,resolve,reject,remove:()=>{clearTimeout(timeout);signal?.removeEventListener('abort',cancel)}})
   signal?.addEventListener('abort',cancel,{once:true})
   try{worker.postMessage({id,frames})}catch{this.fallback()}
  })
 }
 private fallback():void{
  this.unavailable=true;this.worker?.terminate();this.worker=null
  for(const job of this.pending.values()){job.remove();job.resolve(job.frames)}
  this.pending.clear()
 }
 dispose(reason:unknown=new DOMException('Aborted','AbortError')):void{
  this.worker?.terminate();this.worker=null
  for(const job of this.pending.values()){job.remove();job.reject(reason)}
  this.pending.clear()
 }
}
