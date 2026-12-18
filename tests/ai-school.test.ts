import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {AI_SCHOOL_CONFIG,AI_SCHOOL_MATCH_RULES,applySchoolDecision,commanderLessons,decideSchoolCheck,emptySchool,learnPersonal,lessonOrigins,mergeLessonLayers,normalizeSchool,proposedStrength,publicSchool,recordSchoolEvidence,schoolSnapshot,validSchoolMarks} from '../shared/ai-school.mjs'
import {createPlayerChampionship,playerGameState,stepAcademyPlayer,verifyPlayerSlice,sealPlayerBattle} from '../src/game/academy/player-runtime'
import {advanceTournament,createTournament,startTournamentBout,tournamentFixtures,playerFixture,checkpointIntegrity,validateTournamentCheckpoint,type TournamentFixture} from '../src/game/academy/benchmarks'
import {createSchoolCheck,nextCheckTask,playSchoolBattle,recordCheckBattle,summarizeCheck,surveyTask,type SchoolBench} from '../src/game/academy/school-check'
import {aiControllerRulesForMatch,commanderDoctrine} from '../src/core/mechanics/mechanic1/ai-match-rules'
import {createBotCtx} from '../src/core/mechanics/mechanic1/bot'
import {LESSON_RULES} from '../src/core/mechanics/mechanic1/lessons'
import {DOCTRINES} from '../src/core/mechanics/mechanic1/doctrine'
import {validCommander} from '../src/game/academy/domain'
import {enemyDefaults} from '../src/core/enemy-ai'
import {academyLessonsFor,handleAiSchool,readSchool,recordServerEvidence,runSchoolStep} from '../server/ai-school'
import {normalizeReplayRecording} from '../src/game/runtimeValidation'
import {aiLessonOriginHtml,aiLessonsAppliedHtml} from '../src/ui/aiLessons'
import {aiSchoolMarkup} from '../src/ui/aiSchool'
import {captureReplayFrame} from '../src/game/replayFrame'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'

const NOW=Date.UTC(2026,11,18,9),UID='owner'
function d1(){
 const sqlite=new DatabaseSync(':memory:')
 for(const name of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+name,'utf8'))
 const statement=(sql:string,args:any[]=[])=>({bind(...values:any[]){return statement(sql,values)},
  async first(){return sqlite.prepare(sql).get(...args)??null},async all(){return {results:sqlite.prepare(sql).all(...args)}},
  async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}})
 return {db:{prepare:statement},sqlite}
}
const post=(body:unknown)=>({request:{method:'POST'} as Request,body})

// ---- Shared model ------------------------------------------------------------------

test('school evidence: client weighs half, a candidate needs pressure over two battles, strengths never come from evidence',()=>{
 let s=emptySchool()
 s=recordSchoolEvidence(s,{commander:'training',source:'client',at:1,marks:{'P5.1':'violated-costly'}}).school
 assert.equal(s.evidence['P5.1']!.pressure,.25,'client costly = 0.5 × 0.5')
 assert.deepEqual(s.candidates,{},'one battle never nominates')
 const r=recordSchoolEvidence(s,{commander:'enemy:3',source:'server',at:2,marks:{'P5.1':'violated-costly','P2.1':'complies'}})
 assert.equal(r.school.evidence['P5.1']!.pressure,.75)
 const r2=recordSchoolEvidence(r.school,{commander:'friendly:0',source:'server',at:3,marks:{'P5.1':'violated-ok'}})
 assert.deepEqual(r2.nominated,['P5.1'],'pressure 1.0 over three battles nominates')
 assert.equal(r2.school.candidates['P5.1']!.state,'queued')
 assert.deepEqual(schoolSnapshot(r2.school),{},'a candidate is not a school lesson')
 assert.deepEqual(r2.school.evidence['P5.1']!.commanders,['training','enemy:3','friendly:0'])
 assert.equal(r2.school.evidence['P2.1']!.pressure,0,'kept rules never go negative')
 // Unknown rules or marks are dropped.
 assert.equal(validSchoolMarks({'P5.1':'violated-costly'}),true)
 assert.equal(validSchoolMarks({'P5.1':'oops'}),false)
 assert.equal(validSchoolMarks({X:'complies'}),false)
 assert.deepEqual(normalizeSchool(JSON.parse(JSON.stringify(r2.school))),r2.school,'JSON round trip keeps the school')
})

