import test from 'node:test'
import assert from 'node:assert/strict'
import {defaultTactic} from '../src/game/tactics/domain'
import {tacticalDecision} from '../src/game/tactics/runtime'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {enemyDefaults} from '../src/core/enemy-ai'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {createBrigade} from '../src/game/brigade/model'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
const battalion=defaultTactic('friendly:4','battalion','flat-v1'),brigade=defaultTactic('friendly:4','brigade','flat-v1')
for(const [plan,axis] of [[battalion,2],[brigade,7]] as const){plan.branches=[{...plan.branches.at(-1)!,axis,action:'attack',depth:8}];plan.settings={caution:axis*10}}
const tuning={...enemyDefaults('basic'),flankDefense:0,rearDefense:0,tacticalPlans:[battalion,brigade]}
for(const mode of ['battalion','brigade'] as const){
 test(`${mode}: frozen plans for the same map select the actual runtime mode`,()=>{
  const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)}),bot=createBotCtx('basic');g.time=3
  const control={side:'blue' as const,tuning,...(mode==='brigade'?{tacticalMode:mode}:{})}
  const actions=updateBot(g,bot,control)
  assert.equal(bot.tactics?.planId,mode==='brigade'?brigade.id:battalion.id)
  assert.equal(actions[0]?.payload.toX,mode==='brigade'?7:2)
  const standalone=createBotCtx('basic')
  const direct=tacticalDecision(g,standalone,[],control,(_source,x,y,percent)=>({type:'deploy',payload:{toX:x,toY:y,percentage:percent}}))
  assert.equal(standalone.tactics?.planId,mode==='brigade'?brigade.id:battalion.id)
 })
}
test('the brigade adapter filters both plans and their numerical settings before delegation',()=>{
 const s=createBrigade({count:3,seed:42,difficulty:'basic',officers:'ai'}),sec=s.sectors[1]
 sec.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)});sec.game.time=3
 tickBattalion(s,1,'blue',{trainingTuning:tuning})
 const applied=(sec as any).bots.blue.tuning
 assert.equal(applied.caution,70);assert.deepEqual(applied.tacticalPlans.map((p:any)=>p.mode),['brigade'])
})
