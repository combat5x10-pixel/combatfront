import {ALL_LESSON_KINDS,extendLessons,namedSkills} from './curriculum'
import {normalizeAcademyRequest} from './requestLanguage'
import {ACADEMY_DIFFICULTY,ACADEMY_RULES,COMMANDERS,commanderName,currentBehavior,type AcademyState,type CommanderId,type Institution,type InstitutionMessage,type LessonKind} from './domain'
import {academyOpponentRecommendation,lessonFieldEvidence} from './career'

const KINDS:LessonKind[]=[...ALL_LESSON_KINDS]
const TITLES:Record<LessonKind,string>=extendLessons({rear:'сохранение артиллерии',flank:'прикрытие флангов',concentration:'сосредоточение сил',recon:'разведка и продвижение'},s=>s.title)
const normalized=normalizeAcademyRequest
const requests=/(?:^|[\s,;.!?])(?:проверь(?:те)?|проверить|тренируй(?:те)?|натренируй(?:те)?|обучай(?:те)?|отрабатывай(?:те)?|отработай(?:те)?|отработать|научи(?:те)?|обучи(?:те)?|обучить|подготовь(?:те)?|подготовить|назначь(?:те)?|назначить|обеспечь(?:те)?|исправь(?:те)?|исправить|запусти(?:те)?|запустить|подбери(?:те)?|подобрать|предложи(?:те)?|поручи(?:те)?|поручить|перевір|навчи|признач|підбери)(?=[\s,;.!?]|$)/u
const noExecution=/(?:^(?:что\s+значит|как\s+работает|как\s+(?:мне|нам|назнач|примен|провер|обуч|науч|отработ)|(?:можно|нужно|стоит|надо|могу|следует)\s+ли|як\s+|чи\s+|(?:how|can|could|should|would|may|what|when)\s+|почему|зачем|объясни|поясни)|не\s+(?:обуч|науч|тренир|натренир|отработ|отрабат|надо|нужно|провер|учи|назнач|запускай|подбирай|исправляй|испыт|(?:про)?тест|примен|ввод|введ|прикаж|запусти)|только\s+(?:объясни|обсудим|обсуди)|просто\s+(?:обсудим|обсуди)|что\s+(?:будет|если)|гипотетич|кроме|за\s+исключением)/u
/** A discussion about a test is not a request to start one. In particular,
 * "test, then apply" must go through the paired gate regardless of assign. */
