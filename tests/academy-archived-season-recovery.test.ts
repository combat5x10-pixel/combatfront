import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {emptyAcademy,tuningFingerprint,ACADEMY_RULES} from '../src/game/academy/domain'
import {enemyDefaults} from '../src/core/enemy-ai'
import {defaultTactic} from '../src/game/tactics/domain'
import {createTournament,tournamentRoster,tournamentFixtures,startTournamentBout,checkpointIntegrity,continueUnlearnedTournament,advanceTournament,type AcademyTournament} from '../src/game/academy/benchmarks'
import {recoverArchivedTournament} from '../server/academy'
import {PREVIOUS_ACADEMY_COMBAT_RULES as R5,PREVIOUS_ACADEMY_LEARNING_RULES as R6,PREVIOUS_UNLIMITED_RULES as R7,PREVIOUS_FINITE_RESERVE_RULES as R8,PREVIOUS_SCOUTING_RULES as R9,PREVIOUS_TACTICAL_RULES as R10,tournamentRulesCompatible} from '../src/game/academy/tournament-compatibility'
const NOW=1800000000000,RESET='Правила поведения изменились. Сыгранные матчи сохранены отдельным сезоном; новый чемпионат начинается с равных условий.'
const metric=(won:boolean)=>({score:won?70:20,losses:2,gunHp:won?9:0,actions:3,errors:0,won:Number(won),defeats:Number(!won),gunLost:Number(!won),scenarios:1})
function saved75():AcademyTournament{
 const run=createTournament('exam',1592478308,4),plain=Object.fromEntries(tournamentRoster(4).map(id=>[id,enemyDefaults('exam')])),plainFp=Object.fromEntries(Object.entries(plain).map(([id,p])=>[id,tuningFingerprint(p)])) as any
 run.rulesVersion=R5;run.status='failed';run.error=RESET;run.completed=75
 const fixtures=tournamentFixtures(run.seedOffset,4)
 run.results=fixtures.slice(0,75).map(fixture=>({fixture,seconds:100,winner:'blue',matchRules:'objective-v1',endReason:'captured',blue:metric(true),red:metric(false),policyFingerprints:{[fixture.blue]:plainFp[fixture.blue],[fixture.red]:plainFp[fixture.red]}}))
 for(const [index,side,skill,variant] of [[12,'red','skill-01',3],[19,'red','skill-01',3],[27,'blue','skill-13',1],[29,'red','skill-01',3],[38,'blue','skill-01',3],[38,'red','skill-13',1],[43,'blue','skill-13',1],[49,'red','skill-01',3],[61,'blue','skill-13',1]] as const){const b=run.results[index];b.policyFingerprints![b.fixture[side]]=tuningFingerprint({...enemyDefaults('exam'),academySkills:{[skill]:variant}})}
 run.policies=Object.fromEntries(tournamentRoster(4).map(id=>[id,{...enemyDefaults('exam'),...(id==='player'?{}:{tacticalPlans:[defaultTactic(id as any,'battalion')]})}])) as any
 const raw=(p:any)=>tuningFingerprint(p).replace(/\|tactics-sha256:[0-9a-f]{64}/,'|tactics:'+JSON.stringify(p.tacticalPlans))
 run.policyFingerprints=Object.fromEntries(Object.entries(run.policies!).map(([id,p])=>[id,raw(p)])) as any
 run.checkpoint=startTournamentBout(fixtures[75],run.policies!,'exam');run.checkpoint.rulesVersion=R10;run.checkpoint.ticks=8400;run.checkpoint.game.tick=8400;run.checkpoint.game.time=420
 for(const side of ['blue','red'] as const)run.checkpoint.policyFingerprints[side]=raw(run.checkpoint.policies[side])
 run.checkpoint.integrity=checkpointIntegrity(run.checkpoint)
 run.combatContinuation={fromRulesVersion:R5,toRulesVersion:R6,completed:3,policyFingerprints:structuredClone(plainFp)}
 run.combatContinuationExtensions=[[R6,R7,3],[R7,R8,3],[R8,R9,3],[R9,R10,6]].map(([from,to,n])=>({fromRulesVersion:String(from),toRulesVersion:String(to),completed:Number(n),policyFingerprints:structuredClone(plainFp)}))
 return run
}
test('75-match policy10 suffix with nine historical learned identities extends without rewriting any result or frozen second',()=>{
 const run=saved75(),before=structuredClone(run)
 assert.equal(continueUnlearnedTournament(run),true);assert.equal(tournamentRulesCompatible(run),true)
 assert.deepEqual(run.results,before.results);assert.deepEqual(run.checkpoint,before.checkpoint);assert.deepEqual(run.combatContinuation,before.combatContinuation)
 assert.deepEqual(run.combatContinuationExtensions!.slice(0,-1),before.combatContinuationExtensions)
 assert.equal(run.combatContinuationExtensions!.at(-1)!.frozenLearnedResults,true)
 assert.equal(run.combatContinuationExtensions!.at(-1)!.fingerprintEncoding,'sha256-v1')
 assert.ok(JSON.stringify(run.combatContinuationExtensions!.at(-1)).length<15000,'certificate stores fixed-size exact digests, not 75 copies of raw tactical programs')
 const changed=structuredClone(run);changed.results[12].policyFingerprints![changed.results[12].fixture.red]=changed.results[12].policyFingerprints![changed.results[12].fixture.red].replace(/aggression:(\d+)/,(_all,n)=>'aggression:'+(Number(n)===90?91:90));assert.equal(tournamentRulesCompatible(changed),false,'even a valid later numeric value cannot replace the exact saved fingerprint')
 const malformed=structuredClone(run);malformed.combatContinuationExtensions!.at(-1)!.resultPolicyFingerprints![12][0]='sha256:ABC';assert.equal(tournamentRulesCompatible(malformed),false)
 run.status='running';delete run.error
 const resumed=advanceTournament(run,run.policies!,1,100,20)
 assert.equal(resumed.status,'running',resumed.error);assert.equal(resumed.completed,75);assert.ok(resumed.checkpoint!.game.time>420)
 for(const bad of ['skill-99','skill-01']){const corrupted=saved75(),b=corrupted.results[12];b.policyFingerprints![b.fixture.red]=tuningFingerprint({...enemyDefaults('exam'),academySkills:{[bad]:bad==='skill-99'?1:9} as any});assert.equal(continueUnlearnedTournament(corrupted),false)}
 const badPrefix=saved75(),b=badPrefix.results[1];b.policyFingerprints![b.fixture.red]=tuningFingerprint({...enemyDefaults('exam'),academySkills:{'skill-01':3}});assert.equal(continueUnlearnedTournament(badPrefix),false,'original certified prefix is still exact and strict')
})
test('same-transaction archived predecessor restores only an untouched replacement and preserves immutable archival identity',async t=>{
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());sql.exec(readFileSync('drizzle/0013_academy.sql','utf8'))
 const statement=(query:string,args:any[]=[]):any=>({bind:(...values:any[])=>statement(query,values),async all(){return {results:sql.prepare(query).all(...args)}}})
 const db={prepare:statement},old=saved75(),original=JSON.stringify(old),id=`tournaments:${old.id}`
 sql.prepare('INSERT INTO academy_history(uid,kind,id,created_at,archived_at,payload) VALUES(?,?,?,?,?,?)').run('owner','job',id,NOW-1000,NOW,original)
 const state=emptyAcademy(),replacement=createTournament('exam',77,4);replacement.startedAt=NOW;state.tournaments=[replacement]
 assert.equal(await recoverArchivedTournament(db,'owner',state,NOW+1),true)
 const resumed=state.tournaments![0]
 assert.equal(resumed.id,old.id);assert.equal(resumed.completed,75);assert.equal(resumed.status,'running');assert.deepEqual(resumed.results,old.results);assert.deepEqual(resumed.checkpoint,old.checkpoint)
 assert.equal(replacement.status,'archived');assert.equal(replacement.previousSeasonId,old.id);assert.ok(resumed.archiveSnapshotId?.startsWith(id+':continuation:'))
 assert.equal(sql.prepare('SELECT payload FROM academy_history WHERE uid=? AND id=?').get('owner',id)!.payload,original)
 assert.equal(await recoverArchivedTournament(db,'owner',state,NOW+2),false)
 for(const alter of [(s:any)=>s.tournaments[0].startedAt++, (s:any)=>s.tournaments[0].playerSessionId='human-started', (s:any)=>s.evaluationLeaseUntil=NOW+1000]){const blocked=emptyAcademy(),next=createTournament('exam',78,4);next.startedAt=NOW;blocked.tournaments=[next];alter(blocked);const before=structuredClone(blocked);assert.equal(await recoverArchivedTournament(db,'owner',blocked,NOW+1),false);assert.deepEqual(blocked,before)}
 assert.equal(ACADEMY_RULES.endsWith('policy:12'),true)
})
