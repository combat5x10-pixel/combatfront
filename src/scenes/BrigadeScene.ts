import {BattlePresentation,protectBattleCanvas} from '../ui/battlePresentation'
import { t as translateText } from '../i18n'
import {BrigadeReplayEncoder} from '../game/brigade/replay-encoder'
import {releaseOnlineAdmission} from '../game/admission'
import {OrderedOutbox} from '../game/orderedOutbox'
import {BrigadePresentation,presentedFrontContacts} from '../game/brigade/networkPresentation'
import {brigadeCommandReceipts,recordBrigadeCommandReceipt} from '../game/brigade/commandReceipts'
import {networkSnapshotReceived,presentCommandTimings} from '../game/networkDiagnostics'
import {recordBattleFrame,interruptBattleMeasurement} from '../game/battlePerformance'
import {createArtilleryIconGesture,startArtilleryIconGesture,moveArtilleryIconGesture,endArtilleryIconGesture,cancelArtilleryIconGesture,brigadeArtilleryIconAnchor} from '../game/brigade/artillery-icon'
import {districtIndicators} from '../game/brigade/district-panel'
import {compactBrigadeSnapshot,restoreBrigadeSnapshot} from '../game/brigade/snapshot'
import {brigadeDistrictLayout,brigadeDistrictSignalStack,brigadeFrontBars} from '../game/brigade/layout'
import {brigadeArtilleryTotals} from '../game/brigade/artillery-hud'
import {beginBrigadeArtilleryAim,interruptBrigadeArtilleryAim,resetBrigadeArtillerySubmission,tapBrigadeArtilleryAim,type BrigadeArtilleryAim} from '../game/brigade/artillery-aim'
import {brigadeArtilleryReadyIn,brigadeArtilleryFootprint,nextBrigadeArtilleryShot,type BrigadeArtilleryMode} from '../game/brigade/artillery'
import {drawBrigadeImpacts} from '../game/brigade/artillery-effects'
import {brigadeEndingText} from '../game/brigade/replay-presentation'
import {beginBattleGesture,moveBattleGesture,battleGestureDragged,battleCellAt,battleCellRect,resolveCapturedSource,type BattleGesture} from '../core/battleGesture'
import {flashRejectedCell,reportBattleStatus} from '../ui/battleFeedback'
import {drawBattleGesture} from '../ui/battleGesture'
import {onCapturedDragMove,rejectedMoveReason} from '../core/mechanics/mechanic1/input'
import {timelineWindow} from '../game/brigade/replay-window'
import {unprojectWorld} from '../game/brigade/world'
import {EnemyPlanner} from '../game/enemy/planner'
import {brigadeControllers} from '../game/brigade/controllers'
import { recordingSnapshot, publishReplayBlocks, restoreNetworkRecording, replayEventFrom } from '../game/brigade/replay-network'
import type { Scene, SceneCtx } from '../engine/scene'
import type { GridCell } from '../core/types'
import { renderGameState, drawTacticalOutpostMarker } from '../core/mechanics/mechanic1/render'
import {armyStrength} from '../core/mechanics/mechanic1/army-strength'
import {battalionHud} from '../game/brigade/battalion-hud'
import {battalionPointerCommand,battalionRelocationIntent} from '../game/brigade/battalion-input'
import { reservedAmount, convoyPoint, taskReadyAmount } from '../game/brigade/logistics'
import { clearDrag } from '../core/mechanics/mechanic1/input'
import { hideCommandScreen, escapeHtml, formatDuration } from '../ui/commandUi'
import { createBrigade, applyBrigadeCommand, tickBrigade, sectorNumber, initialReserve, reserveProgress, collectedReserves, type BrigadeState, type BrigadeConfig, type BrigadeSeat, type BrigadeCommand, type OrderKind } from '../game/brigade/model'
import { brigadeApi, type BrigadeRoom } from '../game/brigade/network'
import { preloadDistrictTexture } from '../game/brigade/district-texture'
import { reserveIntel, drawReserveIntel } from '../game/brigade/reserve-intel'
import { getWorldTexture, drawWorldTerrain } from '../game/brigade/world-texture'
import {frontSideColors,frontContactSide} from '../game/brigade/front-colors'
import { frontGeometry, frontRowIndex, worldToFront, sectorToFront, rearPoint } from '../game/brigade/front'
import { troopsToTier, TIER_VISUALS } from '../core/mechanics/mechanic1/unit-tier'
import { getMapCell } from '../core/maps/terrain'
import { COMBAT_VIEW } from '../engine/viewport'
import { readSafeAreaInsets } from '../engine/app'
import { readGameViewport, VIEWPORT_SETTLED } from '../engine/lockedViewport'
import { releaseBattlefieldLayers } from '../core/mechanics/mechanic1/render'
import { type BrigadeOrder, type SectorSignal } from '../game/brigade/model'
import { auth } from '../firebase/config'
import { completedBrigadeRecording, type BrigadeRecording } from '../game/brigade/debrief'
import {packRecording,unpackRecording,type RecordingParts} from '../game/brigade/recording-parts'
import {prepareBrigadeReview,type PreparedReview} from '../game/brigade/finish-review'
import {saveStaffReport} from '../game/brigade/reports'
import {uploadTacticalReplay} from '../game/tactics/replay-upload'
import { saveBrigadeArchive,brigadeArchiveMeta,type BrigadeArchiveMeta } from '../game/brigade/archive'
import { openBrigadeDebrief } from '../ui/brigadeDebrief'
import { bindDeliberateTap } from '../ui/deliberateTap'
import { updateArtilleryBadge } from '../ui/artilleryHud'
import '../ui/brigade.css'

