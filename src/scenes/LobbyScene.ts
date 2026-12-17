import {bindGameInstallVisibility,requestGameInstall} from '../ui/pwaPrompt'
import { setLocalizedText } from '../engine/ui'
import {waitForOnlineAdmission,releaseOnlineAdmission} from '../game/admission'
import {activateModalFocus} from '../ui/modalFocus'
import {validInviteCode} from '../game/roomInvite'
import {firebaseFieldRulesReady,firebaseTerrainReady} from '../firebase/terrainCapability'
import { mountCommandMessenger } from '../ui/commandContacts'
import { brigadeApi } from '../game/brigade/network'
import { assertMapAccess } from '../core/access'
import type { BattleScenario } from '../core/scenario'
import { isWorkshopRoomCode } from '../game/workshopRoomCode'
import { Text } from 'pixi.js'
import type { Scene, SceneCtx } from '../engine/scene'
import { makeButton, makeText, type Button } from '../engine/ui'
import {
  createRoom,
  deleteRoom,
  ensureRoomFinishedStatus,
  joinRoom,
  onWaitingRooms,
  getRoomRuntime,
  getRoomFieldRules,
  onRoomStatus,
  isOnlineMatchConfig,
} from '../firebase/rooms'
import type { BattleRecord, Room, SceneWaitingData, SceneGameData, SceneMapBriefingData, WaitingRoom } from '../types'
import {
  getSession,
  saveSession,
  clearSession,
  clearSessionIfRoom,
  clearLegacySessionIfRoom,
  confirmSessionOwnership,
  getTrainingSession,
  type SessionData,
} from '../game/session'
import { hide as hideQrOverlay, hideButton } from '../ui/qrOverlay'
import { hideButton as hideFsBtn } from '../ui/fullscreenBtn'
import { experimentalConfig } from '@core/mechanics/mechanic1/terrain-experiment'
import { createMatchConfig, withFieldRules, withForces } from '@core/match'
import { FIELD_RULES_LABELS } from '../ui/fieldRules'
import { DEFAULT_CONDITIONS, chooseBattleConditions, type BattleConditions, type ConditionsSummary } from '../ui/battleConditions'
import { DEFAULT_MAP_ID, battalionMapChoices, getMapDefinition, isMapId } from '@core/maps/catalog'
import type { MapId } from '@core/types'
import {isWorkshopMapId} from '../core/maps/types'
import { getCombatProfile, queueBattleRecord, recordBattle } from '../firebase/battles'
import { getRankProgress } from '@core/ranks'
import {
  commandHeader,
  escapeHtml as escapeCommandHtml,
  hideCommandScreen,
  showCommandScreen,
  navigateCommandTab,
  mountLanguageSelector,
} from '../ui/commandUi'
import { isLocalQa, localQaScreen } from '../ui/localQa'
import { showBattleObjective } from '../ui/battleObjective'
import { auth } from '../firebase/config'
import {
  deleteReplayDraft,
  getPendingOnlineReplay,
  getReplayDraft,
  putPendingOnlineReplay,
} from '../game/replayStore'
import { buildRecoveredOnlineReplay } from '../game/replayRecovery'
import { selectNewestReplayDraft } from '../game/replayDraftSelection'
import { readStoredNickname, writeStoredNickname } from '../ui/nickname'

import { TRAINING_LEVELS, getTrainingLevel, type TrainingDifficulty } from '@core/training'
import { requireLocalePack } from '../i18n'

// The brigade group (model, briefings, terrain) loads only when the player
// opens brigade mode, never with the lobby (TZ 2026-12-13, task 3).
const brigadeSetup=()=>Promise.all([import('../ui/brigadeSetup'),requireLocalePack('battle'),requireLocalePack('brigade')]).then(([module])=>module)

const MAP_KEY = 'bc_map_id'

function lobbyIdentityMarkup(nickname:string,rank:string):string {
  return `<span data-no-translate>${escapeCommandHtml(nickname)}</span> · <span>${escapeCommandHtml(rank)}</span>`
}

const W = 540
const H = 960
const BTN_W = 300
const BTN_H = 58
type FinishedReconciliation = 'complete' | 'record-only' | 'pending'

function formatAge(createdAt: number): string {
  const secs = Math.floor((Date.now() - createdAt) / 1000)
  if (secs < 60) return 'только что'
  const mins = Math.floor(secs / 60)
  if (mins < 60) return `${mins} мин назад`
  return `${Math.floor(mins / 60)} ч назад`
}

function initialMapId(): MapId {
  try {
    const stored = localStorage.getItem(MAP_KEY)
    return isMapId(stored) && battalionMapChoices().some(map => map.id === stored) ? stored : DEFAULT_MAP_ID
  } catch (error) {
    console.error('[LobbyScene] Failed to read the map preference', error)
    return DEFAULT_MAP_ID
  }
}

function storeMapId(mapId: MapId): void {
  try {
    localStorage.setItem(MAP_KEY, mapId)
  } catch (error) {
    console.error('[LobbyScene] Failed to store the map preference', error)
  }
}

function isPermissionDenied(error: unknown): boolean {
  const code = typeof error === 'object' && error && 'code' in error
    ? String(error.code).toLowerCase()
    : ''
  const message = error instanceof Error ? error.message.toLowerCase() : ''
  return code.includes('permission-denied')
    || code.includes('permission_denied')
    || message.includes('permission_denied')
}

function getLobbyRoomMap(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const offer = value as Partial<WaitingRoom>
  if(typeof offer.code === 'string' && isWorkshopRoomCode(offer.code) && typeof offer.workshopName === 'string' && offer.workshopName.trim()) {
    return {shortName: offer.workshopName}
  }
  const config = offer.config
  if (!isOnlineMatchConfig(config)) return null
  return getMapDefinition(config.mapId)
}

export class LobbyScene implements Scene {
  private ctx: SceneCtx | null = null
  private abort: AbortController | null = null

  private nicknameBtn!: Button
  private createBtn!: Button
  private joinBtn!: Button
  private continueBtn: Button | null = null
  private errorLabel!: Text

  private terrainBackendReady = false
  private brigadeEnabled = false
  private isLoading = false
  private nickname = ''
  private selectedMapId: MapId = initialMapId()
  private assignedScenario: {name:string; scenario:BattleScenario} | null = null
  private scenarioEnabled = false
  private scenarioLookup = 0
  private trainingDifficulty: TrainingDifficulty = 'basic'
  private waitingRooms: WaitingRoom[] = []
  private onlineTransition = false
  private roomsUnsubscribe: (() => void) | null = null
  private ageTimer: ReturnType<typeof setInterval> | null = null
  private continueUnsub: (() => void) | null = null
  private sessionCheckPromise: Promise<void> | null = null
  private modalRelease:(()=>void)|undefined
  private pendingAction: (() => void) | null = null
  private finishedRecoveryAttempts = new Map<string, number>()

