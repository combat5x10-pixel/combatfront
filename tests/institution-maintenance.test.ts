import {readAcademyState} from '../server/academy-history.mjs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {handleInstitutionMaintenance} from '../server/institution-maintenance'
import {ACADEMY_RULES} from '../src/game/academy/domain'
import {tacticalTables} from '../server/tactics'
import {createTournament,tournamentFixtures} from '../src/game/academy/benchmarks'
import {deterministicHash} from '../src/core/deterministic'
import {readAcademyProgress,ensureChampionship,runAcademyWork,activateIntensiveTraining} from '../server/academy'
import {claimAcademyWork,ACADEMY_WORK_LEASE_MS} from '../server/academy-work-lease'

const NOW=Date.UTC(2026,9,19,18),OWNER='owner@example.test',UID='configured-account'
const configured={INSTITUTION_OWNER_EMAIL:OWNER,INSTITUTION_ACCOUNT_UID:UID}
const rpc=(method='tools/call',params:any={name:'institutional_progress',arguments:{}})=>({jsonrpc:'2.0',id:7,method,params})
const request=(body:any=rpc(),identity:string|null=OWNER,extra:Record<string,string>={})=>new Request('https://game.test/mcp',{
 method:'POST',headers:{'content-type':'application/json',...(identity===null?{}:{'oai-authenticated-user-email':identity}),...extra},body:typeof body==='string'?body:JSON.stringify(body),
})
function fixture(){
 const sqlite=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(file=>file.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+file,'utf8'))
 const operations:Array<{sql:string,args:unknown[]}>=[]
 const statement=(sql:string,args:unknown[]=[])=>({
  bind(...values:unknown[]){return statement(sql,values)},
  async first(){operations.push({sql,args});return sqlite.prepare(sql).get(...args)??null},
  async all(){operations.push({sql,args});return {results:sqlite.prepare(sql).all(...args)}},
  async run(){operations.push({sql,args});return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}},
 })
 const db={prepare:statement,async batch(statements:ReturnType<typeof statement>[]){sqlite.exec('BEGIN');try{const values=[];for(const query of statements)values.push(await query.run());sqlite.exec('COMMIT');return values}catch(error){sqlite.exec('ROLLBACK');throw error}}}
 const env={...configured,DB:db}
 let time=NOW,workCalls=0
 const dependencies={readAcademyProgress,ensureChampionship,now:()=>time,async runAcademyWork(_db:unknown,uid:string){assert.equal(uid,UID);workCalls++}}
 const call=async(body:any=rpc(),identity:string|null=OWNER)=>{
  const response=await handleInstitutionMaintenance(request(body,identity),env,dependencies)
  return {status:response.status,body:await response.json()}
 }
 const saveCase=(id:string,payload:unknown,uid=UID)=>sqlite.prepare('INSERT INTO service_investigations(uid,id,battle_id,mode,payload,version,updated_at) VALUES(?,?,?,?,?,1,?)').run(uid,id,'battle','brigade',JSON.stringify(payload),NOW)
 return {sqlite,db,env,dependencies,call,saveCase,operations,time:()=>time,workCalls:()=>workCalls,setTime:(value:number)=>{time=value}}
}


// Test-only historical prefix selects an AI fixture in the 20-person calendar.
function aiSeason(){
 const season=createTournament('exam',99,4),metric={score:40,losses:5,gunHp:9,actions:10,errors:0,won:0,defeats:0,gunLost:0,scenarios:1}
 season.results=tournamentFixtures(99,4).slice(0,3).map(fixture=>({fixture,seconds:100,winner:'blue' as const,matchRules:'objective-v1' as const,endReason:'captured' as const,blue:{...metric,won:1},red:{...metric,gunHp:0,gunLost:1,defeats:1}}))
 season.completed=3;season.status='running';season.nextMatchAt=NOW
 return season
}

test('anonymous and unrelated identities cannot reach any database or worker method',async()=>{
 let accesses=0
 const forbidden=()=>{accesses++;throw new Error('Must not reach private data')}
 const env={...configured,DB:{prepare:forbidden}},deps:any={readAcademyProgress:forbidden,ensureChampionship:forbidden,runAcademyWork:forbidden}
 for(const name of ['institutional_progress','advance_institution_training','check_map_generation','test_map_generation','check_map_photorealism','battle_verdict_report']){
  const anonymous=await handleInstitutionMaintenance(request(rpc('tools/call',{name,arguments:{}}),null),env,deps)
  assert.equal(anonymous.status,401)
  const unrelated=await handleInstitutionMaintenance(request(rpc('tools/call',{name,arguments:{}}),'other@example.test'),env,deps)
  assert.equal(unrelated.status,403)
 }
 assert.equal(accesses,0)
})

test('map status follows only the latest owner job across pages and never starts work',async()=>{
 const prefix='workshop-art/v1/'+UID+'/', other='workshop-art/v1/another/';
 const older={key:prefix+'a'.repeat(64),uploaded:new Date(5000),customMetadata:{startedAt:'1000'}};
 const current={key:prefix+'b'.repeat(64),uploaded:new Date(4000),customMetadata:{startedAt:'2000',state:'job',stage:'rendering',providerState:'drawing',previewVersion:'1',providerCheckedAt:'3456'}};
 const ignored=[{key:current.key+'.preview1',uploaded:new Date(8000)},{key:other+'f'.repeat(64),uploaded:new Date(9000)}];
 const bucket={
  async list(options:any){assert.equal(options.prefix,prefix);return options.cursor ?
   {objects:[current,...ignored],truncated:false} : {objects:[older],cursor:'next',truncated:true}},
  async get(key:string){assert.equal(key,current.key);return current}
 };
 const deps:any={inspectMapGeneration:()=>assert.fail('Storage-only diagnostics must not inspect or poll the provider')};
 const response=await handleInstitutionMaintenance(request(rpc('tools/call',{name:'check_map_generation',arguments:{}})),{...configured,DB:{},REPLAYS:bucket},deps);
 const body=await response.json();
 assert.deepEqual(body.result.structuredContent,{status:'pending',startedAt:2000,stage:'rendering',providerState:'drawing',previewCount:1,providerCheckedAt:3456,
  source:'original-user-map',observedFrom:'storage',sourceSummary:{status:'not-recorded',reason:'No supported immutable v5 source is recorded for this image.'},verification:{status:'not-recorded'}});
 assert.doesNotMatch(JSON.stringify(body),/workshop-art|configured-account/);
})

test('discover, initialize and tool schemas expose no account data and do not require identity',async()=>{
 const forbidden=()=>{throw new Error('Discovery must not touch the database')},deps:any={readAcademyProgress:forbidden,ensureChampionship:forbidden,runAcademyWork:forbidden}
 for(const method of ['server/discover','initialize','tools/list']){
  const response=await handleInstitutionMaintenance(request(rpc(method,{}),null),{},deps)
  assert.equal(response.status,200);const json:any=await response.json()
  assert.equal(json.id,7)
  if(method==='server/discover'){assert.deepEqual(json.result.supportedVersions,['2026-07-28']);assert.deepEqual(json.result.capabilities,{tools:{}})}
  if(method==='initialize')assert.equal(json.result.protocolVersion,'2026-07-28')
  if(method==='tools/list'){
   assert.deepEqual(json.result.tools.map((tool:any)=>tool.name),['institutional_progress','advance_institution_training','check_map_generation','test_map_generation','check_map_photorealism','battle_verdict_report'])
   assert.equal(json.result.tools[0].annotations.readOnlyHint,true)
   assert.equal(json.result.tools[1].annotations.readOnlyHint,false)
   assert.deepEqual(json.result.tools[2].annotations,{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false})
   assert.deepEqual(json.result.tools[4].annotations,{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false})
   for(const tool of json.result.tools){assert.deepEqual(tool.inputSchema.properties,{});assert.equal(tool.inputSchema.additionalProperties,false)}
  }
  assert.doesNotMatch(JSON.stringify(json),/owner@example|configured-account/)
 }
 const initialized=await handleInstitutionMaintenance(request({jsonrpc:'2.0',method:'notifications/initialized'},null),{},deps)
 assert.equal(initialized.status,202)
})

test('read-only progress uses the configured account, counts saved cases and creates no heartbeat',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 f.saveCase('own-open',{status:'awaiting_explanation',explanations:[{text:'PRIVATE STATEMENT'}]})
 f.saveCase('own-training',{status:'closed_training_required',correctiveTasks:[{status:'queued'},{status:'verified'}]})
 f.saveCase('foreign',{status:'closed_training_required',correctiveTasks:[{status:'pending'}]},'other-account')
 const result=await f.call(rpc(),' OWNER@EXAMPLE.TEST ')
 assert.equal(result.status,200)
 const value=result.body.result.structuredContent
 assert.equal(value.service.total,2);assert.equal(value.service.awaitingExplanation,1);assert.equal(value.service.closedTrainingRequired,1)
 assert.deepEqual(value.service.correctiveTasks,{pending:0,queued:1,monitoring:0,verified:1,rejected:0})
 assert.equal(value.academy.tournament,null);assert.equal(value.maintenance.initialized,false)
 assert.equal(f.workCalls(),0)
 assert.equal(f.sqlite.prepare("SELECT name FROM sqlite_master WHERE name='institution_maintenance'").get(),undefined)
 assert.equal(f.operations.some(operation=>/^(CREATE|INSERT|UPDATE|DELETE)/.test(operation.sql)),false)
 assert.doesNotMatch(JSON.stringify(result.body),/PRIVATE STATEMENT|other-account/)
 for(const operation of f.operations.filter(operation=>operation.sql.includes('WHERE uid=')||operation.sql.includes('WHERE s.uid=')))assert.ok(operation.args.includes(UID))
})

