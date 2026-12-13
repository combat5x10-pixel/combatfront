import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleAcademy,publishServiceProgress} from '../server/academy'
import {archiveAcademyState} from '../server/academy-history.mjs'
import {encodeStoredReport} from '../server/report-storage.mjs'
import {appendInstitutionMessage,championshipMessage,presentInstitutionMessages,readInstitutionBattle,verificationMessage} from '../server/institution-messages'
import {ACADEMY_RULES,emptyAcademy,proposeLesson,type AcademyJob,type TrialMetric,type Verification} from '../src/game/academy/domain'
import {createTournament,tournamentFixtures,type TournamentBout} from '../src/game/academy/benchmarks'

function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync('drizzle/0013_academy.sql','utf8'));sql.exec('CREATE TABLE brigade_reports(uid TEXT,id TEXT,payload TEXT);CREATE TABLE enemy_battle_reports(uid TEXT,id TEXT,payload TEXT);CREATE TABLE enemy_profiles(uid TEXT,payload TEXT);CREATE TABLE brigade_briefings(uid TEXT,payload TEXT);CREATE TABLE commander_experience(uid TEXT,id TEXT,mode TEXT,payload TEXT,finished_at INTEGER);CREATE TABLE service_investigations(uid TEXT,id TEXT,battle_id TEXT,mode TEXT,payload TEXT,updated_at INTEGER)')
 const db:any={prepare(query:string){const statement=sql.prepare(query);let args:any[]=[];return{bind(...values:any[]){args=values;return this},async first(){return statement.get(...args)??null},async all(){return{results:statement.all(...args)}},async run(){return{meta:{changes:Number(statement.run(...args).changes)}}}}},async batch(statements:any[]){sql.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}}
 const get=(suffix='')=>handleAcademy({db,uid:'owner',body:{},request:new Request(`https://game.test/api/brigade/academy${suffix}`),now:1800000000000})
 const stored=()=>JSON.parse((sql.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get('owner') as any).payload)
 return{db,sql,get,stored}
}
const battleId='br-2358822045-9-mvgbdl6l',finishedAt=1792488000000
const report={id:battleId,battleMode:'brigade',count:9,title:'ПОРАЖЕНИЕ',finishedAt}
const oldStaff={id:'old-staff',at:finishedAt+1,role:'assistant' as const,text:`Материалы боя ${battleId} переданы Академии. Наблюдаемые недостатки проверяются в симуляциях; гипотезы не считаются освоенным уроком.`}
const caseId=`brigade:${battleId}:brigade-artillery-2-6447`
const serviceCase={id:caseId,battleId,mode:'brigade',status:'closed_training_required',openedAt:finishedAt,updatedAt:finishedAt+100,subject:{title:'Орудие оставлено под ударом',consequence:'Орудие потеряно после обнаружения противником.'},explanations:[{at:finishedAt+20,text:'Приказал отходить'}],correctiveTasks:[{id:'task',kind:'rear',summary:'Сохранение артиллерии',status:'queued'}]}
const oldService={id:`service-case:${caseId}`,at:finishedAt+1,role:'assistant' as const,text:`По бою ${battleId} есть проверка ${caseId}. Статус: awaiting_explanation. Итог и доказательства доступны в реестре.`}

test('owner-scoped battle labels survive packed report storage and never borrow another owner date',async()=>{const f=fixture();try{
 const packed=await encodeStoredReport({...report,notes:'large'.repeat(50000)})
 f.sql.prepare('INSERT INTO brigade_reports VALUES(?,?,?)').run('owner',battleId,packed)
 f.sql.prepare('INSERT INTO brigade_reports VALUES(?,?,?)').run('other','foreign',JSON.stringify({...report,id:'foreign'}))
 const label=await readInstitutionBattle(f.db,'owner',battleId)
 assert.equal(label?.title,'Бой бригады · ПОРАЖЕНИЕ');assert.equal(label?.finishedAt,finishedAt);assert.equal(label?.source,'reports')
 assert.equal(await readInstitutionBattle(f.db,'owner','foreign'),undefined)
 f.sql.prepare('INSERT INTO enemy_battle_reports VALUES(?,?,?)').run('owner','TRAIN-code',JSON.stringify({id:'TRAIN-code',title:'TRAIN-code',count:1,finishedAt}))
 assert.equal((await readInstitutionBattle(f.db,'owner','TRAIN-code'))?.title,'Бой комбата')
 }finally{f.sql.close()}})

