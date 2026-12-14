import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade,artOf} from '../src/game/brigade/model'
import {emptyBriefing} from '../src/game/brigade/briefing'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createBotCtx,createDefenseBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {deployTroops,updateGameState} from '../src/core/mechanics/mechanic1/update'
import {currentContacts} from '../src/core/mechanics/mechanic1/terrain-experiment'
import {createPlayerChampionship} from '../src/game/academy/player-runtime'
import {createTournament,advanceTournament,tournamentFixtures} from '../src/game/academy/benchmarks'
import {enemyDefaults} from '../src/core/enemy-ai'
import {startVerification,advanceVerification} from '../src/game/academy/training'
import type {Side} from '../src/core/types'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
import type {BotCtx} from '../src/core/mechanics/mechanic1/bot'
import type {GameState} from '../src/core/mechanics/mechanic1/game-types'
import {TEMPO_REACTION_SECONDS} from '../src/core/mechanics/mechanic1/tempo'

/** New training controllers (tempoRules:1) answer a newly seen contact only
 * after the reaction delay; the decision itself is what these tests check. */
function react(g:GameState,bot:BotCtx,side:Side){
 const first=updateBot(g,bot,{side})
 if(first.length||!bot.tempo||bot.tempo.eventAt!==g.time)return first
 g.time+=TEMPO_REACTION_SECONDS
 return updateBot(g,bot,{side})
}

