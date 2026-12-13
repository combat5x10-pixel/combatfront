import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {archiveAdvisorConversation,readMessengerArchive} from '../server/messenger-archive.mjs'
import {ChatReportContexts} from '../src/ui/chatReportContext'
import {sendDialogue} from '../src/game/durableDialogue'
import type {StaffReport} from '../src/game/brigade/reports'

const report=(id:string):StaffReport=>({id,title:`Разбор ${id}`,count:9,side:'blue',finishedAt:1000,durationSeconds:320,conclusion:'Сохранённый бой',notes:[],events:[],insights:[]} as unknown as StaffReport)
const channels=[
 {key:'group',thread:'brigade:group',code:'advisor',body:{thread:'group'}},
 {key:'0',thread:'brigade:0',code:'advisor',body:{thread:'0'}},
 {key:'brigade:exam:0',thread:'enemy:brigade:exam:0',code:'enemy-chat',body:{mode:'brigade',difficulty:'exam',officer:0}},
]
type Channel=typeof channels[number]

function archiveFixture(){
 const sql=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+file,'utf8'))
 const statement=(query:string,values:any[]=[]):any=>({bind(...args:any[]){return statement(query,args)},async first(){return sql.prepare(query).get(...values)??null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){return {meta:{changes:Number(sql.prepare(query).run(...values).changes)}}}})
 const db={prepare:statement,async batch(statements:any[]){sql.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());sql.exec('COMMIT');return result}catch(error){sql.exec('ROLLBACK');throw error}}}
 let at=1000
 const save=(channel:Channel,session:string,body:Record<string,unknown>={},attached?:StaffReport|null)=>archiveAdvisorConversation({db,uid:'owner',code:channel.code,now:++at,body:{...channel.body,text:'Разберите этот бой',archive:{session,requestId:crypto.randomUUID()},...body},run:async()=>({replies:[{officer:'Верес',text:'Сохранённый ответ.'}],accepted:[],profile:{},version:0,...(attached?{report:attached}:{})})})
 const read=(channel:Channel,query:Record<string,string>={latest:'1'},uid='owner')=>readMessengerArchive({db,uid,url:new URL('https://fixture.test/?'+new URLSearchParams({thread:channel.thread,...query}))})
 return {db,save,read,close:()=>sql.close()}
}

test('reopening group, personal and enemy chats restores the archived report into the next real dialogue payload',async()=>{
 const f=archiveFixture()
 try{for(const channel of channels){
  const attached=report('RF6Y'),session=`saved-${channel.key.replace(/:/g,'-')}`
  await f.save(channel,session,{reportId:attached.id},attached)
  // Closing the UI discards its memory. A fresh instance must use the archive,
  // not a report object retained by the test from the previous opening.
  const reopened=new ChatReportContexts(),page=await f.read(channel)
  const selected=reopened.restore(channel.key,page.session.id,page.messages,{reportId:page.reportId})
  let reads=0
  const ready=await reopened.resolve(channel.key,async()=>{reads++;throw new Error('snapshot already archived')},selected)
  assert.equal(ready.reportId,'RF6Y',channel.thread);assert.deepEqual(ready.report,attached);assert.equal(reads,0)
  let sentBody:any
  const answer=await sendDialogue<any>(channel.code,{...channel.body,text:'А теперь проверь приказы на фланге.',reportId:ready.reportId,archive:{session:ready.session,requestId:crypto.randomUUID()}},()=>{},()=>{},async(path,body)=>{
   assert.equal(path,channel.code);sentBody=body
   return archiveAdvisorConversation({db:f.db,uid:'owner',code:channel.code,now:2000,body,run:async()=>({replies:[{officer:'Верес',text:'Проверяю тот же бой.'}],accepted:[],profile:{},version:0,report:ready.report})})
  })
  assert.equal(sentBody.reportId,'RF6Y');assert.equal(sentBody.archive.session,session)
  assert.equal(answer.archive.messages[0].reportId,'RF6Y')
  const closedAgain=new ChatReportContexts(),savedAgain=await f.read(channel)
  assert.equal(closedAgain.restore(channel.key,savedAgain.session.id,savedAgain.messages,{reportId:savedAgain.reportId}).reportId,'RF6Y')
 }}finally{f.close()}
})

