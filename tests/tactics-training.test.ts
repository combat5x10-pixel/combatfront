import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {defaultTactic} from '../src/game/tactics/domain'
import {ACADEMY_RULES} from '../src/game/academy/domain'
import {enqueueTacticalReview,processTacticalReviews,readTacticalPlans,scanReplayBlock,syncTacticalTrainingReceipts,tacticalTrainingNeed} from '../server/tactics'

function fixture(){
 const sql=new DatabaseSync(':memory:');for(const name of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+name,'utf8'))
 const writes:string[]=[]
 const statement=(query:string,args:any[]=[]):any=>({bind(...values:any[]){return statement(query,values)},async first(){return sql.prepare(query).get(...args)??null},async all(){return {results:sql.prepare(query).all(...args)}},async run(){writes.push(query);return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}}}})
 const db:any={prepare:statement,async batch(statements:any[]){sql.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}}
 return {sql,db,writes}
}
const trace=(commander:'enemy:4'|'enemy:5',sector:number)=>{const p=defaultTactic(commander,'brigade');return {side:'red',sector,events:[{seconds:1,planId:p.id,version:1,commander,branch:'opening',condition:'opening',status:'ordered',reason:'recorded'}],dropped:0}}
// Two independent districts: only district 0 contains 12 blue troops behind red.
const breached=Buffer.from([5,104,184,23,1,24,176,9]).toString('base64')
const intact=Buffer.from([5,14,184,23,1,184,176,9]).toString('base64')
const frames=[0,1].map(seconds=>({seconds,packedForces:[breached,intact],guns:[[[1,500,0,seconds?0:900,0]],[[1,500,0,900,0]]]}))

test('operational tactical plans are read-only and defaults need no account writes',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const plans=await readTacticalPlans(f.db,'owner');assert.equal(plans.length,40);assert.deepEqual(f.writes,[])
 assert.equal(f.sql.prepare("SELECT name FROM sqlite_master WHERE name='tactical_plans'").get(),undefined)
})

test('rear diagnostics are scoped to the recorded district and never invent responsibility',()=>{
 const work:any={evidence:{source:'reports'},frames:0,events:0,first:null,last:null,gaps:0,moments:[]};scanReplayBlock(work,{frames,events:[]})
 assert.equal(tacticalTrainingNeed(trace('enemy:4',0),work)?.kind,'skill-23')
 assert.equal(tacticalTrainingNeed(trace('enemy:5',1),work),undefined)
 assert.equal(tacticalTrainingNeed({...trace('enemy:4',0),sector:undefined},work),undefined)
 assert.equal(tacticalTrainingNeed({...trace('enemy:4',0),side:undefined},work),undefined)
 assert.match(tacticalTrainingNeed(trace('enemy:4',0),work)!.reason,/не доказывает.*виден/)
})

test('brigade rear breach creates one concrete internal drill; draft cannot replace the assigned plan',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const report={id:'brigade-rear-test',tacticalExecution:{'enemy:4':trace('enemy:4',0),'enemy:5':trace('enemy:5',1)}}
 f.sql.prepare('INSERT INTO brigade_reports(uid,id,payload,updated_at) VALUES(?,?,?,?)').run('owner',report.id,JSON.stringify(report),100)
 await enqueueTacticalReview(f.db,'owner',report.id,'brigade',{source:'reports',report:{id:report.id},title:'Прорыв в РО-1',visual:{chunks:0,frames,orders:[]}})
 await processTacticalReviews(f.db,'owner');await processTacticalReviews(f.db,'owner')
 const state=JSON.parse((f.sql.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get('owner') as any).payload)
 assert.equal(state.jobs.length,1);assert.equal(state.jobs[0].commander,'enemy:4')
 assert.equal(state.lessons[0].kind,'skill-23');assert.equal(state.lessons[0].assignment.issuer,'academy')
 assert.match(state.lessons[0].assignment.successCriterion,/меньше половины/)
 assert.match(state.lessons[0].assignment.successCriterion,/без ухудшения/)
 const entries=(f.sql.prepare('SELECT payload FROM tactical_journal WHERE uid=?').all('owner') as any[]).map(r=>JSON.parse(r.payload))
 assert.equal(entries.filter(e=>e.kind==='training-assignment').length,1)
 assert.equal(entries.find(e=>e.kind==='review'&&e.proposal)?.proposal.status,'experimental')
 assert.equal((await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='enemy:4'&&p.mode==='brigade')!.version,1)
 assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM tactical_plans').get()!.n,0)
 assert.equal((f.sql.prepare('SELECT COUNT(*) AS n FROM academy_accounts WHERE uid<>?').get('owner') as any).n,0)
})