test('adoption rule: not worse in score and fewer violations; merge rule max(school, personal)',()=>{
 assert.equal(decideSchoolCheck({pairs:4,scoreOn:.5,scoreOff:.5,violationsOn:.25,violationsOff:.75,strength:1}),'adopted')
 assert.equal(decideSchoolCheck({pairs:4,scoreOn:.6,scoreOff:.5,violationsOn:.5,violationsOff:.5,strength:1}),'trial')
 assert.equal(decideSchoolCheck({pairs:4,scoreOn:.4,scoreOff:.5,violationsOn:0,violationsOff:1,strength:1}),'rejected')
 let s=emptySchool()
 for(let i=0;i<3;i++)s=recordSchoolEvidence(s,{commander:'enemy:1',source:'server',at:i,marks:{'P14.1':'violated-costly'}}).school
 const adopted=applySchoolDecision(s,'P14.1',{pairs:4,scoreOn:.5,scoreOff:.5,violationsOn:0,violationsOff:.5,strength:proposedStrength(s.evidence['P14.1']!.pressure)},100)
 assert.equal(adopted.decision,'adopted');assert.equal(adopted.school.version,1,'an adoption is a new school revision')
 assert.deepEqual(schoolSnapshot(adopted.school),{'P14.1':.75})
 assert.equal(adopted.school.candidates['P14.1'],undefined)
 const p=learnPersonal(adopted.school,'enemy:2',{'P14.1':'violated-costly','P2.1':'violated-costly'},101)
 assert.deepEqual(commanderLessons(p,'enemy:2'),{'P2.1':.5,'P14.1':.75},'school floor + personal')
 assert.deepEqual(commanderLessons(p,'friendly:5'),{'P14.1':.75},'every commander gets the school lesson')
 assert.deepEqual(mergeLessonLayers({'P2.1':.3},{'P2.1':.8,'P4.1':.2}),{'P2.1':.8,'P4.1':.2})
 const o=lessonOrigins(publicSchool(p),{'P2.1':.5,'P14.1':.25})
 assert.equal(o['P14.1']!.origin,'both');assert.equal(o['P14.1']!.adoptedAt,100);assert.equal(o['P2.1']!.origin,'personal')
 // A rejected candidate returns to the queue only after new pressure.
 let r=recordSchoolEvidence(emptySchool(),{commander:'a',source:'server',at:1,marks:{'P8.1':'violated-costly'}}).school
 r=recordSchoolEvidence(r,{commander:'a',source:'server',at:2,marks:{'P8.1':'violated-costly'}}).school
 r=applySchoolDecision(r,'P8.1',{pairs:4,scoreOn:0,scoreOff:1,violationsOn:0,violationsOff:1,strength:.5},3).school
 assert.equal(r.candidates['P8.1']!.state,'rejected')
 r=recordSchoolEvidence(r,{commander:'a',source:'server',at:4,marks:{'P8.1':'violated-costly'}}).school
 assert.equal(r.candidates['P8.1']!.state,'rejected','half the retry pressure is not enough')
 r=recordSchoolEvidence(r,{commander:'a',source:'server',at:5,marks:{'P8.1':'violated-costly'}}).school
 assert.equal(r.candidates['P8.1']!.state,'queued')
})

// ---- Rules version gating ----------------------------------------------------------

