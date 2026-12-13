import {writeWithAcademyStorageRecovery,isAcademyStorageCapacityError} from './academy-storage-recovery.mjs';
import {inboxReceipts,ordinaryUnread,readSyncedInboxReceipts,saveInboxReceipts} from './messenger-unread.mjs';
// Account-owned conversations. Battle directives are stored separately.
import {encodeStoredReport,decodeStoredReport} from './report-storage.mjs';
import {readCommanderReportContext} from './commander-report-context.mjs';
const archiveFail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const archiveId=v=>typeof v==='string'&&/^[\w-]{5,140}$/.test(v);
export const validArchiveThread=v=>typeof v==='string'&&/^(brigade:(group|[0-8])|enemy:(battalion|brigade):(basic|tactical|adaptive|exam):(-1|[0-8]))$/.test(v);
const archiveSearch=s=>s.normalize('NFKC').toLocaleLowerCase('ru');
const messageSearch=m=>archiveSearch([m.text,m.officer,m.replyTo?.text,m.report?.title,m.report?.conclusion,m.report?JSON.stringify(m.report):''].filter(Boolean).join('\n').slice(0,80000));
const canonicalIntent=value=>Array.isArray(value)?value.map(canonicalIntent):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>[k,canonicalIntent(value[k])])):value;
export async function dialogueIntentHash(body){
 // New semantic fields are covered automatically. Only transport metadata is
 // excluded; changing a settings profile or situation changes the intent too.
 const keys=Object.keys(body).filter(k=>!['archive','stream','requestId'].includes(k));
 const intent=canonicalIntent(Object.fromEntries(keys.filter(k=>body[k]!==undefined).map(k=>[k,body[k]])));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(intent)))),b=>b.toString(16).padStart(2,'0')).join('');
}
function archiveInsert(db,uid,session,m){return db.prepare('INSERT INTO messenger_messages(uid,session,id,payload,search) VALUES (?,?,?,?,?) ON CONFLICT(uid,id) DO UPDATE SET payload=excluded.payload,search=excluded.search').bind(uid,session,m.id,JSON.stringify(m),messageSearch(m))}
async function packedMessage(m){return m.report?{...m,report:JSON.parse(await encodeStoredReport(m.report))}:m}
async function unpackedMessage(value){const m=typeof value==='string'?JSON.parse(value):value;return m.report?{...m,report:await decodeStoredReport(m.report)}:m}
async function packedReceipt(result){
 const packed={...result,...(result.report?{report:JSON.parse(await encodeStoredReport(result.report))}:{}),archive:{...result.archive,messages:await Promise.all(result.archive.messages.map(packedMessage))}};
 return encodeStoredReport(packed);
}
async function unpackedReceipt(value){
 const result=await decodeStoredReport(value);
 return {...result,...(result.report?{report:await decodeStoredReport(result.report)}:{}),...(result.archive?{archive:{...result.archive,messages:await Promise.all(result.archive.messages.map(unpackedMessage))}}:{})};
}
export async function readMessengerArchive({db,uid,url,request,body={}}){
 if(url.searchParams.get('readReceipts')==='1')return {receipts:request?.method==='POST'?await saveInboxReceipts(db,uid,body.receipts):await readSyncedInboxReceipts(db,uid)};
 if(request?.method==='POST')archiveFail(405,'Метод не поддерживается');
 if(url.searchParams.get('inbox')==='1')return ordinaryUnread(db,uid,inboxReceipts(url));
 if(url.searchParams.get('summary')==='1'){
  const rows=await db.prepare('SELECT thread,COUNT(*) AS sessions,MAX(updated_at) AS lastAt FROM messenger_sessions WHERE uid=? GROUP BY thread').bind(uid).all();
  return {threads:rows.results??[]};
 }
 const thread=url.searchParams.get('thread'),session=url.searchParams.get('session'),q=url.searchParams.get('q')??'';
 if(!validArchiveThread(thread)||q.length>200)archiveFail(400,'Проверьте чат или поисковый запрос');
 if(url.searchParams.has('requestId')){
  const id=url.searchParams.get('requestId');if(!archiveId(id))archiveFail(400,'Неверное сообщение');
  const turn=await db.prepare('SELECT * FROM messenger_turns WHERE uid=? AND id=? AND thread=?').bind(uid,id,thread).first();
  if(!turn)archiveFail(404,'Сообщение ещё не зарегистрировано');
  const stalled=turn.state==='pending'&&Date.now()-turn.updated_at>120000;
  return {state:stalled?'interrupted':turn.state,draft:JSON.parse(turn.draft),result:turn.result?await unpackedReceipt(turn.result):null,error:stalled?'Связь со штабом потеряна. Полученные сообщения сохранены; повторно приказ не отправлялся.':turn.error,session:turn.session,requestId:id};
 }
 if(url.searchParams.has('latest')||url.searchParams.has('resume')){
  const latest=await db.prepare('SELECT id FROM messenger_sessions WHERE uid=? AND thread=? ORDER BY updated_at DESC,id DESC LIMIT 1').bind(uid,thread).first();
  if(!latest)return {messages:[],turn:null};
  const turn=await db.prepare('SELECT id,state,updated_at FROM messenger_turns WHERE uid=? AND session=? ORDER BY updated_at DESC LIMIT 1').bind(uid,latest.id).first();
  // A fresh visit starts a new conversation. Only a response still being
  // generated resumes automatically; completed conversations stay in archive.
  if(url.searchParams.has('resume')&&(!turn||turn.state!=='pending'||Date.now()-turn.updated_at>120000))return {messages:[],turn:null};
  const next=new URL(url);next.searchParams.delete('latest');next.searchParams.delete('resume');next.searchParams.set('session',latest.id);
  const page=await readMessengerArchive({db,uid,url:next});
  return {...page,turn};
 }
 if(session){
  if(!archiveId(session))archiveFail(400,'Неверная сессия');
  const item=await db.prepare('SELECT id,title,created_at,updated_at FROM messenger_sessions WHERE uid=? AND id=? AND thread=?').bind(uid,session,thread).first();
  if(!item)archiveFail(404,'Переписка не найдена');
  const before=Number(url.searchParams.get('before')??Number.MAX_SAFE_INTEGER);
  if(!Number.isSafeInteger(before)||before<1)archiveFail(400,'Неверная страница');
  const rows=(await db.prepare(`SELECT seq,payload FROM messenger_messages WHERE uid=? AND session=? AND seq<? AND (?='' OR instr(search,?)>0) ORDER BY seq DESC LIMIT 61`).bind(uid,session,before,q,archiveSearch(q)).all()).results;
  const page=rows.slice(0,60),reportId=await readCommanderReportContext(db,uid,session,thread);return {session:item,messages:await Promise.all(page.reverse().map(r=>unpackedMessage(r.payload))),before:rows.length>60?page[0].seq:null,...(reportId!==undefined?{reportId}:{})};
 }
 const offset=Number(url.searchParams.get('offset')??0);
 if(!Number.isSafeInteger(offset)||offset<0||offset>10000000)archiveFail(400,'Неверная страница');
 const rows=(await db.prepare(`SELECT s.id,s.title,s.created_at,s.updated_at,
 (SELECT count(*) FROM messenger_messages m WHERE m.uid=s.uid AND m.session=s.id) AS count
 FROM messenger_sessions s WHERE s.uid=? AND s.thread=? AND (?='' OR EXISTS
 (SELECT 1 FROM messenger_messages m WHERE m.uid=s.uid AND m.session=s.id AND instr(m.search,?)>0))
 ORDER BY s.updated_at DESC,s.id DESC LIMIT 31 OFFSET ?`).bind(uid,thread,q,archiveSearch(q),offset).all()).results;
 return {sessions:rows.slice(0,30),next:rows.length>30?offset+30:null};
}
export async function archiveAdvisorConversation({db,uid,body,code,now,run,onDraft}){
 const thread=code==='advisor'?`brigade:${body.thread}`:`enemy:${body.mode}:${body.difficulty}:${body.officer}`;
 if(!validArchiveThread(thread)||typeof body.text!=='string'||!body.text.trim()||body.text.length>5000)archiveFail(400,'Проверьте сообщение');
 if(body.map!==undefined&&(!body.map||!Number.isInteger(body.map.district)||body.map.district< -1||body.map.district>8||!Array.isArray(body.map.strokes)||body.map.strokes.length>24||!body.map.strokes.every(s=>['defend','reserve','attack'].includes(s.kind)&&Array.isArray(s.points)&&s.points.length<=160&&s.points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1))||JSON.stringify(body.map).length>40000))archiveFail(400,'Проверьте приложенную карту');
 if(body.replyTo!==undefined&&body.replyTo!==null&&(!archiveId(body.replyTo.id)||typeof body.replyTo.text!=='string'||body.replyTo.text.length>8000||typeof body.replyTo.speaker!=='string'||body.replyTo.speaker.length>100))archiveFail(400,'Проверьте цитируемое сообщение');
 const session=body.archive?.session??crypto.randomUUID(),requestId=body.archive?.requestId??crypto.randomUUID();
 if(!archiveId(session)||!archiveId(requestId))archiveFail(400,'Неверный идентификатор переписки');
 const prior=await db.prepare('SELECT thread FROM messenger_sessions WHERE uid=? AND id=?').bind(uid,session).first();
 if(prior&&prior.thread!==thread)archiveFail(409,'Эта сессия относится к другому чату');
 const intentHash=await dialogueIntentHash(body);
 const previous=await db.prepare('SELECT thread,session,state,result,intent_hash FROM messenger_turns WHERE uid=? AND id=?').bind(uid,requestId).first();
 if(previous){
  if(previous.thread!==thread||previous.session!==session)archiveFail(409,'Идентификатор относится к другой переписке');
  const original=await db.prepare('SELECT payload FROM messenger_messages WHERE uid=? AND id=?').bind(uid,requestId).first();
  const saved=original?JSON.parse(original.payload):null;
  const legacyChanged=saved&&['text','reportId','map','replyTo'].some(k=>JSON.stringify(canonicalIntent(saved[k]))!==JSON.stringify(canonicalIntent(body[k])));
  if(!saved||(previous.intent_hash?previous.intent_hash!==intentHash:legacyChanged))archiveFail(409,'Идентификатор уже принадлежит другому сообщению или вложению');
  if(previous.state==='complete')return unpackedReceipt(previous.result);
  archiveFail(409,'Сообщение уже сохранено; восстанавливаем существующий ответ без повторной отправки.');
 }
 const duplicate=await db.prepare('SELECT id FROM messenger_messages WHERE uid=? AND id=?').bind(uid,requestId).first();
 if(duplicate)archiveFail(409,'Сообщение уже сохранено. Проверьте ответ в архиве, прежде чем отправлять повторно.');
 const message={id:requestId,role:'user',text:body.text,at:now};
 if(body.replyTo&&JSON.stringify(body.replyTo).length<=20000)message.replyTo=body.replyTo;
 if(body.map&&JSON.stringify(body.map).length<=40000)message.map=body.map;
 if(typeof body.reportId==='string'||body.reportId===null)message.reportId=body.reportId;
 // Save the player's words before waiting for the model: a closed tab cannot erase them.
 try{await writeWithAcademyStorageRecovery(db,uid,()=>db.batch([
  db.prepare('INSERT INTO messenger_sessions(uid,id,thread,title,created_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(uid,id) DO UPDATE SET updated_at=MAX(updated_at,excluded.updated_at)').bind(uid,session,thread,body.text.slice(0,120),now,now),
  archiveInsert(db,uid,session,message),
  db.prepare('INSERT INTO messenger_turns(uid,id,session,thread,state,updated_at,intent_hash) VALUES (?,?,?,?,?,?,?)').bind(uid,requestId,session,thread,'pending',Date.now(),intentHash),
 ]))}catch(error){throw Object.assign(new Error('Не удалось сохранить сообщение в архив. Текст остаётся в редакторе; попробуйте ещё раз.'),{status:503,...(isAcademyStorageCapacityError(error)?{accepted:false}:{}),cause:error});}
 let result,lastDraft=[],lastSaved=0;const savedDraft=new Map();
 const checkpoint=async(replies,force=false)=>{
  lastDraft=replies.slice(0,10).filter(r=>typeof r?.text==='string'&&typeof r?.officer==='string').map(r=>({officer:r.officer.slice(0,60),text:r.text.slice(0,8000)}));
  if(!lastDraft.length)return;
  const at=Date.now();if(!force&&at-lastSaved<700)return;
  const changed=lastDraft.map((r,i)=>({r,i,key:JSON.stringify(r)})).filter(v=>savedDraft.get(v.i)!==v.key);
  if(!changed.length)return;
  await writeWithAcademyStorageRecovery(db,uid,()=>db.batch([
   db.prepare('UPDATE messenger_turns SET draft=?,updated_at=? WHERE uid=? AND id=? AND state=?').bind(JSON.stringify(lastDraft),at,uid,requestId,'pending'),
   ...changed.map(({r,i})=>archiveInsert(db,uid,session,{id:requestId+'-reply-'+i,role:'assistant',...r,at:now+i+1,incomplete:true})),
  ]));lastSaved=at;for(const v of changed)savedDraft.set(v.i,v.key);
  // Only display a checkpoint after it is durable; discarded text cannot vanish.
  await onDraft?.(lastDraft);
 };
 try{result=await run(checkpoint)}catch(e){
  if(lastDraft.length)try{await checkpoint(lastDraft,true)}catch{}

  const failure={id:crypto.randomUUID(),role:'assistant',system:true,text:'Ответ не получен: '+(e.status?e.message:'сервис временно недоступен'),at:Date.now()};
  await db.batch([db.prepare('UPDATE messenger_turns SET state=?,error=?,updated_at=? WHERE uid=? AND id=?').bind('failed','Ответ не завершён. Полученная часть сохранена. '+(e.status?e.message:'Штаб временно не на связи.'),failure.at,uid,requestId),archiveInsert(db,uid,session,failure),db.prepare('UPDATE messenger_sessions SET updated_at=? WHERE uid=? AND id=?').bind(failure.at,uid,session)]);
  e.saved=true;throw e;
 }
 // Preserve the last words even if the atomic settings/receipt commit fails.
 // They remain explicitly unconfirmed until that transaction succeeds.
 try{await checkpoint(result.replies,true)}catch{console.error(JSON.stringify({event:'dialogue_final_checkpoint_failed',requestId}))}
 return commitArchivedDialogue({db,uid,session,requestId,body,message,result});
}

