import {inboxReadFloor} from '../../shared/inbox-policy.mjs'
import type { Institution, InstitutionMessage } from '../game/academy/domain'

export interface InstitutionInboxEntry { institution: Institution; lastAt: number; messages: InstitutionMessage[] }
export interface InboxContact { id: string; at: number }
export interface InboxReceipt { at: number; id: string }
export type InboxReceipts = Partial<Record<string, InboxReceipt>>
export const INBOX_ACTIVITY = 'combat:inbox-activity'

export function sortInboxContacts<T extends InboxContact>(contacts: T[]): T[] {
  return contacts.map((contact, index) => ({ contact, index })).sort((a, b) =>
    (Number.isFinite(b.contact.at) ? b.contact.at : 0) - (Number.isFinite(a.contact.at) ? a.contact.at : 0) || a.index - b.index,
  ).map(({ contact }) => contact)
}

export function canPresentInboxNotice(scene: string | null, overlayOpen: boolean, hidden: boolean): boolean {
  return scene === 'lobby' && !overlayOpen && !hidden
}

export function latestUnreadInstitution(entries: InstitutionInboxEntry[], receipts: InboxReceipts): { institution: Institution; message: InstitutionMessage } | undefined {
  return entries.flatMap(entry => entry.messages.filter(message => {
    const seen = inboxReadFloor(receipts[entry.institution])
    return message.role === 'assistant' && (message.at > seen.at || message.at === seen.at && message.id > seen.id)
  }).map(message => ({ institution: entry.institution, message })))
    .sort((a, b) => b.message.at - a.message.at || (b.message.id>a.message.id?1:b.message.id<a.message.id?-1:0))[0]
}

export function advanceInboxReceipt(receipts: InboxReceipts, institution: string, message: Pick<InstitutionMessage, 'id' | 'at'>): InboxReceipts {
  const previous = receipts[institution]
  if (previous && (previous.at > message.at || previous.at === message.at && previous.id >= message.id)) return receipts
  return { ...receipts, [institution]: { at: message.at, id: message.id } }
}

const receiptKey = (owner: string) => `combat-inbox-read:${owner}`
export function readInboxReceipts(owner: string): InboxReceipts {
  try {
    const saved=JSON.parse(localStorage.getItem(receiptKey(owner))??'{}')
    if(!saved||typeof saved!=='object'||Array.isArray(saved))return {}
    return Object.fromEntries(Object.entries(saved).filter(([,r])=>{const receipt=r as InboxReceipt;return receipt&&Number.isSafeInteger(receipt.at)&&receipt.at>=0&&typeof receipt.id==='string'})) as InboxReceipts
  } catch { return {} }
}
/** Merge remote read positions without treating merely opening the list as reading. */
export function mergeInboxReceipts(owner:string,remote:InboxReceipts):InboxReceipts {
 const prior=readInboxReceipts(owner)
 let result=prior
 for(const [thread,r] of Object.entries(remote))if(r&&Number.isSafeInteger(r.at)&&r.at>=0&&typeof r.id==='string')result=advanceInboxReceipt(result,thread,r)
 if(result===prior)return prior
 try{localStorage.setItem(receiptKey(owner),JSON.stringify(result))}catch{/* Offline receipts already remain in their current store. */}
 return result
}
export function markInstitutionRead(owner: string, institution: string, message: Pick<InstitutionMessage, 'id' | 'at'>): void {
  const previous = readInboxReceipts(owner)
  const receipts = advanceInboxReceipt(previous, institution, message)
  if (receipts === previous) return
  try { localStorage.setItem(receiptKey(owner), JSON.stringify(receipts)) } catch { /* A storage failure does not prevent reading the chat. */ }
  window.dispatchEvent(new CustomEvent(INBOX_ACTIVITY, { detail: { owner, institution, thread:institution, read: message } }))
}

/** Only complete incoming messages actually displayed in a conversation are read. */
export function markConversationRead(owner:string,thread:string,messages:Array<{id:string;at:number;role?:string;who?:string;system?:boolean;incomplete?:boolean;unsent?:boolean}>):void {
 if(document.hidden)return
 const latest=messages.filter(m=>(m.role==='assistant'||m.who==='officer')&&!m.system&&!m.incomplete&&!m.unsent).sort((a,b)=>b.at-a.at||(b.id>a.id?1:b.id<a.id?-1:0))[0]
 if(!latest)return
 const previous=readInboxReceipts(owner),next=advanceInboxReceipt(previous,thread,latest)
 if(next===previous)return
 try{localStorage.setItem(receiptKey(owner),JSON.stringify(next))}catch{}
 window.dispatchEvent(new CustomEvent(INBOX_ACTIVITY,{detail:{owner,thread,read:{at:latest.at,id:latest.id}}}))
}
