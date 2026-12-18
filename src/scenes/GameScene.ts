import {BattlePresentation,protectBattleCanvas} from '../ui/battlePresentation'
import { t as translateText } from '../i18n'
import {releaseOnlineAdmission} from '../game/admission'
import {sameBattleScenario} from '../core/scenario'
import {isWorkshopRoomCode} from '../game/workshopRoomCode'
import {recordBattleFrame,interruptBattleMeasurement} from '../game/battlePerformance'
import {firebaseExhaustionDrawReady} from '../firebase/exhaustionCapability'
import {academyPlayerBriefing} from '../ui/academyPlayerBriefing'
import {enableTrainingLimits} from '../core/mechanics/mechanic1/battle-limits'
import {releaseBattlefieldLayers} from '../core/mechanics/mechanic1/render'
import {hydrateOnlineBattleSnapshot} from '../game/onlineBattleLimits'
import {AcademyPlayerClient,abandonAcademyLesson} from '../game/academy/player-client'
import {playerGameState} from '../game/academy/player-runtime'
import { summarizeArtillery } from '../core/artilleryMetrics'
import {buildEnemyBattleReport} from '../game/enemy/battle-report'
import {recordExperience} from '../game/enemy/experience-sync'
import {aiLessonSnapshot,learnAiLessons,loadAiSchool,schoolPart} from '../game/enemy/lessonStore'
import {applyLessons} from '@core/mechanics/mechanic1/lessons'
import {aiLessonsBriefing} from '../game/doctrine/lessons'
import {EnemyPlanner} from '../game/enemy/planner'
import {trainingEnemyProfile} from '../game/enemy/store'
import {commanderName,validCommander} from '../game/academy/domain'
import {trainingOpponentTuning,TRAINING_COMMANDER_NAME} from '../core/enemy-ai'
import { createCampaignMechanic } from '../game/campaign/mechanic'
import { flipWorkshopView, setWorkshopNorthUp, workshopNorthUp } from '../core/maps/workshopOrientation'
import { isWorkshopMapId } from '../core/maps/types'
import { freeMap, freeMission } from '../core/accessPolicy'
import { getAccessStatus } from '../core/access'
import { showPremium } from '../ui/premium'
import { scenarioChecklist, campaignMinimap, renderCampaignGuide, updateCampaignCoach } from '../game/campaign/scenarioGuide'
import { createCampaignRuntime, updateCampaign, recordCampaignCommand, campaignLabel, campaignOrder, type CampaignRuntime } from '../game/campaign/runtime'
import { commanderFor } from '../game/campaign/characters'
import { MISSIONS, isMissionId, chapterFor } from '../game/campaign/catalog'
import { validScenarioSnapshot } from '../game/campaign/scenarios'
import type { Unsubscribe } from 'firebase/database'
import type { Scene, SceneCtx } from '../engine/scene'
import { onMovesAfter, sendMove, newMoveId } from '../firebase/moves'
import { HostJournalWriter, battleJournalReady } from '../firebase/battleJournalSync'
import { battleStateHash, guestOrderAcceptable, loggedHostPayload } from '../game/battleJournal'
import {OrderedOutbox} from '../game/orderedOutbox'
import {SnapshotFreshness} from '../game/snapshotFreshness'
import {networkSnapshotReceived,presentCommandTimings,lastBattleStatus} from '../game/networkDiagnostics'
import {activateModalFocus} from '../ui/modalFocus'
import {
  finishRoom,
  finishRoomAbandoned,
  ensureRoomFinishedStatus,
  onOpponentPresence,
  onPlayerConnection,
  onRoomResult,
  updatePresence,
} from '../firebase/rooms'
import {
  getCheckpoint,
  onCheckpoint,
  publishCheckpoint,
  type GameCheckpoint,
} from '../firebase/sync'
import type {
  BattleRecord,
  BattleMode,
  ReplayFrame,
  ReplayRecording,
  RoomBattleSummary,
  SceneGameData,
  SceneEndData,
  RoomResult,
} from '../types'
import {
  PROTOCOL_REVISION,
  type GameMove,
  type GridCell,
  type IMechanic,
  type MatchConfig,
  type MatchEndReason,
  type MatchWinner,
  type PlayerAction,
  type Side,
} from '@core/types'
import { mechanic1 } from '@core/mechanics/mechanic1/index'
import type { GameState as Mechanic1GameState } from '@core/mechanics/mechanic1/game-types'
import {
  saveSession,
  clearSession,
  clearTrainingSession,
  clearTrainingSessionIf,
  saveTrainingSession,
} from '../game/session'
import {
  queueBattleRecord,
  recordBattle,
  syncPendingBattleRecords,
} from '../firebase/battles'
import { saveReplay, syncPendingOnlineReplays } from '../firebase/replays'
import {
  canonicalizeReplayTerminalEvent,
  createReplayTracker,
  observeReplayState,
  recordReplayCommand,
  type ReplayTracker,
} from '../game/replayRecorder'
import {
  queueTrainingRecord,
  recordTraining,
  syncPendingTrainingRecords,
} from '../firebase/training'
import {
  deleteReplayDraft,
  getReplayDraft,
  appendReplayDraft,
  putReplayDraft,
  putPendingOnlineReplay,
  type ReplayDraft,
} from '../game/replayStore'
import { auth } from '../firebase/config'
import { captureReplayFrame, captureReplayVisibility, storeReplayFrame } from '../game/replayFrame'
import { announceReplayReady } from '../game/replayReady'
import { readStoredNickname } from '../ui/nickname'
import { selectNewestReplayDraftWithSource } from '../game/replayDraftSelection'
import { getTrainingLevel } from '@core/training'
import { defenseStatus, validMission01 } from '../game/campaign/mission01'
import { restartCampaignAttempt, finishCampaignAttempt, startCampaignAttempt, readCampaign, acknowledgeCampaignResult, markCampaignReplayReady, IS_CAMPAIGN_PREVIEW, type CampaignAttempt, type CampaignResult } from '../game/campaign/progress'
import { campaignDialog } from '../ui/campaignDialog'
import { showCampaignReport } from '../ui/campaignReport'
import { campaignReport, campaignReplayRecord } from '../game/campaign/report'
import { escapeHtml } from '../ui/commandUi'
import { companyCheckpointKey, companyCheckpointRuntime } from '../game/campaign/checkpoint'
import { isCompanyMission } from '../game/campaign/company'
import { battleCellAt, battleCellRect, beginBattleGesture, moveBattleGesture, battleGestureDragged, resolveCapturedSource,
  type BattleGesture, type BattleViewport } from '../core/battleGesture'
import { onCapturedDragMove, handleCapturedDrag, rejectedMoveReason } from '../core/mechanics/mechanic1/input'
import { flashRejectedCell, reportBattleStatus } from '../ui/battleFeedback'
/** Exit tries to confirm the last moves, but never waits longer than this. */
const ACADEMY_EXIT_FLUSH_MS=8000
import { drawBattleGesture } from '../ui/battleGesture'

const DRAG_THRESHOLD = 12
const MAX_STEPS_PER_FRAME = 5
const CHECKPOINT_INTERVAL = 0.2
const REPLAY_FRAME_INTERVAL_TICKS = 10
const REPLAY_LOCAL_WRITE_INTERVAL = 20

function settleWithin<T>(promise: Promise<T>, milliseconds: number): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => resolve(undefined), milliseconds)
    promise.then(
      value => {
        window.clearTimeout(timeout)
        resolve(value)
      },
      error => {
        window.clearTimeout(timeout)
        reject(error)
      },
    )
  })
}

export class GameScene implements Scene {
  private academyPlay:AcademyPlayerClient|null=null
  /** ai-school:1 — the school part of the training commander's lesson snapshot, for the report. */
  private aiSchoolPart:import('../types').AiLessonsSchool|undefined
  private academyNoticeError=''
  private academyWaiting=false
  private academyFatalShown=false
  private academyCommandChanged=false
  private ctx: SceneCtx | null = null
  private abort: AbortController | null = null

  private roomCode = ''
  private mySide: Side = 'blue'
  private isOffline = false
  private exhaustionDrawReady = false
  private isHost = false
  private config!: MatchConfig
  private myNickname = ''
  private battleMode: BattleMode = 'online'
  private recordingId = ''
  private enemyPlanner:EnemyPlanner|null=null
  private trainingStartedAt = 0
  private trainingDifficulty: NonNullable<SceneGameData['trainingDifficulty']> = 'basic'

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private mechanic: IMechanic<any, any> = mechanic1
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private gameState: any = null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private botCtx: any = null

  private renderCtx: CanvasRenderingContext2D | null = null
  private logicalW = 540
  private logicalH = 960
  private fieldH = 864
  private presentation = new BattlePresentation()
  private accumulator = 0
  private checkpointAccumulator = 0

  // Pointer state
  private startFrom: GridCell | null = null
  private startPx = 0
  private startPy = 0
  private isDragging = false
  private activePointerId: number | null = null
  private pointerRect: DOMRect | null = null
  private battleGesture: BattleGesture | null = null
  private isEnding = false
  private finishingRequested = false
  private resultHandled = false
  private inputReady = false
  private menuPaused = false

  // Host-authoritative network state
  private lastMoveKey: string | null = null
  private lastSideSeq: Record<Side, number> = { blue: 0, red: 0 }
  private localMoveSeq = 0
  private lastCheckpointTick = -1
  private checkpointPromise: Promise<void> | null = null
  private hostLastConfirmed=performance.now()
  private hostLastRecoveryAttempt=0
  private hostRecoveryNotice=false
  private checkpointErrorShown = false
  private pendingCommands: GameMove[] = []
  /** Online host: application schedule for the server verdict (null if rules lack it). */
  private journal: HostJournalWriter | null = null
  private guestLastIssued = 0
  private localIssuedTick = 0
  private restoredArtillery = false
  /** No engine step may precede the epoch header: its tick and cursors start the schedule. */
  private journalPending = false
  private commandOutbox:OrderedOutbox<Omit<GameMove,'id'>>|null=null
  private checkpointFreshness=new SnapshotFreshness()
  private staleNotice=false

  // Firebase subscriptions
  private unsubCommands: Unsubscribe | null = null
  private unsubCheckpoint: Unsubscribe | null = null
  private unsubResult: Unsubscribe | null = null
  private unsubPresence: Unsubscribe | null = null
  private unsubConnection: Unsubscribe | null = null
  private presenceInterval: ReturnType<typeof setInterval> | null = null
  private opponentGraceTimer: ReturnType<typeof setTimeout> | null = null
  private opponentConnected = true
  private opponentNickname = ''
  private replayFrames: ReplayFrame[] = []
  private replayTracker: ReplayTracker = createReplayTracker()
  private nextReplayFrameTick = 0
  private replayPersistPromise: Promise<boolean> | null = null
  private replayQueueDurable = false
  private lastLocalReplayFrameCount = 0
  private lastLocalReplayEventCount = 0
  private replayDraftWrite: Promise<void> = Promise.resolve()
  private replayDraftWritesQueued = 0
  private replayDraftClosed = false
  private replayDraftNeedsRebase = false
  private mountGeneration = 0
  private canonicalReplayEnd: { winner: MatchWinner; tick: number; seconds: number } | null = null
  private linkWaiting = false
  private statusSince = 0
  private lastHudUpdate = -1
  private lastFallbackWrite = -Infinity
  private profileUid = ''
  private restoredBotCtx: unknown = null
  private campaign: CampaignAttempt | null = null
  private mission: CampaignRuntime | null = null
  private closeCampaignDialog: (() => void) | null = null
  private campaignBriefedStage = -1
  private campaignDraftDurable = false
  private companyCheckpoint: ReplayDraft | null = null
  private companyCheckpointWrite: Promise<void> = Promise.resolve()