test('failed drill reports its actual comparison once and preserves the current tactical revision',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const report={id:'brigade-rejected-test',tacticalExecution:{'enemy:4':trace('enemy:4',0)}}
 f.sql.prepare('INSERT INTO brigade_reports(uid,id,payload,updated_at) VALUES(?,?,?,?)').run('owner',report.id,JSON.stringify(report),100)
 await enqueueTacticalReview(f.db,'owner',report.id,'brigade',{source:'reports',report:{id:report.id},title:'Проверка прорыва',visual:{chunks:0,frames,orders:[]}})
 await processTacticalReviews(f.db,'owner')
 const state=JSON.parse((f.sql.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get('owner') as any).payload)
 state.jobs[0].state='done';state.jobs[0].finishedAt=123;state.jobs[0].checkpoint={result:{accepted:false,pairs:20,rulesVersion:ACADEMY_RULES,improvement:-5,reason:'Контроль выявил ухудшение.',holdout:{before:{score:80},after:{score:75}}}}
 f.sql.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(state),'owner')
 await syncTacticalTrainingReceipts(f.db,'owner');await syncTacticalTrainingReceipts(f.db,'owner')
 const results=(f.sql.prepare("SELECT payload FROM tactical_journal WHERE json_extract(payload,'$.kind')='training-result'").all() as any[]).map(r=>JSON.parse(r.payload))
 assert.equal(results.length,1);assert.equal(results[0].training.accepted,false)
 assert.match(results[0].text,/80\.0 → 75\.0/);assert.match(results[0].text,/действующее поведение сохранено/)
 assert.equal((await readTacticalPlans(f.db,'owner')).find(p=>p.commander==='enemy:4'&&p.mode==='brigade')!.version,1)
})

test('a queued replacement prevents a final failure receipt and an accepted historical proof is not an active profile',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const report={id:'brigade-retry-test',tacticalExecution:{'enemy:4':trace('enemy:4',0)}}
 f.sql.prepare('INSERT INTO brigade_reports(uid,id,payload,updated_at) VALUES(?,?,?,?)').run('owner',report.id,JSON.stringify(report),100)
 await enqueueTacticalReview(f.db,'owner',report.id,'brigade',{source:'reports',report:{id:report.id},title:'Повторная проверка',visual:{chunks:0,frames,orders:[]}})
 await processTacticalReviews(f.db,'owner')
 const state=JSON.parse((f.sql.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get('owner') as any).payload),first=state.jobs[0]
 first.state='failed';first.error='Правила изменились';state.jobs.push({...first,id:'replacement',state:'pending',error:undefined,at:first.at+1})
 const save=()=>f.sql.prepare('UPDATE academy_accounts SET payload=? WHERE uid=?').run(JSON.stringify(state),'owner')
 save();await syncTacticalTrainingReceipts(f.db,'owner')
 assert.equal((f.sql.prepare("SELECT COUNT(*) n FROM tactical_journal WHERE json_extract(payload,'$.kind')='training-result'").get() as any).n,0)
 state.jobs[1].state='done';state.jobs[1].checkpoint={result:{accepted:true,pairs:20,rulesVersion:ACADEMY_RULES,improvement:5,reason:'Сохранённый контроль пройден.',holdout:{before:{score:75},after:{score:80}}}}
 // No applicable BehaviorVersion exists: the accepted saved verdict alone must
 // not turn the current commander green or claim that the patch is in use.
 save();await syncTacticalTrainingReceipts(f.db,'owner')
 const receipt=JSON.parse((f.sql.prepare("SELECT payload FROM tactical_journal WHERE json_extract(payload,'$.kind')='training-result'").get() as any).payload)
 assert.equal(receipt.training.jobId,'replacement');assert.equal(receipt.training.accepted,true);assert.equal(receipt.training.current,false);assert.equal(receipt.training.version,null)
 assert.match(receipt.text,/Историческая проверка принята/)
})
