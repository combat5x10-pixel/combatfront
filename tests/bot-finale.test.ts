import test from 'node:test'
import assert from 'node:assert/strict'
import {createBotCtx,createDefenseBotCtx,updateBot,type BotCtx} from '../src/core/mechanics/mechanic1/bot'
import {FINALE_RULES,chooseFinaleMode,evaluateFinaleRace,type FinaleRace} from '../src/core/mechanics/mechanic1/finale'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState,deployTroops} from '../src/core/mechanics/mechanic1/update'
import {currentContacts} from '../src/core/mechanics/mechanic1/terrain-experiment'
import type {GameState,Outpost} from '../src/core/mechanics/mechanic1/game-types'
import type {PlayerAction,Side} from '../src/core/types'

const post=(side:Side,id:string,x:number,y:number,troops:number):Outpost=>({id,side,x,y,troops,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
/** Player-reported finale, from the AI's seat (`ai`). Finite reserves are spent.
 * The player's strike group breaks into the AI rear toward the AI gun while the
 * AI's own attack group stands three squares from the player's (visible) gun. */
function finale(ai:Side,raidRow=6){
 const player:Side=ai==='red'?'blue':'red',row=(d:number)=>ai==='red'?d:19-d
 const g=initGameState(player,{match:{...createMatchConfig('flat-v1',player,4242),battleLimits:1}})
 g.time=1200;g.tick=24000;g.gameTime=g.time;g.battleBudget!.used={blue:300,red:300}
 for(const b of [...g.blueBases,...g.redBases])b.troops=0
 const aiGun=ai==='red'?g.redArt:g.blueArt,playerGun=ai==='red'?g.blueArt:g.redArt
 aiGun.x=5;aiGun.y=row(0);playerGun.x=4;playerGun.y=row(19)
 g.outposts=[post(ai,'ai-strike',4,row(16),55),post(ai,'ai-lookout',3,row(4),3),post(player,'player-strike',5,row(raidRow),30)]
 // The player's own order: break through to the AI gun.
 assert.ok(deployTroops(g,5,row(raidRow),5,row(1),player,100))
 return {g,player,aiGun,playerGun}
}
function play(g:GameState,bot:BotCtx,side:Side,seconds:number){
 const orders:PlayerAction[]=[],raceOrders:PlayerAction[]=[],modes:string[]=[]
 for(let i=0;i<Math.round(seconds/.05)&&g.phase==='playing';i++){
  updateGameState(g,.05)
  const actions=updateBot(g,bot,{side})
  orders.push(...actions)
  if(bot.finale)raceOrders.push(...actions)
  if(bot.finale&&modes.at(-1)!==bot.finale.mode)modes.push(bot.finale.mode)
 }
 return {orders,raceOrders,modes}
}
const deploysFrom=(orders:PlayerAction[],x:number,y:number)=>orders.filter(o=>o.type==='deploy'&&o.payload.fromX===x&&o.payload.fromY===y)

for(const ai of ['red','blue'] as const){
 test(`${ai}: reported finale — previous rules pull the attack off the gun race; finale rules win it`,()=>{
  const row=(d:number)=>ai==='red'?d:19-d
  // Historical controller (defenseRules:2 without finaleRules): saved battles keep it.
  const old=finale(ai),oldBot=createBotCtx('exam',{defenseRules:2})
  assert.equal(oldBot.finaleRules,undefined)
  const before=play(old.g,oldBot,ai,60)
  const oldStrike=deploysFrom(before.orders,4,row(16))
  // The attack group three squares from the visible gun is ordered back toward
  // the raid's stale position in our rear instead of capturing.
  assert.ok(oldStrike.length>0&&oldStrike.every(o=>o.type==='deploy'&&Math.abs(o.payload.toY-row(16))>=6),JSON.stringify(oldStrike))
  assert.equal(old.g.winner,old.player,'the historical controller loses the race it could have won')
  assert.equal(old.g.endReason,'captured')

  // The controller of new training battles: finaleRules with tempoRules:1 and
  // doctrineRules:1. The 0.25 s reaction delay used to let routine perimeter
  // placement splinter the attack group (blue seat) before the race was seen;
  // the doctrine keeps the main effort whole, so both seats press the gun.
  const current=finale(ai),bot=createDefenseBotCtx('exam')
  assert.deepEqual([bot.finaleRules,bot.tempoRules,bot.doctrineRules],[FINALE_RULES,1,1])
  const after=play(current.g,bot,ai,60)
  // Every order to the attack group, before or during the race, goes to the gun.
  const strike=deploysFrom(after.orders,4,row(16))
  assert.ok(strike.length>0,'the attack group receives an order')
  assert.ok(strike.every(o=>o.type==='deploy'&&Math.abs(o.payload.toX-4)<=1&&Math.abs(o.payload.toY-row(19))<=1),JSON.stringify(strike))
  assert.ok(after.raceOrders.length>0,'the race is run')
  assert.equal(current.g.winner,ai,'pressing the gun wins before the raid on our own gun')
  assert.ok(['captured','destroyed'].includes(current.g.endReason!),current.g.endReason!)
  // The gun may come into view only after the first decision (hold until then);
  // once pressing, the group stays committed: no flip-flop.
  assert.equal(after.modes.at(-1),'press');assert.deepEqual(after.modes.slice(after.modes.indexOf('press')),['press'],after.modes.join(','))
  assert.deepEqual(current.g.battleBudget!.used,{blue:300,red:300})
 })
}

test('finale rules intercept with a capable nearby force when the race is lost and the enemy gun is unknown',()=>{
 const {g}=finale('red',7)
 // No visible enemy gun: the far group cannot win; a 40-man reserve near the
 // raid route can break the raid before it finishes a capture.
 g.outposts=g.outposts.filter(p=>p.id!=='ai-strike')
 g.outposts.push(post('red','ai-strike',4,12,55),post('red','ai-reserve',6,3,40))
 const bot=createDefenseBotCtx('exam')
 const {raceOrders,modes}=play(g,bot,'red',40)
 assert.equal(modes[0],'intercept')
 const first=raceOrders.find(o=>o.type==='deploy')
 assert.deepEqual(first&&first.type==='deploy'&&[first.payload.fromX,first.payload.fromY],[6,3],'the capable reserve is committed first')
 assert.ok(first&&first.type==='deploy'&&Math.max(Math.abs(first.payload.toX-6),Math.abs(first.payload.toY-6))<=1,'toward the raid itself, not a remembered square')
 assert.equal(g.redArt.hp,9,'the raid is broken before it reaches the gun')
 assert.notEqual(g.winner,'blue')
})

test('a hidden enemy group does not start a race: decisions match the state without it',()=>{
 const make=(hidden:boolean)=>{
  const g=initGameState('blue',{match:{...createMatchConfig('flat-v1','blue',4242),battleLimits:1}})
  g.time=1200;g.tick=24000;g.gameTime=g.time;g.battleBudget!.used={blue:300,red:300}
  for(const b of [...g.blueBases,...g.redBases])b.troops=0
  g.redArt.x=5;g.redArt.y=0;g.blueArt.x=4;g.blueArt.y=19
  g.outposts=[post('red','ai-strike',4,12,30)]
  if(hidden)g.outposts.push(post('blue','unseen-raid',5,4,30))
  return g
 }
 const a=make(false),b=make(true)
 assert.ok(!currentContacts(b,'red').some(c=>c.key==='unseen-raid'),'precondition: the raid is outside red observation')
 const botA=createDefenseBotCtx('exam'),botB=createDefenseBotCtx('exam')
 for(let i=0;i<20;i++){
  updateGameState(a,.05);updateGameState(b,.05)
  assert.deepEqual(updateBot(b,botB,{side:'red'}),updateBot(a,botA,{side:'red'}))
 }
 assert.equal(botB.finale,undefined)
})

test('hysteresis: a pressing group keeps pressing through small estimate changes and a dwell period',()=>{
 const race=(win:number,loss:number,interceptors=1):FinaleRace=>({active:true,win,loss,attackers:[],interceptors:Array.from({length:interceptors},()=>({source:{id:'s',x:0,y:0,troops:30,free:30},seconds:1})),pressExecuting:false,interceptExecuting:false})
 // Entering requires a clear lead.
 assert.equal(chooseFinaleMode(undefined,0,race(10,10)),'intercept')
 assert.equal(chooseFinaleMode(undefined,0,race(9,10)),'press')
 const pressing={mode:'press' as const,since:0,at:0,win:9,loss:10}
 // Small reversals while pressing do not turn the group around…
 assert.equal(chooseFinaleMode(pressing,10,race(12,10)),'press')
 // …a clear deficit after the dwell does.
 assert.equal(chooseFinaleMode(pressing,10,race(14,10)),'intercept')
 // Within the dwell even a clear deficit keeps the committed mode.
 assert.equal(chooseFinaleMode(pressing,3,race(14,10)),'press')
 // Losing with no possible interception still presses: it is the only chance.
 assert.equal(chooseFinaleMode(undefined,0,race(20,10,0)),'press')
 // No race information at all is never turned into a march.
 assert.equal(chooseFinaleMode(undefined,0,{...race(Infinity,Infinity,0),active:false}),'hold')
})

test('race estimates read only supplied visible contacts and own forces',()=>{
 const input={time:0,gun:{x:5,y:0,hp:9},enemyGun:{x:4,y:19},contacts:[{id:'raid',x:5,y:1,troops:30}],
  sources:[{id:'strike',x:4,y:16,troops:55,free:55}],own:[{id:'strike',x:4,y:16,troops:55}],columns:[],
  route:(s:{x:number;y:number},to:{x:number;y:number})=>Math.max(Math.abs(s.x-to.x),Math.abs(s.y-to.y))/2.5,approach:()=>0}
 const r=evaluateFinaleRace(input)
 assert.equal(r.loss,15);assert.ok(r.win<r.loss);assert.equal(r.threat?.id,'raid')
 // Without the contact the same position has no threat at all.
 assert.equal(evaluateFinaleRace({...input,contacts:[]}).loss,Infinity)
 // A raid already held by an equal own force is not a race threat.
 assert.equal(evaluateFinaleRace({...input,own:[...input.own,{id:'guard',x:5,y:2,troops:30}]}).loss,Infinity)
})

test('finale marker and memory survive saving; older controllers stay without it',()=>{
 const bot=createDefenseBotCtx('exam');bot.finale={mode:'press',since:3,at:4,win:5,loss:null}
 const restored=createDefenseBotCtx('exam',JSON.parse(JSON.stringify(bot)))
 assert.equal(restored.finaleRules,FINALE_RULES);assert.deepEqual(restored.finale,bot.finale)
 const legacy=createDefenseBotCtx('exam',JSON.parse(JSON.stringify(createBotCtx('exam',{defenseRules:2}))))
 assert.equal(legacy.finaleRules,undefined);assert.equal(legacy.defenseRules,2)
 // A stray memory without the marker is not adopted.
 assert.equal(createBotCtx('exam',{defenseRules:2,finale:bot.finale}).finale,undefined)
})
