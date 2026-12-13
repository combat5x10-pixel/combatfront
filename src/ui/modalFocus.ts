/** Keyboard/focus ownership for an existing overlay; never changes its layout. */
export function activateModalFocus(root:HTMLElement,options:{label?:string;onClose:()=>void;signal?:AbortSignal}):()=>void {
  const prior=document.activeElement instanceof HTMLElement?document.activeElement:null
  const abort=new AbortController()
  root.setAttribute('role','dialog');root.setAttribute('aria-modal','true')
  if(options.label)root.setAttribute('aria-label',options.label)
  const elements=()=>Array.from(root.querySelectorAll<HTMLElement>('button,input,textarea,select,a[href],summary,[tabindex]:not([tabindex="-1"])')).filter(e=>!e.hasAttribute('disabled')&&e.getClientRects().length>0&&!e.closest('[hidden],[inert]'))
  const cleanup=()=>{if(abort.signal.aborted)return;abort.abort();options.signal?.removeEventListener('abort',cleanup);if(prior?.isConnected&&prior.getClientRects().length)prior.focus({preventScroll:true})}
  root.addEventListener('keydown',event=>{
    if(event.isComposing)return
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cleanup();options.onClose();return}
    if(event.key!=='Tab')return
    const list=elements(),first=list[0],last=list.at(-1)
    if(!first){event.preventDefault();root.focus();return}
    if(event.shiftKey&&(document.activeElement===first||!root.contains(document.activeElement))){event.preventDefault();last?.focus()}
    else if(!event.shiftKey&&(document.activeElement===last||!root.contains(document.activeElement))){event.preventDefault();first.focus()}
  },{signal:abort.signal})
  options.signal?.addEventListener('abort',cleanup,{once:true})
  if(options.signal?.aborted)cleanup()
  else {root.tabIndex=-1;(elements()[0]??root).focus({preventScroll:true})}
  return cleanup
}
