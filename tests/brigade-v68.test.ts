import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade,applyBrigadeCommand,initialReserve} from '../src/game/brigade/model'
import {tickCommander} from '../src/game/brigade/commander-ai'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {defaultEnemyProfile,enemyTuning} from '../src/core/enemy-ai'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState,canSideObserveCell} from '../src/core/mechanics/mechanic1/update'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
const post=(id:string,side:'blue'|'red',x:number,y:number,troops=30):Outpost=>({id,side,x,y,troops,level:3,range:3,size:3,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
function state(){
 const s=createBrigade({count:9,seed:68,difficulty:'exam',officers:'ai',enemyProfile:defaultEnemyProfile()})
 for(const sec of s.sectors)sec.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',68)})
 s.commanderBots={red:{lastAction:0,nextDecision:0,lastReinforcement:0}}
 return s
}
const decide=(s:ReturnType<typeof state>)=>{s.time+=1;return tickCommander(s,'red')}

test('maximum battalions advance without a brigade attack order; explicit defense remains binding',()=>{
 for(const defend of [false,true]){
  const s=state(),sec=s.sectors[0],g=sec.game
  g.redBases.forEach(b=>b.troops=0);g.blueBases.forEach(b=>b.troops=0)
  g.outposts.push(post('initiative','red',4,9,120))
  // Disable fixed screens in this fixture to isolate the former midfield wall.
  Object.assign(s.config.enemyProfile!.levels.brigade.exam.staff,{flankDefense:0,rearDefense:0})
  if(defend)applyBrigadeCommand(s,{side:'red',sector:-1},{type:'order',sector:0,kind:'defend',from:{col:0,row:9},to:{col:9,row:9},percent:100})
  let crossed=false
  for(let i=0;i<600;i++){
   const actions=tickBattalion(s,0,'red')
   if(actions.some(a=>a.type==='deploy'&&a.payload.toY>9))crossed=true
   updateGameState(g,.1,{baseRegeneration:false})
  }
  assert.equal(crossed,!defend)
  assert.equal(sec.orders.red.attack,undefined)
 }
})

test('maximum commander covers both wings and retains contingency instead of emptying reserve into RO-05',()=>{
 const s=state(),commands=[]
 for(let i=0;i<12;i++){const c=decide(s);if(c)commands.push(c)}
 assert.deepEqual(commands.filter(c=>c.type==='rear').map(c=>c.to).sort(),[0,8])
 const reserved=s.reserve.red.reduce((a,b)=>a+b,0)+s.convoys.filter(c=>c.kind==='rear').reduce((n,c)=>n+c.amount,0)
 assert.ok(reserved>=initialReserve(9)*enemyTuning(s.config.enemyProfile,'brigade','exam').reservePercent/100)
 assert.ok(commands.some(c=>c.type==='order'&&c.kind==='attack')||s.convoys.some(c=>c.kind==='reinforce'))
})

test('visible flank concentration triggers reinforcement before reaching artillery; hidden forces cannot trigger it',()=>{
 const a=state(),b=state()
 const g=a.sectors[0].game;g.outposts.push(post('screen','red',0,7,10),post('flank','blue',0,9,90))
 assert.ok(canSideObserveCell(g,'red',0,9))
 assert.ok(Math.hypot(g.redArt.x,g.redArt.y-9)>3)
 const c=decide(a);assert.equal(c?.type,'reinforce');assert.equal((c as any).to,0)
 b.sectors[0].game.outposts.push(post('hidden','blue',9,16,900))
 const clean=state();assert.equal(canSideObserveCell(b.sectors[0].game,'red',9,16),false)
 assert.deepEqual(decide(b),decide(clean))
})

test('a stalled central main effort stops receiving fresh reserve and shifts to a free district',()=>{
 const s=state();s.time=40
 s.commanderBots!.red!.operation={sector:4,phase:'assault',since:1,reconsiderAt:60,progress:8,advancedAt:1}
 s.sectors[4].game.outposts.push(post('pinned','red',4,8,200),post('blocking','blue',4,11,100))
 assert.ok(canSideObserveCell(s.sectors[4].game,'red',4,11))
 // Opponent pins center, but is still outside the early-warning half.
 const commands=[];for(let i=0;i<6;i++){const c=decide(s);if(c)commands.push(c)}
 assert.notEqual(s.commanderBots!.red!.operation!.sector,4)
 assert.ok(!commands.some(c=>c.type==='reinforce'&&c.to===4))
})

test('a distant committed shipment is counted rather than dispatched a second time',()=>{
 const s=state(),g=s.sectors[0].game
 g.outposts.push(post('screen','red',0,7,10),post('flank','blue',0,9,90))
 s.convoys.push({id:100,side:'red',from:4,to:0,amount:300,kind:'reinforce',elapsed:0,duration:80})
 const commands=[];for(let i=0;i<4;i++){const c=decide(s);if(c)commands.push(c)}
 assert.ok(!commands.some(c=>c.type==='reinforce'&&c.to===0))
})
