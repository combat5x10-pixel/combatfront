import test from 'node:test'
import assert from 'node:assert/strict'
import {enemyDefaults,enemyTuning,defaultEnemyProfile} from '../src/core/enemy-ai'
import {createBotCtx,createDefenseBotCtx} from '../src/core/mechanics/mechanic1/bot'
import {ACADEMY_RULES,emptyAcademy,operationalAcademy,academyTuning,currentBehavior,tuningFingerprint,acceptVerification,proposeLesson,type BehaviorVersion,type Verification,type AcademyOperational} from '../src/game/academy/domain'
import {startAcademyScenario,startVerification} from '../src/game/academy/training'
import {verificationResult} from '../src/game/academy/verification-evidence'
import {startTournamentBout,tournamentFixtures,advanceTournamentBout,checkpointIntegrity} from '../src/game/academy/benchmarks'

const base=enemyDefaults('exam')
const metric={score:80,losses:1,gunHp:9,actions:3,errors:0,won:1,defeats:0,gunLost:0,scenarios:1}
const proof=(defenseRules?:0|1|2):Verification=>({...(defenseRules?{defenseRules}:{}),rulesVersion:ACADEMY_RULES,suiteVersion:2,pairs:20,training:{before:metric,after:metric},holdout:{before:metric,after:metric},improvement:1,accepted:true,reason:'Saved positive policy fixture',durationMs:1,seeds:[1]})
const version=(defenseRules?:0|1|2):BehaviorVersion=>({version:1,at:1,lessonIds:['rear'],rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(base),patch:{rearDefense:base.rearDefense===100?90:100},verification:proof(defenseRules)})

test('current defense cannot relabel a historical accepted proof as a new verified policy',()=>{
 for(const revision of [undefined,1] as const){
  const saved=version(revision),before=JSON.stringify(saved),state=emptyAcademy()
  state.commanders['enemy:4'].versions.exam=[saved]
  assert.equal(currentBehavior([saved]),undefined)
  assert.equal(operationalAcademy(state).profiles['enemy:4'].exam,undefined)
  const frozen:AcademyOperational={rulesVersion:ACADEMY_RULES,selected:'enemy:4',profiles:{'enemy:4':{exam:saved}}}
  assert.equal(academyTuning(base,frozen,'enemy:4','exam').rearDefense,base.rearDefense)
  for(const oldRevision of [0,1] as const)assert.equal(academyTuning(base,frozen,'enemy:4','exam',oldRevision).rearDefense,saved.patch.rearDefense)
  const profile=defaultEnemyProfile();profile.academy=frozen
  assert.equal(enemyTuning(profile,'brigade','exam',4,true,1).rearDefense,saved.patch.rearDefense)
  assert.equal(enemyTuning(profile,'brigade','exam',4).rearDefense,base.rearDefense)
  assert.equal(JSON.stringify(saved),before,'historical proof remains byte-for-byte unchanged')
 }
 const current=version(2);assert.equal(currentBehavior([current]),current)
})

test('admission refuses an old controller certificate even when engine and baseline still match',()=>{
 const state=emptyAcademy(),commander='enemy:4' as const
 proposeLesson(state,{id:'rear',kind:'rear',summary:'saved proof',source:{type:'exercise',id:'case',commander},at:0,evidenceIds:[]})
 const stale=proof(1)
 acceptVerification(state,{id:'stale',commander,difficulty:'exam',lessonId:'rear',state:'running',at:1,leaseUntil:20},base,{rearDefense:99},stale,2)
 assert.equal(stale.accepted,false);assert.equal(state.commanders[commander].versions.exam,undefined)
 assert.equal(state.commanders[commander].rejected[0].verification?.defenseRules,1)
 assert.match(stale.reason,/прежней версии обороны/)
})

test('retry of an already applied historical job preserves its accepted certificate',()=>{
 const state=emptyAcademy(),commander='enemy:4' as const,patch={rearDefense:99}
 proposeLesson(state,{id:'rear',kind:'rear',summary:'saved proof',source:{type:'exercise',id:'case',commander},at:0,evidenceIds:[]})
 const saved={...version(1),sourceJobId:'applied-old',patch,candidateFingerprint:tuningFingerprint({...base,...patch})}
 state.commanders[commander].versions.exam=[saved]
 const before=JSON.stringify(state),certificate=JSON.stringify(saved.verification)
 acceptVerification(state,{id:'applied-old',commander,difficulty:'exam',lessonId:'rear',state:'done',at:1,leaseUntil:20},base,patch,saved.verification,3)
 assert.equal(JSON.stringify(state),before)
 assert.equal(JSON.stringify(saved.verification),certificate)
})

test('new controller and training proof use revision two while explicit old checkpoints continue their own controller',()=>{
 assert.equal(createDefenseBotCtx('exam').defenseRules,2)
 assert.equal(startVerification(base,base,'exam','rear',10).defenseRules,2)
 assert.equal(verificationResult([],[],0,'rear').defenseRules,2)
 const fixture=tournamentFixtures(33,4)[0]
 for(const revision of [0,1,2] as const){
  const bot=createBotCtx('exam',revision?{defenseRules:revision}:{})
  assert.equal(createDefenseBotCtx('exam',JSON.parse(JSON.stringify(bot))).defenseRules,revision||undefined)
  const scenario=startAcademyScenario(base,12,'rear',false,base,20,'battalion',{defenseRules:revision})
  assert.equal(scenario.bot.defenseRules,revision||undefined)
  const bout=startTournamentBout(fixture,{},'exam',revision)
  assert.equal(bout.bots.red.defenseRules,revision||undefined)
  const saved=JSON.parse(JSON.stringify(bout)),a=advanceTournamentBout(bout,2,1000),b=advanceTournamentBout(saved,2,1000)
  assert.deepEqual(a,b);assert.equal(a.checkpoint.bots.red.defenseRules,revision||undefined)
  assert.equal(a.checkpoint.integrity,checkpointIntegrity(a.checkpoint))
 }
})
