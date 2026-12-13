import test from 'node:test'
import assert from 'node:assert/strict'
import {memoryMarkup} from '../src/ui/commanderMemory'
import {aiMemory} from '../server/ai-context.mjs'
import {matureAccount} from '../scripts/ai-fixture.mjs'
import {readCommanderMemory} from '../server/commander-memory.mjs'

test('every personal chat renders older compact receipts and omission markers without crashing',async()=>{
 const f=await matureAccount()
 try{
  const full=await readCommanderMemory(f.DB,f.uid,'brigade','friendly'),compact=aiMemory(full)
  for(const memory of [full,compact])for(const officer of [undefined,0,1,2,3,4,5,6,7,8]){
   const markup=memoryMarkup(memory,officer);assert.match(markup,/40 боёв/);assert.doesNotMatch(markup,/undefined/)
  }
  const partial:any={officers:{staff:{battles:1,recent:[{omitted:4},{id:'battle-1',lessons:[{omitted:3}],known:true}]}},studiedLessons:[{omitted:5}]}
  assert.doesNotThrow(()=>memoryMarkup(partial));assert.doesNotMatch(memoryMarkup(partial),/undefined/)
 }finally{f.sqlite.close()}
})
