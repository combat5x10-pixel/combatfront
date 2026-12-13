import {handleAcademy} from '../server/academy'
import {INBOX_RESET_AT,playerMatchNoticeKey} from '../shared/inbox-policy.mjs'
import {appendWaitingMatchNotices} from '../server/championship-notice'
import {createTournament} from '../src/game/academy/benchmarks'
import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {readMessengerArchive} from '../server/messenger-archive.mjs'
import {institutionInbox} from '../server/institution-inbox'
import {archiveAcademyState} from '../server/academy-history.mjs'
import {emptyAcademy} from '../src/game/academy/domain'
import {recordInstitutionMessage,visibleInstitutionMessages} from '../src/game/academy/communication'
import {advanceInboxReceipt,markConversationRead,readInboxReceipts} from '../src/ui/inboxState'
function fixture(){
 const sql=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+f,'utf8'))
 const db:any={prepare(q:string){const s=sql.prepare(q);let args:any[]=[];return {bind(...a:any[]){args=a;return this},async first(){return s.get(...args)??null},async all(){return {results:s.all(...args)}},async run(){return {meta:{changes:Number(s.run(...args).changes)}}}}},async batch(st:any[]){sql.exec('BEGIN');try{const out=[];for(const s of st)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}}
 return {sql,db}
}
const url=(receipts:any={})=>new URL('https://test.local/?'+new URLSearchParams({inbox:'1',receipts:JSON.stringify(receipts)}))
test('one Academy unread total includes its own and archived General Staff/VSP replies, including compacted history beyond the 30-message preview',async()=>{
 const {sql,db}=fixture();try{
  const state=emptyAcademy();state.chats.staff=[];state.chats.service=[]
  // Archives saved before the merge: replies already delivered are never lost from the counter.
  for(const role of ['staff','service'] as const)for(let i=1;i<=240;i++)state.chats[role]!.push({id:`${role}-${i}`,at:INBOX_RESET_AT+i,role:'assistant',text:'Сохранённый ответ',delivery:{kind:'direct'}})
  for(const role of ['academy'] as const)for(let i=1;i<=240;i++)recordInstitutionMessage(state,role,{id:`${role}-${i}`,at:INBOX_RESET_AT+i,role:'assistant',text:'Сохранённый ответ',delivery:{kind:'direct'}})
  state.chats.academy.push({id:'internal',at:INBOX_RESET_AT+100,role:'assistant',text:'Промежуточное испытание',delivery:{kind:'internal'}},{id:'outgoing',at:INBOX_RESET_AT+101,role:'user',text:'Вопрос'})
  const stored=await archiveAcademyState(db,'owner',state,200)
  const before=JSON.stringify(stored),response=await institutionInbox(db,'owner',stored,url())
  assert.deepEqual(response.threads.map(t=>t.institution),['academy']);assert.equal(response.threads[0].unread,720)
  assert.deepEqual(response.threads[0].archive.map(a=>[a.institution,a.unread]),[['staff',240],['service',240]])
  assert.ok(response.threads.every(t=>t.messages.length<=30));assert.ok(stored.chats.academy.length<240,'older messages actually compacted')
  const read=await institutionInbox(db,'owner',stored,url({academy:{at:INBOX_RESET_AT+230,id:'academy-230'},staff:{at:INBOX_RESET_AT+240,id:'staff-240'}}))
  assert.deepEqual(read.threads.map(t=>[t.institution,t.unread]),[['academy',250]])
  assert.deepEqual(read.threads[0].archive.map(a=>[a.institution,a.unread,a.lastUnread.id]),[['service',240,'service-240']])
  assert.equal(JSON.stringify(stored),before)
  assert.equal((await institutionInbox(db,'other',emptyAcademy(),url())).threads.reduce((n,t)=>n+t.unread,0),0)
 }finally{sql.close()}
})
test('ordinary inbox sums brigade and enemy replies, excludes outgoing/partial/system output and scopes every query to its owner',async()=>{
 const {sql,db}=fixture();try{
  for(const [uid,session,thread] of [['owner','session-one','brigade:group'],['owner','session-two','brigade:2'],['owner','session-three','enemy:brigade:exam:4'],['other','session-four','brigade:group']]){
   sql.prepare('INSERT INTO messenger_sessions VALUES(?,?,?,?,?,?)').run(uid,session,thread,'Тема',1,50)
   for(const [id,role,extra] of [['a','assistant',{}],['b','assistant',{}],['user','user',{}],['system','assistant',{system:true}],['draft','assistant',{incomplete:true}]] as const){
    const m={id:session+'-'+id,role,text:'Текст',at:INBOX_RESET_AT+10,...extra};sql.prepare('INSERT INTO messenger_messages(uid,session,id,payload,search) VALUES(?,?,?,?,?)').run(uid,session,m.id,JSON.stringify(m),'текст')
   }
  }
  const result=await readMessengerArchive({db,uid:'owner',url:url()})
  assert.equal(result.threads.reduce((n:number,t:any)=>n+t.unread,0),6)
  const read=await readMessengerArchive({db,uid:'owner',url:url({'brigade:group':{at:INBOX_RESET_AT+10,id:'session-one-a'},'enemy:brigade:exam:4':{at:INBOX_RESET_AT+10,id:'session-three-b'}})})
  assert.deepEqual(read.threads.map((t:any)=>[t.thread,t.unread]),[['brigade:2',2],['brigade:group',1]])
  assert.equal((await readMessengerArchive({db,uid:'other',url:url()})).threads[0].unread,2)
 }finally{sql.close()}
})
test('each championship match reaches the Academy chat even directly after another important message; repeats do not duplicate it',()=>{
 const state=emptyAcademy()
 recordInstitutionMessage(state,'academy',{id:'important',at:INBOX_RESET_AT+100,role:'assistant',text:'Освоен урок',delivery:{kind:'important',key:'lesson'}})
 for(let i=0;i<3;i++)for(let retry=0;retry<2;retry++)recordInstitutionMessage(state,'academy',{id:`championship-start:season:${i}`,at:INBOX_RESET_AT+101+i,role:'assistant',text:'Новый матч',delivery:{kind:'event',key:`match:${i}`}})
 assert.equal(visibleInstitutionMessages(state,'academy',state.chats.academy).length,4)
 assert.equal(state.chats.staff,undefined);assert.equal(state.chats.service,undefined)
 state.institutionPolicies={academy:{notifications:'off'}}
 recordInstitutionMessage(state,'academy',{id:'muted-event',at:INBOX_RESET_AT+200,role:'assistant',text:'Новый матч',delivery:{kind:'event',key:'muted'}})
 assert.equal(visibleInstitutionMessages(state,'academy',state.chats.academy).length,0,'explicit notification preference is preserved')
})
test('read receipts persist per account, advance only on completed incoming messages and never regress',()=>{
 const storage=new Map<string,string>(),events:any[]=[]
 const before={storage:globalThis.localStorage,window:globalThis.window,document:globalThis.document}
 Object.assign(globalThis,{localStorage:{getItem:(k:string)=>storage.get(k),setItem:(k:string,v:string)=>storage.set(k,v)},window:{dispatchEvent:(e:any)=>events.push(e)},document:{hidden:false}})
 try{
  const messages=[{id:'a',at:INBOX_RESET_AT+10,role:'assistant'},{id:'b',at:INBOX_RESET_AT+20,role:'assistant',incomplete:true},{id:'z',at:INBOX_RESET_AT+30,role:'user'}]
  markConversationRead('owner','brigade:2',messages)
  assert.deepEqual(readInboxReceipts('owner'),{'brigade:2':{at:INBOX_RESET_AT+10,id:'a'}});assert.deepEqual(readInboxReceipts('other'),{})
  markConversationRead('owner','brigade:2',messages);assert.equal(events.length,1)
  document.hidden=true;markConversationRead('owner','brigade:2',[{id:'c',at:INBOX_RESET_AT+40,role:'assistant'}]);assert.equal(events.length,1)
  const receipt=readInboxReceipts('owner');assert.equal(advanceInboxReceipt(receipt,'brigade:2',{at:INBOX_RESET_AT+1,id:'old'}),receipt)
 }finally{Object.assign(globalThis,{localStorage:before.storage,window:before.window,document:before.document})}
})

