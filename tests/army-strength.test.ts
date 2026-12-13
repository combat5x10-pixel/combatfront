import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import { armyStrength } from '../src/core/mechanics/mechanic1/army-strength'
import { createMatchConfig } from '../src/core/match'
import { deployTroops } from '../src/core/mechanics/mechanic1/update'

test('army totals include unseen reserves and field troops without double-counting arrived columns', () => {
  const state=mechanic1.init('blue',{match:createMatchConfig('flat-v1','blue',42)})
  assert.deepEqual(armyStrength(state,'red'),{total:100,bases:100,field:0})
  const base=state.redBases[0]
  assert.ok(deployTroops(state,base.x,base.y,3,7,'red',100))
  assert.deepEqual(armyStrength(state,'red'),{total:100,bases:75,field:25})
  const column=state.columns[0]
  column.arrived=true
  state.outposts.push({id:'arrived',side:'red',x:3,y:7,troops:25,level:2,range:2,size:2,ready:true,buildTimer:0,buildDuration:0,connected:true})
  assert.deepEqual(armyStrength(state,'red'),{total:100,bases:75,field:25})
  assert.deepEqual(armyStrength(state,'blue'),{total:100,bases:100,field:0})
})