export function tacticalChatIntent(raw:string){
 const t=normalized(raw)
 if(noExecution.test(t)||/[?？]/u.test(t))return undefined
 if(/(?:после|по итогам|только после|після|after)\s+(?:успешн\p{L}*\s+)?(?:провер|испыт|тест|перевір|test)|если\s+(?:прош|пройд|успеш)/u.test(t)&&/(?:назнач|примен|введ|запусти)/u.test(t))return 'test'
 if(/(?:^|[\s,;.!?])(?:проверь(?:те)?|проверить|испытай(?:те)?|испытать|(?:про)?тестируй(?:те)?|протестировать|запусти(?:те)?\s+(?:проверку|испытание|тест))(?=[\s,;.!?]|$)/u.test(t))return 'test'
 if(/(?:^|[\s,;.!?])(?:научи(?:те)?|обучи(?:те)?|обучай(?:те)?|обучить|(?:на)?тренируй(?:те)?|отработай(?:те)?|отрабатывай(?:те)?|отработать)(?=[\s,;.!?]|$)/u.test(t))return 'train'
 if(/(?:^|[\s,;.!?])(?:назначь|назначить|примени|применить|прикажи|введи|запусти)(?:те)?(?=[\s,;.!?]|$)/u.test(t))return 'assign'
 return undefined
}
const skills=(text:string):LessonKind[]=>(['rear','flank','concentration','recon'] as const).filter(kind=>({rear:/артилл|оруди|(?:^|\s)арт[ауы](?=\s|[,.!?]|$)|сохранени[ея]\s+тыл|защит[ау]\s+тыл/u,flank:/фланг|обход/u,concentration:/сосредоточ|концентр|ударн(?:ый|ую|ого)\s+(?:кулак|групп)|сил[ыа]\s+для\s+атак/u,recon:/развед|неизвестн(?:ый|ое|ую)\s+(?:участ|направл)|продвижени/u})[kind].test(text))
const nameAliases:Record<string,string[]>={
 'friendly:0':['верес','вереса','вересу'], 'friendly:1':['сокол','сокола','соколу'], 'friendly:2':['лис','лиса','лису'],
 'friendly:3':['буря','бури','буре','бурю'], 'friendly:4':['кедр','кедра','кедру'], 'friendly:5':['орион','ориона','ориону'],
 'friendly:6':['гранит','гранита','граниту'], 'friendly:7':['вектор','вектора','вектору'], 'friendly:8':['север','севера','северу'],
 'enemy:0':['ястреб','ястреба','ястребу'], 'enemy:1':['клин','клина','клину'], 'enemy:2':['рысь','рыси'],
 'enemy:3':['шторм','шторма','шторму'], 'enemy:4':['кремень','кремня','кремню'], 'enemy:5':['сова','совы','сове','сову'],
 'enemy:6':['бастион','бастиона','бастиону'], 'enemy:7':['тайфун','тайфуна','тайфуну'], 'enemy:8':['барс','барса','барсу'],
}
const tokenMatch=(text:string,word:string)=>new RegExp(`(?:^|[^\\p{L}])${word}(?=$|[^\\p{L}])`,'u').test(text)
const knownNames=new Set(Object.values(nameAliases).flat())
function unresolvedNamedPeer(text:string):boolean{
 const tokens=text.match(/[\p{L}]+|,/gu)??[]
 const isOtherClause=(word:string)=>requests.test(word)||!!tacticalChatIntent(word)||skills(word).length>0||/^(?:сохранени|прикрыти|затем|после|быстрее|скорее)/u.test(word)
 return tokens.some((name,index)=>{
  if(!knownNames.has(name))return false
  for(const direction of [-1,1]){
   const join=tokens[index+direction];if(join!==','&&join!=='и')continue
   const candidate=tokens[index+direction*2]
   if(candidate&&!knownNames.has(candidate)&&!isOtherClause(candidate))return true
  }
  return false
 })
}

/** Address resolution is shared with tactical conversations; a collective or
 * mixed named request cannot silently target the currently selected officer. */
export function institutionMessageTargets(text:unknown):{commanders:CommanderId[];ambiguous:boolean}{
 if(typeof text!=='string')return {commanders:[],ambiguous:false}
 const t=normalized(text),commanders=COMMANDERS.filter(c=>(nameAliases[c.id]??[normalized(c.name)]).some(name=>tokenMatch(t,name))).map(c=>c.id)
 const collective=/(?:^|\s)(?:всем|всех|каждому|каждого|нашим|наших|своим|своих|вражеским|вражеских|усім|усіх)(?=\s|[,.!?:;]|$)|все\s*18/u.test(t)
 return {commanders,ambiguous:collective||commanders.length>1||unresolvedNamedPeer(t)}
}

export interface InstitutionProgramIntent {
 scope:'all'|'friendly'|'enemy'|'named';commanders:CommanderId[];kinds:LessonKind[];recommendOpponent:boolean
}
export interface ProgramOutcome {jobId:string;state:'done'|'failed';rulesVersion?:string;accepted?:boolean;reason?:string;pairs:number;finishedAt:number}
export interface InstitutionProgramChild {id:string;commander:CommanderId;kind:LessonKind;lessonId?:string;jobId?:string;dispatchedAt?:number;lastAttemptAt?:number;error?:string;lastOutcome?:ProgramOutcome}
export interface InstitutionProgram extends InstitutionProgramIntent {
 id:string;institution:Institution;text:string;createdAt:number;children:InstitutionProgramChild[];lastNotice?:string;noticeRevision?:number
}
/** Only an explicit bounded request can fan out. A mention in a question or a
 * quoted report cannot select the entire roster. No inferred hidden target. */
