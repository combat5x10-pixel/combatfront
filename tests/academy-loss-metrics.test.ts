import test from 'node:test'
import assert from 'node:assert/strict'
import {enemyDefaults} from '../src/core/enemy-ai'
import {armyStrength} from '../src/core/mechanics/mechanic1/army-strength'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
import {startAcademyScenario,scenarioMetric} from '../src/game/academy/training'

const post=(side:'red'|'blue',troops:number):Outpost=>({id:`loss-fixture-${side}`,side,x:3,y:side==='red'?5:14,troops,ready:true,range:2,level:2,size:2,buildDuration:0,buildTimer:0,connected:true,withdrawalLocked:false})

test('legacy lesson losses preserve real improvements despite base and field rounding',()=>{
 for(const kind of ['rear','flank','concentration','recon'] as const){
  const before=startAcademyScenario(enemyDefaults('exam'),1000,kind)
  before.initial=before.initialEnemy=125
  for(const bases of [before.game.redBases,before.game.blueBases])bases.forEach((base,index)=>{base.troops=index===0?100:0})
  before.game.columns=[];before.game.outposts=[post('red',23.8),post('blue',23.8)]
  before.game.stats.casualties={red:1.2,blue:1.2}
  const after=structuredClone(before)
  after.game.redBases[0].troops=99.95;after.game.blueBases[0].troops=99.95
  after.game.outposts=[post('red',23.95),post('blue',23.95)]
  after.game.stats.casualties={red:1.1,blue:1.1}

  // Both armies started with 125. Actual survivors increase 123.8 → 123.9,
  // but the UI totals fall 123 → 122 when losses are spread across positions.
  assert.equal(before.initial-armyStrength(before.game,'red').total,2)
  assert.equal(after.initial-armyStrength(after.game,'red').total,3)
  const measuredBefore=scenarioMetric(before),measuredAfter=scenarioMetric(after)
  assert.equal(measuredBefore.losses,1.2,kind)
  assert.equal(measuredAfter.losses,1.1,kind)
  assert.ok(measuredAfter.losses<measuredBefore.losses,kind)
  assert.equal(measuredBefore.task?.enemyLosses,1.2,kind)
  assert.equal(measuredAfter.task?.enemyLosses,1.1,kind)
 }
})

test('reinforcements do not erase recorded casualties from legacy lesson metrics',()=>{
 const checkpoint=startAcademyScenario(enemyDefaults('exam'),1000,'rear')
 checkpoint.game.stats.casualties={red:12.5,blue:7.25}
 checkpoint.game.redBases[0].troops+=50;checkpoint.game.blueBases[0].troops+=50
 const metric=scenarioMetric(checkpoint)
 assert.equal(metric.losses,12.5)
 assert.equal(metric.task?.enemyLosses,7.25)
})
