import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {BACKGROUND_WORK_LEASE_MS,BACKGROUND_WORK_WAITING_MS,claimBackgroundWork,releaseBackgroundWork,readBackgroundWorkStatus} from '../server/work-scheduling.mjs'
import {runAcademyWork,wakeBattleRadio} from '../server/academy'
import {archiveAcademyState,readAcademyState} from '../server/academy-history.mjs'
import {emptyAcademy} from '../src/game/academy/domain'

const NOW=Date.UTC(2026,11,7,10),env={ACADEMY_GLOBAL_WORK_LIMIT:'2'}
function fixture(){
 const sql=new DatabaseSync(':memory:')
 for(const name of readdirSync('drizzle').filter(name=>name.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+name,'utf8'))
 let beforeRead:((query:string,args:unknown[])=>Promise<void>)|undefined
 const statement=(query:string,args:unknown[]=[])=>({bind(...values:unknown[]){return statement(query,values)},
  async first(){await beforeRead?.(query,args);return sql.prepare(query).get(...args)??null},
  async all(){return {results:sql.prepare(query).all(...args)}},
  async run(){return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}}},
 })
 const db={prepare:statement,async batch(statements:ReturnType<typeof statement>[]){sql.exec('BEGIN');try{const results=[];for(const item of statements)results.push(await item.run());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}}
 return {sql,db,onRead:(callback:typeof beforeRead)=>{beforeRead=callback},active:(now=NOW)=>Number(sql.prepare('SELECT COUNT(*) AS n FROM background_work_slots WHERE lease_until>?').get(now)?.n)}
}

test('one atomic acquisition caps concurrent Workers and gives waiting accounts the next slots',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const results=await Promise.all(['a','b','c','d'].map(uid=>claimBackgroundWork(f.db,uid,NOW,env)))
 assert.deepEqual(results.map(r=>!!r.token),[true,true,false,false]);assert.equal(f.active(),2)
 await releaseBackgroundWork(f.db,'a',results[0].token)
 const eager=await claimBackgroundWork(f.db,'a',NOW+1,env)
 assert.equal(eager.token,null,'a completed worker rejoins behind waiting c and d')
 const c=await claimBackgroundWork(f.db,'c',NOW+2,env);assert.ok(c.token);assert.equal(f.active(),2)
 await releaseBackgroundWork(f.db,'b',results[1].token)
 assert.equal((await claimBackgroundWork(f.db,'a',NOW+3,env)).token,null)
 assert.ok((await claimBackgroundWork(f.db,'d',NOW+4,env)).token)
})

test('abandoned waiters do not block and stale releases cannot remove successor leases',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const one={ACADEMY_GLOBAL_WORK_LIMIT:1}
 const first=await claimBackgroundWork(f.db,'first',NOW,one);assert.ok(first.token)
 assert.equal((await claimBackgroundWork(f.db,'waiting',NOW+1,one)).token,null)
 const after=NOW+Math.max(BACKGROUND_WORK_LEASE_MS,BACKGROUND_WORK_WAITING_MS)+2
 const replacement=await claimBackgroundWork(f.db,'first',after,one);assert.ok(replacement.token)
 assert.notEqual(replacement.token,first.token)
 await releaseBackgroundWork(f.db,'first',first.token)
 assert.equal(f.active(after),1)
 await releaseBackgroundWork(f.db,'first',replacement.token);assert.equal(f.active(after),0)
})

test('refreshing a live holder cannot change its token or steal another slot',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const original=await claimBackgroundWork(f.db,'a',NOW,env)
 const duplicate=await claimBackgroundWork(f.db,'a',NOW+1,env)
 assert.equal(duplicate.token,null)
 assert.equal(f.sql.prepare('SELECT token FROM background_work_slots WHERE uid=?').get('a')?.token,original.token)
 assert.equal(f.active(),1)
})

test('unset rollback configuration does not touch the database; invalid configured limits fail closed',async()=>{
 const db={prepare(){throw Error('must not access storage')}}
 assert.deepEqual(await claimBackgroundWork(db,'uid',NOW),{enabled:false,token:null,limit:0})
 await assert.rejects(claimBackgroundWork(db,'uid',NOW,{ACADEMY_GLOBAL_WORK_LIMIT:'unlimited'}),/must be an integer/)
 await assert.rejects(claimBackgroundWork(db,'uid',NOW,{ACADEMY_GLOBAL_WORK_LIMIT:999}),/must be an integer/)
})

