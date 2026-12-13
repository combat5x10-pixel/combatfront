/** A conservative schema capability cache. Realtime writes can use `current`
 * without waiting for a network probe; durable archives may await `ready`. */
export function createCapabilityCache(read:()=>Promise<unknown>){
  let cached:{until:number,value:Promise<boolean>,result?:boolean}|undefined
  const ready=():Promise<boolean>=>{
    if(cached&&cached.until>Date.now())return cached.value
    const entry:{until:number,value:Promise<boolean>,result?:boolean}={until:Date.now()+60000,value:Promise.resolve(false)}
    entry.value=new Promise<boolean>(resolve=>{
      const timer=setTimeout(()=>resolve(false),1500)
      void Promise.resolve().then(read).then(
        ()=>{clearTimeout(timer);resolve(true)},
        ()=>{clearTimeout(timer);resolve(false)},
      )
    }).then(value=>{entry.result=value;return value})
    cached=entry
    return entry.value
  }
  return {ready,current:()=>{void ready();return cached?.result??false}}
}
