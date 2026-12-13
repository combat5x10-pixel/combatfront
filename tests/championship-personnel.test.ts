import test from 'node:test'
import assert from 'node:assert/strict'
import {createTournament,tournamentFixtures,type TournamentBout} from '../src/game/academy/benchmarks'
import {championshipTable} from '../src/game/academy/championship'
import {championshipRecords} from '../src/game/academy/championship-records'
import {academyChampionshipMarkup} from '../src/ui/academyChampionship'
import type {TrialMetric} from '../src/game/academy/domain'
import {championshipMessage} from '../server/institution-messages'

const metric=(losses:number):TrialMetric=>({score:50,losses,gunHp:9,actions:1,errors:0,won:0,defeats:0,gunLost:0,scenarios:1})
const season=(count:number)=>{
 const run=createTournament('exam',99,4)
 run.results=tournamentFixtures(99,4).slice(0,count).map((fixture,i):TournamentBout=>({fixture,seconds:240,winner:i%2?'red':'blue',matchRules:'objective-v1',endReason:'destroyed',blue:metric(20+i),red:metric(90+i)}))
 run.completed=count
 return run
}
test('one win is one point; every side accumulates opposite losses once across side switches and reloads',()=>{
 const run=season(11),before=JSON.stringify(run),table=championshipTable(run)
 const commander=run.results[0].fixture.blue,row=table.standings.find(row=>row.commander===commander)!
 const bouts=run.results.filter(b=>b.fixture.blue===commander||b.fixture.red===commander)
 assert.equal(row.played,2)
 assert.equal(row.opponentsDestroyed,bouts.reduce((sum,b)=>sum+b[b.fixture.blue===commander?'red':'blue'].losses,0))
 assert.equal(row.troopsLost,bouts.reduce((sum,b)=>sum+b[b.fixture.blue===commander?'blue':'red'].losses,0))
 assert.equal(row.destroyedMeasured,2);assert.equal(row.lossesMeasured,2)
 assert.ok(table.standings.every(row=>row.points===row.wins))
 assert.equal(table.standings.reduce((sum,row)=>sum+row.points,0),11)
 assert.deepEqual(championshipTable(JSON.parse(before)),table)
 assert.equal(JSON.stringify(run),before)
 run.results.splice(1,0,run.results[0])
 assert.equal(championshipTable(run).standings.reduce((sum,row)=>sum+row.points,0),1)
})
test('equal victories compare enemy casualties then own losses; complete ties share a place without Elo',()=>{
 const run=season(3)
 run.results.forEach(b=>{b.winner='blue';b.blue.losses=10;b.red.losses=100})
 run.results[0].blue.losses=5
 let leaders=championshipTable(run).standings.filter(row=>row.points===1)
 assert.equal(leaders[0].commander,run.results[0].fixture.blue)
 assert.deepEqual(leaders.map(row=>row.place),[1,2,2])
 run.results[2].red.losses=101
 leaders=championshipTable(run).standings.filter(row=>row.points===1)
 assert.equal(leaders[0].commander,run.results[2].fixture.blue)
 assert.deepEqual(leaders.map(row=>row.place),[1,2,3])
})
test('missing historical casualties are not fictional zeroes and cannot settle a tied group',()=>{
 const run=season(2);run.results.forEach(b=>b.winner='blue')
 run.results[0].blue.losses=Number.NaN
 const table=championshipTable(run),row=table.standings.find(row=>row.commander===run.results[0].fixture.blue)!
 assert.equal(row.lossesMeasured,0);assert.equal(row.destroyedMeasured,1)
 assert.ok(table.standings.filter(row=>row.points===1).every(row=>row.place===1))
 const html=academyChampionshipMarkup(run,{busy:false,running:true,limit:10})
 assert.doesNotMatch(html,/NaN|Infinity/)
})
test('simultaneous loss of both guns is two defeats and no point, without rewriting saved engine evidence',()=>{
 const run=season(1);run.results[0].winner='draw';run.results[0].endReason='simultaneous'
 const before=JSON.stringify(run),table=championshipTable(run)
 assert.equal(table.matches[0].winner,'draw')
 const rows=table.standings.filter(row=>row.played)
 assert.ok(rows.every(row=>row.points===0&&row.wins===0&&row.draws===0&&row.losses===1))
 const html=academyChampionshipMarkup(run,{busy:false,running:true,limit:10})
 assert.match(html,/Оба участника потерпели поражение/)
 assert.doesNotMatch(html,/title="Ничьи"|½|1 : 0|0 : 1|Elo/)
 const message=championshipMessage(run,run.results[0],123)
 assert.match(message.text,/Оба участника потерпели поражение/)
 assert.doesNotMatch(message.text,/Рейтинг:|Elo|ничь/)
 assert.equal(JSON.stringify(run),before)
})
test('season total and single-battle records are separate, use all participants and preserve ties',()=>{
 const run=season(11),first=run.results[0],id=first.fixture.blue
 run.results.forEach(b=>{b.blue.losses=1;b.red.losses=1})
 const again=run.results.find(b=>b!==first&&(b.fixture.blue===id||b.fixture.red===id))!
 first.red.losses=70;again[again.fixture.blue===id?'red':'blue'].losses=80
 run.results[1].red.losses=100;run.results[2].red.losses=100
 const records=championshipRecords(championshipTable(run).matches)
 const total=records.find(r=>r.id==='inflicted-total')!.holders
 assert.equal(total[0].commander,id);assert.equal(total[0].value,150)
 assert.equal(total[0].measured,2);assert.equal(total[0].played,2)
 const best=records.find(r=>r.id==='inflicted')!.holders
 assert.equal(best.length,2);assert.ok(best.every(row=>row.value===100))
 const html=academyChampionshipMarkup(run,{busy:false,running:true,limit:10,commander:id})
 assert.match(html,/Уничтожено противников/);assert.match(html,/Свои потери/)
 assert.match(html,/Одна победа — одно очко/)
 assert.doesNotMatch(html,/Elo|1 : 0|0 : 1|½ : ½|Победа: 3/)
})