test('read-only diagnostics expose shared account work without leaking its token or acquiring a lease',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 const token=await claimAcademyWork(f.db,UID,NOW,true)
 await claimAcademyWork(f.db,'other-account',NOW+10000)
 f.operations.length=0
 const value=(await f.call()).body.result.structuredContent.maintenance
 assert.equal(value.initialized,false);assert.equal(value.leaseActive,true)
 assert.equal(value.nextEligibleAt,NOW+ACADEMY_WORK_LEASE_MS)
 assert.deepEqual(value.workerLease,{initialized:true,active:true,expired:false,startedAt:NOW,leaseUntil:NOW+ACADEMY_WORK_LEASE_MS})
 assert.ok(token);assert.ok(!JSON.stringify(value).includes(token!))
 assert.equal(f.operations.some(operation=>/^(CREATE|INSERT|UPDATE|DELETE)/.test(operation.sql)),false)
 f.setTime(NOW+ACADEMY_WORK_LEASE_MS)
 const expired=(await f.call()).body.result.structuredContent.maintenance
 assert.equal(expired.leaseActive,false);assert.equal(expired.workerLease.expired,true);assert.equal(expired.nextEligibleAt,null)
 assert.equal(f.sqlite.prepare('SELECT token FROM academy_foreground_work WHERE uid=?').get(UID)!.token,token)
})

test('scheduler diagnostics take the later of the outer and shared worker leases',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 await f.call(rpc('tools/call',{name:'advance_institution_training',arguments:{}}))
 await claimAcademyWork(f.db,UID,NOW+2000)
 const value=(await f.call()).body.result.structuredContent.maintenance
 assert.equal(value.leaseActive,true);assert.equal(value.nextEligibleAt,NOW+2000+ACADEMY_WORK_LEASE_MS)
 assert.equal(value.completedRuns,1);assert.equal(value.workerLease.active,true)
})

test('one maintenance call starts a season, saves actual before/after state and persists bounded work timestamps',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 const body=rpc('tools/call',{name:'advance_institution_training',arguments:{}})
 const first=await f.call(body),result=first.body.result.structuredContent
 assert.equal(first.status,200);assert.equal(result.completed,true)
 assert.equal(result.before.academy.tournament,null)
 assert.equal(result.after.academy.tournament.total,380)
 assert.equal(result.after.academy.tournament.completed,0,'A worker return must never fabricate a completed match')
 assert.equal(result.after.maintenance.lastInvocationAt,NOW);assert.equal(result.after.maintenance.lastFinishedAt,NOW)
 assert.equal(result.after.maintenance.runs,1);assert.equal(result.after.maintenance.completedRuns,1);assert.equal(result.after.maintenance.leaseActive,false)
 assert.equal(f.workCalls(),1)
 const repeated=(await f.call(body)).body.result.structuredContent
 assert.equal(repeated.completed,false);assert.equal(repeated.after.academy.tournament.id,result.after.academy.tournament.id)
 assert.equal(f.workCalls(),1)
 f.setTime(NOW+15*60000)
 const resumed=(await f.call(body)).body.result.structuredContent
 assert.equal(resumed.completed,true);assert.equal(resumed.after.academy.tournament.id,result.after.academy.tournament.id)
 assert.equal(resumed.after.maintenance.runs,2);assert.equal(resumed.after.maintenance.lastFinishedAt,NOW+15*60000)
 assert.equal(f.workCalls(),2)
 assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM academy_accounts WHERE uid<>?').get(UID)!.count,0)
})

test('a concurrent maintenance request observes the active lease and cannot run a second quantum',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 let signal!:()=>void,release!:()=>void,calls=0
 const entered=new Promise<void>(resolve=>{signal=resolve}),gate=new Promise<void>(resolve=>{release=resolve})
 f.dependencies.runAcademyWork=async()=>{calls++;signal();await gate}
 const body=rpc('tools/call',{name:'advance_institution_training',arguments:{}}),first=f.call(body)
 await entered
 const second=(await f.call(body)).body.result.structuredContent
 assert.equal(second.completed,false);assert.equal(second.after.maintenance.leaseActive,true);assert.equal(calls,1)
 release();assert.equal((await first).body.result.structuredContent.completed,true)
 assert.equal((await f.call()).body.result.structuredContent.maintenance.completedRuns,1)
})

test('later scheduled ticks preserve disabled background training and a completed season',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 const body=rpc('tools/call',{name:'advance_institution_training',arguments:{}})
 await f.call(body)
 const row:any=f.sqlite.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get(UID)
 const state=JSON.parse(row.payload);state.background=false;state.tournaments[0].status='done'
 f.sqlite.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(state),UID)
 f.setTime(NOW+15*60000)
 const result=(await f.call(body)).body.result.structuredContent
 assert.equal(result.completed,true);assert.equal(result.after.academy.background,false)
 assert.equal(result.after.academy.tournament.status,'done')
 const saved:any=f.sqlite.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get(UID)
 assert.equal(JSON.parse(saved.payload).tournaments.length,1)
})

test('failed or interrupted work is never reported as successful and remains resumable',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 const body=rpc('tools/call',{name:'advance_institution_training',arguments:{}})
 f.dependencies.runAcademyWork=async()=>{throw new Error('PRIVATE DATABASE DETAIL')}
 const failed=(await f.call(body)).body
 assert.equal(failed.result.isError,true);assert.equal(failed.result.structuredContent.completed,false)
 assert.equal(failed.result.structuredContent.after.maintenance.error,'work_failed')
 assert.equal(failed.result.structuredContent.after.maintenance.completedRuns,0)
 assert.equal(failed.result.structuredContent.after.academy.tournament.completed,0)
 assert.doesNotMatch(JSON.stringify(failed),/PRIVATE DATABASE DETAIL/)
 f.setTime(NOW+120000);f.dependencies.runAcademyWork=async()=>{}
 const resumed=(await f.call(body)).body.result.structuredContent
 assert.equal(resumed.completed,true);assert.equal(resumed.after.maintenance.error,null)
 assert.equal(resumed.after.academy.tournament.id,failed.result.structuredContent.after.academy.tournament.id)
})

test('an account lease held by report work does not count a scheduled quantum as completed',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 const body=rpc('tools/call',{name:'advance_institution_training',arguments:{}})
 const dependencies={...f.dependencies,runAcademyWork:async()=>({completed:false})}
 const response=await handleInstitutionMaintenance(request(body),f.env,dependencies),result=(await response.json() as any).result
 assert.equal(result.isError,false);assert.equal(result.structuredContent.completed,false)
 assert.equal(result.structuredContent.after.maintenance.completedRuns,0)
 assert.equal(result.structuredContent.after.maintenance.leaseActive,false)
 assert.equal(result.structuredContent.after.maintenance.error,'work_in_progress')
})

test('verified plan progress distinguishes assignment from exact-version battle execution',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 await tacticalTables(f.db)
 const candidateId='accepted-tactic',planId='candidate:accepted-tactic',commander='friendly:7',taskId=`tactic-candidate:${candidateId}`
 f.sqlite.prepare('INSERT INTO tactical_plans(uid,mode,commander,map_id,version,payload) VALUES(?,?,?,?,?,?)').run(UID,'battalion',commander,'flat-v1',2,JSON.stringify({id:planId,verification:{defenseRules:2,accepted:true,rulesVersion:ACADEMY_RULES,candidateId}}))
 const observation={matchId:'real-bout',replayRef:'recorded-replay',eventId:'ordered-branch',at:NOW,versionId:planId,tactic:{version:2,branch:'counterbattery',seconds:12,action:'fire'}}
 const payload={sourceMode:'battalion',engineVersion:ACADEMY_RULES,appliedVersionId:planId,observation}
 const save=(uid:string,p:any)=>f.sqlite.prepare('INSERT OR REPLACE INTO development_tasks(uid,id,revision,status,commander,source_institution,updated_at,payload) VALUES(?,?,1,?,?,?,?,?)').run(uid,taskId,'applied',commander,'academy',NOW,JSON.stringify(p))
 save('other-account',payload)
 const plan=async()=>((await f.call()).body.result.structuredContent.tactics.currentVerifiedPlans[0])
 assert.equal((await plan()).executionObserved,false,'another account cannot prove execution')
 save(UID,{...payload,observation:undefined});assert.equal((await plan()).observation,null,'assignment alone has no order receipt')
 save(UID,{...payload,observation:{...observation,tactic:undefined}});assert.equal((await plan()).executionObserved,false,'legacy receipts lack exact-version evidence')
 save(UID,{...payload,observation:{...observation,tactic:{...observation.tactic,version:1}}});assert.equal((await plan()).executionObserved,false)
 save(UID,{...payload,sourceMode:'brigade'});assert.equal((await plan()).executionObserved,false)
 save(UID,payload);const observed=await plan();assert.equal(observed.executionObserved,true);assert.deepEqual(observed.observation,observation)
 assert.equal(f.workCalls(),0,'reading proof must not start a battle')
})

