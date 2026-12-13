export type RegistryReadState='loading'|'slow'|'ready'|'error'
/** Slow is a visible status, not a rejection of a still-valid response. */
export function observeRegistryRead<T>(promise:Promise<T>,options:{signal:AbortSignal;active:()=>boolean;apply:(value:T)=>void;state:(state:RegistryReadState)=>void;delayMs?:number}):void {
  const active=()=>!options.signal.aborted&&options.active()
  if(!active())return
  options.state('loading')
  const timer=setTimeout(()=>{if(active())options.state('slow')},options.delayMs??2500)
  const cleanup=()=>{clearTimeout(timer);options.signal.removeEventListener('abort',cleanup)}
  options.signal.addEventListener('abort',cleanup,{once:true})
  void promise.then(value=>{cleanup();if(!active())return;try{options.apply(value);options.state('ready')}catch{options.state('error')}},()=>{cleanup();if(active())options.state('error')})
}
