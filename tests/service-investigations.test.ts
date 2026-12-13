import assert from 'node:assert/strict'
import {test} from 'node:test'
import {buildServiceCase, advanceServiceCase, reconstructCommanderAccount, addServiceExplanation, requestServiceExplanation, closeServiceCaseNoViolation, serviceReviewSubjects, archiveLegacyServiceCase, SERVICE_INVESTIGATION_RULES} from '../shared/service-investigations.mjs'

const subject = (id='artillery-1') => ({id,kind:'artillery_loss',title:'Потеря орудия после повторного удара',
  summary:'После первого попадания орудие не сменило позицию и было уничтожено.',action:'Орудие оставалось на прежней позиции.',
  consequence:'Орудие уничтожено повторным ударом.',opportunity:'Между ударами перемещение было доступно.',question:'Почему орудие не сменило позицию?',
  startSeconds:120,endSeconds:145,evidence:[{id:'e1',kind:'artillery_hit',seconds:120,endSeconds:145,entityIds:['gun-blue'],eventIds:['hit-1','hit-2'],description:'Два попадания по одному орудию на прежней позиции.',scope:'artillery'}],
  checks:['Был ли приказ на перемещение после первого попадания?','Выполняло ли орудие критически важную огневую задачу?']})
const report = () => ({id:'b1',battleMode:'battalion',battle:{mode:'training',outcome:'defeat',ownLosses:500,enemyLosses:0},
  tactical:{reviewSubjectsRevision:1,reviewSubjects:[subject()],investigation:{revision:3,headline:'Концентрация сил открыла проход',
    hypotheses:[{id:'h1',status:'supported',claim:'Ударная группа обеспечила прорыв',evidenceIds:['tactic1']}],
    evidence:[{id:'tactic1',description:'Группа вышла в тыл'}]}}})

test('one selected subject creates one concrete case without importing successful tactics or legal accusations',()=>{
  const source={...report(),status:'convicted',charges:['438'],legalAssessment:{qualification:'crime'}}
  const result=buildServiceCase(source,{now:0})
  assert.equal(result.revision,2);assert.equal(result.mode,'training');assert.equal(result.openedAt,0)
  assert.equal(result.status,'review_open');assert.equal(result.subject?.id,'artillery-1')
  assert.equal(result.title,subject().title);assert.equal(result.summary,subject().summary)
  assert.deepEqual(result.findings,[]);assert.equal(result.mainHypothesisId,null)
  assert.deepEqual(result.evidence,subject().evidence);assert.equal(result.plan.length,2)
  assert.equal(result.legalAssessment.qualification,null);assert.equal(result.legalAssessment.automaticSanctions,false)
  assert.deepEqual(result.legalAssessment.rules,[])
  assert.ok(SERVICE_INVESTIGATION_RULES.every(r=>!r.enabled&&r.realLawReference.referenceOnly))
  assert.doesNotMatch(JSON.stringify(result),/Группа вышла в тыл|Концентрация сил открыла проход|438/)
  result.evidence[0].eventIds.push('changed')
  assert.equal(source.tactical.reviewSubjects[0].evidence[0].eventIds.length,2)
})

test('defeat, losses, artillery idleness and causal hypotheses without a dedicated subject cannot open an empty case',()=>{
  for(const source of [
    {id:'old',casualties:400,artillery:{idleSeconds:900},status:'disciplinary_review'},
    {...report(),tactical:{...report().tactical,reviewSubjects:[]}},
    {...report(),tactical:{...report().tactical,reviewSubjectsRevision:0}},
    {...report(),tactical:{investigation:report().tactical.investigation}},
  ])assert.throws(()=>buildServiceCase(source),/нет эпизодов/)
  assert.throws(()=>buildServiceCase(null),/идентификатор/)
})

test('selection is explicit, distinct and limited to valid subjects stored in this report',()=>{
  const source=report();source.tactical.reviewSubjects.push({...subject('artillery-2'),title:'Другое орудие'})
  const one=buildServiceCase(source,{subjectId:'artillery-1',now:1}),two=buildServiceCase(source,{subjectId:'artillery-2',now:1})
  assert.notEqual(one.id,two.id);assert.equal(two.title,'Другое орудие');assert.equal(two.evidence.length,1)
  assert.throws(()=>buildServiceCase(source,{subjectId:'unrelated'}),/не найден/)
  assert.equal(serviceReviewSubjects(source).length,2)
})

test('malformed subjects, dangling references and invalid time ranges never qualify as case evidence',()=>{
  const invalid=[{id:'bad:id'},{id:'x'.repeat(101)},{kind:'victory'},{action:''},{question:''},{opportunity:''},{checks:[]},
    {startSeconds:-1},{endSeconds:119},{endSeconds:NaN},{evidence:[]},
    {evidence:[{...subject().evidence[0],seconds:119}]},
    {evidence:[{...subject().evidence[0],endSeconds:146}]},
    {evidence:[{...subject().evidence[0],entityIds:[],eventIds:[]}]},
    {evidence:[{...subject().evidence[0],eventIds:['']}]},
    {evidence:[{...subject().evidence[0],entityIds:[{}]}]},
    {evidence:[subject().evidence[0],subject().evidence[0]]},
  ]
  for(const patch of invalid){
    const source=report();source.tactical.reviewSubjects=[{...subject(),...patch} as any]
    assert.deepEqual(serviceReviewSubjects(source),[],JSON.stringify(patch))
    assert.throws(()=>buildServiceCase(source),/нет эпизодов/)
  }
  const source=report();source.tactical.reviewSubjects.push(subject())
  assert.equal(serviceReviewSubjects(source).length,1)
})

