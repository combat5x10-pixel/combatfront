import test from 'node:test'
import assert from 'node:assert/strict'
import {buildEnemyBattleReport,type EnemyBattleReport} from '../src/game/enemy/battle-report'
import {readOrCreateEnemyReport} from '../src/game/enemy/report-reader'
import {readOrCreateStaffReport} from '../src/game/brigade/report-reader'
import {createBrigade} from '../src/game/brigade/model'
import {ensureBrigadeRecording} from '../src/game/brigade/debrief'
import {buildBrigadeStrengthTimeline} from '../src/game/strengthTimeline'
import {staffReport,type StaffReport} from '../src/game/brigade/reports'
import type {BattleRecord,ReplayRecording} from '../src/types'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {handleEnemyReports} from '../server/enemy-reports.mjs'
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'

const record:BattleRecord={id:'TRAIN-strength',roomCode:'TRAIN-strength',mode:'training',side:'blue',mapId:'mining-v1',opponentName:'ИИ',difficulty:'exam',outcome:'victory',reason:'captured',ownLosses:10,enemyLosses:30,finishedAt:5000,durationSeconds:20,replayAvailable:true}
const replay:ReplayRecording={revision:2,authoritative:true,mapId:record.mapId,tickMs:50,durationSeconds:20,frames:[
 {tick:0,seconds:0,artillery:[],casualties:{blue:0,red:0},forces:[
  {id:'bb',side:'blue',kind:'base',troops:100,x:0,y:0},{id:'bf',side:'blue',kind:'outpost',troops:20,x:0,y:1},{id:'bc',side:'blue',kind:'column',troops:30,x:0,y:2},
  {id:'rb',side:'red',kind:'base',troops:75,x:1,y:0},{id:'rf',side:'red',kind:'outpost',troops:25,x:1,y:1},
 ]},
 {tick:400,seconds:20,artillery:[],casualties:{blue:10,red:30},forces:[
  {id:'bb',side:'blue',kind:'base',troops:50,x:0,y:0},{id:'bf',side:'blue',kind:'outpost',troops:90,x:0,y:1},
  {id:'rb',side:'red',kind:'base',troops:20,x:1,y:0},{id:'rf',side:'red',kind:'outpost',troops:50,x:1,y:1},
 ]},
]}

test('new battalion reports carry total troops from bases, positions and transit',()=>{
 const report=buildEnemyBattleReport(record,replay)
 assert.deepEqual(report.strengthTimeline?.samples.map(s=>[s.seconds,s.blue,s.red]),[[0,150,100],[20,140,70]])
 assert.ok(JSON.stringify(report).length<350000)
 assert.equal(buildEnemyBattleReport(record,null).strengthTimeline,undefined)
})

test('selecting an old enemy report upgrades causal conclusions once while preserving identity and notes',async()=>{
 let saved=buildEnemyBattleReport(record,null),reads=0,writes=0
 saved={...saved,title:'Историческое название',conclusion:'Исторический вывод',notes:[{id:'player-note',at:123,text:'Заметка игрока',source:'user'}]}
 const original=saved
 const store={readSaved:async()=>saved,findRecord:async()=>{throw new Error('Should not rebuild a saved report')},readReplay:async()=>{reads++;return replay},save:async(report:EnemyBattleReport)=>{writes++;saved=report}}
 const result=await readOrCreateEnemyReport(record.id,store)
 assert.equal(result.id,original.id);assert.equal(result.title,original.title);assert.equal(result.finishedAt,original.finishedAt)
 assert.deepEqual(result.battle,original.battle);assert.deepEqual(result.notes,original.notes)
 assert.equal(result.tactical?.investigation.revision,3);assert.notEqual(result.conclusion,original.conclusion)
 assert.deepEqual(result.strengthTimeline?.samples.map(s=>[s.blue,s.red]),[[150,100],[140,70]])
 assert.equal(await readOrCreateEnemyReport(record.id,store),saved)
 assert.equal(reads,1);assert.equal(writes,1)
})

