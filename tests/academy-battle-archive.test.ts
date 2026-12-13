import {packBrigadeFrames} from '../src/game/brigade/replay-wire'
import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {academyArchiveReader,listAcademyBattles,conversationArchive} from '../server/academy-battle-archive'
import {handleAcademy} from '../server/academy'
import {handleTactics} from '../server/tactics'
import {emptyAcademy} from '../src/game/academy/domain'

const uid='commander-owner',id='battle-shared',now=1800000000000
function fixture(){
 const sql=new DatabaseSync(':memory:')
 for(const name of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+name,'utf8'))
 const statement=(query:string,values:any[]=[]):any=>({
  bind(...args:any[]){return statement(query,args)},
  async run(){return {meta:{changes:Number(sql.prepare(query).run(...values).changes)}}},
  async all(){return {results:sql.prepare(query).all(...values)}},
  async first(){return sql.prepare(query).get(...values)??null},
 })
 const db:any={prepare:statement,async batch(statements:any[]){sql.exec('BEGIN');try{const rs=[];for(const s of statements)rs.push(await s.run());sql.exec('COMMIT');return rs}catch(e){sql.exec('ROLLBACK');throw e}}}
 const report=(table:string,owner:string,name:string,count:number,battle=id)=>{
  const data=JSON.stringify({id:battle,title:name,side:'blue',count,finishedAt:now,durationSeconds:85,details:[{fact:'Орудие сменило клетку'}]})
  sql.prepare(table==='reports'?'INSERT INTO brigade_reports(uid,id,payload,updated_at) VALUES(?,?,?,?)':'INSERT INTO enemy_battle_reports(uid,id,payload,finished_at) VALUES(?,?,?,?)').run(owner,battle,data,now)
 }
 const history=(kind:string,key:string,obj:any)=>sql.prepare('INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,?,?,?,?,?)').run(uid,kind,key,JSON.stringify(obj),now,now)
 const season='tournament:exam:187:20',archived={id:season,results:[{fixture:{blue:'friendly:7',red:'enemy:3',index:2},seconds:58,winner:'red',endReason:'destroyed',completedAt:now-12,visual:{ref:'visual-block-owned',chunks:2,frames:[],orders:[]}}]}
 history('job','tournaments:'+season,archived)
 history('visual','visual-block-owned:0',{frames:[{seconds:1,units:[]}],orders:[{seconds:0,action:'hold'}]})
 history('visual','visual-block-owned:1',{frames:[{seconds:51,units:[['gun','blue','gun',2,18,8]]},{seconds:54,units:[['gun','blue','gun',3,18,8]]}],orders:[{seconds:52,action:'moveGun',from:[2,18],to:[3,18]}]})
 report('reports',uid,'Шахтная окраина',9);report('enemy-reports',uid,'Бой комбата',1);report('reports','stranger','Секрет чужого игрока',1,'foreign-battle')
 const ref={source:'championship' as const,id:season+':2'}
 return {db,sql,ref,report,archived}
}
test('archive pages preserve independent sources, live/archive dedup, Cyrillic search and ownership',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const state={...emptyAcademy(),tournaments:[f.archived]},seen:any[]=[],nexts=new Set();let before:string|null=null
 do{const page=await listAcademyBattles(f.db,uid,{before,limit:1},state);seen.push(...page.items);before=page.next;if(before){assert.ok(!nexts.has(before));nexts.add(before)}}while(before)
 assert.equal(seen.length,3);assert.equal(new Set(seen.map(i=>i.source)).size,3);assert.ok(!JSON.stringify(seen).includes('Секрет'))
 assert.match(seen.find(i=>i.source==='championship').title,/Вектор.*Шторм/)
 assert.equal((await listAcademyBattles(f.db,uid,{query:'вЕКтор'},emptyAcademy())).items[0]?.id,f.ref.id)
 assert.equal((await listAcademyBattles(f.db,uid,{query:'шахтная'},emptyAcademy())).items[0]?.source,'reports')
})
test('a selected archived season seeks its late order and paginates nested report fields without reading another owner',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const r=academyArchiveReader(f.db,{},uid,emptyAcademy())
 const result=await r.inspect({...f.ref,kind:'replay',seconds:52})
 assert.equal(result.chunk,1);assert.equal(result.orders.value[0].action,'moveGun');assert.equal(result.frames.value[1].seconds,54)
 assert.equal((await r.inspect({...f.ref,kind:'replay',chunk:1,path:'orders.0.to'})).value[0],3)
 assert.equal((await r.inspect({source:'reports',id,kind:'report',path:'title'})).value,'Шахтная окраина')
 assert.equal((await r.inspect({source:'enemy-reports',id,kind:'report',path:'title'})).value,'Бой комбата')
 await assert.rejects(r.inspect({source:'reports',id:'foreign-battle',kind:'report'}),/не найден/)
 await assert.rejects(r.inspect({...f.ref,kind:'report',path:'__proto__'}),/Неверный путь/)
 await assert.rejects(r.inspect({...f.ref,kind:'replay',chunk:8}),/Неверный блок/)
})
test('director ordinary chat opens selected archived match, receives a recorded order, answers and persists the exact source',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let calls=0
 const fetcher:typeof fetch=async(_url,init)=>{
  const input=JSON.parse(String(init?.body)).input
  if(calls++===0){assert.ok(JSON.stringify(input).includes(f.ref.id))}
  else {
   const archiveMessage=input.filter((message:any)=>message.role==='user').at(-1)
   assert.match(archiveMessage.content,/moveGun/)
   assert.match(input.at(-1).content,/Selected game UI language: ru/,'the request language contract follows the archive evidence')
  }
  const answer=calls===1?{text:'',inspect:JSON.stringify({...f.ref,kind:'replay',seconds:52}),proposedAction:null}:{text:'На 52-й секунде отдан приказ передвинуть орудие с (2,18) на (3,18).',inspect:null,proposedAction:null}
  return Response.json({status:'completed',usage:{input_tokens:20,output_tokens:30},output:[{content:[{type:'output_text',text:JSON.stringify(answer)}]}]})
 }
 const body={institution:'academy',action:'chat',text:'Что сделало орудие на 52-й секунде?',requestId:'archive-chat-one',archiveBattle:f.ref}
 const request=(b:any,fetcher?:typeof fetch)=>handleAcademy({db:f.db,uid,body:b,env:{OPENAI_API_KEY:'test-key',AI_DAILY_BUDGET_USD:1},now,fetcher,request:new Request('https://game.test/api/brigade/academy',{method:'POST'})})
 const result=await request(body,fetcher),answer=result.state.chats.academy.find((m:any)=>m.id==='archive-chat-one-response')
 assert.equal(calls,2);assert.deepEqual(answer.archiveBattle,f.ref);assert.match(answer.text,/52-й/)
 await request(body,fetcher);assert.equal(calls,2)
 await assert.rejects(request({...body,requestId:'foreign-archive-123',archiveBattle:{source:'reports',id:'foreign-battle'}},fetcher),/не найден/)
 assert.equal(calls,2)
})
test('legacy battalion tape mirror requires its own report and keeps separate complete generations',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const objects=new Map<string,string>()
 const bucket={async get(k:string){const s=objects.get(k);return s?{json:()=>JSON.parse(s),text:()=>s}:null},async head(k:string){return objects.has(k)?{}:null},async put(k:string,s:string,options?:any){if(options?.onlyIf?.etagDoesNotMatch==='*'&&objects.has(k))return null;objects.set(k,s);return {}}}
 const call=(owner:string,body:any)=>handleTactics({db:f.db,env:{REPLAYS:bucket},uid:owner,request:new Request('https://game.test/api/brigade/tactics',{method:'POST'}),body:{id,archiveSource:'enemy-reports',generation:'test-generation',...body}})
 await assert.rejects(call('stranger',{action:'replay-chunk',index:0,block:{frames:[{seconds:20}],events:[]}}),/отчёт/)
 await call(uid,{action:'replay-chunk',index:0,block:{frames:[{seconds:20}],events:[{seconds:19,type:'command',action:'withdraw'}]}})
 await call(uid,{action:'replay-finish',chunks:1,duration:20,start:0})
 assert.equal((await call(uid,{action:'replay-status'})).available,true)
 const result=await academyArchiveReader(f.db,{REPLAYS:bucket},uid).inspect({kind:'replay',source:'enemy-reports',id,seconds:19})
 assert.equal(result.orders.value[0].action,'withdraw')
})

