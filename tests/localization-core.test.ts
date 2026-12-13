import test from 'node:test'
import assert from 'node:assert/strict'
import {registerLocaleCatalog,translate,t,setLocale,getLocale,localeTag,canonicalText,normalizeLocale} from '../src/i18n'
import {localizedFetch} from '../src/i18n/requests'

const english={'Лобби':'Lobby','Бои':'Battles','Чемпионат':'Championship','Всего':'Total','Комбриг':'Brigade Commander','Поражено артиллерией: {0}':'Artillery hits: {0}','Бойцов: {0}, резерв: {1}':'Troops: {0}, reserve: {1}','Подполковник':'Lieutenant Colonel','записи':'records','Район {0}{1}':'District {0}{1}','Группа {0}: {1}–{2}, {3} → {4}{5}. Численность {6} → {7}.':'Group {0}: {1}–{2}, {3} → {4}{5}. Strength {6} → {7}.'}
const ukrainian={'Лобби':'Лобі','Бои':'Бої','Чемпионат':'Чемпіонат','Всего':'Усього'}
registerLocaleCatalog('en',english);registerLocaleCatalog('uk',ukrainian)

test('translation preserves whitespace, values and source data while covering dynamic display templates',()=>{
 assert.equal(translate(' Всего ','en'),' Total ')
 assert.equal(translate('Бойцов: 200, резерв: 1500','en'),'Troops: 200, reserve: 1500')
 assert.equal(translate(' из 41 бойцов ','en'),' из 41 бойцов ')
 assert.equal(translate(' Бойцов: 200, резерв: 1500 ','en'),' Troops: 200, reserve: 1500 ')
 assert.equal(translate('\nБойцов: 200, резерв: 1500\n','en'),'\nTroops: 200, reserve: 1500\n')
 assert.equal(translate('Поражено артиллерией: Комбриг','en'),'Artillery hits: Brigade Commander')
 assert.equal(translate('Лобби · Бои','en'),'Lobby · Battles')
 assert.equal(translate('ПОДПОЛКОВНИК','en'),'LIEUTENANT COLONEL')
 assert.equal(translate('2 записи','en'),'2 records')
 assert.equal(translate('▤ Бои','en'),'▤ Battles')
 assert.equal(translate('FELDMAN','en'),'FELDMAN')
 assert.equal(translate('unknown-user-value','uk'),'unknown-user-value')
 assert.equal(translate('Район 3 · FELDMAN','en'),'District 3 · FELDMAN')
 assert.equal(translate('Группа A: 1–2, B → C (4). Численность 6 → 7.','en'),'Group A: 1–2, B → C (4). Strength 6 → 7.')
 assert.equal(translate('Бойцов: 200, резерв: 1500','ru'),'Бойцов: 200, резерв: 1500')
})

test('template recursion limits still translate known leaves and cannot poison shallower cache results',()=>{
 assert.equal(translate('Лобби','en',6),'Lobby')
 assert.equal(translate('ПОДПОЛКОВНИК','en',6),'LIEUTENANT COLONEL')
 // The same template has different remaining recursion budgets. A partial
 // result from a deep call must not become the result of a later shallow call.
 const nested='Поражено артиллерией: Поражено артиллерией: Комбриг'
 assert.equal(translate(nested,'en',5),'Artillery hits: Поражено артиллерией: Комбриг')
 assert.equal(translate(nested,'en'),'Artillery hits: Artillery hits: Brigade Commander')
})

test('language changes are reversible and already translated renderers retain their canonical source',async()=>{
 await setLocale('en',{persist:false});assert.equal(t('Чемпионат'),'Championship');assert.equal(localeTag(),'en-US')
 assert.equal(canonicalText('Championship'),'Чемпионат')
 await setLocale('uk',{persist:false});assert.equal(t(canonicalText('Championship')),'Чемпіонат');assert.equal(localeTag(),'uk-UA')
 await setLocale('ru',{persist:false});assert.equal(getLocale(),'ru');assert.equal(t(canonicalText('Championship')),'Чемпионат')
 assert.equal(normalizeLocale('uk-UA'),'uk');assert.equal(normalizeLocale('UA'),'uk');assert.equal(normalizeLocale('xx'),null)
})

test('language header follows each request without changing external requests, tokens, body or abort signal',async()=>{
 const calls:Array<{input:RequestInfo|URL;init?:RequestInit}>=[]
 const fetcher:typeof fetch=async(input,init)=>{calls.push({input,init});return new Response('{}')}
 let locale:'uk'|'en'='uk'
 const request=localizedFetch(fetcher,'https://game.test',()=>locale),controller=new AbortController()
 const init={method:'POST',headers:{Authorization:'Bearer synthetic-test','Content-Type':'application/json'},body:'{"text":"hello"}',signal:controller.signal}
 await request('/api/brigade/advisor',init)
 assert.equal(new Headers(calls[0].init?.headers).get('X-Combat-Language'),'uk')
 assert.equal(new Headers(calls[0].init?.headers).get('Authorization'),'Bearer synthetic-test')
 assert.equal(calls[0].init?.body,init.body);assert.equal(calls[0].init?.signal,controller.signal)
 locale='en';await request(new Request('https://game.test/api/brigade/academy',{headers:{'X-Test':'preserved'}}))
 assert.equal(new Headers(calls[1].init?.headers).get('X-Combat-Language'),'en')
 assert.equal(new Headers(calls[1].init?.headers).get('X-Test'),'preserved')
 await request('https://other.test/api/brigade/advisor',init);assert.equal(calls[2].init,init)
 await request('/assets/uk.json',init);assert.equal(calls[3].init,init)
})
