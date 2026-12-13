import { localeTag,t } from '../i18n'
import {ChatReportContexts} from './chatReportContext'
import {paintContactUnread} from './unreadBadge'
import {INBOX_COUNTS,messengerUnread,institutionUnread} from './messengerUnread'
import {markConversationRead} from './inboxState'
import {doctrineFields,formatDoctrineValue} from '../../shared/commander-settings.mjs'
import {bindMessengerViewport} from './messengerViewport'
import {DEFAULT_DECISION_MS,operationSummary} from '../../shared/operations.mjs'
import {memoryMarkup} from './commanderMemory'
import {showDialogueDraft,preserveConversationScroll} from './messengerStream'
import {refreshConversationSummaries} from './messengerSummary'
import {sendDialogue,recoverDialogue} from '../game/durableDialogue'
import type {DraftReply} from '../game/dialogueStream'
import {openMessengerArchive,type ArchivedTurn,type ArchivedMessage} from './messengerArchive'
import {projectWorld} from '../game/brigade/world'
import {openEnemyMessenger} from './enemyMessenger'
import {openInstitutionMessenger} from './institutionMessenger'
import {INSTITUTION_CONTACTS,institutionPortrait} from './institutionContact'
import {institutionMessagePreview} from './institutionMessageCard'
import {sortInboxContacts,type InstitutionInboxEntry} from './inboxState'
import type {Institution} from '../game/academy/domain'
import { OFFICERS, applyBriefingMessage, effectiveDoctrine, type BriefingProfile, type PlanMap, type MapStroke, type BriefingMessage } from '../game/brigade/briefing'
import { loadBriefing, saveBriefing } from '../game/brigade/briefing-store'
import { brigadeMapId } from '../game/brigade/terrain'
import { brigadeApi } from '../game/brigade/network'
import { auth } from '../firebase/config'
import {availableTeachingReports,readTeachingReport,staffReportMode,asksForLatestReport} from '../game/brigade/staff-library'
import type {StaffReportItem} from '../game/brigade/report-selection'
import {replyAction,quoteMarkup,quotedHistory,linkOfficerNames,recentChatHistory,type MessageQuote} from './messengerReply'
import {staffReport,saveStaffReport,annotateStaffReport,type StaffReport} from '../game/brigade/reports'
import type {BrigadeRecording} from '../game/brigade/debrief'
import type {Side} from '../core/types'
import { drawMapSurface, drawMapGrid, getMapSurfaceRevision } from '../core/maps/render'
import { getWorldTexture, drawWorldTerrain, drawLegacyWorldTerrain } from '../game/brigade/world-texture'
import { escapeHtml as esc } from './commandUi'
import {mountStrengthChart} from './strengthChart'
import './brigadeMessenger.css'
const avatars=[
 new URL('../assets/brigade/officers/commander-00.webp',import.meta.url).href,
 new URL('../assets/brigade/officers/commander-01.webp',import.meta.url).href,
 new URL('../assets/brigade/officers/commander-02.webp',import.meta.url).href,
 new URL('../assets/brigade/officers/commander-03.webp',import.meta.url).href,
 new URL('../assets/brigade/officers/commander-04.webp',import.meta.url).href,
 new URL('../assets/brigade/officers/commander-05.webp',import.meta.url).href,
 new URL('../assets/brigade/officers/commander-06.webp',import.meta.url).href,
 new URL('../assets/brigade/officers/commander-07.webp',import.meta.url).href,
 new URL('../assets/brigade/officers/commander-08.webp',import.meta.url).href,
]
interface Options {thread?:string;recording?:BrigadeRecording;side?:Side;report?:StaffReport}
type Message=BriefingMessage&{unsent?:boolean;incomplete?:boolean;officer?:string;system?:boolean;replyTo?:MessageQuote;reportId?:string|null;report?:StaffReport}
export function openBrigadeMessenger(options:Options={}):()=>void{
 const root=document.createElement('section');root.className='br-messenger';root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','Сообщения');document.body.append(root)
 const releaseViewport=bindMessengerViewport(root)
 let profile:BriefingProfile|null=null,version=0,thread:string|null=null,attachment:PlanMap|undefined,saving=false,closed=false,raf=0,draft='',error='',available:boolean|null=null,selectedReport:StaffReport|null=null
 let openingReport=options.report??(options.recording?staffReport(options.recording,options.side??'blue'):null)
 let requestedThread=options.thread??null,profileLoading=false,profileError='',institutionClose:(()=>void)|null=null
 let pending:{key:string;text:string;replies:DraftReply[]}|null=null
 let inboxLoading=false,inboxTimer:ReturnType<typeof setInterval>|undefined
 const contactActivity:Record<string,number>={},institutionPreview:Partial<Record<Institution,string>>={},institutionPreviewGenerated:Partial<Record<Institution,boolean>>={}
 const owner=auth.currentUser?.uid??'local'
 const reportContexts=new ChatReportContexts(owner)
 const selectReport=(report:StaffReport|null)=>{if(thread!==null)reportContexts.select(thread,report,sessions[thread]);selectedReport=report}
 const checkOwner=()=>{if((auth.currentUser?.uid??'local')!==owner)throw new Error('Аккаунт изменился. Откройте чат заново.')}
 let reportFilter='all'
 let mapCleanup=()=>{}
 let strengthChart:ReturnType<typeof mountStrengthChart>|null=null
 const clearStrengthChart=()=>{strengthChart?.destroy();strengthChart=null}
 let viewToken=0,replyTo:MessageQuote|undefined
 const sessions:Record<string,string>={}
 const fromArchive=(m:ArchivedMessage):Message=>({...m,who:m.role==='user'?'commander':'officer'})
 const freeze=()=>root.querySelectorAll<HTMLButtonElement|HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>('button,input,textarea,select').forEach(el=>el.disabled=true)
 const dialogue:Record<string,Message[]>={},drafts:Record<string,{text:string;map?:PlanMap;replyTo?:MessageQuote}>={}
 const close=()=>{if(closed)return;window.removeEventListener('combat-open-academy',close);window.removeEventListener('combat-open-investigations',close);window.removeEventListener('combat-open-report',close);closed=true;window.removeEventListener(INBOX_COUNTS,paintUnread);if(inboxTimer)clearInterval(inboxTimer);institutionClose?.();institutionClose=null;viewToken++;mapCleanup();clearStrengthChart();cancelAnimationFrame(raf);releaseViewport();root.remove()}
 window.addEventListener('combat-open-academy',close)
 window.addEventListener('combat-open-investigations',close)
 window.addEventListener('combat-open-report',close)
 const name=(i:number)=>profile?.officers?.[i]?.name??OFFICERS[i]
 const avatar=(i:number)=>avatars[profile?.officers?.[i]?.avatar??i]
 const header=(title:string)=>`<header><button data-back aria-label="Назад">‹</button>${thread&&thread!=='group'?`<img class="br-ms-avatar" src="${avatar(Number(thread))}" alt="">`:''}<strong>${esc(title)}</strong>${thread&&thread!=='group'?'<button data-identity aria-label="Имя и аватар">✎</button>':''}<button data-close aria-label="Закрыть">×</button></header>`
 const stash=()=>{if(thread)drafts[thread]={text:draft,map:attachment,replyTo}}
 const bind=()=>{clearStrengthChart();root.querySelector('[data-close]')!.addEventListener('click',close);root.querySelector('[data-back]')!.addEventListener('click',()=>{stash();thread=null;attachment=undefined;replyTo=undefined;draft='';error='';cancelAnimationFrame(raf);showList()});root.querySelector('[data-identity]')?.addEventListener('click',showIdentity)}
 const choose=(id:string)=>{if(!profile)return;requestedThread=null;stash();thread=id;if(openingReport){reportContexts.select(id,openingReport);openingReport=null}selectedReport=reportContexts.get(id).report;draft=drafts[id]?.text??'';attachment=drafts[id]?.map;replyTo=drafts[id]?.replyTo;error='';showChat();void restoreChat(id)}
 const officerIndex=(label:string)=>OFFICERS.findIndex((n,i)=>label===name(i)||label===n)
 const speaker=(m:Message)=>m.who==='commander'?'Вы':m.system?'Установки':m.officer??(thread==='group'?'Штаб':name(Number(thread)))
 const messageText=(text:string)=>linkOfficerNames(text,OFFICERS.flatMap((n,i)=>[{name:n,id:i},{name:name(i),id:i}]))
 function showList():void{
  mapCleanup();viewToken++
  const contacts=[
   // One institution contact; retired services are read-only archives inside it.
   ...(['academy'] as Institution[]).map(role=>({id:`institution:${role}`,at:contactActivity[`institution:${role}`]??0,html:`<button data-institution="${role}" data-inbox-contact="institution:${role}"><span class="br-ms-role-avatar" aria-hidden="true">${institutionPortrait(role)}</span><span><b>${esc(INSTITUTION_CONTACTS[role].title)}</b><small data-inbox-preview${institutionPreview[role]?institutionPreviewGenerated[role]?' data-i18n-system':' data-no-translate':''}>${esc(institutionPreview[role]??INSTITUTION_CONTACTS[role].subtitle)}</small></span><time data-inbox-time></time></button>`})),
   {id:'brigade:group',at:contactActivity['brigade:group']??0,html:`<button data-thread="group" data-inbox-contact="brigade:group" ${profile?'':'disabled'}><span class="br-ms-group-avatar">ШБ</span><span><b>Руководство бригады</b><small>Общий чат · 9 комбатов</small><small data-session-summary="brigade:group">Загрузка архива…</small></span><time data-inbox-time></time></button>`},
   ...OFFICERS.map((_,i)=>({id:`brigade:${i}`,at:contactActivity[`brigade:${i}`]??0,html:`<button data-thread="${i}" data-inbox-contact="brigade:${i}" ${profile?'':'disabled'}><img class="br-ms-avatar" src="${avatar(i)}" alt=""><span><b>${esc(name(i))}</b><small>Комбат · РО ${String(i+1).padStart(2,'0')}</small><small data-session-summary="brigade:${i}">Загрузка архива…</small></span><time data-inbox-time></time></button>`})),
   {id:'enemy:',at:contactActivity['enemy:']??0,html:`<button data-enemy data-inbox-contact="enemy:"><span class="br-ms-group-avatar br-ms-enemy-avatar">КВ</span><span><b>Канал связи с врагами</b><small>Комбат и штаб комбрига</small><small data-session-summary="enemy:">Загрузка архива…</small></span><time data-inbox-time></time></button>`},
  ]
  root.innerHTML=header('Сообщения')+`${profileLoading?'<p class="br-ms-subtitle" role="status">Загружаем чаты бригады…</p>':''}${profileError?`<div class="br-ms-profile-error" role="status"><p>${esc(profileError)}</p><button data-profile-retry>Повторить загрузку бригады</button></div>`:''}<div class="br-ms-threads" data-inbox-list>${sortInboxContacts(contacts).map(c=>c.html).join('')}</div><p class="br-ms-subtitle">Сначала — чаты с последними сообщениями.</p>`;bind()
  root.querySelector('[data-back]')!.remove()
  root.querySelectorAll<HTMLButtonElement>('[data-institution]').forEach(button=>button.addEventListener('click',()=>{
   requestedThread=null;root.style.visibility='hidden';root.inert=true;root.setAttribute('aria-hidden','true')
   institutionClose=openInstitutionMessenger(button.dataset.institution as Institution,{onClose:()=>{
    institutionClose=null;if(closed)return
    root.style.visibility='visible';root.inert=false;root.removeAttribute('aria-hidden');void refreshInbox()
    root.querySelector<HTMLButtonElement>(`[data-institution="${button.dataset.institution}"]`)?.focus({preventScroll:true})
   }})
  }))
  root.querySelector('[data-profile-retry]')?.addEventListener('click',()=>void loadProfile())
  root.querySelector('[data-enemy]')!.addEventListener('click',()=>{requestedThread=null;root.style.visibility='hidden';openEnemyMessenger(()=>{if(closed)return;root.style.visibility='visible';void refreshInbox()})})
  root.querySelectorAll<HTMLButtonElement>('[data-thread]').forEach(b=>b.onclick=()=>choose(b.dataset.thread!))
  root.scrollTop=0;paintUnread();void refreshInbox()
 }
 async function refreshInbox():Promise<void>{
  if(closed||inboxLoading||thread!==null||!root.querySelector('[data-inbox-list]'))return
  inboxLoading=true
  const results=await Promise.allSettled([
   brigadeApi<{threads:Array<{thread:string;lastAt:number;sessions:number}>}>('chat-archive?summary=1'),
   brigadeApi<{threads:InstitutionInboxEntry[]}>('academy?inbox=1'),
  ])
  inboxLoading=false
  if(closed||(auth.currentUser?.uid??'local')!==owner)return
  const [ordinary,institutions]=results
  if(ordinary.status==='fulfilled')for(const item of ordinary.value.threads){contactActivity[item.thread]=item.lastAt;if(item.thread.startsWith('enemy:'))contactActivity['enemy:']=Math.max(contactActivity['enemy:']??0,item.lastAt)}
  if(institutions.status==='fulfilled')for(const item of institutions.value.threads){contactActivity[`institution:${item.institution}`]=item.lastAt;const latest=[...item.messages].sort((a,b)=>b.at-a.at||b.id.localeCompare(a.id))[0];if(latest){institutionPreview[item.institution]=institutionMessagePreview(latest);institutionPreviewGenerated[item.institution]=latest.role==='assistant'&&latest.presentation==='generated'&&!latest.presentationOriginals?.length}}
  const list=root.querySelector<HTMLElement>('[data-inbox-list]');if(!list||thread!==null)return
  const contacts=Array.from(list.querySelectorAll<HTMLElement>('[data-inbox-contact]')).map(element=>({id:element.dataset.inboxContact!,at:contactActivity[element.dataset.inboxContact!]??0,element}))
  for(const item of sortInboxContacts(contacts)){
   const time=item.element.querySelector<HTMLTimeElement>('[data-inbox-time]')
   if(time){time.textContent=item.at?new Date(item.at).toLocaleString(localeTag(),{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'';if(item.at)time.dateTime=new Date(item.at).toISOString()}
   const role=item.element.dataset.institution as Institution|undefined,preview=item.element.querySelector('[data-inbox-preview]')
   if(role&&preview&&institutionPreview[role]){preview.toggleAttribute('data-no-translate',!institutionPreviewGenerated[role]);preview.toggleAttribute('data-i18n-system',!!institutionPreviewGenerated[role]);preview.textContent=institutionPreview[role]!}
   list.append(item.element)
  }
  if(ordinary.status==='fulfilled')void refreshConversationSummaries(root,ordinary.value.threads)
 }
 inboxTimer=setInterval(()=>{if(!document.hidden)void refreshInbox()},15000)
 function paintUnread():void{
  if(closed)return
  root.querySelectorAll<HTMLElement>('[data-inbox-contact]').forEach(el=>{
   const key=el.dataset.inboxContact!.replace(/^institution:/,''),n=key==='academy'?institutionUnread():messengerUnread(key)
   paintContactUnread(el,n)
  })
 }
 window.addEventListener(INBOX_COUNTS,paintUnread)
 function showChat():void{
  mapCleanup();viewToken++
  if(!profile||thread===null)return
  if((auth.currentUser?.uid??'local')===owner)markConversationRead(owner,'brigade:'+thread,dialogue[thread]??[])
  const restoreScroll=preserveConversationScroll(root,thread)
  const history=dialogue[thread]??[],doctrine=thread==='group'?profile.group:effectiveDoctrine(profile,Number(thread)),local=thread==='group'?-1:Number(thread)-(9-(selectedReport?.count??9))/2
  root.innerHTML=header(thread==='group'?'Руководство бригады':name(Number(thread)))+`<div class="br-ms-doctrine">${thread==='group'?'Общая установка':`РО ${String(Number(thread)+1).padStart(2,'0')}`} · ${(thread==='group'?Object.keys(profile.operations??{}).length:profile.operations?.[thread])?'Боевой план сохранён':`резерв ${doctrine.reservePercent}%`} · решение ${(doctrine.decisionMs??DEFAULT_DECISION_MS)/1000} с <span><button data-new-conversation>Новый разговор</button> <button data-archive>Архив</button> <button data-orders>Приказы</button></span></div>${selectedReport?`<div class="br-ms-report-context"><button data-report-view>▤ ${esc(selectedReport.title)} · ${staffReportMode(selectedReport)}${selectedReport.count===1?' · учебный пример':' · '+selectedReport.count+' РО'} · ${new Date(selectedReport.finishedAt).toLocaleString(localeTag(),{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</button><button data-report-clear aria-label="Убрать отчёт">×</button>${selectedReport.count!==1&&thread!=='group'&&(local<0||local>=selectedReport.count)?'<span>Этот РО не участвовал в выбранном бою.</span>':''}</div>`:typeof reportContexts.get(thread).reportId==='string'?'<div class="br-ms-report-context"><button data-report-view>▤ Сохранённый бой из этой переписки</button><button data-report-clear aria-label="Убрать отчёт">×</button></div>':''}${memoryMarkup(profile?.memory,thread==='group'?undefined:Number(thread))}<div class="br-ms-messages">${!history.length?`<p class="br-ms-chat-hint">${available===false?'Свободный диалог ещё не подключён. Карты, отчёты и приказы доступны.':'Можно спросить мнение, разобрать поражение или сравнить позиции на карте.'}</p>`:''}${history.map((m,i)=>`<article data-message="${esc(m.id)}" class="br-ms-message ${m.who==='commander'?'mine':''} ${m.system?'system':''}">${m.who==='officer'&&!m.system?(officerIndex(speaker(m))>=0?`<button class="br-ms-speaker br-ms-contact" data-contact="${officerIndex(speaker(m))}" title="Открыть личный чат">${esc(speaker(m))}</button>`:`<b class="br-ms-speaker">${esc(speaker(m))}</b>`):''}${m.replyTo?quoteMarkup(m.replyTo):''}<div${m.who==='officer'&&m.system?' data-i18n-system':''}>${m.who==='officer'&&m.system?esc(m.text):messageText(m.text)}</div>${replyAction(i)}${m.map?`<button data-map="${i}">▧ Карта · ${m.map.district<0?'весь фронт':'РО '+(m.map.district+1)}</button>`:''}${selectedReport&&m.reportId===selectedReport.id&&m.who==='officer'&&!m.system?`<button class="br-ms-note-action" data-note="${i}">${selectedReport.count===1?'Сохранить урок':'Включить в отчёт'}</button>`:''}${m.unsent?`<small>Не удалось подтвердить отправку</small><button data-unsent="${i}">Вернуть в редактор</button>`:''}${m.incomplete?'<small>Сохранённая часть ответа · установки ещё не подтверждены</small>':''}<time>${m.who==='commander'?'Вы':m.system?'Установки':'ИИ-комбат'} · ${new Date(m.at).toLocaleTimeString(localeTag(),{hour:'2-digit',minute:'2-digit'})}</time></article>`).join('')}${pending?.key===thread?`${pending.text?`<article class="br-ms-message mine"><div>${esc(pending.text)}</div></article>`:''}<div data-stream></div><p class="br-ms-typing" role="status">Штаб отвечает. Можно писать следующий черновик.</p>`:''}</div><div class="br-ms-footer"><div class="br-ms-tools"><button data-use-map>▧ Карта</button><button data-reports>▤ Отчёты</button><button data-plan>План района</button></div>${attachment?'<span class="br-ms-attachment">Карта приложена к следующему сообщению</span>':''}${replyTo?quoteMarkup(replyTo,true):''}<div class="br-ms-compose"><textarea aria-label="Сообщение" placeholder="Напишите сообщение…" maxlength="5000">${esc(draft)}</textarea><button data-send aria-label="Отправить" ${saving?'disabled':''}>↑</button></div><div class="br-ms-status" role="status">${esc(error)}</div></div>`;bind()
  restoreScroll()
  root.querySelector('textarea')!.addEventListener('input',e=>draft=(e.target as HTMLTextAreaElement).value)
  root.querySelector('[data-use-map]')!.addEventListener('click',()=>showMap(attachment??{district:thread==='group'?-1:Number(thread),extent:1.54,projection:2,strokes:[]}))
  root.querySelectorAll<HTMLButtonElement>('[data-map]').forEach(b=>b.onclick=()=>showMap(structuredClone(history[Number(b.dataset.map)].map!),true))
  root.querySelector('[data-plan]')!.addEventListener('click',()=>{draft=thread==='group'?'Предложите общий план обороны и объясните выбор главного направления.':'Предложи план района. Почему именно эти квадраты? Какие есть альтернативы?';showChat()})
  root.querySelector('[data-send]')!.addEventListener('click',()=>void send())
  root.querySelector('[data-orders]')!.addEventListener('click',showOrders)
  root.querySelector('[data-new-conversation]')!.addEventListener('click',()=>{if(saving||thread===null)return;sessions[thread]=crypto.randomUUID();dialogue[thread]=[];reportContexts.reset(thread,sessions[thread]);selectedReport=null;replyTo=undefined;attachment=undefined;delete drafts[thread];error='Предыдущий разговор сохранён в архиве.';showChat()})
  root.querySelector('[data-archive]')!.addEventListener('click',()=>{const key=thread!;openMessengerArchive({thread:'brigade:'+key,title:key==='group'?'Руководство бригады':name(Number(key)),onContinue:(id,messages,quoted,reportId)=>{if(saving){error='Пока приходит ответ, архив доступен для чтения. Продолжить другую сессию можно после завершения.';showChat();return}sessions[key]=id;dialogue[key]=messages.map(fromArchive);selectedReport=reportContexts.restore(key,id,messages,{force:true,reportId:quoted?.reportId??reportId,ignoreLocalClear:typeof quoted?.reportId==='string'}).report;replyTo=quoted?{id:quoted.id,speaker:quoted.role==='user'?'Вы':quoted.officer??'Штаб',text:quoted.text,reportId:quoted.reportId??undefined}:undefined;if(quoted?.map)attachment=structuredClone(quoted.map);showChat();if(quoted)root.querySelector('textarea')?.focus()},onMap:(map,back)=>showMap(map,true,()=>{showChat();back()})})})
  root.querySelector('[data-reports]')!.addEventListener('click',()=>void showReports())
  root.querySelector('[data-reply-cancel]')?.addEventListener('click',()=>{replyTo=undefined;showChat()})
  root.querySelectorAll<HTMLButtonElement>('[data-reply]').forEach(b=>b.onclick=()=>{const m=history[Number(b.dataset.reply)];replyTo={id:m.id,speaker:speaker(m),text:m.text,reportId:m.reportId??undefined};if(m.map)attachment=structuredClone(m.map);showChat();root.querySelector('textarea')!.focus()})
  root.querySelectorAll<HTMLButtonElement>('[data-quote]').forEach(b=>b.onclick=()=>{const id=b.dataset.quote,source=Object.keys(dialogue).find(k=>dialogue[k].some(m=>m.id===id));if(source&&source!==thread)choose(source);const target=Array.from(root.querySelectorAll<HTMLElement>('[data-message]')).find(el=>el.dataset.message===id);target?.scrollIntoView({block:'center',behavior:'smooth'});target?.animate([{outline:'2px solid #b5e6ff'},{outline:'2px solid transparent'}],{duration:1200})})
  root.querySelectorAll<HTMLButtonElement>('[data-contact]').forEach(b=>b.onclick=()=>{const m=history.find(m=>m.id===b.closest<HTMLElement>('[data-message]')?.dataset.message),quote=m?{id:m.id,speaker:speaker(m),text:m.text,reportId:m.reportId??undefined}:undefined;choose(b.dataset.contact!);if(quote&&!draft&&!replyTo){replyTo=quote;showChat()}})

  root.querySelector('[data-report-clear]')?.addEventListener('click',()=>{selectReport(null);showChat()})
  root.querySelector('[data-report-view]')?.addEventListener('click',()=>{if(selectedReport)showReportText();else void loadReportContext()})
  root.querySelectorAll<HTMLButtonElement>('[data-note]').forEach(b=>b.onclick=()=>selectedReport?.count===1?editLesson(history[Number(b.dataset.note)].text):void addNote(history[Number(b.dataset.note)].text))
  root.querySelectorAll<HTMLButtonElement>('[data-unsent]').forEach(b=>b.onclick=()=>{const m=history[Number(b.dataset.unsent)];draft=m.text;attachment=m.map;replyTo=m.replyTo;showChat()})
  if(pending?.key===thread)showDialogueDraft(root,pending.replies)
  if(saving)root.querySelectorAll<HTMLButtonElement>('[data-send],[data-identity],[data-note],[data-new-conversation]').forEach(el=>el.disabled=true)
 }
 async function send():Promise<void>{
  if(!profile||thread===null||saving||(!draft.trim()&&!attachment))return
  const key=thread,text=draft.trim()||'Обсудим приложенный план.',map=attachment?structuredClone(attachment):undefined,quote=replyTo?structuredClone(replyTo):undefined
  const requestId=crypto.randomUUID();let received:DraftReply[]=[],started=false,reportWarning=''
  const submittedContext=reportContexts.get(key);let requestContext=submittedContext,usedReport=submittedContext.report
  root.scrollTop=root.scrollHeight
  pending={key,text,replies:[]};draft='';attachment=undefined;replyTo=undefined;delete drafts[key]
  saving=true;error='';showChat()
  try{
   checkOwner()
   requestContext=await reportContexts.resolve(key,id=>readTeachingReport(owner,id),submittedContext);checkOwner();usedReport=requestContext.report
   if(thread===key)selectedReport=reportContexts.get(key).report
   if(asksForLatestReport(text)){
    const items=await availableTeachingReports(owner);if(!items.length)throw new Error('Сохранённых боёв пока нет. Завершите бой и вернитесь к разбору.')
    usedReport=await readTeachingReport(owner,items[0].id)
   }else if(requestContext.reportId!==null&&quote?.reportId&&quote.reportId!==usedReport?.id)usedReport=await readTeachingReport(owner,quote.reportId)
   else if(usedReport&&!usedReport.strengthTimeline){try{usedReport=await readTeachingReport(owner,usedReport.id)}catch(e){checkOwner();reportWarning='Не удалось дополнить отчёт графиком: '+(e as Error).message}}
   checkOwner();if(usedReport)await saveStaffReport(usedReport);checkOwner()
   if(usedReport){const tape=await import('../game/academy/attach-replay'),warning=await tape.prepareCommanderReportReplay(owner,usedReport,'reports');checkOwner();reportWarning=[reportWarning,warning].filter(Boolean).join(' ')}
   started=true
   const result=await sendDialogue<ArchivedTurn&{replies:Array<{officer:string;text:string;cells:string[]}>;accepted:string[];profile:BriefingProfile;version:number;report:StaffReport|null}>('advisor',{archive:{session:sessions[key]??(sessions[key]=crypto.randomUUID()),requestId},thread:key,text,history:recentChatHistory((dialogue[key]??[]).filter(m=>!m.system&&!m.unsent).map(m=>({role:m.who==='commander'?'user':'assistant',text:quotedHistory((m.incomplete?'[Незавершённый ответ, приказ не подтверждён] ':'')+m.text,m.replyTo,speaker(m),m.reportId??undefined)}))),map,replyTo:quote,reportId:usedReport?.id??requestContext.reportId,version},replies=>{received=replies;if(pending)pending.replies=replies;if(!closed&&thread===key)showDialogueDraft(root,replies)},text=>{if(thread!==key)return;error=text;const status=root.querySelector('.br-ms-status');if(status)status.textContent=text})
   checkOwner();error=reportWarning
   reportContexts.commit(key,requestContext,result.report??result.archive.messages.find(m=>m.report)?.report??usedReport)
   if(thread===key)selectedReport=reportContexts.get(key).report
   const ids=new Set(result.archive.messages.map(m=>m.id));dialogue[key]=[...(dialogue[key]??[]).filter(m=>!ids.has(m.id)),...result.archive.messages.map(fromArchive)]
   profile={...result.profile,memory:profile?.memory};version=result.version;available=true
  }catch(e){
   error=(e as Error).message
   if(started&&(received.length||(e as any).saved||(e as any).uncertain)){
    dialogue[key]??=[];dialogue[key].push(fromArchive({id:requestId,role:'user',text,at:Date.now(),map,replyTo:quote}),...received.map((r,i)=>fromArchive({id:requestId+'-reply-'+i,role:'assistant',...r,at:Date.now()+i+1,incomplete:true})))
   }else if(thread===key&&!draft){draft=text;attachment=map;replyTo=quote}
   else{dialogue[key]??=[];dialogue[key].push({...fromArchive({id:requestId,role:'user',text,at:Date.now(),map,replyTo:quote}),unsent:true})}
  }
  finally{pending=null;saving=false;if(!closed&&root.querySelector('.br-ms-compose')){showChat();if(thread!==null&&!sessions[thread])void restoreChat(thread)}}
 }
 async function restoreChat(key:string):Promise<void>{
  if(sessions[key]||saving)return
  const expectedReport=reportContexts.get(key)
  saving=true;let refreshed=false,restoredId=''
  try{
   const page=await brigadeApi<{session?:{id:string};messages:ArchivedMessage[];reportId?:string|null;turn?:{id:string;state:string}}> ('chat-archive?'+new URLSearchParams({thread:'brigade:'+key,latest:'1'}))
   checkOwner();if(closed||thread!==key)return
   if(page.session){sessions[key]=page.session.id;dialogue[key]=page.messages.map(fromArchive);reportContexts.restore(key,page.session.id,page.messages,{reportId:page.reportId,expected:expectedReport})}else{sessions[key]=crypto.randomUUID();dialogue[key]=[];reportContexts.restore(key,sessions[key],[],{expected:expectedReport})}
   selectedReport=reportContexts.get(key).report
   if(page.turn?.state==='pending'){
    restoredId=page.turn.id;pending={key,text:'',replies:(dialogue[key]??[]).filter(m=>m.id.startsWith(restoredId+'-reply-')).map(m=>({officer:m.officer??'Штаб',text:m.text}))};dialogue[key]=(dialogue[key]??[]).filter(m=>!m.id.startsWith(restoredId+'-reply-'))
    showChat()
    try{
     await recoverDialogue('brigade:'+key,page.turn.id,replies=>{if(pending)pending.replies=replies;if(!closed&&thread===key)showDialogueDraft(root,replies)},text=>{if(thread===key)error=text});if(thread===key)error=''
    }catch(e){error=(e as Error).message}
    const freshReport=reportContexts.get(key)
    const fresh=await brigadeApi<{messages:ArchivedMessage[];reportId?:string|null}>('chat-archive?'+new URLSearchParams({thread:'brigade:'+key,session:page.session!.id}))
    checkOwner();dialogue[key]=fresh.messages.map(fromArchive);reportContexts.restore(key,page.session!.id,fresh.messages,{reportId:fresh.reportId,expected:freshReport});if(thread===key)selectedReport=reportContexts.get(key).report;refreshed=true
    const current=await loadBriefing();profile=current.profile;version=current.version
   }
  }catch(e){error=(e as Error).message}
  finally{if(!refreshed&&pending?.key===key&&restoredId){const recovered=pending.replies.map((r,i)=>fromArchive({id:restoredId+'-reply-'+i,role:'assistant',...r,at:Date.now()+i,incomplete:true}));const ids=new Set(recovered.map(m=>m.id));dialogue[key]=[...(dialogue[key]??[]).filter(m=>!ids.has(m.id)),...recovered]}pending=null;saving=false;if(!closed&&thread===key&&root.querySelector('.br-ms-compose'))showChat();else if(!closed&&thread!==null&&!sessions[thread]&&root.querySelector('.br-ms-compose'))void restoreChat(thread)}
 }
 async function persist(next:BriefingProfile,success:string,clearAttachment=false):Promise<void>{
  if(saving)return;saving=true;error='Сохраняем…';freeze()
  try{version=await saveBriefing(next,version);profile=next;if(clearAttachment)attachment=undefined;error=success}catch(e){error=(e as Error).message}finally{saving=false;if(!closed)showChat()}
 }
 function showIdentity():void{
  viewToken++
  if(!profile||thread===null||thread==='group')return
  const i=Number(thread);let selected=profile.officers?.[i]?.avatar??i
  root.innerHTML=header('Имя и портрет')+`<label class="br-ms-field">Имя комбата<input data-name maxlength="32" value="${esc(name(i))}"></label><div class="br-ms-avatar-picker">${avatars.map((url,k)=>`<button data-avatar="${k}" aria-pressed="${k===selected}"><img src="${url}" alt="Портрет ${k+1}"></button>`).join('')}</div><button data-save-identity>Сохранить</button><button data-cancel>К чату</button>`;bind()
  root.querySelectorAll<HTMLButtonElement>('[data-avatar]').forEach(b=>b.onclick=()=>{selected=Number(b.dataset.avatar);root.querySelectorAll('[data-avatar]').forEach(v=>v.setAttribute('aria-pressed',String(v===b)))})
  root.querySelector('[data-cancel]')!.addEventListener('click',showChat)
  root.querySelector<HTMLButtonElement>('[data-save-identity]')!.onclick=()=>{const value=root.querySelector<HTMLInputElement>('[data-name]')!.value.trim();if(!value)return;const next=structuredClone(profile!);next.officers??={};next.officers[i]={name:value,avatar:selected};void persist(next,'Имя и портрет сохранены.')}
 }
 function showOrders():void{
  viewToken++
  if(!profile||thread===null)return
  const d=thread==='group'?profile.group:effectiveDoctrine(profile,Number(thread)),standing=(profile.standing??[]).filter(x=>thread==='group'||x.thread==='group'||x.thread===thread)
  root.innerHTML=header('Сохранённые приказы')+`<div class="br-ms-messages"><p>Договорённости в чате применяются в следующих боях. Задача на занятие позиций имеет приоритет над общей долей резерва. Здесь можно изменить темп и общие установки.</p><label class="br-ms-field">Местный резерв, %<input data-reserve type="number" min="10" max="50" value="${d.reservePercent}"></label><label class="br-ms-field">Силы на атаку<select data-attack>${[25,50,75].map(n=>`<option ${n===d.attackPercent?'selected':''}>${n}</option>`).join('')}</select></label><label class="br-ms-field">Интервал решений, секунд<input data-decision type="number" min="0.1" max="10" step="0.1" value="${(d.decisionMs??DEFAULT_DECISION_MS)/1000}"></label><details><summary>Тактика и делегированные настройки</summary><p>Любой из этих параметров можно поручить выбрать и сохранить в чате. Точные указания имеют приоритет над накопленным опытом.</p>${Object.entries(doctrineFields).filter(([key])=>!['reservePercent','attackPercent','decisionMs'].includes(key)&&(key!=='commanderDecisionMs'||thread==='group')).map(([key,f])=>`<p>${esc(f.label)}: <b>${typeof d[key as keyof typeof d]==='number'?esc(formatDoctrineValue(key,Number(d[key as keyof typeof d]))):'по сложности и опыту'}</b></p>`).join('')}</details>${Object.entries(profile.operations??{}).filter(([key])=>thread==='group'||key===thread).map(([key,p])=>`<p><b>РО-${String(Number(key)+1).padStart(2,'0')}</b>: ${esc(operationSummary(p))}</p>`).join('')}<h3>История изменений</h3><p>Актуальные значения показаны выше; более поздний приказ заменяет предыдущий.</p>${standing.map(o=>`<article class="br-ms-message system">${esc(o.text)}</article>`).join('')}<p>Предбоевые карты: ${Object.keys(profile.plans).map(k=>'РО '+(Number(k)+1)).join(', ')||'нет'}.</p></div><div class="br-ms-tools"><button data-save-orders>Сохранить</button>${attachment?'<button data-save-map>Сохранить приложенную карту</button>':''}<button data-clear-orders>Снять линии</button><button data-cancel>К чату</button></div>`;bind();root.querySelector('[data-cancel]')!.addEventListener('click',showChat)
  root.querySelector('[data-save-orders]')!.addEventListener('click',()=>{const reserve=Number(root.querySelector<HTMLInputElement>('[data-reserve]')!.value),decisionMs=Math.round(Number(root.querySelector<HTMLInputElement>('[data-decision]')!.value)*1000);if(!Number.isInteger(reserve)||reserve<10||reserve>50||!Number.isFinite(decisionMs)||decisionMs<100||decisionMs>10000)return;const next=structuredClone(profile!),target=thread==='group'?next.group:(next.personal[thread!]??={});target.reservePercent=reserve;target.decisionMs=decisionMs;if(thread==='group')for(const personal of Object.values(next.personal))delete personal.decisionMs;target.attackPercent=Number(root.querySelector<HTMLSelectElement>('[data-attack]')!.value);void persist(next,'Установки сохранены.')})
  root.querySelector('[data-save-map]')?.addEventListener('click',()=>{const next=structuredClone(profile!);const note=applyBriefingMessage(next,thread!,'',attachment);void persist(next,note,true)})
  root.querySelector('[data-clear-orders]')!.addEventListener('click',()=>{const next=structuredClone(profile!);if(thread==='group')next.plans={};else delete next.plans[thread!];void persist(next,'Предбоевые линии сняты.')})
 }
 async function loadReportContext():Promise<void>{
  const key=thread;if(key===null)return
  const expected=reportContexts.get(key);error='Загружаем прикреплённый бой…';showChat()
  try{await reportContexts.resolve(key,id=>readTeachingReport(owner,id),expected);checkOwner();if(closed||thread!==key)return;selectedReport=reportContexts.get(key).report;error='';if(selectedReport)showReportText();else showChat()}
  catch(e){if(!closed&&thread===key){error=(e as Error).message;showChat()}}
 }
 async function showReports():Promise<void>{
  const token=++viewToken;stash();root.innerHTML=header('Выберите бой')+'<p role="status">Загрузка отчётов…</p>';bind()
  let items:StaffReportItem[];try{items=await availableTeachingReports(owner)}catch(e){error=(e as Error).message;if(!closed&&token===viewToken)showChat();return}if(closed||token!==viewToken)return
  const render=()=>{
   const visible=items.filter(r=>reportFilter==='all'||(reportFilter==='battalion'?r.count===1:r.count!==1))
   root.innerHTML=header('Выберите бой')+`<div class="br-ms-tools" role="group" aria-label="Режим боя">${[['all','Все'],['battalion','Комбат'],['brigade','Комбриг']].map(([key,label])=>`<button data-filter="${key}" aria-pressed="${reportFilter===key}">${label}</button>`).join('')}</div><div class="br-ms-threads">${visible.map((r,i)=>`<button data-report="${i}"><span><b>${esc(r.title)}</b><small>${staffReportMode(r)}${r.count===1?'':' · '+r.count+' РО'} · ${new Date(r.finishedAt).toLocaleString(localeTag())} · ${Math.floor(r.durationSeconds/60)}:${String(Math.floor(r.durationSeconds%60)).padStart(2,'0')}</small></span></button>`).join('')||'<p>В этом режиме сохранённых боёв пока нет.</p>'}</div><button data-cancel>К чату</button>`;bind();root.querySelector('[data-cancel]')!.addEventListener('click',showChat)
   root.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach(b=>b.onclick=()=>{reportFilter=b.dataset.filter!;render()})
   root.querySelectorAll<HTMLButtonElement>('[data-report]').forEach(b=>b.onclick=()=>void(async()=>{freeze();try{const loaded=await readTeachingReport(owner,visible[Number(b.dataset.report)].id);if(closed||token!==viewToken)return;checkOwner();await saveStaffReport(loaded);checkOwner();if(closed||token!==viewToken)return;selectReport(loaded);error='Отчёт выбран. Задайте вопрос штабу или комбату.'}catch(e){error=(e as Error).message}if(!closed&&token===viewToken)showChat()})())
  };render()
 }
 function showReportText():void{
  const token=++viewToken
  if(!selectedReport)return
  const report=selectedReport,local=thread==='group'?-1:Number(thread)-(9-report.count)/2,insights=report.count===1||thread==='group'?report.insights:report.insights.filter(i=>i.sector===local)
  root.innerHTML=header(report.title)+`<div class="br-ms-messages"><p data-i18n-system data-i18n-report>${report.count===1?'Учебный пример из боя игрока · ':''}${esc(report.conclusion)}</p>${(report.turningPoints??[]).filter(p=>thread==='group'||p.sector===local).map(p=>`<article data-i18n-system data-i18n-report class="br-ms-message"><b>${esc(p.significance)}</b><p>${esc(p.situation)}</p><p>${esc(p.decision)}</p><p>${esc(p.consequence)}</p><p>Комбригу: ${esc(p.brigadeAction)}</p><p>Комбату: ${esc(p.battalionAction)}</p></article>`).join('')}${insights.map((i,n)=>`<article data-i18n-system data-i18n-report class="br-ms-message"><b>${esc(i.title)}</b><p>${esc(i.observation)}</p><p>${esc(i.recommendation??'')}</p><button data-episode="${n}">Обсудить эпизод · ${Math.floor(i.seconds/60)}:${String(Math.floor(i.seconds%60)).padStart(2,'0')}</button></article>`).join('')||'<p>Для этого района нет отдельных эпизодов в записи.</p>'}${report.notes.map(n=>`<article class="br-ms-message system"><b>${n.source.startsWith('studied:')?'Учебный вывод':'Дополнение штаба'}</b><p data-no-translate>${esc(n.text)}</p></article>`).join('')}</div><button data-cancel>Обсудить в чате</button>`;bind();root.querySelector('[data-cancel]')!.addEventListener('click',showChat)
  const graph=document.createElement('div');root.querySelector('.br-ms-messages>p')!.after(graph)
  if(report.strengthTimeline)strengthChart=mountStrengthChart(graph,report.strengthTimeline,{side:report.side})
  else{
   graph.className='br-ms-subtitle';graph.textContent='Загружаю график из сохранённого повтора…'
   void(async()=>{
    try{
     checkOwner();const fresh=await readTeachingReport(owner,report.id);checkOwner()
     if(closed||token!==viewToken||!graph.isConnected)return
     if(selectedReport===report)selectReport(fresh)
     if(fresh.strengthTimeline){graph.className='';strengthChart=mountStrengthChart(graph,fresh.strengthTimeline,{side:fresh.side})}
     else graph.textContent='График пока недоступен: сохранённые замеры этого боя не найдены.'
    }catch(e){if(!closed&&token===viewToken&&graph.isConnected)graph.textContent='Не удалось дополнить отчёт графиком: '+(e as Error).message}
   })()
  }
  root.querySelectorAll<HTMLButtonElement>('[data-episode]').forEach(b=>b.onclick=()=>{const i=insights[Number(b.dataset.episode)];replyTo=undefined;draft=`Разберём эпизод «${i.title}» на ${i.seconds.toFixed(1)} с. Почему это сработало или не сработало? Что можно применить в нашем районе и при каких условиях?`;showChat()})
 }
 function editLesson(text:string):void{
  viewToken++
  root.innerHTML=header('Сохранить учебный вывод')+`<p class="br-ms-subtitle">${thread==='group'?'Для всего штаба':'Для '+esc(name(Number(thread)))} · вывод останется в памяти между сессиями. Укажите, когда его применять.</p><div class="br-ms-messages"><textarea class="br-ms-lesson" maxlength="6000" aria-label="Учебный вывод">${esc(text.slice(0,6000))}</textarea></div><div class="br-ms-tools"><button data-save-lesson>Сохранить урок</button><button data-cancel>К чату</button></div>`;bind()
  root.querySelector('[data-cancel]')!.addEventListener('click',showChat)
  root.querySelector('[data-save-lesson]')!.addEventListener('click',()=>{const value=root.querySelector('textarea')!.value.trim();if(value)void addNote(value)})
 }
 async function addNote(text:string):Promise<void>{
  if(!selectedReport||saving)return;const report=selectedReport;saving=true;freeze()
  try{checkOwner();await saveStaffReport(report);checkOwner();report.notes=(await annotateStaffReport(report.id,text,thread??'group')).notes;if(report.count===1&&profile?.memory){const note=report.notes.at(-1)!;profile.memory.studiedLessons??=[];profile.memory.studiedLessons.unshift({...note,reportId:report.id,title:report.title})}error=report.count===1?'Урок сохранён. Штаб переводит его в исполняемый план.':'Вывод добавлен к отчёту. Исходные события боя сохранены.';if(report.count===1){draft='Примени в следующих боях последний сохранённый учебный вывод этого отчёта. Переведи его в исполняемый план.';replyTo=undefined;saving=false;await send()}}catch(e){error=(e as Error).message}finally{saving=false;if(!closed)showChat()}
 }
 function showMap(initial:PlanMap,readOnly=false,onReturn=showChat):void{
  viewToken++
  mapCleanup();clearStrengthChart();let dirty=true,lastRevision='',backgroundKey='';const background=document.createElement('canvas')
  const map=structuredClone(initial);let ink:MapStroke['kind']='defend',stroke:MapStroke|null=null
  root.innerHTML=header(readOnly?'План на карте':'Замысел на карте')+`<div class="br-ms-tools"><select aria-label="Карта плана" ${readOnly?'disabled':''}><option value="-1">Весь фронт</option>${OFFICERS.map((_,i)=>`<option value="${i}">РО ${String(i+1).padStart(2,'0')}</option>`).join('')}</select>${!readOnly?(['defend','reserve','attack'] as const).map((k,i)=>`<button aria-label="${['Защита','Резервы','Атака'][i]}" class="br-ms-color ${i===0?'active':''}" data-ink="${k}" style="--color:${['#ff625c','#7ade8b','#ffda63'][i]}"></button>`).join(''):''}</div><div class="br-ms-mapwrap"><canvas aria-label="Нарисуйте замысел на карте"></canvas></div><div class="br-ms-tools">${readOnly?'<button data-done>К чату</button>':'<button data-undo>Отменить штрих</button><button data-clear>Очистить</button><button data-done>Приложить</button>'}</div><p class="br-ms-subtitle">Красный — предел обороны · зелёный — сбор резерва · жёлтая линия — прорыв, замкнутая область — бой за цель. Новый штрих заменяет прежний того же цвета. ${map.district<0?'Рисуйте в центральной полосе районов.':''}</p>`
  root.querySelector('[data-close]')!.addEventListener('click',()=>{cancelAnimationFrame(raf);if(onReturn!==showChat)onReturn();else close()});root.querySelector('[data-back]')!.addEventListener('click',()=>{cancelAnimationFrame(raf);onReturn()})
  const select=root.querySelector('select')!,canvas=root.querySelector('canvas')!;select.value=String(map.district)
  select.onchange=()=>{if(map.strokes.length&&!confirm(t('Очистить рисунок при смене карты?'))){select.value=String(map.district);return}map.district=Number(select.value);map.extent=1.54;map.projection=2;map.strokes=[];dirty=true}
  root.querySelectorAll<HTMLButtonElement>('[data-ink]').forEach(b=>b.onclick=()=>{ink=b.dataset.ink as typeof ink;root.querySelectorAll('[data-ink]').forEach(x=>x.classList.toggle('active',x===b))})
  const point=(e:PointerEvent)=>{const r=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(.999,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(.999,(e.clientY-r.top)/r.height))}}
  if(!readOnly){canvas.onpointerdown=e=>{if(map.strokes.length>=24)return;canvas.setPointerCapture(e.pointerId);map.strokes=map.strokes.filter(s=>s.kind!==ink);stroke={kind:ink,points:[point(e)]};map.strokes.push(stroke);dirty=true};canvas.onpointermove=e=>{if(stroke&&stroke.points.length<160){stroke.points.push(point(e));dirty=true}};canvas.onpointerup=()=>stroke=null;canvas.onpointercancel=()=>stroke=null}
  root.querySelector('[data-undo]')?.addEventListener('click',()=>{map.strokes.pop();dirty=true});root.querySelector('[data-clear]')?.addEventListener('click',()=>{map.strokes=[];dirty=true})
  root.querySelector('[data-done]')!.addEventListener('click',()=>{cancelAnimationFrame(raf);if(!readOnly)attachment=map;onReturn()})
  const resize=new ResizeObserver(()=>dirty=true);resize.observe(canvas.parentElement!)
  mapCleanup=()=>{cancelAnimationFrame(raf);resize.disconnect();background.width=background.height=1}
  const draw=()=>{if(closed||!canvas.isConnected)return
   const revision=map.district<0?String(getWorldTexture().revision):getMapSurfaceRevision(brigadeMapId(map.district,9))
   if(document.hidden||(!dirty&&revision===lastRevision)){raf=requestAnimationFrame(draw);return}
   dirty=false;lastRevision=revision
   const box=canvas.parentElement!.getBoundingClientRect(),width=Math.min(box.width,box.height*(map.district<0?1:.5)),height=width*(map.district<0?1:2),dpr=Math.min(devicePixelRatio||1,2)
   canvas.style.width=`${width}px`;canvas.style.height=`${height}px`;const r={width,height},pw=Math.max(1,Math.round(width*dpr)),ph=Math.max(1,Math.round(height*dpr))
   if(canvas.width!==pw)canvas.width=pw;if(canvas.height!==ph)canvas.height=ph
   const key=`${map.district}:${map.projection}:${map.extent}:${revision}:${pw}:${ph}`
   if(backgroundKey!==key){background.width=pw;background.height=ph;const c=background.getContext('2d')!;c.scale(dpr,dpr)
   if(map.district<0){
    if(map.projection===2){drawWorldTerrain(c,r.width,r.height,9,'full');c.strokeStyle='#fff8';for(let i=0;i<9;i++){const a=projectWorld({x:.54,y:i/9},9,r.width,r.height),b=projectWorld({x:1,y:(i+1)/9},9,r.width,r.height);c.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);c.fillStyle='#fff';c.font='14px sans-serif';c.fillText(String(i+1).padStart(2,'0'),a.x+4,a.y+(b.y-a.y)*.8)}}
    else{drawLegacyWorldTerrain(c,r.width,r.height,map.extent??1)}
   }
   else{drawMapSurface(c,brigadeMapId(map.district,9),r.width,r.height);drawMapGrid(c,r.width,r.height)}
   backgroundKey=key}
   const c=canvas.getContext('2d')!;c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,r.width,r.height);c.drawImage(background,0,0,r.width,r.height)
   for(const s of map.strokes){c.strokeStyle={defend:'#ff625c',reserve:'#7ade8b',attack:'#ffda63'}[s.kind];c.lineWidth=3;c.lineCap='round';c.beginPath();s.points.forEach((p,i)=>i?c.lineTo(p.x*r.width,p.y*r.height):c.moveTo(p.x*r.width,p.y*r.height));if(s.points.length===1)c.arc(s.points[0].x*r.width,s.points[0].y*r.height,5,0,Math.PI*2);c.stroke()}
   raf=requestAnimationFrame(draw)};draw()
 }
 async function loadProfile():Promise<void>{
  if(closed||profileLoading)return
  profileLoading=true;profileError='';if(thread===null)showList()
  try{
   const result=await loadBriefing();if(closed)return;checkOwner()
   profile=result.profile;version=result.version;profileLoading=false
   if(requestedThread!==null){const target=requestedThread;requestedThread=null;choose(target)}else if(thread===null)showList()
  }catch(error){if(closed)return;profileLoading=false;profileError=(error as Error).message;if(thread===null)showList()}
 }
 void loadProfile()
 void brigadeApi<{available:boolean}>('advisor').then(result=>{if(!closed)available=result.available},()=>{if(!closed)available=false})
 return close
}