test('natural championship and digest questions resolve persisted battles without attachment or paid lookup',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const state=emptyAcademy(),r=academyArchiveReader(f.db,{},uid,state)
 const a=await conversationArchive(f.db,uid,state,r,'Разбери матч №3') as any
 assert.deepEqual(a.ref,f.ref)
 const latest=await conversationArchive(f.db,uid,state,r,'Расскажи про последний матч чемпионата') as any
 assert.deepEqual(latest.ref,f.ref)
 const card={digestClips:[{title:'Матч 3',battleId:f.ref.id,seconds:52}]}
 const response=await conversationArchive(f.db,uid,state,r,'Покажи приказы из дайджеста',undefined,{card}) as any
 assert.equal(response.excerpt.orders[0].action,'moveGun');assert.equal(response.secondsRequested,52)
})
test('multiple digest clips carry their original battles and timestamps rather than a selection by default',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const state=emptyAcademy(),r=academyArchiveReader(f.db,{},uid,state),clips=[{title:'Эпизод 1',battleId:f.ref.id,seconds:0},{title:'Эпизод 2',battleId:f.ref.id,seconds:52}]
 const all=await conversationArchive(f.db,uid,state,r,'Какие приказы в дайджесте?',undefined,{card:{digestClips:clips}}) as any
 assert.deepEqual(all.episodes.map((c:any)=>c.excerpt.orders[0].action),['hold','moveGun'])
 const second=await conversationArchive(f.db,uid,state,r,'Разбери вторую историю',undefined,{card:{digestClips:clips}}) as any
 assert.equal(second.secondsRequested,52)
})
test('an archived digest resolves in story order, including a protocol-only story and a playable order, for its owner',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const state=emptyAcademy(),reader=academyArchiveReader(f.db,{},uid,state)
 const protocol={title:'Первая история',battleId:f.ref.id,seconds:1}
 const clip={title:'Вторая история',battleId:f.ref.id,seconds:52}
 const saveChat=(owner:string,at:number,card:unknown)=>f.sql.prepare("INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,'chat:academy',?,?,?,?)").run(owner,'digest-'+at,JSON.stringify({at,card}),at,at)
 saveChat(uid,10,{digestStories:[protocol,clip],digestClips:[clip]})
 saveChat('another-owner',20,{digestClips:[{...clip,battleId:'other-season:788'}]})
 const first=await conversationArchive(f.db,uid,state,reader,'Разбери первую историю из сводки') as any
 assert.deepEqual(first.ref,f.ref);assert.match(first.note,/протоколу/);assert.equal(first.excerpt,undefined)
 const second=await conversationArchive(f.db,uid,state,reader,'Разбери вторую историю') as any
 assert.equal(second.secondsRequested,52);assert.equal(second.excerpt.orders[0].action,'moveGun')
 const all=await conversationArchive(f.db,uid,state,reader,'Какие приказы в последней сводке?') as any
 assert.deepEqual(all.episodes[0].report.ref,f.ref);assert.equal(all.episodes[1].excerpt.orders[0].action,'moveGun')
})
test('every marked moment is accessible across immutable pages, independently of the digest selection',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const append=(owner:string,key:string,moments:any[])=>f.sql.prepare('INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,?,?,?,?,?)').run(owner,'championship-episodes',key,JSON.stringify({battleId:f.ref.id,fromChunk:0,moments}),now,now)
 append(uid,f.ref.id+':0',Array.from({length:15},(_,ix)=>({kind:'gun_damage',at:ix,detail:'Эпизод '+ix})))
 append('foreign',f.ref.id+':0',[{detail:'private'}])
 const r=academyArchiveReader(f.db,{},uid,emptyAcademy()),first=await r.inspect({...f.ref,kind:'moments'})
 const second=await r.inspect({...f.ref,kind:'moments',after:first.next})
 assert.deepEqual([...first.moments,...second.moments].map((m:any)=>m.at),Array.from({length:15},(_,ix)=>ix));assert.equal(second.next,null)
})

