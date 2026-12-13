import test from 'node:test'
import assert from 'node:assert/strict'
import {ACADEMY_RULES,COMMANDERS,emptyAcademy,proposeLesson,type AcademyJob,type TrialMetric,type Verification} from '../src/game/academy/domain'
import {registerInstitutionProgram} from '../src/game/academy/programs'
import {academyProgramsMarkup,academyRecommendationMarkup,academyCareerMarkup} from '../src/ui/academyEcosystem'
import {academyHasForegroundWork,academyJobProgress,academyVerificationRows} from '../src/ui/academyEvidence'
import {institutionMessageNavigation} from '../src/ui/institutionMessageCard'
import {LegacyAcademyScene as AcademyScene} from '../src/scenes/LegacyAcademyScene'
import {enemyDefaults} from '../src/core/enemy-ai'
import {startVerification} from '../src/game/academy/training'

const metric=(score=40):TrialMetric=>({score,losses:3,gunHp:8,actions:5,errors:0,won:0,defeats:0,gunLost:0,scenarios:8})
const proof=(accepted=false):Verification=>({defenseRules:2,rulesVersion:ACADEMY_RULES,suiteVersion:4,metricVersion:4,target:{kind:'rear',label:'Смена позиции при обстреле',unit:'показатель'},pairs:20,training:{before:metric(),after:metric(50)},holdout:{before:metric(),after:metric(50)},improvement:25,accepted,reason:accepted?'Критерии испытания выполнены.':'Вариант ухудшает защиту.',durationMs:1,seeds:[1,2]})
const page=()=>new AcademyScene() as any
const setup=()=>{
 const state=emptyAcademy(),program=registerInstitutionProgram(state,{id:'ui-program-request',institution:'academy',text:'Отработай артиллерию у всех 18',at:1700000000000,intent:{scope:'all',commanders:COMMANDERS.map(c=>c.id),kinds:['rear'],recommendOpponent:true}})
 return {state,program}
}

test('one saved request exposes all eighteen recipients and actual different states without claiming field success',()=>{
 const {state,program}=setup()
 for(const [index,child] of program.children.entries()){
  const lesson=proposeLesson(state,{id:`lesson-${index}`,kind:'rear',summary:'Учебная задача',source:{type:'chat',id:program.id,commander:child.commander},evidenceIds:[],at:1})
  child.lessonId=lesson.id
  if(index===0)continue
  const job:AcademyJob={id:`job-${index}`,lessonId:lesson.id,commander:child.commander,difficulty:'exam',state:index===2?'running':index===3?'failed':index===4||index===5?'done':'pending',at:1,leaseUntil:0}
  child.jobId=job.id
  if(index===3)job.error='<img src=x> Недостаточно материалов'
  if(index===2||index===4||index===5){job.checkpoint=startVerification(enemyDefaults('exam'),enemyDefaults('exam'),'exam','rear',10);if(index===2)job.checkpoint.rows=Array.from({length:3},()=>({holdout:false,before:metric(),after:metric()}));else job.checkpoint.result=proof(index===5)}
  if(index===5)state.commanders[child.commander].versions.exam=[{version:1,lessonIds:[lesson.id],rulesVersion:ACADEMY_RULES,baseline:'saved',patch:{rearDefense:99},verification:proof(true),at:2}]
  state.jobs.push(job)
 }
 const html=academyProgramsMarkup(state,{targetProgram:program.id})
 assert.equal((html.match(/data-career=/g)??[]).length,18)
 assert.match(html,/18 комбатов · 18 индивидуальных заданий/)
 assert.match(html,/Ожидает назначения/);assert.match(html,/Стоит в очереди испытаний/);assert.match(html,/Идут испытания/)
 assert.match(html,/Недостаточно материалов/);assert.match(html,/Вариант не принят/);assert.match(html,/Проверено; ждём применения в бою/)
 assert.match(html,/Применение подтверждено в последующих боях: 0 из 18/)
 assert.doesNotMatch(html,/<img|Программа подтверждена/)
 assert.match(html,/data-disclosure="program-ui-program-request" open/)
})

