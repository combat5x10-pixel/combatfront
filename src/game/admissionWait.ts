/** Each scene/account owns its wait. Cancellation completes before a successor runs. */
export function admissionWaitCoordinator(run:(signal:AbortSignal)=>Promise<boolean>){
 type Pending={promise:Promise<boolean>;controller:AbortController;signal?:AbortSignal;owner:string}
 let pending:Pending|undefined,cancelVersion=0
 const start=(signal?:AbortSignal,owner=''):Promise<boolean>=>{
  if(signal?.aborted)return Promise.resolve(false)
  if(pending){
   if(!pending.controller.signal.aborted&&pending.signal===signal&&pending.owner===owner)return pending.promise
   const previous=pending,version=cancelVersion;previous.controller.abort()
   return previous.promise.catch(()=>false).then(()=>version===cancelVersion?start(signal,owner):false)
  }
  const controller=new AbortController(),cancel=()=>controller.abort()
  signal?.addEventListener('abort',cancel,{once:true})
  const entry={} as Pending
  const promise=Promise.resolve().then(()=>controller.signal.aborted?false:run(controller.signal)).then(result=>!controller.signal.aborted&&result).finally(()=>{
   signal?.removeEventListener('abort',cancel)
   if(pending===entry)pending=undefined
  })
  Object.assign(entry,{promise,controller,signal,owner});pending=entry
  return promise
 }
 start.cancel=()=>{cancelVersion++;pending?.controller.abort()}
 return start
}
