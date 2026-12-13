import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {emptyAcademy,COMMANDERS,ACADEMY_RULES} from '../src/game/academy/domain'
import {createTournament,tournamentFixtures,tournamentRoster,advanceTournament,playerFixture,startTournamentBout,advanceTournamentBout} from '../src/game/academy/benchmarks'
import {championshipTable,tournamentDue,championshipActivity} from '../src/game/academy/championship'
import {createPlayerLesson,createPlayerChampionship,playerGameState,stepAcademyPlayer,applyAcademyPlayerAction,verifyPlayerSlice,strongestAcademyCommander} from '../src/game/academy/player-runtime'
import {enemyDefaults} from '../src/core/enemy-ai'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {migrateAcademyCurriculum,learnFromChampionshipBout} from '../server/academy'
import {handleAcademyPlayer} from '../server/academy-player'
import {recordTournamentCareer} from '../src/game/academy/career'
import {academyChampionshipMarkup} from '../src/ui/academyChampionship'
import {CURRICULUM} from '../src/game/academy/curriculum'
import {prepareAcademyArchive} from '../server/academy-history.mjs'
const policy=enemyDefaults('exam')
function tacticalDatabase(){
 const sql=new DatabaseSync(':memory:')
 const db={prepare(query:string){
  const stmt=sql.prepare(query);let args:any[]=[]
  return {bind(...values:any[]){args=values;return this},async first(){return stmt.get(...args)??null},async all(){return {results:stmt.all(...args)}},async run(){return {meta:{changes:Number(stmt.run(...args).changes)}}}}
 }}
 return {db,close:()=>sql.close()}
}
test('20 participants have 380 distinct paired fixtures, equal sides and 38 matches each',()=>{
 const fixtures=tournamentFixtures(40000,4);assert.equal(fixtures.length,380)
 for(const id of tournamentRoster(4)){assert.equal(fixtures.filter(f=>f.blue===id).length,19);assert.equal(fixtures.filter(f=>f.red===id).length,19)}
 for(let i=0;i<190;i++){const a=fixtures[i],b=fixtures[i+190];assert.equal(a.blue,b.red);assert.equal(a.red,b.blue);assert.equal(a.seed,b.seed);assert.equal(a.mapId,b.mapId)}
 assert.equal(new Set(fixtures.map(f=>`${f.blue}/${f.red}`)).size,380);assert.equal(tournamentFixtures(40000,3).length,306)
 const run=createTournament('exam',40000,4);assert.equal(run.total,380);assert.equal(championshipTable(run).standings.length,20)
 assert.ok(playerFixture(fixtures[0]));assert.equal(tournamentDue(run,Date.now()),false);assert.equal(championshipActivity(run).phase,'player')
 assert.equal(advanceTournament(run,Object.fromEntries(COMMANDERS.map(c=>[c.id,policy]))).completed,0)
 const markup=academyChampionshipMarkup(run,{busy:false,running:true,limit:20});assert.match(markup,/data-player-championship/);assert.match(markup,/ИИ-комбриг/);assert.match(markup,/data-championship-row="player"/)
})
test('old season and ongoing checkpoint survive migration as history',()=>{
 const state=emptyAcademy(),old=createTournament('exam',123);old.status='running';old.checkpoint=startTournamentBout(tournamentFixtures(123)[0],{},'exam');state.tournaments=[old]
 const original=structuredClone(old.checkpoint);assert.ok(migrateAcademyCurriculum(state,200));assert.equal(state.tournaments[0].status,'archived');assert.deepEqual(state.tournaments[0].checkpoint,original)
 assert.equal(state.tournaments[1].suiteVersion,4);assert.equal(state.tournaments[1].previousSeasonId,old.id);assert.equal(migrateAcademyCurriculum(state,201),false)
})
test('player commands and checkpoint resume deterministically for both tournament sides',()=>{
 for(const index of [0,190]){
  const f=tournamentFixtures(987,4)[index],client=createPlayerChampionship(`p${index}`,'season',f,policy,100),server=structuredClone(client),g=playerGameState(client),base=client.side==='blue'?g.blueBases[0]:g.redBases[0]
  const action={type:'deploy',payload:{fromX:base.x,fromY:base.y,toX:base.x,toY:client.side==='blue'?14:5,percentage:25}}
  assert.equal(applyAcademyPlayerAction(client,action),true);const commands=[{seq:1,tick:0,action}]
  for(let i=0;i<180;i++)stepAcademyPlayer(client)
  verifyPlayerSlice(server,commands,90,Infinity);const resumed=JSON.parse(JSON.stringify(server));verifyPlayerSlice(resumed,commands,180,Infinity)
  assert.equal(JSON.stringify(playerGameState(resumed)),JSON.stringify(playerGameState(client)));assert.equal(resumed.ackSeq,1)
  const before=structuredClone(resumed);verifyPlayerSlice(resumed,commands,180,Infinity);assert.deepEqual(resumed,before)
  assert.throws(()=>verifyPlayerSlice(resumed,[{...commands[0],action:{...action,payload:{...action.payload,percentage:100}}}],180),/изменён/)
  assert.throws(()=>verifyPlayerSlice(resumed,[{seq:3,tick:180,action}],180),/последовательность/)
 }
})
test('53 lessons reuse scenario and real evidence, no idle false success; command constraints see human input',()=>{
 for(const skill of CURRICULUM){const run=createPlayerLesson(skill.id,skill.id,55,'enemy:4',policy,0);assert.equal(run.runtime?.scenario?.kind,skill.id);assert.equal(playerGameState(run).mySide,'red');for(let i=0;i<2;i++)stepAcademyPlayer(run);assert.notEqual(run.result?.title,'Попытка зачтена')}
 const run=createPlayerLesson('cap','skill-43',55,'enemy:4',policy,0),game=playerGameState(run),base=game.redBases[0]
 assert.ok(applyAcademyPlayerAction(run,{type:'deploy',payload:{fromX:base.x,fromY:base.y,toX:base.x,toY:7,percentage:100}}));assert.ok(run.runtime!.scenario!.command!.sent>0)
 const teacher=createPlayerLesson('same','skill-01',55,'enemy:4',policy,0),server=structuredClone(teacher)
 for(let i=0;i<60;i++)stepAcademyPlayer(teacher);verifyPlayerSlice(server,[],60,Infinity);assert.deepEqual(server.runtime,teacher.runtime)
})
test('brigadier is a persistent staff planner without additional troops, artillery or reserves',()=>{
 const fixture=tournamentFixtures(700,4).find(f=>f.blue==='brigadier-ai'&&f.red!=='player'||f.red==='brigadier-ai'&&f.blue!=='player')!
 const cp=startTournamentBout(fixture,{},'exam'),normal=initGameState('blue',{match:createMatchConfig(fixture.mapId,'blue',fixture.seed)})
 assert.deepEqual(cp.game.blueBases,normal.blueBases);assert.deepEqual(cp.game.redBases,normal.redBases);assert.equal(cp.game.blueArt.hp,normal.blueArt.hp)
 const step=advanceTournamentBout(cp,200,Infinity).checkpoint,side=fixture.blue==='brigadier-ai'?'blue':'red'
 assert.ok(step.brigadier?.[side]?.decisions);const resumed=advanceTournamentBout(JSON.parse(JSON.stringify(step)),100,Infinity).checkpoint,whole=advanceTournamentBout(cp,300,Infinity).checkpoint;assert.equal(JSON.stringify(resumed),JSON.stringify(whole))
})
test('player API rejects foreign IDs and client-declared winners, never forwards player to AI training',async t=>{
 const database=tacticalDatabase();t.after(database.close)
 let state=emptyAcademy();state.tournaments=[createTournament('exam',10,4)];let saved=0
 const deps={archived:async()=>undefined,read:async()=>structuredClone(state),save:async(_db:any,_uid:string,next:any)=>{state=structuredClone(next);saved++},base:async()=>({values:Object.fromEntries(COMMANDERS.map(c=>[c.id,{exam:policy}]))}),completed:(s:any,season:any,bout:any,now:number)=>{recordTournamentCareer(s,season,bout);learnFromChampionshipBout(s,season,bout,now)}}
 const call=(body:any)=>handleAcademyPlayer({db:database.db,uid:'owner',now:100,body:{institution:'academy',...body}},deps)
 const a=await call({action:'player-start',mode:'championship'}),b=await call({action:'player-start',mode:'championship'});assert.equal(a!.game!.id,b!.game!.id)
 await assert.rejects(call({action:'player-step',id:'someone-else',tick:10,commands:[]}),/вашем аккаунте/)
 await call({action:'player-step',id:a!.game!.id,tick:20,commands:[],winner:'red',status:'done'});assert.equal(state.tournaments[0].completed,0);assert.equal(state.playerGames![0].status,'active');assert.ok(saved>=3)
 await assert.rejects(call({action:'player-abandon',id:a!.game!.id}),/продолжения/)
 assert.equal(strongestAcademyCommander(state).id,state.selected);assert.match(strongestAcademyCommander(state).label,/не установлен/);assert.equal(state.playerGames![0].rulesVersion,ACADEMY_RULES)
 // Server-owned endgame fixture: the next real engine tick must record capture.
 const run=state.playerGames![0],game=playerGameState(run),gun=run.side==='blue'?game.redArt:game.blueArt
 gun.hp=.001;gun.moving=false;gun.targetX=null;gun.targetY=null
 game.outposts.push({id:'objective-contact',side:run.side,x:gun.x,y:gun.y,troops:100,level:4,range:4,size:4,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
 const result=await call({action:'player-step',id:run.id,tick:21,commands:[]})
 assert.equal(result!.status,'done');assert.equal(result!.result!.bout!.endReason,'captured');assert.equal(state.tournaments[0].completed,1)
 assert.equal(state.tournaments[0].results.length,1);assert.equal(state.playerGames![0].runtime,undefined)
 assert.equal(championshipTable(state.tournaments[0]).standings.find(r=>r.commander==='player')!.wins,1)
 const completed=structuredClone(state.tournaments[0])
 await call({action:'player-step',id:run.id,tick:21,commands:[]})
 assert.deepEqual(state.tournaments[0],completed,'retry must not advance the season or award Elo twice')
 assert.ok(state.jobs.every(j=>validAI(j.commander)))
})
const validAI=(id:string)=>COMMANDERS.some(c=>c.id===id)

test('finishing into the durable archive returns the victory and retries never award it twice',async t=>{
 const database=tacticalDatabase();t.after(database.close)
 let state=emptyAcademy(),writes=0,awards=0
 state.tournaments=[createTournament('exam',10,4)]
 const archive=new Map<string,string>()
 const db={prepare:(sql:string)=>{if(!sql.includes("kind='player-game'"))return database.db.prepare(sql);assert.match(sql,/uid=\? AND kind='player-game' AND id=\?/);return {bind:(uid:string,id:string)=>({first:async()=>archive.has(`${uid}:${id}`)?{payload:archive.get(`${uid}:${id}`)}:null})}}}
 const deps={read:async()=>structuredClone(state),save:async(_db:any,uid:string,next:any)=>{
  // Reproduce the real byte-pressure compaction of the first completed game.
  const packed=prepareAcademyArchive({...next,testPadding:'x'.repeat(1500000)})
  for(const entry of packed.entries)if(entry.kind==='player-game')archive.set(`${uid}:${entry.id}`,JSON.stringify(entry.payload))
  Object.assign(next,packed.state);state=structuredClone(next);writes++
 },base:async()=>({values:Object.fromEntries(COMMANDERS.map(c=>[c.id,{exam:policy}]))}),completed:()=>{awards++}}
 const call=(body:any,uid='owner')=>handleAcademyPlayer({db,uid,now:100,body:{institution:'academy',...body}},deps)
 const started=await call({action:'player-start',mode:'championship'}),run=state.playerGames![0],game=playerGameState(run),gun=run.side==='blue'?game.redArt:game.blueArt
 gun.hp=.001;gun.moving=false;gun.targetX=null;gun.targetY=null
 game.outposts.push({id:'capture',side:run.side,x:gun.x,y:gun.y,troops:100,level:4,range:4,size:4,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
 const request={action:'player-step',id:started!.game!.id,tick:1,commands:[]}
 const result=await call(request)
 assert.equal(result!.status,'done');assert.equal(result!.result!.bout!.winner,run.side)
 assert.equal(state.playerGames!.length,0);assert.ok(archive.has(`owner:${run.id}`))
 assert.equal(state.tournaments![0].completed,1);assert.equal(awards,1)
 const savedWrites=writes,snapshot=structuredClone(state)
 assert.deepEqual(await call(request),result)
 assert.equal(writes,savedWrites);assert.equal(awards,1);assert.deepEqual(state,snapshot)
 await assert.rejects(call(request,'other-account'),/вашем аккаунте/)
})
