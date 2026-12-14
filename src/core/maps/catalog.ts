import { isWorkshopMapId } from './types'
import { NEW_LANDSCAPES } from './landscapes'
import { applyVisualAudit } from './visualAudit'
import academyMapJson from './academy-map-data.json'
import { unpackAcademyCells, type PackedAcademyMap } from './academy-map-codec'
import flatBackgroundUrl from '../../assets/combat/expressive-v1/flat-v1.webp'
import highlandsBackgroundUrl from '../../assets/battlefield-highlands-v1.webp'
import valleyBackgroundUrl from '../../assets/combat/expressive-v1/valley-v1.webp'
import type {
  MapCell,
  MapDefinition,
  MapEdge,
  MapId,
  TerrainKind,
  TerrainKnowledge,
  TerrainLayers,
} from './types'

export const DEFAULT_MAP_ID: MapId = 'flat-v1'
export const MAP_REVISION = 2

const COLS = 10
const ROWS = 20

const KNOWN_FROM_BRIEFING: TerrainKnowledge = {
  elevation: 'briefing',
  surface: 'briefing',
  vegetation: 'briefing',
  structures: 'briefing',
  water: 'briefing',
  road: 'briefing',
  passability: 'briefing',
  cover: 'briefing',
  concealment: 'briefing',
  movement: 'briefing',
  observation: 'briefing',
  communications: 'briefing',
}

const CONFIRMED_ON_ENTRY: TerrainKnowledge = {
  elevation: 'entered',
  surface: 'entered',
  vegetation: 'observed',
  structures: 'observed',
  water: 'entered',
  road: 'briefing',
  passability: 'entered',
  cover: 'entered',
  concealment: 'entered',
  movement: 'entered',
  observation: 'entered',
  communications: 'entered',
}

function legacyLayers(terrain: TerrainKind, road: boolean): TerrainLayers {
  return {
    surface: terrain === 'wetland' ? 'waterlogged' : 'firm',
    vegetation: terrain === 'forest' ? 'forest' : 'none',
    structures: terrain === 'ruins' ? 'ruins' : 'none',
    road: road ? 'road' : 'none',
    water: terrain === 'wetland' ? 'wetland' : 'none',
    passable: true,
    cover: terrain === 'ruins' ? 'strong' : terrain === 'forest' ? 'light' : 'none',
    concealment: terrain === 'forest' ? 'strong' : terrain === 'ruins' ? 'light' : 'none',
    // Vegetation/structures obstruct rays independently. This field describes
    // the observation quality of a position itself and stays neutral here.
    observation: 'normal',
    communications: 'normal',
  }
}

function createCell(
  elevationM: number,
  terrain: TerrainKind,
  road: boolean,
  knowledge: TerrainKnowledge = KNOWN_FROM_BRIEFING,
): MapCell {
  return {
    elevationM,
    terrain,
    road,
    schemaVersion: 2,
    layers: legacyLayers(terrain, road),
    knowledge: { ...knowledge },
  }
}

function createFlatCells(): MapCell[] {
  return Array.from({ length: COLS * ROWS }, () => createCell(100, 'open', false))
}

function createValleyCells(): MapCell[] {
  return Array.from({ length: COLS * ROWS }, (_, index) => {
    const col = index % COLS
    const row = Math.floor(index / COLS)
    const fromValley = Math.abs(row - 9.5)

    let elevationM = Math.round(88 + Math.min(38, fromValley * 5.2))
    if (col <= 2) elevationM += 14 - col * 2
    if (col >= 6 && col <= 7) elevationM += 10
    if (col >= 8) elevationM -= 4

    const inValley = row >= 8 && row <= 11
    const inRuins = (row === 7 || row === 8 || row === 11 || row === 12)
      && col >= 4 && col <= 6
    const inWetland = inValley && ((col >= 2 && col <= 4) || col >= 7)
    const inWestTrees = col <= 2 && (row <= 7 || row >= 12)
    const inEastTrees = (col === 7 || col === 8) && (row <= 5 || row >= 14)

    let terrain: TerrainKind = 'open'
    if (inWestTrees || inEastTrees) terrain = 'forest'
    if (inWetland) terrain = 'wetland'
    if (inRuins) terrain = 'ruins'

    const road = col === 5
      || ((row === 7 || row === 12) && col >= 3 && col <= 7)

    return createCell(elevationM, terrain, road, CONFIRMED_ON_ENTRY)
  })
}

