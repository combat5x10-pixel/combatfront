import test from 'node:test'
import assert from 'node:assert/strict'
import {OrderedOutbox} from '../src/game/orderedOutbox'
import {networkDiagnostics} from '../src/game/networkDiagnostics'

function memory(){const rows=new Map<string,string>();return {getItem:(k:string)=>rows.get(k)??null,setItem:(k:string,v:string)=>{rows.set(k,v)}}}

test('repeated online commands stay silent through queue, duplicate, delivery and host ACK while errors still reach the diagnostics sink',async()=>{
 const store=memory(),notices:{message:string;error?:boolean}[]=[]
 const box=new OrderedOutbox<{seq:number}>('quiet-orders',store,'test',(message,error)=>notices.push({message,error}))
 for(let seq=0;seq<20;seq++){
  const id=`quiet-command-${seq}`,row=box.enqueue(id,{seq},id)
  assert.equal(box.enqueue(`duplicate-${seq}`,{seq},id),row)
  assert.deepEqual(notices,[],'queued and repeated pending commands are silent')
  await box.flush(async()=>`remote-${seq}`)
  assert.equal(box.entries.length,1,'delivery still waits for the host ACK')
  assert.deepEqual(notices,[],'transport confirmation is silent')
  box.acknowledge(entry=>entry.id===id,()=>seq%2?{accepted:true,reason:'Applied successfully'}:{})
  assert.equal(box.entries.length,0)
  assert.equal(networkDiagnostics().commands.find(entry=>entry.id===id)?.phase,seq%2?'applied':'processed')
  assert.deepEqual(notices,[],'successful host processing is silent in both online protocols')
 }
 assert.equal(store.getItem('quiet-orders'),'[]')
 box.enqueue('quiet-rejected',{seq:20})
 box.acknowledge(()=>true,()=>({accepted:false,reason:'Недостаточно бойцов'}))
 assert.deepEqual(notices,[{message:'Недостаточно бойцов',error:true}])
 box.enqueue('quiet-disconnected',{seq:21})
 await box.flush(async()=>{throw Error('offline')})
 assert.equal(box.entries.length,1,'a failed request remains durably queued')
 assert.equal(notices.length,2);assert.equal(notices[1].error,true)
 box.close()
})

