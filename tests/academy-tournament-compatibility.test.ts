import test from 'node:test'
import assert from 'node:assert/strict'
import {ACADEMY_RULES,emptyAcademy,tuningFingerprint,currentBehavior,type TrialMetric} from '../src/game/academy/domain'
import {enemyDefaults,type EnemyTuning} from '../src/core/enemy-ai'
import {advanceTournament,advanceTournamentBout,checkpointIntegrity,continueUnlearnedTournament,createTournament,startTournamentBout,tournamentBoutResult,tournamentFixtures,tournamentRoster,validateTournamentCheckpoint,type AcademyTournament,type TournamentParticipantId} from '../src/game/academy/benchmarks'
import {PREVIOUS_ACADEMY_COMBAT_RULES,PREVIOUS_ACADEMY_LEARNING_RULES,PREVIOUS_FINITE_RESERVE_RULES,tournamentRulesCompatible,preferredTournament,tournamentCompatibilityDiagnostics} from '../src/game/academy/tournament-compatibility'
import {migrateTournamentCompatibility} from '../server/academy'
import {createPlayerChampionship,createPlayerLesson,verifyPlayerSlice} from '../src/game/academy/player-runtime'

const NOW=100000,RESET='Правила поведения изменились. Сыгранные матчи сохранены отдельным сезоном; новый чемпионат начинается с равных условий.'
const profiles=()=>Object.fromEntries(tournamentRoster(4).map(id=>[id,enemyDefaults('exam')])) as Record<TournamentParticipantId,EnemyTuning>
const metric=(won:boolean):TrialMetric=>({score:won?70:20,losses:2,gunHp:won?9:0,actions:3,errors:0,won:Number(won),defeats:Number(!won),gunLost:Number(!won),scenarios:1})
function legacy():AcademyTournament{
 const run=createTournament('exam',99,4);run.rulesVersion=PREVIOUS_ACADEMY_COMBAT_RULES;run.status='running';run.policies=profiles();run.policyFingerprints=Object.fromEntries(Object.entries(run.policies).map(([id,p])=>[id,tuningFingerprint(p)])) as Record<TournamentParticipantId,string>
 run.results=tournamentFixtures(99,4).slice(0,3).map(fixture=>({fixture,seconds:100,winner:'blue',matchRules:'objective-v1',endReason:'captured',blue:metric(true),red:metric(false),policyFingerprints:{[fixture.blue]:run.policyFingerprints![fixture.blue],[fixture.red]:run.policyFingerprints![fixture.red]}}));run.completed=3
 run.checkpoint=startTournamentBout(tournamentFixtures(99,4)[3],run.policies,'exam');run.checkpoint.rulesVersion=PREVIOUS_ACADEMY_COMBAT_RULES;run.checkpoint.integrity=checkpointIntegrity(run.checkpoint)
 return run
}
test('exact plain-controller bridge certifies the old evidence without rewriting any original or teaching proof',()=>{
 const run=legacy(),before=structuredClone(run)
 assert.equal(tournamentRulesCompatible(run),false);assert.equal(continueUnlearnedTournament(run),true);assert.equal(tournamentRulesCompatible(run),true)
 const {combatContinuation,...original}=run;assert.deepEqual(original,before);assert.equal(combatContinuation!.completed,3)
 assert.equal(currentBehavior([{version:1,at:1,lessonIds:['old'],baseline:'base',patch:{recon:90},rulesVersion:PREVIOUS_ACADEMY_COMBAT_RULES,verification:{accepted:true,rulesVersion:PREVIOUS_ACADEMY_COMBAT_RULES} as any}]),undefined)
 const resumed=advanceTournament(JSON.parse(JSON.stringify(run)),profiles(),1,20)
 assert.equal(resumed.status,'running',resumed.error);assert.equal(resumed.rulesVersion,PREVIOUS_ACADEMY_COMBAT_RULES);assert.deepEqual(resumed.results,before.results);assert.ok(resumed.checkpoint!.ticks>0);assert.equal(resumed.checkpoint!.rulesVersion,PREVIOUS_ACADEMY_COMBAT_RULES)
 assert.deepEqual(run.checkpoint,before.checkpoint,'advancing uses a copy of the frozen checkpoint')
})
test('bridge rejects learned policies, unproved prior fingerprints, different releases and damaged checkpoints',()=>{
 const mutations:Array<(run:AcademyTournament)=>void>=[
  run=>{run.rulesVersion='rules:12:terrain:2:logistics:1:artillery:1:academy:5:policy:5'},
  run=>{run.policies!['friendly:0'].academySkills={'skill-01':1};run.policyFingerprints!['friendly:0']=tuningFingerprint(run.policies!['friendly:0'])},
  run=>{delete run.results[0].policyFingerprints},
  run=>{run.results[0].policyFingerprints![run.results[0].fixture.blue]='unproved'},
  run=>{run.checkpoint!.game.blueArt.hp=1},
  run=>{delete (run.checkpoint as any).policyFingerprints},
  run=>{run.checkpoint!.policies.blue.academySkills={'skill-01':1};run.checkpoint!.bots.blue.tuning={...run.checkpoint!.policies.blue};run.checkpoint!.policyFingerprints.blue=tuningFingerprint(run.checkpoint!.policies.blue);run.checkpoint!.integrity=checkpointIntegrity(run.checkpoint!)},
 ]
 for(const mutate of mutations){const run=legacy();mutate(run);const before=structuredClone(run);assert.equal(continueUnlearnedTournament(run),false);assert.deepEqual(run,before)}
})
test('old plain checkpoint has the exact same resumed engine behavior and still rejects corruption',()=>{
 const current=startTournamentBout(tournamentFixtures(99,4)[3],profiles(),'exam'),old=structuredClone(current);old.rulesVersion=PREVIOUS_ACADEMY_COMBAT_RULES;old.integrity=checkpointIntegrity(old)
 const a=advanceTournamentBout(current,80),b=advanceTournamentBout(old,80),{rulesVersion:ar,integrity:ai,...acp}=a.checkpoint,{rulesVersion:br,integrity:bi,...bcp}=b.checkpoint
 assert.deepEqual(acp,bcp);assert.equal(br,PREVIOUS_ACADEMY_COMBAT_RULES);assert.equal(ar,ACADEMY_RULES);assert.notEqual(ai,bi)
 const half=advanceTournamentBout(old,40),resumed=advanceTournamentBout(JSON.parse(JSON.stringify(half.checkpoint)),40);assert.deepEqual(resumed,b)
 const corrupt=structuredClone(old);corrupt.bots.blue.lastAction++;assert.throws(()=>validateTournamentCheckpoint(corrupt),/повреждён/)
 const terminal=structuredClone(old);terminal.game.phase='ended';terminal.game.winner='blue';terminal.game.endReason='captured';terminal.game.redArt.hp=0
 assert.equal(tournamentBoutResult(terminal)!.rulesVersion,PREVIOUS_ACADEMY_COMBAT_RULES,'a resumed old bout retains its own frozen rules stamp')
})
test('certified old prefix permits genuinely new current matches and learned future policies',()=>{
 const run=legacy();assert.equal(continueUnlearnedTournament(run),true);delete run.checkpoint
 const nextProfiles=profiles();for(const policy of Object.values(nextProfiles))policy.academySkills={'skill-01':1}
 const next=advanceTournament(run,nextProfiles,1,1)
 assert.equal(next.status,'running',next.error);assert.equal(next.checkpoint!.rulesVersion,ACADEMY_RULES);assert.equal(tournamentRulesCompatible(next),true);assert.deepEqual(next.results,run.results)
})
test('migration restores 3/380 over an untouched empty player-waiting replacement and is idempotent',()=>{
 const state=emptyAcademy(),old=legacy(),replacement=createTournament('exam',100,4);old.status='failed';old.error=RESET;state.tournaments=[old,replacement]
 const evidence=JSON.stringify({results:old.results,checkpoint:old.checkpoint,policies:old.policies,jobs:state.jobs,commanders:state.commanders})
 assert.equal(tournamentFixtures(replacement.seedOffset,4)[0].red,'player','waiting for a first human fixture is not a started game')
 assert.equal(migrateTournamentCompatibility(state,NOW),true);assert.equal(old.status,'running');assert.equal(replacement.status,'archived');assert.equal(preferredTournament(state.tournaments)?.id,old.id)
 assert.equal(JSON.stringify({results:old.results,checkpoint:old.checkpoint,policies:old.policies,jobs:state.jobs,commanders:state.commanders}),evidence)
 assert.equal(migrateTournamentCompatibility(state,NOW+1),false);assert.equal(state.tournaments.length,2)
})
test('recovery never replaces a nonempty, human-started, leased or otherwise unrelated season',()=>{
 const mutations:Array<(state:ReturnType<typeof emptyAcademy>,next:AcademyTournament,old:AcademyTournament)=>void>=[
  (_s,next)=>{next.completed=1;next.results=[legacy().results[0]]},
  (_s,next)=>{next.playerSessionId='started'},
  (s,next)=>{s.playerGames=[createPlayerChampionship('started',next.id,tournamentFixtures(next.seedOffset,4)[0],enemyDefaults('exam'),NOW)]},
  (_s,next)=>{next.activeMatch={index:0,startedAt:NOW,leaseUntil:NOW+1}},
  (s)=>{s.evaluationLeaseUntil=NOW+1},
  (_s,_next,old)=>{old.error='Actual engine error'},
  (s,next)=>{const played=createTournament('exam',101,4);played.status='done';played.completed=1;played.results=[legacy().results[0]];s.tournaments!.splice(s.tournaments!.indexOf(next),0,played)},
 ]
 for(const mutate of mutations){const state=emptyAcademy(),old=legacy(),next=createTournament('exam',100,4);old.status='failed';old.error=RESET;state.tournaments=[old,next];mutate(state,next,old);const before=structuredClone(state);assert.equal(migrateTournamentCompatibility(state,NOW),false);assert.deepEqual(state,before)}
})
test('old human championship resumes frozen state with hash validation, while old lessons remain rejected',()=>{
 const run=createPlayerChampionship('player','season',tournamentFixtures(99,4)[0],enemyDefaults('exam'),NOW)
 run.rulesVersion=PREVIOUS_ACADEMY_COMBAT_RULES;run.runtime!.battle!.rulesVersion=PREVIOUS_ACADEMY_COMBAT_RULES;run.runtime!.battle!.integrity=checkpointIntegrity(run.runtime!.battle!)
 verifyPlayerSlice(run,[],10,1000);assert.equal(run.runtime!.battle!.ticks,10);assert.equal(run.rulesVersion,PREVIOUS_ACADEMY_COMBAT_RULES)
 const corrupt=structuredClone(run);corrupt.runtime!.battle!.game.redArt.hp=1;assert.throws(()=>verifyPlayerSlice(corrupt,[],20,1000),/повреждён/)
 const lesson=createPlayerLesson('lesson','rear',99,'enemy:4',enemyDefaults('exam'),NOW);lesson.rulesVersion=PREVIOUS_ACADEMY_COMBAT_RULES;assert.throws(()=>verifyPlayerSlice(lesson,[],1,1000),/Правила изменились/)
})
test('a preserved legacy human session is certified only with its exact valid unlearned battle',()=>{
 const state=emptyAcademy(),run=legacy();run.completed=0;run.results=[];delete run.checkpoint
 const player=createPlayerChampionship('player',run.id,tournamentFixtures(run.seedOffset,4)[0],enemyDefaults('exam'),NOW)
 player.rulesVersion=PREVIOUS_ACADEMY_COMBAT_RULES;player.runtime!.battle!.rulesVersion=PREVIOUS_ACADEMY_COMBAT_RULES;player.runtime!.battle!.integrity=checkpointIntegrity(player.runtime!.battle!);run.playerSessionId=player.id;state.playerGames=[player];state.tournaments=[run]
 const corrupted=structuredClone(state);corrupted.playerGames![0].runtime!.battle!.game.blueArt.hp=1;assert.equal(migrateTournamentCompatibility(corrupted,NOW),false)
 const learned=structuredClone(state),battle=learned.playerGames![0].runtime!.battle!;battle.policies.blue.academySkills={'skill-01':1};battle.bots.blue.tuning=structuredClone(battle.policies.blue);battle.policyFingerprints.blue=tuningFingerprint(battle.policies.blue);battle.integrity=checkpointIntegrity(battle);assert.equal(migrateTournamentCompatibility(learned,NOW),false)
 const before=JSON.stringify(player);assert.equal(migrateTournamentCompatibility(state,NOW),true);assert.equal(JSON.stringify(player),before)
})
test('the v107 certificate extends to current rules without replacing the original certificate or v105 checkpoint',()=>{
 const state=emptyAcademy(),run=legacy();run.combatContinuation={fromRulesVersion:PREVIOUS_ACADEMY_COMBAT_RULES,toRulesVersion:PREVIOUS_ACADEMY_LEARNING_RULES,completed:run.completed,policyFingerprints:structuredClone(run.policyFingerprints!)};state.tournaments=[run]
 const before=structuredClone(run),evidence=JSON.stringify({results:run.results,checkpoint:run.checkpoint,policies:run.policies,originalCertificate:run.combatContinuation})
 assert.equal(tournamentRulesCompatible(run),false);assert.equal(migrateTournamentCompatibility(state,NOW),true);assert.equal(tournamentRulesCompatible(run),true)
 assert.equal(run.combatContinuationExtensions!.length,1);assert.equal(run.combatContinuationExtensions![0].fromRulesVersion,PREVIOUS_ACADEMY_LEARNING_RULES);assert.equal(run.combatContinuationExtensions![0].toRulesVersion,ACADEMY_RULES)
 assert.equal(JSON.stringify({results:run.results,checkpoint:run.checkpoint,policies:run.policies,originalCertificate:run.combatContinuation}),evidence)
 assert.equal(migrateTournamentCompatibility(state,NOW+1),false);assert.equal(run.combatContinuationExtensions!.length,1)
 const resumed=advanceTournament(run,profiles(),1,1);assert.equal(resumed.status,'running',resumed.error);assert.equal(resumed.checkpoint!.rulesVersion,PREVIOUS_ACADEMY_COMBAT_RULES);assert.deepEqual(resumed.results,before.results);assert.deepEqual(resumed.combatContinuation,before.combatContinuation)
})
test('plain v106 matches and checkpoints remain compatible while changed learned policies cannot inherit a certificate',()=>{
 const run=legacy();run.rulesVersion=PREVIOUS_ACADEMY_LEARNING_RULES;run.checkpoint!.rulesVersion=PREVIOUS_ACADEMY_LEARNING_RULES;run.checkpoint!.integrity=checkpointIntegrity(run.checkpoint!)
 for(const bout of run.results)bout.rulesVersion=PREVIOUS_ACADEMY_LEARNING_RULES
 // Fingerprints preserve a legitimate owner's earlier plain settings change.
 run.results[0].policyFingerprints![run.results[0].fixture.blue]=tuningFingerprint({...enemyDefaults('exam'),recon:55})
 const before=JSON.stringify({results:run.results,checkpoint:run.checkpoint});assert.equal(continueUnlearnedTournament(run),true);assert.equal(tournamentRulesCompatible(run),true);assert.equal(JSON.stringify({results:run.results,checkpoint:run.checkpoint}),before)
 const learned=legacy();learned.combatContinuation={fromRulesVersion:PREVIOUS_ACADEMY_COMBAT_RULES,toRulesVersion:PREVIOUS_ACADEMY_LEARNING_RULES,completed:3,policyFingerprints:structuredClone(learned.policyFingerprints!)}
 learned.policies!['friendly:0'].academySkills={'skill-13':1};learned.policyFingerprints!['friendly:0']=tuningFingerprint(learned.policies!['friendly:0']);const original=structuredClone(learned);assert.equal(continueUnlearnedTournament(learned),false);assert.deepEqual(learned,original)
 const broken=legacy();broken.combatContinuation={...original.combatContinuation!,toRulesVersion:'unsupported'};assert.equal(continueUnlearnedTournament(broken),false)
})

