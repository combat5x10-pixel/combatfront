import test from 'node:test'
import assert from 'node:assert/strict'
import {matureAccount} from '../scripts/ai-fixture.mjs'
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'
import {handleEnemyAdvisor} from '../server/enemy-advisor.mjs'
import {archiveAdvisorConversation} from '../server/messenger-archive.mjs'
import {saveStoredReport,mergeReportEvidence} from '../server/report-storage.mjs'
import {runReportProjectionMaintenance} from '../server/report-projections.mjs'
import {readReportCatalog} from '../server/report-catalog.mjs'
import {syncRegistryReport,listPlayerRegistry,handlePlayerRegistryRequest} from '../server/player-registry.mjs'
import {handleServiceInvestigations} from '../server/service-investigations.mjs'
import {handleTrainingReplayArchive} from '../server/training-replays.mjs'
import {replayChecksum} from '../src/game/replayChunks'

const now=1800000000000
test('exact local artillery directive works without a key and despite an exhausted dialogue allowance',async t=>{
 const f=await matureAccount();t.after(()=>f.sqlite.close())
 f.sqlite.prepare('INSERT INTO brigade_advisor_usage(uid,day,count,last_at) VALUES (?,?,?,?)').run(f.uid,Math.floor(now/86400000),120,now)
 const request=new Request('https://game.test/api/brigade/advisor',{method:'POST'})
 let calls=0
 const r=await handleBrigadeAdvisor({request,env:{DB:f.DB},uid:f.uid,now,body:{thread:'group',version:1,history:[],text:'Артиллерии менять позицию до первого попадания'},code:'advisor',url:new URL(request.url),context:f.context,fetcher:async()=>{calls++;throw Error('must not call model')}})
 assert.equal(calls,0);assert.equal(r.profile.group.artilleryEarlyMove,1);assert.equal(r.version,2)
 assert.equal(f.sqlite.prepare('SELECT count FROM brigade_advisor_usage WHERE uid=?').get(f.uid).count,120)
 assert.equal(JSON.parse(f.sqlite.prepare('SELECT payload FROM brigade_briefings WHERE uid=?').get(f.uid).payload).group.artilleryEarlyMove,1)
})

test('stale valid report cannot erase late evidence; explicit newer evidence revision can correct it',async t=>{
 const f=await matureAccount();t.after(()=>f.sqlite.close())
 const report={...f.report,brigadeInvestigation:{revision:2,hypotheses:[{claim:'retained'}]},behaviorProvenance:{'friendly:0':{version:2}},enemyDebrief:{...f.report.enemyDebrief,brigadeInvestigation:{revision:2,gaps:['known gap']}}}
 await saveStoredReport(f.DB,f.uid,report,'staff',now)
 const saved=await saveStoredReport(f.DB,f.uid,f.report,'staff',now+1)
 assert.deepEqual(saved.report.brigadeInvestigation,report.brigadeInvestigation)
 assert.deepEqual(saved.report.enemyDebrief.brigadeInvestigation,report.enemyDebrief.brigadeInvestigation)
 assert.deepEqual(saved.report.behaviorProvenance,report.behaviorProvenance)
 assert.deepEqual(mergeReportEvidence(report,{...report,brigadeInvestigation:{revision:3,hypotheses:[]}}).brigadeInvestigation,{revision:3,hypotheses:[]})
 assert.throws(()=>mergeReportEvidence(report,{...report,behaviorProvenance:{'friendly:0':{version:3}}}),{code:'REPORT_EVIDENCE_CONFLICT'})
 await assert.rejects(saveStoredReport(f.DB,f.uid,{...report,title:'ПОБЕДА'},'staff',now+2),{code:'REPORT_ID_CONFLICT'})
})

