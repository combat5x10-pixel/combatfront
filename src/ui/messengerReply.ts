import './messengerReply.css'
import {escapeHtml as esc} from './commandUi'
export interface MessageQuote {id:string;speaker:string;text:string;reportId?:string}
export function linkOfficerNames(text:string,contacts:Array<{name:string;id:number}>):string{
 const names=[...new Set(contacts.map(c=>c.name))].filter(n=>n.length>=2).sort((a,b)=>b.length-a.length)
 if(!names.length)return esc(text)
 const pattern=new RegExp(`(?<![\\p{L}\\p{N}])(${names.map(n=>n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')})(?![\\p{L}\\p{N}])`,'gu')
 let result='',end=0
 for(const match of text.matchAll(pattern)){
  const id=contacts.find(c=>c.name===match[0])!.id
  result+=esc(text.slice(end,match.index))+`<button class="br-ms-inline-contact" data-contact="${id}">${esc(match[0])}</button>`
  end=match.index!+match[0].length
 }
 return result+esc(text.slice(end))
}
export const replyAction=(index:number|string)=>`<button class="br-ms-reply-action" type="button" data-reply="${esc(String(index))}" aria-label="Ответить на сообщение" title="Ответить"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M10 7 5 11l5 4M6 11h8a4 4 0 0 1 4 4v2"/></svg><span>Ответить</span></button>`
export function quoteMarkup(quote:MessageQuote,composer=false):string{
 const content=`<b>${esc(quote.speaker)}</b><span>${esc(quote.text.slice(0,280))}${quote.text.length>280?'…':''}</span>`
 return composer?`<div class="br-ms-reply-preview" role="status"><div>${content}</div><button data-reply-cancel aria-label="Отменить ответ">×</button></div>`:`<button class="br-ms-quote" data-quote="${esc(quote.id)}" aria-label="Перейти к исходному сообщению">${content}</button>`
}
export function quotedHistory(text:string,quote?:MessageQuote,speaker?:string,reportId?:string):string{
 return `${speaker?`${speaker}:\n`:''}${reportId?`[Отчёт ${reportId}]\n`:''}${quote?`[Ответ на сообщение ${quote.speaker}: ${quote.text.slice(0,1800)}]\n`:''}${text}`.slice(0,8000)
}
export function recentChatHistory<T extends {role:string;text:string}>(messages:T[]):T[]{
 const history=messages.slice(-30)
 while(history.length&&JSON.stringify(history).length>56000)history.shift()
 return history
}
