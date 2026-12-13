import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {rememberBattle,readCommanderMemory,rememberedConversation} from '../server/commander-memory.mjs'
import {handleEnemyAdvisor} from '../server/enemy-advisor.mjs'
import {defaultEnemyProfile,enemyTuning} from '../src/core/enemy-ai'
import {experiencedTuning} from '../src/core/commander-memory'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {perimeterAssignments} from '../src/core/mechanics/mechanic1/bot'
function database(){
 const sql=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+f,'utf8'))
 const db={prepare(s:string){const q=sql.prepare(s);let a:any[]=[];return{bind(...v:any[]){a=v;return this},async first(){return q.get(...a)??null},async all(){return{results:q.all(...a)}},async run(){return{meta:{changes:Number(q.run(...a).changes)}}}}}};return{sql,db}
}
const duel=(id='TRAIN-memory')=>({id,finishedAt:1000,title:'Победа игрока',count:1,side:'blue',battle:{outcome:'victory',reason:'captured',difficulty:'exam',mapId:'flat-v1'},enemyTactical:{staffFacts:[{category:'maneuver',favorable:false}],episodes:[{title:'Прорыв',seconds:21,decision:'Противник прошёл по флангу',alternative:'Сохранить прикрытие'}]},tactical:{staffFacts:[],episodes:[]}})
test('durable experience is idempotent, owner-scoped and available to a fresh handler without selecting a report',async()=>{
 const {db,sql}=database();try{
 await rememberBattle(db,'a',duel(),'battalion');await rememberBattle(db,'a',duel(),'battalion')
 const p=await readCommanderMemory(db,'a','battalion','enemy');assert.equal(p.officers.staff.battles,1);assert.equal(p.officers.staff.losses,1)
 assert.equal(p.officers.staff.recent[0].id,'TRAIN-memory');assert.deepEqual((await readCommanderMemory(db,'b','battalion','enemy')).officers,{})
 let ctx:any
 await handleEnemyAdvisor({request:new Request('https://test',{method:'POST'}),env:{DB:db,OPENAI_API_KEY:'test'},uid:'a',body:{mode:'battalion',difficulty:'exam',officer:-1,text:'Что ты помнишь?',history:[],apply:false,version:0},code:'enemy-chat',now:10000,fetcher:async(_:any,i:any)=>{ctx=JSON.parse(JSON.parse(i.body).input[0].content.split('Context:\n')[1]);return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Ястреб',text:'Помню обход в TRAIN-memory.'}],changes:[]})}]}]})}})
 assert.equal(ctx.report,null);assert.equal(ctx.persistentMemory.officers.staff.losses,1)
 }finally{sql.close()}
})
test('all lifetime counters survive bounded recent recall and old reports migrate without duplicate experience',async()=>{
 const {db,sql}=database();try{
 for(let i=0;i<8;i++){const r={...duel('TRAIN-old-'+i),finishedAt:i};sql.prepare('INSERT INTO enemy_battle_reports VALUES (?,?,?,?)').run('a',r.id,JSON.stringify(r),i)}
 const a=await readCommanderMemory(db,'a','battalion','enemy'),b=await readCommanderMemory(db,'a','battalion','enemy')
 assert.equal(a.officers.staff.battles,8);assert.equal(b.officers.staff.battles,8);assert.equal(b.officers.staff.recent.length,3);assert.equal(b.officers.staff.recent[0].id,'TRAIN-old-7')
 }finally{sql.close()}
})
test('3-district battles teach only canonical officers 3,4,5 with separate opposing perspectives',async()=>{
 const {db,sql}=database();try{
 const r={id:'BR-memory',finishedAt:1000,title:'ПОБЕДА',count:3,side:'blue',sectors:[{sector:0,artilleryLost:false},{sector:1,artilleryLost:false},{sector:2,artilleryLost:false}],insights:[],enemyDebrief:{title:'ПОРАЖЕНИЕ',sectors:[{sector:0,artilleryLost:false},{sector:1,artilleryLost:true},{sector:2,artilleryLost:false}],insights:[{sector:1,title:'Тыл',observation:'Потеря прикрытия',recommendation:'Усилить заслон'}]}}
 await rememberBattle(db,'a',r,'brigade')
 const e=await readCommanderMemory(db,'a','brigade','enemy'),f=await readCommanderMemory(db,'a','brigade','friendly')
 assert.deepEqual(Object.keys(e.officers).sort(),['3','4','5','staff']);assert.equal(e.officers['4'].pressure.rear,1);assert.equal(e.officers['3'].pressure.rear,0);assert.equal(f.officers.staff.wins,1);assert.equal(e.officers.staff.losses,1)
 assert.equal(e.officers['3'].recent[0].lessons.length,0)
 }finally{sql.close()}
})
test('experience changes actual perimeter force budget without altering clock or accumulating on each read',async()=>{
 const {db,sql}=database();try{
 for(let i=0;i<3;i++)await rememberBattle(db,'a',duel('TRAIN-learn-'+i),'battalion')
 const profile=defaultEnemyProfile();profile.memory={battalion:await readCommanderMemory(db,'a','battalion','enemy')}
 const base=enemyTuning(profile,'battalion','tactical',undefined,false),learned=enemyTuning(profile,'battalion','tactical')
 assert.equal(learned.decisionMs,base.decisionMs);assert.ok(learned.reservePercent>base.reservePercent);assert.deepEqual(enemyTuning(profile,'battalion','tactical'),learned);assert.equal(profile.levels.battalion.tactical.staff.rearDefense,60)
 const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',54)})
 assert.notDeepEqual(perimeterAssignments(g,{tuning:base}),perimeterAssignments(g,{tuning:learned}))
 assert.deepEqual(experiencedTuning(base,undefined),base)
 }finally{sql.close()}
})
test('previous conversations cross sessions and difficulty for same identity but never cross accounts or people',async()=>{
 const {db,sql}=database();try{
 for(const [uid,id,thread] of [['a','session-old','enemy:brigade:basic:4'],['a','session-other','enemy:brigade:exam:3'],['b','session-private','enemy:brigade:basic:4']]){
 sql.prepare('INSERT INTO messenger_sessions VALUES (?,?,?,?,?,?)').run(uid,id,thread,'Разбор',1,2)
 sql.prepare('INSERT INTO messenger_messages(uid,session,id,payload,search) VALUES (?,?,?,?,?)').run(uid,id,id+'-msg',JSON.stringify({text:id,role:'user',at:1}),'разбор')}
 const result=await rememberedConversation(db,'a','brigade',4,'enemy');assert.deepEqual(result.map((m:any)=>m.text),['session-old'])
 }finally{sql.close()}
})