function tapeFixture(blocks:any[],mode:'battalion'|'brigade'='battalion'){
 const f=fixture(),objects=new Map<string,any>(),source=mode==='battalion'?'enemy-reports':'reports',prefix=mode==='battalion'?`academy-replays/${uid}/${source}/${id}/`:`tactics/${uid}/${id}/`
 objects.set(prefix+'manifest',{generation:'complete-generation',chunks:blocks.length,start:0,metadata:{authoritative:true}})
 blocks.forEach((b,i)=>objects.set(prefix+'complete-generation/'+i,b))
 const reads:string[]=[],bucket={async get(key:string){reads.push(key);return objects.has(key)?{json:async()=>structuredClone(objects.get(key))}:null}}
 return {...f,objects,reads,bucket,prefix,selection:{source,id,kind:'orders'},reader:academyArchiveReader(f.db,{REPLAYS:bucket},uid,emptyAcademy())}
}
test('exact opening order pages recover every red command beyond the saved report tail without frames or sampling',async t=>{
 const expected:any[]=[],blocks=Array.from({length:4},(_,chunk)=>{
  const events=Array.from({length:30},(_,i)=>{const seconds=chunk*10+i/10,event={seconds,type:'command',side:'red',action:'deploy',percentage:50,from:{col:i%10,row:0},to:{col:i%10,row:2},id:`red-${chunk}-${i}`};expected.push(event);return [{seconds,type:'casualties',side:'red',amount:1},{...event,side:'blue',id:`blue-${chunk}-${i}`},event]}).flat()
  return {frames:[{seconds:chunk*10},{seconds:chunk*10+9}],events}
 })
 const f=tapeFixture(blocks);t.after(()=>f.sql.close())
 const seen:any[]=[],cursors=new Set<string>();let cursor:any={}
 do{const page=await f.reader.inspect({...f.selection,seconds:0,untilSeconds:35,side:'red',...cursor});assert.ok(page.orders.length<=40);assert.equal(page.frames,undefined);seen.push(...page.orders);cursor=page.next;if(cursor){const key=JSON.stringify(cursor);assert.ok(!cursors.has(key));cursors.add(key)}else assert.equal(page.coverage.fullyScanned,true)}while(cursor)
 assert.deepEqual(seen,expected);assert.equal(seen[0].percentage,50);assert.deepEqual(seen[0].to,{col:0,row:2})
 assert.equal((await f.reader.inspect({...f.selection,kind:'report',path:'details'})).value[0].fact,'Орудие сменило клетку')
 await assert.rejects(f.reader.inspect({...f.selection,id:'foreign-battle'}),/не найден/)
})
test('order scans cross empty blocks in bounded pages and continuation does not repeat initial time seek',async t=>{
 const blocks=Array.from({length:8},(_,i)=>({frames:[{seconds:i*10},{seconds:i*10+9}],events:i===7?[{seconds:71,type:'command-rejected',side:'red',accepted:false,action:'deploy'}]:[]}))
 const f=tapeFixture(blocks);t.after(()=>f.sql.close())
 const first=await f.reader.inspect({...f.selection,seconds:10,side:'red'})
 assert.equal(first.orders.length,0);assert.deepEqual(first.coverage.scannedChunks,[1,2,3]);assert.deepEqual(first.next,{chunk:4,offset:0});assert.equal(first.coverage.fullyScanned,false)
 const second=await f.reader.inspect({...f.selection,seconds:10,side:'red',...first.next});assert.deepEqual(second.coverage.scannedChunks,[4,5,6]);assert.deepEqual(second.next,{chunk:7,offset:0})
 const third=await f.reader.inspect({...f.selection,seconds:10,side:'red',...second.next});assert.equal(third.orders[0].accepted,false);assert.equal(third.next,null)
})
test('order page retains exact district filtering and rejects invalid windows or cursors',async t=>{
 const f=tapeFixture([{frames:[{seconds:0},{seconds:30}],events:[{seconds:2,kind:'command',side:'red',sector:0,percent:50},{seconds:3,kind:'command',side:'red',sector:1,percent:25},{seconds:4,kind:'command',side:'red',sector:0,targetSector:1,action:'transfer'},{seconds:5,kind:'force',side:'red',sector:1}]}],'brigade');t.after(()=>f.sql.close())
 const page=await f.reader.inspect({...f.selection,sector:2,side:'red',seconds:3,untilSeconds:4});assert.deepEqual(page.orders.map((e:any)=>e.seconds),[3,4]);assert.equal(page.next,null)
 for(const bad of [{sector:0},{side:'enemy'},{untilSeconds:-1},{seconds:3,untilSeconds:2},{chunk:0,offset:100},{chunk:-1}])await assert.rejects(f.reader.inspect({...f.selection,...bad}),/Проверьте|Неверная/)
})
test('a temporarily absent tape block returns resumable incomplete order coverage without invented commands',async t=>{
 const f=tapeFixture([{frames:[{seconds:0}],events:[{seconds:0,type:'command',side:'red',percentage:50}]},{frames:[{seconds:1}],events:[{seconds:1,type:'command',side:'red',percentage:25}]}]);t.after(()=>f.sql.close())
 const key=f.prefix+'complete-generation/1',missing=f.objects.get(key);f.objects.delete(key)
 const page=await f.reader.inspect({...f.selection});assert.equal(page.orders.length,1);assert.equal(page.coverage.missingChunk,1);assert.equal(page.coverage.fullyScanned,false)
 f.objects.set(key,missing)
 const restored=await f.reader.inspect({...f.selection,...page.next});assert.deepEqual(restored.orders.map((e:any)=>e.percentage),[25]);assert.equal(restored.next,null)
 f.objects.set(f.prefix+'manifest',{generation:'complete-generation',chunks:2,start:5})
 const recovered=await academyArchiveReader(f.db,{REPLAYS:f.bucket},uid,emptyAcademy()).inspect({...f.selection});assert.equal(recovered.recovered,true)
})
test('championship exact order pages read archived visual orders using the same endpoint',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const reader=academyArchiveReader(f.db,{},uid,emptyAcademy())
 const page=await reader.inspect({...f.ref,kind:'orders',seconds:50,untilSeconds:53})
 assert.equal(page.orders[0].action,'moveGun');assert.equal(page.next,null);assert.deepEqual(page.coverage.scannedChunks,[1])
})

