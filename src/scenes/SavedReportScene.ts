import { onAuthStateChanged } from 'firebase/auth'
import type { Scene, SceneCtx } from '../engine/scene'
import { auth } from '../firebase/config'
import { getMapDefinition, isMapId } from '../core/maps/catalog'
import { readStaffReport } from '../game/brigade/report-access'
import { readEnemyReport } from '../game/enemy/reports'
import { saveStaffReport, type StaffReport } from '../game/brigade/reports'
import { loadBrigadeArchive } from '../game/brigade/archive'
import { brigadeApi } from '../game/brigade/network'
import { loadCloudBrigadeReplay, brigadeReplayEpisodeAvailable, type CloudBrigadeReplayPage } from '../game/brigade/cloud-replay'
import type { BrigadeRecording } from '../game/brigade/debrief'
import type { EnemyBattleReport } from '../game/enemy/battle-report'
import { resolveSavedReport, savedReportRequest, savedReportText, savedReportTimestamp, savedReportTitle, SavedReportRequestError, type SavedReportRequest } from '../game/savedReportNavigation'
import { battlePhasesHtml, playerReportEpisodes } from '../ui/battleReport'
import { doctrineEnemyHtml, doctrineLessonHtml, doctrineReviewHtml, doctrineStart, doctrineVerdictHtml, readableDoctrine } from '../ui/doctrineReview'
import { mountBattleTimeline, type BattleTimelineHandle } from '../ui/battleTimeline'
import { fillReportAiLessons } from '../ui/aiLessonsSlot'
import { openInstitutionMessenger } from '../ui/institutionMessenger'
import { openBrigadeDebrief } from '../ui/brigadeDebrief'
import { mountStrengthChart, type StrengthChartHandle } from '../ui/strengthChart'
import { commandHeader, escapeHtml as esc, formatBattleDate, formatDuration, hideCommandScreen, showCommandScreen, navigateCommandTab } from '../ui/commandUi'
import '../ui/savedReport.css'

export class SavedReportScene implements Scene {
  private abort: AbortController | null = null
  private stopAuth: (() => void) | null = null
  private chart: StrengthChartHandle | BattleTimelineHandle | null = null
  private closeOverlay: (() => void) | null = null
  private ctx: SceneCtx | null = null
  private request: SavedReportRequest | null = null
  private generation = 0

  async mount(ctx: SceneCtx, data: unknown): Promise<void> {
    this.abort = new AbortController()
    this.ctx = ctx
    this.request = savedReportRequest(data)
    const activation = this.abort
    ctx.app.resizeViewport(540, 960)
    ctx.app.showDom()
    document.body.classList.add('scene-saved-report')
    this.stopAuth = onAuthStateChanged(auth, user => {
      if (this.abort !== activation || activation.signal.aborted) return
      if (this.request && user?.uid !== this.request.ownerUid) {
        this.generation++
        this.closeOverlay?.()
        this.closeOverlay = null
        this.showFailure('Аккаунт изменился. Откройте сообщение с отчётом в своём аккаунте.', false)
      }
    })
    await this.load()
  }

  private active(generation: number): boolean {
    return !!this.abort && !this.abort.signal.aborted && this.generation === generation
  }

  private ownerActive(generation: number): boolean {
    return this.active(generation) && !!this.request && auth.currentUser?.uid === this.request.ownerUid
  }

  private show(content: string): HTMLElement {
    this.chart?.destroy()
    this.chart = null
    const shell = showCommandScreen(`${commandHeader('КОМБАТ', 'БОЕВОЙ ОТЧЁТ')}${content}`, 'battles', tab => {
      void navigateCommandTab(this.ctx?.manager,tab)
    })
    shell.querySelector('[data-report-leave]')?.addEventListener('click', () => void this.ctx?.manager.goTo('lobby'), { signal: this.abort!.signal })
    return shell
  }