  mount(ctx: SceneCtx, data?: unknown): void {
    this.ctx = ctx
    this.abort = new AbortController()
    // LobbyScene is reused between matches. Never carry the previous
    // create/join loading lock into the next session.
    this.isLoading = false
    this.onlineTransition = false
    this.sessionCheckPromise = null
    this.pendingAction = null
    this.finishedRecoveryAttempts.clear()
    const trainingDifficulty = (data as { trainingDifficulty?: unknown } | undefined)?.trainingDifficulty
    if (TRAINING_LEVELS.some(level => level.id === trainingDifficulty)) {
      this.trainingDifficulty = trainingDifficulty as TrainingDifficulty
      this.brigadeEnabled = false
    }
    const requestedMap = (data as {mapId?:unknown}|undefined)?.mapId
    if(isMapId(requestedMap) && battalionMapChoices().some(m=>m.id===requestedMap)){
      this.selectedMapId=requestedMap
      this.brigadeEnabled=false
      storeMapId(requestedMap)
    } else if(!battalionMapChoices().some(m=>m.id===this.selectedMapId))this.selectedMapId=initialMapId()
    this.nickname = isLocalQa() ? 'FELDMAN' : readStoredNickname(auth.currentUser?.uid)
    this.hideOwnedOverlays()

    ctx.app.resizeViewport(W, H)
    ctx.app.showDom()

    document.body.classList.add('scene-lobby')
    hideButton()
    hideFsBtn()

    // Development-only QA screens; the branch and its module are absent from production builds.
    const qaScreen = import.meta.env.DEV ? localQaScreen() : null
    if (import.meta.env.DEV && qaScreen === 'lobby-brigade') this.brigadeEnabled = true
    this.buildUi(ctx)
    const lobbySignal=this.abort.signal
    void firebaseTerrainReady().then(ready=>{if(lobbySignal.aborted)return;this.terrainBackendReady=ready;this.updateCommandMap()})
    this.wireOverlays(this.abort.signal)
    this.showLobbyUi(this.abort.signal)
    void this.refreshScenario()
    this.showTrainingContinuation()
    if (import.meta.env.DEV && qaScreen) void import('../dev/lobbyQa').then(module => module.openLobbyQa(qaScreen, lobbySignal, this.trainingDifficulty))
    const inviteCode=(data as {inviteCode?:unknown}|undefined)?.inviteCode
    if(validInviteCode(inviteCode))this.requireNickname(()=>this.showCodeInputOverlay(inviteCode))

    // Online listeners are opened only after an explicit online action and admission.
    releaseOnlineAdmission()
    this.ageTimer = setInterval(() => {
      const panel = document.getElementById('room-list-panel')!
      if (panel.style.display === 'flex') this.renderRoomList()
    }, 30_000)

    if (!isLocalQa()) void this.checkSession()
    window.addEventListener('online', () => {
      if (!isLocalQa() && getSession(auth.currentUser?.uid) && !this.continueBtn) void this.checkSession()
    }, { signal: this.abort.signal })
  }

  unmount(): void {
    if(!this.onlineTransition)releaseOnlineAdmission()
    this.abort?.abort()
    this.abort = null

    document.body.classList.remove('scene-lobby')
    document.getElementById('map-selector')!.style.display = 'none'
    hideCommandScreen()
    hideButton()
    hideFsBtn()
    this.hideOwnedOverlays()
    this.pendingAction = null

    this.roomsUnsubscribe?.()
    this.roomsUnsubscribe = null
    if (this.ageTimer !== null) {
      clearInterval(this.ageTimer)
      this.ageTimer = null
    }
    this.continueUnsub?.()
    this.continueUnsub = null
    this.continueBtn = null
    this.ctx = null
  }

  private goOnline(ctx:SceneCtx,scene:'waiting'|'game'|'brigade',data:unknown):Promise<void>{
    this.onlineTransition=true
    return ctx.manager.goTo(scene,data).catch(error=>{this.onlineTransition=false;releaseOnlineAdmission();throw error})
  }

  private closeModal(overlay:HTMLElement):void {if(overlay.id==='room-list-panel'){this.roomsUnsubscribe?.();this.roomsUnsubscribe=null}overlay.style.display='none';this.modalRelease?.();this.modalRelease=undefined}
  private openModal(overlay:HTMLElement,label:string,onClose?:()=>void):void {this.modalRelease?.();overlay.style.display='flex';this.modalRelease=activateModalFocus(overlay,{label,signal:this.abort?.signal,onClose:()=>{this.closeModal(overlay);onClose?.()}})}

  private hideOwnedOverlays(): void {
    this.modalRelease?.();this.modalRelease=undefined
    document.getElementById('nickname-overlay')!.style.display = 'none'
    document.getElementById('room-input-overlay')!.style.display = 'none'
    document.getElementById('room-list-panel')!.style.display = 'none'
    ;(document.activeElement as HTMLElement | null)?.blur()
    hideQrOverlay()
  }

  // ── UI build ──────────────────────────────────────────────────────────────

  private buildUi(ctx: SceneCtx): void {
    const cx = W / 2

    ctx.stage.addChild(
      makeText({ text: 'КОМБАТ', x: cx, y: 82, size: 54, color: 0xffffff })
    )
    ctx.stage.addChild(
      makeText({ text: 'БОЙ ЗА РАЙОН ОБОРОНЫ · 5×10 КМ', x: cx, y: 126, size: 16, color: 0x8f9da3 })
    )

    this.nicknameBtn = makeButton({
      text: '',
      x: cx,
      y: 180,
      width: BTN_W,
      height: BTN_H,
      bg: 0x1a1a1a,
      fg: 0x555555,
      onTap: () => {
        if (!this.isLoading) this.showNicknameModal()
      },
    })
    ctx.stage.addChild(this.nicknameBtn)
    this.updateNicknameBtn()

    this.createBtn = makeButton({
      text: 'Создать бой',
      x: cx,
      y: 510,
      width: BTN_W,
      height: BTN_H,
      bg: 0x4aaeff,
      fg: 0x000000,
      onTap: () => {
        if (this.isLoading) return
        this.requireNickname(() => void this.handleCreate())
      },
    })
    ctx.stage.addChild(this.createBtn)

    this.joinBtn = makeButton({
      text: 'Войти в бой',
      x: cx,
      y: 600,
      width: BTN_W,
      height: BTN_H,
      bg: 0x1e1e1e,
      fg: 0xffffff,
      onTap: () => {
        if (!this.isLoading) this.requireNickname(() => { if(this.brigadeEnabled) void this.joinBrigade(); else this.showRoomsOverlay() })
      },
    })
    ctx.stage.addChild(this.joinBtn)

    const offlineBtn = makeButton({
      text: 'Учебный бой',
      x: cx,
      y: 690,
      width: BTN_W,
      height: BTN_H,
      bg: 0x1e1e1e,
      fg: 0xaaaaaa,
      onTap: () => {
        if (!this.isLoading) this.startTraining(ctx)
      },
    })
    ctx.stage.addChild(offlineBtn)

    this.errorLabel = makeText({
      text: '',
      x: cx,
      y: 830,
      size: 16,
      color: 0xff5555,
    })
    ctx.stage.addChild(this.errorLabel)

    const b = __BUILD_INFO__
    ctx.stage.addChild(
      makeText({
        text: `v${b.version} · ${b.hash} · ${b.date}`,
        x: cx,
        y: H - 12,
        size: 14,
        color: 0x555555,
      })
    )
  }