interface FrontMark {x:number;y:number;size:number;index:number;amount:number;id?:string;rear?:boolean;taskId?:number;convoyId?:number}
export interface BrigadeSceneData { offline:boolean; config?:BrigadeConfig; seat?:BrigadeSeat; code?:string; nickname:string }
const colors={defend:'#ff8178',reserve:'#9bdfa3',attack:'#f4d475',retreat:'#f4d475'}
const labels:Record<OrderKind,string>={defend:'Оборона',reserve:'Резерв',attack:'Атака',retreat:'Отход'}
const commandGlyph=(kind:'menu'|'precision'|'cross'|'districts'|'help'|'fit'|'exit')=>{
 const paths={menu:'<path d="M5 6h14M5 12h14M5 18h14"/>',precision:'<circle cx="12" cy="12" r="6"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/><circle cx="12" cy="12" r="1"/>',cross:'<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',districts:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 2-2.5 2-2.5 4m0 3v.1"/>',fit:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M8 12h8m-4-4v8"/>',exit:'<path d="M10 4H4v16h6m4-12 4 4-4 4m-6-4h13"/>'}
 return `<svg class="br-command-glyph" viewBox="0 0 24 24" aria-hidden="true">${paths[kind]}</svg>`
}

export class BrigadeScene implements Scene {
 private enemyPlanner:EnemyPlanner|null=null
 private ctx:SceneCtx|null=null;private root:HTMLElement|null=null;private abort:AbortController|null=null
 private state:BrigadeState|null=null;private data!:BrigadeSceneData;private room:BrigadeRoom|null=null
 private seat:BrigadeSeat={side:'blue',sector:-1};private host=true;private selected=0;private view:'front'|'sector'='front'
 private tool:OrderKind|'move'|'fire'|'artillery'|null=null;private percent=50
 private canvas:HTMLCanvasElement|null=null;private width=0;private height=0;private drag:{from:GridCell;to:GridCell;path:GridCell[]}|null=null
 private resizeFrame=0;private observer:ResizeObserver|null=null;private pollTimer:ReturnType<typeof setInterval>|null=null;private polling=false;private publishing=false
 private replayPublishing:Promise<void>|null=null
 private lastPublishedTick=-1;private version=0;private ack=0;private lastPublish=0;private accumulator=0;private uiTimer=0;private lastSeenNotice=0
 private lastNoticeText=''
 private linkState=''
 private commandOutbox:OrderedOutbox<BrigadeCommand>|null=null
 private commandOwner=''
 private drawingCanonical:BrigadeState|null=null
 private localPresentation=new BattlePresentation()
 private presentation=new BrigadePresentation()
 private lastHostSnapshotAt:number|null=null
 private replayEncoder=new BrigadeReplayEncoder()
 private layout='';private waitSignature='';private lastConnection=Date.now();private syncConflict=false
 private frontCache:HTMLCanvasElement|null=null;private frontCacheKey=''
 private marks:FrontMark[]=[]
 private selectedGroup:FrontMark|null=null;private markerScale=1
 private camera={scale:1,x:0,y:0};private pointers=new Map<number,{x:number;y:number}>()
 private press:{x:number;y:number;at:number;group:FrontMark|null;cameraX:number;cameraY:number;dragged?:boolean}|null=null
 private pointerRect:DOMRect|null=null
 private closeDebrief:(()=>void)|null=null;private resultShown=false
 private districtNav:HTMLElement|null=null
 private districtPanel:HTMLElement|null=null
 private districtControlLayout:ReturnType<typeof brigadeDistrictLayout>|null=null
 private gesture:BattleGesture|null=null
 private batteryGesture=createArtilleryIconGesture()
 private get batteryDrag(){return this.batteryGesture.active}
 private artilleryAim:BrigadeArtilleryAim|null=null
 private artilleryMode:BrigadeArtilleryMode='precision'
 private popup:HTMLElement|null=null;private draft:BrigadeOrder|null=null
 async mount(ctx:SceneCtx,value:unknown):Promise<void>{
  this.commandOutbox?.close();this.commandOutbox=null;this.commandOwner=auth.currentUser?.uid??'';this.presentation.reset();this.lastHostSnapshotAt=null
  this.resultShown=false;this.lastPublishedTick=-1;this.replayPublishing=null;this.closeDebrief?.();this.closeDebrief=null
  this.ctx=ctx;this.data=value as BrigadeSceneData;this.abort=new AbortController();const activation=this.abort;this.state=null;this.room=null;this.layout='';this.waitSignature='';this.seat={side:'blue',sector:-1};this.view='front';this.host=this.data.offline;this.ack=0;this.version=0;this.lastPublish=0;this.uiTimer=0;this.accumulator=0;this.lastSeenNotice=0;this.polling=false;this.publishing=false;this.syncConflict=false;this.lastConnection=Date.now()
  this.gesture=null;this.artilleryAim=null;cancelArtilleryIconGesture(this.batteryGesture);this.artilleryMode='precision';this.tool=null;this.percent=100;this.drag=null;this.lastNoticeText='';this.linkState='';this.camera={scale:1,x:0,y:0};this.selectedGroup=null;this.pointers.clear();this.draft=null;this.press=null;this.pointerRect=null;this.frontCacheKey=''
  document.body.classList.add('scene-brigade')
  hideCommandScreen();ctx.app.showDom();this.root=document.createElement('section');this.root.className='brigade-root';this.root.setAttribute('aria-label','Командование бригадой');document.body.append(this.root)
  if(this.data.offline){if(this.data.config?.count!==9)throw new Error('Доступен только фронт из девяти районов обороны');this.seat=this.data.seat??{side:'blue',sector:-1};this.enemyPlanner=new EnemyPlanner();this.state=createBrigade(this.data.config!);this.selected=this.seat.sector>=0?this.seat.sector:4;this.view=this.seat.sector>=0?'sector':'front';this.renderBattle()}
  else{this.root.innerHTML='<div class="br-top"><strong>Подключение к фронту…</strong><button data-back>Назад</button></div><p class="br-network"></p>';this.root.querySelector('[data-back]')!.addEventListener('click',()=>void this.exit());await this.poll();if(!this.root||this.abort!==activation||activation.signal.aborted)return;this.pollTimer=setInterval(()=>void this.poll(),1100)}
 }
 unmount():void{releaseOnlineAdmission();this.replayEncoder.dispose();this.commandOutbox?.close();this.commandOutbox=null;this.localPresentation.reset();this.presentation.reset();releaseBattlefieldLayers();this.enemyPlanner?.dispose();this.enemyPlanner=null;this.closeDebrief?.();this.closeDebrief=null;this.abort?.abort();cancelAnimationFrame(this.resizeFrame);this.resizeFrame=0;this.observer?.disconnect();if(this.pollTimer)clearInterval(this.pollTimer);this.pollTimer=null;this.districtNav?.remove();this.districtNav=null;this.districtPanel?.remove();this.districtPanel=null;this.root?.remove();this.root=null;this.ctx=null;this.canvas=null;this.state=null;this.frontCache=null;this.closePopup();document.body.classList.remove('scene-brigade')}
 update(dt:number):void{
  if(interruptBattleMeasurement && (this.state?.winner || this.closeDebrief || this.popup?.classList.contains('br-command-menu'))) interruptBattleMeasurement('Поле боя закрыто или бой завершён.')
  if(!this.state||!this.canvas||this.resultShown||this.closeDebrief||document.hidden)return
  if(this.state.winner){this.showOutcome();return}
  if(this.host&&!this.syncConflict&&(this.data.offline||Date.now()-this.lastConnection<20000)){
    this.accumulator=Math.min(.25,this.accumulator+Math.max(0,dt))
    const now=Date.now(),{humans,aiCommanders}=brigadeControllers(this.data.offline?[{...this.seat,seen:now}]:this.room?.controlledSeats??this.room?.members??[],now)
    // Yield between full engine steps instead of an ever-growing catch-up loop.
    // All nine districts advance together; no partial tick or skipped orders.
    const deadline=performance.now()+8
    while(this.accumulator>=.05){
      if(this.view==='sector')this.localPresentation.beforeStep(this.state.sectors[this.selected].game,this.seat.side)
      else this.localPresentation.reset()
      tickBrigade(this.state,.05,humans,aiCommanders)
      this.accumulator-=.05
      if(performance.now()>=deadline)break
    }
  }
  if(this.state.winner){this.showOutcome();return}
  if(this.data.offline)this.enemyPlanner?.brigade(this.state)
  this.uiTimer+=dt;if(this.uiTimer>.25){this.uiTimer=0;this.updateHud()}
  this.draw();presentCommandTimings();this.flushCommandOutbox()
  if (recordBattleFrame && !this.state.winner && !this.popup?.classList.contains('br-command-menu')) recordBattleFrame(this.view === 'front' ? 'Комбриг · фронт' : `Комбриг · РО ${sectorNumber(this.selected,this.state.config.count)}`,this.canvas,this.abort!.signal)
  if(!this.data.offline&&this.host&&Date.now()-this.lastPublish>1200&&!this.publishing&&!this.syncConflict)void this.publish()
 }
 private async poll():Promise<void>{
  if(this.polling||!this.root||!this.data.code||(this.resultShown&&this.room?.status==='finished'))return;this.polling=true
  const activation=this.abort!,code=this.data.code
  const active=()=>this.abort===activation&&!activation.signal.aborted&&!!this.root
  try{
    const room=await brigadeApi<BrigadeRoom>(`${code}?after=${this.ack}&version=${this.state?this.version:-1}&snapshot=packed${this.room?.configKey?`&configKey=${encodeURIComponent(this.room.configKey)}`:''}`,undefined,12000,undefined,activation.signal)
    if(!active()||(this.resultShown&&!this.state))return
    if(!room.config){if(!this.room?.config||this.room.configKey!==room.configKey)throw Error('Не удалось восстановить параметры комнаты. Переподключитесь.');room.config=this.room.config}
    room.snapshot=restoreBrigadeSnapshot(room.snapshot,room.config)
    this.lastConnection=Date.now();this.room=room;this.host=room.host===true
    if(room.me)this.seat=room.me
    if(room.config.count!==9||room.status==='waiting'||!room.me){this.renderWaiting();return}
    if(!this.commandOutbox&&typeof localStorage!=='undefined'){this.commandOwner=auth.currentUser?.uid??'';this.commandOutbox=new OrderedOutbox(`combat:brigade-commands:v1:${this.commandOwner}:${code}:${room.config.seed}:${this.seat.side}:${this.seat.sector}`,localStorage,'brigade',text=>this.message(text))}
    if(!this.state){this.state=room.snapshot??(this.host?createBrigade(room.config,true):null);this.version=room.version;this.ack=room.ack;this.selected=this.seat.sector>=0?this.seat.sector:Math.floor(room.config.count/2);this.view=this.seat.sector>=0?'sector':'front'}
    if((!this.host||this.syncConflict)&&room.snapshot){this.state=room.snapshot;this.version=room.version;if(this.syncConflict){this.ack=room.ack;this.syncConflict=false}}
    if(room.snapshot){this.lastHostSnapshotAt=performance.now();networkSnapshotReceived();if(!this.host&&this.state)this.presentation.accept(this.state)}
    if(this.host&&this.syncConflict&&!room.snapshot&&room.version===0){this.state=createBrigade(room.config,true);this.version=0;this.ack=0;this.syncConflict=false}
    if(this.host&&this.state?.recording&&this.state.recording.frames[0]?.seconds>this.state.recording.startSeconds){this.syncConflict=true;const state=this.state,recording=await restoreNetworkRecording(code,state.recording!,activation.signal);if(!active()||this.state!==state)return;state.recording=recording;this.syncConflict=false}
    if(this.host&&this.state){for(const action of room.commands??[]){if(action.id<=this.ack)continue;const err=applyBrigadeCommand(this.state,{side:action.side,sector:action.sector},action.command);if(err)this.state.notices.push({id:++this.state.sequence,side:action.side,sector:action.sector,text:err,time:this.state.time});if(action.requestId)recordBrigadeCommandReceipt(this.state,{id:action.id,requestId:action.requestId,accepted:!err,...(err?{reason:err}:{}),tick:this.state.tick});this.ack=action.id;this.lastPublish=0}}
    if(this.resultShown&&room.status==='playing'&&this.state&&!this.state.winner&&!this.syncConflict){
     this.resultShown=false;this.renderBattle()
    }else if(this.state&&this.layout!=='battle')this.renderBattle()
    if(room.status==='finished'&&!this.state?.winner)this.showResult('Бой завершён','Создатель закрыл комнату.')
    this.acknowledgeCommands(room.ack);this.flushCommandOutbox();this.updateNetworkStatus()
  }catch(error){if(active()){this.message((error as Error).message);if(this.root&&this.layout!=='battle')this.root.querySelector('.br-network')!.textContent=(error as Error).message}}
  finally{if(this.abort===activation)this.polling=false}
 }
 private publishRecording():Promise<void>{
  if(this.replayPublishing)return this.replayPublishing
  const activation=this.abort!,state=this.state,source=state?.recording,code=this.data.code
  if(!source||!code)return Promise.resolve()
  const tape={...source,frames:timelineWindow(source.frames,source.persistedThrough??-1),events:timelineWindow(source.events,replayEventFrom(source.persistedThrough??-1)),replayBlocks:[...(source.replayBlocks??[])]}
  const job=publishReplayBlocks(code,tape,activation.signal).finally(()=>{
   if(this.replayPublishing===job)this.replayPublishing=null
   if(this.abort!==activation||activation.signal.aborted||this.state!==state||state?.recording!==source)return
   // Even if a later block failed, retain acknowledgements of earlier blocks.
   source.persistedThrough=tape.persistedThrough;source.replayBlocks=tape.replayBlocks
  })
  this.replayPublishing=job
  return job
 }
 private async publish():Promise<void>{
  if(!this.state||!this.data.code||this.room?.status==='finished')return
  this.publishing=true;this.lastPublish=Date.now()
  const activation=this.abort!,code=this.data.code
  const active=()=>this.abort===activation&&!activation.signal.aborted&&!!this.root
  let syncSent=false
  try{
    const state=this.state,source=state.recording
    if(state.winner){
     // A terminal room must expose the complete archive. Drain any older job,
     // then flush the final frames before freezing the terminal checkpoint.
     if(this.replayPublishing)await this.replayPublishing
     if(!active()||this.state!==state)return
     await this.publishRecording()
     if(!active()||this.state!==state)return
    }else{
     // Transient archive failures are retried; the live checkpoint retains the
     // unacknowledged history, so they must not rewind or freeze the simulation.
     void this.publishRecording().catch(()=>{})
    }
    const payload={snapshot:structuredClone(compactBrigadeSnapshot({...state,recording:recordingSnapshot(source,true)},state.config)),version:this.version,ack:this.ack}
    if(payload.snapshot.recording&&Array.isArray(payload.snapshot.recording.frames))payload.snapshot.recording.frames=await this.replayEncoder.pack(payload.snapshot.recording.frames,activation.signal)
    if(!active()||this.state!==state)return
    // A prolonged archive outage can grow the tail beyond the saved-state
    // budget. Keep the last valid server checkpoint and retry after uploads
    // catch up, instead of turning a predictable 413 into a state rollback.
    const bytes=new TextEncoder().encode(JSON.stringify(payload.snapshot)).length+new TextEncoder().encode(JSON.stringify(state.config)).length
    if(bytes>1_800_000){this.message('Ожидаем сохранение полного повтора. Синхронизация будет продолжена.');return}
    syncSent=true
    const result=await brigadeApi<{version:number}>(`${code}/sync`,payload,12000,undefined,activation.signal)
    if(!active()||this.state!==state)return;this.version=result.version;this.lastPublishedTick=payload.snapshot.tick;this.lastConnection=Date.now();networkSnapshotReceived();this.acknowledgeCommands(payload.ack);if(this.ack>payload.ack)this.lastPublish=0
  }catch(error){if(active()){if(syncSent){this.syncConflict=true;this.version=-1;this.ack=0}this.message((error as Error).message+(syncSent?' Восстанавливаем бой…':' Повторяем сохранение полного повтора…'))}}finally{if(this.abort===activation)this.publishing=false}
 }
 private renderWaiting():void{
  if(!this.root||!this.room)return
  const r=this.room,side=r.ownSide??r.me?.side,signature=JSON.stringify([r.members.map(m=>[m.side,m.sector,m.nickname]),r.me,side,r.status])
  if(this.layout==='waiting'&&signature===this.waitSignature)return
  this.layout='waiting';this.root.classList.remove('br-playing');this.waitSignature=signature
  const available=r.config.count===9&&r.status==='waiting'
  const seats=Array.from({length:10},(_,i)=>i-1)
  const selection=!available?'<p>Этот бой уже начался или сохранён в архиве. Для новой игры создайте фронт на девять РО.</p>':!side?`<p>Выберите сторону. Её нельзя сменить в этой комнате; места своей команды откроются после выбора.</p><div class="br-options"><button data-side="blue">Синие</button><button data-side="red">Красные</button></div>`:`<p>Ваша команда: <strong>${side==='blue'?'Синие':'Красные'}</strong></p><div class="br-seats">${seats.map(i=>{const m=r.members.find(m=>m.side===side&&m.sector===i),mine=r.me?.sector===i;return `<button data-seat="${i}" class="${mine?'active':''}" aria-pressed="${mine}" ${m?'disabled':''}>${i<0?'Комбриг':'Комбат · РО-'+sectorNumber(i,9)}<br>${mine?'Ваше место':m?`<span data-no-translate>${escapeHtml(m.nickname)}</span>`:'Занять · сейчас ИИ'}</button>`}).join('')}</div><p>${r.me?'Можно сменить свою должность до начала боя.':'Выберите должность.'}</p>`
  this.root.innerHTML=`<div class="br-top"><strong>КОМБРИГ · 9 РО</strong><button data-back>Лобби</button></div><div class="br-wait"><div class="br-code">${escapeHtml(r.code)}</div><p>Бойцов в каждом РО: <strong>${r.config.startingSectorTroops??100}</strong> · Резерв бригады: <strong>${r.config.startingReserve??initialReserve(r.config.count)}</strong></p><p>Скорость игры: ${String(r.config.gameSpeed??1).replace('.',',')}×</p>${selection}<p>Выбор сторон и районов скрыт от противника до начала боя. Здесь виден только состав вашей команды.</p><p>Свободные должности и отключившихся игроков занимает ИИ.</p></div><div class="br-error"></div><div class="br-network"></div>${r.host&&available?'<button class="br-primary" data-start>Начать сражение</button>':'<p>Начало боя — по решению создателя комнаты.</p>'}`
  this.root.querySelector('[data-back]')!.addEventListener('click',()=>void this.exit())
  this.root.querySelectorAll<HTMLButtonElement>('[data-side]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{await brigadeApi(`${r.code}/select-side`,{side:button.dataset.side});this.waitSignature='';await this.poll()}catch(error){this.message((error as Error).message);button.disabled=false}})
  this.root.querySelectorAll<HTMLButtonElement>('[data-seat]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{await brigadeApi(`${r.code}/join`,{side,sector:Number(button.dataset.seat),nickname:this.data.nickname});this.waitSignature='';await this.poll()}catch(error){this.message((error as Error).message);button.disabled=false}})
  this.root.querySelector<HTMLButtonElement>('[data-start]')?.addEventListener('click',async()=>{try{await brigadeApi(`${r.code}/start`,{});await this.poll()}catch(error){this.message((error as Error).message)}})
 }
 private renderBattle():void{
  if(!this.root||!this.state)return
  this.layout='battle';this.districtPanel?.remove();this.districtPanel=null;this.observer?.disconnect();this.root.classList.add('br-playing');this.districtNav?.remove();this.districtNav=null
  const commander=this.seat.sector<0
  this.root.innerHTML=`<div class="br-field"><canvas aria-label="Карта фронта. Нажмите район для приближения"></canvas>${commander?`<button class="br-battery-icon" data-battery hidden aria-label="Бригадная артиллерия. Точный удар. Двойное нажатие — сменить снаряд, тяните к району обороны"><svg viewBox="0 0 44 44" aria-hidden="true"><circle class="br-battery-body" cx="22" cy="22" r="16"/><g class="br-battery-sight"><circle cx="22" cy="22" r="11"/><path d="M22 7v30M7 22h30"/><circle class="br-battery-center" cx="22" cy="22" r="2"/><g class="br-battery-spread"><circle cx="22" cy="11" r="2.5"/><circle cx="33" cy="22" r="2.5"/><circle cx="22" cy="33" r="2.5"/><circle cx="11" cy="22" r="2.5"/></g></g></svg><span class="br-battery-cooldown" data-battery-ready hidden></span><span class="br-battery-mode" data-battery-mode hidden aria-hidden="true">✚</span></button>`:''}</div>
   <div class="br-mapbar"><button class="br-icon" data-back aria-label="${commander?'К фронту':'Выход'}">‹</button>
   ${commander?`<div class="br-colors" role="group" aria-label="Цвет приказа">${(['defend','attack','reserve'] as OrderKind[]).map(k=>`<button data-tool="${k}" style="--ink:${colors[k]}" aria-label="${labels[k]}" aria-pressed="false"><i></i></button>`).join('')}</div>`:`<button class="br-signal" data-signal aria-label="Сообщить состояние района"><i></i></button>`}
   <div class="br-header-status"><div class="br-network" role="img"></div></div><span class="br-mapnumber"></span><span class="br-incoming" data-incoming hidden role="img"></span><span class="artillery-kill-counter br-artillery-count" hidden></span><button class="br-icon br-menu" data-menu aria-label="Меню боя" aria-haspopup="dialog" aria-expanded="false">${commandGlyph('menu')}</button></div>
   <div class="br-strength" aria-label="Силы района"><span>Вы <b data-total></b></span><span class="br-enemy-strength">Враг <b data-enemy></b></span><span>Базы <b data-bases></b></span><span>Поле <b data-field></b></span></div><div class="br-tactical-bottom"><div class="br-transfer-info"><span class="br-transfer-count"></span><button data-stop hidden>Остановить</button></div><div class="br-percent" role="group" aria-label="Доля выбранного отряда">${[25,50,75,100].map(p=>`<button data-percent="${p}" style="--br-share:${p}%" aria-label="Выделить ${p}% отряда">${p}<small>%</small></button>`).join('')}</div></div>${commander?`<div class="br-aimbar" hidden><button data-cancel-fire>Отмена · к фронту</button><span data-aim-instruction>Выберите клетку · двойное нажатие — огонь</span></div>`:''}`
  if(commander){
   this.root.querySelector('.br-mapbar')!.insertAdjacentHTML('beforeend',`<div class="br-front-artillery-summary" hidden aria-label="Поражено артиллерией"><span class="br-front-summary-label">Поражено артиллерией:</span><span class="br-front-artillery-score">Комбриг <b data-brigade-kills>0</b></span><span aria-hidden="true">|</span><span class="br-front-artillery-score">Комбаты <b data-battalion-kills>0</b></span></div>`)
   this.root.querySelector('.br-tactical-bottom')!.insertAdjacentHTML('beforebegin',`<div class="br-front-fire-controls" hidden role="group" aria-label="Режим бригадной артиллерии"><span>Режим бригадной артиллерии:</span><button data-front-fire-mode="precision" aria-pressed="true">Точный</button><button data-front-fire-mode="cross" aria-pressed="false">Крест</button></div>`)
   this.root.querySelectorAll<HTMLButtonElement>('[data-front-fire-mode]').forEach(button=>button.addEventListener('click',()=>this.setArtilleryMode(button.dataset.frontFireMode as BrigadeArtilleryMode)))
  }
  this.canvas=this.root.querySelector('canvas');this.observer=new ResizeObserver(()=>this.scheduleResize());this.observer.observe(this.root.querySelector('.br-field')!)
  this.root.querySelector('[data-back]')!.addEventListener('click',()=>{if(commander&&this.view==='sector')this.openView('front');else void this.confirmExit()})
  this.root.querySelector('[data-menu]')!.addEventListener('click',()=>{if(this.popup?.classList.contains('br-command-menu'))this.closePopup();else this.showMenu()})
  this.root.querySelector('[data-stop]')!.addEventListener('click',()=>{const group=this.selectedGroup;if(!group)return;const c:BrigadeCommand|null=group.convoyId!==undefined?{type:'cancel-convoy',convoyId:group.convoyId}:group.taskId!==undefined?{type:'cancel-transfer',taskId:group.taskId}:null;if(c)void this.command(c).then(ok=>{if(ok){this.selectedGroup=null;this.updateHud()}})})
  this.root.querySelector('[data-signal]')?.addEventListener('click',()=>this.showSignals())
  this.root.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>{
   b.onclick=()=>{this.closePopup();this.draft=null;this.tool=this.tool===b.dataset.tool&&commander?null:b.dataset.tool as typeof this.tool;this.updateHud()}
   b.oncontextmenu=e=>{e.preventDefault();if(commander)this.orderMenu(b.dataset.tool as OrderKind)}
  })
  this.root.querySelectorAll<HTMLButtonElement>('[data-percent]').forEach(b=>b.onclick=()=>{this.percent=Number(b.dataset.percent);this.updateHud()})
  if(commander){
   this.districtNav=document.createElement('nav');this.districtNav.className='br-district-nav';this.districtNav.setAttribute('aria-label','Соседние районы обороны')
   this.districtNav.innerHTML='<button data-district-step="-1" aria-label="Предыдущий район обороны"><svg viewBox="0 0 20 48" aria-hidden="true"><path d="M15 6 5 24 15 42"/></svg><span></span></button><button data-district-step="1" aria-label="Следующий район обороны"><svg viewBox="0 0 20 48" aria-hidden="true"><path d="m5 6 10 18L5 42"/></svg><span></span></button>'
   document.body.append(this.districtNav)
   this.districtPanel=document.createElement('nav');this.districtPanel.className='br-district-panel';this.districtPanel.setAttribute('aria-label','Остальные районы обороны')
   this.districtPanel.innerHTML=this.state.sectors.map((_,i)=>`<button data-sector="${i}" aria-label="Район ${sectorNumber(i,this.state!.config.count)}"><span>${sectorNumber(i,this.state!.config.count)}</span><i hidden></i></button>`).join('');document.body.append(this.districtPanel)
   this.districtPanel.querySelectorAll<HTMLButtonElement>('button').forEach(button=>bindDeliberateTap(button,()=>{
    if(this.view!=='sector'||this.pointers.size||this.gesture||this.drag||this.artilleryAim||this.state?.winner)return
    this.openView('sector',Number(button.dataset.sector))
   },this.abort!.signal))
   this.root.querySelector('[data-cancel-fire]')!.addEventListener('click',()=>{if(!this.artilleryAim?.pending)this.openView('front')})
   const battery=this.root.querySelector<HTMLButtonElement>('[data-battery]')!
   battery.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.button!==0||!this.state||this.state.winner||this.pointers.size||this.view!=='front')return
    event.preventDefault();try{battery.setPointerCapture(event.pointerId)}catch{this.cancelBatteryDrag();return}
    if(startArtilleryIconGesture(this.batteryGesture,event.pointerId,this.local(event),event.timeStamp))battery.classList.add('is-dragging')
   },{signal:this.abort!.signal})
   battery.addEventListener('pointermove',event=>moveArtilleryIconGesture(this.batteryGesture,event.pointerId,this.local(event)),{signal:this.abort!.signal})
   battery.addEventListener('pointerup',event=>{
    if(this.batteryDrag?.pointerId!==event.pointerId)return
    const point=this.local(event),ready=!!this.state&&brigadeArtilleryReadyIn(this.state,this.seat.side)<=0
    const action=endArtilleryIconGesture(this.batteryGesture,event.pointerId,point,event.timeStamp,ready)
    battery.classList.remove('is-dragging');if(battery.hasPointerCapture(event.pointerId))battery.releasePointerCapture(event.pointerId)
    if(!this.state||this.state.winner||this.view!=='front')return
    if(action==='toggle'){this.setArtilleryMode(this.artilleryMode==='precision'?'cross':'precision');return}
    if(action!=='aim')return
    const p=this.world(point),geo=frontGeometry(this.state.config.count,this.width,this.height,this.seat.side)
    if(p.x<geo.left||p.x>geo.right||p.y<geo.top||p.y>=geo.bottom)return
    const index=frontRowIndex(Math.floor((p.y-geo.top)/geo.height*this.state.config.count),this.state.config.count,this.seat.side)
    this.openView('sector',index);this.artilleryAim=beginBrigadeArtilleryAim(this.artilleryMode);this.updateHud()
   },{signal:this.abort!.signal})
   battery.addEventListener('pointercancel',()=>this.cancelBatteryDrag(),{signal:this.abort!.signal})
   battery.addEventListener('lostpointercapture',event=>{if(this.batteryDrag?.pointerId===event.pointerId)this.cancelBatteryDrag()},{signal:this.abort!.signal})
   battery.addEventListener('contextmenu',event=>event.preventDefault(),{signal:this.abort!.signal})
   battery.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();if(event.repeat)return;this.setArtilleryMode(this.artilleryMode==='precision'?'cross':'precision')}},{signal:this.abort!.signal})
   this.districtNav.querySelectorAll<HTMLButtonElement>('button').forEach(b=>bindDeliberateTap(b,()=>{
    if(this.view!=='sector'||this.pointers.size||this.drag||!this.state||this.state.winner)return
    const next=this.selected+Number(b.dataset.districtStep);if(next>=0&&next<this.state.config.count)this.openView('sector',next)
   },this.abort!.signal))
  }
  if(!commander)this.tool='move'
  protectBattleCanvas(this.canvas!,this.abort!.signal)
  this.canvas!.addEventListener('pointerdown',e=>this.pointerDown(e),{signal:this.abort!.signal})
  this.canvas!.addEventListener('pointermove',e=>this.pointerMove(e),{signal:this.abort!.signal})
  this.canvas!.addEventListener('pointerup',e=>this.pointerUp(e),{signal:this.abort!.signal})
  this.canvas!.addEventListener('pointercancel',()=>this.cancelGesture(),{signal:this.abort!.signal})
  this.canvas!.addEventListener('lostpointercapture',event=>{if(this.pointers.has(event.pointerId)||this.gesture?.pointerId===event.pointerId)this.cancelGesture()},{signal:this.abort!.signal})
  window.addEventListener('pointerdown',event=>{
   if(event.target instanceof Element&&event.target.closest('[data-battery]')&&this.pointers.size&&!this.pointers.has(event.pointerId))this.cancelGesture()
   if((this.batteryDrag&&this.batteryDrag.pointerId!==event.pointerId)||!(event.target instanceof Element&&event.target.closest('[data-battery]')))this.cancelBatteryDrag()
   if(this.pointers.size&&!this.pointers.has(event.pointerId))this.cancelGesture()
  },{capture:true,signal:this.abort!.signal})
  document.addEventListener('visibilitychange',()=>{this.cancelGesture();this.cancelBatteryDrag();this.localPresentation.reset();this.accumulator=0;if(!document.hidden){this.scheduleResize();this.ctx?.app.app.ticker.start()}},{signal:this.abort!.signal})
  window.addEventListener('pageshow',()=>{this.scheduleResize();this.ctx?.app.app.ticker.start()},{signal:this.abort!.signal})
  this.canvas!.addEventListener('contextlost',event=>{event.preventDefault();this.cancelGesture();this.cancelBatteryDrag()},{signal:this.abort!.signal})
  this.canvas!.addEventListener('contextrestored',()=>{this.frontCache=null;this.frontCacheKey='';this.scheduleResize()},{signal:this.abort!.signal})
  this.canvas!.addEventListener('wheel',e=>e.preventDefault(),{passive:false,signal:this.abort!.signal})
  this.root.addEventListener('keydown',e=>{if(e.key==='Escape'){if(this.popup){this.closePopup();this.draft=null}else if(this.view==='sector'&&commander)this.openView('front')}},{signal:this.abort!.signal})
  const resizeViewport=()=>{this.cancelGesture();this.cancelBatteryDrag();this.scheduleResize()}
  window.addEventListener('blur',()=>{this.cancelGesture();this.cancelBatteryDrag()},{signal:this.abort!.signal})
  window.addEventListener('resize',resizeViewport,{signal:this.abort!.signal})
  window.visualViewport?.addEventListener('resize',resizeViewport,{signal:this.abort!.signal})
  window.addEventListener(VIEWPORT_SETTLED,resizeViewport,{signal:this.abort!.signal})
  this.updateHud();this.resize()
 }
 private setArtilleryMode(mode:BrigadeArtilleryMode):void{
  if(!this.state||this.state.winner||this.seat.sector>=0||this.view!=='front'||(mode!=='precision'&&mode!=='cross'))return
  this.cancelBatteryDrag();this.artilleryMode=mode;this.updateHud()
 }
 private openView(view:'front'|'sector',index=this.selected):void{
  this.cancelGesture();this.cancelBatteryDrag()
  if(this.districtPanel)this.districtPanel.scrollTop=0
  this.artilleryAim=null;this.gesture=null;this.closePopup();if(this.state)clearDrag(this.state.sectors[this.selected].game);this.pointers.clear();this.pointerRect=null;this.draft=null;this.drag=null;this.press=null;this.selectedGroup=null;this.view=view;this.selected=index;if(view==='sector'&&this.state)preloadDistrictTexture(this.state.sectors[index].game.match.mapId);this.tool=this.seat.sector<0?null:'move';this.updateHud();this.resize();this.scheduleResize()
 }
 private scheduleResize():void{
  if(this.resizeFrame)return
  this.resizeFrame=requestAnimationFrame(()=>{this.resizeFrame=0;if(this.root?.isConnected)this.resize()})
 }
 private resize():void{
  if(!this.canvas||!this.root||this.resultShown)return;const safe=readSafeAreaInsets(),v=readGameViewport(),fit=brigadeDistrictLayout(v.width,v.height,safe,this.seat.sector<0&&this.view==='sector');this.markerScale=fit.scale;this.root.style.setProperty('--br-scale',String(fit.scale));
  this.root.style.setProperty('--br-frame-width',`${fit.width}px`);this.root.style.setProperty('--br-frame-height',`${fit.height}px`);this.root.style.setProperty('--br-frame-top',`${fit.top}px`);this.root.style.setProperty('--br-frame-left',`${fit.left}px`);this.root.style.setProperty('--br-header',`${fit.headerHeight}px`);this.root.style.setProperty('--br-safe-bottom',`${safe.bottom}px`);
  if(this.districtNav){
   this.districtNav.style.setProperty('--br-nav-y',`${fit.nav.centerY}px`)
   this.districtNav.style.setProperty('--br-nav-left',`${fit.nav.left}px`)
   this.districtNav.style.setProperty('--br-nav-next-left',`${fit.nav.right}px`)
   this.districtNav.style.setProperty('--br-nav-width',`${fit.nav.width}px`)
  }
  this.districtControlLayout=fit
  if(this.districtPanel){this.districtPanel.style.left=`${fit.panel.left}px`;this.districtPanel.style.right='auto';this.districtPanel.style.width=`${fit.panel.width}px`;this.layoutDistrictSignals()}
  const rect=this.canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,1.5)
  if(rect.width<=0||rect.height<=0)return
  this.width=rect.width;this.height=rect.height
  const bufferWidth=Math.round(rect.width*dpr),bufferHeight=Math.round(rect.height*dpr)
  if(this.canvas.width!==bufferWidth)this.canvas.width=bufferWidth
  if(this.canvas.height!==bufferHeight)this.canvas.height=bufferHeight
  this.clampCamera()
  if(this.state){
   const gap=Math.max(0,frontGeometry(this.state.config.count,this.width,this.height,this.seat.side).top)
   const bars=brigadeFrontBars(gap,safe.top)
   this.root.style.setProperty('--br-percent-height',`${bars.percentHeight}px`)
   this.root.style.setProperty('--br-mode-height',`${bars.modeHeight}px`)
   this.root.style.setProperty('--br-summary-height',`${bars.summaryHeight}px`)
  }
  this.draw()
 }
 private layoutDistrictSignals():void{
  const panel=this.districtPanel,fit=this.districtControlLayout;if(!panel||!fit)return
  const buttons=Array.from(panel.querySelectorAll<HTMLButtonElement>('button')).filter(b=>!b.hidden)
  const stack=brigadeDistrictSignalStack(fit.fieldHeight,fit.panel.width,buttons.length)
  panel.hidden=this.view!=='sector'||this.seat.sector>=0||!!this.state?.winner||!stack.visible
  panel.style.top=`${fit.fieldTop+stack.top}px`;panel.style.height=`${stack.height}px`
  panel.style.setProperty('--br-signal-size',`${stack.size}px`)
  buttons.forEach((button,index)=>{
   button.style.height=`${stack.step}px`;button.style.top=`${index*stack.step}px`
  })
 }
 private local(e:{clientX:number;clientY:number}){const r=this.pointerRect??this.canvas!.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top}}
 private world(p:{x:number;y:number}){return{x:(p.x-this.camera.x)/this.camera.scale,y:(p.y-this.camera.y)/this.camera.scale}}
 private screen(p:{x:number;y:number}){return{x:p.x*this.camera.scale+this.camera.x,y:p.y*this.camera.scale+this.camera.y}}
 private clampCamera(){this.camera={scale:1,x:0,y:0}}
 private cell(e:{clientX:number;clientY:number}):GridCell{
  const p=this.local(e),col=Math.max(0,Math.min(9,Math.floor(p.x/this.width*10)));let row=Math.max(0,Math.min(19,Math.floor(p.y/this.height*20)));if(this.seat.side==='red')row=19-row;return{col,row}
 }
 private viewport(){return {x:0,y:0,width:this.width,height:this.height,side:this.seat.side}}
 private cancelBatteryDrag():void{
  const drag=this.batteryDrag,battery=this.root?.querySelector<HTMLButtonElement>('[data-battery]')
  cancelArtilleryIconGesture(this.batteryGesture);battery?.classList.remove('is-dragging')
  if(drag&&battery?.hasPointerCapture(drag.pointerId)){try{battery.releasePointerCapture(drag.pointerId)}catch{/* The browser already released it. */}}
 }
 private cancelGesture():void{
  const captured=[...this.pointers.keys()]
  this.gesture=null;this.drag=null;this.press=null;this.pointerRect=null;this.pointers.clear()
  if(this.artilleryAim)interruptBrigadeArtilleryAim(this.artilleryAim)
  if(this.state)clearDrag(this.state.sectors[this.selected].game)
  for(const id of captured)if(this.canvas?.hasPointerCapture(id)){try{this.canvas.releasePointerCapture(id)}catch{/* Browser already cancelled. */}}
 }
 private pointerDown(e:PointerEvent):void{
  if(!this.state||this.state.winner)return
  if(e.pointerType==='mouse'&&e.button!==0)return
  if(!e.isPrimary||this.pointers.size>0){this.cancelGesture();return}
  try{this.canvas!.setPointerCapture(e.pointerId)}catch{this.cancelGesture();return}
  this.pointerRect=this.canvas!.getBoundingClientRect();const p=this.local(e);this.pointers.set(e.pointerId,p)
  if(this.view==='front'){
   const group=[...this.marks].reverse().find(m=>Math.abs(m.x-p.x)<m.size/2+5&&Math.abs(m.y-p.y)<m.size/2+5)??null
   this.press={...p,at:Date.now(),group,cameraX:this.camera.x,cameraY:this.camera.y};return
  }
  if(!battleCellAt(p,this.viewport())){this.cancelGesture();return}
  if(this.seat.sector>=0){const game=this.state.sectors[this.selected].game;game.mySide=this.seat.side;this.gesture=beginBattleGesture(game,e.pointerId,p,this.viewport())}
  this.closePopup();this.draft=null;this.drag={from:this.cell(e),to:this.cell(e),path:[this.cell(e)]};this.press={...p,at:Date.now(),group:null,cameraX:0,cameraY:0}
 }
 private pointerMove(e:PointerEvent):void{
  if(!this.state||!this.pointers.has(e.pointerId))return;const p=this.local(e);this.pointers.set(e.pointerId,p)
  if(this.view==='front'){
   return
  }
  if(this.gesture){moveBattleGesture(this.gesture,p,this.viewport());if(battleGestureDragged(this.gesture))onCapturedDragMove(this.state.sectors[this.selected].game,this.gesture.source,this.gesture.targetCell);return}
  if(!this.drag)return;if(this.press&&Math.hypot(p.x-this.press.x,p.y-this.press.y)>12*this.markerScale)this.press.dragged=true;this.drag.to=this.cell(e);const last=this.drag.path.at(-1)!
  if(last.col!==this.drag.to.col||last.row!==this.drag.to.row){if(this.drag.path.length<80)this.drag.path.push(this.drag.to)}

 }
 private pointerUp(e:PointerEvent):void{
  if(!this.state||!this.pointers.has(e.pointerId))return;const p=this.local(e);this.pointers.delete(e.pointerId);this.pointerRect=null
  const press=this.press;this.press=null
  if(this.view==='front'){
   if(!press)return;const moved=Math.hypot(p.x-press.x,p.y-press.y),wp=this.world(p),world=unprojectWorld(wp,this.state.config.count,this.width,this.height,this.seat.side),index=Math.max(0,Math.min(this.state.config.count-1,Math.floor(world.y*9-(9-this.state.config.count)/2))),front=frontGeometry(this.state.config.count,this.width,this.height,this.seat.side)
   if(press.group&&moved>12){this.selectedGroup=press.group;this.routeGroup(index,this.seat.side==='red'?wp.x>front.right:wp.x<front.left);return}
   if(moved>12)return
   if(this.selectedGroup&&(!press.group||this.groupKey(press.group)!==this.groupKey(this.selectedGroup))){this.routeGroup(index,this.seat.side==='red'?wp.x>front.right:wp.x<front.left);return}
   if(press.group){this.selectedGroup=this.selectedGroup?null:press.group;this.updateHud();return}
   this.selectedGroup=null;if(wp.x>=front.left&&wp.x<=front.right&&wp.y>=front.top&&wp.y<=front.bottom)this.openView('sector',index);else this.closePopup();return
  }
  if(!this.drag)return;const drag=this.drag,from=drag.from,to=this.cell(e);this.drag=null;clearDrag(this.state.sectors[this.selected].game)
  if(this.artilleryAim){
   const aim=this.artilleryAim,cell=battleCellAt(p,this.viewport()),start=press?battleCellAt(press,this.viewport()):null
   const deliberate=!!press&&!press.dragged&&Math.hypot(p.x-press.x,p.y-press.y)<=8&&Date.now()-press.at<=650&&drag.path.length===1&&start?.col===cell?.col&&start?.row===cell?.row
   const action=tapBrigadeArtilleryAim(aim,cell,performance.now(),deliberate)
   if(action==='confirm'&&cell){const sector=this.selected;void this.command({type:'brigade-fire',sector,to:cell,mode:aim.mode,shot:nextBrigadeArtilleryShot(this.state,this.seat.side),commandId:crypto.randomUUID()}).then(ok=>{if(!this.root||this.artilleryAim!==aim||this.view!=='sector'||this.selected!==sector)return;if(ok)this.openView('front');else{resetBrigadeArtillerySubmission(aim);this.updateHud()}})}
   this.updateHud()
   return
  }
  if(this.seat.sector>=0){
   const game=this.state.sectors[this.selected].game,gesture=this.gesture;this.gesture=null
   if(gesture)moveBattleGesture(gesture,p,this.viewport())
   const target=battleCellAt(p,this.viewport()),moved=gesture?battleGestureDragged(gesture):!!press&&(press.dragged||Math.hypot(p.x-press.x,p.y-press.y)>8)
   const command=battalionPointerCommand(game,this.seat.side,this.selected,gesture,target,moved,this.percent)
   if(command)void this.command(command).then(ok=>{if(!ok)this.rejectAt(target)})
   else if(battalionRelocationIntent(game,this.seat.side,gesture,target,moved)){this.message('Нет проходимого маршрута к этой клетке. Выберите другую позицию в тылу.');this.rejectAt(target)}
   else if(moved&&gesture&&target&&gesture.source.kind!=='artillery'&&gesture.source.side===this.seat.side){const from=resolveCapturedSource(game,gesture.source);if(from&&(from.col!==target.col||from.row!==target.row)){this.message(rejectedMoveReason({...game,troopPercent:this.percent},gesture.source,target,false));this.rejectAt(target)}}
   return
  }
  if(!this.tool){const sec=this.state.sectors[this.selected];const hit=Object.values(sec.orders[this.seat.side]).find(o=>o&&(o.path??[o.from,o.to]).some(v=>Math.hypot(v.col-to.col,v.row-to.row)<1.5));if(hit)this.orderMenu(hit.kind);return}
  if(press&&Date.now()-press.at>650&&drag.path.length<2&&this.state.sectors[this.selected].orders[this.seat.side][this.tool as OrderKind]){this.orderMenu(this.tool as OrderKind);return}
  let kind=this.tool as OrderKind,shape:'line'|'area'='line',target=to,radius=1.4
  const closed=drag.path.length>=5&&Math.hypot(from.col-to.col,from.row-to.row)<2
  if(kind==='reserve'||(kind==='attack'&&(closed||drag.path.length<2))){shape='area';if(drag.path.length>2){const cols=drag.path.map(v=>v.col),rows=drag.path.map(v=>v.row);target={col:Math.round((Math.min(...cols)+Math.max(...cols))/2),row:Math.round((Math.min(...rows)+Math.max(...rows))/2)};radius=Math.min(5,Math.max(1.4,(Math.max(...cols)-Math.min(...cols))/2,(Math.max(...rows)-Math.min(...rows))/2))}}
  if(kind==='attack'&&shape==='line'&&(this.seat.side==='blue'?to.row>from.row:to.row<from.row))kind='retreat'
  const order:BrigadeOrder={kind,from,to:target,percent:this.percent,at:this.state.time,path:drag.path,shape,radius}
  if(kind==='reserve'){
   if(!getMapCell(this.state.sectors[this.selected].game.match.mapId,target.col,target.row).layers.passable){this.message('Выберите доступную клетку для сбора');this.rejectAt(target);return}
   this.draft=order;this.countPicker(p,99,35,'Собрать',async amount=>{const ok=await this.command({type:'order',sector:this.selected,...order,amount});if(ok)this.draft=null;return ok});return
  }
  void this.command({type:'order',sector:this.selected,...order}).then(ok=>{if(!ok)this.rejectAt(target)})
 }
 private hasRoute(group:FrontMark):boolean{return group.taskId!==undefined||group.convoyId!==undefined}
 private groupKey(group:FrontMark):string{return group.taskId!==undefined?`task:${group.taskId}`:group.convoyId!==undefined?`convoy:${group.convoyId}`:`${group.index}:${group.rear?'rear':group.id??''}`}
 private groupAmount(group:FrontMark):number{
  const s=this.state!,side=this.seat.side
  if(group.convoyId!==undefined)return s.convoys.find(c=>c.id===group.convoyId&&c.side===side)?.amount??0
  if(group.taskId!==undefined)return s.transfers?.find(t=>t.id===group.taskId&&t.side===side)?.amount??0
  if(group.rear)return s.reserve[side][group.index]
  const source=collectedReserves(s.sectors[group.index],side).find(o=>o.id===group.id)
  return source?Math.max(0,source.troops-reservedAmount(s,group.index,side,source.id)):0
 }
 private routeGroup(index:number,rear:boolean):void{
  const source=this.selectedGroup;if(!source||!this.state)return
  let c:BrigadeCommand
  if(source.convoyId!==undefined){
   const convoy=this.state.convoys.find(v=>v.id===source.convoyId)
   c=convoy?.kind==='neighbor'&&convoy.taskId!==undefined
    ?{type:'reroute-transfer',taskId:convoy.taskId,percent:this.percent,requestId:crypto.randomUUID(),kind:rear?'withdraw':'transfer',to:index}
    :{type:'reroute-convoy',convoyId:source.convoyId,percent:this.percent,requestId:crypto.randomUUID(),kind:rear?'rear':'reinforce',to:index}
  }
  else if(source.taskId!==undefined)c={type:'reroute-transfer',taskId:source.taskId,percent:this.percent,requestId:crypto.randomUUID(),kind:rear?'withdraw':'transfer',to:index}
  else{
   if(source.rear&&rear&&source.index===index){this.selectedGroup=null;this.updateHud();return}
   if(!source.rear&&!rear&&source.index===index){this.openView('sector',index);return}
   const amount=this.groupAmount(source)
   if(amount<1){this.message('Группа уже переместилась');this.selectedGroup=null;return}
   const units=Math.floor(amount*this.percent/100)
   if(units<1){this.message('В выбранной доле нет целого юнита');return}
   c=source.rear?{type:rear?'rear':'reinforce',from:source.index,to:index,amount:units}:{type:rear?'withdraw':'transfer',sector:source.index,to:index,percent:this.percent,sourceId:source.id}
  }
  void this.command(c).then(ok=>{if(ok){this.selectedGroup=null;this.updateHud()}})
 }
 private async command(c:BrigadeCommand):Promise<boolean>{
  if(!this.state)return false
  if(this.data.offline){const err=applyBrigadeCommand(this.state,this.seat,c);if(err){this.message(err);return false}this.updateHud();return true}
  if(!this.commandConnectionReady()){this.message('Ожидаем восстановление связи с ведущим. Новый приказ не отправлен.');return false}
  try{if(!this.commandOutbox)throw Error('Не удалось открыть сохранённую очередь приказов. Переподключитесь.');this.commandOutbox.enqueue(crypto.randomUUID(),c,JSON.stringify(c));this.flushCommandOutbox();return true}catch(error){this.message((error as Error).message);return false}
 }
 private commandConnectionReady():boolean{return auth.currentUser?.uid===this.commandOwner&&this.room?.status==='playing'&&!this.syncConflict&&Date.now()-this.lastConnection<8000&&(this.host||this.lastHostSnapshotAt!==null&&performance.now()-this.lastHostSnapshotAt<8000)}
 private flushCommandOutbox():void{
  const outbox=this.commandOutbox,signal=this.abort?.signal;if(!outbox||!signal)return
  void outbox.flush(async row=>{const result=await brigadeApi<{id:number}>(`${this.data.code}/command`,{command:row.payload,requestId:row.id},12000,undefined,signal);if(!Number.isSafeInteger(result.id)||result.id<1)throw Error('Нет подтверждения записи приказа');return String(result.id)},()=>!signal.aborted&&this.commandConnectionReady()).catch(error=>this.message((error as Error).message))
 }
 private acknowledgeCommands(ack:number):void{
  const receipts=brigadeCommandReceipts(this.state)
  this.commandOutbox?.acknowledge(row=>!!row.remoteId&&Number(row.remoteId)<=ack||receipts.some(r=>r.requestId===row.id&&r.id<=ack),row=>{const receipt=receipts.find(r=>r.requestId===row.id&&r.id<=ack);return receipt?{accepted:receipt.accepted,reason:receipt.reason}:{} })
 }
 private updateNetworkStatus():void{
  const el=this.root?.querySelector<HTMLElement>('.br-network');if(!el)return
  const text=this.data.offline?'':this.syncConflict?'Восстанавливаем подтверждённое состояние боя…':Date.now()-this.lastConnection>8000?'Связь прервана. Восстанавливаем соединение…':!this.host&&(this.lastHostSnapshotAt===null||performance.now()-this.lastHostSnapshotAt>8000)?'Ведущий не обновляет бой. Ожидаем его возвращения…':''
  if(this.layout!=='battle'){el.textContent=text;return}
  // In battle the link state is a wordless amber marker; the text goes to diagnostics only.
  const state=!text?'':this.syncConflict?'recovering':Date.now()-this.lastConnection>8000?'lost':'host'
  if(this.linkState!==state){this.linkState=state;if(text)reportBattleStatus('Комбриг',text,true)}
  if(el.dataset&&(el.dataset.link??'')!==state){if(state)el.dataset.link=state;else delete el.dataset.link;el.setAttribute?.('aria-label',text)}
  if(el.textContent)el.textContent=''
 }
 private closePopup():void{this.root?.querySelector('[data-menu]')?.setAttribute('aria-expanded','false');this.popup?.remove();this.popup=null}
 private makePopup(p:{x:number;y:number},className=''):HTMLElement{
  this.closePopup();const el=document.createElement('div');el.className='br-context '+className;el.setAttribute('role','dialog');this.root!.querySelector('.br-field')!.append(el);this.popup=el
  const popupWidth=Math.min(232,Math.max(168,this.width-16)),popupTop=Math.max(8,Math.min(Math.max(8,this.height-300),Math.max(58,p.y-90)))
  el.style.width=`${popupWidth}px`;el.style.maxHeight=`${Math.max(60,this.height-popupTop-8)}px`
  el.style.left=`${Math.max(8,Math.min(this.width-popupWidth-8,p.x+20))}px`;el.style.top=`${popupTop}px`;return el
 }
 private countPicker(p:{x:number;y:number},max:number,value:number,title:string,submit:(value:number)=>Promise<boolean>):void{
  const pop=this.makePopup(p,'br-count-picker'),digits=max>99?3:2;value=Math.min(max,value)
  pop.innerHTML=`<div class="br-context-title"><span>${escapeHtml(title)}</span><button data-close aria-label="Отмена">×</button></div><div class="br-wheel-label">Юнитов</div><div class="br-wheels" aria-label="Количество юнитов">${Array.from({length:digits},(_,i)=>`<div class="br-wheel" role="spinbutton" tabindex="0" aria-label="${digits-i===3?'Сотни':digits-i===2?'Десятки':'Единицы'}" aria-valuemin="0" aria-valuemax="9">${Array.from({length:10},(_,d)=>`<div data-digit="${d}">${d}</div>`).join('')}</div>`).join('')}</div><button class="br-confirm">Приказ</button><span class="br-count-error" role="status"></span>`
  pop.querySelector('[data-close]')!.addEventListener('click',()=>{this.closePopup();this.draft=null;this.selectedGroup=null})
  const wheels=Array.from(pop.querySelectorAll<HTMLElement>('.br-wheel')),chars=String(value).padStart(digits,'0')
  const read=()=>Number(wheels.map(w=>Math.max(0,Math.min(9,Math.round(w.scrollTop/40)))).join(''))
  wheels.forEach((w,i)=>{
   w.scrollTop=Number(chars[i])*40
   const update=()=>{const digit=Math.max(0,Math.min(9,Math.round(w.scrollTop/40)));w.setAttribute('aria-valuenow',String(digit));w.querySelectorAll('[data-digit]').forEach((d,j)=>d.classList.toggle('chosen',j===digit));if(this.draft)this.draft.amount=read()};update();w.addEventListener('scroll',update)
   w.addEventListener('keydown',e=>{if(!['ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();w.scrollTo({top:Math.max(0,Math.min(9,Math.round(w.scrollTop/40)+(e.key==='ArrowUp'?-1:1)))*40,behavior:'auto'})})
  })
  const button=pop.querySelector<HTMLButtonElement>('.br-confirm')!
  button.onclick=async()=>{const amount=read();if(amount<1||amount>max){pop.querySelector('.br-count-error')!.textContent=`От 1 до ${max}`;return}button.disabled=true;if(await submit(amount))this.closePopup();else button.disabled=false}
 }
 private orderMenu(kind:OrderKind):void{
  const order=this.state?.sectors[this.selected].orders[this.seat.side][kind];if(!order)return
  const pop=this.makePopup({x:20,y:80});pop.innerHTML=`<div class="br-context-title">${labels[kind]}<button data-close aria-label="Закрыть">×</button></div>${kind==='reserve'?'<button data-edit>Изменить количество</button>':''}<button data-remove>Отменить приказ</button>`
  pop.querySelector('[data-close]')!.addEventListener('click',()=>this.closePopup())
  pop.querySelector('[data-remove]')!.addEventListener('click',async()=>{if(await this.command({type:'clear',sector:this.selected,kind}))this.closePopup()})
  pop.querySelector('[data-edit]')?.addEventListener('click',()=>{this.draft={...order};this.countPicker(this.point(order.to),99,order.amount??35,'Собрать',async amount=>{const ok=await this.command({type:'order',sector:this.selected,...order,amount});if(ok)this.draft=null;return ok})})
 }
 private showSignals():void{
  this.cancelGesture()
  const pop=this.makePopup({x:35,y:70});pop.innerHTML=`<div class="br-context-title">Состояние района<button data-close aria-label="Закрыть">×</button></div>${(['normal','danger','critical'] as SectorSignal[]).map((level,i)=>`<button data-level="${level}"><i class="br-status-dot ${level}"></i>${['Справляемся','Опасные бои','Критическая ситуация'][i]}</button>`).join('')}`
  pop.querySelector('[data-close]')!.addEventListener('click',()=>this.closePopup());pop.querySelectorAll<HTMLButtonElement>('[data-level]').forEach(b=>b.onclick=async()=>{if(await this.command({type:'signal',sector:this.selected,level:b.dataset.level as SectorSignal}))this.closePopup()})
 }
 private showMenu():void{
  this.cancelGesture();this.cancelBatteryDrag()
  const pop=this.makePopup({x:this.width-254,y:70},'br-command-menu');this.root?.querySelector('[data-menu]')?.setAttribute('aria-expanded','true');pop.innerHTML=`<div class="br-context-title"><span>Командование</span><button data-close aria-label="Закрыть">×</button></div><p class="br-menu-info"><span>${this.data.offline?'Учебный бой':escapeHtml(this.data.code??'')}</span><b>${formatDuration(this.state!.time)}</b></p>${this.seat.sector<0&&!this.artilleryAim?`<button data-districts>${commandGlyph('districts')}<span>Районы обороны</span></button>`:''}<button data-help>${commandGlyph('help')}<span>Управление</span></button>${this.view==='front'?`<button data-fit>${commandGlyph('fit')}<span>Весь фронт</span></button>`:''}<button data-exit>${commandGlyph('exit')}<span>Выйти из боя</span></button>`
  pop.querySelector('[data-close]')!.addEventListener('click',()=>this.closePopup());pop.querySelector('[data-exit]')!.addEventListener('click',()=>{this.closePopup();void this.confirmExit()});pop.querySelector('[data-fit]')?.addEventListener('click',()=>{this.camera={scale:1,x:0,y:0};this.closePopup();this.resize()})
  pop.querySelector('[data-districts]')?.addEventListener('click',()=>this.showDistrictMenu())
  if(this.lastNoticeText)pop.insertAdjacentHTML('beforeend',`<p class="br-menu-notice">${escapeHtml(this.lastNoticeText)}</p>`)
  if(this.view==='front'&&this.seat.sector<0){
   const totals=brigadeArtilleryTotals(this.state!,this.seat.side)
   pop.insertAdjacentHTML('beforeend',`<section class="br-menu-battery"><h3>Бригадная батарея</h3><div class="br-menu-fire" role="group" aria-label="Тип удара бригадной артиллерии"><button data-menu-fire="precision" aria-pressed="${this.artilleryMode==='precision'}">${commandGlyph('precision')}<span>Точный</span></button><button data-menu-fire="cross" aria-pressed="${this.artilleryMode==='cross'}">${commandGlyph('cross')}<span>Крест</span></button></div><p>Потери врага от артиллерии, юнитов</p><dl><div><dt>Комбриг</dt><dd>${totals.brigade}</dd></div><div><dt>Комбаты</dt><dd>${totals.battalions}</dd></div></dl></section>`)
   pop.querySelectorAll<HTMLButtonElement>('[data-menu-fire]').forEach(button=>button.addEventListener('click',()=>{this.setArtilleryMode(button.dataset.menuFire as BrigadeArtilleryMode);this.closePopup()}))
  }
  pop.querySelector('[data-help]')!.addEventListener('click',()=>{pop.innerHTML=this.seat.sector>=0?'<div class="br-context-title">Управление<button data-close aria-label="Закрыть">×</button></div><p>Перемещение орудия: нажмите клетку своего заднего ряда или крайней колонки до четырёх клеток вперёд от заднего ряда либо перетащите туда орудие. Перемещать и менять маршрут можно даже во время перезарядки и под огнём. Орудие объезжает препятствия в тыловой полосе; через непроходимую местность не проходит.</p><p>Выстрел: тяните от орудия к клетке цели вне своего тылового коридора или к обнаруженному врагу. Отряд: выберите долю и тяните от базы или позиции.</p><p>Вы и Враг — общая численность в этом районе, как в режиме «Комбат». Позиции скрытого противника не раскрываются.</p><p>Красная точка рядом с номером района — ввод вражеских пополнений: маленькая менее 100, средняя 100–249, большая от 250.</p>':'<div class="br-context-title">Управление<button data-close aria-label="Закрыть">×</button></div><p>Район — открыть карту. Масштаб и положение фронта закреплены.</p><p>Бригадная артиллерия — круглый прицел в тылу. Двойное нажатие меняет снаряд: точный или крест. Тяните значок к району, затем дважды нажмите клетку цели. «Отмена» возвращает к фронту. Перезарядка — 15 секунд.</p><p>Резерв — выбрать отряд, долю и район или место в тылу. Переходы выполняются автоматически. После прибытия к базе партия вводится постепенно за 10 секунд; перекрытые подходы увеличивают это время.</p><p>Группа в пути — выбрать её и новое назначение. «Остановить» прекращает дальнейшую передачу; группу можно выбрать и направить снова.</p><p>Красный — предел обороны: не выходить, не бежать к линии. Жёлтый — выделить часть сил для цели, сохранив прикрытие. Зелёный — место сбора и численность.</p><p>Разведка резервов: пустой круг — не замечены; четверть — подход; половина — сосредоточение; полный — ввод менее 100; крупный — 100–249; самый крупный — от 250.</p><p>Повторное нажатие на цвет выключает рисование. Нажмите приказ на карте, чтобы изменить или отменить.</p>';pop.querySelector('[data-close]')!.addEventListener('click',()=>this.closePopup())})
 }
 private showDistrictMenu():void{
  if(!this.state||this.seat.sector>=0||this.artilleryAim)return
  const items=districtIndicators(this.state,this.seat.side,this.view==='sector'?this.selected:-1),pop=this.makePopup({x:this.width-190,y:70})
  pop.innerHTML=`<div class="br-context-title">Районы обороны<button data-close aria-label="Закрыть">×</button></div><div class="br-district-menu">${items.map(item=>`<button data-sector="${item.index}" data-signal="${item.signal}" aria-label="Район ${item.number}${item.incoming?`, пополнение противника ${Math.floor(item.incoming)}`:''}">${item.number}<i ${item.size?'':'hidden'} data-size="${item.size??''}"></i></button>`).join('')}</div>`
  pop.querySelector('[data-close]')!.addEventListener('click',()=>this.closePopup())
  pop.querySelectorAll<HTMLButtonElement>('[data-sector]').forEach(button=>bindDeliberateTap(button,()=>{if(!this.state?.winner)this.openView('sector',Number(button.dataset.sector))},this.abort!.signal))
 }
 private updateHud():void{
  if(!this.root||!this.state||this.layout!=='battle')return
  const s=this.state,side=this.seat.side,commander=this.seat.sector<0,sector=this.view==='sector'
  this.root.dataset.viewerSide=side
  if(this.districtPanel)this.districtPanel.dataset.viewerSide=side
  this.root.classList.toggle('br-sector-view',sector);this.root.classList.toggle('br-reserve-selected',!!this.selectedGroup&&!sector);this.root.classList.toggle('br-commander',commander)
  const hud=battalionHud(s,this.selected,side),strength=hud.own;this.root.querySelector('[data-enemy]')!.textContent=String(hud.enemy.total);for(const key of ['total','bases','field'] as const)this.root.querySelector(`[data-${key}]`)!.textContent=String(strength[key]);
  this.root.querySelector('.br-artillery-live')?.remove()
  const artillery=this.root.querySelector<HTMLElement>('.br-artillery-count')!
  artillery.hidden=!sector
  if(sector)updateArtilleryBadge(artillery,s.sectors[this.selected].game,side)
  const incoming=this.root.querySelector<HTMLElement>('[data-incoming]')!;incoming.hidden=!sector||!hud.incoming;incoming.dataset.size=hud.incomingSize??'';incoming.setAttribute('aria-label',`Ввод пополнения противника: ${hud.incoming<100?'менее 100':hud.incoming<250?'100–249':'от 250'} бойцов`);incoming.title=incoming.getAttribute('aria-label')!
  const aiming=!!this.artilleryAim
  this.root.classList.toggle('br-aiming',aiming)
  const summary=this.root.querySelector<HTMLElement>('.br-front-artillery-summary')
  if(summary){
   summary.hidden=sector||!commander
   const totals=brigadeArtilleryTotals(s,side)
   for(const [selector,count,label] of [['[data-brigade-kills]',totals.brigade,'Комбриг'],['[data-battalion-kills]',totals.battalions,'Комбаты']] as const){
    const badge=summary.querySelector<HTMLElement>(selector)!,value=String(count)
    badge.textContent=value;badge.dataset.wide=String(value.length>3);badge.setAttribute('aria-label',`${label}: уничтожено ${value} юнитов`)
   }
  }
  const fireControls=this.root.querySelector<HTMLElement>('.br-front-fire-controls')
  if(fireControls){fireControls.hidden=sector||!commander;fireControls.querySelectorAll<HTMLButtonElement>('button').forEach(button=>{const active=button.dataset.frontFireMode===this.artilleryMode;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));button.disabled=!!s.winner})}
  const battery=this.root.querySelector<HTMLButtonElement>('[data-battery]')
  if(battery){
   battery.hidden=sector||!s.brigadeArtillery||!!s.winner
   const ready=brigadeArtilleryReadyIn(s,side),mode=this.artilleryMode==='precision'?'Точный удар':'Крестообразный удар'
   battery.dataset.side=side;battery.dataset.mode=this.artilleryMode;battery.classList.toggle('is-reloading',ready>0)
   battery.setAttribute('aria-label',`Бригадная артиллерия. ${mode}. ${ready>0?`Готовность через ${Math.ceil(ready)} с. `:''}Двойное нажатие — сменить снаряд, тяните к району обороны`)
   battery.title=`${mode} · двойное нажатие — сменить снаряд · тяните к району`
   const countdown=battery.querySelector<HTMLElement>('[data-battery-ready]')!;countdown.hidden=ready<=0;countdown.textContent=ready>0?String(Math.ceil(ready)):''
   battery.querySelector<HTMLElement>('[data-battery-mode]')!.hidden=this.artilleryMode!=='cross'
  }
  const aimbar=this.root.querySelector<HTMLElement>('.br-aimbar');if(aimbar){aimbar.hidden=!aiming;this.root.querySelector<HTMLButtonElement>('[data-cancel-fire]')!.disabled=!!this.artilleryAim?.pending;if(aiming)this.root.querySelector('[data-aim-instruction]')!.textContent=this.artilleryAim!.pending?'Приказ передаётся…':`${this.artilleryAim!.mode==='precision'?'Точный удар':'Крест · до 5 клеток'} · двойное нажатие — огонь`}
  if(this.districtPanel){this.districtPanel.hidden=!sector||!commander||!!s.winner;const items=districtIndicators(s,side,this.selected);this.districtPanel.querySelectorAll<HTMLButtonElement>('button').forEach(b=>{const item=items.find(i=>i.index===Number(b.dataset.sector));b.hidden=!item;if(item){b.dataset.signal=item.signal;b.disabled=aiming;const dot=b.querySelector('i')!;dot.hidden=!item.size;dot.dataset.size=item.size??'';b.setAttribute('aria-label',`Район ${item.number}${item.incoming?`, пополнение противника ${Math.floor(item.incoming)}`:''}`)}});this.layoutDistrictSignals()}
  const group=this.selectedGroup
  if(group){const amount=this.groupAmount(group);if(amount<1){this.selectedGroup=null;this.root.classList.remove('br-reserve-selected')}else {const convoy=group.convoyId!==undefined?s.convoys.find(c=>c.id===group.convoyId):undefined;const phase=convoy?.arrivedAt!==undefined?(convoy.paused?'остановлен':convoy.waiting==='entry'?'ввод заблокирован':'поступает на базу'):'в пути';this.root.querySelector('.br-transfer-count')!.textContent=this.hasRoute(group)?`${Math.floor(amount*this.percent/100)} / ${Math.floor(amount)} ${phase}`:`${Math.floor(amount*this.percent/100)} / ${Math.floor(amount)}` }}
  const editingRoute=!!this.selectedGroup&&this.hasRoute(this.selectedGroup)
  this.root.querySelector<HTMLButtonElement>('[data-stop]')!.hidden=!editingRoute
  this.root.querySelector('.br-mapnumber')!.textContent=sector?sectorNumber(this.selected,s.config.count):''
  if(this.districtNav){
   this.districtNav.hidden=!sector||!commander||!!s.winner
   this.districtNav.querySelectorAll<HTMLButtonElement>('button').forEach(b=>{const next=this.selected+Number(b.dataset.districtStep),outside=next<0||next>=s.config.count;b.disabled=outside||aiming;b.querySelector('span')!.textContent=outside?'':sectorNumber(next,s.config.count)})
  }
  this.root.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>{const active=b.dataset.tool===this.tool;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active))})
  const suggested=s.sectors[this.selected].orders[side].attack?.percent??s.sectors[this.selected].orders[side].retreat?.percent
  this.root.querySelectorAll<HTMLButtonElement>('[data-percent]').forEach(b=>{b.disabled=false;b.classList.toggle('active',Number(b.dataset.percent)===this.percent);b.classList.toggle('suggested',!commander&&suggested!==this.percent&&Number(b.dataset.percent)===suggested);b.setAttribute('aria-pressed',String(Number(b.dataset.percent)===this.percent))})
  const signal=this.root.querySelector<HTMLElement>('[data-signal]');if(signal)signal.dataset.level=s.sectors[this.selected].signals?.[side]??'normal'
  const ownNotices=s.notices.filter(n=>n.side===side&&(commander||n.sector===this.seat.sector)),latest=ownNotices.at(-1)
  if(latest&&latest.id>this.lastSeenNotice){this.lastSeenNotice=latest.id;this.message(latest.text,false)}
  this.updateNetworkStatus()
  if(s.winner&&!this.resultShown)this.showOutcome()
 }
 /** Pre-battle screens show errors in place. During battle nothing is written over the
  * field (owner decision of 14 December 2026): the text goes to the diagnostics the player
  * opens and to the command menu; refused gestures get a wordless cell cue instead. */
 private message(text:string,error=true):void{if(!this.root)return;const wait=this.root.querySelector('.br-error');if(wait){wait.textContent=text;return}reportBattleStatus('Комбриг',text,error);if(error)this.lastNoticeText=text}
 /** Brief outline pulse on a refused target cell of the open battalion map. */
 private rejectAt(cell:GridCell|null):void{if(!cell||!this.canvas||this.view!=='sector')return;const r=this.canvas.getBoundingClientRect(),b=battleCellRect(cell,this.viewport());flashRejectedCell({left:r.left+b.x,top:r.top+b.y,width:b.width,height:b.height})}
 private draw():void{
  const canonical=this.state;this.drawingCanonical=canonical
  if(canonical&&!this.host&&!this.data.offline)this.state=this.presentation.view(canonical,this.seat.side,performance.now(),this.view==='sector'?this.selected:undefined)
  try{this.drawPresented()}finally{this.state=canonical;this.drawingCanonical=null}
 }
 private drawPresented():void{
  if(!this.canvas||!this.state||!this.width||!this.height)return
  const ctx=this.canvas.getContext('2d');if(!ctx||ctx.isContextLost?.())return
  const dpr=this.canvas.width/this.width;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.textBaseline='alphabetic';ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high'
  if(this.view==='front')this.drawFront(ctx)
  else{const display=this.state.sectors[this.selected].game,g=(this.drawingCanonical??this.state).sectors[this.selected].game;g.mySide=this.seat.side;ctx.save();ctx.scale(this.width/COMBAT_VIEW.width,this.height/COMBAT_VIEW.fieldHeight);renderGameState(ctx,g,COMBAT_VIEW.width,COMBAT_VIEW.fieldHeight,{columnPositions:display===g?this.localPresentation.positions(g,this.seat.side,this.accumulator/.05):new Map(display.columns.filter(c=>c.side===this.seat.side).map(c=>[c.id,c]))});ctx.restore();this.drawOrders(ctx);this.drawArtilleryAim(ctx);if(this.gesture)drawBattleGesture(ctx,this.gesture,this.viewport(),g)}
  const strikes=this.state.brigadeArtillery?.events??[]
  if(this.view==='front'){
   const n=this.state.config.count,side=this.seat.side,project=(sector:number,col:number,row:number)=>this.screen(sectorToFront(sector,n,side,{x:col,y:row},this.width,this.height)),a=project(0,0,0),b=project(0,1,1)
   drawBrigadeImpacts(ctx,strikes,this.state.time,project,Math.abs(b.x-a.x),Math.abs(b.y-a.y),side)
  }else drawBrigadeImpacts(ctx,strikes.filter(e=>e.sector===this.selected),this.state.time,(_sector,col,row)=>this.point({col,row}),this.width/10,this.height/20,this.seat.side)
  if(this.batteryDrag?.moved){const p=this.batteryDrag.point;ctx.save();ctx.strokeStyle='#ffe4a2';ctx.lineWidth=2;ctx.setLineDash([5,4]);ctx.beginPath();ctx.arc(p.x,p.y,23,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);ctx.beginPath();ctx.moveTo(p.x-30,p.y);ctx.lineTo(p.x+30,p.y);ctx.moveTo(p.x,p.y-30);ctx.lineTo(p.x,p.y+30);ctx.stroke();ctx.restore()}
 }
 private drawArtilleryAim(ctx:CanvasRenderingContext2D):void{
  const aim=this.artilleryAim;if(!aim?.cell)return
  ctx.save();for(const cell of brigadeArtilleryFootprint(aim.cell,aim.mode)){const p=this.point(cell),cw=this.width/10,ch=this.height/20,center=cell.col===aim.cell.col&&cell.row===aim.cell.row;ctx.fillStyle=center?'#ffb75a48':'#ffb75a25';ctx.strokeStyle=center?'#fff0bb':'#e9ac6b';ctx.lineWidth=center?2:1;ctx.fillRect(p.x-cw/2,p.y-ch/2,cw,ch);ctx.strokeRect(p.x-cw/2+1,p.y-ch/2+1,cw-2,ch-2);if(center){ctx.beginPath();ctx.arc(p.x,p.y,Math.min(cw,ch)*.24,0,Math.PI*2);ctx.stroke()}}ctx.restore()
 }
 private terrainLayer():HTMLCanvasElement{
  const s=this.state!,w=this.width,h=this.height,n=s.config.count,dpr=Math.min(devicePixelRatio||1,1.5,Math.sqrt(2000000/Math.max(1,w*h)))
  const master=getWorldTexture(),key=[w,h,n,this.seat.side,master.revision,master.width].join(':')
  if(this.frontCache&&key===this.frontCacheKey)return this.frontCache
  const canvas=this.frontCache??document.createElement('canvas');canvas.width=w*dpr;canvas.height=h*dpr;const c=canvas.getContext('2d')!;c.scale(dpr,dpr);c.fillStyle='#223b2a';c.fillRect(0,0,w,h);c.imageSmoothingQuality='high'
  drawWorldTerrain(c,w,h,n,this.seat.side)
  this.frontCache=canvas;this.frontCacheKey=key;return canvas
 }
 private drawFront(ctx:CanvasRenderingContext2D):void{
  const s=this.state!,w=this.width,h=this.height,n=s.config.count,side=this.seat.side,geo=frontGeometry(n,w,h,side),split=geo.left,end=geo.right,top=geo.top,rh=geo.height/n,z=this.camera.scale
  const battery=this.root?.querySelector<HTMLElement>('[data-battery]')
  if(battery){const p=this.screen(brigadeArtilleryIconAnchor(n,w,h,side));battery.style.left=`${p.x}px`;battery.style.top=`${p.y}px`}
  ctx.clearRect(0,0,w,h);ctx.save();ctx.translate(this.camera.x,this.camera.y);ctx.scale(z,z);ctx.drawImage(this.terrainLayer(),0,0,w,h)
  for(let i=0;i<n;i++){
   const signal=s.sectors[i].signals?.[side]??'normal';if(signal!=='normal'){ctx.fillStyle=signal==='critical'?'#e8363a29':'#f6ac3022';ctx.fillRect(split,top+frontRowIndex(i,n,side)*rh,end-split,rh);ctx.strokeStyle=signal==='critical'?'#ff625be0':'#ffc15dd9';ctx.lineWidth=2/z;ctx.strokeRect(split+1,top+frontRowIndex(i,n,side)*rh+1,end-split-2,rh-2)}
   const area=s.sectors[i].orders[side].reserve
   if(area){const p=sectorToFront(i,n,side,{x:area.to.col,y:area.to.row},w,h);ctx.save();ctx.beginPath();ctx.rect(split,top+frontRowIndex(i,n,side)*rh,end-split,rh);ctx.clip();ctx.strokeStyle='#9bdfa3';ctx.lineWidth=1/z;ctx.setLineDash([3/z,2/z]);ctx.beginPath();ctx.ellipse(p.x,p.y,(area.radius??1.4)*(end-split)/20,(area.radius??1.4)*rh/10,0,0,Math.PI*2);ctx.stroke();ctx.restore()}
  }
  ctx.strokeStyle='#e6f0e4a3';ctx.lineWidth=1/z;ctx.setLineDash([7/z,3/z,1/z,3/z]);ctx.beginPath();ctx.moveTo(side==='blue'?split:end,top);ctx.lineTo(side==='blue'?split:end,geo.bottom);for(let i=1;i<n;i++){ctx.moveTo(split,top+i*rh);ctx.lineTo(end,top+i*rh)}ctx.stroke();ctx.restore();ctx.setLineDash([])
  this.marks=[]
  // Screen-sized intelligence dots remain readable without becoming reserve glyphs.
  for(let i=0;i<n;i++)for(const contact of presentedFrontContacts((this.drawingCanonical??s).sectors[i].game,s.sectors[i].game,side)){
   const p=this.screen(sectorToFront(i,n,side,contact,w,h));if(p.x<0||p.x>w||p.y<0||p.y>h)continue
   ctx.beginPath();ctx.arc(p.x,p.y,2.1,0,Math.PI*2);ctx.fillStyle=frontSideColors[frontContactSide(side,contact.friendly)].dot;ctx.fill();ctx.strokeStyle='#061d29';ctx.lineWidth=.85;ctx.stroke()
  }
  const marker=(p:{x:number;y:number},amount:number,index:number,extra:{id?:string;rear?:boolean;taskId?:number;convoyId?:number;ready?:boolean}={},enemy=false,moving=false)=>{
   const q=this.screen(p);if(q.x< -60||q.x>w+60||q.y< -60||q.y>h+60)return
   const scale=this.markerScale,colors=frontSideColors[frontContactSide(side,!enemy)]
   ctx.save();ctx.translate(q.x,q.y);ctx.scale(scale,scale);drawTacticalOutpostMarker(ctx,0,0,troopsToTier(amount),amount,colors.edge,colors.fill,extra.ready??!moving,.6);ctx.restore()
   const size=TIER_VISUALS[troopsToTier(amount)].width*scale
   if(!enemy)this.marks.push({x:q.x,y:q.y,size,index,amount,...extra})
   if(this.selectedGroup&&this.groupKey(this.selectedGroup)===this.groupKey({x:q.x,y:q.y,size,index,amount,...extra})){ctx.strokeStyle='#f3e6a3';ctx.lineWidth=2;ctx.strokeRect(q.x-size/2-5,q.y-size/2-5,size+10,size+10)}
  }
  for(let i=0;i<n;i++){
   const sec=s.sectors[i]
   for(const o of collectedReserves(sec,side)){
    const amount=Math.floor(o.troops-reservedAmount(s,i,side,o.id)+1e-7)
    if(amount>0)marker(sectorToFront(i,n,side,o,w,h),amount,i,{id:o.id,ready:o.ready})
   }
   for(const task of (s.transfers??[]).filter(t=>t.side===side&&t.sector===i&&t.convoyId===undefined)){
    const units=[...sec.game.outposts,...sec.game.columns.filter(c=>!c.arrived)].filter(u=>u.troops>0&&(task.cohort[u.id]??0)>1e-7)
    let marked=false
    for(const unit of units){
     const amount=Math.floor(Math.min(unit.troops,task.cohort[unit.id]??0)+1e-7)
     if(amount>0){marker(sectorToFront(i,n,side,unit,w,h),amount,i,{id:unit.id,taskId:task.id,ready:'ready'in unit?unit.ready:false},false,'tx'in unit);marked=true}
    }
    // Casualties may partition one surviving cohort into fractional shares.
    // Retain a selectable marker so stopping never strands that task.
    if(!marked&&task.amount>=1&&units.length){const unit=units[0];marker(sectorToFront(i,n,side,unit,w,h),task.amount,i,{id:unit.id,taskId:task.id,ready:'ready'in unit?unit.ready:false},false,'tx'in unit)}
   }
   if(s.reserve[side][i]>0)marker(rearPoint(i,n,w,h,side,s.config.worldLayout??1),s.reserve[side][i],i,{rear:true})
  }
  for(const c of s.convoys.filter(v=>v.side===side)){
   if(!c.route?.length)continue
   const toFront=(p:{x:number;y:number})=>worldToFront(p,n,w,h,side)
   const route=c.route.map(p=>this.screen(toFront(p)))
   ctx.strokeStyle=this.selectedGroup?.convoyId===c.id?'#e7d883cc':frontSideColors[side].route;ctx.lineWidth=1.3;ctx.setLineDash([4,5]);ctx.beginPath();route.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.stroke();ctx.setLineDash([])
   marker(toFront(convoyPoint(c)),c.amount,c.to,{convoyId:c.id,ready:!!c.paused},false,!c.paused)
  }
  for(let i=0;i<n;i++)reserveIntel(s,i,side).forEach((intel,k)=>{
   const p=this.screen({x:side==='blue'?end:split,y:top+(frontRowIndex(i,n,side)+.36)*rh});p.x+=(side==='blue'?-1:1)*(18+k*34)
   drawReserveIntel(ctx,p.x,p.y,intel.stage,intel.amount,performance.now()/1000,frontContactSide(side,false))
  })
  // Operational totals stay legible at every zoom level, independent of troop glyphs.
  for(let i=0;i<n;i++){
   const q=this.screen({x:side==='blue'?end-7:split+7,y:top+(frontRowIndex(i,n,side)+1)*rh-10});if(q.y<25||q.y>h)continue
   const total=armyStrength(s.sectors[i].game,side).total;ctx.font='600 16px "Oswald",sans-serif';ctx.textAlign=side==='blue'?'right':'left';ctx.textBaseline='middle';ctx.shadowColor='#000';ctx.shadowBlur=3;ctx.fillStyle='#e4ece8';ctx.fillText(sectorNumber(i,n),Math.min(w-8,q.x),q.y);ctx.shadowBlur=0
   const badgeW=Math.max(38,ctx.measureText(String(total)).width+14),right=side==='blue'?Math.min(w-36,q.x-28):Math.max(8,q.x)+28+badgeW;ctx.fillStyle='#092128ed';ctx.beginPath();ctx.roundRect(right-badgeW,q.y-12,badgeW,24,4);ctx.fill();ctx.strokeStyle=frontSideColors[side].edge;ctx.lineWidth=1;ctx.stroke();ctx.fillStyle=frontSideColors[side].dot;ctx.textAlign='center';ctx.fillText(String(total),right-badgeW/2,q.y)
  }
 }
 private point(p:GridCell):{x:number;y:number}{return{x:(p.col+.5)*this.width/10,y:((this.seat.side==='red'?19-p.row:p.row)+.5)*this.height/20}}
 private drawOrder(ctx:CanvasRenderingContext2D,order:BrigadeOrder,draft=false):void{
  const {kind,from,to}=order,a=this.point(from),b=this.point(to),area=kind==='reserve'||order.shape==='area'||from.col===to.col&&from.row===to.row
  ctx.save();ctx.strokeStyle=colors[kind];ctx.fillStyle=colors[kind];ctx.lineWidth=2;ctx.lineCap='round';ctx.lineJoin='round';ctx.globalAlpha=draft?.65:.94
  if(kind==='defend')ctx.setLineDash([12,5]);if(kind==='reserve')ctx.setLineDash([9,4,2,4]);if(kind==='retreat')ctx.setLineDash([9,4]);ctx.beginPath()
  if(area){ctx.ellipse(b.x,b.y,this.width/10*(order.radius??1.2),this.height/20*(order.radius??1.2),0,0,Math.PI*2)}
  else {const path=(order.path?.length?order.path:[from,to]).map(v=>this.point(v));ctx.moveTo(path[0].x,path[0].y);for(let i=1;i<path.length;i++){const p=path[i],next=path[i+1];if(next)ctx.quadraticCurveTo(p.x,p.y,(p.x+next.x)/2,(p.y+next.y)/2);else ctx.lineTo(p.x,p.y)}}ctx.stroke();ctx.setLineDash([])
  if((kind==='attack'||kind==='retreat')&&!area){const path=order.path,previous=path&&path.length>1?this.point(path[path.length-2]):a,angle=Math.atan2(b.y-previous.y,b.x-previous.x);ctx.beginPath();ctx.moveTo(b.x-13*Math.cos(angle-.45),b.y-13*Math.sin(angle-.45));ctx.lineTo(b.x,b.y);ctx.lineTo(b.x-13*Math.cos(angle+.45),b.y-13*Math.sin(angle+.45));ctx.stroke()}
  if(kind==='reserve'&&!draft){const progress=reserveProgress((this.drawingCanonical??this.state!).sectors[this.selected],this.seat.side),label=`${progress.actual} / ${progress.requested}`;ctx.font='600 16px "Oswald",sans-serif';ctx.textAlign='left';ctx.textBaseline='middle';const tw=ctx.measureText(label).width,rx=this.width/10*(order.radius??1.4),right=b.x+rx+8,lx=right+tw<this.width-6?right:Math.max(6,b.x-rx-tw-8),ly=Math.max(12,Math.min(this.height-12,b.y));ctx.fillStyle='#08261be8';ctx.beginPath();ctx.roundRect(lx-4,ly-12,tw+8,24,4);ctx.fill();ctx.fillStyle=colors.reserve;ctx.fillText(label,lx,ly)}
  ctx.restore()
 }
 private drawOrders(ctx:CanvasRenderingContext2D):void{
  const sec=this.state!.sectors[this.selected],side=this.seat.side
  for(const order of Object.values(sec.orders[side]))if(order)this.drawOrder(ctx,order)
  if(this.draft)this.drawOrder(ctx,this.draft,true)
  if(this.drag&&this.seat.sector<0&&this.tool)this.drawOrder(ctx,{kind:this.tool as OrderKind,...this.drag,percent:this.percent,at:0},true)
  for(const task of (this.state!.transfers??[]).filter(t=>t.side===side&&t.sector===this.selected&&t.exit&&t.convoyId===undefined)){
   const p=this.point(task.exit!),ready=taskReadyAmount(this.drawingCanonical??this.state!,task)
   ctx.save();ctx.strokeStyle=task.waiting?'#e3aa74':'#a6e5ad';ctx.lineWidth=1.5;ctx.strokeRect(p.x-this.width/20,p.y-this.height/40,this.width/10,this.height/20);ctx.font='600 12px sans-serif';ctx.textAlign='center';ctx.fillStyle='#e6f2ca';ctx.fillText(`${ready}/${task.amount} → ${task.kind==='withdraw'?translateText('тыл'):sectorNumber(task.target,this.state!.config.count)}`,Math.max(35,Math.min(this.width-35,p.x)),Math.max(18,p.y-this.height/40-5));ctx.restore()
  }
 }

 private showOutcome():void{
  const state=this.state!
  const title=state.winner==='draw'?'НИЧЬЯ':state.winner===this.seat.side?'ПОБЕДА':'ПОРАЖЕНИЕ'
  const detail=state.recording?brigadeEndingText(state.recording,this.seat.side):''
  this.showResult(title,detail||`Время боя: ${formatDuration(state.time)}.`)
 }

 private showResult(title:string,detail:string):void{
  if(!this.root||this.resultShown)return
  this.resultShown=true;this.presentation.reset();this.closePopup();this.observer?.disconnect()
  if(this.districtNav)this.districtNav.hidden=true
  if(this.districtPanel)this.districtPanel.hidden=true
  this.enemyPlanner?.dispose();this.enemyPlanner=null;this.frontCache=null
  releaseBattlefieldLayers()
  if(this.canvas){this.canvas.width=1;this.canvas.height=1}
  const panel=document.createElement('section')
  panel.className='br-result';panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true')
  panel.setAttribute('aria-label',title)
  panel.innerHTML=`<h2>${escapeHtml(title)}</h2><p>${escapeHtml(detail)}</p><p data-save role="status"></p><button data-review hidden>Открыть разбор и повтор</button><button data-retry hidden>Повторить</button><button data-lobby>В лобби</button>`
  for(const item of Array.from(this.root.children))if(item instanceof HTMLElement)item.inert=true
  this.root.append(panel)
  const status=panel.querySelector<HTMLElement>('[data-save]')!,reviewButton=panel.querySelector<HTMLButtonElement>('[data-review]')!,retry=panel.querySelector<HTMLButtonElement>('[data-retry]')!
  const activation=this.abort!,side=this.seat.side,nickname=this.data.nickname??'',owner=auth.currentUser?.uid??'local',finishedAt=Date.now(),code=this.data.code
  const active=()=>this.abort===activation&&!activation.signal.aborted&&panel.isConnected
  let confirmed=this.data.offline||!this.host||this.room?.status==='finished'
  panel.querySelector<HTMLButtonElement>('[data-lobby]')!.onclick=()=>{if(!confirmed){void this.confirmExit();return}void this.ctx?.manager.goTo('lobby')}
  panel.querySelector<HTMLButtonElement>('[data-lobby]')!.focus({preventScroll:true})
  if(!this.state)return
  let recording:BrigadeRecording|undefined,parts:RecordingParts|undefined,localSaved=false,prepared:PreparedReview|undefined
  let meta:BrigadeArchiveMeta|undefined,playback:Promise<BrigadeRecording>|undefined
  const readPlayback=()=>playback??=unpackRecording(parts!).catch(error=>{playback=undefined;throw error})
  let busy=false,retryTimer:ReturnType<typeof setTimeout>|undefined
  activation.signal.addEventListener('abort',()=>clearTimeout(retryTimer),{once:true})
  const finish=async()=>{
   if(busy||!active())return
   clearTimeout(retryTimer);busy=true;retry.hidden=true
   try{
    if(!confirmed){
     const until=Date.now()+20000
     while(this.publishing&&active()&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,100))
     if(!active())return
     if(!this.publishing&&!this.syncConflict&&this.state?.winner&&this.lastPublishedTick<this.state.tick)await this.publish()
     if(!active())return
     confirmed=this.room?.status==='finished'||!!this.state?.winner&&!this.syncConflict&&this.lastPublishedTick>=this.state.tick
     if(!confirmed)throw Error('Ожидаем подтверждения результата от сервера.')
    }
    if(!recording&&!parts){
     const state=this.state!
     if(!this.data.offline&&this.host&&this.syncConflict)throw Error('Восстанавливаем запись боя.')
     const terminal=completedBrigadeRecording(state)
     recording=code&&(!this.host||terminal.frames[0]?.seconds>terminal.startSeconds)?await restoreNetworkRecording(code,terminal,activation.signal):terminal
    }
    if(!parts){
     await new Promise(resolve=>setTimeout(resolve,0))
     parts=await packRecording(recording!)
     meta=brigadeArchiveMeta(owner,recording!,side,nickname,parts,finishedAt)
     recording=undefined
     if(active()){
      if(this.pollTimer)clearInterval(this.pollTimer)
      this.pollTimer=null;this.state=null;this.room=null;this.presentation.reset()
     }
    }
    // Once captured, saving continues if the player returns to the lobby.
    let saveError=false
    if(!localSaved){
     try{await saveBrigadeArchive(meta!,parts);localSaved=true}
     catch{saveError=true}
    }
    if(active())status.textContent=localSaved?'Повтор сохранён. Готовим разбор…':'Не удалось сохранить повтор на устройстве. Готовим разбор…'
    if(!prepared){
     prepared=await prepareBrigadeReview(parts,side,finishedAt)
     if(auth.currentUser?.uid===owner){
      // The upload route checks for the committed owner report, even on a
      // status probe. Keep the end screen responsive while sequencing both.
      void saveStaffReport(prepared.report).then(async()=>{
       if(auth.currentUser?.uid===owner)await uploadTacticalReplay(await readPlayback(),owner)
      }).catch(()=>{/* Durable report and replay queues retain the retry. */})
     }
    }
    if(!active())return
    status.textContent=localSaved?'Повтор сохранён в разделе «Бои → Фронты».':'Разбор и повтор доступны здесь. Не удалось сохранить запись на устройстве.'
    reviewButton.hidden=false;retry.hidden=!saveError
    reviewButton.onclick=async()=>{
     reviewButton.disabled=true
     try{
      const tape=await readPlayback()
      if(active()&&!this.closeDebrief)this.closeDebrief=openBrigadeDebrief(tape,side,{prepared,archiveStatus:status.textContent??'',onClose:()=>void this.ctx?.manager.goTo('lobby')})
     }catch{if(active())status.textContent='Не удалось открыть повтор. Попробуйте ещё раз.'}
     finally{reviewButton.disabled=false}
    }
   }catch(error){
    if(!active())return
    status.textContent=(localSaved?'Повтор сохранён. ':'')+(error instanceof Error?error.message:'Не удалось подготовить запись боя.')
    retry.hidden=false
    if(!confirmed||(!parts&&!recording&&code))retryTimer=setTimeout(()=>void finish(),4000)
   }finally{busy=false}
  }
  retry.onclick=()=>void finish()
  status.textContent=confirmed?'Сохраняем повтор…':'Подтверждаем результат боя…'
  void finish()
 }

 private async confirmExit():Promise<void>{
  const wrap=document.createElement('div');wrap.className='brigade-modal';wrap.innerHTML=`<div class="brigade-dialog"><h2>ВЫЙТИ ИЗ БОЯ?</h2><p>${this.data.offline?'Учебный бой будет завершён.':this.host?'Вы — ведущий. Выход завершит комнату.':'Вашего комбата временно заменит ИИ.'}</p><div class="br-dialog-actions"><button data-stay>Остаться</button><button data-exit>Выйти</button></div></div>`;document.body.append(wrap);wrap.querySelector('[data-stay]')!.addEventListener('click',()=>wrap.remove());wrap.querySelector('[data-exit]')!.addEventListener('click',()=>{wrap.remove();void this.exit()})
 }
 private async exit():Promise<void>{if(!this.data.offline&&this.data.code&&this.room?.me)try{await brigadeApi(`${this.data.code}/leave`,{})}catch{/* navigation remains available */}await this.ctx?.manager.goTo('lobby')}
}
