import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createSchedulerIdentity} from '../tests/institution-scheduler-fixture.mjs';

/** Source imports share a Symbol automatically; the composed Worker used to
 * duplicate it inside AcademyServer. Exercise BOTH sides of that boundary. */
export async function verifyAiAccountWorker(api){
 const sql=new DatabaseSync(':memory:');
 try{
  for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+file,'utf8'));
  const statement=(query,values=[])=>({bind(...args){return statement(query,args)},async first(){return sql.prepare(query).get(...values)??null},async all(){return {results:sql.prepare(query).all(...values)}},execute(){return {meta:{changes:Number(sql.prepare(query).run(...values).changes)}}},async run(){return this.execute()}});
  const DB={prepare:statement,async batch(statements){sql.exec('BEGIN');try{const result=statements.map(s=>s.execute());sql.exec('COMMIT');return result}catch(error){sql.exec('ROLLBACK');throw error}}};
  const uid='emitted-budget-owner';let now=1800000000000,calls=0;
  const deps={verifyPlayer:async()=>({uid}),now:()=>now,advisor:api.handleBrigadeAdvisor,academy:api.AcademyServer.handleAcademy,tactics:api.AcademyServer.handleTactics,fetcher:async(_url,init)=>{
   calls++;const name=JSON.parse(init.body).text.format.name;
   const result=name==='tactical_discussion'?{head:'Схема обсуждена; назначение не изменено.',commander:'Проверка продолжается.',proposal:null,inspect:null,assign:false,training:null}:{replies:[{officer:'Верес',text:'Ответ по вопросу.',cells:[]}],orders:[],battleOrders:[]};
   return Response.json({status:'completed',usage:{input_tokens:10,output_tokens:2},output_text:JSON.stringify(result)});
  }};
  const cases=[
   ['advisor',{thread:'group',text:'Объясни выбор позиции.',history:[],version:0}],
   ['tactics',{action:'chat',commander:'friendly:0',mode:'battalion',text:'Почему выбрана эта позиция?'}],
   ['academy',{institution:'academy',action:'chat',commander:'friendly:0',text:'Объясни тактическую схему этого комбата'}],
  ];
  for(const cap of [0,1])for(const [route,body] of cases){
   now+=2000;
   const requestId=`emitted-scope-${route}-${cap}`,response=await api.handleBrigadeRequest(new Request('https://fixture.test/api/brigade/'+route,{method:'POST',headers:{authorization:'Bearer emitted-budget-auth'},body:JSON.stringify({...body,requestId,uid:'forged-owner',AI_ACCOUNT_UID:'forged-owner'})}),{DB,OPENAI_API_KEY:'synthetic-no-network',AI_DAILY_BUDGET_USD:10,AI_ACCOUNT_DAILY_BUDGET_USD:cap,AI_ACCOUNT_UID:'forged-owner'},deps);
   const result=await response.json();
   assert.equal(response.status,cap?200:429,`${route}: ${JSON.stringify(result)}`);
   if(!cap){assert.equal(calls,0,`${route} bypassed its account cap across the bundle boundary`);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM ai_daily_budget').get().n,0);}
  }
  assert.equal(calls,3,'Each permitted route must reach the synthetic provider exactly once');
  // The request clock and a tactical call's provider clock can cross UTC days;
  // ownership and total accounting must still agree across both ledgers.
  const accounts=sql.prepare('SELECT uid,SUM(requests) AS requests,SUM(reserved) AS reserved,SUM(spent) AS spent FROM ai_account_daily_budget GROUP BY uid').all(),global=sql.prepare('SELECT SUM(spent) AS spent FROM ai_daily_budget').get();
  assert.equal(accounts.length,1);assert.equal(accounts[0].uid,uid);assert.equal(accounts[0].requests,3);assert.equal(accounts[0].reserved,0);assert.ok(accounts[0].spent>0);assert.equal(accounts[0].spent,global.spent);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM ai_budget_reservations WHERE status='settled'").get().n,3);
  // Exercise the real emitted scheduler dispatch, Google signature validation,
  // Academy worker and automatic coaching. Only the two external transports are
  // synthetic; no auth skip or replacement worker can hide a split Symbol.
  const scheduledAt=Date.now(),identity=await createSchedulerIdentity({now:scheduledAt,trialId:'emitted-academy-trial'});
  const state=await api.AcademyServer.readAcademyState(DB,uid);
  assert.ok(state,'the preceding real Academy chat must create its account');
  state.background=true;state.computeBudget={day:Math.floor(scheduledAt/86400000),used:2048};
  state.institutionPolicies={academy:{enabled:true},staff:{enabled:false},service:{enabled:false}};
  state.trainingAuthority='respect_orders';state.jobs=[];state.tournaments=[];
  await api.AcademyServer.archiveAcademyState(DB,uid,state,scheduledAt);
  const review={evidence:{source:'championship',title:'Synthetic scheduled review',mapId:'flat-v1',result:{seconds:10},visual:{chunks:0,frames:[{seconds:0},{seconds:1}],orders:[]}},cursor:0,frames:2,events:0,first:0,last:1,gaps:0,moments:[],executionReceipt:{revision:1,state:'checked'}};
  sql.prepare('INSERT INTO tactical_reviews(uid,id,mode,status,at,payload) VALUES(?,?,?,?,?,?)').run(uid,'emitted-coaching-battle','battalion','done',scheduledAt,JSON.stringify(review));
  sql.prepare('INSERT INTO tactical_coaching(uid,id,battle_id,commander,mode,status,at) VALUES(?,?,?,?,?,?,?)').run(uid,'emitted-coaching-task','emitted-coaching-battle','enemy:4','battalion','pending',scheduledAt);
  const schedulerEnv={...identity.env,DB,INSTITUTION_ACCOUNT_UID:uid,OPENAI_API_KEY:'synthetic-no-network',AI_DAILY_BUDGET_USD:1,AI_ACCOUNT_DAILY_BUDGET_USD:.25,AI_TRIAL_ID:'forged-trial',AI_ACCOUNT_UID:'forged-owner'};
  const token=await identity.token(),request=body=>new Request(identity.env.INSTITUTION_SCHEDULER_AUDIENCE,{method:'POST',headers:{authorization:'Bearer '+token,'x-cloudscheduler-scheduletime':new Date(scheduledAt).toISOString()},body:JSON.stringify(body)});
  const dispatch=request=>api.handleGameRequest(request,schedulerEnv,{},new URL(request.url));
  const previousFetch=globalThis.fetch;let modelCalls=0,jwksReads=0;
  globalThis.fetch=async(url,init)=>{
   if(String(url)==='https://www.googleapis.com/oauth2/v3/certs'){jwksReads++;return identity.fetcher(url,init)}
   assert.equal(String(url),'https://api.openai.com/v1/responses','No live network is permitted in the emitted scheduler regression');
   modelCalls++;const input=JSON.parse(init.body);assert.equal(input.text.format.name,'tactical_discussion');
   return Response.json({id:'synthetic-scheduled-provider-receipt',status:'completed',usage:{input_tokens:10,output_tokens:2},output_text:JSON.stringify({head:'A synthetic review is saved; no policy adopted.',commander:'A paired test remains necessary.',proposal:null,inspect:null,assign:false,training:null})});
  };
  try{
   const unauth=await dispatch(new Request(identity.env.INSTITUTION_SCHEDULER_AUDIENCE,{method:'POST',headers:{'oai-authenticated-user-email':'forged-owner'},body:'{}'}));
   assert.equal(unauth.status,401);assert.equal(jwksReads,0);assert.equal(modelCalls,0);
   const forged=await dispatch(request({uid:'forged-owner',trialId:'forged-trial'}));
   assert.equal(forged.status,400);assert.equal(modelCalls,0);
   assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM institution_scheduler_trials').get().n,0,'A forged body cannot start a trial');
   const response=await dispatch(request({})),receipt=await response.json();
   assert.equal(response.status,200);assert.equal(receipt.completed,true,JSON.stringify(receipt));
   assert.equal(modelCalls,1,'The actual scheduled coaching must reach the synthetic model exactly once');
   const paid=sql.prepare('SELECT * FROM ai_budget_reservations WHERE trial_id=?').all(identity.env.INSTITUTION_SCHEDULER_TRIAL_ID);
   assert.equal(paid.length,1);assert.equal(paid[0].uid,uid);assert.equal(paid[0].quantum_id,receipt.quantum.id);
   assert.equal(paid[0].status,'settled');assert.equal(paid[0].charge_kind,'usage');assert.equal(paid[0].provider_response_id,'synthetic-scheduled-provider-receipt');
   assert.equal(paid[0].input_tokens,10);assert.equal(paid[0].output_tokens,2);assert.ok(paid[0].spent>0);
   const trial=sql.prepare('SELECT * FROM institution_scheduler_trials WHERE id=?').get(identity.env.INSTITUTION_SCHEDULER_TRIAL_ID);
   assert.equal(trial.reserved,0);assert.equal(trial.spent,paid[0].spent);assert.equal(trial.expires_at-trial.started_at,86400000);
   assert.equal(sql.prepare("SELECT status FROM tactical_coaching WHERE uid=? AND id='emitted-coaching-task'").get(uid).status,'done');
   const duplicate=await (await dispatch(request({}))).json();
   assert.equal(duplicate.duplicate,true);assert.equal(modelCalls,1,'The same scheduled delivery must not buy another review');
   assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM ai_budget_reservations WHERE uid='forged-owner' OR trial_id='forged-trial'").get().n,0);
  }finally{globalThis.fetch=previousFetch}
 }finally{sql.close()}
}
