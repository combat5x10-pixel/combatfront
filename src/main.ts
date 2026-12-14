import {captureRoomInvite,takeRoomInvite} from './game/roomInvite'
import {installMessengerUnread} from './ui/messengerUnread'
import { IS_CAMPAIGN_PREVIEW } from './game/campaign/preview'
import { bootApp } from './engine/app'
import { installViewportLock } from './engine/lockedViewport'
import { runStartup } from './ui/startup'
import { SceneManager } from './engine/sceneManager'
import { DeferredScene } from './engine/deferredScene'
import { LobbyScene } from './scenes/LobbyScene'
import { serviceCaseRoute } from './ui/serviceCaseRoute'
import { init as initPwaPrompt, requestGameInstall } from './ui/pwaPrompt'
import {bindLanguageSelector} from './ui/commandUi'
import { requireSignedInUser } from './ui/authGate'
import { localQaScreen } from './ui/localQa'
import {
  getCombatProfile,
  markBattleReplayAvailable,
  queueBattleRecord,
  recordBattle,
  syncPendingBattleRecords,
} from './firebase/battles'
import { auth } from './firebase/config'
// Replay and training synchronisation load on first use, not with the lobby.
import { ONLINE_REPLAY_SYNCED_EVENT, TRAINING_REPLAY_SYNCED_EVENT } from './firebase/replayEvents'
const syncPendingTrainingRecords = () => import('./firebase/training').then(m => m.syncPendingTrainingRecords())
import { getRoomRuntime } from './firebase/rooms'
import { createTrainingReplaySyncHandler } from './game/trainingReplaySync'
import { BACKGROUND_WORK_READY, canRunBackgroundWork } from './game/backgroundWork'
import { announceReplayReady } from './game/replayReady'
import { onAuthStateChanged } from 'firebase/auth'
import { installServiceReviewNotice } from './ui/serviceReviewNotice'
import {loadAcademyWorkStatus,continueAcademyWork} from './game/academy/store'
import {ACADEMY_FOREGROUND_INTERVAL_MS,ACADEMY_FOREGROUND_IDLE_MS,academyBackgroundSceneAllowed,createAcademyForegroundPump} from './game/academy/foreground-work'
import {initializeLocale,requireLocalePack,type LocalePack} from './i18n'
import {installDomLocalization} from './i18n/dom'
import {installLocaleRequests,installLocalePreferenceSync} from './i18n/requests'

let inviteStorage:Storage|undefined
try{inviteStorage=sessionStorage}catch{}
const directInvite=captureRoomInvite(location.href,inviteStorage)

installViewportLock()

// Register before any authentication/network wait. A returning installed app
// can then update or activate its already downloaded shell independently of
// Firebase availability.
if ('serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(error => {
    console.error('[pwa] Service worker registration failed', error)
  })
}

// Capture Android's one-shot beforeinstallprompt event even when first sign-in
// takes several seconds. Installation UI appears only after an explicit click.
initPwaPrompt()

async function installWorkshopMaps(owner: string) {
  const marker = 'combat:workshop-play:' + owner
  const restore = async () => {
    const { restoreWorkshopMaps } = await import('./game/workshopPlay')
    await restoreWorkshopMaps(owner,true)
  }
  try { await restore() }
  catch (error) { console.warn('[workshop] Local map archive unavailable', error) }
  window.addEventListener('online', () => { void restore().catch(error => console.warn('[workshop] Map refresh failed', error)) })
  window.addEventListener('storage', event => {
    if (event.key === marker && event.newValue) void restore().catch(error => console.warn('[workshop] Map refresh failed', error))
  })
}

