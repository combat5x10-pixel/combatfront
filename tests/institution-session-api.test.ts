import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {LESSONS_ENABLED} from '../src/game/tactics/domain'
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

test('session API is account-scoped, survives reload, supports resume and retries without extra sessions',async()=>{
 const f=fixture();try{
  for(const role of ['staff','service'])await assert.rejects(f.request('owner',now,{institution:role,action:'session-new',requestId:`new-${role}-conversation`}),(e:any)=>e.status===400)
  for(const role of ['academy']){
   const body={institution:role,action:'session-new',requestId:`new-${role}-conversation`}
   await f.request('owner',now,body)
   await f.request('owner',now+1,body)
   assert.equal(f.read().conversationSessions?.[role as 'academy']?.items.length,2)
   assert.equal(f.read().conversationSessions?.[role as 'academy']?.current,body.requestId)
   await f.request('owner',now+2,{institution:role,action:'session-resume',sessionId:'main',requestId:`resume-${role}-main`})
   assert.equal(f.read().conversationSessions?.[role as 'academy']?.current,'main')
  }
  assert.equal(f.read('other').conversationSessions,undefined)
  await assert.rejects(f.request('other',now+3,{institution:'academy',action:'session-resume',sessionId:'new-academy-conversation',requestId:'foreign-session-id'}),(e:any)=>e.status===404)
  await assert.rejects(f.request('owner',now+4,{institution:'academy',action:'chat',sessionId:'new-academy-conversation',requestId:'stale-session-id',text:'Вопрос из старой вкладки'}),(e:any)=>e.status===409)
 }finally{f.sql.close()}
})
test('retired lesson editing is gated; archived mode preserves idempotent editor behavior',async()=>{
 const f=fixture();try{
  const body={institution:'academy',action:'edit_lesson',requestId:'edit-first-lesson',kind:'skill-01',lessonEdit:{title:'Проверка прохода',instructions:'Отправьте разведку, затем основные силы.'}}
  if(!LESSONS_ENABLED){await assert.rejects(f.request('owner',now,body),(e:any)=>e.status===410);assert.equal(f.read().lessonEditions,undefined);return}
  await f.request('owner',now,body);await f.request('owner',now+1,body)
  assert.equal(f.read().lessonEditions?.['skill-01'].revision,1)
  const calls:any[]=[]
  const fetcher=async(_url:any,init:any)=>{calls.push(JSON.parse(init.body));return Response.json({status:'completed',usage:{input_tokens:50,output_tokens:20},output:[{content:[{type:'output_text',text:JSON.stringify({text:'Правка предложена.',proposedAction:{type:'edit_lesson',kind:'skill-01',lessonEdit:{purpose:'Сначала увидеть проход.',title:null,instructions:null}}})}]}]})}
  await f.request('owner',now+2000,{institution:'academy',action:'chat',requestId:'edit-via-director',text:'Измени объяснение урока 1: сначала увидеть проход.'},fetcher as any)
  const state=f.read();assert.equal(state.lessonEditions?.['skill-01'].revision,2);assert.equal(state.lessonEditions?.['skill-01'].purpose,'Сначала увидеть проход.')
  assert.equal(state.actions.find(a=>a.id==='edit-via-director')?.status,'executed')
  assert.match(state.chats.academy.at(-1)!.text,/Урок.*обновлён/)
  assert.match(JSON.stringify(calls[0].input),/Разведчик из 1–7/)
  assert.equal(f.read('other').lessonEditions,undefined)
  await assert.rejects(f.request('owner',now+4000,{...body,institution:'staff',requestId:'edit-other-service'}),(e:any)=>e.status===400)
  assert.equal(f.read().lessonEditions?.['skill-01'].revision,2)
 }finally{f.sql.close()}
})
