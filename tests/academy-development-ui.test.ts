import test from 'node:test'
import assert from 'node:assert/strict'
import {ACADEMY_RULES,emptyAcademy,operationalAcademy,type BehaviorVersion,type TrialMetric,type Verification} from '../src/game/academy/domain'
import {defaultTactic} from '../src/game/tactics/domain'
import type {AcademyResponse} from '../src/game/academy/store'
import {acceptedCommanderVersion,commanderDevelopment,commandersMarkup,playerDevelopment,playerDevelopmentMarkup,developmentTasksMarkup,developmentTaskEvidence,tacticalCandidatesMarkup,candidateVisualChoices} from '../src/ui/academyDevelopment'
import {AcademyScene} from '../src/scenes/AcademyScene'
const metric:TrialMetric={score:80,losses:1,gunHp:9,actions:3,errors:0,won:1,defeats:0,gunLost:0,scenarios:1}
const proof:Verification={defenseRules:2,rulesVersion:ACADEMY_RULES,suiteVersion:4,pairs:20,training:{before:metric,after:metric},holdout:{before:metric,after:metric},improvement:1,accepted:true,reason:'Целевой навык подтверждён.',durationMs:1,seeds:[1]}
function setup():AcademyResponse{const state=emptyAcademy();return {state,operational:operationalAcademy(state),rulesVersion:ACADEMY_RULES}}
function version(r:AcademyResponse,n=1){const v:BehaviorVersion={version:n,lessonIds:['observed-lesson'],rulesVersion:ACADEMY_RULES,baseline:'aggression:40',patch:{aggression:50},verification:{...proof},at:10,applicable:true};r.state.commanders['enemy:4'].versions.exam=[v];r.operational=operationalAcademy(r.state);return v}

test('18 commander cards distinguish assigned plans from accepted changes and do not invent specialization',()=>{
 const r=setup();r.operational.tacticalPlans=[defaultTactic('enemy:4','battalion')]
 const cards=commanderDevelopment(r,'battalion');assert.equal(cards.length,18)
 assert.ok(cards.find(c=>c.id==='enemy:4')?.plan);assert.equal(cards.filter(c=>c.accepted).length,0)
 const html=commandersMarkup(r,'battalion');assert.equal((html.match(/data-commander-section="plan"/g)??[]).length,18)
 assert.match(html,/Подтверждённая специализация пока не установлена/)
 assert.doesNotMatch(html,/балл|симуляци|data-player-lesson/)
 assert.equal(commanderDevelopment(r,'brigade').find(c=>c.id==='enemy:4')?.plan,undefined)
})

test('version zero, incompatible and revoked profiles never increase player-development metrics',()=>{
 const r=setup(),v=version(r,0);assert.equal(acceptedCommanderVersion(r,'enemy:4'),undefined)
 v.version=1;assert.equal(playerDevelopment(r).accepted,1)
 v.applicable=false;assert.equal(playerDevelopment(r).accepted,0)
 v.applicable=true;v.revokedAt=12;assert.equal(playerDevelopment(r).accepted,0)
 delete v.revokedAt;delete r.operational.profiles['enemy:4']?.exam;assert.equal(playerDevelopment(r).accepted,0)
})

test('own reports deduplicate and AI tournaments do not become personal accomplishments',()=>{
 const r=setup(),e={id:'personal',at:20,mode:'battalion' as const,title:'Мой бой',outcome:'victory' as const,difficulty:'exam',observations:[],facts:['Наблюдение по записи.'],reportId:'saved-own',reportSource:'enemy-reports' as const}
 r.state.playerTrainingEvidence=[e,{...e,id:'duplicate'}]
 r.state.simulations=100000;r.state.cycles=500
 const p=playerDevelopment(r);assert.equal(p.personal.length,1);assert.equal(p.accepted,0);assert.equal(p.observedSkills,0)
 const html=playerDevelopmentMarkup(r);assert.match(html,/Личное мастерство/);assert.match(html,/Развитие подчинённых/)
 assert.match(html,/data-development-report="saved-own"/);assert.doesNotMatch(html,/100000|500|бонус \+/)
})

