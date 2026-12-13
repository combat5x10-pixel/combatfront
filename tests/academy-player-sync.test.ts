import test from 'node:test'
import assert from 'node:assert/strict'
import {auth} from '../src/firebase/config'
import {AcademyPlayerClient} from '../src/game/academy/player-client'
import {createPlayerChampionship,playerGameState} from '../src/game/academy/player-runtime'
import {tournamentFixtures} from '../src/game/academy/benchmarks'
import {enemyDefaults} from '../src/core/enemy-ai'

test('failed player saves back off while paused, preserve commands, then acknowledge and resume',async t=>{
 let now=100000,calls=0,succeed=false
 const data=new Map<string,string>(),oldStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),oldUser=auth.currentUser
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>data.set(key,value)}})
 ;(auth as any).currentUser={uid:'owner',getIdToken:async()=>'test-only'}
 t.after(()=>{(auth as any).currentUser=oldUser;if(oldStorage)Object.defineProperty(globalThis,'localStorage',oldStorage);else delete (globalThis as any).localStorage})
 t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'fetch',async(_url:any,init:any)=>{
  calls++;const body=JSON.parse(init.body)
  return succeed?Response.json({tick:body.tick,ackSeq:body.commands.at(-1)?.seq??0,status:'active'}):Response.json({error:'Профиль Академии достиг предела активных материалов.'},{status:413})
 })
 const run=createPlayerChampionship('paused','season',tournamentFixtures(99,4)[0],enemyDefaults('exam'),0)
 const client=new AcademyPlayerClient(run,'owner'),game=client.game,base=client.run.side==='blue'?game.blueBases[0]:game.redBases[0]
 assert.ok(client.issue({type:'deploy',payload:{fromX:base.x,fromY:base.y,toX:base.x,toY:client.run.side==='blue'?14:5,percentage:25}}))
 game.tick=600;game.time=30
 await assert.rejects(client.sync(),/предела/)
 for(let i=0;i<200;i++)client.step()
 assert.equal(calls,1);assert.equal(game.tick,600);assert.equal(client.pending.length,1)
 assert.match(client.error,/предела/,'the actual failure is not replaced every frame by a generic pause')
 const saved=JSON.parse(data.get(client.key)!);assert.equal(saved.commands.length,1);assert.equal(saved.tick,600)
 now+=5000;client.step();await assert.rejects(client.sync(),/предела/);assert.equal(calls,2)
 now+=9999;for(let i=0;i<200;i++)client.step();assert.equal(calls,2)
 succeed=true;now++;client.step();await client.sync()
 assert.equal(calls,3);assert.equal(client.confirmedTick,600);assert.equal(client.pending.length,0);assert.equal(client.error,'')
 client.step();assert.equal(playerGameState(client.run).tick,601);assert.equal(calls,3)
 assert.equal(JSON.parse(data.get(client.key)!).commands.length,0)
})
