import test from 'node:test'
import assert from 'node:assert/strict'
import {queueCommanderReplay,syncPendingCommanderReplays} from '../src/game/academy/replay-mirror-queue'
const store=()=>{const data=new Map<string,string>();return {data,get length(){return data.size},key:(i:number)=>[...data.keys()][i]??null,getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v)},removeItem:(k:string)=>{data.delete(k)}}}
function install(t:any){const prior=globalThis.localStorage,storage=store();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage});t.after(()=>Object.defineProperty(globalThis,'localStorage',{configurable:true,value:prior}));return storage}

test('replay retry references survive restart without copying report histories or full recordings',async t=>{
 const storage=install(t),owner='mirror-owner'
 queueCommanderReplay(owner,{id:'2K73',count:1,battle:{id:'2K73',mode:'online'}},'reports')
 assert.equal(storage.length,1);assert.ok([...storage.data.values()][0].length<250)
 const calls:any[]=[]
 await syncPendingCommanderReplays(owner,{storage,owner:()=>owner,canRun:()=>true,prepare:async(...args)=>{calls.push(args);return ''}})
 assert.equal(calls.length,1);assert.equal(calls[0][1].battle.id,'2K73');assert.equal(storage.length,0)
})

test('failed or missing tapes keep a bounded retry while battle-active clients do no archive work',async t=>{
 const storage=install(t),owner='mirror-failure';let now=100,reads=0
 queueCommanderReplay(owner,{id:'2K73',count:1},'reports')
 const deps={storage,owner:()=>owner,canRun:()=>true,now:()=>now,prepare:async()=>{reads++;return 'recording not available'}}
 await syncPendingCommanderReplays(owner,{...deps,canRun:()=>false});assert.equal(reads,0)
 await syncPendingCommanderReplays(owner,deps);assert.equal(reads,1);assert.equal(storage.length,1)
 await syncPendingCommanderReplays(owner,deps);assert.equal(reads,1)
 now=100000;await syncPendingCommanderReplays(owner,deps);assert.equal(reads,2)
})

test('one pass transfers at most two tapes and never processes another account',async t=>{
 const storage=install(t),owner='mirror-limit';let calls=0
 for(let i=0;i<4;i++)queueCommanderReplay(owner,{id:'saved-'+i,count:9},'reports')
 queueCommanderReplay('other',{id:'private',count:9},'reports')
 await syncPendingCommanderReplays(owner,{storage,owner:()=>owner,canRun:()=>true,prepare:async()=>{calls++;return ''}})
 assert.equal(calls,2);assert.equal(storage.length,3);assert.ok([...storage.data.keys()].some(k=>k.includes(':other:')))
})

test('pending report uploads cannot trigger premature probes or starve already committed reports',async t=>{
 const {queueReport}=await import('../src/game/reportOutbox')
 const storage=install(t),owner='mirror-awaiting-commit',calls:string[]=[]
 for(const id of ['pending-a','pending-b','saved-a','saved-b']){
  const report={id,count:9,finishedAt:1}
  queueCommanderReplay(owner,report,'reports')
  if(id.startsWith('pending'))queueReport(owner,'reports',report as any)
 }
 await syncPendingCommanderReplays(owner,{storage,owner:()=>owner,canRun:()=>true,prepare:async(_,report)=>{calls.push(report.id);return ''}})
 assert.deepEqual(calls.sort(),['saved-a','saved-b'])
})
