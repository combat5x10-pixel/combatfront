import { localeTag } from '../i18n'
import {championshipActivity} from '../game/academy/championship'
import {preferredTournament} from '../game/academy/tournament-compatibility'
import {startAcademyPlayer} from '../game/academy/player-client'
import {strongestAcademyCommander,playerGameState} from '../game/academy/player-runtime'
import type {TournamentParticipantId} from '../game/academy/benchmarks'
import {curriculumSkill} from '../game/academy/curriculum'
import {academyLessonPlayerMarkup,attachLessonPlayers,openAcademyVisuals} from '../ui/academyLessonPlayer'
import type {Scene,SceneCtx} from '../engine/scene'
import {escapeHtml as esc,showCommandScreen,navigateCommandTab,hideCommandScreen,pluralRu} from '../ui/commandUi'
import {loadAcademy,academyAction,type AcademyResponse} from '../game/academy/store'
import {ACADEMY_RULES,COMMANDERS,currentBehavior,validCommander,commanderName,type CommanderId,type AcademyLesson,type AcademyState} from '../game/academy/domain'
import {TRAINING_LEVELS,type TrainingDifficulty} from '../core/training'
import {openInstitutionMessenger} from '../ui/institutionMessenger'
import '../ui/academy.css'
import {academyChampionshipMarkup} from '../ui/academyChampionship'
import {academyProgressOverview,academyLessonSummary,lessonProgress,LESSON_TITLES} from '../game/academy/progress'
import {institutionPortrait} from '../ui/institutionContact'
import {institutionAssignmentMarkup,institutionVerificationMarkup,curriculumOptions} from '../ui/institutionWorkControls'
import {academyProgramsMarkup,academyRecommendationMarkup,academyCareerMarkup} from '../ui/academyEcosystem'
import {academyJobProgress,academyVerificationRows,archivedLessonVerification} from '../ui/academyEvidence'
import {auth} from '../firebase/config'

type AcademySection='learning'|'trials'|'history'
const icon=(name:'chat'|'chevron'|'book'|'chart'|'trophy'|'back')=>`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${({chat:'<path d="M20 11.5a8 8 0 0 1-8 8H4l1.3-4A8 8 0 1 1 20 11.5Z"/><path d="M8 10h8M8 14h5"/>',chevron:'<path d="m9 5 7 7-7 7"/>',book:'<path d="M12 5v15M3 4h5a4 4 0 0 1 4 2 4 4 0 0 1 4-2h5v15h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3Z"/>',chart:'<path d="M4 4v16h16M8 15v-4M12 15V7M16 15V9"/>',trophy:'<path d="M8 3h8v7a4 4 0 0 1-8 0ZM8 5H4v3a4 4 0 0 0 4 4M16 5h4v3a4 4 0 0 1-4 4M12 14v6M8 21h8"/>',back:'<path d="m14 5-7 7 7 7"/>'})[name]}</svg>`
const number=(value:number)=>value.toLocaleString(localeTag(),{maximumFractionDigits:1})
const date=(value:number)=>new Date(value).toLocaleDateString(localeTag(),{day:'numeric',month:'short'})
const activeStatus=(status:string)=>status==='queued'||status==='running'

