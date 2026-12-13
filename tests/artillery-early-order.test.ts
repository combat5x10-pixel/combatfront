import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {enemyDefaults} from '../src/core/enemy-ai'
import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade} from '../src/game/brigade/model'
import {emptyBriefing} from '../src/game/brigade/briefing'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {canSideObserveCell,updateGameState} from '../src/core/mechanics/mechanic1/update'
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'
import {handleEnemyAdvisor,defaultEnemySettings} from '../server/enemy-advisor.mjs'
import {directArtilleryEarlyMove} from '../shared/commander-settings.mjs'
import type {Projectile} from '../src/core/mechanics/mechanic1/game-types'
const directive='Для всех РО: артиллерия должна менять позицию при замеченном выстреле в её сторону, не ждать следующего попадания.'
function scenario(enabled=1){
 const profile=emptyBriefing();profile.group.artilleryEarlyMove=enabled
 const s=createBrigade({count:9,seed:68,difficulty:'exam',officers:'ai',briefings:{blue:profile}}),sec=s.sectors[4],g=sec.game,gun=g.blueArt
 const shell:Projectile={id:'hostile-shell',side:'red',x:gun.x,y:gun.y-1,tx:gun.x,ty:gun.y,targetType:'artillery',arrived:false,damage:3}
 g.projectiles.push(shell);g.time=.1
 return {s,sec,g,gun,shell}
}
function detect(restore=false,enabled=1){
 const {s,sec,g,gun,shell}=scenario(enabled),hp=gun.hp
 assert.ok(canSideObserveCell(g,'blue',shell.x,shell.y))
 tickBattalion(s,4,'blue')
 if(restore)(sec as any).bots.blue=createBotCtx('exam',JSON.parse(JSON.stringify((sec as any).bots.blue)))
 shell.y+=.1;g.time=.15;tickBattalion(s,4,'blue')
 g.time=.8;const actions=tickBattalion(s,4,'blue')
 assert.equal(gun.hp,hp,'escape must precede any damage')
 return {actions,context:(sec as any).bots.blue}
}
test('a visible incoming trajectory triggers a real artillery move before damage, including after restore',()=>{
 const normal=detect(),restored=detect(true)
 assert.equal(normal.actions[0]?.type,'art_move');assert.deepEqual(restored.actions,normal.actions)
 assert.equal(detect(false,0).actions.some(a=>a.type==='art_move'),false)
})
test('incoming warning uses only visible positions, never the private target or future damage',()=>{
 const {s,g,shell,gun}=scenario()
 Object.defineProperties(shell,{tx:{get(){throw Error('private target')}},ty:{get(){throw Error('private target')}},damage:{get(){throw Error('private damage')}}})
 tickBattalion(s,4,'blue');shell.y+=.1;g.time=.15;tickBattalion(s,4,'blue');g.time=.8
 assert.equal(tickBattalion(s,4,'blue')[0]?.type,'art_move');assert.equal(gun.hp,9)
 const hidden=scenario();hidden.shell.x=9;hidden.shell.y=0
 assert.equal(canSideObserveCell(hidden.g,'blue',9,0),false)
 tickBattalion(hidden.s,4,'blue');hidden.shell.y+=.1;hidden.g.time=.15;tickBattalion(hidden.s,4,'blue');hidden.g.time=.8
 assert.equal(tickBattalion(hidden.s,4,'blue').some(a=>a.type==='art_move'),false)
 const away=scenario();tickBattalion(away.s,4,'blue');away.shell.y-=.1;away.g.time=.15;tickBattalion(away.s,4,'blue');away.g.time=.8
 assert.equal(tickBattalion(away.s,4,'blue').some(a=>a.type==='art_move'),false)
})
test('one visible shell does not trigger repeated moves or bypass the shared order clock',()=>{
 const {s,g,shell,gun}=scenario();tickBattalion(s,4,'blue');shell.y+=.1;g.time=.15;tickBattalion(s,4,'blue')
 assert.equal(gun.moving,false);g.time=.8;assert.equal(tickBattalion(s,4,'blue')[0]?.type,'art_move')
 assert.deepEqual(tickBattalion(s,4,'blue'),[])
 let limit=500;while((gun.moving||gun.redeployTimer>0)&&limit-->0){updateGameState(g,.05,{baseRegeneration:false});tickBattalion(s,4,'blue')}
 assert.ok(limit>0);g.time+=1;assert.equal(tickBattalion(s,4,'blue').some(a=>a.type==='art_move'),false)
})
const dbFor=(profile:any,table:string)=>{const writes:any[]=[];return {writes,prepare(sql:string){let args:any[]=[];return{bind(...a:any[]){args=a;return this},async first(){return sql.includes(table)?{payload:JSON.stringify(profile),version:3}:null},async all(){return{results:[]}},async run(){writes.push({sql,args});return{meta:{changes:1}}}}}}}
test('the screenshot directive is recorded locally for all friendly districts without calling dialogue',async()=>{
 const p=emptyBriefing();p.group.artilleryEarlyMove=0;p.personal={'0':{artilleryEarlyMove:0},'8':{artilleryEarlyMove:0}}
 const db=dbFor(p,'brigade_briefings');let prompt='',schema:any
 const r=await handleBrigadeAdvisor({request:new Request('https://game.test/api/brigade/advisor',{method:'POST'}),env:{DB:db,OPENAI_API_KEY:'test'},uid:'test-user',code:'advisor',url:new URL('https://game.test/api/brigade/advisor'),now:100000,context:[],body:{thread:'group',text:directive,history:[],version:3},fetcher:async(_:any,init:any)=>{const body=JSON.parse(init.body);prompt=body.input[0].content;schema=body.text.format.schema;return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Север',text:'Рассматриваю ваш приказ.',cells:[]}],orders:[]})}]}]})}})
 assert.equal(r.profile.group.artilleryEarlyMove,1);assert.equal(r.profile.personal['0'].artilleryEarlyMove,undefined);assert.equal(r.profile.personal['8'].artilleryEarlyMove,undefined)
 assert.equal(r.version,4);assert.match(r.accepted.join(' '),/уход артиллерии до попадания/);assert.equal(r.ai.tier,'local');assert.equal(schema,undefined);assert.equal(prompt,'')
 const saved=JSON.parse(db.writes.find(w=>w.sql.startsWith('UPDATE brigade_briefings')).args[0])
 const s=createBrigade({count:9,seed:68,difficulty:'exam',officers:'ai',briefings:{blue:saved}});for(let i=0;i<9;i++){s.sectors[i].game.time=1;tickBattalion(s,i,'blue');assert.equal((s.sectors[i] as any).bots.blue.tuning.artilleryEarlyMove,1)}
})
test('free discussion retains early-artillery schema and context without applying a hypothetical order',async()=>{
 const db=dbFor(emptyBriefing(),'brigade_briefings');let prompt='',schema:any,calls=0
 const r=await handleBrigadeAdvisor({request:new Request('https://game.test/api/brigade/advisor',{method:'POST'}),env:{DB:db,OPENAI_API_KEY:'test'},uid:'test-user',code:'advisor',url:new URL('https://game.test/api/brigade/advisor'),now:100000,context:[],body:{thread:'group',text:'Только обсудим, не меняй настройки. '+directive,history:[],version:3},fetcher:async(_:any,init:any)=>{calls++;const body=JSON.parse(init.body);prompt=body.input[0].content;schema=body.text.format.schema;return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Север',text:'Обсудим условия ухода.',cells:[]}],orders:[]})}]}]})}})
 assert.equal(calls,1);assert.equal(r.version,3);assert.deepEqual(r.accepted,[]);assert.ok(schema.properties.orders.items.properties.artilleryEarlyMove)
 assert.match(prompt,/Ранний уход артиллерии поддерживается/)
 assert.equal(db.writes.some(w=>w.sql.startsWith('UPDATE brigade_briefings')),false)
})
test('enemy directive is executable too, while explicit discussion makes no settings writes',async()=>{
 for(const discussion of [false,true]){
  const p=defaultEnemySettings();p.levels.brigade.exam.staff.artilleryEarlyMove=0;p.levels.brigade.exam.officers={'0':{artilleryEarlyMove:0}}
  const db=dbFor(p,'enemy_profiles'),body={mode:'brigade',difficulty:'exam',officer:-1,text:discussion?'Только обсудим, не меняй настройки. '+directive:directive,history:[],version:3}
  const r=await handleEnemyAdvisor({request:new Request('https://game.test/api/brigade/enemy-chat',{method:'POST'}),env:{DB:db,OPENAI_API_KEY:'test'},uid:'test-user',code:'enemy-chat',now:100000,body,fetcher:async()=>Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Маршал',text:'Рассматриваю приказ.'}],changes:[]})}]}]})})
  assert.equal(r.profile.levels.brigade.exam.staff.artilleryEarlyMove,discussion?0:1)
  assert.equal(r.profile.levels.brigade.exam.officers['0'].artilleryEarlyMove,discussion?0:undefined)
  assert.equal(db.writes.some(w=>w.sql.startsWith('UPDATE enemy_profiles')), !discussion)
 }
 assert.equal(directArtilleryEarlyMove('Артиллерия, менять позиции только после попадания'),0)
 assert.equal(directArtilleryEarlyMove('Артиллерия должна уходить до попадания'),1)
 assert.equal(directArtilleryEarlyMove('Что если артиллерия будет уходить до попадания?'),null)
 assert.equal(directArtilleryEarlyMove('Менять карту до попадания'),null)
})

test('a visible observer exposing the gun causes early movement, without reading the enemy visibility flag',()=>{
 const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',72)}),gun=g.blueArt,bot=createBotCtx('exam')
 const observer={id:'observed-spotter',side:'red' as const,x:gun.x,y:gun.y-3,troops:30,level:2,range:2,size:2,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false}
 g.outposts.push(observer)
 assert.ok(canSideObserveCell(g,'blue',observer.x,observer.y))
 Object.defineProperty(gun,'visible',{get(){throw Error('private enemy visibility')}})
 g.time=.8;assert.equal(updateBot(g,bot,{side:'blue',ordersFirst:true,tuning:enemyDefaults('exam')})[0]?.type,'art_move')
 assert.equal(gun.hp,9)
})