test('real worker persists an unfinished battle, resumes it, and spaces the next match only after a real result',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close());f.dependencies.runAcademyWork=(db,uid)=>runAcademyWork(db,uid,f.time(),{maxSlices:1})
 await ensureChampionship(f.db,UID,NOW)
 const initial:any=f.sqlite.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get(UID),initialState=JSON.parse(initial.payload);initialState.tournaments=[aiSeason()];f.sqlite.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(initialState),UID)
 const body=rpc('tools/call',{name:'advance_institution_training',arguments:{}})
 const first=(await f.call(body)).body.result
 assert.equal(first.isError,false)
 const before=first.structuredContent.after.academy.tournament
 assert.equal(before.completed,3);assert.equal(before.total,380);assert.ok(before.elapsedSeconds>0)
 const repeated=(await f.call(body)).body.result
 assert.equal(repeated.structuredContent.after.academy.tournament.elapsedSeconds,before.elapsedSeconds,'minute deduplication cannot replay the same quantum')
 f.setTime(NOW+60000)
 // Force dispatcher preference only in the fixture; this test isolates continuation.
 const cursor:any=f.sqlite.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get(UID);const cursorState=JSON.parse(cursor.payload);cursorState.lastBackgroundKind='benchmark';f.sqlite.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(cursorState),UID)
 const continued=(await f.call(body)).body.result
 assert.equal(continued.structuredContent.after.academy.tournament.completed,3)
 assert.ok(continued.structuredContent.after.academy.tournament.elapsedSeconds>before.elapsedSeconds)
 // Test-only terminal setup lets the production engine itself determine capture.
 const state=(await readAcademyState(f.db,UID))!,cp=state.tournaments![0].checkpoint!,gun=cp.game.redArt
 gun.hp=.001;gun.moving=false;gun.targetX=null;gun.targetY=null
 cp.game.outposts.push({id:'test-objective-contact',side:'blue',x:gun.x,y:gun.y,troops:100,level:4,range:4,size:4,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
 const {integrity,visual,...checkpointBody}=cp;void integrity;void visual;cp.integrity=deterministicHash(0x7c29,JSON.stringify(checkpointBody))
 f.sqlite.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(state),UID)
 state.lastBackgroundKind='benchmark';f.sqlite.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(state),UID)
 f.setTime(NOW+120000)
 const finished=(await f.call(body)).body.result
 assert.equal(finished.isError,false);assert.equal(finished.structuredContent.after.academy.tournament.completed,4)
 assert.equal(finished.structuredContent.after.academy.tournament.nextAt,NOW+60*60000)
 f.setTime(NOW+180000)
 const early=(await f.call(body)).body.result
 assert.equal(early.structuredContent.after.academy.tournament.completed,4)
 assert.equal(early.structuredContent.after.academy.tournament.ongoing,false,'next match cannot start before its scheduled interval')
 const saved=await readAcademyState(f.db,UID)
 assert.equal(saved.chats.academy.some((m:any)=>/^championship-(start|result):/.test(m.id)),false,'ordinary matches produce no individual lobby announcements')
})

test('malformed envelopes, unsupported methods, extra account arguments and oversized requests are rejected before database access',async()=>{
 let accesses=0;const forbidden=()=>{accesses++;throw new Error('Should not access DB')}
 const env={...configured,DB:{prepare:forbidden}},deps:any={readAcademyProgress:forbidden,ensureChampionship:forbidden,runAcademyWork:forbidden}
 const invalid:any[]=['{',[],{jsonrpc:'1.0',id:1,method:'tools/list'},{jsonrpc:'2.0',id:{uid:UID},method:'tools/list'},
  {jsonrpc:'2.0',method:'tools/call',params:{name:'advance_institution_training'}},rpc('tools/call',{name:'institutional_progress',arguments:{uid:'other-account'}}),
  rpc('tools/call',{name:'advance_institution_training',arguments:{force:true}}),rpc('tools/call',{name:'institutional_progress',arguments:[]}),
  rpc('tools/call',{name:'unknown',arguments:{}}),rpc('tools/list',[]),rpc('unsupported',{})]
 for(const value of invalid){const response=await handleInstitutionMaintenance(request(value),env,deps);assert.ok(response.status>=400);assert.ok((await response.json() as any).error)}
 const tooLarge=await handleInstitutionMaintenance(request(rpc('tools/call',{name:'institutional_progress',arguments:{large:'x'.repeat(16384)}})),env,deps)
 assert.equal(tooLarge.status,413)
 const method=await handleInstitutionMaintenance(new Request('https://game.test/mcp'),env,deps)
 assert.equal(method.status,405);assert.equal(method.headers.get('allow'),'POST')
 const contentType=await handleInstitutionMaintenance(request(rpc(),OWNER,{'content-type':'text/plain'}),env,deps)
 assert.equal(contentType.status,415)
 const unconfigured=await handleInstitutionMaintenance(request(),{DB:env.DB},deps)
 assert.equal(unconfigured.status,503)
 assert.equal(accesses,0)
})


test('intensive launch preserves evidence, covers all 18, raises only teaching allowance and resumes multiple real steps',async t=>{
 const f=fixture();t.after(()=>f.sqlite.close())
 await ensureChampionship(f.db,UID,NOW)
 const row:any=f.sqlite.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get(UID),state=JSON.parse(row.payload)
 state.tournaments=[aiSeason()]
 state.computeBudget={day:Math.floor(NOW/86400000),used:320}
 f.sqlite.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(state),UID)
 await runAcademyWork(f.db,UID,NOW,{scheduled:true,maxSlices:6})
 const after=(await readAcademyState(f.db,UID))!
 assert.equal(new Set(after.jobs.map((j:any)=>j.commander)).size,18)
 assert.equal(after.trainingPlan.revision,1)
 assert.ok(after.computeBudget.used>320,'already exhausted teaching is resumed without resetting its counter')
 assert.ok(after.tournaments[0].checkpoint?.ticks>0||after.tournaments[0].completed>3,'the due battle also gets CPU')
 assert.ok(after.scheduling.sequence>0,'the dispatcher persists real teaching turns')
 assert.ok(after.jobs.some((j:any)=>[j.checkpoint,...(j.race?.entries??[]).map((e:any)=>e.checkpoint)].some((cp:any)=>cp?.completedScenarios>0||cp?.active?.scenario?.ticks>0)),'actual exercise progress has been saved (admission or racing entry)')
 assert.ok(after.jobs.filter((j:any)=>j.state==='done').every((j:any)=>j.checkpoint?.result&&j.checkpoint.rows.length===20),'only complete verdicts may be counted')
 after.background=false;after.institutionPolicies.academy.enabled=false
 f.sqlite.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(after),UID)
 await activateIntensiveTraining(f.db,UID,NOW+60000)
 const paused:any=f.sqlite.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get(UID)
 assert.equal(JSON.parse(paused.payload).background,false,'later hourly runs preserve a deliberate pause')
})

test('explicit owner image verification restores the original recipe, reads the final without a second submission, and reports image dimensions',async()=>{
 const {testOwnerMapGeneration}=await import('../server/owner-map-generation.mjs')
 const uid='author',key='9'.repeat(64),path='workshop-art/v1/author/'+key
 const old={key:path,customMetadata:{state:'job',providerId:'resp_original',startedAt:String(Date.now()-7200000)}}
 const records=new Map<string,any>([[path,old]])
 const bucket={async get(k:string){const v=records.get(k);if(v?.bytes)return {...v,body:new Blob([v.bytes]).stream()};return v??null},
  async list(){return {objects:[old]}},async put(k:string,s:string){if(records.has(k))return null;records.set(k,{text:async()=>s});return {etag:'marker'}}}
 const env={REPLAYS:bucket,OPENAI_API_KEY:'local-test'}
 const bytes=Buffer.from('UklGRjIAAABXRUJQVlA4ICYAAABQAQCdASoBAAEAAUAmJQBOgC6gAP75Ns/bb34eawP9VU9ffoAAAA==','base64')
 let posts=0,lookups=0
 const generate=async(user:string,hash:string,input:any,opts:any)=>{
  posts++;assert.equal(user,uid);assert.equal(hash,key);assert.equal(opts.replaceProviderId,'resp_original');assert.equal(input.description,'Village')
  assert.equal(input.layout,'blueprint-layout-v4');assert.equal(input.guide,'data:image/jpeg;base64,/9j/AAAA');assert.equal(input.style,undefined)
  records.set(path,{key:path,size:bytes.length,bytes,customMetadata:{durationMs:'22999'}})
  return new Response(bytes,{headers:{'content-type':'image/webp','content-length':String(bytes.length),'x-map-art-duration-ms':'22999'}})
 }
 const fetcher=async()=>{lookups++;return Response.json({data:[{role:'user',content:[
  {type:'input_text',text:'Art instructions\nVillage'},
  {type:'input_image',image_url:'data:image/jpeg;base64,/9j/AAAA'},
  {type:'input_image',image_url:'data:image/jpeg;base64,/9j/BBBB'}
 ]}]})}
 for(let i=0;i<2;i++){
  const result=await testOwnerMapGeneration(env,uid,()=>{throw Error('Unexpected fallback')},generate,fetcher)
  assert.equal(result.status,'ready');assert.equal(result.source,'original');assert.equal(result.width,1);assert.equal(result.height,1)
  assert.equal(result.durationMs,22999);assert.deepEqual(Buffer.from(result.image.data,'base64'),bytes)
 }
 assert.equal(posts,1);assert.equal(lookups,1)
})

function ownerMapRecords(entries:[string,any][]=[]) {
 const records=new Map<string,any>(entries)
 let writes=0
 const bucket={
  async get(key:string){const value=records.get(key);return value?.bytes?{...value,body:new Blob([value.bytes]).stream()}:value??null},
  async list(){return {objects:[...records.values()].filter(value=>value.key)}},
  async put(key:string,value:string){writes++;if(records.has(key))return null;records.set(key,{text:async()=>value});return {etag:'marker'}}
 }
 return {records,bucket,writes:()=>writes}
}

test('owner map verification does not replace missing or style-only input with a generic paid fixture',async()=>{
 const {testOwnerMapGeneration}=await import('../server/owner-map-generation.mjs')
 const path='workshop-art/v1/author/'+'a'.repeat(64)
 for(const stored of [false,true]){
  const old={key:path,customMetadata:{state:'failed',providerId:'resp_style_only',layout:'photo-layout-v3',startedAt:String(Date.now()-7200000)}}
  const f=ownerMapRecords(stored?[[path,old]]:[])
  const result=await testOwnerMapGeneration({REPLAYS:f.bucket,OPENAI_API_KEY:'test'},'author',
   ()=>assert.fail('No generic fixture is allowed'),()=>assert.fail('No paid generation without the original guide'),
   async()=>Response.json({data:[{role:'user',content:[{type:'input_text',text:'Instructions\nPlateau'},
    {type:'input_image',image_url:'data:image/jpeg;base64,/9j/AAAA'}]}]}))
  assert.equal(result.status,'unavailable');assert.match(result.message,/Платный запрос не отправлен/)
  assert.equal(f.writes(),0,'an unavailable source must not pin a fake verification record')
 }
})

