import test from 'node:test'
import assert from 'node:assert/strict'
import {enemyDefaults} from '../src/core/enemy-ai'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {academyDecision} from '../src/core/mechanics/mechanic1/academy-policy'
import {createBotCtx,updateBot,type BotControl,type BotCtx} from '../src/core/mechanics/mechanic1/bot'
import {deployTroops,updateGameState} from '../src/core/mechanics/mechanic1/update'
import type {GameState,Outpost} from '../src/core/mechanics/mechanic1/game-types'
import type {PlayerAction} from '../src/core/types'

const post=(id:string,x:number,y:number,troops:number):Outpost=>({id,side:'red',x,y,troops,level:2,range:2,size:2,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
const tuning={...enemyDefaults('exam'),decisionMs:800,reservePercent:25,academySkills:{'skill-13':1}}
const goal={x:4,y:10}
function fixture(){
 const game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)})
 for(const base of [...game.redBases,...game.blueBases])base.troops=0
 game.outposts=[post('core',4,6,25),post('support-a',2,4,12),post('support-b',7,4,8),post('protected',8,1,20)]
 const bot=createBotCtx('exam')
 const control:BotControl={side:'red',tuning,objective:goal,holdFire:true,allowedSourceIds:new Set(['core','support-a','support-b']),sourceKeep:new Map([['protected',20]])}
 return {game,bot,control}
}
type Fixture=ReturnType<typeof fixture>
function decide(game:GameState,bot:BotCtx,control:BotControl):PlayerAction|null|undefined{
 return academyDecision(game,bot,[],control,(source,x,y,percentage)=>{
  const result=deployTroops(game,source.x,source.y,x,y,'red',percentage,undefined,undefined,control.forbiddenCells)
  return result?{type:'deploy',payload:{fromX:source.x,fromY:source.y,toX:x,toY:y,percentage}}:null
 },()=>null)
}
const ownTroops=(game:GameState)=>[...game.redBases,...game.outposts.filter(p=>p.side==='red'),...game.columns.filter(p=>p.side==='red'&&!p.arrived)].reduce((n,p)=>n+p.troops,0)
function finish(f:Fixture,ticks=800){
 const orders:Array<{at:number;action:PlayerAction}>=[]
 let launched=false
 for(let i=0;i<ticks;i++){
  updateGameState(f.game,.05,{baseRegeneration:false,artilleryObjective:false})
  if(i%16!==15)continue
  const core=f.game.outposts.find(p=>p.id==='core'),coreBefore=core?.troops??0
  const action=decide(f.game,f.bot,f.control)
  if(action){
   orders.push({at:f.game.time,action})
   const p=action.payload
   if(p.fromX===4&&p.fromY===6&&p.toX===goal.x&&p.toY===goal.y){
    assert.ok(coreBefore>=40,'the core must actually have assembled before the attack order')
    assert.ok(f.game.columns.at(-1)!.troops>=40,'the real departing column must contain the required force')
    launched=true
   }
  }
 }
 return {orders,launched}
}

test('standalone assembly joins real contributors before advancing and preserves an excluded guard',()=>{
 const f=fixture(),initial=ownTroops(f.game)
 assert.ok(decide(f.game,f.bot,f.control),'a feasible assembly starts with a real reinforcement order')
 assert.equal(f.bot.academy?.assembly?.phase,'gathering')
 assert.equal(f.game.outposts.find(p=>p.id==='core')!.troops,25,'the core waits for its contributors')
 const result=finish(f)
 assert.ok(result.launched,'the assembled group must leave its rally')
 assert.ok(f.game.outposts.some(p=>p.side==='red'&&p.x===goal.x&&p.y===goal.y&&p.troops>=40),'the real group reaches the commanded goal')
 assert.equal(f.bot.academy?.assembly?.phase,'done')
 assert.equal(f.game.outposts.find(p=>p.id==='protected')!.troops,20)
 assert.equal(ownTroops(f.game),initial,'assembly neither creates nor loses troops in an unopposed fixture')
})

test('an impossible permitted composition aborts without drafting troops or consuming a command',()=>{
 const f=fixture()
 f.game.outposts=[post('core',4,6,24),post('support-b',7,4,8),post('protected',8,1,20)]
 const before=structuredClone(f.game)
 assert.equal(decide(f.game,f.bot,f.control),undefined)
 assert.equal(f.bot.academy?.assembly?.phase,'aborted')
 assert.deepEqual(f.game,before,'an infeasible plan cannot borrow the excluded guard or partially spend a contributor')
})

test('the active assembly owns its next safe bot slot so routine attacks cannot move the rally early',()=>{
 const f=fixture()
 assert.ok(decide(f.game,f.bot,f.control))
 const rally=f.bot.academy!.assembly!.rally
 for(let i=0;i<16;i++)updateGameState(f.game,.05,{baseRegeneration:false,artilleryObjective:false})
 const actions=updateBot(f.game,f.bot,f.control)
 assert.equal(f.bot.academy?.assembly?.phase,'gathering')
 assert.equal(f.game.outposts.find(p=>p.id===rally.id)!.troops,25)
 assert.ok(!actions.some(a=>a.type==='deploy'&&a.payload.fromX===rally.x&&a.payload.fromY===rally.y),'ordinary attack or perimeter placement must not steal the gathering core')
 assert.ok(actions.length<=1,'assembly uses the existing single-command slot')
 assert.equal(updateBot(f.game,f.bot,f.control).length,0,'a second call at the same time cannot issue another command')
 assert.equal(f.game.outposts.find(p=>p.id==='protected')!.troops,20)
})

