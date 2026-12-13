import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {emptyAcademy,ACADEMY_RULES,tuningFingerprint,operationalAcademy,academyTuning,proposeLesson,type BehaviorVersion} from '../src/game/academy/domain'
import {defaultEnemyProfile,enemyDefaults} from '../src/core/enemy-ai'
import {behaviorProvenance,trainingBehaviorProvenance,battalionBehaviorEvidence} from '../src/game/academy/provenance'
import {observeCommanderField} from '../src/game/academy/field-observation'
import {bootstrapCareerHistory,recordBattleCareer,commanderCareer,academyOpponentRecommendation,lessonFieldEvidence} from '../src/game/academy/career'
import {archiveAcademyState,readAcademyHistory,prepareAcademyArchive,ACADEMY_ACCOUNT_BYTES} from '../server/academy-history.mjs'
import {memoryEpisode} from '../server/commander-memory.mjs'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {createTournament,tournamentFixtures} from '../src/game/academy/benchmarks'

function trained(){
 const state=emptyAcademy(),base=enemyDefaults('exam'),id='enemy:4' as const
 const lesson=proposeLesson(state,{id:'rear-proof',kind:'rear',summary:'Сохранение орудия',source:{type:'battle',id:'original',commander:id},at:1,evidenceIds:['hit']})
 const v={version:1,at:10,lessonIds:[lesson.id],rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(base),patch:{rearDefense:Math.min(100,base.rearDefense+10)},verification:{defenseRules:2,rulesVersion:ACADEMY_RULES,accepted:true,suiteVersion:4,reason:'Проверено'}} as BehaviorVersion
 // Ensure a changed field regardless of future default strength.
 v.patch.rearDefense=base.rearDefense===100?90:100
 state.commanders[id].versions.exam=[v];lesson.status='verified';lesson.verifiedBy=[id]
 const academy=operationalAcademy(state),actual=academyTuning(base,academy,id,'exam'),proof=behaviorProvenance(base,actual,academy,id,'exam')!
 return {state,base,id,lesson,v,academy,actual,proof}
}
function dbFixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync('drizzle/0013_academy.sql','utf8'))
 const db:any={prepare(query:string){const statement=sql.prepare(query);let args:any[]=[];return {bind(...a:any[]){args=a;return this},async first(){return statement.get(...args)??null},async all(){return {results:statement.all(...args)}},async run(){return {meta:{changes:Number(statement.run(...args).changes)}}}}},async batch(statements:any[]){sql.exec('BEGIN');try{const out=[];for(const st of statements)out.push(await st.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}}
 return {db,sql}
}
test('actual controller proof rejects overridden or historical policies and labels lower projection',()=>{
 const {state,base,id,academy,actual,proof}=trained()
 assert.equal(proof.version,1);assert.equal(proof.projected,false);assert.equal(proof.policyFingerprint,tuningFingerprint(actual))
 assert.equal(behaviorProvenance(base,{...actual,rearDefense:base.rearDefense},academy,id,'exam'),undefined)
 assert.equal(behaviorProvenance(base,actual,{...academy,rulesVersion:'old'},id,'exam'),undefined)
 const profile=defaultEnemyProfile();profile.academy={...academy,trainingBaselines:{[id]:{exam:base,basic:enemyDefaults('basic')}}}
 const lower=academyTuning(enemyDefaults('basic'),profile.academy,id,'basic'),p=trainingBehaviorProvenance(profile,'basic',id,lower)!
 assert.equal(p.projected,true);assert.equal(p.trainedDifficulty,'exam');assert.equal(p.policyFingerprint,tuningFingerprint(lower))
 state.commanders[id].versions.exam![0].revokedAt=12
 assert.equal(behaviorProvenance(base,actual,operationalAcademy(state),id,'exam'),undefined)
})
test('actual report evidence reaches career once; missing opportunity/version never completes field transfer',()=>{
 const {state,id,proof,lesson}=trained()
 const record:any={id:'real',side:'blue',academyCommanderId:id,behaviorProvenance:proof,durationSeconds:2,reason:'captured',outcome:'defeat',enemyLosses:3,ownLosses:4,finishedAt:20}
 const replay:any={authoritative:true,durationSeconds:2,frames:[{tick:0,seconds:0,artillery:[{side:'red',hp:9}]},{tick:40,seconds:2,artillery:[{side:'red',hp:6}]}]}
 const field=battalionBehaviorEvidence(record,replay)
 const episode=memoryEpisode({id:'real',title:'Долина · Поражение игрока',finishedAt:20,durationSeconds:2,battle:record,tactical:{},enemyTactical:{},...field},'battalion')
 assert.equal(recordBattleCareer(state,episode),true);assert.equal(recordBattleCareer(state,episode),false)
 assert.equal(commanderCareer(state,id).wins,1);assert.equal(commanderCareer(state,id).comparison.commanderWins,1)
 assert.equal(lessonFieldEvidence(state,id,lesson.id).improved,true)
 const event=state.careerEvents![0];event.skillChecks=[];assert.equal(lessonFieldEvidence(state,id,lesson.id).observed,false)
 event.skillChecks=field.skillChecks[id];event.behaviorProvenance={...proof,projected:true};assert.equal(lessonFieldEvidence(state,id,lesson.id).observed,false)
 event.behaviorProvenance=proof;event.skillChecks![0].recurrence=true;assert.equal(lessonFieldEvidence(state,id,lesson.id).improved,false)
 assert.deepEqual(battalionBehaviorEvidence({...record,behaviorProvenance:undefined},replay).behaviorProvenance,{})
 assert.deepEqual(battalionBehaviorEvidence(record,{...replay,recoveredFromSeconds:1}).skillChecks,{})
})
test('backfill counts actual terminal matches once without inventing historic policy versions',()=>{
 const state=emptyAcademy(),run=createTournament('exam',0),fixture=tournamentFixtures(0,3)[0]
 const metric:any={score:0,losses:3,gunLost:0,errors:0}
 run.results=[{fixture,seconds:120,winner:'blue',blue:metric,red:{...metric,gunLost:1},completedAt:30,endReason:'captured',matchRules:'objective-v1'}];run.completed=1;state.tournaments=[run]
 assert.equal(bootstrapCareerHistory(state),true);assert.equal(bootstrapCareerHistory(state),false)
 assert.equal(commanderCareer(state,fixture.blue).wins,1);assert.equal(commanderCareer(state,fixture.red).losses,1)
 assert.equal(state.careerEvents![0].behaviorProvenance,undefined)
 const recommend=academyOpponentRecommendation(state,[fixture.blue,fixture.red]);assert.equal(recommend.commander,fixture.blue);assert.equal(recommend.provisional,false)
 assert.equal(academyOpponentRecommendation(emptyAcademy()).provisional,true)
})
test('archived lifetime results and player comparisons survive duplicate report delivery across reload',async()=>{
 const {db,sql}=dbFixture();try{
  const state=emptyAcademy();for(let i=0;i<725;i++)recordBattleCareer(state,{id:`battle-${i}`,mode:'battalion',finishedAt:i+1,difficulty:'exam',sides:{enemy:{4:{known:true,outcome:i%2?'defeat':'victory',pressure:{rear:1},losses:2}}}})
  let saved=await archiveAcademyState(db,'owner',state,1000)
  const before=commanderCareer(saved,'enemy:4');assert.equal(before.played,725);assert.equal(before.comparison.battles,725);assert.equal(before.mistakes.rear,725)
  const archive=await readAcademyHistory(db,'owner',{kind:'career',commander:'enemy:4'});assert.equal(archive.entries.length,5)
  recordBattleCareer(saved,{id:'battle-0',mode:'battalion',finishedAt:1,sides:{enemy:{4:{known:true,outcome:'victory',pressure:{rear:1},losses:2}}}})
  saved=await archiveAcademyState(db,'owner',saved,1001);const after=commanderCareer(saved,'enemy:4')
  assert.equal(after.played,before.played);assert.equal(after.wins,before.wins);assert.deepEqual(after.comparison,before.comparison)
  assert.equal((await readAcademyHistory(db,'another',{kind:'career'})).entries.length,0)
 }finally{sql.close()}
})
test('byte budget archives full finished checkpoints before account cap while preserving active work',async()=>{
 const {db,sql}=dbFixture();try{
  const state=emptyAcademy();state.jobs=Array.from({length:100},(_,i)=>({id:`large-${i}`,state:'done',commander:'enemy:4',difficulty:'exam',lessonId:'proof',at:i,leaseUntil:0,checkpoint:{original:'Полная запись '.repeat(5000)}})) as any
  state.jobs.push({id:'active',state:'running',commander:'enemy:0',difficulty:'exam',lessonId:'active',at:100,leaseUntil:5000,checkpoint:{original:'active original'}} as any)
  const frozen=structuredClone(state.jobs.at(-1)),prepared=prepareAcademyArchive(state)
  assert.ok(Buffer.byteLength(JSON.stringify(prepared.state))<ACADEMY_ACCOUNT_BYTES)
  assert.ok(prepared.entries.length>0);assert.deepEqual(prepared.state.jobs.at(-1),frozen)
  const saved=await archiveAcademyState(db,'owner',state,1000)
  const count=Number(sql.prepare("SELECT count(*) n FROM academy_history WHERE kind='job'").get()!.n)
  assert.equal(count+saved.jobs.length,101);assert.deepEqual(saved.jobs.at(-1),frozen)
 }finally{sql.close()}
})
function game(){const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',4)});g.time=0;return g}
const column=(id:string,side:'blue'|'red',x:number,y:number,tx:number,ty:number,troops=20)=>({id,side,x,y,tx,ty,troops,arrived:false,range:3,size:2,path:[],pathIndex:0} as any)
const outpost=(id:string,side:'blue'|'red',x:number,y:number,troops=20)=>({id,side,x,y,troops,ready:true,range:3,size:2} as any)
test('recon field check requires observed exploration with scout survival, not an empty battlefield',()=>{
 const g=game();g.columns=[column('scout','blue',5,13,5,5,15)]
 const first=observeCommanderField(g,'blue');assert.ok(first.candidates.some(c=>c.kind==='recon'))
 g.time=3;g.columns[0].y=7
 const next=observeCommanderField(g,'blue',JSON.parse(JSON.stringify(first)))
 assert.ok(next.checks.some(c=>c.kind==='recon'&&!c.recurrence))
 assert.equal(observeCommanderField(game(),'blue').checks.length,0)
})
test('concentration field check links a supported advance to its defended target',()=>{
 const g=game();g.columns=[column('assault','blue',5,13,5,10)];g.outposts=[outpost('support','blue',5,12),outpost('defender','red',5,10)]
 const state=observeCommanderField(g,'blue');assert.ok(state.candidates.some(c=>c.kind==='concentration'))
 g.time=3;g.columns[0].y=10
 assert.ok(observeCommanderField(g,'blue',state).checks.some(c=>c.kind==='concentration'&&!c.recurrence))
})
test('flank field check requires a witnessed incursion and recorded response/outcome',()=>{
 const g=game();g.blueArt.x=5;g.blueArt.y=18;g.columns=[column('raid','red',1,13,1,18,30)];g.outposts=[outpost('screen','blue',1,14)]
 const state=observeCommanderField(g,'blue');assert.ok(state.candidates.some(c=>c.kind==='flank'))
 g.time=3;g.columns[0].troops=10
 assert.ok(observeCommanderField(g,'blue',state).checks.some(c=>c.kind==='flank'&&!c.recurrence))
})
