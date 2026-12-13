import { localeTag } from '../i18n'
import {brigadeApi} from '../game/brigade/network'
interface ThreadSummary {thread:string;sessions:number;lastAt:number}
export function conversationSummary(rows:ThreadSummary[],thread:string):string{
 const selected=rows.filter(r=>thread==='enemy:'?r.thread.startsWith(thread):r.thread===thread)
 const count=selected.reduce((n,r)=>n+r.sessions,0),last=Math.max(0,...selected.map(r=>r.lastAt))
 return `Сессий: ${count}${last?' · '+new Date(last).toLocaleString(localeTag(),{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):' · переписки ещё нет'}`
}
/** Refresh only labels, never replace an in-progress conversation or draft. */
export async function refreshConversationSummaries(root:HTMLElement,knownThreads?:ThreadSummary[]):Promise<void>{
 const labels=Array.from(root.querySelectorAll<HTMLElement>('[data-session-summary]'))
 if(!labels.length)return
 try{
  const threads=knownThreads??(await brigadeApi<{threads:ThreadSummary[]}>('chat-archive?summary=1')).threads
  for(const el of labels)if(el.isConnected){
   el.textContent=(el.dataset.sessionLabel?el.dataset.sessionLabel+' · ':'')+conversationSummary(threads,el.dataset.sessionSummary!)
  }
 }catch{
  for(const el of labels)if(el.isConnected)el.textContent=(el.dataset.sessionLabel?el.dataset.sessionLabel+' · ':'')+'Сведения об архиве недоступны'
 }
}
