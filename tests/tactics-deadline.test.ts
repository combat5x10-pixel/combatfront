import test from 'node:test'
import assert from 'node:assert/strict'
import {discussTactics} from '../server/tactics-dialogue'
import {callGameAI} from '../server/ai-router.mjs'
import {defaultTactic} from '../src/game/tactics/domain'

const NOW=Date.UTC(2026,11,13,12)
const response=(inspect:string|null=null)=>Response.json({id:'response-fixture',status:'completed',usage:{input_tokens:100,output_tokens:20},output_text:JSON.stringify({head:'Review',commander:'Understood',proposal:null,inspect,assign:false,training:null})})
function fixture(){
 let writes=0
 const env={OPENAI_API_KEY:'fixture',AI_DAILY_BUDGET_USD:1,DB:{prepare:()=>({bind(){return this},async run(){writes++;return {meta:{changes:1}}}})}}
 return {env,writes:()=>writes}
}

test('expired tactical discussion cannot read archives, reserve money or contact a model',async t=>{
 t.mock.method(Date,'now',()=>NOW);const f=fixture();let calls=0,reads=0
 await assert.rejects(()=>discussTactics({env:f.env,plan:defaultTactic('enemy:4','battalion'),deadline:NOW,text:'Review',fetcher:async()=>{calls++;return response()},inspect:async()=>{reads++;return {}}}),{code:'AI_WORK_DEADLINE'})
 assert.equal(calls,0);assert.equal(reads,0);assert.equal(f.writes(),0)
})

test('archive reads consume the same deadline and cannot start another full-timeout model call',async t=>{
 let now=NOW,calls=0,reads=0; t.mock.method(Date,'now',()=>now);const f=fixture()
 await assert.rejects(()=>discussTactics({env:f.env,plan:defaultTactic('enemy:4','battalion'),deadline:NOW+2500,text:'Review',fetcher:async(_url:any,options:any)=>{calls++;assert.ok(options.signal instanceof AbortSignal);now+=800;return response(JSON.stringify({kind:'replay',battleId:'battle'}))},inspect:async()=>{reads++;now+=300;return {frames:[{seconds:0}]}}}),{code:'AI_WORK_DEADLINE'})
 assert.equal(calls,1);assert.equal(reads,1);assert.equal(f.writes(),2,'one reservation and settlement only')
})

test('absolute paid-call deadline survives model fallback and releases a rejected reservation',async t=>{
 let now=NOW,calls=0;t.mock.method(Date,'now',()=>now);const f=fixture()
 await assert.rejects(()=>callGameAI({env:f.env,input:[],schema:{type:'object'},name:'deadline_fixture',text:'Почему?',deadline:NOW+100,fetcher:async()=>{calls++;now+=101;return Response.json({error:{code:'model_not_found'}},{status:404})}}),{code:'AI_WORK_DEADLINE'})
 assert.equal(calls,1);assert.equal(f.writes(),2)
})

test('a provider response beyond the quantum remains accounted but cannot authorize a tactic',async t=>{
 let now=NOW;t.mock.method(Date,'now',()=>now);const f=fixture()
 await assert.rejects(()=>callGameAI({env:f.env,input:[],schema:{type:'object'},name:'deadline_fixture',deadline:NOW+100,fetcher:async()=>{now+=101;return response()}}),{code:'AI_WORK_DEADLINE'})
 assert.equal(f.writes(),2,'paid result still settles exactly once')
})

function continuationStore(){
 let saved:any=null
 return {read:async()=>saved&&structuredClone(saved),save:async(value:any)=>{saved=structuredClone(value)},value:()=>saved}
}
const baseDiscussion=(env:any)=>({env,plan:defaultTactic('enemy:4','battalion'),text:'Review',evidenceIdentity:{battleId:'battle',revision:'fixed-1'},minimumCallMs:8000})

test('automatic coaching with less than eight seconds remaining never reserves or calls a model',async t=>{
 t.mock.method(Date,'now',()=>NOW);const f=fixture();let calls=0
 await assert.rejects(()=>discussTactics({...baseDiscussion(f.env),deadline:NOW+7999,fetcher:async()=>{calls++;return response()}}),{code:'AI_WORK_DEADLINE'})
 assert.equal(calls,0);assert.equal(f.writes(),0)
})

