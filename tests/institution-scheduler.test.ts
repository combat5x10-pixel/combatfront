import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleInstitutionScheduler,readInstitutionSchedulerStatus,verifyInstitutionSchedulerToken} from '../server/institution-scheduler'
import {withAiAccount,withAiTrial,hasAiAccount} from '../server/ai-account-budget.mjs'
import {createSchedulerIdentity,SCHEDULER_TEST_UID as UID} from './institution-scheduler-fixture.mjs'

const NOW=Date.UTC(2026,11,13,12,0,10),MINUTE=60000,HOUR=60*MINUTE,DAY=24*HOUR
const identity=await createSchedulerIdentity({now:NOW})

function fixture(){
 const sql=new DatabaseSync(':memory:')
 for(const name of ['0008_ai_budget','0020_ai_account_budget','0030_institution_scheduler','0031_ai_trial_budget'])sql.exec(readFileSync(`drizzle/${name}.sql`,'utf8'))
 let time=NOW,writes=0,reads=0,workCalls=0,progressReads=0
 const statement=(query:string,values:unknown[]=[])=>({
  bind(...args:unknown[]){return statement(query,args)},
  async first(){reads++;return sql.prepare(query).get(...values)??null},
  async all(){reads++;return {results:sql.prepare(query).all(...values)}},
  execute(){writes++;return {meta:{changes:Number(sql.prepare(query).run(...values).changes)}}},
  async run(){return this.execute()},
 })
 const DB={prepare:statement,async batch(statements:ReturnType<typeof statement>[]){sql.exec('BEGIN');try{const result=statements.map(s=>s.execute());sql.exec('COMMIT');return result}catch(error){sql.exec('ROLLBACK');throw error}}}
 const env={...identity.env,DB},progress={background:true,policies:{academy:{enabled:true}},training:{simulations:10,pending:1,running:0,completedTrials:0,dailyUsed:0},tournament:{id:'saved-season',status:'running',completed:4,total:380,ongoing:true},commanders:[],replay:'PRIVATE LARGE REPLAY',privateData:'NOT A COUNTER'}
 const dependencies={now:()=>time,fetcher:identity.fetcher,withAiAccount,withAiTrial,
  async readAcademySchedulerProgress(_db:any,uid:string){assert.equal(uid,UID);progressReads++;return structuredClone(progress)},
  async runAcademyWork(_db:any,uid:string,at:number,options:any){
   workCalls++;assert.equal(uid,UID);assert.ok(hasAiAccount(options.env));assert.equal(options.scheduled,true);assert.equal(options.nativeScheduler,true)
   assert.ok(options.deadline<=at+25000);assert.ok(options.budgetMs<=25000)
   progress.training.simulations++;return {completed:true} as {completed:boolean;reason?:string}
  },
 }
 const sign=(claims:any={},header:any={})=>identity.token({iat:Math.floor(time/1000)-10,exp:Math.floor(time/1000)+3600,...claims},header)
 const request=async({path='tick',method=path==='status'?'GET':'POST',body='{}',headers={},claims={},token}:any={})=>new Request('https://scheduler.test/api/institution-scheduler/'+path,{method,headers:{authorization:'Bearer '+(token??await sign(claims)),...headers},...(method==='GET'?{}:{body})})
 const tick=async(options:any={},overrides:any={})=>handleInstitutionScheduler(await request(options),{...env,...overrides},dependencies)
 return {sql,env,dependencies,progress,sign,request,tick,now:()=>time,setTime:(value:number)=>{time=value},counts:()=>({writes,reads,workCalls,progressReads}),quanta:()=>sql.prepare('SELECT * FROM institution_scheduler_quanta ORDER BY started_at,sequence').all() as any[],trial:()=>sql.prepare('SELECT * FROM institution_scheduler_trials').get() as any}
}