test('reported use of a version requires later real battle and matching provenance, not a tournament victory',()=>{
 const r=setup(),v=version(r)
 const provenance={revision:1,commander:'enemy:4',version:1,at:10,rulesVersion:ACADEMY_RULES,difficulty:'exam',trainedDifficulty:'exam',baselineFingerprint:v.baseline,policyFingerprint:'aggression:50',lessonIds:v.lessonIds,projected:false} as const
 const event:any={id:'real',commander:'enemy:4',at:20,kind:'battle',mode:'battalion',title:'Сохранённый бой',outcome:'defeat',difficulty:'exam',observations:[],description:'Факт применения.',behaviorProvenance:provenance}
 r.state.careerEvents=[event];assert.equal(playerDevelopment(r).applied,1);assert.equal(playerDevelopment(r).observedSkills,0)
 event.kind='tournament';assert.equal(playerDevelopment(r).applied,0)
 event.kind='battle';event.behaviorProvenance={...provenance,mixed:true};assert.equal(playerDevelopment(r).applied,0)
 event.behaviorProvenance={...provenance,baselineFingerprint:'different'};assert.equal(playerDevelopment(r).applied,0)
 event.behaviorProvenance=provenance;event.at=5;assert.equal(playerDevelopment(r).applied,0)
})

test('registry presents pending vs accepted vs assigned facts and escapes user text',()=>{
 const base={taskId:'private-id',commanderId:'enemy:4',sourceInstitution:'staff',status:'testing',objective:'<script>bad</script>',requiredAction:'Сохранённое действие',successCriterion:'Критерий',createdAt:1,updatedAt:2}
 let html=developmentTasksMarkup({tasks:[base],next:null})
 assert.match(html,/Проверяется/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>|private-id|Проверка принята/)
 html=developmentTasksMarkup({tasks:[{...base,status:'applied',verificationResult:{defenseRules:2,accepted:true,pairs:20,reason:'Пары завершены.',rulesVersion:ACADEMY_RULES}}],next:'cursor'})
 assert.match(html,/Наблюдение его исполнения в реальном бою ещё требуется/);assert.match(html,/data-development-more/)
 assert.match(developmentTasksMarkup({available:false,tasks:[],next:null}),/Реестр ещё не готов/)
 assert.doesNotMatch(developmentTasksMarkup(undefined,'Недоступен'),/Задач для выбранного командира пока нет/)
})

test('manual tactical assignment is explicitly distinguished from verification',()=>{
 const page:any=new AcademyScene();page.plan=defaultTactic('enemy:4','battalion');page.editing=true
 const html=page.planMarkup();assert.match(html,/Отправить на проверку/);assert.match(html,/Назначить по моему приказу/);assert.match(html,/не считается подтверждённым улучшением/)
})

test('whole-plan candidates show exact verification status without claiming battle observation',()=>{
 const candidate={id:'internal',status:'testing',baseVersion:1,candidateName:'Проверяемая схема',pairs:3,totalPairs:8,reason:'Сохранено продолжение.',createdAt:1,updatedAt:2}
 assert.match(tacticalCandidatesMarkup([{...candidate,status:'queued',reason:null}]),/ожидает первого вычислительного шага/);let html=tacticalCandidatesMarkup([candidate]);assert.match(html,/3 \/ 8 пар/);assert.doesNotMatch(html.replace(/<[^>]+>/g,''),/Проверено и назначено|Назначена редакция|internal/)
 html=tacticalCandidatesMarkup([{...candidate,status:'applied',appliedVersion:2}]);assert.match(html,/Назначена редакция 2/);assert.match(html,/Наблюдение в реальном бою учитывается отдельно/)
})