test('legacy staff and VSP notifications become human cards while original records and human dialogue remain intact',async()=>{const f=fixture();try{
 f.sql.prepare('INSERT INTO brigade_reports VALUES(?,?,?)').run('owner',battleId,JSON.stringify(report))
 f.sql.prepare('INSERT INTO service_investigations VALUES(?,?,?,?,?,?)').run('owner',caseId,battleId,'brigade',JSON.stringify(serviceCase),serviceCase.updatedAt)
 const state=emptyAcademy();proposeLesson(state,{id:'lesson',kind:'rear',summary:'Проверить сохранение орудия',source:{id:battleId,type:'battle',mode:'brigade',commander:'friendly:2'},evidenceIds:['real-event'],at:finishedAt})
 const user={...oldStaff,id:'human',role:'user' as const},dialogue={...oldStaff,id:'model-dialogue',text:'Разберём ваш приказ br-2358822045-9-mvgbdl6l подробно.'}
 const original=structuredClone([oldStaff,user,dialogue])
 const messages=await presentInstitutionMessages(f.db,'owner',state,'staff',original)
 assert.match(messages[0].text,/Лис.*сохранение артиллерии/);assert.doesNotMatch(messages[0].text,/br-|TRAIN-/);assert.equal(messages[0].reportSource,'reports');assert.equal(messages[0].card?.battle?.finishedAt,finishedAt)
 assert.deepEqual(messages[1],user);assert.equal(messages[2].text,dialogue.text);assert.deepEqual(original,[oldStaff,user,dialogue])
 const [notice]=await presentInstitutionMessages(f.db,'owner',state,'service',[oldService])
 assert.match(notice.text,/Орудие потеряно/);assert.match(notice.text,/Уточните/);assert.doesNotMatch(notice.text,/br-|awaiting_explanation|Проверка завершена|Ваше пояснение получено/)
 assert.equal(notice.card?.caseId,caseId);assert.equal(notice.at,oldService.at)
 const projectedAgain=await presentInstitutionMessages(f.db,'owner',state,'service',[notice]);assert.deepEqual(projectedAgain,[notice])
 }finally{f.sql.close()}})

test('current view, read-only inbox and archive suppress legacy technical notices without rewriting storage',async()=>{const f=fixture();try{
 f.sql.prepare('INSERT INTO brigade_reports VALUES(?,?,?)').run('owner',battleId,JSON.stringify(report))
 const state=emptyAcademy();state.chats.staff=[oldStaff];await archiveAcademyState(f.db,'owner',state,finishedAt+2)
 f.sql.prepare('INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,?,?,?,?,?)').run('owner','chat:staff','archived-old',JSON.stringify({...oldStaff,id:'archived-old'}),finishedAt,finishedAt+2)
 const before=f.stored(),current=await f.get(),inbox=await f.get('?inbox=1'),history=await f.get('?history=staff')
 assert.equal(current.state.chats.staff.length,0);assert.equal(inbox.threads.find((t:any)=>t.institution==='staff').messages.length,0);assert.equal(history.entries.length,0)
 assert.deepEqual(f.stored(),before)
 const raw:any=f.sql.prepare('SELECT payload FROM academy_history WHERE id=?').get('archived-old');assert.match(JSON.parse(raw.payload).text,/br-235/)
 }finally{f.sql.close()}})

const metric=(score:number,gunHp=9):TrialMetric=>({score,losses:3,gunHp,actions:10,errors:0,won:0,defeats:0,gunLost:0,scenarios:1})
test('championship receipts explain assessed wins, real wins and draws without granting lessons',()=>{
 const run=createTournament('adaptive',123),fixture=tournamentFixtures(123,3)[0];delete run.matchRules;run.horizonSeconds=60
 const bout:TournamentBout={fixture,seconds:60,winner:null,blue:metric(60),red:metric(50),completedAt:finishedAt};run.results=[bout];run.completed=1
 const assessed=championshipMessage(run,bout,finishedAt);assert.match(assessed.text,/по учебной оценке/);assert.match(assessed.text,/60.0 \/ 100/);assert.match(assessed.text,/не означает освоения урока/);assert.equal(assessed.card?.section,'trials')
 bout.winner='red';assert.match(championshipMessage(run,bout,finishedAt).text,/по условиям боя/)
 bout.winner='draw';assert.match(championshipMessage(run,bout,finishedAt).text,/боевой ничьей/)
 const state=emptyAcademy();assert.equal(appendInstitutionMessage(state,'academy',assessed),true);assert.equal(appendInstitutionMessage(state,'academy',assessed),false);assert.equal(state.chats.academy.length,1)
})

