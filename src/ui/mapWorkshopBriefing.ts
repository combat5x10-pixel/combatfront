import {drawMapMarks} from '../core/maps/render'
import { auth } from '../firebase/config'
import { createMapStorage } from '../game/mapEditorStorage'
import type {ArtworkTerrain} from '../core/maps/workshopArtworkTerrain'
import type { EditorMap } from '../core/maps/mapWorkshop'
import type { SceneCtx } from '../engine/scene'
import type { SceneMapBriefingData, SceneGameData } from '../types'
import { escapeHtml, showCommandScreen, commandHeader } from './commandUi'
import { isLocalQa } from './localQa'
import './mapWorkshopBriefing.css'

function ownerId() {
  const owner = auth.currentUser?.uid ?? (isLocalQa() ? 'local-qa' : null)
  if (!owner) throw new Error('Войдите в профиль, чтобы открыть свои карты.')
  return owner
}

function workshopEntry(): string {
  return `<section class="briefing-workshop" aria-label="Карты профиля">
    <div class="workshop-actions"><button type="button" data-workshop-new>＋ Новая карта</button>
    <button type="button" data-workshop-list aria-expanded="true">Мои карты</button>
    <button type="button" data-workshop-scenarios>Сценарии</button>
    <button type="button" data-workshop-draft hidden>Открыть черновик</button></div>
    <div data-workshop-shelf></div><span data-workshop-status role="status"></span>
  </section>`
}

export function mountWorkshopEntry(shell: HTMLElement, ctx: SceneCtx, signal: AbortSignal) {
  shell.innerHTML = workshopEntry()
  const root = shell.querySelector<HTMLElement>('.briefing-workshop')!
  const shelf = root.querySelector<HTMLElement>('[data-workshop-shelf]')!
  const status = root.querySelector<HTMLElement>('[data-workshop-status]')!
  const list = root.querySelector<HTMLButtonElement>('[data-workshop-list]')!
  const draft = root.querySelector<HTMLButtonElement>('[data-workshop-draft]')!
  let refreshId = 0
  let opening = false
  const report = (error: unknown) => {
    if (!signal.aborted) status.textContent = error instanceof Error ? error.message : 'Не удалось открыть конструктор.'
  }
  const refresh = async () => {
    const version = ++refreshId
    try {
      const store = createMapStorage<EditorMap>(ownerId())
      const [records, recovery] = await Promise.all([store.list(), store.readDraft()])
      if (signal.aborted || version !== refreshId) return
      draft.hidden = !recovery
      status.textContent = ''
      shelf.innerHTML = records.length ? records.map(item => `<div class="workshop-map-row">
        <button type="button" data-workshop-view="${escapeHtml(item.id)}" data-revision="${item.revision}"><strong data-no-translate>${escapeHtml(item.name)}</strong><small>Версия ${item.revision} · открыть брифинг</small></button>
        <button type="button" data-workshop-edit="${escapeHtml(item.id)}">Изменить</button></div>`).join('')
        : '<p>Здесь появятся карты, сохранённые в этом профиле на устройстве.</p>'
    } catch (error) { if (version === refreshId) report(error) }
  }
  const open = async (mode: 'new'|'load'|'resume', id?: string) => {
    if (opening) return
    opening = true
    try {
      const {openMapEditor} = await import('./mapEditor')
      if (signal.aborted) return
      openMapEditor({ ownerId: ownerId(), signal, mode, id, onClose: () => { opening = false; if (!signal.aborted) void refresh() } })
    } catch (error) { opening = false; report(error) }
  }
  root.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button')
    if (!button) return
    if (button === list) {
      shelf.hidden = !shelf.hidden
      list.setAttribute('aria-expanded', String(!shelf.hidden))
      if (!shelf.hidden) void refresh()
    } else if (button.hasAttribute('data-workshop-scenarios')) {
      button.disabled = true
      void import('./scenarioEditor').then(({openScenarioEditor}) => openScenarioEditor(ownerId(), signal))
        .catch(report).finally(() => { button.disabled = false })
    } else if (button === draft) void open('resume')
    else if (button.hasAttribute('data-workshop-new')) void open('new')
    else if (button.dataset.workshopEdit) void open('load', button.dataset.workshopEdit)
    else if (button.dataset.workshopView) {
      void ctx.manager.goTo('map-briefing', {workshop: {id: button.dataset.workshopView, revision: Number(button.dataset.revision)}})
    }
  }, {signal})
  void refresh()
}

