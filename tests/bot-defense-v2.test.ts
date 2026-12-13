import test from 'node:test'
import assert from 'node:assert/strict'
import {createBotCtx,createDefenseBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import {currentContacts} from '../src/core/mechanics/mechanic1/terrain-experiment'
import {enemyDefaults} from '../src/core/enemy-ai'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
import type {Side} from '../src/core/types'

const post=(side:Side,id:string,x:number,y:number,troops:number):Outpost=>({id,side,x,y,troops,level:troops>=75?4:1,range:troops>=75?4:1,size:1,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
function defendedLane(revision:1|2,side:Side='red'){
 const g=initGameState(side==='red'?'blue':'red',{match:createMatchConfig('flat-v1','blue',731)})
 const row=(d:number)=>side==='red'?d:19-d,enemy=side==='red'?'blue':'red'
 for(const b of [...g.blueBases,...g.redBases])b.troops=0
 g.time=10;g.tick=200;g.redArtReload=g.blueArtReload=999
 g.outposts=[post(side,'source',1,row(7),20),post(side,'scout',1,row(10),1),post(enemy,'defender',1,row(12),100)]
 const bot=createBotCtx('basic',{defenseRules:revision});bot.tuning={...enemyDefaults('basic'),rearDefense:0,flankDefense:0};bot.lastAdvance=10
 const control={side,holdFire:true,allowedSourceIds:new Set(['source']),forbiddenCells:new Set(Array.from({length:200},(_,i)=>`${i%10},${Math.floor(i/10)}`).filter(k=>!k.startsWith('1,')))}
 return {g,bot,control}
}
for(const side of ['red','blue'] as const)test(`${side}: blocked maneuver cannot fall through to a suicidal attack on an observed firing line`,()=>{
 const old=defendedLane(1,side),current=defendedLane(2,side)
 assert.ok(currentContacts(current.g,side).some(c=>c.key==='defender'))
 assert.equal(updateBot(old.g,old.bot,old.control)[0]?.type,'deploy')
 assert.deepEqual(updateBot(current.g,current.bot,current.control),[])
 for(let i=0;i<200;i++){
  updateGameState(old.g,.05,{baseRegeneration:false});updateGameState(current.g,.05,{baseRegeneration:false})
  updateBot(old.g,old.bot,old.control);updateBot(current.g,current.bot,current.control)
 }
 const force=(v:typeof old)=>[...v.g.outposts,...v.g.columns.filter(c=>!c.arrived)].filter(p=>p.side===side&&p.id!=='scout').reduce((n,p)=>n+p.troops,0)
 assert.ok(force(current)>=force(old),'holding outside the known gun line preserves the attacking contingent')
 if(side==='red')assert.ok(force(current)>force(old),'the exposed red approach causes losses under the ordinary engine')
})

test('new controller preserves its version through saving and leaves v1 intact',()=>{
 assert.equal(createDefenseBotCtx().defenseRules,2)
 assert.equal(createDefenseBotCtx('basic',createBotCtx('basic',{defenseRules:1})).defenseRules,1)
 const a=defendedLane(2),b={g:structuredClone(a.g),bot:createBotCtx('basic',JSON.parse(JSON.stringify(a.bot))),control:a.control}
 assert.deepEqual(updateBot(a.g,a.bot,a.control),updateBot(b.g,b.bot,b.control))
 assert.deepEqual(a.g,b.g);assert.deepEqual(a.bot,b.bot)
})

for(const side of ['red','blue'] as const)test(`${side}: verified local superiority still permits an attack`,()=>{
 const {g,bot,control}=defendedLane(2,side)
 g.outposts.find(p=>p.id==='source')!.troops=250
 const action=updateBot(g,bot,control)[0]
 assert.equal(action?.type,'deploy')
 assert.ok(g.columns.at(-1)!.troops>100)
})

test('a blocked infantry advance still uses observed artillery support',()=>{
 const {g,bot,control}=defendedLane(2)
 control.holdFire=false;g.redArtReload=0
 updateBot(g,bot,control)
 g.time+=6;g.tick+=120
 const action=updateBot(g,bot,control)[0]
 assert.equal(action?.type,'artillery')
 assert.ok(g.projectiles.length>0)
})

for(const majority of ['blue','red'] as const)test(`v2 ${majority} exhausted six-versus-one still reaches an actual engine victory`,()=>{
 const g=initGameState('blue',{match:{...createMatchConfig('flat-v1','blue',1592478890),battleLimits:1}})
 g.time=28200;g.tick=564000;g.gameTime=g.time;g.battleBudget!.used={blue:300,red:300}
 for(const p of [...g.blueBases,...g.redBases])p.troops=0
 g.outposts=majority==='blue'?[post('blue','b1',0,17,3),post('blue','b2',9,2,3),post('red','r1',4,8,1)]:[post('red','r1',9,2,3),post('red','r2',0,17,3),post('blue','b1',5,11,1)]
 const bots={blue:createDefenseBotCtx('exam'),red:createDefenseBotCtx('exam')}
 for(let i=0;i<12000&&g.phase==='playing';i++){
  updateGameState(g,.05)
  for(const side of ['blue','red'] as const)updateBot(g,bots[side],{side})
 }
 assert.equal(g.phase,'ended')
 assert.ok(['captured','destroyed','simultaneous','exhausted'].includes(g.endReason??''))
 assert.deepEqual(g.battleBudget!.used,{blue:300,red:300})
})

test('v2 keeps the saved finite-reserve stalemate recoverable through the real engine',async()=>{
 const {default:frozen}=await import('./fixtures/finite-reserve-stall.json')
 const g=structuredClone(frozen.g) as unknown as Parameters<typeof updateBot>[0]
 const bots={blue:createBotCtx('exam',{...frozen.b.blue,defenseRules:2}),red:createBotCtx('exam',{...frozen.b.red,defenseRules:2})}
 for(let i=0;i<12000&&g.phase==='playing';i++){
  updateGameState(g,.05)
  for(const side of ['blue','red'] as const)updateBot(g,bots[side],{side})
 }
 assert.equal(g.phase,'ended')
})

test('v2 does not turn concealed enemy positions into route knowledge',()=>{
 const a=defendedLane(2),b=defendedLane(2)
 for(const v of [a,b])v.g.outposts=v.g.outposts.filter(p=>p.id!=='defender')
 a.g.outposts.push(post('blue','hidden',9,18,100))
 b.g.outposts.push(post('blue','hidden',7,18,100))
 assert.ok(!currentContacts(a.g,'red').some(c=>c.key==='hidden'))
 assert.ok(!currentContacts(b.g,'red').some(c=>c.key==='hidden'))
 const actions=updateBot(a.g,a.bot,a.control)
 assert.ok(actions.some(a=>a.type==='deploy'))
 assert.deepEqual(updateBot(b.g,b.bot,b.control),actions)
})
