import {localeTag} from '../i18n'
import {auth} from '../firebase/config'
import {loadAcademy,loadAcademyHistory} from '../game/academy/store'
import {visibleInstitutionMessages} from '../game/academy/communication'
import type {InstitutionMessage,LegacyInstitution} from '../game/academy/domain'
import {escapeHtml as esc} from './commandUi'
import {markInstitutionRead} from './inboxState'
import {institutionMessageBody,institutionMessageNavigation} from './institutionMessageCard'
import {LEGACY_INSTITUTION_CONTACTS,institutionPortrait} from './institutionContact'
import {institutionHistoryMessages,mergeInstitutionMessages} from './institutionConversation'
import {quoteMarkup} from './messengerReply'
import './institutionMessenger.css'

/** Read-only history of a retired institution (General Staff or Military
 * Police). Nothing here sends a message, calls a model or changes a case;
 * opening the archive only records that its saved messages were read. */
export function openInstitutionArchive(role:LegacyInstitution,options:{onClose?:()=>void}={}):()=>void{
 const owner=auth.currentUser?.uid??null,contact=LEGACY_INSTITUTION_CONTACTS[role]
 const controller=new AbortController(),{signal}=controller
 const root=document.createElement('section')
 root.className='institution-messenger institution-archive';root.dataset.institution=role;root.dataset.archive=''
 root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label',contact.title)
 root.innerHTML=`<header class="ic-header"><button class="ic-icon-button" data-back aria-label="Назад">‹</button><span class="ic-avatar" aria-hidden="true">${institutionPortrait(role)}</span><div class="ic-heading"><h1>${esc(contact.title)}</h1><p>${esc(contact.subtitle)}</p></div></header>
 <p class="ic-archive-note" role="note">Служба упразднена. Переписка сохранена только для чтения; новые вопросы задавайте главе Академии.</p>
 <div class="ic-history" data-history><button class="ic-older" data-older hidden>Показать более ранние сообщения</button><div class="ic-timeline" data-timeline></div></div>
 <p class="ic-status" data-status role="status" aria-live="polite">Загружаем архив…</p>`
 document.body.append(root)
 const timeline=root.querySelector<HTMLElement>('[data-timeline]')!,older=root.querySelector<HTMLButtonElement>('[data-older]')!,status=root.querySelector<HTMLElement>('[data-status]')!
 let messages:InstitutionMessage[]=[],next:string|null=null,closed=false
 const alive=()=>!closed&&(auth.currentUser?.uid??null)===owner
 function render():void{
  let day=''
  timeline.innerHTML=messages.map(message=>{
   const date=new Date(message.at),dateKey=date.toLocaleDateString(localeTag()),separator=day!==dateKey?`<p class="ic-date">${esc(dateKey)}</p>`:'';day=dateKey
   return `${separator}<article class="ic-message ${message.role==='user'?'mine':''}" data-message-id="${esc(message.id)}">${message.replyTo?quoteMarkup(message.replyTo):''}${institutionMessageBody(message)}<time datetime="${date.toISOString()}">${message.role==='user'?'Вы · ':''}${date.toLocaleTimeString(localeTag(),{hour:'2-digit',minute:'2-digit'})}</time></article>`
  }).join('')||'<div class="ic-empty"><h2>Архив пуст</h2><p>Сохранённых сообщений этой службы нет.</p></div>'
  older.hidden=next===null
  const latest=messages.filter(m=>m.role==='assistant').sort((a,b)=>b.at-a.at||(b.id>a.id?1:b.id<a.id?-1:0))[0]
  if(owner&&latest&&!document.hidden)markInstitutionRead(owner,role,latest)
 }
 async function load(before?:string):Promise<void>{
  try{
   older.disabled=true
   const [state,page]=await Promise.all([before===undefined?loadAcademy({observe:true}).then(r=>r.state):Promise.resolve(undefined),loadAcademyHistory(role,before)])
   if(!alive())return
   const saved=state?visibleInstitutionMessages(state,role,state.chats[role]??[]):[]
   messages=mergeInstitutionMessages(messages,[...saved,...institutionHistoryMessages(role,page.entries)]);next=page.next
   status.textContent='';render()
  }catch(error){if(alive())status.textContent=(error as Error).message}
  finally{older.disabled=false}
 }
 function close():void{
  if(closed)return
  closed=true;controller.abort();root.remove();options.onClose?.()
 }
 root.querySelector('[data-back]')!.addEventListener('click',close,{signal})
 older.addEventListener('click',()=>{if(next!==null)void load(next)},{signal})
 root.addEventListener('keydown',event=>{if(event.key==='Escape')close()},{signal})
 timeline.addEventListener('click',event=>{
  const button=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-institution-action]')
  const message=button?messages.find(item=>item.id===button.dataset.institutionAction):undefined
  const navigation=message?institutionMessageNavigation(message):undefined
  if(!navigation)return
  // Saved cards keep pointing at their read-only destinations (reports,
  // Academy results or the archived case file); none of them starts new work.
  close();window.dispatchEvent(new CustomEvent(navigation.event,{detail:{...navigation.detail,ownerUid:owner}}))
 },{signal})
 void load()
 root.querySelector<HTMLElement>('[data-back]')!.focus()
 return close
}