/** Settings, final text and the receipt are one D1 transaction. No half-commit. */
export async function commitArchivedDialogue({db,uid,session,requestId,body,message,result}){
 const {_write:write,...answer}=result;result=answer;
 if(write&&!['brigade_briefings','enemy_profiles'].includes(write.table))archiveFail(500,'Неизвестный тип настроек');
 const at=Date.now(),messages=[...result.replies.map((r,i)=>({id:requestId+'-reply-'+i,role:'assistant',officer:r.officer,text:r.text,at:at+i,reportId:result.report?.id??message.reportId}))];
 if(result.accepted?.length)messages.push({id:requestId+'-accepted',role:'assistant',system:true,text:'Сохранены установки: '+result.accepted.join('; ')+'. Применятся в следующих боях.',at:at+messages.length});
 if(result.rejected?.length)messages.push({id:requestId+'-rejected',role:'assistant',system:true,text:'Ответ сохранён. Предложенные изменения не применены: '+result.rejected.join('; '),at:at+messages.length});
 if(result.report){message.reportId=result.report.id;message.report=result.report;}
 const durableResult={...result,...(body.stream===true?{report:undefined}:{}),archive:{session,messages:[message,...messages]}};
 const storedMessage=await packedMessage(message),storedReceipt=await packedReceipt(durableResult);
 try{await writeWithAcademyStorageRecovery(db,uid,()=>db.batch([
  // A duplicate primary key intentionally aborts the entire batch if the
  // receipt or optimistic profile version changed. A zero-row UPDATE alone
  // would not roll back D1's other statements and could falsely accept orders.
  db.prepare(`INSERT INTO messenger_turns(uid,id,session,thread,state,updated_at)
    SELECT uid,id,session,thread,state,updated_at FROM messenger_turns
    WHERE uid=? AND id=? AND (state<>'pending'${write?` OR COALESCE((SELECT version FROM ${write.table} WHERE uid=?),0)<>?`:''})`).bind(uid,requestId,...(write?[uid,write.version]:[])),
  ...(write?[db.prepare(`INSERT INTO ${write.table}(uid,payload,version,updated_at) VALUES (?,?,?,?) ON CONFLICT(uid) DO UPDATE SET payload=excluded.payload,version=excluded.version,updated_at=excluded.updated_at`).bind(uid,JSON.stringify(write.profile),write.version+1,at)]:[]),
  db.prepare('UPDATE messenger_turns SET state=?,result=?,updated_at=? WHERE uid=? AND id=?').bind('complete',storedReceipt,at,uid,requestId),
  db.prepare('UPDATE messenger_messages SET payload=?,search=? WHERE uid=? AND id=?').bind(JSON.stringify(storedMessage),messageSearch(message),uid,requestId),
  db.prepare("DELETE FROM messenger_messages WHERE uid=? AND session=? AND substr(id,1,?)=? AND json_extract(payload,'$.incomplete')=1").bind(uid,session,(requestId+'-reply-').length,requestId+'-reply-'),
  ...messages.map(m=>archiveInsert(db,uid,session,m)),
  db.prepare('UPDATE messenger_sessions SET updated_at=? WHERE uid=? AND id=?').bind(at,uid,session),
 ]))}catch{
  const receipt=await db.prepare('SELECT state,result FROM messenger_turns WHERE uid=? AND id=?').bind(uid,requestId).first();
  if(receipt?.state==='complete')return unpackedReceipt(receipt.result);
  if(write){
   const current=await db.prepare(`SELECT payload,version FROM ${write.table} WHERE uid=?`).bind(uid).first();
   if((current?.version??0)!==write.version){
    return commitArchivedDialogue({db,uid,session,requestId,body,message,result:{...result,accepted:[],rejected:[...(result.rejected??[]),'Пока штаб отвечал, установки изменились в другой вкладке. Новые настройки сохранены; этот ответ их не перезаписал.'],profile:{...result.profile,...(current?JSON.parse(current.payload):{})},version:current?.version??0}});
   }
  }
  throw Object.assign(new Error('Не удалось завершить сохранение. Полученные сообщения остаются в архиве; приказ не подтверждён.'),{status:503,saved:true});
 }
 return durableResult;
}
