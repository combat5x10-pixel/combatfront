import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {handleAcademy,readAcademyProgress,readOperationalAcademy} from '../server/academy'
import {ACADEMY_RULES,emptyAcademy,proposeLesson,tuningFingerprint,type AcademyState,type CommanderId,type TrialMetric,type Verification} from '../src/game/academy/domain'
import {academyProgressOverview,lessonProgress} from '../src/game/academy/progress'
import {startVerification} from '../src/game/academy/training'
import {defaultEnemyProfile,enemyDefaults,type EnemyTuning} from '../src/core/enemy-ai'

const NOW=1800000000000,UID='baseline-owner'
const metric=(score:number,scenarios:number):TrialMetric=>({score,scenarios,losses:3,gunHp:9,actions:8,errors:0,won:0,defeats:0,gunLost:0})
// Stored accepted evidence is a fixture; this test exercises the real API read
// boundary after a subsequent settings change, not the trial acceptance gate.
const proof:Verification={defenseRules:2,rulesVersion:ACADEMY_RULES,suiteVersion:3,metricVersion:3,pairs:20,
 training:{before:metric(50,12),after:metric(65,12)},holdout:{before:metric(50,8),after:metric(65,8)},
 improvement:30,accepted:true,reason:'Test fixture: accepted control series',durationMs:1,seeds:[]}

function database(){
 const sqlite=new DatabaseSync(':memory:')
 sqlite.exec('CREATE TABLE academy_accounts(uid TEXT PRIMARY KEY,payload TEXT,version INTEGER);CREATE TABLE enemy_profiles(uid TEXT PRIMARY KEY,payload TEXT);CREATE TABLE brigade_briefings(uid TEXT PRIMARY KEY,payload TEXT)')
 const statement=(sql:string,args:any[]=[])=>({bind(...values:any[]){return statement(sql,values)},
  async first(){return sqlite.prepare(sql).get(...args)??null},
  async all(){return {results:sqlite.prepare(sql).all(...args)}},
  async run(){throw new Error(`Read-only projection attempted a write: ${sql}`)},
 })
 const put=(table:string,value:unknown)=>sqlite.prepare(`INSERT OR REPLACE INTO ${table}(uid,payload) VALUES(?,?)`).run(UID,JSON.stringify(value))
 const stored=()=>String(sqlite.prepare('SELECT payload FROM academy_accounts WHERE uid=?').get(UID)!.payload)
 return {sqlite,db:{prepare:statement},put,stored}
}

for(const commander of ['enemy:4','friendly:2'] as CommanderId[])test(`${commander}: API hides an incompatible applied profile without erasing accepted evidence`,async t=>{
 const f=database();t.after(()=>f.sqlite.close())
 const enemy=defaultEnemyProfile(),friendly={group:{reservePercent:25,attackPercent:50},personal:{}}
 f.put('enemy_profiles',enemy);f.put('brigade_briefings',friendly)
 const originalBase:EnemyTuning=commander.startsWith('enemy')?enemyDefaults('basic'):(await readOperationalAcademy(f.db,UID)).friendlyBaselines!.basic![2]
 const state=emptyAcademy();state.version=1
 const lesson=proposeLesson(state,{id:'accepted-personal-lesson',kind:'rear',summary:'Control series fixture',source:{type:'exercise',id:'control-series',commander},evidenceIds:[],at:NOW})
 lesson.status='verified';lesson.verifiedBy=[commander]
 const patch={rearDefense:100},checkpoint=startVerification(originalBase,{...originalBase,...patch},'basic','rear',42)
 checkpoint.rows=Array.from({length:20},(_,index)=>({holdout:index>=12,before:metric(50,1),after:metric(65,1)}))
 checkpoint.result=proof
 state.commanders[commander].versions.basic=[{version:1,lessonIds:[lesson.id],rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(originalBase),patch,verification:proof,at:NOW}]
 state.jobs=[{id:'accepted-job',commander,difficulty:'basic',lessonId:lesson.id,state:'done',at:NOW,finishedAt:NOW,leaseUntil:0,checkpoint}]
 f.sqlite.prepare('INSERT INTO academy_accounts VALUES(?,?,?)').run(UID,JSON.stringify(state),1)
 const originalStored=f.stored()
 const get=async()=>await handleAcademy({db:f.db,uid:UID,body:{},request:new Request('https://game.test/api/academy'),now:NOW+1}) as {state:AcademyState;operational:Awaited<ReturnType<typeof readOperationalAcademy>>}
 const initial=await get()
 assert.equal(initial.operational.profiles[commander].basic?.version,1)
 assert.equal(academyProgressOverview(initial.state,'basic').confirmed,1)
 assert.equal(lessonProgress(initial.state,initial.state.lessons[0],commander,'basic').accepted,true)

 if(commander.startsWith('enemy')){
  enemy.levels.brigade.basic.officers[4]={rearDefense:originalBase.rearDefense===99?98:99};f.put('enemy_profiles',enemy)
 }else{
  f.put('brigade_briefings',{...friendly,personal:{2:{reservePercent:40}}})
 }
 const changed=await get(),operational=await readOperationalAcademy(f.db,UID),progress=await readAcademyProgress(f.db,UID,NOW+1)
 assert.equal(changed.operational.profiles[commander].basic,undefined)
 assert.equal(operational.profiles[commander].basic,undefined,'battle runtime must receive no incompatible patch')
 assert.equal(academyProgressOverview(changed.state,'basic').confirmed,0)
 assert.equal(lessonProgress(changed.state,changed.state.lessons[0],commander,'basic').accepted,false)
 assert.equal(progress.commanders.find(c=>c.id===commander)!.verified.find(v=>v.difficulty==='basic')!.lessons,0)
 const readable=lessonProgress(changed.state,changed.state.lessons[0],commander,'basic')
 assert.equal(readable.state,'incompatible')
 assert.equal(readable.verification?.accepted,true,'the lesson retains its readable accepted evidence without restoring an unsolicited receipt')
 assert.equal(readable.verification?.reason,proof.reason)
 assert.deepEqual(changed.state.chats.academy,[],'GET cannot recreate background notifications in an empty chat')
 assert.equal(changed.state.commanders[commander].versions.basic![0].verification.accepted,true,'historical proof is retained')
 assert.equal(f.stored(),originalStored,'read projection cannot revoke or rewrite the stored proof')

 f.put('enemy_profiles',defaultEnemyProfile());f.put('brigade_briefings',friendly)
 const restored=await get()
 assert.equal(restored.operational.profiles[commander].basic?.version,1,'the exact tested baseline may use its original proof again')
 assert.equal(academyProgressOverview(restored.state,'basic').confirmed,1)
 assert.equal(f.stored(),originalStored)
})