test('global reset excludes all historical active and archived messages for every owner, including fresh devices',async()=>{
 const {sql,db}=fixture();try{
  for(const uid of ['alice','bob']){
   const state=emptyAcademy()
   for(let i=0;i<240;i++)recordInstitutionMessage(state,'academy',{id:`old-${i}`,at:INBOX_RESET_AT-240+i,role:'assistant',text:'Прежняя история',delivery:{kind:'direct'}})
   state.chats.staff=[{id:'boundary',at:INBOX_RESET_AT,role:'assistant',text:'Граница',delivery:{kind:'direct'}}]
   const stored=await archiveAcademyState(db,uid,state,INBOX_RESET_AT)
   for(const receipt of [{},{academy:{at:1,id:'stale'}}])assert.equal((await institutionInbox(db,uid,stored,url(receipt))).threads.reduce((n,t)=>n+t.unread,0),0)
   sql.prepare('INSERT INTO messenger_sessions VALUES(?,?,?,?,?,?)').run(uid,'session-old','brigade:group','История',1,2)
   for(const [id,at] of [['old',INBOX_RESET_AT-1],['boundary',INBOX_RESET_AT],['new',INBOX_RESET_AT+1]] as const){
    const m={id,at,role:'assistant',text:'Ответ'};sql.prepare('INSERT INTO messenger_messages(uid,session,id,payload,search) VALUES(?,?,?,?,?)').run(uid,'session-old',id,JSON.stringify(m),'ответ')
   }
   const ordinary=await readMessengerArchive({db,uid,url:url()});assert.equal(ordinary.threads[0].unread,1)
   assert.equal((await readMessengerArchive({db,uid,url:url({'brigade:group':{at:INBOX_RESET_AT+1,id:'new'}})})).threads.length,0)
   stored.chats.academy.push({id:'new',at:INBOX_RESET_AT+1,role:'assistant',text:'Новый ответ',delivery:{kind:'direct'}})
   assert.equal((await institutionInbox(db,uid,stored,url())).threads.find(t=>t.institution==='academy')!.unread,1)
   assert.equal((await institutionInbox(db,uid,stored,url({academy:{at:INBOX_RESET_AT+1,id:'new'}}))).threads.find(t=>t.institution==='academy')!.unread,0)
   assert.ok(Number(sql.prepare('SELECT COUNT(*) AS n FROM academy_history WHERE uid=?').get(uid)!.n)>0,'history was preserved, not deleted')
  }
 }finally{sql.close()}
})
test('waiting player match gets one new durable Academy invitation after reset, including with background work off',async()=>{
 const {sql,db}=fixture();try{
  const now=INBOX_RESET_AT+1000,state=emptyAcademy(),season=createTournament('exam',40000,4)
  state.background=false;state.tournaments=[season];season.nextMatchAt=now-1
  const oldKey=`player-match-ready:${season.id}:${season.completed}`
  recordInstitutionMessage(state,'academy',{id:oldKey,at:INBOX_RESET_AT-1,role:'assistant',text:'Старое приглашение',delivery:{kind:'event',key:oldKey}})
  const before=JSON.stringify(season)
  assert.equal(await appendWaitingMatchNotices(db,'owner',state,now),true)
  const key=playerMatchNoticeKey(season.id,season.completed),notice=state.chats.academy.find(m=>m.id===key)!
  assert.match(notice.text,/Чемпионат ждёт вашего матча/);assert.equal(notice.card?.section,'trials')
  assert.equal((await institutionInbox(db,'owner',state,url())).threads.find(t=>t.institution==='academy')!.unread,1)
  assert.equal(await appendWaitingMatchNotices(db,'owner',state,now+1),false)
  assert.equal(JSON.stringify(season),before,'notification never starts or advances the season')
  // Compaction and pruning of the dedup ledger must not deliver another copy.
  sql.prepare('INSERT INTO academy_history(uid,kind,id,created_at,archived_at,payload) VALUES(?,?,?,?,?,?)').run('owner','chat:academy',key,now,now,JSON.stringify(notice))
  state.chats.academy=[];state.communication={seen:{},lastAt:{}}
  assert.equal(await appendWaitingMatchNotices(db,'owner',state,now+2),false)
  state.tournaments=[{...season,id:'another-season'}];state.institutionPolicies={academy:{notifications:'off'}}
  assert.equal(await appendWaitingMatchNotices(db,'owner',state,now+3),false)
  state.institutionPolicies={};state.tournaments[0].status='done'
  assert.equal(await appendWaitingMatchNotices(db,'owner',state,now+4),false)
 }finally{sql.close()}
})

