import test from 'node:test'
import assert from 'node:assert/strict'
import {applyAdvisorOrders,handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'
import {applyEnemyChanges,defaultEnemySettings,handleEnemyAdvisor} from '../server/enemy-advisor.mjs'
import {validBriefingProfile} from '../server/brigade.mjs'
import {emptyBriefing} from '../src/game/brigade/briefing'
import {createBrigade} from '../src/game/brigade/model'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {doctrineFields} from '../shared/commander-settings.mjs'

const settings={decisionMs:700,tacticalDepth:4,flankDefense:100,rearDefense:100,aggression:80,reservePercent:20,concentration:170,flank:90,recon:80,coordination:95,caution:90,artillery:95}
const dbFor=(profile:any,table:string)=>{const writes:any[]=[];return {writes,prepare(sql:string){let args:any[]=[];return {bind(...a:any[]){args=a;return this},async first(){return sql.includes(table)?{payload:JSON.stringify(profile),version:3}:null},async all(){return {results:[]}},async run(){writes.push({sql,args});return {meta:{changes:1}}}}}}}
const response=(data:any)=>async()=>Response.json({output:[{content:[{type:'output_text',text:JSON.stringify(data)}]}]})

test('all friendly tactical settings survive storage and govern the intended battalion after learning',()=>{
 const p=emptyBriefing();p.personal={'0':{caution:10,tacticalDepth:1},'1':{recon:20}}
 const result=applyAdvisorOrders(p,[{district:-1,kind:'doctrine',...settings,commanderDecisionMs:500}],'group',[],100)
 assert.equal(validBriefingProfile(result.profile),true)
 assert.equal(result.profile.personal['0'].caution,undefined)
 assert.equal(result.profile.personal['1'].recon,undefined)
 const s=createBrigade({count:9,seed:68,difficulty:'basic',officers:'ai',briefings:{blue:JSON.parse(JSON.stringify(result.profile))}})
 s.sectors[0].game.time=1;tickBattalion(s,0,'blue')
 const actual=(s.sectors[0] as any).bots.blue.tuning
 for(const [key,value] of Object.entries(settings))assert.equal(actual[key],value,key)
 assert.equal(actual.commanderDecisionMs,500)
 const again=applyAdvisorOrders(result.profile,[{district:-1,kind:'doctrine',...settings,commanderDecisionMs:500}],'group',[],101)
 assert.deepEqual(again.accepted,[])
})
test('friendly delegation preserves plans, isolates personal settings, and supports inheritance and identity',()=>{
 const p=emptyBriefing();p.personal={'0':{caution:20},'1':{caution:30}}
 const changed=applyAdvisorOrders(p,[{district:0,kind:'doctrine',caution:90}],'0',[],100).profile
 assert.equal(changed.personal['1'].caution,30)
 assert.throws(()=>applyAdvisorOrders(p,[{district:1,kind:'doctrine',caution:90}],'0',[],100))
 assert.throws(()=>applyAdvisorOrders(p,[{district:0,kind:'doctrine',tacticalDepth:5}],'0',[],100))
 assert.throws(()=>applyAdvisorOrders(p,[{district:0,kind:'doctrine',commanderDecisionMs:500}],'0',[],100))
 const inherited=applyAdvisorOrders(changed,[{district:0,kind:'inherit'}],'0',[],101).profile
 assert.equal(inherited.personal['0'],undefined)
 const named=applyAdvisorOrders(inherited,[{district:0,kind:'identity',officerName:'Альфа',avatarId:2}],'0',[],102).profile
 assert.deepEqual(named.officers['0'],{name:'Альфа',avatar:2})
 assert.equal(validBriefingProfile(named),true)
})
test('mixed exact speed and delegated tactics are not lost when direct parser merges the model order',async()=>{
 const p=emptyBriefing(),db=dbFor(p,'brigade_briefings');let schema:any
 const result=await handleBrigadeAdvisor({request:new Request('https://game.test/api/brigade/advisor',{method:'POST'}),env:{DB:db,OPENAI_API_KEY:'test'},uid:'test-user',code:'advisor',url:new URL('https://game.test/api/brigade/advisor'),now:100000,context:[],body:{thread:'group',text:'Всем принимай решение каждые 0,7 секунды, резерв 40%, атака 75%, анализ 4, осторожность 90',history:[],version:3},fetcher:async(_:any,init:any)=>{schema=JSON.parse(init.body).text.format.schema;return response({replies:[{officer:'Верес',text:'Предлагаю быстрый темп и внимательный анализ.',cells:[]}],orders:[{district:-1,kind:'doctrine',decisionMs:700,tacticalDepth:4,caution:90,reservePercent:40},{district:-1,kind:'doctrine',attackPercent:75}]})()}})
 assert.equal(result.profile.group.reservePercent,40);assert.equal(result.profile.group.attackPercent,75);assert.equal(result.profile.group.decisionMs,700);assert.equal(result.profile.group.tacticalDepth,4);assert.equal(result.profile.group.caution,90)
 for(const field of Object.keys(doctrineFields))assert.ok(schema.properties.orders.items.properties[field],field)
})
test('enemy staff delegation reaches personal overrides, reset/inherit work, and no-op does not claim change',()=>{
 const p=defaultEnemySettings(),selection={mode:'brigade',difficulty:'exam',officer:-1};p.levels.brigade.exam.officers={'0':{caution:10},'1':{recon:20}}
 const r=applyEnemyChanges(p,[{...selection,field:'caution',value:90,all:true}],selection)
 assert.equal(r.profile.levels.brigade.exam.staff.caution,90)
 assert.equal(r.profile.levels.brigade.exam.officers['0'].caution,undefined)
 assert.equal(r.profile.levels.brigade.exam.officers['1'].recon,20)
 assert.deepEqual(applyEnemyChanges(r.profile,[{...selection,field:'caution',value:90,all:true}],selection).accepted,[])
 const inherited=applyEnemyChanges(r.profile,[{...selection,officer:1,action:'inherit'}],selection)
 assert.equal(inherited.profile.levels.brigade.exam.officers['1'],undefined)
 const reset=applyEnemyChanges(r.profile,[{...selection,action:'reset',all:true}],selection)
 assert.deepEqual(reset.profile.levels.brigade.exam,defaultEnemySettings().levels.brigade.exam)
 assert.deepEqual(reset.profile.levels.battalion,p.levels.battalion)
})
test('ordinary enemy message applies settings while explicit discussion suppresses model-proposed writes',async()=>{
 for(const discussion of [false,true]){
  const p=defaultEnemySettings(),db=dbFor(p,'enemy_profiles'),selection={mode:'brigade',difficulty:'exam',officer:-1}
  const r=await handleEnemyAdvisor({request:new Request('https://game.test/api/brigade/enemy-chat',{method:'POST'}),env:{DB:db,OPENAI_API_KEY:'test'},uid:'test-user',code:'enemy-chat',now:100000,body:{...selection,text:discussion?'Только обсудим, не меняй настройки':'Всем осторожность 90',history:[],version:3},fetcher:response({replies:[{officer:'Маршал',text:'Оцениваю сохранение сил.'}],changes:[{...selection,field:'caution',value:90,all:true}]})})
  assert.equal(r.profile.levels.brigade.exam.staff.caution,discussion?80:90)
  assert.equal(r.accepted.length,discussion?0:1)
  assert.equal(db.writes.some(w=>w.sql.startsWith('UPDATE enemy_profiles')), !discussion)
 }
})
