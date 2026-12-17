import test from 'node:test'
import assert from 'node:assert/strict'
import {createMatchConfig,isSupportedMatchConfig,matchForces,withFieldRules,withForces} from '../src/core/match'
import {isMatchForces} from '../src/core/types'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {advanceBaseSupply} from '../src/core/mechanics/mechanic1/base-supply'
import {reinforcementRemaining,trainingReserve} from '../src/core/mechanics/mechanic1/battle-limits'
import {createGameSnapshot,isValidGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import {parseOnlineMatchConfig} from '../src/firebase/roomValidation'
import {canonicalBattleState} from '../src/game/battleJournal'

// «Условия боя» (17.12.2026): starting forces are a versioned match config field.
const base=()=>createMatchConfig('flat-v1','blue',4242)

test('default forces leave the match config and the initial state byte-for-byte unchanged',()=>{
 const config=base()
 assert.deepEqual(withForces(config,{baseTroops:25,reserve:300}),config)
 assert.equal('forces' in withForces(config,{baseTroops:25,reserve:300}),false)
 const plain=initGameState('blue',{match:{...config,battleLimits:1}})
 const viaDefaults=initGameState('blue',{match:{...withForces(config,{baseTroops:25,reserve:300}),battleLimits:1}})
 assert.equal(JSON.stringify(canonicalBattleState(viaDefaults)),JSON.stringify(canonicalBattleState(plain)))
 assert.deepEqual(matchForces(config),{baseTroops:25,reserve:300})
})

test('only offered values, never the default pair or unknown keys, are valid forces',()=>{
 assert.ok(isMatchForces({revision:1,baseTroops:50,reserve:300}))
 assert.ok(isMatchForces({revision:1,baseTroops:25,reserve:600}))
 assert.equal(isMatchForces({revision:1,baseTroops:25,reserve:300}),false)
 assert.equal(isMatchForces({revision:1,baseTroops:40,reserve:300}),false)
 assert.equal(isMatchForces({revision:2,baseTroops:50,reserve:300}),false)
 assert.equal(isMatchForces({revision:1,baseTroops:50,reserve:300,extra:1}),false)
 const chosen=withForces(base(),{baseTroops:50,reserve:150})
 assert.ok(isSupportedMatchConfig(chosen))
 assert.equal(isSupportedMatchConfig({...chosen,forces:{revision:1,baseTroops:60,reserve:150}}),false)
 // A scenario sets its own placements and reserves.
 const scenario={...chosen,scenario:{} as never}
 assert.equal(isSupportedMatchConfig(scenario),false)
})

test('chosen forces set the troops on every base and the replacement reserve',()=>{
 const match={...withFieldRules(withForces(base(),{baseTroops:35,reserve:450}),'entrench'),battleLimits:1 as const}
 const g=initGameState('blue',{match})
 for(const b of [...g.blueBases,...g.redBases])assert.equal(b.troops,35)
 assert.equal(trainingReserve(g.match),450)
 assert.equal(reinforcementRemaining(g,'blue'),450)
 let blue=0
 for(let i=0;i<60000&&blue<500;i++){
  g.time+=.1
  for(const b of [...g.blueBases,...g.redBases])b.troops=0
  blue+=advanceBaseSupply(g,'blue',.1)
 }
 assert.equal(blue,450)
 assert.equal(reinforcementRemaining(g,'blue'),0)
 // Saved battles with a budget above 300 validate against their own reserve.
 assert.ok(isValidGameSnapshot(createGameSnapshot(g)))
})

test('a 600 reserve battle validates while a classic battle still caps its budget at 300',()=>{
 const g=initGameState('blue',{match:{...withForces(base(),{baseTroops:25,reserve:600}),battleLimits:1}})
 g.battleBudget!.used.blue=500
 assert.ok(isValidGameSnapshot(createGameSnapshot(g)))
 const classic=initGameState('blue',{match:{...base(),battleLimits:1}})
 classic.battleBudget!.used.blue=500
 assert.equal(isValidGameSnapshot(createGameSnapshot(classic)),false)
})

test('an online config keeps valid forces for re-simulation and drops invalid ones',()=>{
 const chosen=withForces(base(),{baseTroops:15,reserve:600})
 assert.deepEqual(parseOnlineMatchConfig(chosen)?.forces,{revision:1,baseTroops:15,reserve:600})
 assert.equal(parseOnlineMatchConfig({...chosen,forces:{revision:1,baseTroops:15,reserve:601}}),null)
 assert.equal('forces' in (parseOnlineMatchConfig(base()) ?? {}),false)
})
