import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import { campaignMechanic } from '../src/game/campaign/mechanic'
import { createGameSnapshot, hydrateGameSnapshot, isValidGameSnapshot } from '../src/core/mechanics/mechanic1/snapshot'
import { deployTroops } from '../src/core/mechanics/mechanic1/update'
import { createMission01, defenseStatus, updateMission01, recordMissionCommand, SCOUT_SPOTS, type MissionPhase } from '../src/game/campaign/mission01'
import { guideStep } from '../src/game/campaign/guide'

const init=(seed=1)=>campaignMechanic.init('blue',{match:createMatchConfig('flat-v1','blue',seed)})
function simulate(seed:number,restorePhase?:MissionPhase){
  let state=init(seed),runtime=createMission01(seed),restored=false,lastOrder=-10
  const phases=new Set<MissionPhase>(['deployment'])
  const entryRows:number[]=[]
  let retreatOrders=0
  for(let tick=0;tick<5000;tick++){
    campaignMechanic.update(state,.05)
    const oldLaunch=runtime.launched
    retreatOrders+=updateMission01(state,runtime).filter(a=>a.payload.toY===0).length
    if(runtime.launched>oldLaunch)entryRows.push(state.columns.filter(c=>c.side==='red').at(-1)!.y)
    phases.add(runtime.phase)
    if(restorePhase===runtime.phase&&!restored){
      const copy=init(seed)
      assert.equal(hydrateGameSnapshot(copy,createGameSnapshot(state),'blue',true),true)
      runtime=createMission01(seed,JSON.parse(JSON.stringify(runtime)));state=copy;restored=true
    }
    if(runtime.phase==='complete'||runtime.phase==='failed')break
    if(state.gameTime-lastOrder>=2){
      const step=guideStep(state,runtime)
      const shouldAct=runtime.phase!=='assault'||runtime.firstContactAt!==null&&runtime.supportIssuedAt===null
      if(step.source&&step.target&&shouldAct){
        const p={fromX:step.source.x,fromY:step.source.y,toX:step.target.x,toY:step.target.y,percentage:step.percent}
        if(deployTroops(state,p.fromX,p.fromY,p.toX,p.toY,'blue',p.percentage)){
          recordMissionCommand(state,runtime,{type:'deploy',payload:p});lastOrder=state.gameTime
        }
      }
    }
  }
  return {state,runtime,phases,entryRows,restored,retreatOrders}
}
test('mission has no enemy bases, artillery, regeneration, or artillery victory',()=>{
  const s=init();for(let i=0;i<1000;i++)campaignMechanic.update(s,.05)
  assert.equal(s.redBases.length,0);assert.equal(s.redArt.hp,0);assert.equal(s.blueArt.hp,0)
  assert.equal(s.blueBases.reduce((n,b)=>n+b.troops,0),100);assert.equal(s.phase,'playing');assert.equal(campaignMechanic.getWinner(),null)
  assert.equal(s.columns.length,0);assert.equal(s.outposts.length,0)
})
test('user screenshot layout qualifies without arbitrary strongest-group comparison',()=>{
  const s=init();let id=0
  s.outposts=[[5,9,6],[7,9,7],[9,9,5],[3,10,6],[0,11,5],[6,12,48],[3,13,44]].map(([x,y,troops])=>({id:`blue:outpost:${++id}`,side:'blue',x,y,troops,ready:true,buildTimer:0,buildDuration:3,connected:true,withdrawalLocked:false,level:1,range:1,size:1}))
  assert.equal(defenseStatus(s).ready,true)
  const r=createMission01(1);for(let i=0;i<30;i++){s.gameTime+=.05;updateMission01(s,r)}
  assert.equal(r.phase,'assault');assert.ok(s.columns.some(c=>c.side==='red'&&c.y===0))
})
for(const seed of [0,1,2,6,17,31,145,523])test(`play every step using the actual hint: seed ${seed}`,()=>{
  const {state,runtime,phases,entryRows}=simulate(seed)
  assert.equal(runtime.phase,'complete',JSON.stringify({runtime,posts:state.outposts,columns:state.columns}))
  assert.ok(phases.has('reserve'));assert.ok(phases.has('assault'));assert.ok(phases.has('withdrawal'))
  assert.ok(runtime.firstContactAt!==null);assert.ok(runtime.supportIssuedAt!==null);assert.ok(runtime.supportArrived)
  assert.ok(state.stats.casualties.red>0);assert.ok(entryRows.every(y=>y===0))
  assert.equal(defenseStatus(state,true).ready,true);assert.equal(state.phase,'playing')
})
for(const p of ['reserve','assault','withdrawal','reconstitution'] as MissionPhase[])test(`restore and finish at ${p}`,()=>{
  const run=simulate(6,p);assert.equal(run.restored,true);assert.equal(run.runtime.phase,'complete')
})
test('campaign snapshots require explicit local validation and retain next IDs and phase',()=>{
  const s=init(),snapshot=createGameSnapshot(s)
  assert.equal(isValidGameSnapshot(snapshot),false);assert.equal(isValidGameSnapshot(snapshot,true),true)
  assert.equal(hydrateGameSnapshot(init(),snapshot,'blue'),false)
  assert.equal(hydrateGameSnapshot(init(),snapshot,'blue',true),true)
})
test('less than four outposts does not start an attack; marked cells are recommendations',()=>{
  const s=init(),r=createMission01(2)
  for(let i=0;i<3;i++){const b=s.blueBases[i],p=SCOUT_SPOTS[i];deployTroops(s,b.x,b.y,p.x,p.y,'blue',25)}
  for(let i=0;i<1200;i++){campaignMechanic.update(s,.05);updateMission01(s,r)}
  assert.equal(r.phase,'deployment');assert.equal(s.columns.filter(c=>c.side==='red').length,0)
})

test('incoming support cannot be mistaken for already returned reserves',()=>{
  const s=init();let n=0
  s.outposts=[...SCOUT_SPOTS.map(p=>({...p,troops:6})),{x:3,y:14,troops:40}].map(p=>({...p,id:`blue:outpost:${++n}`,side:'blue',ready:true,buildTimer:0,buildDuration:3,connected:true,withdrawalLocked:false,level:1,range:1,size:1}))
  assert.equal(defenseStatus(s,true).ready,true)
  const b=s.blueBases[0];deployTroops(s,b.x,b.y,SCOUT_SPOTS[0].x,SCOUT_SPOTS[0].y,'blue',100)
  assert.equal(defenseStatus(s,true).ready,false)
})

test('retreating enemies use columns and can actually leave the far edge',()=>{
  const run=simulate(17)
  assert.ok(run.retreatOrders>0)
})


test('an escaping group walks to the boundary and is not counted as a casualty',()=>{
  const s=init(),r=createMission01(1);r.phase='withdrawal'
  s.outposts.push({id:'red:outpost:1',side:'red',x:8,y:4,troops:10,ready:true,buildTimer:0,buildDuration:3,connected:false,withdrawalLocked:false,level:1,range:1,size:1})
  for(let i=0;i<200;i++){campaignMechanic.update(s,.05);updateMission01(s,r)}
  assert.equal(r.escaped,10);assert.equal(s.stats.casualties.red,0)
  assert.equal(s.outposts.filter(o=>o.side==='red').length,0)
  assert.equal(s.columns.filter(o=>o.side==='red').length,0)
})