type ReviewedRecipe=EditorMap & {acceptedArt?:{key:string;recipe:string;terrain?:ArtworkTerrain}}
/** Both briefing entry points open precisely the picture the player is inspecting. */
export async function mountArtworkReviewAction(container:HTMLElement,ctx:SceneCtx,signal:AbortSignal,id:string,revision:number,accepted?:ReviewedRecipe['acceptedArt']) {
  try {
    const owner=ownerId()
    const art=accepted??(await createMapStorage<ReviewedRecipe>(owner).load(id,revision)).map.acceptedArt
    if(signal.aborted || !art)return
    container.innerHTML='<div class="workshop-actions"><button type="button" data-artwork-review>Проверить и исправить клетки</button></div>'+
      (art.terrain?'':'<p class="briefing-intel">Сетка этой версии взята из проекта. Её ещё нужно сверить с изображением.</p>')
    const button=container.querySelector<HTMLButtonElement>('button')!
    button.addEventListener('click',async()=>{
      button.disabled=true
      try{
        const {openMapEditor}=await import('./mapEditor')
        if(!signal.aborted)openMapEditor({ownerId:owner,id,reviewRevision:revision,mode:'load',signal,
          onReviewed:next=>{if(!signal.aborted)void ctx.manager.goTo('map-briefing',{workshop:{id,revision:next}})},
          onClose:()=>{if(!signal.aborted)button.disabled=false}})
      }catch(error){
        button.disabled=false
        const note=document.createElement('p');note.setAttribute('role','alert')
        note.textContent=error instanceof Error?error.message:'Не удалось открыть клетки карты.';button.after(note)
      }
    },{signal})
  }catch{ /* A remote participant or a removed local draft has no local authoring revision. */ }
}