test('local receipt retries commit exact settings once and preserve mixed-command limits',async t=>{
 const f=await matureAccount();t.after(()=>f.sqlite.close())
 f.sqlite.prepare('INSERT INTO brigade_advisor_usage(uid,day,count,last_at) VALUES (?,?,?,?)').run(f.uid,Math.floor(now/86400000),120,now)
 const request=new Request('https://game.test/api/brigade/advisor',{method:'POST'})
 const body={thread:'group',version:1,history:[],text:'Всем принимай решение каждые 0,7 секунды, осторожность 90',archive:{session:'session-local',requestId:'request-local'}}
 let calls=0
 const send=()=>archiveAdvisorConversation({db:f.DB,uid:f.uid,body,code:'advisor',now,run:()=>handleBrigadeAdvisor({request,env:{DB:f.DB,OPENAI_API_KEY:'fixture'},uid:f.uid,now,body,code:'advisor',url:new URL(request.url),context:f.context,deferCommit:true,fetcher:async()=>{calls++;throw Error('must not call model')}})})
 const first=await send(),retry=await send();assert.equal(calls,0);assert.equal(first.version,2);assert.equal(retry.version,2)
 assert.equal(first.profile.group.decisionMs,700);assert.notEqual(first.profile.group.caution,90)
 assert.match(first.replies[0].text,/Остальные части сообщения/)
 assert.equal(f.sqlite.prepare('SELECT version FROM brigade_briefings WHERE uid=?').get(f.uid).version,2)
 const enemy=await handleEnemyAdvisor({request,env:{DB:f.DB},uid:f.uid,now,body:{mode:'brigade',difficulty:'exam',officer:-1,version:0,history:[],text:'Всем артиллерии менять позицию до первого попадания'},code:'enemy-chat',fetcher:async()=>{calls++;throw Error('must not call model')}})
 assert.equal(enemy.profile.levels.brigade.exam.staff.artilleryEarlyMove,1);assert.equal(enemy.version,1);assert.equal(calls,0)
})

test('dialogue retry binds attachments and settings intent, exact retry does not execute twice',async t=>{
 const f=await matureAccount();t.after(()=>f.sqlite.close());let calls=0
 const body={thread:'group',text:'Разбери этот бой',reportId:'BR-verification-1',archive:{session:'session-intent',requestId:'request-intent'},version:1,history:[]}
 const run=async()=>{calls++;return {replies:[{officer:'Верес',text:'Ответ'}],accepted:[],profile:{},version:1}}
 const send=(b:any)=>archiveAdvisorConversation({db:f.DB,uid:f.uid,body:b,code:'advisor',now,run})
 const first=await send(body);assert.deepEqual(await send({...body}),JSON.parse(JSON.stringify(first)))
 for(const change of [{reportId:'BR-verification-2'},{version:2},{replyTo:{id:'quoted-message',speaker:'Верес',text:'другой контекст'}},{map:{district:0,strokes:[]}},{profile:{changed:true}},{situation:{seconds:30}}])await assert.rejects(send({...body,...change}),{status:409})
 assert.equal(calls,1)
})

test('report catalog returns only metadata and traverses more than the former hard cap with stable ties',async t=>{
 const f=await matureAccount();t.after(()=>f.sqlite.close())
 for(let i=0;i<310;i++){const id='CAT-'+String(i).padStart(4,'0'),report={...f.report,id,finishedAt:now,conclusion:'x'.repeat(10000)};f.sqlite.prepare('INSERT INTO brigade_reports(uid,id,payload,notes,updated_at) VALUES (?,?,?,?,?)').run(f.uid,id,JSON.stringify(report),'[]',now)}
 let cursor:string|null=null;const ids=new Set<string>();let pages=0
 do{const result=await readReportCatalog(f.DB,f.uid,'staff',new URL('https://game.test/?limit=37'+(cursor?'&cursor='+encodeURIComponent(cursor):'')));pages++
  assert.ok(result.reports.length<=37);for(const r of result.reports){assert.equal('payload' in r,false);assert.equal('conclusion' in r,false);assert.equal(ids.has(r.id),false);ids.add(r.id)}cursor=result.cursor
 }while(cursor)
 assert.equal(ids.size,350);assert.ok(pages>1)
 assert.equal((await readReportCatalog(f.DB,'other','staff',new URL('https://game.test/'))).reports.length,0)
})

