import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade,artOf} from '../src/game/brigade/model'
import {emptyBriefing} from '../src/game/brigade/briefing'
import {operationProgress} from '../src/game/brigade/operations'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {getMapCell} from '../src/core/maps/terrain'
import {createMatchConfig} from '../src/core/match'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import {operationTemplate} from '../shared/operations.mjs'
import type {Side} from '../src/core/types'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'

function deployedScreen(side:Side,revision:1|2){
 const s=createBrigade({count:9,seed:13013,difficulty:'basic',officers:'ai',briefings:{[side]:emptyBriefing()}})
 s.config.defenseRules=revision;s.recording!.config.defenseRules=revision
 const sec=s.sectors[2],g=sec.game=initGameState(side,{match:createMatchConfig('flat-v1',side,13013)})
 const y=(d:number)=>side==='red'?d:19-d,enemy=side==='red'?'blue':'red'
 const post=(id:string,owner:Side,x:number,d:number,troops:number):Outpost=>({id,side:owner,x,y:y(d),troops,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
 for(const b of [...g.blueBases,...g.redBases])b.troops=0
 g.time=100;g.redArtReload=g.blueArtReload=1000
 artOf(g,side).x=4
 const cells=[]
 for(let d=3;d<=5;d++)for(let x=0;x<10;x++)if(getMapCell(g.match.mapId,x,y(d)).layers.passable&&![...g.blueBases,...g.redBases].some(b=>b.x===x&&b.y===y(d)))cells.push({col:x,row:y(d)})
 g.outposts=cells.map((c,i)=>post(`screen:${i}`,side,c.col,side==='red'?c.row:19-c.row,4))
 g.outposts.push(post('mobile',side,4,1,65),post('raid',enemy,8,6,70))
 sec.orders[side].defend={kind:'defend',from:{col:0,row:y(5)},to:{col:9,row:y(5)},percent:100,at:0,shape:'line'}
 sec.operations={[side]:{...operationTemplate(),id:'frontage',issuedAt:0,rows:[y(3),y(4),y(5)].sort((a,b)=>a-b),columns:Array.from({length:10},(_,i)=>i),cells,coveragePercent:100,coverageBasis:'passable',squadMin:4,squadMax:4,advanceAfter:'never'}}
 return {s,sec,g,y,cells,side}
}
for(const side of ['blue','red'] as const){
 test(`${side}: emergency response preserves assigned frontage instead of assembling every small squad`,(t)=>{
  const retained=[]
  for(const revision of [1,2] as const){
   const {s,g}=deployedScreen(side,revision)
   let response=false
   for(let i=0;i<45;i++){
    g.time+=.51
    const a=tickBattalion(s,2,side)[0]
    response ||= a?.payload.reason==='rear_interception'
   }
   assert.ok(response,'an actual observed raid receives a legal response')
   retained.push(g.outposts.filter(p=>p.id.startsWith('screen:')&&p.troops>=4).length)
   if(revision===2){
    const mobile=g.columns.find(c=>c.side===side&&c.troops>20)!
    assert.ok(mobile,'mobile reserve supplies the interception')
    assert.ok(g.outposts.filter(p=>p.id.startsWith('screen:')).every(p=>p.troops>=4))
    const before=Math.hypot(mobile.x-mobile.tx,mobile.y-mobile.ty)
    for(let i=0;i<20;i++)updateGameState(g,.05,{baseRegeneration:false})
    assert.ok(Math.hypot(mobile.x-mobile.tx,mobile.y-mobile.ty)<before,'interception moves in the actual game engine')
   }
  }
  t.diagnostic(`Occupied screen positions after 45 decisions: legacy ${retained[0]}, revision2 ${retained[1]}`)
  assert.ok(retained[1]>retained[0],`new screen ${retained[1]} vs legacy ${retained[0]}`)
 })
 test(`${side}: screen protection and next accepted order survive save/restore`,()=>{
  const {s,g}=deployedScreen(side,2)
  for(let i=0;i<8;i++){g.time+=.51;tickBattalion(s,2,side)}
  const restored=JSON.parse(JSON.stringify(s))
  g.time+=.51;restored.sectors[2].game.time=g.time
  assert.deepEqual(tickBattalion(s,2,side),tickBattalion(restored,2,side))
  assert.deepEqual(s.sectors[2],restored.sectors[2])
 })
}

for(const side of ['blue','red'] as const)test(`${side}: automatic advance waits for an observed raid to clear`,()=>{
 for(const revision of [1,2] as const){
  const {s,sec,g,y}=deployedScreen(side,revision)
  delete sec.orders[side].defend
  sec.operations![side]!.advanceAfter='deployment'
  sec.operations![side]!.target={col:8,row:y(14)}
  assert.equal(operationProgress(sec,side)!.phase,'hold')
  for(let i=0;i<60;i++){g.time+=.51;tickBattalion(s,2,side)}
  assert.equal(!!sec.orders[side].attack,revision===1)
 }
})
