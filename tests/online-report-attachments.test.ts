import test from 'node:test'
import assert from 'node:assert/strict'
import {verifyReportAttachments} from '../scripts/verify-report-attachments.mjs'
import {handleBrigadeRequest} from '../server/brigade.mjs'
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'
import {handleEnemyReports} from '../server/enemy-reports.mjs'
import {archiveAdvisorConversation,readMessengerArchive} from '../server/messenger-archive.mjs'
import {validReportId} from '../shared/report-schema.mjs'
import {validateAcademyBattle} from '../server/academy-battle-archive'
import {institutionReports} from '../server/institution-reports.mjs'
import {handleTactics} from '../server/tactics'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'

test('online four-character report uploads, attaches to group and officer chats, quotes and survives archive retries',()=>
 verifyReportAttachments({handleBrigadeRequest,handleBrigadeAdvisor,handleEnemyReports,archiveAdvisorConversation,readMessengerArchive}))

test('the same online identity is accepted by institutional readers and replay mirror, with owner isolation',async()=>{
 const sql=new DatabaseSync(':memory:')
 try{
  for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+f,'utf8'))
  const statement=(query:string,values:any[]=[]):any=>({bind:(...args:any[])=>statement(query,args),async first(){return sql.prepare(query).get(...values)??null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){return {meta:{changes:Number(sql.prepare(query).run(...values).changes)}}}})
  const db={prepare:statement},report={id:'3NRG',count:1,side:'red',title:'Онлайн-бой',finishedAt:5000,insights:[]}
  sql.prepare("INSERT INTO brigade_reports(uid,id,payload,notes,updated_at) VALUES(?,?,?,'[]',5000)").run('owner',report.id,JSON.stringify(report))
  assert.deepEqual(validateAcademyBattle({source:'reports',id:report.id}),{source:'reports',id:report.id})
  const selection={reportId:report.id,reportSource:'reports'}
  assert.equal((await institutionReports(db,'owner',selection))[0].id,report.id)
  await assert.rejects(()=>institutionReports(db,'other',selection),(e:any)=>e.status===404)
  const accessed:string[]=[],env={REPLAYS:{get:async(key:string)=>{accessed.push(key);return null}}}
  const input={db,uid:'owner',env,request:new Request('https://fixture.test/api/brigade/tactics',{method:'POST'}),body:{action:'replay-status',archiveSource:'reports',id:report.id,generation:'replay-generation'}}
  assert.deepEqual(await handleTactics(input),{saved:false,available:false,complete:false})
  assert.ok(accessed.includes('academy-replays/owner/reports/3NRG/manifest'))
  assert.ok(accessed.every(key=>key.includes('/owner/')),'all supported replay locations remain scoped to the report owner')
  await assert.rejects(()=>handleTactics({...input,uid:'other'}),(e:any)=>e.status===404)
  for(const id of ['abc','../x','a/bc','abcd?', 'x'.repeat(141)])assert.equal(validReportId(id),false)
 }finally{sql.close()}
})