test('JSON resume retains the assembly phase and cohort identities and produces the same real orders',()=>{
 const f=fixture()
 assert.ok(decide(f.game,f.bot,f.control))
 for(let i=0;i<7;i++)updateGameState(f.game,.05,{baseRegeneration:false,artilleryObjective:false})
 const saved=JSON.parse(JSON.stringify({game:f.game,bot:f.bot}))
 const resumed={game:saved.game,bot:createBotCtx('exam',saved.bot),control:f.control}
 assert.deepEqual(resumed.bot.academy?.assembly,f.bot.academy?.assembly)
 const uninterrupted=finish(f),restored=finish(resumed)
 assert.deepEqual(restored,uninterrupted)
 assert.deepEqual(resumed.game,f.game)
 assert.deepEqual(resumed.bot.academy?.assembly,f.bot.academy?.assembly)
 assert.ok(restored.launched)
})

test('an explicit hold aborts the pending assembly and issues no additional infantry order',()=>{
 const f=fixture()
 assert.ok(decide(f.game,f.bot,f.control))
 const columns=f.game.columns.length,core=f.game.outposts.find(p=>p.id==='core')!.troops
 assert.equal(decide(f.game,f.bot,{...f.control,holdPosition:true}),undefined)
 assert.equal(f.bot.academy?.assembly?.phase,'aborted')
 assert.equal(f.game.columns.length,columns)
 assert.equal(f.game.outposts.find(p=>p.id==='core')!.troops,core)
})

test('a remembered immediate rear threat cancels assembly rather than blocking the safety response',()=>{
 const f=fixture()
 assert.ok(decide(f.game,f.bot,f.control))
 f.bot.rearThreat={x:1,y:3,troops:20,until:30}
 for(let i=0;i<16;i++)updateGameState(f.game,.05,{baseRegeneration:false,artilleryObjective:false})
 const actions=updateBot(f.game,f.bot,f.control)
 assert.equal(f.bot.academy?.assembly?.phase,'aborted')
 assert.ok(!actions.some(a=>a.type==='deploy'&&a.payload.toX===goal.x&&a.payload.toY===goal.y),'the pending attack cannot override a live rear defence obligation')
 assert.equal(f.game.outposts.find(p=>p.id==='protected')!.troops,20)
})

test('initial and active assembly hooks preserve explicit minima on allowed contributors',()=>{
 const f=fixture(),base=f.game.redBases[1]
 base.troops=25
 f.game.outposts=f.game.outposts.filter(p=>p.id!=='support-b')
 f.game.outposts.find(p=>p.id==='support-a')!.troops=16
 f.control={...f.control,tuning:{...tuning,flankDefense:0,rearDefense:0},allowedSourceIds:new Set(['core','support-a',base.id]),sourceKeep:new Map([['support-a',8],[base.id,15]])}
 for(let i=0;i<16;i++)updateGameState(f.game,.05,{baseRegeneration:false,artilleryObjective:false})
 const first=updateBot(f.game,f.bot,f.control)
 assert.equal(first.length,1)
 assert.equal(f.bot.academy?.assembly?.phase,'gathering')
 assert.equal(first[0].payload.fromX,2,'the nearest allowed contributor supplies the first reinforcement')
 assert.equal(first[0].payload.fromY,4)
 assert.equal(f.game.outposts.find(p=>p.id==='support-a')!.troops,8,'the initial learned hook retains the explicit field reserve')
 assert.equal(base.troops,25)
 // The commander's new reserve requirement must override the smaller minimum
 // captured when the formation began. The now infeasible attack must abort.
 f.control={...f.control,sourceKeep:new Map([['support-a',8],[base.id,20]])}
 for(let i=0;i<16;i++)updateGameState(f.game,.05,{baseRegeneration:false,artilleryObjective:false})
 const second=updateBot(f.game,f.bot,f.control)
 assert.ok(second.length<=1)
 assert.ok(base.troops>=20,'the active hook honors a raised base reserve rather than its stale snapshot')
 assert.equal(f.game.outposts.find(p=>p.id==='support-a')!.troops,8)
 assert.equal(f.bot.academy?.assembly?.phase,'aborted')
})

test('standalone updateBot completes a real assembly and delivers its formed group to the objective',()=>{
 const f=fixture(),initial=ownTroops(f.game)
 f.control={...f.control,tuning:{...tuning,flankDefense:0,rearDefense:0}}
 let gathering=false,launched=false,arrived=false
 for(let i=0;i<800&&!arrived;i++){
  updateGameState(f.game,.05,{baseRegeneration:false,artilleryObjective:false})
  arrived=f.game.outposts.some(p=>p.side==='red'&&p.x===goal.x&&p.y===goal.y&&p.troops>=40)
  if(arrived)break
  const coreBefore=f.game.outposts.find(p=>p.id==='core')?.troops??0
  const actions=updateBot(f.game,f.bot,f.control)
  gathering ||= f.bot.academy?.assembly?.phase==='gathering'
  assert.ok(actions.length<=1)
  for(const action of actions){
   if(action.type!=='deploy'||action.payload.fromX!==4||action.payload.fromY!==6)continue
   assert.ok(coreBefore>=40,'the live bot must not launch its core while reinforcements are still joining')
   assert.equal(action.payload.toX,goal.x);assert.equal(action.payload.toY,goal.y)
   assert.ok(f.game.columns.at(-1)!.troops>=40)
   launched=true
  }
  assert.equal(f.game.outposts.find(p=>p.id==='protected')!.troops,20)
 }
 assert.ok(gathering,'the full controller must start the learned assembly itself')
 assert.ok(launched,'the full controller must dispatch the physically assembled group')
 assert.ok(arrived,'the real engine must deliver that group to the original objective')
 assert.equal(f.bot.academy?.assembly?.phase,'done')
 assert.equal(ownTroops(f.game),initial)
})
