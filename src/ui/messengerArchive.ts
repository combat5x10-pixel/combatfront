import { localeTag } from '../i18n'
import {auth} from '../firebase/config'
import {markConversationRead} from './inboxState'
import {brigadeApi} from '../game/brigade/network'
import type {PlanMap} from '../game/brigade/briefing'
import type {StaffReport} from '../game/brigade/reports'
import {escapeHtml as esc} from './commandUi'
import {replyAction,type MessageQuote} from './messengerReply'
export interface ArchivedMessage {incomplete?:boolean;id:string;role:'user'|'assistant';text:string;at:number;officer?:string;system?:boolean;map?:PlanMap;reportId?:string|null;report?:StaffReport;replyTo?:MessageQuote}
export interface ArchivedTurn {archive:{session:string;messages:ArchivedMessage[]}}
interface Session {id:string;title:string;created_at:number;updated_at:number;count?:number}
interface Page {session:Session;messages:ArchivedMessage[];before:number|null;reportId?:string|null}
export function openMessengerArchive(options:{thread:string;title:string;onContinue:(session:string,messages:ArchivedMessage[],reply?:ArchivedMessage,reportId?:string|null)=>void;onMap?:(map:PlanMap,back:()=>void)=>void}):void{
 const root=document.createElement('section');root.className='br-messenger br-ms-archive';root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','Архив переписки');document.body.append(root)
 const owner=auth.currentUser?.uid
 const checkOwner=()=>{if(auth.currentUser?.uid!==owner)throw new Error('Аккаунт изменился. Откройте архив заново.')}
 let closed=false,token=0,q='',sessions:Session[]=[],next:number|null=null,page:Page|null=null,loading=false
 const date=(n:number)=>new Date(n).toLocaleString(localeTag(),{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})
 const close=()=>{closed=true;token++;root.remove()}
 const path=(params:Record<string,string>)=>'chat-archive?'+new URLSearchParams({thread:options.thread,...params})
 const header=(title:string)=>`<header><button data-back aria-label="Назад">‹</button><strong>${esc(title)}</strong><button data-close aria-label="Закрыть архив">×</button></header>`
 const bind=()=>{root.querySelector('[data-close]')!.addEventListener('click',close);root.querySelector('[data-back]')!.addEventListener('click',()=>page?void list():close())}
 const highlight=(text:string)=>{if(!q)return esc(text);const lower=text.toLocaleLowerCase('ru'),needle=q.toLocaleLowerCase('ru');let out='',from=0,index=lower.indexOf(needle);while(index>=0){out+=esc(text.slice(from,index))+'<mark>'+esc(text.slice(index,index+q.length))+'</mark>';from=index+q.length;index=lower.indexOf(needle,from)}return out+esc(text.slice(from))}
 function error(e:unknown,retry:()=>void){if(closed)return;root.innerHTML=header('Архив переписки')+`<p role="alert">${esc((e as Error).message)}</p><button data-retry>Повторить</button>`;bind();root.querySelector('[data-retry]')!.addEventListener('click',retry)}
 async function list(more=false):Promise<void>{
  const current=++token;page=null;loading=true
  if(!more){root.innerHTML=header('Архив · '+options.title)+'<p role="status">Загрузка переписки…</p>';bind()}
  try{
   checkOwner();const result=await brigadeApi<{sessions:Session[];next:number|null}>(path({q,offset:String(more?next??0:0)}));checkOwner();if(closed||current!==token)return
   sessions=more?[...sessions,...result.sessions]:result.sessions;next=result.next;loading=false;renderList()
  }catch(e){if(current===token){loading=false;error(e,()=>void list(more))}}
 }
 function renderList(){
  root.innerHTML=header('Архив · '+options.title)+`<form class="br-ms-archive-search"><input type="search" aria-label="Поиск по всем сессиям чата" placeholder="Найти в переписке…" maxlength="200" value="${esc(q)}"><button>Найти</button></form><div class="br-ms-threads">${sessions.map((s,i)=>`<button data-session="${i}"><span><b>${esc(s.title)}</b><small>${date(s.created_at)} · ${s.count} сообщений</small><small>Последнее сообщение: ${date(s.updated_at)}</small></span></button>`).join('')||`<p>${q?'По этому запросу ничего не найдено.':'Здесь появятся сохранённые разговоры. Новые сообщения сохраняются автоматически.'}</p>`}${next!==null?'<button data-more>Ещё сессии</button>':''}</div><p class="br-ms-subtitle">Переписка хранится в вашем аккаунте. Новый разговор не удаляет старые сообщения и не изменяет боевые приказы. Любую сессию можно открыть и продолжить.</p>`;bind()
  root.querySelector('form')!.onsubmit=e=>{e.preventDefault();q=root.querySelector('input')!.value.trim();void list()}
  root.querySelector('[data-more]')?.addEventListener('click',()=>{if(!loading)void list(true)})
  root.querySelectorAll<HTMLButtonElement>('[data-session]').forEach(b=>b.onclick=()=>void read(sessions[Number(b.dataset.session)].id))
 }
 async function read(id:string,more=false):Promise<void>{
  const current=++token;loading=true
  if(!more){root.innerHTML=header('Сохранённый разговор')+'<p role="status">Загрузка сообщений…</p>';bind()}
  try{
   checkOwner();const result=await brigadeApi<Page>(path({session:id,q,...(more&&page?.before?{before:String(page.before)}:{})}));checkOwner();if(closed||current!==token)return
   page={...result,messages:more&&page?[...result.messages,...page.messages]:result.messages};loading=false;renderPage(!more)
  }catch(e){if(current===token){loading=false;error(e,()=>void read(id,more))}}
 }
 function renderPage(bottom=false){
  if(!page)return
  if(!q&&owner&&auth.currentUser?.uid===owner)markConversationRead(owner,options.thread,page.messages)
  root.innerHTML=header(date(page.session.created_at))+`<p class="br-ms-subtitle">${esc(options.title)}${q?' · Найденные сообщения: '+esc(q):''}</p><div class="br-ms-messages">${page.before?'<button data-older>Более ранние сообщения</button>':''}${page.messages.map((m,i)=>`<article class="br-ms-message ${m.role==='user'?'mine':''} ${m.system?'system':''}"><b class="br-ms-speaker">${esc(m.role==='user'?'Вы':m.system?'Система':m.officer??'Штаб')}</b>${m.replyTo?`<blockquote data-no-translate>${esc(m.replyTo.speaker)}: ${esc(m.replyTo.text)}</blockquote>`:''}<div${m.role==='assistant'&&m.system?' data-i18n-system':''}>${highlight(m.text)}</div>${m.incomplete?'<small>Сохранённая часть ответа · установки ещё не подтверждены</small>':''}${m.map&&options.onMap?`<button data-map="${i}">▧ Карта</button>`:''}${m.report?`<button data-report="${i}">▤ ${esc(m.report.title)}</button>`:''}${replyAction(i)}<time>${date(m.at)}</time></article>`).join('')||'<p>Сообщений пока нет.</p>'}</div><div class="br-ms-tools">${q?'<button data-all>Открыть весь разговор</button>':'<button data-continue>Продолжить разговор</button>'}<button data-list>К сессиям</button></div>`;bind()
  if(bottom)root.scrollTop=root.scrollHeight
  root.querySelector('[data-older]')?.addEventListener('click',()=>{if(!loading)void read(page!.session.id,true)})
  root.querySelector('[data-list]')!.addEventListener('click',()=>void list())
  root.querySelector('[data-all]')?.addEventListener('click',()=>{q='';void read(page!.session.id)})
  root.querySelectorAll<HTMLButtonElement>('[data-reply]').forEach(button=>button.onclick=()=>{const saved=page!,message=saved.messages[Number(button.dataset.reply)];if(auth.currentUser?.uid!==owner){close();return}close();options.onContinue(saved.session.id,saved.messages,message,saved.reportId)})
  root.querySelector('[data-continue]')?.addEventListener('click',()=>{const saved=page!;if(auth.currentUser?.uid!==owner){close();return}close();options.onContinue(saved.session.id,saved.messages,undefined,saved.reportId)})
  root.querySelectorAll<HTMLButtonElement>('[data-map]').forEach(b=>b.onclick=()=>{root.style.visibility='hidden';options.onMap!(page!.messages[Number(b.dataset.map)].map!,()=>{root.style.visibility='visible'})})
  root.querySelectorAll<HTMLButtonElement>('[data-report]').forEach(b=>b.onclick=()=>{
   const r=page!.messages[Number(b.dataset.report)].report!
   root.innerHTML=header(r.title)+`<div class="br-ms-messages"><p>${esc(r.conclusion)}</p>${(r.turningPoints??[]).map(p=>`<article class="br-ms-message"><b>${esc(p.significance)}</b><p>${esc(p.situation)}</p><p>${esc(p.decision)}</p><p>${esc(p.consequence)}</p><p>Комбригу: ${esc(p.brigadeAction)}</p><p>Комбату: ${esc(p.battalionAction)}</p></article>`).join('')}${r.insights.map(i=>`<article class="br-ms-message"><b>${esc(i.title)}</b><p>${esc(i.observation)}</p><p>${esc(i.recommendation??'')}</p></article>`).join('')}${r.notes.map(n=>`<article class="br-ms-message system">${esc(n.text)}</article>`).join('')}</div><button data-return>К разговору</button>`
   root.querySelector('[data-close]')!.addEventListener('click',close);root.querySelector('[data-back]')!.addEventListener('click',()=>renderPage());root.querySelector('[data-return]')!.addEventListener('click',()=>renderPage())
  })
 }
 void list()
}
