import test from 'node:test'
import assert from 'node:assert/strict'
import { operationTemplate } from '../shared/operations.mjs'
import { enemyDefaults } from '../src/core/enemy-ai'
import { createMatchConfig } from '../src/core/match'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { armyStrength } from '../src/core/mechanics/mechanic1/army-strength'
import { knownForce } from '../src/core/mechanics/mechanic1/terrain-experiment'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'
import { emptyBriefing } from '../src/game/brigade/briefing'
import { createBrigade } from '../src/game/brigade/model'
import { tickBattalion } from '../src/game/brigade/battalion-ai'
import { emergencyScreenAction } from '../src/game/brigade/operations'

const post=(id:string,side:'blue'|'red',x:number,y:number,troops:number):Outpost=>({id,side,x,y,troops,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
function fixture(flankDefense:number) {
 const profile=emptyBriefing();profile.group.flankDefense=flankDefense
 const brigade=createBrigade({count:3,seed:42,difficulty:'basic',officers:'ai',briefings:{blue:profile}})
 const sector=brigade.sectors[1]
 sector.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)})
 const game=sector.game;game.blueArt.x=9;game.time=.8
 game.outposts=[post('lookout','blue',1,12,3),post('flank-raid','red',1,14,32)]
 sector.operations={blue:{...operationTemplate(),id:'persisted-operation',intent:'Продвигаться к цели, сохраняя прикрытие',issuedAt:0}}
 sector.orders.blue.attack={kind:'attack',from:{col:5,row:17},to:{col:5,row:8},percent:50,at:0,shape:'line'}
 return {brigade,sector,game}
}

test('every battalion intercepts a seen rear approach during an active order without cancelling that attack',()=>{
 const ordinary=fixture(25),trained=fixture(55),order=structuredClone(trained.sector.orders.blue.attack)
 assert.equal(knownForce(trained.game,'blue',trained.game.outposts[1]),true)
 const before=armyStrength(trained.game,'blue').total
 const normal=tickBattalion(ordinary.brigade,1,'blue')[0]
 const screen=tickBattalion(trained.brigade,1,'blue')[0]
 assert.equal(normal?.type,'deploy');assert.equal(screen?.type,'deploy')
 assert.ok((normal.payload as any).toY>=14,'rear protection no longer requires an already learned profile')
 assert.ok((screen.payload as any).toY>=14,'trained priority covers the observed approach before it reaches the base')
 assert.equal(armyStrength(trained.game,'blue').total,before,'the lesson grants no troops')
 assert.ok(trained.game.columns[0].troops<=Math.ceil(before*.65),'emergency response is a bounded part of the battalion')
 assert.deepEqual(trained.sector.orders.blue.attack,order)
 assert.equal(trained.sector.operations!.blue!.id,'persisted-operation')
 // Save/resume and a slight change of the observed approach must not redraw
 // a fresh screening budget or cancel the original mission.
 Object.assign(trained.sector,JSON.parse(JSON.stringify(trained.sector)))
 trained.sector.game.outposts.find(p=>p.id==='flank-raid')!.x=2
 let resumed=false
 for(let i=0;i<12;i++){
  trained.sector.game.time+=.8
  const action=tickBattalion(trained.brigade,1,'blue')[0]
  if(action?.type==='deploy'&&(action.payload as any).toY===8)resumed=true
 }
 assert.equal(resumed,true,'count approaching screen troops and resume instead of draining every source')
 const rearForce=trained.sector.game.columns.filter(p=>p.ty!==8).reduce((n,p)=>n+p.troops,0)
 assert.ok(rearForce<before*.8,'one raid cannot drain the entire battalion on repeated decisions')
 assert.deepEqual(trained.sector.orders.blue.attack,order)
})

test('early protection cannot see hidden enemies, take reserved logistics, or cross a defensive boundary',()=>{
 const tuning={...enemyDefaults('basic'),flankDefense:55}
 const hidden=fixture(55);hidden.game.outposts=hidden.game.outposts.filter(p=>p.side==='red')
 assert.equal(knownForce(hidden.game,'blue',hidden.game.outposts[0]),false)
 assert.equal(emergencyScreenAction(hidden.sector,'blue',new Set(),tuning),null)

 const reserved=fixture(55)
 const protectedIds=new Set(reserved.game.blueBases.map(p=>p.id))
 assert.equal(emergencyScreenAction(reserved.sector,'blue',protectedIds,tuning),null,'all deployable forces assigned to logistics remain untouched')
 assert.equal(reserved.game.columns.length,0)

 const reserve=fixture(55)
 reserve.sector.orders.blue.reserve={kind:'reserve',from:{col:5,row:17},to:{col:5,row:17},percent:50,amount:100,at:0,radius:2,shape:'area'}
 assert.equal(emergencyScreenAction(reserve.sector,'blue',new Set(),tuning),null,'an explicit local reserve is not silently reassigned')

 const bounded=fixture(55)
 bounded.sector.orders.blue.defend={kind:'defend',from:{col:0,row:17},to:{col:9,row:17},percent:50,at:0,shape:'line'}
 assert.equal(emergencyScreenAction(bounded.sector,'blue',new Set(),tuning),null,'no interception cell lies behind this explicit boundary')
 assert.equal(bounded.game.columns.length,0)
})

test('reconnaissance precedes optional forward screening without postponing rescue of an actual breach',()=>{
 const tuning={...enemyDefaults('exam'),flankDefense:55,academySkills:{'skill-01':1}}
 const pending=fixture(55)
 assert.equal(emergencyScreenAction(pending.sector,'blue',new Set(),tuning),null,'a speculative forward screen waits for the scouts')
 pending.sector.assaults={blue:{at:0,remaining:45,sources:[],scoutReportAt:.7}}
 assert.ok(emergencyScreenAction(pending.sector,'blue',new Set(),tuning),'a real report releases the optional screen')
 const breach=fixture(55);breach.game.outposts.find(p=>p.id==='flank-raid')!.y=17
 breach.game.outposts.find(p=>p.id==='lookout')!.y=16
 assert.ok(emergencyScreenAction(breach.sector,'blue',new Set(),tuning),'an enemy at the bases still requires immediate rescue')
})