test('diagnostics report queue counts without hydrating work, tokens or other account identities',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 await claimBackgroundWork(f.db,'private-other',NOW,{ACADEMY_GLOBAL_WORK_LIMIT:1})
 await claimBackgroundWork(f.db,'account',NOW,{ACADEMY_GLOBAL_WORK_LIMIT:1})
 const before=f.sql.prepare('SELECT * FROM background_work_slots ORDER BY uid').all()
 const status=await readBackgroundWorkStatus(f.db,'account',NOW)
 assert.deepEqual(status,{initialized:true,running:1,waiting:1,account:'waiting'})
 assert.doesNotMatch(JSON.stringify(status),/private-other|token/)
 assert.deepEqual(f.sql.prepare('SELECT * FROM background_work_slots ORDER BY uid').all(),before)
})

test('configured multiplayer pressure allows one background worker without evicting existing work',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 // Keep this test independent of the admission migration's additional fields.
 f.sql.exec('DROP TABLE IF EXISTS multiplayer_admission_sessions; CREATE TABLE multiplayer_admission_sessions(admitted_until INTEGER)')
 f.sql.prepare('INSERT INTO multiplayer_admission_sessions VALUES(?)').run(NOW+10000)
 const pressured={...env,MULTIPLAYER_MAX_SESSIONS:20,ACADEMY_BUSY_SESSION_THRESHOLD:1}
 assert.ok((await claimBackgroundWork(f.db,'a',NOW,pressured)).token)
 assert.equal((await claimBackgroundWork(f.db,'b',NOW+1,pressured)).token,null)
 assert.equal(f.active(),1)
})

test('global contention preserves the checkpoint and compute budget and reports incomplete work',async t=>{
 const f=fixture();t.after(()=>f.sql.close());t.mock.method(Date,'now',()=>NOW)
 const state=emptyAcademy();state.background=false;state.computeBudget={day:Math.floor(NOW/86400000),used:100}
 await archiveAcademyState(f.db,'account',state,NOW)
 const before=await readAcademyState(f.db,'account')
 await claimBackgroundWork(f.db,'other',NOW,{ACADEMY_GLOBAL_WORK_LIMIT:1})
 const outcome=await runAcademyWork(f.db,'account',NOW,{env:{ACADEMY_GLOBAL_WORK_LIMIT:1}})
 assert.deepEqual(outcome,{completed:false,reason:'global-capacity'})
 assert.deepEqual(await readAcademyState(f.db,'account'),before)
 assert.equal(f.sql.prepare('SELECT lease_until FROM academy_foreground_work WHERE uid=?').get('account')?.lease_until,0)
 assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM background_work_slots WHERE uid=? AND token=?').get('account','')?.n,1)
})

test('failed work releases both fences and a retry can resume; radio cannot bypass the global limit',async t=>{
 const f=fixture();t.after(()=>f.sql.close());t.mock.method(Date,'now',()=>NOW)
 await archiveAcademyState(f.db,'account',emptyAcademy(),NOW)
 let fail=true
 f.onRead(async query=>{if(fail&&query==='SELECT payload,version FROM academy_accounts WHERE uid=?'){fail=false;throw Error('archive unavailable')}})
 await assert.rejects(runAcademyWork(f.db,'account',NOW,{env}),/archive unavailable/)
 assert.equal(f.active(),0)
 assert.equal(f.sql.prepare('SELECT lease_until FROM academy_foreground_work WHERE uid=?').get('account')?.lease_until,0)
 assert.deepEqual(await runAcademyWork(f.db,'account',NOW+1,{env}),{completed:true})
 await claimBackgroundWork(f.db,'busy',NOW,{ACADEMY_GLOBAL_WORK_LIMIT:1})
 f.onRead(async query=>{if(query.includes('academy_accounts'))throw Error('blocked radio must not hydrate or simulate')})
 await wakeBattleRadio(f.db,'account', {ACADEMY_GLOBAL_WORK_LIMIT:1})
 assert.equal(f.active(),1)
})