export async function mountSavedMap(ctx: SceneCtx, data: SceneMapBriefingData, signal: AbortSignal) {
  const {workshop} = data
  if (!workshop || signal.aborted) return
  ctx.app.resizeViewport(540, 960)
  ctx.app.showDom()
  document.body.classList.add('scene-map-briefing')
  const shell = showCommandScreen(`${commandHeader('БРИФИНГ · МОИ КАРТЫ', '5×10 КМ')}
    <button class="briefing-back" data-workshop-back>← В конструктор</button>
    <div data-workshop-preview aria-live="polite">Открываем сохранённую карту…</div>`, null)
  shell.querySelector('[data-workshop-back]')!.addEventListener('click', () => void ctx.manager.goTo('profile', {section: 'workshop'}), {signal})
  const preview = shell.querySelector<HTMLElement>('[data-workshop-preview]')!
  try {
    const [record, { isEditorMap, toMapDefinition }, { mountWorkshopPreview }, { drawEditorSurface }, { mapStudyMarkup, mountMapStudy }] = await Promise.all([
      createMapStorage<EditorMap>(ownerId()).load(workshop.id, workshop.revision),
      import('../core/maps/mapWorkshop'), import('../core/maps/catalog'), import('./mapEditorSurface'), import('./mapStudy'),
    ])
    if (signal.aborted) return
    if (!isEditorMap(record.map)) throw new Error('Эта версия карты повреждена или использует более новый формат.')
    const owner=ownerId()
    const { acceptedMapArt } = await import('../game/mapArt')
    let warning = ''
    const art=await acceptedMapArt(owner,record.map).catch(() => {
      warning='Не удалось открыть сохранённый фон. Показана схема.'
      return null
    })
    let image: HTMLImageElement|null=null
    if (art && !signal.aborted) {
      image=new Image()
      const url=URL.createObjectURL(art.blob)
      signal.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true})
      image.src=url
      await image.decode()
    }
    if(signal.aborted)return
    const map = toMapDefinition(record.map, 'workshop-preview', record.name)
    mountWorkshopPreview(map, signal)
    const heights = map.cells.map(cell => cell.elevationM)
    const blocked = map.cells.filter(cell => !cell.layers.passable).length
    preview.innerHTML = `<h1 class="command-title compact briefing-title" data-no-translate>${escapeHtml(record.name)}</h1>
      <p class="briefing-lead">Версия ${record.revision} · 10 × 20 квадратов · высоты ${Math.min(...heights)}–${Math.max(...heights)} м · непроходимых клеток: ${blocked}</p>
      <div data-artwork-review-slot></div>
      <section class="battlefield-card briefing-map">${mapStudyMarkup()}</section>
      <div class="workshop-actions">${art ? '<button type="button" data-workshop-scenario>Сценарии этой карты</button><button type="button" data-workshop-select>Выбрать в лобби «Комбата»</button><button type="button" data-workshop-practice>Играть в «Комбат»</button>' : ''}<button type="button" data-workshop-open-editor>Редактировать карту</button></div>
      <p role="status" data-workshop-play-status>${warning}</p>`
    if(art)void mountArtworkReviewAction(preview.querySelector<HTMLElement>('[data-artwork-review-slot]')!,ctx,signal,record.id,record.revision,(record.map as ReviewedRecipe).acceptedArt)
    mountMapStudy(preview, map.id, signal, (paint,w,h) => {
      if(image){paint.drawImage(image,0,0,w,h);drawMapMarks(paint,map.id,w,h)}
      else drawEditorSurface(paint,record.map,w,h)
    })
    const scenarios=preview.querySelector<HTMLButtonElement>('[data-workshop-scenario]')
    if(scenarios && art)scenarios.addEventListener('click',async()=>{
      scenarios.disabled=true
      try {
        const [{openScenarioEditor},{publishForPractice}]=await Promise.all([import('./scenarioEditor'),import('../game/workshopPlay')])
        const field=await publishForPractice(owner,record,art)
        if(!signal.aborted && ownerId()===owner)await openScenarioEditor(owner,signal,field.id)
      } catch(error) {
        if(!signal.aborted)preview.querySelector<HTMLElement>('[data-workshop-play-status]')!.textContent=error instanceof Error?error.message:'Не удалось открыть сценарии.'
      } finally {scenarios.disabled=false}
    },{signal})
    const select=preview.querySelector<HTMLButtonElement>('[data-workshop-select]')
    if(select && art)select.addEventListener('click',async()=>{
      select.disabled=true
      try {
        const {publishForPractice}=await import('../game/workshopPlay')
        const published=await publishForPractice(owner,record,art)
        if(!signal.aborted && ownerId()===owner)await ctx.manager.goTo('lobby',{mapId:published.id})
      } catch(error) {
        if(!signal.aborted)preview.querySelector<HTMLElement>('[data-workshop-play-status]')!.textContent=error instanceof Error?error.message:'Не удалось добавить карту в лобби.'
      } finally {select.disabled=false}
    },{signal})
    const play=preview.querySelector<HTMLButtonElement>('[data-workshop-practice]')
    if(play && art) play.addEventListener('click',async()=>{
      play.disabled=true
      const feedback=preview.querySelector<HTMLElement>('[data-workshop-play-status]')!
      try {
        const [{publishForPractice},{getSession,getTrainingSession},{showBattleObjective},{createMatchConfig},{experimentalConfig}]=await Promise.all([
          import('../game/workshopPlay'),import('../game/session'),import('./battleObjective'),
          import('../core/match'),import('../core/mechanics/mechanic1/terrain-experiment')
        ])
        const checkSession=()=>{
          if(getSession(owner) || getTrainingSession(owner))throw new Error('Сначала завершите текущую игру в лобби.')
        }
        checkSession()
        if(signal.aborted || !await showBattleObjective(signal) || signal.aborted)return
        const field=await publishForPractice(owner,record,art)
        if(signal.aborted || ownerId()!==owner)return
        checkSession()
        await ctx.manager.goTo('game',{
          roomCode:'LOCAL',side:'blue',offline:true,mechanicId:'mechanic1',isHost:true,
          config:experimentalConfig(createMatchConfig(field.id,'blue')),trainingId:'TRAIN-WORKSHOP-'+crypto.randomUUID(),
          trainingStartedAt:Date.now(),trainingDifficulty:'basic',
        } satisfies SceneGameData)
      } catch(error){
        if(!signal.aborted)feedback.textContent=error instanceof Error?error.message:'Не удалось начать тренировку.'
      } finally {play.disabled=false}
    },{signal})
    const edit = preview.querySelector<HTMLButtonElement>('[data-workshop-open-editor]')!
    edit.addEventListener('click', async () => {
      edit.disabled = true
      try {
        const { openMapEditor } = await import('./mapEditor')
        if (!signal.aborted) openMapEditor({ownerId: ownerId(), id: record.id, mode: 'load', signal,
          onClose: () => { if (!signal.aborted) void ctx.manager.goTo('profile', {section: 'workshop'}) }})
      } catch (error) {
        edit.disabled = false
        const message = document.createElement('p')
        message.setAttribute('role','alert')
        message.textContent = error instanceof Error ? error.message : 'Не удалось открыть редактор.'
        edit.after(message)
      }
    }, {signal})
  } catch (error) {
    if (!signal.aborted) preview.textContent = error instanceof Error ? error.message : 'Не удалось открыть карту.'
  }
}
