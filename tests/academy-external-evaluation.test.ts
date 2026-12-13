import test from 'node:test'
import assert from 'node:assert/strict'
import {reinforcementRemaining} from '../src/core/mechanics/mechanic1/battle-limits'
import {enemyDefaults} from '../src/core/enemy-ai'
import {advanceExternalEvaluation,externalEvaluationSummary,externalFixture,startExternalEvaluation} from '../src/game/academy/external-evaluation'
import {tacticalExecutionCheck} from '../src/game/academy/execution-check'
import {mechanismEvidence} from '../src/game/academy/mechanism-evidence'

const create=()=>startExternalEvaluation('friendly:0',1,enemyDefaults('exam'),{...enemyDefaults('exam'),caution:90},[1,2,3],100)
test('external corpus is frozen, excluded from admission, mirrored against three legal policies on all six maps',()=>{
 const run=create(),again=create();assert.deepEqual(run,again);assert.equal(run.total,24);assert.equal(run.opponents.length,3);assert.equal(new Set(run.blocks.map(b=>b.seed)).size,6)
 assert.ok(run.blocks.every(b=>!run.excludedSeeds.includes(b.seed)))
 for(let block=0;block<6;block++){
  const cases=Array.from({length:4},(_,i)=>externalFixture(run,block*4+i));assert.equal(new Set(cases.map(c=>c.fixture.seed)).size,1);assert.equal(new Set(cases.map(c=>c.fixture.mapId)).size,1)
  assert.deepEqual(cases.map(c=>c.variant),['baseline','candidate','baseline','candidate']);assert.deepEqual(cases.map(c=>c.side),['blue','blue','red','red'])
 }
 assert.equal(run.scope,'battalion_1v1');assert.equal(run.purpose,'post_admission_only');assert.equal(externalEvaluationSummary(run).effect,null)
})
test('external engine uses bounded ticks, fixed 300 reserves, exact JSON continuation and rejects policy mutation',()=>{
 const run=create(),first=advanceExternalEvaluation(run,20,1500),same=advanceExternalEvaluation(JSON.parse(JSON.stringify(run)),20,1500)
 assert.equal(first.status,'running',first.error);assert.deepEqual(first,same);assert.equal(first.checkpoint!.ticks,20);assert.equal(run.checkpoint,undefined)
 assert.equal(reinforcementRemaining(first.checkpoint!.game,'blue')+first.checkpoint!.game.battleBudget!.used.blue,300)
 assert.deepEqual(advanceExternalEvaluation(first,20,1500),advanceExternalEvaluation(JSON.parse(JSON.stringify(first)),20,1500))
 const damaged=structuredClone(first);damaged.candidate.caution--
 assert.equal(advanceExternalEvaluation(damaged).status,'failed')
})
test('uncertainty uses complete paired seed blocks, never individual correlated games as extra evidence',()=>{
 const run=create()
 // Synthetic mathematical evidence, never sent to the admission gate or engine.
 run.results=Array.from({length:7},(_,i)=>({index:i,block:Math.floor(i/4),side:i%4<2?'blue':'red',variant:i%2?'candidate':'baseline',winner:'blue',endReason:'captured',seconds:50,losses:1,points:i%2?1:0,actions:['send']})) as any
 const s=externalEvaluationSummary(run);assert.equal(s.independentSeedBlocks,1);assert.equal(s.effect,1);assert.deepEqual(s.interval95,[-1,1]);assert.deepEqual(s.actions,['send'])
})
test('execution reasons distinguish scope, wrong version, missing tape and an untriggered branch',()=>{
 const task={sourceMode:'battalion',appliedVersionId:'plan',commanderId:'friendly:0',engineVersion:'rules',proposedChange:{planId:'plan',version:2,mapId:'flat-v1'}},base={rulesVersion:'rules',mapId:'flat-v1',tacticalExecution:{'friendly:0':{planId:'plan',version:2,events:[]}}}
 assert.equal(tacticalExecutionCheck(task,base,'match',1,'brigade').reasonCode,'outside_scope')
 assert.equal(tacticalExecutionCheck(task,{...base,tacticalExecution:{}},'match',1,'battalion').reasonCode,'incomplete_record')
 assert.equal(tacticalExecutionCheck(task,{...base,tacticalExecution:{'friendly:0':{planId:'other',version:2,events:[]}}},'match',1,'battalion').reasonCode,'version_not_used')
 assert.equal(tacticalExecutionCheck(task,base,'match',1,'battalion').reasonCode,'no_opportunity')
 const events=[{planId:'plan',version:2,commander:'friendly:0',branch:'rear',seconds:10,status:'ordered',action:{type:'send'}}]
 assert.equal(tacticalExecutionCheck(task,{...base,tacticalExecution:{'friendly:0':{planId:'plan',version:2,events}}},'match',1,'battalion').reasonCode,'execution_observed')
})
test('mechanism receipt compares actual orders and cannot claim causality from missing archived traces',()=>{
 const visual={complete:true,orders:[{tick:1,side:'red',type:'send',from:[1,1],to:[2,2]}]}
 const unchanged:any={before:{visual},after:{visual:structuredClone(visual)}}
 const first=mechanismEvidence([unchanged],['episode-1']);assert.equal(first.status,'no_action_change_observed');assert.equal(first.causality,'not_established')
 const changed=structuredClone(unchanged);changed.after.visual.orders[0].to=[3,3]
 const second=mechanismEvidence([unchanged,changed],['episode-2'],first);assert.equal(second.status,'action_change_observed');assert.deepEqual(second.sourceEvidenceIds,['episode-1','episode-2'])
 assert.equal(mechanismEvidence([{before:{visual:{...visual,ref:'archive'}},after:{visual}}] as any,[]).status,'awaiting_trace')
})
