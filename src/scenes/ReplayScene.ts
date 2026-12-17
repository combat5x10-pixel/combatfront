import { t as translateText } from '../i18n'
import {replayLoadMessage,type ReplayLoadStatus} from '../game/replayLoadStatus'
import { flipWorkshopView,setWorkshopNorthUp,workshopNorthUp } from '../core/maps/workshopOrientation'
import { redWorkshopPhoto } from '../core/maps/workshopPhotoLight'
import { isWorkshopMapId } from '../core/maps/types'
import { timelineWindow } from '../game/brigade/replay-window'
import {openBrigadeMessenger} from '../ui/brigadeMessenger'
import {buildEnemyBattleReport} from '../game/enemy/battle-report'
import {syncOpenedBattleReport} from '../game/enemy/reports'
import { campaignReportContent } from '../ui/campaignReport'
import { readCampaign, IS_CAMPAIGN_PREVIEW } from '../game/campaign/progress'
import { chapterFor } from '../game/campaign/catalog'
import { auth } from '../firebase/config'
import type { Scene, SceneCtx } from '../engine/scene'
import type {
  ReplayArtillery,
  ReplayEvent,
  ReplayForce,
  ReplayFrame,
  ReplayProjectile,
  ReplayRecording,
  SceneBattleRegistryData,
  SceneReplayData,
} from '../types'
import { battleLocation, gridReference } from '../game/battleLocation'
import type { Side } from '@core/types'
import { getReplayWithSource } from '../firebase/replays'
import { recordBattle } from '../firebase/battles'
import { getMapDefinition } from '@core/maps/catalog'
import { summarizeTacticalReplay, type TacticalDebrief } from '../game/tacticalDebrief'
import { loadStaffExperience } from '../firebase/staffExperience'
import { replayPathSegments, type ReplayPerspective } from '../game/replayPath'
import { isLocalQa } from '../ui/localQa'
import { releaseBattlefieldLayers } from '../core/mechanics/mechanic1/render'
import { buildBattleStrengthTimeline, compactStrengthTimeline } from '../game/strengthTimeline'
import { mountBattleTimeline, type BattleTimelineHandle } from '../ui/battleTimeline'
import { battalionReportBody, battalionReportHead, battalionReportHtml } from '../ui/battleReport'
import { DOCTRINE_MARK_LABEL, DOCTRINE_VERDICT, doctrineGroups, doctrineStart, findingSide, readableDoctrine } from '../ui/doctrineReview'
import { DOCTRINE_PRINCIPLES } from '../game/doctrine/catalog'
import { fillReportAiLessons } from '../ui/aiLessonsSlot'
import type { DoctrineFinding, DoctrineReview } from '../game/doctrine/detectors'
import {
  commandHeader,
  escapeHtml,
  formatDuration,
  hideCommandScreen,
  showCommandScreen,
} from '../ui/commandUi'

const SIDE_LABEL: Record<Side, string> = { blue: 'Синие', red: 'Красные' }
const MARK_COLOR: Record<string, string> = { complies: '#7fd49a', 'violated-costly': '#ff9f43', 'violated-ok': '#d9c27c', 'deviation-worked': '#8dc2cc' }
const cellOf = (name: string) => ({ col: name.charCodeAt(0) - 65, row: Number(name.slice(1)) - 1 })
const MAX_TIMELINE_EVENTS = 1_200

function evenlySample<T>(items: readonly T[], maximum: number): T[] {
  if (maximum <= 0) return []
  if (items.length <= maximum) return [...items]
  if (maximum === 1) return [items[items.length - 1]]
  const sampled: T[] = []
  for (let index = 0; index < maximum; index++) {
    sampled.push(items[Math.round(index * (items.length - 1) / (maximum - 1))])
  }
  return sampled
}

function timelineEvents(events: readonly ReplayEvent[]): ReplayEvent[] {
  if (events.length <= MAX_TIMELINE_EVENTS) return [...events]
  const decisions = events.filter(event => event.type !== 'casualties')
  const selected = decisions.length >= MAX_TIMELINE_EVENTS
    ? evenlySample(decisions, MAX_TIMELINE_EVENTS)
    : [
        ...decisions,
        ...evenlySample(
          events.filter(event => event.type === 'casualties'),
          MAX_TIMELINE_EVENTS - decisions.length,
        ),
      ]
  return selected.sort((left, right) => left.seconds - right.seconds || (left.seq ?? 0) - (right.seq ?? 0))
}

function cellLabel(cell?: { col: number; row: number }): string {
  return cell ? gridReference(cell) : '—'
}

function eventLabel(event: ReplayEvent): string {
  if (event.type === 'command') {
    if (event.action === 'deploy') return `${event.from?.col===event.to?.col&&event.from?.row===event.to?.row?'Приказ отряду':`Манёвр ${event.percentage ?? '—'}%`} · ${cellLabel(event.from)} → ${cellLabel(event.to)}${event.note?` · ${event.note}`:''}`
    if (event.action === 'artillery') return `Артиллерийский приказ · квадрат ${cellLabel(event.to)}`
    if (event.action === 'art_move') return `Перемещение артиллерии · ${cellLabel(event.to)}`
    return 'Приказ принят'
  }
  if (event.type === 'command-rejected') return `Приказ отклонён · ${event.note ?? 'условия не выполнены'}`
  if (event.type === 'movement-start') return `Начало движения · ${cellLabel(event.to)}`
  if (event.type === 'arrival') return `Прибытие · ${cellLabel(event.to)}`
  if (event.type === 'merge') return `Слияние с позицией · ${cellLabel(event.to)}`
  if (event.type === 'contact') return event.note ?? 'Боевой контакт'
  if (event.type === 'casualties') return `Потери: ${Math.max(0, Math.round(event.amount ?? 0))}`
  if (event.type === 'artillery-fire') return `Выстрел артиллерии · ${cellLabel(event.to)}${event.note?` · ${event.note}`:''}`
  if (event.type === 'artillery-hit') return `Поражение артиллерии · −${Math.max(0, Math.round(event.amount ?? 0))} HP`
  if (event.type === 'position-lost') return `Позиция утрачена · ${cellLabel(event.from)}`
  return 'Бой завершён'
}

function interpolateNumber(left: number, right: number, ratio: number): number {
  return left + (right - left) * ratio
}

function entityKey(entity: { id?: string; side: Side }, index: number, kind: string): string {
  return entity.id ?? `${kind}:${entity.side}:${index}`
}

export class ReplayScene implements Scene {
  private abort: AbortController | null = null
  private recording: ReplayRecording | null = null
  private canvas: HTMLCanvasElement | null = null
  private image: HTMLImageElement | null = null
  private terrainCache:HTMLCanvasElement|null=null
  private terrainKey=''
  private flipRows=false
  private visibleSource:readonly string[]|undefined
  private visibleSet=new Set<string>()
  private controlsAt=-1
  private controlsPlaying=false
  private currentSeconds = 0
  private highlightedEvent: HTMLElement | null = null
  private highlightedCell: { col: number; row: number } | null = null
  private speed = 1
  private playing = false
  private viewMode: 'compact' | 'full' = 'compact'
  private perspective: ReplayPerspective = 'full'
  private showOrders = true
  private recordData: SceneReplayData | null = null
  private timeline: BattleTimelineHandle | null = null
  private loadStatus:ReplayLoadStatus='missing'
  /** Doctrinal review of this replay, the finding in focus and the principle layers shown on the map. */
  private review: DoctrineReview | undefined
  private focus: DoctrineFinding | null = null
  private layers = new Set<string>()
  private returnTo: HTMLElement | null = null