test('reading saved matches never synthesizes unsolicited chat notifications',async()=>{const f=fixture();try{
 const state=emptyAcademy(),run=createTournament('adaptive',123),bout:TournamentBout={fixture:tournamentFixtures(123,3)[0],seconds:60,winner:null,blue:metric(60),red:metric(50),completedAt:finishedAt};delete run.matchRules;run.horizonSeconds=60;run.results=[bout];run.completed=1;state.tournaments=[run];await archiveAcademyState(f.db,'owner',state,finishedAt)
 const before=f.stored(),result=await f.get('?inbox=1'),messages=result.threads.find((t:any)=>t.institution==='academy').messages
 assert.equal(messages.length,0);assert.deepEqual(f.stored(),before)
 }finally{f.sql.close()}})

test('a passed but inactive or outdated verification never claims a currently mastered lesson',()=>{
 const state=emptyAcademy(),job:AcademyJob={id:'job',commander:'friendly:2',difficulty:'adaptive',lessonId:'lesson',state:'done',at:1,leaseUntil:0}
 const proof:Verification={defenseRules:2,rulesVersion:ACADEMY_RULES,suiteVersion:2,pairs:20,training:{before:metric(40),after:metric(50)},holdout:{before:metric(40),after:metric(50)},improvement:10,accepted:true,reason:'ok',durationMs:10,seeds:[1]}
 assert.match(verificationMessage(state,job,proof,2).text,/эта версия сейчас не применяется/)
 state.commanders[job.commander].versions.adaptive=[{version:1,lessonIds:['lesson'],rulesVersion:ACADEMY_RULES,baseline:'test',patch:{},verification:proof,at:2}]
 const accepted=verificationMessage(state,job,proof,2);assert.equal(accepted.card?.title,'Урок освоен');assert.match(accepted.text,/Победы в контрольных эпизодах/);assert.doesNotMatch(accepted.text,/оценка 40|40.0 → 50.0 из 100/)
 const old=verificationMessage(state,job,{...proof,rulesVersion:'old'},2);assert.notEqual(old.card?.title,'Урок освоен');assert.match(old.text,/нужна новая проверка/)
})

test('VSP stage receipts are factual and idempotent even after their message is archived',async()=>{const f=fixture();try{
 f.sql.prepare('INSERT INTO brigade_reports VALUES(?,?,?)').run('owner',battleId,JSON.stringify(report))
 f.sql.prepare('INSERT INTO service_investigations VALUES(?,?,?,?,?,?)').run('owner',caseId,battleId,'brigade',JSON.stringify(serviceCase),serviceCase.updatedAt)
 await publishServiceProgress(f.db,'owner',finishedAt+100);const state=f.stored(),entry=state.chats.service[0]
 assert.match(entry.auditText,/В записи нет причин решений комбата/);assert.match(entry.auditText,/результат ещё проверяется/);assert.match(entry.text,/Данных недостаточно/);assert.equal(entry.delivery.kind,'important');assert.doesNotMatch(entry.text,/улучшение подтверждено|виновен|уклонился/);assert.equal(entry.card.caseId,caseId)
 await publishServiceProgress(f.db,'owner',finishedAt+200);assert.equal(f.stored().chats.service.length,1)
 f.sql.prepare('INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,?,?,?,?,?)').run('owner','chat:service',entry.id,JSON.stringify(entry),entry.at,finishedAt+200)
 state.chats.service=[];await archiveAcademyState(f.db,'owner',state,finishedAt+200)
 await publishServiceProgress(f.db,'owner',finishedAt+300);assert.equal(f.stored().chats.service.length,0)
 const updated={...serviceCase,updatedAt:finishedAt+400,correctiveTasks:[{...serviceCase.correctiveTasks[0],status:'rejected'}]}
 f.sql.prepare('UPDATE service_investigations SET payload=?,updated_at=? WHERE uid=?').run(JSON.stringify(updated),updated.updatedAt,'owner')
 await publishServiceProgress(f.db,'owner',finishedAt+400);assert.match(f.stored().chats.service[0].auditText,/устойчивое улучшение не подтверждено/);assert.equal(f.stored().chats.service[0].delivery.kind,'internal','routine follow-ups stay out of chat')
 }finally{f.sql.close()}})

