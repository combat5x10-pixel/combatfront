import { localeTag } from '../i18n'
import {assessWorkshopPlayability} from '../core/maps/workshopDiagnostics'
import {routeKindCodes} from '../../shared/workshop-art-grid'
import {mapReviewEvidence,mapCellProvenance} from './mapReviewEvidence'
import {type WorkshopProjectPackage} from '../../shared/workshop-project'
import {setWorkshopNorthUp,workshopNorthUp} from '../core/maps/workshopOrientation'
import { redWorkshopPhoto } from '../core/maps/workshopPhotoLight'
import { artworkOverrides } from '../core/maps/workshopRecipeSchema'
import { toMapDefinition, materializeWorkshopTerrain, applyTool, CATALOG, changeBase, clearTiles, createMap, isEditorMap, setTileOverrides, tileInfo, type EditorMap } from '../core/maps/mapWorkshop'
import { GRID } from '../core/mechanics/mechanic1/config'
import { readSafeAreaInsets } from '../engine/app'
import { readGameViewport, VIEWPORT_SETTLED } from '../engine/lockedViewport'
import { brigadeDistrictLayout } from '../game/brigade/layout'
import { createMapStorage, type EditorDraft } from '../game/mapEditorStorage'
import { escapeHtml } from './commandUi'
import { cellAt, enclosedCells, strokeCells, type GridPoint } from './mapEditorGesture'
import { planMapComment } from './mapEditorComment'
import type { MapArtProgress, MapArtReviewProgress } from '../game/mapArt'
import { openArtMonitor, type ArtMonitorState } from './mapArtMonitor'
import { canRetryMapArtReview, updateMapArtReviewStatus } from './mapArtReviewStatus'
import { HEIGHT_ADVANTAGE_METRES } from '../core/maps/terrain'
import { drawEditorSurface } from './mapEditorSurface'
import {validArtworkTerrain, type ArtworkTerrain} from '../core/maps/workshopArtworkTerrain'
import {artworkGrid} from './mapArtworkGrid'
import {assessMapArtwork, type BlueprintDifference} from '../core/maps/mapBlueprintCheck'
import { cellParameterForm, applyCellParameters, editedCellOverrides } from './mapCellParameters'
import './mapEditor.css'

type Category = keyof typeof CATALOG
type RegionNote = { text: string; cells: number[] }
type WorkshopMap = EditorMap & { notes?: RegionNote[]; acceptedArt?: {recipe:string;key:string;terrain?:ArtworkTerrain}; reviewedArt?:{key:string;terrain:ArtworkTerrain} }
type ArtResult = { key:string; blob:Blob }
type EditorOptions = {
  ownerId: string; signal?: AbortSignal; onClose?: () => void
  mode?: 'new' | 'load' | 'resume'; id?: string; reviewRevision?:number; onReviewed?:(revision:number)=>void
}

const categoryLabels: Record<Category, [string, string]> = {
  bases: ['Базовый ландшафт', 'Основа'],
  infrastructure: ['Инфраструктура и строения', 'Объекты'],
  settlements: ['Населённые пункты', 'Поселения'],
  features: ['Особенности ландшафта', 'Рельеф'],
}
const categories = Object.keys(categoryLabels) as Category[]
const symbols: Record<string, string> = {
  art:'M3 18l5-7 4 4 3-5 6 8H3zm13-12h5m-2.5-2.5v5', back:'M14 5 7 12l7 7', undo:'M8 7 3 12l5 5M4 12h9a6 6 0 0 1 6 6',
  redo:'m16 7 5 5-5 5m4-5h-9a6 6 0 0 0-6 6', save:'M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6',
  menu:'M4 7h16M4 12h16M4 17h16', close:'m6 6 12 12M18 6 6 18',
  bases:'m2 17 7-11 5 7 3-4 5 8H2zm4-6 3 1 2-2', infrastructure:'M2 18h20M4 18V8m16 10V8M4 10c5 5 11 5 16 0M8 13v5m8-5v5',
  settlements:'M3 20V9l5-4 5 4v11m0-9h7v9H3m4-8v2m3-2v2m6 0h1', features:'M2 17c3 3 5-8 10-4s6-5 10-3M2 12c3 3 5-8 10-4s6-5 10-3M2 21c3 1 6-6 10-4s6-3 10-2',
  select:'M9 19c-4-.5-6-3-5-7s5-7 10-6 8 4 7 8-5 5-9 4-5 0-5 2 2 3 5 1',
}
const icon = (key: string) => '<svg class="me-glyph" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+symbols[key]+'"/></svg>'
const button = (action: string, label: string, className='me-secondary') =>
  '<button type="button" class="'+className+'" data-me="'+action+'">'+escapeHtml(label)+'</button>'
const iconButton = (action:string, label:string) =>
  '<button type="button" data-me="'+action+'" class="me-icon" aria-label="'+label+'" title="'+label+'">'+icon(action)+'</button>'
const ref = (i:number) => String.fromCharCode(65+i%GRID.cols)+(Math.floor(i/GRID.cols)+1)
const eraseTool = '@erase'
const titleFor = (id:string) => id === eraseTool ? 'Ластик' : categories.flatMap(c => CATALOG[c]).find(t => t.id === id)?.label ?? id
const errorText = (error:unknown) => error instanceof Error ? error.message : 'Не удалось завершить действие.'
const toolButtons = () => [...categories, 'select'].map(c => {
  const [name,short] = c === 'select' ? ['Выделить область', 'Выделить'] : categoryLabels[c as Category]
  return '<button type="button" class="me-tool" data-me="tool" data-tool="'+c+'" aria-pressed="false" aria-label="'+name+'" title="'+name+'">'+icon(c)+'<span>'+short+'</span></button>'
}).join('')

function validateMap(value:unknown):WorkshopMap {
  if (!isEditorMap(value)) throw new Error('Эта версия карты повреждена или требует более новой версии игры.')
  const notes = (value as WorkshopMap).notes
  if (notes !== undefined && (!Array.isArray(notes) || notes.some(n => !n || typeof n.text!=='string' ||
    n.text.length>500 || !Array.isArray(n.cells) || !n.cells.length || n.cells.length>GRID.cols*GRID.rows ||
    n.cells.some(i=>!Number.isInteger(i) || i<0 || i>=GRID.cols*GRID.rows)))) {
    throw new Error('Заметки этой карты повреждены. Откройте другую сохранённую версию.')
  }
  const v=value as WorkshopMap
  if(v.acceptedArt?.terrain && !validArtworkTerrain(v.acceptedArt.terrain) || v.reviewedArt && !validArtworkTerrain(v.reviewedArt.terrain))
    throw Error('Повреждена сохранённая проверка клеток карты.')
  return v
}

let current: (() => void) | undefined

