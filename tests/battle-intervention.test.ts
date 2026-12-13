import test from 'node:test'
import assert from 'node:assert/strict'
import {battleHasHumanIntervention} from '../src/game/academy/battle-intervention'
import {createTournament,tournamentFixtures,mentoringCandidates,type TournamentBout} from '../src/game/academy/benchmarks'
import {ACADEMY_RULES,COMMANDERS,emptyAcademy,tuningFingerprint,type TrialMetric,type CommanderId} from '../src/game/academy/domain'
import {recordTournamentCareer,commanderCareer} from '../src/game/academy/career'
import {enemyDefaults} from '../src/core/enemy-ai'
const order={id:'radio',commander:'friendly:0' as const,fixtureIndex:0,kind:'attack' as const,issuedAt:1,text:'Атакуй',acceptedTick:1,appliedTick:2,actions:1}
const metric=(score:number):TrialMetric=>({score,losses:2,gunHp:9,actions:10,errors:0,won:0,defeats:0,gunLost:0,scenarios:1})
test('human radio input keeps actual career outcome and labels both participants without claiming a learned lesson',()=>{
 const state=emptyAcademy(),run=createTournament('exam',99),fixture=tournamentFixtures(99)[0]
 const bout:TournamentBout={fixture,seconds:100,winner:'blue',endReason:'captured',matchRules:'objective-v1',blue:metric(95),red:{...metric(70),gunHp:0,gunLost:1,won:0,defeats:1},liveOrders:[{...order,commander:fixture.blue as CommanderId}]}
 assert.equal(recordTournamentCareer(state,run,bout),true)
 const winner=commanderCareer(state,fixture.blue as CommanderId),loser=commanderCareer(state,fixture.red as CommanderId)
 assert.equal(winner.wins,1);assert.equal(loser.losses,1);assert.equal(winner.confirmedLessons,0)
 for(const event of state.careerEvents!){assert.equal(event.humanIntervention!.orders,1);assert.match(event.description,/указания игрока/)}
 assert.equal(battleHasHumanIntervention({liveOrders:[{...order,appliedTick:undefined,actions:0}]}),false)
})
test('intervened scores cannot nominate an autonomous mentor but regular results remain eligible',()=>{
 const state=emptyAcademy(),run=createTournament('exam',99),base=enemyDefaults('exam')
 delete run.matchRules;run.horizonSeconds=60;run.policies=Object.fromEntries(COMMANDERS.map(c=>[c.id,{...base}])) as any
 run.policyFingerprints=Object.fromEntries(COMMANDERS.map(c=>[c.id,tuningFingerprint(base)])) as any
 run.results=tournamentFixtures(99).map(fixture=>({fixture,seconds:60,winner:null,blue:metric(fixture.blue==='friendly:0'?95:70),red:metric(fixture.red==='friendly:0'?95:70)}));run.completed=306;run.status='done'
 state.lessons.push({id:'verified',kind:'flank',summary:'Урок',source:{type:'exercise',id:'checked',commander:'friendly:0'},evidenceIds:['proof'],at:1,status:'verified',rulesVersion:ACADEMY_RULES,verifiedBy:['friendly:0']})
 state.commanders['friendly:0'].versions.exam=[{version:1,lessonIds:['verified'],rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(base),patch:{flankDefense:base.flankDefense},verification:{accepted:true} as any,at:1}]
 assert.equal(mentoringCandidates(state,run).length,17)
 const match=run.results.find(b=>b.fixture.blue==='friendly:0'||b.fixture.red==='friendly:0')!
 match.liveOrders=[{...order,fixtureIndex:match.fixture.index}]
 const original=JSON.stringify(run.results)
 assert.equal(mentoringCandidates(state,run).length,0)
 assert.equal(JSON.stringify(run.results),original,'legitimate results are preserved')
 match.liveOrders[0].appliedTick=undefined;match.liveOrders[0].actions=0
 assert.equal(mentoringCandidates(state,run).length,17,'a message never used by the controller did not change the bout')
})