test('scheduler is inert by default and public status rejects forged owner headers',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const forbidden=()=>{throw Error('disabled request must not touch storage or auth')}
 const disabled=await handleInstitutionScheduler(new Request('https://scheduler.test/api/institution-scheduler/tick',{method:'POST',headers:{'oai-authenticated-user-email':'owner@example.test'}}),{DB:{prepare:forbidden}},{...f.dependencies,fetcher:forbidden})
 assert.deepEqual(await disabled.json(),{status:'disabled',completed:false});assert.equal(f.counts().writes,0)
 const spoofed=await handleInstitutionScheduler(new Request('https://scheduler.test/api/institution-scheduler/status',{headers:{'oai-authenticated-user-email':'owner@example.test'}}),f.env,f.dependencies)
 assert.equal(spoofed.status,401);assert.equal(f.counts().reads,0);assert.equal(f.counts().writes,0)
 const fresh=await readInstitutionSchedulerStatus(f.env,NOW);assert.equal(fresh.initialized,false);assert.equal(fresh.status,'awaiting_first_tick');assert.equal(f.counts().writes,0)
})

test('real RSA verification requires Google issuer, exact audience and verified configured service account',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const rejected=[{iss:'https://attacker.test'},{aud:'https://attacker.test'},{aud:[f.env.INSTITUTION_SCHEDULER_AUDIENCE]},{email:'other@synthetic-project.iam.gserviceaccount.com'},{email_verified:false},{sub:''},{exp:Math.floor(NOW/1000)},{iat:Math.floor(NOW/1000)+31},{nbf:Math.floor(NOW/1000)+31}]
 for(const claims of rejected){const response=await f.tick({claims});assert.equal(response.status,401,JSON.stringify(claims))}
 const none=await f.tick({token:await f.sign({}, {alg:'none'})});assert.equal(none.status,401)
 const valid=await f.sign(),parts=valid.split('.');parts[2]=(parts[2][0]==='A'?'B':'A')+parts[2].slice(1)
 assert.equal((await f.tick({token:parts.join('.')})).status,401)
 assert.equal(f.counts().writes,0);assert.equal(f.counts().workCalls,0)
 const response=await f.tick();assert.equal(response.status,200);assert.equal((await response.json()).completed,true)
 assert.equal(f.trial().uid,UID);assert.equal(f.trial().started_at,NOW);assert.equal(f.trial().expires_at,NOW+DAY)
})

test('unknown-key bursts and Google failures share a bounded key refresh',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let calls=0,release!:()=>void
 const gate=new Promise<void>(resolve=>{release=resolve})
 const fetcher=async()=>{calls++;await gate;return Response.json({keys:[identity.jwk]},{headers:{'cache-control':'max-age=3600'}})}
 const requests=await Promise.all(Array.from({length:6},()=>f.request({token:undefined})))
 const pending=requests.map(request=>verifyInstitutionSchedulerToken(request,f.env,NOW,fetcher))
 await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,1);release();await Promise.all(pending)
 for(let i=0;i<5;i++)await assert.rejects(verifyInstitutionSchedulerToken(await f.request({token:await f.sign({}, {kid:'unknown-'+i})}),f.env,NOW,fetcher),{status:401})
 assert.equal(calls,1)
 let failures=0;const unavailable=async()=>{failures++;throw Error('Google unavailable')}
 for(let i=0;i<3;i++)await assert.rejects(verifyInstitutionSchedulerToken(await f.request(),f.env,NOW,unavailable),{status:503})
 assert.equal(failures,1);assert.equal(f.counts().writes,0)
})

test('configuration and body cannot choose another owner, start, cap or quantum',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 for(const body of ['{"uid":"victim"}','{"trialId":"other"}','{"quanta":8}','[]','null'])assert.equal((await f.tick({body})).status,400)
 assert.equal((await f.tick({body:'x'.repeat(1025)})).status,413)
 assert.equal((await f.tick({}, {INSTITUTION_SCHEDULER_BUDGET_USD:'0.250001'})).status,503)
 assert.equal((await f.tick({}, {INSTITUTION_SCHEDULER_SERVICE_ACCOUNT_EMAIL:'owner@example.test'})).status,503)
 assert.equal((await f.tick({}, {INSTITUTION_SCHEDULER_AUDIENCE:'http://scheduler.test/api/institution-scheduler/tick'})).status,503)
 assert.equal(f.counts().writes,0);assert.equal(f.counts().workCalls,0)
})