  private showFailure(message: string, retry = true): void {
    const shell = this.show(`<h1 class="command-title compact">Отчёт пока недоступен</h1>
      <section class="command-card saved-report-state" role="alert"><p>${esc(message)}</p>
      <div class="saved-report-actions">${retry ? '<button class="command-button" type="button" data-report-retry>Повторить загрузку</button>' : ''}
      <button class="command-button quiet" type="button" data-report-leave>В лобби</button></div></section>`)
    shell.querySelector('[data-report-retry]')?.addEventListener('click', () => void this.load(), { signal: this.abort!.signal })
  }

  private async load(): Promise<void> {
    const generation = ++this.generation
    const request = this.request
    if (!request) { this.showFailure('В сообщении не сохранилась ссылка на конкретный бой. Откройте его в разделе «Бои».', false); return }
    if (!this.ownerActive(generation)) { this.showFailure('Этот отчёт нужно открыть из сообщения в своём аккаунте.', false); return }
    this.show(`<h1 class="command-title compact">Разбор боя</h1><section class="command-card saved-report-state" role="status"><p>Открываем сохранённый отчёт…</p><button class="command-button quiet" type="button" data-report-leave>В лобби</button></section>`)
    try {
      const report = await resolveSavedReport(request, {
        currentOwner: () => auth.currentUser?.uid,
        isActive: () => this.active(generation),
        reports: readStaffReport,
        enemyReports: id => readEnemyReport('battalion', id),
      })
      if (!this.ownerActive(generation)) return
      this.renderReport(report, generation)
    } catch (error) {
      if (!this.active(generation)) return
      const status = (error as { status?: number } | null)?.status
      if (error instanceof SavedReportRequestError && error.reason === 'stale') return
      if (status === 401 || (error instanceof SavedReportRequestError && error.reason === 'owner')) {
        this.showFailure('Аккаунт изменился. Откройте сообщение с отчётом в своём аккаунте.', false)
      } else {
        this.showFailure(status === 404
          ? 'Сохранённый отчёт этого боя сейчас не найден. Повторите загрузку или выберите бой в реестре.'
          : 'Не удалось получить сохранённый отчёт. Проверьте соединение и повторите загрузку.')
      }
    }
  }

