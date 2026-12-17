import test from 'node:test'
import assert from 'node:assert/strict'
import {auth} from '../src/firebase/config'
import {AcademyPlayerClient} from '../src/game/academy/player-client'
import {createPlayerChampionship,playerGameState,stepAcademyPlayer,verifyPlayerSlice,sealPlayerBattle,PLAYER_STEP_MAX_TICKS,type AcademyPlayerGame} from '../src/game/academy/player-runtime'
import {createTournament,tournamentFixtures,playerFixture,checkpointIntegrity,validateTournamentCheckpoint} from '../src/game/academy/benchmarks'
import {enemyDefaults} from '../src/core/enemy-ai'

// Championship matches against a combat are confirmed by the server in slices
// (player-step). On 16-17 Dec 2026 two such matches stopped: the client ran
// 600 ticks ahead of the last confirmation and paused, and every later request
// had to verify up to 600 ticks at once. These tests pin the bounded slice,
// the catch-up and the per-tick cost of the real championship bout.

const season=createTournament('exam',20000,4,2)
const fixtures=tournamentFixtures(season.seedOffset,4,2).filter(playerFixture)
const championship=(index:number,id='match')=>createPlayerChampionship(id,season.id,fixtures[index],enemyDefaults('exam'),0,season.defenseRules??0)

test('championship bouts run to the end for both seats with bounded per-tick cost',()=>{
 const seats=new Set<string>()
 for(const index of [0,1,2,3]){
  const run=championship(index),game=playerGameState(run);seats.add(run.side)
  const costs:number[]=[],started=performance.now()
  let previous=game.tick
  while(run.status==='active'&&game.tick<20*60*20){
   const t=performance.now();stepAcademyPlayer(run);costs.push(performance.now()-t)
   assert.equal(game.tick,previous+1,'every step advances the match');previous=game.tick
  }
  assert.equal(run.status,'done',`fixture ${index} ends (captured/destroyed) within 20 game minutes`)
  assert.ok(run.result?.bout,'the result carries the bout')
  validateTournamentCheckpoint(run.runtime!.battle!)
  const third=Math.max(1,Math.floor(costs.length/3)),mean=(xs:number[])=>xs.reduce((a,b)=>a+b,0)/Math.max(1,xs.length)
  const early=mean(costs.slice(0,third)),late=mean(costs.slice(-third)),sorted=[...costs].sort((a,b)=>a-b)
  // Loose ceilings: the suite runs many processes at once. Measured on the
  // reference machine: mean 0.6-0.9 ms, p99 under 5 ms.
  assert.ok(mean(costs)<15,`mean tick ${mean(costs).toFixed(2)} ms`)
  assert.ok(late<Math.max(6*early,3),`late ticks ${late.toFixed(2)} ms vs early ${early.toFixed(2)} ms: no growth`)
  assert.ok(sorted[Math.floor(sorted.length*.99)]<100,'no stalled tick')
  assert.ok(performance.now()-started<60000,'the whole bout fits the time budget')
 }
 assert.deepEqual([...seats].sort(),['blue','red'],'both player seats are covered')
})

test('a bounded server slice confirms the same state and a valid checkpoint as continuous play',()=>{
 const client=championship(1,'slice'),server=structuredClone(client),game=playerGameState(client)
 for(let i=0;i<500;i++)stepAcademyPlayer(client)
 const progress:number[]=[]
 while(playerGameState(server).tick<game.tick){
  const before=playerGameState(server).tick
  verifyPlayerSlice(server,[],game.tick,Infinity,PLAYER_STEP_MAX_TICKS)
  progress.push(playerGameState(server).tick-before)
  validateTournamentCheckpoint(server.runtime!.battle!)
 }
 assert.deepEqual(progress,[200,200,100],'each request verifies at most PLAYER_STEP_MAX_TICKS')
 assert.equal(JSON.stringify(playerGameState(server)),JSON.stringify(game))
 sealPlayerBattle(client)
 assert.equal(server.runtime!.battle!.integrity,client.runtime!.battle!.integrity)
 assert.equal(server.runtime!.battle!.integrity,checkpointIntegrity(server.runtime!.battle!))
})

