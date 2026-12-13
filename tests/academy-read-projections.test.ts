import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {emptyAcademy} from '../src/game/academy/domain'
import {createTournament,tournamentFixtures} from '../src/game/academy/benchmarks'
import {defaultTactic} from '../src/game/tactics/domain'
import {tacticalContentHash} from '../src/game/tactics/fingerprint'
import {academyIntegrityHash} from '../server/academy-integrity'
import {readAcademyWorkState} from '../server/academy-read.mjs'
import {hydrateTournamentEvidence} from '../server/academy-tournament-history'
import {archiveAcademyState,readAcademyState} from '../server/academy-history.mjs'
import {handleAcademy,readAcademySchedulerProgress} from '../server/academy'
import {tacticalTables} from '../server/tactics'
import {academyHasForegroundWork} from '../src/game/academy/work-readiness'

function fixture(){
 const sql=new DatabaseSync(':memory:'),queries:Array<{query:string;args:any[];bytes:number}>=[]
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+file,'utf8'))
 const statement=(query:string,args:any[]=[]):any=>({bind(...values:any[]){return statement(query,values)},async first(){const row=sql.prepare(query).get(...args)??null;queries.push({query,args,bytes:JSON.stringify(row).length});return row},async all(){const results=sql.prepare(query).all(...args);queries.push({query,args,bytes:JSON.stringify(results).length});return {results}},async run(){return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}}}})
 const db:any={prepare:statement,async batch(statements:any[]){sql.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}}
 const request=(query:string,uid='owner')=>handleAcademy({db,uid,body:{},request:new Request('https://game.test/academy?'+query),now:10000,waitUntil(){throw Error('A projection must never schedule work')}})
 return {sql,db,queries,request}
}

async function saveLarge(f:ReturnType<typeof fixture>){
 const state=emptyAcademy(),season=createTournament('exam',1592478308,4),fixtures=tournamentFixtures(season.seedOffset,4)
 state.selected='friendly:7';state.trainingAuthority='respect_orders'
 state.commanders['friendly:7'].rejected=[{at:1,lessonId:'old-proof',reason:'Historical',opaque:'proof '.repeat(30000)}] as any
 state.jobs=[{id:'live-trial',commander:'friendly:7',difficulty:'exam',lessonId:'work',state:'running',at:1,leaseUntil:1,checkpoint:{rows:[],workCredits:2,opaque:'saved simulation '.repeat(150000)}}] as any
 season.status='running';season.completed=77;season.nextMatchAt=20000
 season.results=fixtures.slice(0,77).map(fixture=>({fixture,seconds:250,winner:'blue',endReason:'captured',matchRules:'objective-v1',completedAt:fixture.index+1,blue:{losses:10},red:{losses:15},policyFingerprints:{[fixture.blue]:'policy '.repeat(1000),[fixture.red]:'exact '.repeat(1000)}})) as any
 state.tournaments=[season]
 await archiveAcademyState(f.db,'owner',state,1)
 return state
}

test('native archive hashing preserves the exact prior JSON SHA-256 format',async()=>{
 for(const value of ['', 'данные 🔒 "\\\n'.repeat(15000),{z:1,a:['quoted',null,3]},{schema:2,entities:[]}])assert.equal(await academyIntegrityHash(value),tacticalContentHash(value))
})