test('candidate replay choices retain actual decisions and label brigade-sector scope accurately',()=>{
 const evidence:any={reason:'Проверка завершена.',pairs:1,totalPairs:8,scope:'brigade_sector',index:0,holdout:true}
 assert.deepEqual(candidateVisualChoices(evidence),[])
 evidence.beforeVisual={frames:[{tick:0}],orders:[],chunks:0};evidence.afterVisual={frames:[{tick:0}],orders:[],chunks:0}
 evidence.afterExecution={events:[{seconds:3,status:'ordered',condition:'rear',reason:'Принят приказ.'}],dropped:2}
 const choices=candidateVisualChoices(evidence);assert.equal(choices.length,2);assert.equal(choices[1].decisions[0].status,'ordered')
 assert.match(choices[0].summary,/Район обороны под приказом комбрига/);assert.match(choices[1].summary,/не показано: 2/);assert.doesNotMatch(choices[0].summary,/Проверена вся бригада/)
})

test('manual and previous-rules plans do not inflate count of verified schemes',()=>{
 const r=setup(),plan:any=defaultTactic('enemy:4','battalion');r.operational.tacticalPlans=[plan]
 assert.equal(playerDevelopment(r).verifiedSchemes,0)
 plan.verification={defenseRules:2,candidateId:'verified-candidate',accepted:true,at:1,rulesVersion:ACADEMY_RULES,scope:'battalion'}
 assert.equal(playerDevelopment(r).verifiedSchemes,1);assert.match(commandersMarkup(r,'battalion'),/Схема прошла проверку: самостоятельный Комбат/)
 plan.verification.rulesVersion='old';assert.equal(playerDevelopment(r).verifiedSchemes,0)
})

test('map-specific verified schemes remain visible beside the general plan without claiming a numerical profile or real battle',()=>{
 const r=setup(),general=defaultTactic('friendly:7','battalion'),scoped=defaultTactic('friendly:7','battalion','flat-v1')
 scoped.version=2;scoped.name='Ответ по полёту снаряда <Вектор>';scoped.verification={defenseRules:2,candidateId:'verified-scoped',accepted:true,at:1,rulesVersion:ACADEMY_RULES,scope:'battalion'}
 r.operational.tacticalPlans=[scoped,general,defaultTactic('friendly:7','brigade','valley-v1')]
 const card=commanderDevelopment(r,'battalion').find(c=>c.id==='friendly:7')!
 assert.equal(card.accepted,undefined);assert.equal(card.plan,general);assert.deepEqual(card.plans,[general,scoped])
 const html=commandersMarkup(r,'battalion'),vector=html.split('<article>').find(s=>s.includes('<h3>Вектор</h3>'))!
 assert.match(vector,/Ответ по полёту снаряда &lt;Вектор&gt;.*редакция 2/)
 assert.match(vector,/Равнина/);assert.match(vector,/Схема прошла проверку: самостоятельный Комбат/)
 assert.match(vector,/data-commander-map="flat-v1"/)
 assert.match(vector,/Применимой проверенной версии отдельных навыков пока нет/)
 assert.doesNotMatch(vector,/Подтверждённых улучшений для текущих условий нет|доказано в бою|data-commander-map="valley-v1"/)
 assert.equal(playerDevelopment(r).verifiedSchemes,1);assert.equal(playerDevelopment(r).applied,0)
 scoped.verification.rulesVersion='previous-rules'
 assert.doesNotMatch(commandersMarkup(r,'battalion'),/Схема прошла проверку/)
 assert.equal(playerDevelopment(r).verifiedSchemes,0)
})

test('card navigation opens the exact assigned map and chooses its version instead of the common fallback',()=>{
 const page:any=new AcademyScene(),general=defaultTactic('friendly:7','battalion'),scoped=defaultTactic('friendly:7','battalion','flat-v1')
 scoped.version=2;page.map='valley-v1';page.render=()=>{};page.refresh=()=>{}
 page.openCommanderCard('friendly:7','plan','flat-v1')
 assert.equal(page.commander,'friendly:7');assert.equal(page.tab,'plan');assert.equal(page.map,'flat-v1')
 page.data={plans:[general,scoped]};page.choose();assert.equal(page.plan.id,scoped.id);assert.equal(page.plan.version,2)
 page.openCommanderCard('friendly:7','plan','any');page.data={plans:[general,scoped]};page.choose();assert.equal(page.plan.id,general.id)
})

