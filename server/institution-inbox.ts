import {inboxReadFloor} from '../shared/inbox-policy.mjs'
import type {AcademyState,Institution,InstitutionMessage} from '../src/game/academy/domain'
import {visibleInstitutionMessages} from '../src/game/academy/communication'
import {presentInstitutionMessages} from './institution-messages'
import {inboxReceipts,readSyncedInboxReceipts} from './messenger-unread.mjs'

/** Count unread active AND archived messages. Never hydrate battle recordings,
 * training evidence, commander baselines or AI settings just to paint a badge. */
export async function institutionInbox(db:any,uid:string,state:AcademyState,url:URL){
 const receipts=await readSyncedInboxReceipts(db,uid,inboxReceipts(url)),threads=[]
 for(const institution of ['staff','academy','service'] as Institution[]){
  const receipt=inboxReadFloor(receipts[institution])
  const active=visibleInstitutionMessages(state,institution,state.chats[institution]).filter(m=>!/^championship-(start|result):/.test(m.id))
  const rows=(await db.prepare(`SELECT id,json_extract(payload,'$.at') AS at,
   json_extract(payload,'$.text') AS text,json_extract(payload,'$.delivery') AS delivery
   FROM academy_history WHERE uid=? AND kind=? AND json_extract(payload,'$.role')='assistant'
   AND (json_extract(payload,'$.at')>? OR (json_extract(payload,'$.at')=? AND id>?))
   AND COALESCE(json_extract(payload,'$.delivery.kind'),'')<>'internal'`).bind(uid,'chat:'+institution,receipt.at,receipt.at,receipt.id).all()).results??[]
  const archived:InstitutionMessage[]=rows.map((r:any)=>({id:r.id,at:r.at,text:r.text,role:'assistant',...(r.delivery?{delivery:JSON.parse(r.delivery)}:{})}))
  const unique=new Map([...visibleInstitutionMessages(state,institution,archived),...active].map(m=>[m.id,m]))
  const unread=[...unique.values()].filter(m=>m.role==='assistant'&&!/^championship-(start|result):/.test(m.id)&&(m.at>receipt.at||m.at===receipt.at&&m.id>receipt.id)).sort((a,b)=>b.at-a.at||(b.id>a.id?1:b.id<a.id?-1:0))
  const latest=unread[0]
  threads.push({institution,lastAt:Math.max(0,...active.map(m=>m.at)),unread:unread.length,lastUnread:latest?{at:latest.at,id:latest.id}:undefined,
   messages:await presentInstitutionMessages(db,uid,state,institution,active.slice(-30))})
 }
 return {threads}
}
