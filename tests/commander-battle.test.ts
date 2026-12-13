import test from 'node:test'
import assert from 'node:assert/strict'
import {readCommanderBattles,commanderBattleStatus} from '../server/commander-battle.mjs'
import {handleEnemyAdvisor} from '../server/enemy-advisor.mjs'
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'
import presets from '../src/core/enemy-presets.json'
const names=['Верес','Сокол','Лис','Буря','Кедр','Орион','Гранит','Вектор','Север']
function season(){return {id:'season',status:'running',results:[],completed:3,checkpoint:{fixture:{index:3,blue:'friendly:3',red:'enemy:7'},game:{phase:'playing',time:2092,tick:41840,blueBases:[{x:0,y:0,troops:40}],redBases:[{x:9,y:19,troops:30}],outposts:[{side:'red',x:4,y:8,troops:10}],columns:[],battleBudget:{used:{blue:200,red:300}}}}}}
function database(state:any){const calls:any[]=[];return {calls,prepare(sql:string){return {bind(...args:any[]){calls.push({sql,args});return this},async first(){return sql.includes('academy_accounts')?{payload:JSON.stringify(state),version:7}:null},async all(){return {results:[]}},async run(){return {meta:{changes:1}}}}}}}
const question='Алё, связь, Тайфун! Ты сейчас в чемпионате красными играешь?!?'
test('enemy identity resolves despite chat mode/difficulty, with bounded own-side data',async()=>{
 const db=database({tournaments:[season()]});const live=await readCommanderBattles(db,'owner','enemy',7,presets.officers,1)
 assert.equal(live.battles[0].side,'red');assert.equal(live.battles[0].reinforcementsRemaining,0);assert.equal(live.battles[0].ownTroops,40)
 assert.ok(!('ownUnits' in live.battles[0]));assert.ok(!JSON.stringify(live).includes('"x":'));assert.deepEqual(db.calls[0].args,['owner'])
 const answer=commanderBattleStatus(question,live);assert.equal(answer[0].officer,'Тайфун');assert.match(answer[0].text,/за красных/);assert.match(answer[0].text,/34:52/)
})
test('both full rosters resolve named combatants, not just the first entry',async()=>{
 for(const [faction,list,text,name] of [['enemy',presets.officers,question,'Тайфун'],['friendly',names,'Буря, у тебя сейчас идёт бой в чемпионате?','Буря']] as const){
  const live=await readCommanderBattles(database({tournaments:[season()]}),'owner',faction,null,list,1);assert.equal(live.battles.length,1);assert.equal(commanderBattleStatus(text,live)[0].officer,name)
 }
})
test('color comes from fixture, not permanent faction',async()=>{const s=season();s.checkpoint.fixture.blue='enemy:7';s.checkpoint.fixture.red='friendly:3';const live=await readCommanderBattles(database({tournaments:[s]}),'o','enemy',7,presets.officers,1);assert.match(commanderBattleStatus(question,live)[0].text,/за синих/)})
test('finished, stale and archived matches do not masquerade as active',async()=>{
 for(const modify of [(s:any)=>s.status='done',(s:any)=>s.checkpoint.game.phase='ended',(s:any)=>s.completed++]){const s=season();modify(s);const live=await readCommanderBattles(database({tournaments:[s]}),'o','enemy',7,presets.officers,1);assert.equal(live.battles.length,0)}
})
test('read failures remain unknown, not headquarters or a fabricated absence',async()=>{const live=await readCommanderBattles({prepare(){throw Error('offline')}},'o','enemy',7,presets.officers,1);assert.equal(live.available,false);assert.match(commanderBattleStatus(question,live)[0].text,/не могу получить/);assert.equal(commanderBattleStatus('Сейчас атакуй и измени настройки боя',live),null)})
test('new reads see changed state; model history and forged client status cannot override',async()=>{
 const state={tournaments:[season()]},db=database(state);const first=await readCommanderBattles(db,'o','enemy',7,presets.officers,1);state.tournaments[0].checkpoint.game.time=2200;const next=await readCommanderBattles(db,'o','enemy',7,presets.officers,2);assert.notEqual(first.battles[0].seconds,next.battles[0].seconds)
})
test('enemy and friendly real handlers answer screenshot questions without a model call',async()=>{
 const request=new Request('https://game.test/api/brigade/enemy-chat',{method:'POST'}),env={DB:database({tournaments:[season()]}),OPENAI_API_KEY:'test'};const fetcher=async()=>{throw Error('status must not call model')}
 const enemy=await handleEnemyAdvisor({request,env,uid:'owner',body:{mode:'brigade',difficulty:'exam',officer:7,version:0,text:question,history:[{role:'assistant',text:'Я в штабе'}]},code:'enemy-chat',now:1,fetcher});assert.match(enemy.replies[0].text,/за красных/)
 const friendly=await handleBrigadeAdvisor({request,env,uid:'owner',body:{thread:'3',version:0,text:'Это у тебя сейчас идёт бой в чемпионате?',history:[]},code:'advisor',url:new URL(request.url),now:1,context:[],fetcher});assert.match(friendly.replies[0].text,/за синих/)
})
test('ordinary tactical dialogue receives fresh engine context and misinformation boundaries',async()=>{
 let prompt='';const request=new Request('https://game.test/api/brigade/enemy-chat',{method:'POST'})
 await handleEnemyAdvisor({request,env:{DB:database({tournaments:[season()]}),OPENAI_API_KEY:'test'},uid:'owner',body:{mode:'brigade',difficulty:'exam',officer:7,version:0,text:'Почему ты держишь оборону?',history:[]},code:'enemy-chat',now:1,fetcher:async(_url:any,init:any)=>{prompt=JSON.parse(init.body).input[0].content;return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Тайфун',text:'Обсудим обстановку.'}],changes:[]})}]}]})}})
 const context=JSON.parse(prompt.split('Context:\n')[1]);assert.equal(context.liveBattles.battles[0].side,'red');assert.match(prompt,/дезинформация/)
})
test('active player lessons and player championship resolve the same identity',async()=>{
 const s:any=season();delete s.checkpoint;s.playerSessionId='p';const game=season().checkpoint.game
 const run={id:'p',mode:'championship',seasonId:s.id,fixtureIndex:3,status:'active',side:'blue',opponent:'enemy:7',runtime:{battle:{game,fixture:{blue:'player',red:'enemy:7'}}}}
 assert.equal((await readCommanderBattles(database({tournaments:[s],playerGames:[run]}),'o','enemy',7,presets.officers,1)).battles.length,1)
 const lesson={...run,mode:'lesson',runtime:{scenario:{game}}};assert.equal((await readCommanderBattles(database({playerGames:[lesson]}),'o','enemy',7,presets.officers,1)).battles[0].kind,'lesson')
})
