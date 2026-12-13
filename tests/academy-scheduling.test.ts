import test from 'node:test'
import assert from 'node:assert/strict'
import {ACADEMY_RULES,COMMANDERS,emptyAcademy,proposeLesson,type AcademyJob,type AcademyState} from '../src/game/academy/domain'
import {MAX_TRAINING_FOCUS_SLICES,markTrainingTurn,nextTrainingJob} from '../src/game/academy/scheduling'
import {enemyDefaults} from '../src/core/enemy-ai'
import {startVerification} from '../src/game/academy/training'

function queued():AcademyState{
 const state=emptyAcademy()
 state.jobs=COMMANDERS.map((commander,index)=>({id:`proof-${index}`,commander:commander.id,difficulty:'exam',lessonId:`lesson-${index}`,state:'pending',at:index,leaseUntil:0}))
 return state
}

test('a daily allowance reaches complete proof verdicts before spreading work over all eighteen commanders',()=>{
 const state=queued(),scenarios=new Map<string,number>()
 // Scheduler workload model: 20 before/after exercise pairs and two full
 // before/after control pairs. These synthetic worker completions never mark
 // a policy accepted, create evidence or call the verification gate.
 for(let allowance=320;allowance>0;allowance-=4){
  const job=nextTrainingJob(state,100)!
  markTrainingTurn(state,job)
  const completed=(scenarios.get(job.id)??0)+4
  scenarios.set(job.id,completed)
  if(completed===44)job.state='done'
 }
 assert.equal(state.jobs.filter(job=>job.state==='done').length,7)
 assert.equal(scenarios.size,8,'only the next proof remains unfinished')
 assert.equal(state.cycles,0,'scheduling cannot manufacture acceptance or trial counts')
 assert.ok(Object.values(state.commanders).every(commander=>!commander.versions.exam))
})

test('focused work survives persistence and a verdict rotates to another commander before a retry',()=>{
 let state=queued(),job=nextTrainingJob(state,100)!
 markTrainingTurn(state,job)
 job.checkpoint={rows:[],startedScenarios:1,completedScenarios:0,active:{phase:'primary',side:'before',index:0},seeds:[37]} as any
 const checkpoint=structuredClone(job.checkpoint)
 state=JSON.parse(JSON.stringify(state))
 assert.equal(nextTrainingJob(state,100)!.id,job.id)
 job=state.jobs.find(candidate=>candidate.id===job.id)!
 markTrainingTurn(state,job)
 assert.equal(state.scheduling!.sequence,1,'resuming one proof is not a new commander turn')
 assert.deepEqual(job.checkpoint,checkpoint,'scheduling never redraws or restarts the proof')
 job.state='done'
 const retry:AcademyJob={...job,id:'urgent-retry',state:'pending',checkpoint:undefined,at:0}
 state.jobs.unshift(retry)
 assert.notEqual(nextTrainingJob(state,100)!.commander,job.commander)
})

test('an unending full control yields after a bounded turn and resumes only after every other commander',()=>{
 const state=queued(),first=state.jobs[0]
 first.checkpoint={rows:Array.from({length:20},()=>({})),active:{phase:'battle',side:'before',index:0},seeds:[37]} as any
 const checkpoint=structuredClone(first.checkpoint),served:string[]=[]
 for(let commander=0;commander<18;commander++){
  const job=nextTrainingJob(state,100)!
  served.push(job.commander)
  for(let slice=0;slice<MAX_TRAINING_FOCUS_SLICES;slice++){
   assert.equal(nextTrainingJob(state,100)!.id,job.id)
   markTrainingTurn(state,job)
  }
 }
 assert.equal(new Set(served).size,18)
 assert.equal(nextTrainingJob(state,100)!.id,first.id)
 assert.deepEqual(first.checkpoint,checkpoint)
 assert.equal(first.state,'pending','time spent is never a battle result')
})

