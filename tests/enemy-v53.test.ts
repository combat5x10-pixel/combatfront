import test from 'node:test'
import assert from 'node:assert/strict'
import {defaultEnemySettings,normalizeEnemySettings,applyEnemyChanges,handleEnemyAdvisor} from '../server/enemy-advisor.mjs'
import {enemyDefaults,enemyTuning,enemyDecisionSeconds,enemyPlanning} from '../src/core/enemy-ai'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState,canSideObserveCell} from '../src/core/mechanics/mechanic1/update'
import {createBotCtx,updateBot,perimeterAssignments} from '../src/core/mechanics/mechanic1/bot'
import {createBrigade} from '../src/game/brigade/model'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {tickCommander} from '../src/game/brigade/commander-ai'

test('old eight-field profiles inherit tempo and defense without losing personal tuning',()=>{
 const p=defaultEnemySettings()
 for(const mode of ['battalion','brigade'])for(const level of Object.values(p.levels[mode]) as any[])for(const k of ['decisionMs','commanderDecisionMs','tacticalDepth','flankDefense','rearDefense'])delete level.staff[k]
 p.levels.brigade.exam.officers[4]={caution:69}
 const migrated=normalizeEnemySettings(p)
 assert.equal(migrated.levels.brigade.exam.staff.decisionMs,700)
 assert.equal(enemyTuning(migrated,'brigade','exam',4).caution,69)
 assert.equal(enemyTuning(migrated,'battalion','basic').tacticalDepth,1)
})

