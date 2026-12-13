import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {tacticalContentHash} from '../src/game/tactics/fingerprint'
import {tuningFingerprint} from '../src/game/academy/domain'
import {defaultTactic} from '../src/game/tactics/domain'
import {emptyAcademy,ACADEMY_RULES} from '../src/game/academy/domain'
import {archiveAcademyState,readAcademyState} from '../server/academy-history.mjs'
import {submitTacticalCandidate,processTacticalCandidates,readTacticalCandidates,readTacticalCandidateEvidence} from '../server/tactical-candidates'
import {readTacticalPlans,saveTacticalPlan,tacticalTables} from '../server/tactics'
import {reviewChampionshipOpening} from '../server/scout-observation'
import {tacticVerificationResult} from '../src/game/tactics/verification'
function fixture(){const sql=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+f,'utf8'));let beforeRun:((query:string,args:any[])=>void)|undefined;const statement=(query:string,args:any[]=[]):any=>({bind(...v:any[]){return statement(query,v)},async first(){return sql.prepare(query).get(...args)??null},async all(){return{results:sql.prepare(query).all(...args)}},async run(){beforeRun?.(query,args);return{meta:{changes:Number(sql.prepare(query).run(...args).changes)}}}});const db:any={prepare:statement,async batch(ss:any[]){sql.exec('BEGIN');try{const out=[];for(const s of ss)out.push(await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};return{sql,db,setBeforeRun(fn:typeof beforeRun){beforeRun=fn}}}
const proposal=()=>{const plan=defaultTactic('friendly:0','battalion');plan.branches[0].percent=60;return{action:'verify',requestId:'proposal-once-001',commander:plan.commander,mode:plan.mode,plan,expected:1}}
async function ready(f:ReturnType<typeof fixture>){const s=emptyAcademy();s.background=true;await archiveAcademyState(f.db,'owner',s,1);await tacticalTables(f.db)}
// Synthetic paired metrics exercise durable acceptance plumbing. Engine efficacy
// is independently tested in tactics-verification.test.ts; this is not a live win.
function acceptedCheckpoint(input:any){const cp=structuredClone(input),metric={score:50,losses:10,won:1,defeats:0,gunLost:0,gunHp:9,actions:1,errors:0,scenarios:1};cp.rows=cp.fixtures.map((f:any)=>({...f,before:{...metric},after:{...metric,losses:5},beforeSeconds:100,afterSeconds:90,beforeEnd:'captured',afterEnd:'captured',beforeVisual:{frames:[],orders:[]},afterVisual:{frames:[],orders:[]},afterExecution:{planId:cp.candidate.id,version:cp.candidate.version,events:[{planId:cp.candidate.id,version:cp.candidate.version,status:'ordered',branch:'rear',seconds:1,action:{type:'move'}}]}}));cp.result=tacticVerificationResult(cp);return cp}
async function setCompleted(f:ReturnType<typeof fixture>){const row:any=f.sql.prepare('SELECT payload FROM tactical_candidates WHERE uid=? AND id=?').get('owner',proposal().requestId),p=JSON.parse(row.payload);p.checkpoint=acceptedCheckpoint(p.checkpoint);f.sql.prepare('UPDATE tactical_candidates SET payload=? WHERE uid=? AND id=?').run(JSON.stringify(p),'owner',proposal().requestId);return p}
test('submission is durable/idempotent, scoped to the account and preserves the assigned plan',async()=>{const f=fixture();try{await ready(f);const body=proposal();await submitTacticalCandidate(f.db,'owner',body,10);await submitTacticalCandidate(f.db,'owner',body,11);assert.equal((await readTacticalCandidates(f.db,'owner',body.commander,body.mode)).length,1);assert.equal((await readTacticalCandidates(f.db,'other',body.commander,body.mode)).length,0);assert.equal((await readTacticalPlans(f.db,'owner')).find(p=>p.commander===body.commander&&p.mode===body.mode)?.version,1);const changed=structuredClone(body);changed.plan.branches[0].percent=70;await assert.rejects(submitTacticalCandidate(f.db,'owner',changed,12),/другому предложению/);await assert.rejects(readTacticalCandidateEvidence(f.db,'other',body.commander,body.mode,body.requestId,0),/не найдена/)}finally{f.sql.close()}})
test('one bounded continuation reserves shared credit once and a restart retains unspent credit',async()=>{const f=fixture();try{await ready(f);await submitTacticalCandidate(f.db,'owner',proposal(),10);let limits:any;await processTacticalCandidates(f.db,'owner',20,{advance:(cp:any,options:any)=>{limits=options;return{...cp,startedScenarios:cp.startedScenarios+1,active:{testOnly:true}}}});assert.equal(limits.maxTicks,1200);assert.equal(limits.maxNewScenarios,1);assert.equal((await readAcademyState(f.db,'owner')).computeBudget.used,2);await processTacticalCandidates(f.db,'owner',30,{advance:(cp:any)=>cp});assert.equal((await readAcademyState(f.db,'owner')).computeBudget.used,2);const p=JSON.parse((f.sql.prepare('SELECT payload FROM tactical_candidates').get() as any).payload);assert.equal(p.credits,1);assert.equal(p.checkpoint.startedScenarios,1)}finally{f.sql.close()}})
test('persisted accepted proof is revalidated and adopted once with the exact tested identity',async()=>{const f=fixture();try{await ready(f);await submitTacticalCandidate(f.db,'owner',proposal(),10);const p=await setCompleted(f);assert.equal(p.checkpoint.result.accepted,true);const outcome=await processTacticalCandidates(f.db,'owner',20);assert.equal(outcome.status,'applied');const plan=(await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='friendly:0'&&p.mode==='battalion')!;assert.equal(plan.id,p.candidate.id);assert.equal(plan.version,p.candidate.version);assert.equal(plan.verification?.accepted,true);assert.equal((await processTacticalCandidates(f.db,'owner',30)).reason,'empty');const task:any=f.sql.prepare("SELECT status FROM development_tasks WHERE id=?").get('tactic-candidate:'+proposal().requestId);assert.equal(task.status,'applied');const evidence=await readTacticalCandidateEvidence(f.db,'owner','friendly:0','battalion',proposal().requestId,4);assert.equal(evidence.holdout,true);const manual={...plan,name:'Manual edit',branches:plan.branches.map(b=>({...b,percent:50}))};const saved=await saveTacticalPlan(f.db,'owner',manual,plan.version);assert.equal(saved.verification,undefined)}finally{f.sql.close()}})
test('old/corrupt accepted verdict cannot be relabelled as proof under current engine rules',async()=>{const f=fixture();try{await ready(f);await submitTacticalCandidate(f.db,'owner',proposal(),10);const p=await setCompleted(f);p.checkpoint.engineRules='old-rules';f.sql.prepare('UPDATE tactical_candidates SET payload=?').run(JSON.stringify(p));const result=await processTacticalCandidates(f.db,'owner',20);assert.equal(result.status,'blocked');assert.equal((await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='friendly:0'&&p.mode==='battalion')?.version,1)}finally{f.sql.close()}})
test('a concurrent profile revision prevents adoption at the atomic write boundary',async()=>{const f=fixture();try{await ready(f);await submitTacticalCandidate(f.db,'owner',proposal(),10);await setCompleted(f);let injected=false;f.setBeforeRun((query)=>{if(!injected&&query.startsWith('INSERT INTO tactical_plans')){injected=true;f.sql.prepare('INSERT INTO enemy_profiles(uid,payload,version,updated_at) VALUES(?,?,?,?)').run('owner','{}',1,20)}});const result=await processTacticalCandidates(f.db,'owner',20);assert.equal(result.reason,'state_conflict');assert.equal((await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='friendly:0'&&p.mode==='battalion')?.version,1)}finally{f.sql.close()}})
test('a player pause prevents automatic assignment even with a completed accepted proof',async()=>{const f=fixture();try{await ready(f);await submitTacticalCandidate(f.db,'owner',proposal(),10);await setCompleted(f);const s=await readAcademyState(f.db,'owner');s.background=false;await archiveAcademyState(f.db,'owner',s,15);assert.equal((await processTacticalCandidates(f.db,'owner',20)).reason,'paused');assert.equal((await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='friendly:0'&&p.mode==='battalion')?.version,1)}finally{f.sql.close()}})
test('temporary evidence storage failure preserves the verdict and resumes after backoff with checksum validation',async()=>{const f=fixture();try{await ready(f);await submitTacticalCandidate(f.db,'owner',proposal(),10);await setCompleted(f);let unavailable=true;const objects=new Map<string,string>(),env={REPLAYS:{async put(key:string,data:string){if(unavailable)throw Object.assign(new Error('storage outage'),{status:503});objects.set(key,data)},async get(key:string){return objects.has(key)?{async text(){return objects.get(key)!}}:null}}};const paused=await processTacticalCandidates(f.db,'owner',20,{env});assert.equal(paused.status,'testing');assert.equal((await processTacticalCandidates(f.db,'owner',30,{env})).reason,'empty');const row:any=f.sql.prepare('SELECT payload,lease_until FROM tactical_candidates').get();assert.equal(JSON.parse(row.payload).checkpoint.result.accepted,true);assert.equal(row.lease_until,10020);unavailable=false;assert.equal((await processTacticalCandidates(f.db,'owner',10021,{env})).status,'applied');const evidence=await readTacticalCandidateEvidence(f.db,'owner','friendly:0','battalion',proposal().requestId,0,env);assert.deepEqual(evidence.beforeVisual,{frames:[],orders:[]});const first=[...objects.keys()][0];objects.set(first,'corrupted');await assert.rejects(readTacticalCandidateEvidence(f.db,'owner','friendly:0','battalion',proposal().requestId,0,env),/Контрольная сумма/)}finally{f.sql.close()}})
test('concurrent same id with different content cannot replace the winning candidate registry projection',async()=>{const f=fixture();try{await ready(f);const winner=proposal(),loser=proposal();loser.plan.branches[0].percent=75;await submitTacticalCandidate(f.db,'owner',winner,10);const winnerRow:any=f.sql.prepare('SELECT * FROM tactical_candidates').get(),winningTask:any=f.sql.prepare('SELECT payload FROM development_tasks WHERE id=?').get('tactic-candidate:'+winner.requestId);f.sql.prepare('DELETE FROM tactical_candidates').run();let injected=false;f.setBeforeRun((query)=>{if(!injected&&query.startsWith('INSERT OR IGNORE INTO tactical_candidates')){injected=true;f.sql.prepare('INSERT INTO tactical_candidates(uid,id,commander,mode,map_id,status,revision,lease_until,created_at,updated_at,payload) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(winnerRow.uid,winnerRow.id,winnerRow.commander,winnerRow.mode,winnerRow.map_id,winnerRow.status,winnerRow.revision,winnerRow.lease_until,winnerRow.created_at,winnerRow.updated_at,winnerRow.payload)}});await assert.rejects(submitTacticalCandidate(f.db,'owner',loser,20),/другому предложению/);assert.equal((f.sql.prepare('SELECT payload FROM development_tasks WHERE id=?').get('tactic-candidate:'+winner.requestId) as any).payload,winningTask.payload)}finally{f.sql.close()}})
test('an oversized unfinished checkpoint moves to immutable R2 and resumes without truncation or extra credits',async()=>{const f=fixture();try{await ready(f);await submitTacticalCandidate(f.db,'owner',proposal(),10);const objects=new Map<string,string>(),env={REPLAYS:{async put(key:string,data:string){objects.set(key,data)},async get(key:string){return objects.has(key)?{async text(){return objects.get(key)!}}:null}}};const large='large-state-'.repeat(100000);await processTacticalCandidates(f.db,'owner',20,{env,advance:(cp:any)=>({...cp,startedScenarios:cp.startedScenarios+1,active:{large}})});const row:any=f.sql.prepare('SELECT payload FROM tactical_candidates').get(),stored=JSON.parse(row.payload);assert.ok(row.payload.length<700000);assert.ok(stored.checkpointRef);assert.equal(stored.checkpoint.completedScenarios,0);let resumed=false;await processTacticalCandidates(f.db,'owner',30,{env,advance:(cp:any)=>{assert.equal(cp.active.large,large);resumed=true;return cp}});assert.equal(resumed,true);assert.equal((await readAcademyState(f.db,'owner')).computeBudget.used,2);objects.set(stored.checkpointRef.key,'corrupt');const r=await processTacticalCandidates(f.db,'owner',40,{env});assert.equal(r.reason,'evidence_unavailable');assert.equal((await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='friendly:0'&&p.mode==='battalion')?.version,1)}finally{f.sql.close()}})

test('an automatic map experiment freezes its actual inherited policy, keeps the sources and deduplicates',async()=>{
 const f=fixture();try{
  await ready(f)
  const general=defaultTactic('friendly:0','battalion'),body={...proposal(),inheritedBase:{id:general.id,version:1}};body.plan.mapId='flat-v1'
  const reviewed={matchId:'source-match',reportSource:'championship' as const,replayRef:'source-replay',evidenceIds:['order-one','order-two']}
  await submitTacticalCandidate(f.db,'owner',body,10,reviewed)
  assert.equal((await readTacticalPlans(f.db,'owner')).filter(p=>p.mapId==='flat-v1').length,0)
  const task=JSON.parse((f.sql.prepare('SELECT payload FROM development_tasks WHERE id=?').get('tactic-candidate:'+body.requestId) as any).payload)
  assert.equal(task.sourceMatchId,'source-match');assert.equal(task.sourceReportSource,'championship');assert.equal(task.sourceReplayRef,'source-replay');assert.deepEqual(task.evidenceRefs,reviewed.evidenceIds)
  const receipt=await submitTacticalCandidate(f.db,'owner',{...body,requestId:'other-source-review-001'},11,reviewed)
  assert.equal(receipt.status,'already_testing');assert.equal((f.sql.prepare('SELECT count(*) n FROM tactical_candidates').get() as any).n,1)
  await setCompleted(f)
  const applied=await processTacticalCandidates(f.db,'owner',20);assert.equal(applied.status,'applied')
  const all=await readTacticalPlans(f.db,'owner');assert.equal(all.find(p=>p.mapId==='flat-v1')?.version,2);assert.equal(all.find(p=>p.id===general.id)?.version,1)
 }finally{f.sql.close()}
})
test('a manual change to either inherited or local assignment fences a scoped candidate at adoption',async()=>{
 for(const map of ['any','flat-v1']){
  const f=fixture();try{await ready(f);const general=defaultTactic('friendly:0','battalion'),body={...proposal(),inheritedBase:{id:general.id,version:1}};body.plan.mapId='flat-v1';await submitTacticalCandidate(f.db,'owner',body,10);await setCompleted(f)
   let changed=false;f.setBeforeRun(query=>{if(!changed&&query.startsWith('INSERT INTO tactical_plans')){changed=true;const manual={...general,id:'manual',version:2,mapId:map};f.sql.prepare('INSERT INTO tactical_plans VALUES(?,?,?,?,?,?)').run('owner','battalion','friendly:0',map,2,JSON.stringify(manual))}})
   assert.equal((await processTacticalCandidates(f.db,'owner',20)).reason,'state_conflict');assert.equal((f.sql.prepare('SELECT count(*) AS n FROM tactical_plans').get() as any).n,1)
  }finally{f.sql.close()}
 }
})

test('championship scanner queues one candidate from early visual orders even when the branch journal was truncated',async()=>{
 const f=fixture();try{
  await ready(f);const plan=defaultTactic('friendly:7','battalion');const source={id:'fixture-76',blue:'friendly:7',red:'enemy:8',mapId:'ravines-v1',complete:true,ref:'recorded-visual',openingPolicies:{blue:{side:'blue',planId:plan.id,version:plan.version,dropped:10,events:[]}}}
  const orders=[{seconds:2,side:'blue',type:'deploy',from:[5,16],to:[7,12],percent:15},{seconds:2.5,side:'blue',type:'deploy',from:[5,16],to:[7,8],percent:20}]
  for(let i=0;i<2;i++){const result=await reviewChampionshipOpening(f.db,'owner',source,{frames:250,first:0,gaps:0},orders,10+i);assert.equal(result.status,'reviewed');assert.equal(result.receipts?.length,1)}
  const candidate:any=f.sql.prepare('SELECT * FROM tactical_candidates').get();const payload=JSON.parse(candidate.payload);assert.equal(candidate.status,'queued');assert.equal(payload.sourceMatchId,source.id);assert.equal(payload.reviewed.replayRef,source.ref);assert.equal(payload.reviewed.reportSource,'championship');assert.match(payload.reviewed.attribution,/не установлена/);assert.equal(payload.checkpoint.startedScenarios,0)
  assert.equal((f.sql.prepare('SELECT count(*) n FROM tactical_candidates').get() as any).n,1);assert.equal((await readTacticalPlans(f.db,'owner')).filter(p=>p.mapId==='ravines-v1').length,0)
 }finally{f.sql.close()}
})

test('a persisted losing pair from a previous release rejects the plan before reserving or advancing another battle',async()=>{
 const f=fixture()
 try{
  await ready(f);const body=proposal();await submitTacticalCandidate(f.db,'owner',body,10)
  const p=await setCompleted(f),cp=p.checkpoint
  cp.rows=cp.rows.slice(0,1);delete cp.result;cp.startedScenarios=cp.completedScenarios=2
  cp.rows[0].after={...cp.rows[0].after,won:0,defeats:1,gunLost:1}
  f.sql.prepare("UPDATE tactical_candidates SET payload=?,status='testing'").run(JSON.stringify(p))
  const before=(await readAcademyState(f.db,'owner')).computeBudget
  const result=await processTacticalCandidates(f.db,'owner',30,{advance:()=>{throw Error('must not start a new simulation')}})
  assert.equal(result.status,'rejected')
  const [view]=await readTacticalCandidates(f.db,'owner',body.commander,body.mode)
  assert.equal(view.pairs,1);assert.equal(view.stoppedAfterPair,1);assert.match(view.reason,/Пара 1/)
  assert.equal(view.appliedVersion,null);assert.deepEqual((await readAcademyState(f.db,'owner')).computeBudget,before)
  const evidence=await readTacticalCandidateEvidence(f.db,'owner',body.commander,body.mode,body.requestId,0)
  assert.ok(evidence.beforeVisual&&evidence.afterVisual)
 }finally{f.sql.close()}
})

test('a started candidate retains its turn through continuations and yields an unusually long pair at a bounded slice count',async()=>{
 const f=fixture()
 try{
  await ready(f);const first=proposal(),second={...proposal(),requestId:'proposal-second-002'}
  await submitTacticalCandidate(f.db,'owner',first,10);await submitTacticalCandidate(f.db,'owner',second,11)
  const advance=(cp:any)=>({...cp,startedScenarios:1,active:{variant:'before',bout:{ticks:300,game:{time:15}}}})
  for(let i=0;i<24;i++)assert.equal((await processTacticalCandidates(f.db,'owner',20+i,{advance})).id,first.requestId)
  const [firstView]=(await readTacticalCandidates(f.db,'owner',first.commander,first.mode)).filter((r:any)=>r.id===first.requestId)
  assert.equal(firstView.variant,'before');assert.equal(firstView.seconds,15)
  assert.equal((await processTacticalCandidates(f.db,'owner',50,{advance})).id,second.requestId)
 }finally{f.sql.close()}
})

test('early verdict requires a completed matching counterexample; a favourable or unfinished pair never admits or rejects',async()=>{
 const f=fixture()
 try{
  await ready(f);await submitTacticalCandidate(f.db,'owner',proposal(),10)
  const cp=(await setCompleted(f)).checkpoint;cp.rows=cp.rows.slice(0,1);delete cp.result
  const {conclusiveTacticRejection}=await import('../src/game/tactics/verification')
  assert.equal(conclusiveTacticRejection(cp),undefined)
  const pair=cp.rows[0];pair.after.won=0;pair.after.defeats=1
  assert.equal(conclusiveTacticRejection(cp)?.accepted,false)
  pair.afterEnd='';assert.equal(conclusiveTacticRejection(cp),undefined)
  pair.afterEnd='destroyed';pair.seed++;assert.equal(conclusiveTacticRejection(cp),undefined)
 }finally{f.sql.close()}
})

test('an internal lab qualification gets a fresh verification turn; a client hint cannot set priority or grant an assignment',async()=>{
 const f=fixture()
 try{
  await ready(f)
  const a=proposal(),labProof={digest:'a'.repeat(64),pairs:8 as const,improvedPairs:2,baselineFingerprint:'unverified',comparisonHash:'unverified'}
  const source={matchId:'review-source',replayRef:null,evidenceIds:['order-1']}
  await submitTacticalCandidate(f.db,'owner',{...a,labProof},10)
  const spoof=JSON.parse((f.sql.prepare('SELECT payload FROM tactical_candidates WHERE id=?').get(a.requestId) as any).payload)
  assert.equal(spoof.turnAt,undefined)
  labProof.baselineFingerprint=tuningFingerprint(spoof.tuning)
  labProof.comparisonHash=tacticalContentHash([spoof.base,a.plan.branches,a.plan.settings,ACADEMY_RULES])
  const reviewed={...a,requestId:'qualified-lab-trial'}
  await submitTacticalCandidate(f.db,'owner',reviewed,20,{...source,labProof})
  const third=await submitTacticalCandidate(f.db,'owner',{...reviewed,requestId:'second-lab-trial'},21,{...source,labProof})
  assert.equal(third.status,'already_testing')
  const result=await processTacticalCandidates(f.db,'owner',30,{advance:cp=>cp})
  assert.equal(result.id,reviewed.requestId);assert.equal(result.status,'testing')
  assert.equal((f.sql.prepare('SELECT COUNT(*) AS n FROM tactical_plans').get() as any).n,0)
 }finally{f.sql.close()}
})

test('a temporary opening failure survives a finished story, restores a legacy partial receipt, and submits once from the saved orders',async()=>{
 const {watchChampionship}=await import('../server/championship-watch')
 const f=fixture()
 try{
  await ready(f)
  const state=emptyAcademy();state.background=true
  const plan=defaultTactic('friendly:7','battalion')
  const trace={ref:'opening-recovery',chunks:13,seed:77,mapId:'ravines-v1',sampleSeconds:1,frameCount:13,orderCount:2,complete:true}
  const orders=[{seconds:2,side:'blue',type:'deploy',from:[5,16],to:[7,12],percent:15},{seconds:2.5,side:'blue',type:'deploy',from:[5,16],to:[7,8],percent:20}]
  const bout={fixture:{index:0,blue:plan.commander,red:'enemy:8'},completedAt:10,seconds:12,winner:'blue',endReason:'captured',visual:trace,
   tacticalExecution:{[plan.commander]:{side:'blue',planId:plan.id,version:plan.version,events:[],dropped:15}}}
  state.tournaments=[{id:'recovery-season',results:[bout]}] as any
  const page=f.sql.prepare("INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES('owner','visual',?,?,0,0)")
  for(let i=0;i<13;i++)page.run(trace.ref+':'+i,JSON.stringify({index:i,seed:trace.seed,mapId:trace.mapId,frames:[{seconds:i,units:[]}],orders:i===3?orders:[]}))
  const get=()=>{const row=f.sql.prepare("SELECT state,progress FROM championship_watch WHERE uid='owner'").get() as any;return {...row,progress:JSON.parse(row.progress)}}
  const count=(table:string)=>(f.sql.prepare('SELECT COUNT(*) AS n FROM '+table).get() as any).n
  f.setBeforeRun((query:string)=>{if(query.startsWith('INSERT OR IGNORE INTO tactical_candidates'))throw Error('temporary submission failure')})
  await watchChampionship(f.db,'owner',state,1000)
  const failed=get()
  assert.equal(failed.progress.cursor,12)
  assert.equal(failed.progress.openingReview.status,'deferred')
  assert.match(failed.progress.openingReview.receipts[0].reason,/temporary/)
  assert.equal(failed.progress.openingReview.retryAt,61000)
  const candidate=failed.progress.openingReview.receipts[0].candidate
  f.setBeforeRun(undefined)
  await watchChampionship(f.db,'owner',state,2000)
  assert.equal(get().state,'done')
  assert.equal(count('tactical_candidates'),0)
  // Version 143 saved a nested deferred receipt underneath "reviewed".
  const old={status:'reviewed',receipts:[{commander:plan.commander,candidate,status:'deferred',reason:'old temporary failure'}]}
  const restore=(value:any)=>f.sql.prepare("UPDATE championship_watch SET progress=json_set(progress,'$.openingReview',json(?)) WHERE uid='owner'").run(JSON.stringify(value))
  restore(old)
  await watchChampionship(f.db,'owner',{...state,trainingAuthority:'respect_orders'},3000)
  await watchChampionship(f.db,'other',{...state,tournaments:[]},3000)
  assert.equal(count('tactical_candidates'),0)
  // Lose the receipt write AFTER the candidate has committed, then restart.
  f.setBeforeRun((query:string)=>{if(query.startsWith('UPDATE championship_watch SET progress=json_set'))throw Error('lost reply')})
  await assert.rejects(watchChampionship(f.db,'owner',state,3100),/lost reply/)
  assert.equal(count('tactical_candidates'),1)
  f.setBeforeRun(undefined)
  await watchChampionship(f.db,'owner',state,3200)
  const saved=get()
  assert.equal(saved.state,'done');assert.equal(saved.progress.cursor,13)
  assert.equal(saved.progress.frames,13);assert.equal(saved.progress.orders,2)
  assert.equal(saved.progress.openingReview.status,'reviewed')
  assert.equal(saved.progress.openingReview.receipts[0].candidate,candidate)
  assert.equal(saved.progress.openingReview.receipts[0].status,'queued')
  assert.equal(saved.progress.openingReview.receipts[0].evidence.length,2)
  assert.equal(count('tactical_candidates'),1);assert.equal(count('development_tasks'),1)
  assert.equal((f.sql.prepare("SELECT COUNT(*) AS n FROM academy_history WHERE kind='championship-story'").get() as any).n,1)
 }finally{f.sql.close()}
})

test('old whole-opening failures get one bounded recovery turn per call, including after both stories have closed',async()=>{
 const {watchChampionship}=await import('../server/championship-watch')
 const {emptyWatch}=await import('../server/championship-story')
 const f=fixture()
 try{
  await ready(f)
  const state=emptyAcademy();state.background=true
  const plan=defaultTactic('friendly:7','battalion')
  for(const index of [0,1]){
   const id='old-season:'+index,ref='old-replay-'+index
   const source={id,blue:plan.commander,red:'enemy:1',ref,chunks:1,seed:index,mapId:'flat-v1',complete:true,openingPolicies:{blue:{side:'blue',planId:plan.id,version:1,events:[]}}}
   const progress={...emptyWatch(),cursor:1,frames:2,orders:1,openingReview:{status:'deferred',reason:'old D1 timeout'}}
   f.sql.prepare("INSERT INTO championship_watch(uid,id,finished_at,state,source,progress) VALUES('owner',?,?,'done',?,?)").run(id,index,JSON.stringify(source),JSON.stringify(progress))
   const page={index:0,seed:index,mapId:source.mapId,frames:[{seconds:0,units:[]},{seconds:1,units:[]}],orders:[{seconds:.5,type:'deploy',side:'blue',from:[5,16],to:[5,12],percent:15}]}
   f.sql.prepare("INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES('owner','visual',?,?,0,0)").run(ref+':0',JSON.stringify(page))
  }
  const read=()=>f.sql.prepare("SELECT json_extract(progress,'$.openingReview.status') AS status FROM championship_watch ORDER BY finished_at").all().map(row=>row.status)
  await watchChampionship(f.db,'owner',state,100)
  assert.deepEqual(read(),['no_matching_sequence','deferred'])
  await watchChampionship(f.db,'owner',state,101)
  assert.deepEqual(read(),['no_matching_sequence','no_matching_sequence'])
  assert.equal((f.sql.prepare('SELECT COUNT(*) AS n FROM tactical_candidates').get() as any).n,0)
 }finally{f.sql.close()}
})

test('a verdict on the previous defense controller remains readable and cannot be adopted or consume more work',async()=>{
 const f=fixture()
 try{
  await ready(f);await submitTacticalCandidate(f.db,'owner',proposal(),10)
  const p=await setCompleted(f)
  delete p.checkpoint.defenseRules
  f.sql.prepare('UPDATE tactical_candidates SET payload=?').run(JSON.stringify(p))
  const result=await processTacticalCandidates(f.db,'owner',20,{advance:()=>assert.fail('stale proof consumed simulation')})
  assert.equal(result.status,'blocked')
  assert.deepEqual(JSON.parse((f.sql.prepare('SELECT payload FROM tactical_candidates').get() as any).payload).checkpoint,p.checkpoint)
  assert.equal((await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='friendly:0'&&p.mode==='battalion')?.version,1)
 }finally{f.sql.close()}
})
