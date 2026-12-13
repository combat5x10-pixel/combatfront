import {reinforcementRemaining,accountReinforcements} from './battle-limits'
import type { Side, GridCell } from '../../types'
import { getMapDefinition } from '../../maps/catalog'
import { getTraversalInfo } from '../../maps/terrain'
import type { MapDefinition } from '../../maps/types'
import type { GameState } from './game-types'
import { CONFIG } from './config'

export interface BaseSupplyMemory {
  revision: 1
  sides: Partial<Record<Side, { at: number; credit: Record<string, number> }>>
}
export interface SupplyChannel {
  id: string
  open: boolean
  /** Enemies controlling the reference route when no available alternative remains.
   * Evidence of route obstruction, not an assertion of individual counterfactual cause. */
  blockedBy: string[]
}
export interface BaseSupplyStatus {
  status: 'normal' | 'restricted' | 'blocked'
  open: number
  total: number
  bases: Array<{ id: string; open: number; total: number; factor: number; blockedBy: string[] }>
  channels: SupplyChannel[]
}
type SupplyGame = GameState & { baseSupply?: BaseSupplyMemory }
const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const
const key = (p: GridCell) => `${p.col},${p.row}`
const basesOf = (g: GameState, side: Side) => side === 'blue' ? g.blueBases : g.redBases
interface SupplyTopology {
  adjacency: number[][]
  paths: Array<{ baseId: string; entry: number; route: number[] }>
}
const topologyCache = new WeakMap<MapDefinition, Map<string, SupplyTopology>>()

export function hasSupplyRules(g: GameState): boolean {
  return (g.match as { logisticsRules?: number }).logisticsRules === 1
}
export function baseSupplyInterval(troops: number): number {
  return troops < 20 ? 4 : troops < 40 ? 6 : 10
}
function supplyEnemies(g: GameState, side: Side) {
  return [...(side === 'blue' ? g.redBases : g.blueBases),
    ...g.outposts.filter(p => p.side !== side), ...g.columns.filter(p => p.side !== side && !p.arrived)]
    .filter(p => p.troops > 0)
}
function reachable(adjacency: number[][], start: number, blocked: ReadonlySet<number>): Int32Array {
  const parent = new Int32Array(adjacency.length).fill(-1)
  if (blocked.has(start)) return parent
  parent[start] = start
  const queue = [start]
  for (let i = 0; i < queue.length; i++) for (const next of adjacency[queue[i]]) {
    if (parent[next] >= 0 || blocked.has(next)) continue
    parent[next] = queue[i]
    queue.push(next)
  }
  return parent
}
function topology(g: GameState, side: Side): SupplyTopology {
  const map = getMapDefinition(g.match.mapId), bases = basesOf(g, side)
  let cache = topologyCache.get(map)
  if (!cache) topologyCache.set(map, cache = new Map())
  const signature = `${side}:${bases.map(b => `${b.id}:${b.x},${b.y}`).join(';')}`
  const previous = cache.get(signature)
  if (previous) return previous
  const rear = side === 'blue' ? map.rows - 1 : 0
  const forward = side === 'blue' ? Math.min(...bases.map(b => b.y)) : Math.max(...bases.map(b => b.y))
  const inside = (col: number, row: number) => col >= 0 && col < map.cols && row >= 0 && row < map.rows
    && (side === 'blue' ? row >= forward : row <= forward)
    && map.cells[row * map.cols + col].layers.passable
  const adjacency = Array.from({ length: map.cols * map.rows }, () => [] as number[])
  for (let row = 0; row < map.rows; row++) for (let col = 0; col < map.cols; col++) {
    if (!inside(col, row)) continue
    for (const [dx, dy] of directions) {
      const next = { col: col + dx, row: row + dy }
      if (inside(next.col, next.row) && getTraversalInfo(g.match.mapId, { col, row }, next).passable)
        adjacency[row * map.cols + col].push(next.row * map.cols + next.col)
    }
  }
  const edge = Array.from({ length: map.cols }, (_, col) => rear * map.cols + col)
    .filter(index => map.cells[index].layers.passable)
  const roadEntries = edge.filter(index => map.cells[index].layers.road === 'road')
  const entries = roadEntries.length ? roadEntries : edge
  const paths: SupplyTopology['paths'] = []
  for (const base of bases) {
    const start = base.y * map.cols + base.x, parent = reachable(adjacency, start, new Set())
    for (const entry of entries) {
      if (parent[entry] < 0) continue
      const route = [entry]
      while (route.at(-1) !== start) route.push(parent[route.at(-1)!])
      paths.push({ baseId: base.id, entry, route })
    }
  }
  const result = { adjacency, paths }
  cache.set(signature, result)
  return result
}

/** A supply road is obstructed by physical ground control, never by a signal,
 * the act of firing, or an artillery projectile. Hidden coordinates stay in the engine. */
export function supplyObstructions(g: GameState, side: Side): Map<string, string[]> {
  const map = getMapDefinition(g.match.mapId), result = new Map<string, string[]>()
  for (const enemy of supplyEnemies(g, side)) {
    const origin = { col: Math.round(enemy.x), row: Math.round(enemy.y) }
    for (const [dx, dy] of [[0, 0] as const, ...directions]) {
      const p = { col: origin.col + dx, row: origin.row + dy }
      if (p.col < 0 || p.col >= map.cols || p.row < 0 || p.row >= map.rows) continue
      if ((dx || dy) && !getTraversalInfo(g.match.mapId, origin, p).passable) continue
      const k = key(p), ids = result.get(k) ?? []
      if (!ids.includes(enemy.id)) ids.push(enemy.id)
      result.set(k, ids)
    }
  }
  return result
}

