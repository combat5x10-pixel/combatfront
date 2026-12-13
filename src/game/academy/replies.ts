import {INSTITUTIONS,type Institution,type InstitutionMessage,type InstitutionReply} from './domain'

/** A bounded, non-recursive snapshot survives movement of the original to history. */
export function institutionReply(message:InstitutionMessage,institution:Institution):InstitutionReply{
 return {id:message.id,at:message.at,speaker:message.role==='user'?'Вы':INSTITUTIONS[institution].name,text:message.text.slice(0,8000),
  ...(message.archiveBattle?{archiveBattle:{...message.archiveBattle}}:{}),...(message.reportId?{reportId:message.reportId,reportSource:message.reportSource}:{}),...(message.card?{card:structuredClone(message.card)}:{})}
}
