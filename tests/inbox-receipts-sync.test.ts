import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {readSyncedInboxReceipts,saveInboxReceipts,ordinaryUnread} from '../server/messenger-unread.mjs'
import {readMessengerArchive} from '../server/messenger-archive.mjs'
import {INBOX_RESET_AT} from '../shared/inbox-policy.mjs'
function fixture(){
 const sql=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+f,'utf8'))
 const db:any={prepare(q:string){const stmt=sql.prepare(q);let args:any[]=[];return{bind(...a:any[]){args=a;return this},async first(){return stmt.get(...args)??null},async all(){return{results:stmt.all(...args)}},async run(){return{meta:{changes:Number(stmt.run(...args).changes)}}}}},async batch(st:any[]){sql.exec('BEGIN');try{const results=[];for(const s of st)results.push(await s.run());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}};return{sql,db}
}
test('read positions merge across devices and never rewind or leak between accounts',async()=>{
 const {sql,db}=fixture();try{
 const at=INBOX_RESET_AT+100,now=at+1000
 await saveInboxReceipts(db,'alice',{'academy':{at,id:'b'},'brigade:group':{at,id:'m'}},now)
 await saveInboxReceipts(db,'alice',{'academy':{at:at-1,id:'z'}},now)
 await saveInboxReceipts(db,'alice',{'academy':{at,id:'a'}},now)
 assert.deepEqual((await readSyncedInboxReceipts(db,'alice')).academy,{at,id:'b'})
 await saveInboxReceipts(db,'alice',{'academy':{at,id:'c'}},now)
 assert.deepEqual((await readSyncedInboxReceipts(db,'alice')).academy,{at,id:'c'})
 assert.deepEqual(await readSyncedInboxReceipts(db,'bob'),{})
 const before=sql.prepare('SELECT * FROM messenger_read_receipts').all()
 assert.deepEqual((await readSyncedInboxReceipts(db,'alice',{academy:{at:at+20,id:'offline'}})).academy,{at:at+20,id:'offline'})
 assert.deepEqual(sql.prepare('SELECT * FROM messenger_read_receipts').all(),before,'GET/local compatibility does not write')
 await assert.rejects(()=>saveInboxReceipts(db,'alice',{academy:{at:now+60001,id:'future'}},now),{status:400})
 await assert.rejects(()=>saveInboxReceipts(db,'alice',{'someone-else':{at,id:'bad'}},now),{status:400})
 }finally{sql.close()}
})
test('new device excludes remotely read messages but retains a later incoming message',async()=>{
 const {sql,db}=fixture();try{
 const at=INBOX_RESET_AT+100
 sql.prepare('INSERT INTO messenger_sessions(uid,id,thread,title,created_at,updated_at) VALUES(?,?,?,?,?,?)').run('alice','session','brigade:group','test',at,at)
 for(const [id,time] of [['read-msg',at],['new-msg',at+1]] as const)sql.prepare('INSERT INTO messenger_messages(uid,session,id,payload,search) VALUES(?,?,?,?,?)').run('alice','session',id,JSON.stringify({id,at:time,role:'assistant',text:'reply'}),'reply')
 await saveInboxReceipts(db,'alice',{'brigade:group':{at,id:'read-msg'}},at+100)
 const result=await ordinaryUnread(db,'alice',{})
 assert.equal(result.threads[0].unread,1);assert.equal(result.threads[0].lastId,'new-msg')
 assert.equal((await ordinaryUnread(db,'bob',{})).threads.length,0)
 }finally{sql.close()}
})
test('archive receipt endpoint persists explicitly and GET remains read-only',async()=>{
 const {sql,db}=fixture();try{
 const url=new URL('https://test.local/api/brigade/chat-archive?readReceipts=1')
 const input={academy:{at:INBOX_RESET_AT+100,id:'receipt'}}
 const saved=await readMessengerArchive({db,uid:'alice',url,request:new Request(url,{method:'POST'}),body:{receipts:input}})
 assert.deepEqual(saved.receipts,input)
 assert.deepEqual((await readMessengerArchive({db,uid:'alice',url,request:new Request(url)})).receipts,input)
 assert.deepEqual((await readMessengerArchive({db,uid:'bob',url,request:new Request(url)})).receipts,{})
 }finally{sql.close()}
})
