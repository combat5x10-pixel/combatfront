import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {handleBrigadeAdvisor,normalizeAdvisorReplies} from '../server/brigade-advisor.mjs'
import {asksForLatestReport,mergeReportItems} from '../src/game/brigade/report-selection'
import {linkOfficerNames,quoteMarkup,quotedHistory,recentChatHistory} from '../src/ui/messengerReply'
const maps=JSON.parse(readFileSync('server/advisor-context.json','utf8'))
function database(){
 const sqlite=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync(`drizzle/${file}`,'utf8'))
 const db={async batch(statements:any[]){sqlite.exec('BEGIN');try{const results=await Promise.all(statements.map(s=>s.run()));sqlite.exec('COMMIT');return results}catch(error){sqlite.exec('ROLLBACK');throw error}},prepare(sql:string){const query=sqlite.prepare(sql);let args:any[]=[];return {bind(...values:any[]){args=values;return this},async first(){return query.get(...args)??null},async all(){return {results:query.all(...args)}},async run(){const r=query.run(...args);return {meta:{changes:Number(r.changes)}}}}}}
 return {db,sqlite}
}
const report=(id:string,finishedAt:number)=>({id,finishedAt,title:'ПОРАЖЕНИЕ',side:'blue',count:3,durationSeconds:68,conclusion:'РО-05: резерв прибыл после прорыва.',insights:[{id:'causal-1',seconds:24,sector:1,observation:'У артиллерии 43 против 48.'}],events:[{seconds:32,sector:1,kind:'arrival',side:'red',amount:148}],turningPoints:[{sector:1,situation:'Недостаток прикрытия',consequence:'Потеря артиллерии'}],notes:[]})
async function call(db:any,body:any,code='advisor',options:any={}){
 const url=new URL(`https://game.test/api/brigade/${code}${options.query??''}`),request=new Request(url,{method:options.method??'POST'})
 return handleBrigadeAdvisor({request,url,env:{DB:db,OPENAI_API_KEY:'test'},uid:options.uid??'owner',code,body,context:maps,now:options.now??100000,fetcher:options.fetcher})
}
const message={thread:'4',text:'Разбери последний бой',history:[],asOrder:false,version:0}
const modelReply={replies:[{officer:'Кедр',text:'По отчёту помощь опоздала.',cells:['РО-05','0:24','f14','F14']}],orders:[]}
const response=()=>Response.json({output:[{content:[{type:'output_text',text:JSON.stringify(modelReply)}]}]})
test('report analysis survives the exact live failure: district and time in optional cell metadata',()=>{
 const result=normalizeAdvisorReplies(modelReply)
 assert.equal(result[0].text,'По отчёту помощь опоздала.');assert.deepEqual(result[0].cells,['F14'])
 assert.throws(()=>normalizeAdvisorReplies({replies:[{officer:'Кедр',text:null}]}),/некорректный/)
})
test('manually attached report, notes and quoted message reach the personal officer with canonical district mapping',async()=>{
 const {db,sqlite}=database();try{
  await call(db,{report:report('manual-battle',200)},'reports')
  await call(db,{id:'manual-battle',note:'Проверить время решения о резерве.'},'reports')
  const quote={id:'message-123',speaker:'Буря',text:'Помощь опоздала.',reportId:'manual-battle'};let context:any,schema:any
  const r=await call(db,{...message,text:'Почему ты так считаешь?',reportId:'manual-battle',replyTo:quote},'advisor',{fetcher:async(_url:string,init:any)=>{const p=JSON.parse(init.body);schema=p.text.format.schema;context=JSON.parse(p.input[0].content.split('AuthoritativeContext:\n')[1]);return response()}})
  assert.equal(context.report.id,'manual-battle');assert.equal(context.report.events[0].amount,148);assert.equal(context.report.notes[0].text,'Проверить время решения о резерве.');assert.equal(context.reportDistrict,1);assert.equal(context.maps[4].cells.length,200);assert.deepEqual(context.replyTo,quote)
  assert.ok(schema.properties.replies.items.properties.cells.items.enum.includes('J20'));assert.ok(!schema.properties.replies.items.properties.cells.items.enum.includes('0:24'))
  assert.equal(r.report.id,'manual-battle');assert.deepEqual(r.replies[0].cells,['F14']);assert.deepEqual(r.accepted,[])
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM brigade_briefings').get()!.n,0)
 }finally{sqlite.close()}
})
test('latest report is ordered by battle time, remains owner-scoped, and notes/resends cannot reorder battles',async()=>{
 const {db,sqlite}=database();try{
  await call(db,{report:report('older-battle',100)},'reports',{now:100})
  await call(db,{report:report('newer-battle',200)},'reports',{now:200})
  await call(db,{report:report('foreign-battle',900)},'reports',{uid:'other',now:900})
  await call(db,{id:'older-battle',note:'Новое дополнение к старому бою.'},'reports',{now:1000})
  await call(db,{report:report('older-battle',5000)},'reports',{now:5000})
  const list=await call(db,{},'reports',{method:'GET'});assert.deepEqual(list.reports.map((r:any)=>r.id),['newer-battle','older-battle']);assert.equal(list.reports[1].finishedAt,100)
  const r=await call(db,{...message,reportId:'latest'},'advisor',{fetcher:async(_url:string,init:any)=>{const c=JSON.parse(JSON.parse(init.body).input[0].content.split('AuthoritativeContext:\n')[1]);assert.equal(c.report.id,'newer-battle');return response()}});assert.equal(r.report.id,'newer-battle')
  const old=await call(db,{},'reports',{method:'GET',query:'?id=older-battle'});assert.equal(old.report.notes.length,1)
 }finally{sqlite.close()}
})
test('missing latest report returns a useful error before calling the model',async()=>{
 const {db,sqlite}=database();try{let fetched=false;await assert.rejects(()=>call(db,{...message,reportId:'latest'},'advisor',{fetcher:()=>{fetched=true}}),/Сохранённых отчётов пока нет/);assert.equal(fetched,false)}finally{sqlite.close()}
})
test('a quoted message cannot bypass owner-scoped report access',async()=>{
 const {db,sqlite}=database();try{
  await call(db,{report:report('foreign-battle',200)},'reports',{uid:'other'})
  let fetched=false;await assert.rejects(()=>call(db,{...message,reportId:'foreign-battle',replyTo:{id:'message-123',speaker:'Буря',text:'Текст',reportId:'foreign-battle'}},'advisor',{fetcher:()=>{fetched=true}}),/не найден/);assert.equal(fetched,false)
 }finally{sqlite.close()}
})
test('latest battle requests and local/cloud merging keep actual local finish time',()=>{
 for(const text of ['Разбери последний бой','Причины поражения в последнем бою?','Подтяни последний отчёт','Розбери останній бій'])assert.ok(asksForLatestReport(text),text)
 assert.equal(asksForLatestReport('Ответь на последнее сообщение'),false)
 const local=[report('older',100),report('local-newest',300)],cloud=[report('older',900),report('cloud',200)]
 assert.deepEqual(mergeReportItems(local as any,cloud as any).map(r=>r.id),['local-newest','cloud','older'])
})
test('message quotations retain their target and report context, while HTML and contact names are escaped',()=>{
 const q={id:'message-123',speaker:'Кедр',text:'Почему <img src=x onerror=alert(1)>?',reportId:'manual-battle'}
 assert.match(quoteMarkup(q),/data-quote="message-123"/);assert.doesNotMatch(quoteMarkup(q),/<img/);assert.match(quoteMarkup(q,true),/data-reply-cancel/)
 assert.match(quotedHistory('Уточни',q,'Вы',q.reportId),/Ответ на сообщение Кедр/);assert.match(quotedHistory('Уточни',q,'Вы',q.reportId),/manual-battle/)
 const linked=linkOfficerNames('Кедр, спроси Буря. Кедровый лес <script>',[{name:'Кедр',id:4},{name:'Буря',id:3}]);assert.equal((linked.match(/data-contact=/g)??[]).length,2);assert.match(linked,/data-contact="3"/);assert.match(linked,/Кедровый лес &lt;script&gt;/)
 const custom=linkOfficerNames('Лис [1] <b>',[{name:'Лис [1]',id:2}]);assert.match(custom,/data-contact="2"/);assert.doesNotMatch(custom,/<b>/)
})

test('long quoted discussions retain newest messages within the server history budget',()=>{
 const history=recentChatHistory(Array.from({length:40},(_,i)=>({role:'assistant',text:String(i)+':'+('я'.repeat(7990))})))
 assert.ok(JSON.stringify(history).length<=56000);assert.ok(history.length>0);assert.match(history.at(-1)!.text,/^39:/)
})