test('an answered commander inquiry publishes its factual assessment once and stays deduplicated after archival',async()=>{const f=fixture();try{
 f.sql.prepare('INSERT INTO brigade_reports VALUES(?,?,?)').run('owner',battleId,JSON.stringify(report))
 f.sql.prepare('INSERT INTO service_investigations VALUES(?,?,?,?,?,?)').run('owner',caseId,battleId,'brigade',JSON.stringify(serviceCase),serviceCase.updatedAt)
 await publishServiceProgress(f.db,'owner',finishedAt+100)
 const original=f.stored().chats.service[0]
 const summary='Комбат выполнил команду смены позиции: движок принял отход. Потерю нельзя объяснять полным бездействием.'
 const updated={...serviceCase,updatedAt:finishedAt+400,commanderInquiry:{commanderId:'friendly:2',state:'answered',answeredAt:finishedAt+400},
  supplementalReview:{at:finishedAt+400,controllerAssessment:{summary,findings:[{kind:'evacuation_started',claim:summary,evidenceIds:['recorded-move']}],unresolved:[]}},
  correctiveTasks:[{...serviceCase.correctiveTasks[0],obligation:{instruction:'Отработать выход из обнаруженной позиции с сохранением огневой поддержки.'}}]}
 f.sql.prepare('UPDATE service_investigations SET payload=?,updated_at=? WHERE uid=?').run(JSON.stringify(updated),updated.updatedAt,'owner')
 await publishServiceProgress(f.db,'owner',finishedAt+400)
 const state=f.stored(),received=state.chats.service.find((m:any)=>m.id!==original.id)
 assert.equal(state.chats.service.length,2);assert.deepEqual(state.chats.service[0],original)
 assert.ok(received.text.includes(summary));assert.match(received.auditText,/Лис: ответ по журналу получен/);assert.equal(received.delivery.kind,'internal')
 assert.match(received.auditText,/Условие отработки для Академии: Отработать выход/)
 assert.doesNotMatch(received.text,/В записи нет причин|улучшение подтверждено испытаниями/)
 assert.equal(received.at,updated.updatedAt);assert.equal(received.card.caseId,caseId)
 await publishServiceProgress(f.db,'owner',finishedAt+500);assert.equal(f.stored().chats.service.length,2)
 f.sql.prepare('INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,?,?,?,?,?)').run('owner','chat:service',received.id,JSON.stringify(received),received.at,finishedAt+600)
 state.chats.service=state.chats.service.filter((m:any)=>m.id!==received.id);await archiveAcademyState(f.db,'owner',state,finishedAt+600)
 await publishServiceProgress(f.db,'owner',finishedAt+700);assert.deepEqual(f.stored().chats.service,[original])
 // A later, actually saved revalidation is a new event even when task status
 // remains queued; maintenance itself does not create additional receipts.
 updated.updatedAt=finishedAt+800
 updated.correctiveTasks[0]={...updated.correctiveTasks[0],validation:{at:finishedAt+800}} as any
 f.sql.prepare('UPDATE service_investigations SET payload=?,updated_at=? WHERE uid=?').run(JSON.stringify(updated),updated.updatedAt,'owner')
 await publishServiceProgress(f.db,'owner',finishedAt+800);assert.equal(f.stored().chats.service.length,2)
 await publishServiceProgress(f.db,'owner',finishedAt+900);assert.equal(f.stored().chats.service.length,2)
 }finally{f.sql.close()}})

test('legacy opening notification cannot borrow a later commander reply or verdict',async()=>{const f=fixture();try{
 f.sql.prepare('INSERT INTO brigade_reports VALUES(?,?,?)').run('owner',battleId,JSON.stringify(report))
 const later={...serviceCase,commanderInquiry:{commanderId:'friendly:2',requestedAt:finishedAt+200,state:'answered',answeredAt:finishedAt+400,duty:{status:'acknowledged',acknowledgedAt:finishedAt+400}},supplementalReview:{at:finishedAt+400,controllerAssessment:{summary:'Комбат выполнил отход.'}}}
 f.sql.prepare('INSERT INTO service_investigations VALUES(?,?,?,?,?,?)').run('owner',caseId,battleId,'brigade',JSON.stringify(later),later.updatedAt)
 const [message]=await presentInstitutionMessages(f.db,'owner',emptyAcademy(),'service',[oldService])
 assert.equal(message.at,oldService.at);assert.match(message.text,/Уточните/)
 assert.doesNotMatch(message.text,/ответ по журналу получен|задача исправления доведена|Комбат выполнил отход/)
 const raw=JSON.parse(String((f.sql.prepare('SELECT payload FROM service_investigations WHERE uid=?').get('owner') as any).payload))
 assert.deepEqual(raw,later)
 later.commanderInquiry.requestedAt=finishedAt
 f.sql.prepare('UPDATE service_investigations SET payload=? WHERE uid=?').run(JSON.stringify(later),'owner')
 const [pending]=await presentInstitutionMessages(f.db,'owner',emptyAcademy(),'service',[oldService])
 assert.match(pending.auditText!,/запрошены пояснения/)
 assert.doesNotMatch(pending.text,/ответ по журналу получен|задача исправления доведена/)
 }finally{f.sql.close()}})