const commanderFixture=(index=0):TournamentFixture=>({index,pair:index,leg:0,seed:20011,mapId:'flat-v1',blue:'friendly:0',red:'enemy:1'})
test('bouts without the school rules keep the historical controllers; new ones record ai-school:1 and the snapshot',()=>{
 const policies={'friendly:0':enemyDefaults('exam'),'enemy:1':enemyDefaults('exam')}
 const old=startTournamentBout(commanderFixture(),policies,'exam',2)
 assert.equal(old.aiRules,undefined)
 for(const side of ['blue','red'] as const){
  const bot=old.bots[side]
  assert.equal(bot.doctrineRules,undefined);assert.equal(bot.lessonRules,undefined);assert.equal(bot.tempoRules,undefined)
  assert.deepEqual({...bot,tuning:undefined},{...createBotCtx('exam',{defenseRules:2}),tuning:undefined},'exactly the historical creation')
 }
 const lessons={'friendly:0':{'P5.1':1},'enemy:1':{'P14.1':.5,'P2.1':.75}}
 const cp=startTournamentBout(commanderFixture(),policies,'exam',2,{ai:{kind:'tournament',lessons}})
 assert.equal(cp.aiRules,AI_SCHOOL_MATCH_RULES)
 const r=aiControllerRulesForMatch('tournament')
 assert.equal(cp.bots.blue.doctrineRules,r.doctrineRules);assert.equal(cp.bots.blue.tempoRules,r.tempoRules);assert.equal(cp.bots.blue.endgameRules,1)
 assert.equal(cp.bots.blue.lessonRules,LESSON_RULES);assert.deepEqual(cp.bots.blue.lessons,{'P5.1':1});assert.deepEqual(cp.bots.red.lessons,{'P2.1':.75,'P14.1':.5})
 assert.equal(cp.bots.blue.doctrineId,commanderDoctrine('friendly:0'));assert.equal(cp.bots.red.doctrineId,commanderDoctrine('enemy:1'))
 validateTournamentCheckpoint(cp)
 // The recorded controller survives storage: a JSON round trip restores the same lessons.
 const restored=createBotCtx('exam',JSON.parse(JSON.stringify(cp.bots.red)))
 assert.equal(restored.lessonRules,LESSON_RULES);assert.deepEqual(restored.lessons,cp.bots.red.lessons);assert.equal(restored.doctrineId,cp.bots.red.doctrineId)
 // Commanders keep diverse doctrine styles.
 const styles=new Set(['friendly','enemy'].flatMap(f=>Array.from({length:9},(_,i)=>commanderDoctrine(`${f}:${i}`))))
 assert.deepEqual([...styles].sort(),[...DOCTRINES].sort())
})

test('a season gives lessons only to bouts created with them; a running checkpoint keeps its controllers',()=>{
 // A suite-3 calendar opens with a bout of two commanders.
 const season=createTournament('exam',20000,3,2),fixtures=tournamentFixtures(season.seedOffset,3,2)
 assert.ok(validCommander(fixtures[0].blue)&&validCommander(fixtures[0].red))
 const legacy=advanceTournament(season,{},1,2000,20)
 assert.equal(legacy.checkpoint?.aiRules,undefined,'no lessons given: historical bout')
 const fresh=advanceTournament(season,{},1,2000,20,{[fixtures[0].blue]:{'P5.1':1}})
 assert.equal(fresh.checkpoint?.aiRules,AI_SCHOOL_MATCH_RULES);assert.deepEqual(fresh.checkpoint!.bots.blue.lessons,{'P5.1':1})
 const continued=advanceTournament(legacy,{},1,2000,20,{[fixtures[0].blue]:{'P5.1':1}})
 assert.equal(continued.checkpoint?.aiRules,undefined,'an existing checkpoint is continued unchanged')
})

