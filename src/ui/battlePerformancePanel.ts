import { localeTag } from '../i18n'
import {networkDiagnostics} from '../game/networkDiagnostics'
import {armBattleMeasurement,cancelBattleMeasurement,performanceStatus} from '../game/battlePerformance'

export function mountBattlePerformancePanel(host:HTMLElement,signal:AbortSignal):void {
  host.innerHTML = `<section class="command-card"><p>При желании укажите название устройства. Сыграйте 30 секунд подряд на одном открытом поле. Несколько раз нажмите на поле обычным игровым жестом. Результат появится здесь и сохранится на этом устройстве.</p>
    <label>Название устройства <input data-device maxlength="80" placeholder="Например, iPhone 14" autocomplete="off"></label>
    <button class="command-button" type="button" data-toggle></button>
    <p role="status" data-status></p><p data-result style="white-space:pre-line;overflow-wrap:anywhere"></p><p data-network style="white-space:pre-line;overflow-wrap:anywhere"></p><p data-battle-statuses style="white-space:pre-line;overflow-wrap:anywhere"></p><button class="command-button quiet" type="button" data-export hidden>Скачать результаты замера</button></section>`
  const input = host.querySelector<HTMLInputElement>('[data-device]')!
  const toggle = host.querySelector<HTMLButtonElement>('[data-toggle]')!
  const status = host.querySelector<HTMLElement>('[data-status]')!
  const result = host.querySelector<HTMLElement>('[data-result]')!
  const download = host.querySelector<HTMLButtonElement>('[data-export]')!
  download.addEventListener('click', () => {
    const sample = performanceStatus().result
    const {commands, ...network} = networkDiagnostics()
    const at = new Date().toISOString()
    const report = {at, deviceMeasurement:sample??null, network:{...network,commandCount:commands.length}}
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], {type:'application/json'}))
    const link = document.createElement('a')
    link.href = url
    link.download = 'kombat-performance-' + at.slice(0, 10) + '.json'
    host.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, {signal})
  const network=host.querySelector<HTMLElement>('[data-network]')!
  const statuses=host.querySelector<HTMLElement>('[data-battle-statuses]')!
  input.value = performanceStatus().result?.device ?? ''
  const render = () => {
    const n=networkDiagnostics(),duration=(v:{count:number;p50:number;p95:number}|null)=>v?`медиана ${v.p50} мс, p95 ${v.p95} мс (${v.count})`:'пока нет измерений'
    network.textContent=[
      `Сеть этой вкладки. Приказов в очереди: ${n.queueDepth}. Незавершённых запросов: ${n.pendingRequests}.`,
      n.snapshotAgeMs===null?'Состояние онлайн-боя ещё не получено.':`Последнее подтверждение состояния: ${(n.snapshotAgeMs/1000).toFixed(1)} с назад.`,
      `От постановки приказа в очередь до подтверждения обработки: ${duration(n.commandToProcessed)}.`,
      `От постановки приказа в очередь до следующей отрисовки после подтверждения: ${duration(n.commandToNextDraw)}.`,
      `Запрос — ответ HTTP или подтверждение записи Firebase: ${duration(n.requestRoundTrip)}.`,
      `Обработка на сервере: ${duration(n.serverRoute)}. Ожидание БД: ${duration(n.serverDatabase)}.`,
      `По данным БД: выполнение SQL — ${duration(n.serverSql)}; обработка операций — ${duration(n.serverDbExecution)}. Учитываются только операции, для которых БД вернула замер.`,
      `Возврат к более раннему подтверждённому тику: ${n.rewindCorrections}.`,
      `JSON за последнюю минуту: отправлено ${Math.round(n.serializedUploadBytesLastMinute/1024)} КБ; получено ${Math.round(n.responseBytesLastMinute/1024)} КБ. Ошибок запросов: ${n.failedRequestsLastMinute}.`,
      `Замеры локальные, без отправки телеметрии. Обработка ведущим может означать исполнение или отказ; Firebase не сообщает отдельный результат. Отрисовка не включает физический вывод дисплеем. Объём сериализованного JSON указан без заголовков, сжатия и служебного трафика; это не расход по тарифу. В отправку включены замеряемые записи Firebase, входящий трафик Firebase не учитывается.`,
    ].join('\n\n')
    // Battle statuses and refused orders are never shown over the field; only here.
    const log=n.statuses.slice(-12).reverse()
    statuses.textContent=log.length?['Сообщения боя этой вкладки (на поле не показываются):',...log.map(x=>`${new Date(performance.timeOrigin+x.at).toLocaleTimeString(localeTag())} · ${x.mode} · ${x.error?'отказ или сбой':'статус'} · ${x.text}`)].join('\n'):''
    const data = performanceStatus()
    toggle.textContent = data.phase === 'off' ? 'Измерить в следующем бою' : 'Отменить замер'
    status.textContent = data.phase === 'armed' ? 'Готово. Откройте бой в этой вкладке и держите поле на экране 30 секунд.' : data.message
    const r = data.result
    download.hidden = !r?.frames && !n.commands.length && !n.requestRoundTrip && !n.statuses.length
    if (!r?.frames) { result.textContent = ''; return }
    result.textContent = [new Date(r.at).toLocaleString(localeTag())+' · '+r.mode,
      `${r.device || 'Устройство без названия'} · ${r.viewport}`,`Сборка ${r.build}`,r.browser,
      `Время ${r.durationMs/1000} с. Интервал между кадрами игры: медиана ${r.frames.p50} мс, p95 ${r.frames.p95} мс (${r.frames.count} интервалов).`,
      r.inputs ? `От обработки нажатия на поле до завершения следующей отрисовки игрой: медиана ${r.inputs.p50} мс, p95 ${r.inputs.p95} мс (${r.inputs.count} нажатий).` : 'Нажатий на поле за время замера не зарегистрировано.',
      'p95 — граница для 95% измерений. Отклик измеряется кодом игры и не включает физический вывод изображения дисплеем.'].join('\n\n')
  }
  toggle.addEventListener('click', () => {
    if (performanceStatus().phase === 'off') armBattleMeasurement(input.value)
    else cancelBattleMeasurement()
    render()
  },{signal})
  render()
  const timer=setInterval(render,1000);signal.addEventListener('abort',()=>clearInterval(timer),{once:true})
}
