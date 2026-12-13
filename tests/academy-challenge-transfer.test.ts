import {test} from 'node:test'
import assert from 'node:assert/strict'
import {enemyDefaults} from '../src/core/enemy-ai'
import {ACADEMY_RULES,academyTuning,tuningFingerprint,type AcademyOperational,type Verification} from '../src/game/academy/domain'
import {behaviorProvenance} from '../src/game/academy/provenance'
const metric={score:96,losses:2,gunHp:9,actions:12,errors:0,won:1,defeats:0,gunLost:0,scenarios:1}
const proof:Verification={defenseRules:2,rulesVersion:ACADEMY_RULES,suiteVersion:4,metricVersion:4,pairs:20,training:{before:metric,after:metric},holdout:{before:metric,after:metric},improvement:1,accepted:true,reason:'Fixture for application boundary',durationMs:0,seeds:[]}
function operational():AcademyOperational{
 const exam=enemyDefaults('exam')
 return {rulesVersion:ACADEMY_RULES,selected:'enemy:2',trainingBaselines:{'enemy:2':{basic:enemyDefaults('basic'),tactical:enemyDefaults('tactical'),adaptive:enemyDefaults('adaptive'),exam}},protectedFields:{'enemy:2':{basic:['reservePercent']}},profiles:{'enemy:2':{exam:{version:1,lessonIds:['test'],rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(exam),patch:{caution:Math.min(90,exam.caution+20),reservePercent:50,decisionMs:100,tacticalDepth:4},verification:proof,at:1}}}}
}
test('maximum learned priorities transfer to a reduced player challenge without overriding pace or explicit settings',()=>{
 const academy=operational(),base=enemyDefaults('basic'),next=academyTuning(base,academy,'enemy:2','basic')
 assert.ok(next.caution>base.caution)
 assert.equal(next.decisionMs,base.decisionMs)
 assert.equal(next.tacticalDepth,base.tacticalDepth)
 assert.equal(next.reservePercent,base.reservePercent)
 assert.deepEqual(academyTuning(base,academy,'enemy:3','basic'),base,'a different commander cannot borrow the policy')
})
test('projection stops when either baseline or accepted version is no longer applicable',()=>{
 const base=enemyDefaults('basic')
 let academy=operational();academy.trainingBaselines!['enemy:2'].exam!.caution++
 assert.deepEqual(academyTuning(base,academy,'enemy:2','basic'),base)
 academy=operational();assert.deepEqual(academyTuning({...base,caution:base.caution+1},academy,'enemy:2','basic'),{...base,caution:base.caution+1})
 academy=operational();academy.profiles['enemy:2'].exam!.applicable=false
 assert.deepEqual(academyTuning(base,academy,'enemy:2','basic'),base)
 assert.deepEqual(academyTuning(enemyDefaults('exam'),academy,'enemy:2','exam'),enemyDefaults('exam'))
})
test('a new explicit order at the same baseline value blocks the complete direct learned policy',()=>{
 const academy=operational(),base=enemyDefaults('exam')
 assert.notDeepEqual(academyTuning(base,academy,'enemy:2','exam'),base)
 academy.protectedFields!['enemy:2'].exam=['reservePercent']
 assert.deepEqual(academyTuning(base,academy,'enemy:2','exam'),base)
 assert.deepEqual(academyTuning(enemyDefaults('basic'),academy,'enemy:2','basic'),enemyDefaults('basic'))
})
test('verified conditional decisions survive every challenge with their exact variants and exam provenance',()=>{
 const academy=operational(),version=academy.profiles['enemy:2'].exam!
 const skills={'skill-01':1,'skill-14':2,'skill-32':3}
 version.patch={academySkills:{...skills}}
 for(const difficulty of ['basic','tactical','adaptive','exam'] as const){
  const base=enemyDefaults(difficulty),next=academyTuning(base,academy,'enemy:2',difficulty)
  assert.deepEqual(next.academySkills,skills,`${difficulty} retains variants rather than scaling them`)
  assert.notEqual(next.academySkills,version.patch.academySkills,'battle state cannot mutate the saved verified policy')
  for(const field of ['decisionMs','commanderDecisionMs','tacticalDepth','artilleryEarlyMove'] as const)assert.equal(next[field],base[field])
  const provenance=behaviorProvenance(base,next,academy,'enemy:2',difficulty)!
  assert.ok(provenance,'skill-only learning remains observable in the actual controller')
  assert.equal(provenance.version,version.version)
  assert.equal(provenance.trainedDifficulty,'exam')
  assert.equal(provenance.projected,difficulty!=='exam')
  assert.equal(provenance.policyFingerprint,tuningFingerprint(next))
  assert.deepEqual(provenance.lessonIds,version.lessonIds)
  assert.equal(behaviorProvenance(base,{...next,academySkills:undefined},academy,'enemy:2',difficulty),undefined,'a controller which drops the skills cannot claim their use')
 }
})
test('skill-only transfer respects protected choices and never borrows an inapplicable exam proof',()=>{
 const academy=operational(),base=enemyDefaults('basic'),version=academy.profiles['enemy:2'].exam!
 version.patch={academySkills:{'skill-01':1}}
 academy.protectedFields!['enemy:2'].basic=['academySkills']
 assert.deepEqual(academyTuning(base,academy,'enemy:2','basic'),base)
 assert.equal(behaviorProvenance(base,base,academy,'enemy:2','basic'),undefined)
 academy.protectedFields!['enemy:2'].basic=[]
 version.applicable=false
 assert.deepEqual(academyTuning(base,academy,'enemy:2','basic'),base)
 version.applicable=true
 version.revokedAt=2
 assert.deepEqual(academyTuning(base,academy,'enemy:2','basic'),base)
})
