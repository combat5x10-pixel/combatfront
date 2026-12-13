import {fieldPath,fieldTraversal} from '../src/core/mechanics/mechanic1/terrain-experiment'
import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {aiRoute,aiCost,callGameAI,aiTerrain,aiEvidence} from '../server/ai-router.mjs'
import {directOperationOrders} from '../shared/operations.mjs'
import {EnemyPlanner,enemyObservation,freshStaffPlan} from '../src/game/enemy/planner'
import {staffOptions,staffTravelCosts} from '../src/game/enemy/staff-options'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {enemyDefaults} from '../src/core/enemy-ai'
import {createBrigade} from '../src/game/brigade/model'
import {selectStaffPlan} from '../server/staff-selector.mjs'
const game=()=>initGameState('blue',{match:createMatchConfig('flat-v1','blue',57)})
const schema={type:'object',additionalProperties:false,properties:{ok:{type:'boolean'}},required:['ok']}
const answer=()=>Response.json({status:'completed',usage:{input_tokens:100,output_tokens:20},output:[{content:[{type:'output_text',text:'{"ok":true}'}]}]})
function budget(){const sqlite=new DatabaseSync(':memory:');sqlite.exec(readFileSync('drizzle/0008_ai_budget.sql','utf8'));const DB={prepare(sql:string){let args:any[]=[];return{bind(...v:any[]){args=v;return this},async run(){return{meta:{changes:sqlite.prepare(sql).run(...args).changes}}}}}};return{sqlite,env:{DB,OPENAI_API_KEY:'fixture',AI_DAILY_BUDGET_USD:'1'}}}
const opts={input:[{role:'user',content:'Привет'}],schema,name:'test',maxTokens:100,now:10000}
const settle=()=>new Promise(resolve=>setTimeout(resolve,0))

