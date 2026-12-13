import test from 'node:test'
import assert from 'node:assert/strict'
import {fetchApiResponse,readApiJson} from '../src/game/apiRequest'
import {queueReport,acknowledgeReport,pendingReportEntries,pendingReport} from '../src/game/reportOutbox'
import {readReportWithLocalFallback} from '../src/game/reportFallback'
import {deliverReport,syncPendingReportUploads} from '../src/game/reportDelivery'
import {auth} from '../src/firebase/config'
import {buildEnemyBattleReport} from '../src/game/enemy/battle-report'
import type {BattleRecord} from '../src/types'

const record:BattleRecord={id:'TRAIN-delivery',roomCode:'TRAIN-delivery',mode:'training',side:'blue',mapId:'mining-v1',opponentName:'ИИ',difficulty:'exam',outcome:'defeat',reason:'captured',ownLosses:60,enemyLosses:10,finishedAt:5000,durationSeconds:90,replayAvailable:false}
const report=()=>buildEnemyBattleReport(record,null)
function localStorageFixture(){
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),values=new Map<string,string>()
 const storage:Storage={get length(){return values.size},key:index=>[...values.keys()][index]??null,getItem:key=>values.get(key)??null,setItem:(key,value)=>{values.set(key,value)},removeItem:key=>{values.delete(key)},clear:()=>values.clear()}
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage})
 return ()=>{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete (globalThis as any).localStorage}
}

test('finished report outbox survives retries, isolates owners, and never acknowledges a newer report',()=>{
 const restore=localStorageFixture()
 try{
  const original=report(),first=queueReport('owner','enemy-reports',original)!
  assert.equal(pendingReportEntries('other-owner').length,0)
  assert.equal(pendingReport('owner','reports',original.id),undefined)
  const updated={...original,conclusion:'Уточнённый разбор',syncWarning:'Device-only notice'}
  const latest=queueReport('owner','enemy-reports',updated)!
  acknowledgeReport('owner','enemy-reports',original.id,first)
  assert.equal(pendingReport('owner','enemy-reports',original.id)?.conclusion,updated.conclusion)
  assert.equal(pendingReport('owner','enemy-reports',original.id)?.syncWarning,undefined)
  acknowledgeReport('owner','enemy-reports',original.id,latest)
  assert.deepEqual(pendingReportEntries('owner'),[])
 }finally{restore()}
})

test('report fallback retains completed local analysis on outages and keeps permission failures visible',async()=>{
 const local=report()
 for(const status of [0,503,undefined,404]){
  const result=await readReportWithLocalFallback(async()=>{throw Object.assign(new Error('Load failed'),{status})},async()=>local)
  assert.equal(result.id,local.id);assert.equal(result.battle.outcome,'defeat')
  assert.match(result.syncWarning!,/с этого устройства/)
 }
 for(const status of [401,403,400]){
  const error=Object.assign(new Error('Failure'),{status});let localRead=false
  await assert.rejects(()=>readReportWithLocalFallback(async()=>{throw error},async()=>{localRead=true;return local}),e=>e===error)
  assert.equal(localRead,false)
 }
 const failure=new Error('Unavailable')
 await assert.rejects(()=>readReportWithLocalFallback(async()=>{throw failure},async()=>null),e=>e===failure)
})

test('API failures distinguish Safari connectivity errors, invalid backend responses and permission errors',async()=>{
 const originalFetch=globalThis.fetch
 try{
  globalThis.fetch=async()=>{throw new TypeError('Load failed')}
  await assert.rejects(()=>fetchApiResponse('/api/brigade/reports',{}),(error:any)=>error.status===0&&/соединение/.test(error.message)&&!error.message.includes('Load failed'))
  await assert.rejects(()=>readApiJson(new Response('<html>App shell</html>',{headers:{'content-type':'text/html'}})),(error:any)=>error.status===502)
  await assert.rejects(()=>readApiJson(Response.json({error:'Доступ закрыт'},{status:403})),(error:any)=>error.status===403&&error.message==='Доступ закрыт')
  const controller=new AbortController(),cancel=new Error('Screen closed');controller.abort(cancel)
  await assert.rejects(()=>fetchApiResponse('/api/brigade/reports',{signal:controller.signal}),e=>e===cancel)
 }finally{globalThis.fetch=originalFetch}
})

test('failed final report upload and failed automatic review both stay queued until server confirms recovery',async()=>{
 const restore=localStorageFixture(),originalFetch=globalThis.fetch,previousUser=auth.currentUser
 const uid='delivery-owner';(auth as any).currentUser={uid,getIdToken:async()=> 'synthetic-delivery-token'}
 try{
  globalThis.fetch=async()=>{throw new TypeError('Load failed')}
  await assert.rejects(()=>deliverReport('enemy-reports',report()),(error:any)=>error.status===0&&error.reportQueued===true)
  assert.equal(pendingReportEntries(uid).length,1)
  globalThis.fetch=async()=>Response.json({report:report(),serviceReviewPending:true})
  await assert.rejects(()=>syncPendingReportUploads(),(error:any)=>error.status===503&&error.reportQueued===true)
  assert.equal(pendingReportEntries(uid).length,1)
  let calls=0
  globalThis.fetch=async(path,init)=>{
   calls++;assert.equal(path,'/api/brigade/enemy-reports')
   assert.equal(JSON.parse(init!.body as string).report.battle.outcome,'defeat')
   assert.equal(pendingReportEntries(uid).length,1,'retain the report until the response is acknowledged')
   return Response.json({serviceReview:{created:1}})
  }
  await syncPendingReportUploads()
  assert.equal(calls,1);assert.deepEqual(pendingReportEntries(uid),[])
 }finally{(auth as any).currentUser=previousUser;globalThis.fetch=originalFetch;restore()}
})

