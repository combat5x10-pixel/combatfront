import {recordInstitutionMessage} from '../src/game/academy/communication'
import {extendLessons} from '../src/game/academy/curriculum'
import { ACADEMY_RULES, commanderName, currentBehavior, type AcademyState, type Institution, type InstitutionMessage, type LessonKind, type AcademyJob, type Verification } from '../src/game/academy/domain'
import { championshipTable } from '../src/game/academy/championship'
import type { AcademyTournament, TournamentBout } from '../src/game/academy/benchmarks'
import {verificationExplanation} from '../src/game/academy/trial-presentation'

const observations:Record<LessonKind,string>=extendLessons({rear:'отмечена потеря орудия',flank:'отмечена уязвимость при манёвре',concentration:'отмечены неблагоприятные потери сил',recon:'отмечено неудачное продвижение'},s=>`нужна проверка навыка «${s.title}»`)
const skills:Record<LessonKind,string>=extendLessons({rear:'сохранение артиллерии и защита тыла',flank:'прикрытие флангов',concentration:'сосредоточение сил',recon:'разведка и продвижение'},s=>s.title)
export const lessonName=(kind:LessonKind)=>skills[kind]
const n=(value:number)=>Number.isFinite(value)?value.toFixed(1):'—'
type BattleCard=NonNullable<NonNullable<InstitutionMessage['card']>['battle']>
type ReportSource='reports'|'enemy-reports'
type ResolvedBattle=BattleCard&{source?:ReportSource}
const humanTitle=(title:unknown,mode:BattleCard['mode'])=>{
 const value=typeof title==='string'&&!/\b(?:TRAIN-|br-)[\w-]+|[0-9a-f]{8}-[0-9a-f-]{20,}/i.test(title)?title.trim().slice(0,180):''
 const prefix=mode==='brigade'?'Бой бригады':'Бой комбата'
 return value?`${prefix} · ${value}`:prefix
}
/** Both plain and packed reports retain this SQL metadata projection. Reading
 * an inbox never decompresses megabytes of replay evidence. */
