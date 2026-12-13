import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {emptyAcademy,tuningFingerprint,ACADEMY_RULES,type AcademyState} from '../src/game/academy/domain'
import {enemyDefaults} from '../src/core/enemy-ai'
import {defaultTactic} from '../src/game/tactics/domain'
import {createTournament,tournamentRoster,tournamentFixtures,startTournamentBout,checkpointIntegrity,advanceTournament,type AcademyTournament} from '../src/game/academy/benchmarks'
import {recoverArchivedTournament} from '../server/academy'
import {archiveAcademyState,ACADEMY_ACCOUNT_BYTES,readAcademyHistory} from '../server/academy-history.mjs'
import {hydrateTournamentEvidence} from '../server/academy-tournament-history'
import {PREVIOUS_ACADEMY_COMBAT_RULES as R5,PREVIOUS_ACADEMY_LEARNING_RULES as R6,PREVIOUS_UNLIMITED_RULES as R7,PREVIOUS_FINITE_RESERVE_RULES as R8,PREVIOUS_SCOUTING_RULES as R9,PREVIOUS_TACTICAL_RULES as R10,tournamentRulesCompatible} from '../src/game/academy/tournament-compatibility'

const NOW=1800000000000,RESET='Правила поведения изменились. Сыгранные матчи сохранены отдельным сезоном; новый чемпионат начинается с равных условий.'
const size=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).length
const metric=(won:boolean)=>({score:won?70:20,losses:2,gunHp:won?9:0,actions:3,errors:0,won:Number(won),defeats:Number(!won),gunLost:Number(!won),scenarios:1})
function database(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync('drizzle/0013_academy.sql','utf8'))
 const statement=(query:string,args:any[]=[]):any=>({bind:(...values:any[])=>statement(query,values),async first(){return sql.prepare(query).get(...args)??null},async all(){return {results:sql.prepare(query).all(...args)}},async run(){return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}}}})
 const db={prepare:statement,async batch(statements:any[]){sql.exec('BEGIN');try{const rows=[];for(const s of statements)rows.push(await s.run());sql.exec('COMMIT');return rows}catch(error){sql.exec('ROLLBACK');throw error}}}
 return {sql,db}
}
function raw75():AcademyTournament{
 const run=createTournament('exam',1592478308,4),plain=Object.fromEntries(tournamentRoster(4).map(id=>[id,enemyDefaults('exam')])),plainFp=Object.fromEntries(Object.entries(plain).map(([id,p])=>[id,tuningFingerprint(p)])) as any
 run.rulesVersion=R5;run.status='failed';run.error=RESET;run.completed=75
 run.policies=Object.fromEntries(tournamentRoster(4).map(id=>[id,{...enemyDefaults('exam'),...(id==='player'?{}:{tacticalPlans:[defaultTactic(id as any,'battalion')]})}])) as any
 const raw=(p:any)=>tuningFingerprint(p).replace(/\|tactics-sha256:[0-9a-f]{64}/,'|tactics:'+JSON.stringify(p.tacticalPlans))
 run.policyFingerprints=Object.fromEntries(Object.entries(run.policies!).map(([id,p])=>[id,raw(p)])) as any
 const fixtures=tournamentFixtures(run.seedOffset,4)
 run.results=fixtures.slice(0,75).map(fixture=>({fixture,seconds:100,winner:'blue',matchRules:'objective-v1',endReason:'captured',blue:metric(true),red:metric(false),policyFingerprints:{[fixture.blue]:fixture.index<6?plainFp[fixture.blue]:run.policyFingerprints![fixture.blue],[fixture.red]:fixture.index<6?plainFp[fixture.red]:run.policyFingerprints![fixture.red]}}))
 for(const [index,side,skill,variant] of [[12,'red','skill-01',3],[19,'red','skill-01',3],[27,'blue','skill-13',1],[29,'red','skill-01',3],[38,'blue','skill-01',3],[38,'red','skill-13',1],[43,'blue','skill-13',1],[49,'red','skill-01',3],[61,'blue','skill-13',1]] as const){const bout=run.results[index];bout.policyFingerprints![bout.fixture[side]]+=`|skills:${JSON.stringify([[skill,variant]])}`}
 run.checkpoint=startTournamentBout(fixtures[75],run.policies!,'exam');run.checkpoint.rulesVersion=R10;run.checkpoint.ticks=8400;run.checkpoint.game.tick=8400;run.checkpoint.game.time=420
 for(const side of ['blue','red'] as const)run.checkpoint.policyFingerprints[side]=raw(run.checkpoint.policies[side])
 // Production has already persisted the initial replay frame separately.
 run.checkpoint.visual!.frames=[];run.checkpoint.visual!.orders=[]
 run.checkpoint.integrity=checkpointIntegrity(run.checkpoint)
 run.combatContinuation={fromRulesVersion:R5,toRulesVersion:R6,completed:3,policyFingerprints:structuredClone(plainFp)}
 run.combatContinuationExtensions=[[R6,R7,3],[R7,R8,3],[R8,R9,3],[R9,R10,6]].map(([from,to,n])=>({fromRulesVersion:String(from),toRulesVersion:String(to),completed:Number(n),policyFingerprints:structuredClone(plainFp)}))
 return run
}
function retainedAccount():AcademyState{
 const state=emptyAcademy(),base=enemyDefaults('exam'),richMetric={...metric(false),task:{kind:'rear',mode:'brigade',objective:'Прикрыть тыл и сохранить орудие',seconds:60,gunMoves:1,successfulEvasions:1,incomingShells:2,breachSeconds:1,enemyLosses:2,forwardTroops:30,observedCells:23,skill:{score:70,opportunity:true,fulfilled:false,facts:Object.fromEntries(Array.from({length:24},(_,i)=>[`observed-control-${i}`,i])),checks:Array.from({length:6},(_,i)=>({label:`Проверка ${i}: подразделение отозвано для перехвата обнаруженной угрозы`,met:i%2===0}))}}}
 const proof:any={rulesVersion:ACADEMY_RULES,suiteVersion:4,pairs:20,training:{before:richMetric,after:richMetric},holdout:{before:richMetric,after:richMetric},accepted:false,improvement:0,reason:'Изменение не прошло контроль, прежнее поведение сохранено.',durationMs:1200,seeds:Array.from({length:20},(_,i)=>100+i),regression:{}}
 state.lessons=Array.from({length:53},(_,i)=>({id:`material-${i}`,kind:'rear',summary:'Материал о прикрытии тыла, возврате резерва и проверке сохранности орудия. '.repeat(24),source:{type:'exercise',id:`source-${i}`,commander:'enemy:1'},evidenceIds:[`evidence-${i}`],at:i,status:'candidate',rulesVersion:ACADEMY_RULES,verifiedBy:[]}))
 state.jobs=Array.from({length:104},(_,i)=>({id:`active-${i}`,commander:'enemy:1',difficulty:'exam',lessonId:`material-${i%53}`,state:'pending',at:i,leaseUntil:0}))
 // Model the current 36 retained newest rejections: these used to be exempt
 // from compaction even though they are completed proof, not active work.
 for(let prior=0;prior<53;prior++){
  proof.regression[`skill-${String(prior+1).padStart(2,'0')}`]={pairs:4,before:richMetric,after:richMetric,safe:true}
  for(const officer of Object.values(state.commanders))officer.rejected=Array.from({length:2},(_,i)=>({lessonId:`rejected-${officer.id}-${i}`,at:i,reason:proof.reason,verification:structuredClone(proof)}))
  if(size(state)>=1_180_000)break
 }
 state.commanders['friendly:0'].versions.exam=[{version:1,at:1,lessonIds:[],rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(base),patch:{recon:90},verification:{...structuredClone(proof),accepted:true}},{version:2,at:2,revokedAt:3,lessonIds:[],rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(base),patch:{recon:95},verification:{...structuredClone(proof),accepted:true}}]
 return state
}

