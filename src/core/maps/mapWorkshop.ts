import {artworkTile, combineOverrides, validArtworkTerrain, type ArtworkTerrain} from './workshopArtworkTerrain'
import { cellArtilleryDamageMultiplier, cellDirectDamageMultiplier, cellMovementMultiplier,
  HEIGHT_ADVANTAGE_METRES, HEIGHT_ATTACK_MULTIPLIER } from './terrain'
import { itemById, type WorkshopVisual } from './workshopCatalog'
import type { MapDefinition, MapCell, MapEdge, MapId, ReliefKind, TerrainKnowledge, TerrainLayers } from './types'

import { resolvedCellEffects, resolvedComposition, validTileOverrides, type TileParameters, type TileOverrides } from './workshopCellParameters'
export { TILE_PARAMETER_LIMITS, type TileOverrides, type TileParameters } from './workshopCellParameters'

export { CATALOG, matchTools, type WorkshopItem, type WorkshopVisual } from './workshopCatalog'

import {WORKSHOP_COLS,WORKSHOP_ROWS,bases,features,settlements,infrastructure,type EditorMap} from './workshopRecipeSchema'
export {WORKSHOP_COLS,WORKSHOP_ROWS,isEditorMap,type EditorMap,type EditorTile} from './workshopRecipeSchema'
const count=WORKSHOP_COLS*WORKSHOP_ROWS
const crossingIds = new Set(['bridge', 'ford', 'viaduct', 'dam', 'crossing'])
const earthPassages = new Set(['tunnel', 'viaduct'])

const knowledge: TerrainKnowledge = {
  elevation: 'briefing', surface: 'briefing', vegetation: 'briefing', structures: 'briefing',
  water: 'briefing', road: 'briefing', passability: 'briefing', cover: 'briefing',
  concealment: 'briefing', movement: 'briefing', observation: 'briefing', communications: 'briefing',
}
const dry: TerrainLayers = {
  surface: 'firm', vegetation: 'none', structures: 'none', water: 'none', road: 'none',
  passable: true, cover: 'none', concealment: 'none', observation: 'normal', communications: 'normal',
}

const colors: Record<WorkshopVisual, string> = {
  open: '#92966a', field: '#aaa775', woods: '#526d53', water: '#547e8c', wetland: '#718b76',
  rock: '#939183', sand: '#c5b88d', road: '#a6a18e', rail: '#8d8981',
  trail: '#ad9d7a', bridge: '#a29d86', building: '#9b8f81', industry: '#908d86',
}

export function createMap(baseId = 'steppe', seed = Math.floor(Math.random() * 0x100000000)): EditorMap {
  if (!bases.has(baseId)) throw new RangeError('Неизвестный базовый ландшафт')
  return { schema: 1, baseId, seed: seed >>> 0, cells: Array.from({ length: count }, () => ({})) }
}

export function changeBase(map: EditorMap, baseId: string): EditorMap {
  if (!bases.has(baseId) || map.baseId === baseId) return map
  const changed = { ...map, baseId, cells: map.cells.slice() }
  for (let i = 0; i < count; i++) reconcileTile(changed, i)
  return changed
}

interface Ground {
  visual: WorkshopVisual
  label: string
  relief: ReliefKind
  height: number
  layers: TerrainLayers
}

function wave(seed: number, shift: number): number {
  let n = Math.imul(seed ^ shift, 1597334677)
  n = Math.imul(n ^ (n >>> 16), 2246822507)
  return ((n ^ (n >>> 13)) >>> 0) / 0x100000000
}

function water(ground: Ground, kind: 'river' | 'pond', shallow = false): void {
  ground.visual = 'water'
  ground.relief = 'water'
  Object.assign(ground.layers, { water: kind, surface: 'waterlogged', vegetation: 'none', passable: shallow })
}

function wet(ground: Ground): void {
  ground.visual = 'wetland'
  ground.relief = 'floodplain'
  Object.assign(ground.layers, { water: 'wetland', surface: 'waterlogged', vegetation: 'sparse' })
}

