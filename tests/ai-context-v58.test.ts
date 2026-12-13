import test from 'node:test'
import assert from 'node:assert/strict'
import {matureAccount} from '../scripts/ai-fixture.mjs'
import {readCommanderMemory} from '../server/commander-memory.mjs'
import {aiMemory,aiReport} from '../server/ai-context.mjs'
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'
import {handleEnemyAdvisor} from '../server/enemy-advisor.mjs'
import {selectStaffPlan} from '../server/staff-selector.mjs'
import {staffTacticPlan} from '../shared/staff-tactics.mjs'
const bytes=(v:any)=>Buffer.byteLength(JSON.stringify(v))
const request=new Request('https://fixture.test/api/brigade/advisor',{method:'POST'})
test('40-battle memory reproduces old overflow; bounded context preserves counters, latest battle and exact timing',async()=>{
 const f=await matureAccount();try{
  const memory=await readCommanderMemory(f.DB,f.uid,'brigade','friendly'),small=aiMemory(memory)
  assert.ok(bytes(memory)>220000);assert.ok(bytes(small)<=16000);assert.equal(small.officers.staff.battles,40);assert.equal(small.officers['8'].battles,40)
  assert.equal(small.officers.staff.recent[0].id,f.report.id);assert.equal(aiMemory(memory,{focus:8}).officers['8'].recent[0].operations[0].sector,8)
  const report=aiReport(f.report);assert.ok(bytes(report)<43000);assert.equal(report.executionSummary[0].startedAt,1);assert.match(report.insights[0].observation,/35 с, путь 45 с/);assert.equal(report.operationResults[0].timeline.at(-2)?.seconds??report.operationResults[0].timeline.at(-1).seconds,78)
  assert.equal(f.report.operationResults[0].timeline.length,40)
 }finally{f.sqlite.close()}
})
test('large histories reach provider and return valid staff, personal and enemy replies without deleting saved plans',async()=>{
 const f=await matureAccount();try{
  let calls=0;const fetcher=async(_url:any,init:any)=>{calls++;const payload=JSON.parse(init.body);assert.ok(bytes({input:payload.input,schema:payload.text.format.schema})<220000);return Response.json({status:'completed',usage:{input_tokens:100,output_tokens:30},output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Верес',text:'Прибытие в 80 с, прорыв в 65 с. Нужен приказ не позже 20 с.',cells:[]}],orders:[],changes:[]})}]}]})};
  for(const [i,thread] of ['group','8'].entries()){
   const r=await handleBrigadeAdvisor({request,env:{DB:f.DB,OPENAI_API_KEY:'fixture'},uid:f.uid,body:{thread,version:1,history:[],text:'Разберите последний бой. Только обсудим, не меняй настройки.',reportId:f.report.id},code:'advisor',url:new URL(request.url),now:Date.now()+i*2000,context:f.context,fetcher});assert.equal(r.replies.length,1);assert.equal(Object.keys(r.profile.operations).length,9)
  }
  const r=await handleEnemyAdvisor({request,env:{DB:f.DB,OPENAI_API_KEY:'fixture'},uid:f.uid,body:{mode:'brigade',difficulty:'exam',officer:-1,version:0,apply:false,history:[],text:'Разберите бой.',reportId:f.report.id},code:'enemy-chat',now:Date.now()+5000,fetcher});assert.equal(r.replies.length,1);assert.equal(calls,3)
 }finally{f.sqlite.close()}
})
const situation=()=>({mode:'brigade',faction:'enemy',difficulty:'exam',seconds:12,sectors:[0,1].map(district=>({district,danger:0,own:[{troops:100}],visible:[],candidates:[{posture:'attack',axis:0,depth:8,score:50-district,travelCost:4},{posture:'probe',axis:2,depth:7,score:49-district,travelCost:3}]}))})
test('library coordinates one main effort, checks rear threat and never spends without a selector key',async()=>{
 const s=situation();assert.equal(staffTacticPlan(s).plans.filter(p=>p.posture==='attack').length,1)
 s.sectors[1].danger=20;s.sectors[1].candidates.push({posture:'support',axis:4,depth:4,score:20,travelCost:2});assert.equal(staffTacticPlan(s).plans[1].posture,'support')
 const r=await selectStaffPlan({env:{},situation:s,fetcher:()=>{throw new Error('Must not call provider')}});assert.equal(r.ai.estimatedUsd,0);assert.equal(r.ai.configured,false)
})
test('Jev selects exact engine candidates, cannot invent coordinates, shares budget and fails closed to local plans',async()=>{
 const f=await matureAccount();try{
  const env={DB:f.DB,TYPESAFE_API_KEY:'secret-fixture'},s=situation();let calls=0
  const r=await selectStaffPlan({env,situation:s,now:10000,fetcher:async(url:any,init:any)=>{calls++;assert.equal(url,'https://api.typesafe.ai/v1/systemone');const body=JSON.parse(init.body);assert.equal(body.model,'jev-1.13.0');assert.equal(body.questions.district_0.type,'choice');return Response.json({usage:{input_tokens:200,output_tokens:0},answers:{district_0:{type:'choice',choice:'p1',confidence:.95},district_1:{type:'choice',choice:'p1',confidence:.95}}})}})
  assert.equal(r.plans[0].axis,2);assert.equal(r.ai.estimatedUsd,.000009);assert.doesNotMatch(JSON.stringify(r),/secret-fixture/)
  const mixed=await selectStaffPlan({env,situation:s,now:10500,fetcher:async()=>Response.json({usage:{input_tokens:200},answers:{district_0:{type:'choice',choice:'p1',confidence:.27},district_1:{type:'choice',choice:'p1',confidence:.95}}})});assert.equal(mixed.ai.tier,'selector');assert.equal(mixed.ai.uncertainDistricts,1);assert.deepEqual(mixed.plans.map((p:any)=>p.district),[1])
  const next=await selectStaffPlan({env,situation:s,now:10600,fetcher:async()=>Response.json({usage:{input_tokens:200},answers:{district_0:{type:'choice',choice:'p1',confidence:.95},district_1:{type:'choice',choice:'p1',confidence:.95}}})});assert.equal(next.ai.tier,'selector');assert.equal(next.plans.length,2)
  const bad=await selectStaffPlan({env,situation:s,now:11000,fetcher:async()=>Response.json({answers:{district_0:{type:'choice',choice:'p99',confidence:1}}})});assert.equal(bad.ai.tier,'local');assert.deepEqual(bad.plans,[]);assert.equal(calls,1);assert.equal(f.sqlite.prepare('SELECT reserved FROM ai_daily_budget').get().reserved,0)
 }finally{f.sqlite.close()}
})