test('finite-reserve 160-minute match continues after controller repair without rewriting reserves, history or proof',()=>{
 const state=emptyAcademy(),run=legacy(),cp=run.checkpoint!
 run.rulesVersion=PREVIOUS_FINITE_RESERVE_RULES;cp.rulesVersion=PREVIOUS_FINITE_RESERVE_RULES
 cp.game.time=9600;cp.game.gameTime=9600;cp.game.tick=cp.ticks=192000;cp.game.battleBudget!.used={blue:300,red:300};cp.integrity=checkpointIntegrity(cp)
 for(const bout of run.results)bout.rulesVersion=PREVIOUS_FINITE_RESERVE_RULES
 state.tournaments=[run];const evidence=JSON.stringify({results:run.results,checkpoint:run.checkpoint,policies:run.policies})
 assert.equal(migrateTournamentCompatibility(state,NOW),true);assert.equal(tournamentRulesCompatible(run),true)
 assert.equal(run.combatContinuation!.fromRulesVersion,PREVIOUS_FINITE_RESERVE_RULES);assert.equal(run.combatContinuation!.toRulesVersion,ACADEMY_RULES)
 assert.equal(JSON.stringify({results:run.results,checkpoint:run.checkpoint,policies:run.policies}),evidence);assert.equal(state.tournaments.length,1)
 assert.equal(currentBehavior([{version:1,at:1,lessonIds:['old'],baseline:'base',patch:{recon:90},rulesVersion:PREVIOUS_FINITE_RESERVE_RULES,verification:{accepted:true,rulesVersion:PREVIOUS_FINITE_RESERVE_RULES} as any}]),undefined)
 assert.equal(migrateTournamentCompatibility(state,NOW+1),false)
})
test('existing multi-release continuation extends from finite-reserve rules without dropping its original certificates',()=>{
 const state=emptyAcademy(),run=legacy()
 run.combatContinuation={fromRulesVersion:PREVIOUS_ACADEMY_COMBAT_RULES,toRulesVersion:PREVIOUS_ACADEMY_LEARNING_RULES,completed:3,policyFingerprints:structuredClone(run.policyFingerprints!)}
 run.combatContinuationExtensions=[{fromRulesVersion:PREVIOUS_ACADEMY_LEARNING_RULES,toRulesVersion:PREVIOUS_FINITE_RESERVE_RULES,completed:3,policyFingerprints:structuredClone(run.policyFingerprints!)}]
 const certificate=JSON.stringify([run.combatContinuation,...run.combatContinuationExtensions]);state.tournaments=[run]
 assert.equal(migrateTournamentCompatibility(state,NOW),true);assert.equal(run.combatContinuationExtensions.length,2)
 assert.equal(JSON.stringify([run.combatContinuation,run.combatContinuationExtensions[0]]),certificate)
 assert.equal(run.combatContinuationExtensions[1].fromRulesVersion,PREVIOUS_FINITE_RESERVE_RULES);assert.equal(run.combatContinuationExtensions[1].toRulesVersion,ACADEMY_RULES)
 assert.equal(tournamentRulesCompatible(run),true)
})


