import test from 'node:test'
import assert from 'node:assert/strict'
import {queueDurableReport,acknowledgeDurableReport,pendingReportEntries,restoreDurableReports,recordReportFailure} from '../src/game/reportOutbox'
import {auth} from '../src/firebase/config'
import {deliverReport} from '../src/game/reportDelivery'
import {buildEnemyBattleReport} from '../src/game/enemy/battle-report'

// An asynchronous transaction fixture, independent of localStorage. Stored rows
// outlive connections, so a cold account can recover without an in-memory copy.
function durableFixture(t:any,options:{failWrites?:()=>boolean;local?:Map<string,string>}={}){
 const rows=new Map<string,string>(),originals=['indexedDB','IDBKeyRange','localStorage'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)] as const)
 const db={close(){},transaction(){
  let pending=0,completed=false
  const tx:any={oncomplete:null,onerror:null,onabort:null,objectStore:()=>store}
  const schedule=(fn:()=>void)=>{pending++;queueMicrotask(()=>{fn();pending--;queueMicrotask(()=>{if(!pending&&!completed){completed=true;tx.oncomplete?.()}})})}
  const store={
   get(key:string){const request:any={result:undefined,onsuccess:null};schedule(()=>{request.result=rows.get(key);request.onsuccess?.()});return request},
   put(value:string,key:string){schedule(()=>{if(options.failWrites?.()){tx.error=new Error('IndexedDB write failed');tx.onerror?.()}else rows.set(key,value)})},
   delete(key:string){schedule(()=>{if(options.failWrites?.()){tx.error=new Error('IndexedDB delete failed');tx.onerror?.()}else rows.delete(key)})},
   openCursor(range:{lower:string;upper:string}){
    const matches=[...rows].filter(([key])=>key>=range.lower&&key<=range.upper),request:any={result:null,onsuccess:null};let index=0
    const next=()=>schedule(()=>{const item=matches[index++];request.result=item?{key:item[0],value:item[1],continue:next}:null;request.onsuccess?.()});next();return request
   },
  };return tx
 }}
 Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{open(){const request:any={result:db,onsuccess:null};queueMicrotask(()=>request.onsuccess?.());return request}}})
 Object.defineProperty(globalThis,'IDBKeyRange',{configurable:true,value:{bound:(lower:string,upper:string)=>({lower,upper})}})
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:options.local?{getItem:(key:string)=>options.local!.get(key)??null,setItem:(key:string,value:string)=>options.local!.set(key,value),removeItem:(key:string)=>options.local!.delete(key),get length(){return options.local!.size},key:(i:number)=>[...options.local!.keys()][i]??null}:{getItem:()=>null,setItem:()=>{throw new Error('Quota exceeded')},get length(){return 0},key:()=>null}})
 t.after(()=>{for(const [name,descriptor] of originals)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else Reflect.deleteProperty(globalThis,name)})
 return rows
}
const report=()=>buildEnemyBattleReport({id:'TRAIN-durable',roomCode:'TRAIN-durable',mode:'training',side:'blue',mapId:'mining-v1',opponentName:'ИИ',difficulty:'exam',outcome:'victory',reason:'captured',ownLosses:12,enemyLosses:35,finishedAt:5000,durationSeconds:400,replayAvailable:false},null)

test('report outbox survives localStorage exhaustion and a stale receipt cannot delete newer evidence',async t=>{
 const rows=durableFixture(t),old=report(),first=await queueDurableReport('durable-owner','reports',old)
 assert.ok(first);assert.equal(rows.size,1)
 const next={...old,insights:Array.from({length:6},(_,i)=>({title:'Эпизод '+i,observation:'Д'.repeat(900000)}))}
 const second=await queueDurableReport('durable-owner','reports',next);assert.ok(second);assert.notEqual(first,second)
 await acknowledgeDurableReport('durable-owner','reports',old.id,first)
 assert.equal(rows.size,1);assert.deepEqual(pendingReportEntries('durable-owner')[0].report,JSON.parse(JSON.stringify(next)))
 await recordReportFailure('durable-owner','reports',old.id,second,new Error('Connection lost'))
 const retained=JSON.parse([...rows.values()][0]);assert.deepEqual(retained.report,JSON.parse(JSON.stringify(next)));assert.equal(retained.failure.retryable,true)
 const latest=[...rows.values()][0]
 await acknowledgeDurableReport('durable-owner','reports',old.id,latest)
 assert.equal(rows.size,0);assert.equal(pendingReportEntries('durable-owner').length,0)
})

test('cold account restores persistent failure and original material without reading another account',async t=>{
 const rows=durableFixture(t),payload={destination:'reports',report:report(),failure:{message:'Invalid field',status:400,retryable:false,field:'report.title',at:100}}
 rows.set('combat_pending_report:cold-owner:reports:TRAIN-durable',JSON.stringify(payload))
 rows.set('combat_pending_report:other-owner:reports:TRAIN-durable',JSON.stringify({...payload,report:{...payload.report,title:'Private'}}))
 assert.deepEqual(pendingReportEntries('cold-owner'),[])
 await restoreDurableReports('cold-owner')
 assert.deepEqual(pendingReportEntries('cold-owner'),JSON.parse(JSON.stringify([payload])))
 assert.deepEqual(pendingReportEntries('other-owner'),[])
})