test('championship slices with lessons in the recorded controller verify deterministically from stored JSON',()=>{
 const season=createTournament('exam',20000,4,2)
 const fixture=tournamentFixtures(season.seedOffset,4,2).filter(playerFixture).find(f=>validCommander(f.blue==='player'?f.red:f.blue))!
 const opponent=(fixture.blue==='player'?fixture.red:fixture.blue)
 const old=createPlayerChampionship('old',season.id,fixture,enemyDefaults('exam'),0,2)
 assert.equal(old.aiRules,undefined);assert.equal(old.runtime!.battle!.aiRules,undefined)
 const run=createPlayerChampionship('new',season.id,fixture,enemyDefaults('exam'),0,2,{'P5.1':1,'P2.1':.5})
 assert.equal(run.aiRules,AI_SCHOOL_MATCH_RULES)
 const enemy=run.side==='blue'?'red':'blue'
 assert.deepEqual(run.runtime!.battle!.bots[enemy].lessons,{'P2.1':.5,'P5.1':1});assert.equal(run.runtime!.battle!.bots[enemy].doctrineId,commanderDoctrine(opponent))
 assert.equal(run.runtime!.battle!.bots[run.side].lessonRules,undefined,"the player's seat has no AI lessons")
 // Client plays continuously; the server verifies from the stored JSON in bounded slices.
 const client=structuredClone(run),server=JSON.parse(JSON.stringify(run)),game=playerGameState(client)
 for(let i=0;i<300;i++)stepAcademyPlayer(client)
 while(playerGameState(server).tick<game.tick)verifyPlayerSlice(server,[],game.tick,Infinity,200)
 assert.equal(JSON.stringify(playerGameState(server)),JSON.stringify(game))
 assert.equal(JSON.stringify(server.runtime.battle.bots),JSON.stringify(client.runtime!.battle!.bots))
 sealPlayerBattle(client);assert.equal(server.runtime.battle.integrity,client.runtime!.battle!.integrity)
 assert.equal(server.runtime.battle.integrity,checkpointIntegrity(server.runtime.battle))
})

// ---- Academy check, D1 round trip and trust ------------------------------------------

test('check tasks: paired seeds, lesson on then off on the same seed, map and side',()=>{
 const check=createSchoolCheck('P5.1',.75,{'P2.1':.5,'P5.1':.3},2,NOW,3,60)
 assert.deepEqual(check.base,{'P2.1':.5},'the tested rule is removed from the base')
 const tasks=[];let c=check
 for(let t=nextCheckTask(c);t;t=nextCheckTask(c)){tasks.push(t);c=recordCheckBattle(c,t,{score:t.arm==='on'?.6:.5,seconds:60,endReason:null,learnerMarks:t.arm==='on'?{}:{'P5.1':'violated-costly'},opponentMarks:{}})}
 assert.equal(tasks.length,6)
 for(let p=0;p<3;p++){const [on,off]=[tasks[2*p],tasks[2*p+1]];assert.equal(on.arm,'on');assert.equal(off.arm,'off');assert.equal(on.seed,off.seed);assert.equal(on.mapId,off.mapId);assert.equal(on.learnerSide,off.learnerSide)
  assert.deepEqual(on.learner.lessons,{'P2.1':.5,'P5.1':.75});assert.deepEqual(off.learner.lessons,{'P2.1':.5});assert.deepEqual(on.opponent,off.opponent)}
 assert.deepEqual(summarizeCheck(c),{pairs:3,scoreOn:.6,scoreOff:.5,violationsOn:0,violationsOff:1,strength:.75})
 const survey=surveyTask(['friendly:0','enemy:4'],id=>id==='enemy:4'?{'P2.1':1}:{},7,60)!
 assert.notEqual(survey.learner.id,survey.opponent.id)
})

const fakeBench=(better:boolean):SchoolBench=>task=>({score:task.arm==='on'?(better?.6:.3):.5,seconds:task.horizonSeconds,endReason:null,
 learnerMarks:task.arm==='off'||!better?{'P5.1':'violated-costly','P2.1':'complies'}:{'P2.1':'violated-ok'},opponentMarks:{'P4.1':'violated-ok'}})

