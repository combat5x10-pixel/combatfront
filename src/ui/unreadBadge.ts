/** No node for zero: generic contact styles cannot reveal an empty badge. */
export function paintContactUnread(contact:HTMLElement,count:number):void {
 let badge=contact.querySelector<HTMLElement>('.br-ms-unread')
 const n=Number.isFinite(count)?Math.max(0,Math.floor(count)):0
 if(!n){badge?.remove();return}
 if(!badge){badge=document.createElement('span');badge.className='br-ms-unread';contact.append(badge)}
 badge.textContent=n>99?'99+':String(n)
 badge.setAttribute('aria-label',`Непрочитанных: ${n}`)
}
