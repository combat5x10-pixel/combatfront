import {respondToCommanderInquiry,acceptCommanderReply} from '../shared/commander-inquiry.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { pendingReportDeliveryMarkup, serviceReportOptionsMarkup, serviceSubjectSelection, serviceResolutionMarkup, type ServiceReportOption } from '../src/ui/serviceInvestigations'
import { runServiceReviewSync, serviceRequestError, type ServiceReviewProgress } from '../src/ui/serviceReviewSync'
import { buildServiceCase, advanceServiceCase, type ServiceReviewSubject } from '../shared/service-investigations.mjs'

function subject(id: string, title = 'Потеря артиллерии'): ServiceReviewSubject {
  return { id, kind: 'artillery_loss', title, summary: 'Орудие уничтожено повторным ударом.', action: 'Орудие не перемещалось.', consequence: 'Потеряно одно орудие.', opportunity: 'Перемещение было доступно.', question: 'Почему орудие осталось на месте?', startSeconds: 10, endSeconds: 30, evidence: [], checks: ['Проверить доступность управления.'] }
}
function report(id: string, options: Partial<ServiceReportOption> = {}): ServiceReportOption {
  return { id, mode: 'battalion', source: 'enemy', title: `Бой ${id}`, finishedAt: 1760000000000, hasAnalysis: true, reviewReady: true, subjects: [], ...options }
}

