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
