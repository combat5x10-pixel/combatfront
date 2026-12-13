import type { GridCell } from '../types'
import { getMapDefinition } from './catalog'
import type {
  CrossingKind,
  MapCell,
  MapEdge,
  MapId,
  StructureKind,
  SurfaceKind,
  TerrainKind,
  VegetationKind,
  MapDefinition,
} from './types'

/** Version 1 remains available for saved matches; no terrain coefficients change in v2. */
export const TERRAIN_RULES_REVISION = 2 as const

/** Compatibility table used by the briefing; runtime resolves independent layers. */
export const TERRAIN_SPEED: Readonly<Record<TerrainKind, number>> = {
  open: 1,
  forest: 0.75,
  ruins: 0.65,
  wetland: 0.55,
}

export const DIRECT_COVER: Readonly<Record<TerrainKind, number>> = {
  open: 1,
  forest: 0.80,
  ruins: 0.70,
  wetland: 1,
}

const SURFACE_SPEED: Readonly<Record<SurfaceKind, number>> = {
  firm: 1,
  soft: 0.82,
  waterlogged: 0.55,
  rough: 0.82,
}

const VEGETATION_SPEED: Readonly<Record<VegetationKind, number>> = {
  none: 1,
  sparse: 0.9,
  forest: 0.75,
}

const STRUCTURE_SPEED: Readonly<Record<StructureKind, number>> = {
  none: 1,
  ruins: 0.65,
  buildings: 0.72,
  industrial: 0.7,
}

/** Base movement effect of occupying a cell, before slope or crossing effects. */
export function getCellMovementMultiplier(mapId: MapId, col: number, row: number): number {
  return cellMovementMultiplier(getMapCell(mapId, col, row))
}

export function cellMovementMultiplier(destination: MapCell): number {
  if (!destination.layers.passable) return 0
  if (destination.effects) return destination.effects.movement
  return destination.layers.road === 'road'
    ? ROAD_SPEED_MULTIPLIER
    : SURFACE_SPEED[destination.layers.surface]
      * VEGETATION_SPEED[destination.layers.vegetation]
      * STRUCTURE_SPEED[destination.layers.structures]
}

export const ROAD_SPEED_MULTIPLIER = 1.25
export const BRIDGE_SPEED_MULTIPLIER = 0.85
export const BRIDGE_EXPOSURE_MULTIPLIER = 1.20
export const FORD_SPEED_MULTIPLIER = 0.45
export const FORD_EXPOSURE_MULTIPLIER = 1.30
export const HEIGHT_ADVANTAGE_METRES = 20
export const HEIGHT_ATTACK_MULTIPLIER = 1.15
export const HEIGHT_OBSERVATION_BONUS = 1

function cellKey(cell: GridCell): string {
  return `${cell.col},${cell.row}`
}

function edgeKey(a: GridCell, b: GridCell): string {
  const first = cellKey(a)
  const second = cellKey(b)
  return first < second ? `${first}|${second}` : `${second}|${first}`
}

const edgeCaches = new WeakMap<MapDefinition, Map<string, MapEdge>>()

function getEdgeCache(map: MapDefinition): Map<string, MapEdge> {
  const cached = edgeCaches.get(map)
  if (cached) return cached
  const next = new Map(map.edges.map(edge => [edgeKey(edge.a, edge.b), edge]))
  edgeCaches.set(map, next)
  return next
}

export function getMapCell(mapId: MapId, col: number, row: number): MapCell {
  return definitionCell(getMapDefinition(mapId), col, row)
}
function definitionCell(map:MapDefinition,col:number,row:number):MapCell {
  const safeCol = Math.max(0, Math.min(map.cols - 1, Math.round(col)))
  const safeRow = Math.max(0, Math.min(map.rows - 1, Math.round(row)))
  return map.cells[safeRow * map.cols + safeCol]
}

/** Compatibility label for summaries. Composite cells keep all of their
 * effects in `layers`; this only selects the most prominent display family. */
