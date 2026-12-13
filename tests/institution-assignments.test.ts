import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleAcademy} from '../server/academy'
import {emptyAcademy,proposeLesson} from '../src/game/academy/domain'
import {assignmentFor,nextTrainingJob,institutionEnabled} from '../server/institution-assignments'

function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync('drizzle/0013_academy.sql','utf8'))
 sql.exec('CREATE TABLE enemy_profiles(uid TEXT,payload TEXT);CREATE TABLE brigade_briefings(uid TEXT,payload TEXT)')
 const db:any={prepare(query:string){const s=sql.prepare(query);let args:any[]=[];return {bind(...a:any[]){args=a;return this},async first(){return s.get(...args)??null},async all(){return {results:s.all(...args)}},async run(){return {meta:{changes:Number(s.run(...args).changes)}}}}},async batch(statements:any[]){sql.exec('BEGIN');try{const r=[];for(const s of statements)r.push(await s.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}}
 const call=(body:any)=>handleAcademy({db,uid:'owner',body,request:new Request('https://game.test/api/brigade/academy',{method:'POST'}),now:1800000000000})
 return {sql,call}
}

test('the Academy persists a personal executable assignment and repeats the same receipt without duplicate jobs; retired services cannot assign',async()=>{
 for(const institution of ['staff','service']){
  const f=fixture();try{
   await assert.rejects(f.call({institution,action:'assign',commander:'friendly:2',difficulty:'exam',kind:'rear',requestId:'retired-duty-0001'}),(e:any)=>e.status===400)
   const saved:any=f.sql.prepare('SELECT payload FROM academy_accounts').get();assert.ok(!saved||JSON.parse(saved.payload).jobs.length===0)
  }finally{f.sql.close()}
 }
 for(const institution of ['academy']){
  const f=fixture();try{
   const body={institution,action:'assign',commander:'friendly:2',difficulty:'exam',kind:'rear',text:'Лис, отработай смену позиции под обстрелом',requestId:'personal-duty-0001'}
   const first=await f.call(body),again=await f.call(body)
   assert.equal(first.state.jobs.length,1);assert.equal(again.state.jobs.length,1)
   const job=again.state.jobs[0],lesson=again.state.lessons[0]
   assert.equal(job.commander,'friendly:2');assert.equal(job.difficulty,'exam');assert.equal(lesson.assignment.issuer,institution)
   assert.match(lesson.assignment.requiredAction,/смену позиции/);assert.match(lesson.assignment.successCriterion,/контрольных/)
   assert.equal(again.state.commanders['friendly:2'].versions.exam,undefined,'receipt never fabricates accepted behavior')
   assert.match(again.state.actions.at(-1).detail,/0 из 20/)
   assert.equal(again.state.chats[institution].filter((m:any)=>m.card?.lessonId===lesson.id).length,1)
   const repeatSkill=await f.call({...body,requestId:'personal-duty-0002'})
   assert.equal(repeatSkill.state.jobs.length,1,'reinforcing an active identical skill does not bury the real work under duplicates')
  }finally{f.sql.close()}
 }
})

test('institution autonomy is individually persisted while explicit assignments and history remain available',async()=>{
 const f=fixture();try{
  const paused=await f.call({institution:'academy',action:'configure',enabled:false,requestId:'pause-academy-0001'})
  assert.equal(institutionEnabled(paused.state,'academy'),false)
  const assignment=await f.call({institution:'academy',action:'assign',commander:'enemy:1',difficulty:'basic',kind:'flank',requestId:'personal-duty-0003'})
  assert.equal(assignment.state.jobs.length,1);assert.equal(assignment.state.jobs[0].state,'pending')
  assert.equal(institutionEnabled(assignment.state,'academy'),false)
  const resumed=await f.call({institution:'academy',action:'configure',enabled:true,requestId:'resume-academy-0001'})
  assert.equal(institutionEnabled(resumed.state,'academy'),true);assert.equal(resumed.state.jobs.length,1)
 }finally{f.sql.close()}
})

test('an in-progress frozen experiment finishes before VSP, then corrective duties precede tournament and shared backlog',()=>{
 const state=emptyAcademy()
 for(const [i,type] of ['exercise','battle','chat','exercise'].entries()){
  const lesson=proposeLesson(state,{id:`l${i}`,kind:'rear',summary:'test',source:{type:type as any,id:'source',commander:i===3?'friendly:1':'friendly:0'},evidenceIds:[],at:i})
  lesson.assignment=assignmentFor(i===1?'service':'academy','rear',i)
  if(i===1)lesson.serviceTask={caseId:'case',taskId:'task',difficulties:['basic']}
  state.jobs.push({id:`j${i}`,commander:'friendly:0',difficulty:'basic',lessonId:lesson.id,state:'pending',at:i,leaseUntil:0})
 }
 assert.equal(nextTrainingJob(state,10)?.id,'j1')
 state.jobs[0].checkpoint={rows:[{}]} as any
 assert.equal(nextTrainingJob(state,10)?.id,'j0')
 state.jobs[0].state='done';state.jobs[1].state='done'
 assert.equal(nextTrainingJob(state,10)?.id,'j2')
})
