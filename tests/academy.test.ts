import test from 'node:test'
import assert from 'node:assert/strict'
import {COMMANDERS,emptyAcademy,proposeLesson,acceptVerification,operationalAcademy,academyTuning,tuningFingerprint,activeBehavior,ACADEMY_RULES,trainingCommanderTuning} from '../src/game/academy/domain'
import {verifyLesson,lessonPatch,runAcademyScenario,startVerification,advanceVerification,verificationResult} from '../src/game/academy/training'
import {enemyDefaults,defaultEnemyProfile,enemyTuning} from '../src/core/enemy-ai'
import {createBrigade} from '../src/game/brigade/model'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'

test('Academy has 18 stable identities and shares only a tested lesson candidate',()=>{
 const s=emptyAcademy();assert.equal(COMMANDERS.length,18);assert.equal(new Set(COMMANDERS.map(p=>p.id)).size,18)
 proposeLesson(s,{id:'lesson1',kind:'flank',summary:'Прикрытие',source:{type:'exercise',id:'test',commander:'enemy:4'},evidenceIds:['event1'],at:1})
 assert.equal(s.commanders['friendly:0'].received.length,0)
 const base=enemyDefaults('basic'),v={defenseRules:2,rulesVersion:ACADEMY_RULES,suiteVersion:1,pairs:20,training:{},holdout:{},improvement:12,accepted:true,reason:'checked',durationMs:1,seeds:[]} as any
 acceptVerification(s,{id:'job',commander:'enemy:4',difficulty:'basic',lessonId:'lesson1',state:'running',at:1,leaseUntil:100},base,{flankDefense:60},v,2)
 assert.equal(Object.values(s.commanders).filter(p=>p.received.includes('lesson1')).length,18)
 assert.equal(Object.values(s.commanders).filter(p=>p.versions.basic?.length).length,1)
 assert.equal(academyTuning(base,operationalAcademy(s),'enemy:4','basic').flankDefense,60)
 assert.equal(academyTuning(base,operationalAcademy(s),'friendly:4','basic').flankDefense,base.flankDefense)
 assert.deepEqual(academyTuning({...base,flankDefense:30},operationalAcademy(s),'enemy:4','basic'),{...base,flankDefense:30})
 s.commanders['enemy:4'].versions.basic![0].rulesVersion='historical'
 assert.equal(academyTuning(base,operationalAcademy(s),'enemy:4','basic').flankDefense,base.flankDefense)
 assert.ok(tuningFingerprint(base))
})

test('Headless validation uses actual actions, reproducible scenarios and rejects no-op progress',()=>{
 const base=enemyDefaults('basic')
 assert.deepEqual(runAcademyScenario(base,'basic',1997,'flank'),runAcademyScenario(base,'basic',1997,'flank'))
 assert.ok(runAcademyScenario(base,'basic',1997,'flank').actions>0)
 const result=verifyLesson(base,base,'basic','flank')
 assert.equal(result.pairs,20);assert.equal(result.accepted,false);assert.equal(result.improvement,0)
 assert.ok(result.training.before.scenarios<=12);assert.ok(result.holdout.before.scenarios<=8);assert.equal(result.fullBattles?.pairs,0)
})

test('a real artillery-evasion exercise measures both executors without claiming unverified combat improvement',()=>{
 const base={...enemyDefaults('exam'),artilleryEarlyMove:0,decisionMs:700},patch=lessonPatch('rear',base),next={...base,...patch}
 assert.equal(patch.artilleryEarlyMove,1)
 let cp=startVerification(base,next,'exam','rear',1000)
 while(cp.rows.length<20)cp=advanceVerification(cp,1,{budgetMs:1500,maxNewScenarios:2})
 const diagnostic=verificationResult(cp.rows,cp.seeds,cp.durationMs,'rear',{},[],[],true)
 assert.equal(diagnostic.metricVersion,4);assert.ok(diagnostic.holdout.after.gunHp>diagnostic.holdout.before.gunHp)
 assert.equal(diagnostic.modes!.battalion!.pairs,4);assert.equal(diagnostic.modes!.brigade!.pairs,4)
 assert.ok(diagnostic.modes!.battalion!.after.gunHp>diagnostic.modes!.battalion!.before.gunHp)
 assert.ok(diagnostic.modes!.brigade!.after.gunHp>diagnostic.modes!.brigade!.before.gunHp)
 assert.equal(diagnostic.holdout.after.gunLost,0)
 const unconfirmed=verificationResult(cp.rows,cp.seeds,cp.durationMs,'rear')
 assert.equal(unconfirmed.accepted,false,'sixty-second task success does not prove full-match strength')
 assert.equal(unconfirmed.fullBattles?.pairs,0)
 assert.equal(cp.result?.accepted??false,false,'a measurable benefit alone cannot override collateral regression or missing full battles')
 assert.equal(cp.fullBattleRows.length,0,'no completed combat result is invented from an exercise')
})


test('Promotion never reactivates an old untested patch on a changed baseline; rollback preserves history',()=>{
 const s=emptyAcademy(),base=enemyDefaults('basic'),job={id:'job',commander:'enemy:4' as const,difficulty:'basic' as const,lessonId:'first',state:'running' as const,at:1,leaseUntil:100}
 const v={defenseRules:2,rulesVersion:ACADEMY_RULES,suiteVersion:2,metricVersion:2,pairs:20,training:{},holdout:{},improvement:12,accepted:true,reason:'checked',durationMs:1,seeds:[]} as any
 for(const id of ['first','second'])proposeLesson(s,{id,kind:'flank',summary:id,source:{type:'exercise',id,commander:'enemy:4'},evidenceIds:[],at:1})
 acceptVerification(s,job,base,{flankDefense:60},v,2)
 const changed={...base,caution:60}
 acceptVerification(s,{...job,id:'second-job',lessonId:'second'},changed,{recon:60},v,3)
 const versions=s.commanders['enemy:4'].versions.basic!
 assert.equal(versions[1].patch.flankDefense,undefined)
 assert.deepEqual(versions[1].lessonIds,['second'])
 assert.equal(academyTuning(changed,operationalAcademy(s),'enemy:4','basic').flankDefense,base.flankDefense)
 versions[1].revokedAt=4
 assert.equal(versions.length,2)
 assert.equal(activeBehavior(versions)?.version,1)
 assert.equal(academyTuning(changed,operationalAcademy(s),'enemy:4','basic').recon,base.recon)
})
