import test from 'node:test'
import assert from 'node:assert/strict'
import {ACADEMY_RULES,COMMANDERS,emptyAcademy,tuningFingerprint,type AcademyState} from '../src/game/academy/domain'
import {enemyDefaults} from '../src/core/enemy-ai'
import {dispatchInstitutionPrograms,institutionProgramClarification,institutionProgramMessage,parseInstitutionProgram,programSummary,registerInstitutionProgram,snapshotProgramResults} from '../src/game/academy/programs'
import {institutionalDialogue} from '../server/institutional-dialogue.mjs'

const instruction='Проверь у всех сохранение артиллерии и подбери соперника'
function program(state=emptyAcademy(),text=instruction,id='request-program-01'){
 const intent=parseInstitutionProgram(text,'academy')!
 assert.ok(intent,'test request must be executable')
 return {state,program:registerInstitutionProgram(state,{id,institution:'academy',text,intent,at:100})}
}
const job=(id:string,commander:any,lessonId:string,state='pending')=>({id,commander,lessonId,state,difficulty:'exam',at:1,leaseUntil:0}) as any
const verification=(accepted:boolean,rulesVersion=ACADEMY_RULES)=>({defenseRules:2,accepted,rulesVersion,reason:accepted?'Новые условия пройдены':'Орудие потеряно чаще',pairs:20}) as any

test('explicit group orders cover all eighteen, named groups, factions and multiple executable skills',()=>{
 // Retired services cannot dispatch programs; the Academy is the only issuer.
 for(const role of ['staff','service'])assert.equal(parseInstitutionProgram(instruction,role as any),undefined)
 const all=parseInstitutionProgram(instruction,'academy')!
 assert.equal(all.scope,'all');assert.deepEqual(all.commanders,COMMANDERS.map(c=>c.id));assert.deepEqual(all.kinds,['rear']);assert.equal(all.recommendOpponent,true)
 assert.deepEqual(parseInstitutionProgram('Соколу и Лису отработать артиллерию и прикрытие флангов','academy')?.commanders,['friendly:1','friendly:2'])
 assert.deepEqual(parseInstitutionProgram('Соколу и Лису отработать артиллерию и прикрытие флангов','academy')?.kinds,['rear','flank'])
 const friendly=parseInstitutionProgram('Обучи всех своих комбатов сохранению арты','academy')!,enemy=parseInstitutionProgram('Проверь всех вражеских комбатов: разведка','academy')!
 assert.equal(friendly.scope,'friendly');assert.equal(friendly.commanders.length,9);assert.ok(friendly.commanders.every(c=>c.startsWith('friendly:')))
 assert.equal(enemy.scope,'enemy');assert.equal(enemy.commanders.length,9);assert.ok(enemy.commanders.every(c=>c.startsWith('enemy:')))
 assert.equal(parseInstitutionProgram('Проверь своих: артиллерия','academy')?.commanders.length,9)
 assert.equal(parseInstitutionProgram('Проверь соперников: артиллерия','academy')?.commanders.length,9)
 assert.deepEqual(parseInstitutionProgram('Проверь у Сокола сохранение артиллерии против соперников','academy')?.commanders,['friendly:1'])
 assert.deepEqual(parseInstitutionProgram('Научи всех комбатов быстрее побеждать','academy')?.kinds,['concentration','recon'])
})

test('mentions, negation, hypothetical questions and absent audiences do not silently dispatch to the selected commander',()=>{
 for(const text of ['Почему он сказал проверь у всех артиллерию?','Что значит проверь у всех артиллерию?','Не надо проверить у всех артиллерию','Что если проверить у всех артиллерию?','Объясни: проверь у всех артиллерию','Проверь артиллерию'])assert.equal(parseInstitutionProgram(text,'academy','enemy:4'),undefined,text)
 assert.match(institutionProgramClarification('Проверь артиллерию')!,/адресатов/)
 assert.deepEqual(parseInstitutionProgram('Проверь этому комбату артиллерию','academy','enemy:4')?.commanders,['enemy:4'])
 assert.deepEqual(parseInstitutionProgram('Подбери соперника','academy')?.kinds,[])
 assert.equal(parseInstitutionProgram('Проверь у всех телепортацию','academy'),undefined)
 assert.equal(parseInstitutionProgram('Соколу и Петру отработать артиллерию','academy'),undefined,'an unknown named recipient cannot silently disappear')
 assert.equal(parseInstitutionProgram('Петру и Соколу отработать артиллерию','academy'),undefined)
 assert.match(institutionProgramClarification('Проверь у всех телепортацию')!,/Укажите название урока из программы и адресатов/)
})

