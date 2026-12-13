import test from 'node:test'
import assert from 'node:assert/strict'
import {matureAccount} from '../scripts/ai-fixture.mjs'
import {archiveAdvisorConversation,readMessengerArchive} from '../server/messenger-archive.mjs'
import {handleBrigadeAdvisor,operationFeasibility} from '../server/brigade-advisor.mjs'
import {handleEnemyAdvisor} from '../server/enemy-advisor.mjs'
import {readCommanderReportContext,resolveCommanderReportId} from '../server/commander-report-context.mjs'
import {callCommanderArchiveAI} from '../server/commander-archive-dialogue.mjs'
import {operationTemplate} from '../shared/operations.mjs'

const final={inspect:null,replies:[{officer:'Верес',text:'Проверил сохранённые позиции выбранного эпизода.',cells:[]}],orders:[],changes:[],battleOrders:[]}
const answer=()=>Response.json({status:'completed',usage:{input_tokens:100,output_tokens:50},output:[{content:[{type:'output_text',text:JSON.stringify(final)}]}]})
const evidence=(input:any[],key:string)=>input.flatMap(m=>{try{const value=JSON.parse(m.content);return value[key]?[value[key]]:[]}catch{return []}}).at(-1)
async function fixture(t:any){
 const f=await matureAccount();t.after(()=>f.sqlite.close())
 const id='2K73',report={...f.report,id}
 f.sqlite.prepare('INSERT INTO brigade_reports(uid,id,payload,notes,updated_at) VALUES(?,?,?,?,?)').run(f.uid,id,JSON.stringify(report),'[]',1)
 const prefix=`tactics/${f.uid}/${id}/`,objects=new Map<string,any>([
  [prefix+'manifest',{generation:'saved',chunks:1,start:0,metadata:{authoritative:true}}],
  [prefix+'saved/0',{frames:[0,75,80,85].map(seconds=>({seconds,forces:Array.from({length:9},()=>[[0,1,500,1000,4000,0]]),guns:Array.from({length:9},()=>[])})),events:[{id:'actual-order',seconds:5,type:'command',side:'blue',sector:0,action:'deploy',percentage:50,from:{col:5,row:19},to:{col:5,row:10}}]}],
 ])
 const env={DB:f.DB,OPENAI_API_KEY:'fixture',REPLAYS:{async get(key:string){return objects.has(key)?{json:async()=>structuredClone(objects.get(key))}:null}}}
 return {...f,id,report,env}
}

test('reopened group conversation retains its exact battle and replay after the attachment leaves the visible page',async t=>{
 const f=await fixture(t),session='reopened-session',request=new Request('https://game.test/api/brigade/advisor',{method:'POST'})
 let now=1800000000000,expected:string|null=f.id,calls=0
 const send=async(extra:any={})=>{
  now+=5000
  const body={thread:'group',version:1,history:[],text:'Посмотри повтор и прорыв. Не меняй настройки.',archive:{session,requestId:crypto.randomUUID()},...extra}
  return archiveAdvisorConversation({db:f.DB,uid:f.uid,body,code:'advisor',now,run:(onDraft:any)=>handleBrigadeAdvisor({request,env:f.env,uid:f.uid,body,code:'advisor',url:new URL(request.url),now,context:f.context,onDraft,deferCommit:true,fetcher:async(_url:any,init:any)=>{
   calls++;const input=JSON.parse(init.body).input,archive=evidence(input,'attachedBattleArchive')
   if(expected){assert.equal(archive.ref.id,expected);assert.equal(archive.opening.orders[0].id,'actual-order');assert.equal(archive.situation.available,true);assert.ok(archive.situation.samples.some((s:any)=>s.positionsRecorded))}
   else{assert.equal(archive,undefined);assert.equal(evidence(input,'battleArchiveState').status,'not_selected')}
   return answer()
  }})})
 }
 await send({reportId:f.id})
 for(let i=0;i<65;i++)f.sqlite.prepare('INSERT INTO messenger_messages(uid,session,id,payload,search) VALUES(?,?,?,?,?)').run(f.uid,session,'unrelated-message-'+i,JSON.stringify({id:'unrelated-message-'+i,role:'assistant',text:'Продолжение разговора',at:now+i}),'')
 const page=await readMessengerArchive({db:f.DB,uid:f.uid,url:new URL('https://game.test/?thread=brigade:group&latest=1')})
 assert.equal(page.reportId,f.id);assert.equal(page.messages.length,60);assert.equal(page.messages.some((m:any)=>m.report),false)
 const result=await send()
 assert.equal(result.report.id,f.id);assert.equal(calls,2)
 expected=null
 await send({reportId:null,replyTo:{id:'quoted-message',speaker:'Верес',text:'Старый бой',reportId:f.id}})
 const cleared=await readMessengerArchive({db:f.DB,uid:f.uid,url:new URL('https://game.test/?thread=brigade:group&latest=1')})
 assert.equal(cleared.reportId,null)
 assert.ok(cleared.messages.some((m:any)=>m.role==='user'&&Object.hasOwn(m,'reportId')&&m.reportId===null))
 await send()
 assert.equal(calls,4)
})

