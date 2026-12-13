import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleAcademy,academyAfterBattle} from '../server/academy'
import {archiveAcademyState} from '../server/academy-history.mjs'
import {emptyAcademy} from '../src/game/academy/domain'
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync('drizzle/0013_academy.sql','utf8'));sql.exec('CREATE TABLE enemy_battle_reports(uid TEXT,id TEXT,payload TEXT,finished_at INTEGER);CREATE TABLE brigade_reports(uid TEXT,id TEXT,payload TEXT,notes TEXT,updated_at INTEGER);CREATE TABLE enemy_profiles(uid TEXT,payload TEXT);CREATE TABLE brigade_briefings(uid TEXT,payload TEXT);CREATE TABLE commander_experience(uid TEXT,id TEXT,mode TEXT,payload TEXT,finished_at INTEGER);CREATE TABLE service_investigations(uid TEXT,id TEXT,battle_id TEXT,mode TEXT,payload TEXT,version INTEGER DEFAULT 1,updated_at INTEGER)')
 const db:any={prepare(query:string){const statement=sql.prepare(query);let args:any[]=[];return{bind(...values:any[]){args=values;return this},async first(){return statement.get(...args)??null},async all(){return{results:statement.all(...args)}},async run(){return{meta:{changes:Number(statement.run(...args).changes)}}}}},async batch(statements:any[]){sql.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}}
 const read=()=>{const row:any=sql.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get('owner');return row?JSON.parse(row.payload):emptyAcademy()}
 const request=(body:any)=>handleAcademy({db,uid:'owner',body,request:new Request('https://game.test/api/brigade/academy',{method:'POST'}),now:1800000000000})
 return{db,sql,read,request}
}
test('institution permissions reject a settings mutation and keep separate persistent histories',async()=>{const f=fixture();try{
 const response=await f.request({institution:'service',action:'select',requestId:'wrong-role-request',commander:'friendly:0'})
 assert.equal(response.state.selected,'enemy:4');assert.equal(response.state.actions[0].status,'rejected');assert.equal(response.state.chats.staff.length,0);assert.equal(response.state.chats.academy.length,0);assert.equal(f.read().chats.service.length,1)
 const repeat=await f.request({institution:'service',action:'select',requestId:'wrong-role-request',commander:'friendly:0'});assert.equal(repeat.state.actions.length,1)
 }finally{f.sql.close()}})
test('archived action receipts prevent the same request from executing after compaction',async()=>{const f=fixture();try{
 const state=emptyAcademy();state.selected='friendly:2';state.actions=Array.from({length:60},(_,i)=>({id:`old-action-${i}`,at:i,institution:'academy',type:'select',status:'executed',detail:'Prior request'}));await archiveAcademyState(f.db,'owner',state,100)
 assert.equal(f.read().actions.some((a:any)=>a.id==='old-action-0'),false)
 const response=await f.request({institution:'academy',action:'select',requestId:'old-action-0',commander:'enemy:8'})
 assert.equal(response.state.selected,'friendly:2');assert.equal(response.state.version,1)
 }finally{f.sql.close()}})
test('same battle id in different modes preserves source mode and cannot attach the other investigation',async()=>{const f=fixture();try{
 const state=emptyAcademy();state.background=false;await archiveAcademyState(f.db,'owner',state,100)
 const episode={difficulty:'basic',sides:{enemy:{4:{known:true,pressure:{rear:1}}}}}
 f.sql.prepare('INSERT INTO commander_experience VALUES(?,?,?,?,?)').run('owner','same-id','battalion',JSON.stringify(episode),1)
 f.sql.prepare('INSERT INTO service_investigations(uid,battle_id,mode,payload,updated_at) VALUES(?,?,?,?,?)').run('owner','same-id','battalion',JSON.stringify({id:'correct-case',status:'open'}),1)
 f.sql.prepare('INSERT INTO service_investigations(uid,battle_id,mode,payload,updated_at) VALUES(?,?,?,?,?)').run('owner','same-id','brigade',JSON.stringify({id:'wrong-mode-case',status:'open'}),2)
 await academyAfterBattle(f.db,'owner');const saved=f.read()
 assert.equal(saved.lessons[0].source.mode,'battalion');assert.equal(saved.lessons[0].source.rulesVersion,undefined)
 assert.equal(saved.chats.service.length,1);assert.equal(saved.chats.service[0].id,'service-case:correct-case');assert.equal(saved.chats.service[0].reportId,'same-id');assert.doesNotMatch(saved.chats.service[0].text,/correct-case|wrong-mode-case|Статус: open/)
 }finally{f.sql.close()}})

test('staff referral of an attached brigade report targets the observed commander rather than the selected default',async()=>{const f=fixture();try{
 f.sql.exec('CREATE TABLE IF NOT EXISTS brigade_reports(uid TEXT,id TEXT,payload TEXT,notes TEXT,updated_at INTEGER)')
 f.sql.prepare('INSERT INTO brigade_reports(uid,id,payload,notes) VALUES(?,?,?,NULL)').run('owner','attached-battle',JSON.stringify({id:'attached-battle',battleMode:'brigade',count:1,outcome:'defeat'}))
 const actual={difficulty:'exam',sides:{friendly:{2:{known:true,pressure:{rear:1},causes:[{evidenceIds:['gun-hit-42']}]}}}}
 const wrongMode={difficulty:'basic',sides:{enemy:{4:{known:true,pressure:{recon:1}}}}}
 f.sql.prepare('INSERT INTO commander_experience VALUES(?,?,?,?,?)').run('owner','attached-battle','brigade',JSON.stringify(actual),1)
 f.sql.prepare('INSERT INTO commander_experience VALUES(?,?,?,?,?)').run('owner','attached-battle','battalion',JSON.stringify(wrongMode),1)
 const response=await f.request({institution:'staff',action:'refer',requestId:'staff-attach-referral',reportId:'attached-battle',reportSource:'reports'})
 assert.equal(response.state.jobs.length,1)
 assert.equal(response.state.jobs[0].commander,'friendly:2');assert.equal(response.state.jobs[0].difficulty,'exam')
 assert.deepEqual(response.state.lessons[0].evidenceIds,['gun-hit-42'])
 assert.equal(response.state.lessons[0].source.mode,'brigade')
 assert.equal(response.state.actions.at(-1).status,'executed')
 assert.equal(response.state.commanders['enemy:4'].received.length,0)
 }finally{f.sql.close()}})


test('inbox polling returns only this owner messages without scheduling work or mutating state',async()=>{const f=fixture();try{
 const state=emptyAcademy();state.chats.service=[{id:'notice',at:10,role:'assistant',text:'Открыта проверка'}];state.chats.staff=[{id:'sent',at:20,role:'user',text:'Мой вопрос'}];await archiveAcademyState(f.db,'owner',state,100)
 const other=emptyAcademy();other.chats.service=[{id:'private-other',at:99,role:'assistant',text:'Other account'}];await archiveAcademyState(f.db,'other',other,101)
 let workScheduled=false
 const before=structuredClone(f.read())
 const response=await handleAcademy({db:f.db,uid:'owner',body:{},request:new Request('https://game.test/api/brigade/academy?inbox=1'),now:200,waitUntil(){workScheduled=true}})
 assert.equal(workScheduled,false);assert.deepEqual(f.read(),before)
 assert.equal(response.threads.find((t:any)=>t.institution==='staff').lastAt,20)
 assert.deepEqual(response.threads.find((t:any)=>t.institution==='service').messages.map((m:any)=>m.id),['notice'])
 assert.equal('state' in response,false)
 }finally{f.sql.close()}})