test('compact chat card links to its exact saved program and neutral readout retains blockers',()=>{
 const {state,program}=setup();state.workStatus={at:1,reason:'daily_budget',message:'Дневная очередь продолжится завтра; результаты сохранены.'}
 const html=academyProgramsMarkup(state,{institution:'academy',compact:true})
 assert.match(html,/data-open-program="ui-program-request"/);assert.match(html,/Дневная очередь продолжится завтра/)
 assert.doesNotMatch(html,/data-career=/)
 assert.equal(academyProgramsMarkup(state,{institution:'service',compact:true}),'')
 const route=institutionMessageNavigation({id:'saved',at:1,role:'assistant',text:'Программа принята',card:{title:'Программа',action:'academy',programId:program.id}})
 assert.deepEqual(route,{event:'combat-open-academy',detail:{section:'learning',programId:program.id}})
})

test('previous programs remain reachable and an exact deep link opens the archived request',()=>{
 const {state,program}=setup()
 for(let i=0;i<5;i++)registerInstitutionProgram(state,{id:`new-request-${i}`,institution:'academy',text:'Проверить фланг',at:i+2,intent:{scope:'named',commanders:['enemy:4'],kinds:['flank'],recommendOpponent:false}})
 assert.match(academyProgramsMarkup(state),/Предыдущие поручения/)
 const target=academyProgramsMarkup(state,{targetProgram:program.id})
 assert.match(target,/data-program-id="ui-program-request"/);assert.match(target,/data-disclosure="program-ui-program-request" open/)
})

test('recommendation stays provisional without evidence and opens actual selected opponent only after save',async()=>{
 const state=emptyAcademy(),html=academyRecommendationMarkup(state),calls:unknown[]=[]
 assert.match(html,/Сравнительных результатов на максимуме пока нет/)
 assert.match(html,/data-recommended="enemy:4"/)
 assert.doesNotMatch(html,/Сильнейший соперник|уже усвоил/)
 const p=page();p.abort=new AbortController();p.data={state};p.playerDifficulty='tactical';p.ctx={manager:{goTo:async(...args:unknown[])=>calls.push(args)}}
 p.act=async(action:string,details:unknown)=>{calls.push([action,details]);return false}
 await p.recommendedTraining('friendly:2');assert.equal(calls.length,1)
 calls.length=0;p.act=async(action:string,details:unknown)=>{calls.push([action,details]);return true}
 await p.recommendedTraining('friendly:2')
 assert.deepEqual(calls,[['select',{commander:'friendly:2',difficulty:'tactical'}],['lobby',{trainingDifficulty:'tactical'}]])
 assert.equal(p.difficulty,'exam')
 calls.length=0;await p.recommendedTraining('enemy:99');assert.deepEqual(calls,[])
})

test('personal dossier keeps real battle link and collective attribution and never fabricates tactics',()=>{
 const state=emptyAcademy()
 state.careerEvents=[{id:'real-event',commander:'enemy:4',at:1700000000000,kind:'battle',mode:'brigade',title:'Комбриг · Шахтная окраина',outcome:'defeat',difficulty:'exam',observations:['rear'],reportId:'private-report-id',reportSource:'reports',description:'Исход всей бригады; личная причина требует разбора.'}]
 const html=academyCareerMarkup(state,'enemy:4')
 assert.match(html,/Личная тактика ещё формируется/);assert.match(html,/Шахтная окраина/);assert.match(html,/личная причина требует разбора/)
 assert.match(html,/data-career-report="private-report-id" data-report-source="reports"/)
 assert.doesNotMatch(html.replace(/<[^>]*>/g,''),/private-report-id|реальный мастер|усвоил/)
})

test('twenty primary pairs are not rendered as a completed v4 verification before retention and full battles',()=>{
 const cp=startVerification(enemyDefaults('exam'),enemyDefaults('exam'),'exam','rear',10,['flank'])
 cp.rows=Array.from({length:20},()=>({holdout:true,before:metric(),after:metric()}))
 const job={id:'unfinished',commander:'enemy:4',difficulty:'exam',lessonId:'x',state:'running',at:1,leaseUntil:0,checkpoint:cp} as AcademyJob
 assert.deepEqual(academyJobProgress(job),{completed:20,total:26,label:'Проверка ранее принятых навыков',detail:'Новый приём: 20 / 20 пар; прежние навыки: 0 / 4; полные бои: 0 / 2. Полные бои завершаются по потере артиллерии; длительность сама по себе не даёт победу.'})
 cp.regressionRows.flank=cp.rows.slice(0,4)
 assert.equal(academyJobProgress(job).label,'Полные контрольные бои');assert.equal(academyJobProgress(job).completed,24)
})