test('pending scheme counts are mode-specific on cards and independent of individual skill checks',()=>{
 const r=setup();r.state.jobs=[{id:'one-skill',commander:'friendly:7',difficulty:'exam',lessonId:'skill',state:'pending',at:1,leaseUntil:0}]
 r.tacticalPending=[{commander:'friendly:7',mode:'battalion',count:3},{commander:'friendly:7',mode:'brigade',count:2},{commander:'enemy:4',mode:'battalion',count:1}]
 const card=commanderDevelopment(r,'battalion').find(c=>c.id==='friendly:7')!
 assert.equal(card.pending.length,1);assert.equal(card.tacticalPending,3)
 assert.equal(commanderDevelopment(r,'brigade').find(c=>c.id==='friendly:7')?.tacticalPending,2)
 assert.equal(playerDevelopment(r).pending,1);assert.equal(playerDevelopment(r).tacticalPending,6)
 const html=playerDevelopmentMarkup(r)
 assert.match(html,/Незавершённые проверки навыков<\/dt><dd>1<\/dd>/)
 assert.match(html,/Незавершённые проверки схем<\/dt><dd>6<\/dd>/)
 delete r.tacticalPending
 assert.equal(playerDevelopment(r).tacticalPending,undefined)
 assert.match(playerDevelopmentMarkup(r),/Незавершённые проверки схем<\/dt><dd>Сводка ещё не загружена/)
})


test('candidate rejection explains saved thresholds without leaking verifier codes into player text',()=>{
 const html=tacticalCandidatesMarkup([{id:'candidate',status:'rejected',baseVersion:1,candidateName:'Фланг',pairs:8,totalPairs:8,createdAt:1,updatedAt:2,reason:'Сценарий не принят: holdout:4/comparable_losses: 20 (lte 10); blue/side_improvement: 0 (gte 1)'}])
 assert.match(html,/Независимая пара 5/);assert.match(html,/потери при одинаковом исходе: 20 \(не больше 10\)/);assert.match(html,/Синие \/ улучшение за эту сторону: 0/)
 assert.doesNotMatch(html,/comparable_losses|side_improvement|holdout:4/)
})


test('confirmed rollback is historical application rather than a currently assigned candidate',()=>{
 const html=tacticalCandidatesMarkup([{id:'candidate',status:'applied',recheckStatus:'rolled_back',baseVersion:1,candidateName:'Фланг',pairs:8,totalPairs:8,createdAt:1,updatedAt:2,appliedVersion:2}])
 assert.match(html,/Назначение отменено после повторной проверки/);assert.match(html,/Ранее назначалась редакция 2/);assert.doesNotMatch(html,/Проверено и назначено|>Назначена редакция/)
})

test('development results show a recorded exact-version order without claiming improved outcomes',()=>{
 const task:any={taskId:'task',commanderId:'friendly:7',sourceInstitution:'academy',status:'applied',objective:'Контрбатарейная схема',requiredAction:'Проверить приказ',successCriterion:'Сопоставить бои',createdAt:1,updatedAt:2,appliedVersionId:'plan',proposedChange:{version:2},verificationResult:{defenseRules:2,accepted:true,rulesVersion:ACADEMY_RULES,pairs:8,reason:'Проверено'}}
 const html=()=>developmentTasksMarkup({tasks:[task],next:null})
 assert.match(html(),/Наблюдение его исполнения в реальном бою ещё требуется/)
 task.observation={versionId:'plan',matchId:'battle',eventId:'order',tactic:{version:2,seconds:125}}
 assert.match(html(),/Исполнение редакции 2 подтверждено сохранённым приказом в бою · 2:05/)
 assert.match(html(),/Сам факт исполнения не доказывает улучшения результата/)
 assert.doesNotMatch(html(),/Наблюдение его исполнения в реальном бою ещё требуется/)
 task.observation.tactic.version=1;assert.match(html(),/Наблюдение его исполнения в реальном бою ещё требуется/)
 task.observation.tactic.version=2;task.observation.versionId='other';assert.match(html(),/Наблюдение его исполнения в реальном бою ещё требуется/)
 task.observation.versionId='plan';task.verificationResult.rulesVersion='old';assert.match(html(),/Наблюдение его исполнения в реальном бою ещё требуется/)
})