test('unavailable optional replay does not block a saved report; account and save failures remain visible',async()=>{
 const saved=buildEnemyBattleReport(record,null)
 const base={readSaved:async()=>saved,findRecord:async()=>record,readReplay:async()=>null,save:async()=>{throw new Error('Unexpected write')}}
 assert.equal(await readOrCreateEnemyReport(record.id,base),saved)
 for(const status of [403,503,undefined]){
  const failure=Object.assign(new Error('Archive unavailable'),{status})
  const result=await readOrCreateEnemyReport(record.id,{...base,readReplay:async()=>{throw failure}})
  assert.equal(result.id,saved.id);assert.match(result.syncWarning!,/загрузить/)
 }
 const authFailure=Object.assign(new Error('Account changed'),{status:401})
 await assert.rejects(()=>readOrCreateEnemyReport(record.id,{...base,readReplay:async()=>{throw authFailure}}),e=>e===authFailure)
 const failure=Object.assign(new Error('Save failed'),{status:503})
 const pending=await readOrCreateEnemyReport(record.id,{...base,readReplay:async()=>replay,save:async()=>{throw failure}})
 assert.ok(pending.strengthTimeline);assert.match(pending.syncWarning!,/отправку/)
})

test('current causal reports acquire concrete service subjects once without changing identity or notes',async()=>{
 for(const mode of ['training','online'] as const){
  const battle={...record,mode,id:`${mode}-service-upgrade`}
  let saved=buildEnemyBattleReport(battle,replay)
  delete saved.tactical!.reviewSubjectsRevision
  delete saved.tactical!.reviewSubjects
  saved.notes=[{id:'note-review',at:123,text:'Сохранённое пояснение',source:'user'}]
  const original=structuredClone(saved)
  let reads=0,writes=0
  const readReplay=async()=>{reads++;return replay}
  const save=async(report:StaffReport)=>{writes++;saved=report as EnemyBattleReport}
  const read=()=>mode==='training'
   ?readOrCreateEnemyReport(battle.id,{readSaved:async()=>saved,findRecord:async()=>battle,readReplay,save})
   :readOrCreateStaffReport(battle.id,{readSaved:async()=>saved,readArchive:async()=>{throw new Error('Wrong archive')},createReport:()=>{throw new Error('Already saved')},readBattalionReplay:readReplay,save})
  const result=await read() as EnemyBattleReport
  assert.equal(result.tactical!.reviewSubjectsRevision,2)
  assert.deepEqual(result.tactical!.reviewSubjects,[], 'loss totals without a concrete incident never create a subject')
  assert.equal(result.id,original.id)
  assert.deepEqual(result.battle,original.battle)
  assert.deepEqual(result.notes,original.notes)
  await read()
  assert.equal(reads,1)
  assert.equal(writes,1)
 }
})

test('staff selection upgrades old online battalion analysis once from its battalion replay',async()=>{
 const onlineRecord:BattleRecord={...record,id:'ROOM-strength',roomCode:'ROOM-strength',mode:'online',outcome:'defeat'}
 let saved:StaffReport=buildEnemyBattleReport(onlineRecord,replay)
 const old=saved as EnemyBattleReport
 ;(old.tactical!.investigation as {revision:number}).revision=1
 old.conclusion='Старый формальный вывод'
 old.id='saved-report-id'
 old.title='Моё историческое название'
 old.finishedAt=7000
 old.notes=[{id:'note-online',at:6000,text:'Пояснение игрока',source:'user'}]
 const original=structuredClone(old),calls:Array<[string,string]>=[]
 let writes=0
 const store={
  readSaved:async()=>saved,
  readArchive:async()=>{throw new Error('A battalion report must never consume a brigade recording')},
  createReport:()=>{throw new Error('The report already exists')},
  readBattalionReplay:async(id:string,mode:'training'|'online')=>{calls.push([id,mode]);return replay},
  save:async(report:StaffReport)=>{writes++;saved=report},
 }
 const result=await readOrCreateStaffReport(old.id,store) as EnemyBattleReport
 assert.deepEqual(calls,[[onlineRecord.id,'online']], 'read the battle replay even when the saved report has its own identity')
 assert.equal(result.tactical!.investigation.revision,3)
 assert.equal(result.enemyTactical!.investigation.revision,3)
 assert.notEqual(result.conclusion,original.conclusion)
 assert.equal(result.id,original.id)
 assert.equal(result.title,original.title)
 assert.equal(result.finishedAt,original.finishedAt)
 assert.deepEqual(result.notes,original.notes)
 assert.deepEqual(result.battle,original.battle)
 assert.equal(result.battle.outcome,'defeat')
 assert.equal(await readOrCreateStaffReport(old.id,store),saved)
 assert.equal(calls.length,1)
 assert.equal(writes,1)
})