test('a clear group command works without a model, key, budget charge or fabricated execution',async()=>{
 const reply=await institutionalDialogue({env:{},uid:'owner',institution:'academy',text:instruction,fetcher:()=>{throw new Error('model must not be called')}})
 assert.equal(reply.proposedAction.type,'program');assert.equal(reply.proposedAction.program.commanders.length,18)
 assert.match(reply.text,/Передаю на сохранение/)
 assert.doesNotMatch(reply.text,/уже (?:обучены|изменены)|проверка завершена/)
})

test('persisted intent has stable children and replay conflict protection',()=>{
 const {state,program:p}=program(),snapshot=JSON.parse(JSON.stringify(state)) as AcademyState
 const again=registerInstitutionProgram(snapshot,{id:p.id,institution:'academy',text:instruction,intent:parseInstitutionProgram(instruction,'academy')!,at:200})
 assert.equal(snapshot.programs!.length,1);assert.deepEqual(again.children,p.children);assert.equal(again.createdAt,100)
 assert.throws(()=>registerInstitutionProgram(snapshot,{id:p.id,institution:'academy',text:'different',intent:parseInstitutionProgram(instruction,'academy')!,at:200}),(e:any)=>e.status===409)
 assert.throws(()=>registerInstitutionProgram(snapshot,{id:p.id,institution:'academy',text:instruction,intent:{...p,kinds:['flank']},at:200}),(e:any)=>e.status===409)
 assert.equal(p.children.length,18);assert.equal(new Set(p.children.map(c=>c.id)).size,18)
})

test('bounded assignment survives restarts, does not duplicate children, and a blocked commander cannot starve the others',()=>{
 let {state,program:p}=program();const calls:string[]=[]
 const assign=(c:any)=>{calls.push(c.id);if(c.commander==='friendly:0')throw new Error('В очереди пока нет места');const jobId=`job:${c.id}`;if(!state.jobs.some(j=>j.id===jobId))state.jobs.push(job(jobId,c.commander,c.id));return {lessonId:c.id,jobId}}
 assert.ok(dispatchInstitutionPrograms(state,200,assign,3)>0);assert.equal(calls.length,3);assert.equal(p.children.filter(c=>c.jobId).length,2)
 state=JSON.parse(JSON.stringify(state));p=state.programs![0]
 dispatchInstitutionPrograms(state,300,assign,18)
 assert.equal(p.children.filter(c=>c.jobId).length,17)
 assert.equal(new Set(calls.filter(id=>!id.includes('friendly-0'))).size,17)
 const before=calls.length;dispatchInstitutionPrograms(state,400,assign,18);assert.equal(calls.length-before,1)
 assert.equal(programSummary(state,p).blocked,1)
})

test('saved, queued and running tasks are distinct from confirmed learning; result notifications deduplicate',()=>{
 const {state,program:p}=program();const child=p.children[0]
 child.lessonId='lesson';child.jobId='job';state.jobs.push(job('job',child.commander,'lesson'))
 let summary=programSummary(state,p);assert.equal(summary.running,0);assert.equal(summary.waiting,18);assert.match(summary.children[0].label,/очереди/)
 state.jobs[0].state='running';summary=programSummary(state,p);assert.equal(summary.running,1)
 const first=institutionProgramMessage(state,p,200,true)!;assert.equal(first.card?.programId,p.id);assert.equal(first.presentation,'generated');assert.match(first.text,/Поручение сохранено/)
 assert.equal(institutionProgramMessage(state,p,201),undefined)
 state.jobs[0].state='done';state.jobs[0].checkpoint={rows:Array(20).fill({}),result:verification(false)} as any
 summary=programSummary(state,p);assert.equal(summary.rejected,1);assert.equal(summary.accepted,0);assert.ok(institutionProgramMessage(state,p,202))
 assert.equal(institutionProgramMessage(state,p,203),undefined)
})