  private renderReport(report: StaffReport, generation: number): void {
    const battalion = report.count === 1 ? report as Partial<EnemyBattleReport> : null
    const battle = battalion?.battle
    const tactical = battalion?.tactical
    const mapNames = [...new Set((battle ? [battle.mapId] : report.mapIds ?? [])
      .filter(isMapId).map(id => getMapDefinition(id).name))]
    const text = (value: string | undefined) => esc(savedReportText(value, report))
    const timestamp = savedReportTimestamp(report)
    const episodes = tactical ? playerReportEpisodes(tactical) : []
    const points = [...(report.turningPoints ?? [])].sort((a, b) => b.weight - a.weight).slice(0, 4).sort((a, b) => a.seconds - b.seconds)
    const recommendations = [...new Set(tactical?.recommendations ?? [
      ...(report.brigadeRecommendations ?? []).map(value => `Комбригу: ${value}`),
      ...(report.battalionRecommendations ?? []).map(value => `Комбатам: ${value}`),
    ])].slice(0, 3)
    const outcome = battle ? ({ victory: 'Победа', defeat: 'Поражение', draw: 'Ничья', abandoned: 'Бой прекращён' }[battle.outcome] ?? '')
      : /поражение/iu.test(report.title) ? 'Поражение' : /победа/iu.test(report.title) ? 'Победа' : ''
    const review = readableDoctrine(tactical?.doctrine)
    const mode = report.count === 1 ? (battle?.mode === 'training' ? 'Учебный бой комбата' : 'Бой комбата') : `Бой комбрига · ${report.count} районов`
    const shell = this.show(`<header class="saved-report-heading${review ? " saved-report-v3" : ""}">
      <p class="saved-report-eyebrow">${esc(mode)}${outcome ? ` · <strong>${esc(outcome)}</strong>` : ''}</p>
      <h1 class="command-title compact">${text(savedReportTitle(report, mapNames))}</h1>
      <p class="saved-report-date">${timestamp === null ? 'Дата боя не сохранилась' : esc(formatBattleDate(timestamp))} · ${formatDuration(report.durationSeconds)}</p>
      ${mapNames.length > 2 ? `<details class="saved-report-areas"><summary>Районы этого боя</summary><p>${mapNames.map(esc).join(' · ')}</p></details>` : ''}
    </header>
    ${review ? `<section data-i18n-system data-i18n-report class="report-hero saved-report-verdict">${doctrineVerdictHtml(review, { side: report.side })}${doctrineEnemyHtml(review)}</section>
    <section class="battle-panel saved-report-panel" aria-label="Ход боя"><div class="bp-head"><p class="report-kicker">Ход боя</p></div><div data-report-strength></div></section>` : `<section class="command-card saved-report-summary"><h2>Итог боя</h2>
      <p class="saved-report-conclusion">${text(tactical?.conclusion || report.conclusion || 'В отчёте сохранился исход, но причинный разбор недоступен.')}</p>
      ${tactical?.summary ? `<p>${text(tactical.summary)}</p>` : ''}
      <div data-report-strength></div>
    </section>`}
    <section class="command-card saved-report-controls"><div class="saved-report-actions">
      <button class="command-button" type="button" data-report-discuss>Разбор боя</button>
      <button class="command-button quiet" type="button" data-report-replay hidden>Смотреть повтор</button>
      <button class="command-button quiet" type="button" data-report-leave>В лобби</button>
    </div>${this.request?.replaySeconds!==undefined?`<p class="result-note">Эпизод: ${formatDuration(this.request.replaySeconds)}${this.request.replaySector!==undefined?` · РО ${String(this.request.replaySector+1+(9-report.count)/2).padStart(2,'0')}`:''}</p>`:''}<p class="result-note" data-report-action-status role="status"></p>
    <p class="result-note" data-report-replay-status>${report.count === 1 ? (battle?.replayAvailable ? 'Повтор доступен в архиве боя.' : 'Повтор этого боя недоступен. Сохранённый отчёт можно обсудить с Генштабом.') : 'Проверяем наличие повтора на этом устройстве…'}</p></section>
    ${doctrineReviewHtml(review, 'saved-report-review', { side: report.side, phases: tactical?.phases, duration: report.durationSeconds })}
    ${doctrineLessonHtml(review)}
    <details class="command-card saved-report-details"><summary>Ход боя, ключевые моменты и численность</summary>
    ${review && tactical?.conclusion ? `<p class="saved-report-conclusion">${text(tactical.conclusion)}</p>` : ''}
    ${battlePhasesHtml(tactical?.phases, 2, 'saved-report-phases')}
    ${episodes.length ? `<section class="saved-report-moments"><h2>Что изменило ход боя</h2>${episodes.map(episode => `<article class="saved-report-moment">
      <time>${formatDuration(episode.seconds)}</time><h3>${text(episode.title)}</h3><p>${text(episode.assessment || episode.consequence)}</p>
      <details><summary>Решение и последствия</summary><p>${text(episode.decision)}</p>${episode.assessment ? `<p>${text(episode.consequence)}</p>` : ''}</details>
    </article>`).join('')}</section>` : points.length ? `<section class="saved-report-moments"><h2>Что изменило ход боя</h2>${points.map(point => `<article class="saved-report-moment">
      <time>${formatDuration(point.seconds)} · РО ${String(point.sector + 1 + (9 - report.count) / 2).padStart(2, '0')}</time><h3>${text(point.significance)}</h3><p>${text(point.consequence)}</p>
      <details><summary>Обстановка и решение</summary><p>${text(point.situation)}</p><p>${text(point.decision)}</p></details>
    </article>`).join('')}</section>` : ''}
    ${recommendations.length ? `<section class="saved-report-next"><h2>В следующем бою</h2><ol>${recommendations.map(value => `<li>${text(value)}</li>`).join('')}</ol></section>` : ''}
    </details>`)
    const graph = shell.querySelector<HTMLElement>('[data-report-strength]')!
    // Doctrinal links open the replay at the point; without a replay they stay inactive.
    const canReplay = !!battle?.replayAvailable && battle.id === report.id
    const openAt = (index: number) => {
      const f = review?.findings[index]
      if (f && canReplay && this.ownerActive(generation)) void this.ctx?.manager.goTo('replay', { record: battle!, startSeconds: doctrineStart(f), doctrineFocus: { rule: f.rule, side: f.side } })
    }
    const showCard = (index: number) => {
      shell.querySelectorAll('.moment.active').forEach(item => item.classList.remove('active'))
      const card = shell.querySelector<HTMLElement>(`#doctrine-point-${index}`)
      if (card?.closest('details:not([open])')) card.closest('details')!.open = true
      card?.classList.add('active')
      card?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      ;(this.chart as BattleTimelineHandle | null)?.setFocus?.(index)
    }
    if (review) this.chart = mountBattleTimeline(graph, { side: report.side, duration: report.durationSeconds, timeline: report.strengthTimeline, phases: tactical?.phases, findings: review.findings,
      onFocus: index => canReplay ? openAt(index) : showCard(index) })
    else if (report.strengthTimeline) this.chart = mountStrengthChart(graph, report.strengthTimeline, { side: report.side })
    else graph.innerHTML = '<p class="result-note">Замеры численности в этом отчёте не сохранились.</p>'
    shell.querySelector('[data-report-discuss]')!.addEventListener('click', () => void this.discuss(report, shell, generation), { signal: this.abort!.signal })
    const replayButton = shell.querySelector<HTMLButtonElement>('[data-report-replay]')!
    // «Выводы ИИ-комбата» (lessonRules:1) from this device's lesson memory, if the report has the slot.
    if (battle) fillReportAiLessons(shell, battle)
    shell.querySelectorAll<HTMLButtonElement>('[data-doctrine-focus]').forEach(link => {
      const index = Number(link.dataset.doctrineFocus)
      link.disabled = !canReplay || !review?.findings[index]
      link.addEventListener('click', () => openAt(index), { signal: this.abort!.signal })
    })
    shell.querySelectorAll<HTMLButtonElement>('[data-moment-link]').forEach(link => {
      link.addEventListener('click', () => showCard(Number(link.dataset.momentLink)), { signal: this.abort!.signal })
    })
    if (canReplay) {
      replayButton.hidden = false
      replayButton.addEventListener('click', () => {
        if (this.ownerActive(generation)) void this.ctx?.manager.goTo('replay', { record: battle, startSeconds: this.request?.replaySeconds })
      }, { signal: this.abort!.signal })
      if(this.request?.replaySeconds!==undefined)replayButton.click()
    } else if (report.count > 1) {
      // The local recording is optional. It must never prevent the saved cloud
      // report above from being read, or stand in for another report's replay.
      void this.prepareBrigadeReplay(report, shell, generation)
    }
  }

