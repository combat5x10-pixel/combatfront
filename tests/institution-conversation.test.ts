import test from 'node:test'
import assert from 'node:assert/strict'
import {mergeInstitutionMessages,institutionHistoryMessages,institutionSubmissionReceipt} from '../src/ui/institutionConversation'
import {BATTLE_REVIEW_SECTION,INSTITUTION_CONTACTS,LEGACY_INSTITUTION_CONTACTS,institutionIcon} from '../src/ui/institutionContact'
import type {InstitutionMessage,InstitutionAction} from '../src/game/academy/domain'

const message=(id:string,at:number,role:'user'|'assistant'='user',text=id):InstitutionMessage=>({id,at,role,text})
const action=(id:string,status:InstitutionAction['status']):InstitutionAction=>({id,at:1,institution:'academy',type:'chat',status,detail:'Receipt'})

test('descending archive pages merge with live messages without duplication or mutation',()=>{
 const live=[message('latest',30,'assistant'),message('overlap',20)]
 const older=[message('overlap',20),message('oldest',10),message('response',20,'assistant')]
 const original=structuredClone({live,older})
 const merged=mergeInstitutionMessages(live,older)
 assert.deepEqual(merged.map(m=>m.id),['oldest','overlap','response','latest'])
 assert.deepEqual(mergeInstitutionMessages(merged,older),merged)
 assert.deepEqual({live,older},original)
 merged[0].text='UI copy'
 assert.equal(older[1].text,'oldest')
})

test('history extraction isolates institution and ignores invalid records',()=>{
 const entries=[
  {kind:'chat:staff',payload:message('staff-private',1) as unknown as Record<string,unknown>},
  {kind:'chat:academy',payload:message('academy-own',2) as unknown as Record<string,unknown>},
  {kind:'action',payload:message('action-not-chat',3) as unknown as Record<string,unknown>},
  {kind:'chat:academy',payload:{id:'broken',at:NaN,role:'user',text:'Invalid'}},
  {kind:'chat:academy',payload:{id:'wrong-role',at:4,role:'system',text:'Invalid'}},
 ]
 assert.deepEqual(institutionHistoryMessages('academy',entries).map(m=>m.id),['academy-own'])
})

test('submission reconciliation requires exact stable receipt ID, including failures and pending work',()=>{
 const repeatedText='Разберите последний бой'
 assert.equal(institutionSubmissionReceipt('retry-id',[message('other-id-user',1,'user',repeatedText)],[]),'unknown')
 assert.equal(institutionSubmissionReceipt('retry-id',[message('retry-id-user',1,'user',repeatedText)],[]),'saved')
 assert.equal(institutionSubmissionReceipt('retry-id',[],[action('retry-id','pending')]),'pending')
 assert.equal(institutionSubmissionReceipt('retry-id',[message('retry-id-response',2,'assistant')],[action('retry-id','executed')]),'answered')
 assert.equal(institutionSubmissionReceipt('retry-id',[message('retry-id-user',1)], [action('retry-id','rejected')]),'rejected')
 assert.equal(institutionSubmissionReceipt('retry-id',[],[action('other-id','executed')]),'unknown')
})

test('one contact is shown; battle review is an Academy section and retired services keep distinct archive marks',()=>{
 assert.deepEqual(Object.values(INSTITUTION_CONTACTS).map(contact=>contact.title),['Глава Академии'])
 assert.equal(BATTLE_REVIEW_SECTION.title,'Разбор боя');assert.doesNotMatch(BATTLE_REVIEW_SECTION.title+BATTLE_REVIEW_SECTION.subtitle,/Генштаб|Начальник|ВСП/)
 assert.deepEqual(Object.values(LEGACY_INSTITUTION_CONTACTS).map(contact=>contact.title),['Архив Генштаба','Архив ВСП'])
 const icons=(['staff','academy','service'] as const).map(role=>institutionIcon(role))
 assert.equal(new Set(icons).size,3)
 for(const icon of icons){assert.match(icon,/^<svg /);assert.match(icon,/aria-hidden="true"/);assert.doesNotMatch(icon,/<img|https?:\/\//)}
})