test('battle operational read avoids megabytes of checkpoints and completed evidence, stays fresh and owner scoped',async t=>{
 const f=fixture();t.after(()=>f.sql.close());await saveLarge(f)
 f.queries.length=0;const full=await readAcademyState(f.db,'owner'),fullBytes=f.queries.reduce((n,q)=>n+q.bytes,0)
 assert.equal(full.jobs[0].checkpoint.opaque.length,2550000)
 f.queries.length=0;const result:any=await f.request('operational=1'),compactBytes=f.queries.reduce((n,q)=>n+q.bytes,0)
 assert.equal(result.operational.selected,'friendly:7');assert.equal(result.operational.trainingAuthority,'respect_orders');assert.equal('state' in result,false)
 assert.equal(f.queries.filter(q=>q.query.includes('FROM academy_accounts')).length,1)
 assert.ok(!f.queries.some(q=>q.query.includes("kind='tournament-bout'")))
 const entityArgs=f.queries.filter(q=>q.query.includes('FROM academy_history')).flatMap(q=>q.args)
 assert.ok(!entityArgs.some(arg=>typeof arg==='string'&&arg.includes('live-trial')))
 assert.ok(compactBytes<fullBytes/5,`projection ${compactBytes}, full ${fullBytes}`)
 t.diagnostic(`D1 read bytes: complete ${fullBytes}; operational ${compactBytes}; no active checkpoints or bout proofs`)
 const plan={...defaultTactic('friendly:7','battalion','flat-v1'),id:'fresh-plan',version:4}
 f.sql.prepare('CREATE TABLE IF NOT EXISTS tactical_plans(uid TEXT,mode TEXT,commander TEXT,map_id TEXT,version INTEGER,payload TEXT)').run()
 f.sql.prepare('INSERT INTO tactical_plans VALUES(?,?,?,?,?,?)').run('owner',plan.mode,plan.commander,plan.mapId,plan.version,JSON.stringify(plan))
 assert.equal((await f.request('operational=1') as any).operational.tacticalPlans.find((p:any)=>p.id==='fresh-plan').version,4,'a new match sees newly assigned tactics')
 const other:any=await f.request('operational=1','other');assert.equal(other.operational.selected,'enemy:4');assert.equal(other.operational.tacticalPlans.some((p:any)=>p.id==='fresh-plan'),false)
 // Unrelated damaged checkpoint must not block current policies, but complete
 // work/mutation readers still fail closed instead of discarding that checkpoint.
 f.sql.prepare("DELETE FROM academy_history WHERE uid='owner' AND kind='academy-task-data' AND id LIKE 'jobs:live-trial:%'").run()
 assert.equal((await f.request('operational=1') as any).operational.selected,'friendly:7')
 await assert.rejects(()=>readAcademyState(f.db,'owner'),(e:any)=>e.code==='ACADEMY_ENTITY_INTEGRITY')
})

test('work readiness sends one boolean, skips policy dossiers and bout proofs, preserves paid checkpoint readiness',async t=>{
 const f=fixture();t.after(()=>f.sql.close());await saveLarge(f)
 const full=await readAcademyState(f.db,'owner'),before=f.sql.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get('owner')!.payload
 f.queries.length=0;const response=await f.request('workStatus=1')
 assert.deepEqual(response,{hasWork:academyHasForegroundWork(full,10000)})
 assert.equal(JSON.stringify(response).length,16)
 assert.ok(!f.queries.some(q=>q.query.includes("kind='tournament-bout'")||q.query.includes('FROM enemy_profiles')||q.query.includes('FROM tactical_plans')))
 assert.ok(!f.queries.filter(q=>q.query.includes('FROM academy_history')).some(q=>q.args.some(arg=>typeof arg==='string'&&arg.includes('field:commanders'))))
 assert.equal(f.sql.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get('owner')!.payload,before)
 full.background=false;await archiveAcademyState(f.db,'owner',full,2)
 assert.deepEqual(await f.request('workStatus=1'),{hasWork:false})
})

test('retrying a saved chat parent settles only its pending action without starting background simulations',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const state=emptyAcademy();state.background=false;state.simulations=123
 state.actions=[{id:'saved-parent',at:1,institution:'academy',type:'chat',status:'pending',detail:'Saved response'}]
 state.pendingChatActions=[{id:'saved-child',parentId:'saved-parent',institution:'academy',at:1,state:'pending',action:'select',commander:'friendly:7'}]
 await archiveAcademyState(f.db,'owner',state,1)
 const response:any=await handleAcademy({db:f.db,uid:'owner',body:{institution:'academy',action:'chat',requestId:'saved-parent'},request:new Request('https://game.test/academy',{method:'POST'}),now:10000,waitUntil(){throw Error('Chat recovery must not schedule training')}})
 assert.equal(response.state.selected,'friendly:7')
 assert.equal(response.state.actions.find((a:any)=>a.id==='saved-parent').status,'executed')
 assert.equal(response.state.pendingChatActions[0].state,'done')
 assert.equal(response.state.simulations,123)
 assert.equal(f.sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='academy_foreground_work'").get(),undefined)
})


