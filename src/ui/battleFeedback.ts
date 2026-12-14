import {recordBattleStatus} from '../game/networkDiagnostics'

/**
 * Owner decision of 14 December 2026: no text messages over the battlefield in
 * «Комбат» or «Комбриг», including refused orders. Statuses are recorded only for
 * the diagnostics the player opens; a refused gesture gets a wordless cue.
 */
export function reportBattleStatus(mode:string,text:string,error=false):void {recordBattleStatus(mode,text,error)}

export interface ScreenRect {left:number;top:number;width:number;height:number}

const REJECT_MS=420

/** A brief red outline pulse over the refused target cell. It never carries text. */
export function flashRejectedCell(rect:ScreenRect|null|undefined):HTMLElement|null {
  if(!rect||typeof document==='undefined'||!document.body)return null
  if(!(rect.width>0&&rect.height>0)||![rect.left,rect.top].every(Number.isFinite))return null
  const mark=document.createElement('div')
  mark.className='battle-reject-cell'
  mark.setAttribute('aria-hidden','true')
  const inset=Math.max(1,Math.min(rect.width,rect.height)*.06)
  Object.assign(mark.style,{position:'fixed',left:`${rect.left+inset}px`,top:`${rect.top+inset}px`,width:`${Math.max(1,rect.width-inset*2)}px`,height:`${Math.max(1,rect.height-inset*2)}px`,
    boxSizing:'border-box',border:'2px solid rgba(232,104,88,.95)',borderRadius:'3px',background:'rgba(232,104,88,.16)',boxShadow:'0 0 10px rgba(232,104,88,.55)',
    pointerEvents:'none',zIndex:'74'})
  document.body.append(mark)
  let removed=false
  const remove=()=>{if(removed)return;removed=true;mark.remove()}
  const reduce=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches
  try{mark.animate?.(reduce?[{opacity:1},{opacity:0}]:[{opacity:1,transform:'translateX(0)'},{opacity:1,transform:'translateX(-3px)',offset:.2},{opacity:1,transform:'translateX(3px)',offset:.45},{opacity:.8,transform:'translateX(-2px)',offset:.7},{opacity:0,transform:'translateX(0)'}],{duration:REJECT_MS,easing:'ease-out'})}catch{/* Static outline still disappears below. */}
  setTimeout(remove,REJECT_MS)
  return mark
}
