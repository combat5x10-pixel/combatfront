import test from 'node:test'
import assert from 'node:assert/strict'
import {tacticalReplyReceipt} from '../server/tactics'
import {withGameLocale} from '../shared/language.mjs'

test('saved tactical dialogue receipts use complete Ukrainian or English sentences before the model response',()=>{
 for(const locale of ['uk','en'] as const){
  const env=withGameLocale({},locale)
  const variants=[tacticalReplyReceipt(env,7,false),tacticalReplyReceipt(env,undefined,true),tacticalReplyReceipt(env,undefined,false)]
  assert.match(variants[0],/7/)
  for(const value of variants){
   assert.ok(value.endsWith('\n'))
   assert.doesNotMatch(value,/[ыэёъ]|Редакция|назначена|следующему|Предложенная|сохранена|Назначение/u)
   if(locale==='en')assert.doesNotMatch(value,/\p{Script=Cyrillic}/u)
  }
 }
 assert.equal(tacticalReplyReceipt(withGameLocale({},'ru'),undefined,false),'Назначение тактики не изменено.\n')
})
