import assert from 'node:assert/strict'
import {test} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {handleEnemyReports} from '../server/enemy-reports.mjs'
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'
import {handleServiceInvestigations} from '../server/service-investigations.mjs'
import {buildEnemyBattleReport} from '../src/game/enemy/battle-report'

function setup(){
 const sqlite=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync(`drizzle/${file}`,'utf8'))
 const db={async batch(statements:any[]){sqlite.exec('BEGIN');try{const results=await Promise.all(statements.map(s=>s.run()));sqlite.exec('COMMIT');return results}catch(error){sqlite.exec('ROLLBACK');throw error}},prepare(sql:string){let values:any[]=[];return {bind(...v:any[]){values=v;return this},async first(){return sqlite.prepare(sql).get(...values)??null},async all(){return {results:sqlite.prepare(sql).all(...values)}},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...values).changes)}}}}}}
 return {sqlite,db}
}
const subject={id:'gun-1',kind:'artillery_loss',title:'Потеря орудия',summary:'Повторный удар уничтожил орудие.',action:'Орудие оставалось на позиции.',consequence:'Уничтожено орудие.',opportunity:'В записи есть интервал для перемещения.',question:'Почему позиция не менялась?',startSeconds:10,endSeconds:30,evidence:[{id:'hit-1',kind:'artillery_hit',seconds:10,endSeconds:30,entityIds:['gun-blue'],eventIds:['hit-1','hit-2'],description:'Записаны два попадания.',scope:'artillery'}],checks:['Уточнить огневую задачу и возможность перемещения.']}
const request=()=>new Request('https://game.test/api/brigade/reports',{method:'POST'})
const list=(db:unknown,uid='owner',body?:unknown)=>handleServiceInvestigations(new Request('https://game.test/api/service-investigations',{method:body?'POST':'GET',headers:{Authorization:'Bearer token'},...(body?{body:JSON.stringify(body)}:{})}),{DB:db},{verifyPlayer:async()=>({uid}),now:()=>5000})

for(const mode of ['training','online','brigade'] as const)test(`${mode}: saving opens no service case; saved dossiers and explanations stay readable and immutable`,async t=>{
 const {sqlite,db}=setup();t.after(()=>sqlite.close())
 const id=mode==='training'?'TRAIN-service-flow':`${mode}-service-flow`
 const battalion=buildEnemyBattleReport({id,roomCode:id,mode:mode==='training'?'training':'online',side:'blue',mapId:'mining-v1',opponentName:'ИИ',outcome:'defeat',reason:'captured',ownLosses:300,enemyLosses:10,finishedAt:1000,durationSeconds:90,replayAvailable:false},null)
 const report:any=mode==='brigade'?{id,count:3,battleMode:'brigade',side:'blue',title:'Последний бой',finishedAt:1000,durationSeconds:90,conclusion:'Поражение',insights:[],notes:[],events:[],reviewSubjectsRevision:2,reviewSubjects:[subject]}
  :{...battalion,tactical:{reviewSubjectsRevision:2,reviewSubjects:[subject]}}
 const upload=(payload:any)=>mode==='training'
  ?handleEnemyReports({request:request(),db,uid:'owner',body:{report:payload},url:new URL('https://game.test')})
  :handleBrigadeAdvisor({request:request(),env:{DB:db},uid:'owner',body:{report:payload},code:'reports',url:new URL('https://game.test'),now:2000,context:[]})
 const saved=await upload(report)
 assert.equal(saved.saved,true);assert.equal('serviceReview' in saved,false);assert.equal(saved.serviceReviewPending,undefined)
 assert.equal(Number((sqlite.prepare('SELECT COUNT(*) AS n FROM service_investigations').get() as any).n),0,'the retired VSP opens no case')
 assert.equal(Number((sqlite.prepare("SELECT COUNT(*) AS n FROM report_projection_outbox WHERE consumer='service'").get() as any).n),0)
 // A dossier saved before the merge stays readable; it accepts no new explanation.
 const caseId=(mode==='brigade'?'brigade':'battalion')+':'+id+':'+subject.id
 const dossier={id:caseId,battleId:id,mode:mode==='brigade'?'brigade':'battalion',initiator:'service',status:'awaiting_explanation',subject,explanations:[{at:1500,text:'Выполнял огневую задачу.'}]}
 sqlite.prepare('INSERT INTO service_investigations(uid,id,battle_id,mode,payload,version,updated_at) VALUES(?,?,?,?,?,1,?)').run('owner',caseId,id,dossier.mode,JSON.stringify(dossier),1500)
 const first=await (await list(db)).json();assert.equal(first.cases.length,1);assert.equal(first.cases[0].explanations[0].text,'Выполнял огневую задачу.')
 for(const body of [{action:'explain',id:caseId,version:1,text:'Новое пояснение'},{action:'open',mode:dossier.mode,battleId:id,subjectId:subject.id}]){
  const refused=await list(db,'owner',body);assert.equal(refused.status,410)
 }
 const repeated=await upload({...report,title:'Повтор'});assert.equal(repeated.saved,true)
 const after=await (await list(db)).json();assert.equal(after.cases.length,1)
 assert.deepEqual(after.cases[0].explanations,dossier.explanations);assert.equal(after.cases[0].version,1)
 assert.equal((await (await list(db,'another-owner')).json()).cases.length,0)
})
