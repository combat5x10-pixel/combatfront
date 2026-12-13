import type {InstitutionMessage,InstitutionAction,StoredInstitution} from '../game/academy/domain'

interface HistoryEntry {kind:string;payload:Record<string,unknown>}

function validMessage(value:unknown):value is InstitutionMessage{
 if(!value||typeof value!=='object')return false
 const m=value as Partial<InstitutionMessage>
 return typeof m.id==='string'&&!!m.id&&typeof m.at==='number'&&Number.isFinite(m.at)&&(m.role==='user'||m.role==='assistant')&&typeof m.text==='string'
}

/** Live snapshots and descending archive pages can overlap during compaction. */
export function mergeInstitutionMessages(current:InstitutionMessage[],incoming:unknown[]):InstitutionMessage[]{
 const byId=new Map<string,InstitutionMessage>()
 for(const item of [...current,...incoming])if(validMessage(item))byId.set(item.id,{...item})
 return [...byId.values()].sort((a,b)=>a.at-b.at||(a.role===b.role?0:a.role==='user'?-1:1)||a.id.localeCompare(b.id))
}

export function institutionHistoryMessages(role:StoredInstitution,entries:HistoryEntry[]):InstitutionMessage[]{
 return mergeInstitutionMessages([],entries.filter(entry=>entry.kind===`chat:${role}`).map(entry=>entry.payload))
}

export type SubmissionReceipt='unknown'|'pending'|'answered'|'rejected'|'saved'
/** Match server receipt IDs, never a coincidentally identical message text. */
export function institutionSubmissionReceipt(id:string,messages:InstitutionMessage[],actions:InstitutionAction[]):SubmissionReceipt{
 const action=actions.find(item=>item.id===id)
 if(action?.status==='rejected')return 'rejected'
 if(messages.some(item=>item.id===`${id}-response`&&item.role==='assistant'))return 'answered'
 if(action?.status==='pending')return 'pending'
 if(action?.status==='executed'||messages.some(item=>item.id===`${id}-user`&&item.role==='user'))return 'saved'
 return 'unknown'
}