function createRiverEdges(): MapEdge[] {
  return Array.from({ length: COLS }, (_, col) => ({
    a: { col, row: 8 },
    b: { col, row: 9 },
    barrier: 'river' as const,
    crossing: col === 5 ? 'bridge' as const : col === 1 || col === 9 ? 'ford' as const : null,
    knowledge: 'briefing' as const,
  }))
}

// Symmetric north/south deployment; rear artillery corridors remain open.
function createHighlandsCells(): MapCell[] {
  return Array.from({ length: COLS * ROWS }, (_, index) => {
    const col = index % COLS, row = Math.floor(index / COLS)
    const depth = Math.min(row, ROWS - 1 - row)
    if (depth < 4) return createCell(120, 'open', false)
    const ridge = col === 1 || col === 8
    const ruins = col >= 3 && col <= 6
    const wet = depth >= 8 && col >= 4 && col <= 5
    const road = ((depth === 5 || depth === 6) && (col === 2 || col === 7))
      || (depth === 7 && (col === 3 || col === 6))
    const blocked = ridge && (depth === 5 || depth === 6 || depth === 8)
    const elevation = [170, 255, 315, 245, 165, 140][depth - 4]
      + (ridge ? 65 : col === 2 || col === 7 ? 30 : 0)
    const result = createCell(elevation, wet ? 'wetland' : ruins ? 'ruins' : 'forest', road, CONFIRMED_ON_ENTRY)
    Object.assign(result.layers, {
      surface: wet ? 'waterlogged' : 'soft',
      vegetation: ruins && (col === 4 || col === 5) ? 'sparse' : 'forest',
      structures: ruins ? 'ruins' : 'none',
      passable: !blocked,
      cover: ruins ? 'strong' : 'light',
      concealment: 'strong',
      observation: ridge || depth === 6 ? 'extended' : 'restricted',
      communications: ridge || depth === 6 ? 'advantaged' : depth >= 8 || ruins ? 'restricted' : 'normal',
    })
    return result
  })
}

function createHighlandsEdges(): MapEdge[] {
  const edges: MapEdge[] = []
  for (const row of [5, 13]) for (let col = 0; col < COLS; col++) {
    // Natural passes through both ridges are at C and H.
    if (col === 2 || col === 7) continue
    edges.push({ a: {col, row}, b: {col, row: row + 1}, barrier: 'steep-slope', crossing: null, knowledge: 'briefing' })
  }
  for (let col = 0; col < COLS; col++) edges.push({
    a: {col, row:9}, b: {col, row:10}, barrier:'ravine',
    crossing: col === 4 || col === 5 ? 'bridge' : null, knowledge:'briefing',
  })
  return edges
}

const HIGHLANDS_MAP: MapDefinition = {
  id: 'highlands-v1', revision: 3, retired: true,
  name: 'Каменный рубеж', shortName: 'Каменный рубеж',
  description: 'Горные проходы, заросшие руины и овраг с двумя мостами',
  backgroundUrl: highlandsBackgroundUrl,
  cols: COLS, rows: ROWS, cells: createHighlandsCells(), edges: createHighlandsEdges(), availability: 'all',
}

const FLAT_MAP: MapDefinition = {
  id: 'flat-v1',
  revision: MAP_REVISION,
  name: 'Равнина',
  shortName: 'Равнина',
  description: 'Открытый манёвр и прямые маршруты',
  backgroundUrl: flatBackgroundUrl,
  cols: COLS,
  rows: ROWS,
  cells: createFlatCells(),
  edges: [],
  availability: 'all',
}