test('situation seeks a relevant report episode and decodes exact brigade positions with explicit observation limits',async t=>{
 const frames=[15,20,25].map((seconds,i)=>({seconds,forces:[[[0,1,200,300,2500,3],[1,2,800-i*100,300,4000,0]]],forceIds:[[11,12]],guns:[[[0,100,1800,800,1]]]}))
 const f=tapeFixture([{frames,events:[{seconds:20,kind:'signal',sector:0,side:'blue',critical:true,label:'Прорыв на фланге'}]}],'brigade');t.after(()=>f.sql.close())
 const report=JSON.parse(f.sql.prepare('SELECT payload FROM brigade_reports WHERE uid=? AND id=?').get(uid,id)!.payload as string)
 report.events=[{seconds:20,kind:'signal',sector:0,critical:true,label:'Прорыв на фланге'}]
 f.sql.prepare('UPDATE brigade_reports SET payload=? WHERE uid=? AND id=?').run(JSON.stringify(report),uid,id)
 const page=await f.reader.inspect({...f.selection,kind:'situation',query:'Почему половина фланга стоит во время прорыва?'})
 assert.equal(page.seconds,20);assert.equal(page.sector,1);assert.equal(page.selectionBasis,'report-episode')
 assert.deepEqual(page.samples.map((s:any)=>s.seconds),[15,20,25]);assert.deepEqual(page.samples[0].units[0],[11,1,'blue','outpost',2,3,25,3,null,null])
 assert.deepEqual(page.samples.map((s:any)=>s.units[1][4]),[8,7,6]);assert.equal(page.samples[0].guns[0][6],true)
 assert.equal(page.coverage.wholeBattle,false);assert.match(page.note,/не доказывают непрерывное бездействие/)
 const explicit=await f.reader.inspect({...f.selection,kind:'situation',seconds:15});assert.equal(explicit.seconds,15);assert.equal(explicit.selectionBasis,'requested-time')
})

test('requested district determines episode time rather than a higher-scored breakthrough elsewhere',async t=>{
 const frames=[15,20,25,75,80,85].map(seconds=>({seconds,forces:Array.from({length:9},()=>[[0,1,200,300,2500,3]])}))
 const f=tapeFixture([{frames,events:[]}],'brigade');t.after(()=>f.sql.close())
 const report=JSON.parse(f.sql.prepare('SELECT payload FROM brigade_reports WHERE uid=? AND id=?').get(uid,id)!.payload as string)
 report.events=[{seconds:20,sector:0,critical:true,label:'Прорыв на фланге, угроза артиллерии'},{seconds:80,sector:4,label:'Прорыв в тыл'}]
 f.sql.prepare('UPDATE brigade_reports SET payload=? WHERE uid=? AND id=?').run(JSON.stringify(report),uid,id)
 const page=await f.reader.inspect({...f.selection,kind:'situation',sector:5,query:'Почему при прорыве в РО-05 стоял фланг? До победы не хватило 2 секунды.'})
 assert.equal(page.seconds,80);assert.equal(page.sector,5);assert.equal(page.selectionBasis,'report-episode')
 assert.deepEqual(page.samples.map((s:any)=>s.seconds),[75,80,85]);assert.ok(page.samples.every((s:any)=>s.units.every((u:any[])=>u[1]===5)))
})

