import type { Scene, SceneCtx } from '../engine/scene'
import type { RoomResult, SceneBattleRegistryData, SceneEndData, SceneReplayData } from '../types'
import { getMapDefinition } from '@core/maps/catalog'
import { getRankProgress, rankTargetLabel } from '@core/ranks'
import {
  commandHeader,
  escapeHtml,
  formatDuration,
  hideCommandScreen,
  pluralRu,
  showCommandScreen,
} from '../ui/commandUi'
import { REPLAY_READY_EVENT, replayReadyEventMatches } from '../game/replayReady'
import { onRoomResult } from '../firebase/rooms'
import { queueBattleRecord, recordBattle } from '../firebase/battles'
import type { Unsubscribe } from 'firebase/database'
import { artillerySummaryHtml } from '../ui/artilleryHud'
import { auth } from '../firebase/config'
import { pendingReport,REPORT_DELIVERY_EVENT } from '../game/reportDelivery'
import { advanceBattleVerdict, readBattleVerdicts, submitBattleVerdict, verdictNote, verdictPending } from '../game/battleVerdicts'

export class EndScene implements Scene {
  private abort: AbortController | null = null
  private replayResultUnsub: Unsubscribe | null = null

  mount(ctx: SceneCtx, data: unknown): void {
    this.abort = new AbortController()
    const signal = this.abort.signal
    const d = data as SceneEndData

    ctx.app.resizeViewport(540, 960)
    ctx.app.showDom()
    document.body.classList.add('scene-end')

    const isDraw = d.winner === 'draw'
    const isWinner = !isDraw && d.winner === d.mySide
    const isTraining = d.mode === 'training' || d.record?.mode === 'training'
    const isAbandoned = d.reason === 'abandoned'
    const map = getMapDefinition(d.summary.mapId)
    const ownLosses = d.record?.ownLosses ?? Math.round(
      d.mySide === 'blue' ? d.summary.blueLosses : d.summary.redLosses,
    )
    const enemyLosses = d.record?.enemyLosses ?? Math.round(
      d.mySide === 'blue' ? d.summary.redLosses : d.summary.blueLosses,
    )
    const opponent = d.record?.opponentName
      || (d.mySide === 'blue' ? d.summary.redNickname : d.summary.blueNickname)
      || 'Тренажёр'
    const rank = getRankProgress(d.profileVictories)
    const previousRank = getRankProgress(d.previousVictories)
    const resultText = isAbandoned && isTraining ? 'Прервано' : isDraw ? 'Ничья' : isWinner ? 'Победа' : 'Поражение'
    const resultClass = isDraw ? 'draw' : isWinner ? '' : 'defeat'
    const replayAvailable = !!d.record?.replayAvailable
    const registryData = {
      mode: isTraining ? 'training' : 'online',
    } satisfies SceneBattleRegistryData

    const shell = showCommandScreen(`
      ${commandHeader('КОМБАТ', isTraining ? 'УЧЕБНЫЙ ЖУРНАЛ' : 'ЛИЧНОЕ ДЕЛО')}
      <div class="command-online">${isTraining ? 'Тренажёр' : 'В сети'}</div>
      <div class="result-kicker">${isTraining ? 'Учебная сессия завершена' : 'Бой завершён'}</div>
      <h1 class="command-title result ${resultClass}">${resultText}</h1>
      <div class="result-meta">${escapeHtml(map.shortName)} · ${formatDuration(d.summary.durationSeconds)} · ${escapeHtml(opponent)}</div>
      <p id="end-verdict" class="result-note" role="status" hidden></p>

      <section class="command-card result-loss-card">
        <div class="responsibility">
          <div class="own"><strong>${Math.max(0, ownLosses)}</strong><span>Погибло своих</span></div>
          <div><strong>${Math.max(0, enemyLosses)}</strong><span>Убито противников</span></div>
        </div>
        <div class="price-line">Цена этого боя — ${Math.max(0, ownLosses)} ${pluralRu(ownLosses, 'жизнь', 'жизни', 'жизней')}</div>
      </section>
      <div id="end-artillery">${artillerySummaryHtml(d.record?.artillery ?? d.summary.artillery?.[d.mySide])}</div>
      <p id="end-report-delivery" class="result-note" role="status" hidden></p>

      ${isTraining ? '' : d.recordSaved ? `<section class="command-card career-card" style="margin-top:12px">
        <div class="career-head">
          <span>Карьера</span>
          <span>${d.previousVictories} → ${d.profileVictories} побед</span>
        </div>
        <div class="career-foot">${rank.next ? `До ${rankTargetLabel(rank.next)} — ${rank.remaining} побед` : 'Высшее звание достигнуто'}</div>
        <div class="career-track"><div class="career-fill" style="width:${Math.round(rank.progress * 100)}%"></div></div>
        ${previousRank.current.title !== rank.current.title ? `<div class="career-foot" style="color:var(--command-cyan)">Новое звание: ${escapeHtml(rank.current.title)}</div>` : ''}
      </section>` : `<section class="command-card replay-status" style="margin-top:12px;padding:16px">Карьерный итог обновится после синхронизации результата.</section>`}

      <div class="replay-preview">
        <img src="${escapeHtml(map.backgroundUrl)}" alt="Повтор боя без тумана войны">
        <button id="end-replay-play" class="replay-play" type="button" ${replayAvailable ? '' : 'disabled'}>▶</button>
        <div class="replay-preview-label">${replayAvailable ? 'Интерактивный повтор без тумана войны' : 'Запись сохраняется'}</div>
      </div>

      <div class="result-actions">
        <button id="end-review" class="command-button primary" type="button" ${replayAvailable ? '' : 'disabled'}>Разобрать бой</button>
        <button id="end-lobby" class="command-button" type="button">Вернуться в лобби</button>
      </div>
      <section class="command-card" style="margin-top:12px;padding:12px 14px">
        <p id="end-quota-label" style="margin:0;line-height:1.4" role="status">Тестирование · повторы и разборы без ограничений, Premium не требуется.</p>
      </section>
      <p class="result-note">${isTraining
        ? `${d.recordSaved ? 'Учебная сессия сохранена' : 'Учебная запись ожидает синхронизации'}. Карьерная статистика не изменена.`
        : d.recordSaved ? 'Бой сохранён в личном деле' : 'Результат сохранён на устройстве и будет синхронизирован при восстановлении связи'}</p>
    `, 'battles', tab => {
      if (tab === 'lobby') void ctx.manager.goTo('lobby')
      if (tab === 'championship') void ctx.manager.goTo('academy',{section:'championship'})
      if (tab === 'campaign') void ctx.manager.goTo('campaign')
      if (tab === 'battles') void ctx.manager.goTo('battles', registryData)
      if (tab === 'profile') void ctx.manager.goTo('profile')
    })

    const reportDelivery = shell.querySelector<HTMLElement>('#end-report-delivery')!
    const updateReportDelivery = (event?:Event) => {
      const detail=(event as CustomEvent<{owner:string;id:string;pending:boolean;error?:string;queued?:boolean}>|undefined)?.detail
      const owner=auth.currentUser?.uid,id=d.record?.id
      if(!owner||!id||detail&&(detail.owner!==owner||detail.id!==id))return
      const pending=detail?.pending??!!pendingReport(owner,isTraining?'enemy-reports':'reports',id)
      reportDelivery.hidden=!pending
      reportDelivery.textContent=pending?(detail?.queued===false?(detail.error??'Отчёт отправляется на сервер…'):(detail?.error?'Не удалось отправить отчёт. ':'')+'Отчёт сохранён на устройстве и ожидает синхронизации. Служба проверит его после отправки.') : ''
    }
    updateReportDelivery()
    window.addEventListener(REPORT_DELIVERY_EVENT,updateReportDelivery,{signal})
    const openReplay = () => {
      if (d.record?.replayAvailable) {
        void ctx.manager.goTo('replay', { record: d.record } satisfies SceneReplayData)
      }
    }
    shell.querySelector<HTMLButtonElement>('#end-review')!.addEventListener('click', openReplay, { signal })
    shell.querySelector<HTMLButtonElement>('#end-replay-play')!.addEventListener('click', openReplay, { signal })
    const applyCanonicalResult = (canonicalResult?: RoomResult, forceReplayReady = false) => {
      if (!d.record) return
      const alreadyReady = d.record.replayAvailable
      const canonicalSummary = canonicalResult?.summary
      if (canonicalSummary) {
        d.winner = canonicalResult.winner
        d.reason = canonicalResult.reason
        d.summary = canonicalSummary
        d.record = {
          ...d.record,
          opponentName: d.mySide === 'blue' ? canonicalSummary.redNickname : canonicalSummary.blueNickname,
          mapId: canonicalSummary.mapId,
          outcome: canonicalResult.winner === 'draw'
            ? 'draw'
            : canonicalResult.winner === d.mySide ? 'victory' : 'defeat',
          reason: canonicalResult.reason,
          ownLosses: Math.max(0, Math.round(d.mySide === 'blue' ? canonicalSummary.blueLosses : canonicalSummary.redLosses)),
          enemyLosses: Math.max(0, Math.round(d.mySide === 'blue' ? canonicalSummary.redLosses : canonicalSummary.blueLosses)),
          durationSeconds: canonicalSummary.durationSeconds,
          finishedAt: canonicalResult.finishedAt,
          replayAvailable: d.record.replayAvailable || canonicalSummary.replayAvailable,
          replayRevision: 2,
          artillery: canonicalSummary.artillery?.[d.mySide] ?? d.record.artillery,
        }
      }
      if (forceReplayReady) d.record.replayAvailable = true
      const ready = d.record.replayAvailable
      shell.querySelector<HTMLButtonElement>('#end-review')!.disabled = !ready
      shell.querySelector<HTMLButtonElement>('#end-replay-play')!.disabled = !ready
      shell.querySelector<HTMLElement>('.replay-preview-label')!.textContent = ready
        ? 'Интерактивный повтор без тумана войны'
        : 'Запись сохраняется'
      if (canonicalSummary) {
        const latestDraw = canonicalResult.winner === 'draw'
        const latestWinner = !latestDraw && canonicalResult.winner === d.mySide
        const latestAbandoned = canonicalResult.reason === 'abandoned'
        const title = shell.querySelector<HTMLElement>('.command-title.result')
        if (title) {
          title.textContent = latestAbandoned && isTraining
            ? 'Прервано'
            : latestDraw ? 'Ничья' : latestWinner ? 'Победа' : 'Поражение'
          title.classList.toggle('draw', latestDraw)
          title.classList.toggle('defeat', !latestDraw && !latestWinner)
        }
        const meta = shell.querySelector<HTMLElement>('.result-meta')
        if (meta) meta.textContent = `${getMapDefinition(d.record.mapId).shortName} · ${formatDuration(d.record.durationSeconds)} · ${d.record.opponentName}`
        const own = shell.querySelector<HTMLElement>('.responsibility .own strong')
        const enemy = shell.querySelector<HTMLElement>('.responsibility > div:not(.own) strong')
        const price = shell.querySelector<HTMLElement>('.price-line')
        if (own) own.textContent = String(d.record.ownLosses)
        if (enemy) enemy.textContent = String(d.record.enemyLosses)
        if (price) price.textContent = `Цена этого боя — ${d.record.ownLosses} ${pluralRu(d.record.ownLosses, 'жизнь', 'жизни', 'жизней')}`
        shell.querySelector<HTMLElement>('#end-artillery')!.innerHTML = artillerySummaryHtml(d.record.artillery)
      }
      if (!isTraining && (!alreadyReady || !!canonicalSummary || forceReplayReady)) {
        void recordBattle(d.record, undefined, { authoritative: canonicalSummary?.authoritative === true }).catch(error => {
          console.error('[EndScene] Failed to refresh replay availability', error)
          if (d.record) queueBattleRecord(d.record, undefined, canonicalSummary?.authoritative === true)
        })
      }
    }
    window.addEventListener(REPLAY_READY_EVENT, event => {
      if (!d.record || !replayReadyEventMatches(event, d.record.id, isTraining ? 'training' : 'online')) return
      applyCanonicalResult(undefined, true)
    }, { signal })
    if (!isTraining && d.record) {
      this.replayResultUnsub = onRoomResult(d.roomCode, result => {
        if (result?.summary && (result.summary.authoritative || result.summary.replayAvailable)) {
          applyCanonicalResult(result)
        }
      })
    }
    shell.querySelector<HTMLButtonElement>('#end-lobby')!.addEventListener('click', () => {
      void ctx.manager.goTo('lobby')
    }, { signal })
    if (!isTraining && d.roomCode) void this.followVerdict(d.roomCode, shell.querySelector<HTMLElement>('#end-verdict')!, signal)
  }

