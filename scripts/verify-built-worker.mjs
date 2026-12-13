import {verifyReportAttachments,verifyEmittedReportStorageRecovery} from './verify-report-attachments.mjs';
import {verifyAiAccountWorker} from './verify-ai-account-worker.mjs';
import {verifyBrigadeCloudPlayback} from './verify-brigade-cloud-playback.mjs';
import {verifyMapPhotorealismWorker} from './verify-map-photorealism-worker.mjs';
import assert from 'node:assert/strict';
import {copyFileSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {resolve,dirname} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
const entry=resolve('dist/server/index.js'),source=readFileSync(entry,'utf8');
// Script-size and line-length budgets (TZ 2026-12-13, task 2). Immutable data
// lives in lazily imported modules; every emitted line stays below 100 KB.
const serverDirectory=dirname(entry),gameApiBytes=readFileSync(resolve(serverDirectory,'game-api.js')).length;
assert.ok(gameApiBytes<=4_000_000,`game-api.js is ${gameApiBytes} bytes, budget 4000000`);
const emittedModules=(function list(directory){return readdirSync(directory,{withFileTypes:true}).flatMap(item=>item.isDirectory()?list(resolve(directory,item.name)):item.name.endsWith('.js')?[resolve(directory,item.name)]:[])})(serverDirectory);
let longestLine=0;
for(const path of emittedModules)for(const line of readFileSync(path,'utf8').split('\n')){const length=Buffer.byteLength(line);if(length>longestLine)longestLine=length;assert.ok(length<=100_000,`${path} has a ${length}-byte line`)}
for(const name of ['data/brigade-terrain.js','data/advisor-context.js'])assert.ok(emittedModules.includes(resolve(serverDirectory,name)),'lazy data module missing: '+name);
const gameApiSource=readFileSync(resolve(serverDirectory,'game-api.js'),'utf8');
assert.ok(!gameApiSource.includes('BRIGADE_ADVISOR_CONTEXT=')&&!/terrain_world_default\s*=/.test(gameApiSource),'immutable data must not be compiled into game-api.js');
const worker=(await import(pathToFileURL(entry).href)).default;
const photorealismMcpMockPipeline=await verifyMapPhotorealismWorker(worker);
// Test a cold art request with no game modules or map asset files available.
const isolated=mkdtempSync(resolve(tmpdir(),'combat-art-route-'));
try{
 writeFileSync(resolve(isolated,'package.json'),'{"type":"module"}');
 for(const name of ['index.js','workshop-art.js'])copyFileSync(resolve(dirname(entry),name),resolve(isolated,name));
 const isolatedWorker=(await import(pathToFileURL(resolve(isolated,'index.js')).href)).default;
 const unauth=await isolatedWorker.fetch(new Request('https://fixture.test/api/map-art/'+'a'.repeat(64)),{},{waitUntil:()=>{}});
 assert.equal(unauth.status,401,'art auth must run independently of simulation and static assets');
 // game-api.js without its data modules: routes that do not need the data
 // still work, so the data sets are genuinely outside the script.
 copyFileSync(resolve(dirname(entry),'game-api.js'),resolve(isolated,'game-api.js'));
 const admission=await isolatedWorker.fetch(new Request('https://fixture.test/api/admission'),{MULTIPLAYER_MAX_SESSIONS:'2'},{waitUntil:()=>{}});
 assert.equal(admission.status,200,'admission must not load immutable data modules');
 await assert.rejects(isolatedWorker.fetch(new Request('https://fixture.test/api/brigade/briefing'),{},{waitUntil:task=>task.catch(()=>{})}),/brigade-terrain|advisor-context|Cannot find|not find/i,'brigade routes import the lazy data modules');
}finally{rmSync(isolated,{recursive:true,force:true})}
const table=source.slice(source.indexOf('const FILES = '),source.indexOf('function decodeBase64'));
let files=0,bytes=0;
for(const m of table.matchAll(/"([^"\n]+)":\(\)=>import\("(\.\/assets\/asset-\d+\.js)"\)/g)){
 const payload=(await import(pathToFileURL(resolve(dirname(entry),m[2])).href)).default;
 const response=await worker.fetch(new Request('https://fixture.test'+m[1]),{},{});
 assert.equal(response.status,200);const actual=Buffer.from(await response.arrayBuffer());
 assert.deepEqual(actual,Buffer.from(payload.body,'base64'));
 if(m[1].endsWith('.js'))assert.ok(!actual.toString().includes('synthetic-preview'),'QA authentication leaked into build');
 files++;bytes+=actual.length;
}
assert.ok(files>60);
for(const name of ['missing-release.js','missing-release.css','missing-release.webp']){
 for(const method of ['GET','HEAD']){
  const missing=await worker.fetch(new Request('https://fixture.test/assets/'+name+'?retry=1',{method}),{},{});
  assert.equal(missing.status,404,'unknown hashed assets must not receive the SPA entry');
  assert.equal(missing.headers.get('cache-control'),'no-store','missing assets must not poison immutable caches');
  assert.equal(missing.headers.get('content-type'),'text/plain; charset=utf-8');
  assert.equal(await missing.text(),method==='HEAD'?'':'Not found');
 }
}
const navigation=await worker.fetch(new Request('https://fixture.test/unknown-screen'),{},{});
assert.equal(navigation.status,200,'SPA navigation fallback must remain available');
assert.match(navigation.headers.get('content-type'),/^text\/html/);
const api=await worker.fetch(new Request('https://fixture.test/api/brigade/briefing'),{},{waitUntil:()=>{}});
assert.equal(api.status,503,'missing database must fail clearly');
assert.equal(globalThis.__COMBAT_BRIGADE_TERRAIN?.length,9,'brigade routes load the terrain module');
// Verify the production emitter actually routes the new admission API. Its
// public configuration read must not accidentally fall through to SPA HTML.
for(const limit of [0,2]){
 const response=await worker.fetch(new Request('https://fixture.test/api/admission'),{MULTIPLAYER_MAX_SESSIONS:String(limit)},{waitUntil:()=>{}});
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{enabled:limit>0,limit});
 assert.equal(response.headers.get('cache-control'),'no-store');
}
// The timer endpoint is genuinely routed in production, inert by default and
// rejects a forged owner header before accessing the database when enabled.
{
 const url='https://fixture.test/api/institution-scheduler/tick';
 const request=()=>new Request(url,{method:'POST',headers:{'oai-authenticated-user-email':'forged@example.test'},body:'{}'});
 const disabled=await worker.fetch(request(),{},{});
 assert.deepEqual(await disabled.json(),{status:'disabled',completed:false});
 const denied=await worker.fetch(request(),{DB:{prepare(){throw Error('Unauthenticated scheduler touched DB')}},
  INSTITUTION_SCHEDULER_ENABLED:'true',INSTITUTION_ACCOUNT_UID:'worker-owner',INSTITUTION_SCHEDULER_TRIAL_ID:'worker-check',
  INSTITUTION_SCHEDULER_AUDIENCE:url,INSTITUTION_SCHEDULER_SERVICE_ACCOUNT_EMAIL:'timer@fixture.iam.gserviceaccount.com'},{});
 assert.equal(denied.status,401);
}
// Exercise the composed service route, including helpers exported from its
// separately scoped domain module. Source-module tests cannot catch a missing
// binding in the single-file production Worker.
// Written beside game-api.js so its lazy ./data imports resolve as in production.
const composedPath=resolve(serverDirectory,'game-api.verify-composed.js');
writeFileSync(composedPath,gameApiSource+'\nexport {handleServiceInvestigations,maintainServiceReadModels,AcademyServer,InstitutionScheduler,syncCampaignCareer,compactBrigadeSnapshot,restoreBrigadeSnapshot};');
let composed;try{composed=await import(pathToFileURL(composedPath).href)}finally{rmSync(composedPath,{force:true})}
const {handleServiceInvestigations,maintainServiceReadModels,handleBrigadeRequest,AcademyServer,syncCampaignCareer,compactBrigadeSnapshot,restoreBrigadeSnapshot}=composed;
await verifyReportAttachments(composed);
await verifyEmittedReportStorageRecovery(composed);
await verifyAiAccountWorker(composed);
await verifyBrigadeCloudPlayback(composed);
// The production Worker must include the same compact checkpoint codec as the client.
const roomConfig={count:9,seed:41},checkpoint={config:roomConfig,recording:{config:roomConfig,frames:[]},tick:1};
const wireCheckpoint=compactBrigadeSnapshot(checkpoint,roomConfig);
assert.deepEqual(wireCheckpoint.config,{roomConfig:1});
assert.deepEqual(restoreBrigadeSnapshot(JSON.parse(JSON.stringify(wireCheckpoint)),roomConfig),checkpoint);
assert.deepEqual(restoreBrigadeSnapshot(checkpoint,roomConfig),checkpoint);
const sqlite=new DatabaseSync(':memory:');
try{
 for(const file of readdirSync('drizzle').filter(name=>name.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+file,'utf8'));
 const statement=(sql,values=[])=>({bind(...next){return statement(sql,next)},async first(){return sqlite.prepare(sql).get(...values)??null},async all(){return {results:sqlite.prepare(sql).all(...values)}},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...values).changes)}}}});
 const env={DB:{prepare:statement}},deps={verifyPlayer:async()=>({uid:'worker-check'}),now:()=>1000};
 // The real composed development route must use authenticated ownership, even
 // when a caller supplies another uid in its URL.
 for(const uid of ['worker-check','other-owner'])sqlite.prepare('INSERT INTO development_tasks(uid,id,revision,status,commander,source_institution,updated_at,payload) VALUES(?,?,1,?,?,?,?,?)').run(uid,'task-'+uid,'created','friendly:0','academy',500,JSON.stringify({taskId:'task-'+uid,sourceMode:'battalion'}));
 const developmentResponse=await handleBrigadeRequest(new Request('https://fixture.test/api/brigade/development?commander=friendly:0&mode=battalion&uid=other-owner',{headers:{authorization:'Bearer development-worker-check'}}),env,{...deps,development:AcademyServer.readDevelopmentTasks});
 assert.equal(developmentResponse.status,200);
 assert.deepEqual((await developmentResponse.json()).tasks.map(task=>task.taskId),['task-worker-check']);
 sqlite.prepare("INSERT INTO campaign_career_entries(uid,chapter,generation,item,evidence,at) VALUES('worker-check','kombat','initial','01','{}',1),('other-owner','kombat','initial','03','{}',1)").run();
 const campaignResponse=await handleBrigadeRequest(new Request('https://fixture.test/api/brigade/campaign-career?uid=other-owner',{method:'POST',headers:{authorization:'Bearer campaign-worker-check'},body:JSON.stringify({chapter:'kombat',generation:'initial',missions:[]})}),env,{...deps,campaignCareer:syncCampaignCareer});
 assert.equal(campaignResponse.status,200);
 assert.deepEqual((await campaignResponse.json()).completed,['01']);
 const call=body=>handleServiceInvestigations(new Request('https://fixture.test/api/service-investigations',{method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{})}),env,deps);
 const subject={id:'gun-loss',kind:'artillery_loss',title:'Потеря орудия',summary:'Повторный обстрел',action:'Позиция не менялась',consequence:'Орудие уничтожено',opportunity:'Можно было переместить',question:'Почему остались?',startSeconds:10,endSeconds:30,evidence:[{id:'hit',kind:'artillery_hit',seconds:10,endSeconds:30,entityIds:['gun-blue'],eventIds:['impact'],description:'Повторные попадания',scope:'artillery'}],checks:['Уточнить огневую задачу']};
 const report={id:'worker-battle',count:1,battleMode:'battalion',title:'Бой',finishedAt:500,tactical:{reviewSubjectsRevision:2,reviewSubjects:[subject]}};
 sqlite.prepare('INSERT INTO enemy_battle_reports(uid,id,payload,finished_at) VALUES(?,?,?,?)').run('worker-check',report.id,JSON.stringify(report),500);
 // The retired VSP is a read-only archive: a saved case is listed, a report
 // save opens nothing, and any new request is refused without a write.
 const saved={id:'battalion:worker-battle:gun-loss',battleId:report.id,mode:'battalion',initiator:'service',status:'awaiting_explanation',subject,explanations:[{text:'Старое пояснение',at:100}]};
 sqlite.prepare('INSERT INTO service_investigations(uid,id,battle_id,mode,payload,version,updated_at) VALUES(?,?,?,?,?,1,?)').run('worker-check',saved.id,report.id,'battalion',JSON.stringify(saved),500);
 const changes=()=>sqlite.prepare('SELECT total_changes() AS n').get().n;
 const beforeRead=changes();
 let response=await call();assert.equal(response.status,200);
 assert.equal(changes(),beforeRead,'viewing the archive does not initiate work');
 let data=await response.json();assert.equal(data.reports[0].subjects[0].id,subject.id);
 assert.equal(data.cases.length,1);assert.deepEqual(data.cases[0].explanations,saved.explanations);
 response=await handleServiceInvestigations(new Request('https://fixture.test/api/service-investigations?caseId='+encodeURIComponent(saved.id)),env,deps);assert.equal(response.status,200);
 assert.equal((await response.json()).case.id,saved.id);
 for(const body of [{action:'open',mode:'battalion',battleId:report.id,subjectId:subject.id},{action:'explain',id:saved.id,version:1,text:'Новое пояснение'}]){
  const before=changes();response=await call(body);assert.equal(response.status,410);assert.equal(changes(),before,'a retired service writes nothing');
 }
}finally{sqlite.close()}
const result={files,bytes,workerBytes:Buffer.byteLength(source),gameApiBytes,longestLine,byteIdentical:true,syntheticAuthAbsent:true,missingDatabaseStatus:api.status,serviceArchiveReadOnly:true,developmentOwnerIsolation:true,campaignOwnerIsolation:true,brigadeCheckpointCodec:true,reportAttachments:true,accountBudgetAcrossBundles:true,brigadeCloudPlayback:true,photorealismMcpMockPipeline};
console.log(JSON.stringify(result));if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(result,null,2));