test('simultaneous deliveries claim one quantum and a retry returns its saved receipt',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let release!:()=>void,started!:()=>void,calls=0
 const gate=new Promise<void>(resolve=>{release=resolve}),signal=new Promise<void>(resolve=>{started=resolve})
 f.dependencies.runAcademyWork=async()=>{calls++;started();await gate;return {completed:true}}
 const first=f.tick();await signal
 const duplicate=await (await f.tick()).json();assert.equal(duplicate.duplicate,true);assert.equal(duplicate.quantum.status,'running');assert.equal(calls,1)
 f.setTime(NOW+MINUTE);const concurrent=await (await f.tick()).json();assert.equal(concurrent.status,'limited_or_running');assert.equal(calls,1)
 release();const complete=await (await first).json();assert.equal(complete.completed,true)
 f.setTime(NOW);const repeated=await (await f.tick()).json();assert.equal(repeated.duplicate,true);assert.deepEqual(repeated.quantum,complete.quantum)
 assert.equal(f.quanta().length,1)
})

test('eight hourly starts and 192 total starts are hard limits across UTC rollover',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 for(let i=0;i<8;i++){f.setTime(NOW+i*MINUTE);assert.equal((await (await f.tick()).json()).completed,true)}
 f.setTime(NOW+8*MINUTE);assert.equal((await (await f.tick()).json()).status,'limited_or_running');assert.equal(f.quanta().length,8)
 f.setTime(NOW+HOUR);assert.equal((await (await f.tick()).json()).completed,true)
 const trial=f.trial()
 // Populate prior bounded receipts to test the global trial ceiling without
 // running 192 engine quanta. These are isolated synthetic ledger records.
 const insert=f.sql.prepare("INSERT INTO institution_scheduler_quanta(id,trial_id,uid,slot,sequence,delivery_key,started_at,finished_at,lease_until,token,status) VALUES(?,?,?,?,?,?,?,?,0,'synthetic','completed')")
 let count=f.quanta().length
 for(let hour=2;count<192;hour++)for(let sequence=0;sequence<8&&count<192;sequence++){insert.run('prior-'+count,trial.id,UID,Math.floor(NOW/HOUR)+hour,sequence,'prior-'+count,NOW+hour*HOUR,NOW+hour*HOUR);count++}
 f.setTime(NOW+HOUR+MINUTE);const limited=await (await f.tick()).json();assert.equal(limited.status,'limited_or_running');assert.equal(f.quanta().length,192)
})

test('schedule time is only a bounded dedup key and missed hours never catch up',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const scheduled=new Date(Math.floor(NOW/MINUTE)*MINUTE).toISOString(),options={headers:{'x-cloudscheduler-scheduletime':scheduled}}
 assert.equal((await (await f.tick(options)).json()).completed,true)
 f.setTime(NOW+MINUTE);assert.equal((await (await f.tick(options)).json()).duplicate,true)
 for(const at of [NOW-6*MINUTE,NOW+HOUR,NOW-10*HOUR])assert.equal((await f.tick({headers:{'x-cloudscheduler-scheduletime':new Date(at).toISOString()}})).status,400)
 f.setTime(NOW+2*HOUR);assert.equal((await (await f.tick()).json()).completed,true)
 assert.equal(f.quanta().length,2);assert.equal(f.quanta()[1].slot-f.quanta()[0].slot,2)
})

test('trial expiry never extends on retries, reconfiguration, midnight or disabled ticks',async t=>{
 const f=fixture();t.after(()=>f.sql.close());await f.tick();const first=f.trial()
 f.setTime(NOW+12*HOUR);await f.tick();assert.equal(f.trial().expires_at,first.expires_at)
 assert.equal((await f.tick({}, {INSTITUTION_SCHEDULER_BUDGET_USD:'0.2'})).status,409)
 const writes=f.counts().writes;await f.tick({}, {INSTITUTION_SCHEDULER_ENABLED:'false'});assert.equal(f.counts().writes,writes)
 f.setTime(first.expires_at);const expired=await (await f.tick()).json();assert.equal(expired.status,'expired');assert.equal(f.quanta().length,2)
 const before=f.counts(),status=await readInstitutionSchedulerStatus(f.env,f.now());assert.equal(status.status,'expired');assert.equal(f.counts().writes,before.writes)
 assert.equal(f.trial().started_at,NOW);assert.equal(f.trial().expires_at,NOW+DAY)
})