const VALLEY_MAP: MapDefinition = {
  id: 'valley-v1',
  revision: MAP_REVISION,
  name: 'Долина и высоты',
  shortName: 'Долина',
  description: 'Высоты, укрытия, река и переправы',
  backgroundUrl: valleyBackgroundUrl,
  cols: COLS,
  rows: ROWS,
  cells: createValleyCells(),
  edges: createRiverEdges(),
  availability: 'all',
}

export const MAP_CATALOG: readonly MapDefinition[] = [FLAT_MAP, VALLEY_MAP, ...NEW_LANDSCAPES].map(applyVisualAudit)

/** Academy tiers: constructor-generated maps committed by scripts/generate-academy-maps.mjs.
 * Installed for simulation only; never offered in the lobby. Holdout maps are
 * read solely by the closed promotion test, never by candidate search. */
const academyMapData = academyMapJson as unknown as PackedAcademyMap[]
export const ACADEMY_MAP_TIERS: ReadonlyArray<{ id: MapId; tier: 'training' | 'holdout'; terrain: string }> =
  academyMapData.map(entry => ({ id: entry.map.id as MapId, tier: entry.tier as 'training' | 'holdout', terrain: entry.terrain }))
const ACADEMY_MAPS: readonly MapDefinition[] = academyMapData.map(entry => ({
  ...entry.map, cells: unpackAcademyCells(entry).map(cell => ({ ...cell, knowledge: KNOWN_FROM_BRIEFING })),
}) as unknown as MapDefinition)

const definitions = new Map<MapId, MapDefinition>(
  [...MAP_CATALOG, HIGHLANDS_MAP, ...ACADEMY_MAPS].map(map => [map.id, map]),
)
// Old revisions stay installed for saved matches and replays. The lobby shows
// one released version per original map, independently of restoration order.
interface WorkshopRelease {sourceId:string; sourceRevision:number; publishedAt:number; scenarioLayout?:string}
const workshopChoices=new Map<string,{map:MapDefinition; release:WorkshopRelease}>()

const scenarioSources = new Map<MapId, WorkshopRelease>()
export function workshopSourceRevision(mapId: MapId): number | undefined {
  return scenarioSources.get(mapId)?.sourceRevision
}
export function workshopScenarioSourceId(mapId: MapId): string | undefined {
  return scenarioSources.get(mapId)?.sourceId
}

export function scenarioLayoutKey(mapId: MapId): string {
  return scenarioSources.get(mapId)?.scenarioLayout ?? mapId
}

export function battalionMapChoices(): readonly MapDefinition[] {
  return [...MAP_CATALOG,...Array.from(workshopChoices.values(),entry=>entry.map)
    .sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id))]
}

export function registerWorkshopMap(map: MapDefinition, release?:WorkshopRelease,roomOnly=false): void {
  if (!isWorkshopMapId(map.id) || map.availability !== 'training') throw new Error('Invalid workshop map')
  validateMapDefinition(map)
  definitions.set(map.id, map)
  if(roomOnly)return
  if (release) scenarioSources.set(map.id, release)
  const next=release??{sourceId:map.id,sourceRevision:0,publishedAt:0}
  const current=workshopChoices.get(next.sourceId)
  if (!current || next.sourceRevision>current.release.sourceRevision ||
      (next.sourceRevision===current.release.sourceRevision && (next.publishedAt>current.release.publishedAt ||
        (next.publishedAt===current.release.publishedAt && map.id>current.map.id)))) {
    workshopChoices.set(next.sourceId,{map,release:next})
  }
}

/** Scoped to one synchronous simulation step. A user's map must never stay in the shared Worker catalog. */
export function withVerificationMap<T>(map:MapDefinition, step:()=>T):T {
  if (!isWorkshopMapId(map.id)) throw new Error('Invalid verification map')
  validateMapDefinition(map)
  const previous = definitions.get(map.id)
  definitions.set(map.id, map)
  try { return step() }
  finally {
    if (previous) definitions.set(map.id, previous)
    else definitions.delete(map.id)
  }
}

