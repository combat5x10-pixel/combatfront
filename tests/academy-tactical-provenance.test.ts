import test from 'node:test'
import assert from 'node:assert/strict'
import {defaultEnemyProfile,enemyDefaults} from '../src/core/enemy-ai'
import {ACADEMY_RULES,academyTuning,trainingCommanderTuning,tuningFingerprint,tacticalContextFingerprint,type BehaviorVersion} from '../src/game/academy/domain'
import {defaultTactic} from '../src/game/tactics/domain'
import {behaviorProvenance,trainingBehaviorProvenance,mergeBehaviorProvenance} from '../src/game/academy/provenance'
import {normalizeBehaviorProvenance} from '../shared/academy-provenance.mjs'

function fixture(){
 const id='enemy:4' as const,base=enemyDefaults('exam'),profile=defaultEnemyProfile()
 const plans=[defaultTactic(id,'battalion'),defaultTactic(id,'brigade'),defaultTactic(id,'battalion','flat-v1'),defaultTactic(id,'brigade','flat-v1')]
 plans[2].settings={aggression:base.aggression===60?61:60};plans[3].settings={aggression:base.aggression===65?66:65}
 const patch={rearDefense:base.rearDefense===100?90:100},version:BehaviorVersion={version:1,at:10,rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(base),tacticalFingerprint:tacticalContextFingerprint(plans,id),patch,lessonIds:['rear-test'],verification:{defenseRules:2,accepted:true,rulesVersion:ACADEMY_RULES} as any}
 profile.academy={rulesVersion:ACADEMY_RULES,selected:id,profiles:{[id]:{exam:version}},tacticalPlans:plans,trainingAuthority:'all'}
 return {id,base,profile,plans,version,patch}
}
test('battalion provenance survives assigned plans and records the tested mode/map separately from learned policy',()=>{
 const {id,base,profile,plans,patch}=fixture(),actual=trainingCommanderTuning(profile,'exam',id)
 const proof=trainingBehaviorProvenance(profile,'exam',id,actual,'flat-v1')!
 assert.ok(proof);assert.equal(proof.version,1);assert.equal(proof.policyFingerprint,tuningFingerprint({...base,...patch}))
 assert.equal(proof.tacticalFingerprint,tacticalContextFingerprint(plans,id));assert.ok(proof.executionFingerprint!.includes('tactics-sha256:'))
 assert.deepEqual(normalizeBehaviorProvenance(proof),proof)
 assert.equal(trainingBehaviorProvenance(profile,'exam',id,{...actual,rearDefense:base.rearDefense},'flat-v1'),undefined)
 assert.equal(trainingBehaviorProvenance(profile,'exam',id,actual),undefined,'a map-specific policy needs the actual map')
})
test('brigade provenance checks selected plan settings and cannot claim another mode or map',()=>{
 const {id,base,profile,plans}=fixture(),actual={...academyTuning(base,profile.academy,id,'exam'),...plans[3].settings}
 const proof=behaviorProvenance(base,actual,profile.academy,id,'exam',{mode:'brigade',mapId:'flat-v1'})!
 assert.ok(proof);assert.deepEqual(normalizeBehaviorProvenance(proof),proof)
 assert.equal(behaviorProvenance(base,actual,profile.academy,id,'exam',{mode:'battalion',mapId:'flat-v1'}),undefined)
 assert.equal(behaviorProvenance(base,actual,profile.academy,id,'exam',{mode:'brigade',mapId:'valley-v1'}),undefined)
 assert.equal(behaviorProvenance(base,{...actual,aggression:11},profile.academy,id,'exam',{mode:'brigade',mapId:'flat-v1'}),undefined)
})
test('changed context, a plan overriding learned behavior, and changing execution cannot produce valid complete transfer proof',()=>{
 const f=fixture(),actual=trainingCommanderTuning(f.profile,'exam',f.id),proof=trainingBehaviorProvenance(f.profile,'exam',f.id,actual,'flat-v1')!
 f.plans[0].branches[0].percent++
 assert.equal(trainingBehaviorProvenance(f.profile,'exam',f.id,actual,'flat-v1'),undefined)
 const g=fixture();g.plans[2].settings.rearDefense=g.base.rearDefense;g.version.tacticalFingerprint=tacticalContextFingerprint(g.plans,g.id)
 assert.equal(trainingBehaviorProvenance(g.profile,'exam',g.id,trainingCommanderTuning(g.profile,'exam',g.id),'flat-v1'),undefined)
 assert.equal(mergeBehaviorProvenance(proof,{...proof,executionFingerprint:'different'})!.mixed,true)
 assert.equal(normalizeBehaviorProvenance({...proof,tacticalFingerprint:{bad:true}}),undefined)
})
