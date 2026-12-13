import test from 'node:test'
import assert from 'node:assert/strict'
import {initializeApp,deleteApp} from 'firebase/app'
import {connectDatabaseEmulator,getDatabase,goOffline,ref,get,onValue,runTransaction} from 'firebase/database'
import {claimWaitingRoom} from '../src/firebase/roomJoin'
import {createMatchConfig} from '../src/core/match'

const now=1_800_000_000_000
const waiting=()=>({status:'waiting',createdAt:now,createdBy:'host',nickname:'Host',creatorSide:'blue',mechanic:'mechanic1',config:createMatchConfig('flat-v1','blue',42),players:{blue:{uid:'host',connected:true,lastSeen:now,nickname:'Host'}}})

/** Real installed Firebase cache, listeners and transaction state machine.
 * Only its wire transport is replaced. Bind to a local closed emulator port
 * and interrupt synchronously before any connection can open. No account,
 * database rules, backend data or network transport is exercised here. */
async function client(initial:any=waiting()){
 const app=initializeApp({projectId:'kombat-offline-sdk',databaseURL:'https://kombat-offline-sdk.firebaseio.com'},'join-sdk-'+crypto.randomUUID())
 const db=getDatabase(app)
 connectDatabaseEmulator(db,'127.0.0.1',9)
 goOffline(db)
 const repo=(db as any)._repoInternal,deliver=repo.persistentConnection_.onDataUpdate_
 let value=structuredClone(initial),puts=0,stops=0
 const listeners=new Map<string,{query:any;tag:any;done:(status:string)=>void}>()
 repo.server_={
  async get(){return structuredClone(value)},
  listen(query:any,_hash:any,tag:any,done:(status:string)=>void){
   const path=query._path.toString(),entry={query,tag,done};listeners.set(path,entry)
   queueMicrotask(()=>{if(listeners.get(path)!==entry)return;deliver(path,structuredClone(value),false,tag);done('ok')})
  },
  unlisten(query:any){stops++;listeners.delete(query._path.toString())},
  put(path:string,next:any,done:(status:string)=>void){
   puts++;value=structuredClone(next)
   queueMicrotask(()=>{deliver(path,structuredClone(value),false);done('ok')})
  },
  refreshAuthToken(){},refreshAppCheckToken(){},
 }
 const roomRef=ref(db,'rooms/ABCD')
 return {db,roomRef,value:()=>value,puts:()=>puts,listeners:()=>listeners.size,stops:()=>stops,
  async close(){goOffline(db);await deleteApp(app)},
  join(uid='guest'){
   return claimWaitingRoom({code:'ABCD',uid,nickname:'Guest',now:()=>now,checkMapAccess:async()=>{},
    listen:(next,error)=>onValue(roomRef,snapshot=>next(snapshot.val()),error),
    transact:(update,options)=>runTransaction(roomRef,update,options),
   })
  },
 }
}

test('actual Firebase get followed by an immediate transaction reproduces false occupied-room abort',async()=>{
 const f=await client();try{
  assert.equal((await get(f.roomRef)).val().status,'waiting')
  const values:unknown[]=[]
  const result=await runTransaction(f.roomRef,value=>{values.push(value);if(!value)return;return {...value,status:'playing'}})
  assert.deepEqual(values,[null],'get-only cache is discarded before the first transaction callback')
  assert.equal(result.committed,false)
  assert.equal(f.puts(),0,'the false failure happened before any server claim')
 }finally{await f.close()}
})

test('production join helper retains actual SDK cache through a cold-client atomic room claim',async()=>{
 const f=await client();try{
  const before=await get(f.roomRef);assert.equal(before.val().status,'waiting')
  const joined=await f.join()
  assert.equal(joined.side,'red');assert.equal(joined.room.status,'playing')
  assert.equal(joined.room.players.red!.uid,'guest')
  assert.equal(f.puts(),1)
  assert.equal(f.value().players.blue.uid,'host')
  assert.deepEqual(f.value().config,before.val().config)
  assert.equal(f.listeners(),0,'listener released after authoritative commit')
 }finally{await f.close()}
})

test('same guest can recover a committed Firebase room without another root write or replay loss',async()=>{
 const initial={...waiting(),status:'playing',players:{...waiting().players,red:{uid:'guest',connected:false,lastSeen:now-1000,nickname:'Guest'}},moves:{order1:{type:'deploy'}},sync:{checkpoint:{tick:700}},replayChunks:{chunk1:'exact-existing-tape'}}
 const f=await client(initial);try{
  const joined=await f.join()
  assert.equal(joined.side,'red');assert.equal(joined.room.players.red!.uid,'guest')
  assert.equal(f.puts(),0)
  assert.deepEqual(f.value(),initial)
  assert.equal(f.listeners(),0)
 }finally{await f.close()}
})