test('owner verification requires stored v4 input to match the current attempt and contain the original guide only',async()=>{
 const {testOwnerMapGeneration}=await import('../server/owner-map-generation.mjs')
 const path='workshop-art/v1/author/'+'b'.repeat(64)
 const old={key:path,customMetadata:{state:'failed',attempt:'original-attempt',startedAt:String(Date.now()-7200000)}}
 const blueprint={layout:'blueprint-layout-v4',guide:'data:image/jpeg;base64,/9j/AAAA',description:'Plateau with two bypasses'}
 for(const variant of ['matching','stale','style-only','malformed']){
  const payload=variant==='style-only'?{layout:'blueprint-layout-v4',style:blueprint.guide,description:blueprint.description}:blueprint
  const source={customMetadata:{attempt:variant==='stale'?'other-attempt':'original-attempt',layout:'blueprint-layout-v4'},
   text:async()=>variant==='malformed'?'{':JSON.stringify(payload)}
  const f=ownerMapRecords([[path,old],[path+'.blueprint-v4',source]])
  let submissions=0
  const result=await testOwnerMapGeneration({REPLAYS:f.bucket,OPENAI_API_KEY:'test'},'author',()=>assert.fail('No fixture'),
   async(uid:string,key:string,input:any)=>{
    submissions++;assert.equal(uid,'author');assert.equal(key,'b'.repeat(64));assert.deepEqual(input,blueprint)
    return Response.json({stage:'submitting'},{status:202})
   },()=>assert.fail('A stored blueprint needs no provider history lookup'))
  assert.equal(submissions,variant==='matching'?1:0)
  assert.equal(result.status,variant==='matching'?'pending':'unavailable')
 }
})

test('a historical screenshot marker can only return its completed image, never restart a generic fixture',async()=>{
 const {testOwnerMapGeneration}=await import('../server/owner-map-generation.mjs')
 const key='c'.repeat(64),path='workshop-art/v1/author/'+key,marker='workshop-art-tests/v1/author/direct-flare'
 const bytes=Buffer.from('UklGRjIAAABXRUJQVlA4ICYAAABQAQCdASoBAAEAAUAmJQBOgC6gAP75Ns/bb34eawP9VU9ffoAAAA==','base64')
 for(const completed of [true,false]){
  const saved={text:async()=>JSON.stringify({source:'screenshot',key})}
  const object=completed?{key:path,bytes,size:bytes.length,customMetadata:{durationMs:'42'}}:{key:path,customMetadata:{state:'failed'}}
  const f=ownerMapRecords([[marker,saved],[path,object]])
  const result=await testOwnerMapGeneration({REPLAYS:f.bucket,OPENAI_API_KEY:'test'},'author',()=>assert.fail('Historical fixture cannot restart'),
   ()=>assert.fail('A historical marker never buys a substitute image'),()=>assert.fail('No history lookup'))
  assert.equal(result.status,completed?'ready':'unavailable');assert.equal(result.source,'screenshot')
  if(completed)assert.deepEqual(Buffer.from(result.image.data,'base64'),bytes)
  assert.equal(f.writes(),0)
 }
})

function photoProbeFixture(){
 const records=new Map<string,any>();let revision=0
 const bucket={
  async get(key:string){
   const stored=records.get(key);if(!stored)return null
   return {...stored,body:new Blob([stored.bytes]).stream(),text:async()=>new TextDecoder().decode(stored.bytes),arrayBuffer:async()=>new Blob([stored.bytes]).arrayBuffer()}
  },
  async list({prefix}:any){return {objects:[...records.values()].filter(value=>value.key.startsWith(prefix)),truncated:false}},
  async put(key:string,value:any,options:any={}){
   const previous=records.get(key),condition=options.onlyIf
   if(condition instanceof Headers&&condition.get('if-none-match')==='*'&&previous)return null
   if(condition?.etagMatches&&previous?.etag!==condition.etagMatches)return null
   const bytes=new Uint8Array(await new Response(value).arrayBuffer()),etag=String(++revision)
   records.set(key,{key,bytes,size:bytes.length,etag,uploaded:new Date(),customMetadata:options.customMetadata??{},httpMetadata:options.httpMetadata??{}})
   return {key,etag}
  }
 }
 const input={layout:'landscape-photo-v5',generationRecipe:'natural-v181-refined-v1',guideRole:'composition-reference-v2',guide:'data:image/jpeg;base64,/9j/AAAA',style:'data:image/jpeg;base64,/9j/BBBB',description:JSON.stringify({landscapeIntent:'natural-terrain-v1',landscape:'Plateau, cliffs, two bypass roads and a central footpath.'})}
 const bytes=Buffer.from('UklGRjIAAABXRUJQVlA4ICYAAABQAQCdASoBAAEAAUAmJQBOgC6gAP75Ns/bb34eawP9VU9ffoAAAA==','base64')
 const inspect=async(object:any)=>object.customMetadata.state?
  Response.json({error:await object.text(),stage:object.customMetadata.stage},{status:422}):
  new Response(object.body,{headers:{'content-type':'image/webp','content-length':String(object.size),'x-map-art-duration-ms':object.customMetadata.durationMs??''}})
 return {records,bucket,input,bytes,inspect,env:{...configured,DB:{},REPLAYS:bucket,OPENAI_API_KEY:'mock'}}
}

