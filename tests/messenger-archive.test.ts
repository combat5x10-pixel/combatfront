import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {archiveAdvisorConversation,readMessengerArchive,validArchiveThread,commitArchivedDialogue} from '../server/messenger-archive.mjs'
import {handleBrigadeRequest} from '../server/brigade.mjs'
function database(){
 const sqlite=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+file,'utf8'))
 const db:any={prepare(sql:string){const query=sqlite.prepare(sql);let args:any[]=[];return {bind(...values:any[]){args=values;return this},async first(){return query.get(...args)??null},async all(){return {results:query.all(...args)}},async run(){const r=query.run(...args);return {meta:{changes:Number(r.changes)}}}}},async batch(statements:any[]){sqlite.exec('BEGIN');try{const r=[];for(const s of statements)r.push(await s.run());sqlite.exec('COMMIT');return r}catch(e){sqlite.exec('ROLLBACK');throw e}}}
 return {db,sqlite}
}
const response=()=>({replies:[{officer:'Кедр',text:'Держим резерв за лесом.'}],accepted:[],profile:{},version:0})
const send=(db:any,body:any={},run:any=async()=>response(),uid='owner',code='advisor',now=1000)=>archiveAdvisorConversation({db,uid,code,now,body:{thread:'group',text:'Почему этот квадрат?',archive:{session:'session-001',requestId:crypto.randomUUID()},...body},run})
const read=(db:any,params:Record<string,string>={},uid='owner')=>readMessengerArchive({db,uid,url:new URL('https://game.test/?'+new URLSearchParams({thread:'brigade:group',...params}))})
test('fresh visits do not reopen completed conversations, while the archive retains them',async()=>{
 const {db,sqlite}=database();try{
  for(const [code,thread,body] of [['advisor','brigade:group',{thread:'group'}],['enemy-chat','enemy:brigade:exam:0',{mode:'brigade',difficulty:'exam',officer:0}]] as const){
   const session=crypto.randomUUID();await send(db,{...body,archive:{session,requestId:crypto.randomUUID()}},undefined,'owner',code)
   assert.deepEqual(await read(db,{thread,resume:'1'}),{messages:[],turn:null})
   const archived=await read(db,{thread,session});assert.equal(archived.messages.length,2)
   await send(db,{...body,text:'Продолжим из архива',archive:{session,requestId:crypto.randomUUID()}},undefined,'owner',code)
   assert.equal((await read(db,{thread,session})).messages.length,4)
   await send(db,{...body,archive:{session:crypto.randomUUID(),requestId:crypto.randomUUID()}},undefined,'owner',code)
   assert.equal((await read(db,{thread})).sessions.length,2)
  }
 }finally{sqlite.close()}
})
test('only a live unfinished reply resumes automatically; another account cannot resume it',async()=>{
 const {db,sqlite}=database();let release!:()=>void
 try{
  const pending=send(db,{},async()=>{await new Promise<void>(r=>release=r);return response()})
  while(!release)await new Promise(r=>setTimeout(r,0))
  assert.equal((await read(db,{resume:'1'})).session.id,'session-001')
  assert.deepEqual(await read(db,{resume:'1'},'other'),{messages:[],turn:null})
  sqlite.prepare('UPDATE messenger_turns SET updated_at=?').run(Date.now()-120001)
  assert.deepEqual(await read(db,{resume:'1'}),{messages:[],turn:null})
  release();await pending
  assert.deepEqual(await read(db,{resume:'1'}),{messages:[],turn:null})
  assert.equal((await read(db,{session:'session-001'})).messages.length,2)
 }finally{sqlite.close()}
})
test('settings and archive roll back together if the final transaction fails midway',async()=>{
 const {db,sqlite}=database();let fail=false
 const wrapped={...db,batch:(statements:any[])=>db.batch(fail?[...statements,{async run(){throw new Error('Simulated storage interruption')}}]:statements)}
 try{
  await assert.rejects(()=>send(wrapped,{archive:{session:'session-atomic',requestId:'request-atomic'}},async()=>{fail=true;return {...response(),accepted:['резерв 35%'],version:1,_write:{table:'brigade_briefings',profile:{group:{reservePercent:35}},version:0}}}),/не подтверждён/)
  assert.equal(sqlite.prepare('SELECT count(*) n FROM brigade_briefings').get()!.n,0)
  const turn=await read(db,{requestId:'request-atomic'});assert.equal(turn.state,'pending');assert.equal(turn.result,null)
 }finally{sqlite.close()}
})
test('concurrent settings edits preserve the reply but cannot receive a false accepted receipt',async()=>{
 const {db,sqlite}=database();try{
  const r=await send(db,{},async()=>{
   sqlite.prepare('INSERT INTO brigade_briefings VALUES (?,?,?,?)').run('owner',JSON.stringify({group:{reservePercent:40}}),1,1)
   return {...response(),accepted:['резерв 35%'],version:1,_write:{table:'brigade_briefings',profile:{group:{reservePercent:35}},version:0}}
  })
  assert.deepEqual(r.accepted,[]);assert.equal(r.profile.group.reservePercent,40);assert.equal(r.replies[0].text,response().replies[0].text);assert.match(r.rejected[0],/другой вкладке/)
  assert.ok(r.archive.messages.some((m:any)=>m.system&&m.text.includes('не применены')))
  assert.equal(sqlite.prepare('SELECT version FROM brigade_briefings').get()!.version,1)
 }finally{sqlite.close()}
})
test('committed settings are written once and surplus draft rows are removed on completion',async()=>{
 const {db,sqlite}=database();try{
  const archive={session:'session-atomic',requestId:'request-atomic'}
  const r=await send(db,{archive},async(checkpoint:any)=>{await checkpoint([{officer:'Кедр',text:'Черновик'},{officer:'Лис',text:'Лишний фрагмент'}]);return {...response(),accepted:['резерв 35%'],version:1,_write:{table:'brigade_briefings',profile:{group:{reservePercent:35}},version:0}}})
  assert.equal(r.version,1);assert.equal(r._write,undefined)
  const again=await commitArchivedDialogue({db,uid:'owner',session:archive.session,requestId:archive.requestId,body:{},message:r.archive.messages[0],result:{...response(),_write:{table:'brigade_briefings',profile:{group:{reservePercent:10}},version:1}}})
  assert.deepEqual(again,JSON.parse(JSON.stringify(r)))
  assert.equal(sqlite.prepare('SELECT version FROM brigade_briefings').get()!.version,1)
  const page=await read(db,{session:archive.session});assert.equal(page.messages.filter((m:any)=>m.incomplete).length,0);assert.equal(page.messages.length,3)
 }finally{sqlite.close()}
})
test('reload restores complete conversations, quotes, maps and report snapshots without changing directives',async()=>{
 const {db,sqlite}=database();try{
 const map={district:4,strokes:[{kind:'reserve',points:[{x:.4,y:.8}]}]},quote={id:'quoted-123',speaker:'Кедр',text:'Нужна помощь'},report={id:'report-123',title:'Поражение',conclusion:'Опоздали',insights:[{observation:'Обход террикона'}],notes:[]}
 const r=await send(db,{map,replyTo:quote,reportId:report.id},async()=>({...response(),report}))
 const sessions=await read(db);assert.equal(sessions.sessions.length,1);assert.equal(sessions.sessions[0].count,2)
 const loaded=await read(db,{session:r.archive.session});assert.deepEqual(loaded.messages,r.archive.messages);assert.deepEqual(loaded.messages[0].map,map);assert.deepEqual(loaded.messages[0].report,report);assert.deepEqual(loaded.messages[0].replyTo,quote)
 assert.equal(sqlite.prepare('SELECT count(*) n FROM brigade_briefings').get()!.n,0)
 assert.equal((await read(db,{q:'ТЕРРИКОНА'})).sessions.length,1)
 }finally{sqlite.close()}
})
test('every enemy difficulty and officer has a separate archive',async()=>{
 const {db,sqlite}=database();try{
 for(const difficulty of ['basic','tactical','adaptive','exam'])for(const officer of [-1,0,8]){
  const thread=`enemy:brigade:${difficulty}:${officer}`;assert.ok(validArchiveThread(thread))
  await send(db,{mode:'brigade',difficulty,officer,archive:{session:crypto.randomUUID(),requestId:crypto.randomUUID()}},undefined,'owner','enemy-chat')
  assert.equal((await read(db,{thread})).sessions.length,1)
 }
 await send(db,{mode:'battalion',difficulty:'exam',officer:-1},undefined,'owner','enemy-chat')
 assert.equal((await read(db,{thread:'enemy:battalion:exam:-1'})).sessions.length,1)
 assert.equal((await read(db)).sessions.length,0)
 }finally{sqlite.close()}
})
test('owner and thread checks prevent another account or chat reading a session',async()=>{
 const {db,sqlite}=database();try{
 await send(db)
 assert.deepEqual((await read(db,{},'other')).sessions,[])
 await assert.rejects(()=>read(db,{session:'session-001'},'other'),/не найдена/)
 await assert.rejects(()=>read(db,{session:'session-001',thread:'brigade:0'}),/не найдена/)
 await assert.rejects(()=>send(db,{thread:'0'}),/другому чату/)
 }finally{sqlite.close()}
})
test('messages are durable before model reply and provider failure remains in archive',async()=>{
 const {db,sqlite}=database();try{
 await assert.rejects(()=>send(db,{},async()=>{assert.equal((await read(db,{session:'session-001'})).messages[0].text,'Почему этот квадрат?');throw Object.assign(new Error('ИИ недоступен'),{status:503})}),/ИИ недоступен/)
 const p=await read(db,{session:'session-001'});assert.equal(p.messages.length,2);assert.match(p.messages[1].text,/Ответ не получен/)
 }finally{sqlite.close()}
})
test('duplicate request is not sent twice to the model; different sessions never overwrite old content',async()=>{
 const {db,sqlite}=database();try{
 const archive={session:'session-001',requestId:'request-001'};let calls=0
 const first=await send(db,{archive},async()=>{calls++;return response()})
 assert.deepEqual(await send(db,{archive},async()=>{calls++;return response()}),JSON.parse(JSON.stringify(first)));assert.equal(calls,1)
 await send(db,{archive:{session:'session-002',requestId:'request-002'},text:'Новый разговор'})
 assert.equal((await read(db)).sessions.length,2);assert.equal((await read(db,{session:'session-001'})).messages.length,2)
 }finally{sqlite.close()}
})
test('drafts are durable before display, survive provider failure and restore by receipt after reload',async()=>{
 const {db,sqlite}=database();try{
  const archive={session:'session-resume',requestId:'request-resume'}
  let displayed=false
  await assert.rejects(()=>archiveAdvisorConversation({db,uid:'owner',code:'advisor',now:Date.now(),body:{thread:'group',text:'Каждый доложите план',archive},onDraft:async(replies:any)=>{
   const turn=await read(db,{requestId:archive.requestId});assert.deepEqual(turn.draft,replies);displayed=true
  },run:async(checkpoint:any)=>{await checkpoint([{officer:'Кедр',text:'Начну с прикрытия фланга.'}]);throw Object.assign(new Error('Оборван поток'),{status:502})}}),/Оборван поток/)
  assert.ok(displayed)
  const turn=await read(db,{requestId:archive.requestId});assert.equal(turn.state,'failed');assert.equal(turn.draft[0].text,'Начну с прикрытия фланга.')
  const page=await read(db,{latest:'1'});assert.equal(page.session.id,archive.session);assert.ok(page.messages.some((m:any)=>m.incomplete&&m.text==='Начну с прикрытия фланга.'))
  await assert.rejects(()=>read(db,{requestId:archive.requestId},'other'),/не зарегистрировано/)
  let calls=0;await assert.rejects(()=>send(db,{archive,text:'Каждый доложите план'},async()=>{calls++;return response()}),/уже сохранено/);assert.equal(calls,0)
 }finally{sqlite.close()}
})
test('parallel copies of the same receipt invoke the model once and completion replaces draft IDs',async()=>{
 const {db,sqlite}=database();let release!:()=>void
 try{
  const archive={session:'session-pending',requestId:'request-pending'};let calls=0
  const first=send(db,{archive},async(checkpoint:any)=>{calls++;await checkpoint([{officer:'Кедр',text:'Начну'}]);await new Promise<void>(r=>release=r);return response()})
  while(!release)await new Promise(r=>setTimeout(r,0))
  await assert.rejects(()=>send(db,{archive},async()=>{calls++;return response()}),/уже сохранено/);assert.equal(calls,1)
  release();const result=await first
  const recovered=await read(db,{requestId:archive.requestId});assert.equal(recovered.state,'complete');assert.deepEqual(recovered.result,JSON.parse(JSON.stringify(result)))
  const page=await read(db,{session:archive.session});assert.equal(page.messages.length,2);assert.equal(page.messages[1].incomplete,undefined)
 }finally{sqlite.close()}
})
test('long histories paginate without loss and case-insensitive literal search includes old messages',async()=>{
 const {db,sqlite}=database();try{
 for(let i=0;i<37;i++)await send(db,{text:i===0?'РЕЗЕРВ 35% у террикона':`Вопрос ${i}`})
 const latest=await read(db,{session:'session-001'}),older=await read(db,{session:'session-001',before:String(latest.before)})
 assert.equal(latest.messages.length,60);assert.equal(older.messages.length,14);assert.equal(older.before,null)
 assert.equal(new Set([...older.messages,...latest.messages].map(m=>m.id)).size,74)
 const found=await read(db,{session:'session-001',q:'резерв 35%'});assert.equal(found.messages.length,1);assert.match(found.messages[0].text,/Т?РЕЗЕРВ/)
 assert.equal((await read(db,{q:'35%'})).sessions.length,1);assert.equal((await read(db,{q:"%' OR 1=1 --"})).sessions.length,0)
 for(let i=0;i<32;i++)await send(db,{archive:{session:'extra-'+i,requestId:crypto.randomUUID()}})
 const first=await read(db),second=await read(db,{offset:String(first.next)});assert.equal(first.sessions.length,30);assert.equal(second.sessions.length,3)
 assert.equal(new Set([...first.sessions,...second.sessions].map(s=>s.id)).size,33)
 }finally{sqlite.close()}
})
test('authenticated request routing saves advisor replies and protects archive endpoints',async()=>{
 const {db,sqlite}=database();try{
 const deps={verifyPlayer:async()=>({uid:'owner'}),archive:readMessengerArchive,archiveConversation:archiveAdvisorConversation,advisor:async()=>response()}
 const req=(path:string,body?:unknown,auth=true)=>new Request('https://game.test/api/brigade/'+path,{method:body?'POST':'GET',headers:auth?{authorization:'Bearer archive-test-token'}:{},body:body?JSON.stringify(body):undefined})
 const saved=await handleBrigadeRequest(req('advisor',{thread:'group',text:'Привет',archive:{session:'session-001',requestId:'request-001'}}),{DB:db},deps);assert.equal(saved.status,200);assert.equal((await saved.json()).archive.messages.length,2)
 const denied=await handleBrigadeRequest(req('chat-archive?thread=brigade:group',undefined,false),{DB:db},deps);assert.equal(denied.status,401)
 const history=await handleBrigadeRequest(req('chat-archive?thread=brigade:group'),{DB:db},deps);assert.equal((await history.json()).sessions.length,1)
 }finally{sqlite.close()}
})
test('archive rejects malformed attachments before storing unsafe content or invoking the model',async()=>{
 const {db,sqlite}=database();try{
 let invoked=false;await assert.rejects(()=>send(db,{map:{district:4,strokes:null}},async()=>{invoked=true;return response()}),/карту/);assert.equal(invoked,false);assert.equal((await read(db)).sessions.length,0)
 }finally{sqlite.close()}
})
test('storage failure stops the request before the model and preserves prior conversation',async()=>{
 const {db,sqlite}=database();try{
 await send(db);const failing={...db,batch:async()=>{throw new Error('DB unavailable')}};let invoked=false
 await assert.rejects(()=>send(failing,{},async()=>{invoked=true;return response()}),/Текст остаётся в редакторе/)
 assert.equal(invoked,false);assert.equal((await read(db,{session:'session-001'})).messages.length,2)
 }finally{sqlite.close()}
})

test('chat menu summaries count sessions, update continued conversations and isolate accounts',async()=>{
 const {db,sqlite}=database();try{
  await send(db,{},undefined,'owner','advisor',1000)
  await send(db,{text:'Продолжение'},undefined,'owner','advisor',2000)
  await send(db,{archive:{session:'session-002',requestId:crypto.randomUUID()}},undefined,'owner','advisor',3000)
  await send(db,{mode:'brigade',difficulty:'exam',officer:-1,archive:{session:'enemy-summary-session',requestId:crypto.randomUUID()}},undefined,'owner','enemy-chat',4000)
  await send(db,{},undefined,'other','advisor',9000)
  const result=await read(db,{summary:'1'})
  const group=result.threads.find((r:any)=>r.thread==='brigade:group')
  assert.equal(group.sessions,2)
  assert.equal(result.threads.find((r:any)=>r.thread==='enemy:brigade:exam:-1').sessions,1)
  assert.equal(result.threads.length,2)
  assert.ok(group.lastAt>=3000)
  assert.deepEqual(await read(db,{summary:'1'},'new-owner'),{threads:[]})
 }finally{sqlite.close()}
})
