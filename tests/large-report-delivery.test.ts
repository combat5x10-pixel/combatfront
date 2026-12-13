import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {handleBrigadeRequest} from '../server/brigade.mjs'
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'
import {handleEnemyReports} from '../server/enemy-reports.mjs'
import {institutionReports} from '../server/institution-reports.mjs'
import {archiveAdvisorConversation,readMessengerArchive} from '../server/messenger-archive.mjs'
import {buildEnemyBattleReport} from '../src/game/enemy/battle-report'

test('large reports survive HTTP upload, D1-sized storage, chat receipt retry and staff access without losing evidence',async()=>{
 const sql=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+file,'utf8'))
 const db:any={prepare(query:string){const statement=sql.prepare(query);let args:any[]=[];return{bind(...values:any[]){args=values;return this},async first(){return statement.get(...args)??null},async all(){return{results:statement.all(...args)}},async run(){for(const value of args)if(typeof value==='string')assert.ok(Buffer.byteLength(value)<2_000_000,'D1 value limit exceeded');return{meta:{changes:Number(statement.run(...args).changes)}}}}},async batch(statements:any[]){sql.exec('BEGIN');try{const results=[];for(const statement of statements)results.push(await statement.run());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}}
 const deps={verifyPlayer:async()=>({uid:'large-owner'}),advisor:handleBrigadeAdvisor,enemyReports:handleEnemyReports}
 const call=(path:string,body?:any)=>handleBrigadeRequest(new Request('https://game.test/api/brigade/'+path,{method:body?'POST':'GET',headers:{authorization:'Bearer large-flow-token'},...(body?{body:JSON.stringify(body)}:{})}),{DB:db},deps)
 try{
  const base=buildEnemyBattleReport({id:'TRAIN-large',roomCode:'TRAIN-large',mode:'training',side:'blue',mapId:'mining-v1',opponentName:'ИИ',difficulty:'exam',outcome:'victory',reason:'captured',ownLosses:12,enemyLosses:35,finishedAt:5000,durationSeconds:400,replayAvailable:false},null)
  const insights=Array.from({length:400},(_,i)=>({id:'event-'+i,title:'Эпизод '+i,observation:('Огонь и движение подтверждены журналом '+i+'. ').repeat(150),seconds:i,sector:i%9}))
  const battalion={...base,insights},brigade={...base,id:'brigade-large',count:9,battleMode:'brigade',battle:undefined,insights}
  assert.ok(JSON.stringify(brigade).length>2_000_000)
  for(const [route,report] of [['enemy-reports',battalion],['reports',battalion],['reports',brigade]] as const){
   const saved=await call(route,{report}),body=await saved.json();assert.equal(saved.status,200,JSON.stringify(body))
   const duplicate=await call(route,{report});assert.equal(duplicate.status,200)
   const read=await call(route+'?id='+report.id),loaded:any=await read.json();assert.equal(read.status,200);assert.deepEqual(loaded.report.insights,insights)
  }
  const rejected=await call('reports',{report:{...brigade,side:'red'}}),rejection:any=await rejected.json()
  assert.equal(rejected.status,409);assert.equal(rejection.code,'REPORT_ID_CONFLICT');assert.equal(rejection.retryable,false);assert.equal(rejection.field,'report.side')
  assert.equal(sql.prepare('SELECT count(*) AS n FROM brigade_reports WHERE uid=? AND id=?').get('large-owner',brigade.id)?.n,1)
  const original:any=await (await call('reports?id='+brigade.id)).json();assert.equal(original.report.side,'blue')
  const invalid=await call('reports',{report:{...brigade,insights:null}}),invalidBody:any=await invalid.json()
  assert.equal(invalid.status,400);assert.equal(invalidBody.field,'report.insights');assert.equal(invalidBody.retryable,false);assert.ok(invalidBody.requestId)
  const staff=await institutionReports(db,'large-owner',{reportId:brigade.id,reportSource:'reports'})
  assert.equal(staff[0].id,brigade.id);assert.ok(staff[0].insights.length>0)
  await assert.rejects(()=>institutionReports(db,'other',{reportId:brigade.id,reportSource:'reports'}),(error:any)=>error.status===404)
  const body={thread:'group',text:'Разберите приложенный отчёт',reportId:brigade.id,archive:{session:'session-large',requestId:'request-large'}}
  let calls=0
  const send=()=>archiveAdvisorConversation({db,uid:'large-owner',code:'advisor',now:10000,body,run:async()=>{calls++;return{replies:[{officer:'Кедр',text:'Материалы получены.'}],accepted:[],profile:{},version:0,report:brigade}}})
  const first=await send(),retry=await send()
  assert.equal(calls,1);assert.deepEqual(first.report.insights,insights);assert.deepEqual(retry.report.insights,insights)
  const archive=await readMessengerArchive({db,uid:'large-owner',url:new URL('https://game.test/?thread=brigade:group&session=session-large')})
  assert.deepEqual(archive.messages[0].report.insights,insights)
  const receipt=await readMessengerArchive({db,uid:'large-owner',url:new URL('https://game.test/?thread=brigade:group&session=session-large&requestId=request-large')})
  assert.deepEqual(receipt.result.report.insights,insights)
 }finally{sql.close()}
})
