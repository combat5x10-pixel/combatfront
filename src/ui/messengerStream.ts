import type {DraftReply} from '../game/dialogueStream'

/** Full-page chat scrolling; rebuilding a reply must not pull a reader away. */
export function preserveConversationScroll(root:HTMLElement,key:string):()=>void{
 const same=root.dataset.scrollKey===key&&!!root.querySelector('.br-ms-compose')
 const top=same?root.scrollTop:0,follow=same&&root.scrollHeight-root.scrollTop-root.clientHeight<90
 root.dataset.scrollKey=key
 return ()=>{root.scrollTop=follow?root.scrollHeight:top}
}

/** Update only the new text nodes, preserving scroll position and the composer. */
export function showDialogueDraft(root:HTMLElement,replies:DraftReply[]):void{
 const host=root.querySelector<HTMLElement>('[data-stream]'),list=root.querySelector<HTMLElement>('.br-ms-messages')
 if(!host||!list||!root.isConnected)return
 const changed=host.children.length!==replies.length||replies.some((reply,i)=>{
  const article=host.children[i]
  return !article||article.children[0]?.textContent!==reply.officer||article.children[1]?.textContent!==reply.text
 })
 // Receipt polling often repeats the last saved draft. Avoid layout and text
 // mutation entirely when nothing changed (especially while reading history).
 if(!changed)return
 const scroll=root.querySelector('.br-ms-compose')?root:list
 const follow=scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<90
 replies.forEach((reply,i)=>{
  let article=host.children[i] as HTMLElement|undefined
  if(!article){article=document.createElement('article');article.className='br-ms-message';article.append(document.createElement('b'),document.createElement('div'));host.append(article)}
  if(article.children[0].textContent!==reply.officer)article.children[0].textContent=reply.officer
  if(article.children[1].textContent!==reply.text)article.children[1].textContent=reply.text
 })
 while(host.children.length>replies.length)host.lastElementChild!.remove()
 if(follow)scroll.scrollTop=scroll.scrollHeight
}
