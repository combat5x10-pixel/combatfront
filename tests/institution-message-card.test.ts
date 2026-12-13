import test from 'node:test'
import assert from 'node:assert/strict'
import {institutionMessageBody,institutionBattleCaption,institutionMessageNavigation,institutionMessagePreview,institutionRequestFailure} from '../src/ui/institutionMessageCard'
import {institutionHistoryMessages,mergeInstitutionMessages} from '../src/ui/institutionConversation'
import type {InstitutionMessage,InstitutionAction} from '../src/game/academy/domain'

const message:InstitutionMessage={id:'staff-message',at:1792491000000,role:'assistant',text:'Резерв подошёл после потери позиции. Предлагаю проверить время его ввода.',reportId:'br-internal-id',reportSource:'reports',card:{title:'Резерв опоздал к решающему эпизоду',battle:{title:'Комбриг · Шахтная окраина',finishedAt:1792489000000,mode:'brigade'},action:'report',actionLabel:'Открыть разбор'}}

test('message explains the battle and keeps the exact report identity only in navigation metadata',()=>{
 const html=institutionMessageBody(message)
 assert.match(html,/Шахтная окраина/)
 assert.match(html,/20\.10\.2026/)
 assert.match(html,/Резерв подошёл/)
 assert.match(html,/Открыть разбор/)
 assert.doesNotMatch(html,/br-internal-id|awaiting_explanation/)
 assert.deepEqual(institutionMessageNavigation(message),{event:'combat-open-report',detail:{reportId:'br-internal-id',reportSource:'reports'}})
})

test('old archive and live overlap preserve the same actionable card without duplicating the message',()=>{
 const archived=institutionHistoryMessages('staff',[{kind:'chat:staff',payload:message as unknown as Record<string,unknown>}])
 const merged=mergeInstitutionMessages([message],archived)
 assert.equal(merged.length,1)
 assert.deepEqual(merged[0].card,message.card)
 assert.equal(institutionMessageBody(merged[0]),institutionMessageBody(message))
 assert.equal(institutionMessagePreview(message).startsWith(message.card!.title),true)
})

test('missing battle date or source never invents a date or opens a guessed report',()=>{
 const incomplete={...message,reportSource:undefined,card:{...message.card!,battle:{title:'Учебный бой',mode:'battalion' as const}}}
 assert.equal(institutionMessageNavigation(incomplete),undefined)
 assert.match(institutionBattleCaption(incomplete),/дата боя не сохранилась/)
 assert.doesNotMatch(institutionMessageBody(incomplete),/data-institution-action|20\.10\.2026/)
 const unsafe={...message,text:'<script>alert(1)</script>',card:{...message.card!,title:'<b>Результат</b>'}}
 assert.doesNotMatch(institutionMessageBody(unsafe),/<script>|<b>Результат/)
})

test('championship and learning cards navigate to the correct personal workspace without mutating it',()=>{
 const next={...message,card:{title:'Испытание завершено',action:'academy' as const,section:'learning' as const,commander:'friendly:2' as const,difficulty:'basic' as const,lessonId:'lesson-17'}}
 assert.deepEqual(institutionMessageNavigation(next),{event:'combat-open-academy',detail:{section:'learning',commander:'friendly:2',difficulty:'basic',lessonId:'lesson-17'}})
 const championship= institutionMessageNavigation({...next,card:{...next.card,section:'trials'}})
 assert.ok(championship?.event==='combat-open-academy')
 assert.equal(championship.detail.section,'trials')
 assert.equal(institutionMessageNavigation({...next,role:'user'}),undefined)
})

test('historical rejection cannot poison a new composer, but this request failure remains visible',()=>{
 const actions:InstitutionAction[]=[{id:'old-request',at:1,institution:'staff',type:'chat',status:'rejected',detail:'Для одного разбора слишком много данных.'},{id:'current-request',at:2,institution:'staff',type:'chat',status:'rejected',detail:'Связь прервалась. Повторите отправку.'}]
 assert.equal(institutionRequestFailure('staff',undefined,actions),'')
 assert.equal(institutionRequestFailure('staff','another-request',actions),'')
 assert.equal(institutionRequestFailure('academy','current-request',actions),'')
 assert.match(institutionRequestFailure('staff','current-request',actions),/Связь прервалась/)
})

test('service cards retain exact closed case navigation across mixed history and keep generic actions compatible',()=>{
 const service:InstitutionMessage={...message,id:'service-verdict',card:{title:'Проверка завершена',action:'investigations',actionLabel:'Открыть решение',caseId:'brigade:br-internal-id:artillery-2'}}
 const archived=institutionHistoryMessages('service',[{kind:'chat:staff',payload:message as unknown as Record<string,unknown>},{kind:'chat:service',payload:service as unknown as Record<string,unknown>}])
 const merged=mergeInstitutionMessages([service],archived)
 assert.equal(merged.length,1)
 assert.deepEqual(institutionMessageNavigation(merged[0]),{event:'combat-open-investigations',detail:{caseId:service.card!.caseId}})
 assert.doesNotMatch(institutionMessageBody(merged[0]),/brigade:br-internal-id:artillery-2/)
 assert.deepEqual(institutionMessageNavigation({...service,card:{...service.card!,caseId:undefined}}),{event:'combat-open-investigations',detail:{}})
 assert.deepEqual(institutionMessageNavigation({...service,card:{...service.card!,caseId:'  '}}),{event:'combat-open-investigations',detail:{}})
 assert.equal(institutionMessageNavigation({...service,role:'user'}),undefined)
})


test('only confirmed generated assistant messages opt into display translation without rewriting their text',()=>{
 const generated:InstitutionMessage={...message,presentation:'generated',presentationOriginals:['Резерв подошёл']}
 const before=structuredClone(generated)
 assert.match(institutionMessageBody(generated),/<p data-i18n-system>/)
 assert.match(institutionMessageBody(generated),/<span data-no-translate>Резерв подошёл<\/span>/)
 assert.doesNotMatch(institutionMessageBody(message),/data-i18n-system/)
 assert.doesNotMatch(institutionMessageBody({...generated,role:'user'}),/data-i18n-system/)
 assert.deepEqual(generated,before)
 const archived=institutionHistoryMessages('staff',[{kind:'chat:staff',payload:generated as unknown as Record<string,unknown>}])
 assert.equal(archived[0].presentation,'generated','the optional discriminator survives history loading')
})
