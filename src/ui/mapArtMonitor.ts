import { localeTag } from '../i18n'
import type { MapArtProgress } from '../game/mapArt'
import { estimateMapArtTime } from '../game/mapArtTiming'
import type { EditorMap } from '../core/maps/mapWorkshop'
import { drawEditorSurface } from './mapEditorSurface'

type Stage = MapArtProgress['stage']
export type ArtMonitorState = {
  progress: MapArtProgress
  lastStage: Stage
  checking?: boolean
  failure?: { message: string; canRestart: boolean; at: number }
}

function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
function since(at: number, now: number) {
  const seconds = Math.max(0, Math.floor((now - at) / 1000))
  if (seconds < 2) return 'только что'
  if (seconds < 60) return seconds + ' с назад'
  return Math.floor(seconds / 60) + ' мин назад'
}
const bytes = (size: number) => size >= 1048576 ? (size / 1048576).toLocaleString(localeTag(), {maximumFractionDigits:1}) + ' МБ'
  : Math.round(size / 1024) + ' КБ'

function headline(state: ArtMonitorState, stale: boolean) {
  const p = state.progress
  if (state.failure) return state.failure.canRestart ? 'Попытка остановилась' : 'Требуется внимание'
  if (state.checking) return 'Проверяем сохранённое задание'
  if (p.stage === 'reconnecting') return 'Восстанавливаем связь с сервером'
  if (p.stage === 'preparing') return 'Готовим исходную схему'
  if (p.stage === 'submitting') return 'Отправляем схему генератору'
  if (p.stage === 'downloading') return 'Загружаем готовую карту'
  if (p.stage === 'ready') return 'Карта готова'
  if (p.providerState === 'completed' || p.stage === 'saving') return 'Сохраняем результат'
  if (stale) return 'Ждём подтверждения генератора'
  if (p.providerState === 'drawing') return 'Генератор рисует местность'
  if (p.providerState === 'processing') return 'Генератор обрабатывает схему'
  if (p.providerState === 'queued') return 'Задание в очереди генератора'
  return 'Уточняем состояние задания'
}

