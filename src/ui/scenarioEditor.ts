import {loadMapPhoto} from '../core/maps/render'
import {t} from '../i18n'
import { battalionMapChoices, DEFAULT_MAP_ID } from '../core/maps/catalog'
import type { MapId } from '../core/maps/types'
import { SCENARIO_TIME_MAX, SCENARIO_TROOP_MAX, type BattleScenario } from '../core/scenario'
import { loadScenarioShelf, saveScenario, type ScenarioRecord } from '../game/scenarioStorage'
import { restoreWorkshopMaps } from '../game/workshopPlay'
import { escapeHtml } from './commandUi'
import './scenarioEditor.css'

function fresh(mapId: MapId): BattleScenario {
  return {version: 1, mapId, placements: [], reserves: {blue: 0, red: 0}, objective: 'capture'}
}
function coord(index: number) { return String.fromCharCode(65 + index % 10) + (1 + Math.floor(index / 10)) }
function numberInput(limit: number, value: number, min = 0) {
  return `type="number" min="${min}" max="${limit}" step="1" inputmode="numeric" value="${value}" required`
}

export async function openScenarioEditor(owner: string, signal: AbortSignal, initialMap?: MapId) {
  if (signal.aborted) return
  await restoreWorkshopMaps(owner)
  if (signal.aborted) return
  const maps = battalionMapChoices()
  let map = maps.find(item => item.id === (initialMap ?? DEFAULT_MAP_ID)) ?? maps[0]
  let records: ScenarioRecord[] = [], activeId: string | undefined
  let record: ScenarioRecord | undefined
  let scenario = fresh(map.id), dirty = false, busy = false, seq = 0
  const dialog = document.createElement('dialog')
  dialog.className = 'scenario-editor'
  const abort = new AbortController()
  const close = () => { if (dialog.open) dialog.close() }
  dialog.innerHTML = `<header><h2>Конструктор сценариев</h2><button type="button" data-close aria-label="Закрыть">×</button></header>
    <div class="se-body"><label>Карта<select data-map>${maps.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join('')}</select></label>
    <label>Сохранённые сценарии<select data-shelf></select></label><div data-content></div>
    <p role="status" data-status></p></div>`
  const el = <T extends HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!
  const mapPicker = el<HTMLSelectElement>('[data-map]'), shelfPicker = el<HTMLSelectElement>('[data-shelf]')
  const content = el('[data-content]'), status = el('[data-status]')
  mapPicker.value = map.id
  document.body.append(dialog)
  signal.addEventListener('abort', close, {once: true})
  dialog.addEventListener('close', () => { abort.abort(); signal.removeEventListener('abort', close); dialog.remove() }, {once: true})
  dialog.showModal()

  function discard() { return !dirty || window.confirm(t('Отменить несохранённые изменения сценария?')) }
  dialog.addEventListener('cancel', event => { if (busy || !discard()) event.preventDefault() })
  el('[data-close]').onclick = () => { if (!busy && discard()) close() }
  function error(error: unknown) { status.textContent = error instanceof Error ? error.message : 'Не удалось открыть сценарий.' }
  function populateShelf() {
    shelfPicker.innerHTML = '<option value="">Новый сценарий</option>' + records.map(item => {
      const note = item.id === activeId ? ' · актуальный' : item.scenario.mapId !== map.id ? ' · другая версия карты' : ''
      return `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name + note)}</option>`
    }).join('')
    shelfPicker.value = record?.id ?? ''
  }
  function cellContents(index: number) {
    const placements = scenario.placements.filter(piece => piece.cell === index)
    const name = placements.map(piece => (piece.side === 'blue' ? 'Свои ' : 'Вражеские ') + piece.troops).join(', ')
    const mark = placements.map(piece => `<span class="se-${piece.side}">${piece.troops}</span>`).join('')
    return `<button type="button" data-cell="${index}" aria-label="${coord(index)} · ${name || 'пусто'}">${mark}</button>`
  }
  function render() {
    const timed = scenario.objective === 'timed'
    const migrated = record && record.scenario.mapId !== map.id
    content.innerHTML = `<form><fieldset><label>Название<input data-name maxlength="80" value="${escapeHtml(record?.name ?? '')}" placeholder="Название сценария" required></label>
      <div class="se-pair"><label>Резерв своих<input data-blue ${numberInput(SCENARIO_TROOP_MAX, scenario.reserves.blue)}></label>
      <label>Резерв врага<input data-red ${numberInput(SCENARIO_TROOP_MAX, scenario.reserves.red)}></label></div>
      <label>Условие победы<select data-objective><option value="capture">Захват артиллерии</option><option value="eliminate">Уничтожение сил противника</option><option value="timed">Исчерпание времени</option></select></label>
      <label data-time-label ${timed ? '' : 'hidden'}>Время боя, секунд<input data-time ${numberInput(SCENARIO_TIME_MAX, scenario.timeLimitSeconds ?? 600, 1)} ${timed ? '' : 'disabled'}></label>
      <small data-rule></small>
      <h3>Начальная расстановка</h3><p>Нажмите на квадрат, чтобы указать численность обеих сторон.</p>
      <div class="se-field"><img alt=""><div class="se-grid">${Array.from({length:200},(_,i)=>cellContents(i)).join('')}</div></div>
      <div class="se-buttons"><button type="submit" value="save">${migrated ? 'Сохранить для этой версии' : 'Сохранить'}</button><button type="submit" value="assign">Сохранить и назначить</button></div>
      </fieldset></form>`
    const photo=el<HTMLImageElement>('.se-field img'),selectedMap=map
    photo.src=map.backgroundUrl
    void loadMapPhoto(map.id).then(url=>{if(!abort.signal.aborted&&map===selectedMap&&photo.isConnected)photo.src=url}).catch(()=>{})
    const objective = el<HTMLSelectElement>('[data-objective]')
    objective.value = scenario.objective
    const updateRule = () => {
      const useTime = objective.value === 'timed'
      el('[data-time-label]').hidden = !useTime
      el<HTMLInputElement>('[data-time]').disabled = !useTime
      el('[data-rule]').textContent = useTime ? 'По истечении времени побеждает сторона с большим числом бойцов на карте. При равенстве — ничья.' :
        objective.value === 'eliminate' ? 'Победа, когда у противника исчерпаны отряды и резерв.' : 'Для победы захватите вражескую артиллерию.'
    }
    objective.onchange = updateRule
    updateRule()
    el<HTMLFormElement>('form').oninput = () => { dirty = true; status.textContent = '' }
    el<HTMLFormElement>('form').onsubmit = event => { event.preventDefault(); void save((event.submitter as HTMLButtonElement)?.value === 'assign') }
  }
  function select(id: string) {
    record = records.find(item => item.id === id)
    scenario = record ? {...structuredClone(record.scenario), mapId: map.id} : fresh(map.id)
    dirty = false
    populateShelf(); render()
    status.textContent = record?.scenario.mapId && record.scenario.mapId !== map.id
      ? 'Загружена расстановка другой версии карты. Проверьте позиции перед сохранением копии.'
      : record && record.id === activeId ? 'Этот сценарий назначен карте.' : ''
  }
  async function load() {
    const token = ++seq
    content.replaceChildren(); shelfPicker.replaceChildren(); shelfPicker.disabled = true
    status.textContent = 'Загружаем сценарии…'
    try {
      const shelf = await loadScenarioShelf(owner, map.id)
      if (token !== seq || abort.signal.aborted) return
      records = shelf.records; activeId = shelf.activeId
      select(activeId ?? ''); shelfPicker.disabled = false
    } catch (e) { if (token === seq && !abort.signal.aborted) error(e) }
  }
  mapPicker.onchange = () => {
    const next = maps.find(item => item.id === mapPicker.value)
    if (busy || !next || !discard()) { mapPicker.value = map.id; return }
    dirty = false; map = next; void load()
  }
  shelfPicker.onchange = () => {
    if (busy || !discard()) { shelfPicker.value = record?.id ?? ''; return }
    select(shelfPicker.value)
  }
  async function save(assign: boolean) {
    if (busy) return
    busy = true
    const fieldset = el<HTMLFieldSetElement>('fieldset')
    mapPicker.disabled = shelfPicker.disabled = fieldset.disabled = true
    try {
      const objective = el<HTMLSelectElement>('[data-objective]').value as BattleScenario['objective']
      const next: BattleScenario = {...scenario, objective, reserves:{blue:el<HTMLInputElement>('[data-blue]').valueAsNumber, red:el<HTMLInputElement>('[data-red]').valueAsNumber}}
      if (objective === 'timed') next.timeLimitSeconds = el<HTMLInputElement>('[data-time]').valueAsNumber
      else delete next.timeLimitSeconds
      const previous = record?.scenario.mapId === map.id ? record : undefined
      const saved = await saveScenario(owner, el<HTMLInputElement>('[data-name]').value, next, previous, assign)
      if (abort.signal.aborted) return
      const shelf = await loadScenarioShelf(owner, map.id)
      if (abort.signal.aborted) return
      records = shelf.records; activeId = shelf.activeId; select(saved.id)
      status.textContent = activeId === saved.id ? 'Сценарий назначен. Чтобы сыграть, выберите эту карту в лобби и включите «Сценарий».' : 'Сценарий сохранён.'
    } catch (e) { if (!abort.signal.aborted) error(e) }
    finally { busy = false; fieldset.disabled = mapPicker.disabled = shelfPicker.disabled = false }
  }
  content.addEventListener('click', event => {
    const target = (event.target as Element).closest<HTMLButtonElement>('[data-cell]')
    if (!target || busy) return
    const index = Number(target.dataset.cell)
    editCell(index, scenario, abort.signal, (blue, red) => {
      scenario.placements = scenario.placements.filter(piece => piece.cell !== index)
      if (blue) scenario.placements.push({side:'blue',cell:index,troops:blue})
      if (red) scenario.placements.push({side:'red',cell:index,troops:red})
      target.outerHTML = cellContents(index)
      el<HTMLButtonElement>(`[data-cell="${index}"]`).focus({preventScroll:true})
      dirty = true; status.textContent = ''
    })
  }, {signal: abort.signal})
  await load()
}