  private async prepareBrigadeReplay(report: StaffReport, shell: HTMLElement, generation: number): Promise<void> {
    const request = this.request!
    const status = shell.querySelector<HTMLElement>('[data-report-replay-status]')!
    const button = shell.querySelector<HTMLButtonElement>('[data-report-replay]')!
    let recording:BrigadeRecording|undefined
    let recordingNotice:string|undefined
    let cloudLoaded=false
    try {
      const entry = await loadBrigadeArchive(request.ownerUid, report.id)
      if (!this.ownerActive(generation)) return
      if (entry?.ownerId === request.ownerUid && entry.id === report.id && entry.recording.archiveId===report.id && entry.recording.frames.length) {
        if(request.replaySeconds===undefined||brigadeReplayEpisodeAvailable(entry.recording,request.replaySeconds,request.replaySector))recording=entry.recording
        // An old local tape repairs its missing cloud header on demand. The
        // upload yields between hash batches and retains the original archive.
        void import('../game/tactics/replay-upload').then(({uploadTacticalReplay})=>{
          if(this.ownerActive(generation))return uploadTacticalReplay(entry.recording,request.ownerUid,()=>this.ownerActive(generation))
          return undefined
        }).catch(()=>{})
      }
    } catch { /* A device archive failure must not hide a valid cloud tape. */ }
    if(!this.ownerActive(generation))return
    status.textContent=recording?'Повтор сохранён на этом устройстве.':'Повтор можно загрузить из облачного архива.'
    button.textContent=recording?'Открыть разбор и повтор':'Загрузить повтор'
    button.hidden=false
    const open=async()=>{
      if(!this.ownerActive(generation)||button.disabled)return
      button.disabled=true
      try{
        if(!recording){
          const loaded=await loadCloudBrigadeReplay(request.ownerUid,report.id,{
            currentOwner:()=>auth.currentUser?.uid,isActive:()=>this.active(generation),
            read:selection=>brigadeApi<CloudBrigadeReplayPage>('tactics',selection,20000,undefined,this.abort!.signal),
            onProgress:(loaded,total)=>{if(this.ownerActive(generation))status.textContent=`Загружаем повтор: ${Math.round(loaded/total*100)}%`},
          })
          recording=loaded.recording
          cloudLoaded=true
          if(!loaded.complete)recordingNotice='Неполная запись: часть кадров или событий отсутствует. Причины и приказы можно подтверждать только в сохранившихся фрагментах.'
          if(!this.ownerActive(generation))return
          status.textContent=loaded.complete?'Повтор загружен из облачного архива.':'Загружена неполная исходная запись. Границы и пропуски сохранены в разборе.'
        }
        if(!this.ownerActive(generation))return
        if(request.replaySeconds!==undefined&&!brigadeReplayEpisodeAvailable(recording,request.replaySeconds,request.replaySector)){
          recordingNotice='Указанный эпизод не попал в сохранившуюся часть повтора. Доступен разбор исходной записи с её пропусками.'
          status.textContent=recordingNotice
          this.closeOverlay?.()
          this.closeOverlay=openBrigadeDebrief(recording,report.side,{exitLabel:'К отчёту',recordingNotice,archiveStatus:cloudLoaded?'Запись загружена из облачного архива.':undefined,onClose:()=>{this.closeOverlay=null}})
          return
        }
        this.closeOverlay?.()
        this.closeOverlay = openBrigadeDebrief(recording, report.side, { exitLabel: 'К отчёту', recordingNotice,archiveStatus:cloudLoaded?'Запись загружена из облачного архива.':undefined,startSeconds:request.replaySeconds,startSector:request.replaySector,onClose: () => { this.closeOverlay = null } })
      }catch(error){if(this.ownerActive(generation))status.textContent=error instanceof Error?error.message:'Не удалось загрузить повтор. Проверьте соединение и повторите.'}
      finally{if(this.ownerActive(generation))button.disabled=false}
    }
    button.addEventListener('click',()=>void open(),{signal:this.abort!.signal})
    if(request.replaySeconds!==undefined)void open()
  }