test('historical low-difficulty link retains its original proof while new preparation stays maximum',()=>{
 const p=page(),state=emptyAcademy(),lesson=proposeLesson(state,{id:'archive-lesson',kind:'rear',summary:'Сохранить артиллерию',source:{type:'chat',id:'source',commander:'enemy:4'},evidenceIds:[],at:1})
 const saved=proof();saved.rulesVersion='old-rules';saved.reason='Прежний кандидат: орудие потеряно в двух эпизодах.'
 state.commanders['enemy:4'].versions.basic=[{version:1,lessonIds:[lesson.id],rulesVersion:'old-rules',baseline:'old',patch:{},at:1,verification:saved}]
 p.targetLesson=lesson.id;p.targetDifficulty='basic'
 const html=p.lessonMarkup(lesson,state)
 assert.match(html,/Архивная проверка · 1 · Лёгкая/);assert.match(html,/орудие потеряно в двух эпизодах/)
 assert.match(html,/не заменяет проверку нынешнего поведения на максимуме/)
 assert.equal(p.difficulty,'exam');assert.match(html,/data-train="archive-lesson"/)
})

test('observable raw facts use the exact saved proof rows, never another newer candidate',()=>{
 const state=emptyAcademy(),p=page(),lesson=proposeLesson(state,{id:'metric-lesson',kind:'rear',summary:'Проверить отход',source:{type:'chat',id:'source',commander:'enemy:4'},evidenceIds:[],at:1}),saved=proof()
 const cp=startVerification(enemyDefaults('exam'),enemyDefaults('exam'),'exam','rear',10)
 const task={kind:'rear' as const,mode:'battalion' as const,objective:'Сохранить орудие',seconds:60,gunMoves:2,successfulEvasions:1,incomingShells:4,breachSeconds:0,enemyLosses:0,forwardTroops:0,observedCells:1}
 cp.result=saved;cp.rows=[{holdout:true,before:{...metric(),task},after:{...metric(),task:{...task,successfulEvasions:3}}}]
 state.jobs=[{id:'proof-job',lessonId:lesson.id,commander:'enemy:4',difficulty:'exam',state:'done',at:1,leaseUntil:0,checkpoint:cp}]
 const other=structuredClone(state.jobs[0]);other.id='later';other.state='pending';other.checkpoint!.result=undefined;other.checkpoint!.rows[0].after.task!.successfulEvasions=99;state.jobs.push(other)
 assert.equal(academyVerificationRows(state,'enemy:4',structuredClone(saved),lesson.id,'exam'),cp.rows)
 const html=p.lessonMarkup(lesson,state)
 assert.match(html,/Успешные уходы из-под огня, в среднем/);assert.match(html,/<td>1<\/td><td>3<\/td>/);assert.doesNotMatch(html,/<td>99<\/td>/)
})

test('live continuation only resumes saved work with background permission and stops at the reported daily limit',()=>{
 const {state}=setup(),now=1700000000000
 assert.equal(academyHasForegroundWork(state,now),true)
 state.background=false;assert.equal(academyHasForegroundWork(state,now),false)
 state.background=true;state.institutionPolicies={academy:{enabled:false}};assert.equal(academyHasForegroundWork(state,now),false)
 state.institutionPolicies.academy!.enabled=true;state.workStatus={at:now,reason:'daily_budget',message:'Дневной предел достигнут'}
 state.computeBudget={day:Math.floor(now/86400000),used:320}
 assert.equal(academyHasForegroundWork(state,now),true,'saving missing child assignments needs no simulation credit')
 for(const child of state.programs![0].children)child.jobId='saved-job'
 state.jobs=[{id:'saved-job',commander:'enemy:4',lessonId:'saved',difficulty:'exam',state:'pending',at:now,leaseUntil:0}]
 assert.equal(academyHasForegroundWork(state,now),false)
 assert.equal(academyHasForegroundWork(state,now+86400000),true,'a previous day notice does not suppress work forever')
 delete state.workStatus;state.programs=[];state.jobs=[];state.version=1;assert.equal(academyHasForegroundWork(state,now),false,'an established idle account does not invent work')
 state.pendingChatActions=[{id:'recovery',parentId:'saved',institution:'academy',at:now,state:'pending',action:'train',commander:'enemy:4',lessonId:'saved-lesson'}]
 assert.equal(academyHasForegroundWork(state,now),true,'a saved unfinished action can recover without a new message')
})