function editCell(index: number, scenario: BattleScenario, signal: AbortSignal, apply: (blue:number,red:number)=>void) {
  const dialog = document.createElement('dialog')
  dialog.className = 'scenario-editor se-cell-dialog'
  const pieces = scenario.placements.filter(piece => piece.cell === index)
  const count = (side: 'blue'|'red') => pieces.find(piece => piece.side === side)?.troops ?? 0
  dialog.innerHTML = `<form><h3>Квадрат ${coord(index)}</h3><div class="se-pair"><label>Свои бойцы<input name="blue" ${numberInput(SCENARIO_TROOP_MAX,count('blue'))}></label><label>Бойцы врага<input name="red" ${numberInput(SCENARIO_TROOP_MAX,count('red'))}></label></div>
    <div class="se-buttons"><button type="button" data-cancel>Отмена</button><button type="submit">Применить</button></div></form>`
  document.body.append(dialog)
  const close = () => { if (dialog.open) dialog.close() }
  signal.addEventListener('abort',close,{once:true})
  dialog.onclose = () => { dialog.remove(); signal.removeEventListener('abort',close) }
  dialog.querySelector<HTMLButtonElement>('[data-cancel]')!.onclick = close
  dialog.querySelector('form')!.onsubmit = event => {
    event.preventDefault()
    const read = (side:string) => dialog.querySelector<HTMLInputElement>(`[name="${side}"]`)!.valueAsNumber
    dialog.close(); apply(read('blue'),read('red'))
  }
  dialog.showModal()
}