export function parseInstitutionProgram(text:unknown,institution:Institution,selected?:CommanderId):InstitutionProgramIntent|undefined{
 if(typeof text!=='string'||text.length>4000||!['staff','academy','service'].includes(institution))return undefined
 const t=normalized(text)
 if(!requests.test(t)||noExecution.test(t))return undefined
 const recommendOpponent=/(?:подбер|подобра|предлож|рекоменд|підбери).{0,60}(?:соперник|противник|спарринг|опонент)/u.test(t)
 let kinds:LessonKind[]=namedSkills(t);if(!kinds.length)kinds=skills(t)
 if(!kinds.length&&/(?:быстрее|скорее|скорост).{0,45}(?:побе|выигр|захват)|(?:побе|выигр).{0,35}(?:быстрее|скорее)/u.test(t))kinds=['concentration','recon']
 if(!kinds.length&&!recommendOpponent)return undefined
 const named=COMMANDERS.filter(c=>(nameAliases[c.id]??[normalized(c.name)]).some(name=>tokenMatch(t,name))).map(c=>c.id)
 const friendly=/(?:^|\s)(?:наших|своих|нашим|своим)(?=\s|[,.!?:;]|$)/u.test(t)&&(!named.length||/(?:всех|всем)\s+(?:своих|своим|наших|нашим)/u.test(t))
 const enemy=/(?:^|\s)(?:вражеских|вражеским|противников|соперников|соперникам|врагов)(?=\s|[,.!?:;]|$)|(?:всем?|всех)?\s*(?:вражеск|враг|противник|соперник).{0,12}(?:комбат|командир)|(?:всем?|всех)\s+(?:враг|противник|соперник)/u.test(t)&&(!named.length||/(?:всех|всем)\s+(?:вражеск|противник|соперник|враг)/u.test(t))
 const all=/(?:у\s+всех|для\s+всех|всем\s+комбат|всех\s+комбат|всех\s+командир|всем\s+командир|кажд(?:ому|ого)\s+комбат|все\s*18|всех\s*18|всем\s*18|усіх)/u.test(t)
 let scope:InstitutionProgramIntent['scope']='named',commanders:CommanderId[]=named
 if(friendly&&!enemy){scope='friendly';commanders=COMMANDERS.filter(c=>c.faction==='friendly').map(c=>c.id)}
 else if(enemy&&!friendly){scope='enemy';commanders=COMMANDERS.filter(c=>c.faction==='enemy').map(c=>c.id)}
 else if(all||friendly&&enemy){scope='all';commanders=COMMANDERS.map(c=>c.id)}
 else if(named.length&&unresolvedNamedPeer(t))return undefined
 else if(!commanders.length&&selected&&/(?:этому|выбранному|выбранного|этого)\s+(?:комбат|командир)|(?:^|\s)ему(?=\s|[,.!?]|$)/u.test(t)){commanders=[selected]}
 if(!commanders.length){if(kinds.length)return undefined;scope='all';commanders=COMMANDERS.map(c=>c.id)}
 return {scope,commanders:[...new Set(commanders)],kinds,recommendOpponent}
}
export function institutionProgramClarification(text:unknown):string|undefined{
 if(typeof text!=='string')return undefined
 const t=normalized(text)
 if(!requests.test(t)||noExecution.test(t))return undefined
 if(skills(t).length)return 'Укажите адресатов: все 18 комбатов, свои, соперники или имена. Задание не будет молча назначено выбранному по умолчанию командиру.'
 if(/(?:проверь|обучи|научи|отработ|назнач).{0,100}(?:всех|всем|своих|наших|соперников|противников|комбат|командир)/u.test(t))return 'В программе 14 направлений и 53 навыка. Укажите название урока из программы и адресатов: всех комбатов, своих, соперников или имена.'
 return undefined
}
export const programScopeLabel=(intent:InstitutionProgramIntent)=>intent.scope==='all'?'Все 18 комбатов':intent.scope==='friendly'?'9 своих комбатов':intent.scope==='enemy'?'9 комбатов-соперников':intent.commanders.map(commanderName).join(', ')
export function programIntentText(intent:InstitutionProgramIntent,institution:Institution):string{
 const work=intent.kinds.map(k=>TITLES[k]).join(', ')
 if(!work)return `${programScopeLabel(intent)}. Подбор соперника опирается на сохранённые результаты и проверенные приёмы. Если сравнений ещё недостаточно, Академия предложит контрольный бой и прямо укажет, что сильнейший пока не установлен.`
 return `${programScopeLabel(intent)}.${work?` Вопросы для отработки: ${work}.`:''} ${institution==='service'?'ВСП передаёт условия Академии и контролирует их исполнение.':'Академия отвечает за индивидуальные испытания на максимальной сложности.'}${intent.recommendOpponent?' Подбор соперника опирается на сохранённые результаты и приёмы; он не означает, что обучение уже закончено.':''} Каждое изменение допускается только после проверки; результаты будут связаны с этим поручением.`
}
export function registerInstitutionProgram(state:AcademyState,input:{id:string;institution:Institution;text:string;intent:InstitutionProgramIntent;at:number}):InstitutionProgram{
 const {id,institution,text,intent,at}=input
 if(!/^[A-Za-z0-9_-]{8,100}$/.test(id)||!['staff','academy','service'].includes(institution)||!Number.isFinite(at)||typeof text!=='string'||text.length>4000||!['all','friendly','enemy','named'].includes(intent.scope)||typeof intent.recommendOpponent!=='boolean'||!intent.commanders.length||intent.commanders.length>18||intent.kinds.length>ALL_LESSON_KINDS.length||(!intent.kinds.length&&!intent.recommendOpponent)||!intent.commanders.every(c=>COMMANDERS.some(p=>p.id===c))||!intent.kinds.every(k=>KINDS.includes(k)))throw Object.assign(new Error('Некорректная программа подготовки'),{status:400})
 state.programs??=[]
 const existing=state.programs.find(p=>p.id===id)
 if(existing){if(existing.institution!==institution||existing.text!==text||existing.scope!==intent.scope||existing.recommendOpponent!==intent.recommendOpponent||JSON.stringify(existing.commanders)!==JSON.stringify([...new Set(intent.commanders)])||JSON.stringify(existing.kinds)!==JSON.stringify([...new Set(intent.kinds)]))throw Object.assign(new Error('Это поручение уже сохранено с другим содержанием'),{status:409});return existing}
 const program:InstitutionProgram={...intent,commanders:[...new Set(intent.commanders)],kinds:[...new Set(intent.kinds)],id,institution,text,createdAt:at,children:[]}
 for(const commander of program.commanders)for(const kind of program.kinds)program.children.push({id:`program:${id}:${commander.replace(':','-')}:${kind}`,commander,kind})
 state.programs.push(program)
 return program
}
export type ProgramAssign=(child:{id:string;commander:CommanderId;kind:LessonKind;summary:string;issuer:Institution;at:number})=>{lessonId:string;jobId?:string}
/** Compact result receipt survives archival of its large checkpoint. This is
 * history only: admission still requires the commander's current proven policy. */