test('school adoption flow in D1 with a deterministic fake bench: evidence → check → adopted revision',async t=>{
 const {db,sqlite}=d1();t.after(()=>sqlite.close())
 assert.equal(await runSchoolStep(db,UID,NOW,{bench:fakeBench(true),survey:false}),'idle','nothing to check')
 await recordServerEvidence(db,UID,'battle-1','enemy:3',{'P5.1':'violated-costly'},NOW)
 assert.equal(await recordServerEvidence(db,UID,'battle-1','enemy:3',{'P5.1':'violated-costly'},NOW),null,'a battle counts once')
 await recordServerEvidence(db,UID,'battle-2','friendly:1',{'P5.1':'violated-costly'},NOW)
 assert.equal((await readSchool(db,UID))!.school.candidates['P5.1']!.state,'queued')
 const steps:string[]=[]
 for(let i=0;i<20;i++){const r=await runSchoolStep(db,UID,NOW+i,{bench:fakeBench(true),survey:false});steps.push(r);if(r==='decided')break}
 assert.equal(steps.filter(s=>s==='check').length,AI_SCHOOL_CONFIG.pairs*2-1);assert.equal(steps.at(-1),'decided')
 const {school}=(await readSchool(db,UID))!
 assert.equal(school.version,1);assert.ok(school.lessons['P5.1']);assert.equal(school.lessons['P5.1']!.check!.violationsOn,0);assert.equal(school.lessons['P5.1']!.check!.violationsOff,1)
 assert.equal(school.active,undefined)
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM ai_school_revisions WHERE uid=?').get(UID)!.n,1,'the adopted revision is kept')
 // Other rules seen in the check battles are server evidence too.
 assert.ok((school.evidence['P2.1']?.server??0)>0)
 const lessonsOf=(await academyLessonsFor(db,UID))!
 assert.deepEqual(lessonsOf('enemy:7'),{'P5.1':proposedStrength(1)},'every Academy commander gets the school lesson at match creation')
 // A survey battle records server evidence and personal lessons for both commanders.
 assert.equal(await runSchoolStep(db,UID,NOW+100,{bench:fakeBench(true)}),'survey')
 const after=(await readSchool(db,UID))!.school
 assert.equal(Object.keys(after.personal).length,2)
 assert.ok(Object.values(after.personal).some(p=>p.strengths['P4.1']===.25))
})

test('a check that makes the score worse is rejected and nothing enters the school',async t=>{
 const {db,sqlite}=d1();t.after(()=>sqlite.close())
 await recordServerEvidence(db,UID,'b1','enemy:3',{'P5.1':'violated-costly'},NOW)
 await recordServerEvidence(db,UID,'b2','enemy:3',{'P5.1':'violated-costly'},NOW)
 for(let i=0;i<20;i++)if(await runSchoolStep(db,UID,NOW+i,{bench:fakeBench(false),survey:false})==='decided')break
 const {school}=(await readSchool(db,UID))!
 assert.equal(school.version,0);assert.deepEqual(school.lessons,{});assert.equal(school.candidates['P5.1']!.state,'rejected')
 assert.equal(school.history.at(-1)!.decision,'rejected')
})

test('the server never accepts client strengths: marks only, once per battle, daily limit',async t=>{
 const {db,sqlite}=d1();t.after(()=>sqlite.close())
 const call=(body:unknown)=>handleAiSchool({db,uid:UID,now:NOW,...post(body)})
 await assert.rejects(call({action:'evidence',battle:'b1',commander:'training',marks:{'P5.1':'violated-costly'},strengths:{'P5.1':1}}),/Проверьте/)
 await assert.rejects(call({action:'evidence',battle:'b1',commander:'training',marks:{'P5.1':1}}),/Проверьте/)
 await assert.rejects(call({action:'evidence',battle:'b1',commander:'enemy:1',marks:{'P5.1':'violated-costly'}}),/Проверьте/,'only the training commander is client-reported')
 const ok=await call({action:'evidence',battle:'b1',commander:'training',marks:{'P5.1':'violated-costly'}}) as any
 assert.equal(ok.accepted,true);assert.deepEqual(ok.school.lessons,{},'evidence never sets a lesson')
 assert.equal((await call({action:'evidence',battle:'b1',commander:'training',marks:{'P5.1':'violated-costly'}}) as any).reason,'duplicate')
 for(let i=2;i<=AI_SCHOOL_CONFIG.clientDaily;i++)await call({action:'evidence',battle:`b${i}`,commander:'training',marks:{'P5.1':'complies'}})
 assert.equal((await call({action:'evidence',battle:'over',commander:'training',marks:{'P5.1':'violated-costly'}}) as any).reason,'daily-limit')
 const view=await handleAiSchool({db,uid:UID,now:NOW,request:{method:'GET'} as Request,body:{}}) as any
 assert.equal(view.available,true);assert.equal(view.school.evidence['P5.1'].client,AI_SCHOOL_CONFIG.clientDaily)
 // Without the table the school is unavailable and matches keep the historical controllers.
 const bare={prepare:(sql:string)=>({bind:()=>({first:async()=>{throw new Error('D1_ERROR: no such table: ai_school: SQLITE_ERROR')},run:async()=>{throw new Error('no such table')}})})}
 assert.equal(await academyLessonsFor(bare,UID),undefined)
 assert.equal(await runSchoolStep(bare,UID,NOW),'unavailable')
})