test('staff battalion upgrade keeps the saved report on missing optional replay and propagates account or save errors',async()=>{
 const saved=buildEnemyBattleReport(record,null)
 const base={
  readSaved:async()=>saved,
  readArchive:async()=>{throw new Error('Wrong recording kind')},
  createReport:()=>{throw new Error('Already saved')},
  save:async()=>{throw new Error('Unexpected write')},
 }
 assert.equal(await readOrCreateStaffReport(saved.id,base),saved, 'stores without optional replay access remain compatible')
 assert.equal(await readOrCreateStaffReport(saved.id,{...base,readBattalionReplay:async(id,mode)=>{assert.equal(id,record.id);assert.equal(mode,'training');return null}}),saved)
 assert.equal(await readOrCreateStaffReport(saved.id,{...base,readBattalionReplay:async()=>({...replay,frames:[]})}),saved)
 for(const status of [403,503,undefined]){
  const failure=Object.assign(new Error('Replay unavailable'),{status})
  const result=await readOrCreateStaffReport(saved.id,{...base,readBattalionReplay:async()=>{throw failure}})
  assert.equal(result.id,saved.id);assert.match(result.syncWarning!,/загрузить/)
 }
 const accountFailure=Object.assign(new Error('Account changed'),{status:401})
 await assert.rejects(()=>readOrCreateStaffReport(saved.id,{...base,readBattalionReplay:async()=>{throw accountFailure}}),e=>e===accountFailure)
 const saveFailure=Object.assign(new Error('Save failed'),{status:503})
 const pending=await readOrCreateStaffReport(saved.id,{...base,readBattalionReplay:async()=>replay,save:async()=>{throw saveFailure}})
 assert.ok(pending.strengthTimeline);assert.match(pending.syncWarning!,/отправку/)
})

test('old brigade reports gain whole-army evidence once without replacing notes or historical text',async()=>{
 const state=createBrigade({count:3,seed:912,difficulty:'basic',officers:'ai'}),recording=ensureBrigadeRecording(state)
 const expected=buildBrigadeStrengthTimeline(recording)
 let saved:StaffReport={...staffReport(recording,'blue',5000),strengthTimeline:undefined,title:'Сохранённый отчёт',notes:[{id:'note-1',at:123,text:'Комментарий',source:'user'}]},reads=0,writes=0
 const original=saved
 const store={readSaved:async()=>saved,readArchive:async()=>{reads++;return {recording,side:'blue' as const,finishedAt:999999}},createReport:()=>{throw new Error('Should not rebuild a saved report')},save:async(report:StaffReport)=>{writes++;saved=report}}
 const result=await readOrCreateStaffReport(saved.id,store)
 assert.deepEqual({...result,strengthTimeline:undefined},{...original,strengthTimeline:undefined})
 assert.deepEqual(result.strengthTimeline?.samples,expected.samples)
 assert.equal(await readOrCreateStaffReport(saved.id,store),saved)
 assert.equal(reads,1);assert.equal(writes,1)
})

test('brigade selection retains saved reports without local archive and only falls back on a missing cloud report',async()=>{
 const saved:StaffReport={...buildEnemyBattleReport(record,null),battleMode:'brigade',count:3}
 let archiveReads=0
 const store={readSaved:async()=>saved,readArchive:async()=>{archiveReads++;return null},createReport:()=>saved,save:async()=>{throw new Error('Unexpected write')}}
 assert.equal(await readOrCreateStaffReport(saved.id,store),saved)
 assert.equal(archiveReads,1)
 for(const status of [401,403,500,503,undefined]){
  const failure=Object.assign(new Error('Cloud failure'),{status})
  await assert.rejects(()=>readOrCreateStaffReport(saved.id,{...store,readSaved:async()=>{throw failure}}),e=>e===failure)
 }
 assert.equal(archiveReads,1)
 await assert.rejects(()=>readOrCreateStaffReport(saved.id,{...store,readSaved:async()=>{throw Object.assign(new Error('Missing'),{status:404})}}),(e:any)=>e.status===404)
})