export class LegacyAcademyScene implements Scene {
 private disposeLessonPlayers:(()=>void)|null=null
 private closeVisual:(()=>void)|null=null
 private abort:AbortController|null=null
 private data:AcademyResponse|null=null
 private selected:CommanderId='enemy:4'
 private difficulty:TrainingDifficulty='exam'
 private playerDifficulty:TrainingDifficulty='exam'
 private section:AcademySection='learning'
 private requestedCommander:CommanderId|undefined
 private targetLesson:string|undefined
 private targetDifficulty:TrainingDifficulty|undefined
 private targetProgram:string|undefined
 private targetRecommendation=false
 private ownerUid:string|undefined
 private busy=false
 private status=''
 private draft=''
 private kind='skill-01'
 private practiceKind='skill-01'
 private practiceOpponent:string|undefined
 private showAllLessons=false
 private lessonFilter='all'
 private matchLimit=10
 private fixtureLimit=5
 private matchCommander:TournamentParticipantId|undefined
 private championshipId=''
 private disclosures=new Set<string>()
 private timer:ReturnType<typeof setTimeout>|null=null
 private ctx:SceneCtx|null=null
 private closeChat:(()=>void)|null=null
 private renderPending=false
 private isActive(activation:AbortController|null):activation is AbortController{return !!activation&&this.abort===activation&&!activation.signal.aborted}
 async mount(ctx:SceneCtx,input:unknown={}):Promise<void>{
  const route=(input&&typeof input==='object'?input:{}) as {section?:string;commander?:unknown;difficulty?:string;lessonId?:unknown;programId?:unknown;recommendation?:boolean}
  this.ownerUid=auth.currentUser?.uid
  this.requestedCommander=validCommander(route.commander)?route.commander:undefined
  this.targetLesson=typeof route.lessonId==='string'?route.lessonId:undefined
  this.targetDifficulty=this.targetLesson&&TRAINING_LEVELS.some(d=>d.id===route.difficulty)?route.difficulty as TrainingDifficulty:undefined
  this.targetProgram=typeof route.programId==='string'?route.programId:undefined
  this.targetRecommendation=route.recommendation===true
  this.difficulty='exam'
  this.ctx=ctx;this.data=null;this.busy=false;this.status='';this.draft='';this.kind='skill-01';this.section=['learning','trials','history'].includes(route.section??'')?route.section as AcademySection:'learning';this.showAllLessons=!!this.targetLesson;this.lessonFilter='all';this.matchLimit=10;this.fixtureLimit=5;this.matchCommander=undefined;this.championshipId='';this.disclosures.clear();this.renderPending=false;this.abort=new AbortController()
  const activation=this.abort,shell=document.getElementById('command-ui')!
  let pointerInProgress=false
  const flush=()=>queueMicrotask(()=>{if(this.isActive(activation)&&this.renderPending)this.render(true)})
  shell.addEventListener('pointerdown',()=>{pointerInProgress=true},{capture:true,signal:activation.signal})
  const finishPointer=()=>{if(!pointerInProgress)return;pointerInProgress=false;setTimeout(flush,0)}
  window.addEventListener('pointerup',finishPointer,{signal:activation.signal});window.addEventListener('pointercancel',finishPointer,{signal:activation.signal})
  shell.addEventListener('focusout',()=>queueMicrotask(()=>{const focused=document.activeElement;if(pointerInProgress||(focused instanceof Element&&shell.contains(focused)&&focused.closest('button,a')))return;flush()}),{signal:activation.signal})
  shell.addEventListener('click',flush,{signal:activation.signal})
  ctx.app.resizeViewport(540,960);ctx.app.showDom();this.render();await this.refresh(true)
 }
 private async refresh(initial=false):Promise<void>{
  const activation=this.abort
  try{
   const data=await loadAcademy({observe:true});if(!this.isActive(activation))return
   if(!this.data||data.state.version>=this.data.state.version)this.data=data
   if(initial)this.selected=this.requestedCommander??data.state.selected
   if(!this.busy)this.status='';this.render(true)
   if(initial&&this.targetProgram)Array.from(document.querySelectorAll<HTMLElement>('[data-program-id]')).find(el=>el.dataset.programId===this.targetProgram)?.scrollIntoView({block:'start'})
   else if(initial&&this.targetRecommendation)document.querySelector<HTMLElement>('[data-recommendation-panel]')?.scrollIntoView({block:'start'})
   else if(initial&&this.targetLesson)Array.from(document.querySelectorAll<HTMLElement>('[data-lesson-id]')).find(el=>el.dataset.lessonId===this.targetLesson)?.scrollIntoView({block:'center'})
   else if(initial&&this.section==='trials')document.getElementById('ac-panel')?.scrollIntoView({block:'start'})
   this.poll()
  }
  catch(error){if(this.isActive(activation)){this.status=(error as Error).message;this.render(true)}}
 }
 private poll():void{
  if(this.timer)clearTimeout(this.timer)
  const state=this.data?.state
  if(!state)return
  const exhausted=state.computeBudget?.day===Math.floor(Date.now()/86400000)&&state.computeBudget.used>=320
  if(state.jobs.some(j=>j.state==='pending'||j.state==='running')||state.programs?.some(p=>p.children.some(c=>!c.jobId))||state.benchmarks?.some(j=>activeStatus(j.status))||state.tournaments?.some(j=>activeStatus(j.status)))this.timer=setTimeout(()=>{if(document.hidden)this.poll();else void this.refresh()},exhausted?60000:8000)
 }
 private async act(action:string,details:Record<string,unknown>={}):Promise<boolean>{
  const activation=this.abort,submittedDraft=this.draft
  if(this.busy||!this.isActive(activation))return false
  this.busy=true;this.status='Сохраняем…';this.render()
  try{
   const response=await academyAction('academy',action,{commander:this.selected,difficulty:this.difficulty,...details})
   if(!this.isActive(activation))return false
   if(!this.data||response.state.version>=this.data.state.version)this.data=response;if(typeof details.text==='string'&&this.draft===submittedDraft)this.draft=''
   this.status=action==='propose'?'Урок передан на проверку.':action==='rollback'?'Предыдущее поведение восстановлено.':'';this.poll();return true
  }catch(error){if(this.isActive(activation))this.status=(error as Error).message;return false}
  finally{if(this.isActive(activation)){this.busy=false;this.render(true)}}
 }
 private async playerStart(mode:'lesson'|'championship',kind=this.practiceKind):Promise<void>{
  const activation=this.abort;if(this.busy)return;this.busy=true;this.status='Открываем сохранённый бой…';this.render()
  try{const game=await startAcademyPlayer(mode,kind,this.practiceOpponent??this.data?.state.playerOpponent??'strongest');if(!this.isActive(activation))return
   const field=playerGameState(game);await this.ctx?.manager.goTo('game',{roomCode:game.id,trainingId:game.id,trainingStartedAt:game.at,side:game.side,offline:true,isHost:true,trainingDifficulty:'exam',config:field.match,academyPlayer:game})
  }catch(e){this.status=(e as Error).message}finally{this.busy=false;if(this.isActive(activation))this.render()}
 }
 private playerTurnMarkup(state:AcademyState):string{
  const run=state.tournaments?.find(r=>r.suiteVersion===4&&activeStatus(r.status));if(!run||championshipActivity(run).phase!=='player')return ''
  return `<section class="ac-trial ac-player-turn"><h2>Чемпионат ждёт вашего матча</h2><p>Следующие пары сыграют после завершения вашего боя. Можно сохранить ход и вернуться позже.</p><button type="button" class="ac-button primary" data-player-championship ${this.busy?'disabled':''}>${run.playerSessionId?'Продолжить мой матч':'Играть мой матч'}</button></section>`
 }
 private playerLessonsMarkup(state:AcademyState):string{
  const current=state.playerGames?.find(r=>r.mode==='lesson'&&r.status==='active'),history=(state.playerGames??[]).filter(r=>r.mode==='lesson'&&r.result).slice(-6).reverse(),selected=this.practiceOpponent??state.playerOpponent??'strongest',best=strongestAcademyCommander(state)
  return `<section class="ac-trial ac-player-study"><h2>Пройти урок самому</h2><p>Те же 53 задания, стартовые расстановки и критерии Академии. Против вас играет выбранный комбат на максимальной сложности.</p><label class="ac-difficulty"><span>Урок</span><select data-player-kind>${curriculumOptions().split('<optgroup label="Прежние')[0]}</select></label><label class="ac-difficulty"><span>Соперник</span><select data-player-opponent><option value="strongest" ${selected==='strongest'?'selected':''}>Сильнейший по рейтингу — автоматически</option>${COMMANDERS.map(c=>`<option value="${c.id}" ${selected===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></label><p class="ac-caption">${selected==='strongest'?esc(best.label):'Ручной выбор соперника.'} Выбор фиксируется в начале попытки.</p>${academyLessonPlayerMarkup({id:'curriculum-preview',kind:this.practiceKind as AcademyLesson['kind']} as AcademyLesson,state.lessonEditions?.[this.practiceKind])}<button type="button" class="ac-button primary" data-player-lesson ${this.busy?'disabled':''}>${current?'Продолжить: '+esc(LESSON_TITLES[current.kind!]):'Пройти самому'}</button>${current?'<p>Сначала продолжите или завершите сохранённую попытку через меню боя.</p>':''}<p>Выход сохраняет ход. Зачёт попытки и победа в полном бою учитываются отдельно.</p>${history.length?`<details class="ac-disclosure" data-disclosure="player-history" ${this.open('player-history')}><summary>Мои последние попытки</summary><div class="ac-detail-body">${history.map(r=>`<article class="ac-history-item"><strong>${esc(LESSON_TITLES[r.kind!])} · ${esc(r.result!.title)}</strong><p>${esc(r.result!.reason)}</p><p>${esc(r.opponentLabel)} · ${date(r.result!.at)}</p>${r.result?.visual?.ref?`<button type="button" class="ac-button" data-player-visual="${esc(r.id)}">Посмотреть мою попытку</button>`:''}</article>`).join('')}</div></details>`:''}</section>`
 }
 private async training():Promise<void>{const activation=this.abort,commander=this.selected,difficulty=this.playerDifficulty;if(this.busy)return;if(this.data?.state.selected!==commander&&!await this.act('select',{commander,difficulty}))return;if(this.isActive(activation))await this.ctx?.manager.goTo('lobby',{trainingDifficulty:difficulty})}
 private async recommendedTraining(id:unknown):Promise<void>{if(this.busy||!validCommander(id))return;this.selected=id;await this.training()}
 private chat(draft?:string):void{
  const activation=this.abort;if(!this.isActive(activation))return
  this.closeChat?.();this.closeChat=openInstitutionMessenger('academy',{commander:this.selected,difficulty:this.difficulty,draft,onClose:()=>{this.closeChat=null;if(this.isActive(activation))void this.refresh()}})
 }
 private open(id:string):string{return this.disclosures.has(id)?'open':''}
 private lessonMarkup(lesson:AcademyLesson,state:AcademyState):string{
  const evidenceDifficulty=this.targetLesson===lesson.id?this.targetDifficulty:undefined
  const progress=lessonProgress(state,lesson,this.selected,this.difficulty),{accepted,active:job,verification}=progress
  const archived=evidenceDifficulty&&evidenceDifficulty!=='exam'?archivedLessonVerification(state,this.selected,lesson.id,evidenceDifficulty):undefined
  const checkpoint=job?academyJobProgress(job):undefined
  const tone=accepted?'success':progress.state==='testing'||progress.state==='candidate'?'pending':'muted'
  const source=lesson.source.type==='battle'?'Разбор боя':lesson.source.type==='chat'?'Совет командиру':lesson.source.type==='shared'?'Опыт другого командира':'Учебная встреча'
  const context=`${source} · ${commanderName(lesson.source.commander)} · получен ${date(lesson.at)}`
  const explanation=accepted?'Проверка пройдена. Приём включён в проверенный профиль этого командира.':progress.state==='rejected'?'Испытание не подтвердило улучшение. Командир сохраняет прежнее поведение.':progress.state==='historical'?'Старый результат сохранён в истории. Для нынешних правил нужно пройти испытание заново.':progress.state==='incompatible'?'Исходные настройки изменены. Прежний результат сохранён, но не применяется; нужна новая проверка.':progress.state==='interrupted'?'Испытание прервано. Результат не применён; можно запустить новую проверку.':lesson.status==='verified'&&lesson.rulesVersion===ACADEMY_RULES?'У другого командира приём сработал. Этому командиру нужна собственная проверка.':'Это гипотеза для испытания. Изменение ещё не применяется в боях.'
  const difficulty=TRAINING_LEVELS.find(d=>d.id===this.difficulty)?.label??this.difficulty
  return `<article class="ac-lesson"><div data-lesson-id="${esc(lesson.id)}" class="ac-lesson-meta"><span class="ac-badge ${tone}">${progress.label}</span><span>${esc(difficulty)}</span></div><h3>${esc(LESSON_TITLES[lesson.kind])}</h3><p>${esc(academyLessonSummary(lesson))}</p><p class="ac-lesson-context">${esc(context)}</p>
  ${institutionAssignmentMarkup(lesson.assignment)}
  ${academyLessonPlayerMarkup(lesson)}
  ${checkpoint?`<div class="ac-progress-label"><span>${esc(checkpoint.label)}</span><strong>${checkpoint.completed} / ${checkpoint.total} пар</strong></div><progress max="${checkpoint.total}" value="${checkpoint.completed}" aria-label="Проверка урока"></progress><p>${esc(checkpoint.detail)}</p>`:`<p>${explanation}</p>`}
  ${verification&&verification.rulesVersion===ACADEMY_RULES?institutionVerificationMarkup(verification,academyVerificationRows(state,this.selected,verification,lesson.id,this.difficulty)):''}
  ${archived?`<section class="ac-archive-evidence"><h4>Архивная проверка · ${esc(TRAINING_LEVELS.find(d=>d.id===evidenceDifficulty)?.label??'Прежний уровень')}</h4><p>Это результат, на который ссылается сообщение. Он не заменяет проверку нынешнего поведения на максимуме.</p>${institutionVerificationMarkup(archived,academyVerificationRows(state,this.selected,archived,lesson.id,evidenceDifficulty))}</section>`:evidenceDifficulty&&evidenceDifficulty!=='exam'?'<p class="ac-caption">Ссылка ведёт к прежнему уровню подготовки. Подробная проверка этого уровня не сохранилась; результат не восстановлен по догадке.</p>':''}
  <div class="ac-lesson-footer"><details data-disclosure="lesson-${esc(lesson.id)}" ${this.targetLesson===lesson.id?'open':this.open(`lesson-${lesson.id}`)}><summary>Что проверяем и почему</summary>${progress.changes.length?`<ul>${progress.changes.map(text=>`<li>${esc(text)}</li>`).join('')}</ul>`:`<p>Проверяем приём «${esc(LESSON_TITLES[lesson.kind].toLowerCase())}» для ${esc(commanderName(this.selected))}.</p>`}<p>${esc(verification?.reason??progress.rejectionReason??(job?'До завершения серии вывод об улучшении не делается.':progress.last?.error??'Результата собственной проверки пока нет.'))}</p><p>Проверка: контрольные упражнения · ${esc(difficulty)}. Новые изменения принимаются только на максимальной сложности. Для своего учебного боя вы можете выбрать более слабого соперника отдельно.</p></details>${!accepted&&!job?`<button type="button" class="ac-button small" data-train="${esc(lesson.id)}" ${this.busy?'disabled':''}>${progress.state==='candidate'?'Проверить урок':'Перепроверить'}</button>`:''}</div></article>`
 }
 private overviewMarkup(state:AcademyState):string{
  const progress=academyProgressOverview(state),job=progress.currentJob,lesson=job?state.lessons.find(l=>l.id===job.lessonId):undefined,checkpoint=job?academyJobProgress(job):undefined
  const tournament=preferredTournament(state.tournaments?.filter(t=>t.suiteVersion>=3))
  return `<section class="ac-progress-overview" aria-label="Реальный прогресс Академии"><h2>Подготовка к победе</h2><p class="ac-overview-purpose">Комбаты учатся на максимуме. Вы выбираете соперника, разбираете свои бои и задаёте, что ему отработать. Изменение попадает в бой только после проверки.</p><div class="ac-overview-numbers"><div><strong>${progress.confirmed}</strong><span>уроков прошли испытания</span></div><div><strong>${progress.trainedCommanders} / 18</strong><span>комбатов с проверенными изменениями</span></div></div><p>${progress.confirmed?'Подтверждённые изменения записаны в профилях командиров. Откройте урок, чтобы увидеть область применения и контрольный результат.':'Подтверждённых улучшений на нынешних правилах пока нет. Проведённые симуляции не считаются усвоенными уроками.'}</p>${job?`<div class="ac-overview-current"><span>На проверке</span><strong>${esc(commanderName(job.commander))} · ${esc(lesson?LESSON_TITLES[lesson.kind]:'Учебный приём')}</strong><p>${checkpoint?.completed??0} из ${checkpoint?.total??20} пар · ${esc(checkpoint?.label??'')} · ещё ${Math.max(0,progress.pending-1)} заданий в очереди</p><button class="ac-text-button" type="button" data-progress-lesson="${esc(job.lessonId)}" data-progress-commander="${job.commander}" data-progress-difficulty="${job.difficulty}">Открыть проверку →</button></div>`:''}<div class="ac-overview-links"><button type="button" data-section="trials">Матчи чемпионата${tournament?' · '+tournament.completed+' / '+tournament.total:''} →</button><button type="button" data-section="learning">Уроки командира →</button><button type="button" data-choose-commander>Выбрать командира →</button></div>${progress.historical?'<p class="ac-caption">Результаты прошлых правил сохранены в истории и не включены в подтверждённый прогресс.</p>':''}</section>`
 }
 private learningMarkup(state:AcademyState):string{
  const received=state.lessons.filter(l=>state.commanders[this.selected].received.includes(l.id)).slice().reverse(),lessons=this.lessonFilter==='all'?received:received.filter(l=>lessonProgress(state,l,this.selected,this.difficulty).state===this.lessonFilter),visible=this.showAllLessons?lessons:lessons.slice(0,4)
  const filters=[['all','Все уроки'],['testing','На проверке'],['confirmed','Подтверждены'],['candidate','Кандидаты'],['rejected','Не приняты'],['historical','Прошлые правила'],['interrupted','Прерванные проверки']]
  return `<div class="ac-section-heading"><h2>Уроки командира</h2>${lessons.length?`<span>${lessons.length}</span>`:''}</div>
  ${received.length?`<label class="ac-difficulty ac-lesson-filter"><span>Состояние урока</span><select data-lesson-filter>${filters.map(([value,label])=>`<option value="${value}" ${this.lessonFilter===value?'selected':''}>${label} · ${value==='all'?received.length:received.filter(l=>lessonProgress(state,l,this.selected,this.difficulty).state===value).length}</option>`).join('')}</select></label>`:''}
  ${visible.length?`<div class="ac-lessons">${visible.map(lesson=>this.lessonMarkup(lesson,state)).join('')}</div>${lessons.length>4?`<button type="button" class="ac-text-button" data-more-lessons>${this.showAllLessons?'Свернуть список':`Все уроки · ${lessons.length}`}</button>`:''}`:`<div class="ac-empty"><span class="ac-empty-icon">${icon('book')}</span><h3>${received.length?'Уроков в этом состоянии нет':'Первый урок ещё впереди'}</h3><p>${received.length?'Выберите другое состояние, чтобы просмотреть остальные уроки командира.':'Завершите бой или предложите тактический совет. Академия проверит, помогает ли он командиру.'}</p></div>`}
  <details class="ac-disclosure ac-proposal" data-disclosure="proposal" ${this.open('proposal')}><summary><span><strong>Программа: 14 направлений · 53 навыка</strong><small>Выбрать навык и назначить отработку</small></span><span class="ac-plus" aria-hidden="true">+</span></summary><form data-proposal-form><label>Навык<select data-kind>${curriculumOptions()}</select></label>${academyLessonPlayerMarkup({id:"curriculum-preview",kind:this.kind as AcademyLesson["kind"]} as AcademyLesson,state.lessonEditions?.[this.kind])}<label>Уточнение задачи<textarea data-text maxlength="2500" rows="3" placeholder="Например: оставлять резерв у артиллерии, если противник обходит фланг">${esc(this.draft)}</textarea></label><p class="ac-caption">Совет становится уроком после сравнения исходного и нового поведения.</p><button type="submit" class="ac-button" ${this.busy?'disabled':''}>Отправить на проверку</button></form></details>
  <details class="ac-disclosure" data-disclosure="background" ${this.open('background')}><summary><span><strong>Обучение после боёв</strong><small>${state.background?'Включено':'Выключено'} · ${state.jobs.filter(j=>j.state==='pending'||j.state==='running').length} в очереди</small></span><span class="ac-summary-arrow">${icon('chevron')}</span></summary><div class="ac-detail-body"><label class="ac-toggle"><span>Проверять новые материалы</span><input type="checkbox" data-background ${state.background?'checked':''} ${this.busy?'disabled':''}></label><p>Учебные партии сохраняют прогресс. Академия проверяет полученные материалы между матчами; результат появляется только после завершения испытаний.</p><p class="ac-caption">Общий предел — 320 симуляций в сутки. Сегодня использовано ${state.computeBudget?.day===Math.floor(Date.now()/86400000)?state.computeBudget.used:0}. Если дневной предел исчерпан, очередь продолжится на следующий день.</p></div></details>`
 }
 private trialsMarkup(state:AcademyState):string{
  const benchmark=state.benchmarks?.filter(j=>j.commander===this.selected&&j.difficulty===this.difficulty).at(-1)
  const championships=state.tournaments?.filter(j=>j.suiteVersion>=3)??[],tournament=championships.find(j=>j.id===this.championshipId)??preferredTournament(championships)
  return `<div class="ac-section-heading"><h2>Чемпионат и подготовка</h2></div><p class="ac-section-intro">Матчи, турнирная таблица и рекорды. Чемпионат и подготовка — на максимальной сложности.</p>
  ${championships.length>1?`<label class="ac-difficulty"><span>Сезон чемпионата</span><select data-championship>${championships.map((run,i)=>`<option value="${esc(run.id)}" ${run.id===tournament?.id?'selected':''}>Сезон ${i+1} · ${run.completed} / ${run.total}</option>`).join('')}</select></label>`:''}
  ${academyChampionshipMarkup(tournament,{busy:this.busy,running:state.tournaments?.some(j=>j.suiteVersion>=3&&activeStatus(j.status))??false,limit:this.matchLimit,fixtureLimit:this.fixtureLimit,commander:this.matchCommander,rulesOpen:this.disclosures.has('championship-rules'),openDetails:this.disclosures,budget:state.computeBudget})}
  <section class="ac-trial"><div class="ac-trial-heading"><span class="ac-trial-icon">${icon('chart')}</span><div><h3>Контрольная серия</h3><p>100 коротких упражнений · максимальная сложность</p></div></div>${benchmark?`<div class="ac-progress-label"><span>${benchmark.status==='done'?'Завершена':benchmark.status==='failed'?'Остановлена':'Выполняется'}</span><span>${benchmark.completed} / 100</span></div><progress max="100" value="${benchmark.completed}" aria-label="Контрольная серия"></progress>${benchmark.completed?`<div class="ac-benchmark-facts"><span>Орудие сохранено: <strong>${benchmark.completed-benchmark.aggregates.gunLost} из ${benchmark.completed}</strong></span><span>Поражений: <strong>${benchmark.aggregates.defeats}</strong></span><span>Средние потери войск: <strong>${number(benchmark.aggregates.losses)}</strong></span></div>`:''}<button type="button" class="ac-button" data-visual-benchmark="${esc(benchmark.id)}">Смотреть упражнения на карте</button>${benchmark.error?`<p class="ac-error">${esc(benchmark.error)}</p>`:''}`:''}<button type="button" class="ac-button" data-benchmark ${this.busy||benchmark&&activeStatus(benchmark.status)?'disabled':''}>${benchmark&&activeStatus(benchmark.status)?'Проверка идёт':benchmark?.status==='done'?'Повторить серию':'Начать проверку'}</button><p class="ac-caption">Серия проверяет отдельные приёмы. Полные матчи проходят в чемпионате и завершаются по правилам боя.</p></section>`
 }
 private historyMarkup(state:AcademyState):string{
  const officer=state.commanders[this.selected],versions=Object.entries(officer.versions).flatMap(([difficulty,list])=>(list??[]).map(version=>({...version,difficulty}))).sort((a,b)=>a.at-b.at),current=currentBehavior(officer.versions.exam),actions=state.actions.filter(a=>a.institution==='academy'&&a.commander===this.selected).slice(-20).reverse()
  return `${academyCareerMarkup(state,this.selected)}<div class="ac-section-heading"><h2>Развитие командира</h2></div>${current?`<section class="ac-trial"><span class="ac-badge success">Проверенное поведение</span><h3>Версия ${current.version}</h3><p>${esc(current.verification.reason)}</p>${institutionVerificationMarkup(current.verification,academyVerificationRows(state,this.selected,current.verification))}<button type="button" class="ac-text-button" data-rollback ${this.busy?'disabled':''}>Вернуться к предыдущему поведению</button></section>`:'<div class="ac-empty compact"><h3>Пока без подтверждённых изменений</h3><p>Здесь появятся результаты принятых уроков. Число тренировок само по себе не означает рост мастерства.</p></div>'}
  ${versions.length?`<details class="ac-disclosure" data-disclosure="versions" ${this.open('versions')}><summary><span><strong>Версии поведения</strong><small>История изменений сохраняется</small></span><span class="ac-summary-arrow">${icon('chevron')}</span></summary><div class="ac-detail-body">${versions.slice().reverse().map(v=>`<article class="ac-history-item"><div><strong>Версия ${v.version} · ${esc(TRAINING_LEVELS.find(level=>level.id===v.difficulty)?.label??'Архив')}${v.revokedAt?' · отменена':''}</strong><time>${date(v.at)}</time></div><p>${v.lessonIds.length} ${pluralRu(v.lessonIds.length,'урок','урока','уроков')} · ${v.rulesVersion===ACADEMY_RULES?'нынешние правила':'прошлые правила — нужна перепроверка'}</p><p>${esc(v.verification.reason)}</p>${institutionVerificationMarkup(v.verification,academyVerificationRows(state,this.selected,v.verification,undefined,v.difficulty as TrainingDifficulty))}</article>`).join('')}</div></details>`:''}
  <div class="ac-result-line ac-history-count"><span>Не принятые изменения</span><strong>${officer.rejected.length}</strong></div><p class="ac-caption">Если испытание показывает ухудшение, прежние решения командира сохраняются.</p>
  <details class="ac-disclosure" data-disclosure="audit" ${this.open('audit')}><summary><span><strong>Решения Академии об этом комбате</strong><small>Личные задания и принятые решения</small></span><span class="ac-summary-arrow">${icon('chevron')}</span></summary><div class="ac-detail-body">${actions.length?actions.map(a=>`<article class="ac-history-item"><div><strong>${a.status==='executed'?'Выполнено':a.status==='pending'?'В работе':'Отклонено'}</strong><time>${date(a.at)}</time></div><p>${esc(a.detail)}</p></article>`).join(''):'<p>Записей пока нет.</p>'}</div></details>`
 }
 private render(deferEditing=false):void{
  const ctx=this.ctx,signal=this.abort?.signal;if(!ctx||!signal||signal.aborted)return
  const previousShell=document.getElementById('command-ui')!,focused=document.activeElement
  if(deferEditing&&(document.querySelector('.al-dialog[open]')||previousShell.querySelector('[data-playing]'))){this.renderPending=true;return}
  if(deferEditing&&focused instanceof Element&&previousShell.contains(focused)&&focused.matches('textarea,select,input')){this.renderPending=true;return}
  this.renderPending=false
  this.disposeLessonPlayers?.();this.disposeLessonPlayers=null;this.closeVisual?.();this.closeVisual=null
  const state=this.data?.state,selected=COMMANDERS.find(c=>c.id===this.selected)!,officer=state?.commanders[this.selected],version=currentBehavior(officer?.versions[this.difficulty]),oldScroll=previousShell.querySelector('.command-scroll')?.scrollTop??0
  const shell=showCommandScreen(`<div class="academy-page"><header class="ac-header"><button type="button" class="ac-back" data-back>${icon('back')}Профиль</button><h1>Академия</h1><p>Учитесь сами, развивайте командиров и участвуйте в чемпионате.</p></header>
   <button type="button" class="ac-contact" data-chat><span class="ac-contact-icon">${institutionPortrait('academy')}</span><span><strong>Глава Академии</strong><small>Организатор чемпионата и подготовки 18 комбатов</small></span><span class="ac-contact-arrow">${icon('chevron')}</span></button>
   ${!state?`<section class="ac-empty compact"><p>${this.status?esc(this.status):'Загружаем подготовку командиров…'}</p><button type="button" class="ac-button" data-refresh>Обновить</button></section>`:`
   ${this.overviewMarkup(state)}${this.playerTurnMarkup(state)}${this.section==='learning'?this.playerLessonsMarkup(state):''}${academyProgramsMarkup(state,{openDetails:this.disclosures,targetProgram:this.targetProgram})}${academyRecommendationMarkup(state)}<section class="ac-commander" aria-label="Выбранный командир"><div class="ac-commander-heading"><span class="ac-avatar ${selected.faction}">${selected.officer+1}</span><div><span class="ac-eyebrow">${selected.faction==='friendly'?'Своя бригада':'Бригада соперника'}</span><h2 tabindex="-1" data-commander-name>${esc(selected.name)}</h2></div>${state.selected===this.selected?'<span class="ac-selected-label">Выбран</span>':''}</div>
   <details class="ac-chooser" data-disclosure="roster" ${this.open('roster')}><summary>Выбрать командира<span>18 ${icon('chevron')}</span></summary><div class="ac-roster">${(['friendly','enemy'] as const).map(faction=>`<h3>${faction==='friendly'?'Своя бригада':'Соперники'}</h3><div>${COMMANDERS.filter(c=>c.faction===faction).map(c=>{const v=currentBehavior(state.commanders[c.id]?.versions[this.difficulty]);return `<button type="button" data-roster="${c.id}" ${this.busy?'disabled':''} aria-pressed="${c.id===this.selected}"><span>${c.officer+1}</span><strong>${esc(c.name)}</strong><small>${v?`${v.lessonIds.length} ${pluralRu(v.lessonIds.length,'урок','урока','уроков')}`:'Без уроков'}</small></button>`}).join('')}</div>`).join('')}</div></details>
   <div class="ac-study-level"><span>Подготовка командира</span><strong>4 · Максимальная</strong><p>Академия развивает полную силу командира. Выбор уровня для вашего боя ниже не меняет его обучение.</p></div>
   ${version?`<div class="ac-commander-progress"><div><strong>${version.lessonIds.length}</strong><span>${pluralRu(version.lessonIds.length,'проверенный приём','проверенных приёма','проверенных приёмов')}</span></div><div><strong>Версия ${version.version}</strong><span>проверенные решения для следующих боёв</span></div></div>`:'<p class="ac-start-note">Проверенных уроков пока нет. Исходное поведение сохранено.</p>'}
   <label class="ac-difficulty"><span>Сложность вашего учебного боя</span><select data-player-difficulty ${this.busy?'disabled':''}>${TRAINING_LEVELS.map(d=>`<option value="${d.id}" ${d.id===this.playerDifficulty?'selected':''}>${esc(d.label)}</option>`).join('')}</select></label><button type="button" class="ac-button primary" data-training ${this.busy?'disabled':''}>К учебному бою ${icon('chevron')}</button><p class="ac-training-note">${esc(selected.name)} — соперник в следующем учебном бою</p></section>
   <nav class="ac-section-tabs" role="tablist" aria-label="Подготовка командира">${([['learning','Обучение'],['trials','Чемпионат'],['history','История']] as const).map(([id,label])=>`<button type="button" role="tab" id="ac-tab-${id}" aria-controls="ac-panel" aria-selected="${id===this.section}" tabindex="${id===this.section?'0':'-1'}" data-section="${id}">${label}</button>`).join('')}</nav><section class="ac-panel" id="ac-panel" role="tabpanel" aria-labelledby="ac-tab-${this.section}">${this.section==='learning'?this.learningMarkup(state):this.section==='trials'?this.trialsMarkup(state):this.historyMarkup(state)}</section>`}
   <div class="ac-status" role="status" aria-live="polite">${esc(this.status)}</div>${state?'<button type="button" class="ac-refresh" data-refresh>Обновить данные</button>':''}</div>`,'championship',tab=>void navigateCommandTab(ctx.manager,tab))
  shell.querySelector<HTMLElement>('.command-scroll')!.scrollTop=oldScroll
  this.disposeLessonPlayers=attachLessonPlayers(shell,signal)
  const on=(selector:string,handler:(el:HTMLElement)=>void)=>shell.querySelectorAll<HTMLElement>(selector).forEach(el=>el.addEventListener('click',()=>handler(el),{signal}))
  on('[data-player-lesson]',()=>void this.playerStart('lesson'));on('[data-player-championship]',()=>void this.playerStart('championship'))
  on('[data-player-visual]',el=>{if(state)this.closeVisual=openAcademyVisuals(state,{playerId:el.dataset.playerVisual},signal)})
  const practice=shell.querySelector<HTMLSelectElement>('[data-player-kind]');if(practice){practice.value=this.practiceKind;practice.addEventListener('change',()=>{this.practiceKind=practice.value;this.render()},{signal})}
  shell.querySelector<HTMLSelectElement>('[data-player-opponent]')?.addEventListener('change',e=>{this.practiceOpponent=(e.target as HTMLSelectElement).value;this.render()},{signal})
  on('[data-visual-lesson]',el=>{if(state)this.closeVisual=openAcademyVisuals(state,{lessonId:el.dataset.visualLesson,commander:this.selected},signal)})
  on('[data-visual-match]',el=>{if(state)this.closeVisual=openAcademyVisuals(state,{tournamentId:el.dataset.visualTournament,matchIndex:Number(el.dataset.visualMatch)},signal)})
  on('[data-visual-benchmark]',el=>{if(state)this.closeVisual=openAcademyVisuals(state,{benchmarkId:el.dataset.visualBenchmark,commander:this.selected},signal)})
  on('[data-back]',()=>void ctx.manager.goTo('profile'));on('[data-chat]',()=>this.chat());on('[data-refresh]',()=>void this.refresh());on('[data-training]',()=>void this.training())
  on('[data-open-program]',el=>{this.targetProgram=el.dataset.openProgram;this.render();Array.from(document.querySelectorAll<HTMLElement>('[data-program-id]')).find(node=>node.dataset.programId===this.targetProgram)?.scrollIntoView({block:'start'})})
  on('[data-program-example]',el=>this.chat(el.dataset.programExample));on('[data-recommendation]',()=>document.querySelector<HTMLElement>('[data-recommendation-panel]')?.scrollIntoView({block:'start'}))
  on('[data-recommended]',el=>void this.recommendedTraining(el.dataset.recommended))
  on('[data-career]',el=>{if(!validCommander(el.dataset.career))return;this.selected=el.dataset.career;this.section='history';this.render();document.getElementById('ac-panel')?.scrollIntoView({block:'start'})})
  on('[data-career-report]',el=>{if(!this.ownerUid||this.ownerUid!==auth.currentUser?.uid||!el.dataset.careerReport||!['reports','enemy-reports'].includes(el.dataset.reportSource??''))return;window.dispatchEvent(new CustomEvent('combat-open-report',{detail:{reportId:el.dataset.careerReport,reportSource:el.dataset.reportSource,ownerUid:this.ownerUid}}))})
  on('[data-roster]',el=>{this.selected=el.dataset.roster as CommanderId;this.targetLesson=undefined;this.targetDifficulty=undefined;this.disclosures.delete('roster');this.showAllLessons=false;this.lessonFilter='all';this.render();document.querySelector<HTMLElement>('[data-commander-name]')?.focus({preventScroll:true})})
  on('[data-choose-commander]',()=>{this.disclosures.add('roster');this.render();document.querySelector<HTMLElement>('.ac-chooser')?.scrollIntoView({block:'start'})})
  on('[data-progress-lesson]',el=>{this.selected=el.dataset.progressCommander as CommanderId;this.difficulty='exam';this.targetLesson=el.dataset.progressLesson;this.targetDifficulty=TRAINING_LEVELS.some(d=>d.id===el.dataset.progressDifficulty)?el.dataset.progressDifficulty as TrainingDifficulty:undefined;this.showAllLessons=true;this.lessonFilter='all';this.section='learning';this.render();Array.from(document.querySelectorAll<HTMLElement>('[data-lesson-id]')).find(node=>node.dataset.lessonId===this.targetLesson)?.scrollIntoView({block:'center'})})
  on('[data-section]',el=>{const quick=el.getAttribute('role')!=='tab';this.section=el.dataset.section as AcademySection;this.render();document.querySelector<HTMLElement>(`[role="tab"][data-section="${this.section}"]`)?.focus({preventScroll:true});if(quick)document.getElementById('ac-panel')?.scrollIntoView({block:'start'})})
  shell.querySelector('[role="tablist"]')?.addEventListener('keydown',(event)=>{const e=event as KeyboardEvent;if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const tabs=['learning','trials','history'] as const,index=tabs.indexOf(this.section);this.section=e.key==='Home'?tabs[0]:e.key==='End'?tabs[2]:tabs[(index+(e.key==='ArrowRight'?1:2))%3];this.render();document.querySelector<HTMLElement>(`[role="tab"][data-section="${this.section}"]`)?.focus({preventScroll:true})},{signal})
  shell.querySelectorAll<HTMLDetailsElement>('[data-disclosure]').forEach(el=>el.addEventListener('toggle',()=>{if(!el.isConnected)return;const id=el.dataset.disclosure!;if(el.open)this.disclosures.add(id);else this.disclosures.delete(id)},{signal}))
  shell.querySelector<HTMLSelectElement>('[data-player-difficulty]')?.addEventListener('change',e=>{this.playerDifficulty=(e.target as HTMLSelectElement).value as TrainingDifficulty;this.render()},{signal})
  shell.querySelector<HTMLSelectElement>('[data-championship]')?.addEventListener('change',e=>{this.championshipId=(e.target as HTMLSelectElement).value;this.matchLimit=10;this.fixtureLimit=5;this.render()},{signal})
  shell.querySelector<HTMLSelectElement>('[data-lesson-filter]')?.addEventListener('change',e=>{this.lessonFilter=(e.target as HTMLSelectElement).value;this.showAllLessons=false;this.render()},{signal})
  shell.querySelector<HTMLSelectElement>('[data-match-commander]')?.addEventListener('change',e=>{this.matchCommander=((e.target as HTMLSelectElement).value||undefined) as TournamentParticipantId|undefined;this.matchLimit=10;this.fixtureLimit=5;this.render()},{signal})
  on('[data-more-fixtures]',()=>{this.fixtureLimit+=10;this.render()})
  on('[data-championship-jump]',el=>{const section=shell.querySelector<HTMLElement>(`#ac-championship-${el.dataset.championshipJump}`);section?.scrollIntoView({block:'start'});section?.querySelector<HTMLElement>('h3')?.focus({preventScroll:true})})
  on('[data-more-matches]',()=>{this.matchLimit+=10;this.render()});on('[data-match-lessons]',el=>{this.selected=el.dataset.matchLessons as CommanderId;this.showAllLessons=true;this.lessonFilter='all';this.section='learning';this.render();document.getElementById('ac-panel')?.scrollIntoView({block:'start'})})
  const kind=shell.querySelector<HTMLSelectElement>('[data-kind]');if(kind){kind.value=this.kind;kind.addEventListener('change',()=>{this.kind=kind.value;this.render()},{signal})}
  shell.querySelector<HTMLTextAreaElement>('[data-text]')?.addEventListener('input',e=>{this.draft=(e.target as HTMLTextAreaElement).value},{signal})
  shell.querySelector<HTMLFormElement>('[data-proposal-form]')?.addEventListener('submit',e=>{e.preventDefault();const text=this.draft.trim()||curriculumSkill(this.kind)?.action||LESSON_TITLES[this.kind as AcademyLesson['kind']];void this.act('propose',{text,kind:this.kind})},{signal})
  on('[data-more-lessons]',()=>{this.showAllLessons=!this.showAllLessons;this.render()});on('[data-train]',el=>void this.act('train',{lessonId:el.dataset.train}));on('[data-benchmark]',()=>void this.act('benchmark'));on('[data-tournament]',()=>{this.championshipId='';this.matchLimit=10;this.fixtureLimit=5;void this.act('tournament')});on('[data-rollback]',()=>void this.act('rollback'))
  shell.querySelector<HTMLInputElement>('[data-background]')?.addEventListener('change',e=>void this.act('background',{enabled:(e.target as HTMLInputElement).checked}),{signal})
 }
 unmount():void{this.disposeLessonPlayers?.();this.disposeLessonPlayers=null;this.closeVisual?.();this.closeVisual=null;this.abort?.abort();this.abort=null;this.closeChat?.();this.closeChat=null;if(this.timer)clearTimeout(this.timer);this.timer=null;this.ctx=null;hideCommandScreen()}
}
