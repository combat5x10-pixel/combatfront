import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {emptyAcademy} from '../src/game/academy/domain'
import {watchChampionship,watchSummary,appendReturnDigest,previewReturnDigest,readDigestReplay} from '../server/championship-watch'
import {institutionMessageBody} from '../src/ui/institutionMessageCard'
function fixture(){
 const sql=new DatabaseSync(':memory:')
 sql.exec(readFileSync('drizzle/0018_championship_watch.sql','utf8'))
 sql.exec('CREATE TABLE academy_history(seq INTEGER PRIMARY KEY,uid TEXT,kind TEXT,id TEXT,payload TEXT,created_at INTEGER,archived_at INTEGER,UNIQUE(uid,kind,id));')
 const stmt=(q:string,v:any[]=[]):any=>({bind:(...a:any[])=>stmt(q,a),first:()=>sql.prepare(q).get(...v),all:()=>({results:sql.prepare(q).all(...v)}),run:()=>({meta:{changes:sql.prepare(q).run(...v).changes}})})
 const db={prepare:stmt,batch:(st:any[])=>{sql.exec('BEGIN');try{const r=st.map(q=>q.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}}
 const state=emptyAcademy();state.background=true
 const idx=12
 const ref='archive-page-test'
 const visual={ref,chunks:14,complete:true,seed:10,mapId:'flat-v1',sampleSeconds:1,frameCount:14,orderCount:14,toSeconds:13,fromSeconds:0}
 state.tournaments=[{id:'season',results:[{fixture:{index:idx,blue:'friendly:7',red:'enemy:1'},completedAt:10,seconds:13,winner:'blue',endReason:'captured',visual}]}] as any
 const page=(i:number,owner='own')=>sql.prepare('INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,?,?,?,0,0)').run(owner,'visual',ref+':'+i,JSON.stringify({index:i,seed:10,mapId:'flat-v1',frames:[{tick:20*i,seconds:i,strength:{blue:i>8?60:30,red:50},units:[['u','blue','unit',2,18-i,10]]}],orders:[{tick:20*i,seconds:i,side:'blue',type:'deploy',from:[2,18],to:[2,6]}]}))
 return {sql,db,state,page}
}
test('hourly reviews pass two unreadable end matches, then resume their own repaired recordings',async t=>{
 const {sql,db,state}=fixture();t.after(()=>sql.close())
 const season=state.tournaments![0],original=season.results[0]
 season.results=Array.from({length:5},(_,index)=>({...original,fixture:{...original.fixture,index},completedAt:10+index,
  seconds:0,visual:{...original.visual!,ref:'tape-'+index,chunks:1,frameCount:1,orderCount:0}}))
 const savePage=(uid:string,index:number)=>sql.prepare('INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,?,?,?,0,0)')
  .run(uid,'visual','tape-'+index+':0',JSON.stringify({index:0,mapId:'flat-v1',seed:10,frames:[{tick:0,seconds:0,units:[]}],orders:[]}))
 const done=(uid:string)=>sql.prepare("SELECT id FROM championship_watch WHERE uid=? AND state='done' ORDER BY id").all(uid).map(row=>row.id)
 const retry=(index:number)=>sql.prepare("SELECT retry_at AS due,json_extract(progress,'$.error') AS error,json_extract(progress,'$.readFailures') AS failures FROM championship_watch WHERE uid='own' AND id=?").get('season:'+index)!
 // The other owner has the identical replay keys, including both missing pages.
 for(let index=0;index<5;index++)savePage('other',index)
 for(const index of [1,2,3])savePage('own',index)
 const start=10000,hour=3600000
 await watchChampionship(db,'other',state,start)
 await watchChampionship(db,'own',state,start)
 assert.deepEqual(done('own'),[])
 assert.equal(retry(0).due,start+60000);assert.equal(retry(4).due,start+60000)
 await watchChampionship(db,'own',state,start+hour)
 assert.deepEqual(done('own'),['season:1','season:3'])
 await watchChampionship(db,'own',state,start+2*hour)
 assert.deepEqual(done('own'),['season:1','season:2','season:3'])
 assert.equal(retry(0).due,start+2*hour+120000)
 savePage('own',0);savePage('own',4)
 await watchChampionship(db,'own',state,start+2*hour+1)
 assert.equal(retry(0).failures,2);assert.equal(retry(4).error,null)
 await watchChampionship(db,'own',state,start+3*hour)
 assert.deepEqual(done('own'),['season:0','season:1','season:2','season:3','season:4'])
 assert.deepEqual({...retry(0)},{due:0,error:null,failures:null})
 assert.deepEqual(done('other'),['season:0','season:4'])
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM academy_history WHERE uid='own' AND kind='championship-story'").get()!.n,5)
})
test('an unreadable newer season cannot keep older seasons out of the watch queue at hourly intervals',async t=>{
 const {sql,db,state}=fixture();t.after(()=>sql.close())
 const season=state.tournaments![0]
 delete season.results[0].visual
 state.tournaments=[]
 const archive=sql.prepare("INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES('own','job',?,?,0,0)")
 const older=JSON.stringify({...season,id:'older'}),newer=JSON.stringify({...season,id:'newer'})
 archive.run('tournaments:older',older)
 archive.run('tournaments:newer','{unreadable')
 const stored=()=>sql.prepare("SELECT id FROM academy_history WHERE uid='own' AND kind='championship-story' ORDER BY id").all().map(row=>row.id)
 const start=10000,hour=3600000
 await watchChampionship(db,'own',state,start)
 assert.deepEqual(stored(),[])
 assert.ok(sql.prepare("SELECT 1 FROM academy_history WHERE kind='championship-index-retry' AND id='tournaments:newer'").get())
 await watchChampionship(db,'own',state,start+hour)
 assert.deepEqual(stored(),['older:12'])
 sql.prepare("UPDATE academy_history SET payload=? WHERE uid='own' AND kind='job' AND id='tournaments:newer'").run(newer)
 await watchChampionship(db,'own',state,start+2*hour)
 assert.deepEqual(stored(),['newer:12','older:12'])
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM academy_history WHERE kind='championship-indexed-season'").get()!.n,2)
})
test('all pages feed one return digest with a recorded comeback, correct order count and a replay link; retries and accounts stay isolated',async()=>{
 const {sql,db,state,page}=fixture();try{
 for(let i=0;i<14;i++)page(i)
 await watchChampionship(db,'own',state,1000)
 assert.equal((await watchSummary(db,'own')).last,null)
 await watchChampionship(db,'own',state,2000)
 const v=(await watchSummary(db,'own')).last!
 assert.deepEqual([v.coverage.frames,v.coverage.orders,v.coverage.complete,v.coverage.movements],[14,14,true,13])
 assert.match(v.headline,/Вектор.*20 бойцов.*захватом/)
 assert.equal(await appendReturnDigest(db,'own',state,null,2500),false)
 assert.equal(await appendReturnDigest(db,'other',emptyAcademy(),'visit-other',3000),false)
 assert.equal(await appendReturnDigest(db,'own',state,'visit-first',3000),true)
 assert.equal(await appendReturnDigest(db,'own',state,'visit-first',5000),false)
 assert.equal(await appendReturnDigest(db,'own',state,'visit-second',6000),false)
 await watchChampionship(db,'own',state,7000)
 assert.equal((sql.prepare("SELECT COUNT(*) AS n FROM academy_history WHERE kind='championship-story'").get() as any).n,1)
 const msg=state.chats.academy.at(-1)!
 assert.match(institutionMessageBody(msg),/data-digest-index=/)
 const replay=await readDigestReplay(db,'own',msg.card!.digestClips![0].battleId)
 assert.equal(replay.trace.ref,'archive-page-test');assert.equal(replay.startSeconds,0)
 await assert.rejects(readDigestReplay(db,'other','season:12'),/недоступна/)
 }finally{sql.close()}
})
test('missing or foreign page is retried without a premature story; muted digests retain undelivered evidence',async()=>{
 const {sql,db,state,page}=fixture();try{
 for(let i=0;i<14;i++)page(i,i===4?'other':'own')
 await watchChampionship(db,'own',state,1000)
 const row=sql.prepare('SELECT progress,retry_at FROM championship_watch').get() as any
 assert.equal(JSON.parse(row.progress).cursor,0);assert.ok(row.retry_at>1000)
 assert.equal(await appendReturnDigest(db,'own',state,'visit-first',2000),false)
 page(4)
 await watchChampionship(db,'own',state,62000);await watchChampionship(db,'own',state,63000)
 state.institutionPolicies={academy:{notifications:'off'}}
 assert.equal(await appendReturnDigest(db,'own',state,'visit-next',64000),false)
 state.institutionPolicies={}
 assert.equal(await appendReturnDigest(db,'own',state,'visit-next',65000),true)
 }finally{sql.close()}
})

test('a gun evasion requires both a shell aimed at its former position and movement with preserved HP',async()=>{
 const {emptyWatch,scanStoryPage,finishStory}=await import('../server/championship-story')
 const s:any={id:'s:0',season:'s',index:0,blue:'friendly:7',red:'enemy:1',finishedAt:1,winner:'blue',reason:'captured',seconds:2,chunks:1,complete:true}
 const frame=(seconds:number,x:number,hp:number,shells:any[])=>({seconds,tick:20*seconds,units:[['gun','blue','gun',x,19,hp]],shells}) as any
 const incoming={id:'shell',side:'red',tx:2,ty:19}
 for(const [hp,expected] of [[9,'gun_escape'],[4,'result']] as const){
  const w=emptyWatch()
  scanStoryPage(w,{frames:[frame(0,2,9,[incoming]),frame(1,2.6,9,[incoming]),frame(2,3.2,hp,[])]},s)
  assert.equal(finishStory(s,w).kind,expected)
 }
})

test('archived championship bouts without a tactical-review entry can be read and delivered on return',async()=>{
 const {sql,db,state,page}=fixture()
 try{
  const season=state.tournaments![0]
  state.tournaments=[]
  sql.prepare("INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES('own','job','tournaments:old',?,1,1)").run(JSON.stringify(season))
  for(let i=0;i<14;i++)page(i)
  await watchChampionship(db,'own',state,100);await watchChampionship(db,'own',state,200)
  assert.equal((await watchSummary(db,'own')).last?.coverage.frames,14)
  const rows=sql.prepare("SELECT payload FROM academy_history WHERE uid='own' AND kind='championship-episodes' ORDER BY seq").all() as {payload:string}[]
  const episodes=rows.flatMap(r=>JSON.parse(r.payload).moments)
  assert.ok(episodes.some(e=>e.kind==='comeback'));assert.ok(episodes.some(e=>e.kind==='reversal'))
  assert.equal(await appendReturnDigest(db,'own',state,'archive-visit',300),true)
 }finally{sql.close()}
})

test('routine results remain in the archive without a lobby notification until a notable episode is ready',async()=>{
 const {db,sql,state}=fixture();try{
  delete state.tournaments![0].results[0].visual
  await watchChampionship(db,'own',state,1000)
  assert.ok((await watchSummary(db,'own')).last)
  assert.equal(await appendReturnDigest(db,'own',state,'routine-visit',2000),false)
  assert.equal(state.chats.academy.length,0)
 }finally{sql.close()}
})

test('lobby inbox drains seven watched matches across three returns, including concurrent requests and a late retry',async()=>{
 const {db,sql,state,page}=fixture()
 try{
  const {handleAcademy}=await import('../server/academy')
  sql.exec(readFileSync('drizzle/0013_academy.sql','utf8'))
  const season=state.tournaments![0],template=season.results[0]
  for(let i=0;i<14;i++)page(i)
  season.results=Array.from({length:7},(_,index)=>({...template,completedAt:index+10,fixture:{...template.fixture,index}}))
  for(let i=0;i<10;i++)await watchChampionship(db,'own',state,1000+i)
  const now=1800000000000
  const visit=(id:string,at:number)=>handleAcademy({db:db as any,uid:'own',body:{},request:new Request('https://game.test/api/brigade/academy?inbox=1&digestVisit='+id),now:at})
  const account=()=>JSON.parse(sql.prepare("SELECT payload FROM academy_accounts WHERE uid='own'").get()!.payload as string)
  const waiting=await previewReturnDigest(db,'own',state)
  assert.equal(waiting.hasMore,true);assert.equal(waiting.stories.length,3)
  assert.equal(state.chats.academy.length,0)
  assert.deepEqual(await previewReturnDigest(db,'own',state),waiting)
  await Promise.all([visit('first-visit',now),visit('first-visit',now)])
  assert.equal(account().chats.academy.length,1)
  assert.deepEqual(account().chats.academy[0].card.digestStories.map((s:any)=>s.title),waiting.stories.map(s=>s.title))
  await visit('second-visit',now+1)
  await visit('first-visit',now+2)
  assert.equal(account().chats.academy.length,2)
  await visit('third-visit',now+3)
  await visit('fourth-visit',now+4)
  const messages=account().chats.academy
  assert.deepEqual(messages.map((m:any)=>m.card.digestStories.length),[3,3,1])
  assert.ok(messages.every((m:any)=>m.delivery.kind==='event'))
  assert.equal(new Set(messages.flatMap((m:any)=>m.card.digestStories.map((s:any)=>s.battleId))).size,7)
  assert.equal(messages[2].card.digestClips.length,1)
  assert.doesNotMatch(messages[2].text,/ещё истории/)

  const {recordInstitutionMessage}=await import('../src/game/academy/communication')
  const {archiveAcademyState}=await import('../server/academy-history.mjs')
  const busy=account()
  for(let i=0;i<265;i++)recordInstitutionMessage(busy,'academy',{id:'later-'+i,at:now+10+i,role:'assistant',text:'Сохранённое сообщение.',delivery:{kind:'event',key:'later-'+i}})
  await archiveAcademyState(db,'own',busy,now+300)
  assert.ok(!account().chats.academy.some((m:any)=>m.id===messages[0].id))
  assert.equal(account().communication.seen[messages[0].id],undefined)
  assert.ok(sql.prepare("SELECT id FROM academy_history WHERE uid='own' AND kind='chat:academy' AND id=?").get(messages[0].id))
  season.results.push({...template,completedAt:100,fixture:{...template.fixture,index:7}})
  await watchChampionship(db,'own',state,now+301);await watchChampionship(db,'own',state,now+302)
  const version=account().version
  await visit('first-visit',now+303)
  assert.equal(account().version,version)
  await visit('fifth-visit',now+304)
  assert.equal(account().chats.academy.at(-1).card.digestStories[0].battleId,'season:7')
 }finally{sql.close()}
})

test('v143 backfill excludes the selected stories in each archived and active digest, including a text-only match',async()=>{
 const {db,sql,state}=fixture()
 try{
  const insert=sql.prepare("INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES('own','championship-story',?,?,?,0)")
  const addStory=(i:number)=>{
   const id='season:'+i
   const story={id,title:'Матч '+i,headline:'Орудие сменило позицию.',outcome:'Матч завершён.',at:10,score:60+i,kind:'gun_move',ref:i===6?null:'r'+i,coverage:{frames:i===6?0:12,complete:i!==6}}
   return Number(insert.run(id,JSON.stringify(story),i).lastInsertRowid)
  }
  let through=0
  for(let i=1;i<=6;i++)through=addStory(i)
  const legacy=(seq:number,ids:number[])=>({id:'championship-digest:'+seq,at:1000,role:'assistant' as const,text:'Прежняя сводка.',delivery:{kind:'event' as const},card:{title:'Дайджест чемпионата',digestClips:ids.map(i=>({battleId:'season:'+i,title:'Матч '+i,seconds:10}))}})
  const first=legacy(through,[4,5]) // #6 was printed in text only.
  sql.prepare("INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES('own','chat:academy',?,?,1000,1000)").run(first.id,JSON.stringify(first))
  for(let i=7;i<=10;i++)through=addStory(i)
  state.chats.academy.push(legacy(through,[8,9,10]))
  const current=Object.assign(state,{championshipDigest:{through,visit:'legacy-visit'}})
  addStory(11)
  assert.ok(await appendReturnDigest(db,'own',current,'new-visit-1',2000))
  assert.ok(await appendReturnDigest(db,'own',current,'new-visit-2',2001))
  assert.equal(await appendReturnDigest(db,'own',current,'new-visit-3',2002),false)
  const recovered=state.chats.academy.slice(1).flatMap(m=>m.card!.digestStories!.map(s=>s.battleId))
  assert.deepEqual(recovered.sort(),['season:1','season:11','season:2','season:3','season:7'])
  assert.equal(JSON.stringify(current.championshipDigest).includes('legacyThrough'),false)
 }finally{sql.close()}
})
