import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {handleAcademy} from '../server/academy'
import {readTacticalPlans} from '../server/tactics'
import {defaultTactic} from '../src/game/tactics/domain'
import {emptyAcademy,type AcademyState} from '../src/game/academy/domain'

const NOW=1800000000000,UID='tactics-chat-owner'
function fixture(){
 const sql=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+file,'utf8'))
 const statement=(query:string,args:any[]=[])=>({bind(...values:any[]){return statement(query,values)},async first(){return sql.prepare(query).get(...args)??null},async all(){return {results:sql.prepare(query).all(...args)}},async run(){return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}}}})
 const db={prepare:statement,async batch(statements:ReturnType<typeof statement>[]){sql.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());sql.exec('COMMIT');return result}catch(error){sql.exec('ROLLBACK');throw error}}}
 const read=():AcademyState=>{const row:any=sql.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').get(UID);return row?{...JSON.parse(row.payload),version:row.version}:emptyAcademy()}
 const request=(body?:any,at=NOW,fetcher?:typeof fetch)=>handleAcademy({db,uid:UID,body:body??{},now:at,env:{OPENAI_API_KEY:'synthetic-test-key',AI_DAILY_BUDGET_USD:1},fetcher,request:new Request('https://game.test/api/academy',{method:body?'POST':'GET'})})
 return {sql,db,read,request}
}
const reply=(extra:any={})=>Response.json({status:'completed',usage:{input_tokens:20,output_tokens:30},output:[{content:[{type:'output_text',text:JSON.stringify({head:'Прикрытие тыла входит в схему. Проверенное улучшение ещё не установлено.',commander:'Проверю исполнение по приказам.',proposal:null,inspect:null,assign:false,training:null,...extra})}]}]})

test('tactical head replies use the same durable receipt, response link and retry identity',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let calls=0,schema=''
 const fetcher:typeof fetch=async(_url,init)=>{calls++;schema=JSON.parse(String(init?.body)).text.format.name;return reply()}
 const body={institution:'academy',action:'chat',commander:'enemy:4',requestId:'tactical-receipt-one',text:'Объясни тактическую схему этого комбата'}
 await f.request(body,NOW,fetcher)
 const saved=f.read(),entry=saved.actions.find(a=>a.id===body.requestId)!,answer=saved.chats.academy.find(m=>m.id===body.requestId+'-response')!
 assert.equal(schema,'tactical_discussion');assert.equal(entry.status,'executed');assert.equal(answer.replyTo?.id,body.requestId+'-user')
 await f.request(body,NOW+1,fetcher)
 assert.equal(calls,1);assert.equal(f.read().chats.academy.filter(m=>m.id===answer.id).length,1)
})

test('expired tactical chat cannot assign a plan or publish a late reply',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let started!:()=>void,release!:(value:Response)=>void
 const entered=new Promise<void>(resolve=>{started=resolve}),fetcher:typeof fetch=async()=>{started();return new Promise(resolve=>{release=resolve})}
 const body={institution:'academy',action:'chat',commander:'enemy:4',requestId:'tactical-expired-one',text:'Примени тактическую схему этого комбата'}
 const pending=f.request(body,NOW,fetcher);await entered
 await f.request(undefined,NOW+180001)
 assert.equal(f.read().actions.find(a=>a.id===body.requestId)?.status,'rejected')
 const proposal=defaultTactic('enemy:4','battalion');proposal.branches[0].percent=73
 release(reply({assign:true,proposal:JSON.stringify(proposal)}));await pending
 assert.equal((await readTacticalPlans(f.db,UID)).find(p=>p.commander==='enemy:4'&&p.mode==='battalion')?.version,1)
 assert.ok(!f.read().chats.academy.some(m=>m.id===body.requestId+'-response'))
 assert.equal(f.sql.prepare("SELECT id FROM tactical_journal WHERE uid=? AND id=?").get(UID,body.requestId+':answer'),undefined)
})

test('tactical-looking reply still validates its exact quoted message before any model request',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let calls=0
 await assert.rejects(f.request({institution:'academy',action:'chat',requestId:'invalid-tactical-reply',text:'Объясни эту тактическую схему',replyToId:'foreign-quote'},NOW,async()=>{calls++;return reply()}),{status:404})
 assert.equal(calls,0);assert.equal(f.read().chats.academy.length,0)
})

