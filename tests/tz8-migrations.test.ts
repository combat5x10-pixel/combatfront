import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'

test('TZ8 migrations are additive and preserve exact legacy profiles, history and investigations',()=>{
 const db=new DatabaseSync(':memory:')
 try {
  const sqls=readdirSync('drizzle').filter(name=>/^\d+.*\.sql$/.test(name)).sort()
  for(const name of sqls.filter(name=>Number(name.slice(0,4))<15))db.exec(readFileSync('drizzle/'+name,'utf8'))
  const payload=JSON.stringify({version:7,tournaments:[{id:'active',checkpoint:{tick:420,reserves:{blue:0,red:300}}}],history:'История не удаляется'})
  db.prepare('INSERT INTO academy_accounts(uid,payload,version,updated_at) VALUES(?,?,7,1)').run('owner',payload)
  db.prepare('INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,?,?,?,1,1)').run('owner','job','historical',payload)
  db.prepare('INSERT INTO service_investigations(uid,id,battle_id,mode,payload,version,updated_at) VALUES(?,?,?,?,?,7,1)').run('owner','case','battle','battalion',payload)
  db.prepare("INSERT INTO messenger_turns(uid,id,session,thread,state,result,updated_at) VALUES('owner','turn','session','staff','done',?,1)").run(payload)
  db.exec("INSERT INTO player_registry_battles(uid,mode,id,outcome,finished_at,source_priority) VALUES('owner','training','old','victory',123,1)")
  const metadataColumns=new Set([
   'ALTER TABLE messenger_turns ADD COLUMN intent_hash TEXT',
   "ALTER TABLE player_registry_battles ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'legacy_unverified'",
   "ALTER TABLE player_registry_battles ADD COLUMN verification TEXT NOT NULL DEFAULT 'unverified'",
  ])
  // These additions record attribution without changing any existing amount,
  // owner, reservation state, token count or account balance.
  const budgetMetadataColumns=new Set([
   'trial_id text','quantum_id text','model text','task text','input_price real','output_price real',
   'created_at integer NOT NULL DEFAULT 0','settled_at integer',
   'input_tokens integer NOT NULL DEFAULT 0','output_tokens integer NOT NULL DEFAULT 0',
   'provider_response_id text','charge_kind text',
  ].map(column=>'ALTER TABLE ai_budget_reservations ADD COLUMN '+column))
  for(const name of sqls.filter(name=>Number(name.slice(0,4))>=15)){
   const sql=readFileSync('drizzle/'+name,'utf8').replace(/--[^\n]*/g,'')
   for(const statement of sql.split(';')){
    if(name==='0022_backend_integrity.sql'&&metadataColumns.has(statement.trim()))continue
    if(name==='0031_ai_trial_budget.sql'&&budgetMetadataColumns.has(statement.trim()))continue
    // Foreign-key actions declared by a new table do not mutate existing rows.
    const ddl=/^\s*CREATE\s+TABLE\b/i.test(statement)
     ? statement.replace(/\bON\s+(?:UPDATE|DELETE)\s+(?:NO ACTION|RESTRICT|CASCADE|SET (?:NULL|DEFAULT))\b/gi,'')
     : statement
    assert.doesNotMatch(ddl,/\b(?:DROP|DELETE|UPDATE|REPLACE|ALTER)\b/i,`${name} must not rewrite legacy data`)
   }
   db.exec(sql)
   if(name==='0020_ai_account_budget.sql'){
    db.exec("INSERT INTO ai_account_daily_budget(uid,day,reserved,spent,requests,input_tokens,output_tokens) VALUES('owner',12,700,1300,2,100,50)")
    db.exec("INSERT INTO ai_budget_reservations(id,uid,day,amount,status,spent) VALUES('old-held','owner',12,700,'held',0),('old-settled','owner',12,2000,'settled',1300)")
   }
  }
  for(const table of ['academy_accounts','academy_history','service_investigations'])assert.equal((db.prepare(`SELECT payload FROM ${table} WHERE uid=?`).get('owner') as any).payload,payload)
  assert.deepEqual({...db.prepare("SELECT result,intent_hash FROM messenger_turns WHERE uid='owner' AND id='turn'").get()},{result:payload,intent_hash:null})
  assert.deepEqual({...db.prepare("SELECT outcome,finished_at,source_priority,source_kind,verification FROM player_registry_battles WHERE uid='owner' AND id='old'").get()},
   {outcome:'victory',finished_at:123,source_priority:1,source_kind:'legacy_unverified',verification:'unverified'})
  assert.deepEqual({...db.prepare("SELECT * FROM ai_account_daily_budget WHERE uid='owner' AND day=12").get()},
   {uid:'owner',day:12,reserved:700,spent:1300,requests:2,input_tokens:100,output_tokens:50})
  assert.deepEqual(db.prepare("SELECT id,uid,day,amount,status,spent,trial_id,quantum_id FROM ai_budget_reservations ORDER BY id").all().map(row=>({...row})),[
   {id:'old-held',uid:'owner',day:12,amount:700,status:'held',spent:0,trial_id:null,quantum_id:null},
   {id:'old-settled',uid:'owner',day:12,amount:2000,status:'settled',spent:1300,trial_id:null,quantum_id:null},
  ])
  for(const table of ['development_tasks','development_attempts','institutional_events','tactical_candidates','tactical_observations','tactical_rechecks'])assert.equal((db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as any).n,0)
 }finally{db.close()}
})
