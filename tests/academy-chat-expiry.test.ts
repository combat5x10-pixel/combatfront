import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { handleAcademy } from '../server/academy'
import { archiveAcademyState } from '../server/academy-history.mjs'
import { emptyAcademy, type AcademyState } from '../src/game/academy/domain'
import { readInstitutionMessage } from '../server/institution-reply'
import { institutionReply } from '../src/game/academy/replies'
import { createTournament } from '../src/game/academy/benchmarks'
import { registerAcademyArchiveStorage } from '../server/academy-storage-recovery.mjs'

const now = 1800000000000
function fixture() {
  const sql = new DatabaseSync(':memory:')
  sql.exec(readFileSync('drizzle/0013_academy.sql', 'utf8')); sql.exec(readFileSync('drizzle/0008_ai_budget.sql', 'utf8'))
  sql.exec('CREATE TABLE enemy_profiles(uid TEXT,payload TEXT); CREATE TABLE brigade_briefings(uid TEXT,payload TEXT); CREATE TABLE brigade_advisor_usage(uid TEXT,day INTEGER,count INTEGER,last_at INTEGER,PRIMARY KEY(uid,day));')
  sql.exec(readFileSync('drizzle/0029_player_language_preferences.sql', 'utf8'))
  let conflict: (() => void) | undefined, writeError: Error | undefined, rejectedWrites=0
  const db: any = {
    prepare(query: string) { const statement = sql.prepare(query); let args: any[] = []; return {
      bind(...values: any[]) { args = values; return this },
      async first() { return statement.get(...args) ?? null }, async all() { return { results: statement.all(...args) } },
      async run() { if(writeError){rejectedWrites++;throw writeError}; if (query.startsWith('UPDATE academy_accounts') && conflict) { const change = conflict; conflict = undefined; change() }; return { meta: { changes: Number(statement.run(...args).changes) } } },
    } },
    async batch(statements: any[]) { sql.exec('BEGIN'); try { const results = []; for (const statement of statements) results.push(await statement.run()); sql.exec('COMMIT'); return results } catch (error) { sql.exec('ROLLBACK'); throw error } },
  }
  const read = (uid = 'owner'): AcademyState => { const row: any = sql.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').get(uid); return row ? { ...JSON.parse(row.payload), version: row.version } : emptyAcademy() }
  const request = (uid = 'owner', at = now, body?: any, fetcher?: typeof fetch) => handleAcademy({ db, uid, body: body ?? {}, now: at, env: { OPENAI_API_KEY: 'synthetic-test-key', AI_DAILY_BUDGET_USD: 1 }, fetcher, request: new Request('https://game.test/api/brigade/academy', { method: body ? 'POST' : 'GET' }) })
  return { sql, db, read, request, rejectWrites(error?:Error){writeError=error},rejectedWrites:()=>rejectedWrites, conflictOnce(fn: () => void) { conflict = fn } }
}
function pendingState(): AcademyState {
  const state = emptyAcademy()
  state.actions = [
    { id: 'expired-chat-1', at: now - 180001, institution: 'academy', type: 'chat', status: 'pending', detail: 'Waiting' },
    { id: 'recent-chat-1', at: now - 90000, institution: 'staff', type: 'chat', status: 'pending', detail: 'Waiting' },
    { id: 'old-training-1', at: now - 999999, institution: 'academy', type: 'train', status: 'pending', detail: 'Training' },
  ]
  state.chats.academy = [{ id: 'expired-chat-1-user', at: now - 180001, role: 'user', text: 'Исходный вопрос' }]
  return state
}

test('reply resolves an archived original, persists both links and retries without another model call',async()=>{
 const f=fixture(),state=emptyAcademy(),original={id:'original-archived',at:now-10000,role:'assistant' as const,text:'Не принят фланговый манёвр Лиса: разведчик потерян.',card:{title:'Испытание Лиса',commander:'friendly:2' as const,lessonId:'lesson-original'}}
 state.chats.academy=[original,...Array.from({length:30},(_,i)=>({id:`filler-${i}`,at:now-9000+i,role:'assistant' as const,text:'Последующие сообщения. '.repeat(100)}))]
 try{
  await archiveAcademyState(f.db,'owner',state,now-100)
  assert.ok(!f.read().chats.academy.some(m=>m.id===original.id),'source moved to durable history')
  const calls:any[]=[],fetcher:typeof fetch=async(_url,init)=>{calls.push(JSON.parse(String(init!.body)));return Response.json({status:'completed',usage:{input_tokens:50,output_tokens:20},output:[{content:[{type:'output_text',text:JSON.stringify({text:'Уточняю испытание Лиса.',proposedAction:null})}]}]})}
  const body={institution:'academy',action:'chat',requestId:'reply-archived-request',text:'Почему именно этот манёвр отклонён?',replyToId:original.id,replyTo:{text:'Подмена цитаты'}}
  await f.request('owner',now,body,fetcher)
  const saved=f.read(),user=saved.chats.academy.find(m=>m.id===body.requestId+'-user')!,answer=saved.chats.academy.find(m=>m.id===body.requestId+'-response')!
  assert.deepEqual(user.replyTo,institutionReply(original,'academy'));assert.equal(answer.replyTo!.id,user.id)
  const quote=calls[0].input.find((m:any)=>m.content.startsWith('Исходное сообщение для следующей реплики'))
  assert.match(quote.content,/разведчик потерян/);assert.match(quote.content,/lesson-original/);assert.doesNotMatch(JSON.stringify(calls),/Подмена цитаты/)
  await f.request('owner',now+2000,body,fetcher);assert.equal(calls.length,1);assert.equal(f.read().chats.academy.filter(m=>m.id===user.id).length,1)
  assert.equal((await readInstitutionMessage(f.db,'owner',f.read(),'academy',original.id)).text,original.text)
 }finally{f.sql.close()}
})

test('reply identity is isolated by account and institution, with no invented fallback',async()=>{
 const f=fixture(),state=emptyAcademy();state.chats.staff=[{id:'private-staff',at:now,role:'assistant',text:'Чужая тема'}]
 try{
  await archiveAcademyState(f.db,'owner',state,now)
  await assert.rejects(readInstitutionMessage(f.db,'owner',f.read(),'academy','private-staff'),(e:any)=>e.status===404)
  await assert.rejects(readInstitutionMessage(f.db,'other',emptyAcademy(),'staff','private-staff'),(e:any)=>e.status===404)
  await assert.rejects(f.request('owner',now,{institution:'academy',action:'chat',requestId:'missing-reply-request',text:'Уточните',replyToId:'private-staff'}),(e:any)=>e.status===404)
  assert.equal(f.read().chats.academy.length,0)
 }finally{f.sql.close()}
})

test('authenticated reads reject only expired chat receipts, preserve original messages and remain idempotent per owner', async () => {
  const f = fixture()
  try {
    await archiveAcademyState(f.db, 'owner', pendingState(), now - 100)
    await archiveAcademyState(f.db, 'other-owner', pendingState(), now - 100)
    const response = await f.request()
    assert.equal(response.state.actions[0].status, 'rejected'); assert.equal(response.state.actions[0].detail, 'Ответ не получен. Отправьте вопрос снова.')
    assert.equal(response.state.actions[1].status, 'pending'); assert.equal(response.state.actions[2].status, 'pending')
    assert.deepEqual(response.state.chats, pendingState().chats, 'expiry must not invent an assistant reply')
    assert.equal(f.read('other-owner').actions[0].status, 'pending')
    const version = f.read().version
    await f.request(); assert.equal(f.read().version, version)
    const repeated = await f.request('owner', now, { institution: 'academy', action: 'chat', requestId: 'expired-chat-1', text: 'Повтор исходного вопроса' }, async () => { throw new Error('must not repeat AI work') })
    assert.equal(repeated.state.actions.length, 3); assert.equal(repeated.state.version, version)
  } finally { f.sql.close() }
})

test('expiry retries its CAS while preserving a concurrent message in the same conversation', async () => {
  const f = fixture()
  try {
    await archiveAcademyState(f.db, 'owner', pendingState(), now - 100)
    f.conflictOnce(() => {
      const newer = f.read(); newer.chats.academy.push({ id: 'parallel-message', at: now, role: 'user', text: 'Параллельное сообщение' }); newer.version++
      f.sql.prepare('UPDATE academy_accounts SET payload=?,version=version+1 WHERE uid=?').run(JSON.stringify(newer), 'owner')
    })
    await f.request()
    assert.equal(f.read().actions[0].status, 'rejected'); assert.ok(f.read().chats.academy.some(m => m.id === 'parallel-message'))
    assert.equal(f.read().actions.length, 3)
  } finally { f.sql.close() }
})

test('late AI response cannot overwrite an expired receipt or apply its proposed action', async () => {
  const f = fixture(); let release!: (value: Response) => void, started!: () => void
  const entered = new Promise<void>(resolve => { started = resolve })
  try {
    const fetcher: typeof fetch = async () => { started(); return new Promise<Response>(resolve => { release = resolve }) }
    const inFlight = f.request('owner', now, { institution: 'academy', action: 'chat', requestId: 'late-response-chat', text: 'Проверьте прикрытие' }, fetcher)
    await entered
    assert.equal(f.read().actions[0].status, 'pending')
    await f.request('owner', now + 180001)
    release(Response.json({ status: 'completed', usage: { input_tokens: 50, output_tokens: 20 }, output: [{ content: [{ type: 'output_text', text: JSON.stringify({ text: 'Поздний ответ', proposedAction: { type: 'propose', commander: 'enemy:4', lessonId: null, kind: 'flank' } }) }] }] }))
    const response = await inFlight
    assert.equal(response.state.actions[0].status, 'rejected'); assert.equal(response.state.actions[0].detail, 'Ответ не получен. Отправьте вопрос снова.')
    assert.equal(f.read().chats.academy.length, 1); assert.equal(f.read().chats.academy[0].role, 'user')
    assert.equal(f.read().lessons.length, 0); assert.equal(f.read().jobs.length, 0)
    assert.equal(f.read().actions.length, 1)
  } finally { f.sql.close() }
})


test('full storage leaves saved chats readable without cold-storage maintenance from GET',async()=>{
 const f=fixture();try{
  await archiveAcademyState(f.db,'owner',pendingState(),now-100)
  const before=f.read();let archiveIO=0
  registerAcademyArchiveStorage(f.db,{async get(){archiveIO++;throw Error('must not recover from polling')},async put(){archiveIO++;throw Error('must not recover from polling')}})
  f.rejectWrites(Error('D1_ERROR: Exceeded maximum DB size'))
  const response=await f.request()
  assert.equal(response.state.actions[0].status,'rejected','expired pending is projected honestly')
  assert.deepEqual(response.state.chats,before.chats)
  assert.deepEqual(f.read(),before,'failed expiry must not mutate persisted state or receipts')
  assert.equal(f.rejectedWrites(),1);assert.equal(archiveIO,0)
  const page=await handleAcademy({db:f.db,uid:'owner',body:{},now,request:new Request('https://game.test/api/brigade/academy?history=academy')})
  assert.ok(Array.isArray(page.entries));assert.equal(archiveIO,0)
 }finally{f.sql.close()}
})

test('chat read does not conceal database failures unrelated to storage capacity',async()=>{
 const f=fixture();try{
  await archiveAcademyState(f.db,'owner',pendingState(),now-100)
  f.rejectWrites(Error('D1_ERROR: no such column: corrupted_schema'))
  await assert.rejects(f.request(),/no such column/)
 }finally{f.sql.close()}
})

test('full-storage inbox shows only saved messages and retries an unsaved invitation after recovery',async()=>{
 const f=fixture();try{
  const state=emptyAcademy(),season=createTournament('exam',40000,4)
  state.background=false;season.nextMatchAt=now-1;state.tournaments=[season]
  state.chats.academy=[{id:'saved-answer',at:now-50,role:'assistant',text:'Сохранённый ответ',delivery:{kind:'direct'}}]
  await archiveAcademyState(f.db,'owner',state,now-100)
  const before=f.read(),request=new Request('https://game.test/api/brigade/academy?inbox=1')
  f.rejectWrites(Error('D1_ERROR: database or disk is full'))
  const result=await handleAcademy({db:f.db,uid:'owner',body:{},now,request})
  const messages=result.threads.find((t:any)=>t.institution==='academy').messages
  assert.deepEqual(messages.map((m:any)=>m.id),['saved-answer'])
  assert.deepEqual(f.read(),before,'unsaved invitation and dedup cursor remain absent')
  f.rejectWrites()
  const recovered=await handleAcademy({db:f.db,uid:'owner',body:{},now,request})
  assert.equal(recovered.threads.find((t:any)=>t.institution==='academy').messages.length,2)
  const version=f.read().version
  await handleAcademy({db:f.db,uid:'owner',body:{},now:now+1,request})
  assert.equal(f.read().version,version,'invitation commits exactly once')
 }finally{f.sql.close()}
})