/** Fake host: verifies like the Worker and fails any request that would have to
 * verify more than `cpuTicks` (a request killed by the host saves nothing). */
function host(server:AcademyPlayerGame,cpuTicks:number){
 const state={down:false,calls:0,failed:0}
 const fetch=async(_url:any,init:any)=>{
  state.calls++;const body=JSON.parse(init.body),from=playerGameState(server).tick
  const slice=Math.min(body.tick,from+PLAYER_STEP_MAX_TICKS)-from
  if(state.down||slice>cpuTicks){state.failed++;return Response.json({error:'Worker exceeded resource limits'},{status:503})}
  const copy=structuredClone(server);verifyPlayerSlice(copy,body.commands,body.tick,Infinity,PLAYER_STEP_MAX_TICKS);Object.assign(server,copy)
  return Response.json({tick:playerGameState(server).tick,ackSeq:server.ackSeq,status:server.status,result:server.result})
 }
 return {state,fetch}
}

test('after an outage the paused client catches up in bounded requests and resumes',async t=>{
 let now=1_000_000
 const data=new Map<string,string>(),oldStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),oldUser=auth.currentUser
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>data.set(key,value)}})
 ;(auth as any).currentUser={uid:'owner',getIdToken:async()=>'test-only'}
 t.after(()=>{(auth as any).currentUser=oldUser;if(oldStorage)Object.defineProperty(globalThis,'localStorage',oldStorage);else delete (globalThis as any).localStorage})
 t.mock.method(Date,'now',()=>now)
 const run=championship(0,'outage'),server=structuredClone(run)
 // The host can verify 300 ticks per request: enough for normal play, not for
 // the 600-tick backlog the old protocol requested after any outage.
 const fake=host(server,300);t.mock.method(globalThis,'fetch',fake.fetch)
 const client=new AcademyPlayerClient(run,'owner')
 const settle=async()=>{for(let i=0;i<4;i++)await new Promise(resolve=>setImmediate(resolve))}
 const frame=async()=>{client.step();await settle()}
 fake.state.down=true
 for(let i=0;i<700;i++){await frame();now+=50}
 assert.equal(client.game.tick-client.confirmedTick,600,'the outage pauses play 30 s ahead of the server')
 fake.state.down=false
 let frames=0
 while(client.game.tick-client.confirmedTick>=600&&frames<400){await frame();now+=50;frames++}
 assert.ok(client.game.tick-client.confirmedTick<600,'play resumes once the host is back')
 for(let i=0;i<400;i++){await frame();now+=50}
 assert.ok(client.game.tick-client.confirmedTick<=200,`backlog drained: ${client.game.tick-client.confirmedTick} ticks unconfirmed`)
 assert.ok(fake.state.calls-fake.state.failed>=4,'several bounded confirmations, not one oversized request')
})

// ── Save conflicts with background Academy work ───────────────────────────────
import {emptyAcademy} from '../src/game/academy/domain'
import {handleAcademyPlayer,PLAYER_STEP_SAVE_ATTEMPTS} from '../server/academy-player'

function playerAccount(){
 const state:any=emptyAcademy(),season=createTournament('exam',20000,4,2),fixture=tournamentFixtures(season.seedOffset,4,2)[0]
 const run=createPlayerChampionship('conflict',season.id,fixture,enemyDefaults('exam'),0,season.defenseRules??0)
 season.status='running';season.playerSessionId=run.id;state.tournaments=[season];state.playerGames=[run]
 return {state,run}
}

