import { loadBrigadeArchive, type BrigadeArchiveMeta } from '../game/brigade/archive'
import { availableStaffReports } from '../game/brigade/report-access'
import type { StaffReportItem } from '../game/brigade/report-selection'
import type { SavedReportRequest } from '../game/savedReportNavigation'
import { openBrigadeDebrief } from '../ui/brigadeDebrief'
import { getTrainingLevel } from '@core/training'
import type { Scene, SceneCtx } from '../engine/scene'
import {
  battleRecords,
  getCombatProfile,
  reconcileBattleReplayAvailability,
} from '../firebase/battles'
import { getTrainingRecords } from '../firebase/training'
import { getMapDefinition } from '@core/maps/catalog'
import type {
  BattleOutcome,
  BattleRecord,
  SceneBattleRegistryData,
  SceneReplayData,
} from '../types'
import {
  commandHeader,
  escapeHtml,
  formatBattleDate,
  formatDuration,
  hideCommandScreen,
  pluralRu,
  showCommandScreen,navigateCommandTab,
} from '../ui/commandUi'
import { auth } from '../firebase/config'
import { readStoredNickname } from '../ui/nickname'
import { mountCommandMessenger, institutionEntryMarkup, bindInstitutionEntries } from '../ui/commandContacts'

import {observeRegistryRead,type RegistryReadState} from '../game/registryLoading'
import {advanceBattleVerdict,readBattleVerdicts,verdictNote,verdictPending,type BattleVerdictView} from '../game/battleVerdicts'

type RegistryFilter = 'all' | 'victory' | 'defeat'
type BrigadeRegistryRecord = StaffReportItem & Partial<Pick<BrigadeArchiveMeta, 'live' | 'casualties'>>

function outcomeLabel(outcome: BattleOutcome): string {
  return outcome === 'victory'
    ? 'Победа'
    : outcome === 'defeat'
      ? 'Поражение'
      : outcome === 'abandoned'
        ? 'Прервано'
        : 'Ничья'
}

export class BattleRegistryScene implements Scene {
  private abort: AbortController | null = null
  private filter: RegistryFilter = 'all'
  private mode: 'online' | 'training' | 'brigade' = 'online'
  private brigadeRecords:BrigadeRegistryRecord[]=[]
  private closeBrigadeReview:(()=>void)|null=null
  private officialRecords: BattleRecord[] = []
  /** Server verdicts by room code; absent until loaded (the list never waits for them). */
  private verdicts = new Map<string, BattleVerdictView>()
  private trainingRecords: BattleRecord[] = []
  private loadWarnings: string[] = []
  private sources:Record<string,RegistryReadState>={}
  private displayName='Комбат'
  private owner=''
  private views=new Map<string,{scroll:number;filter:RegistryFilter;focus:string}>()
  private retrySources:Record<string,()=>void>={}
  private restoring=false
  private viewKey(){return this.owner+':'+this.mode}
  private rememberView(){const shell=document.querySelector<HTMLElement>('#command-ui[data-active="battles"]');if(!shell)return;const active=document.activeElement as HTMLElement|null;const focus=active?.id?'#'+CSS.escape(active.id):active?.dataset.replayId?'[data-replay-id="'+CSS.escape(active.dataset.replayId)+'"]':active?.dataset.registryFilter?'[data-registry-filter="'+active.dataset.registryFilter+'"]':active?.dataset.registryMode?'[data-registry-mode="'+active.dataset.registryMode+'"]':'';this.views.set(this.viewKey(),{scroll:shell.querySelector('.command-scroll')?.scrollTop??0,filter:this.filter,focus})}

  private ctx: SceneCtx | null = null