export function terrainKindFromLayers(cell: MapCell): TerrainKind {
  if (cell.layers.water === 'wetland' || cell.layers.surface === 'waterlogged') return 'wetland'
  if (cell.layers.structures !== 'none') return 'ruins'
  if (cell.layers.vegetation === 'forest') return 'forest'
  return 'open'
}

export function getMapEdge(mapId: MapId, a: GridCell, b: GridCell): MapEdge | undefined {
  return getEdgeCache(getMapDefinition(mapId)).get(edgeKey(a, b))
}

export interface TraversalInfo {
  passable: boolean
  speedMultiplier: number
  exposureMultiplier: number
  crossing: CrossingKind | null
}

function cardinalTraversal(map: MapDefinition, a: GridCell, b: GridCell): TraversalInfo {
  const edge = getEdgeCache(map).get(edgeKey(a,b))
  if (edge?.barrier && !edge.crossing) {
    return { passable: false, speedMultiplier: 0, exposureMultiplier: 1, crossing: null }
  }

  const destination = definitionCell(map, b.col, b.row)
  if (!destination.layers.passable) {
    return { passable: false, speedMultiplier: 0, exposureMultiplier: 1, crossing: null }
  }
  let speedMultiplier = cellMovementMultiplier(destination)
  let exposureMultiplier = 1
  let crossing: CrossingKind | null = null

  if (edge?.crossing === 'bridge') {
    speedMultiplier = BRIDGE_SPEED_MULTIPLIER
    exposureMultiplier = BRIDGE_EXPOSURE_MULTIPLIER
    crossing = 'bridge'
  } else if (edge?.crossing === 'ford') {
    speedMultiplier = FORD_SPEED_MULTIPLIER
    exposureMultiplier = FORD_EXPOSURE_MULTIPLIER
    crossing = 'ford'
  } else if (edge?.crossing === 'crossing') {
    speedMultiplier = 0.7
    exposureMultiplier = 1.2
    crossing = 'crossing'
  }

  const source = definitionCell(map, a.col, a.row)
  const climb = destination.elevationM - source.elevationM
  if (climb > 0) speedMultiplier *= Math.max(0.65, 1 - climb / 100)

  return { passable: true, speedMultiplier, exposureMultiplier, crossing }
}

export function getTraversalInfo(mapId: MapId, a: GridCell, b: GridCell): TraversalInfo {
  return getTraversalInfoForMap(getMapDefinition(mapId),a,b)
}

/** The same movement rules for authoring diagnostics, without mutating the live map registry. */
export function getTraversalInfoForMap(map:MapDefinition,a:GridCell,b:GridCell):TraversalInfo {
  const dx = b.col - a.col
  const dy = b.row - a.row
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1 || (dx === 0 && dy === 0)) {
    return { passable: false, speedMultiplier: 0, exposureMultiplier: 1, crossing: null }
  }
  if (dx === 0 || dy === 0) return cardinalTraversal(map, a, b)

  // A diagonal may use either orthogonal corner, but it may not jump across
  // a river or cliff when both adjacent cardinal routes are blocked.
  const viaHorizontal = { col: b.col, row: a.row }
  const viaVertical = { col: a.col, row: b.row }
  const routeA = [cardinalTraversal(map, a, viaHorizontal), cardinalTraversal(map, viaHorizontal, b)]
  const routeB = [cardinalTraversal(map, a, viaVertical), cardinalTraversal(map, viaVertical, b)]
  const candidates = [routeA, routeB].filter(route => route.every(step => step.passable))
  if (candidates.length === 0) {
    return { passable: false, speedMultiplier: 0, exposureMultiplier: 1, crossing: null }
  }
  candidates.sort((left, right) => {
    const leftSpeed = Math.min(...left.map(step => step.speedMultiplier))
    const rightSpeed = Math.min(...right.map(step => step.speedMultiplier))
    return rightSpeed - leftSpeed
  })
  const selected = candidates[0]
  return {
    passable: true,
    speedMultiplier: Math.min(...selected.map(step => step.speedMultiplier)),
    exposureMultiplier: Math.max(...selected.map(step => step.exposureMultiplier)),
    crossing: selected.find(step => step.crossing)?.crossing ?? null,
  }
}

