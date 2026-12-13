import test from 'node:test'
import assert from 'node:assert/strict'
import {ACADEMY_RULES,emptyAcademy,operationalAcademy,type BehaviorVersion,type Verification,type TrialMetric} from '../src/game/academy/domain'
import type {AcademyResponse} from '../src/game/academy/store'
import {tacticalLearningMarkup} from '../src/ui/tacticalLearning'
import {academyHasForegroundWork} from '../src/ui/academyEvidence'
import {AcademyScene} from '../src/scenes/AcademyScene'
import {defaultTactic,LESSONS_ENABLED,INTERNAL_LEARNING_ENABLED} from '../src/game/tactics/domain'

const metric=(score=80):TrialMetric=>({score,losses:10,gunHp:100,actions:5,errors:0,won:1,defeats:0,gunLost:0,scenarios:4})
function proof(accepted=true):Verification{return {defenseRules:2,rulesVersion:ACADEMY_RULES,suiteVersion:4,pairs:20,training:{before:metric(),after:metric(95)},holdout:{before:metric(),after:metric(95)},improvement:15,accepted,reason:accepted?'Перехват улучшен, поражения и потери орудия не выросли.':'Орудие потеряно чаще; прежний вариант сохранён.',durationMs:100,seeds:[1,2],fullBattles:{pairs:2,before:metric(),after:metric(),safe:true,comparableVictoryTime:{pairs:2,before:200,after:180}}}}
function setup():AcademyResponse{const state=emptyAcademy();state.version=1;return {state,operational:operationalAcademy(state),rulesVersion:ACADEMY_RULES}}
function admit(response:AcademyResponse){const version:BehaviorVersion={version:2,lessonIds:['private-lesson-id'],rulesVersion:ACADEMY_RULES,baseline:'test-baseline',patch:{rearDefense:90},verification:proof(),at:1,applicable:true};response.state.commanders['enemy:4'].versions.exam=[version];response.operational=operationalAcademy(response.state);return version}

test('tactical dossier shows a current accepted proof without restoring public lesson controls',()=>{
 const r=setup();admit(r)
 const html=tacticalLearningMarkup(r,'enemy:4')
 assert.match(html,/Подтверждённый профиль · версия 2/)
 assert.match(html,/Доказательства принятой версии · максимальная сложность/)
 assert.match(html,/До<\/th><th scope="col">После/)
 assert.doesNotMatch(html,/private-lesson-id|data-train|data-player-lesson/)
 assert.equal(LESSONS_ENABLED,false);assert.equal(INTERNAL_LEARNING_ENABLED,true)
 const page:any=new AcademyScene();page.plan=defaultTactic('enemy:4','battalion');page.academy=r;page.data={history:[],pending:[]}
 assert.match(page.historyMarkup(),/Отработка тактики/)
 const summary=page.planMarkup()
 assert.match(summary,/Назначенная тактика/)
 assert.match(summary,/<details[^>]*data-disclosure="scenarios"[^>]*><summary>Все ситуации боя/)
 assert.doesNotMatch(summary,/data-field|data-setting/)
 page.editing=true
 assert.match(page.planMarkup(),/Ситуация боя/)
 assert.match(page.planMarkup(),/data-field="when"/)
 assert.doesNotMatch(page.planMarkup(),/data-train|data-player-lesson/)
})

test('revoked, incompatible, previous-rules and absent operational proof never appear as a current accepted profile',()=>{
 for(const invalidate of [
  (r:AcademyResponse,v:BehaviorVersion)=>{v.revokedAt=2},
  (r:AcademyResponse,v:BehaviorVersion)=>{v.applicable=false},
  (r:AcademyResponse,v:BehaviorVersion)=>{delete v.applicable},
  (r:AcademyResponse,v:BehaviorVersion)=>{v.rulesVersion='old-rules'},
  (r:AcademyResponse,v:BehaviorVersion)=>{v.verification.rulesVersion='old-rules'},
  (r:AcademyResponse,v:BehaviorVersion)=>{v.verification.defenseRules=1},
  (r:AcademyResponse,v:BehaviorVersion)=>{r.operational.profiles['enemy:4']={}},
 ]){const r=setup(),v=admit(r);invalidate(r,v);const html=tacticalLearningMarkup(r,'enemy:4');assert.match(html,/Подтверждённого улучшения для текущих условий пока нет/);assert.doesNotMatch(html,/Подтверждённый профиль · версия/)}
})

test('dossier states exact action, acceptance criterion and unfinished full-battle control',()=>{
 const r=setup();r.state.lessons=[{id:'private-task',kind:'flank',summary:'Общий разбор',source:{type:'battle',id:'private-battle',commander:'enemy:4'},evidenceIds:[],at:1,status:'candidate',rulesVersion:ACADEMY_RULES,verifiedBy:[],assignment:{issuer:'staff',objective:'Закрыть прорыв в тыл',requiredAction:'Вернуть ближайшую группу к обходящему противнику.',successCriterion:'Сохранить орудие без ухудшения побед в контрольных боях.',assignedAt:1}}]
 r.state.jobs=[{id:'private-job',commander:'enemy:4',difficulty:'exam',lessonId:'private-task',state:'pending',at:1,leaseUntil:0,checkpoint:{revision:4,rulesVersion:ACADEMY_RULES,rows:Array.from({length:20},()=>({})),priorKinds:['rear'],regressionRows:{rear:Array.from({length:4},()=>({}))},fullBattleRows:[]} as any}]
 const html=tacticalLearningMarkup(r,'enemy:4')
 assert.match(html,/Закрыть прорыв в тыл/);assert.match(html,/Вернуть ближайшую группу/);assert.match(html,/Сохранить орудие без ухудшения побед/)
 assert.match(html,/Полные контрольные бои/);assert.match(html,/24 \/ 26 контрольных пар/)
 assert.doesNotMatch(html,/Испытание принято|private-job|private-battle|private-task/)
 assert.equal(academyHasForegroundWork(r.state,100),true)
 r.state.background=false;assert.equal(academyHasForegroundWork(r.state,100),false)
 assert.match(tacticalLearningMarkup(r,'enemy:4'),/Самостоятельная подготовка приостановлена/)
})

test('rejection preserves accepted-profile summary and historical success does not establish a new improvement',()=>{
 const r=setup();admit(r)
 r.state.jobs=[{id:'reject',commander:'enemy:4',difficulty:'exam',lessonId:'private-lesson-id',state:'done',at:1,finishedAt:2,leaseUntil:0,checkpoint:{rulesVersion:ACADEMY_RULES,result:proof(false)} as any},
 {id:'old',commander:'enemy:4',difficulty:'exam',lessonId:'old-lesson',state:'done',at:0,finishedAt:1,leaseUntil:0,checkpoint:{rulesVersion:'old-rules',result:{...proof(),rulesVersion:'old-rules'}} as any}]
 const html=tacticalLearningMarkup(r,'enemy:4')
 assert.match(html,/Подтверждённый профиль · версия 2/);assert.match(html,/Вариант не принят. Неподтверждённое изменение не применяется/);assert.match(html,/Историческая проверка/)
 assert.doesNotMatch(html,/Испытание принято/)
 assert.equal(tacticalLearningMarkup(r,'brigadier-ai'),'')
})
