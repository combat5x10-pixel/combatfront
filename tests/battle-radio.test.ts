import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {readCommanderBattles} from '../server/commander-battle.mjs'
import {directBattleKind,directBattleOrders,deliverBattleOrders} from '../server/battle-radio.mjs'
import {handleEnemyAdvisor} from '../server/enemy-advisor.mjs'
import {handleAcademy,runAcademyEvaluation} from '../server/academy'
import {readAcademyState} from '../server/academy-history.mjs'
import {emptyAcademy,COMMANDERS} from '../src/game/academy/domain'
import {createTournament,tournamentFixtures,startTournamentBout,checkpointIntegrity,enqueueTournamentDirectives,advanceTournamentBout} from '../src/game/academy/benchmarks'
import {enemyDefaults} from '../src/core/enemy-ai'
const names=['Ястреб','Клин','Рысь','Шторм','Кремень','Сова','Бастион','Тайфун','Барс']
const request=new Request('https://game.test/api/brigade/enemy-chat',{method:'POST'})
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync('drizzle/0013_academy.sql','utf8'));sql.exec('CREATE TABLE enemy_profiles(uid TEXT,payload TEXT,version INTEGER);CREATE TABLE brigade_briefings(uid TEXT,payload TEXT,version INTEGER);CREATE TABLE commander_experience(uid TEXT,id TEXT,mode TEXT,payload TEXT,finished_at INTEGER);');
 let intercept:(()=>void)|undefined
 const db:any={prepare(query:string){const statement=sql.prepare(query);let args:any[]=[];return{bind(...values:any[]){args=values;return this},async first(){return statement.get(...args)??null},async all(){return{results:statement.all(...args)}},async run(){return{meta:{changes:Number(statement.run(...args).changes)}}}}},async batch(statements:any[]){if(intercept){const fn=intercept;intercept=undefined;fn()}sql.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}}
 const readRaw=()=>{const row:any=sql.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').get('owner');return {...JSON.parse(row.payload),version:row.version}}
 const read=()=>readAcademyState(db,'owner')
 const state=emptyAcademy(),season=createTournament('exam',99,3),battle=tournamentFixtures(99,3)[0];
 const policies=Object.fromEntries(COMMANDERS.map(c=>[c.id,enemyDefaults('exam')])) as any;
 season.status='running';season.checkpoint=startTournamentBout(battle,policies,'exam');state.tournaments=[season];state.computeBudget={day:Math.floor(1800000000000/86400000),used:320};
 sql.prepare('INSERT INTO academy_accounts(uid,payload,version,updated_at) VALUES(?,?,1,0)').run('owner',JSON.stringify(state));
 return {sql,db,read,readRaw,battle,season,intercept(fn:()=>void){intercept=fn},close(){sql.close()}}
}
test('screenshot exhortation is an actual directive; questions, negation and quotations are not',()=>{
 assert.equal(directBattleKind('Так а чего ты не атакуешь? У тебя преимущество, доведи до конца матч, побеждай!!!'),'attack')
 for(const text of ['Почему ты не атакуешь?','Не атакуй сейчас','Только обсудим: атакуй','Он сказал «атакуй»','Что если атаковать сейчас?'])assert.equal(directBattleKind(text),null,text)
})
test('Marshal staff radio reaches the brigadier controller and records an actual applied order',async()=>{const f=fixture();try{
 const state=(await f.read()),cp=state.tournaments[0].checkpoint
 cp.fixture.blue='brigadier-ai';cp.fixture.red='enemy:7'
 cp.integrity=checkpointIntegrity(cp)
 f.sql.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(state),'owner')
 const live=await readCommanderBattles(f.db,'owner','enemy',null,names,1)
 const delivered=await deliverBattleOrders({db:f.db,uid:'owner',live,orders:directBattleOrders('Атакуй сейчас',live),text:'Атакуй сейчас',requestId:'marshal-radio',now:2})
 assert.equal(delivered.accepted.length,1)
 const queued=(await f.read())
 const next=advanceTournamentBout(enqueueTournamentDirectives(queued.tournaments[0].checkpoint,queued.pendingBattleOrders.map(p=>p.directive)),1200)
 const record=next.checkpoint.liveOrders![0]
 assert.equal(record.commander,'brigadier-ai');assert.ok(record.appliedTick!==undefined)
 assert.ok(record.actions>0);assert.ok(record.firstActionTick!==undefined)
 assert.equal(next.checkpoint.policyFingerprints.blue,cp.policyFingerprints.blue)
 }finally{f.close()}})