  async mount(ctx: SceneCtx, data: unknown): Promise<void> {
    this.abort = new AbortController()
    const activation = this.abort
    this.recordData = data as SceneReplayData
    if (!this.recordData.campaignResult && this.recordData.record.id.startsWith('TRAIN-CAMP-')) {
      const uid = IS_CAMPAIGN_PREVIEW ? 'campaign-preview' : auth.currentUser?.uid ?? 'local-qa'
      this.recordData.campaignResult = [...Object.values(readCampaign(uid).history ?? {}),...Object.values(readCampaign(uid,'company-memories').history??{})].find(result =>
        result && (result.replayId ?? `TRAIN-${result.attemptId}`) === this.recordData!.record.id)
    }
    this.recording = null
    this.timeline?.destroy()
    this.timeline = null
    this.canvas = null
    this.terrainCache=null;this.terrainKey='';this.visibleSource=undefined;this.visibleSet.clear();this.controlsAt=-1
    this.image = null
    this.currentSeconds = 0
    this.highlightedCell = null
    this.review = undefined; this.focus = null; this.layers.clear(); this.returnTo = null
    this.speed = 1
    this.playing = false
    this.viewMode = 'compact'
    this.perspective = 'full'
    this.showOrders = true
    ctx.app.resizeViewport(540, 960)
    ctx.app.showDom()
    document.body.classList.add('scene-replay')

    showCommandScreen(`
      ${commandHeader('КОМБАТ', 'ПОВТОР БОЯ')}
      <h1 class="command-title compact">Разбор боя</h1>
      <section class="command-card replay-status">Загружаем боевой самописец…</section>
    `, 'battles', tab => this.navigate(ctx, tab))

    const record = this.recordData.record
    // Development preview only (`?qa=doctrine-report`): an inline fixture recording; absent from production builds.
    const preview = import.meta.env.DEV ? this.recordData.devRecording : undefined
    const loaded = preview ? { recording: preview, remoteAvailable: false, status: 'ready' as const } : await getReplayWithSource(record.id || record.roomCode, record.mode ?? 'online', {
      canContinue: () => this.abort === activation && !activation.signal.aborted,
    }).catch(error => {
      console.error('[ReplayScene] Failed to load replay', error)
      return { recording: null, remoteAvailable: false,status:'error' as const }
    })
    if (this.abort !== activation || activation.signal.aborted) return
    // Test phase: loaded recordings open directly, without entitlement or quota requests.
    this.recording = loaded.recording
    this.loadStatus=loaded.status??(loaded.recording?'ready':'missing')
    const startSeconds = this.recordData.startSeconds
    if (loaded.recording && typeof startSeconds === 'number' && Number.isFinite(startSeconds) && startSeconds >= 0) {
      this.currentSeconds = Math.max(loaded.recording.frames[0]?.seconds ?? 0, Math.min(startSeconds, loaded.recording.durationSeconds))
    }
    if (loaded.recording && loaded.remoteAvailable && record.mode !== 'training' && !record.replayAvailable) {
      record.replayAvailable = true
      if (!isLocalQa()) {
        void recordBattle(record).catch(error => console.error('[ReplayScene] Failed to update replay status', error))
      }
    }
    this.renderUi(ctx)
    this.focusWanted()
  }

  update(dt: number): void {
    if (!this.playing || !this.recording || document.hidden || document.querySelector('.br-messenger')) return
    this.currentSeconds += Math.max(0, dt) * this.speed
    if (this.currentSeconds >= this.recording.durationSeconds) {
      this.currentSeconds = this.recording.durationSeconds
      this.playing = false
    }
    this.renderFrame()
    this.updateControls()
  }

  private navigate(ctx: SceneCtx, tab: string): void {
    if (tab === 'lobby') void ctx.manager.goTo('lobby')
    if (tab === 'championship') void ctx.manager.goTo('academy',{section:'championship'})
    if (tab === 'campaign') void ctx.manager.goTo('campaign', this.recordData?.campaignResult ? { result: this.recordData.campaignResult } : undefined)
    if (tab === 'battles') void ctx.manager.goTo('battles', this.registryData())
    if (tab === 'profile') void ctx.manager.goTo('profile')
  }

  private backToReport(ctx: SceneCtx): void {
    const result = this.recordData?.campaignResult
    if (result) void ctx.manager.goTo('campaign', { result })
    else void ctx.manager.goTo('battles', this.registryData())
  }

  private backLabel(): string {
    return this.recordData?.campaignResult ? 'К отчёту миссии' : 'Вернуться к боям'
  }

  private campaignSummary(): string {
    const result = this.recordData?.campaignResult
    if (!result) return ''
    const uid = IS_CAMPAIGN_PREVIEW ? 'campaign-preview' : auth.currentUser?.uid ?? 'local-qa'
    return `<section class="command-card">${campaignReportContent(result, readCampaign(uid,chapterFor(result.mission??'01')).completed, false)}</section>`
  }

  private registryData(): SceneBattleRegistryData {
    return {
      mode: this.recordData?.record.mode === 'training' ? 'training' : 'online',
    }
  }