export async function readInstitutionBattle(db:any,uid:string,id:string,source?:ReportSource):Promise<ResolvedBattle|undefined>{
 const sources:ReportSource[]=source?[source]:['reports','enemy-reports']
 for(const candidate of sources){
  const table=candidate==='reports'?'brigade_reports':'enemy_battle_reports'
  let row:any
  try{row=await db.prepare(`SELECT json_extract(payload,'$.title') AS title,json_extract(payload,'$.finishedAt') AS finishedAt,json_extract(payload,'$.count') AS count,json_extract(payload,'$.battleMode') AS battleMode FROM ${table} WHERE uid=? AND id=?`).bind(uid,id).first()}
  catch{continue}
  if(!row)continue
  const mode=row.battleMode==='brigade'||Number(row.count)>1?'brigade':'battalion'
  if(!Number.isFinite(row.finishedAt)||row.finishedAt<=0){
   try{const memory=await db.prepare('SELECT finished_at FROM commander_experience WHERE uid=? AND id=? AND mode=?').bind(uid,id,mode).first();row.finishedAt=memory?.finished_at}catch{/* Old accounts may not have a memory row. */}
  }
  return {title:humanTitle(row.title,mode),mode,source:candidate,...(Number.isFinite(row.finishedAt)&&row.finishedAt>0?{finishedAt:row.finishedAt}:{})}
 }
 // The report may have been removed; its durable experience can still name the
 // historical event, but cannot manufacture an available report link.
 try{
  const mode=source==='reports'?'brigade':'battalion'
  const row=await db.prepare(`SELECT mode,finished_at,json_extract(payload,'$.title') AS title FROM commander_experience WHERE uid=? AND id=?${source?' AND mode=?':''} ORDER BY finished_at DESC LIMIT 1`).bind(uid,id,...(source?[mode]:[])).first()
  if(row)return {title:humanTitle(row.title,row.mode),mode:row.mode,...(Number.isFinite(row.finished_at)&&row.finished_at>0?{finishedAt:row.finished_at}:{})}
 }catch{/* Missing metadata remains explicitly absent. */}
 return undefined
}
export const appendInstitutionMessage=recordInstitutionMessage
export function championshipMessage(run:AcademyTournament,bout:TournamentBout,now:number):InstitutionMessage{
 const match=championshipTable(run).matches.find(m=>m.bout.fixture.index===bout.fixture.index)
 const blue=commanderName(bout.fixture.blue),red=commanderName(bout.fixture.red)
 const full=bout.matchRules==='objective-v1'
 const outcome=!match?'Результат требует проверки.':match.winner==='draw'?(bout.endReason==='exhausted'?'Ничья.':full?'Оба участника потерпели поражение.':'Ничья.'):`${commanderName(bout.fixture[match.winner])} победил ${match.reason==='combat'?'по условиям боя':'по учебной оценке'}.`
 const method=match?.reason==='combat'?`Поединок завершён за ${Math.floor(bout.seconds/60)}:${String(Math.floor(bout.seconds%60)).padStart(2,'0')}: ${bout.endReason==='captured'?'артиллерия захвачена':bout.endReason==='destroyed'?'артиллерия уничтожена':'достигнуто условие победы'}.`:match?.reason==='draw'?(bout.endReason==='exhausted'?'У обеих сторон исчерпаны наземные силы и пополнения, артиллерия сохранена. Каждому начислено по 0,5 очка.':full?'Оба орудия потеряны одновременно. Победное очко не присуждается.':'Поединок завершился боевой ничьей.'):`Архив коротких упражнений: за ${Math.round(bout.seconds)} секунд боевая победа не достигнута. Учебная оценка: ${blue} ${n(bout.blue.score)} / 100; ${red} ${n(bout.red.score)} / 100. Эти результаты не входят в новый чемпионат полноценных боёв.`
 const observation=`Потери: ${blue} — ${Math.round(bout.blue.losses)}, ${red} — ${Math.round(bout.red.losses)}. Артиллерия: ${blue} — ${bout.blue.gunLost?'потеряна':'сохранена'}, ${red} — ${bout.red.gunLost?'потеряна':'сохранена'}.`
 const ratings=match&&full?`Очки за бой: ${blue} — ${bout.endReason==='exhausted'?'0,5':match.winner==='blue'?1:0}; ${red} — ${bout.endReason==='exhausted'?'0,5':match.winner==='red'?1:0}. Уничтожено противников: ${blue} — ${Math.round(bout.red.losses)}; ${red} — ${Math.round(bout.blue.losses)}.`:''
 return {id:`championship-result:${run.id}:${bout.fixture.index}`,at:now,role:'assistant',presentation:'generated',text:`${blue} — ${red}. ${outcome}\n${method}\n${observation}\n${ratings}\nНедостатки каждого участника разбираются отдельно и становятся персональными заданиями. Победа в матче сама по себе не означает освоения урока.`,card:{title:`${run.matchRules==='objective-v1'?'Чемпионат':'Архив упражнений'} · матч ${bout.fixture.index+1}`,action:'academy',actionLabel:'Результаты чемпионата',section:'trials',difficulty:run.difficulty}}
}
export function verificationMessage(state:AcademyState,job:AcademyJob,verification:Verification,now:number):InstitutionMessage{
 const lesson=state.lessons.find(l=>l.id===job.lessonId),skill=lesson?lessonName(lesson.kind):'назначенный навык'
 const currentRules=verification.rulesVersion===ACADEMY_RULES&&verification.defenseRules===2
 const accepted=currentRules&&verification.accepted&&!!currentBehavior(state.commanders[job.commander].versions[job.difficulty])?.lessonIds.includes(job.lessonId)
 const explanation=verificationExplanation(verification,job.checkpoint?.rows)
 const facts=explanation.facts.filter(f=>!['Средняя прочность орудия','Средние потери войск'].includes(f.label)).map(f=>`${f.label}: ${f.before} → ${f.after}.`).join('\n')
 const modes=verification.modes?Object.entries(verification.modes).map(([mode,p])=>`${mode==='brigade'?'Под приказом комбрига':'Самостоятельный бой'}: ${p.pairs} контрольных пар; ${p.safe?'ухудшения по проверенным условиям нет':'проверка выявила ухудшение или недостаток данных'}.`).join('\n'):''
 return {id:`verification-result:${job.id}`,at:now,role:'assistant',presentation:'generated',delivery:accepted?{kind:'important',key:`learned:${job.commander}:${job.difficulty}:${currentBehavior(state.commanders[job.commander].versions[job.difficulty])?.version}`}:{kind:'internal'},text:accepted?`${commanderName(job.commander)} освоил: ${skill}.\n${facts.split('\n').slice(0,2).join('\n')}\nПроверенный приём применяется в следующих боях. Сравнение и запись отработки — в карточке.`:`${commanderName(job.commander)}: ${skill}. ${!currentRules?'Испытание проведено по прежним правилам; нужна новая проверка.':verification.accepted?'Испытание показало улучшение, но эта версия сейчас не применяется.':'Устойчивое улучшение не подтверждено. Прежнее поведение сохранено.'}\n${explanation.decision}`,card:{title:accepted?'Урок освоен':'Испытание завершено',action:'academy',actionLabel:'Посмотреть результат обучения',section:'learning',commander:job.commander,difficulty:job.difficulty,lessonId:job.lessonId}}

}
export function serviceCaseMessage(c:any,now:number,battle?:BattleCard):InstitutionMessage{
 const topic=String(c.subject?.title??c.title??'Действия командиров в завершённом бою').slice(0,180)
 const observation=String(c.subject?.consequence??c.subject?.summary??c.summary??'Материалы эпизода сохранены в карточке проверки.').slice(0,350)
 const status=c.status
 const tasks=Array.isArray(c.correctiveTasks)?c.correctiveTasks:[]
 const training=tasks.map((t:any)=>`${t.summary}: ${t.status==='verified'?'условие проверено на действующей версии и в последующих боях':t.status==='monitoring'?'испытания пройдены; проверяем применение в последующих боях':t.status==='rejected'?(t.monitoring?.state==='recurrence'?'в следующем бою отмечено повторение; задача возвращена Академии':'устойчивое улучшение не подтверждено'):t.status==='queued'?'принято Академией, результат ещё проверяется':'ожидает передачи Академии'}`).join('; ')
 const inquiry=c.commanderInquiry
 const inquiryText=inquiry?`${commanderName(inquiry.commanderId)}: ${inquiry.state==='answered'?(inquiry.source==='controller_audit'?'аудит контроллера по журналу получен':'ответ по журналу получен'):inquiry.state==='error'?'материалы пока не получены; запрос будет повторён':'запрошены пояснения и запись действий с их ограничениями'}.`:''
 const duty=tasks.find((t:any)=>t.obligation)?.obligation?.instruction
 const assessment=c.supplementalReview?.controllerAssessment??c.resolution?.controllerAssessment
 const conclusion=c.resolution?.factualConclusion
 const finding=status==='closed_no_violation'?'Нарушение не установлено.':conclusion==='order_breach_supported'?'Нарушение конкретного исполнимого приказа подтверждено записью.':conclusion==='no_violation'?'Нарушение не установлено.':'Данных недостаточно для вывода о нарушении; учебное задание не означает признания вины.'
 const text=status==='closed_training_required'?`${topic}. ${observation}\n${finding}\n${assessment?.summary??'В записи нет причин решений комбата; устанавливать их задним числом нельзя.'} ${inquiryText}\n${duty?'Условие отработки для Академии: '+duty+'\n':''}Корректирующая подготовка: ${training||'проверка действий в аналогичной ситуации'}.\nОткройте заключение: там приведены вопросы, доступные пояснения, аудит действий и результат назначения.`
  :status==='closed_no_violation'?`${topic}. Проверка завершена без установленного нарушения. ${String(c.resolution?.reason??'Основания и рассмотренные пояснения сохранены в заключении.').slice(0,500)}`
  :status==='archived_legacy'?`${topic}. Старый общий разбор помещён в архив: он не устанавливает нарушение. Новые проверки открываются по конкретному подтверждённому эпизоду.`
  :`${topic}. ${observation}\n${inquiryText}\n${c.explanations?.length?'Ваше пояснение получено. Сопоставлю его с приказами, записью эпизода и ответом комбата.':'Уточните, какой приказ действовал и почему был выбран этот манёвр. Ответ комбата запрашивается отдельно.'}\nОткройте проверку, чтобы увидеть основания и ${c.explanations?.length?'ход рассмотрения':'дать пояснение'}.`
 return {id:`service-case:${c.id}`,at:now,role:'assistant',presentation:'generated',presentationOriginals:[c.subject?.title??c.title,c.subject?.consequence??c.subject?.summary??c.summary,c.resolution?.reason??assessment?.summary].filter((value):value is string=>typeof value==='string').map(value=>value.slice(0,value===c.resolution?.reason||value===assessment?.summary?450:value===c.subject?.title||value===c.title?180:350)),auditText:text,delivery:status==='archived_legacy'?{kind:'internal'}:{kind:status?.startsWith('closed_')?'important':'decision',key:`case:${c.id}:${status}`},text:status?.startsWith('closed_')?`${topic}. ${finding} ${String(c.resolution?.reason??assessment?.summary??'').slice(0,450)}${tasks.length?' Условия исправления и доказательства — в заключении.':''}`:`${topic}. ${observation}\nУточните, какой приказ действовал и почему был выбран этот манёвр.`,reportId:c.battleId,reportSource:c.mode==='brigade'?'reports':'enemy-reports',card:{caseId:c.id,title:status?.startsWith('closed_')?'Заключение ВСП':'Проверка ВСП',battle,action:'investigations',actionLabel:status?.startsWith('closed_')?'Открыть заключение':'Открыть проверку'}}
}