function rocky(ground: Ground, relief: ReliefKind): void {
  ground.relief = relief
  ground.visual = 'rock'
  ground.layers.surface = 'rough'
}

function trees(ground: Ground, dense: boolean): void {
  ground.visual = 'woods'
  ground.layers.vegetation = dense ? 'forest' : 'sparse'
  ground.layers.surface = 'soft'
}

/** Broad continuous fields form patches and meanders, rather than independent random tiles. */
function baseGround(map: EditorMap, index: number): Ground {
  const x = index % WORKSHOP_COLS, y = Math.floor(index / WORKSHOP_COLS)
  const phase = wave(map.seed, 17) * 2 * Math.PI
  const second = wave(map.seed, 79) * 2 * Math.PI
  const rolling = .55 * Math.sin(x * .53 + y * .15 + phase) + .45 * Math.cos(y * .41 - x * .23 + second)
  const band = Math.sin(y * .34 + phase) + .48 * Math.cos(x * .59 - y * .17 + second)
  const riverX = Math.round(4.5 + 2.2 * Math.sin(y * .31 + phase))
  const bank = Math.abs(x - riverX)
  const ground: Ground = { visual: 'open', relief: 'plain', label: itemById.get(map.baseId)!.label,
    height: 90 + rolling * 7, layers: { ...dry } }
  switch (map.baseId) {
    case 'fields':
      ground.visual = 'field'
      if (rolling > .68) trees(ground, false)
      break
    case 'forest-steppe':
    case 'woodland':
      if (rolling > (map.baseId === 'woodland' ? -.65 : .05)) trees(ground, rolling > .24)
      else ground.visual = 'field'
      break
    case 'hills':
      ground.height += (rolling + 1) * 30
      if (rolling > .35) ground.relief = 'ridge'
      if (band > .6) trees(ground, false)
      break
    case 'ravines':
      ground.height += Math.abs(band) * 36
      if (Math.abs(band) < .42) rocky(ground, 'gully')
      else if (rolling > .35) trees(ground, false)
      break
    case 'mountains':
      ground.height = 190 + Math.abs(band) * 130 + rolling * 50
      rocky(ground, Math.abs(band) > .7 ? 'ridge' : 'slope')
      if (Math.abs(band) > 1.19) ground.layers.passable = false
      else if (rolling < -.45) trees(ground, true)
      break
    case 'plateau': {
      const distance = x - (4.5 + 1.1 * Math.sin(y * .28 + phase))
      ground.height += 84 / (1 + Math.exp(distance * 1.35))
      ground.relief = distance > 1 ? 'floodplain' : distance < -1 ? 'ridge' : 'slope'
      if (Math.abs(distance) < 1.2) rocky(ground, 'slope')
      else if (distance > 1 && rolling < -.4) wet(ground)
      break
    }
    case 'river-valley':
      ground.height = 54 + bank * (4 + Math.abs(rolling) * 4)
      if (!bank) water(ground, 'river')
      else if (bank === 1) wet(ground)
      else if (rolling > .4) trees(ground, true)
      break
    case 'lakes':
      ground.height += rolling * 16
      if (rolling < -.34) water(ground, 'pond')
      else if (rolling < -.05) wet(ground)
      else if (rolling > .46) trees(ground, true)
      break
    case 'marshes':
      ground.height = 48 + rolling * 4
      if (rolling < -.55) water(ground, 'pond')
      else if (rolling < .45) wet(ground)
      else trees(ground, false)
      break
    case 'coast':
      ground.height = 18 + Math.max(0, x - riverX / 2) * 4
      if (x < riverX / 2) water(ground, 'pond')
      else if (x < riverX / 2 + 1.8) { ground.visual = 'sand'; ground.layers.surface = 'soft' }
      else if (rolling > .52) trees(ground, true)
      break
    case 'dunes':
      ground.visual = 'sand'; ground.layers.surface = 'soft'
      ground.height = 75 + Math.abs(band) * 27
      ground.relief = Math.abs(band) > .8 ? 'ridge' : 'slope'
      break
    case 'quarries':
      ground.height = 105 + Math.round(rolling * 4) * 10
      if (rolling < -.15) rocky(ground, 'pit')
      else if (rolling > .35) rocky(ground, 'spoil-tip')
      else ground.layers.surface = 'rough'
      break
    default:
      if (rolling > .55) ground.layers.vegetation = 'sparse'
  }
  return ground
}

