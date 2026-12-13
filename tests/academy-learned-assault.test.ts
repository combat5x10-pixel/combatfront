import test from 'node:test'
import assert from 'node:assert/strict'
import {enemyDefaults} from '../src/core/enemy-ai'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {deployTroops,updateGameState} from '../src/core/mechanics/mechanic1/update'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {academyDecision} from '../src/core/mechanics/mechanic1/academy-policy'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
import {createBrigade} from '../src/game/brigade/model'
import {attackAction} from '../src/game/brigade/battalion-ai'
import {startAcademyScenario,advanceAcademyScenario} from '../src/game/academy/training'

const post=(id:string,x:number,y:number,troops:number):Outpost=>({id,side:'red',x,y,troops,level:2,range:2,size:2,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
function setup(){
 const s=createBrigade({count:3,seed:42,difficulty:'exam',officers:'ai'}),sec=s.sectors[1]
 sec.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)})
 const g=sec.game;[...g.blueBases,...g.redBases].forEach(p=>p.troops=0)
 g.outposts=[post('first',2,3,40),post('second',7,3,40),post('protected',1,2,20)]
 sec.orders.red={attack:{kind:'attack',from:{col:5,row:3},to:{col:5,row:13},percent:50,at:0}}
 sec.doctrine={red:{attackPercent:50}}
 return {s,sec,g}
}
test('learned assembly merges an authorized contingent and continues to the original objective',()=>{
 const {s,sec,g}=setup(),excluded=new Set(['protected']),tuning={...enemyDefaults('exam'),academySkills:{'skill-13':1}}
 const ordinary=setup(),plain=attackAction(ordinary.sec,'red',excluded,enemyDefaults('exam'))!
 assert.equal(plain.payload.toY,13)
 const first=attackAction(sec,'red',excluded,tuning)!
 assert.ok(first);assert.notEqual(first.payload.toY,13)
 const firstMission=g.columns.at(-1)!.assaultMission!
 assert.deepEqual(firstMission.target,{col:5,row:13})
 let arrived=false,continued=false
 for(let i=0;i<1200;i++){
  updateGameState(g,.05,{baseRegeneration:false});s.time=g.time
  if(i%14===0){const action=attackAction(sec,'red',excluded,tuning);if(action&&action.payload.toY===13)continued=true}
  arrived ||=g.outposts.some(p=>p.side==='red'&&p.x===5&&p.y===13&&p.troops>=35)
 }
 assert.ok(continued,'the assembled cohort must leave the rally')
 assert.ok(arrived,'the learned route must still deliver the commanded contingent')
 assert.equal(g.outposts.find(p=>p.id==='protected')!.troops,20)
 assert.equal(sec.assaults!.red!.remaining,0)
 assert.equal(g.outposts.filter(p=>['first','second'].includes(p.id)).reduce((n,p)=>n+p.troops,0),30,'exactly 50 initial troops were committed')
})
test('reconnaissance keeps one living observer instead of repeatedly spending the assault quota',()=>{
 const {sec,g}=setup(),tuning={...enemyDefaults('exam'),academySkills:{'skill-01':1}},excluded=new Set(['protected'])
 const action=attackAction(sec,'red',excluded,tuning)!
 assert.ok(action);const scout=g.columns.pop()!
 assert.equal(scout.troops,5)
 g.outposts.push({...post('stopped-observer',5,5,scout.troops),withdrawalLocked:true,assaultMission:scout.assaultMission})
 const remaining=sec.assaults!.red!.remaining
 for(let i=0;i<10;i++)assert.equal(attackAction(sec,'red',excluded,tuning),null)
 assert.equal(sec.assaults!.red!.remaining,remaining)
 assert.equal(g.columns.length,0)
 assert.equal(g.outposts.find(p=>p.id==='protected')!.troops,20)
})
test('commanded assembly changes recorded orders and physical positions',()=>{
 const base=enemyDefaults('exam'),learned={...base,academySkills:{'skill-13':1}}
 for(const mode of ['brigade'] as const){
  const before=advanceAcademyScenario(startAcademyScenario(base,10001,'concentration',true,undefined,20,mode),400,Infinity).result!
  const after=advanceAcademyScenario(startAcademyScenario(learned,10001,'concentration',true,undefined,20,mode),400,Infinity).result!
  assert.equal(before.errors,0);assert.equal(after.errors,0)
  assert.notDeepEqual(after.visual,before.visual,`${mode}: recorded orders and positions must change`)
 }
})
test('a partially assembled contingent resumes with the same orders after persistence',()=>{
 const tuning={...enemyDefaults('exam'),academySkills:{'skill-13':1}}
 const start=startAcademyScenario(tuning,10001,'concentration',true,undefined,20,'brigade')
 const whole=advanceAcademyScenario(start,400,Infinity)
 let resumed=advanceAcademyScenario(start,77,Infinity)
 while(!resumed.result)resumed=advanceAcademyScenario(JSON.parse(JSON.stringify(resumed.checkpoint)),77,Infinity)
 assert.deepEqual(resumed.result,whole.result)
})
test('standalone reconnaissance resumes its observer instead of drafting another party',()=>{
 const {g}=setup(),bot=createBotCtx('exam'),tuning={...enemyDefaults('exam'),academySkills:{'skill-01':1}}
 const decide=()=>academyDecision(g,bot,[],{side:'red',tuning,objective:{x:5,y:13}},(p,x,y,percentage)=>deployTroops(g,p.x,p.y,x,y,'red',percentage)?{type:'deploy',payload:{fromX:p.x,fromY:p.y,toX:x,toY:y,percentage}}:null,()=>null)
 const first=decide()!;assert.ok(first)
 const scoutId=bot.academy!.scoutId!;assert.ok(scoutId)
 const total=g.outposts.filter(p=>['first','second'].includes(p.id)).reduce((n,p)=>n+p.troops,0)
 for(let i=0;i<10;i++)assert.equal(decide(),null)
 assert.equal(g.outposts.filter(p=>['first','second'].includes(p.id)).reduce((n,p)=>n+p.troops,0),total)
 for(let i=0;i<1200&&!g.outposts.some(p=>p.id===`${scoutId}:outpost`&&p.ready);i++)updateGameState(g,.05,{baseRegeneration:false})
 const observer=g.outposts.find(p=>p.id===`${scoutId}:outpost`)!;assert.ok(observer?.ready)
 const next=decide()!;assert.ok(next)
 if(bot.academy?.reconReport){
  assert.equal(bot.academy.scoutId,scoutId,'a useful observer stays on station while the main body follows')
  assert.ok(g.columns.at(-1)!.troops>=12);assert.equal(observer.troops,5)
 }else{assert.equal(next.payload.fromX,observer.x);assert.equal(next.payload.fromY,observer.y)}
})
test('ordinary commanded behavior has a reproducible baseline with equal initial hundreds',()=>{
 const start=startAcademyScenario(enemyDefaults('exam'),10001,'concentration',true,undefined,60,'brigade')
 assert.equal(start.initial,100);assert.equal(start.initialEnemy,100)
 const result=advanceAcademyScenario(start,1200,Infinity).result!
 // Rear security changes the real baseline. Compare actual replayed execution,
 // not a hard-coded score from the earlier controller that left the rear open.
 let resumed=advanceAcademyScenario(start,317,Infinity)
 while(!resumed.result)resumed=advanceAcademyScenario(JSON.parse(JSON.stringify(resumed.checkpoint)),317,Infinity)
 assert.deepEqual(resumed.result,result)
 assert.equal(result.errors,0);assert.ok(result.actions>0)
 assert.ok(Number.isFinite(result.losses)&&result.losses>=0&&result.losses<=100)
 assert.ok(Number.isFinite(result.score)&&result.score>=0&&result.score<=100)
 assert.ok(result.task!.forwardTroops>=0&&result.task!.forwardTroops<=100)
})
test('learned reconnaissance gets the first safe slot and respects permitted sources and base reserve',()=>{
 const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)}),bot=createBotCtx('exam')
 const source=g.redBases[0],other=g.redBases.slice(1).map(p=>p.troops),tuning={...enemyDefaults('exam'),academySkills:{'skill-01':1}}
 g.time=.7
 const actions=updateBot(g,bot,{side:'red',tuning,objective:{x:5,y:13},allowedSourceIds:new Set([source.id])})
 assert.equal(actions.length,1);assert.equal(actions[0].type,'deploy')
 assert.ok(bot.academy?.scoutId);assert.equal(g.columns.at(-1)!.troops,5)
 assert.ok(source.troops>=15);assert.deepEqual(g.redBases.slice(1).map(p=>p.troops),other)
})
test('a reported approach allows a depleted observer to withdraw instead of joining an assault',()=>{
 const {g}=setup(),bot=createBotCtx('exam'),observer=post('observer',5,8,2)
 g.outposts.push(observer);bot.academy={scoutId:observer.id,scoutHome:{x:5,y:3},reconReport:{x:5,y:13,at:g.time}}
 const tuning={...enemyDefaults('exam'),academySkills:{'skill-01':1}}
 const action=academyDecision(g,bot,[],{side:'red',tuning,objective:{x:5,y:13}},(p,x,y,percentage)=>deployTroops(g,p.x,p.y,x,y,'red',percentage)?{type:'deploy',payload:{fromX:p.x,fromY:p.y,toX:x,toY:y,percentage}}:null,()=>null)!
 assert.ok(action);assert.equal(action.payload.fromY,8);assert.ok(Number(action.payload.toY)<8)
 assert.equal(g.columns.at(-1)!.troops,2)
})
test('a depleted scout in contact leaves a real rear guard when withdrawing',()=>{
 const {g}=setup(),bot=createBotCtx('exam'),observer=post('observer',5,8,4.2)
 g.match.terrainRules=undefined
 g.outposts.push(observer,{...post('enemy',4,8,24),side:'blue'})
 bot.academy={scoutId:observer.id,scoutHome:{x:5,y:3},reconReport:{x:5,y:13,at:g.time}}
 const tuning={...enemyDefaults('exam'),academySkills:{'skill-01':1}}
 const action=academyDecision(g,bot,[{id:'enemy',x:4,y:8,troops:24}],{side:'red',tuning,objective:{x:5,y:13},allowedSourceIds:new Set([observer.id])},(p,x,y,percentage)=>deployTroops(g,p.x,p.y,x,y,'red',percentage)?{type:'deploy',payload:{fromX:p.x,fromY:p.y,toX:x,toY:y,percentage}}:null,()=>null)!
 assert.ok(action);assert.equal(action.payload.percentage,75)
 assert.equal(g.columns.at(-1)!.troops,3);assert.ok(observer.troops>=1)
 assert.equal(observer.withdrawalLocked,true)
})
test('a second tiny source cannot bypass the single-observer assault quota',()=>{
 const {sec,g}=setup(),tuning={...enemyDefaults('exam'),academySkills:{'skill-01':1}}
 assert.ok(attackAction(sec,'red',new Set(['protected']),tuning))
 g.outposts.push(post('tiny',4,4,2))
 const remaining=sec.assaults!.red!.remaining,columns=g.columns.length
 assert.equal(attackAction(sec,'red',new Set(['protected']),tuning),null)
 assert.equal(sec.assaults!.red!.remaining,remaining);assert.equal(g.columns.length,columns)
 assert.equal(g.outposts.find(p=>p.id==='tiny')!.troops,2)
})
test('seed2552 executes reconnaissance, preserves its observer, then moves the main group through',()=>{
 const tuning={...enemyDefaults('exam'),academySkills:{'skill-01':1}}
 const step=advanceAcademyScenario(startAcademyScenario(tuning,2552,'skill-01',true,undefined,60,'battalion'),1200,Infinity)
 const e=step.checkpoint.skill!
 assert.equal(step.result!.errors,0)
 assert.ok(e.scoutAt!==undefined&&e.observedAt!==undefined&&e.scoutAt<e.observedAt)
 assert.ok(e.arrivalAt!==undefined&&e.arrivalAt>=e.observedAt!,'the main group must follow the actual report')
 assert.equal(step.checkpoint.bot.academy?.reconAdvance?.phase,'done')
})
test('an observed flank raid interrupts an in-flight scouting sequence on the shared command clock',()=>{
 const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)}),bot=createBotCtx('exam')
 g.outposts=[post('screen',1,5,30),post('scout-source',4,4,20)]
 assert.ok(deployTroops(g,4,4,5,8,'red',25))
 bot.academy={scoutId:g.columns.at(-1)!.id,scoutHome:{x:4,y:4}}
 g.outposts.push({...post('observed-raid',1,7,12),side:'blue'})
 g.time=.7
 const control={side:'red' as const,holdFire:true,objective:{x:5,y:13},tuning:{...enemyDefaults('exam'),academySkills:{'skill-01':1}}}
 const actions=updateBot(g,bot,control)
 assert.equal(bot.rearThreat?.id,'observed-raid','moving scouts must not starve threat observation')
 assert.equal(actions.length,1);assert.equal(actions[0].type,'deploy')
 assert.ok(Number(actions[0].payload.toY)<=4,'the immediate order must intercept in the rear')
 assert.equal(updateBot(g,bot,control).length,0,'interception shares the normal order interval')
})