  async mount(ctx: SceneCtx, data: unknown): Promise<void> {
    this.abort = new AbortController()
    const activation = this.abort
    this.ctx = ctx
    const requestedMode = (data as SceneBattleRegistryData | null)?.mode
    this.owner=auth.currentUser?.uid??'local-qa'
    this.mode = requestedMode === 'brigade' ? 'brigade' : requestedMode === 'training' ? 'training' : 'online'
    this.brigadeRecords=[]
    this.filter = this.views.get(this.viewKey())?.filter??'all'
    this.restoring=true
    this.officialRecords = []
    this.verdicts = new Map()
    this.trainingRecords = []
    this.loadWarnings = []
    ctx.app.resizeViewport(540, 960)
    ctx.app.showDom()
    document.body.classList.add('scene-battles')

    showCommandScreen(`
      ${commandHeader('КОМБАТ', 'ЛИЧНОЕ ДЕЛО')}
      <h1 class="command-title compact">Реестр боёв</h1>
      <section class="command-card replay-status">Загружаем реестр…</section>
    `, 'battles', tab => {
      void navigateCommandTab(ctx.manager,tab)
    })

    this.displayName=readStoredNickname(auth.currentUser?.uid)||'Комбат'
    this.sources={online:'loading',training:'loading',brigade:'loading'}
    const active=()=>this.abort===activation&&!activation.signal.aborted&&(auth.currentUser?.uid??'local-qa')===this.owner
    const state=(kind:string)=>(value:RegistryReadState)=>{if(!active())return;this.sources[kind]=value;this.render(this.displayName)}
    this.render(this.displayName)
    const serials:Record<string,number>={}
    const source=<T,>(kind:string,load:()=>Promise<T>,apply:(value:T)=>void)=>()=>{const serial=serials[kind]=(serials[kind]??0)+1;observeRegistryRead(load(),{signal:activation.signal,active:()=>active()&&serials[kind]===serial,state:state(kind),apply})}
    this.retrySources={
      online:source('online',()=>getCombatProfile({waitForRemote:true}),profile=>{const serial=serials.online;this.officialRecords=battleRecords(profile);void this.loadVerdicts(active);this.displayName=profile.displayName;void reconcileBattleReplayAvailability(profile).then(fresh=>{if(!active()||serials.online!==serial)return;this.officialRecords=battleRecords(fresh);this.render(this.displayName)}).catch(error=>console.warn('[registry] Replay status refresh deferred',error))}),
      training:source('training',getTrainingRecords,records=>{this.trainingRecords=records}),
      brigade:source('brigade',()=>availableStaffReports(auth.currentUser?.uid??'local'),records=>{this.brigadeRecords=records}),
    }
    Object.values(this.retrySources).forEach(load=>load())

  }

  /** Show the server verdict next to online records; also lends one background portion to pending checks. */
  private async loadVerdicts(active:()=>boolean):Promise<void>{
    const codes=this.officialRecords.filter(r=>r.mode!=='training'&&r.roomCode).map(r=>r.roomCode)
    if(!codes.length)return
    try{
      let views=await readBattleVerdicts(codes)
      if([...views.values()].some(v=>verdictPending(v.status))){await advanceBattleVerdict().catch(()=>undefined);views=await readBattleVerdicts(codes)}
      if(!active())return
      this.verdicts=views;this.render(this.displayName)
    }catch(error){console.warn('[registry] Battle verdicts deferred',error)}
  }

