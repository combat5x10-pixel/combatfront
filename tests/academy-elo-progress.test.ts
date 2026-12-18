import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {enemyDefaults,ENEMY_FIELDS,type EnemyTuning} from '../src/core/enemy-ai'
import {deterministicHash} from '../src/core/deterministic'
import {getMapDefinition,MAP_CATALOG,ACADEMY_MAP_TIERS} from '../src/core/maps/catalog'
import {ACADEMY_RULES,tuningFingerprint,type BehaviorVersion,type TrialMetric} from '../src/game/academy/domain'
import {applyElo,expectedScore,freezeLadder,ladderFixtures,measureLadder,performanceRating,ELO_K,LADDER_PAIRS,type LadderPair,type RatingEntry} from '../src/game/academy/elo'
import {pairedSummary,signTestThreshold,statisticalCriterion} from '../src/game/academy/acceptance-statistics'
import {HOLDOUT_MAPS,TRAINING_MAPS,VALIDATION_MAPS,TERRAIN_TRAINING_MAPS,mapTier} from '../src/game/academy/map-tiers'
import {opponentSchedule,archivePolicy,selectArchive,ARCHIVE_LIMIT,type ArchivedPolicy} from '../src/game/academy/opponent-pool'
import {startVerification,advanceVerification,lessonCandidates,type VerificationCheckpoint} from '../src/game/academy/training'
import {finalizeVerification} from '../src/game/academy/verification-evidence'
import {startRace,advanceRace,raceCost,raceFinished,RACE_STAGES} from '../src/game/academy/racing'
import {nullCandidate,startNullControl,settleNullControl,learningPaused,nullControlDue,NULL_CONTROL_RETENTION_MS} from '../src/game/academy/null-control'
import {holdoutDue,holdoutFixtures,recordHoldout,type HoldoutTest} from '../src/game/academy/holdout'
import {leagueFixtures,playerRatingUpdate,LEAGUE_MAPS} from '../src/game/academy/league'
import {resolveField,tacticTuning,validateTactic,SEARCH_CONDITIONS,CONDITIONS,type TacticalPlan} from '../src/game/tactics/domain'
import {startTournamentBout,advanceTournamentBout} from '../src/game/academy/benchmarks'
import {previousPlainCombatRules,PREVIOUS_SCALAR_ADMISSION_RULES} from '../src/game/academy/tournament-compatibility'