test('long battalion and brigade reports retain bounded curves within the upload limit',()=>{
 const extended:ReplayRecording={...replay,durationSeconds:599,frames:Array.from({length:600},(_,seconds)=>({
  ...replay.frames[0],tick:seconds*20,seconds,forces:replay.frames[0].forces.map(force=>({...force,troops:force.troops+(force.side==='blue'?seconds%80:seconds%30)})),
 })),events:Array.from({length:1200},(_,id)=>({id:`event-${id}`,tick:id*10,seconds:id/2,type:'movement-start' as const,side:(id%2?'blue':'red') as 'blue'|'red',from:{col:1,row:3},to:{col:6,row:12},amount:20,note:'Записано перемещение отряда между участками поля боя.'}))}
 const battalion=buildEnemyBattleReport({...record,durationSeconds:599},extended)
 const state=createBrigade({count:9,seed:913,difficulty:'basic',officers:'ai'}),recording=ensureBrigadeRecording(state)
 const frame=recording.frames[0]
 recording.durationSeconds=59.9
 recording.frames=Array.from({length:600},(_,index)=>({...frame,seconds:index/10,reserve:frame.reserve.map((forces,side)=>forces.map(n=>n+(side===0?index%80:index%30)*100))}))
 recording.events=Array.from({length:1200},(_,id)=>({id,seconds:id/20,side:(id%2?'blue':'red') as 'blue'|'red',sector:id%9,kind:'arrival' as const,actor:'system' as const,amount:20,label:'Подкрепление прибыло в район обороны.'}))
 const brigade=staffReport(recording,'blue',5000)
 for(const report of [battalion,brigade]){
  assert.ok(report.strengthTimeline)
  assert.ok(report.strengthTimeline.samples.length<=256)
  assert.ok(report.strengthTimeline.compacted)
  assert.ok(JSON.stringify(report).length<350000)
 }
 console.info('Reports with total-strength evidence:',JSON.stringify(battalion).length,'battalion /',JSON.stringify(brigade).length,'brigade characters')
})

test('reusing old messenger snapshots cannot erase stored strength evidence in either report archive',async()=>{
 const sqlite=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(file=>file.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+file,'utf8'))
 const db:any={async batch(statements:any[]){sqlite.exec('BEGIN');try{const results=await Promise.all(statements.map(s=>s.run()));sqlite.exec('COMMIT');return results}catch(error){sqlite.exec('ROLLBACK');throw error}},prepare(sql:string){
  const statement=sqlite.prepare(sql);let args:any[]=[]
  return {
   bind(...values:any[]){args=values;return this},
   async first(){return statement.get(...args)??null},
   async all(){return {results:statement.all(...args)}},
   async run(){return {meta:{changes:Number(statement.run(...args).changes)}}},
  }
 }}
 try{
  const battalion=buildEnemyBattleReport(record,replay)
  const state=createBrigade({count:3,seed:914,difficulty:'basic',officers:'ai'}),brigade=staffReport(ensureBrigadeRecording(state),'blue',5000)
  for(const [kind,report] of [['enemy',battalion],['brigade',brigade]] as const){
   const post=async(report:StaffReport,uid='owner')=>{
    const request=new Request('https://game.test/api/brigade/reports',{method:'POST'}),url=new URL(request.url)
    return kind==='enemy'?handleEnemyReports({request,db,uid,body:{report},url}):handleBrigadeAdvisor({request,url,env:{DB:db},uid,body:{report},code:'reports',now:10000,context:[]})
   }
   await post(report)
   const table=kind==='enemy'?'enemy_battle_reports':'brigade_reports'
   if(kind==='brigade')sqlite.prepare('UPDATE brigade_reports SET notes=? WHERE uid=? AND id=?').run(JSON.stringify([{text:'Saved note'}]),'owner',report.id)
   const old={...report,strengthTimeline:undefined}
   await post(old)
   const row=sqlite.prepare(`SELECT * FROM ${table} WHERE uid=? AND id=?`).get('owner',report.id)!
   assert.deepEqual(JSON.parse(row.payload as string).strengthTimeline,report.strengthTimeline)
   if(kind==='brigade')assert.deepEqual(JSON.parse(row.notes as string),[{text:'Saved note'}])
   await post(old,'other-owner')
   const other=sqlite.prepare(`SELECT payload FROM ${table} WHERE uid=? AND id=?`).get('other-owner',report.id)!
   assert.equal(JSON.parse(other.payload as string).strengthTimeline,undefined)
   const updated={...report,strengthTimeline:{...report.strengthTimeline!,coverage:{...report.strengthTimeline!.coverage,notes:['Updated evidence']}}}
   await post(updated)
   const enriched=JSON.parse(sqlite.prepare(`SELECT payload FROM ${table} WHERE uid=? AND id=?`).get('owner',report.id)!.payload as string).strengthTimeline
   assert.deepEqual(enriched.samples,report.strengthTimeline!.samples)
   assert.ok(enriched.coverage.notes.includes('Updated evidence'))
   for(const note of report.strengthTimeline!.coverage.notes)assert.ok(enriched.coverage.notes.includes(note),'an unversioned update cannot delete stored limitations')
  }
 }finally{sqlite.close()}
})