/** Integrate a feature into local ground. Relative heights retain the underlying contours. */
function applyFeature(ground: Ground, id: string, depth: number): void {
  const entry = itemById.get(id)!
  ground.label = entry.label
  // Water and impassable rock are reshaped when an explicitly dry feature replaces them.
  const wasWet = ground.layers.water !== 'none'
  if (wasWet || !ground.layers.passable) {
    ground.layers = { ...dry }
    ground.relief = 'plain'
    ground.visual = 'open'
  }
  switch (id) {
    case 'lake': case 'pond': case 'river': case 'stream':
      water(ground, id === 'lake' || id === 'pond' ? 'pond' : 'river', id === 'stream')
      ground.height -= depth * (id === 'lake' ? 9 : 4)
      break
    case 'marsh': case 'flood-meadow':
      wet(ground); ground.height -= depth * 5
      if (id === 'flood-meadow') ground.layers.surface = 'soft'
      break
    case 'hill': case 'ridge': case 'embankment': case 'spoil':
      rocky(ground, id === 'spoil' ? 'spoil-tip' : 'ridge')
      ground.height += depth * (id === 'embankment' ? 12 : id === 'hill' ? 36 : 52)
      break
    case 'cliff':
      rocky(ground, 'slope'); ground.height += 58 * depth; ground.layers.passable = false
      break
    case 'gully': case 'pit': case 'quarry':
      rocky(ground, id === 'gully' ? 'gully' : 'pit')
      ground.height -= depth * (id === 'quarry' ? 48 : 24)
      if (wasWet) ground.layers.surface = 'soft'
      break
    case 'basin':
      ground.relief = 'floodplain'; ground.height -= depth * 22
      if (wasWet) wet(ground)
      break
    case 'boulder': rocky(ground, 'slope'); break
    case 'sandbank':
      ground.visual = 'sand'; ground.layers.surface = 'soft'; ground.layers.vegetation = 'none'
      ground.height -= 5 * depth
      break
    case 'wood': case 'grove': case 'orchard': case 'scrub':
      trees(ground, id === 'wood'); break
    case 'meadow': case 'crop':
      ground.visual = id === 'meadow' ? 'open' : 'field'
      ground.layers.vegetation = 'none'
      ground.layers.surface = id === 'crop' ? 'soft' : 'firm'
      break
  }
}

function around(index: number): number[] {
  const result: number[] = []
  if (index % WORKSHOP_COLS > 0) result.push(index - 1)
  if (index % WORKSHOP_COLS < WORKSHOP_COLS - 1) result.push(index + 1)
  if (index >= WORKSHOP_COLS) result.push(index - WORKSHOP_COLS)
  if (index < count - WORKSHOP_COLS) result.push(index + WORKSHOP_COLS)
  return result
}

function shapedGround(map: EditorMap, index: number): Ground {
  const ground = baseGround(map, index)
  const feature = map.cells[index].feature
  if (feature) {
    const same = around(index).filter(other => map.cells[other].feature === feature).length
    applyFeature(ground, feature, .76 + .10 * same)
  }
  return ground
}

function supports(ground: Ground, id: string): boolean {
  const openWater = ground.layers.water === 'pond' || ground.layers.water === 'river'
  if (id === 'bridge' || id === 'ford' || id === 'dam') return openWater || ground.relief === 'gully'
  if (id === 'tunnel') return ['slope', 'ridge', 'gully', 'spoil-tip', 'pit'].includes(ground.relief)
  return ground.layers.passable || (openWater ? crossingIds.has(id) : earthPassages.has(id))
}

/** Compatibility is resolved when writing the edit. Returning to an older base
 * cannot silently resurrect a bridge or a building submerged by an earlier edit. */