test('player-step survives repeated save conflicts from background work and keeps both writes',async()=>{
 const {state:initial,run}=playerAccount(),control=structuredClone(run)
 let state=initial,conflicts=0,saves=0
 const deps={archived:async()=>undefined,read:async()=>structuredClone(state),base:async()=>({}),completed:()=>{},
  save:async(_db:any,_uid:string,next:any)=>{
   saves++
   // A background job commits first: another field of the same account changes.
   if(conflicts<PLAYER_STEP_SAVE_ATTEMPTS-2){conflicts++;state={...structuredClone(state),selected:`friendly:${conflicts%9}`,backgroundMarker:conflicts};throw Object.assign(new Error('Академия обновилась'),{status:409})}
   state=structuredClone(next)
  }}
 const result:any=await handleAcademyPlayer({db:null,uid:'owner',now:1,body:{institution:'academy',action:'player-step',id:run.id,tick:150,commands:[]}},deps as any)
 verifyPlayerSlice(control,[],150,Infinity,PLAYER_STEP_MAX_TICKS)
 assert.equal(result.tick,150);assert.equal(conflicts,PLAYER_STEP_SAVE_ATTEMPTS-2);assert.equal(saves,PLAYER_STEP_SAVE_ATTEMPTS-1)
 assert.equal(state.backgroundMarker,conflicts,'the background write is kept')
 assert.equal(JSON.stringify(playerGameState(state.playerGames[0])),JSON.stringify(playerGameState(control)))
 validateTournamentCheckpoint(state.playerGames[0].runtime.battle)
})

test('a conflict from another confirmation of the same match is verified again, not overwritten',async()=>{
 const {state:initial,run}=playerAccount(),control=structuredClone(run)
 let state=initial,raced=false
 const deps={archived:async()=>undefined,read:async()=>structuredClone(state),base:async()=>({}),completed:()=>{},
  save:async(_db:any,_uid:string,next:any)=>{
   if(!raced){raced=true;const other=structuredClone(state);verifyPlayerSlice(other.playerGames[0],[],80,Infinity,PLAYER_STEP_MAX_TICKS);state=other;throw Object.assign(new Error('Академия обновилась'),{status:409})}
   state=structuredClone(next)
  }}
 const result:any=await handleAcademyPlayer({db:null,uid:'owner',now:1,body:{institution:'academy',action:'player-step',id:run.id,tick:150,commands:[]}},deps as any)
 verifyPlayerSlice(control,[],150,Infinity,PLAYER_STEP_MAX_TICKS)
 assert.equal(result.tick,150)
 assert.equal(JSON.stringify(playerGameState(state.playerGames[0])),JSON.stringify(playerGameState(control)))
})

test('player-resume returns the confirmed run without creating or changing anything',async()=>{
 const {state}=playerAccount();let saves=0
 const deps={archived:async()=>undefined,read:async()=>structuredClone(state),base:async()=>{throw Error('no new match')},completed:()=>{},save:async()=>{saves++}}
 const call=(id:string)=>handleAcademyPlayer({db:null,uid:'owner',now:1,body:{institution:'academy',action:'player-resume',id}},deps as any)
 const resumed:any=await call('conflict');assert.equal(resumed.game.id,'conflict');assert.equal(playerGameState(resumed.game).tick,0)
 await assert.rejects(call('missing'),(e:any)=>e.status===404);assert.equal(saves,0)
})

// ── Client recovery from rejected or failing confirmations ────────────────────
function clientHarness(t:any){
 let now=5_000_000
 const data=new Map<string,string>(),oldStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),oldUser=auth.currentUser
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>data.set(key,value)}})
 ;(auth as any).currentUser={uid:'owner',getIdToken:async()=>'test-only'}
 t.after(()=>{(auth as any).currentUser=oldUser;if(oldStorage)Object.defineProperty(globalThis,'localStorage',oldStorage);else delete (globalThis as any).localStorage})
 t.mock.method(Date,'now',()=>now)
 const settle=async()=>{for(let i=0;i<6;i++)await new Promise(resolve=>setImmediate(resolve))}
 return {advance:(ms:number)=>{now+=ms},settle}
}

