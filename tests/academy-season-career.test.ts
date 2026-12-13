import test from 'node:test'
import assert from 'node:assert/strict'
import {ACADEMY_RULES,emptyAcademy,tuningFingerprint,type TrialMetric} from '../src/game/academy/domain'
import {createTournament,tournamentFixtures,tournamentRoster,continueUnlearnedTournament,type AcademyTournament,type TournamentBout} from '../src/game/academy/benchmarks'
import {academyOpponentRecommendation,bootstrapCareerHistory,commanderCareer} from '../src/game/academy/career'
import {strongestAcademyCommander} from '../src/game/academy/player-runtime'
import {preferredTournament,tournamentRulesCompatible,PREVIOUS_ACADEMY_COMBAT_RULES} from '../src/game/academy/tournament-compatibility'
import {enemyDefaults} from '../src/core/enemy-ai'

const oldRules=PREVIOUS_ACADEMY_COMBAT_RULES
const metric:TrialMetric={score:80,losses:2,gunHp:9,actions:3,errors:0,won:1,defeats:0,gunLost:0,scenarios:1}
function addBout(season:AcademyTournament,rulesVersion?:string):TournamentBout{
 const fixture=tournamentFixtures(season.seedOffset,season.suiteVersion)[season.completed]
 const bout:TournamentBout={fixture,seconds:120,winner:'blue',endReason:'captured',matchRules:'objective-v1',completedAt:season.completed+1,blue:{...metric},red:{...metric,gunHp:0,gunLost:1,won:0,defeats:1},...(rulesVersion?{rulesVersion}:{})}
 season.results.push(bout);season.completed++;return bout
}

test('career preserves old season and old result stamps while recording the execution rules of new bouts',()=>{
 const state=emptyAcademy(),season=createTournament('exam',42,4);season.rulesVersion=oldRules;season.status='running'
 const old=addBout(season),current=addBout(season,ACADEMY_RULES);state.tournaments=[season]
 const originals=JSON.stringify(state.tournaments)
 assert.equal(bootstrapCareerHistory(state),true);assert.equal(bootstrapCareerHistory(state),false)
 assert.equal(state.careerEvents!.find(e=>e.id.endsWith(`:${old.fixture.index}:blue`))!.rulesVersion,oldRules)
 assert.equal(state.careerEvents!.find(e=>e.id.endsWith(`:${current.fixture.index}:blue`))!.rulesVersion,ACADEMY_RULES)
 assert.equal(commanderCareer(state,'friendly:0').tournament,1)
 assert.equal(commanderCareer(state,'friendly:1').tournament,1)
 assert.equal(JSON.stringify(state.tournaments),originals,'reading career must not relabel or replace saved matches')
 assert.equal(state.commanders['friendly:0'].versions.exam?.length??0,0,'matches never become learned versions')
})

test('active season remains selected and its recorded leader survives a newer empty archived season',()=>{
 const state=emptyAcademy(),active=createTournament('exam',42,4),empty=createTournament('exam',43,4)
 active.status='running';addBout(active);empty.status='archived';state.tournaments=[active,empty]
 assert.equal(preferredTournament(state.tournaments)?.id,active.id)
 const strongest=strongestAcademyCommander(state),recommendation=academyOpponentRecommendation(state)
 assert.equal(strongest.id,'friendly:0');assert.match(strongest.label,/побед: 1, боёв: 1/);assert.doesNotMatch(strongest.label,/Elo/)
 assert.equal(recommendation.commander,'friendly:0');assert.equal(recommendation.provisional,false)
 assert.match(recommendation.evidenceLabel,/1 матчей/)
})

test('an empty current season does not erase the leader established by compatible saved matches',()=>{
 const state=emptyAcademy(),completed=createTournament('exam',42,4),next=createTournament('exam',43,4)
 completed.status='archived';addBout(completed);state.tournaments=[completed,next]
 assert.equal(preferredTournament(state.tournaments)?.id,next.id)
 assert.equal(strongestAcademyCommander(state).id,'friendly:0')
 assert.equal(academyOpponentRecommendation(state).commander,'friendly:0')
 assert.equal(academyOpponentRecommendation(state).provisional,false)
})

test('an unapproved historical season remains in career but cannot establish the current strongest opponent',()=>{
 const state=emptyAcademy(),historical=createTournament('exam',42,4);historical.rulesVersion='unknown-old-rules';historical.status='failed';addBout(historical);state.tournaments=[historical]
 assert.equal(bootstrapCareerHistory(state),true)
 assert.equal(commanderCareer(state,'friendly:0').wins,1)
 assert.equal(strongestAcademyCommander(state).id,state.selected)
 assert.equal(academyOpponentRecommendation(state).provisional,true)
})

test('certified unlearned legacy results keep their ranking without relabeling history or claiming lessons',()=>{
 const state=emptyAcademy(),legacy=createTournament('exam',42,4),empty=createTournament('exam',43,4)
 legacy.rulesVersion=oldRules;legacy.status='running';empty.status='archived'
 const policies=Object.fromEntries(tournamentRoster(4).map(id=>[id,enemyDefaults('exam')])) as NonNullable<AcademyTournament['policies']>
 legacy.policies=policies;legacy.policyFingerprints=Object.fromEntries(tournamentRoster(4).map(id=>[id,tuningFingerprint(policies[id])])) as NonNullable<AcademyTournament['policyFingerprints']>
 const bout=addBout(legacy);bout.policyFingerprints={[bout.fixture.blue]:legacy.policyFingerprints[bout.fixture.blue],[bout.fixture.red]:legacy.policyFingerprints[bout.fixture.red]}
 const original=JSON.stringify(legacy.results)
 assert.equal(continueUnlearnedTournament(legacy),true);state.tournaments=[legacy,empty]
 assert.equal(tournamentRulesCompatible(legacy),true)
 assert.equal(preferredTournament(state.tournaments)?.id,legacy.id)
 assert.equal(strongestAcademyCommander(state).id,'friendly:0')
 assert.equal(academyOpponentRecommendation(state).commander,'friendly:0')
 assert.equal(academyOpponentRecommendation(state).provisional,false)
 bootstrapCareerHistory(state)
 assert.equal(state.careerEvents![0].rulesVersion,oldRules)
 assert.equal(commanderCareer(state,'friendly:0').confirmedLessons,0)
 assert.equal(JSON.stringify(legacy.results),original)
})
