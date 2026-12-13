import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyAcademy,proposeLesson,COMMANDERS,ACADEMY_RULES} from '../src/game/academy/domain'
import {ensureAcademyCoverage} from '../server/academy'
import {MAX_JOB_WAIT_TURNS,markTrainingTurn,nextTrainingJob} from '../src/game/academy/scheduling'
import {createCurrentTournament,createTournament,tournamentFixtures} from '../src/game/academy/benchmarks'
import {advanceAcademyScenario,scenarioMetric,startAcademyScenario,startVerification,advanceVerification} from '../src/game/academy/training'
import {enemyDefaults} from '../src/core/enemy-ai'

test('borrowed curriculum preserves its provenance and leaves room for an idempotent personal task',()=>{
 const s=emptyAcademy();s.background=true
 const borrowed=proposeLesson(s,{id:'borrowed',kind:'skill-01',summary:'borrowed',source:{type:'exercise',id:'curriculum:old',commander:'friendly:1'},evidenceIds:['original'],at:1})
 s.jobs.push({id:'borrowed-job',lessonId:borrowed.id,commander:'friendly:0',difficulty:'exam',state:'pending',at:1,leaseUntil:0})
 const prior=structuredClone(borrowed)
 ensureAcademyCoverage(s,10)
 const own=s.jobs.filter(j=>j.commander==='friendly:0'&&s.lessons.some(l=>l.id===j.lessonId&&l.source.commander==='friendly:0'))
 assert.equal(own.length,1);assert.equal(nextTrainingJob({...s,jobs:s.jobs.filter(j=>j.commander==='friendly:0')},11)!.id,own[0].id)
 assert.deepEqual(borrowed,prior);const count=s.jobs.length;ensureAcademyCoverage(s,12);assert.equal(s.jobs.length,count)
})

test('an old borrowed task cannot be starved by an unending stream of fresh reports',()=>{
 const s=emptyAcademy(),commander='friendly:0' as const
 proposeLesson(s,{id:'borrowed',kind:'skill-01',summary:'borrowed',source:{type:'exercise',id:'curriculum:old',commander:'friendly:1'},evidenceIds:[],at:1})
 const old={id:'old',lessonId:'borrowed',commander,difficulty:'exam' as const,state:'pending' as const,at:1,leaseUntil:0};s.jobs=[old]
 let served=-1
 for(let turn=0;turn<MAX_JOB_WAIT_TURNS+3;turn++){
  const id='fresh-'+turn;proposeLesson(s,{id,kind:'rear',summary:'new report',source:{type:'battle',id,commander},evidenceIds:[],at:turn+2})
  s.jobs.push({...old,id,lessonId:id,at:turn+2})
  const job=nextTrainingJob(s,10000)!;markTrainingTurn(s,job);job.state='done'
  if(job.id==='old'){served=turn;break}
 }
 assert.ok(served>=0&&served<=MAX_JOB_WAIT_TURNS+1,`old task served on turn ${served}`)
 assert.equal(s.lessons[0].source.commander,'friendly:1')
})

test('calendar v2 covers all six maps equally for every entrant and never changes legacy fixtures',()=>{
 const old=createTournament('exam',123,4),legacy=tournamentFixtures(123,4),newSeason=createCurrentTournament('exam',123,4),fixtures=tournamentFixtures(123,4,newSeason.calendarVersion)
 assert.equal(old.calendarVersion,undefined);assert.deepEqual(tournamentFixtures(old.seedOffset,4,old.calendarVersion),legacy)
 assert.equal(newSeason.calendarVersion,2);assert.equal(fixtures.length,380)
 const participants=[...COMMANDERS.map(c=>c.id),'player','brigadier-ai']
 for(const id of participants){
  const own=fixtures.filter(f=>f.blue===id||f.red===id),counts=new Map<string,number>()
  assert.equal(own.length,38)
  for(const f of own)counts.set(f.mapId,(counts.get(f.mapId)??0)+1)
  assert.equal(counts.size,6);assert.deepEqual([...counts.values()].sort(),[6,6,6,6,6,8])
 }
 for(const f of fixtures.slice(0,190)){
  const reverse=fixtures.find(g=>g.pair===f.pair&&g.leg===1)!
  assert.equal(reverse.blue,f.red);assert.equal(reverse.red,f.blue);assert.equal(reverse.seed,f.seed);assert.equal(reverse.mapId,f.mapId)
 }
})

test('metric v5 records pending shells separately; legacy checkpoints retain the original score',()=>{
 const cp=startAcademyScenario(enemyDefaults('exam'),1341923398,'rear',false,undefined,60,'battalion')
 cp.incomingShells=8;cp.successfulEvasions=7;cp.threats={'pending':{x:0,y:0,hp:9}}
 const current=scenarioMetric(cp);assert.equal(current.score,100);assert.equal(current.task?.resolvedShells,7);assert.equal(current.task?.pendingShells,1)
 const old=structuredClone(cp);delete old.metricVersion
 assert.equal(scenarioMetric(old).score,96.25);assert.equal(scenarioMetric(old).task?.pendingShells,undefined)
 cp.threats={};assert.equal(scenarioMetric(cp).score,96.25,'a resolved failed threat must count against the result')
})

test('new checkpoint resumes byte-identically across JSON slicing and binds metric/controller versions',()=>{
 const initial=startAcademyScenario(enemyDefaults('exam'),1341923398,'rear',false,undefined,20,'brigade')
 const full=advanceAcademyScenario(initial,400,100000)
 let sliced=initial
 for(let i=0;i<4;i++)sliced=advanceAcademyScenario(JSON.parse(JSON.stringify(sliced)),100,100000).checkpoint
 assert.deepEqual(scenarioMetric(sliced),full.result)
 const proof=startVerification(enemyDefaults('exam'),{...enemyDefaults('exam'),rearDefense:85},'exam','rear',10)
 assert.equal(proof.metricVersion,5);assert.equal(proof.brigadePolicyRevision,1)
 const forged={...proof,metricVersion:4 as const};assert.throws(()=>advanceVerification(forged),/план|поврежд|измен/i)
 assert.equal(proof.rulesVersion,ACADEMY_RULES)
})
