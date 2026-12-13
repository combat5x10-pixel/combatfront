import {packBrigadeFrames} from '../src/game/brigade/replay-wire'
import {createBrigade} from '../src/game/brigade/model'
import {brigadierTactic} from '../src/game/tactics/brigadier'
import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {defaultTactic,validateTactic,tacticTuning,LESSONS_ENABLED,INTERNAL_LEARNING_ENABLED} from '../src/game/tactics/domain'
import {tacticalDecision} from '../src/game/tactics/runtime'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {enemyDefaults} from '../src/core/enemy-ai'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import {handleTactics,readTacticalPlans,saveTacticalPlan,tacticalTables,enqueueTacticalReview,processTacticalReviews,scanReplayBlock,reviewTactic,tacticalReplayPage,inspectTacticalEvidence,processTacticalCoaching} from '../server/tactics'
import {handleAcademy,runAcademyWork} from '../server/academy'
import {emptyAcademy} from '../src/game/academy/domain'
import {archiveAcademyState} from '../server/academy-history.mjs'
import {AcademyScene} from '../src/scenes/AcademyScene'
const game=()=>{const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',77)});g.phase='playing';return g}
function dbFixture(){const sql=new DatabaseSync(':memory:');sql.exec(readFileSync('drizzle/0013_academy.sql','utf8'));sql.exec(readFileSync('drizzle/0029_player_language_preferences.sql','utf8'));sql.exec('CREATE TABLE enemy_battle_reports(uid TEXT,id TEXT,payload TEXT,finished_at INTEGER);CREATE TABLE brigade_reports(uid TEXT,id TEXT,payload TEXT,updated_at INTEGER);CREATE TABLE enemy_profiles(uid TEXT,payload TEXT);CREATE TABLE brigade_briefings(uid TEXT,payload TEXT);CREATE TABLE brigade_rooms(code TEXT,snapshot TEXT,status TEXT);CREATE TABLE brigade_members(room TEXT,uid TEXT);CREATE TABLE commander_experience(uid TEXT,id TEXT,mode TEXT,payload TEXT,finished_at INTEGER);CREATE TABLE service_investigations(uid TEXT,id TEXT,battle_id TEXT,mode TEXT,payload TEXT,version INTEGER DEFAULT 1,updated_at INTEGER)');const db:any={prepare(query:string){const stmt=sql.prepare(query);let args:any[]=[];return {bind(...a:any[]){args=a;return this},async first(){return stmt.get(...args)??null},async all(){return {results:stmt.all(...args)}},async run(){return {meta:{changes:Number(stmt.run(...args).changes)}}}}},async batch(statements:any[]){sql.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};return {sql,db}}
const request=(body:any={})=>new Request('https://game.test/api/brigade/tactics',{method:Object.keys(body).length?'POST':'GET'})
test('internal tactical drills are available while the retired player lesson screen stays closed',async()=>{assert.equal(LESSONS_ENABLED,false);assert.equal(INTERNAL_LEARNING_ENABLED,true);const {db,sql}=dbFixture();try{
 for(const body of [{action:'edit_lesson'},{action:'player-start',mode:'lesson'}])await assert.rejects(handleAcademy({db,uid:'a',request:request(body),body:{...body,institution:'academy'},now:1}),{status:410})
 const body={action:'assign',institution:'academy',requestId:'internal-tactical-drill',commander:'friendly:3',difficulty:'exam',kind:'rear',text:'Перехватить противника в тылу и сохранить прикрытие орудия.'}
 const result=await handleAcademy({db,uid:'a',request:request(body),body,now:1})
 assert.equal(result.state.actions.find((a:any)=>a.id===body.requestId)?.status,'executed')
 const job=result.state.jobs.find((j:any)=>j.commander===body.commander)
 assert.ok(job);assert.equal(job.difficulty,'exam')
 assert.equal(result.state.lessons.find((l:any)=>l.id===job.lessonId)?.assignment?.issuer,'academy')
}finally{sql.close()}})
test('paused internal work preserves pending jobs and never spends simulation credit',async()=>{const {db,sql}=dbFixture();try{const state=emptyAcademy();state.background=false;state.jobs=[{id:'old',state:'pending',at:0,leaseUntil:0,commander:'enemy:4',difficulty:'exam',lessonId:'old'}];state.simulations=17016;await archiveAcademyState(db,'a',state,0);await runAcademyWork(db,'a',100);const saved=JSON.parse((sql.prepare('SELECT payload FROM academy_accounts').get() as any).payload);assert.deepEqual(saved.jobs,state.jobs);assert.equal(saved.simulations,17016);assert.equal(saved.background,false)}finally{sql.close()}})
test('tactic validator rejects unknown conditions, hidden numeric fields and invalid coordinates',()=>{for(const change of [(p:any)=>p.branches[0].when='omniscience',(p:any)=>p.branches[0].axis=10,(p:any)=>p.settings.forceBonus=100,(p:any)=>p.branches[0].percent=0,(p:any)=>p.commander='other:99']){const p=defaultTactic('enemy:4','battalion');change(p);assert.throws(()=>validateTactic(p))}})
test('all modes and 20 AI identities receive real initial plans without awarding lessons',async()=>{const {db,sql}=dbFixture();try{const plans=await readTacticalPlans(db,'a');assert.equal(plans.length,40);for(const p of plans)assert.ok(validateTactic(p));assert.equal(plans.filter(p=>p.commander==='brigadier-ai').length,2)}finally{sql.close()}})
test('concurrent stale saves cannot overwrite history; owner, commander, map and mode are isolated',async()=>{const {db,sql}=dbFixture();try{await tacticalTables(db);const plan=defaultTactic('enemy:4','battalion');plan.branches[0].percent=43;const saved=await saveTacticalPlan(db,'a',plan,1);assert.equal(saved.version,2);await assert.rejects(saveTacticalPlan(db,'a',plan,1),{status:409});assert.equal((await readTacticalPlans(db,'a')).find(p=>p.id===saved.id)?.branches[0].percent,43);assert.equal((await readTacticalPlans(db,'b')).find(p=>p.commander==='enemy:4'&&p.mode==='battalion')?.version,1);assert.equal((await readTacticalPlans(db,'a')).find(p=>p.commander==='enemy:4'&&p.mode==='brigade')?.version,1);const out:any=await handleTactics({db,uid:'a',body:{commander:'enemy:4',mode:'battalion'},request:request()});assert.equal(out.history[0].plan.id,saved.id)}finally{sql.close()}})
for(const side of ['blue','red'] as const)test(`conditional plan issues real orders for ${side} and survives resume`,()=>{const g=game(),plan=defaultTactic('enemy:4','battalion');plan.branches=[{...plan.branches.at(-1)!,axis:5,depth:8}];const bot=createBotCtx('exam');bot.tuning=tacticTuning({...enemyDefaults('exam'),rearDefense:0,flankDefense:0},[plan],'enemy:4','battalion');for(let i=0;i<200;i++){updateGameState(g,.05);updateBot(g,bot,{side})}assert.ok(bot.tactics?.events.some(e=>e.status==='ordered'));const saved=JSON.parse(JSON.stringify(g)),restored=createBotCtx('exam',JSON.parse(JSON.stringify(bot)));for(let i=0;i<100;i++){updateGameState(g,.05);updateGameState(saved,.05);assert.deepEqual(updateBot(g,bot,{side}),updateBot(saved,restored,{side}))}assert.deepEqual(bot.tactics,restored.tactics)})
test('hidden artillery never selects the gun branch; blocked order does not claim execution',()=>{const g=game();g.time=20;const p=defaultTactic('enemy:4','battalion');p.branches=p.branches.filter(b=>b.when==='gun_seen');const b=createBotCtx('exam'),control={side:'red' as const,tuning:tacticTuning(enemyDefaults('exam'),[p],'enemy:4','battalion')};g.blueArt.visible=false;let calls=0;tacticalDecision(g,b,[],control,()=>{calls++;return null});assert.equal(calls,0);assert.equal(b.tactics?.events.length,0);p.branches=[{...defaultTactic('enemy:4','battalion').branches.at(-1)!}];g.time++;tacticalDecision(g,b,[],control,()=>null);assert.ok(b.tactics?.events.some(e=>e.status==='blocked'));assert.ok(!b.tactics?.events.some(e=>e.status==='ordered'))})
test('explicit hold forbids tactical initiative',()=>{const g=game();g.time=25;const p=defaultTactic('enemy:4','brigade'),bot=createBotCtx('exam');let calls=0;tacticalDecision(g,bot,[],{holdPosition:true,tuning:tacticTuning(enemyDefaults('exam'),[p],'enemy:4','brigade')},()=>{calls++;return null});assert.equal(calls,0);assert.equal(bot.tactics,undefined)})
test('full replay scan visits middle blocks, counts gaps, and does not confuse sampled frames with decisions',()=>{const w:any={frames:0,events:0,first:null,last:null,gaps:0,moments:[]};for(let k=0;k<12;k++)scanReplayBlock(w,{frames:Array.from({length:20},(_,i)=>({seconds:k*20+i})),orders:[{seconds:k*20,type:'deploy'}]});assert.equal(w.frames,240);assert.equal(w.last,239);assert.equal(w.events,12);assert.equal(w.gaps,0)})
test('reviews never edit a newer plan or equate an accepted order with reaching a target',()=>{const p=defaultTactic('enemy:4','battalion'),trace={events:[{planId:'older',version:0,branch:p.branches[0].id,status:'ordered'},...Array.from({length:3},()=>({planId:'older',version:0,branch:p.branches[0].id,status:'blocked'}))]};const r=reviewTactic(p,trace,{frames:100});assert.equal(r.next,undefined);assert.equal(r.reached,0);assert.match(r.summary,/другой редакции/)})
test('bounded review resumes all chunks and emits one shared report per commander, idempotently',async()=>{const {db,sql}=dbFixture();try{await tacticalTables(db);const p=defaultTactic('enemy:4','battalion'),trace={events:[{seconds:1,planId:p.id,version:1,commander:p.commander,branch:'opening',condition:'opening',status:'ordered',reason:'ok'}],dropped:0};const evidence={title:'Матч',mapId:'flat-v1',source:'championship',visual:{ref:'trace-uuid',chunks:9,frames:[],orders:[]},traces:{'enemy:4':trace}};for(let i=0;i<9;i++)sql.prepare("INSERT INTO academy_history(uid,kind,id,created_at,archived_at,payload) VALUES(?,?,?,?,?,?)").run('a','visual',`trace-uuid:${i}`,0,0,JSON.stringify({frames:[{seconds:i}],orders:[]}));await enqueueTacticalReview(db,'a','match-one','battalion',evidence);await processTacticalReviews(db,'a');assert.equal((sql.prepare('SELECT status FROM tactical_reviews').get() as any).status,'reading');await processTacticalReviews(db,'a');await processTacticalReviews(db,'a');await processTacticalReviews(db,'a');assert.equal((sql.prepare('SELECT status FROM tactical_reviews').get() as any).status,'done');const rows=sql.prepare("SELECT payload FROM tactical_journal WHERE id LIKE 'review:%'").all() as any[];assert.equal(rows.length,1);assert.equal(JSON.parse(rows[0].payload).coverage.frames,9)}finally{sql.close()}})
test('room replay reads use account membership and full chunks',async()=>{const {db,sql}=dbFixture();try{sql.prepare('INSERT INTO brigade_rooms VALUES(?,?,?)').run('room1',JSON.stringify({recording:{archiveId:'BRIG-one',replayBlocks:['chunk-1'],frames:[]}}),'finished');sql.prepare('INSERT INTO brigade_members VALUES(?,?)').run('room1','a');let key='';const env={REPLAYS:{get:async(k:string)=>{key=k;return k==='brigade/room1/chunk-1'?{json:async()=>({frames:[{seconds:1}],events:[]})}:null}}};const e={source:'reports',report:{id:'BRIG-one'}};assert.equal((await tacticalReplayPage(db,env,'b',e,0)).waiting,true);assert.equal((await tacticalReplayPage(db,env,'a',e,0)).done,true);assert.equal(key,'brigade/room1/chunk-1')}finally{sql.close()}})
test('tactics open with a readable summary and keep complete scenario controls in the editor',()=>{const s:any=new AcademyScene();s.plan=defaultTactic('enemy:4','battalion');const summary=s.planMarkup();assert.match(summary,/Назначенная тактика/);assert.match(summary,/data-edit/);assert.doesNotMatch(summary,/data-field|data-setting|data-cell/);s.dirty=true;assert.match(s.planMarkup(),/Правки ещё не применяются/);assert.doesNotMatch(s.planMarkup(),/Эта редакция используется/);s.editing=true;const html=s.planMarkup();assert.match(html,/Ситуация боя/);assert.match(html,/data-cell="199"/);assert.match(html,/data-setting="commanderDecisionMs"/);assert.doesNotMatch(html,/data-train|data-player-lesson|data-benchmark/);assert.match(html,/Нет обнаруженного противника/);assert.match(html,/Угроза орудию/);assert.match(html,/<image href=/)})

test('map selection shows the assigned general tactic and creates a separate unsaved map variant only on edit',()=>{
 const s:any=new AcademyScene(),assigned=defaultTactic('enemy:4','battalion');assigned.version=7;assigned.name='Сохранённое прикрытие';assigned.branches[0].percent=73
 s.data={plans:[assigned]};s.map='valley-v1';s.choose();assert.equal(s.plan.mapId,'any');assert.equal(s.plan.version,7);assert.equal(s.plan.branches[0].percent,73);assert.match(s.planMarkup(),/На этой карте действует общий план/)
 s.beginEdit();assert.equal(s.plan.mapId,'valley-v1');assert.equal(s.plan.version,1);assert.equal(s.dirty,true);assert.equal(s.plan.status,'experimental');assert.equal(assigned.mapId,'any');assert.equal(assigned.version,7)
})

for(const side of ['blue','red'] as const)test(`staff tactics issue real district orders for ${side}`,()=>{
 const state=createBrigade({count:3,seed:42,difficulty:'exam',officers:'ai'}),plan=defaultTactic('brigadier-ai','brigade');plan.branches=[{...plan.branches.at(-1)!,action:'attack',axis:7,depth:12}]
 const bot:any={lastAction:0,nextDecision:0,lastReinforcement:0};const result=brigadierTactic(state,side,bot,[plan]);assert.ok(result);assert.equal(result.type,'order');assert.ok(state.sectors.some(sec=>sec.orders[side].attack?.to.col===7));assert.equal(bot.tactics.events.at(-1).status,'ordered');assert.ok(!bot.tactics.events.some((e:any)=>e.status==='reached'))
})
test('replay observations record the exact damaged gun and loss moment',()=>{
 const w:any={frames:0,events:0,first:null,last:null,gaps:0,moments:[]}
 scanReplayBlock(w,{frames:[{seconds:0,units:[['u','red','unit',4,6,30],['g','red','gun',5,0,100]]},{seconds:1,units:[['u','red','unit',4,6,20],['g','red','gun',5,0,0]]}],orders:[]})
 assert.equal(w.observations['0:red'].gunLostAt,1);assert.equal(w.moments.find((m:any)=>m.kind==='gun_damage').seconds,1);assert.equal(w.moments.find((m:any)=>m.kind==='force_decrease').after,20)
})
test('full championship fields and middle replay pages are owner scoped',async()=>{
 const {db,sql}=dbFixture();try{await enqueueTacticalReview(db,'a','match-inspect','battalion',{source:'championship',result:{detail:{events:Array.from({length:30},(_,i)=>({n:i}))}},visual:{chunks:0,frames:Array.from({length:30},(_,seconds)=>({seconds})),orders:[]}})
 const field=await inspectTacticalEvidence(db,{},'a',{battleId:'match-inspect',kind:'report',path:'detail.events',offset:16});assert.equal(field.value[0].n,16)
 const frame=await inspectTacticalEvidence(db,{},'a',{battleId:'match-inspect',kind:'replay',offset:15});assert.equal(frame.frames[0].seconds,15)
 await assert.rejects(inspectTacticalEvidence(db,{},'b',{battleId:'match-inspect',kind:'report'}),{status:404})
 }finally{sql.close()}
})
test('journal pagination retains every entry with identical timestamps',async()=>{
 const {db,sql}=dbFixture();try{await tacticalTables(db);for(let i=0;i<75;i++)sql.prepare('INSERT INTO tactical_journal VALUES(?,?,?,?,?,?)').run('a',String(i).padStart(3,'0'),'enemy:4','battalion',1234,JSON.stringify({text:'entry'}))
 const first:any=await handleTactics({db,uid:'a',request:request(),body:{}});const second:any=await handleTactics({db,uid:'a',request:new Request('https://game.test/api/brigade/tactics?before='+encodeURIComponent(first.next)),body:{}})
 assert.equal(new Set([...first.history,...second.history].map(h=>h.id)).size,75)
 }finally{sql.close()}
})
test('automatic head/commander review saves one draft without replacing the stable plan (mock transport)',async()=>{
 const {db,sql}=dbFixture();try{await tacticalTables(db);await readTacticalPlans(db,'a');sql.exec('CREATE TABLE ai_daily_budget(day INTEGER PRIMARY KEY,reserved INTEGER,spent INTEGER,requests INTEGER,input_tokens INTEGER,output_tokens INTEGER)')
 await enqueueTacticalReview(db,'a','coach-battle','battalion',{source:'championship',title:'Бой',mapId:'flat-v1',result:{seconds:10},visual:{chunks:0,frames:[{seconds:0},{seconds:1}],orders:[]}})
 sql.prepare('INSERT INTO tactical_coaching(uid,id,battle_id,commander,mode,status,at) VALUES(?,?,?,?,?,?,?)').run('a','coach-once','coach-battle','enemy:4','battalion','pending',1)
 sql.prepare('INSERT INTO player_language_preferences(uid,locale,updated_at) VALUES(?,?,?)').run('a','en',1)
 let calls=0;const proposal=defaultTactic('enemy:4','battalion');proposal.branches[0].percent=60
 const fetcher:any=async(_url:any,options:any)=>{calls++;const input=JSON.parse(options.body).input;assert.match(input.at(-1).content,/Selected game UI language: en/,'autonomous coaching uses the owner’s saved language');return Response.json({status:'completed',usage:{input_tokens:100,output_tokens:100},output:[{content:[{type:'output_text',text:JSON.stringify({head:'Let us test interception.',commander:'Next attempt: strengthen interception.',proposal:JSON.stringify(proposal),inspect:null,assign:true})}]}]})}
 await processTacticalCoaching(db,'a',{OPENAI_API_KEY:'mock-key',AI_DAILY_BUDGET_USD:10},fetcher);await processTacticalCoaching(db,'a',{OPENAI_API_KEY:'mock-key'},fetcher)
 assert.equal(calls,1);assert.equal((sql.prepare('SELECT status FROM tactical_coaching').get() as any).status,'done');assert.equal((sql.prepare("SELECT COUNT(*) AS n FROM tactical_journal WHERE id LIKE 'coach-once:%'").get() as any).n,2)
 const stable=(await readTacticalPlans(db,'a')).find(p=>p.commander==='enemy:4'&&p.mode==='battalion')!
 assert.equal(stable.version,1);assert.equal(stable.branches[0].percent,55)
 const receipt=JSON.parse((sql.prepare("SELECT payload FROM tactical_journal WHERE id='coach-once:head'").get() as any).payload)
 assert.equal(receipt.proposal.status,'experimental');assert.equal(receipt.proposal.branches[0].percent,60)
 }finally{sql.close()}
})


test('room tactical review expands packed live tails without losing frames or membership checks',async t=>{
 const {db,sql}=dbFixture();t.after(()=>sql.close())
 const frames=Array.from({length:3},(_,i)=>({seconds:i,forces:[],notes:'preserved'.repeat(30)})),packed=packBrigadeFrames(frames as any)
 assert.ok(!Array.isArray(packed))
 sql.prepare('INSERT INTO brigade_rooms VALUES(?,?,?)').run('room-packed',JSON.stringify({recording:{archiveId:'BRIG-packed',startSeconds:0,replayBlocks:[],frames:packed,events:[]}}),'finished')
 sql.prepare('INSERT INTO brigade_members VALUES(?,?)').run('room-packed','a')
 const env={REPLAYS:{get:async()=>null}},evidence={source:'reports',report:{id:'BRIG-packed'}}
 assert.equal((await tacticalReplayPage(db,env,'b',evidence,0)).waiting,true)
 const page=await tacticalReplayPage(db,env,'a',evidence,0)
 assert.deepEqual(page.block.frames,frames);assert.equal(page.done,true)
})

test('native coaching honors background and institution pauses before claiming or paying',async t=>{
 const {db,sql}=dbFixture();t.after(()=>sql.close());await tacticalTables(db)
 const state=emptyAcademy();state.background=false;await archiveAcademyState(db,'a',state,1)
 sql.prepare('INSERT INTO tactical_coaching(uid,id,battle_id,commander,mode,status,at) VALUES(?,?,?,?,?,?,?)').run('a','paused-coach','coach-battle','enemy:4','battalion','pending',1)
 let calls=0
 const fetcher:any=async()=>{calls++;throw new Error('paused coaching must not call a model')}
 await processTacticalCoaching(db,'a',{OPENAI_API_KEY:'mock-key'},fetcher,{deadline:Date.now()+25000,requireBackground:true})
 assert.equal(calls,0)
 const row=sql.prepare('SELECT * FROM tactical_coaching').get() as any
 assert.equal(row.status,'pending');assert.equal(row.attempts,0);assert.equal(row.lease_until,0)
})

test('an expired review quantum does no archive reads and cannot claim paid coaching',async()=>{
 const db={prepare(){throw new Error('expired quantum must not read or write work')}}
 await processTacticalReviews(db,'a',{OPENAI_API_KEY:'mock-key'},Date.now()-1)
 await processTacticalCoaching(db,'a',{OPENAI_API_KEY:'mock-key'},async()=>{throw new Error('must not fetch')},{deadline:Date.now()-1})
})

async function coachingFixture(){
 const f=dbFixture();await tacticalTables(f.db);await readTacticalPlans(f.db,'a')
 f.sql.exec('CREATE TABLE ai_daily_budget(day INTEGER PRIMARY KEY,reserved INTEGER,spent INTEGER,requests INTEGER,input_tokens INTEGER,output_tokens INTEGER)')
 await enqueueTacticalReview(f.db,'a','durable-battle','battalion',{source:'championship',title:'Saved battle',mapId:'flat-v1',result:{seconds:10},visual:{chunks:0,frames:[{seconds:0},{seconds:1}],orders:[]}})
 f.sql.prepare('INSERT INTO tactical_coaching(uid,id,battle_id,commander,mode,status,at) VALUES(?,?,?,?,?,?,?)').run('a','durable-coach','durable-battle','enemy:4','battalion','pending',1)
 return f
}
const coachingResponse=(inspect:string|null=null)=>Response.json({status:'completed',usage:{input_tokens:100,output_tokens:100},output_text:JSON.stringify({head:'Review saved',commander:'I will test the hypothesis',proposal:null,inspect,assign:false,training:null})})

test('native coaching resumes its paid turn from SQL after the quantum ends',async t=>{
 const {db,sql}=await coachingFixture();t.after(()=>sql.close());let now=Date.UTC(2026,11,13,12),calls=0;t.mock.method(Date,'now',()=>now)
 const state=emptyAcademy();state.background=true;await archiveAcademyState(db,'a',state,now)
 const env={OPENAI_API_KEY:'mock-key',AI_DAILY_BUDGET_USD:1}
 const fetcher:any=async(_url:any,options:any)=>{calls++;if(calls===1){now+=19000;return coachingResponse(JSON.stringify({kind:'replay',battleId:'durable-battle',offset:0}))}assert.match(JSON.parse(options.body).input.at(-2).content,/requestedEvidence/);return coachingResponse()}
 await processTacticalCoaching(db,'a',env,fetcher,{deadline:now+25000,requireBackground:true})
 assert.equal(calls,1);assert.equal(sql.prepare('SELECT status FROM tactical_coaching').get()!.status,'pending')
 const checkpoint=JSON.parse(String(sql.prepare('SELECT payload FROM tactical_coaching_continuations').get()!.payload))
 assert.equal(checkpoint.turns.length,1);assert.equal(checkpoint.turns[0].evidence.frames.length,2)
 now+=61000
 await processTacticalCoaching(db,'a',env,fetcher,{deadline:now+25000,requireBackground:true})
 assert.equal(calls,2);assert.equal(sql.prepare('SELECT status FROM tactical_coaching').get()!.status,'done')
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM tactical_coaching_continuations').get()!.n,0)
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM tactical_journal WHERE id LIKE 'durable-coach:%'").get()!.n,2)
})

test('a failed journal commit resumes the saved final answer without another model charge',async t=>{
 const {db,sql}=await coachingFixture();t.after(()=>sql.close());let now=Date.UTC(2026,11,13,12),calls=0,failCommit=true;t.mock.method(Date,'now',()=>now)
 const prepare=db.prepare.bind(db)
 db.prepare=(query:string)=>{const stmt=prepare(query),run=stmt.run.bind(stmt);stmt.run=async()=>{if(query.startsWith('INSERT OR IGNORE INTO tactical_journal')&&failCommit){failCommit=false;throw new Error('interrupted journal transaction')}return run()};return stmt}
 const env={OPENAI_API_KEY:'mock-key',AI_DAILY_BUDGET_USD:1},fetcher:any=async()=>{calls++;return coachingResponse()}
 await processTacticalCoaching(db,'a',env,fetcher,{deadline:now+25000})
 assert.equal(calls,1);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM tactical_journal').get()!.n,0)
 assert.equal(JSON.parse(String(sql.prepare('SELECT payload FROM tactical_coaching_continuations').get()!.payload)).turns[0].result.inspect,null)
 now+=600001
 await processTacticalCoaching(db,'a',env,fetcher,{deadline:now+25000})
 assert.equal(calls,1);assert.equal(sql.prepare('SELECT status FROM tactical_coaching').get()!.status,'done')
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM tactical_journal').get()!.n,2)
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM tactical_coaching_continuations').get()!.n,0)
})

test('an expired coaching owner cannot overwrite its successor continuation or commit a final answer',async t=>{
 const {db,sql}=await coachingFixture();t.after(()=>sql.close());const now=Date.UTC(2026,11,13,12);t.mock.method(Date,'now',()=>now)
 const fetcher:any=async()=>{sql.prepare("UPDATE tactical_coaching SET attempts=attempts+1,lease_until=? WHERE uid='a' AND id='durable-coach'").run(now+240000);return coachingResponse()}
 await processTacticalCoaching(db,'a',{OPENAI_API_KEY:'mock-key',AI_DAILY_BUDGET_USD:1},fetcher,{deadline:now+25000})
 const task=sql.prepare('SELECT * FROM tactical_coaching').get()!
 assert.equal(task.attempts,2);assert.equal(task.lease_until,now+240000);assert.equal(task.status,'running')
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM tactical_journal').get()!.n,0)
 assert.equal(JSON.parse(String(sql.prepare('SELECT payload FROM tactical_coaching_continuations').get()!.payload)).turns.length,0)
})

for(const native of [false,true])test(`six-second ${native?'native':'ordinary'} review quantum ${native?'defers new paid work':'still reaches automatic coaching'}`,async t=>{
 const {db,sql}=await coachingFixture();t.after(()=>sql.close());const now=Date.UTC(2026,11,13,12);t.mock.method(Date,'now',()=>now)
 const state=emptyAcademy();state.background=true;await archiveAcademyState(db,'a',state,now)
 let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return coachingResponse()})
 await processTacticalReviews(db,'a',{OPENAI_API_KEY:'mock-key',AI_DAILY_BUDGET_USD:1},now+6000,{requireBackground:native})
 assert.equal(calls,native?0:1)
 assert.equal(sql.prepare('SELECT status FROM tactical_coaching').get()!.status,native?'pending':'done')
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM ai_daily_budget').get()!.n,native?0:1,'native deferral occurs before any reservation')
})