test('worker reads preserve archived proof addresses and hydrate only the requested bout with SHA and owner checks',async t=>{
 const f=fixture();t.after(()=>f.sql.close());await saveLarge(f)
 f.queries.length=0;const work=await readAcademyWorkState(f.db,'owner')
 assert.ok(work.jobs[0].checkpoint);assert.equal(work.tournaments[0].results[0].policyFingerprints,undefined)
 assert.ok(work.tournaments[0].results[0].evidencePolicies)
 assert.equal(f.queries.filter(q=>q.query.includes("kind='tournament-bout'")).length,0)
 f.queries.length=0;await hydrateTournamentEvidence(f.db,'owner',work,(_season,bout)=>bout.fixture.index===3)
 const reads=f.queries.filter(q=>q.query.includes("kind='tournament-bout'"));assert.equal(reads.length,1);assert.equal(JSON.parse(reads[0].args[1]).length,1)
 assert.ok(work.tournaments[0].results[3].policyFingerprints);assert.equal(work.tournaments[0].results[4].policyFingerprints,undefined)
 const ref=work.tournaments[0].results[4].evidenceRef
 await assert.rejects(()=>hydrateTournamentEvidence(f.db,'other',structuredClone(work),(_season,bout)=>bout.fixture.index===4),/архив/)
 f.sql.prepare("UPDATE academy_history SET payload=json_set(payload,'$.bout.seconds',999) WHERE uid=? AND kind='tournament-bout' AND id=?").run('owner',ref)
 await assert.rejects(()=>hydrateTournamentEvidence(f.db,'owner',work,(_season,bout)=>bout.fixture.index===4),/архив/)
 assert.equal(work.tournaments[0].results[4].seconds,250)
})

test('scheduler receipts skip separate checkpoints, old seasons, bout proofs, baselines and digest reads',async t=>{
 const f=fixture();t.after(()=>f.sql.close());await saveLarge(f)
 const live=await readAcademyWorkState(f.db,'owner')
 live.tournaments[0].checkpoint={ticks:700,opaque:'large active battle '.repeat(40000)} as any
 live.simulations=42;live.cycles=3;live.computeBudget={day:0,used:30};live.institutionPolicies={academy:{enabled:false}}
 await archiveAcademyState(f.db,'owner',live,2)
 await tacticalTables(f.db)
 for(const [id,status,lease,attempts,error] of [['pending','pending',0,2,'retry'],['live','running',20000,1,null],['stale','running',9000,3,null],['finished','done',0,2,null]] as const)f.sql.prepare('INSERT INTO tactical_coaching(uid,id,battle_id,commander,mode,status,lease_until,attempts,error,at) VALUES(?,?,?,?,?,?,?,?,?,?)').run('owner',id,'battle','enemy:4','battalion',status,lease,attempts,error,1)
 f.sql.prepare('INSERT INTO tactical_coaching(uid,id,battle_id,commander,mode,status,at) VALUES(?,?,?,?,?,?,?)').run('another-owner','private','battle','enemy:4','battalion','done',1)
 f.sql.prepare("INSERT INTO academy_history(uid,kind,id,created_at,archived_at,payload) VALUES(?,?,?,?,?,?)").run('owner','job','tournaments:old-season',0,0,'malformed historic season must not be loaded')
 f.queries.length=0;await readAcademyState(f.db,'owner');const fullBytes=f.queries.reduce((sum,row)=>sum+row.bytes,0)
 // Observation remains available even if a separate old proof is unavailable.
 f.sql.exec("UPDATE academy_history SET payload='malformed historic proof' WHERE kind='tournament-bout'")
 const noWorkDb={prepare(query:string){
  assert.doesNotMatch(query,/kind='tournament-bout'|kind='job'|FROM enemy_profiles|FROM tactical_plans|digest/)
  assert.match(query,/^SELECT /)
  return f.db.prepare(query)
 }}
 f.queries.length=0;const progress=await readAcademySchedulerProgress(noWorkDb,'owner',10000),bytes=f.queries.reduce((sum,row)=>sum+row.bytes,0)
 assert.equal(progress.training.simulations,42);assert.equal(progress.training.completedTrials,3);assert.equal(progress.training.dailyUsed,30)
 assert.equal(progress.tournament?.completed,77);assert.equal(progress.tournament?.ongoing,true,'checkpoint presence comes from the signed manifest without loading it')
 assert.deepEqual(progress.policies,{academy:{enabled:false}});assert.equal(progress.currentBaselineChecked,false);assert.equal(progress.savedVersionsOnly,true)
 assert.deepEqual(progress.coaching,{scope:'account_snapshot',pending:1,running:1,completed:1,interrupted:1,attempts:8,errors:1})
 assert.ok(!f.queries.some(row=>row.args.some(arg=>typeof arg==='string'&&(/jobs:live-trial:checkpoint|tournaments:.*:checkpoint/.test(arg)))))
 assert.equal(f.queries.filter(row=>row.query.includes('FROM academy_accounts')).length,1)
 assert.ok(bytes<fullBytes/3,`scheduler ${bytes}, full ${fullBytes}`)
 assert.ok(JSON.stringify(progress).length<5000)
 assert.equal('storageDiagnostics' in progress,false);assert.equal('recentVerifications' in progress,false)
 t.diagnostic(`D1 read bytes: full ${fullBytes}; scheduler ${bytes}; completed proofs and separate checkpoints omitted`)
 const other=await readAcademySchedulerProgress(noWorkDb,'other',10000)
 assert.equal(other.training.simulations,0);assert.equal(other.tournament,null)
})