test('read-only compatibility diagnostics identify the failing gate without changing preserved evidence',()=>{
 const run=legacy(),before=structuredClone(run)
 assert.equal(tournamentCompatibilityDiagnostics(run).reason,'ready_to_validate_evidence');assert.deepEqual(run,before)
 const malformed=structuredClone(run);malformed.results[0].policyFingerprints![malformed.results[0].fixture.blue]='partial-fingerprint'
 const d=tournamentCompatibilityDiagnostics(malformed)
 assert.equal(d.reason,'incompatible_result_fingerprint');assert.equal(d.invalidResultCount,1);assert.equal(d.invalidResults[0].length,19)
 assert.ok(JSON.stringify(d).length<6000)
 const missing=structuredClone(run);delete missing.policies
 assert.equal(tournamentCompatibilityDiagnostics(missing).reason,'missing_frozen_policies')
})

test('SHA-addressed compact legacy summaries preserve continuation and reject a changed policy identity',async()=>{
 const {compactTournamentEvidence,hydrateTournamentEvidence}=await import('../server/academy-tournament-history')
 const season=legacy();assert.equal(continueUnlearnedTournament(season),true)
 for(const bout of season.results)bout.tacticalExecution={opaque:'x'.repeat(3000)} as any
 const state=emptyAcademy();state.tournaments=[season];const entries:any[]=[];compactTournamentEvidence(state,entries,true)
 assert.ok(season.results.every(b=>b.evidenceRef&&b.evidencePolicies&&!b.policyFingerprints))
 assert.equal(tournamentRulesCompatible(season),true)
 const saved=structuredClone(state)
 const db:any={prepare(){return {bind(){return {async all(){return {results:entries.map(e=>({id:e.id,payload:JSON.stringify(e.payload)}))}}}}}}}
 await hydrateTournamentEvidence(db,'owner',saved)
 assert.ok(saved.tournaments![0].results.every(b=>b.policyFingerprints));assert.equal(tournamentRulesCompatible(saved.tournaments![0]),true)
 await hydrateTournamentEvidence(db,'owner',saved);assert.equal(tournamentRulesCompatible(saved.tournaments![0]),true)
 season.results[0].evidencePolicies!.blue.sha256='sha256:'+'0'.repeat(64)
 assert.equal(tournamentRulesCompatible(season),false)
 await assert.rejects(()=>hydrateTournamentEvidence(db,'owner',state),/архив/)
})
