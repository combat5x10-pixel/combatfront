import { localeTag } from '../i18n'
import {ChatReportContexts} from './chatReportContext'
import {markConversationRead} from './inboxState'
import {explicitEnemyFields} from '../../shared/commander-settings.mjs'
import {bindMessengerViewport} from './messengerViewport'
import {memoryMarkup} from './commanderMemory'
import {showDialogueDraft,preserveConversationScroll} from './messengerStream'
import {refreshConversationSummaries} from './messengerSummary'
import {availableEnemyReports,readEnemyReport} from '../game/enemy/reports'
import {asksForLatestReport} from '../game/brigade/report-selection'
import type {StaffReport} from '../game/brigade/reports'
import {saveEnemyReport} from '../game/reportDelivery'
import {saveStaffReport} from '../game/brigade/reports'
import {openMessengerArchive,type ArchivedTurn} from './messengerArchive'
import {replyAction,quoteMarkup,quotedHistory,recentChatHistory,type MessageQuote} from './messengerReply'
import {TRAINING_COMMANDER_NAME,trainingOpponentTuning,formatEnemyValue,ENEMY_FIELDS,ENEMY_OFFICERS,ENEMY_COMMANDER,enemyDefaults,enemyTuning,type EnemyProfile,type EnemyMode,type EnemyNumericField,type EnemyTuning} from '../core/enemy-ai'
import {TRAINING_LEVELS,type TrainingDifficulty} from '../core/training'
import {loadEnemyProfile,saveEnemyProfile,rememberEnemy} from '../game/enemy/store'
import {brigadeApi} from '../game/brigade/network'
import {sendDialogue,recoverDialogue} from '../game/durableDialogue'
import type {DraftReply} from '../game/dialogueStream'
import {escapeHtml as esc} from './commandUi'
import {mountStrengthChart} from './strengthChart'
import {auth} from '../firebase/config'
interface Message {unsent?:boolean;incomplete?:boolean;reportId?:string|null;report?:StaffReport;id:string;at:number;replyTo?:MessageQuote;role:'user'|'assistant';text:string;officer?:string;system?:boolean}
export function openEnemyMessenger(onClose:()=>void):void{
 const root=document.createElement('section');root.className='br-messenger enemy-messenger';root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','Канал связи с врагами');document.body.append(root)
 const releaseViewport=bindMessengerViewport(root)
 const owner=auth.currentUser?.uid??'local'
 const checkOwner=()=>{if((auth.currentUser?.uid??'local')!==owner)throw new Error('Аккаунт изменился. Откройте чат заново.')}
 let profile:EnemyProfile|null=null,version=0,mode:EnemyMode='brigade',difficulty:TrainingDifficulty='exam',officer=-1,busy=false,closed=false,draft='',status=''
 let pending:{key:string;text:string;replies:DraftReply[]}|null=null
 const sessions:Record<string,string>={}
 const reports:Record<string,StaffReport|undefined>={}
 const reportContexts=new ChatReportContexts(owner)
 const selectReport=(thread:string,report:StaffReport|null)=>{reportContexts.select(thread,report,sessions[thread]);reports[thread]=report??undefined}
 let reportView=0
 let strengthChart:ReturnType<typeof mountStrengthChart>|null=null
 const clearStrengthChart=()=>{strengthChart?.destroy();strengthChart=null}
 let replyTo:MessageQuote|undefined
 const chats:Record<string,Message[]>={},drafts:Record<string,string>={},quotes:Record<string,MessageQuote|undefined>={}
 const key=()=>`${mode}:${difficulty}:${officer}`
 const title=()=>mode==='battalion'?TRAINING_COMMANDER_NAME:officer<0?`${ENEMY_COMMANDER} · вражеский штаб`:ENEMY_OFFICERS[officer]
 const close=()=>{closed=true;clearStrengthChart();releaseViewport();root.remove();onClose()}
 const head=()=>'<header><button data-close aria-label="К перепискам">‹</button><strong>Канал связи с врагами</strong></header>'
 const bindClose=()=>{clearStrengthChart();root.querySelector('[data-close]')!.addEventListener('click',close)}
 function render():void{
  if(!closed&&auth.currentUser?.uid===owner)markConversationRead(owner,'enemy:'+key(),chats[key()]??[])
  if(closed||!profile)return
  reportView++
  const restoreScroll=preserveConversationScroll(root,key())
  const history=chats[key()]??[],values=mode==='battalion'?trainingOpponentTuning(profile,difficulty):enemyTuning(profile,mode,difficulty,officer<0?undefined:officer)
  root.innerHTML=head()+`<div class="enemy-selectors"><label>Режим<select data-mode><option value="battalion" ${mode==='battalion'?'selected':''}>Комбат</option><option value="brigade" ${mode==='brigade'?'selected':''}>Комбриг</option></select></label><label>Сложность<select data-level>${TRAINING_LEVELS.map(l=>`<option value="${l.id}" ${l.id===difficulty?'selected':''}>${l.label}</option>`).join('')}</select></label></div>${mode==='brigade'?`<label class="enemy-officer">Собеседник<select data-officer><option value="-1" data-session-summary="enemy:${mode}:${difficulty}:-1" data-session-label="Весь штаб · комбриг + 9 комбатов">Весь штаб · комбриг + 9 комбатов</option>${ENEMY_OFFICERS.map((n,i)=>`<option data-session-summary="enemy:${mode}:${difficulty}:${i}" data-session-label="${esc(n)} · РО ${String(i+1).padStart(2,'0')}" value="${i}" ${i===officer?'selected':''}>${esc(n)} · РО ${String(i+1).padStart(2,'0')}</option>`).join('')}</select></label>`:''}<p class="br-ms-session-summary" data-session-summary="enemy:${key()}">Загрузка архива…</p><div class="br-ms-doctrine"><span>Комбат: ${formatEnemyValue('decisionMs',values.decisionMs)}${mode==='brigade'?` · Комбриг: ${formatEnemyValue('commanderDecisionMs',enemyTuning(profile!,mode,difficulty).commanderDecisionMs)}`:''} · Анализ ${values.tacticalDepth}/4</span><span><button data-new-conversation>Новый разговор</button> <button data-archive>Архив</button> <button data-settings>Настройки</button></span></div>${memoryMarkup(profile.memory?.[mode],officer<0?undefined:officer)}${reports[key()]?`<div class="br-ms-report-context"><button data-report-view>▤ ${esc(reports[key()]!.title)} · ${new Date(reports[key()]!.finishedAt).toLocaleString(localeTag())}</button><button data-report-clear aria-label="Убрать отчёт">×</button></div>`:typeof reportContexts.get(key()).reportId==='string'?'<div class="br-ms-report-context"><button data-report-view>▤ Сохранённый бой из этой переписки</button><button data-report-clear aria-label="Убрать отчёт">×</button></div>':''}<div class="br-ms-messages">${history.length?history.map((m,i)=>`<article data-message="${esc(m.id)}" class="br-ms-message ${m.role==='user'?'mine':''} ${m.system?'system':''}">${m.role==='assistant'&&!m.system?`<button class="br-ms-speaker br-ms-contact" data-enemy-contact="${ENEMY_OFFICERS.indexOf(m.officer??'')}">${esc(m.officer??title())}</button>`:''}${m.replyTo?quoteMarkup(m.replyTo):''}<div${m.role==='assistant'&&m.system?' data-i18n-system':''}>${esc(m.text)}</div>${m.unsent?`<small>Не удалось подтвердить отправку</small><button data-unsent="${i}">Вернуть в редактор</button>`:''}${m.incomplete?'<small>Сохранённая часть ответа · установки ещё не подтверждены</small>':''}${m.report?`<button data-message-report="${i}">▤ ${esc(m.report.title)}</button>`:''}${replyAction(i)}<time>${new Date(m.at).toLocaleString(localeTag(),{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</time></article>`).join(''):`<p class="br-ms-chat-hint">${esc(title())} на связи. Обсудите, каким должен быть соперник на выбранной сложности. Например: «Принимай решение каждые 0,7 секунды, анализ 4, защита флангов и артиллерии 100». Наставления сохраняются для следующих боёв. Можно поручить штабу подобрать настройки; для обсуждения без изменений напишите «не меняй настройки».</p>`}${pending?.key===key()?`${pending.text?`<article class="br-ms-message mine"><div>${esc(pending.text)}</div></article>`:''}<div data-stream></div><p class="br-ms-typing" role="status">Штаб отвечает. Можно писать следующий черновик.</p>`:''}</div><div class="br-ms-footer"><div class="br-ms-tools"><button data-reports>▤ Отчёты</button></div>${replyTo?quoteMarkup(replyTo,true):''}<div class="br-ms-compose"><textarea aria-label="Сообщение вражескому штабу" maxlength="5000" placeholder="Обсудим тактику соперника…">${esc(draft)}</textarea><button data-send aria-label="Отправить">↑</button></div><div class="br-ms-status" role="status">${esc(status)}</div></div>`
  bindClose();restoreScroll();void refreshConversationSummaries(root)
  if(mode==='battalion'){
   const notice=document.createElement('p');notice.className='br-ms-subtitle'
   notice.textContent='Учебный комбат. Сохранённые настройки выбранной сложности вступают в силу в следующей тренировке.'
   root.querySelector('.enemy-selectors')!.after(notice)
  }
  const switchTo=(fn:()=>void)=>{drafts[key()]=draft;quotes[key()]=replyTo;fn();draft=drafts[key()]??'';replyTo=quotes[key()];status='';render();void restoreChat()}
  root.querySelector<HTMLSelectElement>('[data-mode]')!.onchange=e=>switchTo(()=>{mode=(e.target as HTMLSelectElement).value as EnemyMode;officer=-1})
  root.querySelector<HTMLSelectElement>('[data-level]')!.onchange=e=>switchTo(()=>{difficulty=(e.target as HTMLSelectElement).value as TrainingDifficulty})
  const picker=root.querySelector<HTMLSelectElement>('[data-officer]');if(picker)picker.onchange=e=>switchTo(()=>officer=Number((e.target as HTMLSelectElement).value))
  root.querySelector<HTMLTextAreaElement>('textarea')!.oninput=e=>draft=(e.target as HTMLTextAreaElement).value
  root.querySelector('[data-send]')!.addEventListener('click',()=>void send())
  root.querySelector('[data-settings]')!.addEventListener('click',settings)
  root.querySelector('[data-reports]')!.addEventListener('click',()=>void chooseReport())
  root.querySelector('[data-report-clear]')?.addEventListener('click',()=>{selectReport(key(),null);render()})
  root.querySelector('[data-report-view]')?.addEventListener('click',()=>{if(reports[key()])showReport(reports[key()]!);else void loadReportContext()})
  root.querySelectorAll<HTMLButtonElement>('[data-message-report]').forEach(b=>b.onclick=()=>showReport(history[Number(b.dataset.messageReport)].report!))
  root.querySelector('[data-new-conversation]')!.addEventListener('click',()=>{if(busy)return;const id=key();sessions[id]=crypto.randomUUID();chats[id]=[];reportContexts.reset(id,sessions[id]);delete reports[id];delete quotes[id];replyTo=undefined;status='Предыдущий разговор сохранён в архиве.';render()})
  root.querySelector('[data-archive]')!.addEventListener('click',()=>{const id=key();openMessengerArchive({thread:'enemy:'+id,title:title()+' · '+TRAINING_LEVELS.find(l=>l.id===difficulty)!.label,onContinue:(session,messages,quoted,reportId)=>{if(busy){status='Пока приходит ответ, архив доступен для чтения.';render();return}sessions[id]=session;chats[id]=messages;reports[id]=reportContexts.restore(id,session,messages,{force:true,reportId:quoted?.reportId??reportId,ignoreLocalClear:typeof quoted?.reportId==='string'}).report??undefined;replyTo=quoted?{id:quoted.id,speaker:quoted.role==='user'?'Вы':quoted.officer??title(),text:quoted.text,reportId:quoted.reportId??undefined}:undefined;render();if(quoted)root.querySelector('textarea')?.focus()}})})
  root.querySelector('[data-reply-cancel]')?.addEventListener('click',()=>{replyTo=undefined;render()})
  root.querySelectorAll<HTMLButtonElement>('[data-reply]').forEach(b=>b.onclick=()=>{const m=history[Number(b.dataset.reply)];replyTo={id:m.id,speaker:m.role==='user'?'Вы':m.officer??title(),text:m.text,reportId:m.reportId??undefined};render();root.querySelector('textarea')!.focus()})
  root.querySelectorAll<HTMLButtonElement>('[data-quote]').forEach(b=>b.onclick=()=>Array.from(root.querySelectorAll<HTMLElement>('[data-message]')).find(el=>el.dataset.message===b.dataset.quote)?.scrollIntoView({block:'center',behavior:'smooth'}))
  root.querySelectorAll<HTMLButtonElement>('[data-enemy-contact]').forEach(b=>b.onclick=()=>switchTo(()=>{if(mode==='brigade')officer=Number(b.dataset.enemyContact)}))

  root.querySelectorAll<HTMLButtonElement>('[data-unsent]').forEach(b=>b.onclick=()=>{const m=history[Number(b.dataset.unsent)];draft=m.text;replyTo=m.replyTo;render()})
  if(pending?.key===key())showDialogueDraft(root,pending.replies)
  if(busy)root.querySelectorAll<HTMLButtonElement>('[data-send],[data-settings],[data-new-conversation]').forEach(e=>e.disabled=true)
 }
 async function send():Promise<void>{
  if(busy||!draft.trim()||!profile)return
  root.scrollTop=root.scrollHeight
  const id=key(),text=draft.trim(),quote=replyTo?structuredClone(replyTo):undefined;const requestId=crypto.randomUUID(),selection={mode,difficulty,officer,apply:true};const submittedContext=reportContexts.get(id);let requestContext=submittedContext,received:DraftReply[]=[],started=false,usedReport=submittedContext.report,reportWarning='';pending={key:id,text,replies:[]};draft='';replyTo=undefined;delete drafts[id];delete quotes[id];busy=true;status='';render()
  try{
   checkOwner()
   requestContext=await reportContexts.resolve(id,reportId=>readEnemyReport(selection.mode,reportId),submittedContext);checkOwner();usedReport=requestContext.report;reports[id]=reportContexts.get(id).report??undefined
   if(asksForLatestReport(text)){const items=await availableEnemyReports(selection.mode);if(!items.length)throw new Error('В этом режиме ещё нет сохранённых боёв.');usedReport=await readEnemyReport(selection.mode,items[0].id)}
   else if(requestContext.reportId!==null&&quote?.reportId&&quote.reportId!==usedReport?.id)usedReport=await readEnemyReport(selection.mode,quote.reportId)
   else if(usedReport&&!usedReport.strengthTimeline){try{usedReport=await readEnemyReport(selection.mode,usedReport.id)}catch(e){checkOwner();reportWarning='Не удалось дополнить отчёт графиком: '+(e as Error).message}}
   checkOwner()
   if(usedReport?.syncWarning){
    if(selection.mode==='brigade')await saveStaffReport(usedReport);else await saveEnemyReport(usedReport)
    checkOwner();usedReport={...usedReport,syncWarning:undefined}
   }
   if(usedReport){const tape=await import('../game/academy/attach-replay'),warning=await tape.prepareCommanderReportReplay(owner,usedReport,selection.mode==='brigade'?'reports':'enemy-reports');checkOwner();reportWarning=[reportWarning,warning].filter(Boolean).join(' ')}
   started=true
   const result=await sendDialogue<ArchivedTurn&{profile:EnemyProfile;memory?:import('../core/commander-memory').CommanderMemory;version:number;accepted:string[];replies:Array<{officer:string;text:string}>}>('enemy-chat',{archive:{session:sessions[id]??(sessions[id]=crypto.randomUUID()),requestId},reportId:usedReport?.id??requestContext.reportId,...selection,text,version,replyTo:quote,history:recentChatHistory((chats[id]??[]).filter(m=>!m.system&&!m.unsent).map(m=>({role:m.role,text:quotedHistory((m.incomplete?'[Незавершённый ответ, приказ не подтверждён] ':'')+m.text,m.replyTo,m.officer,m.reportId??undefined)})))},replies=>{received=replies;if(pending)pending.replies=replies;if(!closed&&key()===id)showDialogueDraft(root,replies)},text=>{if(key()!==id)return;status=text;const el=root.querySelector('.br-ms-status');if(el)el.textContent=text})
   checkOwner();status=reportWarning
   result.profile.memory={...profile?.memory,...(result.memory?{[selection.mode]:result.memory}:{})};profile=result.profile;version=result.version;rememberEnemy(profile);const ids=new Set(result.archive.messages.map(m=>m.id));chats[id]=[...(chats[id]??[]).filter(m=>!ids.has(m.id)),...result.archive.messages]
   reportContexts.commit(id,requestContext,usedReport??result.archive.messages.find(m=>m.report)?.report??null);reports[id]=reportContexts.get(id).report??undefined
  }catch(e){status=(e as Error).message;if(started&&(received.length||(e as any).saved||(e as any).uncertain)){chats[id]??=[];chats[id].push({id:requestId,role:'user',text,at:Date.now(),replyTo:quote},...received.map((r,i):Message=>({id:requestId+'-reply-'+i,role:'assistant',...r,at:Date.now()+i+1,incomplete:true})));}else if(key()===id&&!draft){draft=text;replyTo=quote}else{chats[id]??=[];chats[id].push({id:requestId,role:'user',text,at:Date.now(),replyTo:quote,unsent:true})}}finally{pending=null;busy=false;if(!closed&&root.querySelector('.br-ms-compose')){render();if(!sessions[key()])void restoreChat()}}
 }
 async function restoreChat():Promise<void>{
  const id=key();if(sessions[id]||busy)return;const expectedReport=reportContexts.get(id);busy=true;let refreshed=false,restoredId=''
  try{
   const page=await brigadeApi<{session?:{id:string};messages:Message[];reportId?:string|null;turn?:{id:string;state:string}}>('chat-archive?'+new URLSearchParams({thread:'enemy:'+id,latest:'1'}))
   checkOwner();if(closed||key()!==id)return
   if(page.session){sessions[id]=page.session.id;chats[id]=page.messages;reportContexts.restore(id,page.session.id,page.messages,{reportId:page.reportId,expected:expectedReport})}else{sessions[id]=crypto.randomUUID();chats[id]=[];reportContexts.restore(id,sessions[id],[],{expected:expectedReport})}
   reports[id]=reportContexts.get(id).report??undefined
   if(page.turn?.state==='pending'){
    restoredId=page.turn.id;pending={key:id,text:'',replies:(chats[id]??[]).filter(m=>m.id.startsWith(restoredId+'-reply-')).map(m=>({officer:m.officer??'Штаб',text:m.text}))};chats[id]=(chats[id]??[]).filter(m=>!m.id.startsWith(restoredId+'-reply-'))
    render()
    try{await recoverDialogue('enemy:'+id,page.turn.id,replies=>{if(pending)pending.replies=replies;if(!closed&&key()===id)showDialogueDraft(root,replies)},text=>{if(key()===id)status=text});if(key()===id)status=''}catch(e){status=(e as Error).message}
    const freshReport=reportContexts.get(id);const fresh=await brigadeApi<{messages:Message[];reportId?:string|null}>('chat-archive?'+new URLSearchParams({thread:'enemy:'+id,session:page.session!.id}));checkOwner();chats[id]=fresh.messages;reportContexts.restore(id,page.session!.id,fresh.messages,{reportId:fresh.reportId,expected:freshReport});reports[id]=reportContexts.get(id).report??undefined;refreshed=true
    const current=await loadEnemyProfile();profile=current.profile;version=current.version
   }
  }catch(e){status=(e as Error).message}finally{if(!refreshed&&pending?.key===id&&restoredId){const recovered=pending.replies.map((r,i):Message=>({id:restoredId+'-reply-'+i,role:'assistant',...r,at:Date.now()+i,incomplete:true}));const ids=new Set(recovered.map(m=>m.id));chats[id]=[...(chats[id]??[]).filter(m=>!ids.has(m.id)),...recovered]}pending=null;busy=false;if(!closed&&root.querySelector('.br-ms-compose')){render();if(key()!==id&&!sessions[key()])void restoreChat()}}
 }
 async function loadReportContext():Promise<void>{
  const id=key(),selectedMode=mode,expected=reportContexts.get(id);status='Загружаем прикреплённый бой…';render()
  try{await reportContexts.resolve(id,reportId=>readEnemyReport(selectedMode,reportId),expected);checkOwner();if(closed||key()!==id)return;reports[id]=reportContexts.get(id).report??undefined;status='';if(reports[id])showReport(reports[id]!);else render()}
  catch(e){if(!closed&&key()===id){status=(e as Error).message;render()}}
 }
 async function chooseReport():Promise<void>{
  const selectedMode=mode,selectedThread=key(),token=++reportView;root.innerHTML=head()+'<p role="status">Загрузка боёв…</p>';bindClose()
  try{
   checkOwner();const items=await availableEnemyReports(selectedMode);checkOwner();if(closed||token!==reportView)return
   root.innerHTML=head()+`<p class="br-ms-subtitle">Выберите бой · ${selectedMode==='brigade'?'Комбриг':'Комбат'}</p><div class="br-ms-threads">${items.map((r,i)=>`<button data-report="${i}"><span><b>${esc(r.title)}</b><small>${new Date(r.finishedAt).toLocaleString(localeTag())} · ${Math.floor(r.durationSeconds/60)}:${String(Math.floor(r.durationSeconds%60)).padStart(2,'0')}${selectedMode==='brigade'?' · '+r.count+' РО':''}</small></span></button>`).join('')||'<p>Сохранённых боёв пока нет.</p>'}</div><button data-cancel>К разговору</button>`;bindClose();root.querySelector('[data-cancel]')!.addEventListener('click',render)
   root.querySelectorAll<HTMLButtonElement>('[data-report]').forEach(b=>b.onclick=()=>void(async()=>{
    root.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.disabled=true)
    try{checkOwner();const report=await readEnemyReport(selectedMode,items[Number(b.dataset.report)].id);checkOwner();if(closed||token!==reportView)return;selectReport(selectedThread,report);status=report.syncWarning??'Отчёт приложен. Задайте вопрос о прошедшем бое.'}catch(e){status='Отчёт не прикреплён: '+(e as Error).message}
    if(!closed&&token===reportView)render()
   })())
  }catch(e){status=(e as Error).message;if(!closed&&token===reportView)render()}
 }
 function showReport(report:StaffReport):void{
  const token=++reportView,viewedThread=key(),reportMode:EnemyMode=report.count===1?'battalion':'brigade'
  let viewedReport=report
  root.innerHTML=head()+`<div data-i18n-system data-i18n-report class="br-ms-messages"><h2>${esc(report.title)}</h2><p>${esc(report.conclusion)}</p>${(report.turningPoints??[]).map(p=>`<article class="br-ms-message"><b>${esc(p.significance)}</b><p>${esc(p.situation)}</p><p>${esc(p.decision)}</p><p>${esc(p.consequence)}</p></article>`).join('')}${report.insights.map(i=>`<article class="br-ms-message"><b>${esc(i.title)}</b><p>${esc(i.observation)}</p><p>${esc(i.recommendation??'')}</p></article>`).join('')}<p>${esc(report.recordingNote??'')}</p></div><button data-discuss>Обсудить этот отчёт</button><button data-cancel>К разговору</button>`;bindClose()
  const graph=document.createElement('div');root.querySelector('.br-ms-messages>p')!.after(graph)
  if(report.strengthTimeline)strengthChart=mountStrengthChart(graph,report.strengthTimeline,{side:report.side})
  else{
   graph.className='br-ms-subtitle';graph.textContent='Загружаю график из сохранённого повтора…'
   void(async()=>{
    try{
     checkOwner();const fresh=await readEnemyReport(reportMode,report.id);checkOwner()
     if(closed||token!==reportView||!graph.isConnected)return
     viewedReport=fresh;if(reports[viewedThread]===report)selectReport(viewedThread,fresh)
     if(fresh.strengthTimeline){graph.className='';strengthChart=mountStrengthChart(graph,fresh.strengthTimeline,{side:fresh.side});for(const history of Object.values(chats))for(const message of history)if(message.report?.id===report.id)message.report={...message.report,strengthTimeline:fresh.strengthTimeline}}
     else graph.textContent='График пока недоступен: сохранённые замеры этого боя не найдены.'
    }catch(e){if(!closed&&token===reportView&&graph.isConnected)graph.textContent='Не удалось дополнить отчёт графиком: '+(e as Error).message}
   })()
  }
  root.querySelector('[data-cancel]')!.addEventListener('click',render)
  root.querySelector('[data-discuss]')!.addEventListener('click',()=>{selectReport(viewedThread,viewedReport);render()})
 }
 function settings():void{
  if(!profile||busy)return
  const v=enemyTuning(profile,mode,difficulty,officer<0?undefined:officer,false)
  const fields=Object.entries(ENEMY_FIELDS).filter(([key])=>key!=='commanderDecisionMs'||mode==='brigade'&&officer<0)
  root.innerHTML=head()+`<p class="br-ms-subtitle">${esc(title())} · ${TRAINING_LEVELS.find(l=>l.id===difficulty)!.label}. ${officer<0?'Общие установки.':'Личные установки этого комбата важнее общих.'}</p><div class="br-ms-messages enemy-settings"><button data-strong>Заполнить: быстрый максимум</button>${mode==='brigade'&&officer<0?'<label class="enemy-all"><input type="checkbox" data-all> Применить также ко всем 9 комбатам, заменив их личные установки</label>':''}${fields.map(([key,f])=>`<label><span>${f.label} <output data-value="${key}">${formatEnemyValue(key as EnemyNumericField,v[key as EnemyNumericField])}</output></span><input aria-label="${f.label}" type="range" data-field="${key}" min="${f.min}" max="${f.max}" step="${f.step??1}" value="${v[key as EnemyNumericField]}"><input aria-label="${f.label} — точное значение${f.unit?', '+f.unit:''}" type="number" inputmode="decimal" data-number="${key}" min="${f.min/(f.scale??1)}" max="${f.max/(f.scale??1)}" step="${(f.step??1)/(f.scale??1)}" value="${v[key as EnemyNumericField]/(f.scale??1)}"><small>${f.help}</small></label>`).join('')}<p class="br-ms-subtitle">Применится со следующего учебного боя. Темп решений и тактика настраиваются независимо. Скорость движения войск, численность, урон и обзор остаются по правилам игры.</p></div><div class="br-ms-tools"><button data-save>Сохранить</button><button data-reset>${officer<0?'Сбросить уровень':'Как у штаба'}</button><button data-cancel>К разговору</button></div><div class="br-ms-status" role="status"></div>`
  bindClose()
  const sync=(key:EnemyNumericField,value:number)=>{const f=ENEMY_FIELDS[key],next=Math.round(Math.max(f.min,Math.min(f.max,value)));root.querySelector<HTMLInputElement>(`[data-field="${key}"]`)!.value=String(next);root.querySelector<HTMLInputElement>(`[data-number="${key}"]`)!.value=String(next/(f.scale??1));root.querySelector(`[data-value="${key}"]`)!.textContent=formatEnemyValue(key,next)}
  root.querySelectorAll<HTMLInputElement>('[data-field]').forEach(e=>e.oninput=()=>sync(e.dataset.field as EnemyNumericField,Number(e.value)))
  root.querySelectorAll<HTMLInputElement>('[data-number]').forEach(e=>{e.oninput=()=>{const key=e.dataset.number as EnemyNumericField,value=Number(e.value)*(ENEMY_FIELDS[key].scale??1);if(e.value!==''&&Number.isFinite(value)){root.querySelector<HTMLInputElement>(`[data-field="${key}"]`)!.value=String(value);root.querySelector(`[data-value="${key}"]`)!.textContent=formatEnemyValue(key,value)}};e.onchange=()=>{const key=e.dataset.number as EnemyNumericField;if(e.value!==''&&Number.isFinite(Number(e.value)))sync(key,Number(e.value)*(ENEMY_FIELDS[key].scale??1))}})
  root.querySelector('[data-strong]')!.addEventListener('click',()=>{const strongest=enemyDefaults('exam');for(const [key]of fields)sync(key as EnemyNumericField,strongest[key as EnemyNumericField])})
  root.querySelector('[data-cancel]')!.addEventListener('click',render)
  const persist=async(reset=false)=>{
   if(!reset&&Array.from(root.querySelectorAll<HTMLInputElement>('[data-number]')).some(e=>!e.reportValidity()||e.value===''))return
   busy=true;root.querySelectorAll<HTMLButtonElement|HTMLInputElement>('button,input').forEach(e=>e.disabled=true)
   const next=structuredClone(profile!),level=next.levels[mode][difficulty]
   if(reset){if(officer>=0){delete level.officers[officer];if(level.explicit)delete level.explicit.officers[officer]}else{level.staff=enemyDefaults(difficulty);level.officers={};delete level.explicit}}
   else{level.explicit=explicitEnemyFields(level,difficulty);const explicit=fields.map(([key])=>key as EnemyNumericField);const values={...v,...Object.fromEntries(Array.from(root.querySelectorAll<HTMLInputElement>('[data-number]')).map(e=>[e.dataset.number,Math.round(Number(e.value)*(ENEMY_FIELDS[e.dataset.number as EnemyNumericField].scale??1))]))} as EnemyTuning;if(officer<0){level.staff=values;level.explicit.staff=explicit;if(root.querySelector<HTMLInputElement>('[data-all]')?.checked){level.officers={};level.explicit.officers={}}}else{const {commanderDecisionMs,...personal}=values;level.officers[officer]=personal;level.explicit.officers[officer]=explicit}}
   try{version=await saveEnemyProfile(next,version);profile=next;status='Настройки сохранены. Применятся в следующем учебном бою.'}catch(e){status=(e as Error).message}finally{busy=false;if(!closed)render()}
  }
  root.querySelector('[data-save]')!.addEventListener('click',()=>void persist())
  root.querySelector('[data-reset]')!.addEventListener('click',()=>void persist(true))
 }
 root.innerHTML=head()+'<p role="status">Соединение со штабом…</p>';bindClose()
 void loadEnemyProfile().then(r=>{profile=r.profile;version=r.version;render();void restoreChat()},e=>{if(closed)return;root.innerHTML=head()+`<p>${esc((e as Error).message)}</p><button data-retry>Повторить</button>`;bindClose();root.querySelector('[data-retry]')!.addEventListener('click',()=>{root.remove();closed=true;openEnemyMessenger(onClose)})})
}
