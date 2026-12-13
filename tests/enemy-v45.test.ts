import test from 'node:test'
import assert from 'node:assert/strict'
import {defaultEnemySettings,validEnemySettings,applyEnemyChanges,handleEnemyAdvisor} from '../server/enemy-advisor.mjs'
import {defaultEnemyProfile,enemyTuning,trainingOpponentTuning} from '../src/core/enemy-ai'
import {worldViewBounds,projectWorld,unprojectWorld,tacticalToWorld,rearAnchor,routeAlongRoads,WORLD_DEPTH,WORLD_LENGTH} from '../src/game/brigade/world'
import {createBrigade,tickBrigade,applyBrigadeCommand} from '../src/game/brigade/model'
import {brigadeTurningPoints,recordBrigadeStep,buildBrigadeDebrief} from '../src/game/brigade/debrief'
const selection={mode:'brigade',difficulty:'exam',officer:4}
test('enemy personal tuning overrides one selected level without changing other officers or modes',()=>{
 const p=defaultEnemySettings(),change={...selection,field:'reservePercent',value:45},next=applyEnemyChanges(p,[change],selection).profile
 assert.equal(enemyTuning(next,'brigade','exam',4).reservePercent,45);assert.equal(enemyTuning(next,'brigade','exam',3).reservePercent,30);assert.equal(enemyTuning(next,'battalion','exam').reservePercent,30);assert.equal(enemyTuning(next,'brigade','basic',4).reservePercent,20);assert.equal(p.levels.brigade.exam.officers[4],undefined)
 assert.throws(()=>applyEnemyChanges(p,[{...change,officer:3}],selection),/выбранному/)
 assert.throws(()=>applyEnemyChanges(p,[{...change,value:99}],selection),/диапазону/)
 assert.throws(()=>applyEnemyChanges(p,[{...change,field:'actionInterval'}],selection),/диапазону/)
})
test('enemy settings reject out-of-range, foreign fields and malformed whole profiles',()=>{
 const p=defaultEnemySettings();assert.ok(validEnemySettings(p));assert.deepEqual(p,defaultEnemyProfile());p.levels.brigade.exam.staff.reservePercent=0;assert.equal(validEnemySettings(p),false)
 const extra=defaultEnemySettings();extra.history=[];assert.equal(validEnemySettings(extra),false)
 const unknown=defaultEnemySettings();unknown.levels.brigade.exam.notes='chat';assert.equal(validEnemySettings(unknown),false)
 const q=defaultEnemySettings();q.levels.battalion.exam.officers['0']={caution:70};assert.equal(validEnemySettings(q),false)
})
function db(){const writes:any[]=[];return {writes,prepare(sql:string){let args:any[]=[];return {bind(...a:any[]){args=a;return this},async all(){return {results:[]}},async first(){return {version:2,payload:JSON.stringify(defaultEnemySettings())}},async run(){writes.push({sql,args});return {meta:{changes:1}}}}}}}
test('enemy dialogue preserves its completed answer when a suggested setting is invalid',async()=>{
 const database=db(),request=new Request('https://game.test/api/brigade/enemy-chat',{method:'POST'})
 const r=await handleEnemyAdvisor({request,env:{DB:database,OPENAI_API_KEY:'test'},uid:'player-A',body:{...selection,version:2,text:'Ускорь решения',history:[],apply:true},code:'enemy-chat',now:5000,fetcher:async()=>Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Кремень',text:'Предлагаю быстрее реагировать на обход.'}],changes:[{...selection,field:'decisionMs',value:-1}]})}]}]})})
 assert.equal(r.replies[0].text,'Предлагаю быстрее реагировать на обход.');assert.deepEqual(r.accepted,[]);assert.ok(r.rejected.length);assert.ok(!database.writes.some(v=>v.sql.includes('enemy_profiles')))
})
test('enemy discussion never saves model-suggested settings; calls are owner scoped',async()=>{
 const database=db();const request=new Request('https://game.test/api/brigade/enemy-chat',{method:'POST'})
 const r=await handleEnemyAdvisor({request,env:{DB:database,OPENAI_API_KEY:'fake'},uid:'player-A',body:{...selection,version:2,text:'Почему ты держишь резерв?',history:[],apply:false},code:'enemy-chat',now:5000,fetcher:async()=>Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Кремень',text:'Чтобы прикрывать тыл.'}],changes:[{...selection,field:'reservePercent',value:45}]})}]}]})})
 assert.deepEqual(r.accepted,[]);assert.equal(r.version,2);assert.ok(!database.writes.some(v=>v.sql.includes('enemy_profiles')))
})
for(const count of [3,5,7,9])test(`${count} map preserves metric scale, positions and reachable rear routes`,()=>{
 const b=worldViewBounds(count);assert.ok(Math.abs(b.width*WORLD_DEPTH-b.height*WORLD_LENGTH)<1e-9)
 const a=projectWorld(tacticalToWorld(0,4,10,count),count,900,900),x=projectWorld(tacticalToWorld(0,4,11,count),count,900,900),y=projectWorld(tacticalToWorld(0,5,10,count),count,900,900)
 assert.ok(Math.abs(Math.abs(x.x-a.x)-Math.abs(y.y-a.y))<1e-7)
 for(const side of ['blue','red']as const)for(let i=0;i<count;i++){
  const p=rearAnchor(i,count,side,2);assert.ok(p.x>=b.x&&p.x<=b.x+b.width&&p.y>=b.y&&p.y<=b.y+b.height)
  const q=unprojectWorld(projectWorld(p,count,400,780,side),count,400,780,side);assert.ok(Math.hypot(q.x-p.x,q.y-p.y)<1e-10)
  for(let j=0;j<count;j++){const route=routeAlongRoads({kind:'rear',index:i,side},{kind:'district',index:j,side},count,2);assert.ok(route.length>1,`${side} ${i} -> ${j}`);assert.ok(route.every(v=>v.x>=b.x-1e-7&&v.x<=b.x+b.width+1e-7&&v.y>=b.y-1e-7&&v.y<=b.y+b.height+1e-7))}
 }
})
test('AAR prioritizes the decisive sector and uses casualty counters instead of vanished troop counts',()=>{
 const s=createBrigade({count:3,seed:42,difficulty:'exam',officers:'ai'});s.time=10;recordBrigadeStep(s)
 s.sectors[0].game.blueBases.forEach(b=>b.troops=0);s.time=30;recordBrigadeStep(s)
 s.sectors[1].game.stats.casualties.blue=40;s.sectors[1].game.blueArt.hp=0;s.sectors[1].game.blueArt.neutralizedBy='capture';s.winner='red';s.lostSectors=[1];s.time=35;recordBrigadeStep(s)
 const points=brigadeTurningPoints(s.recording!,'blue');assert.equal(points[0].id,'chain-1');assert.ok(!points.some(p=>p.id==='exchange-0'));assert.ok(points.some(p=>p.id==='exchange-1'));const report=buildBrigadeDebrief(s.recording!,'blue');assert.match(report.conclusion,/РО-05/);assert.ok(report.brigadeRecommendations?.length);assert.ok(report.battalionRecommendations?.length)
})

test('maximum staff counters the formerly winning 87-second central reserve rush',()=>{
 const s=createBrigade({count:9,seed:42,difficulty:'exam',officers:'ai'})
 const send=(command:any)=>assert.equal(applyBrigadeCommand(s,{side:'blue',sector:-1},command),null)
 send({type:'reinforce',from:4,to:4,amount:500});let first=false,second=false
 for(let step=0;step<1500&&!s.winner;step++){
  const attack=()=>send({type:'order',sector:4,kind:'attack',from:{col:5,row:16},to:{col:5,row:1},percent:75,shape:'line'})
  if(!first&&s.time>=3){attack();first=true}if(!second&&s.time>=25){attack();second=true}tickBrigade(s,.1)
 }
 assert.equal(s.winner,'red');assert.ok(s.sectors[4].game.redArt.hp>0)
 const times=s.recording!.events.filter(e=>e.side==='red'&&e.actor==='brigade'&&e.kind==='command').map(e=>e.seconds)
 for(let i=1;i<times.length;i++)assert.ok(times[i]-times[i-1]>=.99)
 assert.ok(s.recording!.events.some(e=>e.side==='red'&&e.actor==='brigade'&&e.action==='attack'&&e.sector!==4))
})

test('ordinary training reads the separate battalion settings for its level and never adopts a selected roster officer',()=>{
 const profile=defaultEnemyProfile()
 profile.levels.battalion.basic.staff.reservePercent=14
 profile.levels.brigade.basic.staff.reservePercent=46
 profile.academy={selected:'enemy:0',trainingAuthority:'all',tacticalPlans:[{commander:'brigadier-ai',mode:'battalion',status:'assigned'}]} as any
 const tuning=trainingOpponentTuning(profile,'basic')
 assert.equal(tuning.reservePercent,14)
 assert.equal(tuning.tacticalPlans,undefined)
 assert.equal(tuning.academySkills,undefined)
 assert.equal(profile.levels.brigade.basic.staff.reservePercent,46)
 assert.notEqual(trainingOpponentTuning(profile,'exam').reservePercent,14)
})