test('switching accounts during upload retains the original owner report and never retries under another user',async()=>{
 const restore=localStorageFixture(),originalFetch=globalThis.fetch,previousUser=auth.currentUser
 ;(auth as any).currentUser={uid:'first-owner',getIdToken:async()=> 'synthetic-delivery-token'}
 try{
  globalThis.fetch=async()=>{(auth as any).currentUser={uid:'second-owner',getIdToken:async()=> 'other-synthetic-token'};return Response.json({serviceReview:{created:0}})}
  await assert.rejects(()=>deliverReport('reports',report()),(error:any)=>error.status===401)
  assert.equal(pendingReportEntries('first-owner').length,1)
  assert.equal(pendingReportEntries('second-owner').length,0)
  globalThis.fetch=async()=>{throw new Error('Must not send previous owner report')}
  await syncPendingReportUploads()
 }finally{(auth as any).currentUser=previousUser;globalThis.fetch=originalFetch;restore()}
})

test('an invalid queued report does not block another completed battle',async()=>{
 const restore=localStorageFixture(),originalFetch=globalThis.fetch,previousUser=auth.currentUser
 ;(auth as any).currentUser={uid:'owner-poison',getIdToken:async()=> 'synthetic-delivery-token'}
 try{
  queueReport('owner-poison','reports',{...report(),id:'invalid',finishedAt:6000})
  queueReport('owner-poison','reports',report())
  const sent:string[]=[]
  globalThis.fetch=async(_path,init)=>{const id=JSON.parse(init!.body as string).report.id;sent.push(id);return id==='invalid'?Response.json({error:'Invalid saved report'},{status:400}):Response.json({serviceReview:{created:0}})}
  await assert.rejects(()=>syncPendingReportUploads(),(error:any)=>error.status===400)
  assert.deepEqual(sent,['invalid',record.id]);assert.deepEqual(pendingReportEntries('owner-poison').map(entry=>entry.report.id),['invalid'])
 }finally{(auth as any).currentUser=previousUser;globalThis.fetch=originalFetch;restore()}
})

test('storage quota failure never claims the failed upload is saved',async()=>{
 const restore=localStorageFixture(),originalFetch=globalThis.fetch,previousUser=auth.currentUser
 ;(auth as any).currentUser={uid:'owner-quota',getIdToken:async()=> 'synthetic-delivery-token'}
 try{
  localStorage.setItem=()=>{throw new Error('Quota exceeded')}
  globalThis.fetch=async()=>{throw new TypeError('Load failed')}
  await assert.rejects(()=>deliverReport('reports',report()),(error:any)=>error.reportQueued===false&&/Не удалось сохранить отчёт на устройстве/.test(error.message))
  assert.equal(pendingReportEntries('owner-quota').length,0)
  globalThis.fetch=async()=>Response.json({error:'Некорректный список эпизодов боя.'},{status:400})
  await assert.rejects(()=>deliverReport('reports',report()),(error:any)=>error.status===400&&/список эпизодов/.test(error.message)&&!/освободите место/i.test(error.message))
 }finally{(auth as any).currentUser=previousUser;globalThis.fetch=originalFetch;restore()}
})

test('permanent report failures persist diagnostics and stop unchanged automatic retries; corrected material can be sent',async()=>{
 const restore=localStorageFixture(),originalFetch=globalThis.fetch,previousUser=auth.currentUser,uid='owner-permanent'
 ;(auth as any).currentUser={uid,getIdToken:async()=> 'synthetic-delivery-token'}
 try{
  let calls=0
  globalThis.fetch=async()=>{calls++;return Response.json({error:'Wrong side',code:'REPORT_ID_CONFLICT',field:'report.side',requestId:'request-diagnostic',retryable:false},{status:409})}
  await assert.rejects(()=>deliverReport('reports',report()),(e:any)=>e.code==='REPORT_ID_CONFLICT'&&e.field==='report.side'&&e.requestId==='request-diagnostic')
  await syncPendingReportUploads();await syncPendingReportUploads()
  assert.equal(calls,1,'same rejected bytes must not be resent on every lobby visit')
  assert.equal(pendingReportEntries(uid)[0].failure?.retryable,false)
  assert.match(pendingReport(uid,'reports',report().id)?.syncWarning??'',/Отправка остановлена/)
  assert.deepEqual(pendingReportEntries(uid)[0].report,JSON.parse(JSON.stringify(report())),'retain original evidence without truncation')
  globalThis.fetch=async()=>{calls++;return Response.json({saved:true})}
  await deliverReport('reports',{...report(),conclusion:'Исправлено'})
  assert.equal(calls,2);assert.equal(pendingReportEntries(uid).length,0)
 }finally{(auth as any).currentUser=previousUser;globalThis.fetch=originalFetch;restore()}
})
