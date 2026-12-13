import type { MapId } from '../core/maps/types'
import { workshopScenarioSourceId, scenarioLayoutKey } from '../core/maps/catalog'
import { isBattleScenario, type BattleScenario } from '../core/scenario'
import { createMapStorage } from './mapEditorStorage'

export interface ScenarioRecord {
  id: string
  name: string
  revision: number
  scenario: BattleScenario
}

interface ScenarioShelf {
  records: ScenarioRecord[]
  active: Record<string, string>
}

function storage(owner: string, mapId: MapId) {
  if (!owner.trim()) throw new Error('Войдите в профиль, чтобы сохранить сценарий.')
  const family = workshopScenarioSourceId(mapId) ?? mapId
  return createMapStorage<ScenarioShelf>(JSON.stringify(['battle-scenarios', owner, family]))
}

async function read(store: ReturnType<typeof storage>): Promise<ScenarioShelf> {
  const shelf = (await store.readDraft())?.map
  if (!shelf) return {records: [], active: {}}
  if (!Array.isArray(shelf.records) || !shelf.active || typeof shelf.active !== 'object') {
    throw new Error('Не удалось прочитать сохранённые сценарии.')
  }
  return shelf
}

export async function loadScenarioShelf(owner: string, mapId: MapId) {
  const shelf = await read(storage(owner, mapId))
  const layout = scenarioLayoutKey(mapId)
  const records = shelf.records.map(item => scenarioLayoutKey(item.scenario.mapId) === layout
    ? {...item, scenario:{...item.scenario, mapId}} : item)
  return {records, activeId: shelf.active[layout]}
}

export async function loadAssignedScenario(owner: string, mapId: MapId): Promise<ScenarioRecord | null> {
  const {records, activeId} = await loadScenarioShelf(owner, mapId)
  const record = records.find(item => item.id === activeId && item.scenario.mapId === mapId)
  return record && isBattleScenario(record.scenario) ? record : null
}

export async function saveScenario(owner: string, name: string, scenario: BattleScenario, existing?: Pick<ScenarioRecord, 'id'|'revision'>, assign = false) {
  name = name.trim()
  if (!name || name.length > 80) throw new Error('Введите название длиной до 80 символов.')
  if (!isBattleScenario(scenario)) throw new Error('Проверьте расстановку, резервы и условия победы.')
  const store = storage(owner, scenario.mapId)
  const shelf = await read(store)
  const current = existing && shelf.records.find(item => item.id === existing.id)
  if (existing && (!current || current.revision !== existing.revision || scenarioLayoutKey(current.scenario.mapId) !== scenarioLayoutKey(scenario.mapId))) {
    throw new Error('Сценарий изменился. Загрузите его заново или сохраните копию.')
  }
  const record: ScenarioRecord = {id: current?.id ?? crypto.randomUUID(), revision: (current?.revision ?? 0) + 1, name, scenario}
  const records = current ? shelf.records.map(item => item.id === current.id ? record : item) : [...shelf.records, record]
  const active = assign ? {...shelf.active, [scenarioLayoutKey(scenario.mapId)]: record.id} : shelf.active
  // The same IndexedDB compare-and-set commits the revision and its map assignment.
  await store.writeDraft({map: {records, active}})
  return record
}