function situation(side:Side,modern:boolean,axis=5){
 const s=createBrigade({count:9,seed:3301,difficulty:'basic',officers:'ai',briefings:{[side]:emptyBriefing()}})
 if(!modern){delete s.config.defenseRules;delete s.recording!.config.defenseRules}
 const sec=s.sectors[4],g=sec.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',3301)})
 const y=(d:number)=>side==='blue'?19-d:d,enemy=side==='blue'?'red':'blue'
 const post=(id:string,owner:Side,x:number,d:number,troops:number):Outpost=>({id,side:owner,x,y:y(d),troops,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
 g.time=10;g.redArtReload=g.blueArtReload=20
 artOf(g,side).x=axis
 g.outposts=[post('watch',side,axis,7,1),post('raid',enemy,axis,6,20)]
 sec.orders[side].attack={kind:'attack',from:{col:5,row:y(2)},to:{col:5,row:y(13)},percent:50,at:0,shape:'line'}
 const bot=modern?createDefenseBotCtx('basic'):createBotCtx('basic')
 return {s,g,sec,bot,post,y,enemy}
}
for(const side of ['blue','red'] as const){
 for(const mode of ['standalone','brigade'] as const)test(`${side} ${mode} first response to an observed central breach`,()=>{
  for(const modern of [false,true]){
   const {s,g,sec,bot,y}=situation(side,modern,3)
   assert.ok(currentContacts(g,side).some(c=>c.key==='raid'))
   const original=structuredClone(sec.orders[side])
   const step=()=>mode==='brigade'?tickBattalion(s,4,side):updateBot(g,bot,{side})
   const action=(mode==='brigade'?step():react(g,bot,side))[0]
   if(modern){
    const c=g.columns.at(-1)!
    const distance=()=>Math.hypot(c.x-c.tx,c.y-c.ty),before=distance()
    for(let i=0;i<10;i++)updateGameState(g,.05,{baseRegeneration:false})
    assert.ok(distance()<before)
   }
   assert.equal(action?.type,'deploy')
   assert.equal(action.payload.toX===3&&Math.abs(Number(action.payload.toY)-y(5))<=1,modern)
   assert.deepEqual(step(),[]);assert.deepEqual(sec.orders[side],original)
  }
 })
}

for(const side of ['blue','red'] as const){
 test(`${side} distant march cannot cancel a nearby response or consume a second slot`,()=>{
  for(const modern of [false,true]){
   const {s,g,post,y,sec}=situation(side,modern,1)
   g.outposts.push(post('far',side,1,16,40),post('near',side,1,3,35))
   assert.ok(deployTroops(g,1,y(16),1,y(5),side,100))
   const far=g.columns[0],goal=[far.tx,far.ty]
   const action=tickBattalion(s,4,side)[0]
   assert.equal(action?.payload.reason==='rear_interception',modern)
   assert.deepEqual([far.tx,far.ty],goal)
   assert.deepEqual(tickBattalion(s,4,side),[])
   if(modern){
    const resumed=JSON.parse(JSON.stringify(s))
    g.time+=3;resumed.sectors[4].game.time=g.time
    const next=tickBattalion(s,4,side)
    assert.deepEqual(tickBattalion(resumed,4,side),next)
    assert.notEqual(next[0]?.payload.reason,'rear_interception')
    assert.ok(sec.orders[side].attack)
   }
  }
 })
 test(`${side} last-known reports do not silently reacquire concealed movement`,()=>{
  const {g,y}=situation(side,true,3)
  // The perimeter memory of defence revision 2 as saved before finaleRules.
  const bot=createDefenseBotCtx('basic',{defenseRules:2})
  g.fieldIntel!.contacts=currentContacts(g,side)
  updateBot(g,bot,{side});const report=structuredClone(bot.rearThreat)
  assert.ok(report)
  g.outposts=g.outposts.filter(p=>p.id!=='watch')
  g.outposts[0].x=9;g.outposts[0].y=y(9)
  g.time+=11
  assert.ok(!currentContacts(g,side).some(c=>c.key==='raid'))
  updateBot(g,bot,{side})
  assert.ok(!bot.rearThreat||bot.rearThreat.until<g.time)
  assert.deepEqual(createDefenseBotCtx('basic',JSON.parse(JSON.stringify(bot))).defenseRules,2)
  assert.equal(createDefenseBotCtx('basic',createBotCtx('basic')).defenseRules,undefined)
 })
 test(`${side} finale race does not chase a raid report after the raid is concealed`,()=>{
  const {g,bot,y}=situation(side,true,3)
  assert.equal(bot.finaleRules,1)
  g.fieldIntel!.contacts=currentContacts(g,side)
  const first=react(g,bot,side)[0]
  assert.equal(first?.type,'deploy','the visible raid near the gun is raced')
  assert.ok(bot.finale)
  g.outposts=g.outposts.filter(p=>p.id!=='watch')
  g.outposts.find(p=>p.id==='raid')!.x=9;g.outposts.find(p=>p.id==='raid')!.y=y(9)
  g.time+=11
  assert.ok(!currentContacts(g,side).some(c=>c.key==='raid'))
  const next=react(g,bot,side)
  assert.ok(!next.some(o=>o.type==='deploy'&&Math.abs(o.payload.toX-3)<=1&&Math.abs(o.payload.toY-y(6))<=1),'no march to the remembered raid square')
  assert.ok(!next.some(o=>o.type==='deploy'&&Math.abs(o.payload.toX-9)<=1&&Math.abs(o.payload.toY-y(9))<=1),'no reacquisition of concealed movement')
  assert.equal(createDefenseBotCtx('basic',JSON.parse(JSON.stringify(bot))).finaleRules,1)
 })
}
test('candidate controller revision is bound to the frozen verification fingerprint',()=>{
 const cp=startVerification(enemyDefaults('exam'),enemyDefaults('exam'),'exam','rear',3301)
 assert.equal(cp.defenseRules,2)
 delete cp.defenseRules
 assert.throws(()=>advanceVerification(cp),/изменился/)
})

test('older and new championship seasons use their own controller for AI and player bouts',()=>{
 for(const defense of [0,1,2] as const){
  const season=createTournament('exam',33,4)
  if(!defense)delete season.defenseRules;else season.defenseRules=defense
  const fixture=tournamentFixtures(33,4).find(f=>f.blue==='player')!
  const player=createPlayerChampionship('run',season.id,fixture,enemyDefaults('exam'),20,season.defenseRules??0)
  assert.equal(player.runtime?.battle?.bots.red.defenseRules,season.defenseRules)
  const autonomous=createTournament('exam',33,3)
  if(!defense)delete autonomous.defenseRules;else autonomous.defenseRules=defense
  const simulated=advanceTournament(autonomous,{},1,500,2)
  assert.ok(simulated.checkpoint)
  assert.equal(simulated.checkpoint.bots.blue.defenseRules,season.defenseRules)
  assert.equal(simulated.checkpoint.bots.red.defenseRules,season.defenseRules)
 }
})