const statusCache=new WeakMap<GameState,Partial<Record<Side,{map:MapDefinition;signature:string;status:BaseSupplyStatus}>>>()
function copyStatus(s:BaseSupplyStatus):BaseSupplyStatus{
  return {...s,bases:s.bases.map(b=>({...b,blockedBy:[...b.blockedBy]})),channels:s.channels.map(c=>({...c,blockedBy:[...c.blockedBy]}))}
}
export function baseSupplyStatus(g: GameState, side: Side): BaseSupplyStatus {
  const map=getMapDefinition(g.match.mapId)
  // Throughput depends on the occupied cells and identities, not fractional
  // movement within a cell or a living unit's changing troop count. Rebuild
  // immediately on death, arrival, a new obstruction, base/map replacement.
  const signature=JSON.stringify([basesOf(g,side).map(b=>[b.id,b.x,b.y]),supplyEnemies(g,side).map(p=>[p.id,Math.round(p.x),Math.round(p.y)])])
  let cache=statusCache.get(g)
  if(!cache){cache={};statusCache.set(g,cache)}
  const previous=cache[side]
  if(previous?.map===map&&previous.signature===signature)return copyStatus(previous.status)
  const status=calculateSupplyStatus(g,side)
  cache[side]={map,signature,status}
  return copyStatus(status)
}
function calculateSupplyStatus(g: GameState, side: Side): BaseSupplyStatus {
  const map = getMapDefinition(g.match.mapId), graph = topology(g, side)
  const obstructions = supplyObstructions(g, side)
  const blocked = new Set([...obstructions.keys()].map(k => { const [col, row] = k.split(',').map(Number); return row * map.cols + col }))
  const occupied = new Set(supplyEnemies(g, side).map(p => Math.round(p.y) * map.cols + Math.round(p.x)))
  const channels: SupplyChannel[] = []
  const bases = basesOf(g, side).map(base => {
    const terminal = base.y * map.cols + base.x, localBlocked = new Set(blocked)
    // The defended destination is not itself a hostile-controlled route cell
    // merely because an enemy stands beside it. Its actual approaches still are.
    if (!occupied.has(terminal)) localBlocked.delete(terminal)
    const parent = reachable(graph.adjacency, terminal, localBlocked)
    const paths = graph.paths.filter(path => path.baseId === base.id)
    const local = paths.map(path => {
      const open = parent[path.entry] >= 0
      const blockedBy = open ? [] : [...new Set(path.route.filter(index => localBlocked.has(index)).flatMap(index =>
        obstructions.get(`${index % map.cols},${Math.floor(index / map.cols)}`) ?? []))].sort()
      return { id: `${base.id}:${path.entry % map.cols},${Math.floor(path.entry / map.cols)}`, open, blockedBy }
    })
    channels.push(...local)
    const open = local.filter(channel => channel.open).length, total = local.length
    return { id: base.id, open, total, factor: total ? open / total : 0,
      blockedBy: [...new Set(local.flatMap(channel => channel.blockedBy))].sort() }
  })
  const total = channels.length, open = channels.filter(channel => channel.open).length
  return { status: open === 0 ? 'blocked' : open === total ? 'normal' : 'restricted', open, total, bases, channels }
}

/** Shared finite throughput for autonomous battalion replenishment and brigade
 * unloading. Calls at the same simulation timestamp are idempotent. Idle/blocked
 * time never becomes a catch-up burst. Supply remains integer, preserving convoys. */
export function advanceBaseSupply(g: GameState, side: Side, dt: number, available = Infinity): number {
  available=Math.min(available,reinforcementRemaining(g,side))
  const state = g as SupplyGame
  state.baseSupply ??= { revision: 1, sides: {} }
  const previous = state.baseSupply.sides[side]
  const elapsed = Math.max(0, Math.min(.1, Number.isFinite(dt) ? dt : 0, g.time - (previous?.at ?? g.time - Math.max(0, dt))))
  const memory = previous ?? { at: g.time, credit: {} }
  state.baseSupply.sides[side] = memory
  memory.at = Math.max(memory.at, g.time)
  const status = baseSupplyStatus(g, side), supply = new Map(status.bases.map(base => [base.id, base]))
  let delivered = 0
  for (const base of basesOf(g, side)) {
    const factor = supply.get(base.id)?.factor ?? 0
    if (base.troops >= CONFIG.baseTroopsMax || available - delivered < 1 || factor <= 0) {
      memory.credit[base.id] = 0
      base.lastRegen = g.time
      continue
    }
    const credit = Math.min(1, (memory.credit[base.id] ?? 0) + elapsed * factor / baseSupplyInterval(base.troops))
    memory.credit[base.id] = credit
    if (credit + 1e-9 < 1) continue
    base.troops++
    base.lastRegen = g.time
    memory.credit[base.id] = 0
    delivered++
  }
  accountReinforcements(g,side,delivered)
  return delivered
}
