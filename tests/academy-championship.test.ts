import test from 'node:test'
import assert from 'node:assert/strict'
import { COMMANDERS, type CommanderId, type TrialMetric } from '../src/game/academy/domain'
import { tournamentFixtures, createTournament, advanceTournament, startTournamentBout, advanceTournamentBout, type TournamentBout } from '../src/game/academy/benchmarks'
import { championshipTable } from '../src/game/academy/championship'
import { deterministicHash } from '../src/core/deterministic'
import { enemyDefaults, type EnemyTuning } from '../src/core/enemy-ai'
import { academyChampionshipMarkup } from '../src/ui/academyChampionship'

const metric=(score:number):TrialMetric=>({score,losses:1,gunHp:9,actions:1,errors:0,won:0,defeats:0,gunLost:0,scenarios:1})
const bout=(index:number,blue=70,red=60,winner:TournamentBout['winner']=null):TournamentBout=>({fixture:tournamentFixtures(99)[index],seconds:60,winner,blue:{...metric(blue),won:Number(winner==='blue'),defeats:Number(winner==='red')},red:{...metric(red),won:Number(winner==='red'),defeats:Number(winner==='blue')}})

test('306 matches cover all unordered pairs twice with equal sides and one match per commander per round',()=>{
 const fixtures=tournamentFixtures(99)
 assert.equal(fixtures.length,306)
 const pairs=new Map<string,number>()
 for(const f of fixtures){assert.notEqual(f.blue,f.red);const key=[f.blue,f.red].sort().join('/');pairs.set(key,(pairs.get(key)??0)+1)}
 assert.equal(pairs.size,153);assert.ok([...pairs.values()].every(count=>count===2))
 for(const c of COMMANDERS){
  assert.equal(fixtures.filter(f=>f.blue===c.id).length,17)
  assert.equal(fixtures.filter(f=>f.red===c.id).length,17)
  assert.equal(new Set(fixtures.filter(f=>f.blue===c.id||f.red===c.id).map(f=>f.blue===c.id?f.red:f.blue)).size,17)
 }
 for(let round=1;round<=34;round++){
  const rows=fixtures.filter(f=>f.round===round);assert.equal(rows.length,9)
  assert.equal(new Set(rows.flatMap(f=>[f.blue,f.red])).size,18)
 }
 for(let i=0;i<153;i++){
  const first=fixtures[i],mirror=fixtures[i+153]
  assert.equal(first.blue,mirror.red);assert.equal(first.red,mirror.blue)
  assert.equal(first.seed,mirror.seed);assert.equal(first.mapId,mirror.mapId)
 }
})

test('points and Elo are reconstructed after every match, including actual combat and explicit assessment decisions',()=>{
 const run=createTournament('basic',99);delete run.matchRules;run.horizonSeconds=60
 run.results=[bout(0,70,60),bout(1,10,90,'blue'),bout(2,65.01,65.04)]
 run.completed=3
 const before=JSON.stringify(run),table=championshipTable(run)
 assert.equal(table.standings.length,18);assert.equal(table.matches.length,3)
 assert.deepEqual(table.matches.map(m=>[m.winner,m.reason]),[['blue','assessment'],['blue','combat'],['draw','assessment']])
 assert.equal(table.matches[0].blueAfter,1012);assert.equal(table.matches[0].redAfter,988)
 assert.equal(table.matches[2].blueAfter,1000)
 assert.equal(table.standings.reduce((sum,r)=>sum+r.rating,0),18000)
 assert.equal(table.standings.reduce((sum,r)=>sum+r.points,0),2)
 assert.equal(JSON.stringify(run),before)
 assert.deepEqual(championshipTable(JSON.parse(before)),table,'reload cannot change or double-award a rating')
 assert.equal(run.results[0].winner,null,'assessment cannot rewrite the real combat result')
})

test('rating receipts link successive matches and record every match in a full season',()=>{
 const run=createTournament('basic',99);delete run.matchRules;run.horizonSeconds=60
 run.results=tournamentFixtures(99).map((_,i)=>bout(i,80,50));run.completed=306;run.status='done'
 const table=championshipTable(run),ratings=new Map(COMMANDERS.map(c=>[c.id,1000]))
 for(const m of table.matches){
  assert.equal(m.blueBefore,ratings.get(m.bout.fixture.blue));assert.equal(m.redBefore,ratings.get(m.bout.fixture.red))
  ratings.set(m.bout.fixture.blue,m.blueAfter);ratings.set(m.bout.fixture.red,m.redAfter)
 }
 assert.ok(table.standings.every(r=>r.played===34&&r.wins+r.draws+r.losses===34&&r.rating===ratings.get(r.commander)))
 assert.equal(table.standings.reduce((sum,r)=>sum+r.points,0),306)
 const copy=structuredClone(run);copy.results.splice(1,0,copy.results[0])
 assert.equal(championshipTable(copy).matches.length,1,'duplicated evidence cannot award points again')
})

