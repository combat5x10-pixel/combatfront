import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {handleEnemyReports,enemySelectedReport,validEnemyBattleReport} from '../server/enemy-reports.mjs'
import {handleEnemyAdvisor} from '../server/enemy-advisor.mjs'
import {archiveAdvisorConversation,readMessengerArchive} from '../server/messenger-archive.mjs'
import {buildEnemyBattleReport,enemyBattleReportTitle} from '../src/game/enemy/battle-report'
import {readOrCreateEnemyReport} from '../src/game/enemy/report-reader'
import {mergeReportItems} from '../src/game/brigade/report-selection'
import {normalizeBattleRecord} from '../src/game/runtimeValidation'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState,deployTroops} from '../src/core/mechanics/mechanic1/update'
import {createMatchConfig} from '../src/core/match'
import {createReplayTracker,observeReplayState,canonicalizeReplayTerminalEvent} from '../src/game/replayRecorder'
import type {BattleRecord,ReplayRecording} from '../src/types'
function database(){
 const sqlite=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+f,'utf8'))
 const db:any={prepare(sql:string){const q=sqlite.prepare(sql);let args:any[]=[];return {bind(...v:any[]){args=v;return this},async first(){return q.get(...args)??null},async all(){return {results:q.all(...args)}},async run(){const r=q.run(...args);return {meta:{changes:Number(r.changes)}}}}},async batch(ss:any[]){sqlite.exec('BEGIN');try{const r=[];for(const s of ss)r.push(await s.run());sqlite.exec('COMMIT');return r}catch(e){sqlite.exec('ROLLBACK');throw e}}};return {db,sqlite}
}
const record:BattleRecord={id:'TRAIN-test',roomCode:'TRAIN-test',mode:'training',side:'blue',mapId:'mining-v1',opponentName:'ИИ',difficulty:'exam',outcome:'victory',reason:'captured',ownLosses:12,enemyLosses:35,finishedAt:5000,durationSeconds:90,replayAvailable:false}
const report=()=>buildEnemyBattleReport(record,null)
const upload=(db:any,r:any,uid='owner')=>handleEnemyReports({request:new Request('https://game.test',{method:'POST'}),db,uid,body:{report:r},url:new URL('https://game.test')})
async function chat(db:any,body:any,fetcher:any,now=10000){return handleEnemyAdvisor({request:new Request('https://game.test',{method:'POST'}),env:{DB:db,OPENAI_API_KEY:'fake'},uid:'owner',code:'enemy-chat',now,body:{mode:'battalion',difficulty:'exam',officer:-1,text:'Почему ты проиграл?',history:[],apply:false,version:0,...body},fetcher})}
const answer=()=>Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Ястреб',text:'В этом бою моя сторона проиграла.'}],changes:[]})}]}]})
test('single-map report preserves real outcome and explicitly distinguishes missing replay from causal evidence',()=>{
 const r=report();assert.equal(r.count,1);assert.equal(r.side,'blue');assert.equal(r.battle.enemyLosses,35);assert.equal(r.tactical,null);assert.match(r.conclusion,/причины исхода.*нельзя/);assert.deepEqual(r.insights,[])
})
// Exercise the real journal normalizer, replay recorder and report generator.
// Leaving an offline battle deliberately stores "abandoned", not a draw.
for(const withReplay of [false,true])test(`stopped training battle attaches and can be discussed ${withReplay?'with a recorded replay':'without a replay'}`,async()=>{
 const {db,sqlite}=database();try{
 const match=createMatchConfig('mining-v1','blue',731),state=initGameState('blue',{match})
 const tracker=createReplayTracker(),frames=[observeReplayState(tracker,state)]
 assert.ok(deployTroops(state,state.blueBases[0].x,state.blueBases[0].y,3,14,'blue',50))
 for(let tick=0;tick<200;tick++){updateGameState(state,.05);if(tick%10===0)frames.push(observeReplayState(tracker,state))}
 state.phase='ended';state.winner='draw';state.endReason='abandoned'
 frames.push(observeReplayState(tracker,state));canonicalizeReplayTerminalEvent(tracker,state)
 const stopped=normalizeBattleRecord({...record,id:'TRAIN-stopped',roomCode:'TRAIN-stopped',outcome:'abandoned',reason:'abandoned',durationSeconds:state.gameTime,ownLosses:state.stats.casualties.blue,enemyLosses:state.stats.casualties.red,replayAvailable:withReplay})!
 assert.ok(stopped)
 const replay:ReplayRecording={revision:2,authoritative:true,mapId:match.mapId,mapRevision:match.mapRevision,rulesRevision:match.rulesRevision,tickMs:50,durationSeconds:state.gameTime,blueNickname:'Blue',redNickname:'Red',frames,events:tracker.events}
 const r=buildEnemyBattleReport(stopped,withReplay?replay:null)
 assert.equal(validEnemyBattleReport(r),true)
 const get=(id?:string)=>handleEnemyReports({request:new Request('https://game.test'),db,uid:'owner',body:{},url:new URL('https://game.test'+(id?'?id='+id:''))})
 let writes=0
 const store={readSaved:async(id:string)=>(await get(id)).report,findRecord:async()=>stopped,readReplay:async()=>withReplay?replay:null,save:async(report:any)=>{writes++;return upload(db,report)}}
 // Both controls select an ID and use the same loader; exercise a locally
 // listed latest record before upload, then the cloud read on explicit select.
 const latest=mergeReportItems([{...r,title:enemyBattleReportTitle(stopped)}],(await get()).reports)[0]
 assert.match(latest.title,/Бой прекращён/)
 assert.equal((await readOrCreateEnemyReport(latest.id,store)).battle.outcome,'abandoned')
 assert.equal((await readOrCreateEnemyReport(r.id,store)).battle.outcome,'abandoned');assert.equal(writes,1)
 const selected=await enemySelectedReport(db,'owner',{mode:'battalion',reportId:r.id})
 assert.equal(selected.battle.outcome,'abandoned');assert.match(selected.title,/Бой прекращён/);assert.doesNotMatch(selected.title,/Ничья/)
 if(withReplay){assert.ok(selected.battleEvents.length);assert.match(selected.tactical.summary,/Бой прекращён/);assert.match(selected.enemyTactical.summary,/Бой прекращён/)}
 else assert.match(selected.conclusion,/Бой прекращён/)
 let context:any
 const body={mode:'battalion',difficulty:'exam',officer:-1,text:'Разбери последний бой',reportId:r.id,archive:{session:'session-stopped',requestId:'request-stopped'}}
 await archiveAdvisorConversation({db,uid:'owner',body,code:'enemy-chat',now:10000,run:()=>chat(db,body,async(_url:any,init:any)=>{context=JSON.parse(JSON.parse(init.body).input[0].content.split('Context:\n')[1]);return answer()})})
 assert.equal(context.report.battle.outcome,'abandoned')
 const archive=await readMessengerArchive({db,uid:'owner',url:new URL('https://game.test/?thread=enemy:battalion:exam:-1&session=session-stopped')})
 assert.equal(archive.messages[0].report.battle.outcome,'abandoned')
 const memory=JSON.parse(sqlite.prepare('SELECT payload FROM commander_experience WHERE uid=? AND id=?').get('owner',r.id)!.payload as string)
 assert.equal(memory.sides.friendly.staff.outcome,'abandoned');assert.equal(memory.sides.enemy.staff.outcome,'abandoned')
 }finally{sqlite.close()}
})
test('report retrieval preserves authentication, network and server errors without attempting an upload',async()=>{
 for(const status of [401,403,500,503,undefined]){
  const failure=Object.assign(new Error('Недоступно'),{status});let rebuilt=false
  await assert.rejects(()=>readOrCreateEnemyReport(record.id,{
   readSaved:async()=>{throw failure},findRecord:async()=>{rebuilt=true;return record},
   readReplay:async()=>null,save:async()=>{rebuilt=true},
  }),error=>error===failure)
  assert.equal(rebuilt,false)
 }
})
test('report validation names the invalid field without echoing report contents',async()=>{
 const {db,sqlite}=database();try{
 const invalids:[any,RegExp][]=[
  [null,/Отсутствуют данные/],
  [{...report(),battle:{...record,outcome:'private-invalid-outcome'}},/Неизвестный исход/],
  [{...report(),battle:{...record,id:'TRAIN-other'}},/не совпадают/],
  [{...report(),insights:[null]},/список эпизодов/],
  [{...report(),battle:{...record,mode:'online'}},/требуется отчёт учебного/],
  [{...report(),extra:'x'.repeat(16*1024*1024)},/допустимый размер/],
 ]
 for(const [invalid,message] of invalids)await assert.rejects(()=>upload(db,invalid),(error:any)=>{
  assert.equal(error.status,400);assert.match(error.message,message);assert.doesNotMatch(error.message,/private-invalid-outcome/);return true
 })
 }finally{sqlite.close()}
})
test('battalion enemy receives selected owner report and correct opponent perspective; archive retains snapshot',async()=>{
 const {db,sqlite}=database();try{
 const r=report();await upload(db,r);let context:any
 const body={mode:'battalion',difficulty:'exam',officer:-1,text:'Почему ты проиграл?',reportId:r.id,archive:{session:'session-report',requestId:'request-report'}}
 const response=await archiveAdvisorConversation({db,uid:'owner',body,code:'enemy-chat',now:10000,run:()=>chat(db,body,async(_url:any,init:any)=>{const prompt=JSON.parse(init.body).input[0].content;context=JSON.parse(prompt.split('Context:\n')[1]);return answer()})})
 assert.equal(context.commander,'Учебный комбат');assert.deepEqual(context.officers,[]);assert.deepEqual(context.liveBattles,[])
 assert.equal(response.replies[0].officer,'Учебный комбат')
 assert.equal(context.report.battle.id,r.id);assert.equal(context.reportPerspective.playerSide,'blue');assert.equal(context.reportPerspective.enemySide,'red');assert.equal(context.discussionOnly,true)
 assert.equal(response.report.id,r.id);assert.deepEqual(response.accepted,[]);assert.equal(sqlite.prepare('SELECT count(*) n FROM enemy_profiles').get()!.n,0)
 const archive=await readMessengerArchive({db,uid:'owner',url:new URL('https://game.test/?thread=enemy:battalion:exam:-1&session=session-report')});assert.equal(archive.messages[0].report.battle.id,r.id)
 }finally{sqlite.close()}
})
test('brigade enemy receives report events, notes and personal district mapping on smaller front',async()=>{
 const {db,sqlite}=database();try{
 const r={id:'brigade-test',count:3,side:'red',title:'ПОБЕДА',events:[{seconds:35,kind:'arrival',amount:120}],turningPoints:[{significance:'Резерв опоздал'}]}
 sqlite.prepare('INSERT INTO brigade_reports(uid,id,payload,notes,updated_at) VALUES (?,?,?,?,?)').run('owner',r.id,JSON.stringify(r),JSON.stringify([{text:'Проверить прорыв'}]),5000)
 let ctx:any;await chat(db,{mode:'brigade',officer:4,reportId:r.id},async(_u:any,i:any)=>{ctx=JSON.parse(JSON.parse(i.body).input[0].content.split('Context:\n')[1]);return answer()})
 assert.equal(ctx.report.events[0].amount,120);assert.equal(ctx.report.notes[0].text,'Проверить прорыв');assert.equal(ctx.reportPerspective.district,1);assert.equal(ctx.reportPerspective.enemySide,'blue')
 }finally{sqlite.close()}
})
test('report reads and quoted follow-ups are owner-scoped and cannot cross modes',async()=>{
 const {db,sqlite}=database();try{
 await upload(db,report());await assert.rejects(()=>enemySelectedReport(db,'other',{mode:'battalion',reportId:record.id}),/не найден/)
 await assert.rejects(()=>enemySelectedReport(db,'owner',{mode:'brigade',reportId:record.id}),/не найден/)
 const r=await enemySelectedReport(db,'owner',{mode:'battalion',replyTo:{reportId:record.id}});assert.equal(r.id,record.id)
 let fetched=false;await assert.rejects(()=>chat(db,{reportId:'missing-report'},async()=>{fetched=true;return answer()}),/не найден/);assert.equal(fetched,false)
 await assert.rejects(()=>upload(db,{...report(),battle:{...record,mode:'online'}}),/Проверьте/)
 }finally{sqlite.close()}
})
test('saved battalion reports survive session changes and list by actual battle finish time',async()=>{
 const {db,sqlite}=database();try{
 await upload(db,report());await upload(db,{...report(),id:'TRAIN-new',battle:{...record,id:'TRAIN-new'},finishedAt:9000})
 const call=(uid:string)=>handleEnemyReports({request:new Request('https://game.test'),db,uid,body:{},url:new URL('https://game.test')})
 assert.deepEqual((await call('owner')).reports.map((r:any)=>r.id),['TRAIN-new',record.id]);assert.deepEqual((await call('other')).reports,[])
 }finally{sqlite.close()}
})
