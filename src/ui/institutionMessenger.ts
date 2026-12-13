import { localeTag } from '../i18n'
import {listAcademyArchive} from '../game/academy/store'
import type {AcademyArchiveItem,AcademyBattleRef} from '../game/academy/archive'
import {LESSONS_ENABLED} from '../game/tactics/domain'
import {institutionSessions,sessionOf} from '../game/academy/conversations'
import {CURRICULUM} from '../game/academy/curriculum'
import {lessonContract} from '../game/academy/lesson-contract'
import type {AcademyState} from '../game/academy/domain'
import {institutionSettingsMarkup} from './institutionSettings'
import {institutionPreferences,academyTrainingAuthority,type InstitutionPreferences} from '../game/academy/preferences'
import {visibleInstitutionMessages} from '../game/academy/communication'
import {onAuthStateChanged} from 'firebase/auth'
import {auth} from '../firebase/config'
import {loadAcademy,academyAction,loadAcademyHistory,loadInstitutionMessage,type AcademyResponse} from '../game/academy/store'
import {commanderName,type CommanderId,type Institution,type InstitutionMessage,type InstitutionReply,type InstitutionAction} from '../game/academy/domain'
import {TRAINING_LEVELS,type TrainingDifficulty} from '../core/training'
import {escapeHtml as esc} from './commandUi'
import {bindMessengerViewport} from './messengerViewport'
import {markInstitutionRead} from './inboxState'
import {institutionMessageBody,institutionMessageNavigation,institutionRequestFailure} from './institutionMessageCard'
import {BATTLE_REVIEW_SECTION,INSTITUTION_CONTACTS,LEGACY_INSTITUTION_CONTACTS,institutionPortrait} from './institutionContact'
import {openInstitutionArchive} from './institutionArchive'
import {INBOX_COUNTS,messengerUnread} from './messengerUnread'
import {LEGACY_INSTITUTIONS,isLegacyInstitution} from '../game/academy/domain'
import {mergeInstitutionMessages,institutionHistoryMessages,institutionSubmissionReceipt} from './institutionConversation'
import {availableTeachingReports,readTeachingReport,asksForLatestReport,staffReportMode} from '../game/brigade/staff-library'
import {saveStaffReport} from '../game/brigade/reports'
import {INSTITUTION_SKILLS,institutionWorkMarkup,institutionWorkReceipt} from './institutionWorkControls'
import {academyProgramsMarkup} from './academyEcosystem'
import type {StaffReportItem} from '../game/brigade/report-selection'
import {replyAction,quoteMarkup} from './messengerReply'
import {institutionReply} from '../game/academy/replies'
import './institutionMessenger.css'

export interface InstitutionMessengerOptions {section?:'review';onClose?:()=>void;commander?:CommanderId;difficulty?:TrainingDifficulty;report?:StaffReportItem;draft?:string}
type ReportChoice=StaffReportItem|AcademyArchiveItem
const archived=(item:ReportChoice):item is AcademyArchiveItem=>'source' in item
const choiceLabel=(item:ReportChoice)=>archived(item)?(item.source==='championship'?'Чемпионат':item.mode==='brigade'?'Комбриг':'Комбат'):staffReportMode(item)
interface Submission {archiveBattle?:AcademyBattleRef;sessionId?:string;replyTo?:InstitutionReply;id:string;text:string;at:number;state:'sending'|'uncertain';commander?:CommanderId;difficulty:TrainingDifficulty;reportId?:string;reportSource?:'reports'|'enemy-reports'}
interface WorkSubmission {id:string;action:'assign'|'configure'|'edit_lesson';details:Parameters<typeof academyAction>[2];state:'sending'|'uncertain'}
interface ComposerMemory {replyTo?:InstitutionReply;text:string;submission?:Submission;workSubmission?:WorkSubmission;report?:ReportChoice}
const composers=new Map<string,ComposerMemory>()
let closeActive:(()=>void)|null=null
const chevron='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>'
const refreshIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M6.2 7a7 7 0 0 1 11.5-1L20 9M4 15l2.3 3A7 7 0 0 0 18 17"/></svg>'
const sendIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>'

