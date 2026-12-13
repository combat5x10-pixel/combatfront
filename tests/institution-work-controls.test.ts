import test from 'node:test'
import assert from 'node:assert/strict'
import {institutionAssignmentMarkup,institutionVerificationMarkup,institutionWorkMarkup,institutionWorkReceipt} from '../src/ui/institutionWorkControls'
import type {AcademyLesson,Institution,InstitutionAction,TrialMetric,Verification} from '../src/game/academy/domain'
import {LegacyAcademyScene as AcademyScene} from '../src/scenes/LegacyAcademyScene'
import {emptyAcademy,proposeLesson} from '../src/game/academy/domain'

test('every institution addresses a specific commander while Academy preparation stays at maximum',()=>{
 for(const role of ['staff','academy','service'] as Institution[]){
  const html=institutionWorkMarkup(role)
  assert.match(html,role==='service'?/Условия исправления/:/Работа с комбатом/)
  assert.match(html,/<select data-commander>/)
  assert.equal((html.match(/value="(?:friendly|enemy):\d"/g)??[]).length,18)
  assert.match(html,/4 · Максимальная/)
  assert.doesNotMatch(html,/data-difficulty|value="basic"|value="tactical"/)
  assert.match(html,/data-work-skill/)
  assert.match(html,/data-work-assign disabled/)
  assert.match(html,/data-work-enabled disabled/)
  assert.match(html,/data-academy-section="learning"/)
  assert.doesNotMatch(html,/checked|научился|Улучшение подтверждено/)
 }
})

test('operation confirmation cannot be inferred from another institution, a chat, or a same-text request',()=>{
 const receipt:InstitutionAction={id:'ordered-once',at:1,institution:'staff',type:'assign',status:'executed',detail:'Задание поставлено в очередь.'}
 assert.equal(institutionWorkReceipt('staff','new-request',[receipt]),undefined)
 assert.equal(institutionWorkReceipt('service',receipt.id,[receipt]),undefined)
 assert.equal(institutionWorkReceipt('staff',receipt.id,[{...receipt,type:'chat'}]),undefined)
 assert.equal(institutionWorkReceipt('staff',receipt.id,[receipt]),receipt)
 assert.equal(institutionWorkReceipt('staff',receipt.id,[{...receipt,status:'rejected'}])?.status,'rejected')
 assert.equal(institutionWorkReceipt('staff',receipt.id,[{...receipt,status:'pending'}])?.status,'pending')
})

test('an assigned lesson exposes the requested behavior and acceptance criterion without fabricating acceptance',()=>{
 const state=emptyAcademy(),page=new AcademyScene() as any
 const assignment:NonNullable<AcademyLesson['assignment']>={issuer:'staff',objective:'Прикрыть фланг <script>bad()</script>',requiredAction:'Усилить угрожаемый фланг.',successCriterion:'Сохранить орудие на контрольных сценариях.',assignedAt:100}
 const lesson=proposeLesson(state,{id:'specific-assignment',kind:'flank',summary:'Индивидуальная отработка',assignment,source:{type:'chat',id:'request-1',commander:'enemy:4'},evidenceIds:[],at:100})
 const html=page.lessonMarkup(lesson,state)
 assert.match(html,/Поручение Генштаба/)
 assert.match(html,/Что изменить/)
 assert.match(html,/Усилить угрожаемый фланг/)
 assert.match(html,/Как проверим/)
 assert.match(html,/Сохранить орудие на контрольных сценариях/)
 assert.doesNotMatch(html,/<script>|Проверка пройдена|Приём включён/)
 assert.equal(institutionAssignmentMarkup(undefined),'')
})

test('a rejected mixed-mode trial shows the actual target and the failed brigade result',()=>{
 const metric=(score:number):TrialMetric=>({score,losses:2,gunHp:9,actions:4,errors:0,won:0,defeats:0,gunLost:0,scenarios:4})
 const verification:Verification={rulesVersion:'test',suiteVersion:3,metricVersion:3,target:{kind:'rear',label:'Смена позиции при обстреле',unit:'баллов выполнения задачи из 100'},pairs:20,training:{before:metric(20),after:metric(60)},holdout:{before:metric(30),after:metric(50)},modes:{battalion:{pairs:4,before:metric(20),after:metric(80),improvement:300,safe:true},brigade:{pairs:4,before:metric(40),after:metric(20),improvement:-50,safe:false}},improvement:66,accepted:false,reason:'Ухудшение в бригаде',durationMs:1,seeds:[]}
 const html=institutionVerificationMarkup(verification)
 assert.match(html,/Смена позиции при обстреле/)
 assert.match(html,/Комбат в бригаде/)
 assert.match(html,/Как рассчитан результат проверки/)
 assert.match(html,/Что проверяли/)
 assert.match(html,/есть ухудшение/)
 assert.match(html,/не результат матча чемпионата/)
 assert.doesNotMatch(html,/Урок усвоен|Поведение улучшено|победил/)
})


test('VSP imposes conditions and refers to Academy instead of presenting itself as trainer',()=>{
 const html=institutionWorkMarkup('service')
 assert.match(html,/Условия исправления/)
 assert.match(html,/Передать Академии/)
 assert.match(html,/Академия обучает комбата/)
 assert.match(html,/ВСП устанавливает условие исправления/)
 assert.doesNotMatch(html,/>Назначить отработку<|Сложность<select/)
})
