import {test} from 'node:test'
import assert from 'node:assert/strict'
import {taggedTransferAllocations} from '../src/game/brigade/tagged-transfer'
const EPS=1e-8
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<EPS,`${a} differs from ${b}`)
test('ceil escort carries the other task instead of silently dropping its fractional survivors',()=>{
 const moved=taggedTransferAllocations([{id:1,amount:.6},{id:2,amount:1.4}],2,1,1)
 close(moved.get(1)!,0.6);close(moved.get(2)!,0.4)
 close(1.4-moved.get(2)!,1);close([...moved.values()].reduce((a,b)=>a+b,0),1)
})
test('escort first uses unreserved physical troops and leaves other task untouched when possible',()=>{
 const moved=taggedTransferAllocations([{id:1,amount:.6},{id:2,amount:1.4}],4,1,1)
 close(moved.get(1)!,0.6);assert.equal(moved.get(2),undefined)
})
test('all movement and both physical compartments remain bounded for many mixed fractional tasks',()=>{
 const claims=Array.from({length:20},(_,id)=>({id,amount:(id+1)/21})),physical=claims.reduce((n,c)=>n+c.amount,0)
 // Start with a group made entirely of twenty interleaved reserved cohorts.
 close(physical,10)
 const moved=taggedTransferAllocations(claims,physical,1,0)
 const departing=[...moved.values()].reduce((a,b)=>a+b,0)
 close(departing,1);close(claims.reduce((n,c)=>n+c.amount-(moved.get(c.id)??0),0),9)
 for(const c of claims){const part=moved.get(c.id)??0;assert.ok(part>=0&&part<=c.amount+EPS);close((c.amount-part)+part,c.amount)}
})
test('repeated whole-unit moves preserve every tag across all columns without reconciliation truncation',()=>{
 const original=Array.from({length:20},(_,id)=>({id,amount:(id+1)/21})),remaining=original.map(c=>({...c})),departed=new Map<number,number>();let physical=10
 for(let step=0;step<10;step++){
  const selected=remaining.find(c=>c.amount>EPS)!.id
  const moved=taggedTransferAllocations(remaining,physical,1,selected)
  for(const c of remaining){const n=moved.get(c.id)??0;c.amount=Math.max(0,c.amount-n);departed.set(c.id,(departed.get(c.id)??0)+n)}
  physical-=1
  assert.ok(remaining.reduce((n,c)=>n+c.amount,0)<=physical+EPS)
 }
 for(const c of original)close(departed.get(c.id)??0,c.amount)
})
test('human proportional splitting still preserves every cohort across moving and retained entities',()=>{
 const claims=[{id:1,amount:4.6},{id:2,amount:3.1}],move=taggedTransferAllocations(claims,20,5)
 close(move.get(1)!,1.15);close(move.get(2)!,0.775)
})