  private showLobbyUi(signal: AbortSignal): void {
    const map = getMapDefinition(this.selectedMapId)
    const identity = this.nickname || 'Комбат'
    const shell = showCommandScreen(`
      ${commandHeader(`${identity} · КОМБАТ`, 'В СЕТИ')}
      <div class="lobby-masthead">
        <div><h1 class="command-title">КОМБАТ</h1><div class="command-subtitle">Сектор 5×10 км</div></div>
        <p class="command-slogan">Плох тот комбат, который<br>не мечтает стать главкомом!</p>
      </div>

      <section class="battlefield-card">
        <div class="battlefield-image"><img id="command-map-image" ${isWorkshopMapId(map.id)?'translate="no"':''} src="${escapeCommandHtml(map.backgroundUrl)}" alt="${escapeCommandHtml(map.name)}"></div>
        <div class="battlefield-copy">
          <div class="battlefield-copy-main">
            <span id="command-map-copy"><span ${isWorkshopMapId(map.id)?'data-no-translate':''}>${escapeCommandHtml(map.shortName)}</span> · 5×10 км</span>
            <small id="command-map-description"><span ${isWorkshopMapId(map.id)?'data-no-translate':''}>${escapeCommandHtml(map.description)}</span>${isWorkshopMapId(map.id) ? ' · Своя карта · онлайн и бой с ИИ' : map.availability === 'training' ? ' · Учебная карта' : ''} · Учебный бой: маскировка малых групп; повторы на этом устройстве</small>
          </div>
          <button id="command-study-map" class="map-study-button" type="button">Брифинг<br>по карте</button>
        </div>
      </section>

      <div class="map-picker lobby-selector" role="group" aria-label="Выбор карты">
        <span class="map-picker-label">Карты:</span>
        <button id="command-map-prev" class="map-picker-arrow" type="button" aria-label="Предыдущая карта" ${battalionMapChoices().length < 2 ? 'disabled' : ''}>‹</button>
        <span id="command-map-name" ${isWorkshopMapId(map.id)?'translate="no"':''} class="map-picker-name" aria-live="polite" aria-atomic="true" title="${escapeCommandHtml(map.name)}">${escapeCommandHtml(map.shortName)}</span>
        <button id="command-map-next" class="map-picker-arrow" type="button" aria-label="Следующая карта" ${battalionMapChoices().length < 2 ? 'disabled' : ''}>›</button>
        <button id="command-scenario" class="map-picker-random" type="button" aria-pressed="false" disabled>Сценарий</button>
      </div>

      <section class="training-difficulty" aria-label="Сложность учебного боя">
        <div class="map-picker lobby-selector difficulty-picker" role="group" aria-labelledby="difficulty-label" aria-describedby="training-level-description">
          <span id="difficulty-label" class="map-picker-label">Сложность<br>учебного боя:</span>
          <button id="command-level-prev" class="map-picker-arrow" type="button" aria-label="Предыдущая сложность">‹</button>
          <span id="command-level-name" class="map-picker-name" data-level="${this.trainingDifficulty}" aria-live="polite" aria-atomic="true">${getTrainingLevel(this.trainingDifficulty).label}</span>
          <button id="command-level-next" class="map-picker-arrow" type="button" aria-label="Следующая сложность">›</button>
          <button id="command-brigade" class="map-picker-random" type="button" aria-pressed="${this.brigadeEnabled}">Комбриг</button>
        </div>
        <p id="training-level-description">${getTrainingLevel(this.trainingDifficulty).description}</p>
      </section>
      <div class="command-actions lobby-actions">
        <button id="command-continue" class="command-button" type="button" style="display:none"></button>
        <button id="command-create" class="command-button primary" type="button">Создать бой</button>
        <button id="command-join" class="command-button" type="button">Войти по коду</button>
        <button id="command-training" class="command-button quiet" type="button">
          <span>Учебный бой<small>Без статистики</small></span>
        </button>
      </div>
      <div id="command-lobby-error" class="command-error"></div>
    `, 'lobby', tab => {
      if (this.isLoading) return
      void navigateCommandTab(this.ctx?.manager,tab)
    })

    const identityLabel=shell.querySelector('.command-header > span')
    if(identityLabel){const button=document.createElement('button');button.type='button';button.id='command-nickname';button.innerHTML=lobbyIdentityMarkup(identity,'КОМБАТ');button.setAttribute('aria-label','Изменить позывной');button.style.cssText='font:inherit;color:inherit;background:none;border:0;padding:0;text-align:left;cursor:pointer';identityLabel.replaceWith(button)}
    mountLanguageSelector(shell, signal)
    const install=document.createElement('button')
    install.type='button';install.id='command-install';install.className='command-install'
    install.setAttribute('aria-label','На главный экран');install.title='На главный экран'
    install.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="3"/><path d="M9 10h6m-3-3v6m-2 6h4"/></svg>'
    install.addEventListener('click',()=>{void requestGameInstall()},{signal})
    bindGameInstallVisibility(install,signal)
    shell.querySelector('.command-header')!.append(install)
    mountCommandMessenger(shell, signal)
    shell.querySelector<HTMLButtonElement>('#command-brigade')!.addEventListener('click', () => {
      if(this.isLoading)return
      this.brigadeEnabled = !this.brigadeEnabled
      shell.querySelector('#command-brigade')!.setAttribute('aria-pressed', String(this.brigadeEnabled))
      if(this.brigadeEnabled){ this.selectedMapId='mining-v1'; storeMapId(this.selectedMapId) }
      for(const id of ['command-map-prev','command-map-next'])shell.querySelector<HTMLButtonElement>('#'+id)!.disabled=this.brigadeEnabled || battalionMapChoices().length < 2
      void this.refreshScenario()
    }, { signal })
    const changeDifficulty = (offset: number): void => {
      if (this.isLoading) return
      const current = TRAINING_LEVELS.findIndex(level => level.id === this.trainingDifficulty)
      const level = TRAINING_LEVELS[(current + offset + TRAINING_LEVELS.length) % TRAINING_LEVELS.length]
      this.trainingDifficulty = level.id
      const name = shell.querySelector<HTMLElement>('#command-level-name')!
      name.textContent = level.label
      name.dataset.level = level.id
      shell.querySelector('#training-level-description')!.textContent = level.description
    }
    shell.querySelector('#command-level-prev')!.addEventListener('click', () => changeDifficulty(-1), { signal })
    shell.querySelector('#command-level-next')!.addEventListener('click', () => changeDifficulty(1), { signal })
    shell.querySelector('#command-nickname')?.addEventListener('click', () => {
      if (!this.isLoading) this.showNicknameModal()
    }, { signal })
    const changeMap = (offset: number): void => {
      const choices=battalionMapChoices()
      if (this.isLoading || this.brigadeEnabled || choices.length < 2) return
      const current = Math.max(0, choices.findIndex(item => item.id === this.selectedMapId))
      const next = (current + offset + choices.length) % choices.length
      this.selectedMapId = choices[next].id
      storeMapId(this.selectedMapId)
      void this.refreshScenario()
    }
    shell.querySelector<HTMLButtonElement>('#command-map-prev')!.addEventListener('click', () => changeMap(-1), { signal })
    shell.querySelector<HTMLButtonElement>('#command-map-next')!.addEventListener('click', () => changeMap(1), { signal })
    shell.querySelector<HTMLButtonElement>('#command-scenario')!.addEventListener('click', () => {
      if(this.isLoading || this.brigadeEnabled || !this.assignedScenario)return
      this.scenarioEnabled=!this.scenarioEnabled
      this.updateCommandMap()
    }, {signal})
    shell.querySelector<HTMLButtonElement>('#command-study-map')!.addEventListener('click', () => {
      if (this.isLoading || !this.ctx) return
      void this.ctx.manager.goTo('map-briefing', {
        mapId: this.selectedMapId,
      } satisfies SceneMapBriefingData)
    }, { signal })
    shell.querySelector<HTMLButtonElement>('#command-create')!.addEventListener('click', () => {
      if (!this.isLoading) this.requireNickname(() => this.brigadeEnabled ? void this.startBrigade(false) : void this.handleCreate())
    }, { signal })
    shell.querySelector<HTMLButtonElement>('#command-join')!.addEventListener('click', () => {
      if (!this.isLoading) this.requireNickname(() => { if(this.brigadeEnabled) void this.joinBrigade(); else this.showRoomsOverlay() })
    }, { signal })
    shell.querySelector<HTMLButtonElement>('#command-training')!.addEventListener('click', () => {
      if (!this.isLoading && this.ctx) { if(this.brigadeEnabled) void this.startBrigade(true); else void this.startTraining(this.ctx) }
    }, { signal })

    void getCombatProfile().then(profile => {
      if (signal.aborted) return
      const header = shell.querySelector<HTMLElement>('#command-nickname')
      if (header) header.innerHTML = lobbyIdentityMarkup(profile.displayName.toUpperCase(),getRankProgress(profile.victories).current.title)
    }).catch(error => console.error('[LobbyScene] Failed to load profile', error))
  }

