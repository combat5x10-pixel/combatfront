import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {withAiAccount,withAiTrial,reserveAccountAI,settleAccountAI} from '../server/ai-account-budget.mjs'

function fixture(cap=600){
 const sql=new DatabaseSync(':memory:')
 for(const name of ['0008_ai_budget','0020_ai_account_budget','0030_institution_scheduler','0031_ai_trial_budget'])sql.exec(readFileSync('drizzle/'+name+'.sql','utf8'))
 let fail:string|null=null
 const prepare=(query:string,args:unknown[]=[])=>({
  bind(...values:unknown[]){return prepare(query,values)},
  async first(){return sql.prepare(query).get(...args)??null},
  execute(){if(fail&&query.includes(fail)){fail=null;throw new Error('interrupted atomic ledger')}return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}}},
  async run(){return this.execute()},
 })
 const DB={prepare,async batch(statements:ReturnType<typeof prepare>[]){sql.exec('BEGIN');try{const results=statements.map(s=>s.execute());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}}
 const now=Date.now(),day=Math.floor(now/86400000)
 sql.prepare("INSERT INTO institution_scheduler_trials(id,uid,started_at,expires_at,cap_microusd,status) VALUES ('trial','owner',?,?,?,'active')").run(now-1000,now+86400000-1000,cap)
 sql.prepare("INSERT INTO institution_scheduler_quanta(id,trial_id,uid,slot,sequence,delivery_key,started_at,lease_until,token,status) VALUES ('quantum','trial','owner',0,0,'delivery',?,?,'lease','running')").run(now,now+120000)
 const env=withAiAccount({DB,AI_DAILY_BUDGET_USD:.01,AI_ACCOUNT_DAILY_BUDGET_USD:.005},'owner')
 const scoped=withAiTrial(env,{trialId:'trial',quantumId:'quantum'})
 return {sql,env,scoped,now,day,failOnce:(query:string)=>{fail=query},trial:()=>sql.prepare("SELECT * FROM institution_scheduler_trials WHERE id='trial'").get() as any,
  global:()=>sql.prepare('SELECT * FROM ai_daily_budget WHERE day=?').get(day) as any,
  row:(id:string)=>sql.prepare('SELECT * FROM ai_budget_reservations WHERE id=?').get(id) as any}
}

test('trial cap is atomic under concurrent starts and independent from chat attribution',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const attempts=await Promise.allSettled([reserveAccountAI(f.scoped,f.day,400,'one'),reserveAccountAI(f.scoped,f.day,400,'two')])
 assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1)
 assert.equal(attempts.filter(x=>x.status==='rejected').length,1)
 assert.equal(f.trial().reserved,400)
 await reserveAccountAI(f.env,f.day,300,'player-chat')
 assert.equal(f.trial().reserved,400);assert.equal(f.global().reserved,700)
 assert.equal(f.row('player-chat').trial_id,null)
 assert.deepEqual(await reserveAccountAI(f.scoped,f.day,400,'one'),{id:'one',acquired:false})
 assert.equal(f.trial().reserved,400)
})

test('UTC daily rollover does not reset the 24-hour trial allowance',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 await reserveAccountAI(f.scoped,f.day,400,'before-midnight')
 await reserveAccountAI(f.scoped,f.day+1,200,'after-midnight')
 await assert.rejects(()=>reserveAccountAI(f.scoped,f.day+1,1,'over'),{status:429})
 assert.equal(f.trial().reserved,600)
 assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM ai_daily_budget').get()!.n,2)
})

test('trial admission rejects expiry, paused work, stale lease and different owner',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const badOwner=withAiAccount(f.scoped,'someone-else')
 await assert.rejects(()=>reserveAccountAI(badOwner,f.day,10,'wrong-owner'),{status:429})
 f.sql.prepare("UPDATE institution_scheduler_quanta SET lease_until=?").run(f.now-1)
 await assert.rejects(()=>reserveAccountAI(f.scoped,f.day,10,'stale'),{status:429})
 f.sql.prepare("UPDATE institution_scheduler_quanta SET lease_until=?,status='completed'").run(f.now+120000)
 await assert.rejects(()=>reserveAccountAI(f.scoped,f.day,10,'finished'),{status:429})
 f.sql.prepare("UPDATE institution_scheduler_quanta SET status='running'").run()
 f.sql.prepare("UPDATE institution_scheduler_trials SET status='paused'").run()
 await assert.rejects(()=>reserveAccountAI(f.scoped,f.day,10,'paused'),{status:429})
 t.mock.method(Date,'now',()=>f.now+86400000)
 f.sql.prepare("UPDATE institution_scheduler_trials SET status='active'").run()
 await assert.rejects(()=>reserveAccountAI(f.scoped,f.day,10,'expired'),{status:429})
 assert.equal(f.trial().reserved,0)
 assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM ai_budget_reservations').get()!.n,0)
})