test('situation retains battalion destinations, exact timestamps and raw access to positions beyond its bounded view',async t=>{
 const forces=Array.from({length:100},(_,i)=>({id:'unit-'+i,side:'red',kind:'column',x:i,y:3,troops:25,targetX:4,targetY:8}))
 const f=tapeFixture([{frames:[{seconds:0,forces,artillery:[{id:'gun',side:'blue',x:4,y:18,hp:8,moving:false}]}],events:[]}]);t.after(()=>f.sql.close())
 const page=await f.reader.inspect({...f.selection,kind:'situation',seconds:0})
 assert.equal(page.samples[0].units.length,80);assert.equal(page.samples[0].unitCount,100);assert.equal(page.coverage.allPositionsShown,false)
 assert.deepEqual(page.samples[0].units[0],['unit-0',1,'red','column',0,3,25,null,4,8])
 const raw=await f.reader.inspect({...f.selection,...page.samples[0].open,path:'frames.0.forces',offset:80})
 assert.equal(raw.value[0].id,'unit-80');assert.equal(raw.total,100)
})

test('one archive request reuses committed manifest and previously read blocks across orders and position inspections',async t=>{
 const f=tapeFixture([{frames:[{seconds:0,forces:[],artillery:[]},{seconds:5,forces:[],artillery:[]}],events:[{seconds:1,type:'command',side:'red'}]}]);t.after(()=>f.sql.close())
 await f.reader.inspect({...f.selection});await f.reader.inspect({...f.selection,kind:'situation',seconds:1});await f.reader.inspect({...f.selection,kind:'replay',seconds:1})
 assert.equal(f.reads.filter(k=>k.endsWith('/manifest')).length,1);assert.equal(f.reads.filter(k=>k.endsWith('/complete-generation/0')).length,1)
})

test('native training replay is resolved by the owned report battle identity and ignores an uncommitted manifest',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const objects=new Map<string,any>(),prefix=`training-v2/${uid}/TRAIN-native/`
 const payload={id:'2K73',battleMode:'battalion',count:1,battle:{id:'TRAIN-native',mode:'training'},title:'Учебный бой'}
 f.sql.prepare('INSERT INTO brigade_reports(uid,id,payload,updated_at) VALUES(?,?,?,?)').run(uid,'2K73',JSON.stringify(payload),now)
 objects.set(prefix+'manifest',{generationId:'generation-native',chunkCount:1,complete:false});objects.set(prefix+'generation-native/0',{frames:[{seconds:0,forces:[]}],events:[{seconds:0,type:'command',side:'red',percentage:50}]})
 const env={REPLAYS:{async get(key:string){return objects.has(key)?{json:async()=>objects.get(key)}:null}}},selection={source:'reports',id:'2K73',kind:'orders'}
 assert.equal((await academyArchiveReader(f.db,env,uid).inspect(selection)).available,false)
 objects.get(prefix+'manifest').complete=true
 const page=await academyArchiveReader(f.db,env,uid).inspect(selection);assert.equal(page.orders[0].percentage,50)
 await assert.rejects(academyArchiveReader(f.db,env,'other-owner').inspect(selection),/не найден/)
})

test('cross-collection replay fallback requires identical physical battle evidence, not merely equal report ids',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const battle={id,mapId:'flat-v1',finishedAt:now},prefix=`academy-replays/${uid}/enemy-reports/${id}/`
 const payload={id,battleMode:'battalion',count:1,battle,title:'Сохранённый бой'}
 f.sql.prepare('UPDATE brigade_reports SET payload=? WHERE uid=? AND id=?').run(JSON.stringify(payload),uid,id)
 f.sql.prepare('UPDATE enemy_battle_reports SET payload=? WHERE uid=? AND id=?').run(JSON.stringify({...payload,battle:{...battle,mapId:'different-map'}}),uid,id)
 const objects=new Map<string,any>([[prefix+'manifest',{generation:'full-generation',chunks:1}],[prefix+'full-generation/0',{frames:[{seconds:0}],events:[{seconds:0,type:'command',percentage:50}]}]])
 const env={REPLAYS:{async get(key:string){return objects.has(key)?{json:async()=>objects.get(key)}:null}}},selection={source:'reports',id,kind:'orders'}
 assert.equal((await academyArchiveReader(f.db,env,uid).inspect(selection)).available,false)
 f.sql.prepare('UPDATE enemy_battle_reports SET payload=? WHERE uid=? AND id=?').run(JSON.stringify(payload),uid,id)
 const page=await academyArchiveReader(f.db,env,uid).inspect(selection);assert.equal(page.orders[0].percentage,50)
 // Equal omissions are not proof that these independently owned reports name
 // the same physical recording, even though their display ids match.
 for(const incomplete of [{},{...battle,id:undefined},{...battle,mapId:undefined},{...battle,mapId:''},{...battle,finishedAt:undefined},{...battle,finishedAt:null}]){
  const missing=JSON.stringify({...payload,battle:incomplete})
  f.sql.prepare('UPDATE brigade_reports SET payload=? WHERE uid=? AND id=?').run(missing,uid,id)
  f.sql.prepare('UPDATE enemy_battle_reports SET payload=? WHERE uid=? AND id=?').run(missing,uid,id)
  assert.equal((await academyArchiveReader(f.db,env,uid).inspect(selection)).available,false,JSON.stringify(incomplete))
 }
})