  private async startBrigade(offline: boolean): Promise<void> {
    const activation=this.abort,owner=auth.currentUser?.uid
    const {chooseBrigade}=await brigadeSetup()
    if(this.abort!==activation || activation?.signal.aborted) return
    const selected = await chooseBrigade(offline, this.trainingDifficulty,this.abort?.signal)
    if(!selected || !this.ctx || this.abort!==activation || activation?.signal.aborted || auth.currentUser?.uid!==owner) return
    this.isLoading = true
    const ctx=this.ctx,active=()=>this.ctx===ctx&&this.abort===activation&&!activation?.signal.aborted&&auth.currentUser?.uid===owner
    try {
      const nickname = this.nickname || 'Комбриг'
      if(offline){
        const [{battleEnemyProfile},{battleBriefing}]=await Promise.all([import('../game/enemy/store'),import('../game/brigade/briefing-store')])
        const [enemyProfile,briefing]=await Promise.all([battleEnemyProfile(),battleBriefing()])
        if(!active())return
        await ctx.manager.goTo('brigade',{offline:true,nickname,seat:selected.seat,config:{...selected.config,worldLayout:2,enemyProfile,briefings:{[selected.seat.side]:{...briefing,chats:{}}},seed:crypto.getRandomValues(new Uint32Array(1))[0]}})
      }else { if(!await waitForOnlineAdmission(activation?.signal)||!active()){this.isLoading=false;return} const {code} = await brigadeApi<{code:string}>('create',{...selected.config,seat:selected.seat,nickname}); if(active())await this.goOnline(ctx,'brigade',{offline:false,code,nickname}) }
    } catch(error) { if(active()){releaseOnlineAdmission();this.isLoading=false;this.setError((error as Error).message,true)} }
  }
  private async joinBrigade(): Promise<void> {
    const activation=this.abort,ctx=this.ctx,owner=auth.currentUser?.uid
    if(!activation||!ctx)return
    const active=()=>this.abort===activation&&!activation.signal.aborted&&this.ctx===ctx&&auth.currentUser?.uid===owner
    const {brigadeJoinCode}=await brigadeSetup()
    if(!active())return
    const code = await brigadeJoinCode(activation.signal)
    try{if(code&&active()&&await waitForOnlineAdmission(activation.signal)&&active())await this.goOnline(ctx,'brigade',{offline:false,code,nickname:this.nickname||'Комбат'})}
    catch(error){if(active())this.setError((error as Error).message,true)}
    finally{if(active()&&!this.onlineTransition)releaseOnlineAdmission()}
  }