test('legacy round-robin queues resume a saved proof and honor unexpired leases',()=>{
 const state=queued()
 state.scheduling={sequence:18,lastServed:Object.fromEntries(COMMANDERS.map((commander,index)=>[commander.id,index+1]))}
 for(const job of state.jobs)job.checkpoint={rows:Array.from({length:6},()=>({})),startedScenarios:12,completedScenarios:12,seeds:[37]} as any
 const first=nextTrainingJob(state,100)!
 markTrainingTurn(state,first)
 for(let i=0;i<10;i++){
  assert.equal(nextTrainingJob(state,100)!.id,first.id)
  markTrainingTurn(state,first)
 }
 first.state='running';first.leaseUntil=200
 assert.notEqual(nextTrainingJob(state,100)!.id,first.id)
 assert.equal(nextTrainingJob(state,201)!.id,first.id)
 assert.equal(state.scheduling.sequence,19)
})

test('an exhausted daily allowance skips unfunded work without stranding paid full battles',()=>{
 const state=queued(),first=state.jobs[0]
 first.checkpoint={rows:Array.from({length:20},()=>({})),active:{phase:'battle',side:'before',index:0}} as any
 for(let slice=0;slice<MAX_TRAINING_FOCUS_SLICES;slice++)markTrainingTurn(state,first)
 assert.notEqual(nextTrainingJob(state,100)!.id,first.id,'a fresh allowance rotates to the next commander')
 assert.equal(nextTrainingJob(state,100,false)!.id,first.id,'without new credits the paid battle can continue')
 state.jobs[2].checkpoint={rows:[],workCredits:2} as any
 assert.equal(nextTrainingJob(state,100,false)!.id,state.jobs[2].id,'the least-served paid proof still gets its turn')
 delete first.checkpoint;delete state.jobs[2].checkpoint
 assert.equal(nextTrainingJob(state,100,false),undefined,'an empty balance cannot launch a fresh scenario')
})

test('eighty-five legacy jobs cannot starve new curriculum behind an endless automatic retry feed',()=>{
 const state=emptyAcademy()
 for(let i=0;i<85;i++){
  const commander=COMMANDERS[i%18].id,id=`legacy-${i}`
  proposeLesson(state,{id,kind:'concentration',summary:'Saved legacy task',source:{type:'battle',id,commander},evidenceIds:[],at:i})
  state.jobs.push({id,lessonId:id,commander,difficulty:'exam',state:'pending',at:i,leaseUntil:0,
   ...(i<18?{checkpoint:{rows:Array.from({length:6},()=>({})),completedScenarios:12} as any}:{})})
 }
 for(const [index,commander] of COMMANDERS.entries()){
  const id=`curriculum:${ACADEMY_RULES}:${commander.id}:skill-14`
  proposeLesson(state,{id,kind:'skill-14',summary:'Current curriculum',source:{type:'exercise',id:`curriculum:${ACADEMY_RULES}`,commander:commander.id},evidenceIds:[],at:100+index})
  state.jobs.push({id,lessonId:id,commander:commander.id,difficulty:'exam',state:'pending',at:100+index,leaseUntil:0})
 }
 const selected:string[]=[]
 for(let turn=0;turn<36;turn++){
  const job=nextTrainingJob(state,1000)!
  selected.push(job.id);markTrainingTurn(state,job);job.state='done'
  // Model a terminal verdict only for scheduling. No verification, policy or
  // learned counter is synthesized. Every turn adds another automatic retry.
  const legacy=state.jobs.find(candidate=>candidate.commander===job.commander&&candidate.id.startsWith('legacy-'))!
  state.jobs.push({...legacy,id:`retry-${turn}`,checkpoint:undefined,state:'pending',at:-1})
 }
 assert.ok(selected.slice(0,18).every(id=>id.startsWith('legacy-')),'saved partial experiments finish first')
 assert.equal(new Set(selected.slice(18)).size,18)
 assert.ok(selected.slice(18).every(id=>id.startsWith(`curriculum:${ACADEMY_RULES}:`)),'all new commander skills get a bounded turn')
 assert.equal(state.jobs.filter(job=>job.id.startsWith('legacy-')).length,85,'history remains intact')
 assert.equal(state.cycles,0,'queue order is not evidence of learning')
})

