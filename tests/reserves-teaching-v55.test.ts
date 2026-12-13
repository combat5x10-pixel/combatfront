import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {createBrigade} from '../src/game/brigade/model'
import {reserveIntel,reserveIntelRadius,drawReserveIntel} from '../src/game/brigade/reserve-intel'
import {buildEnemyBattleReport} from '../src/game/enemy/battle-report'
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'
import {readCommanderMemory} from '../server/commander-memory.mjs'
import {operationalMemory} from '../src/core/commander-memory'
import {archiveAdvisorConversation,readMessengerArchive} from '../server/messenger-archive.mjs'
import type {BattleRecord} from '../src/types'
const record:BattleRecord={id:'TRAIN-teaching',roomCode:'TRAIN-teaching',mode:'training',side:'red',mapId:'mining-v1',opponentName:'ИИ',difficulty:'exam',outcome:'victory',reason:'captured',ownLosses:12,enemyLosses:35,finishedAt:5000,durationSeconds:90,replayAvailable:false}
const maps=JSON.parse(readFileSync('server/advisor-context.json','utf8'))
function database(){
 const sqlite=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+f,'utf8'))
 const db:any={prepare(sql:string){const q=sqlite.prepare(sql);let args:any[]=[];return {bind(...v:any[]){args=v;return this},async first(){return q.get(...args)??null},async all(){return {results:q.all(...args)}},async run(){return {meta:{changes:Number(q.run(...args).changes)}}}}},async batch(ss:any[]){sqlite.exec('BEGIN');try{const r=[];for(const s of ss)r.push(await s.run());sqlite.exec('COMMIT');return r}catch(e){sqlite.exec('ROLLBACK');throw e}}};return {db,sqlite}
}
async function call(db:any,body:any,code='reports',options:any={}){const url=new URL('https://test/'+code+(options.query??''));return handleBrigadeAdvisor({request:new Request(url,{method:options.method??'POST'}),env:{DB:db,OPENAI_API_KEY:'fixture'},uid:options.uid??'owner',body,code,url,now:options.now??10000,context:maps,fetcher:options.fetcher})}
const response=()=>Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Верес',text:'Разберём ваш бой на шахтной окраине.',cells:[]}],orders:[]})}]}]})
test('moving reserves follow current district on every front size and both viewing sides, never destination',()=>{
 for(const count of [3,5,7,9] as const)for(const viewer of ['blue','red'] as const){
  const s=createBrigade({count,seed:55,difficulty:'basic',officers:'ai'}),enemy=viewer==='blue'?'red':'blue',offset=(9-count)/2
  s.reserve[enemy].fill(0);s.convoys=[{id:1,side:enemy,from:0,to:count-1,amount:150,kind:'rear',elapsed:0,duration:1,route:[{x:enemy==='red'?1.3:.2,y:(offset+.5)/9},{x:enemy==='red'?1.3:.2,y:(offset+count-.5)/9}]}]
  for(let district=0;district<count;district++){
   s.convoys[0].elapsed=district/(count-1)
   for(let i=0;i<count;i++){const intel=reserveIntel(s,i,viewer);assert.equal(intel[0].stage,i===district?1:0);assert.equal(intel[0].amount,i===district?150:0)}
  }
  s.convoys[0].paused=true;assert.equal(reserveIntel(s,count-1,viewer)[0].stage,2)
 }
})
test('waiting, moving and entering reserves stay distinct and counts are not duplicated',()=>{
 const s=createBrigade({count:9,seed:55,difficulty:'basic',officers:'ai'});s.reserve.red.fill(0);s.reserve.red[4]=80
 s.convoys=[{id:1,side:'red',from:0,to:8,kind:'rear',amount:120,elapsed:0,duration:1,route:[{x:1.3,y:.5}]},{id:2,side:'red',from:4,to:4,kind:'reinforce',amount:250,elapsed:0,duration:1,route:[{x:.99,y:.5}]}]
 assert.deepEqual(reserveIntel(s,4,'blue').map(i=>[i.stage,i.amount]),[[1,120],[2,80],[5,250]])
 assert.deepEqual([99,100,249,250,500,700].map(reserveIntelRadius),[8,11,11,14,14,14])
})
test('only moving quarter rotates; stopped half and entering full remain still',()=>{
 const angles=(stage:0|1|2|3,seconds:number)=>{const calls:any[]=[];const c:any={save(){},restore(){},beginPath(){},closePath(){},fill(){},stroke(){},moveTo(){},arc(...args:any[]){calls.push(args)}};drawReserveIntel(c,50,50,stage,120,seconds);return calls}
 const a=angles(1,0),b=angles(1,1);assert.notEqual(a[1][3],b[1][3]);assert.equal(a[1][4]-a[1][3],Math.PI/2)
 for(const stage of [0,2,3] as const)assert.deepEqual(angles(stage,0),angles(stage,1))
})
test('staff accepts Battalion training/online reports and never counts their participants as brigade officers',async()=>{
 const {db,sqlite}=database();try{
  for(const mode of ['training','online'] as const){const report=buildEnemyBattleReport({...record,id:mode==='training'?record.id:'ONLINE-teaching',mode},null);assert.ok(JSON.stringify(report).length<350000);await call(db,{report});await call(db,{report})}
  const list=await call(db,{},'reports',{method:'GET'});assert.equal(list.reports.length,2);assert.deepEqual(list.experienceIds,[])
  const memory=await readCommanderMemory(db,'owner','brigade','friendly');assert.deepEqual(memory.officers,{})
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM commander_experience').get()!.n,0)
  await assert.rejects(()=>call(db,{},'reports',{method:'GET',uid:'other',query:'?id='+record.id}),/не найден/)
 }finally{sqlite.close()}
})
test('whole staff and distant personal officer receive complete player example, correct map and persistent quoted archive',async()=>{
 const {db,sqlite}=database();try{
 const report=buildEnemyBattleReport(record,null);report.insights=[{id:'flank-20',seconds:20,sector:0,title:'Обход',observation:'Игрок прошёл по флангу',severity:'info',role:'battalion'}];await call(db,{report})
 for(const thread of ['group','0','8']){let ctx:any;const body={thread,text:'Почему этот фланг?',history:[],version:0,reportId:report.id,replyTo:{id:'message-quote',speaker:'Комбриг',text:'Разберём обход.',reportId:report.id},archive:{session:'session-'+thread,requestId:'request-'+thread}}
 const result=await archiveAdvisorConversation({db,uid:'owner',body,code:'advisor',now:10000,run:()=>call(db,body,'advisor',{now:10000+Number(thread==='group'?0:Number(thread)+1)*2000,fetcher:async(_:any,i:any)=>{ctx=JSON.parse(JSON.parse(i.body).input[0].content.split('AuthoritativeContext:\n')[1]);return response()}})})
 assert.equal(ctx.reportUse,'studied-battalion-example');assert.equal(ctx.reportDistrict,null);assert.equal(ctx.report.side,'red');assert.equal(ctx.report.insights[0].id,'flank-20');assert.equal(ctx.report.terrain.allPoints.length,200);assert.equal(ctx.discussionOnly,false);assert.equal(result.report.id,report.id)
 const archive=await readMessengerArchive({db,uid:'owner',url:new URL('https://test/?thread=brigade:'+thread+'&session=session-'+thread)});assert.equal(archive.messages[0].report.battle.id,report.id)
 }
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM brigade_briefings').get()!.n,0)
 }finally{sqlite.close()}
})
test('studied lesson persists across resends/sessions, stays account-scoped and leaves orders and battle counters unchanged',async()=>{
 const {db,sqlite}=database();try{
 const report=buildEnemyBattleReport(record,null);await call(db,{report});await call(db,{id:report.id,note:'Проверить прикрытие тыла перед обходом.',thread:'group'})
 const saved=await call(db,{},'reports',{method:'GET',query:'?id='+report.id});await call(db,{report:saved.report})
 const memory=await readCommanderMemory(db,'owner','brigade','friendly');assert.equal(memory.studiedLessons.length,1);assert.equal(memory.studiedLessons[0].source,'studied:group');assert.deepEqual(memory.officers,{})
 assert.equal((await readCommanderMemory(db,'other','brigade','friendly')).studiedLessons.length,0)
 assert.equal((await readCommanderMemory(db,'owner','brigade','enemy')).studiedLessons.length,0)
 assert.equal(operationalMemory(memory).studiedLessons,undefined)
 await assert.rejects(()=>call(db,{id:report.id,note:'Чужой урок',thread:'group'},'reports',{uid:'other'}),/не найден/)
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM brigade_briefings').get()!.n,0)
 }finally{sqlite.close()}
})