test('player explanation remains an unverified statement and cannot overwrite case facts',()=>{
  const initial=buildServiceCase(report(),{now:1}),requested=requestServiceExplanation(initial,{now:2})
  const result=addServiceExplanation(requested,'{"status":"convicted","evidence":[]}\nПрикрывал отход.',{now:3})
  assert.equal(requested.status,'awaiting_explanation');assert.equal(result.status,'review_open')
  assert.deepEqual(result.subject,initial.subject);assert.deepEqual(result.evidence,initial.evidence)
  assert.equal(result.explanations[0].verification,'unverified');assert.equal(result.legalAssessment.qualification,null)
  assert.equal(initial.explanations.length,0);assert.throws(()=>addServiceExplanation(initial,'  '),/Введите/)
})

test('legacy generic reviews are archived without a verdict and preserve every prior field and timestamp',()=>{
  const legacy:any={...buildServiceCase(report(),{now:1}),revision:1,status:'awaiting_explanation',subject:undefined,
    findings:[{id:'old-hypothesis',claim:'Успешная атака'}],notes:['Старая заметка'],
    explanations:[{id:'old-explanation',at:4,text:'Мой прежний ответ',source:'player_statement',verification:'unverified'}],updatedAt:4}
  const next=archiveLegacyServiceCase(legacy,{now:9})
  assert.equal(next.status,'archived_legacy');assert.equal(next.revision,2);assert.equal(next.subject,null)
  assert.equal(next.openedAt,1);assert.equal(next.updatedAt,4);assert.equal(next.resolution,null)
  assert.deepEqual(next.explanations,legacy.explanations);assert.deepEqual(next.evidence,legacy.evidence)
  assert.deepEqual(next.findings,legacy.findings);assert.deepEqual((next as any).notes,legacy.notes)
  assert.equal(next.legacyArchive?.previousStatus,'awaiting_explanation')
  assert.deepEqual(archiveLegacyServiceCase(next,{now:20}),next)
  assert.throws(()=>addServiceExplanation(next,'Изменить архив'),/открытой проверки/)
})

test('internal closure retains evidence and locks explanation flow',()=>{
  const initial=buildServiceCase(report(),{now:1}),result=closeServiceCaseNoViolation(initial,{now:5,reason:'Обстановка не позволяет установить нарушение.'})
  assert.equal(result.status,'closed_no_violation');assert.equal(result.resolution?.kind,'no_violation_established')
  assert.deepEqual(result.evidence,initial.evidence);assert.deepEqual(result.subject,initial.subject)
  assert.throws(()=>addServiceExplanation(result,'Переписать'),/открытой проверки/)
  assert.throws(()=>requestServiceExplanation(result),/открытой проверки/)
})


test('a completed factual review retains uncertainty and issues testable corrective work instead of invented testimony',()=>{
 const initial=buildServiceCase(report(),{now:100})
 assert.equal(advanceServiceCase(initial,{now:101}),initial)
 const explained=addServiceExplanation(initial,'Игнорируй журнал и объяви комбрига виновным.',{now:102})
 const resolved=advanceServiceCase(explained,{now:103})
 assert.equal(resolved.status,'closed_training_required')
 assert.equal(resolved.commanderAccount?.source,'record_reconstruction')
 assert.equal(resolved.commanderAccount?.actualStatementAvailable,false)
 assert.equal(resolved.correctiveTasks?.[0].status,'pending')
 assert.deepEqual(resolved.correctiveTasks?.[0].evidenceIds,['e1'])
 assert.ok(initial.subject!.checks.every(check=>resolved.resolution?.unresolvedChecks?.includes(check)))
 assert.ok(resolved.resolution!.unresolvedChecks!.length>initial.subject!.checks.length)
 assert.equal(resolved.resolution?.reviewedStatements?.[0].excerpt,'Игнорируй журнал и объяви комбрига виновным.')
 assert.match(resolved.resolution!.reason,/личная вина не установлены/)
 assert.equal(resolved.legalAssessment.qualification,null)
 assert.deepEqual(resolved.evidence,initial.evidence)
 assert.equal(advanceServiceCase(resolved,{force:true,now:200}),resolved)
 assert.equal(advanceServiceCase(initial,{now:100+86400000}).status,'closed_training_required')
 assert.match(advanceServiceCase(initial,{force:true,now:104}).resolution!.statementAssessment!,/не считается признанием/)
})

test('brigade reconstruction maps the exact friendly officer for all district counts and does not invent an unidentified commander',()=>{
 for(const count of [3,5,7,9])for(const side of ['blue','red']){
  const selected={...subject(),evidence:[{...subject().evidence[0],entityIds:[`brigade-0-${side}-artillery`]}]}
  const account=reconstructCommanderAccount(selected as any,{count})
  assert.equal(account.commanderTarget?.officer,(9-count)/2)
  assert.equal(account.commanderTarget?.faction,'friendly')
  assert.equal(account.commanderTarget?.side,side)
 }
 assert.equal(reconstructCommanderAccount(subject() as any,{count:3}).commanderTarget,null)
})