test('a newer localStorage fallback survives restoration of an older IndexedDB report and keeps its permanent rejection',async t=>{
 let failWrites=false
 const local=new Map<string,string>(),rows=durableFixture(t,{local,failWrites:()=>failWrites}),owner='fallback-revision-owner'
 const original=report(),first=await queueDurableReport(owner,'reports',original)
 assert.ok(first);assert.equal(rows.size,1)
 failWrites=true
 const updated={...original,conclusion:'Recovered opening orders, retained in full'}
 const second=await queueDurableReport(owner,'reports',updated);assert.ok(second);assert.notEqual(second,first)
 assert.equal(JSON.parse([...rows.values()][0]).report.conclusion,original.conclusion,'old IDB row still exists after its write failed')
 assert.equal(local.size,1)
 // A reload restores the old IDB row into memory. It must not mask the newer
 // durable fallback, including a non-retryable refusal attached afterwards.
 await recordReportFailure(owner,'reports',original.id,second,Object.assign(new Error('Invalid source'),{status:422,retryable:false}))
 await restoreDurableReports(owner)
 assert.equal(pendingReportEntries(owner)[0].report.conclusion,updated.conclusion)
 assert.equal(pendingReportEntries(owner)[0].failure?.retryable,false)
 await acknowledgeDurableReport(owner,'reports',original.id,first)
 assert.equal(pendingReportEntries(owner)[0].report.conclusion,updated.conclusion,'stale receipt cannot delete the new fallback')
 failWrites=false
 const retried=await queueDurableReport(owner,'reports',updated);assert.ok(retried)
 assert.equal(JSON.parse(retried).failure.retryable,false,'restoration must not restart permanent retries')
 assert.equal(local.size,0);assert.equal(rows.size,1)
 await acknowledgeDurableReport(owner,'reports',original.id,retried)
 await restoreDurableReports(owner)
 assert.equal(rows.size,0);assert.equal(pendingReportEntries(owner).length,0)
})

test('a duplicate receipt from an already completed upload never retires a later enrichment of the same report',async t=>{
 const rows=durableFixture(t),owner='completed-receipt-owner',original=report()
 const first=await queueDurableReport(owner,'reports',original);assert.ok(first)
 const prior=await queueDurableReport(owner,'reports',{...original,conclusion:'First enrichment'});assert.ok(prior)
 await acknowledgeDurableReport(owner,'reports',original.id,prior)
 assert.equal(rows.size,0)
 const later=await queueDurableReport(owner,'reports',{...original,conclusion:'Later recovered orders'});assert.ok(later)
 await acknowledgeDurableReport(owner,'reports',original.id,prior)
 assert.equal(rows.size,1);assert.equal(pendingReportEntries(owner)[0].report.conclusion,'Later recovered orders')
 await acknowledgeDurableReport(owner,'reports',original.id,later)
 assert.equal(rows.size,0)
})

test('an interrupted receipt cleanup retains the latest fallback instead of resurrecting older durable evidence',async t=>{
 let failWrites=false
 const local=new Map<string,string>(),rows=durableFixture(t,{local,failWrites:()=>failWrites}),owner='cleanup-recovery-owner',original=report()
 await queueDurableReport(owner,'reports',original)
 failWrites=true
 const updated={...original,conclusion:'Complete recovered evidence'},token=await queueDurableReport(owner,'reports',updated);assert.ok(token)
 await acknowledgeDurableReport(owner,'reports',original.id,token)
 await restoreDurableReports(owner)
 assert.equal(local.size,1);assert.equal(rows.size,1)
 assert.equal(pendingReportEntries(owner)[0].report.conclusion,updated.conclusion)
 failWrites=false
 await acknowledgeDurableReport(owner,'reports',original.id,token)
 await restoreDurableReports(owner)
 assert.equal(rows.size,0);assert.equal(local.size,0);assert.deepEqual(pendingReportEntries(owner),[])
})


test('switching accounts while the durable outbox opens never uploads the previous account report',async t=>{
 const rows=durableFixture(t),previousUser=auth.currentUser,previousFetch=globalThis.fetch
 ;(auth as any).currentUser={uid:'opening-owner',getIdToken:async()=> 'synthetic-token'}
 const open=indexedDB.open.bind(indexedDB)
 ;(indexedDB as any).open=(...args:any[])=>{const result=(open as any)(...args);queueMicrotask(()=>{(auth as any).currentUser={uid:'different-owner',getIdToken:async()=> 'other-token'}});return result}
 let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({saved:true})}
 try{
  await assert.rejects(()=>deliverReport('reports',report()),(e:any)=>e.status===401&&e.reportQueued===true)
  assert.equal(calls,0);assert.equal(rows.size,1)
  assert.ok([...rows.keys()][0].startsWith('combat_pending_report:opening-owner:'))
 }finally{(auth as any).currentUser=previousUser;globalThis.fetch=previousFetch}
})