  private render(displayName: string): void {
    if (!this.abort || !this.ctx) return
    if(!this.restoring)this.rememberView()
    const savedView=this.views.get(this.viewKey())
    const signal = this.abort.signal
    const source=this.sources[this.mode]
    this.loadWarnings=source==='error'?['Не удалось загрузить этот раздел. Уже полученные записи сохранены на экране.']:[]
    const loading=source==='loading'||source==='slow'
    const records = this.mode === 'brigade' ? [] : this.mode === 'training' ? this.trainingRecords : this.officialRecords
    const visible = records.filter(record => (
      this.filter === 'all' || record.outcome === this.filter
    ))
    const fronts=this.brigadeRecords.filter(record=>this.filter==='all'||record.title===(this.filter==='victory'?'ПОБЕДА':'ПОРАЖЕНИЕ'))
    const count=this.mode==='brigade'?this.brigadeRecords.length:records.length
    const list = loading&&count===0?`<section class="command-card replay-status" role="status">${source==='slow'?'Загрузка занимает больше времени. Продолжаем ждать ответ…':'Загружаем записи…'}</section>`:this.filter!=='all'&&(this.mode==='brigade'?fronts.length:visible.length)===0?'<section class="command-card empty-records">По выбранному фильтру записей нет. Выберите «Все», чтобы увидеть остальные бои.</section>':this.mode==='brigade'?(fronts.length?fronts.map(record=>this.brigadeRecordMarkup(record)).join(''):'<section class="command-card empty-records">Здесь появятся разборы фронтов из аккаунта и записи с этого устройства.<br>Повтор доступен, если сохранилась запись боя.</section>'):visible.length > 0
      ? visible.map(record => this.recordMarkup(record)).join('')
      : `<section class="command-card empty-records">${this.mode === 'training'
        ? 'Учебных сессий пока нет.<br>Каждая завершённая тренировка появится здесь.'
        : 'Завершённых боёв пока нет.<br>Результаты первого онлайн-боя появятся здесь.'}</section>`

    const shell = showCommandScreen(`
      ${commandHeader('КОМБАТ', 'ЛИЧНОЕ ДЕЛО')}
      <h1 class="command-title compact">Реестр боёв</h1>
      <div class="registry-meta"><span data-no-translate>${escapeHtml(displayName)}</span> · ${count} ${pluralRu(count, 'запись', 'записи', 'записей')}</div>
      ${source==='slow'&&count>0?'<p role="status">Обновление занимает больше времени. Уже загруженные бои доступны.</p>':''}
      ${institutionEntryMarkup('academy', 'Обсудить завершённые бои и выводы', 'review')}
      <section class="command-card" id="registry-review-access" ${this.mode==='brigade'?'hidden':''} style="margin-top:12px;padding:12px 14px">
        <p id="registry-quota-label" style="margin:0;line-height:1.4" role="status">${escapeHtml(this.accessText())}</p>
      </section>
      ${this.loadWarnings.length > 0 || source==='slow' ? `
        <section class="command-card replay-status">${this.loadWarnings.map(escapeHtml).join('<br>')}</section>
        <button id="registry-retry" class="command-button quiet" type="button" style="margin:0 0 14px">Повторить загрузку</button>
      ` : ''}
      <div class="registry-mode-tabs" aria-label="Тип журнала">
        <button type="button" data-registry-mode="online" class="${this.mode === 'online' ? 'active' : ''}">Боевой реестр</button>
        <button type="button" data-registry-mode="training" class="${this.mode === 'training' ? 'active' : ''}">Учебный журнал</button>
        <button type="button" data-registry-mode="brigade" class="${this.mode === 'brigade' ? 'active' : ''}">Фронты</button>
      </div>
      <div class="registry-tabs" aria-label="Фильтр боёв">
        <button type="button" data-registry-filter="all" class="${this.filter === 'all' ? 'active' : ''}">Все</button>
        <button type="button" data-registry-filter="victory" class="${this.filter === 'victory' ? 'active' : ''}">Победы</button>
        <button type="button" data-registry-filter="defeat" class="${this.filter === 'defeat' ? 'active' : ''}">Поражения</button>
      </div>
      <div class="battle-list">${list}</div>
    `, 'battles', tab => {
      void navigateCommandTab(this.ctx?.manager,tab)
    })

    if(savedView){shell.querySelector<HTMLElement>('.command-scroll')!.scrollTop=savedView.scroll;if(savedView.focus)shell.querySelector<HTMLElement>(savedView.focus)?.focus({preventScroll:true})}
    if(source==='ready'||source==='error')this.restoring=false
    mountCommandMessenger(shell, signal)
    bindInstitutionEntries(shell, signal)
    shell.querySelectorAll<HTMLButtonElement>('[data-registry-mode]').forEach(button => {
      button.addEventListener('click', () => {
        this.rememberView()
        this.mode = button.dataset.registryMode === 'brigade' ? 'brigade' : button.dataset.registryMode === 'training' ? 'training' : 'online'
        this.filter = this.views.get(this.viewKey())?.filter??'all';this.restoring=true
        this.render(displayName)
      }, { signal })
    })

    shell.querySelectorAll<HTMLButtonElement>('[data-registry-filter]').forEach(button => {
      button.addEventListener('click', () => {
        this.filter = button.dataset.registryFilter as RegistryFilter
        this.render(displayName)
      }, { signal })
    })
    shell.querySelectorAll<HTMLButtonElement>('[data-replay-id]').forEach(button => {
      button.addEventListener('click', () => {
        const record = records.find(item => item.id === button.dataset.replayId)
        if (record) void this.ctx?.manager.goTo('replay', { record } satisfies SceneReplayData)
      }, { signal })
    })
    shell.querySelectorAll<HTMLButtonElement>('[data-brigade-review]').forEach(button=>button.addEventListener('click',async()=>{
      if((auth.currentUser?.uid??'local-qa')!==this.owner)return
      const owner=auth.currentUser?.uid??'local'
      const id=button.dataset.brigadeReview!
      button.disabled=true
      try{
        // A new domain has a separate device archive. Its saved reports and
        // cloud tapes still belong to the same account.
        const entry=await loadBrigadeArchive(owner,id).catch(()=>null)
        if(this.abort?.signal!==signal||signal.aborted||(auth.currentUser?.uid??'local')!==owner)return
        if(!entry){
          if(!auth.currentUser){button.textContent='Запись не найдена на устройстве';return}
          await this.ctx?.manager.goTo('report',{reportId:id,reportSource:'reports',ownerUid:owner} satisfies SavedReportRequest)
          return
        }
        this.closeBrigadeReview=openBrigadeDebrief(entry.recording,entry.side,{exitLabel:'К реестру',onClose:()=>{this.closeBrigadeReview=null}})
      }catch{button.textContent='Не удалось открыть. Повторить'}finally{button.disabled=false}
    },{signal}))
    shell.querySelector<HTMLButtonElement>('#registry-retry')?.addEventListener('click', () => {
      this.retrySources[this.mode]?.()
    }, { signal })
  }