test('durable projections retry a failed consumer and same report does not enqueue twice',async t=>{
 const f=await matureAccount();t.after(()=>f.sqlite.close());const report={...f.report,id:'OUTBOX-test'}
 await saveStoredReport(f.DB,f.uid,report,'staff',now)
 let fail=true;const db={...f.DB,prepare(sql:string){if(fail&&sql.startsWith('INSERT INTO commander_experience')){fail=false;throw Error('induced memory outage')}return f.DB.prepare(sql)}}
 const first=await runReportProjectionMaintenance(db,f.uid,{now,reportId:report.id,kind:'staff'})
 assert.equal(first.failed,1);assert.equal(first.pending,1)
 const retry=await runReportProjectionMaintenance(db,f.uid,{now:now+2000,reportId:report.id,kind:'staff'})
 assert.equal(retry.pending,0);assert.equal(retry.completed,1)
 await saveStoredReport(f.DB,f.uid,report,'staff',now+3000)
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM report_projection_outbox WHERE uid=? AND report_id=? AND state='pending'").get(f.uid,report.id).n,0)
 assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM commander_experience WHERE uid=? AND id=?').get(f.uid,report.id).n,1)
})

test('public client reports remain unverified and GET screens make no writes',async t=>{
 const f=await matureAccount();t.after(()=>f.sqlite.close())
 await syncRegistryReport(f.DB,f.uid,{...f.report,title:'ПОБЕДА',verification:'server_verified'},now)
 const all=await listPlayerRegistry(f.DB,new URLSearchParams({mode:'brigade'}));assert.ok(all.rows.length>0)
 const verified=await listPlayerRegistry(f.DB,new URLSearchParams({mode:'brigade',scope:'verified'}));assert.equal(verified.rows.length,0);assert.equal(verified.total,0)
 const db={...f.DB,prepare(sql:string){assert.doesNotMatch(sql.trim(),/^(?:CREATE|INSERT|UPDATE|DELETE|ALTER)/i);return f.DB.prepare(sql)},async batch(){throw Error('GET attempted batch')}}
 const deps={verifyPlayer:async()=>({uid:f.uid}),now:()=>now}
 assert.equal((await handleServiceInvestigations(new Request('https://game.test/api/service-investigations',{headers:{authorization:'Bearer fixture'}}),{DB:db},deps)).status,200)
 assert.equal((await handlePlayerRegistryRequest(new Request('https://game.test/api/player-registry'),{DB:db},deps)).status,200)
})

test('a failed outbox transaction cannot leave a report without delivery intents',async t=>{
 const f=await matureAccount();t.after(()=>f.sqlite.close())
 const db={...f.DB,batch:(statements:any[])=>f.DB.batch([...statements,{async run(){throw Error('induced transaction failure')}}])}
 await assert.rejects(saveStoredReport(db,f.uid,{...f.report,id:'ROLLBACK-report'},'staff',now),/induced transaction failure/)
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM brigade_reports WHERE id='ROLLBACK-report'").get().n,0)
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM report_projection_outbox WHERE report_id='ROLLBACK-report'").get().n,0)
})

