import test from 'node:test'
import assert from 'node:assert/strict'
import {enemyDefaults} from '../src/core/enemy-ai'
import {createMatchConfig} from '../src/core/match'
import type {PlayerAction,Side} from '../src/core/types'
import {createBotCtx,updateBot,type BotControl,type BotCtx} from '../src/core/mechanics/mechanic1/bot'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState,canSideObserveCell} from '../src/core/mechanics/mechanic1/update'
import type {GameState,Outpost} from '../src/core/mechanics/mechanic1/game-types'

const post=(side:Side,id:string,x:number,y:number,troops:number):Outpost=>({id,side,x,y,troops,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
function depleted(blue:Array<[number,number,number]>,red:Array<[number,number,number]>=[[4,8,1]]){
 const g=initGameState('blue',{match:{...createMatchConfig('flat-v1','blue',1592478890),battleLimits:1}})
 g.time=28200;g.tick=564000;g.gameTime=g.time
 g.battleBudget!.used={blue:300,red:300}
 for(const p of [...g.blueBases,...g.redBases])p.troops=0
 g.outposts=[...blue.map(([x,y,n],i)=>post('blue',`blue-remnant-${i}`,x,y,n)),...red.map(([x,y,n],i)=>post('red',`red-remnant-${i}`,x,y,n))]
 const bots={blue:createBotCtx('exam'),red:createBotCtx('exam')}
 return {g,bots}
}
function run(g:GameState,bots:Partial<Record<Side,BotCtx>>,seconds:number,controls:Partial<Record<Side,BotControl>>={}){
 const orders:Array<{side:Side;action:PlayerAction}>=[]
 for(let i=0;i<Math.round(seconds/.05)&&g.phase==='playing';i++){
  updateGameState(g,.05)
  for(const side of ['blue','red'] as const){const bot=bots[side];if(bot)for(const action of updateBot(g,bot,{side,...controls[side]}))orders.push({side,action})}
 }
 return orders
}

test('exhausted groups smaller than the joint six-man threshold do not remain scattered forever',()=>{
 const {g,bots}=depleted([[0,17,3],[9,2,3]])
 const budget=structuredClone(g.battleBudget),initial=g.outposts.filter(p=>p.side==='blue').map(p=>({id:p.id,x:p.x,y:p.y,troops:p.troops}))
 const orders=run(g,bots,120)
 assert.ok(orders.some(o=>o.side==='blue'&&o.action.type==='deploy'),'the two three-man groups must receive a legal regroup/advance order')
 assert.notDeepEqual(g.outposts.filter(p=>p.side==='blue').map(p=>({id:p.id,x:p.x,y:p.y,troops:p.troops})),initial,'an accepted order must produce actual field progress')
 assert.deepEqual(g.battleBudget,budget)
 if(g.phase==='playing')run(g,bots,480)
 assert.equal(g.phase,'ended','a controlled six-versus-one endgame reaches the engine objective')
 assert.ok(['captured','destroyed','simultaneous','exhausted'].includes(g.endReason??''))
})

test('six isolated single soldiers recover even with low coordination',()=>{
 const {g,bots}=depleted([[0,18,1],[9,18,1],[0,13,1],[9,13,1],[0,8,1],[9,8,1]],[[5,1,1]])
 bots.blue.tuning={...enemyDefaults('exam'),coordination:25}
 const orders=run(g,{blue:bots.blue},60,{blue:{holdFire:true}})
 assert.ok(orders.some(o=>o.action.type==='deploy'))
 assert.ok(g.columns.length>0||g.outposts.filter(p=>p.side==='blue').some(p=>p.troops>1)||g.outposts.some(p=>p.side==='blue'&&!p.id.startsWith('blue-remnant-')),'survivors physically leave their isolated starting squares')
 assert.deepEqual(g.battleBudget!.used,{blue:300,red:300})
})

test('a final base soldier is not rounded away by the reserve percentage',()=>{
 const {g,bots}=depleted([],[[4,8,1]])
 g.blueBases[0].troops=1
 bots.blue.tuning={...enemyDefaults('exam'),coordination:25,reservePercent:95}
 const orders=run(g,{blue:bots.blue},60,{blue:{holdFire:true}})
 assert.ok(orders.some(o=>o.action.type==='deploy'&&o.action.payload.percentage===100))
 assert.equal(g.blueBases[0].troops,0)
 assert.equal(g.battleBudget!.used.blue,300)
})

test('recovery respects human holds, protected sources and forbidden routes',()=>{
 for(const mode of ['hold','keep','sources','forbidden'] as const){
  const {g,bots}=depleted([[0,17,3],[9,2,3]],[[4,8,1]])
  const original=structuredClone(g.outposts.filter(p=>p.side==='blue'))
  const control:BotControl={holdFire:true,...(mode==='hold'?{holdPosition:true}:mode==='keep'?{sourceKeep:new Map(original.map(p=>[p.id,p.troops]))}:mode==='sources'?{allowedSourceIds:new Set<string>()}:{forbiddenCells:new Set(Array.from({length:200},(_,i)=>`${i%10},${Math.floor(i/10)}`))})}
  const orders=run(g,{blue:bots.blue},100,{blue:control})
  assert.equal(orders.filter(o=>o.action.type==='deploy').length,0,mode)
  assert.deepEqual(g.outposts.filter(p=>p.side==='blue').map(p=>[p.id,p.x,p.y,p.troops]),original.map(p=>[p.id,p.x,p.y,p.troops]),mode)
 }
})

test('one survivor on each side still reaches a real battle outcome',()=>{
 const {g,bots}=depleted([[1,15,1]],[[8,4,1]])
 run(g,bots,600)
 assert.equal(g.phase,'ended')
 assert.ok(['captured','destroyed','simultaneous','exhausted'].includes(g.endReason??''))
 assert.deepEqual(g.battleBudget!.used,{blue:300,red:300})
})

test('a force-free side does not fabricate a victory or draw while the opponent has a soldier',()=>{
 const {g,bots}=depleted([],[[8,4,1]])
 const orders=run(g,{blue:bots.blue},100)
 assert.equal(orders.filter(o=>o.action.type==='deploy').length,0)
 assert.equal(g.phase,'playing')
 assert.equal(g.winner,null)
 assert.equal(g.endReason,null)
})

test('hidden enemy coordinates cannot choose the recovery order',()=>{
 const a=depleted([[0,17,3],[9,17,3]],[[4,1,1]])
 a.bots.blue.tuning={...enemyDefaults('exam'),coordination:25}
 const b={g:structuredClone(a.g),bots:{blue:createBotCtx('exam',a.bots.blue)}}
 b.g.outposts.find(p=>p.side==='red')!.x=6
 b.g.redArt.x=a.g.redArt.x===0?9:0
 assert.equal(canSideObserveCell(a.g,'blue',4,1),false)
 assert.equal(canSideObserveCell(b.g,'blue',6,1),false)
 const left=run(a.g,{blue:a.bots.blue},35,{blue:{holdFire:true}})
 const right=run(b.g,b.bots,35,{blue:{holdFire:true}})
 assert.deepEqual(left,right)
 assert.ok(left.some(o=>o.action.type==='deploy'))
})

test('saving during inactivity preserves the recovery deadline and deterministic decisions',()=>{
 const {g,bots}=depleted([[0,17,3],[9,2,3]])
 run(g,{blue:bots.blue},15,{blue:{holdFire:true}})
 const resumed={g:JSON.parse(JSON.stringify(g)) as GameState,bot:createBotCtx('exam',JSON.parse(JSON.stringify(bots.blue)))}
 const direct=run(g,{blue:bots.blue},60,{blue:{holdFire:true}})
 const after=run(resumed.g,{blue:resumed.bot},60,{blue:{holdFire:true}})
 assert.deepEqual(after,direct)
 assert.deepEqual(resumed.g,g)
 assert.deepEqual(resumed.bot,bots.blue)
 assert.ok(after.some(o=>o.action.type==='deploy'))
})