test('routing keeps battle reviews cheap and reserves deeper model for substantive questions',()=>{
 assert.equal(aiRoute({task:'plan',report:true,text:'тактика'}),'fast')
 assert.equal(aiRoute({text:'Решай каждые 0,7 секунды'}),'fast')
 assert.equal(aiRoute({text:'Почему снова пропустили обход?'}),'reasoning')
 assert.equal(aiRoute({text:'Обсудим',report:true}),'reasoning')
})
test('compact maps preserve every edge and cell without repeated terrain records',()=>{
 const source=JSON.parse(readFileSync('server/advisor-context.json','utf8')),small=aiTerrain(source)
 for(let i=0;i<9;i++){assert.equal(small[i].cells.length,200);assert.deepEqual(small[i].closedEdges,source[i].closedEdges.map((e:any)=>[e.a.reference,e.b.reference]));assert.deepEqual(small[i].cells.map((c:any)=>c[1]),source[i].cells.map((c:any)=>Number(c.passable)))}
 assert.ok(JSON.stringify(small).length<JSON.stringify(source).length*.3)
 const r=aiEvidence({terrain:{allPoints:Array.from({length:200},(_,i)=>({reference:i}))},events:Array.from({length:100},(_,i)=>({seconds:i})),recording:{private:'huge'}})
 assert.equal(r.terrain.allPoints.length,200);assert.equal(r.events.at(-1).seconds,99);assert.ok(r.events.some((e:any)=>e.omitted));assert.equal(r.recording,undefined)
})
test('row conjunctions and lists mean the exact rows, not a silently expanded range',()=>{
 const p={operations:{}}
 for(const [text,rows] of [['Занять 80% рядов 10 и 11 группами по 7–15 бойцов',[9,10]],['Занять 80% рядов 8, 10 и 12',[7,9,11]],['Занять 80% рядов 8–10',[7,8,9]]] as const){const op=directOperationOrders(text,'group',p).find((o:any)=>o.kind==='operation');assert.deepEqual(op?.operation.rows,rows)}
})
test('model reservation settles exact uncached upper estimate from actual usage',async()=>{
 const {sqlite,env}=budget();try{const r=await callGameAI({...opts,env,fetcher:async()=>answer()});assert.equal(r.meta.model,'gpt-6-luna');assert.equal(r.meta.estimatedUsd,aiCost('gpt-6-luna',100,20)/1e6);const row=sqlite.prepare('SELECT * FROM ai_daily_budget').get()!;assert.equal(row.reserved,0);assert.equal(row.spent,20);assert.equal(row.input_tokens,100)}finally{sqlite.close()}
})
test('parallel requests reserve before calling provider and cannot overspend the daily cap',async()=>{
 const {sqlite,env}=budget();env.AI_DAILY_BUDGET_USD='0.00025';let calls=0,release!:()=>void;
 try{const a=callGameAI({...opts,env,fetcher:async()=>{calls++;await new Promise<void>(r=>release=r);return answer()}});await settle();await assert.rejects(()=>callGameAI({...opts,env,fetcher:async()=>{calls++;return answer()}}),/бюджет/);assert.equal(calls,1);release();await a;assert.equal(sqlite.prepare('SELECT reserved FROM ai_daily_budget').get()!.reserved,0)}finally{sqlite.close()}
})
test('interrupted paid requests retain conservative cost instead of permitting unbounded retries',async()=>{
 const {sqlite,env}=budget();try{await assert.rejects(()=>callGameAI({...opts,env,fetcher:async()=>{throw new Error('timeout')}}),/вовремя/);const row=sqlite.prepare('SELECT * FROM ai_daily_budget').get()!;assert.ok(Number(row.spent)>0);assert.equal(row.reserved,0)}finally{sqlite.close()}
})
test('no partial or incomplete JSON becomes an accepted plan',async()=>{
 const {sqlite,env}=budget();try{await assert.rejects(()=>callGameAI({...opts,env,fetcher:async()=>Response.json({status:'incomplete',usage:{input_tokens:100,output_tokens:20}})}),/не завершён/)}finally{sqlite.close()}
})
test('unseen forces and hidden artillery coordinates cannot affect staff options',()=>{
 const a=game(),b=game();b.blueArt.x=0;b.outposts.push({id:'secret',side:'blue',x:9,y:16,troops:999,ready:true,range:3,level:3,size:3,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
 const tuning=enemyDefaults('exam');assert.deepEqual(staffOptions(a,0,tuning),staffOptions(b,0,tuning));assert.deepEqual(enemyObservation(a,0,tuning),enemyObservation(b,0,tuning))
})
test('freshness rejects late, newly threatened and damaged-gun proposals',()=>{
 const obs=[enemyObservation(game(),0,enemyDefaults('exam'))];assert.equal(freshStaffPlan(obs,structuredClone(obs),2),true);assert.equal(freshStaffPlan(obs,obs,19),false)
 const damaged=structuredClone(obs);damaged[0].gun.hp--;assert.equal(freshStaffPlan(obs,damaged,2),false)
 const breached=structuredClone(obs);breached[0].danger=60;assert.equal(freshStaffPlan(obs,breached,2),false)
})
test('cloud reviews suppress duplicates while local orders keep running',async()=>{
 const g=game(),bot=createBotCtx('exam');let calls=0,finish!:(r:any)=>void;
 const planner=new EnemyPlanner(async()=>{calls++;return new Promise(r=>finish=r)})
 g.time=1;planner.battalion(g,bot,'exam');for(let i=0;i<15;i++){g.time+=.7;assert.ok(updateBot(g,bot).length<=1);planner.battalion(g,bot,'exam')}
 assert.equal(calls,1);assert.ok(g.columns.length+g.outposts.length>0);finish({mainEffort:0,plans:[]});await settle();planner.dispose()
})
test('a seven-second selector response survives both network deadlines while local commands continue',async()=>{
 const {sqlite,env}=budget(),g=game(),bot=createBotCtx('exam');let calls=0,result:any,work!:Promise<any>
 const planner=new EnemyPlanner(async(_code,body:any,timeout)=>{
  calls++
  work=selectStaffPlan({env:{...env,TYPESAFE_API_KEY:'fixture'},situation:body.situation,fetcher:async(_url:any,init:any)=>{
   await new Promise<void>((resolve,reject)=>{const timer=setTimeout(resolve,7100);init.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(init.signal.reason)},{once:true})})
   const questions=JSON.parse(init.body).questions
   return Response.json({usage:{input_tokens:500,output_tokens:20},answers:Object.fromEntries(Object.keys(questions).map(key=>[key,{type:'choice',choice:'p0',confidence:1}]))})
  }})
  const clientSignal=AbortSignal.timeout(timeout)
  result=await Promise.race([work,new Promise<never>((_resolve,reject)=>clientSignal.addEventListener('abort',()=>reject(clientSignal.reason),{once:true}))])
  return result
 })
 try{
  g.time=1;planner.battalion(g,bot,'exam')
  for(let i=0;i<10;i++){g.time+=.7;updateBot(g,bot);planner.battalion(g,bot,'exam')}
  assert.equal(calls,1);assert.ok(g.columns.length+g.outposts.length>0)
  await work;await settle()
  assert.equal(result.ai.tier,'selector');assert.ok(result.ai.latencyMs>=7000)
  assert.deepEqual(bot.advice?.plan,result.plans[0]);assert.equal(calls,1)
  assert.equal(sqlite.prepare('SELECT reserved FROM ai_daily_budget').get()!.reserved,0)
 }finally{planner.dispose();await work;sqlite.close()}
})
test('an old plan cannot overwrite a new friendly order or resurrect a disposed match',async()=>{
 const s=createBrigade({count:3,seed:57,difficulty:'exam',officers:'ai'}),pending:Array<{body:any;finish:(r:any)=>void}>=[]
 const planner=new EnemyPlanner(async(_code,body)=>new Promise(finish=>pending.push({body,finish})));s.time=3;planner.brigade(s)
 assert.equal(pending.length,2);const immediate=structuredClone(s.sectors[0].friendlyAdvice);assert.equal(immediate,undefined);s.sectors[0].orders.blue.attack={kind:'attack',from:{col:4,row:14},to:{col:4,row:10},percent:50,at:4}
 for(const p of pending)p.finish({mainEffort:0,plans:[{district:0,posture:'hold',axis:1,depth:4,reason:'old'}]});await settle();assert.deepEqual(s.sectors[0].friendlyAdvice,immediate)
 const g=game(),bot=createBotCtx('exam');let done!:(r:any)=>void;const another=new EnemyPlanner(async()=>new Promise(r=>done=r));g.time=1;another.battalion(g,bot,'exam');const initial=structuredClone(bot.advice);another.dispose();done({mainEffort:0,plans:[{district:0,posture:'attack',axis:8,depth:14,reason:'old'}]});await settle();assert.deepEqual(bot.advice,initial);planner.dispose()
})
test('model-unavailable fallback is bounded and keeps secrets out of returned metadata',async()=>{
 const {sqlite,env}=budget(),models:string[]=[];try{const r=await callGameAI({...opts,env,text:'Почему проиграли?',fetcher:async(_u:any,i:any)=>{const m=JSON.parse(i.body).model;models.push(m);return m==='gpt-6.1-sol'?Response.json({error:{code:'model_not_found'}},{status:404}):answer()}});assert.deepEqual(models,['gpt-6.1-sol','gpt-6-luna']);assert.equal(r.meta.model,'gpt-6-luna');assert.doesNotMatch(JSON.stringify(r),/fixture/)}finally{sqlite.close()}
})