test('replay availability distinguishes complete tapes, dropped records, recovered intervals and unknown legacy quality',async t=>{
 const f=tapeFixture([{frames:[{seconds:0,forces:[]}],events:[]}],'brigade');t.after(()=>f.sql.close())
 const base={generation:'complete-generation',chunks:1,start:0}
 for(const [metadata,complete,recovered] of [
  [{authoritative:true,droppedFrames:0,droppedEvents:0,droppedCommands:0},true,false],
  [undefined,false,false],
  [{authoritative:false},false,true],
  [{authoritative:true,droppedEvents:1},false,true],
  [{authoritative:true,droppedFrames:3},false,true],
  [{authoritative:true,droppedCommands:2},false,true],
  [{authoritative:true,recoveredFromSeconds:0},false,true],
 ] as const){
  f.objects.set(f.prefix+'manifest',{...base,...(metadata?{metadata}:{})})
  const page=await academyArchiveReader(f.db,{REPLAYS:f.bucket},uid,emptyAcademy()).inspect({...f.selection,kind:'replay-info'})
  assert.equal(page.available,true);assert.equal(page.complete,complete,JSON.stringify(metadata));assert.equal(page.recovered,recovered)
 }
})

test('a partial mirror does not hide the same owners complete native tape',async t=>{
 const f=tapeFixture([{frames:[{seconds:0,forces:[]}],events:[{seconds:0,type:'command',percentage:25}]}]);t.after(()=>f.sql.close())
 f.objects.set(f.prefix+'manifest',{generation:'complete-generation',chunks:1,start:0,metadata:{authoritative:false}})
 const native=`training-v2/${uid}/${id}/`
 f.objects.set(native+'manifest',{generationId:'native-generation',chunkCount:1,complete:true,authoritative:true})
 f.objects.set(native+'native-generation/0',{frames:[{seconds:0,forces:[]}],events:[{seconds:0,type:'command',percentage:50}]})
 const reader=academyArchiveReader(f.db,{REPLAYS:f.bucket},uid,emptyAcademy()),info=await reader.inspect({...f.selection,kind:'replay-info'})
 assert.equal(info.complete,true);assert.equal(info.recovered,false)
 assert.equal((await reader.inspect(f.selection)).orders[0].percentage,50)
})

test('finished brigade room tape is complete only for its member with all recorder loss counters clear',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const recording={archiveId:id,winner:'blue',startSeconds:0,durationSeconds:10,droppedFrames:0,droppedEvents:0,droppedCommands:0,frames:[{seconds:0,forces:[]}],events:[{seconds:1,kind:'command',side:'blue',percent:50}]}
 f.sql.prepare('INSERT INTO brigade_rooms(code,host_uid,config,status,created_at,updated_at,snapshot) VALUES(?,?,?,?,?,?,?)').run('ROOM12',uid,'{}','finished',now,now,JSON.stringify({recording}))
 f.sql.prepare('INSERT INTO brigade_members(room,uid,side,sector,nickname,seen) VALUES(?,?,?,?,?,?)').run('ROOM12',uid,'blue',-1,'Командир',now)
 const env={REPLAYS:{async get(){return null}}},selection={source:'reports',id,kind:'replay-info'}
 const reader=academyArchiveReader(f.db,env,uid)
 assert.equal((await reader.inspect(selection)).complete,true)
 assert.equal((await reader.inspect({...selection,kind:'orders'})).orders[0].percent,50)
 const frames=Array.from({length:3},(_,i)=>({seconds:i,forces:[],notes:'preserved'.repeat(30)}))
 const packed=packBrigadeFrames(frames as any)
 assert.ok(!Array.isArray(packed))
 f.sql.prepare('UPDATE brigade_rooms SET snapshot=? WHERE code=?').run(JSON.stringify({recording:{...recording,frames:packed}}),'ROOM12')
 const packedPage=await academyArchiveReader(f.db,env,uid).inspect({...selection,kind:'replay',chunk:0})
 assert.deepEqual(packedPage.frames.value,frames)

 recording.droppedCommands=1
 f.sql.prepare('UPDATE brigade_rooms SET snapshot=? WHERE code=?').run(JSON.stringify({recording}),'ROOM12')
 const partial=await academyArchiveReader(f.db,env,uid).inspect(selection)
 assert.equal(partial.available,true);assert.equal(partial.complete,false);assert.equal(partial.recovered,true)
 f.report('reports','stranger','Сам по себе отчёт не даёт членство',9)
 assert.equal((await academyArchiveReader(f.db,env,'stranger').inspect(selection)).available,false)
})

test('district one inspection preserves real battalion frame objects and unscoped commands',async t=>{
 const frames=[0,10].map(seconds=>({seconds,forces:[{id:'group',side:'red',kind:'column',x:2+seconds,y:3,troops:25}],artillery:[{id:'gun',side:'blue',x:4,y:18,hp:8}]}))
 const events=[{seconds:1,type:'command',side:'red',percentage:50,from:{col:2,row:3},to:{col:4,row:6}}]
 const f=tapeFixture([{frames,events}]);t.after(()=>f.sql.close())
 const page=await f.reader.inspect({...f.selection,kind:'replay',sector:1,seconds:1})
 assert.deepEqual(page.frames.value,frames);assert.equal(page.frames.value[0].available,undefined)
 assert.deepEqual(page.orders.value,events);assert.deepEqual(page.events.value,events)
 const field=await f.reader.inspect({...f.selection,kind:'replay',sector:1,path:'frames.0.forces'})
 assert.equal(field.value[0].id,'group')
 await assert.rejects(f.reader.inspect({...f.selection,kind:'replay',sector:2}),/только район 1/)
})

test('district one championship inspection retains unit tuples and recorded orders',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const reader=academyArchiveReader(f.db,{},uid,emptyAcademy())
 const page=await reader.inspect({...f.ref,kind:'replay',sector:1,seconds:52})
 assert.deepEqual(page.frames.value[0].units,[['gun','blue','gun',2,18,8]])
 assert.equal(page.orders.value[0].action,'moveGun');assert.equal(page.events.value[0].action,'moveGun')
})

