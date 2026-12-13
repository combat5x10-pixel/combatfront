import {INBOX_RESET_AT} from '../shared/inbox-policy.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {sortInboxContacts,canPresentInboxNotice,latestUnreadInstitution,advanceInboxReceipt,type InstitutionInboxEntry} from '../src/ui/inboxState'

test('postbattle notices wait through result, report and replay until the lobby, including late delivery',()=>{
 const route=['game',null,'end',null,'battles',null,'replay',null,'battles',null,'lobby']
 assert.deepEqual(route.map(scene=>canPresentInboxNotice(scene,false,false)),route.map(scene=>scene==='lobby'))
 assert.equal(canPresentInboxNotice('lobby',true,false),false)
 assert.equal(canPresentInboxNotice('lobby',false,true),false)
 assert.equal(canPresentInboxNotice('brigade',false,false),false)
 // A message arriving after the lobby mount has the same eligibility as a queued one.
 assert.equal(canPresentInboxNotice('lobby',false,false),true)
})

test('one unified inbox uses last activity regardless of role or contact category and stable ties',()=>{
 const contacts=[{id:'staff',at:INBOX_RESET_AT+12},{id:'brigade:0',at:INBOX_RESET_AT+50},{id:'academy',at:INBOX_RESET_AT+3},{id:'service',at:INBOX_RESET_AT+65},{id:'enemy',at:INBOX_RESET_AT+50}]
 assert.deepEqual(sortInboxContacts(contacts).map(c=>c.id),['service','brigade:0','enemy','staff','academy'])
 assert.equal(contacts[0].id,'staff')
 contacts[2].at=INBOX_RESET_AT+90 // A player message is activity as well as an incoming response.
 assert.equal(sortInboxContacts(contacts)[0].id,'academy')
})

test('only persisted incoming messages produce notices, and read receipts survive stale responses',()=>{
 const entries:InstitutionInboxEntry[]=[
  {institution:'service',lastAt:30,messages:[{id:'case',at:INBOX_RESET_AT+10,role:'assistant',text:'Проверка'},{id:'reply',at:INBOX_RESET_AT+30,role:'user',text:'Пояснение'}]},
  {institution:'academy',lastAt:20,messages:[{id:'training',at:INBOX_RESET_AT+20,role:'assistant',text:'Учебная задача'}]},
 ]
 assert.equal(latestUnreadInstitution(entries,{})?.message.id,'training')
 const read=advanceInboxReceipt({},'academy',{id:'training',at:INBOX_RESET_AT+20})
 assert.equal(latestUnreadInstitution(entries,read)?.message.id,'case')
 const allRead=advanceInboxReceipt(read,'service',{id:'case',at:INBOX_RESET_AT+10})
 assert.equal(latestUnreadInstitution(entries,allRead),undefined)
 assert.deepEqual(advanceInboxReceipt(allRead,'academy',{id:'old',at:INBOX_RESET_AT+5}),allRead)
 entries[0].messages.push({id:'verdict',at:INBOX_RESET_AT+40,role:'assistant',text:'Результат'})
 assert.equal(latestUnreadInstitution(entries,allRead)?.message.id,'verdict')
 // A different account starts from its own receipts, never from the first owner's.
 assert.equal(latestUnreadInstitution(entries,{})?.message.id,'verdict')
})

test('historical messages never reappear as lobby notices after the global reset',()=>{
 const entries:InstitutionInboxEntry[]=[{institution:'academy',lastAt:INBOX_RESET_AT,messages:[{id:'old',at:INBOX_RESET_AT-1,role:'assistant',text:'История'},{id:'boundary',at:INBOX_RESET_AT,role:'assistant',text:'Граница'}]}]
 assert.equal(latestUnreadInstitution(entries,{}),undefined)
 entries[0].messages.push({id:'new',at:INBOX_RESET_AT+1,role:'assistant',text:'Новый матч'})
 assert.equal(latestUnreadInstitution(entries,{})?.message.id,'new')
})