test('scheduler snapshots preserve the exact player wait without needing a battle body',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const state=emptyAcademy(),season=createTournament('exam',123,4)
 const index=tournamentFixtures(season.seedOffset,season.suiteVersion,season.calendarVersion).findIndex(fixture=>fixture.blue==='player'||fixture.red==='player')
 assert.ok(index>=0);season.completed=index;season.status='running';season.nextMatchAt=10000;state.tournaments=[season]
 await archiveAcademyState(f.db,'owner',state,1)
 assert.equal((await readAcademySchedulerProgress(f.db,'owner',9999)).tournament?.awaitingPlayer,false)
 assert.equal((await readAcademySchedulerProgress(f.db,'owner',10000)).tournament?.awaitingPlayer,true)
 assert.equal((await readAcademySchedulerProgress(f.db,'owner',10000)).tournament?.ongoing,false)
})

test('a lone plan advances through the existing foreground pump only when eligible, without modifying the queue on observation',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const state=emptyAcademy();state.background=true;state.trainingAuthority='respect_orders'
 await archiveAcademyState(f.db,'owner',state,1)
 const {submitTacticalCandidate}=await import('../server/tactical-candidates')
 const plan=defaultTactic('friendly:7','battalion');plan.branches[0].percent=63
 const pending=async()=>f.request('workStatus=1')
 assert.deepEqual(await pending(),{hasWork:false})
 await submitTacticalCandidate(f.db,'owner',{plan,commander:plan.commander,mode:plan.mode,expected:1,requestId:'standalone-plan'},10)
 const row=()=>f.sql.prepare("SELECT * FROM tactical_candidates WHERE uid='owner'").get()
 const before=row()
 assert.deepEqual(await pending(),{hasWork:true});assert.deepEqual(row(),before)
 f.sql.exec("UPDATE tactical_candidates SET lease_until=20000")
 assert.deepEqual(await pending(),{hasWork:false})
 f.sql.exec("UPDATE tactical_candidates SET lease_until=0,payload=json_set(payload,'$.reviewed',json('{}'))")
 assert.deepEqual(await pending(),{hasWork:false})
 const enabled=await readAcademyState(f.db,'owner');enabled.trainingAuthority='all'
 await archiveAcademyState(f.db,'owner',enabled,2)
 assert.deepEqual(await pending(),{hasWork:true})
 const paused=await readAcademyState(f.db,'owner');paused.background=false
 await archiveAcademyState(f.db,'owner',paused,3)
 assert.deepEqual(await pending(),{hasWork:false})
})
