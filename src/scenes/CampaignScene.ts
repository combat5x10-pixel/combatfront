import {CAMPAIGN_SYNCED,syncCampaignChapter} from '../game/campaign/career-cloud'
import { awardImage, missionReward, AWARD_CREDIT } from '../ui/campaignAwards'
import { companyChapterMap } from '../ui/companyChapter'
import { COMPANY_IDS, companyNumber } from '../game/campaign/company'
import { chapterFor, chapterMissions, type PlayableChapter } from '../game/campaign/catalog'
import { PLANNED_CHAPTERS } from '../game/campaign/chapters'
import type { Scene, SceneCtx } from '../engine/scene'
import { auth } from '../firebase/config'
import { getSession, getTrainingSession } from '../game/session'
import { escapeHtml, hideCommandScreen, showCommandScreen, navigateCommandTab } from '../ui/commandUi'
import { campaignDialog } from '../ui/campaignDialog'
import { showCampaignReport } from '../ui/campaignReport'
import { campaignReport, campaignReplayRecord } from '../game/campaign/report'
import { registerCampaignTools } from '../ui/campaignTools'
import { campaignMinimap } from '../game/campaign/scenarioGuide'
import { MISSIONS, AWARDS, campaignCareer, isMissionId, nextMission, missionUnlocked, type MissionId } from '../game/campaign/catalog'
import { getMapDefinition } from '@core/maps/catalog'
import { IS_CAMPAIGN_PREVIEW, MAIN_GAME_URL, readCampaign, acknowledgeCampaignResult, startCampaignAttempt, type CampaignAttempt, type CampaignResult } from '../game/campaign/progress'
import theater from '../assets/campaign/theater.webp'
import { commanderFor } from '../game/campaign/characters'
import { OPERATIONS } from '../game/campaign/operations'
import { resetCampaign, restartCampaignAttempt } from '../game/campaign/progress'
import { freeMission } from '../core/accessPolicy'
import { hasMissionAccess } from '../core/access'
import { showPremium } from '../ui/premium'
import { deleteReplayDraft, getReplayDraft, type ReplayDraft } from '../game/replayStore'
import { companyCheckpointKey, companyCheckpointRuntime } from '../game/campaign/checkpoint'
import '../ui/campaign.css'

// Badge centres sit directly on the painted front. Commander portraits have
// independent positions to the west of their two missions.
const sectors: Array<{ids:[MissionId,MissionId];x:number;y:number}> = [
  {ids:['07','08'],x:530,y:285},
  {ids:['01','02'],x:660,y:535},
  {ids:['09','10'],x:620,y:691},
  {ids:['03','04'],x:380,y:790},
  {ids:['05','06'],x:145,y:780},
]
const markers: Array<{id:MissionId;x:number;y:number}> = [
  {id:'07',x:671,y:220}, {id:'08',x:738,y:355},
  {id:'01',x:795,y:470}, {id:'02',x:811,y:600},
  {id:'09',x:759,y:735}, {id:'10',x:643,y:835},
  {id:'03',x:370,y:920}, {id:'04',x:505,y:913},
  {id:'05',x:90,y:893}, {id:'06',x:235,y:936},
]
function commanderConnection(sector:{x:number;y:number},mission:typeof markers[number]):string {
  const dx=mission.x-sector.x,dy=mission.y-sector.y
  const inset=1/Math.max(Math.abs(dx)/42,Math.abs(dy)/29)
  // The portrait covers the inner segment, including its rounded corners.
  // The visible connector ends exactly at the mission plate's frame.
  return `M${sector.x} ${sector.y} L${mission.x-dx*inset} ${mission.y-dy*inset}`
}
const mapIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m2 4 6-2 8 3 6-2v17l-6 2-8-3-6 2Zm6-2v17m8-14v17"/></svg>'
const chaptersIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v16M12 5C9 3 5 3 2 4v15c3-1 7-1 10 2 3-3 7-3 10-2V4c-3-1-7-1-10 1Z"/></svg>'

export class CampaignScene implements Scene {
  private ctx: SceneCtx | null = null
  private closeDialog: (() => void) | null = null
  private selected: MissionId = '01'
  private chapter:PlayableChapter='kombat'
  private uid = ''
  private shell: HTMLElement | null = null
  private launching = false
  private unregisterTools: (() => void) | null = null