test('photorealism tool returns one isolated controlled v5 artifact and never replaces the latest user map',async()=>{
 const {checkLatestMapGeneration}=await import('../server/owner-map-generation.mjs')
 const f=photoProbeFixture(),ownerPath='workshop-art/v1/'+UID+'/'+'a'.repeat(64)
 await f.bucket.put(ownerPath,'untouched user map',{customMetadata:{state:'failed',startedAt:'1234'}})
 let submissions=0,fixtures=0,reviews=0
 const audit={layoutReview:{status:'matches',issues:[]},photoReview:{status:'photographic',issues:[]},projection:'orthographic'}
 const dependencies:any={loadMapFixture:async()=>{fixtures++;return f.input},inspectMapGeneration:f.inspect,
  reviewMapGeneration:async(object:any)=>{
   reviews++;assert.match(object.key,/^workshop-art-probes\/v1\//)
   assert.deepEqual(new Uint8Array(await new Response(object.body).arrayBuffer()),new Uint8Array(f.bytes),'review receives a fresh unconsumed saved artifact')
   return Response.json(audit)
  },
  generateMap:async(uid:string,key:string,input:any,settings:any,storage:any)=>{
   submissions++;assert.equal(uid,UID);assert.deepEqual(input,f.input)
   assert.match(settings.attempt,/^[a-f0-9-]{36}$/)
   const logical='workshop-art/v1/'+uid+'/'+key
   assert.throws(()=>storage.get(ownerPath),/escaped its namespace/)
   await storage.put(logical+'.blueprint-v5',JSON.stringify(input),{customMetadata:{attempt:settings.attempt,layout:input.layout}})
   await storage.put(logical,f.bytes,{customMetadata:{durationMs:'19999'}})
   return f.inspect(await storage.get(logical))
  }}
 for(let i=0;i<2;i++){
  const response=await handleInstitutionMaintenance(request(rpc('tools/call',{name:'test_map_generation',arguments:{}})),f.env,dependencies)
  const result=(await response.json() as any).result,value=result.structuredContent
  assert.equal(value.status,'ready');assert.equal(value.source,'photorealism-regression');assert.equal(value.originalUserMap,false)
  assert.equal(value.fixture,'authored-plateau-before-settlements-snapshot');assert.equal(value.fixtureOrigin,'authored-map-snapshot');assert.match(value.inputSha256,/^[a-f0-9]{64}$/)
  assert.equal(value.width,1);assert.equal(value.height,1);assert.equal(value.durationMs,19999)
  assert.deepEqual(value.verification,{status:'ready',...audit})
  assert.equal(value.image,undefined,'base64 remains an image content block, not a text artifact')
  assert.deepEqual(Buffer.from(result.content.find((part:any)=>part.type==='image').data,'base64'),f.bytes)
 }
 assert.equal(submissions,1);assert.equal(fixtures,1);assert.equal(reviews,2,'each read can retrieve the cached production review')
 assert.equal(await (await f.bucket.get(ownerPath))!.text(),'untouched user map')
 assert.equal([...f.records.keys()].filter(key=>key.startsWith('workshop-art/v1/')).length,1)
 await checkLatestMapGeneration(f.bucket,UID,async(object:any)=>{assert.equal(object.key,ownerPath);return f.inspect(object)})
 assert.equal([...f.records.keys()].filter(key=>key.startsWith('workshop-art-probes/v1/')).length,3)
})

test('concurrent photorealism probes and failures cannot trigger a second paid attempt',async()=>{
 const {runPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const f=photoProbeFixture();let entered!:()=>void,release!:()=>void,submissions=0
 const started=new Promise<void>(resolve=>{entered=resolve}),gate=new Promise<void>(resolve=>{release=resolve})
 const generate=async(uid:string,key:string,_input:any,_settings:any,storage:any)=>{
  submissions++;entered();await gate
  await storage.put('workshop-art/v1/'+uid+'/'+key,'provider connection interrupted',{customMetadata:{state:'failed',stage:'processing'}})
  return Response.json({error:'provider connection interrupted'},{status:422})
 }
 const call=()=>runPhotorealismProbe(f.env,UID,async()=>f.input,generate,f.inspect)
 const first=call();await started
 const concurrent=await call();assert.equal(concurrent.status,'pending');assert.equal(concurrent.stage,'claimed');assert.equal(submissions,1)
 release();assert.equal((await first).status,'failed')
 assert.equal((await call()).status,'failed');assert.equal(submissions,1)
})

test('photorealism claim survives an interrupted worker without buying a replacement',async()=>{
 const {runPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const f=photoProbeFixture();let submissions=0
 const generate=async()=>{submissions++;throw Error('worker stopped after claim')}
 const call=()=>runPhotorealismProbe(f.env,UID,async()=>f.input,generate,f.inspect)
 await assert.rejects(call,/claimed image generation/)
 const marker=[...f.records.keys()].find(key=>key.endsWith('/claim'))!
 const claim=JSON.parse(await (await f.bucket.get(marker))!.text());claim.startedAt-=300000
 await f.bucket.put(marker,JSON.stringify(claim))
 const repeated=await call();assert.equal(repeated.status,'unavailable');assert.equal(repeated.source,'photorealism-regression')
 assert.equal(submissions,1);assert.match(repeated.message,/Повторный платный запрос не отправлен/)
})

test('photorealism regression refuses an old or incomplete fixture before reserving or paying',async()=>{
 const {runPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 for(const change of [{generationRecipe:undefined},{generationRecipe:'old-recipe'},{guideRole:undefined},{guideRole:'composition-reference-v1'},{guideRole:'legacy-schematic'},{layout:'blueprint-layout-v4'},{style:undefined},{guide:undefined},{description:''},{description:'x'.repeat(64001)},{description:'Unstructured legacy description'},{description:JSON.stringify({landscape:'Legacy exact placement'})}]){
  const f=photoProbeFixture()
  const result=await runPhotorealismProbe(f.env,UID,async()=>({...f.input,...change}),()=>assert.fail('No paid request'),f.inspect)
  assert.equal(result.status,'unavailable');assert.equal(f.records.size,0)
 }
})

test('photorealism image transport rejects incomplete and overlong WebP streams',async()=>{
 const {runPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 for(const declared of [1,100]){
  const f=photoProbeFixture()
  await assert.rejects(()=>runPhotorealismProbe(f.env,UID,async()=>f.input,async()=>new Response(f.bytes,
   {headers:{'content-type':'image/webp','content-length':String(declared)}}),f.inspect),/Invalid stored size|Incomplete image/)
 }
})

test('photorealism audit pending, rejection and failure preserve the saved image without resubmitting',async()=>{
 const {runPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const f=photoProbeFixture();let submissions=0
 const generate=async(uid:string,key:string,_input:any,_settings:any,storage:any)=>{
  submissions++;const path='workshop-art/v1/'+uid+'/'+key
  await storage.put(path,f.bytes);return f.inspect(await storage.get(path))
 }
 const rejected={layoutReview:{status:'mismatch',issues:['Нет центральной тропы.']},photoReview:{status:'diagrammatic',issues:['Видна сетка.']},projection:'directional'}
 const cases=[
  {review:async()=>Response.json({pending:true},{status:202}),expected:{status:'pending'}},
  {review:async()=>Response.json(rejected),expected:{status:'ready',...rejected}},
  {review:async()=>Response.json({error:'Audit interrupted'},{status:502}),expected:{status:'failed',httpStatus:502,message:'Audit interrupted'}},
  {review:async()=>Response.json({projection:'orthographic'}),expected:{status:'unavailable',message:'Could not verify the saved regression image.'}},
  {review:async()=>{throw Error('Connection interrupted')},expected:{status:'unavailable',message:'Could not verify the saved regression image.'}},
 ]
 for(const {review,expected} of cases){
  const result=await runPhotorealismProbe(f.env,UID,async()=>f.input,generate,f.inspect,review)
  assert.equal(result.status,'ready');assert.deepEqual(Buffer.from(result.image.data,'base64'),f.bytes)
  assert.deepEqual(result.verification,expected)
 }
 assert.equal(submissions,1)
})

test('v172 invalid probe key is rejected by the real generator before storage or any provider request',async()=>{
 const {generateDirectMapArt}=await import('../server/map-art.mjs')
 const key='775b57212bd40c5a4035433624d423c864f10d8e1264871839383bf57f947af69'
 assert.equal(key.length,65)
 await assert.rejects(()=>generateDirectMapArt({OPENAI_API_KEY:'mock',REPLAYS:{get:()=>assert.fail('Key rejection precedes storage')}},UID,key,{},
  {fetcher:()=>assert.fail('Rejected key cannot incur a provider request')}),(reason:any)=>reason.status===400)
})

async function seedArchivedProbe(f:ReturnType<typeof photoProbeFixture>,variant:'plateau'|'relief'|'routes'|'natural'|'semantic'|'passages'|'orientation'|'composition'|'natural-composition'='plateau'){
 const revision='landscape-photo-v5-'+variant+'-2026-11-23',prefix='workshop-art-probes/v1/'+UID+'/'+revision+'/'
 const key=variant==='natural-composition'?'8d7399c52f8a9de0b8a43f121870d3f1d61599047393b7fc5f8efb7b61dbb12d':variant==='composition'?'463042e2c0b2732512d82c1173991678fd6d727866ddf01f19c62552857424c2':variant==='orientation'?'18c944479443e126aad6f1fedf34c94ad619e7762d71dc4c6ec4e4b16d76f7f0':variant==='passages'?'39745e98b8f9091756cdd46863bbcbd0e937fb922b78f28c657457041b82eeac':variant==='semantic'?'2a8e6572c9a8a5c3a522307898d76b984482a1ed9ceeeaf674d0c6936166bce7':variant==='natural'?'be87e68173aa743addcd8d92f479648e1e975ee3525d9cdaf093687581428346':variant==='routes'?'265532ddf59b2a5bc656d47a29251b4cb942843604b44fc4255e3674254cd0d9':variant==='relief'?'1bf7e7823d0ebd887f9ed80bad48ceb810aff08a025436fedb4778fb6cd75ccb':'69198177cd79fa76001943fbce24dcac7800ee03d0ea8daba792bc6c3ee4858f'
 const attempt=variant==='natural-composition'?'e6338a09-55dc-4b45-8e5b-bdd6aeb51a28':variant==='composition'?'7de11806-8a71-45da-9c41-e07dada98e38':variant==='orientation'?'6af8134f-8f6d-4e9c-8988-45b98e2b13c0':variant==='passages'?'83362d73-e3ff-4c6b-b32b-e59accf7eab7':variant==='semantic'?'46b984d5-a939-4165-bd01-e56b99fb2aac':variant==='natural'?'4c2ac38e-62dc-46ef-88da-26372e44b764':variant==='routes'?'797428f4-4a22-4ca6-bc8f-99dd93e70899':variant==='relief'?'c0847156-9a28-4924-9e43-187d36dc3b82':'520c6329-971a-4a96-a326-b6850f794721'
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(f.input))))
 const claim={source:'photorealism-regression',revision,...(['composition','natural-composition'].includes(variant)?{fixture:'authored-plateau-before-settlements-snapshot',fixtureOrigin:'authored-map-snapshot'}:{fixture:'plateau-two-bypasses-central-footpath'}),originalUserMap:false,startedAt:Date.now()-300000,
  inputSha256:Array.from(digest,value=>value.toString(16).padStart(2,'0')).join(''),generatorKey:key}
 const verdict={schema:1,layoutReview:{status:'mismatch',issues:['Обрывы и озёра расположены неверно.']},photoReview:{status:'photographic',issues:[]},projection:'orthographic'}
 await f.bucket.put(prefix+'claim',JSON.stringify(claim))
 await f.bucket.put(prefix+key,f.bytes,{customMetadata:{attempt,layout:'landscape-photo-v5'},httpMetadata:{contentType:'image/webp'}})
 await f.bucket.put(prefix+key+'.terrain-v5',JSON.stringify(verdict),{customMetadata:{state:'ready',attempt}})
 return {prefix,claim,verdict}
}

test('v181-refined probe preserves the authored snapshot and uses one style-only production attempt without changing archived plateau',async()=>{
 const {runPhotorealismProbe,readPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const {generateDirectMapArt,inspectExistingMapArt}=await import('../server/map-art.mjs')
 const f=photoProbeFixture()
 Object.assign(f.input,{guideRole:'composition-reference-v2'})
 f.input.guide='data:image/jpeg;base64,'+readFileSync('qa/map-edit/owner-composition-guide.jpg').toString('base64')
 f.input.style='data:image/jpeg;base64,'+readFileSync('qa/map-edit/style-atlas-v5.jpg').toString('base64')
 const {prefix,claim}=await seedArchivedProbe(f),archived=[...f.records].filter(([key])=>key.startsWith(prefix))
 f.input.description=JSON.parse(readFileSync('qa/map-edit/owner-composition-fixture.json','utf8')).description
 const authored=JSON.parse(f.input.description)
 assert.equal(authored.landscapeIntent,'natural-terrain-v1')
 assert.equal(authored.spatialAnchors.regions.length,15);assert.equal(authored.spatialAnchors.routes.length,14)
 let submissions=0,providerEdits=0
 const generate=async(uid:string,key:string,input:any,settings:any,storage:any)=>{
  submissions++;assert.equal(key,'73e9f732860e6f12cd0ba75128b8718542a810701ff90b1d6998c070784137dc');assert.notEqual(key,claim.generatorKey)
  assert.equal(settings.attempt,'43651aa4-cd5c-4bd7-8a55-04b55b9c7c92')
  return generateDirectMapArt({...f.env,REPLAYS:storage},uid,key,input,{...settings,fetcher:async(url:string,init:any)=>{
   if(url==='https://api.openai.com/v1/models')return Response.json({data:[{id:'gpt-image-2.6-flare'},{id:'gpt-image-2.6-sunburst'}]})
   assert.equal(url,'https://api.openai.com/v1/images/edits');providerEdits++
   const sent=JSON.parse(init.body);assert.equal(sent.model,'gpt-image-2.6-flare')
   assert.deepEqual(sent.images,[{image_url:f.input.style}])
   assert.match(sent.prompt,/SEMANTIC LANDSCAPE PLAN:/);assert.equal(sent.prompt.includes(f.input.description),false)
   const webp=f.bytes.toString('base64')
   return new Response('data: '+JSON.stringify({type:'image_edit.completed',b64_json:webp})+'\n\n',{headers:{'content-type':'text/event-stream'}})
  }})
 }
 const call=()=>runPhotorealismProbe(f.env,UID,async()=>f.input,generate,(object:any)=>inspectExistingMapArt(f.env,object))
 const results=await Promise.all([call(),call()]);assert.ok(results.some(result=>result.status==='ready'))
 assert.equal((await call()).status,'ready');assert.equal(submissions,1);assert.equal(providerEdits,1)
 assert.deepEqual([...f.records].filter(([key])=>key.startsWith(prefix)),archived)
 assert.equal([...f.records.keys()].filter(path=>path.endsWith('/claim')).length,2)
 const read=await readPhotorealismProbe(f.bucket,UID)
 assert.equal(read.revision,'landscape-photo-v5-v181-refined-2026-11-23');assert.equal(read.status,'ready');assert.equal(read.isCurrentRevision,true)
 assert.equal(read.fixture,'authored-plateau-before-settlements-snapshot');assert.equal(read.fixtureOrigin,'authored-map-snapshot');assert.equal(read.originalUserMap,false)
 assert.deepEqual(read.verification,{status:'missing'},'reading does not start a missing review')
})

test('read-only photorealism tool returns the archived image and cached verdict without keys, providers or writes',async()=>{
 const f=photoProbeFixture(),{verdict}=await seedArchivedProbe(f),snapshot=[...f.records]
 const forbidden=()=>assert.fail('The read-only tool must never call generation, inspection or model review')
 const response=await handleInstitutionMaintenance(request(rpc('tools/call',{name:'check_map_photorealism',arguments:{}})),
  {...f.env,OPENAI_API_KEY:undefined},{loadMapFixture:forbidden,generateMap:forbidden,inspectMapGeneration:forbidden,reviewMapGeneration:forbidden} as any)
 const result=(await response.json() as any).result
 assert.equal(result.structuredContent.revision,'landscape-photo-v5-plateau-2026-11-23')
 assert.equal(result.structuredContent.isCurrentRevision,false);assert.equal(result.structuredContent.currentRevision,'landscape-photo-v5-v181-refined-2026-11-23')
 assert.equal(result.structuredContent.status,'ready');assert.equal(result.isError,false)
 const {schema,...expected}=verdict;void schema
 assert.deepEqual(result.structuredContent.verification,{status:'ready',...expected})
 assert.deepEqual(Buffer.from(result.content.find((part:any)=>part.type==='image').data,'base64'),f.bytes)
 assert.deepEqual([...f.records],snapshot)
})

test('new probe never applies the retired invalid-key migration to an incomplete claim',async()=>{
 const {runPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const f=photoProbeFixture(),{claim}=await seedArchivedProbe(f),revision='landscape-photo-v5-v181-refined-2026-11-23'
 const marker='workshop-art-probes/v1/'+UID+'/'+revision+'/claim'
 await f.bucket.put(marker,JSON.stringify({...claim,revision,generatorKey:undefined}))
 const before=await (await f.bucket.get(marker))!.text()
 const result=await runPhotorealismProbe(f.env,UID,()=>assert.fail('Do not load a new fixture for a corrupt claim'),
  ()=>assert.fail('Do not retry a claimed attempt'),f.inspect)
 assert.equal(result.status,'unavailable');assert.equal(await (await f.bucket.get(marker))!.text(),before)
})

test('latest archived relief result remains historical while the composition probe is unstarted',async()=>{
 const {readPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const f=photoProbeFixture();await seedArchivedProbe(f);await seedArchivedProbe(f,'relief')
 const before=[...f.records],result=await readPhotorealismProbe(f.bucket,UID)
 assert.equal(result.status,'ready');assert.equal(result.revision,'landscape-photo-v5-relief-2026-11-23')
 assert.equal(result.isCurrentRevision,false);assert.equal(result.currentRevision,'landscape-photo-v5-v181-refined-2026-11-23')
 assert.deepEqual([...f.records],before)
 assert.equal([...f.records.keys()].some(key=>key.includes('landscape-photo-v5-v181-refined-2026-11-23')),false)
})

test('archived routes revision is read before earlier relief and plateau without starting the new composition probe',async()=>{
 const {readPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const f=photoProbeFixture();await seedArchivedProbe(f);await seedArchivedProbe(f,'relief');await seedArchivedProbe(f,'routes')
 const before=[...f.records],result=await readPhotorealismProbe(f.bucket,UID)
 assert.equal(result.status,'ready');assert.equal(result.revision,'landscape-photo-v5-routes-2026-11-23')
 assert.equal(result.isCurrentRevision,false);assert.equal(result.currentRevision,'landscape-photo-v5-v181-refined-2026-11-23')
 assert.deepEqual([...f.records],before)
 assert.equal([...f.records.keys()].some(key=>key.includes('landscape-photo-v5-v181-refined-2026-11-23')),false)
})

test('the failed natural-landscape image remains historical and readable without starting composition generation',async()=>{
 const {readPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const f=photoProbeFixture();await seedArchivedProbe(f);await seedArchivedProbe(f,'relief');await seedArchivedProbe(f,'routes')
 const {prefix,claim,verdict}=await seedArchivedProbe(f,'natural')
 const failedReview={...verdict,projection:'directional'}
 await f.bucket.put(prefix+claim.generatorKey+'.terrain-v5',JSON.stringify(failedReview),{customMetadata:{state:'ready',attempt:'4c2ac38e-62dc-46ef-88da-26372e44b764'}})
 const before=[...f.records],result=await readPhotorealismProbe(f.bucket,UID)
 assert.equal(result.status,'ready');assert.equal(result.revision,'landscape-photo-v5-natural-2026-11-23')
 assert.equal(result.isCurrentRevision,false);assert.equal(result.currentRevision,'landscape-photo-v5-v181-refined-2026-11-23')
 assert.equal(result.verification.projection,'directional');assert.equal(result.verification.layoutReview.status,'mismatch')
 assert.deepEqual([...f.records],before)
 assert.equal([...f.records.keys()].some(key=>key.includes('landscape-photo-v5-v181-refined-2026-11-23')),false)
})

test('semantic generation stays historical with its rejected passage layout and camera verdict',async()=>{
 const {readPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const f=photoProbeFixture();await seedArchivedProbe(f,'natural')
 const {prefix,claim,verdict}=await seedArchivedProbe(f,'semantic')
 const failedReview={...verdict,layoutReview:{status:'mismatch',issues:['Нет центрального прохода и поперечных соединений.']},projection:'directional'}
 await f.bucket.put(prefix+claim.generatorKey+'.terrain-v5',JSON.stringify(failedReview),{customMetadata:{state:'ready',attempt:'46b984d5-a939-4165-bd01-e56b99fb2aac'}})
 const before=[...f.records],result=await readPhotorealismProbe(f.bucket,UID)
 assert.equal(result.status,'ready');assert.equal(result.revision,'landscape-photo-v5-semantic-2026-11-23')
 assert.equal(result.isCurrentRevision,false);assert.equal(result.currentRevision,'landscape-photo-v5-v181-refined-2026-11-23')
 assert.equal(result.verification.projection,'directional');assert.deepEqual(result.verification.layoutReview,failedReview.layoutReview)
 assert.equal(result.verification.photoReview.status,'photographic')
 assert.deepEqual([...f.records],before)
 assert.equal([...f.records.keys()].some(key=>key.includes('landscape-photo-v5-v181-refined-2026-11-23')),false)
})

async function savedOwnerDiagnosticFixture(options:{legacyPlan?:boolean,state?:string}={}){
 const f=photoProbeFixture(),key='e'.repeat(64),path='workshop-art/v1/'+UID+'/'+key,attempt='173ac2e8-53c2-4dc2-8e45-c64e658db4ee'
 const description=JSON.parse(readFileSync('qa/map-edit/photo-fixture-v5.json','utf8')).description
 const generationPlan={intent:'natural-terrain-v1',storedHistoricalPlan:true,regions:[{id:'authored-only',kind:'plateau'}],orientation:'north at top'}
 const source={...f.input,description,...(!options.legacyPlan?{renderMode:'semantic-plan-v1',generationPlan}:{})}
 const meta={attempt,layout:'landscape-photo-v5',startedAt:'4000',model:'stored-image-model',...(options.state?{state:options.state,stage:'processing'}:{})}
 await f.bucket.put(path,options.state==='failed'?'stored provider error':options.state?'stored job':f.bytes,{customMetadata:meta,httpMetadata:{contentType:options.state?'text/plain':'image/webp'}})
 await f.bucket.put(path+'.blueprint-v5',JSON.stringify(source),{customMetadata:{attempt,layout:source.layout}})
 const verdict={schema:1,layoutReview:{status:'mismatch',issues:['Сохранённая причина ошибки.']},photoReview:{status:'photographic',issues:[]},projection:'directional',
  rows:Array(20).fill('ODN'.repeat(10)),reliefRows:Array(20).fill('P'.repeat(10)),crossingCenters:[]}
 await f.bucket.put(path+'.terrain-v5',JSON.stringify(verdict),{customMetadata:{attempt,state:'ready'}})
 return{...f,path,attempt,source,verdict}
}

test('actual owner map diagnostics return exact stored source and cached verdict without model access or writes',async()=>{
 const f=await savedOwnerDiagnosticFixture(),other='workshop-art/v1/other-owner/'+'f'.repeat(64)
 await f.bucket.put(other,'other owner data',{customMetadata:{startedAt:'999999'}})
 const before=[...f.records],forbidden=()=>assert.fail('No provider inspection, generation, review or source recompilation')
 const response=await handleInstitutionMaintenance(request(rpc('tools/call',{name:'check_map_generation',arguments:{}})),
  {...f.env,OPENAI_API_KEY:undefined},{inspectMapGeneration:forbidden,loadMapFixture:forbidden,generateMap:forbidden,reviewMapGeneration:forbidden} as any)
 const result=(await response.json() as any).result,info=result.structuredContent
 assert.equal(result.isError,false);assert.equal(info.status,'ready');assert.equal(info.source,'original-user-map');assert.equal(info.observedFrom,'storage')
 assert.equal(info.sourceSummary.status,'ready');assert.equal(info.sourceSummary.provenance,'stored-source');assert.equal(info.sourceSummary.originalUserMap,true)
 assert.equal(info.sourceSummary.layout,'landscape-photo-v5');assert.equal(info.sourceSummary.renderMode,'semantic-plan-v1')
 assert.equal(info.sourceSummary.generationRecipe,'natural-v181-refined-v1')
 assert.deepEqual(info.sourceSummary.description,JSON.parse(f.source.description));assert.deepEqual(info.sourceSummary.generationPlan,f.source.generationPlan)
 assert.equal(info.sourceSummary.generationPlanStatus,'stored');assert.equal(info.providerModel,'stored-image-model')
 const originalInput={layout:f.source.layout,guide:f.source.guide,style:f.source.style,description:f.source.description}
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(originalInput))))
 assert.equal(info.sourceSummary.inputSha256,Array.from(digest,n=>n.toString(16).padStart(2,'0')).join(''))
 const {schema,...review}=f.verdict;void schema
 assert.deepEqual(info.verification,{status:'ready',provenance:'cached-review',...review})
 assert.deepEqual(Buffer.from(result.content.find((part:any)=>part.type==='image').data,'base64'),f.bytes)
 assert.doesNotMatch(JSON.stringify(info),/data:image|workshop-art|other-owner|configured-account/)
 assert.deepEqual([...f.records],before)
})

test('pending and failed owner diagnostics remain storage-only and never turn stored source into a new plan',async()=>{
 for(const state of ['job','working','failed']){
  const f=await savedOwnerDiagnosticFixture({legacyPlan:true,state}),before=[...f.records]
  const {checkLatestMapGeneration}=await import('../server/owner-map-generation.mjs')
  const result=await checkLatestMapGeneration(f.bucket,UID,()=>assert.fail('No legacy recovery or provider poll'))
  assert.equal(result.status,state==='failed'?'failed':'pending')
  assert.equal(result.sourceSummary.status,'ready');assert.equal(result.sourceSummary.renderMode,null)
  assert.equal(result.sourceSummary.generationPlanStatus,'not-recorded');assert.equal(result.sourceSummary.generationPlan,undefined)
  assert.deepEqual(result.sourceSummary.description,JSON.parse(f.source.description))
  if(state==='failed')assert.equal(result.message,'stored provider error')
  assert.deepEqual([...f.records],before)
 }
})

test('owner diagnostics expose actual composition inputs and saved retry context without image fields or new calls',async()=>{
 const f=await savedOwnerDiagnosticFixture(),{checkLatestMapGeneration}=await import('../server/owner-map-generation.mjs')
 const retryCorrection={sourceKey:'c'.repeat(64),sourceAttempt:'previous-owner-attempt',layoutStatus:'mismatch',photoStatus:'photographic',
  projection:'orthographic',issues:['Западная обходная дорога отсутствует.']}
 const source={...f.source,renderMode:'spatial-reference-v1',guideRole:'composition-reference-v1',
  retryCorrection:{...retryCorrection,guide:'data:image/jpeg;base64,SECRET',unexpected:'raw provider text'}}
 await f.bucket.put(f.path+'.blueprint-v5',JSON.stringify(source),{customMetadata:{attempt:f.attempt,layout:source.layout}})
 const before=[...f.records],result=await checkLatestMapGeneration(f.bucket,UID,()=>assert.fail('No regeneration or provider inspection'))
 assert.equal(result.sourceSummary.renderMode,'spatial-reference-v1')
 assert.equal(result.sourceSummary.guideRole,'composition-reference-v1')
 assert.equal(result.sourceSummary.retryCorrectionStatus,'stored')
 assert.deepEqual(result.sourceSummary.retryCorrection,retryCorrection)
 assert.deepEqual(result.sourceSummary.generationPlan,f.source.generationPlan)
 assert.doesNotMatch(JSON.stringify(result.sourceSummary),/data:image|SECRET|raw provider text|unexpected/)
 assert.deepEqual([...f.records],before)
})

test('owner diagnostic retry details never expose malformed stored context',async()=>{
 const {checkLatestMapGeneration}=await import('../server/owner-map-generation.mjs')
 const retryCorrection={sourceKey:'c'.repeat(64),sourceAttempt:'previous-owner-attempt',layoutStatus:'mismatch',photoStatus:'photographic',
  projection:'orthographic',issues:['Западная обходная дорога отсутствует.']}
 for(const corrupt of [{issues:['data:image/jpeg;base64,SECRET']},{issues:['https://example.invalid/SECRET.jpg']},
  {sourceAttempt:'data:image/jpeg;base64,SECRET'},{issues:['x'.repeat(301)]},{layoutStatus:'unknown'}]){
  const f=await savedOwnerDiagnosticFixture(),source={...f.source,guideRole:'data:image/jpeg;base64,SECRET',retryCorrection:{...retryCorrection,...corrupt}}
  await f.bucket.put(f.path+'.blueprint-v5',JSON.stringify(source),{customMetadata:{attempt:f.attempt,layout:source.layout}})
  const before=[...f.records],result=await checkLatestMapGeneration(f.bucket,UID)
  assert.equal(result.sourceSummary.status,'ready','Damaged optional diagnostics do not hide the valid immutable map source')
  assert.equal(result.sourceSummary.guideRole,null)
  assert.equal(result.sourceSummary.retryCorrectionStatus,'unavailable')
  assert.equal(result.sourceSummary.retryCorrection,undefined)
  assert.doesNotMatch(JSON.stringify(result.sourceSummary),/data:image|SECRET/)
  assert.deepEqual([...f.records],before)
 }
})

test('legacy failed and pending direct jobs retain their exact source even when job metadata omitted layout',async()=>{
 for(const state of ['direct','failed'])for(const mismatch of [false,true]){
  const f=await savedOwnerDiagnosticFixture({state}),stored=f.records.get(f.path)
  delete stored.customMetadata.layout
  if(mismatch)stored.customMetadata.attempt='another-attempt'
  const before=[...f.records],{checkLatestMapGeneration}=await import('../server/owner-map-generation.mjs')
  const result=await checkLatestMapGeneration(f.bucket,UID,()=>assert.fail('No provider calls or recovery'))
  assert.equal(result.status,state==='failed'?'failed':'pending')
  assert.equal(result.sourceSummary.status,mismatch?'unavailable':'ready')
  if(!mismatch){
   assert.deepEqual(result.sourceSummary.description,JSON.parse(f.source.description))
   assert.deepEqual(result.sourceSummary.generationPlan,f.source.generationPlan)
  }else assert.equal(result.sourceSummary.description,undefined)
  assert.deepEqual([...f.records],before)
 }
})

test('owner failure diagnostics expose bounded provider cause without raw provider messages',async()=>{
 const f=await savedOwnerDiagnosticFixture({state:'failed'}),stored=f.records.get(f.path)
 Object.assign(stored.customMetadata,{providerCode:'INVALID_ARGUMENT',providerErrorType:'invalid_request_error',providerParam:'prompt',providerRequestId:'req_original',providerHttpStatus:'400',providerReason:'prompt_too_long',providerPromptLimit:'32000',promptCharacters:'45000',providerMessage:'SECRET raw source'})
 const before=[...f.records],{checkLatestMapGeneration}=await import('../server/owner-map-generation.mjs')
 const result=await checkLatestMapGeneration(f.bucket,UID)
 assert.deepEqual(result.providerFailure,{code:'INVALID_ARGUMENT',type:'invalid_request_error',param:'prompt',requestId:'req_original',httpStatus:400,promptCharacters:45000,reason:'prompt_too_long',promptLimit:32000})
 assert.doesNotMatch(JSON.stringify(result),/SECRET|raw source/)
 assert.deepEqual([...f.records],before)
})

test('owner diagnostics reject missing, corrupt or mismatched immutable provenance without returning unrelated input',async()=>{
 for(const variant of ['missing','source-attempt','source-layout','bad-json','bad-description','inline-image','oversize']){
  const f=await savedOwnerDiagnosticFixture(),key=f.path+'.blueprint-v5'
  if(variant==='missing')f.records.delete(key)
  else{
   const value=variant==='bad-json'?'broken':JSON.stringify({...f.source,
    ...(variant==='bad-description'?{description:'not JSON'}:{}),...(variant==='inline-image'?{description:JSON.stringify({landscape:'data:image/jpeg;base64,SECRET'})}:{})})
   await f.bucket.put(key,value,{customMetadata:{attempt:variant==='source-attempt'?'other-attempt':f.attempt,layout:variant==='source-layout'?'blueprint-layout-v4':'landscape-photo-v5'}})
   if(variant==='oversize')f.records.get(key).size=1400001
  }
  const before=[...f.records],{checkLatestMapGeneration}=await import('../server/owner-map-generation.mjs')
  const result=await checkLatestMapGeneration(f.bucket,UID)
  assert.equal(result.status,'ready');assert.equal(result.sourceSummary.status,variant==='missing'?'missing':'unavailable')
  assert.equal(result.sourceSummary.description,undefined);assert.equal(result.sourceSummary.generationPlan,undefined)
  assert.doesNotMatch(JSON.stringify(result.sourceSummary),/SECRET|data:image/);assert.deepEqual([...f.records],before)
 }
})

test('owner diagnostics do not attach a review from another attempt or initiate a missing review',async()=>{
 for(const variant of ['missing','other-attempt','corrupt','reviewing']){
  const f=await savedOwnerDiagnosticFixture(),key=f.path+'.terrain-v5'
  if(variant==='missing')f.records.delete(key)
  else await f.bucket.put(key,variant==='corrupt'?'broken':JSON.stringify(f.verdict),{customMetadata:{attempt:variant==='other-attempt'?'other':f.attempt,state:variant==='reviewing'?'reviewing':'ready'}})
  const before=[...f.records],{checkLatestMapGeneration}=await import('../server/owner-map-generation.mjs')
  const result=await checkLatestMapGeneration(f.bucket,UID)
  assert.equal(result.verification.status,variant==='missing'?'missing':variant==='reviewing'?'pending':'unavailable')
  assert.equal(result.verification.layoutReview,undefined);assert.deepEqual([...f.records],before)
 }
})

test('the passages probe remains historical while the new composition revision is unstarted',async()=>{
 const {readPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const f=photoProbeFixture();await seedArchivedProbe(f,'semantic');const {verdict}=await seedArchivedProbe(f,'passages')
 const before=[...f.records],result=await readPhotorealismProbe(f.bucket,UID)
 assert.equal(result.status,'ready');assert.equal(result.revision,'landscape-photo-v5-passages-2026-11-23')
 assert.equal(result.isCurrentRevision,false);assert.equal(result.currentRevision,'landscape-photo-v5-v181-refined-2026-11-23')
 assert.deepEqual(result.verification.layoutReview,verdict.layoutReview);assert.equal(result.verification.projection,verdict.projection)
 assert.deepEqual([...f.records],before)
 assert.equal([...f.records.keys()].some(key=>key.includes('landscape-photo-v5-v181-refined-2026-11-23')),false)
})

test('orientation history retains its synthetic fixture identity and takes precedence without starting the authored composition probe',async()=>{
 const {readPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const f=photoProbeFixture();await seedArchivedProbe(f,'passages');const {verdict}=await seedArchivedProbe(f,'orientation')
 const before=[...f.records],result=await readPhotorealismProbe(f.bucket,UID)
 assert.equal(result.status,'ready');assert.equal(result.revision,'landscape-photo-v5-orientation-2026-11-23')
 assert.equal(result.isCurrentRevision,false);assert.equal(result.currentRevision,'landscape-photo-v5-v181-refined-2026-11-23')
 assert.equal(result.fixture,'plateau-two-bypasses-central-footpath');assert.equal(result.fixtureOrigin,'synthetic-regression-fixture');assert.equal(result.originalUserMap,false)
 assert.deepEqual(result.verification.layoutReview,verdict.layoutReview)
 assert.deepEqual([...f.records],before)
 assert.equal([...f.records.keys()].some(key=>key.includes('landscape-photo-v5-v181-refined-2026-11-23')),false)
})

test('v183 composition history retains its authored snapshot identity without starting natural composition v2',async()=>{
 const {readPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const f=photoProbeFixture();await seedArchivedProbe(f,'orientation');const {verdict}=await seedArchivedProbe(f,'composition')
 const before=[...f.records],result=await readPhotorealismProbe(f.bucket,UID)
 assert.equal(result.status,'ready');assert.equal(result.revision,'landscape-photo-v5-composition-2026-11-23')
 assert.equal(result.isCurrentRevision,false);assert.equal(result.currentRevision,'landscape-photo-v5-v181-refined-2026-11-23')
 assert.equal(result.fixture,'authored-plateau-before-settlements-snapshot');assert.equal(result.fixtureOrigin,'authored-map-snapshot');assert.equal(result.originalUserMap,false)
 assert.deepEqual(result.verification.layoutReview,verdict.layoutReview);assert.deepEqual([...f.records],before)
 assert.equal([...f.records.keys()].some(key=>key.includes('landscape-photo-v5-v181-refined-2026-11-23')),false)
})

test('native probe resumes one saved background review and storage-only diagnostics never poll it',async()=>{
 const {runPhotorealismProbe,readPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const {reviewStoredArtwork}=await import('../server/map-art-review.mjs')
 const f=photoProbeFixture();let submissions=0,reviewPosts=0,reviewGets=0
 const verdict={rows:Array(20).fill('ODN'.repeat(10)),reliefRows:Array(20).fill('P'.repeat(10)),crossingCenters:[],
  layoutReview:{status:'matches',issues:[]},photoReview:{status:'photographic',issues:[]},projection:'orthographic'}
 const generate=async(uid:string,key:string,input:any,settings:any,storage:any)=>{
  submissions++;const path='workshop-art/v1/'+uid+'/'+key,customMetadata={layout:input.layout,attempt:settings.attempt}
  await storage.put(path+'.blueprint-v5',JSON.stringify({...input,renderMode:'semantic-plan-v1'}),{customMetadata})
  await storage.put(path,f.bytes,{customMetadata,httpMetadata:{contentType:'image/webp'}})
  return f.inspect(await storage.get(path))
 }
 const review=async(object:any)=>reviewStoredArtwork(f.env,object.key,object,async(url:string,init:any)=>{
  if(init.method==='POST'){
   reviewPosts++;assert.equal(url,'https://api.openai.com/v1/responses')
   const body=JSON.parse(init.body);assert.equal(body.background,true);assert.equal(body.store,true)
   return Response.json({id:'resp_native_probe_review',status:'queued'},{status:202})
  }
  reviewGets++;assert.equal(init.method,'GET');assert.equal(url,'https://api.openai.com/v1/responses/resp_native_probe_review')
  return Response.json({id:'resp_native_probe_review',status:'completed',output_text:JSON.stringify(verdict)})
 })
 const call=()=>runPhotorealismProbe(f.env,UID,async()=>f.input,generate,f.inspect,review)
 const first=await call();assert.equal(first.status,'ready');assert.deepEqual(first.verification,{status:'pending',retryAfterMs:2000})
 const before=[...f.records],stored=await readPhotorealismProbe(f.bucket,UID)
 assert.deepEqual(stored.verification,{status:'pending',stage:'queued',resumable:true});assert.deepEqual([...f.records],before)
 assert.equal(reviewPosts,1);assert.equal(reviewGets,0)
 for(let i=0;i<2;i++){
  const result=await call();assert.equal(result.status,'ready');assert.equal(result.verification.status,'ready')
 }
 assert.equal(submissions,1);assert.equal(reviewPosts,1);assert.equal(reviewGets,1)
})

test('v184 natural composition remains an authored snapshot archive without starting the v181-refined recipe',async()=>{
 const {readPhotorealismProbe}=await import('../server/owner-map-generation.mjs')
 const f=photoProbeFixture();await seedArchivedProbe(f,'composition');const {verdict}=await seedArchivedProbe(f,'natural-composition')
 const before=[...f.records],result=await readPhotorealismProbe(f.bucket,UID)
 assert.equal(result.status,'ready');assert.equal(result.revision,'landscape-photo-v5-natural-composition-2026-11-23')
 assert.equal(result.isCurrentRevision,false);assert.equal(result.currentRevision,'landscape-photo-v5-v181-refined-2026-11-23')
 assert.equal(result.fixture,'authored-plateau-before-settlements-snapshot');assert.equal(result.fixtureOrigin,'authored-map-snapshot');assert.equal(result.originalUserMap,false)
 assert.deepEqual(result.verification.layoutReview,verdict.layoutReview);assert.deepEqual([...f.records],before)
 assert.equal([...f.records.keys()].some(key=>key.includes('landscape-photo-v5-v181-refined-2026-11-23')),false)
})

test('owner review diagnostics distinguish durable queued work from an interrupted review without provider IDs or writes',async()=>{
 const {checkLatestMapGeneration}=await import('../server/owner-map-generation.mjs')
 const cases=[
  {meta:{state:'reviewing',providerId:'resp_stored_owner_review',providerState:'queued'},expected:{status:'pending',stage:'queued',resumable:true}},
  {meta:{state:'reviewing',providerId:'resp_stored_owner_review',providerState:'in_progress'},expected:{status:'pending',stage:'in_progress',resumable:true}},
  {meta:{state:'reviewing',until:String(Date.now()-1000)},expected:{status:'unavailable',stage:'interrupted',canRetry:true,resumable:false}},
  {meta:{state:'failed'},expected:{status:'failed',canRetry:true,reason:'The saved review failed. No automatic retry was started.'}},
 ]
 for(const {meta,expected} of cases){
  const f=await savedOwnerDiagnosticFixture()
  await f.bucket.put(f.path+'.terrain-v5','pending',{customMetadata:{attempt:f.attempt,...meta}})
  const before=[...f.records],result=await checkLatestMapGeneration(f.bucket,UID)
  assert.deepEqual(result.verification,expected);assert.deepEqual([...f.records],before)
  assert.doesNotMatch(JSON.stringify(result.verification),/resp_|providerId/)
 }
})

test('authenticated work reclaims verified storage before the lease; progress reads remain strictly read-only',async()=>{
 const f=fixture();try{
  let recovered=false,work=false
  const bucket={get:async()=>null,put:async()=>({})}
  const db={...f.db,prepare(sql:string){
   if(sql.startsWith('INSERT INTO institution_maintenance'))assert.equal(recovered,true,'recovery must precede the lease write on a full database')
   return f.db.prepare(sql)
  }}
  const env={...f.env,DB:db,REPLAYS:bucket}
  const deps={...f.dependencies,
   async recoverAcademyStorage(actualDb:any,uid:string,storage:any,now:number,options:any){assert.equal(actualDb,db);assert.equal(uid,UID);assert.equal(storage,bucket);assert.equal(now,NOW);assert.deepEqual(options,{limit:128});recovered=true;return {moved:128,freedBytes:4_000_000,reason:'archived'}},
   async runAcademyWork(_db:any,_uid:string,_now:number,options:any){assert.equal(options.storageMaintained,true);work=true},
  }
  await handleInstitutionMaintenance(request(),env,deps)
  assert.equal(recovered,false);assert.equal(work,false)
  const response=await handleInstitutionMaintenance(request(rpc('tools/call',{name:'advance_institution_training',arguments:{}})),env,deps)
  const result=(await response.json()).result.structuredContent
  assert.equal(work,true);assert.equal(result.completed,true)
  assert.deepEqual(result.storage,{moved:128,freedBytes:4_000_000,reason:'archived'})
 }finally{f.sqlite.close()}
})
