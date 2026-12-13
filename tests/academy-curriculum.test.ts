import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyAcademy,ACADEMY_DIFFICULTY,ACADEMY_RULES,proposeLesson} from '../src/game/academy/domain'
import {createTournament,createBenchmark} from '../src/game/academy/benchmarks'
import {migrateAcademyCurriculum} from '../server/academy'
import {assignmentReceipt,academyHandoffMessage,assignmentFor} from '../server/institution-assignments'

const NOW=1800000000000
function legacyState(){
 const state=emptyAcademy()
 const lesson=proposeLesson(state,{id:'preserve-gun',kind:'rear',summary:'После потери орудия',source:{type:'battle',id:'recorded-battle',commander:'friendly:2'},at:NOW-100,evidenceIds:['shell-hit']})
 lesson.assignment=assignmentFor('service','rear',NOW-100)
 lesson.serviceTask={caseId:'recorded-case',taskId:'duty',difficulties:['basic']}
 state.jobs.push({id:'old-job',commander:'friendly:2',difficulty:'basic',lessonId:lesson.id,state:'pending',at:NOW-100,leaseUntil:0,checkpoint:{rulesVersion:'old',rows:[{before:{score:87.7},after:{score:87.2}}]} as any})
 const season=createTournament('exam',7);season.difficulty='basic';season.status='running'
 season.checkpoint={game:{time:1019},fixture:{index:0},memory:'recorded decisions'} as any
 state.tournaments=[season]
 const benchmark=createBenchmark('old-benchmark','friendly:2','exam');benchmark.difficulty='basic';benchmark.completed=2;benchmark.status='running';state.benchmarks=[benchmark]
 return state
}

test('maximum curriculum preserves old checkpoint and starts new evidence without awarding outcomes',()=>{
 const state=legacyState(),original=structuredClone(state.tournaments![0].checkpoint),jobEvidence=structuredClone(state.jobs[0].checkpoint)
 assert.equal(migrateAcademyCurriculum(state,NOW),true)
 assert.equal(state.tournaments![0].status,'failed');assert.deepEqual(state.tournaments![0].checkpoint,original)
 assert.equal(state.tournaments![0].completed,0);assert.equal(state.tournaments![0].results.length,0)
 assert.equal(state.tournaments![1].difficulty,ACADEMY_DIFFICULTY);assert.equal(state.tournaments![1].rulesVersion,ACADEMY_RULES)
 assert.equal(state.tournaments![1].completed,0);assert.equal(state.tournaments![1].checkpoint,undefined)
 assert.deepEqual(state.jobs[0].checkpoint,jobEvidence);assert.equal(state.jobs[0].state,'failed')
 assert.equal(state.jobs[1].difficulty,'exam');assert.equal(state.jobs[1].checkpoint,undefined);assert.equal(state.jobs[1].lessonId,'preserve-gun')
 assert.deepEqual(state.lessons[0].serviceTask!.difficulties,['exam'])
 assert.equal(state.benchmarks![0].completed,2);assert.equal(state.benchmarks![1].completed,0);assert.equal(state.benchmarks![1].difficulty,'exam')
 assert.equal(state.cycles,0);assert.equal(state.simulations,0)
 assert.equal(migrateAcademyCurriculum(state,NOW+1),false,'migration is idempotent')
})

test('curriculum migration waits for a live worker and never rewrites its frozen experiment',()=>{
 const state=legacyState();state.jobs[0].state='running';state.jobs[0].leaseUntil=NOW+1000
 const original=structuredClone(state)
 assert.equal(migrateAcademyCurriculum(state,NOW),false);assert.deepEqual(state,original)
 assert.equal(migrateAcademyCurriculum(state,NOW+1001),true)
})

test('VSP specifies conditions while Academy accepts responsibility for training and reports proof',()=>{
 const state=legacyState(),lesson=state.lessons[0],job=state.jobs[0]
 const vsp=assignmentReceipt(lesson,job),academy=academyHandoffMessage(lesson,job,NOW,'handoff')
 assert.match(vsp,/на поруки Академии/);assert.match(vsp,/ВСП контролирует/);assert.match(vsp,/испытания проводит Академия/)
 assert.match(academy.text,/принят на отработку по условиям ВСП/);assert.match(academy.text,/Представлю игроку и ВСП/)
 assert.equal(academy.card?.difficulty,'exam');assert.equal(academy.card?.commander,'friendly:2')
})