test('accepted control trials still await field evidence and old rules never imply progress',()=>{
 const {state,program:p}=program(),child=p.children[0]
 child.lessonId='lesson';child.jobId='job';state.jobs.push({...job('job',child.commander,'lesson','done'),checkpoint:{rows:Array(20).fill({}),result:verification(true)}})
 const officer=state.commanders[child.commander]
 officer.versions.exam=[{version:1,lessonIds:['lesson'],at:300,baseline:'',patch:{},rulesVersion:ACADEMY_RULES,verification:verification(true)}]
 let summary=programSummary(state,p);assert.equal(summary.accepted,1);assert.equal(summary.observing,1);assert.equal(summary.completed,0)
 assert.match(summary.children[0].label,/ждём применения/)
 officer.versions.exam[0].verification.defenseRules=1
 summary=programSummary(state,p);assert.equal(summary.accepted,0);assert.equal(summary.blocked,1)
 officer.versions.exam[0].verification.defenseRules=2
 officer.versions.exam[0].rulesVersion='old'
 summary=programSummary(state,p);assert.equal(summary.accepted,0);assert.equal(summary.blocked,1);assert.match(summary.children[0].reason!,/повторная проверка/)
})

test('disabled Academy preserves bounded program without claiming active work',()=>{
 const {state,program:p}=program();state.institutionPolicies={academy:{enabled:false}}
 assert.equal(dispatchInstitutionPrograms(state,200,()=>{throw new Error('must not dispatch')}),0)
 const summary=programSummary(state,p);assert.equal(summary.blocked,18);assert.equal(summary.running,0);assert.equal(summary.accepted,0)
})

test('only a later battle with the applied version and targeted opportunity confirms a program; recurrence reopens attention',()=>{
 const {state,program:p}=program(),child=p.children[0]
 child.lessonId='field-lesson';child.jobId='field-job'
 state.lessons.push({id:'field-lesson',kind:'rear',summary:'Сохранение орудия',source:{type:'chat',id:p.id,commander:child.commander},evidenceIds:[],at:100,status:'verified',rulesVersion:ACADEMY_RULES,verifiedBy:[child.commander]})
 const base=enemyDefaults('exam'),patch={flank:base.flank-5},baseline=tuningFingerprint(base),policyFingerprint=tuningFingerprint({...base,...patch})
 state.commanders[child.commander].versions.exam=[{version:1,lessonIds:['field-lesson'],at:300,baseline,patch,rulesVersion:ACADEMY_RULES,verification:verification(true)}]
 const battle:any={id:'actual-battle',commander:child.commander,at:400,kind:'battle',mode:'brigade',title:'Бой после отработки',outcome:'victory',difficulty:'exam',observations:[],description:'Орудие сохранено',behaviorProvenance:{version:1,rulesVersion:ACADEMY_RULES,baselineFingerprint:baseline,policyFingerprint,lessonIds:['field-lesson'],projected:false,mixed:false},skillChecks:[{kind:'rear',eligible:true,recurrence:false,evidenceIds:['actual-threat','actual-relocation'],reason:'Орудие вышло из-под подтверждённого удара.'}]}
 state.careerEvents=[battle]
 assert.equal(programSummary(state,p).completed,1)
 const confirmation=institutionProgramMessage(state,p,500)!
 battle.skillChecks[0].recurrence=true
 const summary=programSummary(state,p),recurrence=institutionProgramMessage(state,p,600)!
 assert.equal(summary.completed,0);assert.equal(summary.blocked,1);assert.equal(summary.tested,1);assert.match(summary.children[0].reason!,/повторилась/);assert.notEqual(confirmation.id,recurrence.id)
 battle.behaviorProvenance.version=2
 assert.equal(programSummary(state,p).observing,1,'another runtime policy cannot count as evidence for this lesson version')
})

