import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {emptyAcademy} from '../src/game/academy/domain'
import {archiveAcademyState,readAcademyState,hydrateAcademyEntities,readAcademyMigrationBackup} from '../server/academy-history.mjs'
import {recoverAcademyStorage,registerAcademyArchiveStorage,readArchivedAcademyChunk} from '../server/academy-storage-recovery.mjs'

function fixture(){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(readFileSync('drizzle/0013_academy.sql','utf8'))
 const db:any={prepare(sql:string){const q=sqlite.prepare(sql);let args:any[]=[];return {bind(...v:any[]){args=v;return this},async first(){return q.get(...args)??null},async all(){return {results:q.all(...args)}},async run(){return {meta:{changes:Number(q.run(...args).changes)}}}}},async batch(items:any[]){sqlite.exec('BEGIN');try{const results=[];for(const item of items)results.push(await item.run());sqlite.exec('COMMIT');return results}catch(e){sqlite.exec('ROLLBACK');throw e}}}
 const objects=new Map<string,string>()
 const bucket:any={async put(key:string,text:string,options:any){assert.deepEqual(options.onlyIf,{etagDoesNotMatch:'*'});if(objects.has(key))return null;objects.set(key,text);return {etag:'saved'}},async get(key:string){const text=objects.get(key);return text===undefined?null:{size:Buffer.byteLength(text),text:async()=>text}}}
 const raw=(uid='owner')=>{const row:any=sqlite.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').get(uid);return row?{...JSON.parse(row.payload),version:row.version}:null}
 const rows=(uid='owner')=>sqlite.prepare('SELECT * FROM academy_history WHERE uid=? ORDER BY seq').all(uid)
 return {db,sqlite,bucket,objects,raw,rows}
}
function live(){const state=emptyAcademy();state.jobs=[{id:'active',commander:'friendly:0',lessonId:'lesson',difficulty:'exam',state:'running',at:1,leaseUntil:99,checkpoint:{rows:[],completedScenarios:0,opaque:'exact policy and checkpoint'.repeat(2500)}}] as any;return state}
async function versions(f:ReturnType<typeof fixture>){
 const first=await archiveAcademyState(f.db,'owner',live(),1),oldRaw=f.raw()
 const next=structuredClone(first);next.jobs[0].checkpoint!.completedScenarios=4
 const second=await archiveAcademyState(f.db,'owner',next,2)
 return {first,oldRaw,second,currentRaw:f.raw()}
}

test('obsolete snapshot revisions move losslessly while current state, migration backup and visible history stay intact',async()=>{
 const f=fixture();try{
  const {first,oldRaw,second,currentRaw}=await versions(f)
  f.sqlite.prepare('INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,?,?,?,?,?)').run('owner','job','completed-match','{"winner":"blue","recording":"keep"}',1,1)
  const before=f.rows(),currentIds=new Set(currentRaw._academyStorage.entities.flatMap((r:any)=>Array.from({length:r.chunks},(_,i)=>`${r.id}:${i}`)))
  const moved=await recoverAcademyStorage(f.db,'owner',f.bucket,600_000)
  assert.ok(moved.moved>0);assert.ok(moved.freedBytes>32_000)
  assert.deepEqual(f.raw(),currentRaw,'maintenance never changes an account manifest')
  assert.deepEqual(await readAcademyState(f.db,'owner'),JSON.parse(JSON.stringify(second)))
  assert.deepEqual(await hydrateAcademyEntities(f.db,'owner',oldRaw),JSON.parse(JSON.stringify(first)),'old immutable manifests use the archived originals')
  assert.deepEqual(await readAcademyMigrationBackup(f.db,'owner',f.raw()),JSON.parse(JSON.stringify(first)))
  const after=f.rows()
  for(const row of before.filter((r:any)=>currentIds.has(r.id)||r.kind==='storage-backup'||r.kind==='job'))assert.deepEqual(after.find(r=>r.seq===row.seq),row)
  for(const row of before.filter(r=>!after.some(x=>x.seq===r.seq))){
   const saved=[...f.objects.values()].map(text=>JSON.parse(text)).find(value=>value.row.seq===row.seq)
   assert.deepEqual(saved.row,{seq:row.seq,uid:row.uid,kind:row.kind,id:row.id,payload:row.payload,created_at:row.created_at,archived_at:row.archived_at})
  }
  assert.deepEqual(await recoverAcademyStorage(f.db,'owner',f.bucket,600_000),{moved:0,freedBytes:0,reason:'nothing-obsolete'})
 }finally{f.sqlite.close()}
})

test('recovery requires no D1 insert capacity and has a strict per-pass row budget',async()=>{
 const f=fixture();try{
  const {second}=await versions(f)
  const noInserts={...f.db,prepare(sql:string){if(/^\s*(INSERT|UPDATE|CREATE)/i.test(sql))throw Error('D1_ERROR: Exceeded maximum DB size');return f.db.prepare(sql)}}
  let total=0
  for(let n=0;n<10;n++){const result=await recoverAcademyStorage(noInserts,'owner',f.bucket,600_000,{limit:1});assert.ok(result.moved<=1);total+=result.moved;if(!result.moved)break}
  assert.ok(total>1)
  registerAcademyArchiveStorage(f.db,f.bucket)
  assert.deepEqual(await readAcademyState(f.db,'owner'),JSON.parse(JSON.stringify(second)))
 }finally{f.sqlite.close()}
})

test('a database at its physical page cap resumes a real checkpoint save after verified archival',async()=>{
 const f=fixture();try{
  let state=live();(state.jobs[0].checkpoint as any).opaque='checkpoint evidence'.repeat(26000)
  for(let n=0;n<3;n++){state.jobs[0].checkpoint!.completedScenarios=n;state=await archiveAcademyState(f.db,'owner',state,n+1)}
  const before=await readAcademyState(f.db,'owner'),pages=Number(f.sqlite.prepare('PRAGMA page_count').get()!.page_count)
  f.sqlite.exec(`PRAGMA max_page_count=${pages}`)
  const next=structuredClone(state);next.jobs[0].checkpoint!.completedScenarios=9
  await assert.rejects(()=>archiveAcademyState(f.db,'owner',next,4))
  assert.deepEqual(await readAcademyState(f.db,'owner'),before,'failed full-database save remains atomic')
  const recovered=await recoverAcademyStorage(f.db,'owner',f.bucket,600_000)
  assert.ok(recovered.freedBytes>900_000)
  await archiveAcademyState(f.db,'owner',next,5)
  assert.equal((await readAcademyState(f.db,'owner'))!.jobs[0].checkpoint!.completedScenarios,9)
  assert.equal(Number(f.sqlite.prepare('PRAGMA page_count').get()!.page_count),pages,'new saves reuse pages without raising the database limit')
 }finally{f.sqlite.close()}
})

test('failed or corrupted R2 preservation cannot release any original D1 data',async()=>{
 for(const failure of ['write','readback','corrupt']){
  const f=fixture();try{
   await versions(f);const before=f.rows(),account=f.raw()
   const bad={...f.bucket,async put(key:string,text:string,options:any){if(failure==='write')throw Error('unavailable');return f.bucket.put(key,failure==='corrupt'?text.replace('completedScenarios', 'brokenScenario'):text,options)},async get(key:string){return failure==='readback'?null:f.bucket.get(key)}}
   await assert.rejects(()=>recoverAcademyStorage(f.db,'owner',bad,600_000))
   assert.deepEqual(f.rows(),before);assert.deepEqual(f.raw(),account)
  }finally{f.sqlite.close()}
 }
})

test('account CAS protects an old revision restored while object storage is being written',async()=>{
 const f=fixture();try{
  const {oldRaw}=await versions(f),before=f.rows();let changed=false
  const concurrent={...f.bucket,async get(key:string){const result=await f.bucket.get(key);if(!changed){changed=true;f.sqlite.prepare('UPDATE academy_accounts SET payload=?,version=version+1 WHERE uid=?').run(JSON.stringify(oldRaw),'owner')}return result}}
  const result=await recoverAcademyStorage(f.db,'owner',concurrent,600_000)
  assert.deepEqual(result,{moved:0,freedBytes:0,reason:'account-changed'})
  assert.deepEqual(f.rows(),before)
 }finally{f.sqlite.close()}
})

test('a content-addressed revision reinserted after restore retains both exact row occurrences',async()=>{
 const f=fixture();try{
  const {first,oldRaw}=await versions(f),ref=oldRaw._academyStorage.entities[0]
  const old:any=f.rows().find(row=>row.kind===ref.kind&&row.id===ref.id+':0')
  await recoverAcademyStorage(f.db,'owner',f.bucket,600_000)
  f.sqlite.prepare('INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,?,?,?,?,?)').run(old.uid,old.kind,old.id,old.payload,100,100)
  const reinserted:any=f.rows().find(row=>row.kind===old.kind&&row.id===old.id)
  assert.notEqual(reinserted.seq,old.seq)
  assert.equal((await recoverAcademyStorage(f.db,'owner',f.bucket,600_000)).moved,1)
  const archived=[...f.objects.values()].map(text=>JSON.parse(text).row).filter(row=>row.id===old.id)
  assert.equal(archived.length,2)
  assert.deepEqual(archived.find(row=>row.seq===old.seq),{...old})
  assert.deepEqual(archived.find(row=>row.seq===reinserted.seq),{...reinserted})
  assert.deepEqual(await hydrateAcademyEntities(f.db,'owner',oldRaw),JSON.parse(JSON.stringify(first)))
 }finally{f.sqlite.close()}
})

test('archived chunk reads are account-scoped and corruption or loss fails closed',async()=>{
 const f=fixture();try{
  const {oldRaw}=await versions(f);await recoverAcademyStorage(f.db,'owner',f.bucket,600_000)
  const ref=oldRaw._academyStorage.entities[0]
  assert.equal(await readArchivedAcademyChunk(f.db,'another-owner',ref.kind,ref.id+':0'),null)
  const key=[...f.objects.keys()][0],value=f.objects.get(key)!
  const parsed=JSON.parse(value);parsed.row.uid='another-owner';f.objects.set(key,JSON.stringify(parsed))
  await assert.rejects(()=>hydrateAcademyEntities(f.db,'owner',oldRaw),(error:any)=>error.code==='ACADEMY_COLD_STORAGE_INTEGRITY')
  f.objects.set(key,value);f.objects.delete(key)
  await assert.rejects(()=>hydrateAcademyEntities(f.db,'owner',oldRaw),(error:any)=>error.code==='ACADEMY_ENTITY_INTEGRITY')
 }finally{f.sqlite.close()}
})

test('recent snapshots, other accounts, invalid manifests and unavailable storage are never reclaimed',async()=>{
 const f=fixture();try{
  await versions(f);await archiveAcademyState(f.db,'other',live(),1)
  const before=f.rows(),other=f.rows('other')
  assert.equal((await recoverAcademyStorage(f.db,'owner',f.bucket,1000)).moved,0)
  assert.equal((await recoverAcademyStorage(f.db,'owner',null,600_000)).reason,'storage-unavailable')
  const account=f.raw();account._academyStorage.hash='corrupt';f.sqlite.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(account),'owner')
  await assert.rejects(()=>recoverAcademyStorage(f.db,'owner',f.bucket,600_000))
  assert.deepEqual(f.rows(),before);assert.deepEqual(f.rows('other'),other)
 }finally{f.sqlite.close()}
})
