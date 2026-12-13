import test from 'node:test'
import assert from 'node:assert/strict'
import {CURRICULUM} from '../src/game/academy/curriculum'
import {lessonContract,LESSON_REQUIREMENTS} from '../src/game/academy/lesson-contract'
import {startAcademyScenario,advanceAcademyScenario} from '../src/game/academy/training'
import {skillAchievement} from '../src/game/academy/skill-evidence'
import {enemyDefaults} from '../src/core/enemy-ai'
import {createPlayerLesson,playerLessonChecks,playerObjective,stepAcademyPlayer} from '../src/game/academy/player-runtime'
import {emptyAcademy} from '../src/game/academy/domain'
import {editLesson} from '../server/lesson-editor'
import {currentInstitutionMessages,changeInstitutionSession,institutionSessions} from '../src/game/academy/conversations'
import {recordInstitutionMessage} from '../src/game/academy/communication'
import {prepareAcademyArchive} from '../server/academy-history.mjs'
const tuning=enemyDefaults('exam')
test('every lesson explains its exact engine predicate, and every displayed check agrees with the verdict',()=>{
 assert.equal(Object.keys(LESSON_REQUIREMENTS).length,53)
 for(const skill of CURRICULUM){
  const c=lessonContract(skill.id);assert.ok(c.title&&c.purpose&&c.instructions&&c.criterion)
  const cp=startAcademyScenario(tuning,12345,skill.id,false,tuning)
  for(let i=0;i<4;i++){
   const a=skillAchievement(skill.id,cp.skill!,cp.game)
   assert.equal(a.checks[0].label,c.criterion,skill.id)
   assert.equal(a.fulfilled,a.checks.every(c=>c.met),skill.id)
   advanceAcademyScenario(cp,100,Infinity,{inPlace:true})
  }
 }
})
test('first human lesson supplies coordinates, numerical steps and actionable failure evidence',()=>{
 const run=createPlayerLesson('human-lesson','skill-01',12345,'enemy:4',tuning,1)
 assert.match(playerObjective(run),/1–7|6 бойцов/);assert.match(playerObjective(run),/12 бойцов/);assert.match(playerObjective(run),/Цель: [A-J]\d+/)
 assert.ok(playerLessonChecks(run).some(c=>/Разведчик сам/.test(c.label)&&!c.met))
 while(run.status==='active')stepAcademyPlayer(run)
 assert.equal(run.result!.title,'Задание пока не выполнено')
 assert.ok(run.result!.checks?.some(c=>!c.met&&/развед/i.test(c.label)))
 assert.match(run.result!.reason,/развед/i)
})
test('lesson edits change new briefing content, never grade, old attempts or learned AI profiles',()=>{
 const state=emptyAcademy(),before=structuredClone(state.commanders),run=createPlayerLesson('existing','skill-01',12345,'enemy:4',tuning,1),objective=playerObjective(run)
 editLesson(state,'skill-01',{title:'Разведка прохода',purpose:'Сначала получить сведения',instructions:'Отправьте 6 бойцов, дождитесь наблюдения, затем основные силы.'},2)
 assert.equal(lessonContract('skill-01',state.lessonEditions!['skill-01']).title,'Разведка прохода')
 assert.equal(lessonContract('skill-01',state.lessonEditions!['skill-01']).criterion,LESSON_REQUIREMENTS['skill-01'])
 assert.equal(playerObjective(run),objective);assert.deepEqual(state.commanders,before)
 assert.throws(()=>editLesson(state,'skill-01',{fulfilled:true},3));assert.throws(()=>editLesson(state,'skill-99',{title:'bad'},3))
})
test('each institution has independent durable conversations; new chat retains history and late reply stays with its parent',()=>{
 const state=emptyAcademy()
 for(const role of ['staff','service','academy'] as const){
  recordInstitutionMessage(state,role,{id:`${role}-old-user`,at:1,role:'user',text:'Old question'})
  changeInstitutionSession(state,role,`${role}-new-session`,2,true)
  recordInstitutionMessage(state,role,{id:`${role}-new-user`,at:3,role:'user',text:'New question'})
  recordInstitutionMessage(state,role,{id:`${role}-old-response`,at:4,role:'assistant',text:'Late old answer',delivery:{kind:'direct'}})
  assert.deepEqual(currentInstitutionMessages(state,role).map(m=>m.text),['New question'])
  const persisted=prepareAcademyArchive(state).state
  assert.equal(institutionSessions(persisted,role).current,`${role}-new-session`)
  changeInstitutionSession(state,role,'main',5)
  assert.deepEqual(currentInstitutionMessages(state,role).map(m=>m.text),['Old question','Late old answer'])
  assert.throws(()=>changeInstitutionSession(state,role,'not-owned',6))
 }
})
test('a human can earn the first lesson by scouting before sending the main body, using only accepted commands',async()=>{
 const {applyAcademyPlayerAction}=await import('../src/game/academy/player-runtime')
 let passed=false
 for(const seed of [1,17,12345,41]){
  const run=createPlayerLesson('human-proof','skill-01',seed,'enemy:4',tuning,1),cp=run.runtime!.scenario!,target=cp.skill!.target
  const own=()=>[...cp.game.redBases,...cp.game.outposts.filter(p=>p.side==='red'&&p.ready)].filter(p=>p.troops>=12&&p.troops<=28).sort((a,b)=>Math.hypot(a.x-target.x,a.y-target.y)-Math.hypot(b.x-target.x,b.y-target.y))
  const source=own()[0];assert.ok(source)
  assert.ok(applyAcademyPlayerAction(run,{type:'deploy',payload:{fromX:source.x,fromY:source.y,toX:target.x,toY:target.y,percentage:25}}))
  let advanced=false
  while(run.status==='active'){
   if(!advanced&&cp.skill!.scoutObservedAt!==undefined){
    advanced=true
    for(const unit of own())applyAcademyPlayerAction(run,{type:'deploy',payload:{fromX:unit.x,fromY:unit.y,toX:target.x,toY:target.y,percentage:100}})
   }
   stepAcademyPlayer(run)
  }
  if(run.result?.title==='Попытка зачтена'){passed=true;break}
 }
 assert.ok(passed,'one real executable first lesson must be passable under the displayed sequence')
})
test('edited first-lesson instructions are visible in the actual battle briefing',async()=>{
 const {academyPlayerBriefing}=await import('../src/ui/academyPlayerBriefing')
 const run=createPlayerLesson('edited-human','skill-01',1,'enemy:4',tuning,1)
 run.edition={revision:1,at:1,title:'Точный проход',purpose:'Получить сведения',instructions:'Проверьте западный подход перед продвижением.'}
 const html=academyPlayerBriefing(run)
 assert.match(html,/Проверьте западный подход/);assert.match(html,/Точный проход/);assert.match(html,/12 бойцов/)
})