/** Live field movement shared by simulation, route previews and terrain briefings.
 * These are the existing terrainRules:1 caps, not newly introduced balance. */
export function getFieldTraversalInfo(mapId: MapId, a: GridCell, b: GridCell, troops = 20, gun = false): TraversalInfo {
  const legal = getTraversalInfo(mapId, a, b)
  if (!legal.passable) return legal
  const from = getMapCell(mapId, a.col, a.row), to = getMapCell(mapId, b.col, b.row)
  if (from.layers.road === 'road' && to.layers.road === 'road') return legal
  let cap = 1
  if (to.layers.surface === 'waterlogged') cap = .35
  else if (to.layers.structures === 'ruins' || (to.composition?.forest ?? (to.layers.vegetation === 'forest' ? 1 : 0)) > .55) cap = .4
  else if (to.visual?.relief === 'gully') cap = .5
  if (cap === 1) return legal
  return { ...legal, speedMultiplier: Math.min(legal.speedMultiplier, cap * (!gun && troops <= 7 ? 1.25 : 1)) }
}

export function getConstructionTimeMultiplier(mapId: MapId, col: number, row: number): number {
  return cellConstructionTimeMultiplier(getMapCell(mapId, col, row))
}

export function cellConstructionTimeMultiplier(cell: MapCell): number {
  if (cell.effects) return cell.effects.construction
  const layers = cell.layers
  const surface = layers.surface === 'waterlogged' ? 1.5 : layers.surface === 'soft' ? 1.15 : 1
  const structures = layers.structures !== 'none' ? 1.15 : 1
  return surface * structures
}

export function getDirectDamageTakenMultiplier(mapId: MapId, col: number, row: number): number {
  return cellDirectDamageMultiplier(getMapCell(mapId, col, row))
}

export function cellDirectDamageMultiplier(cell: MapCell): number {
  if (cell.effects) return cell.effects.directDamage
  const cover = cell.layers.cover
  return cover === 'strong' ? 0.70 : cover === 'light' ? 0.80 : 1
}

export function getArtilleryDamageTakenMultiplier(mapId: MapId, col: number, row: number): number {
  return cellArtilleryDamageMultiplier(getMapCell(mapId, col, row))
}

export function cellArtilleryDamageMultiplier(cell: MapCell): number {
  if (cell.effects) return cell.effects.artilleryDamage
  const layers = cell.layers
  const structures = layers.structures !== 'none' ? 0.75 : 1
  const vegetation = layers.vegetation === 'forest' ? 0.90 : layers.vegetation === 'sparse' ? 0.96 : 1
  return structures * vegetation
}

export function getHeightAttackMultiplier(
  mapId: MapId,
  fromCol: number,
  fromRow: number,
  toCol: number,
  toRow: number,
): number {
  const from = getMapCell(mapId, fromCol, fromRow)
  const to = getMapCell(mapId, toCol, toRow)
  return from.elevationM - to.elevationM >= HEIGHT_ADVANTAGE_METRES
    ? HEIGHT_ATTACK_MULTIPLIER
    : 1
}

export function getObservationRangeBonus(
  mapId: MapId,
  fromCol: number,
  fromRow: number,
  toCol: number,
  toRow: number,
): number {
  const from = getMapCell(mapId, fromCol, fromRow)
  const to = getMapCell(mapId, toCol, toRow)
  const position = from.layers.observation === 'extended'
    ? 1
    : from.layers.observation === 'restricted'
      ? -1
      : 0
  const height = from.elevationM - to.elevationM >= HEIGHT_ADVANTAGE_METRES
    ? HEIGHT_OBSERVATION_BONUS
    : 0
  return position + height
}

/** Radio-network range is modeled separately from optical observation. */
export function getCommunicationRangeModifier(
  mapId: MapId,
  fromCol: number,
  fromRow: number,
  toCol: number,
  toRow: number,
): number {
  const from = getMapCell(mapId, fromCol, fromRow)
  const to = getMapCell(mapId, toCol, toRow)
  const layerDelta = (cell: MapCell): number => (
    cell.layers.communications === 'advantaged'
      ? 1
      : cell.layers.communications === 'restricted'
        ? -1
        : 0
  )
  const height = from.elevationM - to.elevationM >= HEIGHT_ADVANTAGE_METRES ? 1 : 0
  return layerDelta(from) + layerDelta(to) + height
}

