import test from 'node:test'
import assert from 'node:assert/strict'
import {matureAccount} from '../scripts/ai-fixture.mjs'
import {archiveAdvisorConversation} from '../server/messenger-archive.mjs'
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs'
import {handleBrigadeRequest,validBriefingProfile} from '../server/brigade.mjs'
import {doctrineFields} from '../shared/commander-settings.mjs'

const prose=(length:number)=>'Сохранённое наблюдение: отряд удерживал рубеж, резерв проверял соседний проход, приказ и фактическое движение различаются. '.repeat(Math.ceil(length/100)).slice(0,length)
const evidence=(input:any[],key:string)=>input.flatMap(m=>{try{const value=JSON.parse(m.content);return value[key]?[value[key]]:[]}catch{return []}}).at(-1)
const profileRow=(f:any)=>f.sqlite.prepare('SELECT payload,version FROM brigade_briefings WHERE uid=?').get(f.uid)
const response=(result:any)=>new Response([
 {type:'response.output_text.delta',delta:JSON.stringify(result)},
 {type:'response.completed',response:{status:'completed',usage:{input_tokens:100,output_tokens:50},output:[]}},
].map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
const order=(kind:string,values:any={})=>({district:4,kind,reservePercent:null,attackPercent:null,decisionMs:null,operation:null,from:null,to:null,path:[],amount:null,shape:'line',radius:null,summary:'Сохранить резерв для проверки гипотезы',officerName:null,avatarId:null,...Object.fromEntries(Object.keys(doctrineFields).map(k=>[k,null])),...values})

async function largeAccount(t:any){
 const f=await matureAccount();t.after(()=>f.sqlite.close())
 const id='LARGE-RO05',session='large-cyrillic-session',now=1800000300000
 const profile={...f.profile,standing:Array.from({length:60},(_,i)=>({id:'standing-'+i,at:now-i,text:prose(800),thread:'group'})),operations:Object.fromEntries(Object.entries(f.profile.operations).map(([key,value]:[string,any])=>[key,{...value,intent:prose(100)}]))}
 assert.equal(validBriefingProfile(profile),true)
 f.sqlite.prepare('UPDATE brigade_briefings SET payload=? WHERE uid=?').run(JSON.stringify(profile),f.uid)
 const report={...f.report,id,durationSeconds:420,insights:[
  {id:'other-sector',seconds:80,sector:0,title:'Прорыв фланга к артиллерии',observation:'Прорыв прохода во фланг и тыл, неподвижные отряды и орудие.',severity:'critical'},
  {id:'actual-ro05-breakthrough',seconds:405,sector:4,title:'Прорыв в РО-05',observation:'Противник прошёл по открытому проходу; соседний отряд оставался на прежнем рубеже.',severity:'danger'},
 ]}
 f.sqlite.prepare('INSERT INTO brigade_reports(uid,id,payload,notes,updated_at) VALUES(?,?,?,?,?)').run(f.uid,id,JSON.stringify(report),'[]',now)
 // A mature archive is separate from the client history. Both enter the real
 // handler; neither may grow the model request beyond its byte reservation.
 f.sqlite.prepare('INSERT INTO messenger_sessions(uid,id,thread,title,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(f.uid,session,'brigade:group','Разбор большого боя',now-20000,now-1000)
 for(let i=0;i<6;i++)f.sqlite.prepare('INSERT INTO messenger_messages(uid,session,id,payload,search) VALUES(?,?,?,?,?)').run(f.uid,session,'older-'+i,JSON.stringify({id:'older-'+i,role:i%2?'assistant':'user',officer:'Верес',text:prose(1600),at:now-20000+i,reportId:id}),'')
 const events=Array.from({length:150},(_,i)=>({id:'saved-command-'+i,seconds:i*3,type:'command',side:'blue',sector:4,action:'deploy',percentage:50,from:{col:5,row:19},to:{col:5,row:10},note:prose(200)}))
 const frames=[0,400,405,410,420].map(seconds=>({seconds,
  forces:Array.from({length:9},(_,sector)=>Array.from({length:24},(_,i)=>[i%3===0?1:0,1,(i%10)*100,sector===4&&i%3===0?Math.round(1000+Math.max(0,seconds-400)*20):1000+i%2*100,4000,0])),
  forceIds:Array.from({length:9},(_,sector)=>Array.from({length:24},(_,i)=>'unit-'+sector+'-'+i)),guns:Array.from({length:9},()=>[])}))
 const prefix=`tactics/${f.uid}/${id}/`,objects=new Map<string,any>([[prefix+'manifest',{generation:'saved',chunks:1,start:0,metadata:{authoritative:true}}],[prefix+'saved/0',{frames,events}]])
 const reads:string[]=[]
 const env={DB:f.DB,OPENAI_API_KEY:'fixture',REPLAYS:{async get(key:string){reads.push(key);return objects.has(key)?{json:async()=>structuredClone(objects.get(key))}:null}}}
 const text='Обратите внимание: враг прорвал в РО-05 только часть наших редутов, но почему-то оставшаяся часть не перестроилась. Если вертикаль открылась и фронт прорван — немедленно перестраивайте боевой порядок, закрывайте проход во фронте. Нам до победы не хватило буквально 2 секунды. Проанализируйте это. '+prose(1400)
 const body={thread:'group',version:1,stream:true,history:Array.from({length:40},(_,i)=>({role:i%2?'assistant':'user',text:prose(1800)})),text,reportId:id,archive:{session,requestId:'large-inspection-request'}}
 return {...f,id,session,now,profile,report,env,reads,body}
}

// The same fixture against server sources at 8376baacd50583fb43dde148a661dca228960ba2
// reaches 197013 / 208393 / 219789 / 231545 bytes: three model reads then a
// 413 inside the HTTP-200 stream, before the fourth fetch. With the bounded
// context it reaches 135396 / 146776 / 158172 / 169975 and a committed result.
// Counts include UTF-8 JSON of input + schema + the router's 1024-byte reserve.
test('mature nine-district streaming chat completes three archive reads within the real router byte limit and commits only its final order once',async t=>{
 const f=await largeAccount(t),payloads:any[]=[],bounds:number[]=[],pending:Promise<any>[]=[]
 const before=profileRow(f),savedReport=f.sqlite.prepare('SELECT payload FROM brigade_reports WHERE uid=? AND id=?').get(f.uid,f.id).payload
 const finalOrder=order('doctrine',{reservePercent:31})
 const fetcher=async(_url:any,init:any)=>{
  const payload=JSON.parse(init.body),index=payloads.length
  payloads.push(payload);bounds.push(Buffer.byteLength(JSON.stringify({input:payload.input,schema:payload.text.format.schema}),'utf8')+1024)
  assert.equal(payload.stream,true)
  assert.deepEqual(profileRow(f),before,'inspection-only responses must not apply proposed orders')
  if(index<3)return response({inspect:JSON.stringify({kind:'orders',sector:5,seconds:60+index*60,untilSeconds:120+index*60}),replies:[],orders:[order('clear',{district:-1})],battleOrders:[]})
  return response({inspect:null,replies:[{officer:'Верес',text:'В РО-05 сравнил кадры 400, 405 и 410 секунд: противник прошёл вперёд, соседние отряды остались на рубеже. Резерв изменён для проверки гипотезы в следующем бою.',cells:[]}],orders:[finalOrder],battleOrders:[]})
 }
 const send=async()=>{
  const request=new Request('https://game.test/api/brigade/advisor',{method:'POST',headers:{authorization:'Bearer large-fixture-token','content-type':'application/json'},body:JSON.stringify(f.body)})
  const response=await handleBrigadeRequest(request,f.env,{now:()=>f.now,verifyPlayer:async()=>({uid:f.uid}),advisor:handleBrigadeAdvisor,advisorContext:f.context,archiveConversation:archiveAdvisorConversation,fetcher,waitUntil:(task:Promise<any>)=>pending.push(task)})
  assert.equal(response.status,200);assert.match(response.headers.get('content-type')??'',/application\/x-ndjson/)
  const events=(await response.text()).trim().split('\n').map(line=>JSON.parse(line))
  await Promise.all(pending)
  return events
 }
 const events=await send()
 t.diagnostic('Complete input + schema + reservation bytes: '+bounds.join(', '))
 assert.deepEqual(events.filter(event=>event.type==='error'),[],'the HTTP 200 stream must not hide an application error')
 const finals=events.filter(event=>event.type==='result');assert.equal(finals.length,1)
 const result=finals[0].result
 assert.ok(events.filter(event=>event.type==='draft').every(event=>event.replies.every((reply:any)=>reply.text.includes('В РО-05 сравнил кадры'))),'inspection-only drafts must not reach the player')
 assert.equal(payloads.length,4)
 for(const [index,payload] of payloads.entries()){
  assert.ok(bounds[index]<=220000,`round ${index+1} exceeds the router bound`)
  assert.equal(payload.input.filter((m:any)=>m.role==='user').at(-1).content,f.body.text,'latest user text must survive intact')
  assert.deepEqual(evidence(payload.input,'attachedBattleArchive').ref,{source:'reports',id:f.id})
  if(index>0){const page=evidence(payload.input,'archivePage');assert.equal(page.ref.id,f.id);assert.equal(page.coverage.sector,5);assert.ok(page.orders.length>0);assert.equal(page.orders[0].id,'saved-command-'+(20*index))}
 }
 const first=evidence(payloads[0].input,'attachedBattleArchive')
 assert.equal(first.selection.sector,5);assert.equal(first.selection.seconds,0)
 assert.equal(first.situationSelection.sector,5);assert.equal(first.situationSelection.seconds,undefined,'two seconds short of victory is a duration, not the requested replay timestamp')
 assert.equal(first.situation.available,true);assert.equal(first.situation.seconds,405);assert.equal(first.situation.sector,5);assert.equal(first.situation.selectionBasis,'report-episode')
 assert.deepEqual(first.situation.samples.map((s:any)=>s.seconds),[400,405,410])
 assert.ok(first.situation.samples.every((s:any)=>s.positionsRecorded&&s.units.some((u:any)=>u[1]===5)))
 assert.deepEqual(first.situation.samples.map((s:any)=>s.units.find((u:any)=>u[0]==='unit-4-0')[5]),[10,11,12],'the enemy breakthrough is represented by recorded movement')
 assert.deepEqual(first.situation.samples.map((s:any)=>s.units.find((u:any)=>u[0]==='unit-4-1')[5]),[11,11,11],'the adjacent friendly unit has unchanged recorded positions')
 assert.equal(payloads[3].text.format.schema.properties.inspect.type,'null')
 assert.equal(result.version,2);assert.equal(result.accepted.length,1)
 const after=profileRow(f),savedProfile=JSON.parse(after.payload)
 assert.equal(after.version,2);assert.equal(savedProfile.personal['4'].reservePercent,31)
 assert.deepEqual(savedProfile.operations,f.profile.operations,'the discarded clear-all proposal must never modify saved operations')
 assert.deepEqual(savedProfile.group,f.profile.group)
 assert.equal(f.sqlite.prepare('SELECT state FROM messenger_turns WHERE uid=? AND id=?').get(f.uid,f.body.archive.requestId).state,'complete')
 const retried=await send();assert.deepEqual(retried.filter(event=>event.type==='error'),[])
 const retry=retried.find(event=>event.type==='result').result
 assert.equal(retry.version,2);assert.deepEqual(retry.accepted,result.accepted);assert.deepEqual(profileRow(f),after);assert.equal(payloads.length,4)
 assert.equal(f.sqlite.prepare('SELECT payload FROM brigade_reports WHERE uid=? AND id=?').get(f.uid,f.id).payload,savedReport)
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM messenger_messages WHERE uid=? AND session=? AND id LIKE 'older-%'").get(f.uid,f.session).n,6)
 assert.ok(f.reads.includes(`tactics/${f.uid}/${f.id}/saved/0`),'evidence must come from the stored replay')
})