  /** ТЗ: the result is shown at once and marked preliminary until the server re-simulation confirms it. */
  private async followVerdict(code: string, note: HTMLElement, signal: AbortSignal): Promise<void> {
    const wait = (ms: number) => new Promise<void>(resolve => { const timer = setTimeout(resolve, ms); signal.addEventListener('abort', () => { clearTimeout(timer); resolve() }, { once: true }) })
    const show = (text: string) => { if (!signal.aborted) { note.textContent = text; note.hidden = false } }
    try {
      // The room may still be closing for a moment after the last shot (409).
      let submitted: { status: string } | null = null
      for (let attempt = 0; !submitted && attempt < 5 && !signal.aborted; attempt++) {
        submitted = await submitBattleVerdict(code).catch(async error => { if ((error as { status?: number }).status !== 409) throw error; await wait(2000); return null })
      }
      if (!submitted) return
      if (submitted.status === 'unverifiable' || signal.aborted) return
      show(verdictNote(undefined))
      for (let round = 0; round < 40 && !signal.aborted; round++) {
        const view = (await readBattleVerdicts([code])).get(code)
        if (view && !verdictPending(view.status)) { show(verdictNote(view)); return }
        await advanceBattleVerdict(code).catch(() => undefined)
        await wait(1500)
      }
    } catch (error) {
      // Verification is background work: it never interrupts the end screen.
      console.warn('[EndScene] Battle verdict deferred', error)
    }
  }

  unmount(): void {
    this.replayResultUnsub?.()
    this.replayResultUnsub = null
    this.abort?.abort()
    this.abort = null
    document.body.classList.remove('scene-end')
    hideCommandScreen()
  }
}