test('expired work is never replayed and a stale completion cannot finish a replacement',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let release!:()=>void,started!:()=>void,calls=0
 const gate=new Promise<void>(resolve=>{release=resolve}),signal=new Promise<void>(resolve=>{started=resolve})
 f.dependencies.runAcademyWork=async()=>{calls++;if(calls===1){started();await gate}return {completed:true}}
 const first=f.tick();await signal;const original=f.quanta()[0]
 f.setTime(NOW+2*MINUTE);const next=await (await f.tick()).json();assert.equal(next.completed,true);assert.equal(calls,2)
 release();const stale=await (await first).json();assert.equal(stale.completed,false);assert.equal(stale.quantum.status,'interrupted')
 const rows=f.quanta();assert.equal(rows.length,2);assert.equal(rows[0].id,original.id);assert.equal(rows[0].status,'interrupted');assert.equal(rows[1].status,'completed')
})

test('three consecutive errors pause only the trial; capacity and player pauses are not errors',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let calls=0
 f.dependencies.runAcademyWork=async()=>{calls++;throw Error('PRIVATE DATABASE DETAIL')}
 for(let i=0;i<3;i++){f.setTime(NOW+i*MINUTE);const result=await (await f.tick()).json();assert.equal(result.quantum.status,'failed');assert.ok(!JSON.stringify(result).includes('PRIVATE'));if(i===2){assert.equal(result.status,'paused');assert.equal(result.reason,'consecutive_failures')}}
 f.setTime(NOW+3*MINUTE);assert.equal((await (await f.tick()).json()).status,'paused');assert.equal(calls,3);assert.equal(f.progress.background,true)
 const status=await readInstitutionSchedulerStatus(f.env,f.now());assert.equal(status.pauseReason,'consecutive_failures')
 const other=fixture();t.after(()=>other.sql.close())
 for(const reason of ['paused','global-capacity','account-busy']){other.dependencies.runAcademyWork=async()=>({completed:false,reason});await other.tick();other.setTime(other.now()+MINUTE)}
 assert.equal(other.trial().status,'active');assert.ok(other.quanta().every(row=>row.status==='skipped'))
})

test('receipts store compact account counters and status reads neither run work nor hydrate profiles',async t=>{
 const f=fixture();t.after(()=>f.sql.close());const result=await (await f.tick()).json()
 assert.equal(result.quantum.before.training.simulations,10);assert.equal(result.quantum.after.training.simulations,11)
 assert.equal(result.quantum.before.scope,'account_snapshot');assert.equal(result.quantum.wallTimeIsBillingCPU,false)
 const stored=f.quanta()[0];assert.ok(!stored.before_json.includes('PRIVATE'));assert.ok(!stored.after_json.includes('replay'));assert.ok(stored.after_json.length<2500)
 const before=f.counts(),response=await f.tick({path:'status'}),status=await response.json()
 assert.equal(response.status,200);assert.equal(status.starts,1);assert.equal(status.budget.capMicrousd,250000)
 assert.equal(f.counts().writes,before.writes);assert.equal(f.counts().workCalls,before.workCalls);assert.equal(f.counts().progressReads,before.progressReads)
})

test('compact receipts retain coaching counters and distinguish saved versions from current verification',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 Object.assign(f.progress,{savedVersionsOnly:true,currentBaselineChecked:false,
  commanders:[{id:'friendly:0',verified:[{difficulty:'hard',version:7,lessons:3,privateProof:'DO NOT COPY'}]}],
  coaching:{scope:'account_snapshot',pending:4,running:1,completed:8,interrupted:2,attempts:14,errors:3,payload:'DO NOT COPY'},
 })
 const result=await (await f.tick()).json(),expected={scope:'account_snapshot',pending:4,running:1,completed:8,interrupted:2,attempts:14,errors:3}
 for(const receipt of [result.quantum.before,result.quantum.after]){
  assert.equal(receipt.savedVersionsOnly,true);assert.equal(receipt.currentBaselineChecked,false)
  assert.deepEqual(receipt.coaching,expected)
  assert.deepEqual(receipt.recordedVersions,[{commander:'friendly:0',difficulty:'hard',version:7,lessons:3}])
  assert.equal(receipt.verifiedVersions,undefined);assert.ok(!JSON.stringify(receipt).includes('DO NOT COPY'))
 }
 const status=await readInstitutionSchedulerStatus(f.env,f.now())
 assert.deepEqual(status.recentQuanta[0].after.coaching,expected)
})