  async mount(ctx: SceneCtx, data: unknown): Promise<void> {
    this.mountGeneration++
    this.ctx = ctx
    this.abort = new AbortController()
    this.resetActivationState()
    this.lastHudUpdate = -1
    this.lastFallbackWrite = -Infinity

    const d = data as SceneGameData
    this.academyPlay=d.academyPlayer?new AcademyPlayerClient(structuredClone(d.academyPlayer),auth.currentUser?.uid??''):null
    this.academyNoticeError='';this.academyWaiting=false;this.academyFatalShown=false
    this.statusSince=performance.now()
    this.academyCommandChanged=false
    if (d.campaign && (!d.offline || d.side !== 'blue' || (d.mechanic && d.mechanic.id !== 'mechanic1')
      || !isMissionId(d.campaign.mission) || d.config.mapId !== MISSIONS[d.campaign.mission].mapId || d.campaign.seed !== d.config.seed || d.campaign.id !== d.trainingId)) {
      throw new Error('Invalid campaign activation')
    }
    // Covers continued sessions as well as lobby/campaign launch buttons.
    const workshop = isWorkshopMapId(d.config.mapId)
    if (workshop && (!d.offline && !isWorkshopRoomCode(d.roomCode) || d.campaign || d.academyPlayer)) throw new Error('Авторская карта доступна в локальной тренировке.')
    if ((!workshop && !freeMap(d.config.mapId)) || (d.campaign && !freeMission(d.campaign.mission))) {
      const activation = this.abort
      try {
        const access = await getAccessStatus(true)
        if (activation.signal.aborted || this.abort !== activation) return
        if (!access.premium) {
          await ctx.manager.goTo(d.campaign ? 'campaign' : 'lobby')
          showPremium()
          return
        }
      } catch {
        if (activation.signal.aborted || this.abort !== activation) return
        await ctx.manager.goTo(d.campaign ? 'campaign' : 'lobby')
        campaignDialog({title:'Не удалось проверить доступ',content:'<p>Проверьте подключение и повторите запуск. Сохранённый бой остаётся доступен для продолжения после проверки.</p>'})
        return
      }
    }
    this.campaign = d.campaign ?? null
    this.mission = null
    this.campaignBriefedStage = -1
    this.campaignDraftDurable = false
    this.companyCheckpoint = null
    this.roomCode = d.roomCode
    this.mySide = d.side
    this.isOffline = d.offline ?? false
    this.exhaustionDrawReady = this.isOffline || isWorkshopRoomCode(d.roomCode)
    if(!this.isOffline && !isWorkshopRoomCode(d.roomCode)){
      const activation=this.abort
      // A terminal reason must be writable in Firebase before an online host emits it.
      void firebaseExhaustionDrawReady().then(ready=>{if(this.abort===activation&&!activation.signal.aborted)this.exhaustionDrawReady=ready})
    }
    this.battleMode = this.isOffline ? 'training' : 'online'
    this.recordingId = this.isOffline
      ? (d.trainingId ?? `TRAIN-${Date.now().toString(36).toUpperCase()}-${d.config.seed.toString(36).toUpperCase()}`)
      : d.roomCode
    this.trainingStartedAt = d.trainingStartedAt ?? Date.now()
    this.trainingDifficulty = d.trainingDifficulty ?? 'basic'
    this.mechanic = this.campaign ? createCampaignMechanic(this.campaign.mission) : d.mechanic ?? mechanic1
    this.config = !this.campaign&&!this.academyPlay&&this.mechanic.id==='mechanic1'?{...d.config,battleLimits:1}:d.config
    this.isHost = this.isOffline || this.config.hostSide === this.mySide
    this.journalPending = !this.isOffline && this.isHost && this.mechanic.id === 'mechanic1' && !isWorkshopRoomCode(d.roomCode)
    if (this.journalPending) void battleJournalReady() // probe during checkpoint restore, not after it
    this.myNickname = (d.nickname ?? readStoredNickname(auth.currentUser?.uid)) || 'Комбат'
    this.opponentNickname = this.isOffline ? getTrainingLevel(this.trainingDifficulty).shortLabel : ''
    this.profileUid = this.campaign && IS_CAMPAIGN_PREVIEW ? 'campaign-preview' : auth.currentUser?.uid ?? 'local-qa'
    if (this.isOffline && !this.campaign && !this.academyPlay) {
      saveTrainingSession({
        ownerUid: this.profileUid,
        trainingId: this.recordingId,
        startedAt: this.trainingStartedAt,
        nickname: this.myNickname,
        difficulty: this.trainingDifficulty,
        config: this.config,
      })
    }

    const { w, h } = this.mechanic.engineSize
    this.logicalW = w
    this.logicalH = h
    this.fieldH = h - this.mechanic.panelH - this.mechanic.topBarH

    ctx.app.resizeViewport(w, h)
    ctx.app.showGame()
    this.renderCtx = ctx.app.gameCanvas.getContext('2d')
    this.gameState = this.academyPlay?playerGameState(this.academyPlay.run):this.mechanic.init(this.mySide, { match: this.config })
    const activation = this.abort
    if (!this.isOffline) {
      saveSession({
        ownerUid: this.profileUid,
        roomCode: this.roomCode,
        side: this.mySide,
        mechanic: d.mechanicId ?? 'mechanic1',
        maxTroops: d.maxTroops,
        config: this.config,
        isHost: this.isHost,
      })
    }
    if (!this.academyPlay && (this.isOffline || this.isHost)) await this.restoreLocalReplayFrames(d.campaignCheckpoint)
    if (this.abort !== activation || activation.signal.aborted) return
    if(!this.campaign&&!this.academyPlay&&this.mechanic.id==='mechanic1')enableTrainingLimits(this.gameState)
    if ((this.isOffline || this.isHost) && this.replayFrames.length === 0) this.captureReplayFrameNow(true)
    this.mechanic.showHud(this.mySide, this.isOffline, this.gameState)
    this.botCtx = this.isOffline && !this.campaign && !this.academyPlay
      ? this.mechanic.createBotCtx(this.trainingDifficulty, this.restoredBotCtx)
      : null
    this.aiSchoolPart=undefined
    if (this.botCtx) {
      const legacyOpponent=!!(this.config.academyCommanderId||this.gameState.match.academyCommanderId)
      if (!this.restoredBotCtx || legacyOpponent || !this.botCtx.tuning) {
        const fresh=!this.restoredBotCtx||legacyOpponent
        const [enemyProfile,school]=await Promise.all([trainingEnemyProfile(),fresh?loadAiSchool():Promise.resolve(undefined)])
        if(this.abort!==activation||activation.signal.aborted)return
        if(legacyOpponent)this.botCtx=this.mechanic.createBotCtx(this.trainingDifficulty)
        this.botCtx.tuning=trainingOpponentTuning(enemyProfile,this.trainingDifficulty)
        // lessonRules:1 — a new battle gets the commander's learned lessons, recorded in its controller.
        // ai-school:1 — the Academy's school is the floor: max(school, personal) per rule.
        if(fresh){applyLessons(this.botCtx,aiLessonSnapshot(enemyProfile.lessons,school));this.aiSchoolPart=schoolPart(school)}
      }
      this.opponentNickname=TRAINING_COMMANDER_NAME
      if(legacyOpponent){
        this.config={...this.config};this.gameState.match={...this.gameState.match}
        delete this.config.academyCommanderId;delete this.config.behaviorProvenance
        delete this.gameState.match.academyCommanderId;delete this.gameState.match.behaviorProvenance
      }
      saveTrainingSession({ownerUid:this.profileUid,trainingId:this.recordingId,startedAt:this.trainingStartedAt,nickname:this.myNickname,difficulty:this.trainingDifficulty,config:this.config})
    }
    if(this.isOffline&&!this.campaign&&!this.academyPlay&&this.mechanic.id==='mechanic1')this.enemyPlanner=new EnemyPlanner()
    if (this.campaign) {
      const saved = this.restoredBotCtx as { campaign?: unknown } | null
      this.mission = createCampaignRuntime(this.gameState, this.campaign, saved?.campaign)
      this.botCtx = { campaign: this.mission }
      if(isCompanyMission(this.campaign.mission)) {
        const checkpoint=await getReplayDraft(companyCheckpointKey(this.profileUid,this.campaign.mission)).catch(()=>null)
        if(this.abort!==activation||activation.signal.aborted)return
        if(companyCheckpointRuntime(checkpoint,this.campaign))this.companyCheckpoint=checkpoint
        this.captureCompanyCheckpoint()
      }
      document.body.classList.add('campaign-battle')
      document.body.classList.toggle('campaign-artillery', MISSIONS[this.campaign.mission].blueArt)
      this.mechanic.updateHud(this.gameState, this.mySide)
      document.querySelectorAll<HTMLButtonElement>('#troop-panel .pct-btn').forEach(button => {
        button.classList.toggle('active', Number(button.dataset.pct) === this.gameState.troopPercent)
      })
    }
    if (this.isOffline || this.isHost) void this.storeLocalReplayFrames(true)
    if (this.isOffline) document.getElementById('opponent-status-name')!.textContent = this.opponentNickname
    // Lessons the commander took into this battle: a tooltip, not an on-screen notice.
    if (this.isOffline && !this.campaign && !this.academyPlay) { const briefing = aiLessonsBriefing(this.botCtx?.lessons); if (briefing) document.getElementById('opponent-status-name')!.title = briefing; else document.getElementById('opponent-status-name')!.removeAttribute('title') }
    this.setupInput(this.abort.signal)
    this.setupGameMenu(this.abort.signal)
    if(this.academyPlay){this.opponentNickname=this.academyPlay.run.opponentLabel;const label=document.getElementById('opponent-status-name')!;label.textContent=this.opponentNickname+' · Задание';label.setAttribute('role','button');label.tabIndex=0;label.addEventListener('click',()=>this.showAcademyObjective(),{signal:this.abort.signal});label.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' ')this.showAcademyObjective()},{signal:this.abort.signal});this.menuPaused=true;this.showAcademyObjective()}
    if (this.campaign && this.mission) {
      const orderLink = document.getElementById('opponent-status-name')!
      orderLink.setAttribute('role', 'button')
      orderLink.setAttribute('tabindex', '0')
      orderLink.setAttribute('aria-label', 'Текущая задача и подсказки')
      orderLink.addEventListener('click', () => this.showCampaignOrder(), { signal: this.abort.signal })
      orderLink.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.showCampaignOrder() }
      }, { signal: this.abort.signal })
      this.updateCampaignLabel()
      if(this.mission.revision===4)this.campaignBriefedStage=this.mission.stage
      updateCampaignCoach(this.gameState,this.mission)
    }
    this.renderFrame()

    if (this.isOffline || this.isHost) {
      window.addEventListener('pagehide', () => { void this.storeLocalReplayFrames(true) }, { signal: activation.signal })
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void this.storeLocalReplayFrames(true)
      }, { signal: activation.signal })
    }

    if (!this.isOffline) {
      const checkpointStatus = await this.restoreCheckpoint(activation.signal)
      if (this.abort !== activation || activation.signal.aborted || !this.ctx || !this.gameState) return
      if (checkpointStatus === 'failed') {
        this.reportStatus('Не удалось восстановить состояние боя. Повторите после восстановления связи.', true)
        this.isEnding = true
        window.setTimeout(() => {
          if (this.abort === activation && !activation.signal.aborted) void ctx.manager.goTo('lobby')
        }, 1200)
        return
      }
      if (this.lastCheckpointTick >= 0) {
        await this.replayDraftWrite.catch(() => undefined)
        await deleteReplayDraft(this.localReplayKey()).catch(error => {
          console.warn('[GameScene] Failed to reset a replay draft after checkpoint rollback', error)
        })
        this.replayFrames = this.replayFrames.filter(frame => frame.tick <= this.lastCheckpointTick)
        this.replayTracker.events = this.replayTracker.events
          .filter(event => event.tick <= this.lastCheckpointTick)
        this.restoreReplayTrackerFromHistory()
        this.lastLocalReplayFrameCount = 0
        this.lastLocalReplayEventCount = 0
        // Replace, rather than append to, any draft whose deletion was blocked
        // by Safari. Otherwise frames after the restored checkpoint can return.
        this.replayDraftNeedsRebase = true
        this.captureReplayFrameNow(true)
        void this.storeLocalReplayFrames(true)
      }
      this.localMoveSeq = Math.max(
        this.lastSideSeq[this.mySide],
        this.readStoredMoveSeq(),
      )
      if(!this.isHost){
        this.localIssuedTick=Math.max(0,Number.parseInt(localStorage.getItem(this.sequenceStorageKey()+':issued')??'0',10)||0)
        try{
          this.commandOutbox=new OrderedOutbox(`combat:commands:v1:${this.profileUid}:${this.roomCode}:${this.config.seed}:${this.mySide}`,localStorage,'Комбат',(text,error)=>this.reportStatus(text,error))
          this.localMoveSeq=Math.max(this.localMoveSeq,...this.commandOutbox.entries.map(e=>e.payload.sideSeq))
          this.acknowledgeCommands()
          void this.flushCommandOutbox()
        }catch(error){this.reportStatus((error as Error).message,true)}
      }
      if(this.journalPending&&await battleJournalReady()){
        // The exhaustion rule is part of the reproducible schedule: resolve it before stepping.
        this.exhaustionDrawReady=await firebaseExhaustionDrawReady()
        if (this.abort !== activation || activation.signal.aborted || !this.gameState) return
        try{this.journal=HostJournalWriter.open(this.roomCode,{t:this.gameState.tick??0,b:this.lastSideSeq.blue,r:this.lastSideSeq.red,x:this.exhaustionDrawReady,k:checkpointStatus==='restored',a:this.restoredArtillery})}
        catch(error){console.warn('[GameScene] Battle journal unavailable',error)}
      }
      if (this.abort !== activation || activation.signal.aborted) return
      this.journalPending = false
      this.setupFirebase(this.myNickname)
      this.inputReady = true
    } else {
      this.inputReady = true
    }
  }

  unmount(): void {
    if(!this.isOffline)releaseOnlineAdmission()
    this.commandOutbox?.close();this.commandOutbox=null
    releaseBattlefieldLayers()
    this.academyPlay?.persist();this.academyPlay=null
    this.enemyPlanner?.dispose();this.enemyPlanner=null
    this.closeCampaignDialog?.()
    this.closeCampaignDialog = null
    this.campaign = null
    this.mission = null
    document.body.classList.remove('campaign-battle','campaign-artillery')
    document.getElementById('campaign-coach')?.remove()
    document.querySelectorAll('.campaign-hint').forEach(el => el.classList.remove('campaign-hint'))
    const orderLink = document.getElementById('opponent-status-name')!
    orderLink.removeAttribute('role')
    orderLink.removeAttribute('tabindex')
    orderLink.removeAttribute('aria-label')
    this.mountGeneration++
    this.resetPointer()
    this.setLinkWaiting(false)
    this.startFrom = null
    this.isDragging = false
    this.cleanupFirebase()
    this.abort?.abort()
    this.abort = null
    this.gameState = null
    this.botCtx = null
    this.mechanic.hideHud()
    this.mechanic.hideEndOverlay?.()
    this.hideGameMenu()
    this.hideOpponentStatus()
    this.ctx = null
    this.renderCtx = null
  }

  update(dt: number): void {
    if (!this.gameState || this.isEnding) { interruptBattleMeasurement?.('Бой завершён.'); return }
    if (this.menuPaused || this.finishingRequested) interruptBattleMeasurement?.('Бой приостановлен.')
    if(this.academyPlay){this.updateAcademyPlayer(dt);return}
    if(this.journalPending){this.accumulator=0;this.renderFrame();return}

    // Freeze the canonical simulation while a result transaction is pending.
    // If Firebase rejects the transaction, `finishingRequested` is cleared and
    // the exact same state can safely resume without a phantom ended replay.
    if (this.finishingRequested) {
      return
    }
    if (this.isOffline && this.menuPaused) {
      return
    }

    if(!this.isOffline&&this.isHost&&performance.now()-this.hostLastConfirmed>8000){
      this.presentation.reset()
      this.accumulator=0
      this.setLinkWaiting(true)
      if(!this.hostRecoveryNotice){this.hostRecoveryNotice=true;this.reportStatus('Передача состояния прервана. Бой приостановлен до восстановления связи.',true)}
      if(!this.checkpointPromise&&performance.now()-this.hostLastRecoveryAttempt>1000){this.hostLastRecoveryAttempt=performance.now();void this.publishCheckpointNow()}
      this.renderFrame();return
    }
    if(!this.isOffline&&!this.isHost){
      void this.flushCommandOutbox()
      if(!this.checkpointFreshness.fresh){
        this.presentation.reset()
        this.accumulator=0
        this.setLinkWaiting(true)
        if(!this.staleNotice){this.staleNotice=true;this.reportStatus('Ожидаем свежие данные ведущего. Бой восстановится после подключения.',true)}
        this.renderFrame();presentCommandTimings();return
      }
    }

    this.setLinkWaiting(false)
    const fixedStep = this.config.tickMs / 1000
    this.accumulator += Math.min(Math.max(dt, 0), 0.25)
    let steps = 0
    while (this.accumulator >= fixedStep && steps < MAX_STEPS_PER_FRAME) {
      if (!this.isOffline && this.isHost) this.flushGuestCommands()
      if(this.mechanic.id==='mechanic1')this.presentation.beforeStep(this.gameState,this.mySide)
      this.mechanic.update(this.gameState, fixedStep, {exhaustionDraw:this.exhaustionDrawReady})
      if (this.campaign && this.mission) {
        const previousPhase = this.mission.phase
        const hadContact = this.mission.firstContactAt !== null
        this.recordBotActions(updateCampaign(this.gameState, this.mission))
        if (previousPhase !== this.mission.phase || (!hadContact && this.mission.firstContactAt !== null)) {
          this.updateCampaignLabel()
          if (this.mission.revision === 2 && !this.startFrom && (this.mission.phase === 'withdrawal' || !hadContact && this.mission.firstContactAt !== null)) this.showCampaignOrder()
        }
      } else if (this.isOffline && this.botCtx) {
        if(this.mechanic.id==='mechanic1')this.enemyPlanner?.battalion(this.gameState,this.botCtx,this.trainingDifficulty)
        const botActions = this.mechanic.updateBot(this.gameState, this.botCtx)
        if (this.mechanic.id === 'mechanic1') this.recordBotActions(botActions)
      }
      if(this.mission?.revision===4&&this.mission.phase!=='complete'&&this.mission.phase!=='failed'&&this.mission.stage!==this.campaignBriefedStage&&!this.startFrom){this.showCampaignOrder()}
      this.accumulator -= fixedStep
      steps++
      this.captureReplayFrameNow()
      if (this.menuPaused || this.mission?.phase === 'complete') break

      if (!this.isOffline && this.isHost) {
        this.checkpointAccumulator += fixedStep
      }
    }
    if (steps === MAX_STEPS_PER_FRAME) {
      this.accumulator = Math.min(this.accumulator, fixedStep)
    }

    if (
      !this.isOffline
      && this.isHost
      && !this.finishingRequested
      && this.checkpointAccumulator >= CHECKPOINT_INTERVAL
    ) {
      this.checkpointAccumulator %= CHECKPOINT_INTERVAL
      void this.publishCheckpointNow()
    }

    if (this.gameState.time - this.lastHudUpdate >= .1 || this.lastHudUpdate < 0) {
      this.mechanic.updateHud(this.gameState, this.mySide)
      if (this.mission) { this.updateCampaignLabel(); updateCampaignCoach(this.gameState, this.mission) }
      this.lastHudUpdate = this.gameState.time
    }
    this.renderFrame()
    presentCommandTimings()
    recordBattleFrame?.(this.campaign ? 'Кампания' : this.isOffline ? 'Комбат · тренировка' : 'Комбат · онлайн',this.ctx!.app.gameCanvas,this.abort!.signal)

    const winner = this.mechanic.getWinner(this.gameState)
    if (this.campaign) {
      if (this.mission?.phase === 'complete' || this.mission?.phase === 'failed' || (winner !== null && winner !== undefined)) {
        void this.finishCampaign(this.mission?.phase === 'complete')
      }
      return
    }
    if (winner === null || winner === undefined) return

    const reason = (this.gameState.endReason ?? 'destroyed') as MatchEndReason
    if (this.isOffline) {
      this.isEnding = true
      void this.endGame({
        winner,
        reason,
        tick: this.gameState.tick ?? 0,
        finishedAt: Date.now(),
      })
    } else if (this.isHost && !this.finishingRequested) {
      this.finishingRequested = true
      void this.finalizeOnlineResult(winner, reason)
    }
  }

  private showAcademyObjective():void{
    if(!this.academyPlay)return
    this.menuPaused=true;this.closeCampaignDialog?.()
    this.closeCampaignDialog=campaignDialog({eyebrow:'КОМБАТ · АКАДЕМИЯ',title:this.academyPlay.run.mode==='lesson'?'Ваш урок':'Ваш матч чемпионата',content:academyPlayerBriefing(this.academyPlay.run),dismissible:false,buttons:[{text:'Продолжить',action:()=>{this.menuPaused=false}}]})
  }
  private updateAcademyPlayer(dt:number):void{
    const client=this.academyPlay!;if(this.menuPaused)return
    this.accumulator+=Math.min(.25,Math.max(0,dt));let steps=0
    while(this.accumulator>=.05&&steps++<MAX_STEPS_PER_FRAME&&client.run.status==='active'&&!client.fatal){this.presentation.beforeStep(this.gameState,this.mySide);client.step();this.accumulator-=.05}
    // A reload of the confirmed match replaces the run and its field.
    if(client.run.runtime&&this.gameState!==client.game){this.gameState=client.game;this.presentation.reset();this.lastHudUpdate=-1}
    this.setAcademyWaiting(client.waiting)
    if(client.fatal){this.isEnding=true;this.showAcademyFatal(client.fatal);return}
    if(client.run.runtime?.scenario?.command?.changed&&!this.academyCommandChanged){this.academyCommandChanged=true;this.showAcademyObjective()}
    if(this.gameState.time-this.lastHudUpdate>=.1||this.lastHudUpdate<0){this.mechanic.updateHud(this.gameState,this.mySide);this.lastHudUpdate=this.gameState.time}
    this.renderFrame()
    if (!this.menuPaused && client.run.status === 'active') recordBattleFrame?.('Комбат · Академия',this.ctx!.app.gameCanvas,this.abort!.signal)
    if(client.error!==this.academyNoticeError){this.academyNoticeError=client.error;if(client.error)this.reportStatus(client.error,true)}
    if(client.run.status==='done'){this.isEnding=true;void this.finishAcademyPlayer()}
  }
  private async finishAcademyPlayer():Promise<void>{
    const client=this.academyPlay;if(!client)return
    try{await client.flush();const result=client.result;if(!result)throw Error('Результат ещё проверяется сервером')
      this.closeCampaignDialog=campaignDialog({eyebrow:'КОМБАТ · АКАДЕМИЯ',title:result.title,content:`<p>${escapeHtml(result.reason)}</p><p>Результат сохранён. ${client.run.mode==='lesson'?'Это результат вашей попытки. Испытания ИИ-комбатов учитываются отдельно.':'Чемпионат продолжится после перерыва между матчами.'}</p>`,dismissible:false,buttons:[{text:'В Академию',action:()=>{void this.ctx?.manager.goTo('academy',{section:client.run.mode==='championship'?'trials':'learning'})}}]})
    }catch(e){this.closeCampaignDialog=campaignDialog({eyebrow:'КОМБАТ · АКАДЕМИЯ',title:'Подтверждение результата',content:`<p>${escapeHtml((e as Error).message)}</p><p>Не удалось получить подтверждение сервера. Повторная проверка вернёт сохранённый результат; очки повторно не начисляются. Можно вернуться в Академию: подтверждение завершится при следующем входе в матч.</p>`,dismissible:false,buttons:[{text:'Повторить сохранение',action:()=>{void this.finishAcademyPlayer()}},{text:'В Академию',action:()=>{this.leaveAcademyPlayer()}}]})}
  }
  /** Wordless status: the opponent dot pulses amber while play waits for the
   * server, so a held match is distinguishable from a frozen screen. */
  private setAcademyWaiting(waiting:boolean):void{
    if(this.academyWaiting===waiting)return
    this.academyWaiting=waiting
    const dot=document.getElementById('opponent-status-dot');if(dot)dot.className=waiting?'reconnecting':'online'
  }
  private showAcademyFatal(message:string):void{
    if(this.academyFatalShown)return
    this.academyFatalShown=true;this.closeCampaignDialog?.()
    this.closeCampaignDialog=campaignDialog({eyebrow:'КОМБАТ · АКАДЕМИЯ',title:'Матч остановлен',content:`<p>${escapeHtml(message)}</p>`,dismissible:false,buttons:[{text:'В Академию',action:()=>{this.leaveAcademyPlayer()}}]})
  }
  /** Leaving never depends on the server: unconfirmed orders stay in the
   * browser and are replayed when the match is opened again. */
  private leaveAcademyPlayer():void{
    const client=this.academyPlay;client?.persist()
    void this.ctx?.manager.goTo('academy',{section:client?.run.mode==='lesson'?'learning':'trials'})
  }
  private async abandonAcademyAttempt():Promise<void>{
    const client=this.academyPlay;if(!client||client.run.mode!=='lesson')return
    this.menuPaused=true;try{await client.flush();await abandonAcademyLesson(client.run.id);await this.ctx?.manager.goTo('academy',{section:'learning'})}catch(e){this.reportStatus((e as Error).message,true)}
  }
  private resetActivationState(): void {
    this.commandOutbox?.close();this.commandOutbox=null;this.checkpointFreshness.reset();this.staleNotice=false
    this.enemyPlanner?.dispose();this.enemyPlanner=null
    this.isEnding = false
    this.finishingRequested = false
    this.resultHandled = false
    this.inputReady = false
    this.menuPaused = false
    this.startFrom = null
    this.isDragging = false
    this.activePointerId = null
    this.pointerRect = null
    this.battleGesture = null
    this.presentation.reset()
    this.accumulator = 0
    this.checkpointAccumulator = 0
    this.lastMoveKey = null
    this.lastSideSeq = { blue: 0, red: 0 }
    this.localMoveSeq = 0
    this.lastCheckpointTick = -1
    this.checkpointPromise = null
    this.checkpointErrorShown = false
    this.hostLastConfirmed=performance.now();this.hostLastRecoveryAttempt=0;this.hostRecoveryNotice=false
    this.pendingCommands = []
    this.journal = null;this.journalPending = false;this.guestLastIssued = 0;this.localIssuedTick = 0;this.restoredArtillery = false
    this.opponentConnected = true
    this.opponentNickname = ''
    this.replayFrames = []
    this.replayTracker = createReplayTracker()
    this.nextReplayFrameTick = 0
    this.replayPersistPromise = null
    this.replayQueueDurable = false
    this.lastLocalReplayFrameCount = 0
    this.lastLocalReplayEventCount = 0
    this.replayDraftWrite = Promise.resolve()
    this.replayDraftWritesQueued = 0
    this.replayDraftClosed = false
    this.replayDraftNeedsRebase = false
    this.canonicalReplayEnd = null
    this.setLinkWaiting(false)
    this.battleMode = 'online'
    this.recordingId = ''
    this.trainingStartedAt = 0
    this.trainingDifficulty = 'basic'
    this.profileUid = ''
    this.restoredBotCtx = null
  }

  // ── Rendering ─────────────────────────────────────────────────────────────

  private renderFrame(): void {
    if (!this.renderCtx || !this.gameState || !this.ctx) return

    const ctx = this.renderCtx
    const dpr = this.ctx.app.dpr

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, this.logicalW, this.logicalH)
    ctx.translate(0, this.mechanic.topBarH)
    const columnPositions=this.presentation.positions(this.gameState,this.mySide,this.accumulator/(this.config.tickMs/1000))
    this.mechanic.render(ctx, this.gameState, this.logicalW, this.fieldH,{columnPositions})
    if(this.academyPlay)this.renderAcademyGuide(ctx)
    if (this.mission) renderCampaignGuide(ctx, this.gameState, this.mission, this.logicalW, this.fieldH)
    if (this.battleGesture && this.pointerRect) {
      const canvas = this.ctx.app.gameCanvas, rect = this.pointerRect
      ctx.setTransform(canvas.width / rect.width, 0, 0, canvas.height / rect.height, 0, 0)
      drawBattleGesture(ctx, this.battleGesture, this.battleViewport(), this.gameState)
    }
  }

  private renderAcademyGuide(ctx:CanvasRenderingContext2D):void{
    const cp=this.academyPlay?.run.runtime?.scenario;if(!cp?.skill)return
    const cw=this.logicalW/10,ch=this.fieldH/20,row=(y:number)=>flipWorkshopView(this.gameState.match.mapId,this.mySide)?19-y:y
    ctx.save();ctx.strokeStyle='#ffdb54';ctx.fillStyle='#ffdb54';ctx.lineWidth=2;ctx.setLineDash([5,4]);const t=cp.skill.target
    ctx.beginPath();ctx.arc((t.x+.5)*cw,(row(t.y)+.5)*ch,Math.min(cw,ch)*.7,0,Math.PI*2);ctx.stroke();ctx.setLineDash([])
    ctx.font='bold 12px sans-serif';ctx.textAlign='center';ctx.fillText(translateText('Цель урока'),(t.x+.5)*cw,(row(t.y)-.35)*ch)
    if(cp.command?.kind===44){ctx.beginPath();ctx.moveTo(0,(row(8)+.5)*ch);ctx.lineTo(this.logicalW,(row(8)+.5)*ch);ctx.stroke()}
    if(cp.command?.kind===46){const p=cp.game.redBases[0];ctx.strokeRect(p.x*cw,row(p.y)*ch,cw,ch)}
    ctx.restore()
  }
  private recordBotActions(actions: PlayerAction[]): void {
    if (!this.gameState) return
    for (const action of actions) {
      const payload = action.payload
      const toX = Number(payload.toX)
      const toY = Number(payload.toY)
      if (!Number.isFinite(toX) || !Number.isFinite(toY)) continue
      const fromX = Number.isFinite(Number(payload.fromX))
        ? Number(payload.fromX)
        : Math.round(this.gameState.redArt.x)
      const fromY = Number.isFinite(Number(payload.fromY))
        ? Number(payload.fromY)
        : Math.round(this.gameState.redArt.y)
      recordReplayCommand(
        this.replayTracker,
        this.gameState,
        'red',
        action,
        { col: fromX, row: fromY },
        { col: toX, row: toY },
        action.type === 'deploy',
        true,
      )
    }
  }

  // ── Input ─────────────────────────────────────────────────────────────────

  private setupInput(signal: AbortSignal): void {
    const canvas = this.ctx!.app.gameCanvas

    protectBattleCanvas(canvas,signal)
    canvas.addEventListener('pointerdown', (event) => this.onPointerDown(event), { signal })
    canvas.addEventListener('pointermove', (event) => this.onPointerMove(event), { signal })
    canvas.addEventListener('pointerup', (event) => this.onPointerUp(event), { signal })
    canvas.addEventListener('pointercancel', (event) => this.onPointerCancel(event), { signal })
    canvas.addEventListener('lostpointercapture', (event) => this.onPointerCancel(event), { signal })
    // A second finger anywhere (including the HUD) cancels the command. It
    // cannot release the first finger onto a stale target or steal its unit.
    window.addEventListener('pointerdown', event => {
      if (this.activePointerId !== null && event.pointerId !== this.activePointerId) this.resetPointer()
    }, { signal, capture: true })
    window.addEventListener('blur', () => this.resetPointer(), { signal })
    window.addEventListener('resize', () => this.resetPointer(), { signal })
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.resetPointer()
    }, { signal })
  }

  private worldFromEvent(event: PointerEvent): { x: number; y: number } {
    const canvas = this.ctx!.app.gameCanvas
    // One layout read per gesture; pointermove must not force a new layout
    // after each HUD update. Resizing cancels the old coordinate mapping.
    const rect = this.pointerRect ?? canvas.getBoundingClientRect()
    return {
      x: (event.clientX - rect.left) / rect.width * this.logicalW,
      y: (event.clientY - rect.top) / rect.height * this.logicalH,
    }
  }

  private battleViewport(): BattleViewport {
    const rect = this.pointerRect!
    return { x: 0, y: this.mechanic.topBarH / this.logicalH * rect.height,
      width: rect.width, height: this.fieldH / this.logicalH * rect.height, side: this.mySide,
      flipRows: flipWorkshopView(this.gameState.match?.mapId,this.mySide) }
  }

  private battlePoint(event: PointerEvent) {
    return { x: event.clientX - this.pointerRect!.left, y: event.clientY - this.pointerRect!.top }
  }

  private onPointerDown(event: PointerEvent): void {
    if (!this.gameState || !this.inputReady || this.isEnding || this.menuPaused || this.activePointerId !== null) return
    if (event.isPrimary === false || (event.pointerType === 'mouse' && event.button !== 0)) return

    this.pointerRect = this.ctx!.app.gameCanvas.getBoundingClientRect()
    this.activePointerId = event.pointerId
    try {
      this.ctx!.app.gameCanvas.setPointerCapture(event.pointerId)
    } catch {
      // Safari may have already cancelled this touch. Do not leave the next
      // gesture locked out by a pointer we can no longer receive events for.
      this.resetPointer()
      return
    }

    const { x, y } = this.worldFromEvent(event)
    const isBattle = this.mechanic.id === 'mechanic1'
    const cell = isBattle ? battleCellAt(this.battlePoint(event), this.battleViewport())
      : this.mechanic.worldToGrid(x, y, this.logicalW, this.logicalH, this.mySide, this.gameState.match?.mapId)
    if (!cell) { this.resetPointer(); return }
    this.battleGesture = isBattle ? beginBattleGesture(this.gameState, event.pointerId, this.battlePoint(event), this.battleViewport()) : null
    this.startFrom = this.battleGesture ? resolveCapturedSource(this.gameState, this.battleGesture.source) : cell
    this.startPx = x
    this.startPy = y
    this.isDragging = false
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.gameState || !this.startFrom || event.pointerId !== this.activePointerId) return

    if (this.battleGesture) {
      moveBattleGesture(this.battleGesture, this.battlePoint(event), this.battleViewport())
      this.isDragging = battleGestureDragged(this.battleGesture)
      if (this.isDragging) onCapturedDragMove(this.gameState, this.battleGesture.source, this.battleGesture.targetCell)
      // The scene paints once on the next animation frame. Pointer events can
      // arrive faster than the display; never repaint the whole field here.
      return
    }

    const { x, y } = this.worldFromEvent(event)
    const dx = x - this.startPx
    const dy = y - this.startPy
    if (this.isDragging || dx * dx + dy * dy > DRAG_THRESHOLD * DRAG_THRESHOLD) {
      this.isDragging = true
      if (this.mechanic.id === 'mechanic1') return
      const to = this.mechanic.worldToGrid(x, y, this.logicalW, this.logicalH, this.mySide, this.gameState.match?.mapId)
      this.mechanic.onDragMove(this.gameState, this.startFrom, to)
    }
  }

  private onPointerCancel(event: PointerEvent): void {
    if (event.pointerId !== this.activePointerId) return
    this.resetPointer()
  }

  private resetPointer(): void {
    const pointerId = this.activePointerId
    // Clear first: releasing capture may synchronously dispatch its lost event.
    this.activePointerId = null
    this.startFrom = null
    this.isDragging = false
    this.pointerRect = null
    this.battleGesture = null
    if (this.gameState) this.mechanic.clearDrag(this.gameState)
    const canvas = this.ctx?.app.gameCanvas
    if (pointerId !== null && canvas?.hasPointerCapture(pointerId)) {
      try { canvas.releasePointerCapture(pointerId) } catch { /* Touch already ended. */ }
    }
  }

  private onPointerUp(event: PointerEvent): void {
    if (!this.gameState || !this.startFrom || event.pointerId !== this.activePointerId) return

    const { x, y } = this.worldFromEvent(event)
    const gesture = this.battleGesture
    if (gesture) moveBattleGesture(gesture, this.battlePoint(event), this.battleViewport())
    const from = gesture ? resolveCapturedSource(this.gameState, gesture.source) : this.startFrom
    // A quick swipe can arrive as down/up when the main thread was busy.
    // Determine intent from the release as well as intermediate move events.
    const dx = x - this.startPx
    const dy = y - this.startPy
    const dragged = gesture ? battleGestureDragged(gesture) : this.isDragging || dx * dx + dy * dy > DRAG_THRESHOLD * DRAG_THRESHOLD
    const to = this.mechanic.id === 'mechanic1' ? battleCellAt(this.battlePoint(event), this.battleViewport())
      : this.mechanic.worldToGrid(x, y, this.logicalW, this.logicalH, this.mySide, this.gameState.match?.mapId)
    const previewBlocked = !!to && this.gameState.dragPathBlocked && this.gameState.dragTo?.col === to.col && this.gameState.dragTo.row === to.row
    const rejectRect = this.pointerRect && to && this.mechanic.id === 'mechanic1' ? { rect: this.pointerRect, view: this.battleViewport() } : null
    // Complete the gesture before command/replay processing, including errors.
    this.resetPointer()
    if (!from || !to || this.menuPaused || this.isEnding) return

    if(!this.isOffline&&this.isHost&&performance.now()-this.hostLastConfirmed>8000){this.reportStatus('Бой приостановлен до восстановления связи. Новый приказ не применён.',true);return}
    const appliesLocally = !this.academyPlay&&(this.isOffline || this.isHost)
    const actionState = appliesLocally ? this.gameState : structuredClone(this.gameState)
    const action = dragged
      ? gesture ? handleCapturedDrag(actionState, gesture.source, to)
        : this.mechanic.id === 'mechanic1' ? null : this.mechanic.handleDrag(actionState, from, to)
      : this.mechanic.handleTap(actionState, gesture ? from : to)

    if (!action && dragged && gesture && gesture.source.kind !== 'artillery' && (from.col !== to.col || from.row !== to.row)) {
      this.reportStatus(rejectedMoveReason(actionState,gesture.source,to,previewBlocked),true)
      this.flashRejectedTarget(to, rejectRect)
    }
    if (!appliesLocally) {
      // Selection and percentage are presentation-only state and stay local.
      this.gameState.selectedBaseId = actionState.selectedBaseId
      this.gameState.troopPercent = actionState.troopPercent
      if (this.gameState.fieldIntel && actionState.fieldIntel) this.gameState.fieldIntel.selectedId = actionState.fieldIntel.selectedId
    }
    if (this.isOffline || this.isHost) {
      recordReplayCommand(
        this.replayTracker,
        this.gameState,
        this.mySide,
        action,
        from,
        to,
        dragged,
      )
      if (action) {
        if (this.mission) recordCampaignCommand(this.gameState, this.mission, action)
        this.captureReplayFrameNow(true)
      }
    }
    if (action) this.submitPlayerAction(action)

    this.startFrom = null
    this.isDragging = false
  }

  private submitPlayerAction(action: PlayerAction): void {
    if(this.academyPlay){this.academyPlay.issue(action);return}
    if (!this.isOffline && this.isHost) this.logHostOrder(action)
    if (this.isOffline || this.isHost) return

    if(!this.checkpointFreshness.fresh){this.reportStatus('Приказ не отправлен: ожидаем свежие данные ведущего.',true);return}
    try{
      if(!this.commandOutbox)throw Error('Очередь приказов недоступна. Перезайдите в бой.')
      const seq=Math.max(this.localMoveSeq,this.readStoredMoveSeq())+1
      // issuedTick never decreases within a side, even after a checkpoint rewind or reload.
      const issuedTick=Math.max(this.localIssuedTick,this.gameState?.tick??0,...this.commandOutbox.entries.map(e=>e.payload.issuedTick))
      const move=this.mechanic.encodeMove(action,this.mySide,{sideSeq:seq,issuedTick})
      this.localIssuedTick=issuedTick;localStorage.setItem(this.sequenceStorageKey()+':issued',String(issuedTick))
      this.commandOutbox.enqueue(newMoveId(this.roomCode),move)
      this.localMoveSeq=seq;this.storeMoveSeq(seq)
      void this.flushCommandOutbox()
    }catch(error){this.reportStatus((error as Error).message,true)}
  }

  /** The host applied its own order at the current tick; log it with its schedule entry. */
  private logHostOrder(action: PlayerAction): void {
    if (!this.journal || !this.gameState || this.gameState.phase !== 'playing') return
    const tick=this.gameState.tick??0,seq=this.lastSideSeq[this.mySide]+1
    const move=this.mechanic.encodeMove({type:action.type,payload:loggedHostPayload(action.type,action.payload as unknown as Record<string,unknown>)} as PlayerAction,this.mySide,{sideSeq:seq,issuedTick:tick})
    this.lastSideSeq[this.mySide]=seq
    this.journal.hostOrder(move,tick)
  }

  private async flushCommandOutbox():Promise<void>{
    try{await this.commandOutbox?.flush(row=>sendMove(this.roomCode,row.payload,row.id,row.attempts>1),()=>auth.currentUser?.uid===this.profileUid&&this.checkpointFreshness.fresh&&!this.finishingRequested&&!this.isEnding)}
    catch(error){this.reportStatus((error as Error).message,true)}
  }
  private acknowledgeCommands():void{
    try{this.commandOutbox?.acknowledge(row=>row.payload.sideSeq<=this.lastSideSeq[this.mySide])}catch(error){this.reportStatus((error as Error).message,true)}
  }

  /** Owner decision of 14 December 2026: no text over the battlefield. Statuses,
   * refusals and sync errors go only to diagnostics the player opens (profile
   * diagnostics and the battle menu). */
  private reportStatus(message: string, error = false): void {
    reportBattleStatus(this.academyPlay ? 'Комбат · Академия' : 'Комбат', message, error)
  }

  /** Wordless cue while the online battle is paused for missing host data. */
  private setLinkWaiting(waiting: boolean): void {
    if (this.linkWaiting === waiting) return
    this.linkWaiting = waiting
    const canvas = this.ctx?.app.gameCanvas
    if (canvas?.style) canvas.style.filter = waiting ? 'saturate(.45) brightness(.82)' : ''
  }

  /** A refused order: brief outline pulse on the target cell, no text. */
  private flashRejectedTarget(cell: GridCell, at: { rect: DOMRect; view: BattleViewport } | null): void {
    if (!at) return
    const box = battleCellRect(cell, at.view)
    flashRejectedCell({ left: at.rect.left + box.x, top: at.rect.top + box.y, width: box.width, height: box.height })
  }

  // ── Game menu ─────────────────────────────────────────────────────────────

  private setupGameMenu(signal: AbortSignal): void {
    const menuBtn = document.getElementById('game-menu-btn')!
    const overlay = document.getElementById('game-menu-overlay')!
    const title = overlay.querySelector('h2')!
    const continueBtn = document.getElementById('game-menu-continue')!
    const exitBtn = document.getElementById('game-menu-exit')!
    let modalCleanup:(()=>void)|undefined
    const closeMenu=()=>{modalCleanup?.();modalCleanup=undefined;overlay.style.display='none';this.menuPaused=false}
    exitBtn.textContent = this.academyPlay?'Сохранить и вернуться в Академию':this.campaign ? 'Сохранить и выйти в кампанию' : 'Завершить бой'

    for (const [id,action] of [
      ['game-menu-checkpoint',()=>{void this.restoreCompanyCheckpoint()}],
      ['game-menu-restart',()=>{void this.restartCampaign(false)}],
      ['game-menu-variant',()=>{void this.restartCampaign(true)}],
      ['game-menu-abort',()=>{if(this.academyPlay){void this.abandonAcademyAttempt();return}if(this.mission?.revision===4)this.mission.failure='Вы завершили попытку. Все ранее полученные награды сохранены.';void this.finishCampaign(false)}],
    ] as const) {
      const button=document.getElementById(id)!
      button.hidden=id==='game-menu-abort'&&this.academyPlay?this.academyPlay.run.mode!=='lesson':id==='game-menu-checkpoint'?!this.companyCheckpoint:!this.campaign
      if(id==='game-menu-abort'&&this.academyPlay)button.textContent='Завершить попытку без зачёта'
      button.addEventListener('click',()=>{closeMenu();action()}, {signal})
    }
    const orientation=document.querySelector<HTMLButtonElement>('#game-menu-north-up')!
    orientation.hidden=this.mySide!=='red' || !isWorkshopMapId(this.gameState.match.mapId)
    orientation.setAttribute('aria-pressed',String(workshopNorthUp()))
    orientation.addEventListener('click',()=>{
      this.resetPointer()
      setWorkshopNorthUp(!workshopNorthUp())
      orientation.setAttribute('aria-pressed',String(workshopNorthUp()))
      this.renderFrame()
    },{signal})
    menuBtn.setAttribute('aria-label','Пауза и управление миссией')
    menuBtn.style.display = 'flex'
    menuBtn.addEventListener('click', () => {
      this.resetPointer()
      title.textContent = this.isOffline ? 'Пауза' : 'Меню'
      interruptBattleMeasurement?.('Открыто меню боя.')
      this.menuPaused = this.isOffline
      document.getElementById('game-menu-checkpoint')!.hidden=!this.companyCheckpoint
      const status=document.getElementById('game-menu-status'),last=lastBattleStatus(this.academyPlay ? 'Комбат · Академия' : 'Комбат')
      const shown=!!last?.error&&last.at>=this.statusSince
      if(status){status.textContent=shown?last!.text:'';status.hidden=!shown}
      overlay.style.display = 'flex'
      modalCleanup?.();modalCleanup=activateModalFocus(overlay,{label:'Меню боя',onClose:closeMenu,signal})
    }, { signal })
    continueBtn.addEventListener('click', () => {
      closeMenu()
    }, { signal })
    exitBtn.addEventListener('click', () => {
      closeMenu()
      void this.exitToLobby()
    }, { signal })
  }

  private async restartCampaign(newVariant:boolean):Promise<void> {
    if(!this.campaign||this.isEnding||!this.ctx)return
    this.menuPaused=true
    try {
      const attempt=restartCampaignAttempt(this.profileUid,this.campaign.id,newVariant)
      this.isEnding=true
      this.replayDraftClosed=true
      const key=this.localReplayKey(), manager=this.ctx.manager
      await this.replayDraftWrite.catch(()=>undefined)
      await deleteReplayDraft(key).catch(()=>undefined)
      try{localStorage.removeItem(key)}catch{/* The new attempt has a different key. */}
      await manager.goTo('game',{roomCode:attempt.id,side:'blue',offline:true,config:attempt.config,
        isHost:true,trainingId:attempt.id,trainingStartedAt:attempt.startedAt,campaign:attempt})
    } catch {
      this.isEnding=false
      this.closeCampaignDialog=campaignDialog({title:'Не удалось перезапустить миссию',content:'<p>Не удалось сохранить новую попытку. Можно вернуться в кампанию и повторить запуск.</p>',buttons:[{text:'В кампанию',action:()=>{void this.ctx?.manager.goTo('campaign')}}]})
    }
  }

  private async exitToLobby(): Promise<void> {
    if (this.isEnding) return
    if(this.academyPlay){this.menuPaused=true;try{await this.academyPlay.flush(ACADEMY_EXIT_FLUSH_MS)}catch(e){this.reportStatus((e as Error).message,true)}this.leaveAcademyPlayer();return}
    if (this.campaign) {
      this.isEnding = true
      this.captureReplayFrameNow(true)
      this.campaignDraftDurable = false
      await this.storeLocalReplayFrames(true)
      if (!this.campaignDraftDurable) {
        this.isEnding = false
        this.menuPaused = true
        this.closeCampaignDialog = campaignDialog({ title: 'Не удалось сохранить бой',
          content: '<p>Браузер не сохранил данные. Освободите место или разрешите хранение данных сайта. Бой остаётся на паузе.</p>',
          buttons: [{ text: 'Повторить сохранение', action: () => { void this.exitToLobby() } },
            { text: 'Вернуться в бой', secondary: true, action: () => { this.menuPaused = false } }],
        })
        return
      }
      await this.ctx?.manager.goTo('campaign')
      return
    }
    const activation = this.abort
    if (!activation) return
    this.isEnding = true
    const roomCode = this.roomCode
    const mySide = this.mySide
    const isOffline = this.isOffline
    const tick = this.gameState?.tick ?? 0
    const initialSummary = this.buildRoomSummary(false)
    if (!isOffline) {
      try {
        const result = await finishRoomAbandoned(
          roomCode,
          mySide,
          tick,
          initialSummary,
        )
        this.prepareReplayEnd(
          result.winner,
          result.reason,
          result.tick,
          result.summary?.durationSeconds,
        )
        const replaySummary = this.buildRoomSummary(true)
        const replayPromise = this.persistReplay()
        void replayPromise.then(replayAvailable => {
          if (replayAvailable) {
            return finishRoom(
              roomCode,
              result.winner,
              result.reason,
              result.tick,
              replaySummary,
            )
          }
          return undefined
        }).catch(error => console.error('[GameScene] Failed to attach replay', error))
        if (this.abort === activation && !activation.signal.aborted) {
          await this.handleRoomResult(result, activation)
        }
        return
      } catch (error) {
        console.error('[GameScene] Failed to finish abandoned room', error)
        if (this.abort === activation && !activation.signal.aborted) {
          this.isEnding = false
          this.reportStatus('Не удалось завершить бой. Проверьте связь и повторите.', true)
        }
        return
      }
    } else {
      this.prepareReplayEnd('draw', 'abandoned')
      await this.endGame({
        winner: 'draw',
        reason: 'abandoned',
        tick,
        finishedAt: Date.now(),
      }, activation)
      return
    }
  }

  private hideGameMenu(): void {
    this.menuPaused = false
    document.getElementById('game-menu-btn')!.style.display = 'none'
    document.getElementById('game-menu-overlay')!.style.display = 'none'
  }

  private updateCampaignLabel(): void {
    if (!this.mission) return
    document.getElementById('opponent-status-name')!.textContent = campaignLabel(this.mission)
  }

  private captureCompanyCheckpoint(): void {
    if(!this.campaign||!isCompanyMission(this.campaign.mission)||this.mission?.revision!==4
      ||this.mission.phase==='complete'||this.mission.phase==='failed')return
    const old=companyCheckpointRuntime(this.companyCheckpoint,this.campaign)
    if(old&&old.stage>=this.mission.stage)return
    this.captureReplayFrameNow(true)
    const checkpoint:ReplayDraft=structuredClone({revision:2,frames:this.replayFrames,events:this.replayTracker.events,
      savedAt:Date.now(),snapshot:this.mechanic.createSnapshot?.(this.gameState),
      botCtx:{campaign:this.mission,checkpointAttempt:this.campaign.id}})
    this.companyCheckpoint=checkpoint
    const key=companyCheckpointKey(this.profileUid,this.campaign.mission)
    this.companyCheckpointWrite=this.companyCheckpointWrite.catch(()=>undefined).then(()=>putReplayDraft(key,checkpoint)).catch(error=>{
      // The in-memory retry remains available even if browser storage is full.
      console.warn('[campaign] Stage checkpoint is available for this session only',error)
    })
  }

  private async restoreCompanyCheckpoint(): Promise<void> {
    if(!this.ctx||!this.campaign||!this.companyCheckpoint||!companyCheckpointRuntime(this.companyCheckpoint,this.campaign))return
    const checkpoint=structuredClone(this.companyCheckpoint),previousEnding=this.isEnding
    this.menuPaused=true;this.isEnding=true;this.replayDraftClosed=true
    try {
      await this.replayDraftWrite.catch(()=>undefined)
      await this.companyCheckpointWrite
      const progress=readCampaign(this.profileUid,chapterFor(this.campaign.mission))
      const attempt=progress.active?.id===this.campaign.id?this.campaign:startCampaignAttempt(this.profileUid,true,this.campaign.mission)
      if(progress.pendingReport)acknowledgeCampaignResult(this.profileUid,progress.pendingReport)
      checkpoint.savedAt=Date.now()
      ;(checkpoint.botCtx as {checkpointAttempt:string}).checkpointAttempt=attempt.id
      await this.ctx.manager.goTo('game',{roomCode:attempt.id,side:'blue',offline:true,config:attempt.config,isHost:true,
        trainingId:attempt.id,trainingStartedAt:attempt.startedAt,campaign:attempt,campaignCheckpoint:checkpoint})
    } catch {
      this.isEnding=previousEnding;this.replayDraftClosed=false
      this.closeCampaignDialog=campaignDialog({title:'Не удалось повторить этап',content:'<p>Контрольная точка осталась в памяти. Повторите запуск или вернитесь в кампанию.</p>',
        buttons:[{text:'Повторить',action:()=>{void this.restoreCompanyCheckpoint()}},{text:'В кампанию',secondary:true,action:()=>{void this.ctx?.manager.goTo('campaign')}}]})
    }
  }

  private showCampaignOrder(): void {
    if (!this.mission || !this.gameState) return
    this.closeCampaignDialog?.()
    this.menuPaused = true
    this.captureCompanyCheckpoint()
    const order = campaignOrder(this.mission)
    if (this.mission.revision === 4) this.mission.lastHintAt = this.gameState.gameTime
    if(this.mission.revision===4)this.campaignBriefedStage=this.mission.stage
    const plan=campaignMinimap(this.campaign!.mission,this.mission.revision===4?this.mission.stage:0)
    const objectives=this.mission.revision===4?scenarioChecklist(this.gameState,this.mission):''
    this.closeCampaignDialog = campaignDialog({ title: order.title, eyebrow: `${commanderFor(this.campaign!.mission).label.toUpperCase()} · СВЯЗЬ`,
      content: `<p class="campaign-quote">${escapeHtml(order.text)}</p>${plan}${objectives}<p class="campaign-small">${escapeHtml(order.help)}</p>`,
      buttons: [{ text: 'Есть!', action: () => {} }],
      onClose: () => { this.menuPaused = false; this.closeCampaignDialog = null },
    })
  }

  private async finishCampaign(success: boolean): Promise<void> {
    if (!this.campaign || this.isEnding || !this.gameState) return
    this.isEnding = true
    this.closeCampaignDialog?.()
    let result: CampaignResult = {
      attemptId: this.campaign.id, mission: this.campaign.mission, seed: this.campaign.seed, success, battleWon: this.gameState.winner === 'blue',
      duration: this.gameState.gameTime, losses: this.gameState.stats.casualties.blue,
      enemyLosses: this.gameState.stats.casualties.red, finishedAt: Date.now(),
      responseSeconds: this.mission?.supportIssuedAt != null && this.mission.firstContactAt != null ? Math.max(0, this.mission.supportIssuedAt - this.mission.firstContactAt) : null,
      scoutsRetained: defenseStatus(this.gameState, true).count, rearTroops: Math.floor(defenseStatus(this.gameState, true).rearTroops), pursued: this.mission?.pursued,
    }
    if (this.mission?.revision === 4) {
      const r = this.mission
      result = {...result, company:r.company, reason: r.failure, events: r.events, evacuated: r.evacuated, initialCohort: r.initialCohort, completedStages:r.completedStages, shots: r.shots, moves: r.moves, earlyContact: r.earlyContact, neutralizedBy: this.gameState.redArt.neutralizedBy}
    }
    const ownerUid = this.profileUid
    const replayId = campaignReplayRecord(result).id
    this.prepareReplayEnd(success ? 'blue' : 'red', this.gameState.endReason ?? 'abandoned')
    result = { ...result, replayId, replayAvailable: false }
    try {
      // Campaign goals and career are independent of online results and rating.
      const previous = readCampaign(ownerUid,chapterFor(result.mission??'01')).lastResult
      const saved = finishCampaignAttempt(ownerUid, result)
        ?? (previous?.attemptId === result.attemptId ? previous : null)
      if (!saved) throw new Error('Campaign attempt changed before its report was saved')
      result = saved
    } catch {
      this.isEnding = false
      this.menuPaused = true
      this.closeCampaignDialog = campaignDialog({ title: 'Не удалось сохранить результат',
        content: '<p>Освободите место в хранилище браузера и попробуйте ещё раз. Результат боя сохранён в памяти.</p>',
        dismissible: false,
        buttons: [{ text: 'Повторить сохранение', action: () => { void this.finishCampaign(success) } }],
      })
      return
    }
    // Commit the mission before replay persistence can remove its recovery draft.
    const replayPromise = this.persistReplay(replayId)
    const replayAvailable = (await settleWithin(replayPromise, 1800).catch(() => false)) ?? false
    if (replayAvailable) {
      try { result = markCampaignReplayReady(ownerUid, result.attemptId, replayId) ?? { ...result, replayAvailable: true } }
      catch { result = { ...result, replayAvailable: true } }
    }
    const archive = (finished: CampaignResult): void => {
      const record = campaignReplayRecord(finished)
      queueTrainingRecord(record, ownerUid)
      void recordTraining(record, ownerUid).catch(() => { /* Local archive is queued for sync. */ })
    }
    archive(result)
    if (!replayAvailable) {
      const attemptId = result.attemptId
      void replayPromise.then(saved => {
        if (!saved) return
        const updated = markCampaignReplayReady(ownerUid, attemptId, replayId)
        if (!updated) return
        archive(updated)
        // Do not reopen a dismissed report or disturb a later attempt.
        if (this.campaign?.id === attemptId && this.isEnding && this.closeCampaignDialog) this.showFinishedCampaign(updated)
      }).catch(error => console.warn('[campaign] Replay metadata remains in the local archive', error))
    }
    this.showFinishedCampaign(result)
  }

  private showFinishedCampaign(result: CampaignResult): void {
    if (!this.ctx) return
    this.closeCampaignDialog?.()
    const progress = readCampaign(this.profileUid,chapterFor(this.campaign?.mission??'01'))
    this.closeCampaignDialog = showCampaignReport(result, progress.completed, {
      onClose: () => { this.closeCampaignDialog = null },
      accept: () => {
        acknowledgeCampaignResult(this.profileUid, result.attemptId)
        void this.ctx?.manager.goTo('campaign', { selectedMission: campaignReport(result, progress.completed).selectedMission })
      },
      replay: () => { void this.ctx?.manager.goTo('replay', { record: campaignReplayRecord(result), campaignResult: result }) },
      retry: () => { void this.retryFinishedCampaign(result, false) },
      another: () => { void this.retryFinishedCampaign(result, true) },
      ...(this.companyCheckpoint?{checkpoint:()=>{void this.restoreCompanyCheckpoint()}}:{}),
    })
  }

  private async retryFinishedCampaign(result: CampaignResult, newVariant: boolean): Promise<void> {
    if (!this.ctx) return
    try {
      acknowledgeCampaignResult(this.profileUid, result.attemptId)
      const attempt = startCampaignAttempt(this.profileUid, !newVariant, result.mission ?? '01')
      await this.ctx.manager.goTo('game', { roomCode: attempt.id, side: 'blue', offline: true, config: attempt.config,
        isHost: true, trainingId: attempt.id, trainingStartedAt: attempt.startedAt, campaign: attempt })
    } catch {
      this.closeCampaignDialog = campaignDialog({ title: 'Не удалось начать новую попытку', dismissible: false,
        content: '<p>Итог предыдущей миссии сохранён. Проверьте доступ к хранилищу и повторите запуск.</p>',
        buttons: [{ text: 'К отчёту', action: () => this.showFinishedCampaign(result) }],
      })
    }
  }

  // ── Firebase and authority ────────────────────────────────────────────────

  private async restoreCheckpoint(signal: AbortSignal): Promise<'restored' | 'missing' | 'failed'> {
    const roomCode = this.roomCode
    const targetState = this.gameState
    try {
      const checkpoint = await getCheckpoint(roomCode)
      if (
        signal.aborted
        || this.roomCode !== roomCode
        || this.gameState !== targetState
      ) return 'failed'
      if (checkpoint) {
        if (!this.checkpointMatches(checkpoint)) return 'failed'
        if (!this.applyCheckpoint(checkpoint)) return 'failed'
        return 'restored'
      }
      return 'missing'
    } catch (error) {
      console.error('[GameScene] Failed to restore checkpoint', error)
      return 'failed'
    }
  }

  private setupFirebase(myNickname: string): void {
    const activation = this.abort
    if (!activation) return
    const roomCode = this.roomCode
    const mySide = this.mySide
    const opponentSide: Side = this.mySide === 'blue' ? 'red' : 'blue'

    if (this.isHost) {
      this.unsubCommands = onMovesAfter(roomCode, this.lastMoveKey, (move) => {
        if (this.abort !== activation || activation.signal.aborted) return
        this.processGuestCommand(move)
      })
      void this.publishCheckpointNow()
    } else {
      this.unsubCheckpoint = onCheckpoint(roomCode, (checkpoint) => {
        if (this.abort !== activation || activation.signal.aborted) return
        if (
          checkpoint
          && checkpoint.tick > this.lastCheckpointTick
          && this.checkpointMatches(checkpoint)
        ) {
          if (this.applyCheckpoint(checkpoint)) this.accumulator = 0
          else this.reportStatus('Не удалось обновить поле боя. Перезайдите в бой.', true)
        }
      }, error => {
        if (this.abort !== activation || activation.signal.aborted) return
        console.error('[GameScene] Failed to receive checkpoint', error)
        this.reportStatus('Не удаётся получить состояние боя. Проверьте связь и перезайдите в бой.', true)
      })
    }

    this.unsubResult = onRoomResult(roomCode, (result) => {
      if (result && this.abort === activation && !activation.signal.aborted) {
        void this.handleRoomResult(result, activation)
      }
    })

    this.unsubConnection = onPlayerConnection(
      roomCode,
      mySide,
      myNickname,
      error => console.error('[GameScene] Failed to restore presence', error),
    )

    if (this.isHost) this.setupLeaveButton(activation, opponentSide)
    this.showOpponentStatus('', false, false)
    this.unsubPresence = onOpponentPresence(roomCode, opponentSide, ({ connected, nickname, lastSeen }) => {
      if (this.abort !== activation || activation.signal.aborted) return
      this.handleOpponentPresence(nickname, connected, lastSeen)
    })

    this.presenceInterval = setInterval(() => {
      if (this.abort !== activation || activation.signal.aborted) return
      void updatePresence(roomCode, mySide).catch(error => {
        console.error('[GameScene] Failed to update heartbeat', error)
      })
    }, 5000)
  }

  private processGuestCommand(move: GameMove): void {
    if (!this.gameState) return
    if (
      this.finishingRequested
      || this.gameState.phase !== 'playing'
      || move.protocolRevision !== PROTOCOL_REVISION
      || move.side === this.mySide
      || move.side !== (this.mySide === 'blue' ? 'red' : 'blue')
      || !Number.isSafeInteger(move.sideSeq)
      || move.sideSeq <= 0
      || move.sideSeq <= this.lastSideSeq[move.side]
      || !this.isValidGuestCommand(move)
    ) return

    if(this.pendingCommands.some(row=>row.side===move.side&&row.sideSeq===move.sideSeq))return
    this.pendingCommands.push(move)
    this.checkpointAccumulator = CHECKPOINT_INTERVAL
  }

  private flushGuestCommands(): void {
    if (!this.gameState || this.gameState.phase !== 'playing') {
      this.pendingCommands = []
      return
    }
    const commands = this.pendingCommands.splice(0).sort((a,b)=>a.sideSeq-b.sideSeq)
    let acceptedAny = false
    for (const command of commands) {
      if(command.sideSeq<=this.lastSideSeq[command.side])continue
      // ТЗ п.1: an order with a lower issuedTick than the last accepted one is rejected.
      if(!guestOrderAcceptable(command,{seq:this.lastSideSeq[command.side],issued:this.guestLastIssued}))continue
      const payload = command.payload as unknown as Record<string, number>
      const accepted = this.mechanic.applyOpponentMove(this.gameState, command) !== false
      // The persisted cursor acknowledges processing, never merely receipt.
      this.lastSideSeq[command.side]=command.sideSeq;this.guestLastIssued=command.issuedTick
      if(command.id)this.journal?.guestOrder(command.id,this.gameState.tick??0)
      if(command.id&&(!this.lastMoveKey||command.id>this.lastMoveKey))this.lastMoveKey=command.id
      acceptedAny ||= accepted
      recordReplayCommand(
        this.replayTracker,
        this.gameState,
        command.side,
        { type: command.type, payload: command.payload as unknown as Record<string, unknown> },
        {
          col: Number.isFinite(payload.fromX) ? payload.fromX : Math.round(
            command.side === 'blue' ? this.gameState.blueArt.x : this.gameState.redArt.x,
          ),
          row: Number.isFinite(payload.fromY) ? payload.fromY : Math.round(
            command.side === 'blue' ? this.gameState.blueArt.y : this.gameState.redArt.y,
          ),
        },
        { col: payload.toX, row: payload.toY },
        command.type !== 'art_move',
        accepted,
      )
    }
    if (acceptedAny) this.captureReplayFrameNow(true)
  }

  private isValidGuestCommand(move: GameMove): boolean {
    if (!Number.isSafeInteger(move.issuedTick) || move.issuedTick < 0) return false
    const payload = move.payload as unknown as Record<string, unknown>
    const isCell = (x: unknown, y: unknown) => (
      Number.isSafeInteger(x)
      && Number.isSafeInteger(y)
      && (x as number) >= 0
      && (x as number) < 10
      && (y as number) >= 0
      && (y as number) < 20
    )
    if (move.type === 'deploy') {
      return isCell(payload.fromX, payload.fromY)
        && isCell(payload.toX, payload.toY)
        && [25, 50, 75, 100].includes(payload.percentage as number)
    }
    if (move.type === 'artillery') {
      return isCell(payload.toX, payload.toY)
    }
    if (move.type === 'art_move') {
      return isCell(payload.toX, payload.toY)
    }
    return false
  }

  private checkpointMatches(checkpoint: GameCheckpoint): boolean {
    if (!checkpoint.state || typeof checkpoint.state !== 'object') return false
    const state = checkpoint.state as { match?: Partial<MatchConfig> }
    const match = state.match
    return !!match
      && match.protocolRevision === this.config.protocolRevision
      && match.rulesRevision === this.config.rulesRevision
      && match.terrainRules === this.config.terrainRules
      && match.fieldRules === this.config.fieldRules
      && JSON.stringify(match.forces) === JSON.stringify(this.config.forces)
      && match.mapId === this.config.mapId
      && match.mapRevision === this.config.mapRevision
      && match.seed === this.config.seed
      && match.hostSide === this.config.hostSide
      && sameBattleScenario(match.scenario,this.config.scenario)
  }

  private applyCheckpoint(checkpoint: GameCheckpoint): boolean {
    const rewound=checkpoint.tick<(this.gameState?.tick??0)
    const hydrated=this.mechanic.id==='mechanic1'&&!this.isOffline
      ?hydrateOnlineBattleSnapshot(this.gameState,checkpoint.state,this.mySide)
      :this.mechanic.hydrateSnapshot?.(this.gameState,checkpoint.state,this.mySide)
    if (!hydrated) return false
    this.restoredArtillery=JSON.stringify(checkpoint.state).includes('"artilleryMetrics"')
    this.presentation.reset()
    this.lastCheckpointTick = checkpoint.tick
    this.lastMoveKey = checkpoint.lastMoveKey ?? null
    this.lastSideSeq = {
      blue: checkpoint.lastSideSeq?.blue ?? 0,
      red: checkpoint.lastSideSeq?.red ?? 0,
    }
    this.checkpointFreshness.confirm();networkSnapshotReceived(rewound)
    this.staleNotice=false
    this.acknowledgeCommands()
    return true
  }

  private async publishCheckpointNow(force = false): Promise<void> {
    if (
      this.isOffline
      || !this.isHost
      || !this.gameState
      || !this.mechanic.createSnapshot
    ) return
    if (this.checkpointPromise) {
      await this.checkpointPromise
      if (!force) return
    }

    const checkpoint: GameCheckpoint = {
      tick: this.gameState.tick ?? 0,
      lastMoveKey: this.lastMoveKey,
      lastSideSeq: { ...this.lastSideSeq },
      state: this.mechanic.createSnapshot(this.gameState),
      updatedAt: Date.now(),
    }
    const activation = this.abort
    const request = publishCheckpoint(this.roomCode, checkpoint)
      .then(() => {
        if (this.abort === activation && !activation?.signal.aborted){this.checkpointErrorShown=false;this.hostLastConfirmed=performance.now();networkSnapshotReceived();this.hostRecoveryNotice=false}
      })
      .catch((error) => {
        console.error('[GameScene] Failed to publish checkpoint', error)
        if (this.abort === activation && !activation?.signal.aborted && !this.checkpointErrorShown) {
          this.checkpointErrorShown = true
          this.reportStatus('Не удаётся передать состояние боя сопернику. Проверьте связь.', true)
        }
      })
      .finally(() => {
        if (this.checkpointPromise === request) this.checkpointPromise = null
      })
    this.checkpointPromise = request
    await request
  }

  private cleanupFirebase(): void {
    this.unsubCommands?.()
    this.unsubCommands = null
    this.unsubCheckpoint?.()
    this.unsubCheckpoint = null
    this.unsubResult?.()
    this.unsubResult = null
    this.unsubPresence?.()
    this.unsubPresence = null
    this.unsubConnection?.()
    this.unsubConnection = null
    this.clearOpponentGraceTimer()
    if (this.presenceInterval !== null) {
      clearInterval(this.presenceInterval)
      this.presenceInterval = null
    }
  }

  private sequenceStorageKey(): string {
    return `bc_move_seq:${this.roomCode}:${this.mySide}`
  }

  private readStoredMoveSeq(): number {
    const value = Number.parseInt(localStorage.getItem(this.sequenceStorageKey()) ?? '0', 10)
    return Number.isFinite(value) && value > 0 ? value : 0
  }

  private storeMoveSeq(value: number): void {
    localStorage.setItem(this.sequenceStorageKey(), String(value))
  }

  // ── Opponent status ───────────────────────────────────────────────────────

  private showOpponentStatus(nickname: string, connected: boolean, canFinish: boolean): void {
    if (nickname) document.getElementById('opponent-status-name')!.textContent = nickname
    document.getElementById('opponent-status-dot')!.className = connected ? 'online' : 'reconnecting'
    document.getElementById('opponent-leave-btn')!.style.display = !connected && canFinish
      ? 'inline-block'
      : 'none'
  }

  private handleOpponentPresence(nickname: string, connected: boolean, lastSeen: number): void {
    this.opponentConnected = connected
    if (nickname) this.opponentNickname = nickname
    this.clearOpponentGraceTimer()
    this.showOpponentStatus(this.opponentNickname, connected, false)
    if (connected) return

    const elapsed = lastSeen > 0 ? Date.now() - lastSeen : 0
    const delay = Math.max(0, 20_000 - elapsed)
    this.opponentGraceTimer = setTimeout(() => {
      this.opponentGraceTimer = null
      if (!this.opponentConnected && !this.isEnding) {
        this.showOpponentStatus(this.opponentNickname, false, this.isHost)
      }
    }, delay)
  }

  private clearOpponentGraceTimer(): void {
    if (this.opponentGraceTimer !== null) {
      clearTimeout(this.opponentGraceTimer)
      this.opponentGraceTimer = null
    }
  }

  private hideOpponentStatus(): void {
    this.clearOpponentGraceTimer()
    document.getElementById('opponent-status-dot')!.className = ''
    document.getElementById('opponent-status-name')!.textContent = '—'
    document.getElementById('opponent-leave-btn')!.style.display = 'none'
  }

  private setupLeaveButton(activation: AbortController, opponentSide: Side): void {
    document.getElementById('opponent-leave-btn')!.addEventListener('click', () => {
      if (
        !this.isHost
        || this.opponentConnected
        || this.abort !== activation
        || activation.signal.aborted
        || this.finishingRequested
        || this.isEnding
      ) return
      this.finishingRequested = true
      const roomCode = this.roomCode
      const tick = this.gameState?.tick ?? 0
      const initialSummary = this.buildRoomSummary(false)
      void finishRoomAbandoned(
        roomCode,
        opponentSide,
        tick,
        initialSummary,
      )
        .then((result) => {
          this.prepareReplayEnd(
            result.winner,
            result.reason,
            result.tick,
            result.summary?.durationSeconds,
          )
          const replaySummary = this.buildRoomSummary(true)
          const replayPromise = this.persistReplay()
          void replayPromise.then(replayAvailable => {
            if (replayAvailable) {
              return finishRoom(
                roomCode,
                result.winner,
                result.reason,
                result.tick,
                replaySummary,
              )
            }
            return undefined
          }).catch(error => console.error('[GameScene] Failed to attach replay', error))
          if (this.abort === activation && !activation.signal.aborted) {
            return this.handleRoomResult(result, activation)
          }
          return undefined
        })
        .catch((error) => {
          if (this.abort === activation && !activation.signal.aborted) {
            this.finishingRequested = false
          }
          console.error('[GameScene] Failed to finish disconnected room', error)
        })
    }, { signal: activation.signal })
  }

  // ── End game ──────────────────────────────────────────────────────────────

  private async finalizeOnlineResult(winner: MatchWinner, reason: MatchEndReason): Promise<void> {
    const activation = this.abort
    if (!activation) return
    const roomCode = this.roomCode
    const tick = this.gameState?.tick ?? 0
    const initialSummary = this.buildRoomSummary(false)
    // Preserve the final live state before the transaction. The recorder is
    // sealed only after Firebase returns the accepted canonical result.
    void this.storeLocalReplayFrames(true)
    void this.publishCheckpointNow(true)
    if (this.journal && this.gameState) {
      const journal=this.journal
      await settleWithin(battleStateHash(this.gameState).then(hash=>journal.final(tick,hash)),1500).catch(()=>undefined)
    }
    try {
      const result = await finishRoom(
        roomCode,
        winner,
        reason,
        tick,
        initialSummary,
      )
      this.prepareReplayEnd(
        result.winner,
        result.reason,
        result.tick,
        result.summary?.durationSeconds,
      )
      const replaySummary = this.buildRoomSummary(true)
      const replayPromise = this.persistReplay()
      void this.publishCheckpointNow(true)
      void replayPromise.then(replayAvailable => {
        if (replayAvailable && !result.summary?.replayAvailable) {
          return finishRoom(
            roomCode,
            result.winner,
            result.reason,
            result.tick,
            replaySummary,
          )
        }
        return undefined
      }).catch(error => console.error('[GameScene] Failed to attach replay', error))
      if (this.abort === activation && !activation.signal.aborted) {
        await this.handleRoomResult(result, activation)
      }
    } catch (error) {
      if (this.abort === activation && !activation.signal.aborted) {
        this.finishingRequested = false
      }
      console.error('[GameScene] Failed to finalize result', error)
    }
  }

  private async handleRoomResult(result: RoomResult, activation: AbortController): Promise<void> {
    if (this.abort !== activation || activation.signal.aborted) return
    if (this.resultHandled) return
    this.resultHandled = true
    this.isEnding = true
    await this.endGame(result, activation)
  }

  private async endGame(result: RoomResult, activation = this.abort): Promise<void> {
    if (!activation || this.abort !== activation || activation.signal.aborted) return
    this.cleanupFirebase()

    const ctx = this.ctx
    const gameState = this.gameState
    if (!ctx || !gameState) return
    const session = {
      roomCode: this.roomCode,
      mySide: this.mySide,
      isOffline: this.isOffline,
      isHost: this.isHost,
      battleMode: this.battleMode,
      recordingId: this.recordingId,
      trainingDifficulty: this.trainingDifficulty,
      academyCommanderId: this.isOffline&&!this.campaign&&validCommander(this.config.academyCommanderId)?this.config.academyCommanderId:undefined,
      behaviorProvenance: this.isOffline&&!this.campaign?this.config.behaviorProvenance:undefined,
      academySkillChecks: this.isOffline&&!this.campaign?this.botCtx?.academyFieldObservation?.checks:undefined,
      profileUid: this.profileUid,
      fieldRules: this.config.fieldRules,
    } as const
    this.prepareReplayEnd(
      result.winner,
      result.reason,
      result.tick,
      result.summary?.durationSeconds,
    )

    const replayPromise = this.persistReplay()
    const replayAvailable = (await settleWithin(replayPromise, 1800).catch(() => false)) ?? false
    let reconciledResult = result
    let roomReplayReconciled = !!result.summary?.replayAvailable
    const needsAuthoritativeHostSummary = !session.isOffline
      && session.isHost
      && (
        result.summary?.authoritative !== true
        || (replayAvailable && !roomReplayReconciled)
      )
    if (needsAuthoritativeHostSummary) {
      const canonical = await settleWithin(finishRoom(
        session.roomCode,
        result.winner,
        result.reason,
        result.tick,
        this.buildRoomSummary(replayAvailable),
      ), 1800).catch(error => {
        console.error('[GameScene] Replay metadata remains queued for reconciliation', error)
        return undefined
      })
      if (canonical) {
        reconciledResult = canonical
        roomReplayReconciled = canonical.summary?.replayAvailable === true
      }
    }
    const fallbackSummary = this.buildRoomSummary(replayAvailable)
    const authoritativeReplaySummary = { ...fallbackSummary, replayAvailable: true }
    const summary = {
      ...(reconciledResult.summary ?? fallbackSummary),
      ...((session.isOffline || session.isHost) && fallbackSummary.artillery ? { artillery: fallbackSummary.artillery } : {}),
      replayAvailable: !!(reconciledResult.summary?.replayAvailable || replayAvailable),
    }
    const ownLosses = Math.max(0, Math.round(
      session.mySide === 'blue' ? summary.blueLosses : summary.redLosses,
    ))
    const enemyLosses = Math.max(0, Math.round(
      session.mySide === 'blue' ? summary.redLosses : summary.blueLosses,
    ))
    const opponentName = session.mySide === 'blue' ? summary.redNickname : summary.blueNickname
    const outcome = reconciledResult.reason === 'abandoned' && session.isOffline
      ? 'abandoned' as const
      : reconciledResult.winner === 'draw'
      ? 'draw' as const
      : reconciledResult.winner === session.mySide ? 'victory' as const : 'defeat' as const
    const record: BattleRecord = {
      id: session.recordingId,
      roomCode: session.recordingId,
      side: session.mySide,
      opponentName: session.academyCommanderId ? commanderName(session.academyCommanderId) : session.isOffline ? opponentName || TRAINING_COMMANDER_NAME : opponentName || 'Соперник',
      mapId: summary.mapId,
      outcome,
      reason: reconciledResult.reason,
      ownLosses,
      enemyLosses,
      durationSeconds: summary.durationSeconds,
      finishedAt: reconciledResult.finishedAt,
      replayAvailable: summary.replayAvailable || replayAvailable,
      mode: session.battleMode,
      replayRevision: 2,
      ...(summary.artillery?.[session.mySide] ? { artillery: summary.artillery[session.mySide] } : {}),
      ...(session.isOffline ? { difficulty: session.trainingDifficulty } : {}),
      ...(session.fieldRules ? { fieldRules: session.fieldRules } : {}),
      ...(session.academyCommanderId ? { academyCommanderId: session.academyCommanderId } : {}),
      ...(session.behaviorProvenance?{behaviorProvenance:session.behaviorProvenance,academySkillChecks:session.academySkillChecks??[]}:{}),
    }

    let profileVictories = 0
    let previousVictories = 0
    let recordSaved = false
    let recordDurable = false
    const finishedRecording=this.buildReplayRecording(summary)
    const experienceReport=buildEnemyBattleReport(record,finishedRecording)
    if(auth.currentUser?.uid===session.profileUid)recordExperience(experienceReport)
    // lessonRules:1 — the training commander learns from this battle's doctrinal review.
    if(session.isOffline&&record.outcome!=='abandoned'&&finishedRecording.aiLessons&&auth.currentUser?.uid===session.profileUid){try{learnAiLessons(record,finishedRecording)}catch(error){console.warn('[GameScene] AI lessons deferred',error)}}
    if (session.isOffline) {
      try {
        const saved = await settleWithin(recordTraining(record, session.profileUid).then(() => true), 1800)
        if (!saved) throw new Error('Сохранение учебной сессии продолжается в фоне')
        recordSaved = true
        recordDurable = true
      } catch (error) {
        console.error('[GameScene] Failed to store training record', error)
        recordDurable = queueTrainingRecord(record, session.profileUid)
      }
    } else {
      try {
        const profile = await settleWithin(recordBattle(
          record,
          session.profileUid,
          { authoritative: session.isHost && summary.authoritative },
        ), 1800)
        if (!profile) throw new Error('Сохранение результата продолжается в фоне')
        recordSaved = true
        recordDurable = true
        profileVictories = profile.victories
        previousVictories = Math.max(0, profileVictories - (record.outcome === 'victory' ? 1 : 0))
      } catch (error) {
        console.error('[GameScene] Failed to store battle record', error)
        recordDurable = queueBattleRecord(
          record,
          session.profileUid,
          session.isHost && summary.authoritative,
        )
      }
    }

    if (!record.replayAvailable) {
      void replayPromise.then(replaySaved => {
        if (!replaySaved) return
        // Preserve readiness even if persistence completed between the result
        // timeout and EndScene mounting, then notify an already-open screen.
        record.replayAvailable = true
        announceReplayReady(record.id, session.battleMode)
        const updatedRecord = { ...record, replayAvailable: true }
        if (session.isOffline) {
          const queued = queueTrainingRecord(updatedRecord, session.profileUid)
          return recordTraining(updatedRecord, session.profileUid)
            .then(() => {
              clearTrainingSessionIf(session.profileUid, session.recordingId)
              return syncPendingTrainingRecords()
            })
            .catch(error => {
              if (queued) clearTrainingSessionIf(session.profileUid, session.recordingId)
              throw error
            })
        }
        queueBattleRecord(
          updatedRecord,
          session.profileUid,
          session.isHost && authoritativeReplaySummary.authoritative,
        )
        const reconcileRoom = session.isHost
          ? finishRoom(
              session.roomCode,
              reconciledResult.winner,
              reconciledResult.reason,
              reconciledResult.tick,
              authoritativeReplaySummary,
            )
          : Promise.resolve(result)
        return reconcileRoom
          .then(() => recordBattle(updatedRecord, session.profileUid, {
            authoritative: session.isHost && authoritativeReplaySummary.authoritative,
          }))
          .then(() => syncPendingBattleRecords())
          .then(() => session.isHost
            ? syncPendingOnlineReplays()
            : undefined)
      }).catch(error => console.error('[GameScene] Failed to update replay status', error))
    }

    if (!session.isOffline && session.isHost && replayAvailable && roomReplayReconciled && recordSaved) {
      void syncPendingOnlineReplays().catch(error => {
        console.error('[GameScene] Replay reconciliation marker remains queued', error)
      })
    }

    if (this.abort !== activation || activation.signal.aborted) return
    const roomStatusDurable = session.isOffline || !!(await settleWithin(
      ensureRoomFinishedStatus(session.roomCode).then(() => true),
      1800,
    ).catch(error => {
      console.error('[GameScene] Finished room status remains queued for recovery', error)
      return false
    }))
    if (session.isOffline) {
      if (replayAvailable && recordDurable) clearTrainingSession(session.profileUid)
    } else if (
      roomStatusDurable
      && recordDurable
      && (!session.isHost || replayAvailable || this.replayQueueDurable)
    ) {
      clearSession(session.profileUid)
    }

    if (this.mechanic.showEndOverlay?.(
      gameState,
      reconciledResult.winner,
      session.mySide,
      () => {
        if (this.abort === activation && !activation.signal.aborted) void ctx.manager.goTo('lobby')
      },
    )) return

    const data: SceneEndData = {
      winner: reconciledResult.winner,
      reason: reconciledResult.reason,
      mySide: session.mySide,
      roomCode: session.roomCode,
      summary,
      record,
      recordSaved,
      profileVictories,
      previousVictories,
      mode: session.battleMode,
    }
    await ctx.manager.goTo('end', data)
  }

  private captureReplayFrameNow(force = false): void {
    if(this.academyPlay)return
    if (!this.gameState || this.mechanic.id !== 'mechanic1' || (!this.isOffline && !this.isHost)) return
    const tick = Math.max(0, Math.floor(this.gameState.tick ?? 0))
    const previousEventCount = this.replayTracker.events.length
    const frame = observeReplayState(this.replayTracker, this.gameState, false)
    if (this.canonicalReplayEnd && this.gameState.phase === 'ended') {
      canonicalizeReplayTerminalEvent(
        this.replayTracker,
        this.gameState as Mechanic1GameState,
        this.canonicalReplayEnd,
      )
    }
    if (!force && this.replayTracker.events.slice(previousEventCount).some(event => (
      event.type === 'arrival' || event.type === 'merge' || event.type === 'position-lost'
    ))) force = true
    if (!force && tick < this.nextReplayFrameTick) return
    frame.visibleCells = captureReplayVisibility(this.gameState)
    storeReplayFrame(this.replayFrames, frame, force)
    this.nextReplayFrameTick = tick + REPLAY_FRAME_INTERVAL_TICKS
    if (this.replayFrames.length - this.lastLocalReplayFrameCount >= REPLAY_LOCAL_WRITE_INTERVAL) {
      void this.storeLocalReplayFrames()
    }
  }

  private prepareReplayEnd(
    winner: MatchWinner,
    reason: MatchEndReason,
    tick = Math.max(0, Math.floor(this.gameState?.tick ?? 0)),
    seconds = Math.max(0, this.gameState?.gameTime ?? 0),
  ): void {
    if (!this.gameState) return
    this.gameState.phase = 'ended'
    this.gameState.winner = winner
    this.gameState.endReason = reason
    if (this.mechanic.id === 'mechanic1' && (this.isOffline || this.isHost)) {
      this.canonicalReplayEnd = {
        winner,
        tick: Math.max(0, Math.floor(tick)),
        seconds: Math.max(0, seconds),
      }
      this.captureReplayFrameNow(true)
    }
  }

  private localReplayKey(): string {
    return `combat_replay_draft:${this.profileUid}:${this.recordingId}:${this.mySide}`
  }

  private async restoreLocalReplayFrames(checkpoint?:ReplayDraft): Promise<void> {
    let storedDraft: unknown = null
    try {
      storedDraft = checkpoint&&this.campaign&&companyCheckpointRuntime(checkpoint,this.campaign)?checkpoint:await getReplayDraft(this.localReplayKey())
    } catch (error) {
      console.error('[GameScene] Failed to read replay draft from IndexedDB', error)
    }
    let legacyValue: unknown = null
    try {
      if(!checkpoint)legacyValue = JSON.parse(localStorage.getItem(this.localReplayKey()) ?? 'null') as unknown
    } catch (error) {
      console.error('[GameScene] Failed to read legacy replay draft', error)
    }
    try {
      const selected = selectNewestReplayDraftWithSource(
        storedDraft,
        legacyValue,
        this.trainingStartedAt,
      )
      if (!selected) return
      const value = selected.draft
      const storedFrames = value.frames
      const frames = storedFrames.filter((frame): frame is ReplayFrame => (
        !!frame
        && typeof frame === 'object'
        && Number.isFinite((frame as ReplayFrame).tick)
        && Number.isFinite((frame as ReplayFrame).seconds)
        && Array.isArray((frame as ReplayFrame).forces)
        && Array.isArray((frame as ReplayFrame).artillery)
      )).sort((a, b) => a.tick - b.tick)
      this.replayFrames = frames
      this.replayTracker.events = value.events
      if (this.campaign) {
        const savedMission = (value.botCtx as {campaign?: unknown} | null)?.campaign
        const snapshotMatch = (value.snapshot as {match?: MatchConfig} | null)?.match
        const runtimeValid = this.campaign.mission === '01' ? validMission01(savedMission, this.campaign.seed) : validScenarioSnapshot(savedMission, this.campaign.mission, this.campaign.seed, value.snapshot)
        if (!runtimeValid || snapshotMatch?.mapId !== this.config.mapId || snapshotMatch?.seed !== this.config.seed || !this.mechanic.hydrateSnapshot?.(this.gameState, value.snapshot, this.mySide)) {
          this.replayFrames = []
          this.replayTracker = createReplayTracker()
          this.replayDraftNeedsRebase = true
          return
        }
      } else if ((this.isOffline || this.isHost) && value.snapshot && this.gameState && this.mechanic.hydrateSnapshot) {
        this.mechanic.hydrateSnapshot(this.gameState, value.snapshot, this.mySide)
      }
      this.restoredBotCtx = structuredClone(value.botCtx ?? null)
      this.restoreReplayTrackerFromHistory()
      if (this.isOffline && this.gameState && this.mechanic.id === 'mechanic1') {
        this.replayTracker.previous = captureReplayFrame(this.gameState as Mechanic1GameState)
      }
      this.replayDraftNeedsRebase = !!checkpoint || selected.source === 'fallback'
      this.lastLocalReplayFrameCount = this.replayDraftNeedsRebase ? 0 : frames.length
      this.lastLocalReplayEventCount = this.replayDraftNeedsRebase ? 0 : this.replayTracker.events.length
      const last = frames[frames.length - 1]
      if (last) this.nextReplayFrameTick = last.tick + REPLAY_FRAME_INTERVAL_TICKS
    } catch (error) {
      console.error('[GameScene] Failed to restore replay draft', error)
    }
  }

  private restoreReplayTrackerFromHistory(): void {
    const events = this.replayTracker.events
    this.replayTracker.previous = this.replayFrames[this.replayFrames.length - 1] ?? null
    this.replayTracker.sequence = events.reduce((maximum, event) => {
      const idSequence = Number(event.id.split(':').at(-1))
      return Math.max(maximum, event.seq ?? (Number.isSafeInteger(idSequence) ? idSequence : 0))
    }, 0)
    this.replayTracker.contacts = new Set()
    for (const event of events) {
      if (event.type !== 'contact' || !event.entityId || !event.targetId) continue
      const pair = [event.entityId, event.targetId].sort().join('|')
      if (event.note === 'Контакт завершён') this.replayTracker.contacts.delete(pair)
      else this.replayTracker.contacts.add(pair)
    }
    this.replayTracker.ended = events.some(event => event.type === 'match-end')
  }

  private storeLocalReplayFrames(force = false): Promise<void> {
    if(this.academyPlay){this.academyPlay.persist();return Promise.resolve()}
    if (this.replayDraftClosed || this.replayFrames.length === 0) return Promise.resolve()
    if (this.replayDraftWritesQueued > 0) {
      if (!force) return this.replayDraftWrite
      const requestedGeneration = this.mountGeneration
      return this.replayDraftWrite.catch(() => undefined).then(() => (
        this.mountGeneration === requestedGeneration
          ? this.storeLocalReplayFrames(true)
          : undefined
      ))
    }
    const generation = this.mountGeneration
    const key = this.localReplayKey()
    const frames = this.replayFrames
    const events = this.replayTracker.events
    const scheduledFrameCount = frames.length
    const gameTime = this.gameState?.gameTime ?? 0
    const stableEventIndex = force
      ? events.length
      : events.findIndex(event => event.seconds > gameTime - 1.05)
    const scheduledEventCount = stableEventIndex < 0 ? events.length : stableEventIndex
    const needsRebase = this.replayDraftNeedsRebase
    const frameStart = needsRebase
      ? 0
      : Math.max(0, Math.min(this.lastLocalReplayFrameCount, scheduledFrameCount) - 1)
    const eventStart = needsRebase
      ? 0
      : Math.max(0, Math.min(this.lastLocalReplayEventCount, scheduledEventCount) - 2)
    const draft = {
      revision: 2,
      frames: frames.slice(frameStart, scheduledFrameCount),
      events: events.slice(eventStart, scheduledEventCount),
      savedAt: Date.now(),
      snapshot: this.mechanic.createSnapshot?.(this.gameState),
      botCtx: structuredClone(this.botCtx),
    } as const
    const writeFallback = (): boolean => {
      // Safari fallback rewrites the whole history synchronously. Bound that
      // work during play; finalization/pagehide still saves immediately.
      if (!force && gameTime - this.lastFallbackWrite < 30) return false
      this.lastFallbackWrite = gameTime
      try {
        localStorage.setItem(key, JSON.stringify(structuredClone({
          ...draft,
          frames: frames.slice(0, scheduledFrameCount),
          events: events.slice(0, scheduledEventCount),
        })))
        return true
      } catch (error) {
        console.error('[GameScene] Failed to store replay draft fallback', error)
        return false
      }
    }
    this.replayDraftWritesQueued++
    this.replayDraftWrite = this.replayDraftWrite.catch(() => undefined).then(async () => {
      let indexedSaved = false
      let fallbackSaved = false
      try {
        if (typeof indexedDB === 'undefined') {
          fallbackSaved = writeFallback()
        } else {
          if (needsRebase) {
            await putReplayDraft(key, draft)
          } else {
            await appendReplayDraft(key, draft, scheduledFrameCount, scheduledEventCount)
          }
          indexedSaved = true
          try {
            localStorage.removeItem(key)
          } catch (error) {
            console.warn('[GameScene] Failed to clear obsolete replay fallback', error)
          }
        }
      } catch (error) {
        fallbackSaved = writeFallback()
        console.error('[GameScene] Failed to store replay draft', error)
      }
      if (
        this.mountGeneration === generation
        && this.replayFrames === frames
        && this.replayTracker.events === events
        && (indexedSaved || fallbackSaved)
      ) {
        this.lastLocalReplayFrameCount = scheduledFrameCount
        this.lastLocalReplayEventCount = scheduledEventCount
        this.replayDraftNeedsRebase = !indexedSaved
      }
      if (this.mountGeneration === generation && this.campaign) this.campaignDraftDurable = indexedSaved || fallbackSaved
    }).finally(() => {
      if (this.mountGeneration === generation) {
        this.replayDraftWritesQueued = Math.max(0, this.replayDraftWritesQueued - 1)
      }
    })
    return this.replayDraftWrite
  }

  private buildRoomSummary(replayAvailable: boolean): RoomBattleSummary {
    const casualties = this.gameState?.stats?.casualties ?? { blue: 0, red: 0 }
    const blueNickname = this.mySide === 'blue' ? this.myNickname : this.opponentNickname
    const redNickname = this.mySide === 'red' ? this.myNickname : this.opponentNickname
    return {
      authoritative: this.isHost,
      mapId: this.config.mapId,
      // Keep simulation precision in storage; display helpers round only for UI.
      // Otherwise a result at N+0.05s can become unreachable in the replay.
      durationSeconds: Math.max(0, this.gameState?.gameTime ?? 0),
      blueLosses: Math.max(0, Math.round(casualties.blue || 0)),
      redLosses: Math.max(0, Math.round(casualties.red || 0)),
      blueNickname: blueNickname || 'Синий',
      redNickname: redNickname || 'Красный',
      replayAvailable,
      ...(this.gameState?.stats?.artillery ? { artillery: summarizeArtillery(this.gameState) } : {}),
    }
  }

  private buildReplayRecording(summary: RoomBattleSummary): ReplayRecording {
    const lastFrameSeconds = this.replayFrames.at(-1)?.seconds ?? 0
    const lastEventSeconds = this.replayTracker.events.at(-1)?.seconds ?? 0
    return {
      revision: 2,
      ...(this.botCtx?.tactics&&validCommander(this.config.academyCommanderId)?{tacticalExecution:{[this.config.academyCommanderId]:structuredClone(this.botCtx.tactics)}}:{}),
      authoritative: this.isHost,
      mapId: this.config.mapId,
      tickMs: this.config.tickMs,
      durationSeconds: Math.max(summary.durationSeconds, lastFrameSeconds, lastEventSeconds),
      blueNickname: summary.blueNickname,
      redNickname: summary.redNickname,
      frames: this.replayFrames,
      events: this.replayTracker.events,
      ...(summary.artillery ? { artillery: summary.artillery } : {}),
      protocolRevision: this.config.protocolRevision,
      rulesRevision: this.config.rulesRevision,
      ...(this.config.logisticsRules ? {logisticsRules: this.config.logisticsRules} : {}),
      ...(this.config.terrainRules ? {terrainRules: this.config.terrainRules} : {}),
      ...(this.config.fieldRules ? {fieldRules: this.config.fieldRules} : {}),
      ...(this.config.forces ? {forces: this.config.forces} : {}),
      ...(this.isOffline&&!this.campaign&&!this.academyPlay&&this.botCtx?.doctrine?{aiIntent:{[this.botCtx.doctrine.intent.side]:structuredClone(this.botCtx.doctrine.intent)}}:{}),
      ...(this.replayTracker.fieldEvidence?.samples.length ? {fieldEvidence: structuredClone(this.replayTracker.fieldEvidence)} : {}),
      ...(this.isOffline&&!this.campaign&&!this.academyPlay&&this.botCtx?.lessonRules===1?{aiLessons:{revision:1 as const,side:this.mySide==='blue'?'red' as const:'blue' as const,commander:'training',before:structuredClone(this.botCtx.lessons??{}),...(this.aiSchoolPart?{school:structuredClone(this.aiSchoolPart)}:{})}}:{}),
      ...(this.isOffline&&!this.campaign&&validCommander(this.config.academyCommanderId)?{academyCommanderId:this.config.academyCommanderId,...(this.config.behaviorProvenance?{behaviorProvenance:this.config.behaviorProvenance,academySkillChecks:this.botCtx?.academyFieldObservation?.checks??[]}:{})}:{}),
      mapRevision: this.config.mapRevision,
      seed: this.config.seed,
      startedAt: this.trainingStartedAt,
      finishedAt: Date.now(),
    }
  }

  private persistReplay(archiveId = this.recordingId): Promise<boolean> {
    if (this.replayPersistPromise) return this.replayPersistPromise
    if (!this.isOffline && !this.isHost) return Promise.resolve(false)
    this.replayDraftClosed = true
    this.captureReplayFrameNow(true)
    const summary = this.buildRoomSummary(true)
    const recording = this.buildReplayRecording(summary)
    const draftKey = this.localReplayKey()
    const recordingId = this.recordingId
    const battleMode = this.battleMode
    const ownerUid = this.profileUid
    const draftWrite = this.storeLocalReplayFrames(true)
    const pendingWrite = battleMode === 'online'
      ? putPendingOnlineReplay(ownerUid, recordingId, recording).then(() => {
          if (this.recordingId === recordingId && this.profileUid === ownerUid) this.replayQueueDurable = true
        }).catch(error => {
          console.error('[GameScene] Failed to queue online replay locally', error)
        })
      : Promise.resolve()
    const replaySave = pendingWrite.then(() => saveReplay(archiveId, recording, battleMode))
    let request: Promise<boolean>
    request = Promise.all([draftWrite, replaySave])
      .then(([, saved]) => saved)
      .then(saved => {
        if (saved) {
          try {
            localStorage.removeItem(draftKey)
          } catch (error) {
            console.error('[GameScene] Failed to clear legacy replay draft', error)
          }
          return deleteReplayDraft(draftKey).catch(error => {
            console.error('[GameScene] Failed to clear replay draft', error)
          }).then(() => {
            if (this.localReplayKey() === draftKey) this.lastLocalReplayFrameCount = 0
            return true
          })
        } else if (this.replayPersistPromise === request) {
          this.replayPersistPromise = null
        }
        return saved
      })
      .catch((error) => {
        console.error('[GameScene] Failed to save replay', error)
        if (this.replayPersistPromise === request) this.replayPersistPromise = null
        return false
      })
    this.replayPersistPromise = request
    return this.replayPersistPromise
  }
}
