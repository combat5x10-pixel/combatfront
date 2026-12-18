/** Cells a side can see (fog of war). Pure engine code without the renderer,
 * so headless consumers (replay frames, the Worker) can use it; render.ts
 * re-exports it unchanged. Moved from render.ts on 18 December 2026. */
import { experimental, concealedSmallGroup } from './terrain-experiment'
import type { FieldForce } from './terrain-experiment'
import { GRID } from './config'
import { getMapDefinition } from '../../maps/catalog'
import type { MapDefinition } from '../../maps/types'
import type { GameState, Outpost, Column, Base, Side } from './game-types'
import { canSideObserveCell } from './update'
import { linksActive } from './fortification'

// ─── Visible cells ────────────────────────────────────────────────────────────

interface VisibilityCacheEntry {
  signature: string
  cells: Set<string>
  map: MapDefinition
  observers: Map<string, { signature: string; cells: Set<string> }>
}

const visibilityCache = new WeakMap<GameState, Partial<Record<Side, VisibilityCacheEntry>>>()

export function calcVisibleCells(state: GameState, side: Side = state.mySide): Set<string> {
  // Only friendly observers and hostile outposts revealing themselves by direct
  // fire affect this side's vision. Enemy movement must not invalidate it.
  // Preserve exact coordinates and every life/readiness/range dependency so
  // same-tick commands and hydrated checkpoints still refresh immediately.
  let signature = state.match.mapId + ':' + state.match.terrainRules + ':'
  const bases = side === 'blue' ? state.blueBases : state.redBases
  for (const base of bases) signature += `b${base.x},${base.y},${base.troops > 0};`
  for (const op of state.outposts) {
    signature += `o${op.side},${op.x},${op.y},${op.troops > 0},${op.range},${op.ready},${experimental(state)&&concealedSmallGroup(state,op)};`
  }
  for (const column of state.columns) {
    if (column.side !== side) continue
    signature += `c${column.x},${column.y},${column.troops > 0},${column.arrived};`
  }
  // Field links: the lit area follows the command network, not every unit.
  const links = linksActive(state)
  if (links) for (const force of [...state.outposts, ...state.columns]) if (force.side === side) signature += `l${force.id},${force.connected};`
  const art = side === 'blue' ? state.blueArt : state.redArt
  signature += `a${art.x},${art.y},${art.hp > 0}`
  let cached = visibilityCache.get(state)
  if (!cached) {
    cached = {}
    visibilityCache.set(state, cached)
  }
  const previous = cached[side]
  const map = getMapDefinition(state.match.mapId)
  if (previous?.signature === signature && previous.map === map) return previous.cells
  const visible = new Set<string>()
  const observers: VisibilityCacheEntry['observers'] = new Map()
  // Keep each stationary observer's exact footprint when another unit moves.
  // Use the canonical rule on a one-observer view, so terrain, diagonal vision,
  // readiness and historical rule versions do not acquire a second definition.
  const empty = { ...state, blueBases: [], redBases: [], outposts: [], columns: [],
    blueArt: { ...state.blueArt, hp: 0 }, redArt: { ...state.redArt, hp: 0 } } as GameState
  const addObserver = (force: FieldForce, kind: 'base' | 'outpost' | 'column' | 'art') => {
    const key = `${kind}:${force.id}`
    const ownSignature = `${state.match.terrainRules}:${force.x}:${force.y}:${'range' in force ? force.range : ''}:${'ready' in force ? force.ready : ''}`
    let entry = previous?.map === map ? previous.observers.get(key) : undefined
    if (!entry || entry.signature !== ownSignature) {
      const view = { ...empty }
      if (kind === 'base') { if (side === 'blue') view.blueBases = [force as Base]; else view.redBases = [force as Base] }
      else if (kind === 'outpost') view.outposts = [force as Outpost]
      else if (kind === 'column') view.columns = [force as Column]
      else if (side === 'blue') view.blueArt = force as GameState['blueArt']
      else view.redArt = force as GameState['redArt']
      const cells = new Set<string>()
      for (let row = 0; row < GRID.rows; row++) for (let col = 0; col < GRID.cols; col++) {
        if (canSideObserveCell(view, side, col, row)) cells.add(`${col},${row}`)
      }
      entry = { signature: ownSignature, cells }
    }
    observers.set(key, entry)
    for (const key of entry.cells) visible.add(key)
  }
  for (const base of bases) if (base.troops > 0) addObserver(base, 'base')
  for (const op of state.outposts) if (op.side === side && op.troops > 0 && (!links || op.connected)) addObserver(op, 'outpost')
  for (const column of state.columns) if (column.side === side && column.troops > 0 && !column.arrived && (!links || column.connected)) addObserver(column, 'column')
  if (art.hp > 0) addObserver(art, 'art')
  // Hostile firing positions may expose themselves beyond normal own vision.
  for (const enemy of state.outposts) {
    if (enemy.side === side || !enemy.ready || enemy.troops <= 0) continue
    const key = `${enemy.x},${enemy.y}`
    if (!visible.has(key) && Number.isInteger(enemy.x) && Number.isInteger(enemy.y)
      && canSideObserveCell(state, side, enemy.x, enemy.y)) visible.add(key)
  }
  cached[side] = { signature, cells: visible, observers, map }
  return visible
}
