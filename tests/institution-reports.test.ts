import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {institutionReports} from '../server/institution-reports.mjs'
import {encodeStoredReport} from '../server/report-storage.mjs'
import {handleAcademy} from '../server/academy'

function fixture(){
 const sql=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+f,'utf8'))
 const db:any={prepare(query:string){const statement=sql.prepare(query);let args:any[]=[];return{bind(...v:any[]){args=v;return this},async first(){return statement.get(...args)??null},async all(){return{results:statement.all(...args)}},async run(){return{meta:{changes:Number(statement.run(...args).changes)}}}}},async batch(statements:any[]){sql.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}}
 return{sql,db,async add(id:string,count:number,finishedAt:number,uid='owner'){
  const report={id,count,finishedAt,side:'blue',title:'Проверка отчёта '+id,conclusion:'Прорыв в РО-05 на 55 секунде.',insights:Array.from({length:300},(_,i)=>({id:'event-'+i,observation:'Огонь и движение подтверждены журналом. '.repeat(30),seconds:i,sector:0})),battleMode:count===1?'battalion':'brigade'}
  const payload=await encodeStoredReport(report)
  if(count===1)sql.prepare('INSERT INTO enemy_battle_reports(uid,id,payload,finished_at) VALUES(?,?,?,?)').run(uid,id,payload,finishedAt)
  else sql.prepare("INSERT INTO brigade_reports(uid,id,payload,notes,updated_at) VALUES(?,?,?,'[]',?)").run(uid,id,payload,finishedAt)
  return report
 }}
}
test('battle review receives actual compressed brigade and battalion reports, newest first, with owner isolation',async()=>{
 const f=fixture();try{
  await f.add('brigade-own',9,200);await f.add('battalion-own',1,100);await f.add('private-other',9,300,'other')
  const reports=await institutionReports(f.db,'owner')
  assert.deepEqual(reports.map((r:any)=>r.id),['brigade-own','battalion-own'])
  assert.match(reports[0].conclusion,/РО-05/);assert.equal(reports[0].reportSource,'reports')
  assert.ok(reports[0].insights.length>0);assert.equal(JSON.stringify(reports).includes('gzip-base64'),false)
  await assert.rejects(()=>institutionReports(f.db,'owner',{reportId:'private-other',reportSource:'reports'}),(e:any)=>e.status===404)
 }finally{f.sql.close()}
})
test('explicit older attachment reaches the institution model and review action instead of recent memory summaries',async()=>{
 const f=fixture();try{
  await f.add('chosen-old',9,10);await f.add('unselected-new',9,200)
  let sent:any
  const body={institution:'academy',action:'chat',text:'Разбери приложенный бой',reportId:'chosen-old',reportSource:'reports',requestId:'review-report-test-1'}
  const response=await handleAcademy({db:f.db,uid:'owner',body,request:new Request('https://game.test/academy',{method:'POST'}),now:1800000000000,env:{OPENAI_API_KEY:'fake'},fetcher:async(_url:any,init:any)=>{
   sent=JSON.parse(init.body)
   return Response.json({status:'completed',usage:{input_tokens:120,output_tokens:50},output:[{content:[{type:'output_text',text:JSON.stringify({text:'В приложенном отчёте зафиксирован прорыв в РО-05.',proposedAction:null})}]}]})
  }} as any)
  const prompt=JSON.stringify(sent.input);assert.match(prompt,/chosen-old/);assert.match(prompt,/РО-05/);assert.doesNotMatch(prompt,/unselected-new/)
  assert.match(response.state.chats.academy.at(-1).text,/прорыв/)
  const review=await handleAcademy({db:f.db,uid:'owner',body:{...body,action:'review',text:'Покажи отчёт',requestId:'review-report-test'},request:new Request('https://game.test/academy',{method:'POST'}),now:1800000002000} as any)
  assert.match(review.state.chats.academy.at(-1).text,/chosen-old/)
 }finally{f.sql.close()}
})
