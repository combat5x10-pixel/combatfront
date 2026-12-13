import test from 'node:test'
import assert from 'node:assert/strict'
import {defaultTactic,validateTactic} from '../src/game/tactics/domain'
import {tacticalDecision} from '../src/game/tactics/runtime'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import {enemyDefaults} from '../src/core/enemy-ai'
import {scoutObservationProposal,rememberOpeningMarches} from '../server/scout-observation'

const scoutPlan=()=>{const p=defaultTactic('friendly:7','battalion');p.branches.find(b=>b.id==='opening')!.observeSeconds=12;return p}
test('scout observation occupies the regular decision slot and survives a JSON reload',()=>{
 const plan=scoutPlan(),tuning={...enemyDefaults('exam'),tacticalPlans:[plan]},bot=createBotCtx('exam')
 const game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',1180801869)})
 let found=false
 for(let i=0;i<240;i++){
  updateGameState(game,.05)
  const count=bot.tactics?.events.length??0,actions=updateBot(game,bot,{side:'red',tuning})
  if(!bot.tactics?.events.slice(count).some(e=>e.status==='waiting'))continue
  assert.equal(actions.length,0);assert.ok(game.columns.some(c=>c.id===bot.tactics!.pending?.columnId&&!c.arrived))
  assert.equal(bot.tactics.events.filter(e=>e.status==='waiting').length,1)
  const prolonged=structuredClone(game),resumed=JSON.parse(JSON.stringify(bot))
  for(let n=0;n<20;n++){updateGameState(game,.05);updateGameState(prolonged,.05);assert.deepEqual(updateBot(game,bot,{side:'red',tuning}),updateBot(prolonged,resumed,{side:'red',tuning}))}
  assert.deepEqual(resumed.tactics,bot.tactics);found=true;break
 }
 assert.equal(found,true)
})
test('contact, expiry and disappearance of the actual scout release a saved observation',()=>{
 const plan=scoutPlan(),tuning={...enemyDefaults('exam'),tacticalPlans:[plan]}
 for(const mode of ['contact','expiry','gone','directive']){
  const game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',55)}),bot=createBotCtx('exam')
  game.time=4;bot.tactics={side:'red',planId:plan.id,version:plan.version,lastDecision:0,lastProgress:0,progress:0,lastOrders:{},events:[],dropped:0,pending:{at:0,columnId:'scout',branch:'opening',target:{x:7,y:8},observeUntil:mode==='expiry'?3:12}}
  if(mode!=='gone')game.columns.push({id:'scout',side:'red',x:3,y:3,tx:7,ty:8,troops:5,arrived:false} as any)
  const enemies=mode==='contact'?[{id:'visible',x:3,y:10,troops:5}]:[]
  tacticalDecision(game,bot,enemies,{side:'red',tuning,...mode==='directive'?{objective:{x:3,y:7}}:{}},()=>null)
  assert.equal(bot.tactics.pending?.observeUntil,undefined);assert.ok(!bot.tactics.events.some(e=>e.status==='waiting'))
 }
})
test('only a bounded scout branch can request observation',()=>{
 for(const seconds of [-1,0,16,1.5]){const p=scoutPlan();p.branches.find(b=>b.id==='opening')!.observeSeconds=seconds;assert.throws(()=>validateTactic(p))}
 const p=scoutPlan();p.branches[0].observeSeconds=5;assert.throws(()=>validateTactic(p));assert.equal(validateTactic(scoutPlan()).branches.find(b=>b.id==='opening')?.observeSeconds,12)
})
test('source-qualified repeated march produces one map-scoped hypothesis with both order references',()=>{
 const plan=defaultTactic('friendly:7','battalion'),evt=(branch:string,condition:string,s:number,y:number)=>({planId:plan.id,version:1,commander:plan.commander,branch,condition,status:'ordered',seconds:s,target:{x:7,y},action:{type:'deploy',payload:{fromX:5,fromY:3,toX:7,toY:y,percentage:15}}})
 const trace={planId:plan.id,version:1,side:'red',events:[evt('opening','opening',2,7),evt('search','no_contact',2.5,11)],dropped:0},work={frames:40,gaps:0,evidence:{mapId:'flat-v1',visual:{ref:'replay-a'}}}
 const proposal=scoutObservationProposal(plan,trace,work,'battle-a');assert.ok(proposal);assert.equal(proposal.plan.mapId,'flat-v1');assert.equal(proposal.evidence.evidenceIds.length,2);assert.equal(proposal.evidence.replayRef,'replay-a');assert.equal(proposal.requestId,scoutObservationProposal(plan,trace,work,'battle-b')?.requestId)
 assert.equal(scoutObservationProposal(plan,trace,{...work,gaps:1},'battle-a'),undefined)
 trace.events[1].action.payload.fromX++;assert.equal(scoutObservationProposal(plan,trace,work,'battle-a'),undefined)
})
test('a truncated tactic journal can use exact saved replay orders and fighter identity without claiming branch attribution',()=>{
 const plan=defaultTactic('friendly:7','battalion'),trace={side:'blue',planId:plan.id,version:1,events:[],dropped:12},work:any={frames:100,evidence:{source:'championship',mapId:'ravines-v1',result:{fixture:{blue:'friendly:7',red:'enemy:8'}}}}
 rememberOpeningMarches(work,[{side:'blue',type:'deploy',seconds:2,from:[5,16],to:[7,12],percent:15},{side:'red',type:'deploy',seconds:2.1,from:[5,16],to:[7,7],percent:50}]);assert.equal(scoutObservationProposal(plan,trace,work,'m'),undefined)
 rememberOpeningMarches(work,[{side:'blue',type:'deploy',seconds:2.5,from:[5,16],to:[7,8],percent:20}]);const proposal=scoutObservationProposal(plan,trace,work,'m');assert.ok(proposal);assert.match(proposal.evidence.attribution,/не установлена/);assert.equal(proposal.evidence.evidenceIds.length,2)
 work.evidence.result.fixture.blue='friendly:2';assert.equal(scoutObservationProposal(plan,trace,work,'m'),undefined)
})
