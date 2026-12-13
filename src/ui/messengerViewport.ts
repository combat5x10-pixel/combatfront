/** Keep the dialog inside the visible iOS viewport when the keyboard opens. */
export function bindMessengerViewport(root:HTMLElement):()=>void{
 const viewport=window.visualViewport
 if(!viewport)return ()=>{}
 const sync=()=>{root.style.top=`${viewport.offsetTop}px`;root.style.height=`${viewport.height}px`;root.style.bottom='auto'}
 sync();viewport.addEventListener('resize',sync);viewport.addEventListener('scroll',sync)
 return ()=>{viewport.removeEventListener('resize',sync);viewport.removeEventListener('scroll',sync)}
}