test('inbox API persists a waiting invitation once, then read receipts clear it without changing gameplay',async()=>{
 const {sql,db}=fixture();try{
  const now=INBOX_RESET_AT+2000,state=emptyAcademy(),season=createTournament('exam',40000,4)
  state.background=false;season.nextMatchAt=now-1;state.tournaments=[season]
  await archiveAcademyState(db,'owner',state,now-1)
  const context={db,uid:'owner',body:{},now,request:new Request(url())}
  const first:any=await handleAcademy(context)
  assert.equal(first.threads.find((t:any)=>t.institution==='academy').unread,1)
  const row:any=sql.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').get('owner'),stored=JSON.parse(row.payload)
  const key=playerMatchNoticeKey(season.id,0)
  assert.equal(stored.chats.academy.filter((m:any)=>m.id===key).length,1)
  assert.equal(stored.tournaments[0].completed,0);assert.equal(stored.background,false)
  const second:any=await handleAcademy({...context,now:now+1,request:new Request(url({academy:{at:now,id:key}}))})
  assert.equal(second.threads.find((t:any)=>t.institution==='academy').unread,0)
  assert.equal(sql.prepare('SELECT version FROM academy_accounts WHERE uid=?').get('owner')!.version,row.version,'no repeat writes on polling')
 }finally{sql.close()}
})