export function openInstitutionMessenger(role:Institution,options:InstitutionMessengerOptions={}):()=>void{
 closeActive?.()
 const owner=auth.currentUser?.uid??null,memoryKey=`${owner??'local'}:${role}`,contact=options.section==='review'||options.report?BATTLE_REVIEW_SECTION:INSTITUTION_CONTACTS[role]
 const memory:ComposerMemory=composers.get(memoryKey)??{text:''};if(options.report)memory.report=options.report;composers.set(memoryKey,memory)
 if(options.draft&&!memory.submission)memory.text=options.draft
 const previousFocus=document.activeElement instanceof HTMLElement?document.activeElement:null
 const root=document.createElement('section')
 root.className='institution-messenger';root.dataset.institution=role
 root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label',contact.title)
 root.innerHTML=`<header class="ic-header"><button class="ic-icon-button" data-back aria-label="Назад к сообщениям">${chevron}</button><span class="ic-avatar" aria-hidden="true">${institutionPortrait(role)}</span><div class="ic-heading"><h1>${esc(contact.title)}</h1><p>${esc(contact.subtitle)}</p></div><button class="ic-icon-button" data-settings-open aria-label="Настройки службы"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></svg></button><button class="ic-icon-button" data-refresh aria-label="Обновить переписку">${refreshIcon}</button></header>
  ${institutionSettingsMarkup()}${institutionWorkMarkup(role)}
  <nav class="ic-session-tools" aria-label="Действия переписки"><button data-session-new aria-label="Новый разговор" title="Новый разговор">Новый</button><button data-session-archive aria-expanded="false">Архив</button>${!LESSONS_ENABLED?'<button data-tactics aria-label="Тактическое досье" title="Тактическое досье">Тактики</button>':role==='academy'?'<button data-lessons-open>Уроки</button>':''}<button data-reports aria-label="Прикрепить отчёт боя" title="Прикрепить отчёт боя"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 13 7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7l9-9M6 15l8-8"/></svg><span>Отчёт</span></button></nav><div class="ic-session-picker" data-session-picker hidden><label>Разговор<select data-session-list></select></label><button data-session-resume hidden>Продолжить этот разговор</button></div>
  ${LESSONS_ENABLED&&role==='academy'?`<section class="ic-lesson-editor" data-lesson-editor hidden><h2>Содержание урока</h2><label>Урок<select data-edit-kind>${CURRICULUM.map(s=>`<option value="${s.id}">${s.id.slice(-2)} · ${esc(s.title)}</option>`).join('')}</select></label><label>Название<input data-edit-title maxlength="120"></label><label>Чему служит<textarea data-edit-purpose maxlength="1800"></textarea></label><label>Порядок действий<textarea data-edit-instructions maxlength="1800"></textarea></label><p data-edit-criterion></p><p>Содержание меняется для новых попыток. Условия зачёта движка приведены выше и не меняются правкой текста.</p><button data-lesson-save>Сохранить урок</button><button data-lessons-close>Закрыть</button></section>`:''}
  <div class="ic-history" tabindex="0" aria-label="История переписки"><div class="ic-history-tools"><button data-earlier disabled>Предыдущие сообщения</button></div><div data-programs></div><div data-timeline></div></div>
  <footer class="ic-footer"><div class="ic-report-picker" data-report-picker hidden><label>Выберите бой<select data-report-list aria-label="Отчёт боя"></select></label><button data-more-battles hidden>Ещё бои</button><button data-attach>Прикрепить</button><button data-cancel-picker aria-label="Закрыть выбор отчёта">×</button></div><div class="ic-report-attachment" data-attachment hidden><span data-attachment-title></span><button data-clear-report aria-label="Убрать отчёт">×</button></div><div data-reply-preview></div><p class="ic-status" data-status role="status"></p><div class="ic-recovery" data-recovery hidden><button data-retry>Повторить отправку</button></div><form class="ic-compose"><textarea data-compose rows="1" maxlength="4000" aria-label="Сообщение" placeholder="Сообщение…"></textarea><button type="submit" class="ic-send" aria-label="Отправить сообщение" disabled>${sendIcon}</button></form></footer><span class="ic-sr-only" data-announcement aria-live="polite"></span>`
 document.body.append(root)
 const releaseViewport=bindMessengerViewport(root),events=new AbortController(),signal=events.signal
 const history=root.querySelector<HTMLElement>('.ic-history')!,timeline=root.querySelector<HTMLElement>('[data-timeline]')!,composer=root.querySelector<HTMLTextAreaElement>('[data-compose]')!,sendButton=root.querySelector<HTMLButtonElement>('.ic-send')!,statusNode=root.querySelector<HTMLElement>('[data-status]')!,earlierButton=root.querySelector<HTMLButtonElement>('[data-earlier]')!,refreshButton=root.querySelector<HTMLButtonElement>('[data-refresh]')!,recovery=root.querySelector<HTMLElement>('[data-recovery]')!
 let closed=false,accountInvalid=false,loaded=false,loading=false,sending=false,loadingEarlier=false,composing=false,version=-1,status='Загружаем переписку…',nextHistory:string|null|undefined
 let sessionState:AcademyState|undefined,selectedSession:string|undefined,sessionBusy=false
 let messages:InstitutionMessage[]=[],actions:InstitutionAction[]=[],commander:CommanderId|undefined=options.commander,difficulty:TrainingDifficulty='exam',lastMarkup=''
 let reportWarning=''
 let preparing=false,reportItems:ReportChoice[]=[],archiveCursor:string|null=null,activeRequestId=memory.submission?.id
 let workSending=false,workStatus='',workEnabled=true,lastProgramMarkup=''
 let preferences:InstitutionPreferences={enabled:true,notifications:'important',responseStyle:'brief',instructions:''},trainingAuthority:'all'|'respect_orders'='all',background=true
 const settingsPanel=root.querySelector<HTMLElement>('[data-settings-panel]')!
 // Secondary service destinations stay available without a second chat toolbar.
 // Retired General Staff and Military Police conversations open read-only.
 settingsPanel.querySelector('header')!.insertAdjacentHTML('afterend',`<nav class="ic-service-links" aria-label="Разделы академии"><button data-academy-section="trials">Чемпионат</button>${LEGACY_INSTITUTIONS.map(legacy=>`<button data-legacy-archive="${legacy}">${esc(LEGACY_INSTITUTION_CONTACTS[legacy].title)}<span class="ic-archive-count" data-archive-count="${legacy}" hidden></span></button>`).join('')}</nav>`)
 const paintArchiveCounts=()=>root.querySelectorAll<HTMLElement>('[data-archive-count]').forEach(badge=>{const n=messengerUnread(badge.dataset.archiveCount);badge.hidden=!n;badge.textContent=n?` · ${n}`:''})
 paintArchiveCounts();window.addEventListener(INBOX_COUNTS,paintArchiveCounts,{signal})
 const settingsHeader=root.querySelector<HTMLElement>('.ic-header')!,settingsLayout=new ResizeObserver(()=>{settingsPanel.style.top=`${settingsHeader.offsetTop+settingsHeader.offsetHeight}px`});settingsLayout.observe(settingsHeader)
 const picker=root.querySelector<HTMLElement>('[data-report-picker]')!,reportList=root.querySelector<HTMLSelectElement>('[data-report-list]')!
 let timer:ReturnType<typeof setTimeout>|undefined,unwatch=()=>{}
 const sameOwner=()=>!accountInvalid&&(auth.currentUser?.uid??null)===owner
 const alive=()=>!closed&&sameOwner()
 const unresolvedActions=()=>actions.filter(action=>action.institution===role&&action.type==='chat'&&action.status==='pending')
 const pendingRemote=()=>unresolvedActions().length>0
 const staleRemote=()=>unresolvedActions().some(action=>Date.now()-action.at>=180_000)
 const close=()=>{
  if(closed)return
  closed=true;events.abort();unwatch();settingsLayout.disconnect();if(timer)clearTimeout(timer);releaseViewport();root.remove()
  if(closeActive===close)closeActive=null
  options.onClose?.()
  if(previousFocus?.isConnected&&previousFocus.getClientRects().length)previousFocus.focus({preventScroll:true})
 }
 closeActive=close
 function invalidateOwner():void{
  if(closed||accountInvalid)return
  accountInvalid=true;if(timer)clearTimeout(timer)
  composers.delete(memoryKey);memory.text='';delete memory.submission;delete memory.workSubmission;delete memory.report;delete memory.replyTo;reportItems=[];reportList.replaceChildren();picker.hidden=true
  workStatus='';root.querySelector<HTMLTextAreaElement>('[data-work-note]')!.value=''
  composer.value='';messages=[];actions=[];timeline.replaceChildren();root.querySelector('[data-programs]')!.replaceChildren();status='Аккаунт изменился. Закройте переписку и откройте её заново.';updateControls()
 }
 function resizeComposer():void{composer.style.height='auto';composer.style.height=`${Math.min(132,Math.max(44,composer.scrollHeight))}px`}
 function updateControls():void{
  const preview=root.querySelector<HTMLElement>('[data-reply-preview]')!,quote=memory.replyTo?quoteMarkup(memory.replyTo,true):''
  if(preview.innerHTML!==quote)preview.innerHTML=quote
  root.querySelectorAll<HTMLButtonElement>('[data-reply],[data-reply-cancel]').forEach(button=>button.disabled=accountInvalid||preparing)
  const archived=!!sessionState&&selectedSession!==institutionSessions(sessionState,role).current
  const busy=sessionBusy||sending||preparing||workSending||!!memory.submission||pendingRemote()
  composer.disabled=accountInvalid||preparing||archived
  sendButton.disabled=archived||accountInvalid||!loaded||busy||!composer.value.trim()||composing
  refreshButton.disabled=accountInvalid||loading
  earlierButton.disabled=accountInvalid||!loaded||loadingEarlier||nextHistory===null
  earlierButton.textContent=loadingEarlier?'Загружаем…':nextHistory===null?'Начало переписки':'Предыдущие сообщения'
  earlierButton.hidden=!loaded
  recovery.hidden=accountInvalid||memory.submission?.state!=='uncertain'
  statusNode.textContent=status||(memory.submission?.state==='uncertain'?'Отправка не подтверждена. Повтор использует то же сообщение.':staleRemote()?'Проверяем состояние предыдущей отправки…':busy?'Ожидаем ответ. Можно писать следующее сообщение.':institutionRequestFailure(role,activeRequestId,actions))
  root.querySelectorAll<HTMLSelectElement>('select').forEach(select=>select.disabled=accountInvalid)
  root.querySelectorAll<HTMLButtonElement>('[data-reports],[data-attach],[data-clear-report],[data-more-battles]').forEach(button=>button.disabled=accountInvalid||busy)
  const settingsBusy=accountInvalid||!loaded||workSending||!!memory.workSubmission
  root.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|HTMLButtonElement>('[data-settings-panel] input,[data-settings-panel] select,[data-settings-panel] textarea,[data-settings-save]').forEach(element=>element.disabled=settingsBusy)
  root.querySelector<HTMLElement>('[data-settings-status]')!.textContent=workStatus
  const workBusy=archived||accountInvalid||!loaded||busy||!!memory.workSubmission
  root.querySelectorAll<HTMLButtonElement|HTMLSelectElement|HTMLTextAreaElement>('[data-work-assign],[data-work-skill],[data-work-note],[data-commander],[data-difficulty]').forEach(element=>element.disabled=workBusy)
  root.querySelectorAll<HTMLButtonElement>('[data-academy-section]').forEach(button=>button.disabled=accountInvalid||!loaded||workSending)
  const enabled=root.querySelector<HTMLInputElement>('[data-work-enabled]')!;enabled.disabled=workBusy;enabled.checked=loaded&&workEnabled
  root.querySelector<HTMLElement>('[data-work-policy-state]')!.textContent=!loaded?'Загружаем настройку…':workEnabled?'Включено для всех 18 комбатов':role==='academy'?'Выключено; поручения ждут включения':'Выключено; ручные поручения доступны'
  root.querySelector<HTMLElement>('[data-work-status]')!.textContent=workStatus||(memory.workSubmission?.state==='uncertain'?'Сохранение не подтверждено. Проверьте отправку: повтор не создаст второе поручение.':'')
  const workRetry=root.querySelector<HTMLButtonElement>('[data-work-retry]')!;workRetry.hidden=accountInvalid||memory.workSubmission?.state!=='uncertain';workRetry.disabled=workSending||!loaded
  root.querySelectorAll<HTMLButtonElement>('[data-session-new],[data-session-resume],[data-lesson-save]').forEach(b=>b.disabled=accountInvalid||!loaded||busy)
  root.querySelector<HTMLElement>('[data-session-resume]')!.hidden=!archived
  const attached=root.querySelector<HTMLElement>('[data-attachment]')!;attached.hidden=!memory.report
  root.querySelector<HTMLElement>('[data-attachment-title]')!.textContent=memory.report?`${choiceLabel(memory.report)} · ${memory.report.title}${reportWarning?' · '+reportWarning:''}`:''
 }
 function updateContext():void{
  const title=root.querySelector<HTMLElement>('[data-context-title]')
  if(title)title.textContent=`${commanderName(commander)} · ${TRAINING_LEVELS.find(level=>level.id===difficulty)?.label??difficulty}`
 }
 function renderMessages(mode:'update'|'bottom'|'older'='update'):void{
  const latest=messages.filter(m=>m.role==='assistant'&&sessionOf(m)===(selectedSession??'main')).sort((a,b)=>b.at-a.at||(b.id>a.id?1:b.id<a.id?-1:0))[0]
  if(owner&&alive()&&latest&&!document.hidden)markInstitutionRead(owner,role,latest)
  if(!alive())return
  const submission=memory.submission,showPending=submission&&!messages.some(message=>message.id===`${submission.id}-user`)
  let day=''
  const markup=messages.filter(m=>sessionOf(m)===(selectedSession??'main')).map(message=>{
   const date=new Date(message.at),dateKey=date.toLocaleDateString(localeTag()),separator=day!==dateKey?`<p class="ic-date">${esc(dateKey)}</p>`:'';day=dateKey
   return `${separator}<article class="ic-message ${message.role==='user'?'mine':''}" data-message-id="${esc(message.id)}">${message.replyTo?quoteMarkup(message.replyTo):''}${institutionMessageBody(message)}${replyAction(message.id)}<time datetime="${date.toISOString()}">${message.role==='user'?'Вы · ':''}${date.toLocaleTimeString(localeTag(),{hour:'2-digit',minute:'2-digit'})}</time></article>`
  }).join('')+(showPending?`<article class="ic-message mine ic-pending" data-message-id="${esc(submission.id)}">${submission.replyTo?quoteMarkup(submission.replyTo):''}<p>${esc(submission.text)}</p><small>${submission.state==='sending'?'Отправляем…':'Отправка ещё не подтверждена'}</small></article>`:'')
  const content=markup||`<div class="ic-empty"><span class="ic-empty-mark">${institutionPortrait(role)}</span><h2>${loaded?'Начните разговор':'Загружаем переписку'}</h2><p>${loaded?esc(contact.prompt):'Сохранённые сообщения появятся здесь.'}</p></div>`
  if(content===lastMarkup){if(mode==='bottom')history.scrollTop=history.scrollHeight;return}
  const nearBottom=history.scrollHeight-history.scrollTop-history.clientHeight<72,oldTop=history.scrollTop,oldHeight=history.scrollHeight,top=history.getBoundingClientRect().top
  const anchor=Array.from(timeline.querySelectorAll<HTMLElement>('[data-message-id]')).find(element=>element.getBoundingClientRect().bottom>=top)
  const anchorId=anchor?.dataset.messageId,anchorOffset=anchor?anchor.getBoundingClientRect().top-top:0
  timeline.innerHTML=content;lastMarkup=content
  if(mode==='bottom'||(mode==='update'&&nearBottom))history.scrollTop=history.scrollHeight
  else{
   const newAnchor=anchorId?Array.from(timeline.querySelectorAll<HTMLElement>('[data-message-id]')).find(element=>element.dataset.messageId===anchorId):undefined
   history.scrollTop=newAnchor?oldTop+newAnchor.getBoundingClientRect().top-top-anchorOffset:mode==='older'?oldTop+history.scrollHeight-oldHeight:oldTop
  }
 }
 function absorb(result:AcademyResponse,mode:'update'|'bottom'='update'):void{
  if(!alive()||result.state.version<version)return
  const wasLoaded=loaded,previousIds=new Set(messages.map(message=>message.id))
  version=result.state.version;loaded=true;sessionState=result.state;selectedSession??=institutionSessions(result.state,role).current
  root.querySelector<HTMLSelectElement>('[data-session-list]')!.innerHTML=institutionSessions(result.state,role).items.slice().reverse().map(s=>`<option value="${esc(s.id)}" ${s.id===selectedSession?'selected':''}>${esc(s.title)} · ${new Date(s.at).toLocaleDateString(localeTag())}${s.id===institutionSessions(result.state,role).current?' · текущий':''}</option>`).join('')
  messages=visibleInstitutionMessages(result.state,role,mergeInstitutionMessages(messages,result.state.chats[role]));actions=result.state.actions
  preferences=institutionPreferences(result.state,role);trainingAuthority=academyTrainingAuthority(result.state);background=result.state.background
  workEnabled=result.state.institutionPolicies?.[role]?.enabled!==false
  if(memory.workSubmission){const receipt=institutionWorkReceipt(role,memory.workSubmission.id,actions);if(receipt&&receipt.status!=='pending'){workStatus=receipt.detail;delete memory.workSubmission}}
  if(!activeRequestId)activeRequestId=unresolvedActions().at(-1)?.id
  if(!commander){commander=result.state.selected;const select=root.querySelector<HTMLSelectElement>('[data-commander]');if(select)select.value=commander}
  if(memory.submission&&institutionSubmissionReceipt(memory.submission.id,messages,actions)!=='unknown')delete memory.submission
  const programMarkup=LESSONS_ENABLED?academyProgramsMarkup(result.state,{institution:role,compact:true}):''
  if(programMarkup!==lastProgramMarkup){
   const nearBottom=history.scrollHeight-history.scrollTop-history.clientHeight<72,oldHeight=history.scrollHeight,oldTop=history.scrollTop
   root.querySelector<HTMLElement>('[data-programs]')!.innerHTML=programMarkup;lastProgramMarkup=programMarkup
   history.scrollTop=nearBottom?history.scrollHeight:oldTop+history.scrollHeight-oldHeight
  }
  updateContext();renderMessages(wasLoaded?mode:'bottom');updateControls()
  if(wasLoaded&&messages.some(message=>message.role==='assistant'&&!previousIds.has(message.id)))root.querySelector<HTMLElement>('[data-announcement]')!.textContent=`Новый ответ: ${contact.title}`
 }
 function poll():void{
  if(timer)clearTimeout(timer)
  // Saved training receipts also arrive while the player is reading an idle
  // conversation. Observe-only requests never start simulations.
  if(alive())timer=setTimeout(()=>{if(document.hidden)poll();else void refresh()},pendingRemote()||memory.submission?.state==='sending'?8000:15000)
 }
 async function refresh(preserveStatus=false):Promise<void>{
  if(!alive()||loading)return
  loading=true;updateControls()
  try{
   const result=await loadAcademy({observe:true});if(!alive())return;if(!preserveStatus)status='';absorb(result)
   const recoverSaved=result.state.pendingChatActions?.find(action=>action.state==='pending'&&action.institution===role)
   if(recoverSaved&&!document.hidden&&!sending&&!workSending&&!preparing&&!memory.submission&&!memory.workSubmission){
    // Recover only this already accepted chat receipt. Training and championship
    // simulation belong to the idle lobby/server worker, never to a chat poll.
    const recovered=await academyAction(role,'chat',{},recoverSaved.parentId);if(alive())absorb(recovered)
   }
  }
  catch(error){if(!sameOwner())invalidateOwner();else if(!closed)status=(error as Error).message}
  finally{loading=false;if(alive()){renderMessages();updateControls();poll()}}
 }
 async function older():Promise<void>{
  if(!alive()||!loaded||loadingEarlier||nextHistory===null)return
  loadingEarlier=true;updateControls()
  try{
   const page=await loadAcademyHistory(role,nextHistory)
   if(!alive())return
   nextHistory=page.next;messages=mergeInstitutionMessages(messages,institutionHistoryMessages(role,page.entries));status='';renderMessages('older')
  }catch(error){if(!sameOwner())invalidateOwner();else if(!closed)status=(error as Error).message}
  finally{loadingEarlier=false;if(alive())updateControls()}
 }
 async function performWork(submission:WorkSubmission):Promise<void>{
  if(!alive()||workSending)return
  memory.workSubmission=submission;submission.state='sending';workSending=true;workStatus=submission.action==='configure'?'Сохраняем настройку…':'Сохраняем поручение…';updateControls()
  try{
   const result=await academyAction(role,submission.action,submission.details,submission.id)
   if(!sameOwner()){invalidateOwner();return}
   const receipt=institutionWorkReceipt(role,submission.id,result.state.actions)
   if(receipt&&receipt.status!=='pending'){
    workStatus=receipt.detail
    if(memory.workSubmission?.id===submission.id)delete memory.workSubmission
    if(receipt.status==='executed'&&submission.action==='assign'&&!closed)root.querySelector<HTMLTextAreaElement>('[data-work-note]')!.value=''
   }else if(memory.workSubmission?.id===submission.id){memory.workSubmission.state='uncertain';workStatus='Подтверждение поручения ещё не получено.'}
   if(!closed)absorb(result,'bottom')
  }catch(error){
   if(memory.workSubmission?.id===submission.id)memory.workSubmission.state='uncertain'
   if([400,401,403,404,422].includes((error as {status?:number}).status??0)&&memory.workSubmission?.id===submission.id)delete memory.workSubmission
   if(!sameOwner()){invalidateOwner();return}
   workStatus=(error as Error).message
   if(!closed)await refresh(true)
  }finally{workSending=false;if(alive())updateControls()}
 }
 async function transmit(submission:Submission):Promise<void>{
  memory.submission=submission;activeRequestId=submission.id;submission.state='sending';sending=true;status='';renderMessages('bottom');updateControls()
  try{
   const result=await academyAction(role,'chat',{sessionId:submission.sessionId,text:submission.text,replyToId:submission.replyTo?.id,commander:submission.commander,difficulty:submission.difficulty,reportId:submission.reportId,reportSource:submission.reportSource,archiveBattle:submission.archiveBattle},submission.id)
   if(!sameOwner()){invalidateOwner();return}
   if(memory.submission?.id===submission.id)delete memory.submission
   if(!closed){status='';absorb(result)}
  }catch(error){
   if(memory.submission?.id===submission.id){
    if([400,401,403,404,422].includes((error as {status?:number}).status??0)){
     delete memory.submission
     if(!memory.text.trim()){memory.text=submission.text;memory.replyTo=submission.replyTo;if(!closed){composer.value=memory.text;resizeComposer()}}
    }else memory.submission.state='uncertain'
   }
   if(!sameOwner()){invalidateOwner();return}
   if(!closed){status=(error as Error).message;await refresh(true)}
  }finally{sending=false;if(alive()){renderMessages();updateControls();poll()}}
 }
 async function send():Promise<void>{
  const text=composer.value.trim()
  if(!alive()||!loaded||sessionBusy||sessionState&&selectedSession!==institutionSessions(sessionState,role).current||sending||preparing||pendingRemote()||memory.submission||!text||composing)return
  let selected=memory.report
  preparing=true;status='Подготавливаем сообщение…';updateControls()
  try{
   if(!selected&&asksForLatestReport(text)){
    const choices=role==='academy'?await firstBattlePage():await availableTeachingReports(owner??'local')
    selected=choices[0]
    if(!selected)throw new Error('Сохранённых боёв пока нет.')
   }
   let localReport
   if(selected&&!archived(selected)){
    const report=await readTeachingReport(owner??'local',selected.id)
    if(!alive())return
    await saveStaffReport(report)
    localReport=report
   }
   if(owner&&selected&&(!archived(selected)||selected.source!=='championship')){
    const source=archived(selected)?selected.source:'reports'
    try{
     const tape=await import('../game/academy/attach-replay')
     const warning=source==='championship'?'':await tape.prepareCommanderReportReplay(owner,localReport??selected,source)
     if(!alive())return
     reportWarning=warning;updateControls()
    }
    catch{if(!alive())return;reportWarning='Не удалось перенести повтор с устройства.';updateControls()}
   }
   if(!alive())return
  }catch(error){if(!sameOwner())invalidateOwner();else if(!closed)status=(error as Error).message;return}
  finally{preparing=false;if(alive())updateControls()}
  const submission:Submission={sessionId:selectedSession,id:crypto.randomUUID(),text,at:Date.now(),state:'sending',replyTo:memory.replyTo?structuredClone(memory.replyTo):undefined,commander:memory.replyTo?.card?.commander??commander,difficulty,...(selected&&(!archived(selected)||selected.source!=='championship')?{reportId:selected.id,reportSource:archived(selected)?selected.source as 'reports'|'enemy-reports':'reports' as const}:{}),...(selected&&role==='academy'?{archiveBattle:{id:selected.id,source:archived(selected)?selected.source:'reports' as const}}:{})}
  memory.text='';delete memory.replyTo;composer.value='';resizeComposer()
  await transmit(submission)
 }
 async function firstBattlePage():Promise<ReportChoice[]>{
  const [server,local]=await Promise.allSettled([listAcademyArchive(),availableTeachingReports(owner??'local')])
  if(!alive())return []
  if(server.status==='rejected'&&local.status==='rejected')throw server.reason
  archiveCursor=server.status==='fulfilled'?server.value.next:null
  const items=server.status==='fulfilled'?server.value.items:[]
  const known=new Set(items.filter(i=>i.source!=='championship').map(i=>i.id))
  const legacy=local.status==='fulfilled'?local.value.filter(i=>!known.has(i.id)):[]
  return [...items,...legacy].sort((a,b)=>b.finishedAt-a.finishedAt)
 }
 async function chooseReport(more=false):Promise<void>{
  if(!alive()||preparing||sending||memory.submission)return
  preparing=true;status='Загружаем отчёты…';updateControls()
  try{
   if(more&&archiveCursor){
    const page=await listAcademyArchive(archiveCursor);if(!alive())return
    archiveCursor=page.next
    const known=new Set(reportItems.filter(archived).map(i=>i.source+':'+i.id))
    reportItems.push(...page.items.filter(i=>!known.has(i.source+':'+i.id)))
   }else{
    const items=role==='academy'?await firstBattlePage():await availableTeachingReports(owner??'local')
    if(!alive())return
    reportItems=items
   }
   if(!reportItems.length)throw new Error('Сохранённых боёв пока нет.')
   reportList.innerHTML=reportItems.map((item,index)=>`<option value="${index}">${esc(choiceLabel(item)+' · '+item.title+(item.finishedAt?' · '+new Date(item.finishedAt).toLocaleString(localeTag()):''))}</option>`).join('')
   root.querySelector<HTMLButtonElement>('[data-more-battles]')!.hidden=!archiveCursor
   picker.hidden=false;reportList.focus();status=''
  }catch(error){if(!sameOwner())invalidateOwner();else if(!closed)status=(error as Error).message}
  finally{preparing=false;if(alive())updateControls()}
 }
 function fillSettings():void{
  root.querySelector<HTMLSelectElement>('[data-settings-notifications]')!.value=preferences.notifications
  root.querySelector<HTMLSelectElement>('[data-settings-style]')!.value=preferences.responseStyle
  root.querySelector<HTMLTextAreaElement>('[data-settings-instructions]')!.value=preferences.instructions
  root.querySelector<HTMLInputElement>('[data-settings-enabled]')!.checked=preferences.enabled
  root.querySelector<HTMLInputElement>('[data-settings-authority]')!.checked=trainingAuthority==='all'
  root.querySelector<HTMLInputElement>('[data-settings-background]')!.checked=background
 }
 async function switchSession(create:boolean){
  if(!alive()||!loaded||sessionBusy||sending||pendingRemote()||memory.submission)return
  sessionBusy=true;updateControls()
  try{const result=await academyAction(role,create?'session-new':'session-resume',{sessionId:selectedSession});if(!alive())return;selectedSession=undefined;delete memory.replyTo;activeRequestId=undefined;status='';absorb(result,'bottom')}
  catch(e){if(alive())status=(e as Error).message}finally{sessionBusy=false;if(alive())updateControls()}
 }
 root.querySelector('[data-session-new]')!.addEventListener('click',()=>void switchSession(true),{signal})
 root.querySelector('[data-session-resume]')!.addEventListener('click',()=>void switchSession(false),{signal})
 root.querySelector('[data-session-archive]')!.addEventListener('click',()=>{const picker=root.querySelector<HTMLElement>('[data-session-picker]')!;picker.hidden=!picker.hidden;root.querySelector('[data-session-archive]')!.setAttribute('aria-expanded',String(!picker.hidden));if(!picker.hidden)root.querySelector<HTMLSelectElement>('[data-session-list]')!.focus()},{signal})
 root.querySelector<HTMLSelectElement>('[data-session-list]')!.addEventListener('change',event=>{selectedSession=(event.target as HTMLSelectElement).value;delete memory.replyTo;status='';renderMessages('bottom');updateControls();if(!messages.some(m=>sessionOf(m)===selectedSession))void older()},{signal})
 function fillLesson(){
  const kind=root.querySelector<HTMLSelectElement>('[data-edit-kind]')!.value,c=lessonContract(kind,sessionState?.lessonEditions?.[kind])
  root.querySelector<HTMLInputElement>('[data-edit-title]')!.value=c.title;root.querySelector<HTMLTextAreaElement>('[data-edit-purpose]')!.value=c.purpose;root.querySelector<HTMLTextAreaElement>('[data-edit-instructions]')!.value=c.instructions
  root.querySelector<HTMLElement>('[data-edit-criterion]')!.textContent='Зачёт: '+c.criterion
 }
 root.querySelector('[data-lessons-open]')?.addEventListener('click',()=>{fillLesson();root.querySelector<HTMLElement>('[data-lesson-editor]')!.hidden=false},{signal})
 root.querySelector('[data-lessons-close]')?.addEventListener('click',()=>{root.querySelector<HTMLElement>('[data-lesson-editor]')!.hidden=true},{signal})
 root.querySelector('[data-edit-kind]')?.addEventListener('change',fillLesson,{signal})
 root.querySelector('[data-lesson-save]')?.addEventListener('click',()=>{
  if(!alive()||!loaded||workSending||memory.workSubmission)return
  const value=(k:string)=>root.querySelector<HTMLInputElement|HTMLTextAreaElement>(`[data-edit-${k}]`)!.value
  void performWork({id:crypto.randomUUID(),action:'edit_lesson',details:{kind:value('kind'),lessonEdit:{title:value('title'),purpose:value('purpose'),instructions:value('instructions')}},state:'sending'})
 },{signal})
 root.querySelector('[data-settings-open]')!.addEventListener('click',()=>{if(!alive()||!loaded)return;fillSettings();settingsPanel.hidden=false;root.querySelector<HTMLSelectElement>('[data-settings-notifications]')!.focus()},{signal})
 root.querySelector('[data-settings-close]')!.addEventListener('click',()=>{settingsPanel.hidden=true;root.querySelector<HTMLButtonElement>('[data-settings-open]')!.focus()},{signal})
 root.querySelector('[data-settings-save]')!.addEventListener('click',()=>{
  if(!alive()||!loaded||workSending||memory.workSubmission)return
  const checked=(name:string)=>root.querySelector<HTMLInputElement>(`[data-settings-${name}]`)!.checked
  void performWork({id:crypto.randomUUID(),action:'configure',details:{scope:checked('all')?'all':'current',settings:{notifications:root.querySelector<HTMLSelectElement>('[data-settings-notifications]')!.value as InstitutionPreferences['notifications'],responseStyle:root.querySelector<HTMLSelectElement>('[data-settings-style]')!.value as InstitutionPreferences['responseStyle'],instructions:root.querySelector<HTMLTextAreaElement>('[data-settings-instructions]')!.value,enabled:checked('enabled'),trainingAuthority:checked('authority')?'all':'respect_orders',background:checked('background')}},state:'sending'})
 },{signal})
 composer.value=memory.text;resizeComposer()
 if(!LESSONS_ENABLED)root.querySelector('.ic-work')?.setAttribute('hidden','')
 root.querySelector('[data-tactics]')?.addEventListener('click',()=>{close();window.dispatchEvent(new CustomEvent('combat-open-academy',{detail:{mode:'battalion',commander,ownerUid:owner}}))},{signal})
 const commanderSelect=root.querySelector<HTMLSelectElement>('[data-commander]')
 if(commanderSelect&&commander)commanderSelect.value=commander
 commanderSelect?.addEventListener('change',()=>{commander=commanderSelect.value as CommanderId;updateContext()},{signal})
 const skillSelect=root.querySelector<HTMLSelectElement>('[data-work-skill]')!
 skillSelect.addEventListener('change',()=>{root.querySelector<HTMLElement>('[data-work-goal]')!.textContent=INSTITUTION_SKILLS[skillSelect.value as keyof typeof INSTITUTION_SKILLS].goal},{signal})
 root.querySelector('[data-work-assign]')!.addEventListener('click',()=>{
  if(!alive()||!loaded||!commander||workSending||memory.workSubmission)return
  const kind=skillSelect.value as keyof typeof INSTITUTION_SKILLS,text=root.querySelector<HTMLTextAreaElement>('[data-work-note]')!.value.trim()||INSTITUTION_SKILLS[kind].goal
  void performWork({id:crypto.randomUUID(),action:'assign',details:{commander,difficulty,kind,text},state:'sending'})
 },{signal})
 root.querySelector<HTMLInputElement>('[data-work-enabled]')!.addEventListener('change',event=>{
  const input=event.currentTarget as HTMLInputElement,enabled=input.checked;input.checked=workEnabled
  if(!alive()||!loaded||workSending||memory.workSubmission)return
  void performWork({id:crypto.randomUUID(),action:'configure',details:{enabled},state:'sending'})
 },{signal})
 root.querySelector('[data-work-retry]')!.addEventListener('click',()=>{if(alive()&&!workSending&&memory.workSubmission?.state==='uncertain')void performWork(memory.workSubmission)},{signal})
 composer.addEventListener('input',()=>{memory.text=composer.value;if(!sending&&!preparing&&!memory.submission&&!pendingRemote()){status='';activeRequestId=undefined}resizeComposer();updateControls()},{signal})
 composer.addEventListener('compositionstart',()=>{composing=true;updateControls()},{signal})
 composer.addEventListener('compositionend',()=>{composing=false;memory.text=composer.value;resizeComposer();updateControls()},{signal})
 composer.addEventListener('keydown',event=>{if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&!event.isComposing){event.preventDefault();void send()}},{signal})
 root.querySelector('form')!.addEventListener('submit',event=>{event.preventDefault();void send()},{signal})
 root.querySelector('[data-back]')!.addEventListener('click',close,{signal})
 refreshButton.addEventListener('click',()=>void refresh(),{signal})
 earlierButton.addEventListener('click',()=>void older(),{signal})
 root.querySelector('[data-reply-preview]')!.addEventListener('click',event=>{
  if(!alive()||preparing||!(event.target as HTMLElement).closest('[data-reply-cancel]'))return
  delete memory.replyTo;updateControls();composer.focus()
 },{signal})
 async function jumpToMessage(id:string):Promise<void>{
  if(!alive())return
  try{
   if(!messages.some(m=>m.id===id)){
    const original=await loadInstitutionMessage(role,id);if(!alive())return
    messages=mergeInstitutionMessages(messages,[original]);renderMessages()
   }
   const target=Array.from(timeline.querySelectorAll<HTMLElement>('[data-message-id]')).find(el=>el.dataset.messageId===id)
   target?.scrollIntoView({block:'center',behavior:'smooth'});target?.animate([{outline:'2px solid #b5e6ff'},{outline:'2px solid transparent'}],{duration:1200})
  }catch(error){if(alive()){status=(error as Error).message;updateControls()}}
 }
 timeline.addEventListener('click',event=>{
  if(!alive())return
  const selected=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-reply]')
  if(selected){
   if(preparing)return
   const original=messages.find(m=>m.id===selected.dataset.reply);if(!original)return
   memory.replyTo=institutionReply(original,role);updateControls();composer.focus();return
  }
  const quote=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-quote]')
  if(quote){void jumpToMessage(quote.dataset.quote!);return}
  const clipButton=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-digest-message]')
  if(clipButton){
   const clip=messages.find(m=>m.id===clipButton.dataset.digestMessage)?.card?.digestClips?.[Number(clipButton.dataset.digestIndex)]
   if(clip){close();window.dispatchEvent(new CustomEvent('combat-open-academy',{detail:{section:'trials',digestReplay:clip.battleId,ownerUid:owner}}))}
   return
  }
  const button=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-institution-action]')
  const message=button?messages.find(item=>item.id===button.dataset.institutionAction):undefined
  const navigation=message?institutionMessageNavigation(message):undefined
  if(!navigation)return
  close();window.dispatchEvent(new CustomEvent(navigation.event,{detail:{...navigation.detail,ownerUid:owner}}))
 },{signal})
 root.querySelector('[data-programs]')!.addEventListener('click',event=>{
  if(!alive())return
  const button=(event.target as HTMLElement).closest<HTMLElement>('[data-open-program],[data-recommendation]');if(!button)return
  const detail={section:'learning',...(button.dataset.openProgram?{programId:button.dataset.openProgram}:{recommendation:true}),ownerUid:owner}
  close();window.dispatchEvent(new CustomEvent('combat-open-academy',{detail}))
 },{signal})
 root.querySelector('[data-more-battles]')!.addEventListener('click',()=>void chooseReport(true),{signal})
 root.querySelector('[data-reports]')!.addEventListener('click',()=>void chooseReport(),{signal})
 root.querySelectorAll<HTMLButtonElement>('[data-academy-section]').forEach(button=>button.addEventListener('click',()=>{if(!alive())return;close();window.dispatchEvent(new CustomEvent('combat-open-academy',{detail:{section:button.dataset.academySection,mode:'battalion',commander,difficulty,ownerUid:owner}}))},{signal}))
 root.querySelectorAll<HTMLButtonElement>('[data-legacy-archive]').forEach(button=>button.addEventListener('click',()=>{const legacy=button.dataset.legacyArchive;if(!alive()||!isLegacyInstitution(legacy))return;root.inert=true;openInstitutionArchive(legacy,{onClose:()=>{root.inert=false;if(alive())button.focus()}})},{signal}))
 root.querySelector('[data-attach]')!.addEventListener('click',()=>{if(!alive()||preparing)return;reportWarning='';memory.report=reportItems[Number(reportList.value)];picker.hidden=true;status='Отчёт выбран. Задайте вопрос по этому бою.';updateControls();composer.focus()},{signal})
 root.querySelector('[data-cancel-picker]')!.addEventListener('click',()=>{picker.hidden=true},{signal})
 root.querySelector('[data-clear-report]')!.addEventListener('click',()=>{delete memory.report;updateControls()},{signal})
 root.querySelector('[data-retry]')!.addEventListener('click',()=>{
  if(!alive()||sending||memory.submission?.state!=='uncertain')return
  void transmit(memory.submission)
 },{signal})
 root.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!event.isComposing&&!composing){event.preventDefault();if(!settingsPanel.hidden){settingsPanel.hidden=true;return}close();return}
  if(event.key!=='Tab')return
  const focusable=Array.from((settingsPanel.hidden?root:settingsPanel).querySelectorAll<HTMLElement>('button,input,textarea,select,summary,[tabindex="0"]')).filter(element=>!element.hasAttribute('disabled')&&element.getClientRects().length)
  const first=focusable[0],last=focusable.at(-1)
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
 },{signal})
 window.addEventListener('combat-open-academy',close,{signal})
 window.addEventListener('combat-open-investigations',close,{signal})
 window.addEventListener('combat-open-report',close,{signal})
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&alive())void refresh()},{signal})
 unwatch=onAuthStateChanged(auth,()=>{if(!sameOwner())invalidateOwner()})
 renderMessages();updateControls();root.querySelector<HTMLButtonElement>('[data-back]')!.focus({preventScroll:true});void refresh()
 return close
}