test('a report older than the sixty-message page is restored by the saved session reference',async()=>{
 const f=archiveFixture(),channel=channels[0],attached=report('2K73'),session='long-discussion'
 try{
  await f.save(channel,session,{reportId:attached.id},attached)
  // Reproduce historical messages created by the broken client, which sent no
  // reportId after reopening. None of the visible page has a report snapshot.
  for(let i=0;i<35;i++)await f.save(channel,session,{text:`Продолжение ${i}`})
  const page=await f.read(channel)
  assert.equal(page.messages.length,60);assert.ok(page.before)
  assert.ok(page.messages.every((message:any)=>!message.report))
  assert.equal(page.reportId,'2K73','session evidence must be independent of the visible message page')
  const contexts=new ChatReportContexts(),snapshot=contexts.restore(channel.key,page.session.id,page.messages,{reportId:page.reportId}),reads:string[]=[]
  assert.equal(snapshot.report,null)
  const ready=await contexts.resolve(channel.key,async id=>{reads.push(id);return attached})
  assert.deepEqual(reads,['2K73']);assert.equal(ready.report?.id,'2K73');assert.equal(contexts.get(channel.key),ready)
 }finally{f.close()}
})

test('another officer and a new conversation do not inherit the previous report; explicit removal survives reopening',async()=>{
 const f=archiveFixture(),group=channels[0],personal=channels[1],attached=report('RF6Y')
 try{
  await f.save(group,'old-group',{reportId:attached.id},attached)
  await f.save(personal,'unrelated-personal',{text:'Общий вопрос о резервах'})
  const contexts=new ChatReportContexts(),groupPage=await f.read(group),personalPage=await f.read(personal)
  contexts.restore(group.key,groupPage.session.id,groupPage.messages,{reportId:groupPage.reportId})
  const other=contexts.restore(personal.key,personalPage.session.id,personalPage.messages,{reportId:personalPage.reportId})
  assert.equal(other.report,null);assert.equal(typeof other.reportId==='string',false)
  assert.equal(contexts.get(group.key).reportId,'RF6Y')
  const newChat=contexts.reset(group.key,'new-group')
  assert.equal(newChat.reportId,null);assert.equal(newChat.report,null)
  await f.save(group,'new-group',{reportId:newChat.reportId,text:'Начнём новую тему'})
  const fresh=new ChatReportContexts(),newPage=await f.read(group)
  const restored=fresh.restore(group.key,newPage.session.id,newPage.messages,{reportId:newPage.reportId})
  assert.equal(restored.session,'new-group');assert.equal(restored.reportId,null)
  // Clear inside the old discussion too; its old attachment must remain in
  // historical messages without becoming the active attachment again.
  await f.save(group,'old-group',{reportId:null,text:'Убираю бой из текущего обсуждения'})
  const clearPage=await f.read(group,{session:'old-group'}),afterClear=new ChatReportContexts()
  assert.ok(clearPage.messages.some((message:any)=>message.report?.id==='RF6Y'),'history is preserved')
  assert.equal(afterClear.restore(group.key,clearPage.session.id,clearPage.messages,{reportId:clearPage.reportId}).reportId,null)
 }finally{f.close()}
})

test('late archive restoration cannot overwrite a new selection, explicit clear or a new conversation',()=>{
 const original=report('RF6Y'),replacement=report('2K73'),messages=[{role:'user',reportId:original.id,report:original}]
 for(const action of ['select','clear','new'] as const){
  const contexts=new ChatReportContexts(),pendingRestore=contexts.get('group')
  const expected=action==='select'?contexts.select('group',replacement,'current-session'):action==='clear'?contexts.select('group',null,'current-session'):contexts.reset('group','new-session')
  assert.equal(contexts.restore('group','obsolete-session',messages,{expected:pendingRestore,reportId:original.id}),expected)
  assert.equal(contexts.get('group'),expected)
  assert.equal(contexts.get('group').reportId,action==='select'?'2K73':null)
 }
})

test('delayed report hydration and reply completion cannot overwrite a different selection or thread',async()=>{
 const contexts=new ChatReportContexts(),older=report('RF6Y'),newer=report('2K73')
 const expected=contexts.restore('group','saved-session',[],{reportId:older.id})
 let finish!:(report:StaffReport)=>void
 const reading=contexts.resolve('group',()=>new Promise(resolve=>{finish=resolve}),expected)
 contexts.select('0',report('OTHER'),'personal-session')
 const selected=contexts.select('group',newer,'saved-session')
 finish(older);const captured=await reading
 assert.equal(captured.reportId,'RF6Y','a captured send still has its own source')
 assert.equal(contexts.get('group'),selected,'late lookup must not change the visible report')
 assert.equal(contexts.commit('group',expected,older),selected,'late reply must not change the visible report')
 assert.equal(contexts.get('0').reportId,'OTHER')
 await assert.rejects(contexts.resolve('missing',async()=>newer,contexts.restore('missing','missing-session',[],{reportId:'WRONG'})),/не соответствует/)
})