test('attachment resolution never leaks across owner, session or thread, and does not trust assistant assertions',async t=>{
 const f=await fixture(t),session='scoped-session'
 await archiveAdvisorConversation({db:f.DB,uid:f.uid,body:{thread:'group',text:'Этот бой',reportId:f.id,archive:{session,requestId:'original-request'}},code:'advisor',now:1000,run:async()=>({...final,accepted:[],profile:{},version:1,report:f.report})})
 const resolve=(uid=f.uid,thread='brigade:group',s=session)=>resolveCommanderReportId({db:f.DB,uid,thread,body:{archive:{session:s}}})
 assert.equal(await resolve(),f.id)
 assert.equal(await resolve('someone-else'),null);assert.equal(await resolve(f.uid,'brigade:0'),null);assert.equal(await resolve(f.uid,'brigade:group','new-session'),null)
 f.sqlite.prepare('INSERT INTO messenger_messages(uid,session,id,payload,search) VALUES(?,?,?,?,?)').run(f.uid,session,'assistant-forged',JSON.stringify({role:'assistant',reportId:'ANOTHER',text:'Теперь другой бой'}),'')
 assert.equal(await resolve(),f.id)
 f.sqlite.prepare('INSERT INTO messenger_messages(uid,session,id,payload,search) VALUES(?,?,?,?,?)').run(f.uid,session,'malformed-legacy',JSON.stringify({role:'user',reportId:'x',text:'Старая некорректная ссылка'}),'')
 f.sqlite.prepare('INSERT INTO messenger_turns(uid,id,session,thread,state,updated_at) VALUES(?,?,?,?,?,?)').run(f.uid,'malformed-legacy',session,'brigade:group','complete',2000)
 assert.equal(await resolve(),f.id)
 await assert.rejects(()=>archiveAdvisorConversation({db:f.DB,uid:f.uid,body:{thread:'0',text:'Продолжим',archive:{session,requestId:'wrong-thread-request'}},code:'advisor',now:2000,run:async()=>({...final,accepted:[],profile:{},version:1})}),/другому чату/)
})

test('valid selected report survives a model failure while an unowned invalid attachment cannot replace it',async t=>{
 const f=await fixture(t),session='failed-model-session'
 await assert.rejects(()=>archiveAdvisorConversation({db:f.DB,uid:f.uid,body:{thread:'group',text:'Изучи бой',reportId:f.id,archive:{session,requestId:'failed-model-request'}},code:'advisor',now:1000,run:async()=>{throw Object.assign(new Error('Model failed'),{status:503})}}),/Model failed/)
 assert.equal(await readCommanderReportContext(f.DB,f.uid,session,'brigade:group'),f.id)
 await assert.rejects(()=>archiveAdvisorConversation({db:f.DB,uid:f.uid,body:{thread:'group',text:'Не найденный бой',reportId:'UNOWNED',archive:{session,requestId:'failed-invalid-request'}},code:'advisor',now:2000,run:async()=>{throw Object.assign(new Error('Report not found'),{status:404})}}),/Report not found/)
 assert.equal(await readCommanderReportContext(f.DB,f.uid,session,'brigade:group'),f.id)
})

test('enemy staff follow-up uses the selected battle from that exact difficulty and conversation',async t=>{
 const f=await fixture(t),session='enemy-selected-session',request=new Request('https://game.test/api/brigade/enemy-chat',{method:'POST'})
 let now=1800000100000,calls=0
 for(const extra of [{reportId:f.id},{}]){
  const body={mode:'brigade',difficulty:'exam',officer:-1,version:0,apply:false,text:'Разберите сохранённый бой',history:[],archive:{session,requestId:crypto.randomUUID()},...extra};now+=5000
  const result=await archiveAdvisorConversation({db:f.DB,uid:f.uid,body,code:'enemy-chat',now,run:(onDraft:any)=>handleEnemyAdvisor({request,env:f.env,uid:f.uid,body,code:'enemy-chat',now,onDraft,deferCommit:true,fetcher:async(_url:any,init:any)=>{calls++;const archive=evidence(JSON.parse(init.body).input,'attachedBattleArchive');assert.equal(archive.ref.id,f.id);assert.equal(archive.ref.source,'reports');return answer()}})})
  assert.equal(result.report.id,f.id)
 }
 assert.equal(calls,2);assert.equal(await readCommanderReportContext(f.DB,f.uid,session,'enemy:brigade:basic:-1'),undefined)
})