function reconcileTile(map: EditorMap, index: number): void {
  const tile = map.cells[index]
  if (!tile.settlement && !tile.infrastructure) return
  const ground = shapedGround(map, index)
  const removeSettlement = tile.settlement !== undefined && !supports(ground, tile.settlement)
  const removeInfrastructure = tile.infrastructure !== undefined && !supports(ground, tile.infrastructure)
  if (!removeSettlement && !removeInfrastructure) return
  const copy = { ...tile }
  if (removeSettlement) delete copy.settlement
  if (removeInfrastructure) delete copy.infrastructure
  map.cells[index] = copy
}

const settlementRadius: Record<string, number> = {
  farmstead: 0, hamlet: .9, village: 1.1, township: 1.5, town: 1.9, city: 2.45, 'large-city': 3.15, metro: 3.9,
}

export function settlementStamp(center: number, id: string, seed: number): number[] {
  const radius = settlementRadius[id]
  const cx = center % WORKSHOP_COLS, cy = Math.floor(center / WORKSHOP_COLS)
  return Array.from({ length: count }, (_, i) => i).filter(i => {
    const dx = i % WORKSHOP_COLS - cx, dy = Math.floor(i / WORKSHOP_COLS) - cy
    const jitter = .82 + .34 * wave(seed, i + 511)
    return Math.hypot(dx, .84 * dy) <= radius * jitter || i === center
  })
}

export function applyTool(map: EditorMap, toolId: string, indices: readonly number[], stamp = true): EditorMap {
  const slot = features.has(toolId) ? 'feature' : infrastructure.has(toolId) ? 'infrastructure'
    : settlements.has(toolId) ? 'settlement' : null
  if (!slot) return map
  let targets = [...new Set(indices)].filter(i => Number.isInteger(i) && i >= 0 && i < count)
  if (stamp && slot === 'settlement' && targets.length === 1) targets = settlementStamp(targets[0], toolId, map.seed)
  const next = map.cells.slice()
  let changed = false
  for (const i of targets) {
    const tile = next[i]
    if (tile[slot] === toolId || (slot !== 'feature' && !supports(shapedGround(map, i), toolId))) continue
    next[i] = { ...tile, [slot]: toolId }
    changed = true
  }
  if (!changed) return map
  const edited = { ...map, cells: next }
  if (slot === 'feature') targets.forEach(i => reconcileTile(edited, i))
  return edited
}

export function setTileOverrides<T extends EditorMap>(map:T, indices:readonly number[], overrides:TileOverrides):T {
  if (!validTileOverrides(overrides)) throw new RangeError('Недопустимое значение параметра квадрата.')
  const clean = Object.fromEntries(Object.entries(overrides).filter(([,v]) => typeof v !== 'object' || Object.keys(v).length))
  const desired = Object.keys(clean).length ? clean : undefined
  let cells = map.cells
  for (const i of new Set(indices)) {
    if (!Number.isInteger(i) || i < 0 || i >= count || JSON.stringify(cells[i].overrides) === JSON.stringify(desired)) continue
    if (cells === map.cells) cells = cells.slice()
    const tile = {...cells[i]}
    if (desired) tile.overrides = structuredClone(desired)
    else delete tile.overrides
    cells[i] = tile
  }
  return cells === map.cells ? map : {...map, cells}
}

export function clearTiles(map: EditorMap, indices: readonly number[]): EditorMap {
  const next = map.cells.slice()
  let changed = false
  for (const i of indices) {
    if (Number.isInteger(i) && next[i] && Object.keys(next[i]).length) { next[i] = {}; changed = true }
  }
  return changed ? { ...map, cells: next } : map
}

