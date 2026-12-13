import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {operationTemplate,directOperationOrders} from '../shared/operations.mjs'
import {applyAdvisorOrders,handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'
import {validBriefingProfile,restoreExecutableBriefing} from '../server/brigade.mjs'
import {emptyBriefing} from '../src/game/brigade/briefing'
import {createBrigade,tickBrigade} from '../src/game/brigade/model'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {operationProgress,operationAction,operationArtillery,emergencyScreenAction} from '../src/game/brigade/operations'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {armyStrength} from '../src/core/mechanics/mechanic1/army-strength'
import {buildBrigadeDebrief} from '../src/game/brigade/debrief'
import {memoryEpisode} from '../server/commander-memory.mjs'
const context=JSON.parse(readFileSync('server/advisor-context.json','utf8'))
const command='Занять 80% квадратов 10-11 рядов каждого района обороны отрядами по 7-10-15 бойцов. Это приказ!'
const profile=()=>applyAdvisorOrders(emptyBriefing(),directOperationOrders(command,'group',emptyBriefing()),'group',context,1).profile
const state=(count:3|5|7|9=9)=>createBrigade({count,seed:1006693891,difficulty:'exam',officers:'ai',briefings:{blue:profile()}})
const noEnemy=(count:number)=>new Set(Array.from({length:count},(_,i)=>`red:${i}`))
function advance(s:ReturnType<typeof state>,seconds:number){for(let i=0;i<seconds*10&&!s.winner;i++)tickBrigade(s,.1,noEnemy(s.config.count),[])}
test('exact spoken command persists a genuine multi-cell operation for nine independent battalions',()=>{
 const p=profile();assert.equal(Object.keys(p.operations).length,9);assert.equal(validBriefingProfile(p),true);const duplicate=structuredClone(p);duplicate.operations[0].cells=[{col:1,row:9},{col:1,row:9}];assert.equal(validBriefingProfile(duplicate),false)
 for(const op of Object.values(p.operations) as any[]){assert.deepEqual(op.rows,[9,10]);assert.equal(op.coveragePercent,80);assert.equal(op.squadMin,7);assert.equal(op.squadMax,15)}
 const s=state();for(const sec of s.sectors){const progress=operationProgress(sec,'blue')!;assert.equal(progress.requested,16);assert.ok(progress.cells.every(c=>[9,10].includes(c.row)));assert.ok(progress.cells.length>3)}
})
test('with enough troops the actual simulation occupies all sixteen reachable cells and records execution',()=>{
 const s=state();for(const sec of s.sectors)sec.game.blueBases.forEach(b=>b.troops=40)
 advance(s,100)
 for(const [i,sec] of s.sectors.entries()){
  const p=operationProgress(sec,'blue')!;assert.equal(p.occupied,p.reachable,`РО ${i+1}: ${JSON.stringify(p)}`);assert.equal(armyStrength(sec.game,'blue').total,160);assert.ok(p.startedAt!==null)
 }
 const d=buildBrigadeDebrief(s.recording!,'blue');assert.equal(d.operationResults?.length,9);assert.ok(d.operationResults!.every(p=>p.timeline.length>=2));assert.ok(d.operationResults![0].reachedAt!==null)
 const episode=memoryEpisode({...d,id:'test-report',count:9,finishedAt:1},'brigade');assert.equal(episode.sides.friendly.staff.operations.length,9)
})
test('a numerical shortfall does not cancel the task or fall back to three rear positions',()=>{
 const s=state(3);advance(s,90)
 for(const sec of s.sectors){const p=operationProgress(sec,'blue')!;assert.ok(p.occupied>=12,JSON.stringify(p));assert.equal(p.requested,16);assert.equal(p.shortage,12);assert.equal(p.phase,'deploy');assert.equal(armyStrength(sec.game,'blue').total,100)}
})
test('speed changes survive persistence and control the friendly action clock independently of difficulty',()=>{
 const p=profile(),orders=directOperationOrders('Принимай решение каждые 0,7 секунды','group',p)
 const next=applyAdvisorOrders(p,orders,'group',context,2).profile;assert.equal(next.group.decisionMs,700)
 const s=createBrigade({count:3,seed:42,difficulty:'basic',officers:'ai',briefings:{blue:next}}),g=s.sectors[0].game
 g.time=.69;assert.deepEqual(tickBattalion(s,0,'blue'),[]);g.time=.7;assert.equal(tickBattalion(s,0,'blue').length,1);g.time=1.39;assert.deepEqual(tickBattalion(s,0,'blue'),[]);g.time=1.4;assert.equal(tickBattalion(s,0,'blue').length,1)
})
test('no-op prose is never accepted as a saved executable doctrine',()=>{
 const p=emptyBriefing(),result=applyAdvisorOrders(p,[{district:-1,kind:'doctrine',reservePercent:null,attackPercent:null,decisionMs:null,summary:'Теперь выполним любую тактику'}],'group',context,1)
 assert.deepEqual(result.accepted,[]);assert.deepEqual(result.profile.group,p.group);assert.deepEqual(result.profile.operations,{})
})
test('hypothetical and negated instructions do not silently overwrite existing orders',()=>{
 for(const text of ['Не занимай 80% квадратов 10-11 рядов','Что если занять 80% квадратов 10-11 рядов?','Только обсудим: занять 80% квадратов 10-11 рядов'])assert.deepEqual(directOperationOrders(text,'group',profile()),[])
})
test('red commanders and shorter fronts receive their own mirrored canonical operation',()=>{
 for(const count of [3,5,7,9] as const){const p=profile(),s=createBrigade({count,seed:42,difficulty:'exam',officers:'ai',briefings:{red:p}});s.sectors.forEach((sec,i)=>{assert.deepEqual(sec.operations!.red!.rows,[10,9]);assert.equal(sec.operations!.red!.id,p.operations[String(i+(9-count)/2)].id)})}
})
test('a player commanding red completes and holds the same plan without autonomous redeployment',()=>{
 const s=createBrigade({count:3,seed:42,difficulty:'exam',officers:'ai',briefings:{red:profile()}})
 s.sectors.forEach(sec=>sec.game.redBases.forEach(b=>b.troops=40))
 const humans=new Set(['blue:0','blue:1','blue:2'])
 for(let i=0;i<1200;i++)tickBrigade(s,.1,humans,[])
 for(const sec of s.sectors){const p=operationProgress(sec,'red')!;assert.equal(p.occupied,p.reachable);assert.ok(sec.game.outposts.filter(o=>o.side==='red').every(o=>[9,10].includes(o.y)));assert.equal(sec.game.columns.filter(c=>c.side==='red').length,0)}
})
test('a breach mobilizes idle flank troops to individual approach cells despite other nearby guards',()=>{
 const s=state(3),sec=s.sectors[1];sec.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)});const g=sec.game;g.time=10;g.blueBases.forEach(b=>b.troops=0)
 const post=(id:string,side:'blue'|'red',x:number,y:number,troops:number)=>({id,side,x,y,troops,level:3,range:3,size:3,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
 g.outposts=[post('guard','blue',1,17,40),post('idle','blue',4,15,35),post('observer','blue',7,14,3),post('raider','red',7,17,9)]
 const before=armyStrength(g,'blue').total,action=emergencyScreenAction(sec,'blue',new Set());assert.ok(action);assert.equal(action!.type,'deploy');assert.equal(armyStrength(g,'blue').total,before);assert.ok(sec.operationProgress!.blue!.interruptions>0)
})
test('ordinary chat commits plans without the former checkbox; the report is linked to the plan',async()=>{
 let saved:any;const db={prepare(sql:string){let args:any[]=[];return {bind(...xs:any[]){args=xs;return this},async all(){return {results:[]}},async first(){if(sql.includes('brigade_briefings'))return {payload:JSON.stringify(emptyBriefing()),version:1};if(sql.includes('brigade_reports'))return {payload:JSON.stringify({id:'TRAIN-example',count:1,title:'Учебный бой',notes:[]}),notes:'[]'};return null},async run(){if(sql.includes('UPDATE brigade_briefings'))saved=JSON.parse(args[0]);return {meta:{changes:1}}}}}}
 const request=new Request('https://game.test/api/brigade/advisor',{method:'POST'})
 const result=await handleBrigadeAdvisor({request,env:{DB:db,OPENAI_API_KEY:'fixture'},uid:'owner',body:{thread:'group',text:command,history:[],version:1,reportId:'TRAIN-example'},code:'advisor',url:new URL(request.url),now:5000,context,fetcher:async()=>Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Верес',text:'Начну развёртывание, нехватку восполню после подхода резерва.',cells:[]}],orders:[]})}]}]})})
 assert.equal(Object.keys(saved.operations).length,9);assert.equal(saved.operations[0].sourceReportId,'TRAIN-example');assert.equal(result.version,2);assert.ok(result.accepted[0].includes('80%'))
})
test('existing archived precise commands are recovered once without a model request, preserving cancellations',async()=>{
 let stored:any;const messages=[{thread:'brigade:0',text:'Отмени план занятия рядов',at:3},{thread:'brigade:group',text:command,at:2}]
 const db={prepare(sql:string){let args:any[]=[];return {bind(...xs:any[]){args=xs;return this},async first(){return stored??{payload:JSON.stringify(emptyBriefing()),version:4}},async all(){return {results:structuredClone(messages)}},async run(){stored={payload:args[0],version:5};return {meta:{changes:1}}}}}}
 const item=await restoreExecutableBriefing(db,'owner',100),p=JSON.parse(item.payload);assert.equal(p.operations[0],undefined);assert.equal(Object.keys(p.operations).length,8);assert.equal(p.executionRevision,2);assert.equal((await restoreExecutableBriefing(db,'owner',101)).version,5)
})
test('after-wave plan changes stage only after actual contact ends; replenishment completes the original target',()=>{
 const s=state(3),sec=s.sectors[1],p=sec.operations!.blue!;p.advanceAfter='first-wave'
 advance(s,80);const initial=operationProgress(sec,'blue')!;assert.equal(initial.phase,'deploy');assert.equal(sec.orders.blue.attack,undefined)
 sec.game.blueBases.forEach(b=>b.troops+=10);advance(s,50);assert.equal(operationProgress(sec,'blue')!.occupied,16)
 const progress=operationProgress(sec,'blue')!;progress.lastContact=sec.game.time;operationAction(sec,'blue',new Set());assert.equal(sec.orders.blue.attack,undefined)
 sec.game.time+=6.1;operationAction(sec,'blue',new Set());assert.equal(progress.phase,'attack');assert.ok(sec.orders.blue.attack);assert.equal(sec.orders.blue.attack!.percent,p.attackPercent)
})
test('artillery orders use the real engine and do not require observed enemy units for a base mission',()=>{
 const s=state(3),sec=s.sectors[1];sec.operations!.blue!.artillery='enemy-base';sec.game.time=10
 const action=operationArtillery(sec,'blue');assert.equal(action?.type,'artillery');assert.equal(sec.game.projectiles.length,1)
 assert.equal(operationArtillery(sec,'blue'),null,'reload applies to the second shot')
 sec.operations!.blue!.artillery='hold';sec.game.time=40;assert.equal(operationArtillery(sec,'blue'),null)
})
test('an unpinned damaged gun relocates before routine formation without consuming an extra command slot',()=>{
 const s=state(3),sec=s.sectors[1];sec.game.blueArt.hp=7;sec.game.time=1
 assert.equal(tickBattalion(s,1,'blue')[0]?.type,'art_move');assert.deepEqual(tickBattalion(s,1,'blue'),[])
})
