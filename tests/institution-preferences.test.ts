import {createBrigade} from '../src/game/brigade/model'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {emptyBriefing} from '../src/game/brigade/briefing'
import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleAcademy,readOperationalAcademy,migrateAcademyCurriculum} from '../server/academy'
import {archiveAcademyState} from '../server/academy-history.mjs'
import {emptyAcademy,ACADEMY_RULES,tuningFingerprint,type AcademyState,type InstitutionMessage} from '../src/game/academy/domain'
import {parseInstitutionSettings,readInstitutionSettings,applyInstitutionSettings,institutionPreferences} from '../src/game/academy/preferences'
import {recordInstitutionMessage,visibleInstitutionMessages} from '../src/game/academy/communication'
import {defaultEnemyProfile,enemyDefaults,enemyTuning} from '../src/core/enemy-ai'
import {applyDoctrineTuning} from '../shared/commander-settings.mjs'
const now = 1800000000000
function fixture() {
  const sql = new DatabaseSync(':memory:')
  sql.exec(readFileSync('drizzle/0013_academy.sql', 'utf8')); sql.exec(readFileSync('drizzle/0008_ai_budget.sql', 'utf8'))
  sql.exec('CREATE TABLE enemy_profiles(uid TEXT,payload TEXT); CREATE TABLE brigade_briefings(uid TEXT,payload TEXT); CREATE TABLE brigade_advisor_usage(uid TEXT,day INTEGER,count INTEGER,last_at INTEGER,PRIMARY KEY(uid,day));')
  sql.exec(readFileSync('drizzle/0029_player_language_preferences.sql', 'utf8'))
  let conflict: (() => void) | undefined
  const db: any = {
    prepare(query: string) { const statement = sql.prepare(query); let args: any[] = []; return {
      bind(...values: any[]) { args = values; return this },
      async first() { return statement.get(...args) ?? null }, async all() { return { results: statement.all(...args) } },
      async run() { if (query.startsWith('UPDATE academy_accounts') && conflict) { const change = conflict; conflict = undefined; change() }; return { meta: { changes: Number(statement.run(...args).changes) } } },
    } },
    async batch(statements: any[]) { sql.exec('BEGIN'); try { const results = []; for (const statement of statements) results.push(await statement.run()); sql.exec('COMMIT'); return results } catch (error) { sql.exec('ROLLBACK'); throw error } },
  }
  const read = (uid = 'owner'): AcademyState => { const row: any = sql.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').get(uid); return row ? { ...JSON.parse(row.payload), version: row.version } : emptyAcademy() }
  const request = (uid = 'owner', at = now, body?: any, fetcher?: typeof fetch) => handleAcademy({ db, uid, body: body ?? {}, now: at, env: { OPENAI_API_KEY: 'synthetic-test-key', AI_DAILY_BUDGET_USD: 1 }, fetcher, request: new Request('https://game.test/api/brigade/academy', { method: body ? 'POST' : 'GET' }) })
  return { sql, db, read, request, conflictOnce(fn: () => void) { conflict = fn } }
}

test('the screenshot order grants tuning authority and stops formal notices without a model',async()=>{
 const f=fixture();try{
  const text='Разрешаю академии менять все настройки какие только хочется. Приказываю прекратить отправлять мне бессодержательные сообщения вот с такими текстами. Отныне сообщать мне только по делу и по существу. Каждый пук свой сообщать мне не надо!!! Это приказ! Выполнять!'
  const body={institution:'academy',action:'chat',requestId:'settings-photo-order',text}
  const result=await f.request('owner',now,body,async()=>{throw Error('settings must not use AI')})
  assert.equal(result.state.trainingAuthority,'all');assert.equal(result.state.institutionPolicies.academy.notifications,'important')
  assert.equal(result.state.chats.academy.length,2);assert.match(result.state.chats.academy[1].text,/разрешено менять все настройки/)
  const version=f.read().version;await f.request('owner',now+5000,body);assert.equal(f.read().version,version)
  assert.equal(f.read('another').institutionPolicies,undefined)
 }finally{f.sql.close()}
})

test('mute, work and style are independent, persist for the Academy and preserve concurrent progress',async()=>{
 const f=fixture();try{
  await archiveAcademyState(f.db,'owner',emptyAcademy(),now-1)
  f.conflictOnce(()=>{const s=f.read();s.simulations=17;f.sql.prepare('UPDATE academy_accounts SET payload=?,version=version+1 WHERE uid=?').run(JSON.stringify(s),'owner')})
  await f.request('owner',now,{institution:'academy',action:'chat',requestId:'mute-all-services',text:'Во всех чатах отвечай только на мои вопросы. Работу продолжай.'})
  const state=f.read();assert.equal(state.simulations,17);assert.equal(state.background,true)
  assert.equal(institutionPreferences(state,'academy').notifications,'off');assert.equal(institutionPreferences(state,'academy').enabled,true)
  assert.equal(state.institutionPolicies?.staff,undefined);assert.equal(state.institutionPolicies?.service,undefined)
  await assert.rejects(f.request('owner',now+1000,{institution:'service',action:'configure',requestId:'configure-retired-1',settings:{responseStyle:'detailed'}}),(e:any)=>e.status===400)
  await f.request('owner',now+2000,{institution:'academy',action:'configure',requestId:'configure-style-1',settings:{responseStyle:'detailed',instructions:'Сначала вывод, затем причины.'}})
  assert.equal(institutionPreferences(f.read(),'academy').responseStyle,'detailed')
  assert.equal(institutionPreferences(f.read(),'academy').notifications,'off')
  await assert.rejects(f.request('owner',now+3000,{institution:'academy',action:'configure',requestId:'invalid-settings',settings:{budget:999999}}), (e:any)=>e.status===400)
 }finally{f.sql.close()}
})

test('questions, hypothetical and quoted directives do not change configuration',()=>{
 for(const text of ['Почему ты не можешь менять настройки?','Что будет, если отключить уведомления?','Как отключить уведомления?','Можно ли дать вам все права?','Он сказал «замолчи».','Не разрешаю менять мои настройки.']){
  const parsed=parseInstitutionSettings(text)
  if(text.startsWith('Не разрешаю'))assert.equal(parsed?.settings.trainingAuthority,'respect_orders');else assert.equal(parsed,undefined,text)
 }
 assert.equal(parseInstitutionSettings('Не присылай технические сообщения.')?.settings.notifications,'important')
 assert.equal(parseInstitutionSettings('Замолчи.')?.settings.notifications,'off')
 assert.equal(parseInstitutionSettings('Отвечай подробно.')?.settings.responseStyle,'detailed')
 assert.throws(()=>readInstitutionSettings({notifications:'all'}));assert.throws(()=>readInstitutionSettings({enabled:'false'}))
})

test('background output is internal by default, limited important news survive compaction without repeats',async()=>{
 const f=fixture(),state=emptyAcademy();try{
  for(let i=0;i<25;i++)recordInstitutionMessage(state,'academy',{id:`failed-${i}`,at:now+i,role:'assistant',text:'Проверка не завершена: Доступный вариант не меняет поведение. Версия поведения не изменена.'})
  const important:InstitutionMessage={id:'accepted-proof',at:now+30,role:'assistant',text:'Лис сохранил артиллерию в контрольных боях. Новый приём применяется.',delivery:{kind:'important',key:'proof:lis:1'}}
  recordInstitutionMessage(state,'academy',important)
  recordInstitutionMessage(state,'academy',{...important,id:'same-proof-repeat',at:now+31})
  recordInstitutionMessage(state,'academy',{...important,id:'another-proof',at:now+40,delivery:{kind:'important',key:'proof:other:1'}})
  assert.deepEqual(visibleInstitutionMessages(state,'academy',state.chats.academy).map(m=>m.id),['accepted-proof'])
  for(let i=0;i<40;i++)recordInstitutionMessage(state,'academy',{id:`filler-${i}`,at:now+100+i,role:'user',text:'Вопрос '.repeat(400)})
  await archiveAcademyState(f.db,'owner',state,now+200)
  const saved=f.read();assert.ok(!saved.chats.academy.some(m=>m.id===important.id))
  recordInstitutionMessage(saved,'academy',{...important,id:'duplicate-after-archive',at:now+86400000})
  assert.equal(saved.chats.academy.at(-1)!.delivery!.kind,'internal')
  applyInstitutionSettings(saved,'academy',{scope:'current',settings:{notifications:'off'}},now)
  recordInstitutionMessage(saved,'academy',{...important,id:'muted-proof',at:now+86400001,delivery:{kind:'important',key:'new-proof'}})
  applyInstitutionSettings(saved,'academy',{scope:'current',settings:{notifications:'important'}},now)
  assert.equal(saved.chats.academy.at(-1)!.delivery!.kind,'internal','reenabling must not release a backlog')
 }finally{f.sql.close()}
})

test('legacy spam is hidden in chat, inbox and history without deleting originals; reads never synthesize notices',async()=>{
 const f=fixture(),state=emptyAcademy();try{
  const spam:InstitutionMessage={id:'legacy-spam',at:now-100,role:'assistant',text:'Проверка не завершена: настройки уже применены или закреплены явными приказами. Версия поведения не изменена.'}
  state.chats.academy=[spam,{id:'actual-response',at:now-50,role:'assistant',text:'На левом фланге вы оставили проход. Прикройте его резервом.'}]
  await archiveAcademyState(f.db,'owner',state,now-1)
  f.sql.prepare('INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,?,?,?,?,?)').run('owner','chat:academy','archived-spam',JSON.stringify({...spam,id:'archived-spam'}),now-200,now-1)
  const get=(suffix:string)=>handleAcademy({db:f.db,uid:'owner',body:{},now,request:new Request('https://game.test/academy'+suffix)})
  const view=await get('?observe=1'),inbox=await get('?inbox=1'),history=await get('?history=academy')
  assert.deepEqual(view.state.chats.academy.map((m:any)=>m.id),['actual-response'])
  assert.deepEqual(inbox.threads.find((t:any)=>t.institution==='academy').messages.map((m:any)=>m.id),['actual-response'])
  assert.equal(history.entries.length,0,'the archived page contains only suppressed technical records')
  assert.equal(f.read().chats.academy.length,2);assert.equal((await get('?message=legacy-spam&institution=academy&observe=1')).text,spam.text)
 }finally{f.sql.close()}
})

test('delegation reaches the live enemy policy and can be revoked without rewriting its baseline or evidence',async()=>{
 const f=fixture();try{
  const profile=defaultEnemyProfile(),level=profile.levels.brigade.exam;level.staff.recon=20;level.explicit={staff:['recon'],officers:{}}
  f.sql.prepare('INSERT INTO enemy_profiles VALUES(?,?)').run('owner',JSON.stringify(profile))
  const s=emptyAcademy(),base={...level.staff},proof={defenseRules:2,rulesVersion:ACADEMY_RULES,accepted:true} as any
  s.commanders['enemy:4'].versions.exam=[{version:1,lessonIds:['tested'],rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(base),patch:{recon:70},verification:proof,at:now}]
  await archiveAcademyState(f.db,'owner',s,now)
  profile.academy=await readOperationalAcademy(f.db,'owner');assert.deepEqual(profile.academy.protectedFields!['enemy:4'].exam,[])
  assert.equal(enemyTuning(profile,'brigade','exam',4).recon,70)
  await f.request('owner',now+1,{institution:'academy',action:'chat',requestId:'revoke-authority',text:'Запрещаю менять мои настройки.'})
  profile.academy=await readOperationalAcademy(f.db,'owner');assert.ok(profile.academy.protectedFields!['enemy:4'].exam!.includes('recon'));assert.equal(enemyTuning(profile,'brigade','exam',4).recon,20)
  await f.request('owner',now+2,{institution:'academy',action:'chat',requestId:'grant-authority-again',text:'Разрешаю менять все настройки.'})
  profile.academy=await readOperationalAcademy(f.db,'owner');assert.equal(enemyTuning(profile,'brigade','exam',4).recon,70)
  assert.equal(f.read().commanders['enemy:4'].versions.exam!.length,1)
  // Friendly doctrine defaults are also only a baseline, not a second override of delegation.
  assert.equal(profile.academy.friendlyBaselines!.exam![0].reservePercent,applyDoctrineTuning(enemyDefaults('exam'),{reservePercent:25,attackPercent:50}).reservePercent)
 }finally{f.sql.close()}
})

test('migration resumes old permission-blocked jobs once and honours saved player silence',()=>{
 const state=emptyAcademy();state.jobs=[{id:'blocked',commander:'friendly:0',lessonId:'test',difficulty:'exam',state:'failed',error:'Доступный вариант не меняет поведение: настройки уже применены или закреплены явными приказами.',at:now-1,leaseUntil:0}]
 state.chats.academy=[{id:'order-user',at:now-1,role:'user',text:'Отвечай только на мои вопросы.'}]
 assert.equal(migrateAcademyCurriculum(state,now),true);assert.equal(state.jobs[0].state,'pending');assert.equal(institutionPreferences(state,'academy').notifications,'off')
 state.jobs[0].state='failed';assert.equal(migrateAcademyCurriculum(state,now+1),false);assert.equal(state.jobs[0].state,'failed')
})


test('internal task traffic cannot evict the recent human conversation',async()=>{
 const f=fixture(),s=emptyAcademy();try{
  s.chats.academy=[{id:'player-question',at:now,role:'user',text:'Как прикрыть фланг?'},{id:'helpful-response',at:now+1,role:'assistant',text:'Оставьте резерв у подхода к орудию.'}]
  for(let i=0;i<100;i++)recordInstitutionMessage(s,'academy',{id:`internal-tick-${i}`,at:now+2+i,role:'assistant',text:'Проверка не завершена. '.repeat(100)})
  await archiveAcademyState(f.db,'owner',s,now+200)
  assert.deepEqual(visibleInstitutionMessages(f.read(),'academy',f.read().chats.academy).map(m=>m.id),['player-question','helpful-response'])
 }finally{f.sql.close()}
})

test('a model-interpreted preference is applied before confirmation and appears in later dialogue context',async()=>{
 const f=fixture();try{
  let calls=0;const fetcher:typeof fetch=async(_url,init)=>{
   calls++;const request=JSON.parse(String(init!.body));
   if(calls===2)assert.match(JSON.stringify(request.input),/Сначала причина, затем один совет/)
   return Response.json({status:'completed',usage:{input_tokens:50,output_tokens:20},output:[{content:[{type:'output_text',text:JSON.stringify(calls===1?{text:'Непроверенное обещание.',proposedAction:{type:'configure',scope:'current',settings:{instructions:'Сначала причина, затем один совет.',responseStyle:'brief'}}}:{text:'Прикройте левый подход резервом.',proposedAction:null})}]}]})
  }
  await f.request('owner',now,{institution:'academy',action:'chat',requestId:'natural-preference',text:'Давай в общении начинать с причины и одного совета.'},fetcher)
  assert.equal(institutionPreferences(f.read(),'academy').instructions,'Сначала причина, затем один совет.')
  assert.doesNotMatch(f.read().chats.academy.at(-1)!.text,/Непроверенное обещание/)
  await f.request('owner',now+2000,{institution:'academy',action:'chat',requestId:'question-after-preference',text:'Что мне делать с открытым флангом?'},fetcher)
  assert.equal(calls,2)
 }finally{f.sql.close()}
})


test('friendly battalions execute delegated settings instead of reapplying the old doctrine',async()=>{
 const f=fixture();try{
  const briefing=emptyBriefing();briefing.group.recon=20
  f.sql.prepare('INSERT INTO brigade_briefings VALUES(?,?)').run('owner',JSON.stringify(briefing))
  const base=(await readOperationalAcademy(f.db,'owner')).friendlyBaselines!.exam![0],s=emptyAcademy()
  s.commanders['friendly:0'].versions.exam=[{version:1,lessonIds:['tested'],rulesVersion:ACADEMY_RULES,baseline:tuningFingerprint(base),patch:{recon:70},verification:{defenseRules:2,rulesVersion:ACADEMY_RULES,accepted:true} as any,at:now}]
  await archiveAcademyState(f.db,'owner',s,now)
  for(const authority of ['all','respect_orders'] as const){
   await f.request('owner',now+1,{institution:'academy',action:'configure',requestId:`authority-${authority}`,settings:{trainingAuthority:authority}})
   briefing.academy=await readOperationalAcademy(f.db,'owner')
   const game=createBrigade({count:9,seed:42,difficulty:'exam',officers:'ai',briefings:{blue:briefing}})
   game.sectors[0].game.time=10;tickBattalion(game,0,'blue',{record:false})
   assert.equal(game.sectors[0].bots!.blue!.tuning!.recon,authority==='all'?70:20)
  }
 }finally{f.sql.close()}
})