test('string fields cannot forge scope or escape an existing authenticated trial',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 assert.throws(()=>withAiTrial({DB:f.env.DB},{trialId:'trial',quantumId:'quantum'}),{status:401})
 const forged={...f.env,trialId:'trial',quantumId:'quantum',AI_TRIAL_ID:'trial','authenticated-ai-trial':{trialId:'trial',quantumId:'quantum'}}
 await reserveAccountAI(forged,f.day,700,'ordinary')
 assert.equal(f.trial().reserved,0);assert.equal(f.row('ordinary').trial_id,null)
 const retained={...f.scoped,trialId:null,quantumId:null,AI_TRIAL_ID:null}
 await assert.rejects(()=>reserveAccountAI(retained,f.day,700,'escape'),{status:429})
 assert.equal(f.row('escape'),undefined)
})

test('trial and global settlement are fenced, atomic, attributable and allowed after expiry',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const reservation=await reserveAccountAI(f.scoped,f.day,400,'paid',{model:'test-model',task:'tactical_discussion',inputPrice:.1,outputPrice:.5})
 t.mock.method(Date,'now',()=>f.now+86400000)
 f.sql.prepare("UPDATE institution_scheduler_trials SET status='expired'").run()
 f.sql.prepare("UPDATE institution_scheduler_quanta SET status='completed'").run()
 await settleAccountAI(f.env,f.day,400,30,{},reservation)
 assert.equal(f.trial().reserved,400,'Losing trusted trial scope cannot settle only one ledger')
 f.failOnce('UPDATE institution_scheduler_trials')
 await assert.rejects(()=>settleAccountAI(f.scoped,f.day,400,30,{input_tokens:100,output_tokens:40},reservation),/interrupted/)
 assert.equal(f.global().reserved,400);assert.equal(f.global().spent,0);assert.equal(f.trial().reserved,400)
 const metadata={chargeKind:'usage',providerResponseId:'provider-response'}
 await settleAccountAI(f.scoped,f.day,400,30,{input_tokens:100,output_tokens:40},reservation,metadata)
 await settleAccountAI(f.scoped,f.day,400,30,{input_tokens:100,output_tokens:40},reservation,metadata)
 assert.equal(f.trial().reserved,0);assert.equal(f.trial().spent,30);assert.equal(f.global().spent,30)
 const row=f.row('paid')
 assert.equal(row.trial_id,'trial');assert.equal(row.quantum_id,'quantum');assert.equal(row.model,'test-model')
 assert.equal(row.input_price,.1);assert.equal(row.output_price,.5);assert.equal(row.input_tokens,100);assert.equal(row.output_tokens,40)
 assert.equal(row.charge_kind,'usage');assert.equal(row.provider_response_id,'provider-response');assert.ok(row.settled_at>=row.created_at)
})

test('unknown outcomes remain conservatively charged and cannot gain a fresh trial reserve',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const reservation=await reserveAccountAI(f.scoped,f.day,600,'uncertain')
 await assert.rejects(()=>reserveAccountAI(f.scoped,f.day,1,'while-unknown'),{status:429})
 await settleAccountAI(f.scoped,f.day,600,600,{},reservation,{chargeKind:'conservative'})
 assert.equal(f.trial().spent,600);assert.equal(f.row('uncertain').charge_kind,'conservative')
 await assert.rejects(()=>reserveAccountAI(f.scoped,f.day,1,'after-unknown'),{status:429})
})

test('interrupted trial reservation rolls back all three counters and reservation row',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 f.failOnce('UPDATE institution_scheduler_trials')
 await assert.rejects(()=>reserveAccountAI(f.scoped,f.day,400,'interrupted'),/interrupted/)
 assert.equal(f.global(),undefined);assert.equal(f.trial().reserved,0);assert.equal(f.row('interrupted'),undefined)
 await reserveAccountAI(f.scoped,f.day,400,'interrupted')
 assert.equal(f.trial().reserved,400);assert.equal(f.global().reserved,400)
})
