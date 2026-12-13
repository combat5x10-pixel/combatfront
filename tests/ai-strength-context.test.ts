import test from 'node:test'
import assert from 'node:assert/strict'
import {aiReport,aiStrengthTimeline} from '../server/ai-context.mjs'
import {matureAccount} from '../scripts/ai-fixture.mjs'
import {handleEnemyAdvisor} from '../server/enemy-advisor.mjs'
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'

function timeline(){
 const samples=Array.from({length:256},(_,seconds)=>({seconds,blue:seconds===137?220:150,red:seconds>=138?90:160,blueLosses:0,redLosses:seconds>=138?70:0}))
 return {revision:1,scope:'total-troops',samples,sourceFrames:2560,startSeconds:0,endSeconds:255,maxGapSeconds:.1,compacted:true,coverage:{complete:true,notes:[],gaps:[]},moments:[{id:'swing',startSeconds:130,seconds:138,endSeconds:145,before:samples[130],after:samples[145],title:'Смена соотношения',description:'Сравнить манёвры до изменения и последствия.',evidenceStartSeconds:110,evidenceEndSeconds:165,eventsAvailable:2,eventsOmitted:0,events:[{seconds:119,side:'blue',label:'Приказ на переброску 40 бойцов'},{seconds:154,side:'red',label:'Отход после контакта'}]}]}
}

test('report retains the total curve and maneuver windows despite district focus and large generic evidence',()=>{
 const t=timeline(),source={side:'red',strengthTimeline:t,insights:Array.from({length:140},(_,sector)=>({sector,observation:'Подробное наблюдение '.repeat(200)})),events:[]}
 const result=aiReport(source,{focus:2,faction:'enemy'})
 assert.ok(Buffer.byteLength(JSON.stringify(result))<42000)
 assert.deepEqual(result.strengthTimeline.samples,t.samples.map(s=>[s.seconds,s.blue,s.red,s.blueLosses,s.redLosses]))
 assert.deepEqual(result.strengthTimeline.moments[0].before,[130,150,160,0,0])
 assert.equal(result.strengthTimeline.moments[0].events[0].seconds,119)
 assert.equal(result.strengthTimeline.moments[0].events[1].seconds,154)
 assert.equal(result.side,'red')
 assert.equal(source.strengthTimeline.samples.length,256)
})

test('extra AI compaction preserves exact peak, endpoints and selected change endpoints with explicit omissions',()=>{
 const t=timeline();t.samples=Array.from({length:10000},(_,seconds)=>({seconds,blue:seconds===4321?800:150,red:160,blueLosses:0,redLosses:0}))
 const result=aiStrengthTimeline(t)
 assert.ok(Buffer.byteLength(JSON.stringify(result))<=18000)
 assert.ok(result.samples.some((s:number[])=>s[0]===4321&&s[1]===800))
 assert.equal(result.samples[0][0],0);assert.equal(result.samples.at(-1)[0],9999)
 assert.equal(result.omittedReportSamples,10000-result.samples.length)
 assert.deepEqual(result.moments[0].after,[145,150,90,0,70])
})

test('both commander channels receive the common total curve and analysis instructions without a live AI call',async()=>{
 const f=await matureAccount()
 try{
  f.report.strengthTimeline=timeline()
  f.sqlite.prepare('UPDATE brigade_reports SET payload=? WHERE uid=? AND id=?').run(JSON.stringify(f.report),f.uid,f.report.id)
  let calls=0
  const fetcher=async(_url:any,init:any)=>{
   const requestBody=JSON.parse(init.body),prompt=requestBody.input.find((m:any)=>m.role==='developer').content
   assert.match(prompt,/Переброска войск внутри стороны сама по себе общий итог не меняет/)
   const marker=prompt.includes('AuthoritativeContext:\n')?'AuthoritativeContext:\n':'Context:\n'
   const context=JSON.parse(prompt.slice(prompt.lastIndexOf(marker)+marker.length))
   assert.equal(context.report.strengthTimeline.samples.length,256)
   assert.equal(context.report.strengthTimeline.samples[137][1],220)
   assert.equal(context.report.strengthTimeline.moments[0].events[1].seconds,154)
   calls++
   return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Верес',text:'Численность изменилась, сопоставим события.',cells:[]}],orders:[],changes:[]})}]}]})
  }
  const request=new Request('https://fixture.test/api/brigade/advisor',{method:'POST'}),now=Date.now()
  await handleBrigadeAdvisor({request,env:{DB:f.DB,OPENAI_API_KEY:'fixture'},uid:f.uid,body:{thread:'group',version:1,history:[],text:'Разберите изменение численности. Не меняй настройки.',reportId:f.report.id},code:'advisor',url:new URL(request.url),now,context:f.context,fetcher})
  await handleEnemyAdvisor({request,env:{DB:f.DB,OPENAI_API_KEY:'fixture'},uid:f.uid,body:{mode:'brigade',difficulty:'exam',officer:1,version:0,apply:false,history:[],text:'Разберите изменение численности.',reportId:f.report.id},code:'enemy-chat',now:now+2000,fetcher})
  assert.equal(calls,2)
 }finally{f.sqlite.close()}
})
