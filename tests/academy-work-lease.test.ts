import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {emptyAcademy} from '../src/game/academy/domain'
import {archiveAcademyState,readAcademyState} from '../server/academy-history.mjs'
import {academyAfterBattle,handleAcademy,runAcademyWork} from '../server/academy'
import {ACADEMY_WORK_LEASE_MS,claimAcademyWork,releaseAcademyWork} from '../server/academy-work-lease'

const NOW=Date.UTC(2026,10,5,9),UID='owner'
function fixture(){
 const sqlite=new DatabaseSync(':memory:')
 for(const name of readdirSync('drizzle').filter(name=>name.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+name,'utf8'))
 let onRead:(()=>Promise<void>)|undefined,onWorkerRead:(()=>Promise<void>)|undefined,reads=0
 const statement=(sql:string,args:any[]=[])=>({bind(...values:any[]){return statement(sql,values)},
  async first(){if(sql==='SELECT payload,version FROM academy_accounts WHERE uid=?'){reads++;if(onRead){const next=onRead;onRead=undefined;await next()}if(onWorkerRead&&sqlite.prepare("SELECT name FROM sqlite_master WHERE name='academy_foreground_work'").get()&&Number(sqlite.prepare('SELECT lease_until FROM academy_foreground_work WHERE uid=?').get(UID)?.lease_until)>NOW){const next=onWorkerRead;onWorkerRead=undefined;await next()}}return sqlite.prepare(sql).get(...args)??null},
  async all(){return {results:sqlite.prepare(sql).all(...args)}},
  async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}},
 })
 const db={prepare:statement,async batch(statements:ReturnType<typeof statement>[]){sqlite.exec('BEGIN');try{const result=[];for(const statement of statements)result.push(await statement.run());sqlite.exec('COMMIT');return result}catch(error){sqlite.exec('ROLLBACK');throw error}}}
 return {db,sqlite,reads:()=>reads,nextRead:(callback:()=>Promise<void>)=>{onRead=callback},nextWorkerRead:(callback:()=>Promise<void>)=>{onWorkerRead=callback},lease:()=>sqlite.prepare('SELECT * FROM academy_foreground_work WHERE uid=?').get(UID),
  async seed(background=false){const state=emptyAcademy();state.background=background;state.computeBudget={day:Math.floor(NOW/86400000),used:320};await archiveAcademyState(db,UID,state,NOW)},
 }
}

test('visible, report and scheduled work share one durable account lease before hydration',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());t.mock.method(Date,'now',()=>NOW);await f.seed()
 let started!:()=>void,release!:()=>void
 const entered=new Promise<void>(resolve=>{started=resolve}),gate=new Promise<void>(resolve=>{release=resolve})
 f.nextRead(async()=>{started();await gate})
 const first=runAcademyWork(f.db,UID,NOW,{foreground:true})
 await entered
 const reads=f.reads(),token=f.lease()!.token
 assert.equal(f.lease()!.lease_until,NOW+ACADEMY_WORK_LEASE_MS)
 assert.deepEqual(await runAcademyWork(f.db,UID,NOW,{scheduled:true}),{completed:false})
 assert.deepEqual(await runAcademyWork(f.db,UID,NOW),{completed:false})
 await academyAfterBattle(f.db,UID)
 assert.equal(f.reads(),reads,'contending sources do not hydrate the Academy or reserve simulations')
 assert.equal(f.lease()!.token,token)
 release();assert.deepEqual(await first,{completed:true});assert.equal(f.lease()!.lease_until,0)
 const state=await readAcademyState(f.db,UID)
 assert.equal(state.computeBudget.used,320);assert.equal(state.simulations,0);assert.equal(state.background,false)
})

test('a failed quantum releases the lease and the durable state can be retried',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());await f.seed()
 f.nextRead(async()=>{throw new Error('temporary archive read failure')})
 await assert.rejects(runAcademyWork(f.db,UID,NOW),/temporary archive read failure/)
 assert.equal(f.lease()!.lease_until,0)
 assert.deepEqual(await runAcademyWork(f.db,UID,NOW+1),{completed:true})
 const state=await readAcademyState(f.db,UID)
 assert.equal(state.computeBudget.used,320);assert.equal(state.simulations,0)
})

test('an expired worker cannot release its successor and unrelated accounts remain independent',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 const previous=await claimAcademyWork(f.db,UID,NOW);assert.ok(previous)
 assert.equal(await claimAcademyWork(f.db,UID,NOW+ACADEMY_WORK_LEASE_MS-1),null)
 const other=await claimAcademyWork(f.db,'other-owner',NOW);assert.ok(other)
 const replacement=await claimAcademyWork(f.db,UID,NOW+ACADEMY_WORK_LEASE_MS);assert.ok(replacement);assert.notEqual(replacement,previous)
 await releaseAcademyWork(f.db,UID,previous)
 assert.equal(f.lease()!.token,replacement);assert.equal(f.lease()!.lease_until,NOW+2*ACADEMY_WORK_LEASE_MS)
 assert.equal(await claimAcademyWork(f.db,UID,NOW+ACADEMY_WORK_LEASE_MS+1),null)
 await releaseAcademyWork(f.db,UID,replacement);assert.equal(f.lease()!.lease_until,0)
})

