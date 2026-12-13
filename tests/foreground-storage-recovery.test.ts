import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {emptyAcademy} from '../src/game/academy/domain'
import {archiveAcademyState,readAcademyState} from '../server/academy-history.mjs'
import {registerAcademyArchiveStorage,writeWithAcademyStorageRecovery,isAcademyStorageCapacityError} from '../server/academy-storage-recovery.mjs'
import {saveStoredReport,decodeStoredReport} from '../server/report-storage.mjs'
import {archiveAdvisorConversation} from '../server/messenger-archive.mjs'
import {buildEnemyBattleReport} from '../src/game/enemy/battle-report'

async function fullFixture(){
 const sqlite=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+file,'utf8'))
 const db:any={prepare(sql:string){const q=sqlite.prepare(sql);let args:any[]=[];return{bind(...values:any[]){args=values;return this},async first(){return q.get(...args)??null},async all(){return{results:q.all(...args)}},async run(){return{meta:{changes:Number(q.run(...args).changes)}}}}},async batch(items:any[]){sqlite.exec('BEGIN');try{const results=[];for(const item of items)results.push(await item.run());sqlite.exec('COMMIT');return results}catch(error){try{sqlite.exec('ROLLBACK')}catch{}throw error}}}
 const objects=new Map<string,string>(),bucket={async put(key:string,text:string){if(!objects.has(key))objects.set(key,text)},async get(key:string){const text=objects.get(key);return text===undefined?null:{size:Buffer.byteLength(text),text:async()=>text}}}
 let state=emptyAcademy();state.jobs=[{id:'active',commander:'friendly:0',lessonId:'lesson',difficulty:'exam',state:'running',at:1,leaseUntil:99,checkpoint:{rows:[],completedScenarios:0,opaque:'exact old evidence '.repeat(40000)}}] as any
 for(let n=0;n<4;n++){state.jobs[0].checkpoint!.completedScenarios=n;state=await archiveAcademyState(db,'owner',state,n+1)}
 sqlite.exec('CREATE TABLE filler(value BLOB)')
 const pages=Number(sqlite.prepare('PRAGMA page_count').get()!.page_count);sqlite.exec(`PRAGMA max_page_count=${pages}`)
 for(;;)try{sqlite.exec('INSERT INTO filler VALUES(zeroblob(4000))')}catch(error){assert.ok(isAcademyStorageCapacityError(error));break}
 registerAcademyArchiveStorage(db,bucket)
 return{sqlite,db,bucket,objects,state,pages}
}

test('foreground Academy save recovers a physically full database without scheduling or losing history',async()=>{
 const f=await fullFixture();try{
  const next=structuredClone(f.state);next.chats.academy.push({id:'player-message',role:'user',text:'Прикрывай тыл',at:8} as any);next.jobs[0].checkpoint!.completedScenarios=10
  const saved=await archiveAcademyState(f.db,'owner',next,9)
  assert.ok(f.objects.size>0);assert.equal(saved.chats.academy.at(-1)?.text,'Прикрывай тыл')
  assert.deepEqual(await readAcademyState(f.db,'owner'),JSON.parse(JSON.stringify(saved)))
  assert.equal(Number(f.sqlite.prepare('PRAGMA page_count').get()!.page_count),f.pages)
 }finally{f.sqlite.close()}
})

test('a 5MB report survives full D1 recovery and exact readback on the first foreground upload',async()=>{
 const f=await fullFixture();try{
  const report:any=buildEnemyBattleReport({id:'TRAIN-full',roomCode:'TRAIN-full',mode:'training',side:'red',mapId:'mining-v1',opponentName:'ИИ',difficulty:'exam',outcome:'defeat',reason:'captured',ownLosses:200,enemyLosses:150,finishedAt:10000,durationSeconds:240,replayAvailable:false},null)
  report.count=9;report.battleMode='brigade';delete report.battle
  report.insights=Array.from({length:400},(_,i)=>({id:'event-'+i,title:'Эпизод '+i,observation:('Огонь и движение подтверждены журналом '+i+'. ').repeat(200),seconds:i,sector:i%9}))
  assert.ok(Buffer.byteLength(JSON.stringify(report))>5_000_000)
  const saved=await saveStoredReport(f.db,'owner',report,'staff',10_000)
  const row:any=f.sqlite.prepare('SELECT payload FROM brigade_reports WHERE uid=? AND id=?').get('owner',report.id)
  assert.deepEqual(await decodeStoredReport(row.payload),JSON.parse(JSON.stringify({...saved.report,notes:undefined})))
  assert.ok(f.objects.size>0);assert.ok(Buffer.byteLength(row.payload)<1_800_000)
  assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM report_projection_outbox WHERE uid=? AND report_id=?').get('owner',report.id)?.n,2) // memory + registry; the retired Military Police consumer is no longer queued
 }finally{f.sqlite.close()}
})

test('chat acceptance recovers full D1 before generation and duplicate delivery never calls the model twice',async()=>{
 const f=await fullFixture();try{
  let calls=0
  const body={thread:'group',text:'Разбери защиту артиллерии. '.repeat(150),archive:{session:'session-full',requestId:'request-full'}}
  const send=()=>archiveAdvisorConversation({db:f.db,uid:'owner',code:'advisor',now:Date.now(),body,run:async()=>{calls++;return{replies:[{officer:'Кедр',text:'Проверю сохранённую запись.'}],accepted:[],profile:{},version:0}}})
  await send();await send();assert.equal(calls,1);assert.ok(f.objects.size>0)
  const turn:any=f.sqlite.prepare('SELECT state FROM messenger_turns WHERE uid=? AND id=?').get('owner','request-full');assert.equal(turn.state,'complete')
 }finally{f.sqlite.close()}
})

test('unknown write failures never trigger storage cleanup or repeat the operation',async()=>{
 const f=await fullFixture();try{
  let calls=0
  await assert.rejects(()=>writeWithAcademyStorageRecovery(f.db,'owner',async()=>{calls++;throw Error('Network response lost')}),/Network response lost/)
  assert.equal(calls,1);assert.equal(f.objects.size,0)
 }finally{f.sqlite.close()}
})

test('capacity classification follows D1 causes but never treats other database errors as safe to repeat',()=>{
 assert.equal(isAcademyStorageCapacityError(Object.assign(Error('D1_ERROR'),{cause:Error('Exceeded maximum DB size')})),true)
 assert.equal(isAcademyStorageCapacityError(Object.assign(Error('write failed'),{cause:Object.assign(Error('failed'),{code:'SQLITE_FULL'})})),true)
 assert.equal(isAcademyStorageCapacityError(Error('D1_ERROR: database is locked')),false)
 assert.equal(isAcademyStorageCapacityError(Error('network connection lost after commit')),false)
})

test('full archive rejection is explicitly unaccepted; an ambiguous storage failure is not',async()=>{
 for(const [error,accepted] of [[Error('D1_ERROR: Exceeded maximum DB size'),false],[Error('connection lost'),undefined]] as const){
  let calls=0
  const db:any={prepare(){return{bind(){return this},async first(){return null}}},async batch(){throw error}}
  await assert.rejects(()=>archiveAdvisorConversation({db,uid:'owner',code:'advisor',now:1,body:{thread:'group',text:'Сохрани мой вопрос',archive:{session:'session-full',requestId:'request-full'}},run:async()=>{calls++;return{}}}),(failure:any)=>failure.accepted===accepted&&failure.status===503)
  assert.equal(calls,0,'never buy a model response without a durable accepted player message')
 }
})