test('radio CAS accepts once, same owner/identity/fixture, and rejects mismatched duplicate',async()=>{const f=fixture();try{
 const id=f.battle.red;const [faction,index]=id.split(':');const list=faction==='enemy'?names:COMMANDERS.filter(c=>c.id.startsWith('friendly:')).map(c=>c.name);
 const live=await readCommanderBattles(f.db,'owner',faction,Number(index),list,1),text='Атакуй сейчас';const orders=directBattleOrders(text,live)
 const send=()=>deliverBattleOrders({db:f.db,uid:'owner',live,orders,text,requestId:'stable-turn',now:2})
 assert.equal((await send()).accepted.length,1);assert.equal((await send()).accepted.length,1);assert.equal((await f.read()).pendingBattleOrders.length,1)
 await assert.rejects(()=>deliverBattleOrders({db:f.db,uid:'owner',live,orders:[{officer:Number(index),kind:'defend'}],text:'Держи оборону',requestId:'stable-turn',now:3}),/другое указание/)
 assert.equal((await f.read()).pendingBattleOrders[0].directive.kind,'attack')
 }finally{f.close()}})
test('full server handoff consumes radio and records real actions even with new-trial budget exhausted',async()=>{const f=fixture();try{
 const [faction,index]=f.battle.red.split(':'),list=COMMANDERS.filter(c=>c.id.startsWith(faction+':')).map(c=>c.name)
 const live=await readCommanderBattles(f.db,'owner',faction,Number(index),list,1),before=(await f.read()).tournaments[0].checkpoint.policyFingerprints
 await deliverBattleOrders({db:f.db,uid:'owner',live,orders:[{officer:Number(index),kind:'attack'}],text:'Атакуй',requestId:'handoff',now:2})
 await runAcademyEvaluation(f.db,'owner',1800000000000,1500,'tournament')
 const state=(await f.read()),cp=state.tournaments[0].checkpoint;assert.equal(state.pendingBattleOrders.length,0);assert.deepEqual(cp.policyFingerprints,before);assert.ok(cp.liveOrders[0].actions>0);assert.ok(cp.liveOrders[0].firstActions.length>0);assert.equal(state.computeBudget.used,320)
 }finally{f.close()}})
test('concurrent account update is retried without overwriting it',async()=>{const f=fixture();try{
 const [faction,index]=f.battle.red.split(':'),list=COMMANDERS.filter(c=>c.id.startsWith(faction+':')).map(c=>c.name),live=await readCommanderBattles(f.db,'owner',faction,Number(index),list,1)
 f.intercept(()=>{const s=f.readRaw();s.cycles=987;f.sql.prepare('UPDATE academy_accounts SET payload=?,version=version+1 WHERE uid=?').run(JSON.stringify(s),'owner')})
 await deliverBattleOrders({db:f.db,uid:'owner',live,orders:[{officer:Number(index),kind:'attack'}],text:'Атакуй',requestId:'retry',now:2});assert.equal((await f.read()).cycles,987);assert.equal((await f.read()).pendingBattleOrders.length,1)
 }finally{f.close()}})
test('enemy handler saves screenshot instruction using stable archived request ID and no model',async()=>{const f=fixture();try{
 const state=(await f.read()),cp=state.tournaments[0].checkpoint;cp.fixture.red='enemy:7';state.tournaments[0].checkpoint=cp;f.sql.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(state),'owner');
 const body={mode:'brigade',difficulty:'exam',officer:7,version:0,text:'У тебя преимущество, доведи до конца матч, побеждай!!!',history:[],archive:{requestId:'stable-archive-id'}}
 const result=await handleEnemyAdvisor({request,env:{DB:f.db,OPENAI_API_KEY:'test'},uid:'owner',body,code:'enemy-chat',now:2,fetcher:async()=>{throw Error('must not call model')}})
 assert.match(result.replies[0].text,/текущем матче/);assert.equal((await f.read()).pendingBattleOrders[0].directive.id,'stable-archive-id:enemy:7');assert.equal(result.accepted.length,0)
 }finally{f.close()}})

test('the Academy forwards an explicitly named instruction while a match computation holds its lease; the retired General Staff cannot',async()=>{const f=fixture();try{
 const state=(await f.read());state.evaluationLeaseUntil=1800000010000;f.sql.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(state),'owner');
 const name=COMMANDERS.find(c=>c.id===f.battle.red)!.name;
 const result=await handleAcademy({db:f.db,uid:'owner',request:new Request('https://game.test/api/brigade/academy',{method:'POST'}),body:{institution:'academy',action:'chat',requestId:'academy-radio-test',text:`${name}, атакуй сейчас!`},now:1800000000000,fetcher:async()=>{throw Error('direct instruction must not call model')}});
 assert.equal((await f.read()).pendingBattleOrders[0].directive.commander,f.battle.red);assert.match(result.state.chats.academy.at(-1).text,/Передал указание в текущий бой/);
 await assert.rejects(handleAcademy({db:f.db,uid:'owner',request:new Request('https://game.test/api/brigade/academy',{method:'POST'}),body:{institution:'staff',action:'chat',requestId:'staff-radio-test',text:`${name}, атакуй сейчас!`},now:1800000000500,fetcher:async()=>{throw Error('retired role must not call model')}}),(e:any)=>e.status===400);
 assert.equal((await f.read()).pendingBattleOrders.length,1);
 }finally{f.close()}})
