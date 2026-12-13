import type {AcademyState,Institution} from './domain'

export interface InstitutionPreferences {enabled:boolean;notifications:'important'|'off';responseStyle:'brief'|'detailed';instructions:string}
export interface InstitutionSettingsChange {scope:'current'|'all';settings:Partial<InstitutionPreferences>&{trainingAuthority?:'all'|'respect_orders';background?:boolean}}
export const institutionPreferences=(state:AcademyState,role:Institution):InstitutionPreferences=>({enabled:true,notifications:'important',responseStyle:'brief',instructions:'',...state.institutionPolicies?.[role]})
/** Delegation affects numeric behaviour settings, never victory conditions or proof requirements. */
export const academyTrainingAuthority=(state:AcademyState)=>state.trainingAuthority??'all'
export function readInstitutionSettings(input:unknown,scope:unknown='current'):InstitutionSettingsChange{
 const fail=()=>{throw Object.assign(Error('Проверьте настройки общения и самостоятельной работы.'),{status:400})}
 if(!input||typeof input!=='object'||Array.isArray(input)||!['current','all'].includes(String(scope)))return fail()
 const settings:InstitutionSettingsChange['settings']={}
 for(const [key,value] of Object.entries(input)){
  if(value===null)continue
  if(key==='enabled'||key==='background'){if(typeof value!=='boolean')return fail();settings[key]=value}
  else if(key==='notifications'){if(value!=='important'&&value!=='off')return fail();settings.notifications=value}
  else if(key==='responseStyle'){if(value!=='brief'&&value!=='detailed')return fail();settings.responseStyle=value}
  else if(key==='trainingAuthority'){if(value!=='all'&&value!=='respect_orders')return fail();settings.trainingAuthority=value}
  else if(key==='instructions'){if(typeof value!=='string'||value.length>1200)return fail();settings.instructions=value.trim()}
  else return fail()
 }
 if(!Object.keys(settings).length)return fail()
 return {scope:scope as 'all'|'current',settings}
}
/** Common orders must work without a model, budget or an interpretation round trip. */
export function parseInstitutionSettings(text:unknown):InstitutionSettingsChange|undefined{
 if(typeof text!=='string')return
 const t=text.toLowerCase().replace(/ё/g,'е').replace(/«[^»]*»|"[^"]*"/gu,''),settings:InstitutionSettingsChange['settings']={}
 if(/(?:что\s+(?:если|будет)|представь|гипотетич|как\s+(?:отключить|включить|изменить)|можно\s+ли|почему|объясни)/u.test(t)&&!/(?:приказываю|отныне|сделай|разрешаю|запрещаю|перестань|прекрати)/u.test(t))return
 const notificationTopic=/(?:сообщени|уведомлени|рассыл|спам|пиши|писать|пишите|сообщать|сообщай|докладывай|отвечай|ответы)/u.test(t)
 const onlyReplies=/(?:только|лишь|исключительно)[^.!?]{0,40}(?:на\s+мо[йиюе]|по\s+моему|когда\s+я|по\s+запросу)|без\s+моего\s+запроса/u.test(t)
 const quiet=/(?:замолчи|молчи|не\s+пиши|не\s+пишите|не\s+присылай|не\s+отправляй|перестань\s+(?:писать|присылать)|отключи[^.!?]{0,30}уведомлен|выключи[^.!?]{0,30}уведомлен)/u.test(t)
 const important=/(?:только|лишь|исключительно)[^.!?]{0,25}(?:важн|существ|по\s+делу)|по\s+делу\s+и\s+по\s+существу|(?:прекрат|перестан|запре|убер|не\s+(?:шли|пиши|присылай|отправляй))[^.!?]{0,90}(?:спам|бессодерж|формальн|техническ)/u.test(t)
 if(notificationTopic||quiet){if(onlyReplies)settings.notifications='off';else if(important)settings.notifications='important';else if(quiet)settings.notifications='off';else if(/(?:включи|возобнови|разрешаю)[^.!?]{0,35}(?:уведомлен|сообщени|рассыл)/u.test(t))settings.notifications='important'}
 if(/(?:отвечай|пиши|говори|сообщай)[^.!?]{0,25}(?:кратко|коротко|лаконично)|без\s+воды/u.test(t))settings.responseStyle='brief'
 if(/(?:отвечай|пиши|объясняй)[^.!?]{0,25}(?:подробно|развернуто)/u.test(t))settings.responseStyle='detailed'
 if(/(?:разрешаю|позволяю|разреши|даю|дай|делегирую|можешь)[^.!?]{0,100}(?:менять|изменять|настройки|полномочия|права)|(?:сними|снять)[^.!?]{0,40}(?:блокировк|ограничени)[^.!?]{0,30}настро/u.test(t)&&!/(?:не\s+разрешаю|не\s+позволяю|не\s+давай)/u.test(t))settings.trainingAuthority='all'
 if(/(?:запрещаю|не\s+меняй|не\s+менять|сохраняй|зафиксируй|не\s+разрешаю)[^.!?]{0,70}(?:настройк|мои\s+приказ)|(?:отзываю|отмени)[^.!?]{0,35}(?:разрешени|полномочи)/u.test(t))settings.trainingAuthority='respect_orders'
 if(/(?:останови|приостанови|выключи|отключи)[^.!?]{0,35}(?:работу|обучение|подготовку|самостоятельн|проверк|разбор)/u.test(t))settings.enabled=false
 if(/(?:продолжай|продолжи|возобнови|включи)[^.!?]{0,35}(?:работу|работать|обучение|подготовку|самостоятельн|проверк|разбор)/u.test(t))settings.enabled=true
 if(!Object.keys(settings).length)return
 return {scope:/(?:всем\s+службам|все\s+службы|для\s+всех\s+служб|во\s+всех\s+чатах|всех\s+институци)/u.test(t)?'all':'current',settings}
}
export function applyInstitutionSettings(state:AcademyState,role:Institution,change:InstitutionSettingsChange,now:number):string{
 const {trainingAuthority,background,...patch}=change.settings,roles:Institution[]=change.scope==='all'?['staff','academy','service']:[role]
 state.institutionPolicies??={}
 for(const target of Object.keys(patch).length?roles:[])state.institutionPolicies[target]={...institutionPreferences(state,target),...patch}
 const previous=state.trainingAuthority
 if(trainingAuthority){state.trainingAuthority=trainingAuthority
  // Reconsider blocked attempts once after delegation; leave evidence and completed trials intact.
  if(trainingAuthority==='all'&&previous!==trainingAuthority)for(const job of state.jobs)if(state.jobs.filter(j=>['pending','running'].includes(j.state)).length<200&&job.state==='failed'&&!job.checkpoint&&/настройки.*закреплены|явными приказами/u.test(job.error??'')){job.state='pending';job.at=now;job.leaseUntil=0;delete job.error;delete job.finishedAt}
 }
 if(background!==undefined)state.background=background
 const parts:string[]=[]
 if(patch.notifications)parts.push(patch.notifications==='off'?'Буду отвечать только на ваши вопросы.':'Буду писать только о существенных результатах и решениях, которые нужны от вас.')
 if(patch.responseStyle)parts.push(patch.responseStyle==='brief'?'Отвечаю кратко.':'По вашим вопросам буду давать подробный разбор.')
 if(patch.instructions!==undefined)parts.push(patch.instructions?'Пожелания к общению сохранены.':'Пожелания к общению сброшены.')
 if(patch.enabled!==undefined)parts.push(patch.enabled?'Самостоятельная работа включена.':'Самостоятельная работа приостановлена; результаты сохранены.')
 if(trainingAuthority)parts.push(trainingAuthority==='all'?'Академии разрешено менять все настройки поведения комбатов. В бой попадут изменения, прошедшие испытания.':'Академия будет сохранять настройки, закреплённые вашими приказами.')
 if(background!==undefined)parts.push(background?'Фоновая подготовка включена.':'Фоновая подготовка приостановлена.')
 return (change.scope==='all'?'Для всех трёх служб: ':'')+parts.join(' ')
}