test('native quantum below eight seconds commits a saved final response without a new paid call',async t=>{
 const {db,sql}=await coachingFixture();t.after(()=>sql.close());let now=Date.UTC(2026,11,13,12),calls=0,failCommit=true;t.mock.method(Date,'now',()=>now)
 const state=emptyAcademy();state.background=true;await archiveAcademyState(db,'a',state,now)
 const prepare=db.prepare.bind(db)
 db.prepare=(query:string)=>{const stmt=prepare(query),run=stmt.run.bind(stmt);stmt.run=async()=>{if(query.startsWith('INSERT OR IGNORE INTO tactical_journal')&&failCommit){failCommit=false;throw new Error('interrupted journal transaction')}return run()};return stmt}
 const env={OPENAI_API_KEY:'mock-key',AI_DAILY_BUDGET_USD:1},fetcher:any=async()=>{calls++;return coachingResponse()}
 await processTacticalCoaching(db,'a',env,fetcher,{deadline:now+25000,requireBackground:true})
 assert.equal(calls,1);assert.equal(sql.prepare('SELECT status FROM tactical_coaching').get()!.status,'pending')
 now+=600001
 await processTacticalCoaching(db,'a',env,fetcher,{deadline:now+6000,requireBackground:true})
 assert.equal(calls,1);assert.equal(sql.prepare('SELECT status FROM tactical_coaching').get()!.status,'done')
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM tactical_coaching_continuations').get()!.n,0)
})