// Brigade districts register on their first lookup. The data set is large and
// the Worker loads it per isolate only for requests that can reach it.
let brigadeMapSource: (() => void) | null = null
export function provideBrigadeMaps(register: () => void): void {
  brigadeMapSource = register
}
function loadBrigadeMaps(id: unknown): void {
  if (!brigadeMapSource || typeof id !== 'string' || !id.startsWith('brigade-')) return
  const register = brigadeMapSource
  register()
  brigadeMapSource = null
}

export function registerBrigadeMap(map: MapDefinition): void {
  if (!map.id.startsWith('brigade-')) throw new Error('Invalid brigade map id')
  validateMapDefinition(map)
  definitions.set(map.id, map)
}

// A local authoring preview is scoped to its briefing. Room, match and replay
// validators continue to accept only released maps through isMapId.
export function mountWorkshopPreview(map: MapDefinition, signal: AbortSignal): void {
  if (map.id !== 'workshop-preview') throw new Error('Invalid workshop preview')
  validateMapDefinition(map)
  if (signal.aborted) return
  definitions.set(map.id, map)
  signal.addEventListener('abort', () => {
    if (definitions.get(map.id) === map) definitions.delete(map.id)
  }, { once: true })
}

export function isMapId(value: unknown): value is MapId {
  loadBrigadeMaps(value)
  return value !== 'workshop-preview' && definitions.has(value as MapId)
}

export function getMapDefinition(id: MapId): MapDefinition {
  loadBrigadeMaps(id)
  const map = definitions.get(id)
  if (!map) throw new Error(`Unknown map: ${String(id)}`)
  return map
}

export function validateMapDefinition(map: MapDefinition): void {
  if (map.cols !== COLS || map.rows !== ROWS || map.cells.length !== COLS * ROWS) {
    throw new Error(`Invalid map geometry: ${map.id}`)
  }
  for (const cell of map.cells) {
    if (!Number.isFinite(cell.elevationM)) throw new Error(`Invalid elevation: ${map.id}`)
    if (cell.effects && (Object.values(cell.effects).some(value => !Number.isFinite(value) || value < 0)
      || cell.effects.movement > 1.25 || cell.effects.directDamage > 1 || cell.effects.artilleryDamage > 1)) {
      throw new Error(`Invalid mixed-cell effects: ${map.id}`)
    }
    if (cell.composition && Object.values(cell.composition).some(value => !Number.isFinite(value) || value < 0 || value > 1)) {
      throw new Error(`Invalid cell composition: ${map.id}`)
    }
    if (cell.schemaVersion !== 2 || !cell.layers || !cell.knowledge) {
      throw new Error(`Invalid terrain schema: ${map.id}`)
    }
    if (map.revision <= 2 && !cell.layers.passable) {
      throw new Error(`Unexpected blocked cell in released compatibility map: ${map.id}`)
    }
    if (cell.terrain !== undefined) {
      const expected = cell.layers.water === 'wetland'
        ? 'wetland'
        : cell.layers.structures === 'ruins'
          ? 'ruins'
          : cell.layers.vegetation === 'forest'
            ? 'forest'
            : 'open'
      if (cell.terrain !== expected) throw new Error(`Conflicting migration terrain: ${map.id}`)
    }
    if (cell.road !== undefined && cell.road !== (cell.layers.road === 'road')) {
      throw new Error(`Conflicting migration road: ${map.id}`)
    }
  }
  for (const edge of map.edges) {
    if (!edge.knowledge) throw new Error(`Missing edge knowledge policy: ${map.id}`)
  }
}

for (const map of MAP_CATALOG) validateMapDefinition(map)

export type {
  MapId,
  MapDefinition,
  MapCell,
  MapEdge,
  TerrainKind,
  TerrainLayers,
  TerrainKnowledge,
} from './types'