test('brigade district inspection still selects only the requested nested district',async t=>{
 const f=tapeFixture([{frames:[{seconds:0,forces:[[[0,1,200,300,2500,3]],[[1,1,800,900,1500,0]]],forceIds:[[11],[22]],guns:[[],[]]}],events:[{seconds:1,kind:'command',sector:0,percent:25},{seconds:2,kind:'command',sector:1,percent:50}]}],'brigade');t.after(()=>f.sql.close())
 const page=await f.reader.inspect({...f.selection,kind:'replay',sector:2})
 assert.deepEqual(page.frames.value[0].forces,[{id:22,side:'red',kind:1,x:8,y:9,troops:15}])
 assert.deepEqual(page.orders.value.map((e:any)=>e.percent),[50])
})

test('archive storage failure and absent committed block are not labelled as a missing recording',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const selection={source:'enemy-reports',id,kind:'replay'}
 for(const env of [{},{REPLAYS:{async get(){throw new Error('network unavailable')}}}]){
  await assert.rejects(academyArchiveReader(f.db,env,uid).inspect(selection),(e:any)=>e.status===503&&e.code==='REPLAY_STORAGE_UNAVAILABLE')
 }
 const missing=await academyArchiveReader(f.db,{REPLAYS:{async get(){return null}}},uid).inspect(selection)
 assert.equal(missing.available,false);assert.equal(missing.status,'missing');assert.equal(missing.code,'REPLAY_NOT_FOUND')
 const env={REPLAYS:{async get(key:string){return key.endsWith('/manifest')?{json:async()=>({generation:'lost-block-generation',chunks:1,metadata:{authoritative:true}})}:null}}}
 await assert.rejects(academyArchiveReader(f.db,env,uid).inspect(selection),(e:any)=>e.status===503&&e.code==='REPLAY_CHUNK_UNAVAILABLE')
})

test('raw replay nextPage traverses unequal frame and event counts without skips, rejects a switched generation',async t=>{
 const blocks=Array.from({length:6},(_,chunk)=>({
  frames:Array.from({length:chunk+1},(_,i)=>({seconds:100*chunk+i,id:'frame'+chunk+'-'+i,forces:[]})),
  events:Array.from({length:chunk%2?1:43},(_,i)=>({seconds:100*chunk+i,id:'event'+chunk+'-'+i,type:'arrival'}))
 }))
 const f=tapeFixture(blocks);t.after(()=>f.sql.close())
 let next:any={...f.selection,kind:'replay',chunk:0},cursor:any
 const frames:any[]=[],events:any[]=[]
 do{
  const page=await f.reader.inspect(next)
  assert.equal(page.wholeBattle,false)
  assert.ok(page.frames.value.length<=12&&page.orders.value.length<=12)
  frames.push(...page.frames.value);events.push(...page.orders.value)
  next=page.nextPage;cursor??=next
 }while(next)
 assert.deepEqual(frames,blocks.flatMap(b=>b.frames));assert.deepEqual(events,blocks.flatMap(b=>b.events))
 f.objects.get(f.prefix+'manifest').generation='different-generation'
 await assert.rejects(academyArchiveReader(f.db,{REPLAYS:f.bucket},uid).inspect(cursor),{code:'REPLAY_GENERATION_CHANGED'})
})

test('automatic review reads the same mirror as the attached report and never a same-id brigade tape',async t=>{
 const {tacticalReplayPage}=await import('../server/tactics')
 const f=tapeFixture([{frames:[{seconds:0}],events:[{seconds:0,type:'command',id:'expected'}]}]);t.after(()=>f.sql.close())
 f.objects.set('tactics/'+uid+'/'+id+'/manifest',{generation:'other',chunks:1,start:0})
 f.objects.set('tactics/'+uid+'/'+id+'/other/0',{frames:[],events:[{id:'wrong-battle'}]})
 const evidence={source:'enemy-reports',report:{id}}
 const page=await tacticalReplayPage(f.db,{REPLAYS:f.bucket},uid,evidence,0)
 assert.equal(page.block.events[0].id,'expected');assert.equal(page.done,true)
 f.objects.delete(f.prefix+'complete-generation/0')
 assert.equal((await tacticalReplayPage(f.db,{REPLAYS:f.bucket},uid,evidence,0)).waiting,true)
 const orders=await f.reader.inspect(f.selection)
 assert.equal(orders.coverage.recordingComplete,false);assert.equal(orders.coverage.missingChunk,0)
 const context:any=await conversationArchive(f.db,uid,emptyAcademy(),f.reader,'На 00:01',{source:'enemy-reports',id})
 assert.equal(context.excerpt.code,'REPLAY_CHUNK_UNAVAILABLE');assert.equal(context.ref.id,id)
})