function lineCells(from: GridCell, to: GridCell): GridCell[] {
  const cells: GridCell[] = []
  const dx = to.col - from.col
  const dy = to.row - from.row
  const steps = Math.max(Math.abs(dx), Math.abs(dy)) * 2
  if (steps === 0) return [from]
  const seen = new Set<string>()
  for (let index = 0; index <= steps; index++) {
    const t = index / steps
    const cell = {
      col: Math.round(from.col + dx * t),
      row: Math.round(from.row + dy * t),
    }
    const key = cellKey(cell)
    if (!seen.has(key)) {
      seen.add(key)
      cells.push(cell)
    }
  }
  return cells
}

/** Terrain-aware direct line of sight. Artillery arcs do not use this function. */
const sightCaches = new WeakMap<MapDefinition, Map<number, Uint8Array>>()

export function hasLineOfSight(mapId: MapId, from: GridCell, to: GridCell, terrainRules?: 1 | 2): boolean {
  const map = getMapDefinition(mapId)
  const inGrid = (p: GridCell) => Number.isInteger(p.col) && Number.isInteger(p.row)
    && p.col >= 0 && p.col < map.cols && p.row >= 0 && p.row < map.rows
  if (!inGrid(from) || !inGrid(to)) return explainLineOfSight(mapId, from, to, terrainRules).visible
  const size = map.cols * map.rows
  let versions = sightCaches.get(map)
  if (!versions) { versions = new Map(); sightCaches.set(map, versions) }
  const version = terrainRules === 2 ? 2 : 1
  let cache = versions.get(version)
  if (!cache) { cache = new Uint8Array(size * size); versions.set(version, cache) }
  const index = (from.row * map.cols + from.col) * size + to.row * map.cols + to.col
  if (cache[index]) return cache[index] === 2
  const visible = explainLineOfSight(mapId, from, to, terrainRules).visible
  cache[index] = visible ? 2 : 1
  return visible
}

export function cellObstructionHeight(cell: MapCell): number {
  if (cell.effects) return cell.effects.obstructionM
  const vegetation = cell.layers.vegetation === 'forest' ? 12 : cell.layers.vegetation === 'sparse' ? 4 : 0
  return vegetation + (cell.layers.structures !== 'none' ? 7 : 0)
}

export interface LineOfSightEvidence {
  visible: boolean
  blocker?: GridCell & { elevationM: number; obstructionM: number; rayHeightM: number }
}

/** Explain the exact ray test without substituting detection, concealment or damage. */
export function explainLineOfSight(mapId: MapId, from: GridCell, to: GridCell, terrainRules?: 1 | 2): LineOfSightEvidence {
  const cells = lineCells(from, to)
  if (cells.length <= 2) return { visible: true }

  const fromCell = getMapCell(mapId, from.col, from.row)
  const toCell = getMapCell(mapId, to.col, to.row)
  const sourceHeight = fromCell.elevationM + 18
  const targetHeight = toCell.elevationM + 2

  for (let index = 1; index < cells.length - 1; index++) {
    // Rasterized cells are not equidistant on oblique rays. Their geometric
    // projection is required; index interpolation is retained for old matches.
    const dx = to.col - from.col, dy = to.row - from.row
    const progress = terrainRules === 2
      ? Math.max(0, Math.min(1, ((cells[index].col - from.col) * dx + (cells[index].row - from.row) * dy) / (dx * dx + dy * dy)))
      : index / (cells.length - 1)
    const rayHeight = sourceHeight + (targetHeight - sourceHeight) * progress
    const cell = getMapCell(mapId, cells[index].col, cells[index].row)
    const obstruction = cellObstructionHeight(cell)
    if (cell.elevationM + obstruction > rayHeight + 3) return {
      visible: false,
      blocker: { ...cells[index], elevationM: cell.elevationM, obstructionM: obstruction, rayHeightM: rayHeight },
    }
  }
  return { visible: true }
}
