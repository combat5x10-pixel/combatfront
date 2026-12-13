import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {enemyDefaults} from '../src/core/enemy-ai'
import {tacticTuning,type TacticalPlan} from '../src/game/tactics/domain'
import {startTournamentBout,advanceTournamentBout} from '../src/game/academy/benchmarks'

// Regression of the independently frozen control battle, not a substitute for
// the full eight-pair admission in verification/counterbattery/run.ts.
test('the assigned counterbattery version changes a real engine order on an independent control seed',t=>{
 t.mock.method(Date,'now',()=>1000)
 const frozen=JSON.parse(readFileSync('verification/counterbattery/frozen.json','utf8'))
 const fixture={index:0,pair:0,leg:0 as const,seed:14307191,mapId:'flat-v1' as const,blue:'friendly:7' as const,red:'enemy:0' as const}
 assert.ok(!frozen.fixtures.some((f:any)=>f.seed===fixture.seed))
 const run=(plan:TacticalPlan)=>{
  const assigned={...plan,status:'assigned' as const}
  const policies={'friendly:7':tacticTuning(frozen.tuning,[assigned],'friendly:7','battalion'),'enemy:0':enemyDefaults('exam')}
  return advanceTournamentBout(startTournamentBout(fixture,policies,'exam'),1200,1500).checkpoint
 }
 const before=run(frozen.base),after=run(frozen.candidate)
 const order=after.bots.blue.tactics?.events.find(e=>e.counterBattery)
 assert.ok(order,'the actual executor must issue the changed branch')
 assert.equal(order.planId,frozen.candidate.id);assert.equal(order.version,2)
 assert.equal(order.status,'ordered');assert.equal(order.condition,'observed_shell')
 assert.ok(order.counterBattery!.first.at<order.counterBattery!.second.at)
 const original=before.visual?.orders.find(o=>o.side==='blue'&&Math.abs(o.seconds-order.seconds)<.02)
 const changed=after.visual?.orders.find(o=>o.side==='blue'&&Math.abs(o.seconds-order.seconds)<.02&&o.type==='artillery')
 assert.ok(original&&changed,'both physical orders are recorded in the control replays')
 assert.notDeepEqual(original.to,changed.to)
 assert.deepEqual(changed.to,[order.target!.x,order.target!.y])
 assert.equal(before.bots.blue.tactics?.planId,frozen.base.id)
 assert.equal(after.bots.blue.tactics?.planId,frozen.candidate.id)
})
