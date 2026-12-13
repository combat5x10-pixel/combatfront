import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyAcademy,type AcademyState} from '../src/game/academy/domain'
import {createTournament} from '../src/game/academy/benchmarks'
import {academyHasForegroundWork} from '../src/ui/academyEvidence'
import {ACADEMY_FOREGROUND_INTERVAL_MS,academyBackgroundSceneAllowed,createAcademyForegroundPump} from '../src/game/academy/foreground-work'
import {enemyDefaults} from '../src/core/enemy-ai'
import {startVerification} from '../src/game/academy/training'

const NOW=Date.UTC(2026,9,21,10)
function pending():AcademyState{
 const state=emptyAcademy();state.background=true
 state.jobs=[{id:'saved-proof',lessonId:'saved-lesson',commander:'friendly:0',difficulty:'exam',state:'pending',at:NOW,leaseUntil:0}]
 return state
}

test('visible nonbattle screens can continue work while battles, replays and transitions cannot',()=>{
 for(const scene of ['lobby','profile','academy','battles','campaign'])assert.equal(academyBackgroundSceneAllowed(scene),true)
 for(const scene of [null,'game','brigade','replay','waiting','end','map-briefing'])assert.equal(academyBackgroundSceneAllowed(scene),false)
})

test('the enabled new-account curriculum bootstraps once, even when no simulations can be reserved',()=>{
 const state=emptyAcademy()
 assert.equal(academyHasForegroundWork(state,NOW),true)
 state.computeBudget={day:Math.floor(NOW/86400000),used:320}
 assert.equal(academyHasForegroundWork(state,NOW),true,'saving initial assignments needs no simulation credit')
 state.background=false;assert.equal(academyHasForegroundWork(state,NOW),false)
 state.background=true;state.institutionPolicies={academy:{enabled:false}};assert.equal(academyHasForegroundWork(state,NOW),false)
 state.institutionPolicies.academy!.enabled=true;state.version=1
 assert.equal(academyHasForegroundWork(state,NOW),false,'an established idle account does not bootstrap again')
})

test('a visible-game pump observes first, single-flights ticks and respects its bounded cadence',async()=>{
 let now=NOW,reads=0,advances=0,release!:()=>void
 const gate=new Promise<void>(resolve=>{release=resolve})
 const tick=createAcademyForegroundPump({owner:()=> 'owner',eligible:()=>true,now:()=>now,
  observe:async()=>{reads++;await gate;return {state:pending()}},hasWork:academyHasForegroundWork,advance:async()=>{advances++}})
 const first=tick();await tick();assert.equal(reads,1);assert.equal(advances,0)
 release();await first;assert.equal(advances,1)
 now+=ACADEMY_FOREGROUND_INTERVAL_MS-1;await tick();assert.equal(reads,1)
 now++;await tick();assert.equal(reads,2);assert.equal(advances,2)
})

test('entering a battle, hiding the tab or changing owner during observation prevents a continuation',async()=>{
 for(const change of ['battle','hidden','owner']){
  let owner='first',eligible=true,advances=0
  const tick=createAcademyForegroundPump({owner:()=>owner,eligible:()=>eligible,now:()=>NOW,
   observe:async()=>{if(change==='owner')owner='second';else eligible=false;return {state:pending()}},
   hasWork:academyHasForegroundWork,advance:async()=>{advances++}})
  await tick();assert.equal(advances,0,change)
 }
 let reads=0
 const blocked=createAcademyForegroundPump({owner:()=> 'owner',eligible:()=>false,observe:async()=>{reads++;return {state:pending()}},hasWork:academyHasForegroundWork,advance:async()=>{throw new Error('must not run')}})
 await blocked();assert.equal(reads,0)
})

test('paused or idle work is only observed once per minute and transport errors retry quietly',async()=>{
 let now=NOW,reads=0,advances=0,fail=false
 const state=pending();state.background=false
 const tick=createAcademyForegroundPump({owner:()=> 'owner',eligible:()=>true,now:()=>now,
  observe:async()=>{reads++;if(fail)throw new Error('offline');return {state}},hasWork:academyHasForegroundWork,advance:async()=>{advances++}})
 await tick();state.background=true
 now+=15000;await tick();assert.equal(reads,1);assert.equal(advances,0)
 now+=45000;fail=true;await assert.doesNotReject(tick());assert.equal(reads,2);assert.equal(advances,0)
 now+=15000;fail=false;await tick();assert.equal(advances,0,'a failed request gets a quiet recovery interval')
 now+=45000;await tick();assert.equal(advances,1)
})