test('battle materials navigate specific service subjects and never offer self-initiation', () => {
  const reports = [report('old', { reviewReady: false, subjects: [subject('stale')] }), report('clear'), report('two', { subjects: [subject('gun'), subject('reserve', 'Неиспользованный резерв')] })]
  assert.equal(serviceSubjectSelection(reports, 0, 'stale'), null)
  assert.equal(serviceSubjectSelection(reports, 1, ''), null)
  assert.equal(serviceSubjectSelection(reports, 2, 'missing'), null)
  assert.equal(serviceSubjectSelection(reports, 999, 'gun'), null)
  assert.equal(serviceSubjectSelection(reports, 2, 'reserve')?.subject.title, 'Неиспользованный резерв')
  const html = serviceReportOptionsMarkup(reports, false)
  assert.equal((html.match(/data-service-subject=/g) ?? []).length, 2)
  assert.match(html, /data-service-report="2" data-service-subject="reserve"/)
  assert.doesNotMatch(html, /data-service-report="[01]"/)
  assert.match(html, /Перейти к делу службы/)
  assert.doesNotMatch(html, /Открыть проверку|Сначала откройте анализ/)
  const source = readFileSync('src/ui/serviceInvestigations.ts', 'utf8')
  assert.doesNotMatch(source, /action:\s*['"]open['"]/)
})

test('pending and unavailable brigade reports prevent a false no-grounds conclusion', () => {
  const clear = serviceReportOptionsMarkup([report('clear')], false)
  assert.match(clear, /В разобранных боях оснований нет/)
  assert.doesNotMatch(clear, /data-service-report=/)
  const mixed = serviceReportOptionsMarkup([report('clear'), report('brigade', { mode: 'brigade', source: 'staff', reviewReady: false }), report('old', { reviewReady: false, reviewState: 'unavailable' })], false)
  assert.match(mixed, /Проверка материалов не завершена/)
  assert.match(mixed, /Ожидают заключения: 2/)
  assert.match(mixed, /не заключение об их отсутствии/)
  assert.doesNotMatch(mixed, /В разобранных боях оснований нет|Оснований для проверки нет|пока недоступны|Сначала откройте/)
  const brigade = serviceReportOptionsMarkup([report('brigade', { mode: 'brigade', source: 'staff', subjects: [subject('gun')] })], false)
  assert.match(brigade, /Перейти к делу службы/)
})

test('failed report loading remains visible independently of completed clear reports', () => {
  const html = serviceReportOptionsMarkup([report('clear'), report('failed', { reviewReady: false, reviewState: 'error', reviewError: serviceRequestError(new TypeError('Load failed')) })], false)
  assert.match(html, /Не удалось загрузить материалы/)
  assert.match(html, /Проверка материалов не завершена/)
  assert.doesNotMatch(html, /Load failed|Оснований для проверки нет/)
})

test('subject text and identity are escaped, and busy materials prevent another request', () => {
  const reports = [report('unsafe', { title: '<script>bad</script>', subjects: [subject('gun" autofocus="true', '<img src=x onerror=bad()>')] })]
  const html = serviceReportOptionsMarkup(reports, true)
  assert.doesNotMatch(html, /<script>|<img| autofocus="true"/)
  assert.match(html, /&lt;script&gt;/)
  assert.match(html, /data-service-subject="gun&quot; autofocus=&quot;true" disabled/)
})

test('automatic backfill is newest first, bounded, and keeps success, absent recording, and transport failure distinct', async () => {
  const pending = [report('old', { finishedAt: 1, reviewReady: false }), report('clear'), report('latest', { finishedAt: 4, reviewReady: false }), report('missing', { finishedAt: 3, reviewReady: false }), report('offline', { finishedAt: 2, reviewReady: false })]
  const calls: string[] = [], updates: ServiceReviewProgress<ServiceReportOption>[] = []
  const result = await runServiceReviewSync(pending, { signal: new AbortController().signal, limit: 3, process: async item => { calls.push(item.id); if (item.id === 'offline') throw new TypeError('Load failed'); return item.id !== 'missing' }, onProgress: progress => updates.push(progress) })
  assert.deepEqual(calls, ['latest', 'missing', 'offline'])
  assert.deepEqual(updates.filter(update => update.state !== 'processing').map(update => [update.report.id, update.state]), [['latest', 'ready'], ['missing', 'unavailable'], ['offline', 'error']])
  assert.match(updates.at(-1)!.error!, /Проверьте соединение/)
  assert.deepEqual(result, { completed: 3, total: 3, remaining: 1 })
})

test('leaving the section stops queued analysis and ignores the result still in flight', async () => {
  const controller = new AbortController(), calls: string[] = [], updates: string[] = []
  const result = await runServiceReviewSync([report('latest', { finishedAt: 2, reviewReady: false }), report('older', { finishedAt: 1, reviewReady: false })], {
    signal: controller.signal, process: async item => { calls.push(item.id); controller.abort(); return true }, onProgress: update => updates.push(update.state),
  })
  assert.deepEqual(calls, ['latest']); assert.deepEqual(updates, ['processing']); assert.equal(result.completed, 0)
})

test('backfill keeps staff and enemy reports with the same id separate and deduplicates repeated pages', async () => {
  const calls: string[] = []
  await runServiceReviewSync([report('same', { reviewReady: false }), report('same', { reviewReady: false }), report('same', { source: 'staff', reviewReady: false })], {
    signal: new AbortController().signal, process: async item => { calls.push(item.source!); return true }, onProgress: () => {},
  })
  assert.deepEqual(calls, ['enemy', 'staff'])
})


test('case UI shows reconstruction, reasoned verdict and actual corrective-task state without reporting pending work as improvement',async()=>{
 const evidenceSubject={...subject('gun'),evidence:[{id:'hit-1',kind:'artillery_hit',seconds:20,endSeconds:null,entityIds:['brigade-0-blue-artillery'],eventIds:['shell-1'],description:'Орудие получило повторное попадание.',scope:'artillery'}]}
 const initial=buildServiceCase({id:'ui-case',battleMode:'brigade',count:3,reviewSubjectsRevision:2,reviewSubjects:[evidenceSubject]},{now:1})
 assert.match(serviceResolutionMarkup(initial),/Ожидается отправка запроса/)
 assert.doesNotMatch(serviceResolutionMarkup(initial),/Аудит контроллера получен/)
 initial.commanderInquiry=acceptCommanderReply(initial.commanderInquiry!,await respondToCommanderInquiry({request:initial.commanderInquiry!,serviceCase:initial,now:2}),initial)
 const item=advanceServiceCase(initial,{force:true,now:2})
 let html=serviceResolutionMarkup(item)
 assert.match(html,/Аудит контроллера получен/);assert.match(html,/Как проверяется исполнение/);assert.match(html,/Заключение ВСП/);assert.match(html,/а не показание/)
 assert.match(html,/Ожидает передачи в Академию/);assert.doesNotMatch(html,/Условие выполнено: испытания и последующие бои/)
 item.correctiveTasks![0].status='rejected';item.correctiveTasks![0].resultReason='<script>bad</script>'
 html=serviceResolutionMarkup(item)
 assert.match(html,/Условие не выполнено · требуется отработка/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>/)
})

test('permanent report rejection shows preserved evidence and diagnostics without promising automatic retry',()=>{
 const entry:any={destination:'reports',report:{id:'rejected',title:'Мой бой'},failure:{retryable:false,message:'Некорректный формат',field:'battle.rules',requestId:'request-42',at:1}}
 const html=pendingReportDeliveryMarkup([entry]);assert.match(html,/Отправка остановлена/);assert.match(html,/Материалы сохранены на устройстве/);assert.match(html,/battle.rules/);assert.match(html,/request-42/);assert.doesNotMatch(html,/Повторим|Повторить отправку/)
 entry.failure.retryable=true;assert.match(pendingReportDeliveryMarkup([entry]),/Повторим доступные попытки/);assert.doesNotMatch(pendingReportDeliveryMarkup([entry]),/Отправка остановлена/)
})
