import {institutionSessions,sessionOf} from './conversations'
import type {AcademyState,Institution,InstitutionMessage,StoredInstitution} from './domain'
import {institutionPreferences} from './preferences'

export type InstitutionDelivery={kind:'direct'|'important'|'decision'|'event'|'internal';key?:string}
const technical=/^(?:Проверка (?:не завершена|остановлена)|Доступный вариант не меняет поведение|Профиль измен[её]н во время испытания|Поручение сохранено, но не исполнено|Материалы боя \S+ переданы Академии|Разбор боя передан в Академию\.)/u
const automatic=/^(?:championship-(?:start|task|result):|verification-result:|assignment-(?:result|retry):|academy-(?:service-)?handoff:|staff-(?:task|battle):|maximum-curriculum:|service-(?:progress|case):)/u
export function institutionMessageVisible(state:AcademyState,role:StoredInstitution,m:InstitutionMessage):boolean{
 if(m.role==='user')return true
 if(m.delivery?.kind==='internal')return false
 if(m.delivery?.kind==='direct'||m.id.endsWith('-response'))return true
 if(technical.test(m.text))return false
 if(m.delivery?.kind==='important'||m.delivery?.kind==='decision'||m.delivery?.kind==='event')return institutionPreferences(state,role).notifications!=='off'
 // Old automated records remain in audit storage but no longer surface as chat or unread badges.
 return !automatic.test(m.id)&&!/-program-\d+$/u.test(m.id)
}
export function visibleInstitutionMessages(state:AcademyState,role:StoredInstitution,messages:InstitutionMessage[]):InstitutionMessage[]{
 return messages.filter(m=>institutionMessageVisible(state,role,m))
}
/** A whitelist at the write boundary: unclassified background output is internal.
 * The durable ledger survives chat compaction and deduplicates across services. */
export function recordInstitutionMessage(state:AcademyState,role:Institution,entry:InstitutionMessage):boolean{
 if(state.chats[role].some(m=>m.id===entry.id))return false
 const parent=entry.replyTo?.id?state.chats[role].find(m=>m.id===entry.replyTo!.id):state.chats[role].find(m=>m.id===entry.id.replace(/-response$/,'-user'))
 const message={...entry,sessionId:entry.sessionId??(parent?sessionOf(parent):institutionSessions(state,role).current),delivery:entry.delivery??{kind:entry.role==='user'?'direct':'internal'} as InstitutionDelivery}
 const delivery=message.delivery
 if(delivery.kind==='important'||delivery.kind==='decision'||delivery.kind==='event'){
  const ledger=state.communication??={seen:{},lastAt:{}},key=delivery.key??entry.id
  const limit=delivery.kind==='event'?0:delivery.kind==='decision'?3600000:21600000
  const slot=`${role}:${delivery.kind}`
  if(institutionPreferences(state,role).notifications==='off'||technical.test(message.text)||ledger.seen[key]!==undefined||entry.at-(ledger.lastAt[slot]??-Infinity)<limit)message.delivery={kind:'internal',key}
  else{ledger.seen[key]=entry.at;ledger.lastAt[slot]=entry.at;ledger.seen=Object.fromEntries(Object.entries(ledger.seen).sort((a,b)=>b[1]-a[1]).slice(0,256))}
 }
 state.chats[role].push(message);return true
}
