import {parseInstitutionSettings,readInstitutionSettings,applyInstitutionSettings} from '../src/game/academy/preferences'
import {visibleInstitutionMessages} from '../src/game/academy/communication'
import {emptyAcademy,operationalAcademy,ACADEMY_RULES,type Institution} from '../src/game/academy/domain'
import {institutionReply} from '../src/game/academy/replies'
if(!['terminal.local','127.0.0.1','localhost'].includes(location.hostname))throw Error('Local QA only')
const state=emptyAcademy(),original={id:'archived-original',at:Date.now()-86400000,role:'assistant' as const,text:'В прежнем испытании Лис потерял разведчика. Манёвр не принят.',card:{title:'Предыдущее испытание'}}
for(const role of ['academy','staff','service'] as const)state.chats[role]=[{id:'first-'+role,at:Date.now()-10000,role:'assistant',text:'В этом испытании разведчик сохранился. Прорыв подтверждён.',card:{title:'Результат проверки'}},{id:'staff-task:'+role,at:Date.now()-5000,role:'assistant',text:'Начата следующая проверка. Она относится к другому манёвру.'},{id:'quoted-'+role,at:Date.now()-1000,role:'user',text:'Уточните прежнее испытание.',replyTo:institutionReply(original,role)}]
if(new URLSearchParams(location.search).has('digest'))state.chats.academy.push({
 id:'qa-digest',at:Date.now(),role:'assistant',delivery:{kind:'event'},
 text:'Учебный пример. Матч 13 · Вектор — Клин. На 2:18 Вектор уступал на 20 бойцов. На 4:09 он захватил орудие противника.',
 card:{title:'Дайджест чемпионата',action:'academy',section:'trials',actionLabel:'Открыть чемпионат',digestClips:[{battleId:'qa-season:12',title:'Матч 13 · Вектор — Клин',seconds:138}]}
})
const result=()=>{const copy=structuredClone(state);for(const role of ['academy','staff','service'] as const)copy.chats[role]=visibleInstitutionMessages(state,role,copy.chats[role]);return {state:copy,operational:operationalAcademy(state),rulesVersion:ACADEMY_RULES}}
export const loadAcademy=async()=>result()
export const continueAcademyWork=loadAcademy
export const loadAcademyWorkStatus=async()=>({hasWork:false})
export const battleAcademy=async()=>operationalAcademy(state)
export const loadAcademyVisual=async()=>({chunks:[]})
export const cachedAcademy=()=>operationalAcademy(state)
export const loadInstitutionMessage=async()=>structuredClone(original)
export const loadAcademyHistory=async()=>({entries:[],next:null})
export async function academyAction(role:Institution,action:string,details:any,id:string){
 const settings=action==='configure'?readInstitutionSettings(details.settings??{enabled:details.enabled},details.scope??'current'):parseInstitutionSettings(details.text)
 if(settings){const text=applyInstitutionSettings(state,role,settings,Date.now());if(action==='chat')state.chats[role].push({id:id+'-user',at:Date.now(),role:'user',text:details.text});if(action==='chat')state.chats[role].push({id:id+'-response',at:Date.now(),role:'assistant',text,delivery:{kind:'direct'}});state.actions.push({id,at:Date.now(),institution:role,type:action,status:'executed',detail:action==='configure'?'Настройки сохранены.':text});state.version++;return result()}
 if(action!=='chat')throw Error('В локальном стенде проверяются только сообщения и настройки')
 const source=details.replyToId?state.chats[role].find(m=>m.id===details.replyToId)??original:undefined
 const user={id:id+'-user',at:Date.now(),role:'user' as const,text:details.text,...(source?{replyTo:institutionReply(source,role)}:{})}
 state.chats[role].push(user,{id:id+'-response',at:Date.now()+1,role:'assistant',text:'Тестовый ответ относится к выбранной цитате. Внешняя модель не вызывалась.',replyTo:institutionReply(user,role)})
 state.actions.push({id,at:Date.now(),institution:role,type:'chat',status:'executed',detail:'Сохранено на локальном стенде'});state.version++
 return result()
}
export async function listAcademyArchive(){
 return {items:[{id:'qa-season:12',source:'championship',title:'Матч 13 · Вектор — Клин (пример)',mode:'battalion',finishedAt:Date.now()}],next:null}
}
