import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {enemyDefaults} from '../src/core/enemy-ai'
import {emptyAcademy,COMMANDERS} from '../src/game/academy/domain'
import {startAcademyScenario,advanceAcademyScenario} from '../src/game/academy/training'
import {startTournamentBout,advanceTournamentBout} from '../src/game/academy/benchmarks'
import {archiveAcademyState} from '../server/academy-history.mjs'
import {readAcademyVisual} from '../server/academy-visual'
import {VISUAL_LESSONS,lessonUnitsAt} from '../src/game/academy/visual-lessons'
import {academyVisualChoices} from '../src/game/academy/visual-evidence'

function database(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync('drizzle/0013_academy.sql','utf8'))
 const db:any={prepare(s:string){const q=sql.prepare(s);let args:any[]=[];return {bind(...a:any[]){args=a;return this},async all(){return {results:q.all(...args)}},async first(){return q.get(...args)},async run(){return {meta:{changes:Number(q.run(...args).changes)}}}}},async batch(statements:any[]){sql.exec('BEGIN');try{const r=[];for(const s of statements)r.push(await s.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}}
 return {sql,db}
}
test('real frames and issued orders survive JSON resume without changing the exercise',()=>{
 const initial=startAcademyScenario(enemyDefaults('exam'),1999,'concentration',false,undefined,20,'battalion')
 const whole=advanceAcademyScenario(initial,1200,Infinity)
 let resumed=advanceAcademyScenario(initial,73,Infinity)
 while(!resumed.result)resumed=advanceAcademyScenario(JSON.parse(JSON.stringify(resumed.checkpoint)),73,Infinity)
 assert.deepEqual(resumed.result,whole.result)
 const trace=whole.result!.visual!
 assert.equal(trace.frames[0].tick,0);assert.equal(trace.frames.at(-1)!.tick,whole.checkpoint.game.tick)
 assert.equal(trace.frames.length,81);assert.ok(trace.orders.length>0)
 assert.equal(trace.orders.filter(o=>o.side==='red').length,whole.result!.actions)
 const gun=trace.frames.at(-1)!.units.find(u=>u[0]===whole.checkpoint.game.redArt.id)!
 assert.equal(gun[5],whole.checkpoint.game.redArt.hp)
 assert.equal(trace.complete,true)
 const old=advanceAcademyScenario(initial,137,Infinity).checkpoint;delete old.visual
 const continued=advanceAcademyScenario(old,20,Infinity).checkpoint
 assert.equal(continued.visual!.fromSeconds,6.85);assert.equal(continued.visual!.frames[0].tick,137)
 assert.equal(continued.game.tick,157,'reading/recording does not replay lost history')
})
test('trace chunks and account reference commit atomically, remain private and resume the same match',async()=>{
 const {sql,db}=database();try{
  const policies=Object.fromEntries(COMMANDERS.map(c=>[c.id,enemyDefaults('exam')])) as any
  const fixture={index:0,pair:0,leg:0 as const,seed:123,mapId:'flat-v1' as const,blue:'friendly:0' as const,red:'enemy:0' as const}
  const first=advanceTournamentBout(startTournamentBout(fixture,policies,'exam'),200,Infinity).checkpoint
  const state=emptyAcademy();state.tournaments=[{id:'test',status:'running',results:[],checkpoint:first} as any]
  const saved=await archiveAcademyState(db,'owner',state,1),trace=saved.tournaments![0].checkpoint!.visual!
  assert.equal(trace.frames.length,0);assert.ok(trace.chunks>=1);assert.ok(trace.ref)
  const page=await readAcademyVisual(db,'owner',trace.ref!,0)
  assert.equal(page.chunks.flatMap((c:any)=>c.frames).length,first.visual!.frames.length)
  assert.deepEqual((await readAcademyVisual(db,'other-owner',trace.ref!,0)).chunks,[])
  const resumed=advanceTournamentBout(saved.tournaments![0].checkpoint!,200,Infinity),normal=advanceTournamentBout(first,200,Infinity)
  assert.deepEqual(resumed.checkpoint.game,normal.checkpoint.game)
  saved.tournaments![0].checkpoint=resumed.checkpoint
  const before=Number(sql.prepare('SELECT count(*) n FROM academy_history').get()!.n)
  const broken={...db,batch:(statements:any[])=>db.batch([...statements,{async run(){throw new Error('storage failure')}}])}
  await assert.rejects(()=>archiveAcademyState(broken,'owner',saved,2),/storage failure/)
  assert.equal(Number(sql.prepare('SELECT count(*) n FROM academy_history').get()!.n),before)
  const next=await archiveAcademyState(db,'owner',saved,2)
  const ref=next.tournaments![0].checkpoint!.visual!
  assert.equal(ref.ref,trace.ref);assert.ok(ref.chunks>trace.chunks)
  assert.ok(JSON.stringify(next).length<JSON.stringify(saved).length)
  await assert.rejects(()=>readAcademyVisual(db,'owner',trace.ref!,-1),(e:any)=>e.status===400)
 }finally{sql.close()}
})
test('lesson selectors expose rejected before/after evidence without relabelling it as accepted',()=>{
 const trace={...startAcademyScenario(enemyDefaults('exam'),1,'rear').visual!,ref:'sample-trace',chunks:1}
 const state=emptyAcademy();state.jobs=[{id:'j',lessonId:'l',commander:'enemy:4',checkpoint:{rows:[{holdout:true,before:{visual:trace},after:{visual:{...trace,ref:'sample-after'}}}],result:{accepted:false}}} as any]
 const choices=academyVisualChoices(state,{lessonId:'l',commander:'enemy:4'})
 assert.equal(choices.length,2);assert.match(choices[0].label,/прежнее поведение/);assert.match(choices[1].label,/пробное поведение/)
 assert.match(choices[0].summary,/не принято/)
 assert.equal(academyVisualChoices(state,{lessonId:'l',commander:'friendly:4'}).length,0)
 const episode=academyVisualChoices(state,{lessonId:'l',commander:'enemy:4',startSeconds:125.5})
 assert.ok(episode.every(choice=>choice.startSeconds===125.5))
 assert.equal(academyVisualChoices(state,{lessonId:'l',startSeconds:NaN})[0].startSeconds,undefined)
 for(const lesson of Object.values(VISUAL_LESSONS)){
  assert.equal(lesson.steps.length,4)
  lesson.steps.forEach((step,index)=>{assert.ok(step.condition&&step.alternative);for(const u of lessonUnitsAt(lesson,index)){assert.ok(u[3]>=0&&u[3]<10&&u[4]>=0&&u[4]<20)}})
 }
})