  private async discuss(report: StaffReport, shell: HTMLElement, generation: number): Promise<void> {
    if (!this.ownerActive(generation)) return
    const button = shell.querySelector<HTMLButtonElement>('[data-report-discuss]')!
    const status = shell.querySelector<HTMLElement>('[data-report-action-status]')!
    button.disabled = true
    status.textContent = 'Прикрепляем этот бой к разговору…'
    try {
      // Genstaff uses the reports collection. Preserve this exact report when
      // its original link came from the training opponent's collection.
      if (this.request!.reportSource === 'enemy-reports') await saveStaffReport(report)
      if (!this.ownerActive(generation)) return
      this.closeOverlay?.()
      this.closeOverlay = openInstitutionMessenger('academy', { report, section: 'review', onClose: () => { this.closeOverlay = null } })
      status.textContent = ''
    } catch {
      if (this.ownerActive(generation)) status.textContent = 'Не удалось прикрепить бой к разговору. Отчёт остаётся доступен; повторите попытку.'
    } finally {
      if (this.ownerActive(generation)) button.disabled = false
    }
  }

  unmount(): void {
    this.generation++
    this.abort?.abort()
    this.abort = null
    this.stopAuth?.()
    this.stopAuth = null
    this.chart?.destroy()
    this.chart = null
    this.closeOverlay?.()
    this.closeOverlay = null
    this.ctx = null
    this.request = null
    document.body.classList.remove('scene-saved-report')
    hideCommandScreen()
  }
}