test('slow continuations wait after completion, and repeated failures back off without abandoning the queue',async()=>{
 let now=NOW,reads=0,advances=0,fail=true
 const tick=createAcademyForegroundPump({owner:()=> 'owner',eligible:()=>true,now:()=>now,
  observe:async()=>{reads++;return {state:{hasWork:true}}},hasWork:state=>state.hasWork,
  advance:async()=>{advances++;now+=20000;if(fail)throw new Error('slow network')}})
 await tick();assert.equal(advances,1)
 now+=59999;await tick();assert.equal(reads,1)
 now++;await tick();assert.equal(advances,2)
 now+=119999;await tick();assert.equal(reads,2)
 now++;fail=false;await tick();assert.equal(advances,3)
 now+=14999;await tick();assert.equal(reads,3)
 now++;await tick();assert.equal(advances,4,'success restores the normal cadence after completion')
})

test('a stale daily notice cannot block paid checkpoints or the next reserved championship match',()=>{
 const state=pending();state.computeBudget={day:Math.floor(NOW/86400000),used:319}
 state.workStatus={at:NOW,reason:'daily_budget',message:'Saved pause'}
 const season=createTournament('exam',99);season.nextMatchAt=NOW+60000;state.tournaments=[season]
 assert.equal(academyHasForegroundWork(state,NOW),true,'teaching owns its last credit independently of the match')
 assert.equal(academyHasForegroundWork(state,NOW+60000),true,'the match becomes eligible without reloading tomorrow')
 state.computeBudget.used=320;assert.equal(academyHasForegroundWork(state,NOW+60000),true)
 state.jobs[0].checkpoint={workCredits:1,rows:[]} as any
 assert.equal(academyHasForegroundWork(state,NOW),true,'already reserved teaching credit can run at the daily limit')
 state.jobs[0].checkpoint={workCredits:0,rows:[],active:{phase:'primary'}} as any
 assert.equal(academyHasForegroundWork(state,NOW),true,'an in-flight exercise needs no new reservation')
 delete state.jobs[0].checkpoint;season.checkpoint={} as any
 assert.equal(academyHasForegroundWork(state,NOW),true,'the charged full match can continue at the daily limit')
})

test('eight recent verdicts do not block paid work or the next calendar-day allowance',()=>{
 const state=pending();state.workStatus={at:NOW,reason:'daily_budget',message:'Saved pause'}
 state.computeBudget={day:Math.floor(NOW/86400000),used:320}
 for(let i=0;i<8;i++)state.jobs.push({...state.jobs[0],id:`done-${i}`,state:'done',finishedAt:NOW})
 assert.equal(academyHasForegroundWork(state,NOW),false,'unpaid work still respects the actual scenario ceiling')
 state.jobs[0].checkpoint={workCredits:0,rows:[],active:{phase:'primary'}} as any
 assert.equal(academyHasForegroundWork(state,NOW),true,'already charged engine work can finish after eight verdicts')
 state.jobs[0].checkpoint={workCredits:0,rows:[],result:{}} as any
 assert.equal(academyHasForegroundWork(state,NOW),true,'a saved verdict needs no new simulation')
 delete state.jobs[0].checkpoint
 const tomorrow=(Math.floor(NOW/86400000)+1)*86400000
 assert.ok(tomorrow-NOW<86400000)
 assert.equal(academyHasForegroundWork(state,tomorrow),true,'the daily budget resets without waiting for a separate rolling window')
})

test('a saved final diagnostic remains eligible at zero credits without changing evidence during observation',()=>{
 const state=pending(),base=enemyDefaults('exam'),cp=startVerification(base,{...base,rearDefense:100},'exam','rear',42)
 state.version=1;state.computeBudget={day:Math.floor(NOW/86400000),used:320}
 const metric={score:60,losses:4,gunHp:9,actions:4,errors:0,won:0,defeats:0,gunLost:0,scenarios:1}
 cp.rows=cp.seeds.map((_,i)=>({holdout:i>=12,before:{...metric},after:{...metric}}))
 cp.startedScenarios=40;cp.completedScenarios=40;cp.workCredits=0
 state.jobs[0].checkpoint=cp
 const saved=structuredClone(cp)
 assert.equal(academyHasForegroundWork(state,NOW),true,'settling collected evidence does not require another scenario reservation')
 assert.deepEqual(cp,saved,'readiness checks cannot publish or mutate a verdict')
 cp.rows.pop()
 assert.equal(academyHasForegroundWork(state,NOW),false,'an incomplete diagnostic still needs its remaining funded work')
})
