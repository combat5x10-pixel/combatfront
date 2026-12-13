/** Bounds the entire operation, including authentication and response parsing. */
export async function withRequestDeadline<T>(run:(signal:AbortSignal)=>Promise<T>,timeout:number,external?:AbortSignal):Promise<T>{
 const controller=new AbortController()
 const abort=()=>controller.abort(external?.reason??new Error('Запрос отменён'))
 if(external?.aborted)abort();else external?.addEventListener('abort',abort,{once:true})
 let rejectAbort:(reason:unknown)=>void=()=>{}
 const cancelled=new Promise<never>((_,reject)=>{rejectAbort=reject})
 const onAbort=()=>rejectAbort(controller.signal.reason)
 controller.signal.addEventListener('abort',onAbort,{once:true})
 const timer=setTimeout(()=>controller.abort(new Error('Соединение не ответило вовремя.')),timeout)
 try{
  controller.signal.throwIfAborted()
  return await Promise.race([run(controller.signal),cancelled])
 }finally{
  clearTimeout(timer);external?.removeEventListener('abort',abort);controller.signal.removeEventListener('abort',onAbort)
  controller.abort()
 }
}
