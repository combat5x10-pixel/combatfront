import {test} from 'node:test'
import assert from 'node:assert/strict'
import {acceptVerification,emptyAcademy,proposeLesson,tuningFingerprint,ACADEMY_RULES,type Verification} from '../src/game/academy/domain'
import {enemyDefaults} from '../src/core/enemy-ai'
import {verificationExplanation} from '../src/game/academy/trial-presentation'
const metric={score:98,losses:2,gunHp:9,actions:10,errors:0,won:1,defeats:0,gunLost:0,scenarios:1}
const full={pairs:2,before:metric,after:metric,safe:true,comparableVictoryTime:{pairs:2,before:350,after:340}}
const proof=():Verification=>({defenseRules:2,rulesVersion:ACADEMY_RULES,suiteVersion:4,metricVersion:4,pairs:20,training:{before:metric,after:metric},holdout:{before:metric,after:metric},improvement:1,accepted:true,reason:'fixture at admission boundary',durationMs:1,seeds:[],fullBattles:structuredClone(full)})
test('admission preserves the previous policy until both full battles and all prior skills are proved',()=>{
 const s=emptyAcademy(),base=enemyDefaults('exam')
 for(const [id,kind] of [['old','rear'],['new','flank']] as const)proposeLesson(s,{id,kind,summary:kind,source:{type:'exercise',id,commander:'enemy:1'},evidenceIds:[],at:1})
 s.commanders['enemy:1'].versions.exam=[{version:1,lessonIds:['old'],rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(base),patch:{caution:70},verification:proof(),at:1}]
 const job={id:'job',commander:'enemy:1' as const,difficulty:'exam' as const,lessonId:'new',state:'running' as const,at:2,leaseUntil:100}
 const missing=proof();acceptVerification(s,job,base,{flankDefense:80},missing,3)
 assert.equal(missing.accepted,false);assert.equal(s.commanders['enemy:1'].versions.exam!.length,1)
 const incomplete=proof();incomplete.regression={rear:{pairs:4,before:metric,after:metric,safe:true}};delete incomplete.fullBattles
 acceptVerification(s,job,base,{flankDefense:80},incomplete,4)
 assert.equal(incomplete.accepted,false);assert.equal(s.commanders['enemy:1'].versions.exam!.length,1)
 const complete=proof();complete.regression={rear:{pairs:4,before:metric,after:metric,safe:true}}
 acceptVerification(s,job,base,{flankDefense:80},complete,5)
 assert.equal(complete.accepted,true);assert.deepEqual(s.commanders['enemy:1'].versions.exam!.at(-1)!.lessonIds,['old','new'])
})
test('a failed 87.7 to 87.2 experiment explains retained ability and shows observable evidence first',()=>{
 const v=proof();v.accepted=false;v.target={kind:'rear',label:'Сохранение орудия',unit:'пункты'}
 v.holdout={before:{...metric,score:87.7},after:{...metric,score:87.2}}
 const view=verificationExplanation(v)
 assert.match(view.summary,/Прежнее поведение сохранено/)
 assert.match(view.score.explanation,/не рейтинг комбата/)
 assert.match(view.score.formula,/прочность орудия/)
 assert.equal(view.facts[0].label,'Победы в контрольных эпизодах')
 assert.ok(view.facts.some(row=>row.label==='Время до победы в сопоставимых полных боях'))
})