test('battle review in the Academy inspects the attached owner report, reaching a late unsummarized event; retired services make no model call',async t=>{
 const f=tapeFixture([{frames:[{seconds:0}],events:[]},{frames:[{seconds:31}],events:[{seconds:31,kind:'command',id:'late-exact-only'}]}],'brigade')
 t.after(()=>f.sql.close())
 for(const institution of ['staff','service','academy']){
  let calls=0
  const fetcher:typeof fetch=async(_url,init)=>{
   const request=JSON.parse(String(init?.body))
   assert.ok(request.text.format.schema.properties.inspect)
   if(calls===0)assert.doesNotMatch(JSON.stringify(request.input),/late-exact-only/)
   else assert.match(JSON.stringify(request.input),/late-exact-only/)
   const result=calls++===0?{text:'',inspect:JSON.stringify({kind:'replay',chunk:1}),proposedAction:null}:{text:'Проверен только эпизод на 31-й секунде.',inspect:null,proposedAction:null}
   return Response.json({status:'completed',usage:{input_tokens:10,output_tokens:10},output:[{content:[{type:'output_text',text:JSON.stringify(result)}]}]})
  }
  const body={institution,action:'chat',text:'Проверьте повтор боя.',requestId:'report-dialogue-'+institution,reportId:id,reportSource:'reports'}
  const call=()=>handleAcademy({db:f.db,uid,body,env:{REPLAYS:f.bucket,OPENAI_API_KEY:'fixture'},now,fetcher,request:new Request('https://game.test/api/brigade/academy',{method:'POST'})})
  if(institution!=='academy'){await assert.rejects(call(),(error:any)=>error.status===400);assert.equal(calls,0);continue}
  const result=await call()
  assert.equal(calls,2);assert.match(result.state.chats[institution].at(-1).text,/31-й/)
 }
})

test('order cursor carries the exact selection and refuses another generation across reader sessions',async t=>{
 const blocks=Array.from({length:5},(_,seconds)=>({frames:[{seconds}],events:['blue','red'].map(side=>({seconds,side,type:'command',id:side+seconds}))}))
 const f=tapeFixture(blocks);t.after(()=>f.sql.close())
 const first=await f.reader.inspect({...f.selection,seconds:0,untilSeconds:3,side:'red',sector:1})
 const other=()=>academyArchiveReader(f.db,{REPLAYS:f.bucket},uid)
 const page=await other().inspect(JSON.parse(JSON.stringify(first.nextPage)))
 assert.deepEqual(page.orders.map((o:any)=>o.id),['red3'])
 f.objects.get(f.prefix+'manifest').generation='other-generation'
 await assert.rejects(other().inspect(first.nextPage),{code:'REPLAY_GENERATION_CHANGED'})
})

test('next institution exchange can resume the same report using the saved server cursor without retaining frames',async t=>{
 const f=tapeFixture(Array.from({length:3},(_,n)=>({frames:[{seconds:n}],events:[{seconds:n,id:'raw-only-'+n}]})),'brigade')
 t.after(()=>f.sql.close())
 for(let i=0;i<2;i++){
  let calls=0
  const fetcher:typeof fetch=async(_url,init)=>{
   const request=JSON.parse(String(init?.body)),prefix='Прикреплённый бой из архива: '
   const attached=JSON.parse(request.input.find((m:any)=>m.content.startsWith(prefix)).content.slice(prefix.length))
   const cursor=i===0?{kind:'replay',chunk:1}:attached.archiveNext
   if(i===1)assert.equal(cursor.chunk,2)
   if(calls)assert.ok(JSON.stringify(request.input).includes('raw-only-'+(i+1)))
   const result=calls++===0?{text:'',inspect:JSON.stringify(cursor),proposedAction:null}:{text:'Проверена одна страница.',inspect:null,proposedAction:null}
   return Response.json({status:'completed',usage:{input_tokens:10,output_tokens:10},output:[{content:[{type:'output_text',text:JSON.stringify(result)}]}]})
  }
  const body={institution:'academy',action:'chat',text:i?'Продолжите.':'Проверьте повтор.',requestId:'resume-dialogue-'+i,reportId:id,reportSource:'reports'}
  const result=await handleAcademy({db:f.db,uid,body,env:{REPLAYS:f.bucket,OPENAI_API_KEY:'fixture'},now:now+i*6000,fetcher,request:new Request('https://game.test/api/brigade/academy',{method:'POST'})})
  const saved=result.state.chats.academy.at(-1)
  assert.equal(calls,2);assert.equal(saved.archiveNext?.chunk,i?undefined:2)
  assert.doesNotMatch(JSON.stringify(saved),/raw-only-/)
 }
})

test('compact brigade routes keep their numeric encoding on raw pages and exact grid paths in district inspection',async t=>{
 const paths={'27':[191,181,171,172,173]},frame={seconds:4,packedForces:['','',''],forces:[],forceIds:[[],[],[]],pathCells:[paths,{},{}],guns:[[],[],[]]}
 const f=tapeFixture([{frames:[frame],events:[]}],'brigade');t.after(()=>f.sql.close())
 const full=await f.reader.inspect({...f.selection,kind:'replay',chunk:0})
 assert.deepEqual(full.frames.value[0].pathCells,[paths,{},{}]);assert.equal(full.pathEncoding.cell,'row * 10 + col')
 const cells=await f.reader.inspect({...f.selection,kind:'replay',chunk:0,path:'frames.0.pathCells.0.27'})
 assert.deepEqual(cells.value,paths['27']);assert.equal(cells.pathEncoding.row,'floor(cell / 10)')
 const district=await f.reader.inspect({...f.selection,kind:'replay',chunk:0,sector:1})
 assert.deepEqual(district.frames.value[0].paths['27'],[{col:1,row:19},{col:1,row:18},{col:1,row:17},{col:2,row:17},{col:3,row:17}])
 const decodedPage=await f.reader.inspect({...f.selection,kind:'replay',chunk:0,sector:1,path:'frames.0.paths.27'})
 assert.deepEqual(decodedPage.value,district.frames.value[0].paths['27'])
 assert.deepEqual(f.objects.get(f.prefix+'complete-generation/0').frames[0],frame,'inspection never rewrites archived bytes')
})