test('a live bout survives the 60-second work boundary without fabricated result or Elo',()=>{
 const profiles=Object.fromEntries(COMMANDERS.map(c=>[c.id,enemyDefaults('basic')])) as Record<CommanderId,EnemyTuning>
 const initial=createTournament('basic',99),next=advanceTournament(initial,profiles)
 assert.equal(next.status,'running',next.error);assert.equal(next.completed,0);assert.equal(next.total,306)
 assert.equal(next.results.length,0);assert.equal(next.checkpoint!.game.phase,'playing')
 assert.ok(next.checkpoint!.game.time>0&&next.checkpoint!.game.time<=60)
 assert.ok(championshipTable(next).standings.every(row=>row.played===0&&row.rating===1000))
 assert.deepEqual(next.checkpoint!.fixture,tournamentFixtures(99)[0])
 const resumed=advanceTournament(JSON.parse(JSON.stringify(next)),profiles)
 assert.equal(resumed.status,'running',resumed.error)
 assert.ok(resumed.checkpoint!.game.time>next.checkpoint!.game.time)
 assert.equal(initial.checkpoint,undefined,'input remains immutable')
 const historic={...createTournament('basic',99),suiteVersion:2 as const,total:162 as const,horizonSeconds:60};delete historic.matchRules
 assert.equal(advanceTournament(historic,profiles).status,'failed','an old exercise cannot silently become a full match')
})

test('JSON resume preserves the exact engine, perceptions and action order at arbitrary boundaries',()=>{
 const profiles=Object.fromEntries(COMMANDERS.map(c=>[c.id,enemyDefaults('basic')])) as Record<CommanderId,EnemyTuning>
 const start=startTournamentBout(tournamentFixtures(99)[0],profiles,'basic')
 const whole=advanceTournamentBout(start,1200)
 const half=advanceTournamentBout(start,600)
 const resumed=advanceTournamentBout(JSON.parse(JSON.stringify(half.checkpoint)),600)
 assert.deepEqual(JSON.parse(JSON.stringify(resumed)),JSON.parse(JSON.stringify(whole)))
 const damaged=structuredClone(half.checkpoint);damaged.game.blueArt.hp=0
 assert.throws(()=>advanceTournamentBout(damaged),/повреждён/)
})

