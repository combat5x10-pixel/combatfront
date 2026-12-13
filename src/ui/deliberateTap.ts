/** A navigation tap must start and finish on the control without becoming a drag. */
export function bindDeliberateTap(button:HTMLButtonElement,activate:()=>void,signal?:AbortSignal):void {
 let press:{id:number;x:number;y:number;at:number}|null=null
 const cancel=()=>{press=null;button.classList.remove('is-pressed')}
 button.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||button.disabled){cancel();return}
  press={id:e.pointerId,x:e.clientX,y:e.clientY,at:e.timeStamp};button.classList.add('is-pressed')
  button.setPointerCapture(e.pointerId);e.preventDefault();e.stopPropagation()
 },{signal})
 button.addEventListener('pointermove',e=>{if(press?.id===e.pointerId&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>7)cancel()},{signal})
 button.addEventListener('pointerup',e=>{
  const start=press,rect=button.getBoundingClientRect();cancel();e.preventDefault();e.stopPropagation()
  if(!start||start.id!==e.pointerId||button.disabled||e.timeStamp-start.at>650)return
  if(e.clientX>=rect.left&&e.clientX<=rect.right&&e.clientY>=rect.top&&e.clientY<=rect.bottom&&Math.hypot(e.clientX-start.x,e.clientY-start.y)<=7)activate()
 },{signal})
 button.addEventListener('pointercancel',cancel,{signal})
 button.addEventListener('lostpointercapture',cancel,{signal})
 // Pointer events own touch/mouse activation; native keyboard and assistive clicks remain available.
 button.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();if(e.detail===0&&!button.disabled)activate()},{signal})
}