  private readonly careerUpdated = (event:Event):void => {
    const {uid,chapter}=(event as CustomEvent).detail
    if(!this.shell || uid!==this.uid || chapter!==this.chapter || auth.currentUser?.uid!==uid)return
    const progress=readCampaign(uid,chapter)
    const count=progress.completed.length,career=campaignCareer(progress.completed,chapter)
    this.shell.querySelector('.campaign-rank')!.textContent='Звание: '+career.rank
    this.shell.querySelector('.campaign-completed strong')!.textContent=String(count)
    this.shell.querySelector('.campaign-completed')!.setAttribute('aria-label',`Пройдено ${count} миссий`)
    const awards=this.shell.querySelector('#campaign-awards')!
    const amount=chapter==='company-memories'?count:career.awards.length
    awards.querySelector('.campaign-award-count')!.textContent=String(amount)
    awards.setAttribute('aria-label',chapter==='company-memories'?`Полевой дневник: ${count} миссий`:`Награды: ${amount}`)
    this.refreshSelection()
  }

  mount(ctx: SceneCtx, data: unknown): void {
    this.ctx = ctx
    this.launching = false
    this.selected = '01'
    this.uid = IS_CAMPAIGN_PREVIEW ? 'campaign-preview' : auth.currentUser?.uid ?? 'local-qa'
    const returnedMission = (data as {selectedMission?:unknown}|null)?.selectedMission
    const result = (data as {result?:CampaignResult}|null)?.result
    const requested=(data as {chapter?:unknown}|null)?.chapter
    let remembered='kombat';try{remembered=localStorage.getItem(`combat_chapter:${this.uid}`)??'kombat'}catch{}
    this.chapter=isMissionId(returnedMission)?chapterFor(returnedMission):result?.mission?chapterFor(result.mission):requested==='company-memories'||requested==='kombat'?requested:remembered==='company-memories'?'company-memories':'kombat'
    try{localStorage.setItem(`combat_chapter:${this.uid}`,this.chapter)}catch{}
    const company=this.chapter==='company-memories'
    const progress=readCampaign(this.uid,this.chapter)
    const career=campaignCareer(progress.completed,this.chapter)
    this.selected = (isMissionId(returnedMission) ? returnedMission : undefined) ?? (result?.success ? nextMission(progress.completed,this.chapter) ?? result.mission : result?.mission) ?? progress.active?.mission ?? nextMission(progress.completed,this.chapter) ?? (company?'c10':'10')
    ctx.app.resizeViewport(540, 960)
    ctx.app.showDom()
    document.body.classList.add('scene-campaign')
    this.shell = showCommandScreen(`<section class="campaign-surface ${company?'company-chapter':''}" aria-label="${company?'Путь ротного':'Театр кампании КОМБАТ'}">
      ${company?companyChapterMap(this.selected,progress.completed):`      <div class="campaign-map-stage"><svg class="campaign-map" viewBox="0 0 1122 1402" preserveAspectRatio="none" aria-label="Карта театра боевых действий и десять миссий">
        <image href="${theater}" width="1122" height="1402"/>
        <g class="campaign-command-links" aria-hidden="true">${sectors.flatMap(sector=>sector.ids.map(id=>`<path d="${commanderConnection(sector,markers.find(marker=>marker.id===id)!)}"/>`)).join('')}</g>
        <g class="campaign-geography" aria-hidden="true">
          <text x="866" y="248">БЕЛОГРАД</text><text x="325" y="331">ХАРКОВСК</text>
          <text x="930" y="554">ГОНЕЦК</text><text x="285" y="877">ХЕРСАН</text>
          <text x="479" y="530" transform="rotate(-14 479 530)" class="water">ДНИПР</text>
          <text x="645" y="1240" class="water sea">ЧЕРНОВСКОЕ МОРЕ</text>
          <circle cx="852" cy="242" r="4"/><circle cx="310" cy="325" r="4"/><circle cx="915" cy="548" r="4"/><circle cx="270" cy="838" r="4"/>
        </g>
        ${sectors.map(sector=>{const commander=commanderFor(sector.ids[0]),clipId=`sector-crop-${sector.ids[0]}`;return `<g class="campaign-sector" aria-label="${escapeHtml(commander.label)} · миссии ${sector.ids.join(', ')}">
          <defs><clipPath id="${clipId}" clipPathUnits="userSpaceOnUse"><rect x="${sector.x-56}" y="${sector.y-53}" width="112" height="106" rx="10"/></clipPath></defs>
          <rect class="sector-portrait-base" x="${sector.x-56}" y="${sector.y-53}" width="112" height="106" rx="10"/>
          <g clip-path="url(#${clipId})"><svg x="${sector.x-56}" y="${sector.y-53}" width="112" height="106" viewBox="${commander.portraitCrop}" preserveAspectRatio="xMidYMid slice" overflow="hidden" role="img" aria-label="${escapeHtml(commander.name)}"><image href="${commander.portrait}" width="${commander.portraitWidth}" height="${commander.portraitHeight}"/></svg></g>
          <rect class="sector-portrait-frame" x="${sector.x-56}" y="${sector.y-53}" width="112" height="106" rx="10"/>
        </g>`}).join('')}
        ${markers.map(m=>`<g class="campaign-marker ${m.id===this.selected?'selected':''} ${progress.completed.includes(m.id)?'completed':''}" data-mission="${m.id}" role="button" tabindex="0" aria-label="Миссия ${m.id}, ${MISSIONS[m.id].title}" aria-pressed="${m.id===this.selected}" transform="translate(${m.x} ${m.y})">
          <rect class="mission-hit" x="-65" y="-60" width="130" height="120"/>
          <path class="mission-plate" d="M-40-29 H42 V19 L32 29 H-42 V-19 Z"/>
          <text text-anchor="middle" dominant-baseline="central">${m.id}</text>
        </g>`).join('')}
      </svg></div>
`}
      <header class="campaign-header"><div><p class="campaign-kicker">${company?'ГЛАВА II · ВОСПОМИНАНИЯ':'КАМПАНИЯ'}</p><h1>${company?'ПУТЬ РОТНОГО':'КОМБАТ'}</h1><p class="campaign-rank">Звание: ${career.rank}</p></div>
        <div class="campaign-progress"><button id="campaign-chapters" type="button" aria-label="Главы и управление кампанией">${chaptersIcon}<span>ГЛАВЫ</span></button>
        <div class="campaign-completed" aria-label="Пройдено ${progress.completed.length} миссий"><strong>${progress.completed.length}</strong><span>пройдено</span></div>
        <button id="campaign-awards" type="button" aria-label="${company?`Полевой дневник: ${progress.completed.length} миссий`:`Награды: ${career.awards.length}`}"><strong><svg viewBox="0 0 24 30" aria-hidden="true"><path d="M5 2h14v11l-7 5-7-5Zm7 0v16M8 2v11m8-11v11"/><circle cx="12" cy="23" r="5"/></svg> <b class="campaign-award-count">${company?progress.completed.length:career.awards.length}</b></strong><span>${company?'журнал':'наград'}</span></button></div></header>
      <div class="campaign-commander" style="background-image:url('${commanderFor(this.selected).portrait}')" aria-hidden="true"></div>
      <section class="campaign-briefing" aria-label="Выбранная миссия"><button id="campaign-briefing" type="button">${mapIcon}<span>БРИФИНГ</span></button>
        <h2><span id="campaign-selected-id">01</span> <span class="campaign-divider">|</span> <span id="campaign-selected-title">ПРИНЯТЬ РАЙОН</span></h2>
        <p id="campaign-selected-detail">Карта боя · 5 × 10 км</p>
        <div class="campaign-scale" aria-label="${company?'Масштаб района: 10 километров':'Масштаб театра: 200 километров'}"><span>0</span><span>${company?'5':'100'}</span><span>${company?'10':'200'} км</span><i></i></div>
      </section>
      <section class="campaign-order" aria-label="Приказ командира"><button id="campaign-full-order" class="campaign-order-link" type="button">ПРИКАЗ № 01 ↗</button>
        <p class="campaign-kicker">КОМБРИГ ДАНИЛОВ</p><p class="campaign-order-text">Комбат, принимайте батальон.<br>Разверните оборону.<br>Берегите людей.</p>
        <button id="campaign-start" class="campaign-action" type="button">${progress.active ? 'ПРОДОЛЖИТЬ' : progress.completed.length ? 'ПОВТОРИТЬ МИССИЮ' : 'ЕСТЬ!'}</button>
      </section>
    </section>`, 'campaign', tab => {
      if (tab === 'campaign') return
      if (IS_CAMPAIGN_PREVIEW) {
        this.open({ title: 'Основная игра', content: '<p>Лобби, онлайн-бои и профиль доступны в основной версии игры. Кампания сохранится на этом устройстве.</p>', buttons: [
          { text: 'Открыть игру', action: () => window.location.assign(MAIN_GAME_URL) },
          { text: 'Остаться в кампании', secondary: true, action: () => {} },
        ] })
      } else void navigateCommandTab(ctx.manager,tab)
    })
    this.shell.querySelectorAll<SVGGElement>('[data-mission]').forEach(marker => {
      const select = (): void => this.selectMission(marker.dataset.mission!)
      marker.addEventListener('click', select)
      marker.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select() } })
    })
    this.shell.querySelector('#campaign-start')!.addEventListener('click', () => this.launch())
    this.shell.querySelector('#campaign-briefing')!.addEventListener('click', () => this.showBriefing())
    this.shell.querySelector('#campaign-full-order')!.addEventListener('click', () => this.showBriefing(true))
    this.shell.querySelector('#campaign-awards')!.addEventListener('click', () => this.showAwards())
    this.shell.querySelector('#campaign-chapters')!.addEventListener('click',()=>this.showChapters())
    this.refreshSelection()
    if(!IS_CAMPAIGN_PREVIEW && auth.currentUser?.uid===this.uid){
      window.addEventListener(CAMPAIGN_SYNCED,this.careerUpdated)
      void syncCampaignChapter(this.uid,this.chapter).catch(()=>{})
    }
    this.unregisterTools = registerCampaignTools({
      overview: () => { const current = readCampaign(this.uid,this.chapter); return { campaign: this.chapter==='company-memories'?'Путь ротного':'КОМБАТ', rank: campaignCareer(current.completed,this.chapter).rank, awards: campaignCareer(current.completed,this.chapter).awards.map(a=>a.name), completedMissions: current.completed, totalMissions: 10, selectedMission: this.selected, resumableMission: current.active?.mission ?? null } },
      openBriefing: id => this.selectMission(id,true),
      isPlayable: id => isMissionId(id) && missionUnlocked(id,readCampaign(this.uid,this.chapter).completed),
    })
    if (progress.updatedMission) this.open({title:'Операция обновлена',content:`<p>Миссия ${progress.updatedMission} теперь состоит из нескольких этапов с новыми задачами и действиями противника. Прежний незавершённый бой начнётся заново. Все пройденные главы, звания и награды сохранены.</p>`,buttons:[{text:'Открыть брифинг',action:()=>this.selectMission(progress.updatedMission!,true)}]})
    const pendingReport = result ?? (progress.pendingReport === progress.lastResult?.attemptId ? progress.lastResult : null)
    if (pendingReport) this.showResult(pendingReport)
    if ((data as { launchError?: boolean } | null)?.launchError) this.open({ title: 'Не удалось открыть миссию', content: '<p>Попробуйте продолжить ещё раз. Если ошибка повторится, обновите страницу.</p>' })
  }

  private open(options: Parameters<typeof campaignDialog>[0]): void {
    this.closeDialog?.()
    this.closeDialog = campaignDialog(options)
  }

  private selectMission(id: string, briefing = false): void {
    if (!isMissionId(id)) return
    if(chapterFor(id)!==this.chapter){void this.ctx?.manager.goTo('campaign',{selectedMission:id});return}
    this.selected = id
    this.refreshSelection()
    if (briefing) this.showBriefing()
  }

  private refreshSelection(): void {
    if (!this.shell) return
    const id = this.selected, d = MISSIONS[id], p = readCampaign(this.uid,this.chapter)
    this.shell.querySelectorAll<SVGGElement>('[data-mission]').forEach(marker => {
      marker.classList.toggle('selected', marker.dataset.mission === id)
      const completed=p.completed.includes(marker.dataset.mission!)
      marker.classList.toggle('completed',completed)
      if(this.chapter==='company-memories')marker.querySelector('text')!.textContent=completed?'✓':companyNumber(marker.dataset.mission!)
      marker.classList.toggle('locked', !missionUnlocked(marker.dataset.mission as MissionId, p.completed))
      marker.setAttribute('aria-pressed', String(marker.dataset.mission === id))
    })
    this.shell.querySelector('#campaign-selected-id')!.textContent = companyNumber(id)
    this.shell.querySelector('#campaign-selected-title')!.textContent = d.title.toUpperCase()
    this.shell.querySelector('#campaign-selected-detail')!.textContent = `${getMapDefinition(d.mapId).name} · 5 × 10 км`
    this.shell.querySelector('#campaign-full-order')!.textContent = `ПРИКАЗ № ${companyNumber(id)} ↗`
    this.shell.querySelector('.campaign-order .campaign-kicker')!.textContent = commanderFor(id).label.toUpperCase()
    this.shell.querySelector<HTMLElement>('.campaign-commander')!.style.backgroundImage = `url('${commanderFor(id).portrait}')`
    const teasers:Partial<Record<MissionId,string>> = {
      c01:'Семь бойцов.\nОдна высота.\nВерните их домой.',
      c02:'Найдите своих.\nСоберите силы.\nОткройте путь.',
      c03:'Нас держат боем.\nПриказ ждать не может.\nКого оставите?',
      c04:'За развилкой — батарея.\nРота нужна в тылу врага.\nВремя идёт.',
      c05:'Орудие теперь наше.\nДайте ему глаза.\nСохраните расчёт.',
      c06:'Группы ещё держатся.\nСоберите из них роту.\nДоведите до своих.',
      c07:'Обе высоты нужны.\nГлавный удар один.\nВыбирайте.',
      c08:'Три сообщения с фронта.\nОдин резерв.\nНе спешите.',
      c09:'Соседи ждут прохода.\nБатарея не даёт выйти.\nРешение за вами.',
      c10:'Ту высоту помните?\nТеперь под вами рота.\nПринимайте командование.',
      '01':'Примите батальон.\nРазверните оборону.\nБерегите людей.',
      '02':'Сначала разведка.\nЗатем развёртывание.\nРезерв — позади.',
      '03':'Подготовьте тыл.\nВыведите группу.\nПрикрытие заберите.',
      '04':'Наблюдайте цели.\nПоддержите рубеж.\nБатарею берегите.',
      '05':'Прикройте маршрут.\nПереместите батарею.\nДождитесь развёртывания.',
      '06':'Уточните цель.\nНейтрализуйте батарею.\nСвой тыл прикройте.',
      '07':'Три подхода.\nОдин общий резерв.\nРешение за вами.',
      '08':'Используйте успех.\nЗакрепите район.\nТыл не оголяйте.',
      '09':'Выведите людей.\nСохраните батарею.\nЗаберите прикрытие.',
      '10':'Обстановку видите.\nПлан определяете вы.\nВаше решение.',
    }
    this.shell.querySelector('.campaign-order-text')!.textContent = teasers[id] ?? d.skill.split(' · ').join('\n')
    const start = this.shell.querySelector<HTMLButtonElement>('#campaign-start')!
    start.textContent = !missionUnlocked(id,p.completed) ? 'УСЛОВИЯ ДОСТУПА' : p.active?.mission === id ? 'ПРОДОЛЖИТЬ' : p.completed.includes(id) ? 'ПОВТОРИТЬ' : 'ЕСТЬ!'
  }

  private showAwards(): void {
    const p = readCampaign(this.uid,this.chapter), career = campaignCareer(p.completed,this.chapter)
    if(this.chapter==='company-memories'){this.open({title:'Полевой дневник',eyebrow:`${career.rank.toUpperCase()} · ПУТЬ РОТНОГО`,content:`<p>Пройдено ${p.completed.length} из 10 воспоминаний. После шестой миссии — старший лейтенант, после десятой — капитан.</p><ol class="company-journal">${COMPANY_IDS.map(id=>{const r=p.history?.[id];return `<li class="${p.completed.includes(id)?'done':''}"><strong>${companyNumber(id)} · ${escapeHtml(MISSIONS[id].title)}</strong><p>${escapeHtml(MISSIONS[id].skill)}</p><small>${r?`${r.success?'Приказ выполнен':'Попытка завершена'} · потери: ${Math.round(r.losses)}${r.company?` · выходов из контакта: ${r.company.withdrawals}`:''}`:'Запись ещё впереди'}</small></li>`}).join('')}</ol>`});return}
    this.open({title:'Послужной список',eyebrow:`${career.rank.toUpperCase()} · ${career.position.toUpperCase()}`,
      content:`<p>Пройдено ${p.completed.length} миссий. Получено ${career.awards.length} из 7 наград.</p><ol class="campaign-career-steps"><li class="earned"><span>СТАРТ</span><strong>Капитан</strong></li>${(['03','06','10'] as const).map(id=>`<li class="${p.completed.includes(id)?'earned':'pending'}"><span>МИССИЯ ${id}</span><strong>${MISSIONS[id].promotion}</strong></li>`).join('')}</ol><div class="campaign-award-grid">${Object.entries(AWARDS).map(([id,a])=>`<article class="campaign-award-card ${p.completed.includes(a.mission)?'earned':'pending'}">${awardImage(id as keyof typeof AWARDS)}<div><small>${a.kind}</small><strong>${a.name}</strong><p>${a.reason}</p><span class="campaign-award-state">${p.completed.includes(a.mission)?'Получена':'За прохождение'} · Миссия ${a.mission}</span></div></article>`).join('')}</div><p class="campaign-small">Три повышения — за миссии 03, 06 и 10. Семь остальных операций отмечаются разными наградами. Повторное прохождение их не дублирует.</p>${AWARD_CREDIT}`,
    })
  }

  private showChapters():void {
    const p=readCampaign(this.uid,this.chapter),next=nextMission(p.completed,this.chapter)
    this.open({title:'Главы кампании',eyebrow:'КОМБАТ · ВАШ ПУТЬ',content:`<article class="campaign-chapter"><span>ГЛАВА I · БЕСПЛАТНО</span><h3>КОМБАТ</h3><p>Десять операций командира батальона. Пройдено: ${readCampaign(this.uid,'kombat').completed.length}.</p></article><article class="campaign-chapter company-chapter-card"><span>ГЛАВА II · ОТКРЫТА ДЛЯ ТЕСТИРОВАНИЯ</span><h3>Путь ротного</h3><p>Один район. Десять воспоминаний. От малой разведки до ударных соединений и цены прикрытия.</p><p>Пройдено: ${readCampaign(this.uid,'company-memories').completed.length} из 10. Прогресс глав сохраняется отдельно.</p></article>${PLANNED_CHAPTERS.map(chapter=>`<details class="campaign-chapter upcoming"><summary><span>ПОДПИСКА · ГОТОВИТСЯ</span><h3>${chapter.title}</h3></summary><p>${chapter.description}</p>${'futureMode' in chapter?`<p class="campaign-future-mode">Будущий режим «${chapter.futureMode}»<br>${chapter.futureScale}</p>`:''}</details>`).join('')}<p class="campaign-small">Даты выхода пока не объявлены. Режимы «Генерал» и «Главком» появятся позднее, в том числе в онлайне по подписке.</p>`,buttons:[
      {text:'Путь ротного — открыть главу',action:()=>{void this.ctx?.manager.goTo('campaign',{chapter:'company-memories'})}},
      {text:'КОМБАТ — первая глава',secondary:true,action:()=>{void this.ctx?.manager.goTo('campaign',{chapter:'kombat'})}},
      {text:next?`К миссии ${companyNumber(next)}`:'На карту миссий',action:()=>{if(next)this.selectMission(next)}},
      ...(p.lastResult?[{text:'Разбор последней миссии',secondary:true,action:()=>this.showResult(p.lastResult!)}]:[]),
      {text:'О Premium',secondary:true,action:()=>{showPremium()}},
      {text:'Начать эту главу сначала',secondary:true,action:()=>this.confirmReset()},
    ]})
  }

  private confirmReset():void {
    this.open({title:'Начать эту главу сначала?',content:'<p>Звание и пройденные миссии выбранной главы начнутся заново на устройствах этого аккаунта. Текущая попытка на этом устройстве будет закрыта. Другая глава, онлайн-профиль и результаты боёв сохранятся.</p>',buttons:[
      {text:'Сбросить кампанию',action:()=>{void this.reset()}},
      {text:'Сохранить прогресс',secondary:true,action:()=>{}},
    ]})
  }

  private async reset():Promise<void> {
    try{
      const active=readCampaign(this.uid,this.chapter).active
      resetCampaign(this.uid,this.chapter)
      if(active){const key=`combat_replay_draft:${this.uid}:${active.id}:blue`;try{localStorage.removeItem(key)}catch{};await deleteReplayDraft(key).catch(()=>{})}
      await this.ctx?.manager.goTo('campaign',{selectedMission:this.chapter==='company-memories'?'c01':'01'})
    }catch{this.open({title:'Не удалось сбросить кампанию',content:'<p>Проверьте доступ к хранилищу браузера и повторите попытку.</p>'})}
  }

  private showBriefing(fullOrder = false): void {
    const id=this.selected,d=MISSIONS[id],p=readCampaign(this.uid,this.chapter),available=missionUnlocked(id,p.completed)
    const ids=chapterMissions(this.chapter),previous=ids[Math.max(0,ids.indexOf(id)-1)]
    this.open({title:`${companyNumber(id)} | ${d.title}`,eyebrow:fullOrder?`ПРИКАЗ · ${commanderFor(id).label.toUpperCase()}`:`БРИФИНГ · ${getMapDefinition(d.mapId).name.toUpperCase()}`,
      content:`${id!=='01'?`<p class="campaign-small">${escapeHtml(OPERATIONS[id].period)} · ${OPERATIONS[id].stages.length} этапов операции</p>`:''}<p class="campaign-quote">${escapeHtml(d.order)}</p>${campaignMinimap(id)}<ul>${d.goals.map(g=>`<li>${escapeHtml(g)}</li>`).join('')}</ul><p class="campaign-small">${escapeHtml(id==='01'?d.help:OPERATIONS[id].stages[0].help)}</p><p class="campaign-small">${available?'В этой главе: '+escapeHtml(d.skill):'Откроется после миссии '+previous}. </p>${missionReward(id)}`,
      buttons:[{text:available?(p.active?.mission===id?'Продолжить миссию':'Есть!'):`К миссии ${companyNumber(previous)}`,action:()=>available?this.launch():this.selectMission(previous)},
        ...(p.active?.mission===id?[{text:'Начать миссию заново',secondary:true,action:()=>this.restartSelected(false)},{text:'Другой вариант миссии',secondary:true,action:()=>this.restartSelected(true)}]:[]),
        {text:'Изучить карту',secondary:true,action:()=>{void this.ctx?.manager.goTo('map-briefing',{mapId:d.mapId,returnTo:'campaign',campaignMission:id})}}]})
  }

  private restartSelected(newVariant:boolean):void {
    const active=readCampaign(this.uid,this.chapter).active
    if(!active||active.mission!==this.selected)return
    try{restartCampaignAttempt(this.uid,active.id,newVariant);this.launch()}
    catch{this.open({title:'Не удалось начать заново',content:'<p>Разрешите хранение данных сайта и повторите попытку.</p>'})}
  }

  private async launch(sameSeed = false, replaceActive = false): Promise<void> {
    if (this.launching || !this.ctx) return
    if (!freeMission(this.selected)) {
      const selection=this.selected, context=this.ctx
      this.launching=true
      try {
        const allowed=await hasMissionAccess(selection)
        if(this.ctx!==context || this.selected!==selection)return
        if(!allowed){showPremium();return}
      } catch { this.open({title:'Проверка доступа',content:'<p>Не удалось проверить доступ. Повторите попытку при подключении к сети.</p>'}); return }
      finally { this.launching=false }
    }
    const current = readCampaign(this.uid,this.chapter)
    if (!missionUnlocked(this.selected,current.completed)) { this.showBriefing(); return }
    if (current.active && current.active.mission !== this.selected && !replaceActive) {
      this.open({title:'Есть сохранённая миссия',content:`<p>Миссия ${current.active.mission} ещё не завершена. Её можно продолжить. Начало другой миссии заменит этот незавершённый эпизод; полученные награды сохранятся.</p>`,buttons:[
        {text:`Продолжить ${current.active.mission}`,action:()=>{this.selectMission(current.active!.mission,false);this.launch()}},
        {text:`Начать ${this.selected}`,secondary:true,action:()=>this.launch(sameSeed,true)},
      ]}); return
    }
    if (!IS_CAMPAIGN_PREVIEW && (getSession(auth.currentUser?.uid) || getTrainingSession(auth.currentUser?.uid))) {
      this.open({ title: 'У Вас есть незавершённый бой',
        content: '<p>Сначала продолжите или завершите его в лобби. Затем можно будет приступить к кампании.</p>',
        buttons: [{ text: 'Вернуться в лобби', action: () => { void this.ctx?.manager.goTo('lobby') } }],
      })
      return
    }
    try {
      const attempt: CampaignAttempt = (!replaceActive && readCampaign(this.uid,this.chapter).active) || startCampaignAttempt(this.uid, sameSeed, this.selected)
      this.launching = true
      const manager = this.ctx.manager
      void manager.goTo('game', { roomCode: attempt.id, side: 'blue', offline: true, config: attempt.config,
        isHost: true, trainingId: attempt.id, trainingStartedAt: attempt.startedAt, campaign: attempt })
        .catch(error => { console.error('[campaign] Could not open mission',error);this.launching = false; void manager.goTo('campaign', { launchError: true }) })
    } catch (error) {
      console.error('[campaign] Could not prepare attempt', error)
      this.open({ title: 'Не удалось сохранить миссию', content: '<p>Разрешите браузеру хранить данные сайта и повторите запуск.</p>' })
    }
  }

  private async showResult(result: CampaignResult): Promise<void> {
    const context=this.ctx,selected=this.selected
    let checkpoint:ReplayDraft|null=null
    if(!result.success&&chapterFor(result.mission??'01')==='company-memories'){
      const draft=await getReplayDraft(companyCheckpointKey(this.uid,result.mission!)).catch(()=>null)
      if(this.ctx!==context||this.selected!==selected)return
      if(companyCheckpointRuntime(draft,{id:result.attemptId,mission:result.mission!,seed:result.seed}))checkpoint=draft
    }
    const progress = readCampaign(this.uid,this.chapter)
    const report = campaignReport(result, progress.completed)
    this.closeDialog?.()
    this.closeDialog = showCampaignReport(result, progress.completed, {
      onClose: () => { this.closeDialog = null },
      accept: () => {
        acknowledgeCampaignResult(this.uid, result.attemptId)
        this.selectMission(report.selectedMission, false)
      },
      replay: () => { void this.ctx?.manager.goTo('replay', { record: campaignReplayRecord(result), campaignResult: result }) },
      retry: () => {
        acknowledgeCampaignResult(this.uid, result.attemptId)
        this.selectMission(report.id, false)
        this.launch(true)
      },
      another: () => {
        acknowledgeCampaignResult(this.uid, result.attemptId)
        this.selectMission(report.id, false)
        this.launch()
      },
      ...(checkpoint&&!progress.active?{checkpoint:()=>{void this.launchCheckpoint(result,checkpoint!)}}:{}),
    })
  }

  private async launchCheckpoint(result:CampaignResult,checkpoint:ReplayDraft):Promise<void>{
    if(!this.ctx||!result.mission)return
    try{
      const progress=readCampaign(this.uid,chapterFor(result.mission))
      if(progress.active){this.selectMission(progress.active.mission,false);this.launch();return}
      const attempt=startCampaignAttempt(this.uid,true,result.mission)
      const draft=structuredClone(checkpoint);draft.savedAt=Date.now()
      ;(draft.botCtx as {checkpointAttempt:string}).checkpointAttempt=attempt.id
      acknowledgeCampaignResult(this.uid,result.attemptId)
      await this.ctx.manager.goTo('game',{roomCode:attempt.id,side:'blue',offline:true,config:attempt.config,isHost:true,
        trainingId:attempt.id,trainingStartedAt:attempt.startedAt,campaign:attempt,campaignCheckpoint:draft})
    }catch(error){console.error('[campaign] Could not restore stage',error);this.open({title:'Не удалось повторить этап',content:'<p>Вернитесь к донесению и попробуйте ещё раз.</p>'})}
  }

  unmount(): void {
    window.removeEventListener(CAMPAIGN_SYNCED,this.careerUpdated)
    this.unregisterTools?.()
    this.unregisterTools = null
    this.closeDialog?.()
    this.closeDialog = null
    this.shell = null
    this.ctx = null
    document.body.classList.remove('scene-campaign')
    hideCommandScreen()
  }
}
