import {inboxReadFloor} from '../shared/inbox-policy.mjs'
import {LEGACY_INSTITUTIONS,type AcademyState,type InstitutionMessage,type StoredInstitution} from '../src/game/academy/domain'
import {visibleInstitutionMessages} from '../src/game/academy/communication'
import {presentInstitutionMessages} from './institution-messages'
import {inboxReceipts,readSyncedInboxReceipts} from './messenger-unread.mjs'

type Receipt={at:number;id:string}
const notice=(m:{id:string})=>/^championship-(start|result):/.test(m.id)

/** Unread saved replies of one stored conversation, active and archived. */
async function unreadMessages(db:any,uid:string,state:AcademyState,role:StoredInstitution,receipt:Receipt,active:InstitutionMessage[]){
 const rows=(await db.prepare(`SELECT id,json_extract(payload,'$.at') AS at,
  json_extract(payload,'$.text') AS text,json_extract(payload,'$.delivery') AS delivery
  FROM academy_history WHERE uid=? AND kind=? AND json_extract(payload,'$.role')='assistant'
  AND (json_extract(payload,'$.at')>? OR (json_extract(payload,'$.at')=? AND id>?))
  AND COALESCE(json_extract(payload,'$.delivery.kind'),'')<>'internal'`).bind(uid,'chat:'+role,receipt.at,receipt.at,receipt.id).all()).results??[]
 const archived:InstitutionMessage[]=rows.map((r:any)=>({id:r.id,at:r.at,text:r.text,role:'assistant',...(r.delivery?{delivery:JSON.parse(r.delivery)}:{})}))
 const unique=new Map([...visibleInstitutionMessages(state,role,archived),...active].map(m=>[m.id,m]))
 return [...unique.values()].filter(m=>m.role==='assistant'&&!notice(m)&&(m.at>receipt.at||m.at===receipt.at&&m.id>receipt.id)).sort((a,b)=>b.at-a.at||(b.id>a.id?1:b.id<a.id?-1:0))
}

/** One contact: the Academy. Unread replies still saved in the retired General
 * Staff and Military Police archives stay in its counter until that archive is
 * read, so no unread message is lost by the merge. Never hydrate battle
 * recordings, training evidence, commander baselines or AI settings. */
export async function institutionInbox(db:any,uid:string,state:AcademyState,url:URL){
 const receipts=await readSyncedInboxReceipts(db,uid,inboxReceipts(url))
 const active=visibleInstitutionMessages(state,'academy',state.chats.academy).filter(m=>!notice(m))
 const unread=await unreadMessages(db,uid,state,'academy',inboxReadFloor(receipts.academy),active)
 const archive=[]
 for(const role of LEGACY_INSTITUTIONS){
  const saved=visibleInstitutionMessages(state,role,state.chats[role]??[]).filter(m=>!notice(m))
  const pending=await unreadMessages(db,uid,state,role,inboxReadFloor(receipts[role]),saved)
  if(pending.length)archive.push({institution:role,unread:pending.length,lastUnread:{at:pending[0].at,id:pending[0].id}})
 }
 const latest=unread[0]
 return {threads:[{institution:'academy' as const,lastAt:Math.max(0,...active.map(m=>m.at)),
  unread:unread.length+archive.reduce((sum,item)=>sum+item.unread,0),
  lastUnread:latest?{at:latest.at,id:latest.id}:undefined,archive,
  messages:await presentInstitutionMessages(db,uid,state,'academy',active.slice(-30))}]}
}
