import {INBOX_RESET_AT} from '../shared/inbox-policy.mjs';
/** Read receipts are account-scoped client cursors, never arbitrary SQL. */
export function inboxReceipts(url){
 const raw=url.searchParams.get('receipts')??'{}';if(raw.length>24000)throw Object.assign(new Error('Слишком много отметок прочтения'),{status:400});
 let value;try{value=JSON.parse(raw)}catch{throw Object.assign(new Error('Неверные отметки прочтения'),{status:400})}
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 return Object.fromEntries(Object.entries(value).filter(([key,r])=>key.length<=100&&r&&Number.isSafeInteger(r.at)&&r.at>=0&&typeof r.id==='string'&&r.id.length<=180).slice(0,100));
}
export async function ordinaryUnread(db,uid,receipts){
 receipts=await readSyncedInboxReceipts(db,uid,receipts);
 const rows=await db.prepare(`WITH incoming AS (
 SELECT s.thread,m.id,json_extract(m.payload,'$.at') AS at FROM messenger_messages m
 JOIN messenger_sessions s ON s.uid=m.uid AND s.id=m.session
 WHERE m.uid=? AND json_extract(m.payload,'$.at')>? AND json_extract(m.payload,'$.role')='assistant'
 AND COALESCE(json_extract(m.payload,'$.system'),0)=0
 AND COALESCE(json_extract(m.payload,'$.incomplete'),0)=0
 ), unseen AS (
 SELECT i.* FROM incoming i LEFT JOIN json_each(?) r ON r.key=i.thread
 WHERE i.at>COALESCE(json_extract(r.value,'$.at'),-1)
 OR (i.at=json_extract(r.value,'$.at') AND i.id>json_extract(r.value,'$.id'))
 ) SELECT thread,COUNT(*) AS unread,MAX(at) AS lastAt,
 (SELECT id FROM unseen last WHERE last.thread=unseen.thread ORDER BY at DESC,id DESC LIMIT 1) AS lastId
 FROM unseen GROUP BY thread`).bind(uid,INBOX_RESET_AT,JSON.stringify(receipts)).all();
 return {threads:rows.results??[],receipts};
}

const receiptThread=key=>typeof key==='string'&&/^(staff|academy|service|brigade:(group|[0-8])|enemy:(battalion|brigade):(basic|tactical|adaptive|exam):(-1|[0-8]))$/.test(key);
const laterReceipt=(a,b)=>!a||b.at>a.at||b.at===a.at&&b.id>a.id;
/** Reading never advances a cursor. Local cursors remain supported for old clients. */
export async function readSyncedInboxReceipts(db,uid,local={}){
 let rows;
 try{rows=(await db.prepare('SELECT thread,at,message_id FROM messenger_read_receipts WHERE uid=?').bind(uid).all()).results??[];}
 catch(error){
  if(/no such table: (?:main\.)?messenger_read_receipts\b/i.test(String(error?.message)))return {...local};
  throw error;
 }
 const receipts={...local};
 for(const row of rows){const value={at:row.at,id:row.message_id};if(laterReceipt(receipts[row.thread],value))receipts[row.thread]=value;}
 return receipts;
}
/** One atomic monotone upsert per account/thread; an old device cannot rewind it. */
export async function saveInboxReceipts(db,uid,value,now=Date.now()){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>100)throw Object.assign(new Error('Неверные отметки прочтения'),{status:400});
 const entries=Object.entries(value);
 for(const [key,r] of entries)if(!receiptThread(key)||!r||!Number.isSafeInteger(r.at)||r.at<0||r.at>now+60000||typeof r.id!=='string'||!r.id||r.id.length>180)throw Object.assign(new Error('Неверные отметки прочтения'),{status:400});
 if(entries.length)await db.batch(entries.map(([key,r])=>db.prepare(`INSERT INTO messenger_read_receipts(uid,thread,at,message_id) VALUES(?,?,?,?)
 ON CONFLICT(uid,thread) DO UPDATE SET at=excluded.at,message_id=excluded.message_id
 WHERE excluded.at>messenger_read_receipts.at OR (excluded.at=messenger_read_receipts.at AND excluded.message_id>messenger_read_receipts.message_id)`).bind(uid,key,r.at,r.id)));
 return readSyncedInboxReceipts(db,uid);
}