export function openArtMonitor(layer: HTMLElement, map: EditorMap, name: string, initial: ArtMonitorState) {
  layer.innerHTML = `<section class="me-art-monitor" aria-labelledby="me-monitor-title" role="dialog" aria-modal="true">
    <header class="me-monitor-head"><div><h2 id="me-monitor-title">Генерация карты</h2><p></p></div>
      <button class="me-secondary" type="button" data-me="art-minimize">Свернуть</button></header>
    <div class="me-monitor-scroll">
      <div class="me-art-status" role="status"><strong class="me-art-stage"></strong><p hidden></p></div>
      <dl class="me-art-metrics"><div><dt>До готовности</dt><dd class="me-remaining"></dd></div>
        <div><dt>Прошло</dt><dd class="me-elapsed"></dd></div></dl>
      <p class="me-time-detail"></p>
      <figure class="me-art-draft"><figcaption><strong>Исходная схема</strong>
        <button type="button" class="me-art-fit" aria-pressed="false">Карта целиком</button></figcaption>
        <div class="me-art-screen"><canvas width="384" height="768" aria-label="Исходная схема карты"></canvas>
          <img hidden alt="Промежуточное изображение, полученное от генератора">
          <div class="me-art-frame-note"><i aria-hidden="true"></i><span></span></div>
        </div></figure>
      <div class="me-art-transfer" hidden><label>Получение карты <span></span><progress></progress></label></div>
      <section class="me-art-activity" aria-labelledby="me-art-activity-title"><h3 id="me-art-activity-title">Ход генерации</h3>
        <ol class="me-art-history"></ol><p class="me-art-freshness"></p></section>
    </div>
    <footer class="me-monitor-actions"><button class="me-primary" type="button" data-me="art-resume">Обновить статус</button>
      <button class="me-secondary" type="button" data-me="art-retry" hidden>Повторить генерацию (платно)</button></footer></section>`
  const view = layer.querySelector<HTMLElement>('.me-art-monitor')!
  const el = <T extends HTMLElement = HTMLElement>(selector: string) => view.querySelector<T>(selector)!
  el('.me-monitor-head p').textContent = name
  const canvas = el<HTMLCanvasElement>('canvas')
  drawEditorSurface(canvas.getContext('2d')!, map, canvas.width, canvas.height, true)
  const figure = el('figure')
  const picture = el('figcaption strong')
  const fit = el<HTMLButtonElement>('.me-art-fit')
  const frameNote = el('.me-art-frame-note span')
  const status = el('.me-art-stage'), detail = el('.me-art-status p')
  const remaining = el('.me-remaining'), clock = el('.me-elapsed'), estimateSource = el('.me-time-detail')
  const history = el('ol'), freshness = el('.me-art-freshness')
  const transfer = el('.me-art-transfer'), amount = el('.me-art-transfer span'), bar = el<HTMLProgressElement>('progress')
  const resume = el<HTMLButtonElement>('[data-me="art-resume"]'), retry = el<HTMLButtonElement>('[data-me="art-retry"]')
  let latest = initial
  let screenImage = el<HTMLImageElement>('.me-art-screen img')
  let nextImage: HTMLImageElement | undefined, thumbnail: Blob | undefined, loadedIndex = 0, previousHistory = ''
  let loadingUrl = '', shownUrl = ''

  fit.addEventListener('click', () => {
    const all = fit.getAttribute('aria-pressed') !== 'true'
    fit.setAttribute('aria-pressed', String(all))
    figure.classList.toggle('me-art-whole', all)
    fit.textContent = all ? 'Увеличить' : 'Карта целиком'
  })
  function showFrame(blob: Blob, index: number) {
    if (nextImage) {nextImage.onload = null; nextImage.onerror = null}
    if (loadingUrl) URL.revokeObjectURL(loadingUrl)
    thumbnail = blob
    nextImage = new Image()
    nextImage.alt = screenImage.alt
    const next = nextImage, url = URL.createObjectURL(blob)
    loadingUrl = url
    next.onload = () => {
      if (next !== nextImage) return
      next.className = 'me-art-new-frame'
      screenImage.replaceWith(next)
      screenImage = next
      canvas.hidden = true
      if (shownUrl) URL.revokeObjectURL(shownUrl)
      shownUrl = url; loadingUrl = ''; nextImage = undefined; loadedIndex = index
      picture.textContent = 'Кадр генератора' + (index ? ' · ' + index : '')
      tick()
    }
    next.onerror = () => {
      if (next !== nextImage) return
      nextImage = undefined; loadingUrl = ''; thumbnail = undefined
      URL.revokeObjectURL(url)
      frameNote.textContent = 'Кадр не открылся. Ждём обновления'
    }
    next.src = url
  }
  function tick() {
    const {progress:p, failure, checking} = latest
    const now = Date.now(), reference = failure?.at ?? now
    const stale = !p.providerCheckedAt || now - p.providerCheckedAt > 45000
    const lost = p.stage === 'reconnecting' && !checking
    const title = headline(latest,stale)
    if (status.textContent !== title) status.textContent = title
    view.dataset.status = failure ? 'failed' : lost || checking || (stale && (p.stage === 'queued' || p.stage === 'rendering')) ? 'unconfirmed' : 'active'
    const text = failure?.message || p.message || (lost ? 'Повторно запрашиваем то же задание.' : '')
    if (detail.textContent !== text) detail.textContent = text
    detail.hidden = !text
    clock.textContent = elapsed(reference - p.startedAt)
    const eta = !failure && !checking ? estimateMapArtTime(p,now) : undefined
    remaining.textContent = eta?.value ?? (failure ? '—' : 'Уточняем')
    estimateSource.textContent = eta?.detail || ''
    estimateSource.hidden = !eta?.detail
    const records = []
    if (!failure && !checking && p.lastProgressAt && now - p.lastProgressAt >= 45000)
      records.push('Последнее изменение ' + since(p.lastProgressAt,now))
    if (p.providerCheckedAt) records.push('Генератор ответил ' + since(p.providerCheckedAt,now))
    if (p.lastContactAt && (stale || lost || !p.providerCheckedAt)) records.push('Связь с сервером игры ' + since(p.lastContactAt,now))
    freshness.textContent = records.join(' · ') || (checking || lost ? 'Ожидаем ответа сервера игры' : '')
    freshness.hidden = !freshness.textContent
    figure.dataset.waiting = String(!failure && !checking && !lost && !stale && ['queued','rendering'].includes(p.stage))
    const waiting = ['queued','rendering'].includes(p.stage)
    const frameWaitSince = loadedIndex ? p.previewAt : p.registeredAt
    const frameWait = !stale && waiting && frameWaitSince ? ' · '+elapsed(now-frameWaitSince) : ''
    frameNote.textContent = failure ? 'Обновления остановлены' : checking || lost ? 'Ждём связи с сервером'
      : p.stage === 'saving' || p.stage === 'downloading' ? 'Получаем итоговое изображение'
      : p.stage === 'ready' ? 'Изображение готово'
      : (loadedIndex ? 'Ждём следующий кадр или готовую карту' : 'Ждём первый кадр генератора') + frameWait
  }
  function update(state: ArtMonitorState) {
    latest = state
    const {progress:p, failure} = state
    const entries = [...(p.events ?? [])]
    if (failure) entries.push({at:failure.at,label:failure.canRestart ? 'Попытка остановилась' : 'Проверка задания прервана'})
    const signature = JSON.stringify([p.startedAt,entries])
    if (signature !== previousHistory) {
      previousHistory = signature
      history.replaceChildren()
      for (const event of entries.slice(-4).reverse()) {
        const row = document.createElement('li'), stamp = document.createElement('time'), label = document.createElement('span')
        stamp.textContent = elapsed(event.at - p.startedAt)
        label.textContent = event.label
        row.append(stamp,label)
        history.append(row)
      }
      if (!entries.length) {
        const row = document.createElement('li')
        row.textContent = 'Ожидаем первое событие'
        history.append(row)
      }
    }
    resume.textContent = p.stage === 'reconnecting' || failure ? 'Восстановить связь' : 'Обновить статус'
    resume.hidden = !!failure?.canRestart; retry.hidden = !failure?.canRestart
    transfer.hidden = p.stage !== 'downloading' || p.receivedBytes === undefined
    if (!transfer.hidden) {
      amount.textContent = bytes(p.receivedBytes!) + (p.totalBytes ? ' из '+bytes(p.totalBytes) : '')
      if (p.totalBytes) {bar.max = p.totalBytes; bar.value = Math.min(p.receivedBytes!,p.totalBytes)}
      else bar.removeAttribute('value')
    }
    if (p.preview && p.preview !== thumbnail) showFrame(p.preview,p.partialIndex ?? 0)
    tick()
  }
  update(initial)
  const timer = window.setInterval(tick,1000)
  el<HTMLButtonElement>('[data-me="art-minimize"]').focus({preventScroll:true})
  return {
    update,
    close() {
      window.clearInterval(timer)
      if (nextImage) {nextImage.onload = null; nextImage.onerror = null}
      if (loadingUrl) URL.revokeObjectURL(loadingUrl)
      if (shownUrl) URL.revokeObjectURL(shownUrl)
    },
  }
}