test('development evidence links preserve the originating archive and seek the exact observed order',()=>{
 const task:any={taskId:'task',commanderId:'friendly:7',sourceInstitution:'academy',status:'applied',objective:'Исправление обороны',requiredAction:'Перестроить доступную группу',successCriterion:'Проверить в бою',createdAt:1,updatedAt:2,sourceMatchId:'source-battle',sourceReportSource:'enemy-reports',appliedVersionId:'plan',proposedChange:{version:2},verificationResult:{defenseRules:2,accepted:true,rulesVersion:ACADEMY_RULES,pairs:8,reason:'Проверено'},observation:{matchId:'next-battle',reportSource:'reports',sector:4,eventId:'order-15',versionId:'plan',tactic:{version:2,seconds:125.5}}}
 assert.deepEqual(developmentTaskEvidence(task),{source:{kind:'report',id:'source-battle',source:'enemy-reports'},observation:{kind:'report',id:'next-battle',source:'reports',seconds:125.5,sector:4}})
 const html=developmentTasksMarkup({tasks:[task],next:null})
 assert.match(html,/data-development-report="source-battle" data-report-source="enemy-reports"/)
 assert.match(html,/data-development-report="next-battle" data-report-source="reports" data-replay-sector="4" data-replay-seconds="125.5"/)
 assert.match(html,/Посмотреть исполнение в бою/)
 task.observation.tactic.version=1;assert.equal(developmentTaskEvidence(task).observation,undefined)
 task.observation.tactic.version=2;task.observation.versionId='different';assert.equal(developmentTaskEvidence(task).observation,undefined)
 task.observation.versionId='plan';task.verificationResult.rulesVersion='old';assert.equal(developmentTaskEvidence(task).observation,undefined)
})

test('old receipts never guess an archive from battle mode; explicit tournament links retain season and match',()=>{
 const task:any={taskId:'task',commanderId:'friendly:7',sourceInstitution:'academy',sourceMode:'brigade',status:'applied',objective:'Схема',requiredAction:'Проверить',successCriterion:'Проверить',createdAt:1,updatedAt:2,sourceMatchId:'ambiguous-id',appliedVersionId:'plan',proposedChange:{version:2},verificationResult:{defenseRules:2,accepted:true,rulesVersion:ACADEMY_RULES,pairs:8,reason:'Проверено'},observation:{matchId:'ambiguous-id',eventId:'order',versionId:'plan',tactic:{version:2,seconds:0}}}
 assert.deepEqual(developmentTaskEvidence(task),{source:undefined,observation:undefined})
 assert.match(developmentTasksMarkup({tasks:[task],next:null}),/точная ссылка на исходный архив пока не восстановлена/)
 task.sourceMatchId='tournament:season:old:12';task.sourceReportSource='championship'
 assert.deepEqual(developmentTaskEvidence(task).source,{kind:'championship',seasonId:'season:old',matchIndex:12})
 task.observation={...task.observation,matchId:'season:old:13',reportSource:'championship'}
 assert.deepEqual(developmentTaskEvidence(task).observation,{kind:'championship',seasonId:'season:old',matchIndex:13,seconds:0})
 task.sourceMatchId='" onmouseover="alert(1)';task.sourceReportSource='reports'
 assert.doesNotMatch(developmentTasksMarkup({tasks:[task],next:null}),/data-development-report="" onmouseover=/)
})
