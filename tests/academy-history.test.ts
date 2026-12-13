import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {emptyAcademy,activeBehavior,type AcademyState} from '../src/game/academy/domain'
import {readAcademyState,hydrateAcademyEntities,ACADEMY_CHAT_BYTES,ACADEMY_ACCOUNT_BYTES,prepareAcademyArchive,archiveAcademyState,readAcademyHistory,hasAcademyAction} from '../server/academy-history.mjs'
import {rejectedTrainingPolicies} from '../server/institution-assignments'
import {ACADEMY_RULES,tuningFingerprint} from '../src/game/academy/domain'
import {enemyDefaults} from '../src/core/enemy-ai'
import {startTournamentBout,advanceTournamentBout,tournamentFixtures,createTournament} from '../src/game/academy/benchmarks'
import {lessonProgress} from '../src/game/academy/progress'
import {readAcademyVisual} from '../server/academy-visual'
import {hydrateTournamentEvidence,retainTournamentEvidence} from '../server/academy-tournament-history'
import {defaultTactic} from '../src/game/tactics/domain'
import {championshipTable} from '../src/game/academy/championship'
import {createPlayerChampionship,verifyPlayerSlice,playerGameState} from '../src/game/academy/player-runtime'

function database() {
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(readFileSync('drizzle/0013_academy.sql','utf8'))
 const db:any={prepare(sql:string){const query=sqlite.prepare(sql);let args:any[]=[];return {
  bind(...values:any[]){args=values;return this},async first(){return query.get(...args)??null},async all(){return {results:query.all(...args)}},
  async run(){return {meta:{changes:Number(query.run(...args).changes)}}},
 }},async batch(statements:any[]){sqlite.exec('BEGIN');try{const rows=[];for(const statement of statements)rows.push(await statement.run());sqlite.exec('COMMIT');return rows}catch(error){sqlite.exec('ROLLBACK');throw error}}}
 const read=(uid='owner')=>{const row:any=sqlite.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').get(uid);return row?{...JSON.parse(row.payload),version:row.version}:null}
 const count=()=>Number(sqlite.prepare('SELECT count(*) n FROM academy_history').get()!.n)
 return {db,sqlite,read,count}
}
function fullState():AcademyState {
 const state=emptyAcademy()
 state.jobs=Array.from({length:207},(_,i)=>({id:`job-${i}`,commander:'enemy:4',difficulty:'basic',lessonId:'lesson',state:i<205?(i%2?'failed':'done'):'running',at:i,finishedAt:i<205?1000+i:undefined,leaseUntil:99,leaseToken:i<205?undefined:`lease-${i}`,checkpoint:{rows:[{evidence:`complete original ${i}`}],seeds:[i,i+1]}})) as any
 state.actions=Array.from({length:62},(_,i)=>({id:`action-${i}`,at:i,institution:'academy',type:i===0?'rollback':'chat',status:i<60?'executed':'pending',detail:`Receipt ${i}`}))
 state.chats.academy=Array.from({length:80},(_,i)=>({id:i===0?'action-60-user':`message-${i}`,at:i,role:i%2?'assistant':'user',text:`Материал ${i}: `+'Я'.repeat(800)}))
 state.chats.staff=[{id:'independent-chat',at:1,role:'user',text:'Отдельная история штаба'}]
 state.commanders['enemy:4'].received=['lesson']
 state.commanders['enemy:4'].versions.basic=[{version:1,at:1,patch:{recon:80},baseline:'original',lessonIds:['lesson'],rulesVersion:'rules',verification:{proof:'original accepted evidence'}},{version:2,at:2,revokedAt:3,patch:{recon:90},baseline:'original',lessonIds:['lesson'],rulesVersion:'rules',verification:{proof:'revoked proof'}}] as any
 state.commanders['enemy:4'].rejected=[{lessonId:'other',at:2,reason:'failed holdout'}]
 state.lessons=[{id:'lesson',at:1,status:'verified',rulesVersion:'rules',kind:'recon',summary:'Evidence',source:{type:'battle',id:'battle-1',commander:'enemy:4'},evidenceIds:['event-1'],verifiedBy:['enemy:4']}]
 state.processedBattles=['brigade:battle-1']
 return state
}

test('large rejected dossiers archive proofs atomically while retaining every exclusion, verdict and live checkpoint',async()=>{
 const f=database();try{
  const state=emptyAcademy(),base=enemyDefaults('exam'),commander='enemy:1' as const
  state.commanders[commander].rejected=Array.from({length:20},(_,i)=>({lessonId:`lesson-${i}`,at:i,reason:'Контроль не пройден',experiment:{difficulty:'exam',kind:'concentration',rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(base),policyFingerprint:`candidate-${i}`},verification:{accepted:false,rulesVersion:ACADEMY_RULES,reason:'original '+i,fullEvidence:'x'.repeat(100000)}})) as any
  state.jobs=[{id:'live',state:'pending',commander,difficulty:'exam',lessonId:'ongoing',at:1,leaseUntil:0,checkpoint:{rows:[{index:18}],seeds:[1,2],completedScenarios:38}}] as any
  const original=structuredClone(state),exclusions=rejectedTrainingPolicies(state,commander,'exam','concentration',base)
  assert.ok(JSON.stringify(state).length>ACADEMY_ACCOUNT_BYTES)
  const saved=await archiveAcademyState(f.db,'owner',state,100)
  assert.deepEqual(state,original);assert.deepEqual(saved.jobs,state.jobs)
  assert.ok(new TextEncoder().encode(JSON.stringify(saved)).length<ACADEMY_ACCOUNT_BYTES)
  assert.equal(saved.commanders[commander].rejected.length,20)
  assert.deepEqual(rejectedTrainingPolicies(saved,commander,'exam','concentration',base),exclusions)
  const compact=saved.commanders[commander].rejected[0]
  assert.ok(compact.verificationRef);assert.equal(compact.verification,undefined)
  const history=await readAcademyHistory(f.db,'owner',{kind:'rejection',commander,limit:100})
  assert.deepEqual(history.entries.find(e=>e.id===compact.verificationRef).payload.verification,state.commanders[commander].rejected[0].verification)
  assert.equal((await readAcademyHistory(f.db,'other',{kind:'rejection',limit:100})).entries.length,0)
  const count=f.count();await archiveAcademyState(f.db,'owner',saved,101);assert.equal(f.count(),count)
 }finally{f.sqlite.close()}
})

test('legacy rejections without policy fingerprints cannot strand a resumable championship at the account limit',async()=>{
 const f=database();try{
  const state=emptyAcademy(),base=enemyDefaults('exam'),metric={score:72,losses:12,gunHp:9,actions:18,errors:0,won:1,defeats:0,gunLost:0,scenarios:10}
  // Historical, structurally valid verdicts existed before exclusion fingerprints.
  // Hundreds of them remain in live production dossiers after the old jobs age out.
  const proof={rulesVersion:ACADEMY_RULES,suiteVersion:4 as const,pairs:20,training:{before:metric,after:{...metric,score:70}},holdout:{before:metric,after:{...metric,losses:15}},improvement:-2,accepted:false,reason:'Контрольная серия не подтвердила улучшение; исходное поведение сохранено.',durationMs:1200,seeds:Array.from({length:20},(_,i)=>100+i),regression:Object.fromEntries(Array.from({length:40},(_,i)=>[`skill-${String(i+1).padStart(2,'0')}`,{pairs:4,before:metric,after:metric,safe:true}]))}
  for(const officer of Object.values(state.commanders))officer.rejected=Array.from({length:23},(_,index)=>({lessonId:`legacy-${officer.id}-${index}`,at:index,reason:proof.reason,verification:structuredClone(proof)}))
  const commander='enemy:1' as const,lesson={id:`legacy-${commander}-0`,kind:'rear' as const,summary:'Прикрыть тыл',source:{type:'exercise' as const,id:'legacy',commander},evidenceIds:[],at:0,status:'rejected' as const,rulesVersion:ACADEMY_RULES,verifiedBy:[]}
  state.lessons=[lesson]
  const fixture=tournamentFixtures(99,4).find(f=>f.blue!=='player'&&f.red!=='player')!
  const checkpoint=startTournamentBout(fixture,{[fixture.blue]:base,[fixture.red]:base},'exam')
  const season=createTournament('exam',99,4);season.checkpoint=checkpoint;season.status='running';state.tournaments=[season]
  state.jobs=[{id:'active-trial',commander,difficulty:'exam',lessonId:'different-active-lesson',state:'pending',at:1,leaseUntil:0,checkpoint:{rows:[],seeds:[1,2],startedScenarios:2,completedScenarios:1,workCredits:1}}] as any
  const original=structuredClone(state),exclusions=rejectedTrainingPolicies(state,commander,'exam','rear',base)
  assert.ok(new TextEncoder().encode(JSON.stringify(state)).length>ACADEMY_ACCOUNT_BYTES)
  const saved=await archiveAcademyState(f.db,'owner',state,100)
  assert.ok(new TextEncoder().encode(JSON.stringify(saved)).length<ACADEMY_ACCOUNT_BYTES*.83)
  assert.deepEqual(state,original);assert.deepEqual(saved.jobs,state.jobs)
  const {visual:savedVisual,...savedCheckpoint}=saved.tournaments![0].checkpoint!
  const {visual:originalVisual,...originalCheckpoint}=state.tournaments![0].checkpoint!
  assert.deepEqual(savedCheckpoint,originalCheckpoint)
  const visual=await readAcademyVisual(f.db,'owner',savedVisual!.ref!,0)
  assert.deepEqual(visual.chunks.flatMap((chunk:any)=>chunk.frames),originalVisual!.frames)
  assert.equal(saved.commanders[commander].rejected.length,23)
  assert.deepEqual(rejectedTrainingPolicies(saved,commander,'exam','rear',base),exclusions)
  const compact=saved.commanders[commander].rejected[0]
  assert.ok(compact.verificationRef);assert.equal(compact.verification,undefined)
  assert.deepEqual(compact.verificationSummary,{rulesVersion:proof.rulesVersion,accepted:false,reason:proof.reason})
  assert.equal(lessonProgress(saved,lesson,commander,'exam').state,'rejected')
  const history=await readAcademyHistory(f.db,'owner',{kind:'rejection',commander,limit:100})
  assert.deepEqual(history.entries.find(e=>e.id===compact.verificationRef)!.payload.verification,proof)
  const after=advanceTournamentBout(JSON.parse(JSON.stringify(saved.tournaments![0].checkpoint)),20)
  assert.equal(after.checkpoint.ticks,checkpoint.ticks+20)
  saved.tournaments![0].checkpoint=after.checkpoint
  const resumed=await archiveAcademyState(f.db,'owner',saved,101)
  assert.equal(resumed.tournaments![0].checkpoint!.ticks,after.checkpoint.ticks)
  assert.equal(resumed.tournaments![0].id,season.id)
  assert.equal(resumed.tournaments![0].completed,0,'Saving/resuming cannot fabricate an outcome')
 }finally{f.sqlite.close()}
})

test('compaction preserves active work, pending dialogue and every identity/policy/rollback receipt',()=>{
 const original=fullState(),frozen=structuredClone(original),{state,entries}=prepareAcademyArchive(original)
 assert.deepEqual(original,frozen)
 assert.equal(state.jobs.length,202);assert.deepEqual(state.jobs.slice(-2),original.jobs.slice(-2))
 assert.equal(state.jobs[0].id,'job-5');assert.equal(entries.filter(e=>e.kind==='job').length,5)
 assert.deepEqual(entries.find(e=>e.id==='job-0')!.payload,original.jobs[0])
 assert.equal(state.actions.length,52);assert.deepEqual(state.actions.slice(-2),original.actions.slice(-2))
 assert.ok(state.chats.academy.some(m=>m.id==='action-60-user'))
 assert.equal(state.chats.academy.at(-1)!.id,'message-79')
 assert.ok(new TextEncoder().encode(JSON.stringify(state.chats.academy)).length<=ACADEMY_CHAT_BYTES)
 for(const field of ['commanders','lessons','processedBattles'] as const)assert.deepEqual(state[field],original[field])
 assert.equal(activeBehavior(state.commanders['enemy:4'].versions.basic)!.version,1)
 assert.equal(entries.find(e=>e.kind==='action'&&e.id==='action-0')!.payload.type,'rollback')
 // A saved archive of a retired service is kept; a missing one is never invented.
 assert.equal(state.chats.staff.length,1);assert.equal(state.chats.service,undefined)
})

test('whole finished evaluation corpora are archived, with live trials and recent results retained',()=>{
 const state=emptyAcademy();state.benchmarks=Array.from({length:6},(_,i)=>({id:`benchmark-${i}`,status:i===0?'running':'done',results:[{original:i}],completed:i})) as any
 state.tournaments=Array.from({length:5},(_,i)=>({id:`tournament-${i}`,status:i===0?'queued':'failed',results:[{original:i}],completed:i})) as any
 const result=prepareAcademyArchive(state)
 assert.deepEqual(result.state.benchmarks!.map(j=>j.id),['benchmark-0','benchmark-3','benchmark-4','benchmark-5'])
 assert.deepEqual(result.state.tournaments!.map(j=>j.id),['tournament-0','tournament-2','tournament-3','tournament-4'])
 assert.deepEqual(result.entries.find(e=>e.id==='benchmarks:benchmark-1')!.payload,state.benchmarks![1])
})

test('a restored season archives its progressed snapshot without replacing the immutable failed prefix',async()=>{
 const f=database();try{
  const state=emptyAcademy(),original={...createTournament('exam',99,4),id:'season-to-resume',status:'failed' as const,completed:75,at:1,error:'Original interrupted run',results:Array.from({length:75},(_,index)=>({fixture:tournamentFixtures(99,4)[index],originalEvidence:`preserved-${index}`}))}
  const newer=(suffix:string)=>Array.from({length:3},(_,index)=>({...createTournament('exam',100+index,4),id:`newer-${suffix}-${index}`,status:'done' as const,at:10+index}))
  state.tournaments=[original,...newer('first')] as any
  const first=await archiveAcademyState(f.db,'owner',state,100)
  const originalKey=`tournaments:${original.id}`
  const oldSnapshot=(await readAcademyHistory(f.db,'owner',{kind:'job',limit:100})).entries.find(e=>e.id===originalKey)!
  assert.deepEqual(oldSnapshot.payload,original)
  // The resumer supplies a unique snapshot identity while preserving the season ID.
  const continuation={...structuredClone(original),archiveSnapshotId:`${originalKey}:continuation:restored-100`,completed:76,error:'Later interrupted run',results:[...original.results,{fixture:tournamentFixtures(99,4)[75],originalEvidence:'new-result-75'}]}
  first.tournaments=[continuation,...newer('second')] as any
  const second=await archiveAcademyState(f.db,'owner',first,101)
  const history=(await readAcademyHistory(f.db,'owner',{kind:'job',limit:100})).entries
  assert.deepEqual(history.find(e=>e.id===originalKey)!.payload,original)
  assert.deepEqual(history.find(e=>e.id===continuation.archiveSnapshotId)!.payload,continuation)
  assert.equal(history.filter(e=>(e.payload as any).id===original.id).length,2)
  const count=f.count();await archiveAcademyState(f.db,'owner',second,102);assert.equal(f.count(),count)
  // Byte-pressure compaction uses the same identity as count-based compaction.
  const large=emptyAcademy();large.lessons=[{summary:'x'.repeat(1_490_000)}] as any
  large.tournaments=[continuation] as any
  assert.equal(prepareAcademyArchive(large).entries.find(e=>e.kind==='job')!.id,continuation.archiveSnapshotId)
 }finally{f.sqlite.close()}
})

test('archive persists across reload, is append-only and paginates without crossing accounts',async()=>{
 const {db,sqlite,read,count}=database();try{
  const input=fullState(),saved=await archiveAcademyState(db,'owner',input,1000)
  assert.equal(input.version,0);assert.equal(saved.version,1);assert.deepEqual(await readAcademyState(db,'owner'),JSON.parse(JSON.stringify(saved)))
  const other=fullState();other.chats.academy=other.chats.academy.map(m=>({...m,text:'OTHER ACCOUNT '+m.text}))
  await archiveAcademyState(db,'other',other,1001)
  let before:string|undefined,ids:string[]=[],firstCursor:string|undefined
  do{const page=await readAcademyHistory(db,'owner',{kind:'academy',before,limit:7});for(const entry of page.entries){assert.ok(!String(entry.payload.text).includes('OTHER ACCOUNT'));ids.push(entry.id)}firstCursor??=page.entries[0]?.cursor;before=page.next??undefined}while(before)
  const archivedChats=prepareAcademyArchive(input).entries.filter(e=>e.kind==='chat:academy')
  assert.equal(ids.length,archivedChats.length);assert.equal(new Set(ids).size,ids.length)
  assert.equal((await readAcademyHistory(db,'missing',{before:firstCursor})).entries.length,0)
  assert.equal(await hasAcademyAction(db,'owner','action-0'),true);assert.equal(await hasAcademyAction(db,'missing','action-0'),false)
  assert.equal((await readAcademyHistory(db,'owner',{kind:'action'})).entries.find(e=>e.id==='action-0')!.payload.type,'rollback')
  // An accidentally resubmitted old receipt cannot overwrite its original proof.
  const duplicate=(await readAcademyState(db,'owner'))!;duplicate.actions.unshift({...input.actions[0],detail:'changed after completion'})
  const total=count();await archiveAcademyState(db,'owner',duplicate,1002);assert.equal(count(),total)
  assert.equal((await readAcademyHistory(db,'owner',{kind:'action'})).entries.find(e=>e.id==='action-0')!.payload.detail,'Receipt 0')
  assert.equal(activeBehavior(read().commanders['enemy:4'].versions.basic)!.version,1)
 }finally{sqlite.close()}
})

test('stale CAS cannot append false history or replace a newer account, including initial creation races',async()=>{
 const {db,sqlite,read,count}=database();try{
  const first=await archiveAcademyState(db,'owner',emptyAcademy(),1)
  const stale=fullState(),unchanged=structuredClone(stale)
  await assert.rejects(()=>archiveAcademyState(db,'owner',stale,2),(error:any)=>error.status===409)
  assert.deepEqual(stale,unchanged);assert.equal(count(),0);assert.deepEqual(read(),first)
  const pending=fullState();pending.version=1
  const winner=await archiveAcademyState(db,'owner',{...first,selected:'friendly:1'},3)
  await assert.rejects(()=>archiveAcademyState(db,'owner',pending,4),(error:any)=>error.status===409)
  assert.equal(count(),0);assert.deepEqual(read(),winner)
 }finally{sqlite.close()}
})

test('storage interruption rolls back archived originals and compaction together',async()=>{
 const {db,sqlite,read,count}=database();try{
  const stored=await archiveAcademyState(db,'owner',emptyAcademy(),1),input=fullState();input.version=1
  const broken={...db,batch:(statements:any[])=>db.batch([...statements,{async run(){throw new Error('storage interrupted')}}])}
  await assert.rejects(()=>archiveAcademyState(broken,'owner',input,2),/storage interrupted/)
  assert.equal(count(),0);assert.deepEqual(read(),stored);assert.equal(input.jobs.length,207)
  await archiveAcademyState(db,'owner',input,3);assert.ok(count()>0);assert.equal(read().jobs.length,202)
 }finally{sqlite.close()}
})

test('oversized live lessons are independently stored; history page input is bounded',async()=>{
 const {db,sqlite,read,count}=database();try{
  const initial=await archiveAcademyState(db,'owner',emptyAcademy(),1),input=fullState();input.version=1;input.lessons[0].summary='X'.repeat(ACADEMY_ACCOUNT_BYTES)
  await archiveAcademyState(db,'owner',input,2)
  assert.equal((await readAcademyState(db,'owner'))!.lessons[0].summary,input.lessons[0].summary);assert.ok(count()>0);assert.ok(JSON.stringify(read()).length<ACADEMY_ACCOUNT_BYTES)
  for(const options of [{kind:'secrets'},{before:'-1'},{before:'1 OR 1=1'},{before:'1.2'},{limit:101},{limit:0},{limit:NaN}])await assert.rejects(()=>readAcademyHistory(db,'owner',options),(error:any)=>error.status===400)
 }finally{sqlite.close()}
})

test('a running 77-match season archives exact completed evidence and saves a player beyond the 30-second boundary',async()=>{
 const f=database();try{
  const state=emptyAcademy(),season=createTournament('exam',1592478308,4),fixtures=tournamentFixtures(season.seedOffset,4),base=enemyDefaults('exam')
  const raw=tuningFingerprint(base)+'|tactics:'+JSON.stringify([defaultTactic('friendly:5','battalion')])
  const metric={score:40,losses:17,gunHp:9,actions:20,errors:0,won:1,defeats:0,gunLost:0,scenarios:1}
  season.status='running';season.completed=77
  season.results=fixtures.slice(0,77).map(fixture=>({fixture,seconds:250,winner:'blue',endReason:'captured',matchRules:'objective-v1',completedAt:fixture.index+1,blue:{...metric},red:{...metric,gunHp:0,won:0,defeats:1,gunLost:1},policyFingerprints:{[fixture.blue]:raw,[fixture.red]:raw}}))
  state.tournaments=[season]
  const run=createPlayerChampionship('human',season.id,fixtures[77],base,100);state.playerGames=[run];season.playerSessionId=run.id
  // Other still-live lessons/policies cannot be discarded to make a move fit.
  const pressure=ACADEMY_ACCOUNT_BYTES-JSON.stringify(state).length+20000
  state.lessons=[{id:'live-lessons',summary:'x'.repeat(Math.max(10000,pressure))}] as any
  const original=structuredClone(state),table=championshipTable(season)
  assert.ok(new TextEncoder().encode(JSON.stringify(state)).length>ACADEMY_ACCOUNT_BYTES)
  let stored=await archiveAcademyState(f.db,'owner',state,101)
  assert.ok(new TextEncoder().encode(JSON.stringify(f.read())).length<ACADEMY_ACCOUNT_BYTES*.85)
  assert.equal(stored.tournaments![0].results.length,77);assert.equal(stored.tournaments![0].completed,77)
  assert.ok(stored.tournaments![0].results.every(b=>b.evidenceRef&&!b.policyFingerprints))
  assert.deepEqual(stored.lessons,original.lessons);assert.deepEqual(state,original)
  let hydrated=await readAcademyState(f.db,'owner')
  assert.deepEqual(hydrated.tournaments![0].results.map(({evidenceRef,...bout}:any)=>bout),season.results)
  assert.deepEqual(JSON.parse(JSON.stringify(championshipTable(hydrated.tournaments![0]),(key,value)=>key==='evidenceRef'?undefined:value)),table)
  assert.deepEqual(playerGameState(hydrated.playerGames![0]),playerGameState(run))
  const count=f.count()
  stored=await archiveAcademyState(f.db,'owner',hydrated,102)
  retainTournamentEvidence(stored,hydrated)
  stored=await archiveAcademyState(f.db,'owner',stored,103)
  assert.equal(f.count(),count,'read/save does not duplicate immutable bout archives')
  const control=structuredClone(run)
  for(const tick of [600,1200]){
   hydrated=await readAcademyState(f.db,'owner')
   verifyPlayerSlice(hydrated.playerGames![0],[],tick,Infinity);verifyPlayerSlice(control,[],tick,Infinity)
   await archiveAcademyState(f.db,'owner',hydrated,104+tick)
   assert.equal(playerGameState((await readAcademyState(f.db,'owner'))!.playerGames![0]).tick,playerGameState(control).tick)
   assert.ok(playerGameState((await readAcademyState(f.db,'owner'))!.playerGames![0]).tick>=600)
   assert.deepEqual(playerGameState((await readAcademyState(f.db,'owner'))!.playerGames![0]),playerGameState(control))
  }
  assert.equal(f.read().tournaments[0].completed,77,'saving does not invent an outcome')
  await assert.rejects(()=>hydrateAcademyEntities(f.db,'other',f.read()),/целостность/)
  const corrupt=f.read();corrupt.tournaments[0].results[0].winner='red'
  await assert.rejects(()=>hydrateTournamentEvidence(f.db,'owner',corrupt),/архив матча/)
 }finally{f.sqlite.close()}
})

test('bout archives and the compact season commit together, including conflicts and failed storage',async()=>{
 const f=database();try{
  const initial=await archiveAcademyState(f.db,'owner',emptyAcademy(),1),next=structuredClone(initial),season=createTournament('exam',99,4)
  season.results=[{fixture:tournamentFixtures(99,4)[0],seconds:100,winner:'blue',policyFingerprints:{player:'p'.repeat(10000)}}] as any
  season.completed=1;season.status='running';next.tournaments=[season]
  next.lessons=[{id:'live',summary:'x'.repeat(1500000)}] as any
  const broken={...f.db,batch:(statements:any[])=>f.db.batch([...statements,{async run(){throw Error('interrupted')}}])}
  await assert.rejects(()=>archiveAcademyState(broken,'owner',next,2),/interrupted/)
  assert.deepEqual(f.read(),initial);assert.equal(f.count(),0)
  const winner=await archiveAcademyState(f.db,'owner',{...initial,selected:'friendly:1'},3)
  await assert.rejects(()=>archiveAcademyState(f.db,'owner',next,4),(e:any)=>e.status===409)
  assert.deepEqual(f.read(),winner);assert.equal(f.count(),0)
  next.version=winner.version;await archiveAcademyState(f.db,'owner',next,5)
  const exact=await readAcademyState(f.db,'owner')
  assert.deepEqual(exact.tournaments![0].results[0].policyFingerprints,season.results[0].policyFingerprints)
 }finally{f.sqlite.close()}
})