async function main(): Promise<void> {
await initializeLocale()
installDomLocalization()
installLocaleRequests()
const entryControls = new AbortController()
bindLanguageSelector(document.getElementById('auth-language') as HTMLSelectElement,entryControls.signal)
document.getElementById('auth-install')!.addEventListener('click',()=>{void requestGameInstall()},{signal:entryControls.signal})
const qaScreen = localQaScreen()
if(qaScreen==='welcome'){document.getElementById('auth-google-btn')!.textContent='ВОЙТИ ЧЕРЕЗ GOOGLE';return}
if(!qaScreen&&!IS_CAMPAIGN_PREVIEW)installLocalePreferenceSync()
if (qaScreen) await installWorkshopMaps('local-qa')
if (!qaScreen && !IS_CAMPAIGN_PREVIEW) {
  const signedInUser = await requireSignedInUser()
  const bootUid = signedInUser.uid
  await installWorkshopMaps(bootUid)
  let authReloadRequested = false
  onAuthStateChanged(auth, user => {
    if (authReloadRequested || user?.uid === bootUid) return
    authReloadRequested = true
    window.location.reload()
  })
  window.addEventListener(TRAINING_REPLAY_SYNCED_EVENT, createTrainingReplaySyncHandler({
    currentUid: () => auth.currentUser?.uid,
    syncPending: syncPendingTrainingRecords,
    onError: error => console.error('[training] Replay follow-up sync failed', error),
  }))
  window.addEventListener(ONLINE_REPLAY_SYNCED_EVENT, event => {
    const detail = (event as CustomEvent<{
      uid?: unknown
      id?: unknown
      token?: unknown
      queuedAt?: unknown
    }>).detail
    if (
      !detail
      || typeof detail.uid !== 'string'
      || typeof detail.id !== 'string'
      || typeof detail.token !== 'string'
      || typeof detail.queuedAt !== 'number'
      || !Number.isFinite(detail.queuedAt)
      || detail.uid !== auth.currentUser?.uid
    ) return
    const uid = detail.uid
    const id = detail.id
    const token = detail.token
    const queuedAt = detail.queuedAt
    announceReplayReady(id, 'online')
    void (async () => {
      const room = await getRoomRuntime(id)
      const result = room?.result
      const summary = result?.summary
      const side = room?.players.blue?.uid === uid
        ? 'blue' as const
        : room?.players.red?.uid === uid ? 'red' as const : null
      let record = markBattleReplayAvailable(uid, id)
      if (room && result && summary && side) {
        record = {
          id,
          roomCode: id,
          side,
          opponentName: side === 'blue' ? summary.redNickname : summary.blueNickname,
          mapId: summary.mapId,
          outcome: result.winner === 'draw' ? 'draw' : result.winner === side ? 'victory' : 'defeat',
          reason: result.reason,
          ownLosses: Math.max(0, Math.round(side === 'blue' ? summary.blueLosses : summary.redLosses)),
          enemyLosses: Math.max(0, Math.round(side === 'blue' ? summary.redLosses : summary.blueLosses)),
          durationSeconds: summary.durationSeconds,
          finishedAt: result.finishedAt,
          replayAvailable: true,
          replayRevision: 2,
          mode: 'online',
        }
      }
      if (!record) {
        await syncPendingBattleRecords()
        const profile = await getCombatProfile()
        const existing = profile.records?.[id]
        if (existing) record = { ...existing, replayAvailable: true, replayRevision: 2 }
      }
      if (!record) return
      queueBattleRecord(record, uid, true)
      await recordBattle(record, uid, { authoritative: true })
      await syncPendingBattleRecords()
      await (await import('./firebase/replays')).completePendingOnlineReplaySync(uid, id, token, queuedAt)
    })().catch(error => console.error('[replays] Online replay follow-up sync failed', error))
  })
  const syncBackgroundQueues = (): void => {
    if (!canRunBackgroundWork() || navigator.onLine === false || !auth.currentUser) return
    void Promise.allSettled([
      syncPendingBattleRecords(),
      import('./game/campaign/career-cloud').then(m=>m.syncPendingCampaignCareers()),
      syncPendingTrainingRecords(),
      import('./firebase/replays').then(m => m.syncPendingOnlineReplays()),
      import('./game/reportDelivery').then(m=>m.syncPendingReportUploads()),
      import('./game/academy/replay-mirror-queue').then(m=>m.syncPendingCommanderReplays()),
    ])
  }
  syncBackgroundQueues()
  window.addEventListener('online', syncBackgroundQueues)
  window.addEventListener(BACKGROUND_WORK_READY, syncBackgroundQueues)
  document.addEventListener('visibilitychange', syncBackgroundQueues)
  // A connection can fail after the browser has already emitted `online`.
  // Retry durable queues periodically so one transient Firebase error cannot
  // strand a completed battle until the next application restart.
  window.setInterval(syncBackgroundQueues, 30_000)

  let academyScene:string|null=null
  let lastInteraction=Date.now()
  const noteInteraction=()=>{lastInteraction=Date.now()}
  document.addEventListener('pointerdown',noteInteraction,{passive:true,capture:true})
  document.addEventListener('keydown',noteInteraction,{passive:true,capture:true})
  const advanceVisibleAcademy=createAcademyForegroundPump({
    owner:()=>auth.currentUser?.uid,
    eligible:()=>canRunBackgroundWork()&&navigator.onLine!==false&&academyBackgroundSceneAllowed(academyScene)
      &&Date.now()-lastInteraction>=ACADEMY_FOREGROUND_IDLE_MS
      &&!document.querySelector('.br-messenger,.institution-messenger,.brigade-modal,.al-dialog,[aria-modal="true"]'),
    observe:async()=>({state:await loadAcademyWorkStatus()}),hasWork:status=>status.hasWork,advance:continueAcademyWork,
  })
  const continueVisibleAcademy=()=>{void advanceVisibleAcademy()}
  window.addEventListener('combat:scene-changed',event=>{
    academyScene=(event as CustomEvent<{scene:string|null}>).detail.scene
    noteInteraction()
    continueVisibleAcademy()
  })
  window.addEventListener('online',continueVisibleAcademy)
  window.addEventListener(BACKGROUND_WORK_READY,continueVisibleAcademy)
  document.addEventListener('visibilitychange',continueVisibleAcademy)
  window.setInterval(continueVisibleAcademy,ACADEMY_FOREGROUND_INTERVAL_MS)
}

await runStartup(async () => {
const handles = await bootApp()
const manager = new SceneManager(handles)
installServiceReviewNotice()
installMessengerUnread()

// Each screen group loads its code chunk and its translation pack together
// (TZ 2026-12-13, task 3); only the lobby and start-up code ship in the entry.
const screen = <T,>(load: () => Promise<T>, packs: LocalePack[]): Promise<T> =>
  Promise.all([load(), ...packs.map(requireLocalePack)]).then(([module]) => module)
manager.register('brigade', new DeferredScene(() => screen(() => import('./scenes/BrigadeScene'), ['battle','brigade','reports']).then(module => new module.BrigadeScene())))
manager.register('campaign', new DeferredScene(() => screen(() => import('./scenes/CampaignScene'), ['battle','campaign','reports']).then(module => new module.CampaignScene())))
manager.register('lobby', new LobbyScene())
manager.register('waiting', new DeferredScene(() => screen(() => import('./scenes/WaitingScene'), ['battle']).then(module => new module.WaitingScene())))
manager.register('game', new DeferredScene(() => screen(() => import('./scenes/GameScene'), ['battle']).then(module => new module.GameScene())))
manager.register('end', new DeferredScene(() => screen(() => import('./scenes/EndScene'), ['battle','reports']).then(module => new module.EndScene())))
manager.register('profile', new DeferredScene(() => screen(() => import('./scenes/ProfileScene'), ['battle']).then(module => new module.ProfileScene())))
manager.register('academy', new DeferredScene(() => screen(() => import('./scenes/AcademyScene'), ['battle','academy','reports']).then(module => new module.AcademyScene())))
manager.register('report', new DeferredScene(() => screen(() => import('./scenes/SavedReportScene'), ['battle','academy','reports']).then(module => new module.SavedReportScene())))
window.addEventListener('combat-open-academy',event=>void manager.goTo('academy',(event as CustomEvent).detail))
window.addEventListener('combat-open-report',event=>{
  const detail=(event as CustomEvent).detail
  if(!detail || typeof detail.reportId!=='string' || !detail.reportId.trim()
    || !['reports','enemy-reports'].includes(detail.reportSource)
    || typeof detail.ownerUid!=='string' || detail.ownerUid!==auth.currentUser?.uid) return
  void manager.goTo('report',detail)
})
window.addEventListener('combat-open-investigations',event=>{
  const route=serviceCaseRoute((event as CustomEvent).detail,auth.currentUser?.uid)
  if(route)void manager.goTo('profile',route)
})
manager.register('battles', new DeferredScene(() => screen(() => import('./scenes/BattleRegistryScene'), ['battle']).then(module => new module.BattleRegistryScene())))
manager.register('replay', new DeferredScene(() => screen(() => import('./scenes/ReplayScene'), ['battle','reports']).then(module => new module.ReplayScene())))
manager.register('map-briefing', new DeferredScene(() => screen(() => import('./scenes/MapBriefingScene'), ['battle','workshop']).then(module => new module.MapBriefingScene())))

if (qaScreen === 'brigade') {
  const qaParams=new URLSearchParams(location.search),qaSector=Number(qaParams.get('seat')??-1)
  await manager.goTo('brigade', {offline:true,nickname:'FELDMAN',seat:{side:qaParams.get('side')==='red'?'red':'blue',sector:Number.isInteger(qaSector)&&qaSector>=-1&&qaSector<9?qaSector:-1},config:{count:9,seed:42,difficulty:'basic',officers:'ai'}})
} else if (IS_CAMPAIGN_PREVIEW || qaScreen === 'campaign' || new URLSearchParams(location.search).get('chapter') === 'company-memories') {
  await manager.goTo('campaign', new URLSearchParams(location.search).get('chapter') === 'company-memories' ? {chapter:'company-memories'} : undefined)
} else if (qaScreen === 'profile') {
  await manager.goTo('profile')
} else if (qaScreen === 'battles') {
  await manager.goTo('battles')
} else if (qaScreen === 'result') {
  await manager.goTo('end', {
    winner: 'blue', reason: 'captured', mySide: 'blue', roomCode: 'QA01',
    summary: {
      authoritative: true, mapId: 'valley-v1', durationSeconds: 1122, blueLosses: 14, redLosses: 31,
      blueNickname: 'FELDMAN', redNickname: 'Игрок 02', replayAvailable: false,
    },
    record: {
      id: 'QA01', roomCode: 'QA01', side: 'blue', opponentName: 'Игрок 02',
      mapId: 'valley-v1', outcome: 'victory', reason: 'captured', ownLosses: 14,
      enemyLosses: 31, durationSeconds: 1122, finishedAt: Date.now(), replayAvailable: false,
    },
    recordSaved: true,
    profileVictories: 7,
    previousVictories: 6,
  })
} else if (import.meta.env.DEV && qaScreen === 'doctrine-report') {
  // Development only: report preview on a fixed bot battle; removed from production builds.
  await manager.goTo('replay', (await import('./dev/doctrineReportPreview')).doctrineReportPreview())
} else if (qaScreen === 'map') {
  await manager.goTo('map-briefing', { mapId: 'valley-v1' })
} else {
  const inviteCode=directInvite??takeRoomInvite(inviteStorage)
  if(directInvite)takeRoomInvite(inviteStorage)
  if(inviteCode){const url=new URL(location.href);url.searchParams.delete('battle');history.replaceState(null,'',url.href)}
  await manager.goTo('lobby',inviteCode?{inviteCode}:undefined)
}
// The rest of the core group's translations (battle, replay, map texts) are
// fetched once the first screen is shown, not before it.
void requireLocalePack('battle')

})
}

void main().catch(error => {
  console.error('[startup] Initialization failed', error)
  void runStartup(() => Promise.reject(error))
})
