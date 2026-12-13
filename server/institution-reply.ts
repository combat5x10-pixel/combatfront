import type {AcademyState,InstitutionMessage,StoredInstitution} from '../src/game/academy/domain'

/** Resolve only within the authenticated account and the selected conversation. */
export async function readInstitutionMessage(db:any,uid:string,state:AcademyState,institution:StoredInstitution,id:unknown):Promise<InstitutionMessage>{
 if(typeof id!=='string'||!id.trim()||id.length>512)throw Object.assign(Error('Выберите исходное сообщение'),{status:400})
 let message=state.chats[institution]?.find(m=>m.id===id)
 if(!message){const row=await db.prepare('SELECT payload FROM academy_history WHERE uid=? AND kind=? AND id=?').bind(uid,`chat:${institution}`,id).first();if(row){try{message=JSON.parse(row.payload)}catch{}}}
 if(!message||message.id!==id||!['user','assistant'].includes(message.role)||typeof message.text!=='string'||!Number.isFinite(message.at))throw Object.assign(Error('Исходное сообщение не найдено в этой переписке. Выберите другое сообщение.'),{status:404})
 return message
}