test('opponent readiness cannot borrow evidence from a commander outside the requested group',()=>{
 const {state,program:p}=program(emptyAcademy(),'Проверь Соколу и Лису сохранение артиллерии и подбери соперника')
 const id='outside-lesson'
 state.lessons.push({id,kind:'rear',summary:'Внешний результат',source:{type:'chat',id:'outside',commander:'friendly:3'},evidenceIds:[],at:100,status:'verified',rulesVersion:ACADEMY_RULES,verifiedBy:['friendly:3']})
 state.commanders['friendly:3'].versions.exam=[{version:1,lessonIds:[id],at:300,baseline:'flank:1',patch:{flank:2},rulesVersion:ACADEMY_RULES,verification:verification(true)}]
 assert.equal(programSummary(state,p).recommendationReady,false)
})

test('a compact receipt preserves a rejected result after checkpoint archival without granting learned behavior',()=>{
 const {state,program:p}=program(),child=p.children[0]
 child.lessonId='archived-lesson';child.jobId='archived-job'
 state.jobs.push({...job('archived-job',child.commander,child.lessonId,'done'),checkpoint:{rows:Array(20).fill({largeEvidence:'not copied'}),result:verification(false)},finishedAt:500})
 snapshotProgramResults(state)
 assert.equal(child.lastOutcome?.state,'done');assert.equal(child.lastOutcome?.pairs,20)
 assert.ok(JSON.stringify(child.lastOutcome).length<500);assert.doesNotMatch(JSON.stringify(child.lastOutcome),/largeEvidence|checkpoint/)
 state.jobs=[]
 let summary=programSummary(state,p);assert.equal(summary.rejected,1);assert.equal(summary.children[0].pairs,20);assert.equal(summary.tested,0);assert.match(summary.children[0].reason!,/потеряно чаще/)
 state.jobs.push(job('retry-job',child.commander,child.lessonId))
 summary=programSummary(state,p);assert.equal(summary.rejected,0);assert.equal(summary.children[0].status,'waiting');assert.match(summary.children[0].label,/очереди/)
 state.jobs[0]={...state.jobs[0],state:'done',checkpoint:{rows:Array(20).fill({}),result:verification(true)},finishedAt:700} as any
 snapshotProgramResults(state);state.jobs=[]
 summary=programSummary(state,p);assert.equal(summary.tested,0);assert.equal(summary.blocked,1,'an accepted archived receipt alone never manufactures an active policy')
})

import {tacticalChatIntent} from '../src/game/academy/programs'
test('plain training imperatives create bounded programs and discussions cannot authorize plan changes',()=>{
 for(const text of ['Тренируй Вектора в разведке','Натренируйте Вектора вести разведку','Обучай Вектора разведке','Отрабатывай разведку у Вектора']){
  const intent=parseInstitutionProgram(text,'academy')
  assert.deepEqual(intent?.commanders,['friendly:7'],text)
  assert.deepEqual(intent?.kinds,['recon'],text)
 }
 for(const text of ['Можно ли применить тактику Вектора?', 'Как назначить тактику Вектора', 'Не протестируй тактику Вектора', 'How do I assign this tactic?', 'Не тренируй Вектора в разведке', 'Только объясни, как проверить тактику', 'Do not test this plan','Не треба перевіряти схему']){
  assert.equal(tacticalChatIntent(text),undefined,text)
  assert.equal(parseInstitutionProgram(text,'academy'),undefined,text)
 }
 assert.equal(tacticalChatIntent('Примени после успешной проверки'),'test')
 assert.equal(tacticalChatIntent('Примени тактику Вектора'),'assign')
 assert.equal(tacticalChatIntent('Test this plan'),'test')
 assert.equal(tacticalChatIntent('Навчи Вектора нової схеми'),'train')
})
