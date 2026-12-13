import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {callGameAI,aiRoute} from '../server/ai-router.mjs'
import {handleBrigadeRequest} from '../server/brigade.mjs'
import {institutionalDialogue} from '../server/institutional-dialogue.mjs'
import {gameLocale,withGameLocale,withRequestGameLocale,normalizeGameLocale} from '../shared/language.mjs'
import {commanderArchiveWindow,commanderArchiveSector} from '../server/commander-archive-dialogue.mjs'
import {readPlayerLanguage,savePlayerLanguage,withPlayerLanguage} from '../server/player-language.mjs'

function fixture(){
 const sql=new DatabaseSync(':memory:')
 for(const name of readdirSync('drizzle').filter(name=>name.endsWith('.sql')).sort())sql.exec(readFileSync(`drizzle/${name}`,'utf8'))
 const prepare=(query:string,args:unknown[]=[]):any=>({bind:(...values:unknown[])=>prepare(query,values),async first(){return sql.prepare(query).get(...args)??null},async run(){return {meta:sql.prepare(query).run(...args)}}})
 const DB={prepare,async batch(statements:any[]){sql.exec('BEGIN');try{const result=[];for(const statement of statements)result.push(await statement.run());sql.exec('COMMIT');return result}catch(error){sql.exec('ROLLBACK');throw error}}}
 return {sql,env:{DB,OPENAI_API_KEY:'synthetic-no-network',AI_DAILY_BUDGET_USD:1,AI_ACCOUNT_DAILY_BUDGET_USD:1}}
}
const schema={type:'object',additionalProperties:false,properties:{text:{type:'string'}},required:['text']}
const mockResponse=(text:string)=>Response.json({status:'completed',usage:{input_tokens:100,output_tokens:20},output_text:JSON.stringify({text})})

test('current language overrides old conversation language without changing history or another request',async t=>{
 const {sql,env}=fixture();t.after(()=>sql.close())
 const input=[{role:'system',content:'Historical game instructions.'},{role:'assistant',content:'Предыдущий ответ по-русски'},{role:'user',content:'Please explain'}],original=structuredClone(input)
 const requests:any[]=[]
 for(const [locale,language] of [['uk','Ukrainian'],['en','English'],['ru','Russian']]){
  const scoped=withRequestGameLocale(env,new Request('https://game.test/api/brigade/advisor',{headers:{'X-Combat-Language':locale}}))
  await callGameAI({env:scoped,input,schema,name:'brigade_dialogue',maxTokens:100,fetcher:async(_url:any,options:any)=>{const body=JSON.parse(options.body);requests.push(body);assert.match(body.input.at(-1).content,new RegExp(`in ${language}`));return mockResponse('response')}})
  assert.equal(gameLocale(env),'ru','a request must not mutate shared Worker bindings')
 }
 assert.deepEqual(input,original,'no translated or new system messages are written into the stored history')
 assert.equal(requests.length,3,'language selection does not cause a second model call')
 assert.deepEqual(requests[0].input.slice(0,-1),original)
})

test('all three institutions pass the selected language to the common model router',async t=>{
 const {sql,env}=fixture();t.after(()=>sql.close())
 for(const [index,institution] of ['staff','service','academy'].entries()){
  let calls=0
  const result=await institutionalDialogue({env:withGameLocale(env,'uk'),uid:'language-owner',institution,text:'Поясніть результат бою',now:1800000000000+index*2000,fetcher:async(_url:any,options:any)=>{calls++;const body=JSON.parse(options.body);assert.match(body.input.at(-1).content,/in Ukrainian/);assert.doesNotMatch(body.input[0].content,/Отвечай по-русски|обычными русскими словами/);return Response.json({status:'completed',usage:{input_tokens:100,output_tokens:20},output_text:JSON.stringify({text:'Потрібні дані завершеного бою.',proposedAction:null})})}})
  assert.equal(result.text,'Потрібні дані завершеного бою.');assert.equal(calls,1)
 }
})