test('a rejected slice reloads the confirmed match, drops the refused orders and play continues',async t=>{
 const h=clientHarness(t),run=championship(2,'rejected'),server=structuredClone(run)
 const rejectOrders=true;let loads=0
 t.mock.method(globalThis,'fetch',async(_url:any,init:any)=>{
  const body=JSON.parse(init.body)
  if(rejectOrders&&body.commands.length)return Response.json({error:'Движок не подтвердил приказ'},{status:400})
  verifyPlayerSlice(server,body.commands,body.tick,Infinity,PLAYER_STEP_MAX_TICKS)
  return Response.json({tick:playerGameState(server).tick,ackSeq:server.ackSeq,status:server.status,result:server.result})
 })
 const client=new AcademyPlayerClient(run,'owner',async()=>{loads++;return structuredClone(server)})
 for(let i=0;i<40;i++)client.step()
 const base=client.run.side==='blue'?client.game.blueBases[0]:client.game.redBases[0]
 assert.ok(client.issue({type:'deploy',payload:{fromX:base.x,fromY:base.y,toX:base.x,toY:client.run.side==='blue'?14:5,percentage:25}}))
 for(let round=0;round<6&&client.pending.length;round++){await client.sync().catch(()=>{});await h.settle();h.advance(11000)}
 assert.equal(loads,2,'first reload replays the order, the second drops it')
 assert.equal(client.pending.length,0);assert.equal(client.fatal,'')
 const before=client.game.tick;for(let i=0;i<20;i++){client.step();await h.settle()}
 assert.ok(client.game.tick>before,'play continues after recovery')
})

test('permanent rejection or a missing match stops play with a reason; leaving never waits long',async t=>{
 const h=clientHarness(t),run=championship(2,'dead')
 t.mock.method(globalThis,'fetch',async()=>Response.json({error:'Неверный журнал приказов'},{status:400}))
 const client=new AcademyPlayerClient(run,'owner',async()=>structuredClone(run))
 for(let round=0;round<5&&!client.fatal;round++){await client.sync().catch(()=>{});await h.settle();h.advance(11000)}
 assert.match(client.fatal,/нельзя продолжить/);const tick=client.game.tick;client.step();assert.equal(client.game.tick,tick,'a stopped match does not advance')
 await assert.rejects(client.flush(),/нельзя продолжить/)
 const gone=new AcademyPlayerClient(championship(2,'gone'),'owner',async()=>{throw Object.assign(new Error('не найдена'),{status:404})})
 await gone.resync().catch(()=>{});assert.match(gone.fatal,/не найден/)
 // A hanging server: flush gives up at its limit instead of waiting for it.
 t.mock.method(globalThis,'fetch',()=>new Promise(resolve=>setTimeout(()=>resolve(Response.json({error:'timeout'},{status:503})),400)))
 const slow=new AcademyPlayerClient(championship(2,'slow'),'owner',async()=>{throw Error('offline')})
 for(let i=0;i<5;i++)slow.step()
 const started=performance.now();await assert.rejects(slow.flush(50));assert.ok(performance.now()-started<350,'flush is bounded')
 await new Promise(resolve=>setTimeout(resolve,450))
})

test('waiting is reported while the client is held for the server',async t=>{
 const h=clientHarness(t),run=championship(0,'held')
 t.mock.method(globalThis,'fetch',async()=>Response.json({error:'Worker exceeded resource limits'},{status:503}))
 const client=new AcademyPlayerClient(run,'owner',async()=>{throw Error('offline')})
 assert.equal(client.waiting,false)
 for(let i=0;i<5;i++){client.step();await h.settle()}
 assert.equal(client.waiting,true,'a failed confirmation shows the waiting status')
})