function resolveTile(map: EditorMap, index: number) {
  const ground = shapedGround(map, index)
  const tile = map.cells[index]
  const layers = ground.layers
  const underlay = ground.visual
  const resolvedIds = [tile.feature].filter((id): id is string => !!id)
  if (tile.settlement && supports(ground, tile.settlement)) {
    resolvedIds.push(tile.settlement)
    layers.structures = 'buildings'
    if (tile.settlement !== 'farmstead' && tile.settlement !== 'hamlet') layers.vegetation = 'none'
  }
  if (tile.infrastructure && supports(ground, tile.infrastructure)) {
    const id = tile.infrastructure, item = itemById.get(id)!
    resolvedIds.push(id)
    if (item.linear) {
      if (crossingIds.has(id) || id === 'tunnel') layers.passable = true
      if (id === 'road' || id === 'highway' || id === 'tunnel' || id === 'bridge' || id === 'viaduct' || id === 'dam') layers.road = 'road'
      if (id === 'railway') layers.surface = 'rough'
      if (id === 'dirt-road' || id === 'footpath') layers.surface = 'firm'
    } else {
      layers.structures = id === 'ruin' ? 'ruins' : id === 'farm' ? 'buildings' : 'industrial'
      layers.vegetation = 'none'
    }
  }
  const manual = tile.overrides
  if (manual?.relief) ground.relief = manual.relief
  if (manual?.layers) Object.assign(layers,manual.layers)
  const built = layers.structures !== 'none'
  layers.cover = built ? 'strong' : layers.vegetation === 'forest' || ground.relief === 'gully' ? 'light' : 'none'
  layers.concealment = layers.vegetation === 'forest' ? 'strong' : built || layers.vegetation === 'sparse' ? 'light' : 'none'
  layers.observation = built || layers.vegetation === 'forest' || ground.relief === 'gully' ? 'restricted'
    : ground.relief === 'ridge' || ground.relief === 'spoil-tip' ? 'extended' : 'normal'
  layers.communications = ground.relief === 'gully' || ground.relief === 'pit' ? 'restricted'
    : ground.relief === 'ridge' || ground.relief === 'spoil-tip' ? 'advantaged' : 'normal'
  // Derived values follow the edited surface unless explicitly pinned themselves.
  if (manual?.layers) Object.assign(layers,manual.layers)
  const top = itemById.get(resolvedIds.at(-1) ?? '')
  const visual = top && !features.has(top.id) ? top.visual : ground.visual
  const label = manual?.label ?? (resolvedIds.length ? resolvedIds.map(id => itemById.get(id)!.label).join(' · ') : ground.label)
  const cell: MapCell = {
    schemaVersion: 2, label, elevationM: manual?.elevationM ?? Math.round(ground.height), layers,
    knowledge: manual?.knowledge ? {...knowledge,...manual.knowledge} : knowledge,
    visual: { col: index % WORKSHOP_COLS, row: Math.floor(index / WORKSHOP_COLS), label, relief: ground.relief,
      features: resolvedIds.map(id => itemById.get(id)!.label), confidence: 'high' },
  }
  if (manual?.composition) cell.composition = {...resolvedComposition(cell),...manual.composition}
  if (manual?.effects) cell.effects = {...resolvedCellEffects(cell),...manual.effects}
  return { cell, label, visual, underlay, color: colors[visual], mark: top?.mark ?? '', linear: top?.linear ?? false,
    blocked: !layers.passable, elevationM: cell.elevationM, infrastructure: tile.infrastructure && resolvedIds.includes(tile.infrastructure) ? tile.infrastructure : undefined,
    settlement: tile.settlement && resolvedIds.includes(tile.settlement) ? tile.settlement : undefined,
    movementPercent: Math.round(100 * cellMovementMultiplier(cell)),
    directProtection: Math.round(100 * (1 - cellDirectDamageMultiplier(cell))),
    artilleryProtection: Math.round(100 * (1 - cellArtilleryDamageMultiplier(cell))),
  }
}

type ResolvedTile = ReturnType<typeof resolveTile>
const cachedTiles = new WeakMap<EditorMap, { tiles: ResolvedTile[]; minimum: number }>()
function resolve(map: EditorMap) {
  let result = cachedTiles.get(map)
  if (!result) {
    const tiles = map.cells.map((_, i) => resolveTile(map, i))
    result = { tiles, minimum: Math.min(...tiles.filter(t => !t.blocked).map(t => t.elevationM)) }
    cachedTiles.set(map, result)
  }
  return result
}