/** Known automatic legacy templates are projected, never written over their source audit record. */
export async function presentInstitutionMessages(db:any,uid:string,state:AcademyState,institution:Institution,messages:InstitutionMessage[]):Promise<InstitutionMessage[]>{
 const battles=new Map<string,Promise<ResolvedBattle|undefined>>(),caseCache=new Map<string,Promise<any[]>>()
 const battle=(id:string,source?:'reports'|'enemy-reports')=>{const key=`${source}:${id}`;if(!battles.has(key))battles.set(key,readInstitutionBattle(db,uid,id,source));return battles.get(key)!}
 const cases=(id:string,source?:'reports'|'enemy-reports')=>{const key=`${source}:${id}`;if(!caseCache.has(key))caseCache.set(key,(async()=>{try{return ((await db.prepare(`SELECT payload FROM service_investigations WHERE uid=? AND battle_id=?${source?' AND mode=?':''} ORDER BY updated_at DESC LIMIT 8`).bind(uid,id,...(source?[source==='reports'?'brigade':'battalion']:[])).all()).results??[]).map((r:any)=>JSON.parse(r.payload))}catch{return []}})());return caseCache.get(key)!}
 return Promise.all(messages.map(async message=>{
  if(message.role!=='assistant')return message
  // Structured receipts are immutable event-time narratives, not live status summaries.
  if(message.card)return message.reportId&&!message.card.battle?{...message,card:{...message.card,battle:await battle(message.reportId,message.reportSource)}}:message
  const legacyStaff=institution==='staff'?message.text.match(/^Материалы боя (\S+) переданы Академии\./u):null
  const legacyService=institution==='service'?message.text.match(/^По бою (\S+) есть проверка (.+?)\. Статус: ([a-z_]+)/u):null
  const knownStaff=institution==='staff'&&(!!legacyStaff||['Разбор боя передан в Академию.','Разбор боя передан в Академию. Командиры проверят найденные недостатки в учебных встречах. Результаты проверки появятся здесь.'].includes(message.text))
  const knownService=institution==='service'&&(!!legacyService||message.id.startsWith('service-case:'))
  const reportId=message.reportId??legacyStaff?.[1]??legacyService?.[1]
  if(knownService&&reportId){
   const rows=await cases(reportId,message.reportSource),caseId=message.id.startsWith('service-case:')?message.id.slice(13):legacyService?.[2]
   const item=caseId?rows.find(c=>c.id===caseId):rows[0]
   const metadata=await battle(reportId,message.reportSource)
   if(item){
    // Project only what existed when this legacy event was written. The live
    // dossier may have acquired an inquiry, reply or conclusion much later.
    let inquiry=Number.isFinite(item.commanderInquiry?.requestedAt)&&item.commanderInquiry.requestedAt<=message.at?item.commanderInquiry:undefined
    if(inquiry&&!(Number.isFinite(inquiry.answeredAt)&&inquiry.answeredAt<=message.at))inquiry={...inquiry,state:'pending',attempts:0,
     answeredAt:undefined,response:undefined,review:undefined,error:undefined,lastAttemptAt:undefined,retryAfterAt:undefined,leaseUntil:undefined,leaseToken:undefined,
     ...(inquiry.duty?{duty:{...inquiry.duty,status:'issued',acknowledgedAt:undefined}}:{})}
    const historical={...item,status:legacyService?.[3]??'awaiting_explanation',explanations:(item.explanations??[]).filter((e:any)=>e.at<=message.at),correctiveTasks:[],commanderInquiry:inquiry,
     resolution:Number.isFinite(item.resolution?.at)&&item.resolution.at<=message.at?item.resolution:undefined,
     supplementalReview:Number.isFinite(item.supplementalReview?.at)&&item.supplementalReview.at<=message.at?item.supplementalReview:undefined}
    const projected=serviceCaseMessage(historical,message.at,metadata);return {...projected,id:message.id,at:message.at,reportSource:message.reportSource??metadata?.source??projected.reportSource}
   }
   return {...message,presentation:'generated',reportId,text:'Материалы старого уведомления сейчас недоступны. Откройте реестр: там показаны сохранённые проверки и их основания.',card:{title:'Материалы ВСП',battle:metadata,action:'investigations',actionLabel:'Открыть проверки'}} as InstitutionMessage
  }
  if(knownStaff&&reportId){
   const metadata=await battle(reportId,message.reportSource)
   const resolvedSource=message.reportSource??metadata?.source
   const lessons=state.lessons.filter(l=>l.source.type==='battle'&&l.source.id===reportId&&(!metadata?.mode||!l.source.mode||l.source.mode===metadata.mode))
   let episode:any
   try{const row=await db.prepare(`SELECT payload FROM commander_experience WHERE uid=? AND id=?${metadata?.mode?' AND mode=?':''} LIMIT 1`).bind(uid,reportId,...(metadata?.mode?[metadata.mode]:[])).first();episode=row?JSON.parse(row.payload):undefined}catch{/* A hypothesis alone cannot establish a battle fact. */}
   const details=[...new Set(lessons.map(l=>{
    const [faction,officer]=l.source.commander.split(':'),observed=episode?.sides?.[faction]?.[officer]?.pressure?.[l.kind]>0
    return `${commanderName(l.source.commander)} — ${observed?observations[l.kind]+'; ':''}проверить ${lessonName(l.kind)}`
   }))].slice(0,4)
   const text=details.length?`Выделил задачи для проверки: ${details.join('; ')}.\nМатериалы переданы Академии. Пока это рабочие гипотезы; результат будет виден после сравнения поведения до и после обучения.\nОткройте бой и укажите момент, который считаете решающим: сопоставим его с записью.`:'Разбор боя сохранён, но по доступной записи пока нельзя выделить подтверждённый учебный вывод для конкретного комбата.\nОткройте бой и укажите решающий эпизод: проверим приказ, действие и его последствия.'
   return {...message,presentation:'generated',reportId,...(resolvedSource?{reportSource:resolvedSource}:{}),text,card:{title:'Разбор Генштаба',battle:metadata,...(resolvedSource?{action:'report',actionLabel:'Открыть бой и разобрать'}:{})}} as InstitutionMessage
  }
  if(message.reportId&&!message.card?.battle)return {...message,card:{...message.card,title:message.card?.title??'Обсуждение боя',battle:await battle(message.reportId,message.reportSource)}}
  return message
 }))
}
