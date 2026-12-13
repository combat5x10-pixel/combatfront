import test from 'node:test'
import assert from 'node:assert/strict'
import {LegacyAcademyScene as AcademyScene} from '../src/scenes/LegacyAcademyScene'
import {emptyAcademy,proposeLesson} from '../src/game/academy/domain'
import {createTournament} from '../src/game/academy/benchmarks'

// Exercise the focused page state without a network session or model calls.
const scene=()=>new AcademyScene() as any

test('academy separates complete championship matches from short skill exercises',()=>{
 const page=scene(),state=emptyAcademy(),run=createTournament('basic')
 run.completed=1
 Object.assign(run.standings['friendly:0'],{played:1,meanTaskScore:72.5,unfinished:1})
 state.tournaments=[run]
 const html=page.trialsMarkup(state)
 assert.match(html,/Личный чемпионат комбатов/)
 assert.equal((html.match(/data-championship-row=/g)??[]).length,18)
 assert.match(html,/Одна победа — одно очко/);assert.doesNotMatch(html,/Elo/)
 assert.match(html,/Ограничения в 60 секунд нет/)
 assert.match(html,/За незавершённый бой очки не начисляются/)
 assert.match(html,/100 коротких упражнений/)
 assert.doesNotMatch(html,/орудия — до 40/)
 assert.match(html,/отдельные испытания/)
 assert.doesNotMatch(html,/9 × 9|Своя бригада|Командный зачёт|ac-team-scores/)
})

test('the initial learning panel explains empty progress and offers an explicit lesson form',()=>{
 const page=scene(),html=page.learningMarkup(emptyAcademy())
 assert.match(html,/Первый урок ещё впереди/)
 assert.match(html,/<details[^>]*data-disclosure="proposal"\s*>/)
 assert.doesNotMatch(html,/Освоен|data-benchmark|data-tournament|data-history|data-chat|Самостоятельность:\s*\d/)
 assert.match(html,/исходного и нового поведения/)
})

test('every received lesson stays reachable and untrusted advice remains escaped',()=>{
 const page=scene(),state=emptyAcademy()
 for(let i=0;i<7;i++)proposeLesson(state,{id:`lesson-${i}`,kind:'rear',summary:i===6?'<img src=x onerror="attack()">':`Урок ${i}`,source:{type:'chat',id:'source',commander:'enemy:4'},evidenceIds:[],at:i})
 const compact=page.learningMarkup(state)
 assert.equal((compact.match(/<article class="ac-lesson">/g)??[]).length,4);assert.match(compact,/Все уроки · 7/);assert.doesNotMatch(compact,/<img/)
 page.showAllLessons=true
 assert.equal((page.learningMarkup(state).match(/<article class="ac-lesson">/g)??[]).length,7)
})

test('training opens the lobby only after the chosen commander is saved, carrying selected difficulty',async()=>{
 const page=scene(),state=emptyAcademy(),calls:unknown[]=[]
 page.abort=new AbortController();page.selected='friendly:3';page.difficulty='exam';page.data={state};page.ctx={manager:{goTo:async(...args:unknown[])=>calls.push(args)}}
 page.act=async(action:string,details:unknown)=>{calls.push([action,details]);return false}
 await page.training();assert.equal(calls.length,1)
 calls.length=0;page.act=async(action:string,details:unknown)=>{calls.push([action,details]);return true}
 await page.training()
 assert.deepEqual(calls,[['select',{commander:'friendly:3',difficulty:'exam'}],['lobby',{trainingDifficulty:'exam'}]])
 calls.length=0;page.act=async()=>{page.abort.abort();return true};await page.training();assert.deepEqual(calls,[],'leaving during the save cannot reopen the lobby')
})

test('historical proofs are not displayed as lessons mastered on current rules',()=>{
 const page=scene(),state=emptyAcademy()
 const lesson=proposeLesson(state,{id:'old-lesson',kind:'rear',summary:'Защита тыла',source:{type:'exercise',id:'old-proof',commander:'enemy:4'},evidenceIds:[],at:1})
 lesson.rulesVersion='old-rules';lesson.status='verified';lesson.verifiedBy=['enemy:4']
 state.commanders['enemy:4'].versions.basic=[{version:1,rulesVersion:'old-rules',lessonIds:[lesson.id],baseline:'old',patch:{rearDefense:90},at:1,verification:{accepted:true,reason:'Historical proof'} as any}]
 const html=page.lessonMarkup(lesson,state)
 assert.doesNotMatch(html,/Освоен|Используется этим командиром|Эффект подтверждён у другого/)
 assert.match(html,/data-train="old-lesson"/)
})


test('lowering the player challenge does not lower Academy study difficulty',async()=>{
 const page=scene(),state=emptyAcademy(),calls:unknown[]=[]
 page.abort=new AbortController();page.selected='friendly:3';page.playerDifficulty='basic';page.data={state};page.ctx={manager:{goTo:async(...args:unknown[])=>calls.push(args)}}
 page.act=async(action:string,details:unknown)=>{calls.push([action,details]);return true}
 await page.training()
 assert.equal(page.difficulty,'exam')
 assert.deepEqual(calls,[['select',{commander:'friendly:3',difficulty:'basic'}],['lobby',{trainingDifficulty:'basic'}]])
 assert.match(page.trialsMarkup(state),/Чемпионат и подготовка — на максимальной сложности/)
})