  private async startTraining(ctx: SceneCtx): Promise<void> {
    const activation = this.abort, owner = auth.currentUser?.uid
    const active = () => !!activation && this.abort === activation && !activation.signal.aborted && this.ctx === ctx && auth.currentUser?.uid === owner
    if (!active()) return
    if (getSession(auth.currentUser?.uid)) {
      this.setError('Сначала продолжите или завершите текущий онлайн-бой', true)
      return
    }
    if (getTrainingSession(auth.currentUser?.uid)) {
      this.setError('Сначала продолжите или завершите сохранённую тренировку', true)
      this.showTrainingContinuation()
      return
    }
    const mapId=this.selectedMapId, scenario=this.activeScenario()
    try { if(!isWorkshopMapId(mapId))await assertMapAccess(mapId) } catch(error) { if (active()) this.setError((error as Error).message,true); return }
    if (!active() || this.selectedMapId!==mapId || this.activeScenario()!==scenario) return
    const base = experimentalConfig(createMatchConfig(mapId, 'blue'))
    // «Условия боя»: rule mode and starting forces, recorded in the match config.
    const conditions = await this.confirmBattleObjective(scenario,base.seed,'training')
    if(!conditions||!active())return
    const config = withForces(withFieldRules(base, conditions.fieldRules), scenario ? undefined : conditions)
    if(scenario)config.scenario=scenario
    const now = Date.now()
    const randomPart = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${now.toString(36)}-${config.seed.toString(36)}`
    const data: SceneGameData = {
      roomCode: 'LOCAL',
      side: 'blue',
      nickname: this.nickname || 'Комбат',
      offline: true,
      mechanicId: 'mechanic1',
      config,
      isHost: true,
      trainingId: isWorkshopMapId(config.mapId)?`TRAIN-WORKSHOP-${randomPart}`:`TRAIN-${randomPart}`,
      trainingStartedAt: now,
      trainingDifficulty: this.trainingDifficulty,
    }
    void ctx.manager.goTo('game', data)
  }

  private setContinuationLabel(button: HTMLButtonElement, detail: string): void {
    button.innerHTML = `Продолжить<span class="lobby-resume-details"> · ${escapeCommandHtml(detail)}</span>`
    button.setAttribute('aria-label', `Продолжить · ${detail}`)
    button.title = `Продолжить · ${detail}`
  }

  private showTrainingContinuation(): void {
    const button = document.getElementById('command-continue') as HTMLButtonElement | null
    if (!button || getSession(auth.currentUser?.uid)) return
    const session = getTrainingSession(auth.currentUser?.uid)
    if (!session) {
      button.style.display = 'none'
      button.onclick = null
      return
    }
    this.setContinuationLabel(button, `${getTrainingLevel(session.difficulty).shortLabel} · ${getMapDefinition(session.config.mapId).shortName}`)
    button.style.display = 'block'
    button.onclick = () => {
      if (this.isLoading || !this.ctx) return
      this.isLoading = true
      void this.ctx.manager.goTo('game', {
        roomCode: 'LOCAL',
        side: 'blue',
        nickname: session.nickname,
        offline: true,
        mechanicId: 'mechanic1',
        config: session.config,
        isHost: true,
        trainingId: session.trainingId,
        trainingStartedAt: session.startedAt,
        trainingDifficulty: session.difficulty,
      } satisfies SceneGameData)
    }
  }

  private activeScenario():BattleScenario|undefined {
    return this.scenarioEnabled && !this.brigadeEnabled ? this.assignedScenario?.scenario : undefined
  }

  private async refreshScenario():Promise<void> {
    const seq=++this.scenarioLookup, activation=this.abort, mapId=this.selectedMapId
    this.assignedScenario=null
    this.scenarioEnabled=false
    this.updateCommandMap()
    const owner=auth.currentUser?.uid ?? (isLocalQa()?'local-qa':undefined)
    if(!activation || this.brigadeEnabled || !owner)return
    const current=()=>seq===this.scenarioLookup && this.abort===activation && !activation.signal.aborted
    try {
      const {loadAssignedScenario}=await import('../game/scenarioStorage')
      const scenario=await loadAssignedScenario(owner,mapId)
      if(!current())return
      this.assignedScenario=scenario
      this.updateCommandMap()
    } catch(error) {
      if(current())this.setError(this.formatErr(error,'Не удалось загрузить сценарий карты'),true)
    }
  }

  private updateCommandMap(): void {
    const map = getMapDefinition(this.selectedMapId)
    const image = document.getElementById('command-map-image') as HTMLImageElement | null
    if (image) {
      image.src = map.backgroundUrl
      image.alt = map.name
      if(isWorkshopMapId(map.id))image.setAttribute('translate','no');else image.removeAttribute('translate')
    }
    const copy = document.getElementById('command-map-copy')
    const scenario=this.activeScenario()
    if (copy) copy.innerHTML = `<span ${isWorkshopMapId(map.id)?'data-no-translate':''}>${escapeCommandHtml(map.shortName)}</span> · ${scenario?`<span data-no-translate>${escapeCommandHtml(this.assignedScenario!.name)}</span>`:'5×10 км'}`
    const toggle=document.getElementById('command-scenario') as HTMLButtonElement|null
    if(toggle){
      toggle.disabled=this.brigadeEnabled || !this.assignedScenario
      toggle.setAttribute('aria-pressed',String(!!scenario))
      toggle.title=this.assignedScenario?.name ?? 'Назначьте сценарий этой карте в конструкторе'
    }
    const description = document.getElementById('command-map-description')
    if (description) description.innerHTML = `<span ${isWorkshopMapId(map.id)?'data-no-translate':''}>${escapeCommandHtml(map.description)}</span>` + (isWorkshopMapId(map.id) ? ' · Своя карта · онлайн и бой с ИИ' : map.availability === 'training' ? ' · Учебная карта' : '') + (this.terrainBackendReady && !isWorkshopMapId(map.id) ? ' · Маскировка малых групп; облачный архив повторов' : ' · Учебный бой: маскировка малых групп; повторы на этом устройстве')
    const create = document.getElementById('command-create') as HTMLButtonElement | null
    if (create) {
      create.disabled = map.availability !== 'all' && !isWorkshopMapId(map.id) && !scenario
      create.textContent = create.disabled ? 'Учебная карта' : 'Создать бой'
    }
    const name = document.getElementById('command-map-name')
    if (name) { name.textContent = map.shortName; name.title = map.name;if(isWorkshopMapId(map.id))name.setAttribute('translate','no');else name.removeAttribute('translate') }
  }

  // ── Overlays (DOM) ────────────────────────────────────────────────────────

  private wireOverlays(signal: AbortSignal): void {
    this.setupNicknameOverlay(signal)
    this.setupJoinOverlay(signal)
  }

  // ── Continue session ──────────────────────────────────────────────────────

  private checkSession(): Promise<void> {
    if (this.sessionCheckPromise) return this.sessionCheckPromise
    const request = this.runSessionCheck().finally(() => {
      if (this.sessionCheckPromise === request) this.sessionCheckPromise = null
    })
    this.sessionCheckPromise = request
    return request
  }

  private async runSessionCheck(): Promise<void> {
    const activation = this.abort
    const session = getSession(auth.currentUser?.uid)
    if (!session || !activation) return

    let room
    try {
      room = await getRoomRuntime(session.roomCode)
    } catch (error) {
      if (isPermissionDenied(error)) {
        clearSession(session.ownerUid)
        clearLegacySessionIfRoom(session.roomCode)
        this.showTrainingContinuation()
        return
      }
      if (this.abort === activation && !activation.signal.aborted) {
        this.setError(this.formatErr(error, 'Не удалось восстановить бой'), true)
      }
      return
    }
    if (this.abort !== activation || activation.signal.aborted) return
    if (room && room.players[session.side]?.uid !== session.ownerUid) {
      clearSession(session.ownerUid)
      clearLegacySessionIfRoom(session.roomCode)
      this.showTrainingContinuation()
      this.setError('Сохранённый бой принадлежит другому аккаунту и был закрыт.', true)
      return
    }
    if (room) confirmSessionOwnership(session)
    if (room?.status === 'playing' && room.result) {
      try {
        await ensureRoomFinishedStatus(session.roomCode)
        room = { ...room, status: 'finished' as const }
      } catch (error) {
        console.error('[LobbyScene] Failed to repair a completed room status', error)
      }
      if (this.abort !== activation || activation.signal.aborted) return
    }
    if (room?.status === 'finished') {
      const reconciliation = await this.reconcileFinishedSession(session, room)
      if (reconciliation === 'complete') {
        this.finishedRecoveryAttempts.delete(session.roomCode)
        clearSessionIfRoom(session.roomCode, session.ownerUid)
      } else this.retryFinishedSession(session, activation, reconciliation === 'record-only')
      this.showTrainingContinuation()
      return
    }
    if (room?.status === 'waiting' && session.isHost) {
      const ctx = this.ctx
      if (!ctx) return
      void this.goOnline(ctx,'waiting', {
        roomCode: session.roomCode,
        side: session.side,
        nickname: this.nickname,
        config: room.config,
      } satisfies SceneWaitingData)
      return
    }
    if (!room || room.status !== 'playing') {
      if (!room) clearLegacySessionIfRoom(session.roomCode)
      clearSession(session.ownerUid)
      this.showTrainingContinuation()
      return
    }

    const ctx = this.ctx
    if (!ctx) return

    const cx = W / 2

    const btn = makeButton({
      text: `Продовжити · ${getMapDefinition(room.config.mapId).shortName}`,
      x: cx,
      y: 255,
      width: BTN_W,
      height: BTN_H,
      bg: 0x1a7a40,
      fg: 0xffffff,
      onTap: () => {
        if (this.isLoading) return
        this.isLoading = true
        const activation = this.abort
        void getRoomRuntime(session.roomCode).then((currentRoom) => {
          if (!activation || this.abort !== activation || activation.signal.aborted) return
          if (!currentRoom || currentRoom.status !== 'playing') {
            clearSession(session.ownerUid)
            this.removeContinueBtn()
            this.showTrainingContinuation()
            return
          }
          const data: SceneGameData = {
            roomCode: session.roomCode,
            side: session.side,
            nickname: this.nickname,
            config: currentRoom.config,
            isHost: currentRoom.config.hostSide === session.side,
          }
          void this.goOnline(ctx,'game',data)
        }).catch((error) => {
          if (this.abort === activation) this.setError(this.formatErr(error, 'Ошибка соединения'), true)
        }).finally(() => {
          if (this.abort === activation) this.isLoading = false
        })
      },
    })
    ctx.stage.addChild(btn)
    this.continueBtn = btn

    const commandContinue = document.getElementById('command-continue') as HTMLButtonElement | null
    if (commandContinue) {
      this.setContinuationLabel(commandContinue, getMapDefinition(room.config.mapId).shortName)
      commandContinue.style.display = 'block'
      commandContinue.onclick = () => {
        if (this.isLoading) return
        const activation = this.abort
        const ctx = this.ctx
        if (!activation || !ctx) return
        this.isLoading = true
        void getRoomRuntime(session.roomCode).then(currentRoom => {
          if (this.abort !== activation || activation.signal.aborted) return
          if (!currentRoom || currentRoom.status !== 'playing') {
            clearSession(session.ownerUid)
            this.removeContinueBtn()
            this.showTrainingContinuation()
            return
          }
          void this.goOnline(ctx,'game', {
            roomCode: session.roomCode,
            side: session.side,
            nickname: this.nickname,
            config: currentRoom.config,
            isHost: currentRoom.config.hostSide === session.side,
          } satisfies SceneGameData)
        }).catch(error => {
          if (this.abort === activation && !activation.signal.aborted) {
            this.setError(this.formatErr(error, 'Ошибка соединения'), true)
          }
        }).finally(() => {
          if (this.abort === activation && !activation.signal.aborted) this.isLoading = false
        })
      }
    }

    this.continueUnsub = onRoomStatus(session.roomCode, (s) => {
      if (s !== 'playing') {
        this.removeContinueBtn()
        if (s === 'finished') {
          void getRoomRuntime(session.roomCode)
            .then(async finishedRoom => {
              const reconciliation = finishedRoom
                ? await this.reconcileFinishedSession(session, finishedRoom)
                : 'pending' as const
              if (reconciliation === 'complete') clearSessionIfRoom(session.roomCode, session.ownerUid)
              else if (this.abort) {
                this.retryFinishedSession(session, this.abort, reconciliation === 'record-only')
              }
              this.showTrainingContinuation()
            })
            .catch(error => {
              console.error('[LobbyScene] Failed to reconcile finished session', error)
              if (this.abort) this.retryFinishedSession(session, this.abort)
            })
        } else {
          clearSession(session.ownerUid)
          this.showTrainingContinuation()
        }
      }
    })
  }

  private retryFinishedSession(
    session: SessionData,
    activation: AbortController,
    recordDurable = false,
  ): void {
    if (this.abort !== activation || activation.signal.aborted) return
    const attempts = (this.finishedRecoveryAttempts.get(session.roomCode) ?? 0) + 1
    this.finishedRecoveryAttempts.set(session.roomCode, attempts)
    if (attempts >= 3 && recordDurable) {
      clearSessionIfRoom(session.roomCode, session.ownerUid)
      this.removeContinueBtn()
      this.showTrainingContinuation()
      this.setError('Итог боя сохранён. Локальный повтор восстановить не удалось.', true)
      return
    }
    this.setError(
      attempts >= 3
        ? 'Не удалось сохранить итог на устройстве. Повторим после восстановления связи.'
        : 'Итог боя сохранён на сервере. Завершаем локальную запись…',
      true,
    )
    window.setTimeout(() => {
      if (
        this.abort === activation
        && !activation.signal.aborted
        && getSession(session.ownerUid)?.roomCode === session.roomCode
      ) void this.checkSession()
    }, attempts >= 3 ? 15_000 : 5_000)
  }

  private async reconcileFinishedSession(
    session: SessionData,
    room: Room,
  ): Promise<FinishedReconciliation> {
    if(isWorkshopRoomCode(session.roomCode)) {
      return room.result?.summary ? 'complete' : 'pending'
    }
    let currentRoom = room
    let replayDurable = !session.isHost || currentRoom.result?.summary?.replayAvailable === true
    if (session.isHost && currentRoom.result?.summary && !currentRoom.result.summary.replayAvailable) {
      replayDurable = await this.recoverFinishedHostReplay(session, currentRoom)
      currentRoom = await getRoomRuntime(session.roomCode).catch(() => null) ?? currentRoom
    }
    const result = currentRoom.result
    const summary = result?.summary
    if (!result || !summary) return 'pending'
    replayDurable ||= summary.replayAvailable
    const outcome = result.winner === 'draw'
      ? 'draw' as const
      : result.winner === session.side ? 'victory' as const : 'defeat' as const
    const record: BattleRecord = {
      id: session.roomCode,
      roomCode: session.roomCode,
      side: session.side,
      opponentName: session.side === 'blue' ? summary.redNickname : summary.blueNickname,
      mapId: summary.mapId,
      outcome,
      reason: result.reason,
      ownLosses: session.side === 'blue' ? summary.blueLosses : summary.redLosses,
      enemyLosses: session.side === 'blue' ? summary.redLosses : summary.blueLosses,
      durationSeconds: summary.durationSeconds,
      finishedAt: result.finishedAt,
      replayAvailable: summary.replayAvailable,
      ...(summary.replayAvailable ? { replayRevision: 2 } : {}),
    }
    try {
      await recordBattle(record, session.ownerUid, { authoritative: summary.authoritative })
      return replayDurable ? 'complete' : 'record-only'
    } catch (error) {
      console.error('[LobbyScene] Failed to reconcile finished battle', error)
      const recordDurable = queueBattleRecord(record, session.ownerUid, summary.authoritative)
      if (!recordDurable) return 'pending'
      return replayDurable ? 'complete' : 'record-only'
    }
  }

  private async recoverFinishedHostReplay(session: SessionData, room: Room): Promise<boolean> {
    const uid = auth.currentUser?.uid
    const result = room.result
    const summary = result?.summary
    if (!uid || uid !== session.ownerUid || !result || !summary) return false
    const existingPending = await getPendingOnlineReplay(uid, session.roomCode).catch(() => null)
    // A normal terminal recording is strictly better than any reconstruction
    // from an older draft and must never be overwritten by recovery.
    if (existingPending && existingPending.recoveredFromSeconds == null) return true
    const key = `combat_replay_draft:${uid}:${session.roomCode}:${session.side}`
    let indexedDraft: unknown = null
    try {
      indexedDraft = await getReplayDraft(key)
    } catch (error) {
      console.warn('[LobbyScene] IndexedDB replay draft recovery failed', error)
    }
    let fallbackDraft: unknown = null
    try {
      fallbackDraft = JSON.parse(localStorage.getItem(key) ?? 'null') as unknown
    } catch (error) {
      console.warn('[LobbyScene] Legacy replay draft recovery failed', error)
    }
    const draft = selectNewestReplayDraft(indexedDraft, fallbackDraft, room.createdAt)
    if (!draft || !Array.isArray(draft.frames) || !Array.isArray(draft.events)) return !!existingPending
    const recording = buildRecoveredOnlineReplay(draft, {
      config: room.config,
      summary,
      winner: result.winner,
      reason: result.reason,
      tick: result.tick,
      startedAt: room.createdAt,
      finishedAt: result.finishedAt,
    })
    if (!recording) return false
    const existingObservedUntil = existingPending?.recoveredFromSeconds ?? existingPending?.durationSeconds ?? -1
    const recoveredObservedUntil = recording.recoveredFromSeconds ?? recording.durationSeconds
    if (existingPending && existingObservedUntil >= recoveredObservedUntil) return true
    try {
      await putPendingOnlineReplay(uid, session.roomCode, recording)
      await import('../firebase/replays').then(m => m.syncPendingOnlineReplays()).catch(error => {
        console.warn('[LobbyScene] Recovered replay remains in the durable queue', error)
      })
      const refreshed = await getRoomRuntime(session.roomCode).catch(() => null)
      if (refreshed?.result?.summary?.replayAvailable) {
        try { localStorage.removeItem(key) } catch { /* IndexedDB copy remains authoritative. */ }
        await deleteReplayDraft(key).catch(error => {
          console.warn('[LobbyScene] Failed to clear recovered replay draft', error)
        })
      }
      return true
    } catch (error) {
      console.error('[LobbyScene] Finished host replay remains queued', error)
      return false
    }
  }

  private removeContinueBtn(): void {
    this.continueUnsub?.()
    this.continueUnsub = null
    if (this.continueBtn) {
      this.continueBtn.parent?.removeChild(this.continueBtn)
      this.continueBtn.destroy({ children: true })
      this.continueBtn = null
    }
    const commandContinue = document.getElementById('command-continue') as HTMLButtonElement | null
    if (commandContinue) {
      commandContinue.style.display = 'none'
      commandContinue.onclick = null
    }
  }

  // ── Nickname ──────────────────────────────────────────────────────────────

  private requireNickname(action: () => void): void {
    if (this.nickname) {
      action()
    } else {
      this.pendingAction = action
      this.showNicknameModal()
    }
  }

  private showNicknameModal(): void {
    const overlay = document.getElementById('nickname-overlay')!
    const input = document.getElementById('nickname-input') as HTMLInputElement
    input.value = this.nickname
    input.setAttribute('aria-label','Ваш позывной')
    this.openModal(overlay,'Позывной',()=>{this.pendingAction=null})
    input.focus()
  }

  private setupNicknameOverlay(signal: AbortSignal): void {
    const overlay = document.getElementById('nickname-overlay')!
    const input = document.getElementById('nickname-input') as HTMLInputElement
    const saveBtn = document.getElementById('nickname-save-btn')!
    const cancelBtn = document.getElementById('nickname-cancel-btn')!

    const save = () => {
      const val = input.value.trim()
      if (!val) {
        input.classList.add('input-error')
        setTimeout(() => input.classList.remove('input-error'), 600)
        return
      }
      this.nickname = val
      writeStoredNickname(auth.currentUser?.uid, val)
      this.updateNicknameBtn()
      this.closeModal(overlay)
      if (this.pendingAction) {
        const action = this.pendingAction
        this.pendingAction = null
        action()
      }
    }

    saveBtn.addEventListener('click', save, { signal })
    cancelBtn.addEventListener('click', () => {
      this.pendingAction = null
      this.closeModal(overlay)
    }, { signal })
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') save()
      if (e.key === 'Escape') {
        this.pendingAction = null
        this.closeModal(overlay)
      }
    }, { signal })
  }

  private updateNicknameBtn(): void {
    if (this.nickname) {
      const display = this.nickname.length > 16 ? this.nickname.slice(0, 15) + '…' : this.nickname
      this.nicknameBtn.setLabel(display, 0x4aaeff, 20, false)
      this.nicknameBtn.setBg(0x0d1e2e)
    } else {
      this.nicknameBtn.setLabel('Указать позывной', 0x555555, 20)
      this.nicknameBtn.setBg(0x1a1a1a)
    }
    const header = document.querySelector<HTMLElement>('#command-nickname')
    if (header) header.innerHTML = lobbyIdentityMarkup((this.nickname || 'Комбат').toUpperCase(),'КОМБАТ')
  }

  // ── Rooms overlay ─────────────────────────────────────────────────────────

  private showRoomsOverlay(): void {void this.openAdmittedRooms()}
  private async openAdmittedRooms(): Promise<void> {
    const signal=this.abort?.signal
    try{if(!isLocalQa()&&!await waitForOnlineAdmission(signal)||signal?.aborted)return}catch(error){this.setError((error as Error).message,true);return}
    if(!isLocalQa()&&!this.roomsUnsubscribe)this.roomsUnsubscribe=onWaitingRooms(rooms=>{if(signal?.aborted)return;this.waitingRooms=rooms.filter(room=>getLobbyRoomMap(room)!==null);this.updateJoinBtn();if(document.getElementById('room-list-panel')?.style.display==='flex')this.renderRoomList()})
    const panel = document.getElementById('room-list-panel')!
    this.renderRoomList()
    this.openModal(panel,'Открытые бои',()=>{this.roomsUnsubscribe?.();this.roomsUnsubscribe=null;releaseOnlineAdmission()})
  }

  private setupJoinOverlay(signal: AbortSignal): void {
    document.getElementById('room-list-close')!.addEventListener('click', () => {
      this.closeModal(document.getElementById('room-list-panel')!)
      this.roomsUnsubscribe?.();this.roomsUnsubscribe=null;releaseOnlineAdmission()
    }, { signal })

    document.getElementById('room-manual-btn')!.addEventListener('click', () => {
      this.closeModal(document.getElementById('room-list-panel')!)
      this.showCodeInputOverlay()
    }, { signal })

    const overlay = document.getElementById('room-input-overlay')!
    const input = document.getElementById('room-code-input') as HTMLInputElement
    input.maxLength=6
    input.setAttribute('aria-label','Код боя')
    const joinBtn = document.getElementById('room-join-btn')!
    const cancelBtn = document.getElementById('room-cancel-btn')!

    joinBtn.addEventListener('click', () => void this.handleJoin(overlay, input), { signal })
    cancelBtn.addEventListener('click', () => {
      this.closeModal(overlay);releaseOnlineAdmission()
    }, { signal })
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void this.handleJoin(overlay, input)
    }, { signal })
    input.addEventListener('input', () => {
      input.value = input.value.toUpperCase()
    }, { signal })
  }

  private showCodeInputOverlay(code=''): void {
    const overlay = document.getElementById('room-input-overlay')!
    const input = document.getElementById('room-code-input') as HTMLInputElement
    input.value = code
    input.removeAttribute('aria-invalid');overlay.querySelector('[data-room-code-error]')?.remove()
    this.openModal(overlay,code?'Приглашение в бой. Проверьте код и нажмите Войти':'Войти по коду',releaseOnlineAdmission)
    input.focus()
  }

  // ── Room list rendering ───────────────────────────────────────────────────

  private renderRoomList(): void {
    const container = document.getElementById('room-list-items')!
    const empty = document.getElementById('room-list-empty')!

    container.querySelectorAll('.room-list-item').forEach((el) => el.remove())

    if (this.waitingRooms.length === 0) {
      empty.style.display = 'block'
      return
    }

    empty.style.display = 'none'
    for (const room of this.waitingRooms) {
      const map = getLobbyRoomMap(room)
      if (!map) continue
      const item = document.createElement('div')
      item.className = 'room-list-item'

      const code = document.createElement('span')
      code.className = 'room-list-code'
      code.textContent = room.code
      const mapBadge = document.createElement('span')
      mapBadge.className = 'room-list-badge map'
      mapBadge.textContent = map.shortName
      const nickname = document.createElement('span')
      nickname.className = 'room-list-nick'
      nickname.textContent = room.nickname || '—'
      const age = document.createElement('span')
      age.className = 'room-list-age'
      age.textContent = formatAge(room.createdAt)
      const join = document.createElement('button')
      join.type = 'button'
      join.className = 'room-list-join'
      join.textContent = 'Войти'
      join.addEventListener('click', () => {
        if (!this.isLoading) void this.handleJoinCode(room.code)
      })
      const rulesBadge = room.config.fieldRules ? document.createElement('span') : null
      if (rulesBadge && room.config.fieldRules) {
        rulesBadge.className = 'room-list-badge rules'
        rulesBadge.textContent = FIELD_RULES_LABELS[room.config.fieldRules]
      }
      item.append(code, mapBadge, ...(rulesBadge ? [rulesBadge] : []), nickname, age, join)
      container.appendChild(item)
    }
  }

  private async handleJoinCode(code: string): Promise<void> {
    this.closeModal(document.getElementById('room-list-panel')!)
    if (this.blockNewOnlineSession()){releaseOnlineAdmission();return}
    const activation = this.abort
    const ctx = this.ctx
    if (!activation || !ctx || this.isLoading) return
    this.isLoading = true
    try {
      const offer=isWorkshopRoomCode(code)
        ? await (await import('../game/workshopRoomClient')).getWorkshopRoomOffer(code)
        : undefined
      if(this.abort!==activation || activation.signal.aborted)return
      const roomRules = offer ? undefined : this.waitingRooms.find(room => room.code === code)?.config.fieldRules ?? await getRoomFieldRules(code).catch(() => undefined)
      if(this.abort!==activation || activation.signal.aborted)return
      // Online rooms always play the standard forces; only the rule mode can differ.
      const summary: ConditionsSummary = offer?.scenario ? {fieldRules:'classic'} : {fieldRules:roomRules ?? 'classic', forces:{baseTroops:DEFAULT_CONDITIONS.baseTroops,reserve:DEFAULT_CONDITIONS.reserve}}
      if(!await showBattleObjective(activation.signal,offer?.scenario ?? undefined,summary) || activation.signal.aborted)return
      this.setError('Подключаемся…', false)
      if(!await waitForOnlineAdmission(activation.signal)||activation.signal.aborted)return
      const { side, config, ownerUid } = await joinRoom(code, this.nickname)
      saveSession({
        ownerUid,
        roomCode: code,
        side,
        mechanic: 'mechanic1',
        config,
        isHost: false,
      })
      if (this.abort !== activation || activation.signal.aborted) return
      const data: SceneGameData = {
        roomCode: code,
        side,
        nickname: this.nickname,
        config,
        isHost: false,
      }
      void this.goOnline(ctx,'game',data)
    } catch (err) {
      if (this.abort === activation && !activation.signal.aborted) {
        this.setError(this.formatErr(err, 'Ошибка подключения'), true);releaseOnlineAdmission()
      }
    } finally {
      if(this.abort===activation){this.isLoading=false;if(!this.onlineTransition)releaseOnlineAdmission()}
    }
  }

  private async handleJoin(overlay: HTMLElement, input: HTMLInputElement): Promise<void> {
    const code = input.value.trim().toUpperCase()
    if(/^B[A-HJ-NP-Z2-9]{5}$/.test(code)&&this.ctx){
      const ctx=this.ctx,activation=this.abort,owner=auth.currentUser?.uid
      if(!activation)return
      const active=()=>this.ctx===ctx&&this.abort===activation&&!activation.signal.aborted&&auth.currentUser?.uid===owner
      this.closeModal(overlay)
      try{if(await waitForOnlineAdmission(activation.signal)&&active())await this.goOnline(ctx,'brigade',{offline:false,code,nickname:this.nickname||'Комбат'})}
      catch(error){if(active())this.setError((error as Error).message,true)}
      finally{if(active()&&!this.onlineTransition)releaseOnlineAdmission()}
      return
    }
    if (!validInviteCode(code)) {
      input.setAttribute('aria-invalid','true');let error=overlay.querySelector<HTMLElement>('[data-room-code-error]');if(!error){error=document.createElement('p');error.dataset.roomCodeError='';error.setAttribute('role','status');input.after(error)}error.textContent='Введите код боя из 4 или 6 допустимых символов.'
      return
    }
    this.closeModal(overlay)
    await this.handleJoinCode(code)
  }

  private async handleCreate(): Promise<void> {
    const mapId=this.selectedMapId, scenario=this.activeScenario()
    if (!scenario && !isWorkshopMapId(mapId) && getMapDefinition(mapId).availability !== 'all') {
      this.setError('Эта карта пока доступна для учебных боёв.', true)
      return
    }
    if (this.blockNewOnlineSession()) return
    // A guest can join as soon as the room exists.
    const conditions = await this.confirmBattleObjective(scenario,undefined,'online')
    if (!conditions){releaseOnlineAdmission();return}
    this.isLoading = true
    this.createBtn.setBg(0x3388bb)
    this.setError('Создаём бой…', false)
    const activation = this.abort
    const ctx = this.ctx
    if (!activation || !ctx) return

    try {
      if(!await waitForOnlineAdmission(activation.signal)||activation.signal.aborted){this.isLoading=false;this.createBtn.setBg(0x4aaeff);return}
      const { code, side, config, ownerUid } = await createRoom(this.nickname, mapId, scenario, conditions.fieldRules)
      if (this.abort !== activation || activation.signal.aborted) {
        void deleteRoom(code).catch(error => console.error('[LobbyScene] Failed to remove stale room', error))
        return
      }
      saveSession({
        ownerUid,
        roomCode: code,
        side,
        mechanic: 'mechanic1',
        config,
        isHost: true,
      })
      const data: SceneWaitingData = {
        roomCode: code,
        side,
        nickname: this.nickname,
        config,
      }
      void this.goOnline(ctx,'waiting',data)
    } catch (err) {
      if (this.abort === activation && !activation.signal.aborted) {
        this.setError(this.formatErr(err, 'Ошибка соединения. Попробуйте ещё раз.'), true);releaseOnlineAdmission()
        this.isLoading = false
        this.createBtn.setBg(0x4aaeff)
      }
    }
  }

  /** Workshop check → «Условия боя» → briefing with the conditions summary.
   * Resolves with the chosen conditions, or null when the player went back. */
  private async confirmBattleObjective(scenario: BattleScenario | undefined, seed: number | undefined, mode: 'training' | 'online'): Promise<BattleConditions | null> {
    const activation = this.abort
    if (!activation || !this.ctx || this.isLoading) return null
    this.isLoading = true
    try {
      if(isWorkshopMapId(this.selectedMapId)){
        // Workshop diagnostics belong to the workshop group; load them on use.
        const [{assessWorkshopPlayability},{showWorkshopPlayabilityWarning}]=await Promise.all([import('../core/maps/workshopDiagnostics'),import('../ui/workshopPlayabilityWarning')])
        if(this.abort!==activation||activation.signal.aborted)return null
        const check=assessWorkshopPlayability(getMapDefinition(this.selectedMapId),{seed,scenario})
        if(check.issues.length){
          const choice=await showWorkshopPlayabilityWarning(check.issues,activation.signal)
          if(this.abort!==activation||activation.signal.aborted)return null
          if(choice==='edit'){void this.ctx?.manager.goTo('profile',{section:'workshop'});return null}
          if(choice!=='continue')return null
        }
      }
      const live = () => this.abort === activation && !activation.signal.aborted
      // Online rooms: the rule mode only, and only with the released room schema
      // (custom maps and scenarios are classic); otherwise the setup screen is skipped.
      const choose = mode === 'training' || (!scenario && !isWorkshopMapId(this.selectedMapId) && await firebaseTerrainReady() && await firebaseFieldRulesReady())
      if (!live()) return null
      const conditions = choose
        ? await chooseBattleConditions(activation.signal, {online: mode === 'online', scenario, difficulty: this.trainingDifficulty})
        : {...DEFAULT_CONDITIONS}
      if (!conditions || !live()) return null
      const confirmed = await showBattleObjective(activation.signal, scenario, {
        fieldRules: conditions.fieldRules,
        ...(scenario ? {} : {forces: {baseTroops: conditions.baseTroops, reserve: conditions.reserve}}),
        ...(mode === 'training' ? {difficulty: this.trainingDifficulty} : {}),
      })
      return confirmed && live() ? conditions : null
    } finally {
      if (this.abort === activation) this.isLoading = false
    }
  }

  private blockNewOnlineSession(): boolean {
    if (getSession(auth.currentUser?.uid)) {
      this.setError('Сначала продолжите или завершите текущий онлайн-бой', true)
      return true
    }
    if (!getTrainingSession(auth.currentUser?.uid)) return false
    this.setError('Сначала продолжите или завершите сохранённую тренировку', true)
    this.showTrainingContinuation()
    return true
  }

  private updateJoinBtn(): void {
    const count = this.waitingRooms.length
    this.joinBtn.setLabel(count > 0 ? `Войти в бой (${count})` : 'Войти в бой', 0xffffff)
    const commandJoin = document.getElementById('command-join')
    if (commandJoin) commandJoin.textContent = count > 0 ? `Войти в бой · ${count}` : 'Войти по коду'
  }

  private setError(text: string, isError: boolean): void {
    setLocalizedText(this.errorLabel, text)
    this.errorLabel.style.fill = isError ? 0xff5555 : 0xaaaaaa
    const commandError = document.getElementById('command-lobby-error')
    if (commandError) {
      commandError.textContent = text
      commandError.style.color = isError ? '#dc8b78' : '#9aa5a7'
    }
  }

  private formatErr(err: unknown, fallback: string): string {
    const msg = err instanceof Error ? err.message : fallback
    console.error('[LobbyScene]', err)
    return msg.length > 48 ? msg.slice(0, 45) + '…' : msg
  }
}