test('near-production recovery fits the unchanged cap and archives newest rejected proofs without touching accepted policies or the 420-second match',async t=>{
 const f=database();t.after(()=>f.sql.close())
 const old=raw75(),original=JSON.stringify(old),archiveId=`tournaments:${old.id}`
 assert.ok(size(old)>450_000&&size(old)<750_000,`historical season bytes: ${size(old)}`)
 f.sql.prepare('INSERT INTO academy_history(uid,kind,id,created_at,archived_at,payload) VALUES(?,?,?,?,?,?)').run('owner','job',archiveId,NOW-1000,NOW,original)
 const state=retainedAccount(),replacement=createTournament('exam',77,4);replacement.startedAt=NOW;state.tournaments=[replacement]
 const liveBytes=size(state),rejectedBytes=size(Object.values(state.commanders).flatMap(officer=>officer.rejected))
 assert.ok(size(state)>1_150_000&&size(state)<1_400_000,`live bytes: ${size(state)}`)
 const protectedVersions=structuredClone(state.commanders['friendly:0'].versions),pending=structuredClone(state.jobs),before=structuredClone(state)
 assert.equal(await recoverArchivedTournament(f.db,'owner',state,NOW+1),true)
 const restoredBytes=size(state)
 const restored=state.tournaments!.find(run=>run.id===old.id)!,certificate=restored.combatContinuationExtensions!.at(-1)!
 assert.equal(tournamentRulesCompatible(restored),true)
 assert.equal((certificate as any).fingerprintEncoding,'sha256-v1');assert.ok(size(certificate)<20_000,`certificate bytes: ${size(certificate)}`)
 const saved=await archiveAcademyState(f.db,'owner',state,NOW+2)
 assert.ok(size(saved)<ACADEMY_ACCOUNT_BYTES*.83,`saved bytes: ${size(saved)}`)
 await hydrateTournamentEvidence(f.db,'owner',saved)
 const continued=saved.tournaments!.find(run=>run.id===old.id)!
 assert.deepEqual(saved.commanders['friendly:0'].versions,protectedVersions);assert.deepEqual(saved.jobs,pending)
 assert.deepEqual(continued.results.map(({evidenceRef,...bout})=>bout),old.results);assert.deepEqual(continued.checkpoint,old.checkpoint)
 assert.equal(continued.completed,75);assert.equal(continued.checkpoint!.game.time,420);assert.equal(continued.status,'running')
 assert.equal(f.sql.prepare('SELECT payload FROM academy_history WHERE uid=? AND id=?').get('owner',archiveId)!.payload,original)
 const archived=(await readAcademyHistory(f.db,'owner',{kind:'rejection',limit:100})).entries
 assert.ok(archived.length>0,'newest rejection proofs must no longer pin the live account at its cap')
 for(const entry of archived){const record=entry.payload as any;assert.deepEqual(record.verification,before.commanders[record.commander].rejected.find(r=>r.lessonId===record.lessonId)!.verification)}
 for(const [id,officer] of Object.entries(saved.commanders))assert.equal(officer.rejected.length,before.commanders[id].rejected.length)
 const advanced=advanceTournament(continued,continued.policies!,1,100,20)
 assert.equal(advanced.status,'running',advanced.error);assert.equal(advanced.completed,75);assert.ok(advanced.checkpoint!.game.time>420)
 saved.tournaments![saved.tournaments!.findIndex(run=>run.id===old.id)]=advanced
 const afterStep=await archiveAcademyState(f.db,'owner',saved,NOW+3)
 assert.ok(size(afterStep)<ACADEMY_ACCOUNT_BYTES)
 await hydrateTournamentEvidence(f.db,'owner',afterStep)
 const resumed=afterStep.tournaments!.find(run=>run.id===old.id)!
 assert.equal(resumed.checkpoint!.game.time,advanced.checkpoint!.game.time)
 assert.deepEqual(resumed.results.map(({evidenceRef,...bout})=>bout),old.results)
 assert.equal(f.sql.prepare('SELECT payload FROM academy_history WHERE uid=? AND id=?').get('owner',archiveId)!.payload,original)
 t.diagnostic(JSON.stringify({liveBytes,rejectedBytes,seasonBytes:size(old),restoredBytes,certificateBytes:size(certificate),savedBytes:size(saved),secondSaveBytes:size(afterStep)}))
})