test('collective scheme request never mutates the default selected commander',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let calls=0
 const response=await f.request({institution:'academy',action:'chat',commander:'enemy:4',requestId:'collective-tactics-one',text:'Примени тактическую схему всем комбатам'},NOW,async()=>{calls++;return reply()})
 assert.equal(calls,0);assert.equal(response.state.actions.find((a:any)=>a.id==='collective-tactics-one')?.status,'rejected')
 assert.match(response.state.chats.academy.at(-1)!.text,/назови одного комбата/)
 assert.equal(f.read().jobs.length,0);assert.equal(f.sql.prepare("SELECT name FROM sqlite_master WHERE name='tactical_plans'").get(),undefined)
})

test('an exact named recipient overrides the unrelated selected commander',async t=>{
 const f=fixture();t.after(()=>f.sql.close());let recipient=''
 await f.request({institution:'academy',action:'chat',commander:'enemy:4',requestId:'named-tactical-one',text:'Объясни тактическую схему Вектора'},NOW,async(_url,init)=>{const body=JSON.parse(String(init?.body));recipient=JSON.parse(body.input.find((m:any)=>m.role==='user').content).plan.commander;return reply()})
 assert.equal(recipient,'friendly:7')
 assert.equal((f.sql.prepare('SELECT commander FROM tactical_journal WHERE uid=? AND id=?').get(UID,'named-tactical-one:answer') as any).commander,'friendly:7')
})
test('head receives factual pending full-plan candidate state from the saved queue',async t=>{const {submitTacticalCandidate}=await import('../server/tactical-candidates'),f=fixture();t.after(()=>f.sql.close());const plan=defaultTactic('enemy:4','battalion');plan.branches[0].percent=61;await submitTacticalCandidate(f.db,UID,{requestId:'pending-scheme-001',commander:plan.commander,mode:plan.mode,plan,expected:1},NOW);let development:any;await f.request({institution:'academy',action:'chat',commander:'enemy:4',requestId:'pending-state-question',text:'Как идёт проверка тактической схемы этого комбата?'},NOW+1,async(_url,init)=>{const payload=JSON.parse(String(init?.body));development=JSON.parse(payload.input.find((m:any)=>m.role==='user').content).development;return reply()});assert.equal(development[0].id,'pending-scheme-001');assert.equal(development[0].status,'queued');assert.equal(development[0].appliedVersion,null);assert.equal(development[0].pairs,0)})

test('explicit Academy teaching reaches one addressed drill and a queued receipt, even when retried',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const body={institution:'academy',action:'chat',commander:'enemy:4',requestId:'academy-teach-branch',text:'Научи Вектора новой тактической схеме'}
 let calls=0
 const fetcher=async()=>{calls++;return reply({training:JSON.stringify({kind:'skill-13',reason:'Проверить сбор группы'})})}
 await f.request(body,NOW,fetcher);await f.request(body,NOW+1,fetcher)
 const state=f.read()
 assert.equal(calls,1);assert.equal(state.jobs.length,1);assert.equal(state.jobs[0].commander,'friendly:7')
 assert.equal(state.jobs[0].requestedByPlayer,true);assert.equal(state.jobs[0].state,'pending')
 assert.equal(state.lessons[0].assignment?.issuer,'academy');assert.equal(state.lessons[0].source.mode,'battalion')
 assert.match(state.chats.academy.at(-1)!.text,/Упражнение в очереди/)
 assert.equal(state.cycles,0)
})

test('test then apply enters paired verification even if the model returned assign, questions and negation do not',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const plan=defaultTactic('friendly:7','battalion');plan.branches[0].percent=63
 const fetcher=async()=>reply({assign:true,proposal:JSON.stringify(plan),training:JSON.stringify({kind:'skill-13',reason:'Новый порядок'})})
 const ask=(text:string,id:number)=>f.request({institution:'academy',action:'chat',requestId:'tactic-guard-'+id,text},NOW+id,fetcher)
 await ask('Объясни результаты проверки тактики Вектора',1)
 await ask('Не испытай тактику Вектора',2)
 assert.equal(f.read().jobs.length,0)
 await ask('Проверь тактику Вектора и примени после проверки',3)
 const candidates=f.sql.prepare('SELECT id,status FROM tactical_candidates').all()
 assert.equal(candidates.length,1);assert.equal(candidates[0].id,'tactic-guard-3');assert.equal(candidates[0].status,'queued')
 assert.equal(f.read().jobs.length,0)
 assert.equal((await readTacticalPlans(f.db,UID)).find(p=>p.commander===plan.commander&&p.mode===plan.mode)?.version,1)
})