test('saved work and explicit chat or VSP duties retain priority over new curriculum',()=>{
 const state=emptyAcademy(),commander='friendly:0' as const
 for(const [index,kind] of ['curriculum','chat','vsp','manual','partial'].entries()){
  const lesson=proposeLesson(state,{id:kind,kind:kind==='manual'?'concentration':'skill-14',summary:kind,source:{type:kind==='chat'?'chat':'exercise',id:kind==='manual'?'old-tournament-referral':`curriculum:${ACADEMY_RULES}`,commander},evidenceIds:[],at:index})
  if(kind==='vsp')lesson.serviceTask={caseId:'case',taskId:'task',difficulties:['exam']}
  state.jobs.push({id:kind,lessonId:kind,commander,difficulty:'exam',state:'pending',at:index,leaseUntil:0,...(kind==='manual'?{requestedByPlayer:true}:{}),...(kind==='partial'?{checkpoint:{rows:[{}]} as any}:{})})
 }
 for(const expected of ['partial','vsp','chat','manual','curriculum']){
  const job=nextTrainingJob(state,100)!
  assert.equal(job.id,expected);markTrainingTurn(state,job);job.state='done'
 }
})

test('a current trial of historical curriculum keeps its turn without promoting obsolete or unrelated evidence',()=>{
 const oldRules='rules:12:terrain:2:logistics:1:artillery:1:academy:7:policy:6',state=emptyAcademy(),commander='friendly:0' as const
 proposeLesson(state,{id:'battle',kind:'rear',summary:'Automatic referral',source:{type:'battle',id:'new-battle',commander},evidenceIds:[],at:0})
 const lesson=proposeLesson(state,{id:`curriculum:${oldRules}:${commander}:skill-13`,kind:'skill-13',summary:'Saved curriculum',source:{type:'exercise',id:`curriculum:${oldRules}`,commander},evidenceIds:[],at:1})
 lesson.rulesVersion=oldRules
 const saved=structuredClone(lesson),job:AcademyJob={id:'revalidated-curriculum',lessonId:lesson.id,commander,difficulty:'exam',state:'pending',at:2,leaseUntil:0}
 state.jobs=[{...job,id:'battle-job',lessonId:'battle',at:0},job]
 assert.equal(nextTrainingJob(state,100)!.id,job.id,'new proof retains the historic curriculum priority')
 const base=enemyDefaults('exam')
 job.checkpoint=startVerification(base,{...base,academySkills:{'skill-13':1}},'exam','skill-13',42)
 assert.equal(nextTrainingJob(state,100)!.id,job.id,'a current frozen plan also retains its turn')
 job.checkpoint.rulesVersion=oldRules
 assert.equal(nextTrainingJob(state,100)!.id,'battle-job','obsolete checkpoint is not promoted as a current curriculum trial')
 job.checkpoint.rulesVersion=ACADEMY_RULES;job.checkpoint.kind='skill-14'
 assert.equal(nextTrainingJob(state,100)!.id,'battle-job','a mismatched plan is not promoted')
 delete job.checkpoint
 lesson.source.id='curriculum:unknown-version'
 assert.equal(nextTrainingJob(state,100)!.id,'battle-job','arbitrary exercise provenance is not curriculum')
 lesson.source.id=saved.source.id
 assert.deepEqual(lesson,saved,'scheduling does not rewrite the lesson or its original rules')
})

import {nextAcademyEngine} from '../src/game/academy/scheduling'
test('scheduled tournament plus teaching batches cannot starve plan checks after the second tournament slice',()=>{
 for(const slices of [1,2]){
  let state:Pick<AcademyState,'lastBackgroundKind'|'lastTeachingKind'>={lastBackgroundKind:'tournament'}
  const ready={tournament:true,training:true,tactic:true,benchmark:false},turns:string[]=[]
  for(let pass=0;pass<12;pass++){
   const served=new Set<string>()
   for(let index=0;index<slices;index++){
    const kind=nextAcademyEngine(state,ready,served)!
    assert.ok(kind);served.add(kind);state.lastBackgroundKind=kind
    if(kind==='training'||kind==='tactic'){state.lastTeachingKind=kind;turns.push(kind)}
   }
   assert.equal(served.size,slices)
   if(slices===2)assert.ok(served.has('tournament'))
   state=JSON.parse(JSON.stringify(state))
  }
  assert.deepEqual(turns,Array.from({length:6*slices},(_,i)=>i%2?'tactic':'training'))
 }
 assert.equal(nextAcademyEngine({lastTeachingKind:'training'},{training:true,tactic:false,tournament:false,benchmark:false},new Set()),'training')
 assert.equal(nextAcademyEngine({},{training:true,tactic:true,tournament:false,benchmark:false},new Set(['tactic'])),undefined)
})
