import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {emptyAcademy} from '../src/game/academy/domain'
import {clearLegacyAcademyCompatibility,archiveAcademyState,readAcademyState,readAcademyMigrationBackup,restoreLegacyAcademyState,ACADEMY_ACCOUNT_BYTES,readAcademyHistory} from '../server/academy-history.mjs'
function fixture(){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(readFileSync('drizzle/0013_academy.sql','utf8'))
 const db:any={prepare(sql:string){const q=sqlite.prepare(sql);let args:any[]=[];return {bind(...v:any[]){args=v;return this},async first(){return q.get(...args)??null},async all(){return {results:q.all(...args)}},async run(){return {meta:{changes:Number(q.run(...args).changes)}}}}},async batch(items:any[]){sqlite.exec('BEGIN');try{const result=[];for(const item of items)result.push(await item.run());sqlite.exec('COMMIT');return result}catch(e){sqlite.exec('ROLLBACK');throw e}}}
 const raw=(uid='owner')=>{const r:any=sqlite.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').get(uid);return r?{...JSON.parse(r.payload),version:r.version}:null}
 return {sqlite,db,raw}
}
function live(){const state=emptyAcademy();state.jobs=[{id:'verification',commander:'friendly:0',lessonId:'lesson',difficulty:'exam',state:'running',at:1,leaseUntil:99,checkpoint:{rows:[],seeds:[8],completedScenarios:0,opaque:'complete snapshot'}}] as any;return state}

test('active checkpoints split proactively and every independently stored entity roundtrips beyond legacy cap',async()=>{
 const f=fixture();try{
  const initial=live(),first=await archiveAcademyState(f.db,'owner',initial,10)
  assert.equal(f.raw().jobs[0].checkpoint,undefined);assert.equal(f.raw()._academyStorage.schema,2)
  assert.deepEqual(await readAcademyState(f.db,'owner'),JSON.parse(JSON.stringify(first)))
  const input=(await readAcademyState(f.db,'owner'))!;(input as any).unknownFutureField={important:'retain me'}
  input.lessons=Array.from({length:12},(_,i)=>({id:`lesson-${i}`,summary:`${i}:`+'данные 🔒 '.repeat(30000)})) as any
  const second=await archiveAcademyState(f.db,'owner',input,11)
  assert.ok(new TextEncoder().encode(JSON.stringify(second)).length>ACADEMY_ACCOUNT_BYTES*2)
  assert.ok(new TextEncoder().encode(JSON.stringify(f.raw())).length<128*1024)
  assert.deepEqual(await readAcademyState(f.db,'owner'),JSON.parse(JSON.stringify(second)))
  const count=Number(f.sqlite.prepare('SELECT COUNT(*) n FROM academy_history').get()!.n)
  await archiveAcademyState(f.db,'owner',second,12)
  assert.equal(Number(f.sqlite.prepare('SELECT COUNT(*) n FROM academy_history').get()!.n),count,'unchanged entities do not create duplicate revisions')
  const next=(await readAcademyState(f.db,'owner'))!;next.jobs[0].checkpoint!.completedScenarios=2
  await archiveAcademyState(f.db,'owner',next,13)
  assert.equal((await readAcademyState(f.db,'owner'))!.jobs[0].checkpoint!.completedScenarios,2)
  assert.deepEqual((await readAcademyState(f.db,'owner'))!.lessons,input.lessons)
  assert.equal((await readAcademyHistory(f.db,'owner')).entries.length,0,'internal chunks never appear in player history')
 }finally{f.sqlite.close()}
})

test('migration backs up prior committed state atomically and restore preserves newer progress',async()=>{
 const f=fixture();try{
  const original=await archiveAcademyState(f.db,'owner',emptyAcademy(),1),input={...live(),version:original.version}
  await archiveAcademyState(f.db,'owner',input,2)
  assert.deepEqual(await readAcademyMigrationBackup(f.db,'owner',f.raw()),original)
  const next=(await readAcademyState(f.db,'owner'))!;next.jobs[0].checkpoint!.completedScenarios=7
  const saved=await archiveAcademyState(f.db,'owner',next,3)
  const restored=await restoreLegacyAcademyState(f.db,'owner',saved.version,4)
  assert.equal(f.raw()._academyStorage,undefined);assert.equal(f.raw().jobs[0].checkpoint.completedScenarios,7)
  assert.deepEqual(restored,f.raw());assert.ok(f.sqlite.prepare('SELECT COUNT(*) n FROM academy_history').get()!.n)
  await assert.rejects(()=>restoreLegacyAcademyState(f.db,'owner',saved.version,5),(e:any)=>e.status===409)
 }finally{f.sqlite.close()}
})

test('mid-transaction failure and stale writers cannot publish dangling entity manifests or false backups',async()=>{
 const f=fixture();try{
  const initial=await archiveAcademyState(f.db,'owner',emptyAcademy(),1),input={...live(),version:initial.version}
  const interrupted={...f.db,batch:(items:any[])=>f.db.batch([...items.slice(0,-1),{run:async()=>{throw Error('interrupted')}},...items.slice(-1)])}
  await assert.rejects(()=>archiveAcademyState(interrupted,'owner',input,2),/interrupted/)
  assert.deepEqual(f.raw(),initial);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM academy_history').get()!.n,0)
  const saved=await archiveAcademyState(f.db,'owner',input,3),count=f.sqlite.prepare('SELECT COUNT(*) n FROM academy_history').get()!.n
  await assert.rejects(()=>archiveAcademyState(f.db,'owner',input,4),(e:any)=>e.status===409)
  assert.deepEqual(await readAcademyState(f.db,'owner'),JSON.parse(JSON.stringify(saved)));assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM academy_history').get()!.n,count)
 }finally{f.sqlite.close()}
})

test('missing, corrupted and cross-account entity chunks fail closed',async()=>{
 const f=fixture();try{
  await archiveAcademyState(f.db,'owner',live(),1)
  const source=f.raw(),ref=source._academyStorage.entities[0],id=ref.id+':0'
  f.sqlite.prepare('INSERT INTO academy_accounts(uid,payload,version,updated_at) VALUES(?,?,?,?)').run('other',JSON.stringify(source),1,1)
  await assert.rejects(()=>readAcademyState(f.db,'other'),(e:any)=>e.code==='ACADEMY_ENTITY_INTEGRITY')
  const old=f.sqlite.prepare('SELECT payload FROM academy_history WHERE uid=? AND kind=? AND id=?').get('owner',ref.kind,id)!.payload
  f.sqlite.prepare('UPDATE academy_history SET payload=? WHERE uid=? AND kind=? AND id=?').run('{"text":"{}"}','owner',ref.kind,id)
  await assert.rejects(()=>readAcademyState(f.db,'owner'),(e:any)=>e.code==='ACADEMY_ENTITY_INTEGRITY')
  f.sqlite.prepare('UPDATE academy_history SET payload=? WHERE uid=? AND kind=? AND id=?').run(old,'owner',ref.kind,id)
  assert.equal((await readAcademyState(f.db,'owner'))!.jobs[0].checkpoint!.completedScenarios,0)
  f.sqlite.prepare('DELETE FROM academy_history WHERE uid=? AND kind=? AND id=?').run('owner',ref.kind,id)
  await assert.rejects(()=>readAcademyState(f.db,'owner'),(e:any)=>e.code==='ACADEMY_ENTITY_INTEGRITY')
 }finally{f.sqlite.close()}
})

test('compatibility restore never truncates a current account that outgrew the legacy format',async()=>{
 const f=fixture();try{
  const input=live();(input as any).unknownLargeField='x'.repeat(ACADEMY_ACCOUNT_BYTES+50000)
  const saved=await archiveAcademyState(f.db,'owner',input,1),raw=f.raw()
  await assert.rejects(()=>restoreLegacyAcademyState(f.db,'owner',saved.version,2),(e:any)=>e.status===413)
  assert.deepEqual(f.raw(),raw);assert.deepEqual(await readAcademyState(f.db,'owner'),JSON.parse(JSON.stringify(saved)))
 }finally{f.sqlite.close()}
})

test('writer rejects a snapshot beyond its bounded reader capacity before changing any durable data',async()=>{
 const f=fixture();try{
  const first=await archiveAcademyState(f.db,'owner',emptyAcademy(),1),input={...live(),version:first.version};(input as any).huge='x'.repeat(8*1024*1024+1)
  await assert.rejects(()=>archiveAcademyState(f.db,'owner',input,2),(e:any)=>e.code==='ACADEMY_ENTITY_LIMIT')
  assert.deepEqual(f.raw(),first);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM academy_history').get()!.n,0)
 }finally{f.sqlite.close()}
})


test('explicit legacy restore stays readable by old code until the compatibility latch is explicitly cleared',async()=>{
 const f=fixture();try{
  const saved=await archiveAcademyState(f.db,'owner',live(),1)
  const restored=await restoreLegacyAcademyState(f.db,'owner',saved.version,2)
  assert.equal((restored as any)._academyStorageCompatibility,'legacy-v1')
  // A normal current-worker save must not remigrate after restore, even if its
  // caller omits the internal flag while changing an otherwise valid snapshot.
  const next=(await readAcademyState(f.db,'owner'))!;delete (next as any)._academyStorageCompatibility
  next.jobs[0].checkpoint!.completedScenarios=3
  const after=await archiveAcademyState(f.db,'owner',next,3),oldReader=f.raw()
  assert.equal(oldReader._academyStorage,undefined)
  assert.equal(oldReader._academyStorageCompatibility,'legacy-v1')
  assert.equal(oldReader.jobs[0].checkpoint.completedScenarios,3)
  await assert.rejects(()=>clearLegacyAcademyCompatibility(f.db,'owner',saved.version,4),(e:any)=>e.status===409)
  const cleared=await clearLegacyAcademyCompatibility(f.db,'owner',after.version,5)
  assert.equal((cleared as any)._academyStorageCompatibility,undefined)
  await archiveAcademyState(f.db,'owner',cleared,6)
  assert.equal(f.raw()._academyStorage.schema,2)
  assert.equal((await readAcademyState(f.db,'owner'))!.jobs[0].checkpoint!.completedScenarios,3)
 }finally{f.sqlite.close()}
})

test('interrupted or unacknowledged compatibility restore cannot erase the last confirmed state',async()=>{
 const f=fixture();try{
  const saved=await archiveAcademyState(f.db,'owner',live(),1),before=f.raw()
  const broken={...f.db,prepare(sql:string){const statement=f.db.prepare(sql);return sql.startsWith('UPDATE academy_accounts')?{bind(...args:any[]){statement.bind(...args);return this},async run(){throw Error('restore interrupted')}}:statement}}
  await assert.rejects(()=>restoreLegacyAcademyState(broken,'owner',saved.version,2),/restore interrupted/)
  assert.deepEqual(f.raw(),before)
  const restored=await restoreLegacyAcademyState(f.db,'owner',saved.version,3)
  // Simulate loss of the successful response: the retry still carries the old
  // expected version and must not perform a second write or use an older backup.
  await assert.rejects(()=>restoreLegacyAcademyState(f.db,'owner',saved.version,4),(e:any)=>e.status===409)
  assert.deepEqual(f.raw(),restored)
  assert.deepEqual(await readAcademyState(f.db,'owner'),restored)
 }finally{f.sqlite.close()}
})

test('near-cap first migration and registry projection use bounded grouped statements and preserve every active task',async(t)=>{
 const f=fixture();try{
  f.sqlite.exec(readFileSync('drizzle/0015_development_registry.sql','utf8'))
  const initial=emptyAcademy();initial.version=1
  initial.lessons=Array.from({length:53},(_,i)=>({id:`lesson-${i}`,kind:'rear',summary:'Защитить орудие',source:{type:'battle',id:`battle-${i}`,mode:'brigade',commander:'friendly:0'},evidenceIds:[`evidence-${i}`],at:i,rulesVersion:'old'})) as any
  initial.jobs=Array.from({length:103},(_,i)=>({id:`candidate-${i}`,lessonId:`lesson-${i%53}`,commander:'friendly:0',difficulty:'exam',state:'running',at:i,leaseUntil:999,checkpoint:{rows:[],completedScenarios:0,opaque:String(i)+':'+ 'x'.repeat(14500)}})) as any
  const original=JSON.stringify(initial);assert.ok(new TextEncoder().encode(original).length>1_500_000);assert.ok(new TextEncoder().encode(original).length<ACADEMY_ACCOUNT_BYTES)
  f.sqlite.prepare('INSERT INTO academy_accounts VALUES(?,?,?,?)').run('owner',original,1,1)
  let count=0;const db={...f.db,async batch(statements:any[]){count=statements.length;return f.db.batch(statements)}}
  const saved=await archiveAcademyState(db,'owner',initial,20)
  t.diagnostic(`First migration plus registry and account CAS: ${count} statements`)
  assert.ok(count<50,'first migration remains grouped rather than one statement per chunk/task/event')
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM development_tasks').get()!.n,53)
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM development_attempts').get()!.n,103)
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM institutional_events').get()!.n,106)
  assert.deepEqual(await readAcademyState(f.db,'owner'),JSON.parse(JSON.stringify(saved)))
  assert.deepEqual(await readAcademyMigrationBackup(f.db,'owner',f.raw()),JSON.parse(original))
  const history=f.sqlite.prepare('SELECT COUNT(*) n FROM academy_history').get()!.n
  const current=(await readAcademyState(f.db,'owner'))!;current.jobs[0].checkpoint!.completedScenarios=1
  await archiveAcademyState(db,'owner',current,21)
  assert.equal(count,2,'one changed checkpoint chunk group and account CAS; unmodified registry is not rewritten')
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM academy_history').get()!.n,Number(history)+1)
 }finally{f.sqlite.close()}
})