// ---- Visibility ----------------------------------------------------------------------

test('report and Academy show school, personal and under-check lessons; the recording keeps the school part',()=>{
 const school={version:2,lessons:{'P14.1':{strength:.75,adoptedAt:Date.UTC(2026,11,18),pairs:4,violationsOn:0,violationsOff:.5}},checking:['P5.1' as const]}
 assert.match(aiLessonOriginHtml('P14.1',school,true),/Урок школы Академии.*18\.12\.2026.*пар боёв 4, нарушения 0% с уроком против 50%/)
 assert.match(aiLessonOriginHtml('P5.1',school,true),/На проверке Академии/)
 assert.match(aiLessonOriginHtml('P2.1',school,true),/Личный урок комбата/)
 assert.match(aiLessonsAppliedHtml({'P14.1':.75},school),/школа Академии/)
 let s=recordSchoolEvidence(emptySchool(),{commander:'a',source:'server',at:1,marks:{'P5.1':'violated-costly'}}).school
 s=recordSchoolEvidence(s,{commander:'a',source:'server',at:2,marks:{'P5.1':'violated-costly'}}).school
 s=applySchoolDecision(s,'P14.1',{pairs:4,scoreOn:.5,scoreOff:.5,violationsOn:0,violationsOff:.5,strength:.75},Date.UTC(2026,11,18)).school
 const html=aiSchoolMarkup(publicSchool(s))
 assert.match(html,/Школа ИИ-комбатов/);assert.match(html,/охрана орудия.*принят 18\.12\.2026/);assert.match(html,/не ставить пост рядом с противником.*в очереди на проверку/)
 const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',1)}),frames=[captureReplayFrame(g,false)]
 const recording=normalizeReplayRecording({revision:2,authoritative:true,mapId:'flat-v1',tickMs:50,durationSeconds:1,blueNickname:'B',redNickname:'R',frames,
  aiLessons:{revision:1,side:'red',commander:'training',before:{'P14.1':.75},school}} as any)
 assert.deepEqual(recording?.aiLessons?.school,school)
 const bad=normalizeReplayRecording({revision:2,authoritative:true,mapId:'flat-v1',tickMs:50,durationSeconds:1,blueNickname:'B',redNickname:'R',frames,
  aiLessons:{revision:1,side:'red',commander:'training',before:{},school:{version:1,lessons:{X:{strength:2}}}}} as any)
 assert.ok(bad?.aiLessons);assert.equal(bad?.aiLessons?.school,undefined,'a malformed school part is dropped, not the replay')
})

test('the real check bench is deterministic and reviews the learner side',()=>{
 const check=createSchoolCheck('P2.1',1,{},0,NOW,1,20),task=nextCheckTask(check)!
 const a=playSchoolBattle(task),b=playSchoolBattle(structuredClone(task))
 assert.deepEqual(a,b,'same seed, same controllers: same result')
 assert.ok(a.score>=0&&a.score<=1);assert.equal(a.seconds,20)
 assert.ok(validSchoolMarks(a.learnerMarks)&&validSchoolMarks(a.opponentMarks))
})

test('migration 0035 creates the school tables only, append-only and journaled',()=>{
 const sql=readFileSync('drizzle/0035_ai_school.sql','utf8')
 for(const table of ['ai_school','ai_school_revisions','ai_school_evidence'])assert.match(sql,new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\(`))
 assert.doesNotMatch(sql,/\b(DROP|DELETE|UPDATE|REPLACE|ALTER)\b/i)
 const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8'))
 assert.equal(journal.entries.at(-1).tag,'0035_ai_school')
})