test('legacy report uses its database id for replay access without inventing absent evidence',async t=>{
 const f=await fixture(t),legacy={...f.report};delete legacy.id
 f.sqlite.prepare('UPDATE brigade_reports SET payload=? WHERE uid=? AND id=?').run(JSON.stringify(legacy),f.uid,f.id)
 const request=new Request('https://game.test/api/brigade/advisor',{method:'POST'})
 const result=await handleBrigadeAdvisor({request,env:f.env,uid:f.uid,body:{thread:'group',version:1,text:'Разбери бой, не меняй настройки',history:[],reportId:f.id},code:'advisor',url:new URL(request.url),now:1800000200000,context:f.context,fetcher:async(_url:any,init:any)=>{assert.equal(evidence(JSON.parse(init.body).input,'attachedBattleArchive').ref.id,f.id);return answer()}})
 assert.equal(result.report.id,f.id)
 f.sqlite.prepare('UPDATE brigade_reports SET payload=? WHERE uid=? AND id=?').run(JSON.stringify({...legacy,id:'CONFLICT'}),f.uid,f.id)
 await assert.rejects(()=>handleBrigadeAdvisor({request,env:f.env,uid:f.uid,body:{thread:'group',version:1,text:'Разбери бой',history:[],reportId:f.id},code:'advisor',url:new URL(request.url),now:1800000205000,context:f.context,fetcher:async()=>{assert.fail('A mismatched record must not reach the model')}}),/не соответствует/)
})

test('archive outage remains retryable and cannot become an assertion that no recording exists',async()=>{
 const env={OPENAI_API_KEY:'fixture',DB:{prepare:()=>({bind(){return this},async run(){return {meta:{changes:1}}}})}},ref={source:'reports',id:'2K73'}
 await callCommanderArchiveAI({env,ref,reader:{describe:async()=>({ref}),inspect:async()=>{throw Object.assign(new Error('Storage down'),{status:503,code:'REPLAY_STORAGE_UNAVAILABLE'})}},input:[],schema:{type:'object',required:['replies'],properties:{replies:{type:'array'}}},name:'fixture',text:'Посмотри повтор',fetcher:async(_url:any,init:any)=>{const archive=evidence(JSON.parse(init.body).input,'attachedBattleArchive');assert.equal(archive.opening.status,'unavailable');assert.equal(archive.opening.code,'REPLAY_STORAGE_UNAVAILABLE');assert.equal(archive.situation.retryable,true);return answer()}})
 await callCommanderArchiveAI({env,ref,reader:{describe:async()=>({ref}),inspect:async()=>{throw Object.assign(new Error('Field not found'),{status:404})}},input:[],schema:{type:'object',required:['replies'],properties:{replies:{type:'array'}}},name:'fixture',text:'Проверь поле',fetcher:async(_url:any,init:any)=>{const archive=evidence(JSON.parse(init.body).input,'attachedBattleArchive');assert.equal(archive.opening.status,'unavailable');assert.equal(archive.opening.code,'ARCHIVE_SELECTION_NOT_FOUND');assert.equal(archive.situation.retryable,false);return answer()}})
})

test('identical front constraints are stated once and never promise actual movement or replenishment',async t=>{
 const f=await fixture(t),operation={...operationTemplate(),rows:[9,10],coveragePercent:100,squadMin:6,squadMax:6}
 const profile={operations:Object.fromEntries(Array.from({length:9},(_,i)=>[i,operation]))}
 const context=Array.from({length:9},()=>({cells:Array.from({length:200},()=>({passable:true})),spawns:{blue:{bases:[]},red:{bases:[]}}}))
 const text=operationFeasibility(profile,context,[{kind:'operation',district:-1}])
 assert.match(text,/Во всех девяти районах/);assert.match(text,/120 бойцов/);assert.equal((text.match(/120/g)??[]).length,1)
 assert.doesNotMatch(text,/Начну|закрою|пополнени|выполн/)
})