test('cloud attack continues past a reached waypoint; an explicit player goal still wins',()=>{
 const g=game(),bot=createBotCtx('exam');g.redBases.forEach(b=>b.troops=0);g.outposts.push({id:'spear',side:'red',x:1,y:8,troops:40,ready:true,range:3,level:3,size:3,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false});bot.advice={until:40,plan:{district:0,posture:'attack',axis:1,depth:7,reason:'maneuver'}};g.time=10
 updateBot(g,bot);assert.equal(bot.adviceStage?.depth,10)
 const restored=createBotCtx('exam',JSON.parse(JSON.stringify(bot)));assert.deepEqual(restored.adviceStage,bot.adviceStage)
 const explicit=createBotCtx('exam');explicit.advice=bot.advice;g.time=11;updateBot(g,explicit,{objective:{x:1,y:8},ordersFirst:true,holdPosition:true});assert.equal(explicit.adviceStage,undefined)
})


test('one staff traversal agrees with real map reachability and weighted route costs',()=>{
 for(const map of ['mining-v1','ravines-v1','valley-v1'] as const){
  const g=initGameState('blue',{match:createMatchConfig(map,'blue',57)}),source=g.redBases[0],costs=staffTravelCosts(g,[source]);
  for(const target of [{col:0,row:8},{col:5,row:10},{col:9,row:17}]){
   const path=fieldPath(map,{col:source.x,row:source.y},target),cost=costs[target.row*10+target.col];assert.equal(Number.isFinite(cost),!!path);
   if(path){let actual=0;for(let i=1;i<path.length;i++)actual+=Math.hypot(path[i].col-path[i-1].col,path[i].row-path[i-1].row)/fieldTraversal(map,path[i-1],path[i]).speedMultiplier;assert.ok(Math.abs(actual-cost)<1e-7)}
  }
 }
})
