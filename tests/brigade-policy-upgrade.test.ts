import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade,applyBrigadeCommand,tickBrigade,artOf,reserveProgress} from '../src/game/brigade/model'
import {BRIGADE_TACTICAL_RULES} from '../src/game/brigade/policy'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {tickCommander} from '../src/game/brigade/commander-ai'
import {emptyBriefing} from '../src/game/brigade/briefing'
import {brigadierTactic} from '../src/game/tactics/brigadier'
import {ACTIONS,defaultTactic} from '../src/game/tactics/domain'
import {tacticalDecision} from '../src/game/tactics/runtime'
import {createBotCtx,updateBot,type BotArtilleryDecision} from '../src/core/mechanics/mechanic1/bot'
import {moveArtillery,updateGameState} from '../src/core/mechanics/mechanic1/update'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {reinforcementRemaining} from '../src/core/mechanics/mechanic1/battle-limits'
import {enemyDefaults} from '../src/core/enemy-ai'
import type {Side} from '../src/core/types'
const battle=()=>createBrigade({count:9,seed:42,difficulty:'exam',officers:'ai'})
const commander=()=>({lastAction:0,nextDecision:0,lastReinforcement:0})
function pinned(side:Side){
 const s=battle(),g=s.sectors[4].game;g.time=100;g.columns=[];g.outposts=[]
 for(const b of [...g.blueBases,...g.redBases])b.troops=0
 const gun=artOf(g,side);gun.suppressed=true;gun.redeployTimer=3
 g.outposts.push({id:'raider',side:side==='blue'?'red':'blue',x:gun.x,y:gun.y+(side==='blue'?-1:1),troops:20,level:2,range:2,size:2,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
 return g
}
for(const side of ['blue','red'] as const){
 test(`new brigade ${side} gun stays captured and evacuates legally only after infantry contact clears`,()=>{
  const g=pinned(side),events:BotArtilleryDecision[]=[],bot=createBotCtx('exam'),gun=artOf(g,side)
  const control={side,actionInterval:1,tactical:true,tacticalMode:'brigade' as const,tacticalRules:BRIGADE_TACTICAL_RULES,onArtilleryDecision:(d:BotArtilleryDecision)=>events.push(d)}
  updateGameState(g,.05,{baseRegeneration:false,artilleryObjective:false})
  assert.ok(gun.hp<9,'the enemy is actively capturing the gun')
  const pinnedPosition={x:gun.x,y:gun.y}
  assert.deepEqual(updateBot(g,bot,control),[],'AI cannot bypass the ground-contact rule')
  assert.equal(gun.moving,false);assert.equal(gun.mobilityPath,undefined)
  assert.deepEqual({x:gun.x,y:gun.y},pinnedPosition)
  assert.equal(events.at(-1)?.decision,'blocked')
  // The surviving captor has withdrawn beyond physical contact. The gun may
  // now escape the observed threat, despite the redeployment timer.
  const raider=g.outposts[0];raider.y=gun.y+(side==='blue'?-3:3)
  updateGameState(g,.05,{baseRegeneration:false,artilleryObjective:false});g.time+=1
  assert.equal(gun.suppressed,false);assert.ok(gun.redeployTimer>0)
  const before=structuredClone(g),actions=updateBot(g,bot,control)
  assert.equal(actions.length,1);const action=actions[0];assert.equal(action.type,'art_move')
  assert.equal(moveArtillery(before,side,action.payload.toX,action.payload.toY),true)
  assert.deepEqual(gun.mobilityPath,artOf(before,side).mobilityPath)
  assert.equal(events.at(-1)?.decision,'move');assert.ok(events.at(-1)!.candidateCount!>0)
  const target=gun.mobilityPath!.at(-1)!
  assert.ok(Math.hypot(target.col-raider.x,target.row-raider.y)>Math.hypot(artOf(before,side).x-raider.x,artOf(before,side).y-raider.y))
 })
 test(`saved brigade ${side} retains the legacy pinned-gun decision`,()=>{
  const g=pinned(side),before=structuredClone(artOf(g,side))
  assert.deepEqual(updateBot(g,createBotCtx('exam'),{side,actionInterval:1,tactical:true,tacticalMode:'brigade'}),[])
  assert.deepEqual(artOf(g,side),before)
 })
 test(`default losses plan assembles real reserve for ${side}; old controller stays frozen`,()=>{
  const s=battle();s.time=100
  for(const sector of s.sectors)sector.game.stats.casualties[side]=150
  const plan=defaultTactic(side==='blue'?'brigadier-friendly':'brigadier-ai','brigade'),before=structuredClone(s),old=structuredClone(s)
  delete old.config.tacticalRules
  const oldBot:any=commander();assert.equal(brigadierTactic(old,side,oldBot,[plan]),null)
  assert.equal(oldBot.tactics.events.at(-1).status,'blocked')
  const bot:any=commander(),action=brigadierTactic(s,side,bot,[plan])
  assert.equal(action?.type,'order');if(action?.type!=='order')throw Error('Missing order')
  assert.equal(action.kind,'reserve');assert.equal(action.amount,40)
  assert.equal(applyBrigadeCommand(before,{side,sector:-1},action),null)
  assert.deepEqual(s.sectors.map(sec=>sec.orders),before.sectors.map(sec=>sec.orders))
  assert.equal(bot.tactics.events.at(-1).status,'ordered')
 })
 for(const action of Object.keys(ACTIONS) as Array<keyof typeof ACTIONS>)test(`staff ${action} for ${side} produces a legal replayable command`,()=>{
  const s=battle(),before=structuredClone(s),plan=defaultTactic('brigadier-ai','brigade')
  plan.branches=[{...plan.branches.at(-1)!,action,axis:5,depth:9}]
  const command=brigadierTactic(s,side,commander(),[plan]);assert.ok(command)
  assert.equal(applyBrigadeCommand(before,{side,sector:-1},command),null)
  assert.deepEqual(s.sectors.map(sec=>sec.orders),before.sectors.map(sec=>sec.orders))
  assert.deepEqual(s.reserve,before.reserve);assert.deepEqual(s.convoys,before.convoys)
 })
}
for(const [reserve,used,expected] of [[0,0,true],[100,100,true],[1000,300,false],[300,300,true]] as const)test(`author scenario exhaustion follows ${reserve} reserve / ${used} spent`,()=>{
 const match=createMatchConfig('flat-v1','blue',42)
 match.scenario={version:1,mapId:'flat-v1',placements:[{side:'red',cell:25,troops:25}],reserves:{blue:reserve,red:reserve},objective:'capture'}
 const g=initGameState('blue',{match});g.time=100;g.battleBudget!.used.red=used
 const plan=defaultTactic('enemy:0','battalion');plan.branches=plan.branches.filter(b=>b.when==='exhausted')
 const bot=createBotCtx('exam');tacticalDecision(g,bot,[],{side:'red',tuning:{...enemyDefaults('exam'),tacticalPlans:[plan]}},()=>null)
 assert.equal(reinforcementRemaining(g,'red')===0,expected)
 assert.equal(bot.tactics?.events.some(e=>e.branch==='finite')??false,expected)
})
test('new policy and legacy config survive JSON and continue identically',()=>{
 for(const modern of [true,false]){
  const s=battle();if(!modern)delete s.config.tacticalRules
  for(let i=0;i<20;i++)tickBrigade(s,.05)
  const copy=JSON.parse(JSON.stringify(s));assert.equal(copy.config.tacticalRules,modern?1:undefined)
  for(let i=0;i<100;i++){tickBrigade(s,.05);tickBrigade(copy,.05)}
  assert.equal(JSON.stringify(s),JSON.stringify(copy))
 }
})
test('exact district plan and its command cadence apply to staff and fallback',()=>{
 const s=battle(),briefing=emptyBriefing(),plan=defaultTactic('brigadier-friendly','brigade',s.sectors[0].game.match.mapId)
 plan.settings={commanderDecisionMs:9000};plan.branches=[{...plan.branches.at(-1)!,action:'attack'}]
 briefing.academy={tacticalPlans:[plan]} as any;s.config.briefings={blue:briefing}
 tickCommander(s,'blue');s.time=9
 assert.equal(tickCommander(s,'blue')?.type,'order')
 const ctx=(s as any).commanderBots.blue;assert.equal(ctx.tactics.planId,plan.id);assert.equal(ctx.nextDecision,18)
 // No plan condition matches; the operational fallback must keep the same clock.
 plan.branches[0].after=500;s.time=18
 tickCommander(s,'blue');assert.equal(ctx.nextDecision,27)
})

test('mobile AI considers the fourth flank rank and the engine terrain route',()=>{
 const s=battle(),g=s.sectors[3].game;g.time=100
 for(const b of [...g.blueBases,...g.redBases])b.troops=0
 g.outposts=[];g.columns=[];g.blueArt.hp=8
 const bot=createBotCtx('exam')
 // The only position without a historical shell report is the fourth flank rank.
 for(let y=15;y<20;y++)for(let x=0;x<10;x++)if(x!==9||y!==15)bot.artillery.compromised.push({x,y,at:1})
 const before=structuredClone(g),actions=updateBot(g,bot,{side:'blue',tactical:true,actionInterval:1,tacticalRules:1})
 assert.deepEqual(actions,[{type:'art_move',payload:{toX:9,toY:15}}])
 assert.equal(moveArtillery(before,'blue',9,15),true)
 assert.deepEqual(g.blueArt.mobilityPath,before.blueArt.mobilityPath)
 const route=structuredClone(g.blueArt.mobilityPath);g.time+=1
 assert.deepEqual(updateBot(g,bot,{side:'blue',tactical:true,actionInterval:1,tacticalRules:1}),[])
 assert.deepEqual(g.blueArt.mobilityPath,route,'safe route is not restarted each decision')
})
test('unobserved enemy positions cannot change a mobile gun escape',()=>{
 const first=pinned('blue')
 first.outposts[0].y=first.blueArt.y-3;first.blueArt.hp=8
 updateGameState(first,.05,{baseRegeneration:false,artilleryObjective:false})
 const second=structuredClone(first)
 const hidden={...first.outposts[0],id:'hidden',x:3,y:0,troops:500}
 first.outposts.push(hidden);second.outposts.push({...hidden,x:8,y:1,troops:800})
 const a:BotArtilleryDecision[]=[],b:BotArtilleryDecision[]=[]
 const control={side:'blue' as const,tactical:true,actionInterval:1,tacticalRules:1 as const}
 const firstActions=updateBot(first,createBotCtx('exam'),{...control,onArtilleryDecision:d=>a.push(d)})
 const secondActions=updateBot(second,createBotCtx('exam'),{...control,onArtilleryDecision:d=>b.push(d)})
 assert.equal(firstActions.length,1);assert.equal(firstActions[0].type,'art_move')
 assert.equal(a.at(-1)?.decision,'move')
 assert.deepEqual(firstActions,secondActions);assert.deepEqual(a,b)
})

test('blocked staff orders retain the rejected command and the engine reason',()=>{
 const s=battle(),plan=defaultTactic('brigadier-ai','brigade');s.time=100
 plan.branches=[{...plan.branches.at(-1)!,action:'attack',depth:18}]
 for(const sec of s.sectors)sec.orders.blue.defend={kind:'defend',from:{col:0,row:17},to:{col:9,row:17},percent:50,at:0}
 const bot:any=commander();assert.equal(brigadierTactic(s,'blue',bot,[plan]),null)
 const event=bot.tactics.events.at(-1)
 assert.equal(event.status,'blocked');assert.equal(event.action.type,'order')
 assert.match(event.reason,/Цель за красным рубежом/)
 assert.ok(s.sectors.every(sec=>!sec.orders.blue.attack))
})
test('staff gun report labels stale coordinates and never reads its new hidden location',()=>{
 const s=battle();s.time=100
 for(const sec of s.sectors){sec.game.time=100;sec.game.blueBases.forEach(b=>b.troops=0)}
 const g=s.sectors[0].game
 g.fieldIntel!.contacts.push({side:'blue',key:'gun:red',observerId:'historical-observer',x:3,y:1,kind:'artillery',estimate:0,confidence:'confirmed',observedAt:90,deliveredAt:90})
 g.redArt.x=8;g.redArt.y=0
 const plan=defaultTactic('brigadier-friendly','brigade');plan.branches=plan.branches.filter(b=>b.when==='gun_seen')
 const bot:any=commander(),action=brigadierTactic(s,'blue',bot,[plan]);assert.equal(action?.type,'order')
 if(action?.type!=='order')throw Error('Missing order')
 assert.deepEqual(action.to,{col:3,row:1})
 assert.match(bot.tactics.events.at(-1).reason,/Последняя известная позиция орудия D2; давность донесения 10.0 с/)
})

for(const side of ['blue','red'] as const)test(`losses regroup physically assembles the requested reserve for ${side}`,()=>{
 const s=battle();s.time=100
 for(const sector of s.sectors){sector.game.time=100;sector.game.stats.casualties[side]=150}
 const plan=defaultTactic(side==='blue'?'brigadier-friendly':'brigadier-ai','brigade')
 const action=brigadierTactic(s,side,commander(),[plan]);assert.equal(action?.type,'order')
 if(action?.type!=='order')throw Error('Missing order')
 const sec=s.sectors[action.sector]
 for(let tick=0;tick<1200&&reserveProgress(sec,side).actual<action.amount!;tick++){
  s.time+=.05;tickBattalion(s,action.sector,side,{record:false});updateGameState(sec.game,.05,{baseRegeneration:false})
 }
 assert.equal(reserveProgress(sec,side).requested,40)
 assert.ok(reserveProgress(sec,side).actual>=40)
})