test('chat speed, reasoning and defense changes are persisted and drive the selected battalion',async()=>{
 const profile=defaultEnemySettings(),writes:any[]=[];let prompt=''
 const db={prepare(sql:string){let args:any[]=[];return{bind(...a:any[]){args=a;return this},async all(){return {results:[]}},async first(){return sql.includes('enemy_profiles')?{payload:JSON.stringify(profile),version:3}:null},async run(){writes.push({sql,args});return{meta:{changes:1}}}}}}
 const selection={mode:'battalion',difficulty:'basic',officer:-1}
 const changes=Object.entries({decisionMs:700,tacticalDepth:4,flankDefense:100,rearDefense:100}).map(([field,value])=>({...selection,field,value}))
 const result=await handleEnemyAdvisor({request:new Request('https://game.test/api/brigade/enemy-chat',{method:'POST'}),env:{DB:db,OPENAI_API_KEY:'test-key'},uid:'test-user',code:'enemy-chat',now:100000,body:{...selection,text:'Раз в 0,7 с, анализ 4 и прикрытие 100',history:[],apply:true,version:3},fetcher:async(_:unknown,init:any)=>{prompt=JSON.parse(init.body).input[0].content;return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Ястреб',text:'Предлагаю быстрый темп и прикрытие.'}],changes})}]}]})}})
 assert.equal(result.version,4);assert.equal(result.accepted.length,4);assert.match(result.accepted[0],/0.7 с/)
 assert.match(prompt,/0,7 секунды = 700 мс/)
 const saved=JSON.parse(writes.find(w=>w.sql.startsWith('UPDATE enemy_profiles')).args[0])
 const tuning=enemyTuning(saved,'battalion','basic');assert.equal(enemyDecisionSeconds(tuning),.7);assert.equal(enemyPlanning(tuning),3)
 const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',53)}),bot=createBotCtx('basic');bot.tuning=tuning
 g.time=.69;assert.deepEqual(updateBot(g,bot),[]);g.time=.7;assert.equal(updateBot(g,bot).length,1);assert.deepEqual(updateBot(g,bot),[])
 assert.equal(saved.levels.battalion.exam.staff.decisionMs,700);assert.equal(saved.levels.brigade.basic.staff.decisionMs,2500)
})

test('all nine enemy officers and the commander have independent configurable clocks',()=>{
 const p=defaultEnemySettings();p.levels.brigade.basic.staff.decisionMs=800;p.levels.brigade.basic.staff.commanderDecisionMs=400
 p.levels.brigade.basic.officers[4]={decisionMs:200}
 const s=createBrigade({count:9,seed:53,difficulty:'basic',officers:'ai',enemyProfile:p})
 for(let i=0;i<9;i++){const g=s.sectors[i].game;g.time=.2;const actions=tickBattalion(s,i,'red');assert.equal(actions.length,i===4?1:0);assert.deepEqual(tickBattalion(s,i,'red'),[])}
 for(let i=0;i<9;i++){s.sectors[i].game.time=.8;assert.equal(tickBattalion(s,i,'red').length,1);assert.deepEqual(tickBattalion(s,i,'red'),[])}
 s.time=0;assert.equal(tickCommander(s,'red'),null);s.time=.39;assert.equal(tickCommander(s,'red'),null);s.time=.4;assert.ok(tickCommander(s,'red'));assert.equal(tickCommander(s,'red'),null)
})

test('maximum opening establishes both flank screens and keeps them while attacking',()=>{
 const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',53)}),bot=createBotCtx('exam')
 const targets=perimeterAssignments(g,{tuning:enemyDefaults('exam')})
 assert.equal(targets.length,3);assert.ok(targets.some(p=>p.x<=2));assert.ok(targets.some(p=>p.x>=7));assert.ok(targets.some(p=>p.y<=2))
 for(let i=0;i<300;i++){updateGameState(g,.05,{baseRegeneration:false});updateBot(g,bot)}
 for(const target of targets)assert.ok(g.outposts.some(p=>p.side==='red'&&p.x===target.x&&p.y===target.y&&p.troops>=8),`screen ${target.x},${target.y} remains manned`)
 assert.ok(g.columns.some(p=>p.side==='red'&&p.ty>6)||g.outposts.some(p=>p.side==='red'&&p.y>6),'retains an attacking force')
 assert.deepEqual(perimeterAssignments(g,{tuning:{...enemyDefaults('exam'),flankDefense:0,rearDefense:0}}),[])
})

test('a visible flank raid gets a response before reaching gun contact; hidden units do not influence it',()=>{
 const make=()=>initGameState('blue',{match:createMatchConfig('flat-v1','blue',53)})
 const g=make(),bot=createBotCtx('exam')
 for(let i=0;i<200;i++){updateGameState(g,.05,{baseRegeneration:false});updateBot(g,bot)}
 g.outposts.push({id:'raid',side:'blue',x:0,y:6,troops:45,ready:true,level:3,range:3,size:3,buildDuration:0,buildTimer:0,connected:true,withdrawalLocked:false})
 assert.ok(canSideObserveCell(g,'red',0,6));assert.ok(Math.hypot(g.redArt.x,g.redArt.y-6)>3)
 const before=bot.lastAction;g.time=before+.7;let action=updateBot(g,bot)
 assert.ok(bot.rearThreat);for(let i=0;i<2&&!action.length;i++){g.time+=.7;action=updateBot(g,bot)}
 assert.ok(action.length>0);assert.ok(action[0].type==='artillery'||action[0].type==='deploy'&&Number(action[0].payload.toX)<=2)
 const a=make(),b=make();b.outposts.push({id:'hidden',side:'blue',x:9,y:16,troops:999,ready:true,level:3,range:3,size:3,buildDuration:0,buildTimer:0,connected:true,withdrawalLocked:false})
 assert.equal(canSideObserveCell(b,'red',9,16),false);a.time=b.time=.7;assert.deepEqual(updateBot(a,createBotCtx('exam')),updateBot(b,createBotCtx('exam')))
})

test('invalid or wrong-scope speed changes cannot silently affect another enemy',()=>{
 const p=defaultEnemySettings(),selection={mode:'brigade',difficulty:'exam',officer:4}
 for(const changes of [[{...selection,field:'decisionMs',value:0}],[{...selection,field:'decisionMs',value:NaN}],[{...selection,officer:3,field:'decisionMs',value:200}],[{...selection,field:'commanderDecisionMs',value:200}]])assert.throws(()=>applyEnemyChanges(p,changes,selection))
 const next=applyEnemyChanges(p,[{...selection,field:'decisionMs',value:100}],selection).profile
 assert.equal(enemyTuning(next,'brigade','exam',4).decisionMs,100);assert.equal(enemyTuning(next,'brigade','exam',3).decisionMs,700)
})