test('paid inspection and exact read page resume next quantum without repeating the paid turn',async t=>{
 let now=NOW,calls=0,reads=0;t.mock.method(Date,'now',()=>now);const f=fixture(),continuation=continuationStore()
 const inspect=async()=>{reads++;return {revision:'fixed-1',frames:[{seconds:42}]}}
 const fetcher:any=async(_url:any,options:any)=>{
  calls++;const body=JSON.parse(options.body)
  if(calls===1){now+=19000;return response(JSON.stringify({kind:'replay',battleId:'battle',offset:0}))}
  assert.match(body.input.at(-2).content,/requestedEvidence/);assert.match(body.input.at(-2).content,/42/)
  return response()
 }
 await assert.rejects(()=>discussTactics({...baseDiscussion(f.env),deadline:NOW+25000,continuation,inspect,fetcher}),{code:'AI_WORK_DEADLINE'})
 assert.equal(calls,1);assert.equal(reads,1);assert.equal(continuation.value().turns.length,1)
 now+=60000
 const result=await discussTactics({...baseDiscussion(f.env),dossier:[{text:'A newer unrelated journal entry'}],development:[{status:'testing'}],deadline:now+25000,continuation,inspect,fetcher})
 assert.equal(result.head,'Review');assert.equal(calls,2);assert.equal(reads,1,'saved exact evidence is reused')
 assert.equal(continuation.value().turns.length,2)
})

test('an archive failure after a paid inspect keeps the answer and retries only the read',async t=>{
 let now=NOW,calls=0,reads=0;t.mock.method(Date,'now',()=>now);const f=fixture(),continuation=continuationStore()
 const fetcher:any=async()=>{calls++;return calls===1?response(JSON.stringify({kind:'replay',battleId:'battle'})):response()}
 const inspect=async()=>{reads++;if(reads===1)throw new Error('archive unavailable');return {revision:'fixed-1',frames:[{seconds:17}]}}
 await assert.rejects(()=>discussTactics({...baseDiscussion(f.env),deadline:now+25000,continuation,inspect,fetcher}),/archive unavailable/)
 assert.equal(calls,1);assert.equal(continuation.value().turns.length,1);assert.equal(Object.hasOwn(continuation.value().turns[0],'evidence'),false)
 now+=60000
 await discussTactics({...baseDiscussion(f.env),deadline:now+25000,continuation,inspect,fetcher})
 assert.equal(calls,2);assert.equal(reads,2)
})

test('a final paid response saved before an interrupted return does not call the provider again',async t=>{
 t.mock.method(Date,'now',()=>NOW);const f=fixture(),store=continuationStore();let calls=0,interrupted=true
 const continuation={read:store.read,save:async(value:any)=>{await store.save(value);if(value.turns.at(-1)?.result.inspect===null&&interrupted){interrupted=false;throw new Error('lost write acknowledgement')}}}
 const options={...baseDiscussion(f.env),deadline:NOW+25000,continuation,fetcher:async()=>{calls++;return response()}}
 await assert.rejects(()=>discussTactics(options),/lost write acknowledgement/)
 const result=await discussTactics(options)
 assert.equal(result.head,'Review');assert.equal(calls,1)
})

test('changed plan or evidence revision invalidates saved turns instead of combining incompatible context',async t=>{
 t.mock.method(Date,'now',()=>NOW);const f=fixture(),continuation=continuationStore();let calls=0
 const options={...baseDiscussion(f.env),deadline:NOW+25000,continuation,fetcher:async()=>{calls++;return response()}}
 await discussTactics(options);const original=continuation.value().identity
 await discussTactics({...options,evidenceIdentity:{battleId:'battle',revision:'fixed-2'}})
 assert.equal(calls,2);assert.notEqual(continuation.value().identity,original)
})

test('corrupt or oversized continuation is rejected before any paid request',async t=>{
 t.mock.method(Date,'now',()=>NOW);const f=fixture(),continuation=continuationStore();let calls=0
 const options={...baseDiscussion(f.env),deadline:NOW+25000,continuation,fetcher:async()=>{calls++;return response()}}
 await discussTactics(options);continuation.value().input[1].content='corrupt saved context'
 await assert.rejects(()=>discussTactics(options),{code:'AI_CONTINUATION_INVALID'})
 assert.equal(calls,1)
 const oversized=continuationStore()
 await assert.rejects(()=>discussTactics({...options,continuation:oversized,dossier:[{text:'x'.repeat(140000)}]}),{code:'AI_CONTINUATION_INVALID'})
 assert.equal(calls,1)
})

test('changing the selected language cannot reuse a prior-language saved final answer',async t=>{
 t.mock.method(Date,'now',()=>NOW);const f=fixture(),continuation=continuationStore();let calls=0
 const {withGameLocale}=await import('../shared/language.mjs')
 const options={...baseDiscussion(f.env),deadline:NOW+25000,continuation,fetcher:async()=>{calls++;return response()}}
 await discussTactics({...options,env:withGameLocale(f.env,'ru')})
 const previous=continuation.value().identity
 await discussTactics({...options,env:withGameLocale(f.env,'uk')})
 assert.equal(calls,2);assert.notEqual(continuation.value().identity,previous)
})