export function openMapEditor(options:EditorOptions): () => void {
  if (options.signal?.aborted) return () => {}
  current?.()
  const storage = createMapStorage<WorkshopMap>(options.ownerId)
  const controller = new AbortController()
  const {signal} = controller
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const root = document.createElement('section')
  root.className = 'me-editor'
  root.setAttribute('role','dialog')
  root.setAttribute('aria-label','Конструктор карт')
  root.setAttribute('aria-modal','true')
  root.innerHTML = '<header class="me-header">'+iconButton('back','Закрыть редактор карт')+
    '<div class="me-heading"><button type="button" class="me-name" data-me="rename" title="Изменить название карты"></button><span class="me-status" role="status"></span></div><div class="me-actions">'+
    iconButton('undo','Отменить изменение')+iconButton('redo','Повторить изменение')+
    iconButton('save','Сохранить карту')+iconButton('menu','Файл и карты')+'</div></header>'+
    '<div class="me-workspace"><div class="me-stage"><canvas class="me-board" tabindex="0" aria-label="Карта района, 10 на 20 клеток. Стрелки для выбора, Enter для действия."></canvas></div>'+
    '<nav class="me-toolbelt" aria-label="Инструменты конструктора">'+toolButtons()+
    '<button type="button" class="me-tool" data-me="art" aria-label="Сгенерировать карту">'+icon('art')+'<span>Генерация</span></button></nav></div>'+
    '<div class="me-bottom"></div><div class="me-layer" hidden></div>'
  document.body.append(root)
  const board = root.querySelector<HTMLCanvasElement>('.me-board')!
  const layer = root.querySelector<HTMLElement>('.me-layer')!
  const footer = root.querySelector<HTMLElement>('.me-bottom')!
  const status = root.querySelector<HTMLElement>('.me-status')!
  const nameNode = root.querySelector<HTMLElement>('.me-name')!
  function actionButton(action:string) { return root.querySelector<HTMLButtonElement>('[data-me="'+action+'"]')! }

  let map: WorkshopMap = createMap(), savedId: string | undefined, revision: number | undefined
  let name = 'Новая карта', dirty = false, busy = false, initialized = false
  let tool: string | null = null, selecting = false, selection: number[] = [], cursor: number | null = null
  let path: GridPoint[] = [], pointer: number | null = null, frame = 0, dimension = { width:0, height:0 }
  let preview: { map: WorkshopMap; labels:string[]; changeCount:number } | null = null
  let comment = '', hint = 'Коснитесь клетки, чтобы посмотреть её свойства.'
  let sheet = '', panelSeq = 0, sheetTrigger: HTMLElement | null = null
  let draftQueue: Promise<void> = Promise.resolve(), draftCounter = 0, failure = ''
  const past: WorkshopMap[] = [], future: WorkshopMap[] = []
  const context = board.getContext('2d')!
  const stop = () => {
    if (signal.aborted) return
    controller.abort(); cancelAnimationFrame(frame); root.remove()
    if (current === stop) current = undefined
    if (returnFocus?.isConnected) returnFocus.focus({preventScroll:true})
    options.onClose?.()
  }
  current = stop
  options.signal?.addEventListener('abort', stop, {once:true,signal})

  function setStatus(text:string) { status.textContent = text }
  function savedStatus() { return savedId ? 'Версия '+revision+' · на устройстве' : 'Конструктор · 5 × 10 км' }
  function controls() {
    nameNode.textContent = name
    nameNode.toggleAttribute('data-no-translate',!!savedId||name!=='Новая карта')
    nameNode.setAttribute('aria-label','Изменить название карты')
    actionButton('rename').disabled = !initialized || busy
    actionButton('undo').disabled = !past.length || busy
    actionButton('redo').disabled = !future.length || busy
    actionButton('save').disabled = !initialized || busy
    actionButton('art').disabled = !initialized || busy || !!preview
    updateArtTool()
    root.querySelectorAll<HTMLButtonElement>('.me-tool[data-tool]').forEach(b => {
      const key = b.dataset.tool!
      const active = key === 'select' ? selecting : key !== 'bases' && !!tool && CATALOG[key as Category].some(t=>t.id===tool)
      b.setAttribute('aria-pressed',String(active))
    })
    footer.classList.toggle('has-selection',Boolean(selection.length || preview))
    if (preview) {
      footer.innerHTML = '<div class="me-selection-actions me-preview"><span>'+escapeHtml(preview.labels.join(' + '))+' · изм. '+preview.changeCount+'</span>'+
        (preview.changeCount ? button('apply','Применить','me-primary') : '<span>Нет подходящих изменений</span>')+button('discard-preview','Отмена')+'</div>'
    } else if (selection.length) {
      footer.innerHTML = '<div class="me-selection-actions"><span>Выделено · '+selection.length+'</span>'+button('comment','Комментарий','me-primary')+button('erase-area','Очистить')+button('deselect','Снять')+'</div>'
    } else {
      footer.textContent = hint
    }
  }

  function queueDraft(clear=false) {
    const token = ++draftCounter
    const snapshot = {map, id:savedId, revision, name}
    if (!clear) setStatus('Сохранение черновика…')
    draftQueue = draftQueue.then(async () => {
      if (token !== draftCounter) return
      try {
        if (clear) await storage.clearDraft()
        else await storage.writeDraft(snapshot)
        if (token !== draftCounter || signal.aborted) return
        failure = ''
        setStatus(clear ? savedStatus() : 'Черновик сохранён на устройстве')
      } catch(error) {
        if (token !== draftCounter || signal.aborted) return
        failure = errorText(error)
        setStatus('Черновик не сохранён')
        hint = failure; controls()
      }
    })
    return draftQueue
  }

  function replaceMap(next:WorkshopMap) {
    if (JSON.stringify(next) === JSON.stringify(map)) {
      hint='Участок без изменений. Объект уже нанесён или не подходит этому рельефу.'
      setStatus('Участок без изменений');controls();return false
    }
    past.push(map)
    if (past.length>40) past.shift()
    future.length=0; map=next; dirty=true; void queueDraft(); controls(); redraw()
    return true
  }
  function clearSelection() { selection=[]; comment=''; preview=null; selecting=false }
  function resetEditor(next: WorkshopMap, record: {id?:string; revision?:number; name?:string}, modified:boolean,restore=true) {
    map=next; savedId=record.id; revision=record.revision; name=record.name || 'Новая карта'
    dirty=modified; failure=''; past.length=future.length=0; tool=null; clearSelection(); cursor=null
    hint='Коснитесь клетки, чтобы посмотреть её свойства.'
    setStatus(modified ? 'Восстановлен черновик' : savedStatus()); controls(); redraw()
    if (restore && (record.id || modified) && !options.reviewRevision) void restoreArt(next)
  }
  function resize() {
    const {width,height}=readGameViewport()
    const fit=brigadeDistrictLayout(width,height,readSafeAreaInsets(),true)
    for (const prefix of ['--me-field-', '--me-map-']) {
      root.style.setProperty(prefix+'left',fit.left+'px')
      root.style.setProperty(prefix+'top',fit.fieldTop+'px')
      root.style.setProperty(prefix+'width',fit.width+'px')
      root.style.setProperty(prefix+'height',fit.fieldHeight+'px')
    }
    dimension={width:fit.width,height:fit.fieldHeight}
    const dpr=Math.min(window.devicePixelRatio || 1,2)
    board.width=Math.max(1,Math.round(fit.width*dpr))
    board.height=Math.max(1,Math.round(fit.fieldHeight*dpr))
    redraw()
  }
  function redraw() {
    if (!frame && !signal.aborted) frame=requestAnimationFrame(draw)
  }
  function draw() {
    frame=0
    const {width,height}=dimension
    if (width<=0 || height<=0 || signal.aborted) return
    const w=width/GRID.cols,h=height/GRID.rows
    context.setTransform(board.width/width,0,0,board.height/height,0,0)
    drawEditorSurface(context,preview?.map ?? map,width,height,true)
    const highlighted=pointer !== null && !selecting && tool ? strokeCells(path) : selection
    context.fillStyle=preview?'rgba(255,200,80,.17)':'rgba(255,227,134,.28)'
    highlighted.forEach(i=>context.fillRect((i%GRID.cols)*w,Math.floor(i/GRID.cols)*h,w,h))
    if (highlighted.length) {
      const area=new Set(highlighted)
      context.beginPath()
      for (const i of area) {
        const col=i%GRID.cols,x=col*w,y=Math.floor(i/GRID.cols)*h
        if (!area.has(i-GRID.cols)) {context.moveTo(x,y);context.lineTo(x+w,y)}
        if (!area.has(i+GRID.cols)) {context.moveTo(x,y+h);context.lineTo(x+w,y+h)}
        if (col===0 || !area.has(i-1)) {context.moveTo(x,y);context.lineTo(x,y+h)}
        if (col===GRID.cols-1 || !area.has(i+1)) {context.moveTo(x+w,y);context.lineTo(x+w,y+h)}
      }
      context.strokeStyle='#fff0aa';context.lineWidth=1.6;context.stroke()
    }
    if (selecting && path.length) {
      context.beginPath()
      path.forEach((p,i)=>i?context.lineTo(p.x*w,p.y*h):context.moveTo(p.x*w,p.y*h))
      context.strokeStyle='#fff3ae';context.lineWidth=2;context.stroke()
      context.setLineDash([4,3]);context.lineTo(path[0].x*w,path[0].y*h);context.stroke();context.setLineDash([])
    }
    if (cursor!==null && document.activeElement===board) {
      context.strokeStyle='#fff5bf';context.lineWidth=2
      context.strokeRect((cursor%GRID.cols)*w+1, Math.floor(cursor/GRID.cols)*h+1,w-2,h-2)
    }
  }

  function closeSheet() {
    closeArtMonitor();releaseArtUrl();panelSeq++; sheet=''; layer.hidden=true; layer.innerHTML=''
    sheetTrigger?.focus({preventScroll:true});sheetTrigger=null
  }
  function showSheet(key:string,title:string,content:string,actions='') {
    if (!sheet && document.activeElement instanceof HTMLElement) sheetTrigger=document.activeElement
    closeArtMonitor();releaseArtUrl()
    sheet=key; panelSeq++; layer.hidden=false
    layer.innerHTML='<div class="me-scrim" data-me="dismiss"></div><section class="me-sheet" role="dialog" aria-modal="true" aria-label="'+escapeHtml(title)+'">'+
      '<header class="me-sheethead"><h2>'+escapeHtml(title)+'</h2>'+iconButton('close','Закрыть панель')+'</header>'+
      '<div class="me-content">'+content+'</div><footer class="me-sheetfoot">'+actions+'</footer></section>'
    const initial=layer.querySelector<HTMLElement>('[data-me-initial]') ?? layer.querySelector<HTMLElement>('.me-sheethead button')
    initial?.focus({preventScroll:true})
  }
  function errorSheet(message:string) {
    showSheet('error','Не удалось завершить действие','<p class="me-message">'+escapeHtml(message)+'</p>',button('close','Закрыть'))
  }
  function showPlayability(photo:boolean) {
    const version=photo&&shownTerrain?{...map,acceptedArt:{terrain:shownTerrain}}:map
    const report=assessWorkshopPlayability(toMapDefinition(version,'workshop-preview',name))
    const rows=report.issues.map(issue=>'<li>'+escapeHtml(issue.label)+'<br>'+issue.cells.map(i=>'<button type="button" class="me-secondary" data-me="diagnostic-cell" data-photo="'+photo+'" data-index="'+i+'">'+ref(i)+'</button>').join(' ')+'</li>').join('')
    showSheet('playability','Старты и наземные пути','<p>Проверяется проходимость по текущим игровым параметрам. Закрыто '+report.blockedCells.length+' клеток. До выбора боя проверяются все возможные стартовые клетки артиллерии.</p>'+(rows?'<ul class="me-blueprint-list">'+rows+'</ul><p>Проверьте указанные клетки или измените начальные позиции в сценарии. Это рекомендация; принять карту и продолжить бой можно.</p>':'<p>Закрытые старты и разрыв пути между наземными стартами не найдены. Это не оценка баланса боя.</p>'),button(photo?'art-grid':'close',photo?'К клеткам':'Закрыть'))
  }
  function heightAreaSheet(){
    if(!shownTerrain||!artSeen)return
    showSheet('art-height-area','Высоты области','<p>Укажите прямоугольник по координатам исходной карты: A1 сверху слева. Будет изменена только игровая высота. Рисунок и сохранённая оценка снимка останутся прежними.</p><label>От <input class="me-input" id="me-height-from" value="A1" pattern="[A-Ja-j]([1-9]|1[0-9]|20)" required></label><label>До <input class="me-input" id="me-height-to" value="J20" pattern="[A-Ja-j]([1-9]|1[0-9]|20)" required></label><label>Высота, м <input class="me-input" id="me-height-value" type="number" min="-12000" max="12000" step="any" required></label>',button('art-grid','Отмена')+button('art-height-apply','Применить','me-primary'))
  }
  function applyHeightArea(){
    if(!shownTerrain||!artSeen||artSeen.version!==map)return
    const inputs=['from','to','value'].map(k=>layer.querySelector<HTMLInputElement>('#me-height-'+k)!)
    if(inputs.some(i=>!i.reportValidity()))return
    const point=(v:string)=>({x:v.toUpperCase().charCodeAt(0)-65,y:Number(v.slice(1))-1})
    const a=point(inputs[0].value),b=point(inputs[1].value),height=Number(inputs[2].value),edits={...shownTerrain.edits}
    for(let y=Math.min(a.y,b.y);y<=Math.max(a.y,b.y);y++)for(let x=Math.min(a.x,b.x);x<=Math.max(a.x,b.x);x++)edits[y*10+x]={...edits[y*10+x],elevationM:height}
    const terrain={...shownTerrain,edits},result=artSeen.result
    replaceMap(map.acceptedArt?.key===result.key?{...map,acceptedArt:{...map.acceptedArt,terrain}}:{...map,reviewedArt:{key:result.key,terrain}})
    showArt(map,result,true)
  }
  async function currentProject(){
    const api=await import('../game/workshopProjects'),art=await import('../game/mapArt')
    const version=artSeen?.version===map&&shownTerrain?map.acceptedArt?.key===artSeen.result.key?{...map,acceptedArt:{...map.acceptedArt,terrain:shownTerrain}}:{...map,reviewedArt:{key:artSeen.result.key,terrain:shownTerrain}}:map
    return api.exportWorkshopProject(name,version,key=>artSeen?.result.key===key?Promise.resolve(artSeen.result.blob):art.readMapArt(options.ownerId,key),savedId&&revision?{id:savedId,revision}:undefined)
  }
  async function exportProject(){
    busy=true;controls();setStatus('Собираем полный проект…')
    try{
      const project=await currentProject();if(signal.aborted)return
      const url=URL.createObjectURL(new Blob([JSON.stringify(project)],{type:'application/json'})),a=document.createElement('a')
      a.href=url;a.download=name.replace(/[^\p{L}\p{N} _-]/gu,'_')+'.kombat-map.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)
      closeSheet();setStatus('Полный проект выгружен')
    }catch(error){if(!signal.aborted)errorSheet(errorText(error))}
    finally{busy=false;if(!signal.aborted)controls()}
  }
  function importProjectFile(){
    const input=document.createElement('input');input.type='file';input.accept='.json,application/json'
    input.addEventListener('change',()=>{void(async()=>{
      const file=input.files?.[0];if(!file)return
      try{
        const api=await import('../game/workshopProjects')
        if(file.size>api.MAX_WORKSHOP_PROJECT_BYTES)throw Error('Файл проекта превышает 24 МиБ.')
        const project=await api.validateWorkshopProject(JSON.parse(await file.text()))
        if(signal.aborted)return
        replacing(()=>void importProject(project))
      }catch(error){if(!signal.aborted)errorSheet(errorText(error))}
    })()},{once:true});input.click()
  }
  async function importProject(project:WorkshopProjectPackage,cloud?:{id:string;revision:number}){
    busy=true;controls()
    try{
      const api=await import('../game/workshopProjects')
      await api.installProjectMedia(options.ownerId,project)
      const record=await storage.save({name:project.name,map:project.map})
      if(cloud)await api.saveCloudProjectLink(options.ownerId,{localId:record.id,...cloud})
      if(signal.aborted)return
      resetEditor(validateMap(record.map),record,false,false)
      const photo=record.map.reviewedArt??record.map.acceptedArt
      if(photo){const blob=await api.readImportedMapPhoto(options.ownerId,photo.key);if(blob)artSeen={version:map,result:{key:photo.key,blob}}}
      await queueDraft(true);closeSheet()
      setStatus('Проект импортирован отдельной копией')
    }catch(error){if(!signal.aborted)errorSheet(errorText(error))}
    finally{busy=false;if(!signal.aborted)controls()}
  }
  async function backupProject(copy:boolean){
    busy=true;controls();setStatus('Сохраняем облачный проект…')
    try{
      const api=await import('../game/workshopProjects')
      if(!savedId||dirty){const record=await storage.save({id:savedId,expectedRevision:revision,name,map});savedId=record.id;revision=record.revision;dirty=false;await queueDraft(true)}
      const localId=savedId!,project=await currentProject()
      const result=await api.backupWorkshopProject(options.ownerId,localId,project,copy)
      if(signal.aborted)return
      closeSheet();setStatus('Облачная версия '+result.revision+' сохранена')
    }catch(error){if(!signal.aborted)errorSheet(errorText(error))}
    finally{busy=false;if(!signal.aborted)controls()}
  }
  let cloudRows:import('../game/workshopProjects').CloudProjectInfo[]=[]
  async function cloudList(after?:string){
    showSheet('cloud-list','Облачные проекты','<p role="status">Загрузка…</p>');const seq=panelSeq
    try{
      const api=await import('../game/workshopProjects'),page=await api.listCloudProjects(options.ownerId,after)
      if(signal.aborted||seq!==panelSeq)return
      cloudRows=after?[...cloudRows,...page.projects]:page.projects
      showSheet('cloud-list','Облачные проекты','<p>Восстановление создаёт отдельную локальную копию. Сохранённые версии не перезаписываются.</p><div class="me-list">'+cloudRows.map(item=>'<button type="button" class="me-row" data-me="cloud-open" data-id="'+escapeHtml(item.id)+'">'+'<span data-no-translate>'+escapeHtml(item.name)+'</span> · версия '+item.revision+'</button>').join('')+(page.next?'<button type="button" class="me-row" data-me="cloud-more" data-after="'+escapeHtml(page.next)+'">Ещё проекты</button>':'')+'</div>')
    }catch(error){if(!signal.aborted&&seq===panelSeq)errorSheet(errorText(error))}
  }
  async function openCloudProject(id:string){
    try{
      const api=await import('../game/workshopProjects'),result=await api.readCloudProject(options.ownerId,id)
      if(!signal.aborted)replacing(()=>void importProject(result.project,{id:result.id,revision:result.revision}))
    }catch(error){if(!signal.aborted)errorSheet(errorText(error))}
  }

  function menu() {
    showSheet('menu','Файл и карты','<div class="me-list">'+
      button('art','Генерация и предпросмотр','me-row')+button('save','Сохранить','me-row')+button('saveas','Сохранить как…','me-row')+button('load','Загрузить карту…','me-row')+
      button('project-export','Экспорт полного проекта','me-row')+button('project-import','Импорт проекта…','me-row')+button('cloud-save','Сохранить в облаке','me-row')+button('cloud-copy','Облачная копия','me-row')+button('cloud-list','Облачные проекты…','me-row')+button('playability','Проверить старты и пути','me-row')+button('new','Новая карта','me-row')+button('eraser','Ластик · вернуть исходный ландшафт','me-row')+button('inspect-mode','Параметры клеток','me-row')+button('imports','Импорт изображений','me-row')+'</div>')
  }
  function imports() {
    showSheet('imports','Импорт изображений','<div class="me-list"><button type="button" class="me-row" disabled>Снимок картографического сервиса <small>В разработке</small></button>'+
      '<button type="button" class="me-row" disabled>Подключить дрон <small>В разработке</small></button></div>')
  }
  function palette(category:Category) {
    const selectedTool = category==='bases' ? map.baseId : tool
    const html=CATALOG[category].map(t => '<button type="button" class="me-choice" data-me="pick" data-category="'+category+'" data-id="'+escapeHtml(t.id)+'" aria-pressed="'+(t.id===selectedTool)+'">'+escapeHtml(t.label)+'</button>').join('')
    showSheet('palette',categoryLabels[category][0],'<div class="me-grid">'+html+'</div>')
  }
  function chooseTool(category:Category,id:string) {
    if (!CATALOG[category].some(entry=>entry.id===id)) return
    closeSheet()
    if (category==='bases') {
      clearSelection();tool=null
      hint='Основа района · '+titleFor(id)
      const next=changeBase(map,id)
      if(next!==map)replaceMap({...next,acceptedArt:undefined,reviewedArt:undefined})
      controls();redraw()
    } else if (selection.length) {
      makePreview([{id,cells:selection,region:''}])
    } else {
      tool=id; selecting=false; preview=null;hint=titleFor(id)+' · коснитесь клетки или проведите линию.';setStatus('Кисть · '+titleFor(id))
      controls();redraw()
    }
  }
  function startSelect() {
    closeSheet();tool=null
    if (selecting) {clearSelection();hint='Коснитесь клетки, чтобы посмотреть её свойства.'}
    else {clearSelection();selecting=true;hint='Обведите участок пальцем. Контур замкнётся при отпускании.'}
    controls();redraw()
  }
  function commentSheet() {
    if (!selection.length) return
    showSheet('comment','Комментарий к выделению','<label for="me-comment">Что нанести на участок · '+selection.length+' кл.</label>'+
      '<textarea id="me-comment" class="me-input" rows="3" maxlength="500" placeholder="Например, добавить пруд" data-me-initial>'+escapeHtml(comment)+'</textarea>'+
      '<p class="me-note">Опишите участок, например «посёлок в низине с дорогой к тоннелю». Проверьте схему перед нанесением.</p>',
      button('interpret','Создать эскиз','me-primary')+button('note','Сохранить заметку')+button('parameters','Параметры клеток'))
  }
  async function interpret() {
    comment=layer.querySelector<HTMLTextAreaElement>('#me-comment')?.value.trim() ?? ''
    const plan=planMapComment(comment,selection,map.seed)
    if (!comment) {layer.querySelector('textarea')?.focus();return}
    if (!plan.steps.length) {
      const seq=panelSeq,version=map,description=comment
      const action=layer.querySelector<HTMLButtonElement>('[data-me="interpret"]')!
      const input=layer.querySelector<HTMLTextAreaElement>('textarea')!
      const status=layer.querySelector<HTMLElement>('.me-note')!
      if(action.disabled)return
      action.disabled=true
      input.readOnly=true
      status.setAttribute('role','status')
      status.textContent='Создаём эскиз для выделенного участка…'
      try {
        const {requestMapSketch}=await import('../game/mapArt')
        const steps=await requestMapSketch(options.ownerId,description,selection,signal)
        if(!signal.aborted && seq===panelSeq && map===version)makePreview(steps,description)
      } catch(error) {
        if(!signal.aborted && seq===panelSeq) {
          status.textContent=errorText(error)
          action.textContent='Повторить эскиз'
          if(!layer.querySelector('[data-me="note-art"]'))layer.querySelector('.me-sheetfoot')?.insertAdjacentHTML('beforeend',button('note-art','Передать в генерацию изображения'))
        }
      } finally {
        action.disabled=false
        input.readOnly=false
      }
      return
    }
    makePreview(plan.steps,comment)
  }
  function toolResult(id:string,indices:number[],source=map,stamp=true): WorkshopMap {
    const next=id===eraseTool ? clearTiles(source,indices) : applyTool(source,id,indices,stamp)
    return next===source ? source : {...next,notes:source.notes,acceptedArt:undefined,reviewedArt:undefined}
  }
  function makePreview(steps:{id:string;cells:number[];region:string}[],description?:string) {
    if (!selection.length) return
    let next=map
    steps.forEach(step=>next=toolResult(step.id,step.cells,next,false))
    const count=next.cells.filter((cell,i)=>JSON.stringify(cell)!==JSON.stringify(map.cells[i])).length
    if (description && !count) {
      const text=layer.querySelector<HTMLElement>('.me-note')
      if (text) text.textContent='Эти объекты уже нанесены или не подходят рельефу участка. Описание можно передать в генерацию изображения.'
      if (!layer.querySelector('[data-me="note-art"]')) layer.querySelector('.me-sheetfoot')?.insertAdjacentHTML('beforeend',button('note-art','Передать в генерацию'))
      return
    }
    if (description) next=withNote(next,description)
    preview={map:next,labels:steps.map(step=>titleFor(step.id)+(step.region?' · '+step.region:'')),changeCount:count}
    closeSheet();controls();redraw()
  }
  function withNote(source:WorkshopMap,text:string):WorkshopMap {
    const notes=source.notes ?? []
    const zone=new Set(selection)
    if (notes.some(note=>note.text===text && note.cells.length===zone.size && note.cells.every(i=>zone.has(i)))) return source
    return {...source,notes:[...notes,{text,cells:[...selection]}],acceptedArt:undefined,reviewedArt:undefined}
  }
  function addNote() {
    comment=layer.querySelector<HTMLTextAreaElement>('#me-comment')?.value.trim() ?? comment
    if (!comment || !selection.length) { layer.querySelector('textarea')?.focus();return }
    const next=withNote(map,comment)
    closeSheet();clearSelection();hint='Заметка сохранена. Коснитесь участка, чтобы прочитать её.'
    replaceMap(next)
  }
  function inspect(i:number) {
    const info=tileInfo(map,i)
    const notes=map.notes?.filter(n=>n.cells.includes(i)).map(n=>'<p class="me-note">'+escapeHtml(n.text)+'</p>').join('')??''
    const rows: [string,string][]=[
      ['Проходимость',info.blocked?'× Закрыта':'Открыта'],['Высота',info.elevationM+' м'],
      ['Скорость на местности',info.movementPercent+'%'],['Защита от прямого огня',info.directProtection+'%'],
      ['Защита от артиллерии',info.artilleryProtection+'%'],['Возможный бонус атаки при перепаде от '+HEIGHT_ADVANTAGE_METRES+' м','+'+info.attackBonus+'%'],
      ['Обзор',({normal:'Обычный',restricted:'Ограничен',extended:'Расширен'})[info.cell.layers.observation]],
      ['Связь',({normal:'Обычная',restricted:'Ограничена',advantaged:'Улучшена'})[info.cell.layers.communications]],
      ['Маскировка',({none:'Нет',light:'Лёгкая',strong:'Сильная'})[info.cell.layers.concealment]],
    ]
    showSheet('inspect',ref(i)+' · '+info.label,'<dl class="me-metrics">'+rows.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+escapeHtml(v)+'</dd></div>').join('')+'</dl>'+notes,button('parameters','Изменить параметры','me-primary'))
  }
  function parameterIndices() {return selection.length?selection:cursor===null?[]:[cursor]}
  function parameterSheet() {
    const indices=parameterIndices()
    if(!indices.length)return
    if(sheet==='comment') comment=layer.querySelector<HTMLTextAreaElement>('textarea')?.value.trim()??comment
    const reset=indices.some(i=>map.cells[i].overrides)
    const title=indices.length===1?'Параметры · '+ref(indices[0]):'Параметры выделения · '+indices.length+' кл.'
    showSheet('parameters',title,
      (indices.length>1?'<p class="me-note">Изменённые поля применятся ко всем выбранным клеткам.</p>':'')+cellParameterForm(map,indices),
      (reset?button('reset-parameters','Сбросить всё'):'')+button('cancel-parameters','Отмена')+button('apply-parameters','Применить','me-primary'))
  }
  function finishParameters(reset=false) {
    const indices=parameterIndices(),edits=new Map<string,string>()
    for(const input of Array.from(layer.querySelectorAll<HTMLInputElement|HTMLSelectElement>('[data-param][data-edited]'))) {
      if(!reset && !input.checkValidity()) {
        const group=input.closest('details')
        if(group)group.open=true
        input.reportValidity()
        return
      }
      edits.set(input.dataset.param!,input.value)
    }
    const next=reset?setTileOverrides(map,indices,{}):applyCellParameters(map,indices,edits)
    if(next!==map) {
      // Accepted v1 images did not fingerprint manually edited elevations or terrain layers.
      const changedArt=indices.some(i=>JSON.stringify(artworkOverrides(map.cells[i]))!==JSON.stringify(artworkOverrides(next.cells[i])))
      replaceMap(changedArt ? {...next,acceptedArt:undefined,reviewedArt:undefined} : next)
    }
    if(indices.length===1)inspect(indices[0])
    else {closeSheet();hint='Параметры выделения сохранены.';controls();redraw()}
  }
  function saveDialog(asCopy:boolean, rename=false) {
    if (!asCopy && !rename && savedId) { void save(name,false);return }
    const proposed=asCopy && savedId ? name+' — копия' : name
    showSheet(asCopy?'saveas':rename?'rename':'save',rename?'Изменить название карты':'Сохранить '+(asCopy?'как':'карту'),
      '<label for="me-mapname">Название карты</label><input type="text" maxlength="80" class="me-input" id="me-mapname" value="'+escapeHtml(proposed)+'" data-me-initial>'+
      '<p class="me-note">Карта будет доступна этому игроку на этом устройстве.</p>',button('confirm-save','Сохранить','me-primary'))
    const input=layer.querySelector<HTMLInputElement>('input')!
    input.focus({preventScroll:true});input.select()
  }
  async function save(newName:string,asCopy:boolean) {
    if (busy || !newName.trim()) return
    busy=true;controls()
    try {
      const result=await storage.save({id:asCopy?undefined:savedId, name:newName, map,
        expectedRevision:asCopy?undefined:revision})
      if (signal.aborted) return
      name=result.name;savedId=result.id;revision=result.revision;dirty=false
      closeSheet();setStatus(savedStatus());hint='Карта сохранена · версия '+revision;void queueDraft(true)
      if(map.acceptedArt) {
        try {
          const {acceptedMapArt}=await import('../game/mapArt')
          const art=await acceptedMapArt(options.ownerId,result.map)
          if (art) {
            const {publishForPractice}=await import('../game/workshopPlay')
            await publishForPractice(options.ownerId,result,art)
            hint='Версия '+result.revision+' доступна в лобби для игры онлайн и с ИИ.'
          } else {
            hint='Схема сохранена. Примите изображение для этой версии, чтобы обновить карту в лобби.'
          }
        } catch(error) {
          if(!signal.aborted)errorSheet('Версия сохранена, но карта в лобби не обновилась. '+errorText(error))
        }
      }
    } catch(error) { if(!signal.aborted) errorSheet(errorText(error)) }
    finally {busy=false;if(!signal.aborted) controls()}
  }

  let afterReplace:(() => void)|null=null
  function replacing(run:()=>void) {
    if (!dirty) {run();return}
    afterReplace=run
    showSheet('replace','Открыть другую карту?','<p>Правки текущего черновика будут заменены. Чтобы вернуться к нему позже, сохраните карту.</p>',
      button('close','Вернуться')+button('replace','Заменить черновик','me-primary'))
  }
  function newMap() {
    closeSheet();resetEditor(createMap(),{},false);void queueDraft(true)
  }
  async function loadList() {
    showSheet('load','Загрузить карту','<p class="me-message">Загрузка…</p>')
    const seq=panelSeq
    try {
      const maps=await storage.list()
      if (signal.aborted || panelSeq!==seq) return
      const content=maps.length ? '<div class="me-list">'+maps.map(m=>
        '<button type="button" class="me-row" data-me="open-saved" data-id="'+escapeHtml(m.id)+'"><strong data-no-translate>'+escapeHtml(m.name)+'</strong><small>Версия '+m.revision+' · '+new Date(m.updatedAt).toLocaleDateString(localeTag())+'</small></button>').join('')+'</div>' :
        '<p class="me-message">На этом устройстве ещё нет сохранённых карт.</p>'
      showSheet('load','Загрузить карту',content)
    } catch(error) {if(!signal.aborted && panelSeq===seq)errorSheet(errorText(error))}
  }
  async function loadSaved(id:string,keepOtherDraft=false) {
    busy=true;controls()
    try {
      const record=await storage.load(id,options.id===id?options.reviewRevision:undefined)
      if (signal.aborted) return
      resetEditor(validateMap(record.map),record,false);closeSheet()
      if(options.reviewRevision && options.id===id){
        const version=map
        const {acceptedMapArt}=await import('../game/mapArt')
        const art=await acceptedMapArt(options.ownerId,version)
        if(!signal.aborted && version===map){
          if(art)showArt(version,art,true)
          else errorSheet('Для этой версии не найдено принятое изображение.')
        }
      }
      if (!keepOtherDraft) void queueDraft(true)
    } catch(error) {if(!signal.aborted)errorSheet(errorText(error))}
    finally {busy=false;if(!signal.aborted) controls()}
  }
  let foundDraft:EditorDraft<WorkshopMap>|null=null
  function restoreDraft() {
    if (!foundDraft) return
    resetEditor(validateMap(foundDraft.map),foundDraft,true);foundDraft=null;closeSheet()
  }
  async function startRequested() {
    if (options.id) await loadSaved(options.id)
    else if (options.mode==='load') await loadList()
    else newMap()
  }
  async function initialize() {
    setStatus('Открытие карты…')
    try {
      foundDraft=await storage.readDraft()
      if (signal.aborted) return
      if (foundDraft) {
        try {validateMap(foundDraft.map)}
        catch (error) {
          foundDraft=null
          showSheet('invalid-draft','Черновик недоступен','<p>'+escapeHtml(errorText(error))+'</p>',
            button('new-confirmed',options.id?'Открыть сохранённую карту':'Начать новую','me-primary'))
          return
        }
        if (options.mode==='resume') restoreDraft()
        else showSheet('restore','Продолжить черновик?',
          '<p><span data-no-translate>'+escapeHtml(foundDraft.name || 'Новая карта')+'</span> · '+new Date(foundDraft.updatedAt).toLocaleString(localeTag())+
          '</p><p class="me-note">При открытии другой карты этот черновик будет заменён.</p>',
          button('restore','Продолжить','me-primary')+button('new-confirmed',options.id?'Открыть сохранённую':options.mode==='load'?'Выбрать карту':'Начать новую'))
      } else if (options.id) await loadSaved(options.id,true)
      else if (options.mode==='load') await loadList()
      else setStatus(savedStatus())
    } catch(error) { if(!signal.aborted) {failure=errorText(error);setStatus('Хранилище недоступно');hint=failure} }
    finally {
      if (!signal.aborted) {initialized=true;controls(); if(!sheet)actionButton('back').focus({preventScroll:true})}
    }
  }

  async function leave() {
    if (busy) return
    busy=true;controls()
    await draftQueue
    if (signal.aborted) return
    busy=false;controls()
    if (dirty && failure) {
      showSheet('leave','Черновик не сохранён','<p>'+escapeHtml(failure)+'</p>',
        button('close','Вернуться')+button('force-close','Выйти без сохранения'))
    } else stop()
  }
  type Attempt = ArtMonitorState & {version:WorkshopMap; key?:string; result?:ArtResult}
  const artAttempts = new WeakMap<WorkshopMap,Attempt>()
  let artMonitor: ReturnType<typeof openArtMonitor> | undefined
  let artUrl = ''
  let artSeen: { version:WorkshopMap; result:ArtResult } | null = null

  function closeArtMonitor() {
    artMonitor?.close()
    artMonitor = undefined
  }
  function releaseArtUrl() {
    updateReviewLighting=undefined
    showReviewProgress=undefined
    reviewRetryAllowed=false
    if (artUrl) URL.revokeObjectURL(artUrl)
    artUrl = ''
  }
  signal.addEventListener('abort', () => {closeArtMonitor();releaseArtUrl()}, {once:true})

  function updateArtTool() {
    const task = artAttempts.get(map)
    const state = task?.result ? 'ready' : task?.failure ? 'failed' : task?.progress.stage === 'reconnecting' && !task.checking ? 'reconnecting' : task ? 'working' : 'idle'
    const tool = actionButton('art')
    const label = {ready:'Готово',failed:'Сбой',reconnecting:'Связь',working:'Ход работы',idle:'Генерация'}[state]
    if (tool.dataset.state === state) return
    tool.dataset.state = state
    tool.querySelector('span')!.textContent = label
    tool.setAttribute('aria-label', {
      ready:'Открыть готовую карту',failed:'Посмотреть ошибку генерации',reconnecting:'Посмотреть статус соединения',
      working:'Посмотреть ход генерации',idle:'Сгенерировать карту',
    }[state])
  }
  const reviewCache=new Map<string,Promise<ArtworkTerrain>>()
  const reviewProgress=new Map<string,MapArtReviewProgress>()
  let showReviewProgress:((key:string,progress:MapArtReviewProgress)=>void)|undefined
  let reviewRetryAllowed=false
  let reviewCell=0,showReviewHeights=false
  function savedTerrain(version:WorkshopMap,key:string) {
    return version.reviewedArt?.key===key?version.reviewedArt.terrain:version.acceptedArt?.key===key?version.acceptedArt.terrain:undefined
  }
  async function reviewFor(version:WorkshopMap,result:ArtResult,retryAttempt?:string) {
    const {key,blob}=result
    const stored=savedTerrain(version,key)
    if(!retryAttempt){
      const imported=await import('../game/workshopProjects').then(api=>api.readImportedMapPhoto(options.ownerId,key)).catch(()=>null)
      if(imported){if(stored)return stored;throw Error('В импортированном проекте нет сохранённых параметров снимка. Автоматическая платная проверка не запущена.')}
    }
    const saved=retryAttempt || stored?.source==='project'?undefined:stored
    if(saved?.shorelineVersion===2)return Promise.resolve(saved)
    if(retryAttempt){reviewCache.delete(key);reviewProgress.delete(key)}
    let run=reviewCache.get(key)
    if(!run) {
      const base=saved ? Promise.resolve(saved)
        : import('../game/mapArt').then(api=>api.reviewMapArtwork(options.ownerId,key,signal,progress=>{
          reviewProgress.set(key,progress)
          showReviewProgress?.(key,progress)
        },retryAttempt))
      run=base.then(async terrain=>{
        const {checkGeneratedLake}=await import('./workshopLakeShore')
        return {...await checkGeneratedLake(terrain,blob),shorelineVersion:2 as const}
      })
      reviewCache.set(key,run)
      run.then(()=>reviewProgress.delete(key),()=>{reviewProgress.delete(key);reviewCache.delete(key)})
    }
    return stored?.edits || stored?.routeEdits ? run.then(terrain=>({...terrain,edits:stored.edits,routeEdits:stored.routeEdits})) : run
  }
  let shownTerrain:ArtworkTerrain|undefined
  let differences:BlueprintDifference[]=[]
  let updateReviewLighting:(()=>void)|undefined
  function showArt(version:WorkshopMap,result:ArtResult,grid=false,retryAttempt?:string) {
    closeArtMonitor();releaseArtUrl()
    artSeen = {version,result}
    artUrl = URL.createObjectURL(result.blob)
    sheet = grid?'art-grid':'art-view'
    const seq=++panelSeq
    shownTerrain=undefined;differences=[]
    layer.hidden = false
    layer.innerHTML = '<section class="me-art-view" aria-label="Предпросмотр в Комбате" role="dialog" aria-modal="true">'+
      '<header><span role="status">Сверяем снимок со схемой…</span>'+
      '<button type="button" data-me="art-compare" class="me-secondary" hidden>Объекты и замечания</button>'+
      (grid?'':'<button type="button" class="me-secondary me-art-side" data-me="art-side" aria-pressed="false">Вид за красных</button><button type="button" data-me="art-north" aria-pressed="false" class="me-secondary me-art-north" hidden>Север сверху</button>')+
      iconButton('close','Закрыть')+'</header>'+
      '<div class="me-review-stage"><div class="me-art-field"><img alt="Сгенерированный аэроснимок местности"><canvas hidden></canvas></div></div><footer>'+
      (grid?button('art-back','Предпросмотр')+button('art-height-toggle',showReviewHeights?'Скрыть высоты':'Показать высоты')+button('art-height-area','Высоты области')+button('art-playability','Старты и пути'):button('art-grid','Клетки и параметры')+button('art-playability','Старты и пути')+button('art-overlay','Схема')+button('art-reroll','Новый вариант'))+
      '<button type="button" data-me="art-accept" class="me-primary" disabled>Ожидаем проверки</button></footer></section>'
    const photo=layer.querySelector('img')!
    const field=layer.querySelector<HTMLElement>('.me-art-field')!
    let sampledCells=version.cells.map((_,i)=>tileInfo(version,i).cell)
    updateReviewLighting=()=>{
      if(!field.classList.contains('me-red-view') || !field.isConnected || !photo.naturalWidth)return
      const plate=redWorkshopPhoto(photo,sampledCells,GRID.cols,GRID.rows)
      const prior=field.querySelector('canvas.me-relit-photo')
      if(prior===plate)return
      prior?.remove()
      if(plate instanceof HTMLCanvasElement){
        plate.className='me-relit-photo'
        photo.after(plate)
      }
    }
    photo.addEventListener('load',updateReviewLighting,{once:true})
    photo.src = artUrl
    const accept=layer.querySelector<HTMLButtonElement>('[data-me="art-accept"]')!
    const reviewStatus=layer.querySelector<HTMLElement>('[role="status"]')!
    let reviewFinished=false
    showReviewProgress=(key,progress)=>{
      if(key!==result.key || reviewFinished || signal.aborted || panelSeq!==seq || map!==version)return
      updateMapArtReviewStatus(reviewStatus,accept,progress)
    }
    showReviewProgress(result.key,reviewProgress.get(result.key)??{state:'checking',message:'Сверяем снимок со схемой…'})
    layer.querySelector<HTMLButtonElement>('[data-me="close"]')?.focus()
    void reviewFor(version,result,retryAttempt).then(terrain=>{
      if(signal.aborted || panelSeq!==seq || map!==version)return
      reviewFinished=true
      shownTerrain=terrain
      const checked=materializeWorkshopTerrain({...version,acceptedArt:{terrain}})
      sampledCells=checked.cells.map((_,i)=>tileInfo(checked,i).cell)
      updateReviewLighting?.()
      const closed=checked.cells.filter((_,i)=>tileInfo(checked,i).blocked).length
      const assessment=assessMapArtwork(version,terrain)
      differences=assessment.differences
      const compare=layer.querySelector<HTMLButtonElement>('[data-me="art-compare"]')!
      compare.hidden=false
      compare.textContent='Объекты и замечания'
      const status=layer.querySelector<HTMLElement>('[role="status"]')!
      status.textContent=assessment.photoRejected?'Снимок не выглядит фотореалистичным'
        : !assessment.reviewPassed?'Снимок не соответствует схеме'
        : terrain.projection==='directional' && !grid
        ? 'Проверьте вид за красных · обнаружен наклон или направленный свет'
        : 'Схема сверена · закрыто '+closed+' клеток'
      status.style.color=assessment.reviewPassed?'':'#ffc06b'
      if(grid){
        const field=layer.querySelector('.me-art-field')!
        field.insertAdjacentHTML('beforeend',artworkGrid(checked,i=>!!terrain.edits?.[i]||terrain.routeEdits?.[i]!==undefined,showReviewHeights))
        const marked=new Set(differences.flatMap(group=>group.cells))
        for(const i of marked)field.querySelector('[data-index="'+i+'"]')?.classList.add('me-blueprint-difference')
      }
      updateMapArtReviewStatus(status,accept,{state:'completed',message:status.textContent})
    }).catch(error=>{
      if(signal.aborted || panelSeq!==seq || map!==version)return
      reviewFinished=true
      shownTerrain=undefined
      updateMapArtReviewStatus(reviewStatus,accept,{state:'failed',error})
      reviewRetryAllowed=canRetryMapArtReview(error)
      layer.querySelector('footer')!.insertAdjacentHTML('afterbegin',button(grid?'art-grid':'art-back','Проверить состояние')+
        (reviewRetryAllowed?button('art-review-retry','Повторить проверку (платно)'):''))
    })
  }
  function showBlueprintComparison() {
    if(!artSeen || !shownTerrain || artSeen.version!==map)return
    const angle=shownTerrain.projection==='directional'?'<p>На снимке заметен наклон камеры или направленный свет. Переключите «Вид за красных». Если вершины кажутся впадинами, включите «Север сверху», чтобы сохранить исходный ракурс в бою.</p>':''
    const locations=differences.length?'<ul class="me-blueprint-list">'+differences.map(({reason,cells})=>
      '<li><strong>'+escapeHtml(reason)+'</strong> '+cells.map(ref).join(', ')+'</li>').join('')+'</ul>':''
    const assessment=assessMapArtwork(map,shownTerrain)
    const rejected=!assessment.reviewPassed
    const explanation=assessment.photoRejected?'<p>Изображение не прошло проверку фотореализма: требуется вид настоящего ландшафта с воздуха. Совпадение дорог и объектов со схемой само по себе недостаточно. Вы можете принять снимок к бою. В бою используются параметры клеток снимка с вашими ручными правками; само изображение от этого не меняется.</p>'
      : rejected?'<p>География снимка расходится с проектом. Вы можете принять снимок к бою. В бою используются параметры клеток снимка с вашими ручными правками; исходная схема сохраняется отдельно.</p>':''
    const inventory=mapReviewEvidence(map,shownTerrain)
    const table='<h3>Объекты проекта и сохранённая проверка</h3><p>Клетки ниже — ориентиры исходного проекта. Подсчёт покрытия не требует совпадения контуров и не доказывает присутствие или отсутствие объекта. Ручные правки не меняют наблюдение.</p><div class="me-comparison-scroll"><table class="me-comparison"><thead><tr><th>Проект</th><th>В исходном районе снимка</th><th>Сохранённое замечание</th></tr></thead><tbody>'+inventory.map(item=>'<tr><td>'+escapeHtml(item.label)+' <small>'+escapeHtml(item.id)+'</small><br>'+item.cells.map(ref).join(', ')+'</td><td>'+escapeHtml(item.observed)+'</td><td>'+escapeHtml(item.verdict)+'</td></tr>').join('')+'</tbody></table></div>'
    const heights=assessment.localDifferences.filter(i=>i.reason.includes('сетке высот'))
    const heightInfo='<h3>Высоты</h3><p>Метровые высоты взяты из проекта. Снимок даёт только видимую форму; '+(shownTerrain.reliefRows?shownTerrain.reliefRows.join('').split('?').length-1:200)+' клеток отмечено как неопределённые.</p>'+heights.map(i=>'<p>'+escapeHtml(i.reason)+': '+i.cells.map(ref).join(', ')+'</p>').join('')
    showSheet('art-compare',assessment.photoRejected?'Снимок не выглядит фотореалистичным':rejected?'Снимок не соответствует схеме':'Замечания к снимку',explanation+angle+locations+table+heightInfo,
      button('art-back','К снимку')+button('art-grid','Посмотреть клетки')+button('art-accept','Принять к бою','me-primary'))
  }
  function editArtworkCell(index:number) {
    if(!artSeen || !shownTerrain || index<0 || index>=200 || !Number.isInteger(index))return
    reviewCell=index
    const reviewed=materializeWorkshopTerrain({...map,acceptedArt:{terrain:shownTerrain}})
    const provenance=mapCellProvenance(map,shownTerrain,index)
    const selected=shownTerrain.routeEdits?.[index]??''
    const route='<label for="me-route-kind">Тип пути</label><select class="me-input" id="me-route-kind"><option value="">Из сохранённой проверки</option>'+Object.entries(routeKindCodes).map(([k,v])=>'<option value="'+k+'" '+(k===selected?'selected':'')+'>'+escapeHtml(v)+'</option>').join('')+'</select>'
    const sources='<dl class="me-metrics">'+Object.entries({Покрытие:provenance.cover,Путь:provenance.route,Высота:provenance.height,'Видимая форма':provenance.relief}).map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+escapeHtml(v)+'</dd></div>').join('')+'</dl><p>Высота в метрах не измерена по снимку. Ручная правка меняет игровые параметры, изображение остаётся прежним.</p>'
    showSheet('art-cell',ref(index)+' · '+tileInfo(reviewed,index).label,
      sources+route+cellParameterForm(reviewed,[index],i=>shownTerrain?.edits?.[i]),
      button('art-grid','Назад')+(shownTerrain.edits?.[index]||shownTerrain.routeEdits?.[index]!==undefined?button('art-cell-reset','Сбросить правки'):'')+button('art-cell-save','Применить','me-primary'))
  }
  function saveArtworkCell(reset=false) {
    if(!artSeen || !shownTerrain || artSeen.version!==map)return
    const values=new Map<string,string>()
    for(const input of Array.from(layer.querySelectorAll<HTMLInputElement|HTMLSelectElement>('[data-param][data-edited]'))){
      if(!reset&&!input.checkValidity()){
        const group=input.closest('details');if(group)group.open=true
        input.reportValidity();return
      }
      values.set(input.dataset.param!,input.value)
    }
    const edits={...shownTerrain.edits}
    const changed=reset?{}:editedCellOverrides(edits[reviewCell],values)
    if(Object.keys(changed).length)edits[reviewCell]=changed
    else delete edits[reviewCell]
    const routeEdits={...shownTerrain.routeEdits}
    const selected=layer.querySelector<HTMLSelectElement>('#me-route-kind')?.value
    if(reset||!selected)delete routeEdits[reviewCell]
    else routeEdits[reviewCell]=selected as keyof typeof routeKindCodes
    const terrain={...shownTerrain,edits,routeEdits}
    const {result}=artSeen
    const next=map.acceptedArt?.key===result.key
      ? {...map,acceptedArt:{...map.acceptedArt,terrain},reviewedArt:undefined}
      : {...map,reviewedArt:{key:result.key,terrain}}
    replaceMap(next)
    showArt(map,result,true)
  }
  function showMonitor(task:Attempt) {
    if (!sheet) sheetTrigger=actionButton('art')
    closeArtMonitor();releaseArtUrl()
    sheet = 'art-wait'
    panelSeq++
    layer.hidden = false
    artMonitor = openArtMonitor(layer,task.version,name,task)
  }
  function repaintAttempt(task:Attempt) {
    if (signal.aborted || map !== task.version || artAttempts.get(map) !== task) return
    updateArtTool()
    if (sheet === 'art-wait') artMonitor?.update(task)
  }
  async function restoreArt(version:WorkshopMap) {
    try {
      const api = await import('../game/mapArt')
      const stored=version.reviewedArt??version.acceptedArt
      if(stored?.key&&stored.terrain){
        const photo=await import('../game/workshopProjects').then(projects=>projects.readImportedMapPhoto(options.ownerId,stored.key)).catch(()=>null)
        if(photo&&map===version&&!signal.aborted){artSeen={version,result:{key:stored.key,blob:photo}};return}
      }
      const key = await api.findMapArtAttempt(options.ownerId,version)
      if (key && map === version && !signal.aborted && !artAttempts.has(version)) {
        void generateArt(false,key,false)
      }
    } catch { /* Opening the schematic remains available when device storage is offline. */ }
  }
  async function artHome() {
    if (preview) {errorSheet('Сначала примените изменения участка или отмените их.');return}
    const version = map
    const task = artAttempts.get(version)
    if (task && !task.result) {showMonitor(task);return}
    if (artSeen?.version===version && (!task?.result || task.result.key===artSeen.result.key)) {showArt(version,artSeen.result);return}
    if (task?.result) {showArt(version,task.result);return}
    showSheet('art','Генерация карты','<p role="status">Проверяем сохранённое изображение…</p>')
    const seq = panelSeq
    try {
      const api = await import('../game/mapArt')
      const key = await api.findMapArtAttempt(options.ownerId,version)
      if (signal.aborted || panelSeq !== seq || map !== version) return
      if (key) {void generateArt(false,key);return}
      // A saved acceptance or reviewed draft can outlive its attempt pointer.
      // Open its own photo before checking for newer server-side work.
      if(version.reviewedArt){
        const reviewedKey=version.reviewedArt.key
        const blob=await api.readMapArt(options.ownerId,reviewedKey)
        if(signal.aborted || panelSeq!==seq || map!==version)return
        if(blob){showArt(version,{key:reviewedKey,blob});return}
      }
      if(version.acceptedArt){
        const accepted=await api.acceptedMapArt(options.ownerId,version)
        if(signal.aborted || panelSeq!==seq || map!==version)return
        if(accepted){showArt(version,accepted);return}
      }
      const lookup = await api.lookupMapArt(options.ownerId,version)
      if (signal.aborted || panelSeq !== seq || map !== version) return
      if (lookup.item.state === 'ready') {showArt(version,lookup.item.ready);return}
      if (lookup.item.state === 'pending') {void generateArt(false,lookup.key);return}
      const detail=lookup.item.state==='failed'?escapeHtml(lookup.item.message??'Сервер остановил обработку карты.'):
        'Генератор создаст аэроснимок по вашему проекту. Запуск оплачивается как генерация изображения.'
      showSheet('art','Генерация карты','<p>'+detail+'</p>',
        button('art-generate',lookup.item.state==='failed'?'Повторить попытку':'Сгенерировать карту','me-primary')+button('close','Закрыть'))
    } catch (error) {if (!signal.aborted && panelSeq === seq) showSheet('art-error','Генерация карты','<p>'+escapeHtml(errorText(error))+'</p>',button('art','Проверить связь')+button('close','Закрыть'))}
  }
  async function generateArt(newVariant:boolean,existingKey?:string,open=true) {
    const prior = artAttempts.get(map)
    if (prior && !prior.failure && !prior.result) {
      if (open) showMonitor(prior)
      return
    }
    const task:Attempt = {
      version:map,key:existingKey,checking:!!existingKey,progress:{startedAt:Date.now(),stage:existingKey?'reconnecting':'preparing'},
      lastStage:existingKey?'submitting':'preparing',
    }
    artAttempts.set(map,task);updateArtTool()
    if (open) showMonitor(task)
    const onProgress = (progress:MapArtProgress) => {
      task.checking = false
      task.progress = progress
      if (progress.key) task.key = progress.key
      if (progress.stage !== 'reconnecting') task.lastStage = progress.stage
      repaintAttempt(task)
    }
    try {
      if (!existingKey && (!savedId || dirty)) await queueDraft()
      const api = await import('../game/mapArt')
      const result=existingKey ? await api.waitForMapArt(options.ownerId,existingKey,signal,onProgress) :
        await api.createMapArt(options.ownerId,task.version,newVariant,signal,onProgress)
      if (signal.aborted || artAttempts.get(task.version) !== task) return
      task.result = result
      void reviewFor(task.version,result).catch(()=>{})
      // Once the full image is cached, the monitor no longer needs its last preview.
      task.progress = {...task.progress, preview:undefined}
      if (map === task.version) {
        artSeen = {version:task.version,result}
        updateArtTool()
        if (sheet === 'art-wait') showArt(task.version,result)
      }
    } catch (error) {
      if (signal.aborted || artAttempts.get(task.version) !== task) return
      task.failure = {at:Date.now(),message:errorText(error),canRestart:error instanceof Error && 'canRestart' in error && error.canRestart===true}
      repaintAttempt(task)
    }
  }
  async function resumeArt() {
    const task = artAttempts.get(map)
    if (!task) return
    if (task.failure) {
      artAttempts.delete(map)
      if (task.key) void generateArt(false,task.key)
      else void artHome()
      return
    }
    const api = await import('../game/mapArt')
    if (!signal.aborted && artAttempts.get(map) === task) api.refreshMapArt(options.ownerId,task.key)
  }

  async function acceptArt() {
    if (!artSeen || !shownTerrain || map !== artSeen.version) return
    // The player's explicit choice publishes this reviewed terrain, including
    // manual gameplay edits. Quality findings remain advisory and are saved
    // unchanged with the source image; they are not a veto on playing it.
    const art = artSeen.result
    const key = art.key
    busy = true
    controls()
    try {
      const {withAcceptedMapArt} = await import('../game/mapArt')
      if (dirty || !savedId || map.acceptedArt?.key !== key || map.acceptedArt.terrain?.shorelineVersion !== 2 || map.acceptedArt.terrain?.source!==shownTerrain.source) {
        const {reviewedArt:_draft,...project}=map
        const accepted=await withAcceptedMapArt(project,key)
        accepted.acceptedArt!.terrain=shownTerrain
        const record = await storage.save({id:savedId,name,map:accepted,expectedRevision:revision})
        if (signal.aborted) return
        map = accepted
        artSeen.version = map
        savedId = record.id
        revision = record.revision
        dirty = false
        await queueDraft(true)
      }
      if (savedId && revision) {
        const {publishForPractice}=await import('../game/workshopPlay')
        await publishForPractice(options.ownerId,{id:savedId,revision,name,map},art)
      }
      if (!signal.aborted) {
        closeSheet()
        hint = 'Карта доступна в лобби «Комбата» для игры онлайн и с ИИ.'
        setStatus(savedStatus())
        controls()
        if(options.onReviewed && revision)options.onReviewed(revision)
      }
    } catch (error) {if (!signal.aborted) errorSheet(errorText(error))}
    finally {busy=false;if (!signal.aborted) controls()}
  }

  function dispatch(action:string,target:HTMLElement) {
    if (!initialized || busy) return
    switch (action) {
      case 'back': void leave();break
      case 'force-close': stop();break
      case 'menu': menu();break
      case 'project-export': void exportProject();break
      case 'project-import': importProjectFile();break
      case 'cloud-save': void backupProject(false);break
      case 'cloud-copy': void backupProject(true);break
      case 'cloud-list': void cloudList();break
      case 'cloud-more': void cloudList(target.dataset.after);break
      case 'cloud-open': void openCloudProject(target.dataset.id!);break
      case 'playability': showPlayability(false);break
      case 'art-playability': showPlayability(true);break
      case 'art-height-toggle': showReviewHeights=!showReviewHeights;if(artSeen)showArt(map,artSeen.result,true);break
      case 'art-height-area': heightAreaSheet();break
      case 'art-height-apply': applyHeightArea();break
      case 'diagnostic-cell': if(target.dataset.photo==='true')editArtworkCell(Number(target.dataset.index));else{closeSheet();cursor=Number(target.dataset.index);inspect(cursor)}break
      case 'art': void artHome();break
      case 'art-generate': case 'art-retry': void generateArt(false);break
      case 'art-resume': void resumeArt();break
      case 'art-minimize': closeSheet();break
      case 'art-reroll':
        showSheet('art-cost','Новый вариант','<p>Генератор создаст новый аэроснимок по этому проекту. Это отдельная платная генерация.</p>',
          button('art-confirm','Сгенерировать','me-primary')+button('art-back','К снимку'));break
      case 'art-confirm': void generateArt(true);break
      case 'art-cell': editArtworkCell(Number(target.dataset.index));break
      case 'art-cell-reset': saveArtworkCell(true);break
      case 'art-cell-save': saveArtworkCell();break
      case 'art-back': case 'art-grid':
        if(artSeen && artSeen.version===map)showArt(map,artSeen.result,action==='art-grid');break
      case 'art-review-retry':
        if(reviewRetryAllowed && artSeen && artSeen.version===map && (sheet==='art-view'||sheet==='art-grid')){
          reviewRetryAllowed=false
          showArt(map,artSeen.result,sheet==='art-grid',crypto.randomUUID())
        }
        break
      case 'art-compare': showBlueprintComparison();break
      case 'art-side': {
        const red=target.getAttribute('aria-pressed')!=='true'
        const north=layer.querySelector<HTMLButtonElement>('[data-me="art-north"]')!
        north.hidden=!red
        north.setAttribute('aria-pressed',String(workshopNorthUp()))
        layer.querySelector('.me-art-field')?.classList.toggle('me-red-view',red&&!workshopNorthUp())
        target.setAttribute('aria-pressed',String(red))
        if(red)updateReviewLighting?.()
        break
      }
      case 'art-north': {
        const fixed=!workshopNorthUp()
        setWorkshopNorthUp(fixed)
        target.setAttribute('aria-pressed',String(fixed))
        layer.querySelector('.me-art-field')?.classList.toggle('me-red-view',!fixed)
        if(!fixed)updateReviewLighting?.()
        break
      }
      case 'art-accept': void acceptArt();break
      case 'art-overlay': {
        const canvas = layer.querySelector<HTMLCanvasElement>('.me-art-field canvas:not(.me-relit-photo)')
        if (!canvas || !artSeen) break
        canvas.hidden = !canvas.hidden
        if (!canvas.hidden) {
          canvas.width = 540;canvas.height = 1080
          drawEditorSurface(canvas.getContext('2d')!,artSeen.version,540,1080,true)
        }
        target.textContent = canvas.hidden ? 'Показать схему' : 'Скрыть схему'
        target.setAttribute('aria-pressed',String(!canvas.hidden))
        break
      }
      case 'imports': imports();break
      case 'tool': {
        const key=target.dataset.tool!
        if (key==='select') startSelect()
        else if (categories.includes(key as Category)) palette(key as Category)
        break
      }
      case 'pick': chooseTool(target.dataset.category as Category,target.dataset.id!);break
      case 'close': case 'dismiss':
        if(sheet==='restore') {restoreDraft();break}
        if(sheet==='art-cell' && artSeen){showArt(map,artSeen.result,true);break}
        closeSheet();break
      case 'new': replacing(newMap);break
      case 'new-confirmed': foundDraft=null;void startRequested();break
      case 'restore': restoreDraft();break
      case 'load': void loadList();break
      case 'open-saved': replacing(()=>void loadSaved(target.dataset.id!));break
      case 'replace': {const run=afterReplace;afterReplace=null;run?.();break}
      case 'rename': saveDialog(false,true);break
      case 'save': saveDialog(false);break
      case 'saveas': saveDialog(true);break
      case 'confirm-save': {
        const input=layer.querySelector<HTMLInputElement>('#me-mapname')!
        if (!input.value.trim()) {input.setCustomValidity('Введите название карты.');input.reportValidity();break}
        if (sheet==='rename' && input.value.trim()===name) {closeSheet();break}
        void save(input.value.trim(),sheet==='saveas');break
      }
      case 'comment': commentSheet();break
      case 'parameters': parameterSheet();break
      case 'cancel-parameters':
        if(selection.length)commentSheet();else if(cursor!==null)inspect(cursor);break
      case 'auto-param': {
        const input=layer.querySelector<HTMLInputElement>('#me-param-'+target.dataset.paramId)
        if(input){input.value='';input.dataset.edited='true';input.placeholder='Авто';input.focus()}
        break
      }
      case 'reset-parameters':
        showSheet('reset-parameters','Сбросить ручные значения?',
          '<p>Свойства выбранных клеток будут определяться ландшафтом. Это действие можно отменить.</p>',
          button('parameters','Назад')+button('confirm-reset-parameters','Сбросить','me-primary'));break
      case 'confirm-reset-parameters': finishParameters(true);break
      case 'apply-parameters': finishParameters();break
      case 'eraser':
        closeSheet();clearSelection();tool=eraseTool;hint='Ластик · проведите по объектам, чтобы вернуть исходную местность.';setStatus('Ластик');controls();redraw();break
      case 'erase-area':
        if (selection.length) makePreview([{id:eraseTool,cells:selection,region:''}]);break
      case 'inspect-mode':
        closeSheet();clearSelection();tool=null;hint='Коснитесь клетки, чтобы посмотреть её свойства.';controls();redraw();break
      case 'interpret': void interpret();break
      case 'note': addNote();break
      case 'note-art': addNote();if (!selection.length) void artHome();break
      case 'from-catalog': showSheet('catalog','Каталоги объектов','<div class="me-list">'+categories.filter(c=>c!=='bases').map(c=>'<button class="me-row" data-me="tool" data-tool="'+c+'">'+categoryLabels[c][0]+'</button>').join('')+'</div>');break
      case 'deselect': clearSelection();hint='Коснитесь клетки, чтобы посмотреть её свойства.';controls();redraw();break
      case 'apply':
        if (preview) {
          const next=preview.map, labels=preview.labels.join(' + ')
          clearSelection(); tool=null; hint='Нанесено · '+labels
          replaceMap(next);controls();redraw()
        }
        break
      case 'discard-preview': preview=null;controls();redraw();break
      case 'undo': case 'redo': {
        const [from,to]=action==='undo'?[past,future]:[future,past]
        const next=from.pop()
        if (next) {to.push(map);map=next;dirty=true;clearSelection();void queueDraft();controls();redraw()}
        break
      }
    }
  }
  root.addEventListener('click',event=>{
    const target=event.target instanceof Element ? event.target.closest<HTMLElement>('[data-me]') : null
    if (target) dispatch(target.dataset.me!,target)
  },{signal})
  const markField=(event:Event)=>{
    if(event.target instanceof HTMLInputElement)event.target.setCustomValidity('')
    if((event.target instanceof HTMLInputElement||event.target instanceof HTMLSelectElement)&&event.target.dataset.param)event.target.dataset.edited='true'
  }
  root.addEventListener('input',markField,{signal})
  root.addEventListener('change',markField,{signal})

  function point(event:PointerEvent):GridPoint {
    const rect=board.getBoundingClientRect()
    return {x:Math.max(0,Math.min(GRID.cols-1e-5,(event.clientX-rect.left)*GRID.cols/rect.width)),
      y:Math.max(0,Math.min(GRID.rows-1e-5,(event.clientY-rect.top)*GRID.rows/rect.height))}
  }
  function finishStroke(points:GridPoint[]) {
    if (!points.length) return
    if (selecting) {
      selection=enclosedCells(points);preview=null;comment=''
      controls();redraw();commentSheet()
    } else if(tool) {
      const cells=strokeCells(points)
      hint=titleFor(tool)+' · проведите ещё одну линию или выберите другой инструмент.'
      replaceMap(toolResult(tool,cells));controls();redraw()
    } else {cursor=cellAt(points.at(-1)!);inspect(cursor)}
  }
  board.addEventListener('pointerdown',e=>{
    if (!initialized || busy || sheet || preview || pointer!==null || !e.isPrimary || e.button!==0) return
    e.preventDefault();board.focus({preventScroll:true});pointer=e.pointerId;path=[point(e)]
    board.setPointerCapture(e.pointerId);redraw()
  },{signal})
  board.addEventListener('pointermove',e=>{
    if (pointer!==e.pointerId) return
    const p=point(e),last=path.at(-1)!
    if(Math.hypot(p.x-last.x,p.y-last.y)>=0.08) {path.push(p);redraw()}
  },{signal})
  board.addEventListener('pointerup',e=>{
    if (pointer!==e.pointerId) return
    const points=[...path,point(e)];pointer=null;path=[]
    if(board.hasPointerCapture(e.pointerId))board.releasePointerCapture(e.pointerId)
    finishStroke(points)
  },{signal})
  const cancelStroke=(e:PointerEvent)=>{if(pointer===e.pointerId){pointer=null;path=[];redraw()}}
  board.addEventListener('pointercancel',cancelStroke,{signal})
  board.addEventListener('lostpointercapture',cancelStroke,{signal})
  root.addEventListener('keydown',e=>{
    if (e.key==='Tab'){
      const scope=sheet?layer:root
      const nodes=Array.from(scope.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),summary,textarea:not(:disabled),[tabindex="0"]')).filter(el=>el.getClientRects().length)
      const [first,last]=[nodes[0],nodes.at(-1)]
      if (e.shiftKey && document.activeElement===first) {e.preventDefault();last?.focus()}
      if (!e.shiftKey && document.activeElement===last) {e.preventDefault();first?.focus()}
    }
    if (e.key==='Escape') {
      e.preventDefault()
      if (busy) return
      if (sheet==='restore') restoreDraft()
      else if (sheet) closeSheet()
      else if (preview) {preview=null;controls();redraw()}
      else if (tool || selecting) {tool=null;clearSelection();hint='Коснитесь клетки, чтобы посмотреть её свойства.';controls();redraw()}
      else void leave()
      return
    }
    if (e.target instanceof HTMLInputElement && e.target.id==='me-mapname' && e.key==='Enter'){
      actionButton('confirm-save')?.click();return
    }
    if (sheet || busy || !initialized) return
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==='z'){
      e.preventDefault();actionButton(e.shiftKey?'redo':'undo').click();return
    }
    if (e.target!==board) return
    const i=cursor??0,col=i%GRID.cols,row=Math.floor(i/GRID.cols)
    if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) {
      e.preventDefault()
      cursor=Math.max(0,Math.min(GRID.rows-1,row+(e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0)))*GRID.cols+
        Math.max(0,Math.min(GRID.cols-1,col+(e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0)))
      board.setAttribute('aria-label','Клетка '+ref(cursor)+' · '+tileInfo(map,cursor).label);redraw()
    } else if((e.key==='Enter' || e.key===' ') && !preview) {
      e.preventDefault();finishStroke([{x:col+0.5,y:row+0.5}])
    }
  },{signal})
  window.addEventListener('resize',resize,{signal})
  window.addEventListener(VIEWPORT_SETTLED,resize,{signal})
  window.visualViewport?.addEventListener('resize',resize,{signal})
  controls();resize();void initialize()
  return stop
}