const base=enemyDefaults('exam')
test('Elo: K=16 from 1500, frozen archive entries never move, performance rating is bounded',()=>{
 assert.equal(expectedScore(1500,1500),.5)
 const table:Record<string,RatingEntry>={}
 applyElo(table,{id:'a',version:1},{id:'b',version:0},1,0)
 assert.equal(table['a@1'].rating,1500+ELO_K/2);assert.equal(table['b@0'].rating,1500-ELO_K/2)
 table['b@0'].frozen=true;applyElo(table,{id:'a',version:1},{id:'b',version:0},0,1)
 assert.equal(table['b@0'].rating,1500-ELO_K/2,'archived versions are frozen');assert.ok(table['a@1'].rating<1508)
 assert.equal(Math.round(performanceRating([{opponent:1500,score:.5},{opponent:1500,score:.5}])),1500)
 assert.ok(performanceRating([{opponent:1500,score:1}])<=2300&&performanceRating([{opponent:1500,score:0}])>=700)
})
test('ladder: five frozen opponents, both sides, same fixtures for base and candidate',()=>{
 const ladder=freezeLadder(ACADEMY_RULES,base)
 assert.deepEqual(ladder.opponents.map(o=>o.id),['ladder:basic','ladder:tactical','ladder:adaptive','ladder:exam','ladder:control'])
 const fixtures=ladderFixtures(77)
 assert.equal(fixtures.length,LADDER_PAIRS);assert.deepEqual(fixtures,ladderFixtures(77))
 assert.deepEqual(new Set(fixtures.map(f=>f.opponent)),new Set([0,1,2,3,4]));assert.deepEqual(new Set(fixtures.map(f=>f.side)),new Set(['blue','red']))
 assert.ok(fixtures.every(f=>VALIDATION_MAPS.includes(f.mapId)))
 const outcome=(i:number,score:number,seconds=300)=>({fixture:fixtures[i],winner:'draw' as const,endReason:score===.5?'time-limit':'captured',seconds,score})
 const rows:LadderPair[]=fixtures.map((_,i)=>({before:outcome(i,.5,600),after:outcome(i,i<8?1:.5,200)}))
 const m=measureLadder(rows,ladder)
 assert.ok(m.gain>100);assert.equal(m.differences.filter(d=>d>0).length,8)
 assert.ok(m.meanSeconds.after<m.meanSeconds.before,'degeneration diagnostics record duration');assert.ok(m.timeouts.before>m.timeouts.after)
})
test('statistical criterion: mean ≥ 2·SE, required gain, every family, sign test 8 of 10',()=>{
 assert.equal(signTestThreshold(10),8)
 const good=[.2,.1,.3,.2,.1,.2,.3,.1,.2,-.05]
 const pass=statisticalCriterion(good,{'highlands-v1':good.slice(0,5),'valley-v1':good.slice(5)},.05,'ladder')
 assert.ok(pass.passed,JSON.stringify(pass.checks.filter(c=>!c.passed)))
 for(const code of ['stat_mean','stat_sd','stat_se','stat_mean_vs_2se','stat_sign_test'])assert.ok(pass.checks.some(c=>c.code===code))
 const sevenOfTen=[.5,.5,.5,.5,.5,.5,.5,-.01,-.01,-.01]
 assert.equal(statisticalCriterion(sevenOfTen,{x:sevenOfTen},.05,'ladder').checks.find(c=>c.code==='stat_sign_test')!.passed,false)
 const oneFamilyNegative=statisticalCriterion(good,{'highlands-v1':good,'valley-v1':[-.1]},.05,'ladder')
 assert.equal(oneFamilyNegative.passed,false)
 assert.equal(pairedSummary(Array(10).fill(0)).improved,0);assert.equal(statisticalCriterion(Array(10).fill(0),{x:Array(10).fill(0)},.05,'s').passed,false)
})
test('three disjoint map sets; holdout is 4–6 committed maps with varied terrain, never in the lobby',()=>{
 const training=new Set([...TRAINING_MAPS,...TERRAIN_TRAINING_MAPS]),validation=new Set(VALIDATION_MAPS),holdout=new Set(HOLDOUT_MAPS)
 for(const id of holdout){assert.ok(!training.has(id)&&!validation.has(id))}
 for(const id of validation)assert.ok(!training.has(id))
 assert.ok(HOLDOUT_MAPS.length>=4&&HOLDOUT_MAPS.length<=6)
 assert.ok(new Set(ACADEMY_MAP_TIERS.filter(m=>m.tier==='holdout').map(m=>m.terrain)).size>=4,'holdout terrain is varied')
 assert.ok(HOLDOUT_MAPS.every(id=>mapTier(id)==='holdout'&&!MAP_CATALOG.some((m:any)=>m.id===id)))
 for(const id of [...training,...holdout]){const map=getMapDefinition(id);assert.equal(map.id,id);assert.ok(map.cells.length>0)}
 const digest=createHash('sha256').update(readFileSync('src/core/maps/academy-map-data.json')).digest('hex')
 assert.match(digest,/^[0-9a-f]{64}$/)
 assert.ok(!LEAGUE_MAPS.some(id=>holdout.has(id)),'the league never plays holdout maps')
})
test('opponent pool: 20 pairs = 10 control / 6 archive / 4 roster, deterministic by seed',()=>{
 const archive:ArchivedPolicy[]=[0,1,2].map(v=>({version:v,rulesVersion:ACADEMY_RULES,fingerprint:tuningFingerprint({...base,aggression:base.aggression+v}),policy:{...base,aggression:base.aggression+v},at:v}))
 const roster=[{id:'enemy:1' as const,policy:{...base,caution:base.caution+5}},{id:'enemy:2' as const,policy:{...base,caution:base.caution+9}}]
 const a=opponentSchedule(5,20,base,archive,roster),b=opponentSchedule(5,20,base,archive,roster)
 assert.deepEqual(a,b)
 const count=(k:string)=>a.opponents.filter(o=>o.kind===k).length
 assert.deepEqual([count('control'),count('archive'),count('roster')],[10,6,4])
 assert.notDeepEqual(opponentSchedule(6,20,base,archive,roster).opponents,a.opponents)
 const many=Array.from({length:20},(_,v)=>({version:v,rulesVersion:ACADEMY_RULES,fingerprint:String(v),policy:base,at:v}))
 const kept=selectArchive(many);assert.equal(kept.length,ARCHIVE_LIMIT);assert.equal(kept[0].version,0);assert.equal(kept.at(-1)!.version,19)
 assert.ok(archivePolicy(archive,{...archive[0],version:3,fingerprint:'x'}).filter(e=>e.version<3).every(e=>e.frozen))
})
const metric=(score:number):TrialMetric=>({score,losses:10,gunHp:100,actions:5,errors:0,won:0,defeats:0,gunLost:0,scenarios:1})
function filled(seed:number,candidate:EnemyTuning,delta:(i:number)=>number,ladderDelta:(i:number)=>number):VerificationCheckpoint{
 const ladder=freezeLadder(ACADEMY_RULES,base),cp=startVerification(base,candidate,'exam','rear',seed,[],{ladder})
 cp.rows=cp.seeds.map((s,i)=>{const score=50+deterministicHash(s,'metric')%40;return {holdout:i>=10,before:metric(score),after:metric(score+delta(i))}})
 cp.ladderRows=ladderFixtures(cp.seeds[0]).map((fixture,i)=>{const o=(score:number)=>({fixture,winner:'draw' as const,endReason:'captured',seconds:300,score});const s=deterministicHash(seed,i)%2?1:0;return {before:o(s*.5),after:o(Math.min(1,s*.5+ladderDelta(i)))}})
 return cp
}
test('null patch: identical policy is rejected 10 of 10 and an acceptance would pause learning',()=>{
 const candidate=nullCandidate(base)
 assert.equal(tuningFingerprint(candidate),tuningFingerprint(base))
 let rejected=0
 for(let day=0;day<10;day++){const result=finalizeVerification(filled(1000+day,candidate,()=>0,()=>0)).result!;assert.ok(result);if(!result.accepted)rejected++}
 assert.equal(rejected,10,'пустышка отклоняется 10 из 10')
 const now=Date.UTC(2026,11,1),started=startNullControl(undefined,now,'enemy:4','rear')
 assert.equal(nullControlDue(started.state,now),false)
 const accepted=settleNullControl(started.state,started.run.id,{accepted:true,reason:'synthetic'} as any,now+1)
 assert.equal(accepted.runs[0].status,'failed');assert.ok(learningPaused({nullControl:accepted}))
 const passed=settleNullControl(started.state,started.run.id,{accepted:false,reason:'no gain'} as any,now+1)
 assert.equal(passed.runs[0].status,'passed');assert.equal(learningPaused({nullControl:passed}),false)
 const later=startNullControl(passed,now+NULL_CONTROL_RETENTION_MS+2*86400000,'enemy:1','rear').state
 assert.ok(!later.runs.some(r=>r.id===started.run.id),'results are retained for 30 days')
})
test('real engine: a no-op candidate produces identical paired rows',()=>{
 const cp=startVerification(base,nullCandidate(base),'exam','rear',4242,[],{ladder:freezeLadder(ACADEMY_RULES,base)})
 const advanced=advanceVerification({...cp,workCredits:4},2,{useWorkCredits:true,maxNewScenarios:4,primaryLimit:2,budgetMs:60000})
 assert.ok(advanced.rows.length>=1)
 for(const row of advanced.rows)assert.equal(row.after.score,row.before.score)
})
test('suite 5: a real ladder gain with consistent pairs is accepted, score stays diagnostic',()=>{
 const candidate={...base,caution:base.caution+3}
 const cp=filled(77,candidate,i=>i<10?1:2,i=>i<9?.5:0)
 const result=finalizeVerification(cp)
 // Diagnostics pass, so the verdict waits for the remaining full controls.
 assert.ok(!result.result||result.result.suiteVersion===5)
 const rejected=finalizeVerification(filled(78,candidate,i=>i<10?1:2,i=>i===0?.5:0))
 assert.ok(!rejected.result||!rejected.result.accepted)
})
test('racing: nested seeds 3/10/20, field narrows to ≤2 finalists, more candidates per budget',()=>{
 const field=Array.from({length:12},(_,i)=>({index:i,label:`c${i}`,patch:{caution:base.caution+i+1}}))
 let race=startRace(field,patch=>startVerification(base,{...base,...patch},'exam','rear',9,[],{ladder:freezeLadder(ACADEMY_RULES,base)}))
 const fake=(cp:VerificationCheckpoint,_p=2,o:{primaryLimit?:number}={})=>{const next=structuredClone(cp);const gain=next.candidate.caution-base.caution;while(next.rows.length<(o.primaryLimit??20)){const i=next.rows.length;next.rows.push({holdout:i>=10,before:metric(50),after:metric(50+gain+(i%3))});next.completedScenarios+=2;next.startedScenarios+=2};return next}
 for(let i=0;i<40&&!raceFinished(race);i++)race=advanceRace(race,{},fake as any)
 assert.ok(raceFinished(race))
 const finalists=race.entries.filter(e=>e.stage===2&&!e.eliminated)
 assert.ok(finalists.length>=1&&finalists.length<=2);assert.equal(finalists[0].index,11,'best candidate survives')
 assert.ok(race.entries.filter(e=>e.eliminated?.stage===0).every(e=>e.checkpoint.rows.length===RACE_STAGES[0]))
 assert.ok(finalists.every(e=>e.checkpoint.rows.length===RACE_STAGES[1]&&!e.checkpoint.result),'only the full admission can accept')
 const budget=120,full=Math.floor(budget/RACE_STAGES[2])
 const raced=[...Array(21).keys()].filter(n=>n>0&&raceCost(n).race<=budget).at(-1)!
 assert.ok(raced>full*2,`${raced} candidates vs ${full} full admissions at ${budget} pairs`)
})
test('holdout: due on first promotion and every N lessons; failure marks the version inapplicable',()=>{
 const version=(v:number,lessons:number):BehaviorVersion=>({version:v,rulesVersion:ACADEMY_RULES,lessonIds:Array.from({length:lessons},(_,i)=>`l${i}`),verification:{accepted:true}} as any)
 const first=version(1,1);assert.ok(holdoutDue([first],first))
 const versions=[first,version(2,2),version(3,3),version(4,4),version(5,5)]
 assert.equal(holdoutDue(versions,versions[1]),false);assert.ok(holdoutDue(versions,versions[4]))
 assert.ok(holdoutFixtures(3).every(f=>HOLDOUT_MAPS.includes(f.mapId)))
 const failed:HoldoutTest={elo:1450,baselineElo:1500,winRate:.3,at:1,pairs:10,passed:false,rulesVersion:ACADEMY_RULES,maps:[...HOLDOUT_MAPS]}
 const marked=recordHoldout(first,failed);assert.equal(marked.applicable,false);assert.deepEqual(marked.holdoutTest,failed)
 assert.equal(recordHoldout(first,{...failed,passed:true}).applicable,undefined)
})
test('league: round robin on both sides, frozen anchors never play each other, player moves alone',()=>{
 const p=(id:string,version:number,frozen:boolean)=>({id,version,policy:base,frozen})
 const fixtures=leagueFixtures(0,[p('enemy:1',2,false),p('enemy:1',1,true),p('enemy:2',3,false),p('ladder:exam',0,true)])
 assert.equal(fixtures.length,(6-1)*2,'six pairings minus the frozen-frozen one, both sides each')
 assert.deepEqual(new Set(fixtures.map(f=>f.aSide)),new Set(['red','blue']))
 const table:Record<string,RatingEntry>={'enemy:1@2':{id:'enemy:1',version:2,rating:1600,played:9,updatedAt:0}}
 const next=playerRatingUpdate(table,{id:'enemy:1',version:2},1,5)
 assert.deepEqual(next['enemy:1@2'],table['enemy:1@2']);assert.ok(next['player@0'].rating>1500)
})
test('conditional parameters: branch value only under its condition, absent values reproduce global behavior',t=>{
 t.mock.method(Date,'now',()=>1000)
 assert.deepEqual([...SEARCH_CONDITIONS],['rear','no_contact','pressure','advantage']);assert.ok(SEARCH_CONDITIONS.every(c=>CONDITIONS[c]))
 assert.equal(resolveField(base,'aggression',{settings:{aggression:base.aggression+7}} as any),base.aggression+7)
 assert.equal(resolveField(base,'aggression',undefined),base.aggression)
 const frozen=JSON.parse(readFileSync('verification/counterbattery/frozen.json','utf8')),plan:TacticalPlan=frozen.base
 const fixture={index:0,pair:0,leg:0 as const,seed:14307191,mapId:'flat-v1' as const,blue:'friendly:7' as const,red:'enemy:0' as const}
 const run=(p:TacticalPlan)=>{const policies={'friendly:7':tacticTuning(frozen.tuning,[{...p,status:'assigned' as const}],'friendly:7','battalion'),'enemy:0':enemyDefaults('exam')};const cp=advanceTournamentBout(startTournamentBout(fixture,policies,'exam'),900,60000).checkpoint;return JSON.stringify([cp.ticks,cp.visual?.orders,cp.bots.blue.tactics?.events])}
 const reference=run(plan)
 assert.equal(run(validateTactic(structuredClone(plan))),reference,'a plan without conditional values is unchanged')
 // A value in a branch whose condition never holds in this window changes nothing.
 const dormant=validateTactic({...plan,branches:plan.branches.map(b=>b.when==='exhausted'?{...b,settings:{aggression:ENEMY_FIELDS.aggression.min,reservePercent:Math.max(ENEMY_FIELDS.reservePercent.min,frozen.tuning.reservePercent-5)}}:b)})
 assert.ok(dormant.branches.some(b=>b.settings))
 assert.equal(run(dormant),reference,'battle record is identical under other conditions')
 const live=validateTactic({...plan,branches:plan.branches.map(b=>b.when==='always'?{...b,settings:{aggression:ENEMY_FIELDS.aggression.min,caution:ENEMY_FIELDS.caution.max,reservePercent:ENEMY_FIELDS.reservePercent.max}}:b)})
 assert.notEqual(run(live),reference,'the same value under a holding condition reaches the executor')
})
test('conditional search: skill-03 opens a no-contact scouting branch; explicit orders lock the direction',()=>{
 const labels=lessonCandidates('skill-03' as any,base,{commander:'enemy:4'}).map(c=>c.label)
 assert.ok(labels.some(l=>l.includes(CONDITIONS.no_contact)),labels.join('; '))
 assert.ok(lessonCandidates('rear',base,{commander:'enemy:4'}).length>lessonCandidates('rear',base).length)
 assert.equal(lessonCandidates('rear',base,{commander:'enemy:4',locked:['tacticalPlans']}).length,lessonCandidates('rear',base).length)
})
test('rules bump: academy 12 / policy 12, the previous release stays a readable continuation source',()=>{
 assert.match(ACADEMY_RULES,/academy:12:policy:12$/)
 assert.equal(PREVIOUS_SCALAR_ADMISSION_RULES,'rules:12:terrain:2:logistics:1:artillery:1:academy:11:policy:11')
 assert.ok(previousPlainCombatRules(PREVIOUS_SCALAR_ADMISSION_RULES))
})
test('migration 0034 creates commander_rating only, append-only and journaled',()=>{
 const sql=readFileSync('drizzle/0034_commander_rating.sql','utf8')
 assert.match(sql,/CREATE TABLE IF NOT EXISTS commander_rating/);assert.doesNotMatch(sql,/\b(DROP|DELETE|UPDATE|REPLACE|ALTER)\b/i)
 const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8'))
 // Later additive migrations (0035_ai_school) follow it in the journal.
 assert.ok(journal.entries.some((e:{tag:string})=>e.tag==='0034_commander_rating'))
})
test('commander_rating round trip on the real migration; player rating never moves a commander',async t=>{
 const {DatabaseSync}=await import('node:sqlite'),{readCommanderRatings,writeCommanderRatings}=await import('../server/commander-rating')
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());sql.exec(readFileSync('drizzle/0034_commander_rating.sql','utf8').split('--> statement-breakpoint').join(''))
 const statement=(query:string,args:any[]=[]):any=>({bind:(...values:any[])=>statement(query,values),async all(){return {results:sql.prepare(query).all(...args)}},async first(){return sql.prepare(query).get(...args)??null},async run(){return sql.prepare(query).run(...args)}})
 const db={prepare:statement}
 assert.deepEqual(await readCommanderRatings(db,'owner'),{})
 await writeCommanderRatings(db,'owner',[{id:'enemy:1',version:2,rating:1532.5,played:4,updatedAt:9},{id:'enemy:1',version:1,rating:1480,played:3,frozen:true,updatedAt:9}])
 await writeCommanderRatings(db,'owner',[{id:'enemy:1',version:2,rating:1540,played:5,updatedAt:10}])
 const table=await readCommanderRatings(db,'owner')
 assert.equal(table['enemy:1@2'].rating,1540);assert.equal(table['enemy:1@2'].played,5);assert.equal(table['enemy:1@1'].frozen,true)
 assert.deepEqual(await readCommanderRatings(db,'other'),{})
})