export function tileInfo(map: EditorMap, index: number) {
  const { tiles, minimum } = resolve(map)
  const tile = tiles[index]
  return { ...tile, attackBonus: tile.elevationM - minimum >= HEIGHT_ADVANTAGE_METRES
    ? Math.round(100 * (HEIGHT_ATTACK_MULTIPLIER - 1)) : 0 }
}

export function tileParameters(map:EditorMap,index:number):TileParameters {
  const tile = resolve(map).tiles[index], cell = tile.cell
  return { label:tile.label, elevationM:cell.elevationM, relief:cell.visual!.relief, layers:{...cell.layers},
    effects:resolvedCellEffects(cell), composition:{...resolvedComposition(cell)}, knowledge:{...cell.knowledge} }
}

function workshopEdges(tiles: ResolvedTile[]): MapEdge[] {
  const edges: MapEdge[] = []
  for (let i = 0; i < count; i++) {
    for (const j of around(i)) {
      if (j <= i) continue
      const pair = [tiles[i], tiles[j]]
      const crossing = pair.find(tile => tile.infrastructure && crossingIds.has(tile.infrastructure))
      if (!crossing || pair.some(tile => tile.blocked)) continue
      const overWater = pair.some(tile => ['river', 'pond'].includes(tile.cell.layers.water))
      const overGully = pair.some(tile => tile.cell.visual?.relief === 'gully')
      if (!overWater && !overGully) continue
      edges.push({
        a: { col: i % WORKSHOP_COLS, row: Math.floor(i / WORKSHOP_COLS) },
        b: { col: j % WORKSHOP_COLS, row: Math.floor(j / WORKSHOP_COLS) },
        barrier: overWater ? 'river' : 'ravine', crossing: crossing.infrastructure === 'ford' ? 'ford' : crossing.infrastructure === 'crossing' ? 'crossing' : 'bridge', knowledge: 'briefing',
      })
    }
  }
  return edges
}

/** Convert a reviewed illustration to the same recipe format used by every match.
 * The editor's source sketch remains available for a future variant.
 */
export function materializeWorkshopTerrain(map:EditorMap & {acceptedArt?:{terrain?:ArtworkTerrain}}):EditorMap {
  const {schema,seed,baseId,cells}=map,terrain=map.acceptedArt?.terrain
  const recipe:EditorMap = {schema,seed,baseId,cells}
  if (map.projection === 'orthographic' || terrain?.projection === 'orthographic' || terrain?.source === 'project') {
    recipe.projection = 'orthographic'
  }
  if(!terrain)return recipe
  if(!validArtworkTerrain(terrain))throw new Error('Повреждена сетка сгенерированной карты.')
  if (terrain.source === 'project') {
    // A reviewed photo needs interpretation. A terrain drawn from the recipe
    // already has all original types, including fords, tunnels and railways.
    const editedCells = terrain.edits ? cells.map((tile, index) => {
      const edit = terrain.edits?.[index]
      return edit ? {...tile, overrides: combineOverrides(tile.overrides ?? {}, edit)} : tile
    }) : cells
    return {...recipe, cells: editedCells}
  }
  // Naturalized scenery may move across the sketch's cells. Its observed water,
  // roads, relief and passability must not be overwritten by sketch overrides.
  // Explicit edits made after generation are still applied by artworkTile.
  // Elevations remain the author's approximate height plan, not measurements
  // recovered from the photograph; no new metric heights are inferred here.
  const natural=terrain.landscapeIntent==='natural-terrain-v1'
  return {...recipe,cells:cells.map((tile,index)=>artworkTile(terrain,index,tileInfo(map,index).elevationM,natural?undefined:tile.overrides))}
}

export function toMapDefinition(map: EditorMap, id: MapId, name: string, revision = 3): MapDefinition {
  const { tiles } = resolve(materializeWorkshopTerrain(map))
  return {
    id, revision, name, shortName: name, description: itemById.get(map.baseId)!.label,
    backgroundUrl: '', cols: WORKSHOP_COLS, rows: WORKSHOP_ROWS,
    cells: tiles.map(tile => tile.cell), edges: workshopEdges(tiles), availability: 'training',
  }
}