test('a late expired projection worker cannot strand the latest revision behind its old effect',async t=>{
 const f=await matureAccount();t.after(()=>f.sqlite.close());const report={...f.report,id:'LEASE-report',title:'ПОРАЖЕНИЕ'}
 await saveStoredReport(f.DB,f.uid,report,'staff',now)
 let unblock!:()=>void,started!:()=>void,block=true
 const waiting=new Promise<void>(resolve=>unblock=resolve),entered=new Promise<void>(resolve=>started=resolve)
 const db={...f.DB,prepare(sql:string){const statement=f.DB.prepare(sql);if(!sql.startsWith('INSERT INTO commander_experience'))return statement
  return {bind(...args:any[]){statement.bind(...args);return this},async run(){if(block){block=false;started();await waiting}return statement.run()}}
 }}
 const old=runReportProjectionMaintenance(db,f.uid,{now,limit:1,reportId:report.id,kind:'staff'});await entered
 const next=structuredClone(report);next.insights[0].observation='Новое доказательство'
 await saveStoredReport(f.DB,f.uid,next,'staff',now+1)
 await runReportProjectionMaintenance(db,f.uid,{now:now+60001,reportId:report.id,kind:'staff'})
 unblock();await old
 assert.equal((await runReportProjectionMaintenance(db,f.uid,{now:now+60002,reportId:report.id,kind:'staff'})).pending,0)
 const memory=JSON.parse(f.sqlite.prepare('SELECT payload FROM commander_experience WHERE uid=? AND id=?').get(f.uid,report.id).payload)
 assert.equal(memory.sides.friendly.staff.lessons[0].fact,'Новое доказательство')
})

test('saved notes retain a durable memory retry after a projection outage',async t=>{
 const f=await matureAccount();t.after(()=>f.sqlite.close());let fail=true
 const db={...f.DB,prepare(sql:string){if(fail&&sql.startsWith('INSERT INTO commander_experience')){fail=false;throw Error('induced memory outage')}return f.DB.prepare(sql)}}
 const request=new Request('https://game.test/api/brigade/reports',{method:'POST'})
 const response=await handleBrigadeAdvisor({request,url:new URL(request.url),env:{DB:db},uid:f.uid,now,code:'reports',body:{id:f.report.id,note:'Новая сохраняемая заметка'},context:[]})
 assert.equal(response.saved,true);assert.equal(response.notes.length,1);assert.equal(response.projection.failed,1)
 assert.equal((await runReportProjectionMaintenance(db,f.uid,{now:now+2000,reportId:f.report.id,kind:'staff'})).pending,0)
 const memory=JSON.parse(f.sqlite.prepare('SELECT payload FROM commander_experience WHERE uid=? AND id=?').get(f.uid,f.report.id).payload)
 assert.ok(memory.sides.friendly.staff.notes.includes('Новая сохраняемая заметка'))
})

test('optional maintenance distinguishes an old schema from other storage failures',async t=>{
 const f=await matureAccount();t.after(()=>f.sqlite.close());f.sqlite.exec('DROP TABLE report_projection_outbox')
 assert.equal((await runReportProjectionMaintenance(f.DB,f.uid,{now})).unavailable,'schema_not_applied')
 await assert.rejects(runReportProjectionMaintenance({prepare(){throw Error('storage offline')}},f.uid,{now}),/storage offline/)
})

test('server rejects a corrupted replay block before any storage write',async()=>{
 const objects=new Map<string,any>(),bucket={async head(k:string){return objects.get(k)},async put(k:string,body:string,o:any){objects.set(k,{body,customMetadata:o.customMetadata});return {etag:'1'}}}
 const frames=[{terrainRules:2,tick:0,seconds:0,forces:[],artillery:[]}],events:any[]=[]
 const chunk={revision:2,generationId:'test-generation',index:0,frames,events,frameCount:1,eventCount:0,checksum:replayChecksum({frames,events})}
 const url=new URL('https://game.test/api/brigade/training-replays')
 const send=(c:any)=>handleTrainingReplayArchive({request:new Request(url,{method:'POST'}),env:{REPLAYS:bucket},uid:'owner',body:{id:'TRAIN-test',generation:'test-generation',kind:'chunk',chunk:c},url})
 await assert.rejects(send({...chunk,frames:[{...frames[0],tick:2}]}),{status:400,code:'REPLAY_CHUNK_CHECKSUM'})
 assert.equal(objects.size,0);assert.deepEqual(await send(chunk),{saved:true});assert.equal(objects.size,1)
})