export function snapshotProgramResults(state:AcademyState):void{
 for(const program of state.programs??[])for(const child of program.children){
  if(!child.lessonId)continue
  const latest=state.jobs.filter(j=>j.commander===child.commander&&j.lessonId===child.lessonId&&j.difficulty===ACADEMY_DIFFICULTY).at(-1)
  if(!latest||!['done','failed'].includes(latest.state))continue
  const result=latest.checkpoint?.result
  child.lastOutcome={jobId:latest.id,state:latest.state as 'done'|'failed',rulesVersion:result?.rulesVersion??latest.checkpoint?.rulesVersion,accepted:result?.accepted,reason:(latest.error??result?.reason)?.slice(0,500),pairs:latest.checkpoint?.rows.length??0,finishedAt:latest.finishedAt??latest.at}
 }
}
/** Caller saves the intent before dispatch and saves each bounded set together
 * with its jobs. Retrying a lost response reuses deterministic child IDs. */
export function dispatchInstitutionPrograms(state:AcademyState,now:number,assign:ProgramAssign,maxChildren=12):number{
 if(state.institutionPolicies?.academy?.enabled===false)return 0
 let changed=0,attempts=0
 const pending=(state.programs??[]).flatMap(program=>program.children.filter(child=>!child.jobId).map(child=>({program,child}))).sort((a,b)=>(a.child.lastAttemptAt??0)-(b.child.lastAttemptAt??0)||a.program.createdAt-b.program.createdAt)
 for(const {program,child} of pending){
  if(attempts++>=Math.max(1,Math.min(72,maxChildren)))return changed
  child.lastAttemptAt=now;changed++
  try{const result=assign({id:child.id,commander:child.commander,kind:child.kind,summary:program.text.slice(0,500),issuer:program.institution,at:now})
   if(result.lessonId!==child.lessonId||result.jobId!==child.jobId||child.error){child.lessonId=result.lessonId;child.jobId=result.jobId;child.dispatchedAt=now;delete child.error;changed++}
  }catch(error){const reason=error instanceof Error?error.message:'Назначение пока не выполнено';if(child.error!==reason){child.error=reason.slice(0,240);changed++}}
 }
 return changed
}
export type ProgramChildStatus='waiting'|'running'|'blocked'|'accepted'|'rejected'|'observing'
export function programSummary(state:AcademyState,program:InstitutionProgram){
 const children=program.children.map(child=>{
  const jobs=child.lessonId?state.jobs.filter(j=>j.commander===child.commander&&j.lessonId===child.lessonId&&j.difficulty===ACADEMY_DIFFICULTY):[]
  const active=jobs.find(j=>j.state==='running'||j.state==='pending'),latest=jobs.at(-1),version=currentBehavior(state.commanders[child.commander]?.versions[ACADEMY_DIFFICULTY])
  const outcome=latest?{state:latest.state,rulesVersion:latest.checkpoint?.result?.rulesVersion??latest.checkpoint?.rulesVersion,accepted:latest.checkpoint?.result?.accepted,reason:latest.error??latest.checkpoint?.result?.reason,pairs:latest.checkpoint?.rows.length??0}:child.lastOutcome
  const verified=!!child.lessonId&&!!version?.lessonIds.includes(child.lessonId),field=verified&&child.lessonId?lessonFieldEvidence(state,child.commander,child.lessonId):undefined
  let status:ProgramChildStatus=verified?(field?.observed?(field.improved?'accepted':'blocked'):'observing'):active?.state==='running'?'running':active?.state==='pending'?'waiting':child.error?'blocked':outcome?.state==='failed'?'blocked':outcome?.state==='done'&&outcome.rulesVersion===ACADEMY_RULES&&!outcome.accepted?'rejected':'waiting'
  const stale=!active&&outcome?.state==='done'&&!verified&&(outcome.accepted||outcome.rulesVersion!==ACADEMY_RULES),missingResult=!!child.jobId&&!outcome&&!verified
  if(stale||missingResult||state.institutionPolicies?.academy?.enabled===false&&!verified&&['running','waiting'].includes(status))status='blocked'
  const labels:Record<ProgramChildStatus,string>={waiting:'Ожидает назначения',running:'Идут испытания',blocked:'Нужен следующий шаг',accepted:'Подтверждено в бою',rejected:'Вариант не принят',observing:'Проверено; ждём применения в бою'}
  return {...child,name:commanderName(child.commander),tested:verified,status,label:active?.state==='pending'&&status==='waiting'?'Стоит в очереди испытаний':labels[status],pairs:active?.checkpoint?.rows.length??outcome?.pairs??0,reason:verified?field?.reason:child.error??(stale?'Прежнее испытание не разрешает применение на текущих правилах: нужна повторная проверка.':missingResult?'Итог испытания отсутствует в активном профиле; откройте сохранённую историю. Это не новое ожидающее задание.':status==='rejected'||outcome?.state==='failed'?outcome?.reason:status==='blocked'?'Работа Академии отключена. Поручение сохранено.':undefined)}
 })
 const count=(status:ProgramChildStatus)=>children.filter(c=>c.status===status).length
 const waiting=count('waiting'),running=count('running'),blocked=count('blocked'),rejected=count('rejected'),observing=count('observing'),accepted=count('accepted')+observing
 const completed=count('accepted'),tested=children.filter(c=>c.tested).length,total=children.length
 const status=blocked?'blocked':running?'running':waiting?'waiting':observing?'observing':rejected?'review':'done'
 const labels={blocked:'Есть препятствия для исполнения',running:'Программа выполняется',waiting:'Поручение сохранено',observing:'Испытания пройдены; наблюдаем применение',review:'Нужны новые варианты',done:total?'Программа подтверждена':'Подбор соперника'}
 const recommendationReady=program.recommendOpponent&&!academyOpponentRecommendation(state,program.commanders).provisional
 return {id:program.id,title:program.kinds.length?`Отработка: ${program.kinds.map(k=>TITLES[k]).join(', ')}`:'Подобрать учебного соперника',issuer:program.institution,scopeLabel:programScopeLabel(program),commanders:program.commanders,total,waiting,running,blocked,accepted,tested,rejected,observing,completed,status,label:labels[status],children,recommendationRequested:program.recommendOpponent,recommendationReady,
  nextAction:blocked?'Откройте причину: поручение сохранено. Препятствие или повторение ошибки требует следующего шага.':running||waiting?'Задания выполняются по очереди. Каждый комбат получает собственную проверку.':observing?'В следующих боях проверим применение принятого приёма и повторение исходной ошибки.':rejected?'Академия сохраняет прежнее поведение. Откройте причину отказа; каждый следующий вариант требует новой проверки.':program.recommendOpponent?'Откройте рекомендацию Академии и выберите соперника для учебного боя.':'Откройте личную историю, чтобы увидеть проверенное изменение и следующий бой.'}
}
export function institutionProgramMessage(state:AcademyState,program:InstitutionProgram,at:number,initial=false):InstitutionMessage|undefined{
 const p=programSummary(state,program),signature=JSON.stringify([p.waiting,p.running,p.blocked,p.accepted,p.rejected,p.completed,p.recommendationReady])
 if(!initial&&signature===program.lastNotice)return undefined
 program.lastNotice=signature;program.noticeRevision=(program.noticeRevision??0)+1
 return {id:`${program.id}-program-${initial?'accepted':program.noticeRevision}`,at,role:'assistant',presentation:'generated',delivery:{kind:initial?'direct':'internal'},actionId:program.id,text:initial?`Поручение сохранено. ${programIntentText(program,program.institution)}\nАдресатов: ${program.commanders.length}; индивидуальных заданий: ${p.total}.`:`${p.scopeLabel}: ${p.label.toLocaleLowerCase('ru-RU')}.\nЗаданий: ${p.total}; ожидают ${p.waiting}, выполняются ${p.running}, прошли испытания ${p.tested}, непринятые варианты ${p.rejected}, препятствия ${p.blocked}.\n${p.nextAction}`,card:{title:initial?'Программа подготовки принята':'Ход программы подготовки',action:'academy',actionLabel:'Адресаты и результаты',section:'learning',difficulty:ACADEMY_DIFFICULTY,programId:program.id}}
}