  private accessText(): string {
    return 'Тестирование · повторы и разборы без ограничений, Premium не требуется.'
  }

  private brigadeRecordMarkup(record: BrigadeRegistryRecord): string {
    const losses = typeof record.live === 'number' && Number.isFinite(record.live)
      && typeof record.casualties === 'number' && Number.isFinite(record.casualties)
      ? `<div class="battle-losses"><div class="own"><strong>${Math.round(record.live)}</strong><span>Осталось в районах</span></div><div><strong>${Math.round(record.casualties)}</strong><span>Потери</span></div></div>`
      : ''
    return `<article class="command-card battle-record brigade-record"><div class="battle-record-body"><div class="battle-record-head"><div class="battle-record-outcome ${record.title==='ПОБЕДА'?'':'defeat'}">${escapeHtml(record.title)}</div><div class="battle-record-time">${formatDuration(record.durationSeconds)}</div></div><div class="battle-record-copy">Комбриг · ${record.count} РО<br>${formatBattleDate(record.finishedAt)}</div>${losses}<button class="command-button" data-brigade-review="${escapeHtml(record.id)}">Открыть разбор</button></div></article>`
  }

  private verdictMarkup(record: BattleRecord): string {
    if (record.mode === 'training') return ''
    const view = this.verdicts.get(record.roomCode)
    // Only a server answer that differs, or a pending check, is worth a line; confirmed records stay quiet.
    if (!view || (view.status === 'confirmed' && !view.differs)) return ''
    return `<div class="battle-record-copy battle-verdict-note" role="note">${escapeHtml(verdictNote(view))}</div>`
  }

  private recordMarkup(record: BattleRecord): string {
    const map = getMapDefinition(record.mapId)
    const cssOutcome = record.outcome === 'victory' ? '' : record.outcome
    const modeLabel = record.mode === 'training'
      ? `Учебный бой · ${getTrainingLevel(record.difficulty).label}`
      : 'Онлайн-бой'
    return `
      <article class="command-card battle-record">
        <img class="battle-record-image" src="${escapeHtml(map.backgroundUrl)}" alt="${escapeHtml(map.name)}">
        <div class="battle-record-body">
          <div class="battle-record-head">
            <div class="battle-record-outcome ${cssOutcome}">${outcomeLabel(record.outcome)}</div>
            <div class="battle-record-time">${formatDuration(record.durationSeconds)}</div>
          </div>
          <div class="battle-record-copy">${escapeHtml(modeLabel)} · ${escapeHtml(map.shortName)}<br>${formatBattleDate(record.finishedAt)}</div>
          ${this.verdictMarkup(record)}
          <div class="battle-losses">
            <div class="own"><strong>${record.ownLosses}</strong><span>Погибло своих</span></div>
            <div><strong>${record.enemyLosses}</strong><span>Убито противников</span></div>
          </div>
          <button class="command-button ${record.replayAvailable ? '' : 'quiet'}" type="button" data-replay-id="${escapeHtml(record.id)}">
            ${record.replayAvailable ? 'Смотреть повтор' : 'Проверить повтор'}
          </button>
        </div>
      </article>
    `
  }

  unmount(): void {
    if(!this.restoring)this.rememberView()
    this.retrySources={}
    this.closeBrigadeReview?.();this.closeBrigadeReview=null
    this.abort?.abort()
    this.abort = null
    this.ctx = null
    document.body.classList.remove('scene-battles')
    hideCommandScreen()
  }
}