test('visible work keeps its ten-second cadence after the shared worker releases',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());await f.seed()
 assert.deepEqual(await runAcademyWork(f.db,UID,NOW,{foreground:true}),{completed:true})
 const reads=f.reads()
 assert.deepEqual(await runAcademyWork(f.db,UID,NOW+9999,{foreground:true}),{completed:false});assert.equal(f.reads(),reads)
 assert.deepEqual(await runAcademyWork(f.db,UID,NOW+10000,{foreground:true}),{completed:true})
 assert.equal((await readAcademyState(f.db,UID)).computeBudget.used,320)
})

test('hosted work returns the current view while its leased quantum continues and persists after the response',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());t.mock.method(Date,'now',()=>NOW);await f.seed(true)
 const before=await readAcademyState(f.db,UID),jobs:Promise<unknown>[]=[]
 let started!:()=>void,release!:()=>void
 const entered=new Promise<void>(resolve=>{started=resolve}),gate=new Promise<void>(resolve=>{release=resolve})
 f.nextWorkerRead(async()=>{started();await gate})
 const request=()=>handleAcademy({db:f.db,uid:UID,body:{institution:'academy',action:'work'},request:new Request('https://game.test/api/brigade/academy',{method:'POST'}),now:NOW,waitUntil:job=>{jobs.push(job)}})
 const responsePromise=request()
 try{
  const first=await Promise.race([responsePromise.then(response=>({response})),entered.then(()=>({blocked:true}))])
  assert.ok('response' in first,'the API must return before the gated worker can finish')
  assert.equal(first.response.state.version,before.version);assert.equal(jobs.length,1)
  await entered
  const token=f.lease()!.token
  assert.equal(f.lease()!.lease_until,NOW+ACADEMY_WORK_LEASE_MS)
  const repeated=await request();assert.equal(repeated.state.version,before.version)
  await jobs[1];assert.equal(f.lease()!.token,token,'a repeated visible request cannot steal the running quantum')
 }finally{release();await responsePromise;await Promise.all(jobs)}
 const saved=await readAcademyState(f.db,UID)
 assert.ok(saved.version>before.version,'the detached quantum really saved its durable state')
 assert.ok(saved.workStatus);assert.equal(saved.simulations,0);assert.equal(saved.computeBudget.used,320)
 assert.equal(f.lease()!.lease_until,0)
})

test('non-hosted work awaits its quantum and a paused hosted account schedules nothing',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());t.mock.method(Date,'now',()=>NOW);await f.seed(true)
 const context={db:f.db,uid:UID,body:{institution:'academy',action:'work'},request:new Request('https://game.test/api/brigade/academy',{method:'POST'}),now:NOW}
 const before=await readAcademyState(f.db,UID),response=await handleAcademy(context)
 assert.ok(response.state.version>before.version);assert.equal(f.lease()!.lease_until,0)
 const state=await readAcademyState(f.db,UID);state.background=false;await archiveAcademyState(f.db,UID,state,NOW)
 const paused=await handleAcademy({...context,waitUntil(){throw Error('paused work must not be scheduled')}})
 assert.equal(paused.state.background,false)
})

test('native scheduler preserves either player pause without activating training or creating a season',async t=>{
 t.mock.method(Date,'now',()=>NOW)
 for(const pause of ['background','academy'] as const){
  const f=fixture();t.after(()=>f.sqlite.close())
  const state=emptyAcademy();state.background=pause!=='background';state.institutionPolicies={academy:{enabled:pause!=='academy'}}
  await archiveAcademyState(f.db,UID,state,NOW)
  const before=await readAcademyState(f.db,UID)
  assert.deepEqual(await runAcademyWork(f.db,UID,NOW,{scheduled:true,nativeScheduler:true,deadline:NOW+25000}),{completed:false,reason:'paused'})
  const after=await readAcademyState(f.db,UID)
  assert.deepEqual(after,before);assert.equal(after.trainingPlan,undefined);assert.equal(after.tournaments?.length??0,0)
 }
})

test('native work has a fixed deadline and never applies the former schedule activation',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());t.mock.method(Date,'now',()=>NOW);await f.seed(true)
 assert.deepEqual(await runAcademyWork(f.db,UID,NOW,{scheduled:true,nativeScheduler:true,deadline:NOW}),{completed:false,reason:'deadline'})
 assert.deepEqual(await runAcademyWork(f.db,UID,NOW,{scheduled:true,nativeScheduler:true,deadline:NOW+25000,maxSlices:0}),{completed:true})
 const after=await readAcademyState(f.db,UID)
 assert.equal(after.trainingPlan,undefined);assert.equal(after.tournaments?.length??0,0);assert.equal(after.computeBudget.used,320)
})

test('a pause saved while native work acquires its lease is rechecked before work',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());t.mock.method(Date,'now',()=>NOW);await f.seed(true)
 f.nextWorkerRead(async()=>{const state=await readAcademyState(f.db,UID);state.background=false;await archiveAcademyState(f.db,UID,state,NOW)})
 assert.deepEqual(await runAcademyWork(f.db,UID,NOW,{scheduled:true,nativeScheduler:true,deadline:NOW+25000}),{completed:false,reason:'paused'})
 const after=await readAcademyState(f.db,UID)
 assert.equal(after.background,false);assert.equal(after.trainingPlan,undefined);assert.equal(after.simulations,0);assert.equal(f.lease()!.lease_until,0)
})