test('authenticated preference endpoint isolates owners, validates locale and feeds autonomous work',async t=>{
 const {sql,env}=fixture();t.after(()=>sql.close())
 const call=(uid:string,locale?:unknown)=>handleBrigadeRequest(new Request('https://game.test/api/brigade/language',{method:locale===undefined?'GET':'POST',headers:{authorization:'Bearer language-'+uid},...(locale===undefined?{}:{body:JSON.stringify({locale,uid:'other-player'})})}),env,{verifyPlayer:async()=>({uid})})
 assert.deepEqual(await (await call('alice')).json(),{locale:'ru'})
 assert.equal((await call('alice','uk')).status,200)
 assert.equal((await call('bob','en')).status,200)
 assert.equal(await readPlayerLanguage(env.DB,'alice'),'uk');assert.equal(await readPlayerLanguage(env.DB,'bob'),'en')
 assert.equal(await readPlayerLanguage(env.DB,'other-player'),'ru')
 assert.equal((await call('alice','de')).status,400);assert.equal(await readPlayerLanguage(env.DB,'alice'),'uk')
 assert.equal(gameLocale(await withPlayerLanguage(env,env.DB,'alice')),'uk','background work loads the saved owner language')
 assert.equal(gameLocale(await withPlayerLanguage(withGameLocale(env,'en'),env.DB,'alice')),'en','a current request wins immediately over a previous preference')
 await savePlayerLanguage(env.DB,'alice','en');assert.equal(gameLocale(await withPlayerLanguage(env,env.DB,'alice')),'en')
 const unauth=await handleBrigadeRequest(new Request('https://game.test/api/brigade/language'),env,{verifyPlayer:async()=>({uid:'alice'})})
 assert.equal(unauth.status,401)
})

test('locale normalization and reasoning routes support Ukrainian and English',()=>{
 assert.equal(normalizeGameLocale('uk-UA'),'uk');assert.equal(normalizeGameLocale('en-US'),'en');assert.equal(normalizeGameLocale('invalid'),'ru')
 assert.equal(aiRoute({text:'Чому ми зазнали поразки?'}),'reasoning')
 assert.equal(aiRoute({text:'Why did the flank attack fail?'}),'reasoning')
 assert.equal(aiRoute({text:'Hello'}),'fast')
})


test('archive moment and district selection understand Ukrainian and English requests',()=>{
 assert.deepEqual(commanderArchiveWindow('Show the blue side at 2 minutes'),{seconds:120,untilSeconds:180,side:'blue'})
 assert.deepEqual(commanderArchiveWindow('Покажи червону сторону на 90-й секунді'),{seconds:90,untilSeconds:150,side:'red'})
 assert.deepEqual(commanderArchiveWindow('Review the first 3 minutes'),{seconds:0,untilSeconds:180})
 assert.deepEqual(commanderArchiveWindow('Перші 2 хвилини синьої сторони'),{seconds:0,untilSeconds:120,side:'blue'})
 assert.equal(commanderArchiveSector('Review sector 5'),5)
 assert.equal(commanderArchiveSector('Перевір район оборони 3'),3)
 assert.equal(commanderArchiveSector('Compare district 2 and district 3'),undefined)
})

test('institution dialogue without a browser header uses the owner preference for new replies',async t=>{
 const {sql,env}=fixture();t.after(()=>sql.close())
 await savePlayerLanguage(env.DB,'saved-language-owner','uk')
 let calls=0
 const original=[{role:'assistant',text:'Исходный русский ответ из истории.'}]
 const result=await institutionalDialogue({env,uid:'saved-language-owner',institution:'academy',text:'Поясніть результат',history:original,fetcher:async(_url:any,options:any)=>{
  calls++;const body=JSON.parse(options.body)
  assert.match(body.input.at(-1).content,/in Ukrainian/)
  assert.match(body.input.at(-1).content,/each complete paragraph/)
  assert.ok(body.input.some((entry:any)=>entry.content===original[0].text),'historic evidence is retained verbatim')
  return Response.json({status:'completed',usage:{input_tokens:100,output_tokens:20},output_text:JSON.stringify({text:'Підсумок українською.',proposedAction:null})})
 }})
 assert.equal(result.text,'Підсумок українською.');assert.equal(calls,1)
 assert.equal(original[0].text,'Исходный русский ответ из истории.')
})

test('authenticated dialogue routes restore the owner language without a header and prefer explicit selection',async t=>{
 const {sql,env}=fixture();t.after(()=>sql.close())
 await savePlayerLanguage(env.DB,'route-language-owner','uk')
 for(const [code,dependency] of [['advisor','advisor'],['enemy-chat','enemy'],['academy','academy'],['tactics','tactics']] as const){
  for(const [header,expected] of [[undefined,'uk'],['en','en']] as const){
   let observed=''
   const request=new Request('https://game.test/api/brigade/'+code,{method:'POST',headers:{authorization:'Bearer language-token',...(header?{'X-Combat-Language':header}:{})},body:JSON.stringify({action:'chat',text:'Test'})})
   const response=await handleBrigadeRequest(request,env,{verifyPlayer:async()=>({uid:'route-language-owner'}),[dependency]:async({env}:any)=>{observed=gameLocale(env);return {ok:true}}})
   assert.equal(response.status,200,await response.text());assert.equal(observed,expected)
  }
 }
})