test('only a real terminal artillery event completes a match and changes standings',()=>{
 const profiles=Object.fromEntries(COMMANDERS.map(c=>[c.id,enemyDefaults('basic')])) as Record<CommanderId,EnemyTuning>
 const run=createTournament('basic',99),cp=startTournamentBout(tournamentFixtures(99)[0],profiles,'basic')
 // Deliberate endgame fixture: infantry has already reached the enemy gun.
 // This is a test setup, not a result written into an account or a fake winner.
 const gun=cp.game.redArt
 cp.game.outposts.push({id:'objective-contact',side:'blue',x:gun.x,y:gun.y,troops:100,level:4,range:4,size:4,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
 gun.hp=.01
 cp.ticks=2000;cp.game.tick=2000;cp.game.time=100;cp.game.gameTime=100
 const {integrity,visual,...body}=cp;void integrity;void visual
 cp.integrity=deterministicHash(0x7c29,JSON.stringify(body));run.checkpoint=cp
 const done=advanceTournament(run,profiles)
 assert.equal(done.status,'running',done.error);assert.equal(done.completed,1)
 const result=done.results[0]
 assert.ok(result.seconds>100);assert.equal(result.endReason,'captured')
 assert.equal(result.winner,'blue');assert.equal(result.red.gunLost,1)
 assert.equal(done.checkpoint,undefined);assert.equal(championshipTable(done).matches[0].reason,'combat')
 const malformed=structuredClone(done);malformed.results[0].winner=null
 assert.equal(championshipTable(malformed).matches.length,0,'modern table cannot substitute a score for a winner')
})

test('durable checkpoints discard only extinct relief sources and preserve every live reserve',()=>{
 const profiles=Object.fromEntries(COMMANDERS.map(c=>[c.id,enemyDefaults('basic')])) as Record<CommanderId,EnemyTuning>
 const cp=startTournamentBout(tournamentFixtures(99)[0],profiles,'basic')
 for(const side of ['blue','red'] as const){
  const base=(side==='blue'?cp.game.blueBases:cp.game.redBases)[0]
  cp.game.outposts.push({id:`live-reserve-${side}`,side,x:base.x,y:side==='blue'?17:2,troops:6,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
  cp.bots[side].artillery.reliefSources=[base.id,`live-reserve-${side}`,...Array.from({length:1000},(_,i)=>`extinct-${side}-${i}`)]
  cp.bots[side].lastAction=0;cp.bots[side].lastStrategy=0
 }
 const {integrity,visual,...body}=cp;void integrity;void visual;cp.integrity=deterministicHash(0x7c29,JSON.stringify(body))
 const compact=advanceTournamentBout(cp,1).checkpoint
 for(const side of ['blue','red'] as const){
  const base=(side==='blue'?compact.game.blueBases:compact.game.redBases)[0]
  assert.deepEqual(compact.bots[side].artillery.reliefSources,[base.id,`live-reserve-${side}`])
  assert.equal(cp.bots[side].artillery.reliefSources.length,1002,'the saved input is immutable')
 }
 const resumed=advanceTournamentBout(JSON.parse(JSON.stringify(compact)),1).checkpoint
 assert.equal(resumed.ticks,2,'compacted state retains valid integrity and resumes normally')
})

test('registry is complete before kickoff and history can be filtered per commander without dropping older matches',()=>{
 const run=createTournament('basic',99);delete run.matchRules;run.horizonSeconds=60
 run.results=tournamentFixtures(99).slice(0,22).map((_,i)=>bout(i));run.completed=22
 const all=academyChampionshipMarkup(run,{busy:false,running:true,limit:20})
 assert.equal((all.match(/data-championship-row=/g)??[]).length,18)
 assert.match(all,/data-more-matches/);assert.doesNotMatch(all,/1000 →|Elo/);assert.match(all,/по оценке фрагмента/)
 const expanded=academyChampionshipMarkup(run,{busy:false,running:true,limit:40})
 assert.doesNotMatch(expanded,/data-more-matches/);assert.match(expanded,/Матч 1 · тур 1/)
 const person=run.results[0].fixture.blue
 const filtered=academyChampionshipMarkup(run,{busy:false,running:true,limit:40,commander:person})
 assert.match(filtered,/Матч 1 · тур 1/);assert.doesNotMatch(filtered,/Матч 2 · тур 1/)
 assert.doesNotMatch(all,/ac-team-scores|9 × 9/)
})

test('championship UI distinguishes waiting, calculation, scheduled pause and budget exhaustion',()=>{
 const run=createTournament('basic',99),now=1800000000000
 const render=(budget?:{day:number;used:number})=>academyChampionshipMarkup(run,{busy:false,running:true,limit:20,now,budget})
 assert.match(render(),/Ожидает первого матча/);assert.doesNotMatch(render(),/Сейчас рассчитывается бой/)
 run.activeMatch={index:0,startedAt:now,leaseUntil:now+120000}
 assert.match(render(),/Сейчас рассчитывается бой/)
 run.activeMatch.leaseUntil=now-1
 assert.match(render(),/Ожидает первого матча/)
 delete run.activeMatch;run.nextMatchAt=now+900000
 assert.match(render(),/Перерыв между матчами/);assert.match(render(),/Не раньше/)
 assert.match(render({day:Math.floor(now/86400000),used:320}),/Перерыв между матчами/)
 run.status='failed';run.error='Исторический сезон'
 assert.match(render(),/Сезон остановлен/)
})

test('larger scheduled chunks preserve the identical battle and stop only at a real objective',()=>{
 const profiles=Object.fromEntries(COMMANDERS.map(c=>[c.id,enemyDefaults('exam')]))
 const initial=createTournament('exam',99)
 const combined=advanceTournament(initial,profiles,1,Number.POSITIVE_INFINITY,2400)
 const first=advanceTournament(initial,profiles,1,Number.POSITIVE_INFINITY,1200)
 const split=first.completed?first:advanceTournament(JSON.parse(JSON.stringify(first)),profiles,1,Number.POSITIVE_INFINITY,1200)
 assert.equal(deterministicHash(0,JSON.stringify(combined)),deterministicHash(0,JSON.stringify(split)),'changing persistence granularity must not change positions, decisions, reserves or results')
 assert.ok(combined.checkpoint?.game.time!>=119||combined.results[0]?.winner)
})