  private renderUi(ctx: SceneCtx): void {
    if (!this.abort || !this.recordData) return
    const signal = this.abort.signal
    const record = this.recordData.record
    const recording = this.recording
    if (!recording || recording.frames.length === 0) {
      const shell = showCommandScreen(`
        ${commandHeader('КОМБАТ', 'ПОВТОР БОЯ')}
        <h1 class="command-title compact">Разбор боя</h1><button data-staff-discuss class="command-button">Обсудить со штабом</button>
        ${this.campaignSummary() || this.instructorMarkup(summarizeTacticalReplay({ revision: 2, authoritative: false, mapId: record.mapId, tickMs: 50,
          durationSeconds: record.durationSeconds, blueNickname: '', redNickname: '', frames: [] }, record))}
        <section class="command-card replay-status" role="status">${replayLoadMessage(this.loadStatus==='ready'?'incomplete':this.loadStatus)}</section><button id="replay-retry" class="command-button" type="button">Повторить загрузку записи</button>
        <button id="replay-back" class="command-button" type="button" style="margin-top:14px">${this.backLabel()}</button>
      `, 'battles', tab => this.navigate(ctx, tab))
      shell.querySelector('#replay-retry')!.addEventListener('click',()=>void ctx.manager.goTo('replay',this.recordData),{signal})
      shell.querySelector('[data-staff-discuss]')!.addEventListener('click',()=>openBrigadeMessenger({thread:'group',report:buildEnemyBattleReport(record,null)}),{signal})
      shell.querySelector<HTMLButtonElement>('#replay-back')!.addEventListener('click', () => {
        this.backToReport(ctx)
      }, { signal })
      return
    }

    const map = getMapDefinition(recording.mapId)
    const events = recording.events ?? []
    const visibleTimelineEvents = timelineEvents(events)
    const instructorRecording = recording.recoveredFromSeconds == null
      ? recording
      : {
          ...recording,
          durationSeconds: recording.recoveredFromSeconds,
          frames: recording.frames.filter(frame => frame.seconds <= recording.recoveredFromSeconds!),
          events: events.filter(event => event.seconds <= recording.recoveredFromSeconds!),
        }
    const report = summarizeTacticalReplay(instructorRecording, record)
    const preview = import.meta.env.DEV && !!this.recordData.devRecording
    const campaign = this.campaignSummary()
    const review = this.review = campaign ? undefined : readableDoctrine(report.doctrine)
    const groups = review ? doctrineGroups(review) : []
    for (const [id] of groups) this.layers.add(id)
    if (!preview && !isWorkshopMapId(record.mapId) && !this.recordData.campaignResult) void syncOpenedBattleReport(record, instructorRecording)
      .catch(error => console.warn('[ReplayScene] Review subjects synchronization deferred', error))
    const strengthTimeline = buildBattleStrengthTimeline(recording)
    const own = record.side, enemy: Side = own === 'blue' ? 'red' : 'blue'
    // Consequence of a moment: losses of both sides in its window, from the recorded cumulative casualties.
    const casualtiesAt = (seconds: number) => {
      let found: ReplayFrame | undefined
      for (const frame of recording.frames) { if (frame.seconds > seconds + 1e-6) break; if (frame.casualties) found = frame }
      return found?.casualties
    }
    const losses = (t0: number, t1: number): [number, number] | null => {
      const a = casualtiesAt(t0), b = casualtiesAt(Math.min(t1, recording.durationSeconds))
      return a && b ? [Math.max(0, Math.round(b[own] - a[own])), Math.max(0, Math.round(b[enemy] - a[enemy]))] : null
    }
    const meta = `<span>Разбор боя</span> · <span>${escapeHtml(map.shortName)}</span> · <span>${escapeHtml(record.opponentName)}</span> · <span>${formatDuration(record.durationSeconds)}</span>`
    const shell = showCommandScreen(`
      <div class="replay-shell report-v3">
        ${commandHeader('КОМБАТ', record.mode === 'training' ? 'УЧЕБНЫЙ САМОПИСЕЦ' : 'БОЕВОЙ САМОПИСЕЦ')}
        ${campaign ? `<h1 class="command-title compact">Разбор боя</h1><div class="result-meta">${meta}</div>${campaign}` : battalionReportHead(report, record, meta)}
        <div class="hero-actions"><button data-staff-discuss class="report-link" type="button">Обсудить со штабом</button></div>
        <section id="staff-experience" class="report-note briefing-section" hidden><h2>Опыт на этой карте</h2><div></div></section>
        ${recording.recoveredFromSeconds == null ? '' : `
          <section class="report-note replay-status">Связь с самописцем прервалась на ${formatDuration(recording.recoveredFromSeconds)}. Дальнейшие перемещения не восстановлены; финальные потери и исход взяты из итоговой сводки.</section>
        `}
        ${this.loadStatus==='pending-sync'?`<p role="status">${replayLoadMessage('pending-sync')}</p>`:''}
        <div class="report-workspace">
        <section class="battle-panel" id="battle-panel" aria-label="Повтор и ход боя">
          <div class="bp-head">
            <p class="report-kicker">Повтор и ход боя</p>
            <button id="replay-fullscreen" class="bp-full" type="button" aria-pressed="false"><span aria-hidden="true">⛶</span> <span>На весь экран</span></button>
          </div>
          <div class="bp-body">
            <div class="replay-canvas-wrap" id="replay-canvas-wrap">
              <div class="replay-grid-columns" aria-hidden="true">${'ABCDEFGHIJ'.split('').map(x => `<span>${x}</span>`).join('')}</div>
              <div class="replay-grid-rows" aria-hidden="true">${Array.from({length:20}, (_,i) => `<span>${i + 1}</span>`).join('')}</div>
              <canvas id="replay-canvas" width="400" height="800" aria-label="Интерактивный повтор боя"></canvas>
            </div>
            <aside class="bp-side">
              <div class="bp-view replay-perspective" role="group" aria-label="Перспектива">
                <button type="button" data-perspective="full" class="active">Без тумана</button>
                <button type="button" data-perspective="blue">Синие</button>
                <button type="button" data-perspective="red">Красные</button>
                ${isWorkshopMapId(recording.mapId)?'<button id="replay-north-up" type="button" hidden>Север сверху</button>':''}
                <button id="replay-orders" type="button" class="active">Приказы</button>
              </div>
              <p id="doctrine-caption" class="bp-caption" hidden></p>
              <p id="replay-focus-label" class="bp-focus" hidden></p>
              <p id="replay-active-event" class="bp-event">Начало записи</p>
              <details class="bp-legend"${matchMedia('(min-width: 1100px)').matches ? ' open' : ''}><summary>Слои и обозначения</summary>
                ${groups.length ? `<div class="doctrine-legend" data-i18n-system aria-label="Слои разбора"><p class="report-kicker">Слои разбора</p>
                  ${groups.map(([id, list]) => `<label><input type="checkbox" checked data-doctrine-layer="${id}"> <span>${escapeHtml(DOCTRINE_PRINCIPLES[id] ?? id)}</span> <small>${list.length}</small></label>`).join('')}
                  <p class="doctrine-marks">${Object.entries(DOCTRINE_MARK_LABEL).map(([mark, label]) => `<span><i style="background:${MARK_COLOR[mark]}"></i>${label}</span>`).join('')}</p></div>` : ''}
                <div class="replay-route-key" aria-label="Обозначения маршрутов">
                  <span><i class="actual"></i>Пройденный маршрут</span>
                  <span><i class="order"></i>Вектор приказа</span>
                </div>
                <p class="bp-hint">Красные сверху, синие снизу. Буква — столбец, число — ряд.</p>
              </details>
            </aside>
          </div>
          <div id="battle-timeline" class="bp-timeline"></div>
          <input id="replay-range" class="bp-range" type="range" min="0" max="${Math.max(1, recording.durationSeconds)}" step="0.05" value="0" aria-label="Позиция повтора">
          <div class="bp-transport replay-buttons">
            <button type="button" data-replay-step="-10" aria-label="Назад на 10 с">−10 с</button>
            <button id="replay-toggle" class="bp-play" type="button">▶ Старт</button>
            <button type="button" data-replay-step="10" aria-label="Вперёд на 10 с">+10 с</button>
            <button type="button" class="bp-speed-cycle" data-speed-cycle aria-label="Скорость">×1</button>
            <span class="bp-time replay-time"><span id="replay-current">0:00</span><span class="bp-time-end"> / ${formatDuration(recording.durationSeconds)}</span></span>
            <span class="bp-speed" role="group" aria-label="Скорость">
              <button type="button" data-replay-speed="0.5">×0,5</button>
              <button type="button" data-replay-speed="1" class="active">×1</button>
              <button type="button" data-replay-speed="2">×2</button>
              <button type="button" data-replay-speed="4">×4</button>
            </span>
          </div>
        </section>
        <div class="report-reading">
        ${campaign ? '' : battalionReportBody(report, record, { losses })}

        ${events.length > 0 ? `
          <details class="replay-event-card report-fold"><summary>Журнал событий</summary>
            <div class="replay-section-head"><strong>Шкала решений</strong><span id="replay-event-count">${visibleTimelineEvents.length === events.length ? `${events.length} событий` : `${visibleTimelineEvents.length} из ${events.length}`}</span></div>
            <div class="replay-event-list">${visibleTimelineEvents.map(event => `
              <button type="button" data-event-seconds="${event.seconds}" data-event-id="${escapeHtml(event.id)}" data-event-side="${event.side ?? 'system'}" data-event-type="${event.type}">
                <time>${formatDuration(event.seconds)}</time>
                <span class="event-side ${event.side ?? ''}">${event.side ? SIDE_LABEL[event.side] : 'Система'}</span>
                <strong>${escapeHtml(eventLabel(event))}</strong>
              </button>
            `).join('')}</div>
          </details>
        ` : `<section class="report-note replay-status">Эта запись содержит кадры боя, но не содержит журнала приказов.</section>`}

        <button id="replay-back" class="command-button quiet" type="button" style="margin-top:20px">${this.backLabel()}</button>
        </div></div>
        <button id="doctrine-return" class="command-button doctrine-return" type="button" hidden>← к пункту разбора</button>
      </div>
    `, 'battles', tab => this.navigate(ctx, tab))

    // «Выводы ИИ-комбата» (lessonRules:1): fills the report's [data-ai-lessons] slot if it has one.
    if (!campaign) fillReportAiLessons(shell, record, instructorRecording)
    if (!preview && !this.recordData.campaignResult) void loadStaffExperience(instructorRecording, record, report.staffFacts, signal, lines => {
      if (signal.aborted) return
      const section = shell.querySelector<HTMLElement>('#staff-experience')!
      section.hidden = lines.length === 0
      section.querySelector('div')!.innerHTML = lines.map(line => `<p>${escapeHtml(line)}</p>`).join('')
    }, report.investigation).catch(error => console.warn('[ReplayScene] Previous battle comparison deferred', error))
    shell.querySelector('[data-staff-discuss]')!.addEventListener('click', () => {
      this.playing = false
      this.updateControls()
      openBrigadeMessenger({ thread: 'group', report: {
        ...buildEnemyBattleReport(record, instructorRecording),
        strengthTimeline: compactStrengthTimeline(strengthTimeline),
      } })
    }, { signal })
    this.canvas = shell.querySelector<HTMLCanvasElement>('#replay-canvas')
    this.image = new Image()
    this.image.src = map.backgroundUrl
    this.image.onload = () => this.renderFrame()
    this.renderFrame()
    const seek = (seconds: number) => {
      this.currentSeconds = Math.max(0, Math.min(recording.durationSeconds, seconds))
      this.playing = false
      this.highlightedCell = null
      this.renderFrame()
      this.updateControls()
    }
    this.timeline = mountBattleTimeline(shell.querySelector<HTMLElement>('#battle-timeline')!, {
      side: record.side, duration: recording.durationSeconds, timeline: strengthTimeline, phases: report.phases,
      findings: review?.findings, seconds: this.currentSeconds, onSeek: seek,
      onFocus: index => this.focusDoctrine(index, undefined, matchMedia('(min-width: 1100px)').matches ? 'card' : 'none'),
    })

    shell.querySelector<HTMLInputElement>('#replay-range')!.addEventListener('input', event => {
      this.currentSeconds = Number((event.currentTarget as HTMLInputElement).value)
      this.renderFrame()
      this.updateControls()
    }, { signal })
    shell.querySelector<HTMLButtonElement>('#replay-toggle')!.addEventListener('click', () => {
      if (this.currentSeconds >= recording.durationSeconds) this.currentSeconds = 0
      this.playing = !this.playing
      this.updateControls()
    }, { signal })
    shell.querySelectorAll<HTMLButtonElement>('[data-replay-step]').forEach(button => {
      button.addEventListener('click', () => {
        this.currentSeconds = Math.max(0, Math.min(recording.durationSeconds, this.currentSeconds + Number(button.dataset.replayStep)))
        this.renderFrame()
        this.updateControls()
      }, { signal })
    })
    const cycle = shell.querySelector<HTMLButtonElement>('[data-speed-cycle]')!
    const setSpeed = (speed: number) => {
      this.speed = speed
      shell.querySelectorAll<HTMLElement>('[data-replay-speed]').forEach(item => item.classList.toggle('active', Number(item.dataset.replaySpeed) === speed))
      cycle.textContent = `×${String(speed).replace('.', ',')}`
    }
    shell.querySelectorAll<HTMLButtonElement>('[data-replay-speed]').forEach(button => {
      button.addEventListener('click', () => setSpeed(Number(button.dataset.replaySpeed) || 1), { signal })
    })
    // Narrow screens: one button cycles the speed.
    cycle.addEventListener('click', () => { const speeds = [.5, 1, 2, 4]; setSpeed(speeds[(speeds.indexOf(this.speed) + 1) % speeds.length]) }, { signal })
    // Full-screen replay with its controls (owner feedback of 17 December 2026).
    const panel = shell.querySelector<HTMLElement>('#battle-panel')!
    const full = shell.querySelector<HTMLButtonElement>('#replay-fullscreen')!
    const setFull = (on: boolean) => {
      panel.classList.toggle('is-full', on)
      document.body.classList.toggle('replay-fullscreen', on)
      full.setAttribute('aria-pressed', String(on))
      full.lastElementChild!.textContent = on ? 'Свернуть' : 'На весь экран'
      this.viewMode = on ? 'full' : 'compact'
      this.resizeCanvas()
      requestAnimationFrame(() => this.timeline?.layout())
    }
    full.addEventListener('click', () => setFull(!panel.classList.contains('is-full')), { signal })
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && panel.classList.contains('is-full')) setFull(false)
      else if (event.key === ' ' && panel.classList.contains('is-full') && !(event.target as HTMLElement).closest('button,input')) { event.preventDefault(); shell.querySelector<HTMLButtonElement>('#replay-toggle')!.click() }
    }, { signal })
    const northUp=shell.querySelector<HTMLButtonElement>('#replay-north-up')
    const updateNorthButton=()=>{
      if(!northUp)return
      northUp.hidden=this.perspective!=='red'
      northUp.classList.toggle('active',workshopNorthUp())
      northUp.setAttribute('aria-pressed',String(workshopNorthUp()))
    }
    updateNorthButton()
    northUp?.addEventListener('click',()=>{
      setWorkshopNorthUp(!workshopNorthUp())
      updateNorthButton()
      this.renderFrame()
    },{signal})
    shell.querySelectorAll<HTMLButtonElement>('[data-perspective]').forEach(button => {
      button.addEventListener('click', () => {
        const value = button.dataset.perspective
        this.perspective = value === 'blue' || value === 'red' ? value : 'full'
        updateNorthButton()
        this.controlsAt = -1
        shell.querySelectorAll('[data-perspective]').forEach(item => item.classList.remove('active'))
        button.classList.add('active')
        this.updatePerspectivePresentation()
        this.renderFrame()
        this.updateControls()
      }, { signal })
    })
    shell.querySelector<HTMLButtonElement>('#replay-orders')!.addEventListener('click', buttonEvent => {
      this.showOrders = !this.showOrders
      ;(buttonEvent.currentTarget as HTMLButtonElement).classList.toggle('active', this.showOrders)
      this.renderFrame()
    }, { signal })
    shell.querySelectorAll<HTMLButtonElement>('[data-event-seconds]').forEach(button => {
      button.addEventListener('click', () => {
        this.currentSeconds = Number(button.dataset.eventSeconds) || 0
        this.playing = false
        this.renderFrame()
        this.updateControls()
      }, { signal })
    })
    shell.querySelectorAll<HTMLButtonElement>('[data-insight-seconds]').forEach(button => {
      button.addEventListener('click', () => {
        this.currentSeconds = Math.max(0, Math.min(
          recording.durationSeconds,
          Number(button.dataset.insightSeconds) || 0,
        ))
        this.playing = false
        this.highlightedCell = { col: Number(button.dataset.insightCol), row: Number(button.dataset.insightRow) }
        const focus = shell.querySelector<HTMLElement>('#replay-focus-label')!
        focus.hidden = false
        focus.textContent = `${formatDuration(this.currentSeconds)} · ${battleLocation(this.highlightedCell, record.side)} · ${gridReference(this.highlightedCell)} — выделено жёлтым`
        this.renderFrame()
        this.updateControls()
        this.showPanel()
      }, { signal })
    })
    shell.querySelector<HTMLButtonElement>('#replay-back')!.addEventListener('click', () => {
      this.backToReport(ctx)
    }, { signal })
    // Doctrinal links: card times, cells, lane markers and the lesson seek the replay to the point;
    // «Бой решили» chips scroll to the card and seek the replay without moving the page to the map.
    shell.addEventListener('click', event => {
      const target = event.target as HTMLElement
      const link = target.closest<HTMLElement>('[data-doctrine-focus]')
      if (link) this.focusDoctrine(Number(link.dataset.doctrineFocus), link.dataset.doctrineCell, 'panel')
      const chip = target.closest<HTMLElement>('[data-moment-link]')
      if (chip) this.focusDoctrine(Number(chip.dataset.momentLink), undefined, 'card')
    }, { signal })
    shell.addEventListener('change', event => {
      const box = event.target as HTMLInputElement
      if (!box.dataset.doctrineLayer) return
      if (box.checked) this.layers.add(box.dataset.doctrineLayer); else this.layers.delete(box.dataset.doctrineLayer)
      this.renderFrame()
    }, { signal })
    const back = shell.querySelector<HTMLButtonElement>('#doctrine-return')!
    back.addEventListener('click', () => { this.returnTo?.scrollIntoView({ behavior: 'smooth', block: 'center' }); back.hidden = true }, { signal })
  }

  /** Bring the replay panel into view on a narrow screen; on a wide one it stays beside the text. */
  private showPanel(): boolean {
    const wide = matchMedia('(min-width: 1100px)').matches
    if (!wide && !document.getElementById('battle-panel')?.classList.contains('is-full')) document.getElementById('battle-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    return wide
  }

  /** A saved report opened the replay at one of its doctrinal points. */
  private focusWanted(): void {
    const wanted = this.recordData?.doctrineFocus
    const index = wanted ? this.review?.findings.findIndex(f => f.rule === wanted.rule && f.side === wanted.side) ?? -1 : -1
    if (index >= 0) this.focusDoctrine(index, undefined, 'panel')
  }

  /** Seek to a doctrinal point: pause at its moment, highlight its cells and layer, and show either the map or the point's card. */
  private focusDoctrine(index: number, cell: string | undefined, scroll: 'panel' | 'card' | 'none'): void {
    const f = this.review?.findings[index]
    if (!f || !this.recording) return
    this.focus = f
    this.layers.add(f.principle)
    document.querySelectorAll<HTMLInputElement>(`[data-doctrine-layer="${f.principle}"]`).forEach(box => { box.checked = true })
    this.currentSeconds = Math.max(0, Math.min(this.recording.durationSeconds, doctrineStart(f)))
    this.playing = false
    this.highlightedCell = cell ? cellOf(cell) : null
    document.querySelectorAll('.moment.active').forEach(item => item.classList.remove('active'))
    const point = document.getElementById(`doctrine-point-${index}`)
    point?.classList.add('active')
    if (point?.closest('details:not([open])')) point.closest('details')!.open = true
    this.timeline?.setFocus(index)
    const caption = document.getElementById('doctrine-caption')
    if (caption) {
      const side = findingSide(f, this.recordData!.record.side)
      const title = point?.querySelector('[data-doctrine-title]')?.textContent || DOCTRINE_PRINCIPLES[f.principle] || ''
      caption.hidden = false
      caption.innerHTML = `<span class="who side-${side}"><i aria-hidden="true"></i><b>${escapeHtml(DOCTRINE_VERDICT[f.side][f.mark])}</b></span> <time>${formatDuration(this.currentSeconds)}</time><br><strong>${escapeHtml(title)}</strong> <span style="color:${MARK_COLOR[f.mark]}">${escapeHtml(DOCTRINE_MARK_LABEL[f.mark])}</span>`
    }
    this.renderFrame()
    this.updateControls()
    const back = document.getElementById('doctrine-return')
    if (scroll === 'card') {
      if (!document.getElementById('battle-panel')?.classList.contains('is-full')) point?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (back) back.hidden = true
      return
    }
    if (scroll === 'none') return
    const wide = this.showPanel()
    this.returnTo = point
    if (back) back.hidden = wide || !point || !!document.getElementById('battle-panel')?.classList.contains('is-full')
  }

  /** Doctrinal layers: cells of the points whose window covers the current time (enabled principles only) and the layer of the point in focus. Fog: the opponent's anchors are drawn only where the perspective sees. */
  private drawDoctrine(context: CanvasRenderingContext2D, frame: ReplayFrame, cellW: number, cellH: number): void {
    if (!this.review) return
    const side = this.recordData!.record.side
    const seen = (name: string, rel?: 'own' | 'enemy') => {
      if (this.perspective === 'full' || !rel || (rel === 'own') === (side === this.perspective)) return true
      const { col, row } = cellOf(name)
      return !!frame.visibleCells?.[this.perspective]?.includes(`${col},${row}`)
    }
    const centre = (name: string) => { const { col, row } = cellOf(name); return [(col + .5) * cellW, (this.screenRow(row) + .5) * cellH] }
    const box = (name: string, color: string, fill: number, line: number) => {
      const { col, row } = cellOf(name), x = col * cellW, y = this.screenRow(row) * cellH
      context.globalAlpha = fill; context.fillStyle = color; context.fillRect(x, y, cellW, cellH)
      context.globalAlpha = 1; context.strokeStyle = color; context.lineWidth = line; context.strokeRect(x + line / 2, y + line / 2, cellW - line, cellH - line)
    }
    context.save()
    for (const f of this.review.findings) {
      if (!this.layers.has(f.principle)) continue
      const focused = f === this.focus, [t0, t1] = f.window ?? [f.seconds - 5, f.seconds + 15]
      if (!focused && (this.currentSeconds < t0 || this.currentSeconds > t1)) continue
      const color = MARK_COLOR[f.mark]
      if (focused) for (const item of f.overlay ?? []) {
        context.setLineDash(item.kind === 'arrow' ? [] : [6, 4])
        if (item.kind === 'zone') { for (const c of item.cells) if (seen(c, item.side)) box(c, color, .14, 1) }
        else if (item.kind === 'range' && seen(item.cell, item.side)) {
          const [x, y] = centre(item.cell)
          context.globalAlpha = .12; context.fillStyle = color; context.beginPath(); context.arc(x, y, item.radius * cellW, 0, Math.PI * 2); context.fill()
          context.globalAlpha = 1; context.strokeStyle = color; context.lineWidth = 2.5; context.stroke()
        } else if (item.kind === 'arrow' && seen(item.from, item.side) && seen(item.to, item.side)) {
          const [x1, y1] = centre(item.from), [x2, y2] = centre(item.to), a = Math.atan2(y2 - y1, x2 - x1)
          context.strokeStyle = context.fillStyle = (item.side === 'own') === (side === 'blue') ? '#9fe8ff' : '#ffb4a3'
          context.lineWidth = 4; context.beginPath(); context.moveTo(x1, y1); context.lineTo(x2, y2); context.stroke()
          context.beginPath(); context.moveTo(x2, y2); context.lineTo(x2 - 14 * Math.cos(a - .45), y2 - 14 * Math.sin(a - .45)); context.lineTo(x2 - 14 * Math.cos(a + .45), y2 - 14 * Math.sin(a + .45)); context.fill()
        }
      }
      context.setLineDash([])
      for (const c of f.cells ?? []) if (seen(c, f.side)) box(c, color, 0, focused ? 4 : 2)
    }
    context.restore()
  }

  private isEventVisible(event: ReplayEvent): boolean {
    return this.perspective === 'full'
      || event.side === this.perspective
      || event.side == null
      || event.type === 'match-end'
  }

  private updatePerspectivePresentation(): void {
    let visibleEvents = 0
    document.querySelectorAll<HTMLElement>('[data-event-id]').forEach(item => {
      const visible = this.perspective === 'full'
        || item.dataset.eventSide === this.perspective
        || item.dataset.eventSide === 'system'
        || item.dataset.eventType === 'match-end'
      item.hidden = !visible
      if (visible) visibleEvents++
    })
    const count = document.getElementById('replay-event-count')
    if (count) count.textContent = `${visibleEvents} на шкале`
  }

  private instructorMarkup(report: TacticalDebrief): string {
    return battalionReportHtml(report, this.recordData!.record)
  }

  private resizeCanvas(): void {
    if (!this.canvas) return
    const width = this.viewMode === 'full' ? 500 : 400
    this.canvas.width = width
    this.canvas.height = width * 2
    this.renderFrame()
  }

  private currentFrame(): ReplayFrame | null {
    const frames = this.recording?.frames ?? []
    if (frames.length === 0) return null
    let low = 0
    let high = frames.length - 1
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      if (frames[middle].seconds <= this.currentSeconds) low = middle
      else high = middle - 1
    }
    const before = frames[low]
    const after = frames[Math.min(frames.length - 1, low + 1)]
    if (before === after || after.seconds <= before.seconds || this.recording?.revision === 1) return before
    const ratio = Math.max(0, Math.min(1, (this.currentSeconds - before.seconds) / (after.seconds - before.seconds)))
    return this.interpolateFrame(before, after, ratio)
  }

  private interpolateFrame(before: ReplayFrame, after: ReplayFrame, ratio: number): ReplayFrame {
    const afterForces = new Map(after.forces.map((force, index) => [entityKey(force, index, force.kind), force]))
    const forces = before.forces.map((force, index) => {
      const next = afterForces.get(entityKey(force, index, force.kind))
      if (!next) {
        if (force.kind === 'column' && force.targetX != null && force.targetY != null) {
          return {
            ...force,
            x: interpolateNumber(force.x, force.targetX, ratio),
            y: interpolateNumber(force.y, force.targetY, ratio),
          }
        }
        return { ...force }
      }
      return {
        ...force,
        x: interpolateNumber(force.x, next.x, ratio),
        y: interpolateNumber(force.y, next.y, ratio),
        troops: interpolateNumber(force.troops, next.troops, ratio),
        ready: ratio < 1 ? force.ready : next.ready,
        connected: ratio < 1 ? force.connected : next.connected,
      }
    })
    if (ratio >= .999) {
      const known = new Set(forces.map((force, index) => entityKey(force, index, force.kind)))
      for (let index = 0; index < after.forces.length; index++) {
        const force = after.forces[index]
        if (!known.has(entityKey(force, index, force.kind))) forces.push({ ...force })
      }
    }

    const afterArtillery = new Map(after.artillery.map((art, index) => [entityKey(art, index, 'art'), art]))
    const artillery = before.artillery.map((art, index) => {
      const next = afterArtillery.get(entityKey(art, index, 'art'))
      return next ? {
        ...art,
        x: interpolateNumber(art.x, next.x, ratio),
        y: interpolateNumber(art.y, next.y, ratio),
        hp: interpolateNumber(art.hp, next.hp, ratio),
      } : { ...art }
    })
    const afterProjectiles = new Map((after.projectiles ?? []).map(projectile => [projectile.id, projectile]))
    const projectiles = (before.projectiles ?? []).map(projectile => {
      const next = afterProjectiles.get(projectile.id)
      return next ? {
        ...projectile,
        x: interpolateNumber(projectile.x, next.x, ratio),
        y: interpolateNumber(projectile.y, next.y, ratio),
      } : { ...projectile }
    })
    return {
      ...before,
      tick: Math.round(interpolateNumber(before.tick, after.tick, ratio)),
      seconds: this.currentSeconds,
      forces,
      artillery,
      projectiles,
      intel: ratio < .5 ? before.intel : after.intel,
      visibleCells: ratio < .5 ? before.visibleCells : after.visibleCells,
      casualties: ratio < .5 ? before.casualties : after.casualties,
    }
  }

  private isVisible(entity: ReplayForce | ReplayArtillery | ReplayProjectile, frame: ReplayFrame): boolean {
    if (this.perspective === 'full' || entity.side === this.perspective) return true
    if(frame.intel!==undefined&&!('tx'in entity))return frame.intel.presentation==='units'&&!!entity.id&&frame.intel.contacts.some(c=>c.side===this.perspective&&c.key===entity.id!.replace(/:outpost$/, '')&&c.confidence==='confirmed')
    const source=frame.visibleCells?.[this.perspective]
    if(source!==this.visibleSource){this.visibleSource=source;this.visibleSet=new Set(source??[])}
    return this.visibleSet.has(`${Math.round(entity.x)},${Math.round(entity.y)}`)
  }

  private screenRow(row:number):number {return this.flipRows?19-row:row}

  private renderFrame(): void {
    const canvas = this.canvas
    const frame = this.currentFrame()
    if (!canvas || !frame) return
    const context = canvas.getContext('2d')
    if (!context) return
    const width = canvas.width
    const height = canvas.height
    const cellW = width / 10
    const cellH = height / 20

    context.clearRect(0, 0, width, height)
    const mapId=this.recording?.mapId
    this.flipRows=isWorkshopMapId(mapId) && this.perspective==='red' && flipWorkshopView(mapId,'red')
    const terrainKey=`${width}:${height}:${this.image?.src}:${this.image?.naturalWidth}:${this.flipRows}`
    if(!this.terrainCache||this.terrainKey!==terrainKey){
      this.terrainCache??=document.createElement('canvas');this.terrainCache.width=width;this.terrainCache.height=height
      const context=this.terrainCache.getContext('2d')!
    context.fillStyle = '#142021'
    context.fillRect(0, 0, width, height)
    if (this.image?.complete && this.image.naturalWidth > 0) {
      context.save()
      context.globalAlpha = .88
      let photograph:CanvasImageSource=this.image
      if(this.flipRows && mapId){
        const map=getMapDefinition(mapId)
        photograph=redWorkshopPhoto(this.image,map.cells,map.cols,map.rows)
        context.translate(0,height)
        context.scale(1,-1)
      }
      context.drawImage(photograph, 0, 0, width, height)
      context.restore()
    }
    context.fillStyle = 'rgba(2,10,11,.18)'
    context.fillRect(0, 0, width, height)
    context.strokeStyle = 'rgba(220,235,235,.18)'
    context.lineWidth = 1
    for (let col = 0; col <= 10; col++) {
      context.beginPath(); context.moveTo(col * cellW, 0); context.lineTo(col * cellW, height); context.stroke()
    }
    for (let row = 0; row <= 20; row++) {
      context.beginPath(); context.moveTo(0, row * cellH); context.lineTo(width, row * cellH); context.stroke()
    }

      this.terrainKey=terrainKey
    }
    context.drawImage(this.terrainCache,0,0)

    if (this.perspective !== 'full') this.drawFog(context, frame, cellW, cellH)
    if (this.showOrders) this.drawForcePaths(context, frame, cellW, cellH)
    if (this.showOrders) this.drawOrders(context, cellW, cellH)
    for (const projectile of frame.projectiles ?? []) {
      if (this.isVisible(projectile, frame)) this.drawProjectile(context, projectile, cellW, cellH)
    }
    for (const force of frame.forces) {
      if (force.troops > 0 && this.isVisible(force, frame)) this.drawForce(context, force, cellW, cellH)
    }
    for (const artillery of frame.artillery) {
      if (this.isVisible(artillery, frame)) this.drawArtillery(context, artillery, cellW, cellH)
    }
    if(frame.intel!==undefined&&frame.intel.presentation!=='units'&&this.perspective!=='full'){
      context.save()
      for(const c of frame.intel.contacts.filter(c=>c.side===this.perspective)){
        const age=Math.max(0,frame.seconds-c.observedAt),x=(c.x+.5)*cellW,y=(this.screenRow(c.y)+.5)*cellH
        context.globalAlpha=age>2?.55:1;context.strokeStyle='#ffc096';context.fillStyle='#152225';context.lineWidth=2
        context.setLineDash(age>2||c.confidence==='suspected'?[4,3]:[])
        context.beginPath();context.arc(x,y,cellW*.43,0,Math.PI*2);context.fill();context.stroke()
        context.fillStyle='#ffe6c9';context.textAlign='center';context.font='bold 11px monospace'
        context.fillText(c.kind==='artillery'?translateText('АРТ?'):c.confidence==='confirmed'?`~${c.estimate}`:'?',x,y)
        context.font='9px monospace';context.fillText(translateText(`${Math.round(age)}с`),x,y+12)
      }
      context.restore()
    }
    this.drawDoctrine(context, frame, cellW, cellH)
    if (this.highlightedCell) {
      const x = this.highlightedCell.col * cellW, y = this.screenRow(this.highlightedCell.row) * cellH
      context.save()
      context.fillStyle = 'rgba(255,220,82,.16)'
      context.fillRect(x, y, cellW, cellH)
      context.strokeStyle = '#ffe15c'
      context.lineWidth = 4
      context.strokeRect(x + 2, y + 2, cellW - 4, cellH - 4)
      context.restore()
    }
  }

  private drawForcePaths(
    context: CanvasRenderingContext2D,
    frame: ReplayFrame,
    cellW: number,
    cellH: number,
  ): void {
    const visibleCells = this.perspective === 'full'
      ? []
      : frame.visibleCells?.[this.perspective] ?? []
    for (const force of frame.forces) {
      if (force.kind !== 'column' || !this.isVisible(force, frame)) continue
      if(frame.intel?.presentation==='units'&&this.perspective!=='full'&&force.side!==this.perspective)continue
      const segments = replayPathSegments(force, this.perspective, visibleCells)
      const color = force.side === 'red' ? '#e49380' : '#72d7f1'
      for (const segment of segments) {
        context.save()
        context.lineCap = 'round'
        context.lineJoin = 'round'
        context.strokeStyle = 'rgba(3,10,11,.78)'
        context.lineWidth = this.viewMode === 'full' ? 6 : 5
        context.beginPath()
        segment.forEach((cell, index) => {
          const x = (cell.col + .5) * cellW
          const y = (this.screenRow(cell.row) + .5) * cellH
          if (index === 0) context.moveTo(x, y)
          else context.lineTo(x, y)
        })
        context.stroke()
        context.strokeStyle = color
        context.globalAlpha = .72
        context.lineWidth = this.viewMode === 'full' ? 2.5 : 2
        context.beginPath()
        segment.forEach((cell, index) => {
          const x = (cell.col + .5) * cellW
          const y = (this.screenRow(cell.row) + .5) * cellH
          if (index === 0) context.moveTo(x, y)
          else context.lineTo(x, y)
        })
        context.stroke()
        for (const cell of segment.slice(1, -1)) {
          context.fillStyle = color
          context.beginPath()
          context.arc((cell.col + .5) * cellW, (this.screenRow(cell.row) + .5) * cellH, 2.2, 0, Math.PI * 2)
          context.fill()
        }
        context.restore()
      }
    }
  }

  private drawFog(context: CanvasRenderingContext2D, frame: ReplayFrame, cellW: number, cellH: number): void {
    if (this.perspective === 'full') return
    const visible = new Set(frame.visibleCells?.[this.perspective] ?? [])
    context.fillStyle = 'rgba(1,7,8,.22)'
    for (let row = 0; row < 20; row++) {
      for (let col = 0; col < 10; col++) {
        if (!visible.has(`${col},${row}`)) context.fillRect(col * cellW, this.screenRow(row) * cellH, cellW, cellH)
      }
    }
  }

  private drawOrders(context: CanvasRenderingContext2D, cellW: number, cellH: number): void {
    const recent = timelineWindow(this.recording?.events ?? [], this.currentSeconds - 8, this.currentSeconds).filter(event => (
      (event.type === 'command' || event.type === 'movement-start' || event.type === 'artillery-fire')
      && event.seconds <= this.currentSeconds
      && event.seconds >= this.currentSeconds - 8
      && event.from && event.to
      && this.isEventVisible(event)
    ))
    for (const event of recent) {
      const fromX = (event.from!.col + .5) * cellW
      const fromY = (this.screenRow(event.from!.row) + .5) * cellH
      const toX = (event.to!.col + .5) * cellW
      const toY = (this.screenRow(event.to!.row) + .5) * cellH
      const color = event.side === 'red' ? '#e49380' : '#72d7f1'
      context.save()
      context.strokeStyle = color
      context.fillStyle = color
      context.globalAlpha = Math.max(.28, 1 - (this.currentSeconds - event.seconds) / 10)
      context.lineWidth = event.type === 'artillery-fire' ? 2.5 : 2
      context.setLineDash(event.type === 'command' ? [7, 5] : [])
      context.beginPath(); context.moveTo(fromX, fromY); context.lineTo(toX, toY); context.stroke()
      const angle = Math.atan2(toY - fromY, toX - fromX)
      context.beginPath()
      context.moveTo(toX, toY)
      context.lineTo(toX - 10 * Math.cos(angle - .45), toY - 10 * Math.sin(angle - .45))
      context.lineTo(toX - 10 * Math.cos(angle + .45), toY - 10 * Math.sin(angle + .45))
      context.closePath(); context.fill()
      context.restore()
    }
  }

  private drawForce(context: CanvasRenderingContext2D, force: ReplayForce, cellW: number, cellH: number): void {
    const color = force.side === 'blue' ? '#67cdef' : '#d78373'
    const x = (force.x + .5) * cellW
    const y = (this.screenRow(force.y) + .5) * cellH
    const multiplier = this.viewMode === 'full' ? 1.08 : 1
    const size = (force.kind === 'base' ? 42 : force.kind === 'outpost' ? 38 : 34) * multiplier
    context.fillStyle = 'rgba(4,13,14,.86)'
    context.strokeStyle = color
    context.lineWidth = force.kind === 'base' ? 3 : 2
    context.beginPath()
    if (force.kind === 'column') context.arc(x, y, size / 2, 0, Math.PI * 2)
    else context.rect(x - size / 2, y - size / 2, size, size)
    context.fill(); context.stroke()
    context.fillStyle = '#f1f4ef'
    context.font = `800 ${this.viewMode === 'full' ? 24 : 23}px Arial`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(String(Math.max(1, Math.round(force.troops))), x, y + .5)
  }

  private drawArtillery(context: CanvasRenderingContext2D, art: ReplayArtillery, cellW: number, cellH: number): void {
    const x = (art.x + .5) * cellW
    const y = (this.screenRow(art.y) + .5) * cellH
    const color = art.side === 'blue' ? '#67cdef' : '#d78373'
    const radius = this.viewMode === 'full' ? 22 : 20
    context.strokeStyle = color
    context.lineWidth = 3
    context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.stroke()
    context.beginPath(); context.moveTo(x - radius - 6, y); context.lineTo(x + radius + 6, y); context.moveTo(x, y - radius - 6); context.lineTo(x, y + radius + 6); context.stroke()
    if (art.hp <= 0) {
      context.strokeStyle = '#f1f4ef'
      context.beginPath(); context.moveTo(x - 12, y - 12); context.lineTo(x + 12, y + 12); context.moveTo(x + 12, y - 12); context.lineTo(x - 12, y + 12); context.stroke()
    }
  }

  private drawProjectile(context: CanvasRenderingContext2D, projectile: ReplayProjectile, cellW: number, cellH: number): void {
    const x = (projectile.x + .5) * cellW
    const y = (this.screenRow(projectile.y) + .5) * cellH
    context.save()
    context.fillStyle = projectile.side === 'blue' ? '#c1f1ff' : '#ffd0c6'
    context.shadowBlur = 9
    context.shadowColor = context.fillStyle
    context.beginPath(); context.arc(x, y, this.viewMode === 'full' ? 4 : 3, 0, Math.PI * 2); context.fill()
    context.restore()
  }

  private updateControls(): void {
    // A manual seek can cross a recorded snapshot inside the usual 100 ms UI tick.
    this.timeline?.setTime(this.currentSeconds)
    const at=Math.floor(this.currentSeconds*10)
    if(this.controlsAt===at&&this.controlsPlaying===this.playing)return
    this.controlsAt=at;this.controlsPlaying=this.playing
    const range = document.getElementById('replay-range') as HTMLInputElement | null
    if (range) range.value = String(this.currentSeconds)
    const current = document.getElementById('replay-current')
    if (current) current.textContent = formatDuration(this.currentSeconds)
    const toggle = document.getElementById('replay-toggle')
    if (toggle) toggle.textContent = this.playing ? 'Ⅱ Пауза' : '▶ Старт'
    const active = this.activeEvent()
    const activeElement = document.getElementById('replay-active-event')
    if (activeElement) activeElement.textContent = active
      ? `${formatDuration(active.seconds)} · ${active.side ? SIDE_LABEL[active.side] : 'Система'} · ${eventLabel(active)}`
      : 'Начало записи'
    if (this.highlightedEvent?.dataset.eventId !== active?.id) {
      this.highlightedEvent?.classList.remove('active')
      this.highlightedEvent = active ? document.querySelector<HTMLElement>(`[data-event-id="${CSS.escape(active.id)}"]`) : null
      this.highlightedEvent?.classList.add('active')
    }
    document.querySelectorAll<HTMLElement>('[data-insight-seconds]').forEach(item => {
      const seconds = Number(item.dataset.insightSeconds)
      item.classList.toggle('active', Number.isFinite(seconds) && Math.abs(seconds - this.currentSeconds) < .06)
    })
  }

  private activeEvent(): ReplayEvent | undefined {
    const events = this.recording?.events ?? []
    if (events.length === 0) return undefined
    let low = 0
    let high = events.length - 1
    let index = -1
    while (low <= high) {
      const middle = Math.floor((low + high) / 2)
      if (events[middle].seconds <= this.currentSeconds) {
        index = middle
        low = middle + 1
      } else high = middle - 1
    }
    for (; index >= 0; index--) {
      if (this.isEventVisible(events[index])) return events[index]
    }
    return undefined
  }

  unmount(): void {
    releaseBattlefieldLayers()
    this.abort?.abort()
    this.timeline?.destroy()
    this.timeline = null
    this.abort = null
    this.recording = null
    this.recordData = null
    this.canvas = null
    this.terrainCache=null;this.terrainKey='';this.visibleSource=undefined;this.visibleSet.clear();this.controlsAt=-1
    this.image = null
    this.playing = false
    this.currentSeconds = 0
    document.body.classList.remove('scene-replay', 'replay-fullscreen')
    hideCommandScreen()
  }
}