test('removing a report before sending survives closing the chat and remains scoped to its owner, thread and session',()=>{
 const values=new Map<string,string>(),storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value)},removeItem:(key:string)=>{values.delete(key)}}
 const attached=report('RF6Y'),messages=[{role:'user',reportId:attached.id,report:attached}]
 const first=new ChatReportContexts('owner',storage)
 first.restore('group','saved-session',messages,{reportId:'RF6Y'})
 first.select('group',null)
 const reopened=new ChatReportContexts('owner',storage)
 assert.equal(reopened.restore('group','saved-session',messages,{reportId:'RF6Y'}).reportId,null,'no server turn is needed to remember the explicit clear on this device')
 assert.equal(new ChatReportContexts('other-owner',storage).restore('group','saved-session',messages,{reportId:'RF6Y'}).reportId,'RF6Y')
 assert.equal(new ChatReportContexts('owner',storage).restore('0','saved-session',messages,{reportId:'RF6Y'}).reportId,'RF6Y')
 assert.equal(new ChatReportContexts('owner',storage).restore('group','different-session',messages,{reportId:'RF6Y'}).reportId,'RF6Y')
 reopened.select('group',attached,'saved-session')
 assert.equal(new ChatReportContexts('owner',storage).restore('group','saved-session',messages,{reportId:'RF6Y'}).reportId,'RF6Y','choosing a report again removes the local clear')
})

test('missing snapshots retain their exact report reference and do not fall back to a later unrelated battle',async()=>{
 const contexts=new ChatReportContexts(),snapshot=contexts.restore('group','saved-session',[],{reportId:'2K73'}),reads:string[]=[]
 const failure=Object.assign(new Error('Архив временно недоступен'),{status:503})
 await assert.rejects(contexts.resolve('group',async id=>{reads.push(id);throw failure}),error=>error===failure)
 assert.deepEqual(reads,['2K73']);assert.equal(contexts.get('group'),snapshot);assert.equal(contexts.get('group').reportId,'2K73')
 const ready=await contexts.resolve('group',async id=>{reads.push(id);return report(id)})
 assert.deepEqual(reads,['2K73','2K73']);assert.equal(ready.report?.id,'2K73')
})

test('archive continuation honors a clear, but an explicit quoted report or a committed latest report removes the old clear',async()=>{
 const values=new Map<string,string>(),storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value)},removeItem:(key:string)=>{values.delete(key)}}
 const f=archiveFixture(),channel=channels[0],session='clear-then-latest',older=report('RF6Y'),latest=report('2K73')
 try{
  await f.save(channel,session,{reportId:older.id},older)
  const page=await f.read(channel),contexts=new ChatReportContexts('owner',storage)
  contexts.restore(channel.key,session,page.messages,{reportId:page.reportId})
  contexts.select(channel.key,null)
  assert.equal(contexts.restore(channel.key,session,page.messages,{reportId:older.id,force:true}).reportId,null,'Continue from archive must preserve the deliberate removal')
  assert.equal(contexts.restore(channel.key,session,page.messages,{reportId:older.id,force:true,ignoreLocalClear:true}).reportId,older.id,'explicitly quoting the old report deliberately attaches it again')
  assert.equal(new ChatReportContexts('owner',storage).restore(channel.key,session,page.messages,{reportId:older.id}).reportId,older.id,'quote selection must also remove the persistent clear')
  const cleared=contexts.select(channel.key,null)
  const result=await f.save(channel,session,{reportId:null,text:'Теперь разберите последний бой'},latest)
  assert.equal(contexts.commit(channel.key,cleared,result.report).reportId,latest.id)
  const saved=await f.read(channel),reopened=new ChatReportContexts('owner',storage)
  assert.equal(saved.reportId,latest.id)
  const restored=reopened.restore(channel.key,saved.session.id,saved.messages,{reportId:saved.reportId})
  assert.equal(restored.reportId,latest.id,'a successful latest-report response cannot be hidden by the previous clear after reopening')
  assert.equal(restored.report?.id,latest.id)
 }finally{f.close()}
})
