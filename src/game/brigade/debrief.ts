import { getMapCell, getDirectDamageTakenMultiplier } from '../../core/maps/terrain'
import { pointAlongRoute, routeLength, worldDistance } from './world'
import type { Side, PlayerAction, GridCell } from '../../core/types'
import type { GameState, Outpost, Column, Base } from '../../core/mechanics/mechanic1/game-types'
import { armyStrength } from '../../core/mechanics/mechanic1/army-strength'
import { initGameState } from '../../core/mechanics/mechanic1/init'
import { createMatchConfig } from '../../core/match'
import { convoyPoint, type LogisticsArrival } from './logistics'
import { subscribeTroopEvents } from '../../core/mechanics/mechanic1/troop-events'
import { observeTerrainEffects, type TerrainCombatEvidence } from '../../core/mechanics/mechanic1/terrain-events'
import { terrainFacts, type TerrainFact } from '../terrainEvidence'
import { brigadeMapId } from './terrain'
import type { BrigadeState, BrigadeSeat, BrigadeCommand, BrigadeConfig, SectorSignal, BrigadeOrder, OrderKind } from './model'
import type { ServiceReviewSubject } from '../../../shared/service-investigations.mjs'
import { detectBrigadeServiceReviewSubjects } from './service-review-subjects'
import { analyzeObservedOperations, type OperationAnalysis, type OperationEvent, type OperationFrame, type SupplyChannelObservation } from '../operationAnalysis'
import { baseSupplyStatus, hasSupplyRules } from '../../core/mechanics/mechanic1/base-supply'
import type { BrigadeArtilleryEvent } from './artillery'
import type {BotArtilleryDecision} from '../../core/mechanics/mechanic1/bot'
import {mergeBehaviorProvenance,type BehaviorProvenance} from '../academy/provenance'
import {observeCommanderField,type CommanderFieldObservation} from '../academy/field-observation'

const SIDES = ['blue', 'red'] as const
const SIGNAL = ['normal', 'danger', 'critical'] as const
const ORDER_KINDS = ['defend', 'reserve', 'attack', 'retreat'] as const
const q = (n: number) => Math.round(n * 100)
const u = (n: number) => n / 100
const sum = (a: number[]) => a.reduce((n, x) => n + x, 0)
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const ro = (n: number) => `РО-${String(n + 1).padStart(2, '0')}`
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const incomingReserve = (s: BrigadeState, side: Side, sector: number): number => {
  const tasks = (s.transfers ?? []).filter(t => t.side === side && t.kind === 'transfer' && t.target === sector && !t.paused)
  const ids = new Set(tasks.map(t => t.id))
  return tasks.reduce((n, t) => n + t.amount, 0) + s.convoys.filter(c => c.side === side && !c.paused && !ids.has(c.taskId ?? -1)
    && (c.kind === 'reinforce' && c.to === sector || c.kind === 'neighbor' && (c.final ?? c.to) === sector)).reduce((n, c) => n + c.amount, 0)
}

/** Compact integers: side, kind (base/outpost/column), x*100, y*100, troops*100, flags. */
export type BrigadeForceSample = [number, number, number, number, number, number]
/** side, x*100, y*100, hp*100, flags (moving/suppressed/visible). */
export type BrigadeArtillerySample = [number, number, number, number, number]
export interface BrigadeFrame {
  supplyChannels?: SupplyChannelObservation[][]
  seconds: number
  casualties?: number[][]
  convoyInfo?: Record<string,{side:Side;from:number;to:number;eta:number;kind:string}>
  forceIds?: number[][]
  paths?: Record<string,GridCell[]>[]
  projectiles?: GameState['projectiles'][]
  flashes?: GameState['combatFlashes'][]
  damageNumbers?: GameState['damageNumbers'][]
  convoyRoutes?: Record<string,Array<{x:number;y:number}>>
  forces: BrigadeForceSample[][]
  guns: BrigadeArtillerySample[][]
  reserve: number[][]
  /** side, world x*10000, world y*10000, count, paused. */
  convoys: number[][]
  signals: number[][]
  /** Per district: side, kind, from col/row, to col/row, percent, amount, at*100, radius*100, area flag, packed path cells. */
  orders: number[][][]
}
export interface StoredBrigadeFrame extends Omit<BrigadeFrame, 'forces'> {
  packedForces: string[]
  /** Lossless grid routes: each integer is row*10+col; keys remain stable force IDs. */
  pathCells?: Record<string,number[]>[]
}
export type BrigadeEventKind = 'command' | 'signal' | 'arrival' | 'artillery' | 'force' | 'terrain' | 'end' | 'decision'
export interface BrigadeEvent {
  controllerDecision?:BotArtilleryDecision
  terrain?: TerrainCombatEvidence
  entityId?: string
  targetId?: string
  endSeconds?: number
  logisticsSequence?: number
  /** Canonical strategic strike result, retained once per accepted strike. */
  strike?: BrigadeArtilleryEvent
  id: number
  seconds: number
  side?: Side
  sector: number
  kind: BrigadeEventKind
  actor: 'brigade' | 'battalion' | 'system'
  action?: string
  from?: GridCell
  to?: GridCell
  amount?: number
  percent?: number
  label: string
  critical?: boolean
  convoyId?: number
  origin?: number
  targetSector?: number
  eta?: number
}
export interface BrigadeSectorEvidence {
  start: number
  live: number
  casualties: number
  received: number
  commands: number
  artilleryMoves: number
  signal: SectorSignal
  criticalSince: number | null
  criticalSeconds: number
  criticalReserve: number
  criticalIncoming: number
  firstDispatch: number | null
  lastReinforcement: number | null
  lastGunHp: number
  gunLostAt: number | null
  neutralizedBy: 'shell' | 'capture' | null
  /** Exact number of accepted battalion orders since the latest critical signal. */
  criticalCommands: number
  criticalArtilleryMoves: number
  assembly?: { requested: number; actual: number; since: number }
}
export interface BrigadeRecording {
  tacticalExecution?:Record<string,import('../tactics/domain').TacticalMemory>
  commanderFieldObservations?:Partial<Record<Side,Record<number,CommanderFieldObservation>>>
  behaviorProvenance?:Partial<Record<Side,Record<number,BehaviorProvenance|null>>>
  /** Channel snapshots are inherited until a later frame records a change. */
  supplyChannelsVersion?: 1
  troopEventsVersion?: 1
  lastLogisticsArrivalSequence?: number
  operationResults?:Partial<Record<Side,OperationResult[]>>
  revision: 1|2
  archiveId: string
  config: BrigadeConfig
  mapIds: GameState['match']['mapId'][]
  startSeconds: number
  durationSeconds: number
  endReason?: 'exhausted'
  winner: Side | 'draw' | null
  lostSectors: number[]
  frames: StoredBrigadeFrame[]
  events: BrigadeEvent[]
  sectors: Record<Side, BrigadeSectorEvidence[]>
  sequence: number
  sampleInterval: number
  nextSample: number
  nextAudit: number
  droppedCommands: number
  droppedEvents: number
  droppedFrames: number
  reserve: Record<Side, number>
  inTransit: Record<Side, number>
  /** Convoys with a terminal step due in this simulation tick, copied before advancement. */
  entityIds?:Record<string,number>
  entitySequence?:number
  replayBlocks?: string[]
  persistedThrough?: number
  motionVersion?: 2
  pendingArrivals: Array<{ id: number; side: Side; to: number; amount: number; kind: string }>
}
type RecordedState = BrigadeState & { recording?: BrigadeRecording; logisticsArrivals?: LogisticsArrival[] }
const troopRecorders = new WeakMap<GameState, { recording: BrigadeRecording; unsubscribe: () => void }>()
function observeBrigadeTroops(s: RecordedState, r: BrigadeRecording): void {
  for (const [sector, { game }] of s.sectors.entries()) {
    const previous = troopRecorders.get(game)
    if (previous?.recording === r) continue
    previous?.unsubscribe()
    const losses = new Map<string, BrigadeEvent>()
    const terrain = new Map<string, BrigadeEvent>()
    observeTerrainEffects(game, effect => {
      const t = effect.terrain
      const key = JSON.stringify([Math.floor(s.time), effect.sourceId, effect.targetId, effect.from, effect.to, t.kind, t.cover, t.height, t.exposure, t.blocker, t.actualDamage !== undefined])
      const existing = terrain.get(key)
      if (existing?.terrain) {
        existing.endSeconds = s.time; existing.terrain.rawDamage += t.rawDamage; existing.terrain.adjustedDamage += t.adjustedDamage
        if (t.actualDamage !== undefined) existing.terrain.actualDamage = (existing.terrain.actualDamage ?? 0) + t.actualDamage
        return
      }
      push(r, { seconds: s.time, endSeconds: s.time, sector, side: effect.side, kind: 'terrain', actor: 'system', entityId: effect.sourceId, targetId: effect.targetId, from: effect.from, to: effect.to, terrain: { ...t }, label: 'Зафиксирован фактор местности' })
      terrain.set(key, r.events.at(-1)!)
      for (const [oldKey, old] of terrain) if (old.seconds < s.time - 1) terrain.delete(oldKey)
    })
    const unsubscribe = subscribeTroopEvents(game, event => {
      const entities = [...game.blueBases, ...game.redBases, ...game.outposts, ...game.columns]
      const sourceId = event.type === 'loss' ? event.id : event.fromId
      const source = entities.find(p => p.id === sourceId)
      if (!source) return
      const from = { col: Math.round(source.x), row: Math.round(source.y) }
      if (event.type === 'loss') {
        const amount = Math.max(0, event.before - event.after)
        if (!amount) return
        const key = `${sourceId}:${Math.floor(s.time)}`, existing = losses.get(key)
        if (existing) { existing.amount = (existing.amount ?? 0) + amount; existing.endSeconds = s.time; if (event.after <= 0) existing.action = 'lost'; return }
        push(r, { seconds: s.time, endSeconds: s.time, sector, side: source.side, kind: 'force', actor: 'system', action: event.after <= 0 ? 'lost' : 'loss', entityId: sourceId, amount, from, label: `Потери группы ${sourceId}` })
        losses.set(key, r.events.at(-1)!)
        for (const [oldKey, old] of losses) if (old.seconds < s.time - 1) losses.delete(oldKey)
      } else {
        const target = entities.find(p => p.id === event.toId)
        const alias = event.toId === `${event.fromId}:outpost`
        const action = alias ? 'arrival' : target ? 'merge' : 'split'
        push(r, { seconds: s.time, sector, side: source.side, kind: 'force', actor: 'system', action, entityId: event.fromId, targetId: event.toId, amount: event.troops, from,
          ...(alias ? { to: { col: Math.round(source.x), row: Math.round(source.y) } } : target ? { to: { col: Math.round(target.x), row: Math.round(target.y) } } : {}), label: `Передача ${Math.round(event.troops)} ед.: ${event.fromId} → ${event.toId}` })
      }
    })
    troopRecorders.set(game, { recording: r, unsubscribe })
  }
}
function initialEvidence(g: GameState, side: Side): BrigadeSectorEvidence {
  const gun = side === 'blue' ? g.blueArt : g.redArt
  return { start: armyStrength(g, side).total, live: armyStrength(g, side).total,
    casualties: g.stats.casualties[side], received: 0, commands: 0, artilleryMoves: 0,
    signal: 'normal', criticalSince: null, criticalSeconds: 0, criticalReserve: 0, criticalIncoming: 0,
    firstDispatch: null, lastReinforcement: null, lastGunHp: gun.hp, gunLostAt: null,
    neutralizedBy: null, criticalCommands: 0, criticalArtilleryMoves: 0 }
}

export function ensureBrigadeRecording(s: RecordedState): BrigadeRecording {
  if (s.recording) { observeBrigadeTroops(s, s.recording); return s.recording }
  const r: BrigadeRecording = {
    revision: 1, archiveId: `br-${s.config.seed}-${s.config.count}-${Date.now().toString(36)}`, config: clone(s.config), mapIds: s.sectors.map(x => x.game.match.mapId), startSeconds: s.time, durationSeconds: s.time,
    winner: s.winner, lostSectors: [...s.lostSectors], frames: [], events: [], sequence: 0,
    sectors: { blue: s.sectors.map(x => initialEvidence(x.game, 'blue')), red: s.sectors.map(x => initialEvidence(x.game, 'red')) },
    motionVersion:2, sampleInterval: .1, nextSample: s.time, nextAudit: s.time + 20,
    droppedCommands: 0, droppedEvents: 0, droppedFrames: 0,
    reserve: { blue: sum(s.reserve.blue), red: sum(s.reserve.red) }, inTransit: { blue: 0, red: 0 }, pendingArrivals: [],
  }
  s.recording = r
  r.supplyChannelsVersion = 1
  r.troopEventsVersion = 1
  r.lastLogisticsArrivalSequence = Math.max(0, ...(s.logisticsArrivals ?? []).map(e => e.sequence))
  observeBrigadeTroops(s, r)
  storeFrame(r, captureBrigadeFrame(s))
  r.nextSample = s.time + r.sampleInterval
  return r
}

function push(r: BrigadeRecording, event: Omit<BrigadeEvent, 'id'>): void {
  r.events.push({ ...event, id: ++r.sequence, seconds: Math.round(event.seconds * 100) / 100 })
 }
// Full records are stored separately from live network snapshots. Never decimate.
function enforceBudget(_r:BrigadeRecording):void {}

function entityId(s:BrigadeState,index:number,id:string):number {
 const r=s.recording!;r.entityIds??={};const key=`${index}:${id}`
 if(r.entityIds[key]!==undefined)return r.entityIds[key]
 r.entitySequence??=Object.keys(r.entityIds).length
 return r.entityIds[key]=++r.entitySequence
}
export function captureBrigadeFrame(s: BrigadeState): BrigadeFrame {
  return {
    ...(s.sectors.some(sec => hasSupplyRules(sec.game)) ? { supplyChannels: s.sectors.map(sec => SIDES.flatMap(side => baseSupplyStatus(sec.game, side).channels.map(channel => ({ ...channel, side })))) } : {}),
    seconds: Math.round(s.time * 100) / 100,
    casualties:s.sectors.map(sec=>SIDES.map(side=>q(sec.game.stats.casualties[side]))),
    convoyInfo:Object.fromEntries(s.convoys.map(c=>[String(c.id),{side:c.side,from:c.from,to:c.final??c.to,eta:s.time+Math.max(0,c.duration-c.elapsed),kind:c.kind}])),
    forceIds:s.sectors.map(({game:g},index)=>[...g.blueBases,...g.redBases,...g.outposts.filter(p=>p.troops>0),...g.columns.filter(p=>!p.arrived&&p.troops>0)].map(p=>entityId(s,index,p.id))),
    paths:s.sectors.map(({game:g},index)=>Object.fromEntries(g.columns.filter(p=>!p.arrived).map(p=>[String(entityId(s,index,p.id)),p.path.slice(Math.max(0,p.pathIndex-1))]))),
    projectiles:s.sectors.map(({game:g})=>clone(g.projectiles)),
    flashes:s.sectors.map(({game:g})=>clone(g.combatFlashes)),
    damageNumbers:s.sectors.map(({game:g})=>clone(g.damageNumbers)),
    convoyRoutes:Object.fromEntries(s.convoys.map(c=>[String(c.id),c.route??[]])),
    forces: s.sectors.map(({ game: g }) => {
      const result: BrigadeForceSample[] = []
      for (const [kind, entities] of [[0, [...g.blueBases, ...g.redBases]], [1, g.outposts], [2, g.columns.filter(c => !c.arrived)]] as const) {
        for (const p of entities) if (p.troops > 0 || kind === 0) result.push([
          p.side === 'blue' ? 0 : 1, kind, q(p.x), q(p.y), q(p.troops),
          ('ready' in p && p.ready ? 1 : 0) | ('connected' in p && p.connected ? 2 : 0),
        ])
      }
      return result
    }),
    guns: s.sectors.map(({ game: g }) => [g.blueArt, g.redArt].map(gun => [gun.side === 'blue' ? 0 : 1, q(gun.x), q(gun.y), q(gun.hp), Number(gun.moving) | Number(gun.suppressed) * 2 | Number(gun.visible) * 4])),
    reserve: [s.reserve.blue.map(q), s.reserve.red.map(q)],
    convoys: s.convoys.map(c => { const p = convoyPoint(c); return [c.side === 'blue' ? 0 : 1, Math.round(p.x * 10000), Math.round(p.y * 10000), q(c.amount), Number(!!c.paused),c.id] }),
    signals: s.sectors.map(sec => SIDES.map(side => SIGNAL.indexOf(sec.signals?.[side] ?? 'normal'))),
    orders: s.sectors.map(sec => SIDES.flatMap((side, si) => ORDER_KINDS.flatMap((kind, ki) => {
      const o = sec.orders[side][kind]
      return o ? [[si, ki, o.from.col, o.from.row, o.to.col, o.to.row, o.percent, o.amount ?? 0, q(o.at), q(o.radius ?? 1.4), Number(o.shape === 'area'), ...(o.path ?? []).map(p => p.row * 10 + p.col)]] : []
    }))),
  }
}
const channelSnapshots = new WeakMap<BrigadeRecording, { seconds: number; before: string; current: string }>()
function storeFrame(r: BrigadeRecording, f: BrigadeFrame): void {
  const { forces, ...common } = f
  if (r.supplyChannelsVersion === 1 && common.supplyChannels) {
    let previous = channelSnapshots.get(r)
    if (!previous) {
      let current = '', before = ''
      for (let i = r.frames.length - 1; i >= 0; i--) if (r.frames[i].supplyChannels) {
        const value = JSON.stringify(r.frames[i].supplyChannels)
        if (!current) current = value
        if (r.frames[i].seconds < (r.frames.at(-1)?.seconds ?? -1)) { before = value; break }
      }
      previous = { seconds: r.frames.at(-1)?.seconds ?? -1, before, current }
    }
    const current = JSON.stringify(common.supplyChannels), before = previous.seconds === f.seconds ? previous.before : previous.current
    if (current === before) delete common.supplyChannels
    channelSnapshots.set(r, { seconds: f.seconds, before, current })
  }
  // New controller tapes retain every route at every recorded instant, using
  // integer cell addresses instead of thousands of repeated coordinate objects.
  // Legacy tapes and non-grid paths retain their original representation.
  const pathCells=r.config.defenseRules===2&&common.paths?packGridPaths(common.paths):undefined
  if(pathCells){delete common.paths;r.revision=2}
  // Preserve the original object construction on the legacy path; only
  // the compact representation needs an additional property.
  const packed = pathCells
    ? { ...common, pathCells, packedForces: forces.map(packForces) }
    : { ...common, packedForces: forces.map(packForces) }
  if (r.frames.at(-1)?.seconds === f.seconds) r.frames[r.frames.length - 1] = packed
  else r.frames.push(packed)
}

function packGridPaths(paths:NonNullable<BrigadeFrame['paths']>):StoredBrigadeFrame['pathCells'] {
 if(!paths.some(district=>Object.values(district).some(path=>path.length)))return undefined
 if(!paths.every(district=>Object.values(district).every(path=>path.every(p=>p&&Object.keys(p).length===2&&Number.isInteger(p.col)&&p.col>=0&&p.col<10&&Number.isInteger(p.row)&&p.row>=0&&p.row<20))))return undefined
 return paths.map(district=>Object.fromEntries(Object.entries(district).map(([id,path])=>[id,path.map(p=>p.row*10+p.col)])))
}
function unpackGridPaths(paths:NonNullable<StoredBrigadeFrame['pathCells']>):NonNullable<BrigadeFrame['paths']> {
 return paths.map(district=>Object.fromEntries(Object.entries(district).map(([id,path])=>[id,path.map(cell=>({col:cell%10,row:Math.floor(cell/10)}))])))
}

/** Static ground cells need one coordinate byte; moving columns retain 1/100-cell precision. */
function packForces(forces: BrigadeForceSample[]): string {
  const bytes: number[] = []
  for (const p of forces) {
    bytes.push(p[1] | p[0] << 2 | p[5] << 3)
    if (p[1] === 2) bytes.push(p[2] & 255, p[2] >>> 8, p[3] & 255, p[3] >>> 8)
    else bytes.push(Math.round(p[3] / 100) * 10 + Math.round(p[2] / 100))
    let troops = Math.max(0, p[4]) >>> 0
    do { const value = troops & 127; troops >>>= 7; bytes.push(value | (troops ? 128 : 0)) } while (troops)
  }
  let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
export function unpackForces(packed: string): BrigadeForceSample[] {
  const binary = atob(packed), result: BrigadeForceSample[] = []
  let i = 0
  while (i < binary.length) {
    const header = binary.charCodeAt(i++), kind = header & 3
    let x: number, y: number
    if (kind === 2) { x = binary.charCodeAt(i++) | binary.charCodeAt(i++) << 8; y = binary.charCodeAt(i++) | binary.charCodeAt(i++) << 8 }
    else { const cell = binary.charCodeAt(i++); x = cell % 10 * 100; y = Math.floor(cell / 10) * 100 }
    let troops = 0, shift = 0, value: number
    do { value = binary.charCodeAt(i++); troops |= (value & 127) << shift; shift += 7 } while (value & 128 && i < binary.length && shift < 35)
    result.push([(header >>> 2) & 1, kind, x, y, troops >>> 0, header >>> 3])
  }
  return result
}

/** Capture quantities before logistics so a partial unload is recorded exactly once. */
export function beforeBrigadeStep(s: RecordedState): void {
  const r = ensureBrigadeRecording(s)
  r.pendingArrivals = s.convoys.map(c => ({ id: c.id, side: c.side, to: c.to, amount: c.amount, kind: c.kind }))
}

/** Call after the canonical simulation, signals, logistics and terminal outcome were updated. */
export function recordBrigadeStep(s: RecordedState): void {
  const r = ensureBrigadeRecording(s)
  const elapsed = Math.max(0, s.time - r.durationSeconds)
  r.durationSeconds = s.time
  r.tacticalExecution=Object.fromEntries([...Object.values((s as any).commanderBots??{}).flatMap((b:any)=>b.tactics?[[b.tactics.events[0]?.commander,b.tactics]]:[]),...s.sectors.flatMap((sec,i)=>Object.entries((sec as any).bots??{}).flatMap(([side,b]:any)=>b.tactics?[[b.tactics.events[0]?.commander,{...b.tactics,side,sector:i}]]:[]))])
  const actualArrivals: Array<{ sequence?: number; convoyId: number; side: Side; sector: number; amount: number; time: number; kind: string }> = s.config.logisticsRules === 1
    ? (s.logisticsArrivals ?? []).filter(e => e.sequence > (r.lastLogisticsArrivalSequence ?? 0) && (r.lastLogisticsArrivalSequence !== undefined || e.time > r.durationSeconds - elapsed))
    : r.pendingArrivals.filter(previous => !s.convoys.some(c => c.id === previous.id)).map(previous => ({ convoyId: previous.id, side: previous.side, sector: previous.to, amount: previous.amount, time: s.time, kind: previous.kind }))
  for (const arrival of actualArrivals) {
    if (arrival.sequence !== undefined) r.lastLogisticsArrivalSequence = Math.max(r.lastLogisticsArrivalSequence ?? 0, arrival.sequence)
    const previous = { ...arrival, to: arrival.sector, id: arrival.convoyId }
    if (previous.kind !== 'reinforce' && previous.kind !== 'neighbor') continue
    const arrived = previous.amount
    if (arrived <= 1e-7) continue
    const evidence = r.sectors[previous.side][previous.to]
    evidence.received += arrived
    evidence.lastReinforcement = arrival.time
    push(r, { seconds: arrival.time, sector: previous.to, side: previous.side, kind: 'arrival', actor: 'system', amount: arrived, convoyId:previous.id, ...(arrival.sequence !== undefined ? { logisticsSequence: arrival.sequence } : {}),
      label: `Прибыло ${Math.floor(arrived)} ед. ${previous.kind === 'reinforce' ? 'на базы' : 'из соседнего района'}` })
  }
  r.pendingArrivals = []
  for (const side of SIDES) {
    r.reserve[side] = sum(s.reserve[side])
    r.inTransit[side] = s.convoys.filter(c => c.side === side).reduce((n, c) => n + c.amount, 0)
    s.sectors.forEach((sec, index) => {
      const progress=sec.operationProgress?.[side],plan=sec.operations?.[side]
      if(progress&&plan){
        r.operationResults??={};const results=r.operationResults[side]??=[]
        const previous=results.find(p=>p.sector===index),timeline=previous?.timeline??[]
        const last=timeline.at(-1)
        if(!last||last.phase!==progress.phase||s.time-last.seconds>=2&&(last.occupied!==progress.occupied||last.reason!==progress.lastReason)){
          timeline.push({seconds:s.time,phase:progress.phase,occupied:progress.occupied,reason:progress.lastReason});if(timeline.length>40)timeline.splice(1,1)
        }
        const {cells:_,...state}=progress
        const result:OperationResult={...state,sector:index,intent:plan.intent,sourceReportId:plan.sourceReportId??null,timeline}
        if(previous)Object.assign(previous,result);else results.push(result)
      }
      const e = r.sectors[side][index], g = sec.game, gun = side === 'blue' ? g.blueArt : g.redArt
      const signal = sec.signals?.[side] ?? 'normal'
      if (e.signal === 'critical') e.criticalSeconds += elapsed
      if (signal !== e.signal) {
        if (signal === 'critical') {
          e.criticalSince = s.time; e.criticalReserve = r.reserve[side]; e.firstDispatch = null
          e.criticalIncoming = incomingReserve(s, side, index)
          e.criticalCommands = 0; e.criticalArtilleryMoves = 0
        } else e.criticalSince = null
        e.signal = signal
        push(r, { seconds: s.time, side, sector: index, kind: 'signal', actor: 'battalion', action: signal,
          label: signal === 'critical' ? 'Комбат сообщил о критической ситуации' : signal === 'danger' ? 'Комбат сообщил об опасных боях' : 'Сигнал опасности снят' })
      }
      e.live = armyStrength(g, side).total; e.casualties = g.stats.casualties[side]
      if (gun.hp <= 0 && e.lastGunHp > 0) {
        e.gunLostAt = s.time; e.neutralizedBy = gun.neutralizedBy
        push(r, { seconds: s.time, side, sector: index, kind: 'artillery', actor: 'system', action: 'lost',
          label: gun.neutralizedBy === 'capture' ? 'Артиллерия захвачена' : gun.neutralizedBy === 'shell' ? 'Артиллерия уничтожена огнём' : 'Артиллерия потеряна' })
      }
      e.lastGunHp = gun.hp
      const assembly = sec.orders[side].reserve
      if (assembly) {
        const actual = g.outposts.filter(p => p.side === side && Math.hypot(p.x - assembly.to.col, p.y - assembly.to.row) <= (assembly.radius ?? 1.4)).reduce((n, p) => n + p.troops, 0)
        e.assembly = { requested: assembly.amount ?? Math.floor(e.live * assembly.percent / 100), actual, since: assembly.at }
      } else delete e.assembly
    })
  }
  const ended = !!s.winner && !r.winner
  if(s.endReason)r.endReason=s.endReason
  r.winner = s.winner; r.lostSectors = [...s.lostSectors]
  if (ended) push(r, { seconds: s.time, sector: s.lostSectors[0] ?? -1, kind: 'end', actor: 'system', label: s.endReason==='exhausted'?'Ничья: наземные силы обеих сторон исчерпаны':'Бой завершён после потери артиллерии', action: s.winner! })
  if (s.time + 1e-7 >= r.nextSample || ended || r.events.at(-1)?.seconds===Math.round(s.time*100)/100) {
    storeFrame(r, captureBrigadeFrame(s)); r.nextSample = s.time + r.sampleInterval
  }
  if (s.time >= r.nextAudit || ended) { enforceBudget(r); r.nextAudit = s.time + 20 }
}

/** Called after the engine applies a strategic strike; no second damage calculation. */
export function recordBrigadeArtilleryEvent(s: BrigadeState, event: BrigadeArtilleryEvent): void {
  const r = ensureBrigadeRecording(s)
  if (r.events.some(e => e.strike?.id === event.id)) return
  push(r, { seconds: event.seconds, side: event.side, sector: event.sector, kind: 'artillery', actor: 'brigade',
    action: 'brigade-strike', to: event.center, strike: clone(event), amount: event.troopCasualties,
    label: `Бригадная артиллерия: ${event.mode === 'cross' ? 'пять клеток' : 'точный удар'}, потери противника ${Math.round(event.troopCasualties)}` })
  storeFrame(r, captureBrigadeFrame(s))
}

/** Only accepted commands belong here; rejected taps are not tactical decisions. */
export function recordBrigadeCommand(s: RecordedState, seat: BrigadeSeat, c: BrigadeCommand): void {
  const r = ensureBrigadeRecording(s)
  const reinforcementTarget = c.type === 'reinforce' || c.type === 'transfer' || c.type === 'reroute-transfer' && c.kind === 'transfer' || c.type === 'reroute-convoy' && c.kind === 'reinforce' ? c.to : null
  if (reinforcementTarget !== null) {
    const e = r.sectors[seat.side][reinforcementTarget]
    if (e?.criticalSince !== null && e?.firstDispatch === null) e.firstDispatch = s.time
  }
  const sector = 'sector' in c ? c.sector : 'to' in c && typeof c.to === 'number' ? c.to : -1
  const event: Omit<BrigadeEvent, 'id'> = { seconds: s.time, side: seat.side, sector, kind: 'command', actor: seat.sector === -1 ? 'brigade' : 'battalion', action: c.type, label: '' }
  if (c.type === 'order') {
    event.action = c.kind; event.from = c.from; event.to = c.to; event.amount = c.amount; event.percent = c.percent
    event.label = { defend: 'Приказ удерживать рубеж', attack: 'Приказ наступать', retreat: 'Приказ отойти', reserve: `Приказ собрать ${c.amount ?? 0} ед.` }[c.kind]
  } else if (c.type === 'reinforce' || c.type === 'rear') {
    const convoy=s.convoys.at(-1);if(convoy){event.convoyId=convoy.id;event.origin=c.from;event.targetSector=c.to;event.eta=s.time+Math.max(0,convoy.duration-convoy.elapsed)}
    event.amount = c.amount; event.label = `${c.type === 'reinforce' ? 'Резерв направлен на базы' : 'Перемещение по рокаде'}: ${c.amount} ед.`
  } else if (c.type === 'deploy' || c.type === 'fire' || c.type === 'artillery') {
    event.to = c.to; if (c.type === 'deploy') { event.from = c.from; event.percent = c.percent }
    event.label = c.type === 'deploy' ? `Перемещение ${c.percent}% группы` : c.type === 'fire' ? 'Артиллерийский огонь' : 'Смена позиции артиллерии'
    countBattalion(r, sector, seat.side, c.type === 'artillery')
    if (r.sectors[seat.side][sector]?.criticalSince !== null) event.critical = true
  } else if (c.type === 'signal') { event.label = `Сигнал: ${{ normal: 'нормально', danger: 'опасно', critical: 'критично' }[c.level]}` }
  else if (c.type === 'transfer' || c.type === 'withdraw') { event.origin=c.sector;event.targetSector=c.to; event.percent = c.percent; event.amount = c.amount; event.label = c.type === 'transfer' ? `Передача в ${ro(c.to+(9-s.config.count)/2)}` : 'Вывод в резерв бригады' }
  else if (c.type.startsWith('cancel')) event.label = 'Передача остановлена'
  else if (c.type.startsWith('reroute')) event.label = 'Маршрут изменён'
  else if (c.type === 'clear') event.label = 'Приказ отменён'
  else return
  if ('convoyId' in c) event.convoyId = c.convoyId
  push(r, event)
  storeFrame(r,captureBrigadeFrame(s))
}
function countBattalion(r: BrigadeRecording, sector: number, side: Side, gunMove: boolean): void {
  const e = r.sectors[side][sector]; if (!e) return
  e.commands++; if (gunMove) e.artilleryMoves++
  if (e.criticalSince !== null) { e.criticalCommands++; if (gunMove) e.criticalArtilleryMoves++ }
}
const artilleryDecisionHistory=new WeakMap<BrigadeRecording,Map<string,{key:string;seconds:number}>>()
export function recordBattalionBehavior(s:RecordedState,sector:number,side:Side,proof:BehaviorProvenance|undefined):void{
 const r=ensureBrigadeRecording(s);r.behaviorProvenance??={};const map=r.behaviorProvenance[side]??={}
 const previous=map[sector]
 map[sector]=previous===null?(proof?{...proof,mixed:true}:null):mergeBehaviorProvenance(previous,proof)??null
 r.commanderFieldObservations??={};const observations=r.commanderFieldObservations[side]??={}
 observations[sector]=observeCommanderField(s.sectors[sector].game,side,observations[sector])
}
/** Decision traces do not count as accepted orders. Retain changes immediately
 * and unchanged blockers at most every five seconds, so a long contact remains
 * auditable without adding a row at every simulation tick. */
export function recordBattalionArtilleryDecision(s:RecordedState,sector:number,side:Side,decision:BotArtilleryDecision):void{
 const r=ensureBrigadeRecording(s),history=artilleryDecisionHistory.get(r)??new Map();artilleryDecisionHistory.set(r,history)
 const identity=`${sector}:${side}`,key=JSON.stringify([decision.decision,decision.reason,decision.hp,decision.suppressed,decision.moving,Math.ceil(decision.redeploySeconds),decision.target])
 const last=history.get(identity);if(last?.key===key&&s.time-last.seconds<5)return
 history.set(identity,{key,seconds:s.time})
 const reasons:Record<BotArtilleryDecision['reason'],string>={evacuate_exposed:'Выход из обнаруженной позиции: команда перемещения принята',already_moving:'Смена позиции уже выполняется',suppressed:'Орудие подавлено: перемещение недоступно',redeploying:'Орудие разворачивается: перемещение пока недоступно',no_observed_route:'Среди проверенных направлений нет безопасного по наблюдаемому противнику',engine_rejected:'Проверенные команды перемещения отклонены правилами боя',relieve_contact:'Для прикрытия орудия направлена доступная группа',no_available_cover:'Орудие связано контактом; подходящей доступной группы прикрытия не найдено'}
 push(r,{seconds:s.time,side,sector,kind:'decision',actor:'battalion',action:'artillery-decision',label:reasons[decision.reason],controllerDecision:{...decision,seconds:Math.round(s.time*100)/100}})
}
export function recordBattalionActions(s: RecordedState, sector: number, side: Side, actions: PlayerAction[]): void {
  if (!actions.length) return
  const r = ensureBrigadeRecording(s)
  for (const action of actions) {
    const p = action.payload, gunMove = action.type === 'art_move'
    countBattalion(r, sector, side, gunMove)
    const valid = (x: unknown, y: unknown) => typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)
    push(r, { seconds: s.time, side, sector, kind: 'command', actor: 'battalion', action: action.type,
      ...(r.sectors[side][sector].criticalSince !== null ? { critical: true } : {}),
      ...(valid(p.fromX, p.fromY) ? { from: { col: Number(p.fromX), row: Number(p.fromY) } } : {}),
      ...(valid(p.toX, p.toY) ? { to: { col: Number(p.toX), row: Number(p.toY) } } : {}),
      ...(typeof p.percentage === 'number' ? { percent: p.percentage } : {}),
      label: p.reason==='rear_interception' ? 'Перехват наблюдаемого прорыва в тыл' : p.reason==='rear_screen' ? 'Развёртывание прикрытия фланга и тыла' : gunMove ? 'Смена позиции артиллерии' : action.type === 'artillery' ? 'Артиллерийский огонь' : action.type === 'deploy' ? `Перемещение ${Math.round(Number(p.percentage ?? 100))}% группы` : 'Усиление позиции' })
  }
}

export interface BrigadeInsight {
  id: string
  seconds: number
  sector: number
  role: 'brigade' | 'battalion' | 'outcome'
  title: string
  observation: string
  recommendation?: string
  severity: 'critical' | 'warning' | 'info'
  eventIds?:number[]
  evidence?:string[]
}
/** An explanation is distinct from the terminal condition and from a legal judgment. */
export interface BrigadeCausalHypothesis {
 id: string
 status: 'supported' | 'contradicted' | 'insufficient'
 kind: 'concentrated-maneuver' | 'reserve-timing' | 'reserve-arrival' | 'exchange'
 side: Side
 favorable: boolean | null
 claim: string
 mechanism: string
 sector: number
 start: number
 end: number
 eventIds: number[]
 forceIds: number[]
 evidence: string[]
 counterEvidence: string[]
 missing: string[]
 /** Only explanations linked to the decisive district can lead a finished report. */
 outcomeLinked: boolean
 relevance: number
}
export interface BrigadeInvestigation {
 revision: 1
 mainFactorId: string | null
 hypotheses: BrigadeCausalHypothesis[]
 gaps: string[]
}

/** Use observed identity and geometry, never assign whole-field losses to a group. */
export function investigateBrigadeBattle(r: BrigadeRecording, side: Side): BrigadeInvestigation {
 const hypotheses: BrigadeCausalHypothesis[] = [], gaps: string[] = []
 const frames: BrigadeFrame[] = []
 let next = r.startSeconds
 for (const frame of r.frames) if (frame.seconds >= next || frame === r.frames.at(-1)) {
  frames.push(decodeFrame(frame)); next = frame.seconds + 2
 }
 const area = (sector: number) => ro(sector + (9 - r.config.count) / 2)
 const cell = (p: BrigadeForceSample) => `${String.fromCharCode(65 + Math.round(p[2] / 100))}${Math.round(p[3] / 100) + 1}`
 const at = (seconds: number) => { let answer = frames[0]; for (const frame of frames) { if (frame.seconds > seconds) break; answer = frame } return answer }
 if (r.startSeconds > .1) gaps.push(`Начало подготовки до ${clock(r.startSeconds)} отсутствует.`)
 if (r.droppedCommands || r.droppedEvents || r.droppedFrames) gaps.push('В записи есть сокращённые события или кадры; отсутствие приказа не доказывает бездействие.')
 if (!frames.some(f => f.forceIds)) gaps.push('Нет устойчивых идентификаторов групп: их действия нельзя надёжно связать между кадрами.')
 if (frames.length < 2) gaps.push('Недостаточно кадров для сопоставления действий с последствиями.')
 type TrackPoint = { frame: BrigadeFrame; force: BrigadeForceSample; index: number }
 for (let sector = 0; sector < r.config.count; sector++) {
  const events = r.events.filter(e => e.sector === sector || e.targetSector === sector)
  const decisive = r.lostSectors.includes(sector)
  for (const attacking of SIDES) {
   const ai = attacking === 'blue' ? 0 : 1, di = 1 - ai, defending = SIDES[di], forward = attacking === 'blue' ? -1 : 1
   const lost = r.sectors[defending][sector], outcomeLinked = decisive && lost.gunLostAt !== null
   const end = lost.gunLostAt ?? r.durationSeconds
   const tracks = new Map<number, TrackPoint[][]>()
   frames.forEach((frame, index) => {
    if (frame.seconds > end) return
    for (let j = 0; j < (frame.forces[sector]?.length ?? 0); j++) {
     const force = frame.forces[sector][j], id = frame.forceIds?.[sector]?.[j]
     if (force[0] !== ai || force[1] === 0 || force[4] <= 0 || id === undefined) continue
     const segments = tracks.get(id) ?? [], previous = segments.at(-1)
     if (previous?.at(-1)?.index === index - 1) previous.push({ frame, force, index })
     else segments.push([{ frame, force, index }])
     tracks.set(id, segments)
    }
   })
   const bestByGroup = new Map<number, BrigadeCausalHypothesis>()
   for (const [id, segments] of tracks) for (const track of segments) {
    if (track.length < 3) continue
    // Every candidate needs an observed concentration before progress, not merely a large final stack.
    for (let begin = 0; begin < track.length - 2; begin++) {
     const first = track[begin], p = first.force
     const field = (first.frame.forces[sector] ?? []).filter(q => q[0] === ai && q[1] !== 0).reduce((n, q) => n + q[4], 0)
     if (p[4] < 5000 || p[4] < field * .3) continue
     const later = track.slice(begin + 1)
     const last = later.reduce((a, b) => forward * b.force[3] > forward * a.force[3] ? b : a, first)
     const advance = forward * (last.force[3] - p[3]) / 100
     const defenders = (first.frame.forces[sector] ?? []).filter(q => q[0] === di && q[4] > 0 && Math.abs(q[2] - p[2]) <= 150 && forward * (q[3] - p[3]) >= 0 && forward * (q[3] - p[3]) <= 500)
     if (!defenders.length || advance < 3 || last.frame.seconds - first.frame.seconds < 2) continue
     // Reject tracks that detour away from the measured corridor: they require a different hypothesis.
     const path = track.slice(begin, track.indexOf(last) + 1)
     if (path.some(point => Math.abs(point.force[2] - p[2]) > 150)) continue
     const guards = defenders.reduce((n, q) => n + q[4], 0) / 100
     const ownLocal = (first.frame.forces[sector] ?? []).filter(q => q[0] === ai && q[1] !== 0 && Math.max(Math.abs(q[2] - p[2]), Math.abs(q[3] - p[3])) <= 150).reduce((n, q) => n + q[4], 0) / 100
     const frontier = Math.max(...defenders.map(q => forward * q[3]))
     if (forward * last.force[3] < frontier + 100 || ownLocal < guards * 1.5 || last.force[4] < p[4] * .25) continue
     const maxGap = Math.max(...path.slice(1).map((point, i) => point.frame.seconds - path[i].frame.seconds))
     const gun = last.frame.guns[sector]?.find(g => g[0] === di)
     const reachedRear = !!gun && forward * (last.force[3] - gun[2]) >= -400
     const linked = outcomeLinked && lost.neutralizedBy === 'capture' && reachedRear
     const commands = events.filter(e => e.kind === 'command' && e.side === attacking && e.from && e.to && ['deploy', 'attack'].includes(e.action ?? '') && e.seconds >= first.frame.seconds - 15 && e.seconds <= last.frame.seconds && Math.abs(e.from.col * 100 - p[2]) <= 150 && Math.abs(e.from.row * 100 - p[3]) <= 200 && forward * (e.to.row - e.from.row) > 0)
     const possessive = attacking === side ? 'нашей' : 'вражеской'
     const missing = [
      'Вклад группы в общие потери и результат без этого манёвра отдельно не измерены.',
      ...(!commands.length ? ['Приказ, создавший эту группу, не связан с ней в журнале; намерение командира не установлено.'] : []),
      ...(maxGap > 5 ? ['Редкие кадры не подтверждают непрерывность движения через обороняемый участок.'] : []),
      ...(!linked ? ['Связь продвижения с окончательным исходом не подтверждена непрерывной записью до тыла решающего района.'] : []),
     ]
     const hypothesis: BrigadeCausalHypothesis = {
      id: `maneuver-${sector}-${attacking}-${id}`, kind: 'concentrated-maneuver', side: attacking, favorable: attacking === side, status: maxGap <= 5 ? 'supported' : 'insufficient',
      claim: `Сосредоточение и продвижение ${possessive} ударной группы в ${area(sector)}`,
      mechanism: `Группа ${Math.round(p[4] / 100)} ед. составляла ${Math.round(p[4] / field * 100)}% полевых сил своей стороны. Перед продвижением на её направлении было ${Math.round(ownLocal)} своих против ${Math.round(guards)} защитников. С ${clock(first.frame.seconds)} до ${clock(last.frame.seconds)} та же группа продвинулась на ${advance.toFixed(1)} клетки — от ${cell(p)} к ${cell(last.force)}, за расположение записанных защитников, сохранив ${Math.round(last.force[4] / 100)} ед.${linked ? ' Это создало присутствие в тылу района, где затем решился бой.' : ''}`,
      sector, start: first.frame.seconds, end: last.frame.seconds, forceIds: [id], eventIds: commands.map(e => e.id),
      evidence: [`Устойчивая группа №${id}: ${path.length} последовательных кадров ${clock(first.frame.seconds)}–${clock(last.frame.seconds)}.`, `Сравнение до движения: свои в 1,5 клетки от группы; защитники в коридоре ±1,5 клетки и до 5 клеток впереди. Это геометрическая численность, не расчёт огневой мощи.`, ...commands.slice(0, 3).map(e => `Приказ №${e.id}, ${clock(e.seconds)}: ${e.label}.`)],
      counterEvidence: [], missing, outcomeLinked: linked, relevance: (linked ? 200 : 70) + Math.min(50, p[4] / 1000) + Math.min(30, advance * 3),
     }
     const best = bestByGroup.get(id)
     if (!best || hypothesis.relevance > best.relevance || hypothesis.relevance === best.relevance && hypothesis.start < best.start) bestByGroup.set(id, hypothesis)
     break
    }
   }
   hypotheses.push(...bestByGroup.values())
   // Dispatch time is a decision; ETA and actual arrival are distinct evidence.
   if (outcomeLinked) {
    const lossAt = lost.gunLostAt!
    const dispatches = events.filter(e => e.side === defending && e.kind === 'command' && ['reinforce', 'transfer'].includes(e.action ?? '') && (e.targetSector ?? e.sector) === sector && e.seconds < lossAt && e.eta !== undefined)
    const late = dispatches.filter(e => e.eta! > lossAt).at(-1)
    if (late) {
     const arrival = events.find(e => e.kind === 'arrival' && e.side === defending && e.convoyId !== undefined && e.convoyId === late.convoyId && e.seconds <= lossAt)
     const finalFrame = frames.at(-1)
     const routeChanged = r.events.some(e => e.side === defending && e.kind === 'command' && /^(cancel|reroute)-/.test(e.action ?? '') && e.seconds > late.seconds && e.seconds <= lossAt && (e.convoyId === undefined || e.convoyId === late.convoyId))
     const complete = !r.droppedEvents && !!finalFrame && finalFrame.seconds >= lossAt && late.convoyId !== undefined && !routeChanged
     const status = arrival ? 'contradicted' : complete ? 'supported' : 'insufficient'
     hypotheses.push({
      id: `reserve-timing-${sector}-${late.id}`, kind: 'reserve-timing', side: defending, favorable: status === 'supported' ? defending !== side : null, status,
      claim: `Подкрепление ${defending === side ? 'нашей' : 'вражеской'} стороны не успевало к решающему эпизоду в ${area(sector)}`,
      mechanism: `Приказ в ${clock(late.seconds)} отправил ${Math.round(late.amount ?? 0)} ед. с расчётным прибытием ${clock(late.eta!)}. До потери района в ${clock(lossAt)} оставалось ${Math.round(lossAt - late.seconds)} с, а маршрут требовал ${Math.round(late.eta! - late.seconds)} с.${arrival ? ` Фактически эта группа всё же прибыла в ${clock(arrival.seconds)}: версия о запоздании опровергнута.` : complete ? ' По полному журналу эта группа до потери района не прибыла.' : 'Фактическое прибытие либо изменение этого маршрута по доступной записи не установлено.'}`,
      sector, start: late.seconds, end: lossAt, eventIds: [late.id, ...(arrival ? [arrival.id] : [])], forceIds: [],
      evidence: [`Приказ №${late.id}; конвой ${late.convoyId ?? 'не связан'}; расчётный срок ${clock(late.eta!)}.`],
      counterEvidence: arrival ? [`Фактическое прибытие №${arrival.id} раньше потери района.`] : [],
      missing: ['Запись не доказывает, что более ранняя отправка предотвратила бы поражение; нужна проверка альтернативы.', ...(!complete ? ['Полнота журнала, связь с конвоем либо сохранение первоначального маршрута не подтверждены.'] : [])], outcomeLinked: status === 'supported', relevance: 155,
     })
    }
   }
  }
  const arrivals = events.filter(e => e.kind === 'arrival' && (e.amount ?? 0) >= 50).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0))
  if (arrivals[0]) {
   const arrival = arrivals[0], before = at(arrival.seconds - 2), after = at(arrival.seconds + 10)
   hypotheses.push({ id: `reserve-arrival-${arrival.id}`, kind: 'reserve-arrival', side: arrival.side ?? side, favorable: null, status: 'insufficient',
    claim: `Прибытие резерва создало решающее преимущество в ${area(sector)}`,
    mechanism: `В ${clock(arrival.seconds)} прибыло ${Math.round(arrival.amount ?? 0)} ед. ${arrival.side === side ? 'нашей' : 'вражеской'} стороны. Прибытие увеличило доступные силы, но само по себе не подтверждает их участие в решающем манёвре.`,
    sector, start: before?.seconds ?? arrival.seconds, end: after?.seconds ?? arrival.seconds, eventIds: [arrival.id], forceIds: [],
    evidence: [`Прибытие №${arrival.id}.`], counterEvidence: [], missing: ['Не установлена непрерывная связь прибывшего конвоя с конкретными группами на поле и их действиями.'], outcomeLinked: false, relevance: 40,
   })
  }
 }
 hypotheses.sort((a, b) => b.relevance - a.relevance || a.start - b.start)
 const main = hypotheses.find(h => h.status === 'supported' && h.outcomeLinked)
 return { revision: 1, mainFactorId: main?.id ?? null, hypotheses: hypotheses.slice(0, 24), gaps }
}

function causalTurningPoints(investigation: BrigadeInvestigation): BrigadeTurningPoint[] {
 return investigation.hypotheses.filter(h => h.status === 'supported').map(h => ({
  id: h.id, sector: h.sector, seconds: h.start, weight: (h.outcomeLinked ? 300 : 190) + h.relevance,
  situation: h.evidence[0] ?? '', decision: h.claim, consequence: h.mechanism,
  significance: h.outcomeLinked ? `Подтверждённый фактор: ${h.claim.charAt(0).toLowerCase() + h.claim.slice(1)}.` : `Подтверждённый эпизод: ${h.claim.charAt(0).toLowerCase() + h.claim.slice(1)}. Связь с исходом остаётся открытой.`,
  brigadeAction: h.kind === 'reserve-timing' ? 'При планировании подкрепления сравнивать время маршрута со временем развития наблюдаемой угрозы; сам запас в тылу не заменяет своевременного прибытия.' : 'Проверять местное сосредоточение до начала манёвра и доступность поддержки остальных районов. Повторять при сопоставимом сопротивлении, а не только на той же клетке.',
  battalionAction: h.kind === 'reserve-timing' ? 'Планировать прикрытие до фактического прибытия помощи; наличие принятого приказа ещё не означает наличие подкрепления на поле.' : 'Сохранять достаточно сил для продолжения движения за преодолённым рубежом. Название команды выхода из контакта само по себе не делает движение отходом.',
  evidence: [...h.evidence, ...h.counterEvidence.map(e => `Противоречие: ${e}`), ...h.missing.map(e => `Граница вывода: ${e}`)],
 }))
}

export interface BrigadeTurningPoint {
 id:string;sector:number;seconds:number;weight:number;situation:string;decision:string;consequence:string;significance:string;brigadeAction:string;battalionAction:string;evidence:string[]
}
/** Comparisons use casualty counters and recorded orders, never inferred losses from troop movement. */
export function brigadeTurningPoints(r:BrigadeRecording,side:Side,investigation=investigateBrigadeBattle(r,side)):BrigadeTurningPoint[]{
 const result:BrigadeTurningPoint[]=causalTurningPoints(investigation),si=side==='blue'?0:1,ei=1-si,enemy=side==='blue'?'red':'blue'
 const frames:BrigadeFrame[]=[];let next=r.startSeconds
 for(const f of r.frames)if(f.seconds>=next||f===r.frames.at(-1)){frames.push(decodeFrame(f));next=f.seconds+2}
 if(frames.length<2)return []
 const at=(t:number)=>{let f=frames[0];for(const v of frames){if(v.seconds>t)break;f=v}return f}
 const strength=(f:BrigadeFrame,i:number,s:number)=>Math.round((f.forces[i]??[]).filter(p=>p[0]===s).reduce((n,p)=>n+p[4]/100,0))
 const loss=(a:BrigadeFrame,b:BrigadeFrame,i:number,s:number)=>a.casualties?.[i]?.[s]!==undefined&&b.casualties?.[i]?.[s]!==undefined?Math.max(0,Math.round((b.casualties[i][s]-a.casualties[i][s])/100)):null
 const area=(i:number)=>`РО-${String(i+1+(9-r.config.count)/2).padStart(2,'0')}`
 for(let i=0;i<r.config.count;i++){
  const events=r.events.filter(e=>e.sector===i),decisive=r.lostSectors.includes(i)
  let burst:{a:BrigadeFrame;b:BrigadeFrame;ours:number;theirs:number;weight:number}|null=null
  for(const b of frames){const a=at(b.seconds-20);if(b.seconds-a.seconds<8)continue;const ours=loss(a,b,i,si),theirs=loss(a,b,i,ei);if(ours===null||theirs===null||Math.max(ours,theirs)<15)continue;const weight=Math.max(ours,theirs)+Math.abs(ours-theirs)*.5;if(!burst||weight>burst.weight)burst={a,b,ours,theirs,weight}}
  if(burst){
   const {a,b,ours,theirs}=burst,winning=theirs>ours,commands=events.filter(e=>e.side===side&&e.actor==='brigade'&&e.kind==='command'&&e.seconds<=b.seconds&&e.seconds>=a.seconds-15)
   const latest=commands.at(-1),order=a.orders[i]?.find(o=>o[0]===si&&o[1]===2),stance=order?'Действовала жёлтая задача на атаку':a.orders[i]?.some(o=>o[0]===si&&o[1]===0)?'Действовал красный предел обороны':'Оборона и манёвр оставались на усмотрение комбата'
   const posts=(a.forces[i]??[]).filter(p=>p[0]===si&&p[1]===1&&(p[5]&1)),open=posts.filter(p=>getDirectDamageTakenMultiplier(r.mapIds[i],Math.round(p[2]/100),Math.round(p[3]/100))>=.9),openTroops=Math.round(open.reduce((n,p)=>n+p[4]/100,0))
   result.push({id:`exchange-${i}`,sector:i,seconds:a.seconds,weight:65+(decisive?55:0)+Math.min(60,burst.weight/4),situation:`${area(i)}, ${clock(a.seconds)}: наши ${strength(a,i,si)}, противник ${strength(a,i,ei)}; в открытых готовых позициях наших ${openTroops} ед.`,decision:latest?`Последний приказ комбрига в этом окне: ${clock(latest.seconds)} — ${latest.label}. ${stance}.`:`${stance}. Нового приказа комбрига за ${clock(Math.max(r.startSeconds,a.seconds-15))}–${clock(b.seconds)} в журнале нет.`,consequence:`За ${Math.round(b.seconds-a.seconds)} с наши боевые потери составили ${ours}, противника — ${theirs}. В районе осталось ${strength(b,i,si)} наших против ${strength(b,i,ei)}. Переброски не посчитаны потерями.`,significance:winning?`На отрезке наблюдения в ${area(i)} силы противника уменьшились на ${theirs} ед. при цене ${ours} своих. ${decisive?'Это происходило в районе, где решился исход.':'Успех этого участка не равен устойчивости всего фронта.'}`:`В наиболее затратном эпизоде ${area(i)} потерял ${ours} наших ед. за ${Math.round(b.seconds-a.seconds)} с. ${ours>theirs*1.3?'Такой обмен уменьшал способность удерживать район быстрее, чем ослаблял врага.':'Одного соотношения потерь недостаточно, чтобы назвать действие ошибкой.'}`,brigadeAction:winning?`Закреплять полученный перевес в ${area(i)}, одновременно сохраняя резерв на остальных угрожаемых участках.`:`При росте потерь в ${area(i)} сначала проверить достижимость цели и время поддержки; не повторять ту же атаку без нового условия успеха.`,battalionAction:openTroops>20?`Для ${openTroops} ед. в открытых позициях подготовить соседние укрытия и пути частичного отхода; сравнить обмен после перемещения.`:'Сохранить связность соседних групп, прикрыть фланг ударной группы и держать путь возвращения к базе.',evidence:[`Боевые потери по счётчикам: ${ours}:${theirs}`,`Кадры ${clock(a.seconds)} и ${clock(b.seconds)}`,`Приказы комбрига в окне: ${commands.length}`]})
  }
  const lostSide=r.sectors[side][i].gunLostAt!==null?side:r.sectors[enemy][i].gunLostAt!==null?enemy:null
  if(lostSide){
   const losing=lostSide==='blue'?0:1,attacking=1-losing,e=r.sectors[lostSide][i],end=e.gunLostAt!,ownLoss=lostSide===side
   const relevant=frames.filter(f=>f.seconds<=end&&f.seconds>=Math.max(r.startSeconds,end-45))
   const first=relevant.find(f=>{const gun=f.guns[i]?.[losing];return gun&&(gun[3]<900||(f.forces[i]??[]).some(p=>p[0]===attacking&&Math.max(Math.abs(p[2]-gun[1]),Math.abs(p[3]-gun[2]))<=400))})??at(end)
   const before=at(first.seconds-15),after=at(end),gun=first.guns[i]?.[losing]
   const nearby=(f:BrigadeFrame,s:number)=>Math.round((f.forces[i]??[]).filter(p=>p[0]===s&&gun&&Math.max(Math.abs(p[2]-gun[1]),Math.abs(p[3]-gun[2]))<=400).reduce((n,p)=>n+p[4]/100,0))
   const guards=nearby(first,losing),raiders=nearby(first,attacking),priorGuard=nearby(before,losing)
   const sent=r.events.filter(v=>v.side===lostSide&&v.kind==='command'&&['reinforce','transfer'].includes(v.action??'')&&(v.targetSector??v.sector)===i&&v.seconds<=end&&v.seconds>=first.seconds-35)
   const late=sent.find(v=>v.eta!==undefined&&v.eta>end&&!events.some(a=>a.kind==='arrival'&&a.convoyId!==undefined&&a.convoyId===v.convoyId&&a.seconds<=end))
   const arrivals=events.filter(v=>v.side===lostSide&&v.kind==='arrival'&&v.seconds>=first.seconds&&v.seconds<=end),arrived=Math.round(arrivals.reduce((n,v)=>n+(v.amount??0),0))
   const reserve=Math.round((first.reserve[losing]??[]).reduce((n,v)=>n+v/100,0)),ownCommand=events.filter(v=>v.side===lostSide&&v.actor==='brigade'&&v.kind==='command'&&v.seconds<=first.seconds&&v.seconds>=before.seconds).at(-1)
   const timing=late?`Отправленное в ${clock(late.seconds)} подкрепление имело расчётное прибытие ${clock(late.eta!)} — на ${Math.round(late.eta!-end)} с позже потери орудия; его фактического прибытия до потери в записи нет.`:`С ${clock(first.seconds)} до потери орудия в район прибыло ${arrived} ед.; в тылу в начале эпизода оставалось ${reserve}.`
   const cause=e.neutralizedBy==='capture'?`${ownLoss?'Наше':'Вражеское'} прикрытие тыла в ${area(i)} не остановило наземную группу: на ${clock(first.seconds)} у орудия было ${guards} защитников против ${raiders} наступающих.`:e.neutralizedBy==='shell'?`${area(i)} решился огневым поражением: с ${clock(first.seconds)} артиллерия теряла прочность под огнём. Наземный прорыв не является установленной причиной этого исхода.`:`В ${area(i)} механизм потери орудия не записан; точную причину установить нельзя.`
   result.push({id:`chain-${i}`,sector:i,seconds:Math.max(r.startSeconds,first.seconds-5),weight:250,situation:`${area(i)}, ${clock(before.seconds)} → ${clock(first.seconds)}: прикрытие в четырёх клетках от ${ownLoss?'нашего':'вражеского'} орудия ${priorGuard} → ${guards}; наступающих к концу окна ${raiders}.`,decision:ownCommand?`${clock(ownCommand.seconds)}: ${ownLoss?'наш':'вражеский'} комбриг — ${ownCommand.label}. Приказ предшествует изменению обстановки; это не доказывает, что он был единственной причиной.`:`В журнале нет нового приказа ${ownLoss?'нашего':'вражеского'} комбрига этому району за ${clock(before.seconds)}–${clock(first.seconds)}. Локальные действия комбата учтены в изменении позиций.`,consequence:`${timing} ${e.neutralizedBy==='capture'?`Наступающие дошли до контакта с артиллерией и завершили захват в ${clock(end)}.`:`Потеря орудия зарегистрирована в ${clock(end)}.`}`,significance:cause,brigadeAction:late?`Для такого же маршрута решение нужно было принять не позднее ${clock(Math.max(r.startSeconds,end-(late.eta!-late.seconds)))} лишь чтобы успеть к моменту потери; развёртывание потребует дополнительного времени. Лучше заранее приблизить резерв к ${area(i)}.`:ownLoss?`Планировать усиление ${area(i)} по времени подхода и местному соотношению, а не по общему запасу ${reserve} ед. в тылу.`:`Повторять сосредоточение на направлении ${area(i)} только после проверки, что его цена не оголяет соседей.`,battalionAction:e.neutralizedBy==='shell'?'После обнаруженного попадания использовать доступную смену позиции и сохранять наблюдение за целями; проверить, какая команда или контакт ограничивали манёвр.':ownLoss?`Сохранять отдельную группу прикрытия подступов к орудию и после отражения первой волны; здесь численность на подступах составляла ${guards} против ${raiders}.`:`Закрепить проход к тылу противника и прикрыть фланги группы прорыва. В следующем бою проверить, сохраняется ли преимущество при более глубокой обороне врага.`,evidence:[`Кадры ${clock(before.seconds)}, ${clock(first.seconds)}, ${clock(after.seconds)}`,`Радиус сравнения: четыре клетки от записанной позиции орудия`,`Механизм: ${e.neutralizedBy??'неизвестен'}`,`Запись не устанавливает, когда игрок заметил скрытого противника.`]})
  }
  for(const a of events.filter(v=>v.kind==='arrival'&&(v.amount??0)>=50)){
   const before=at(a.seconds-2),after=at(Math.min(r.durationSeconds,a.seconds+20)),ours0=strength(before,i,si),foes0=strength(before,i,ei),ours1=strength(after,i,si),foes1=strength(after,i,ei),own=a.side===side
   if(after.seconds-before.seconds<3)continue
   result.push({id:`concentration-${a.id}`,sector:i,seconds:before.seconds,weight:70+(decisive?65:0)+Math.min(40,(a.amount??0)/5),situation:`${area(i)} перед вводом: ${ours0} наших против ${foes0} вражеских.`,decision:`${clock(a.seconds)}: ${own?'наш':'вражеский'} резерв ${Math.round(a.amount??0)} ед. прибыл в район.`,consequence:`К ${clock(after.seconds)} соотношение изменилось на ${ours1}:${foes1}; боевые потери в этом окне ${loss(before,after,i,si)??'не записаны'} наших и ${loss(before,after,i,ei)??'не записаны'} вражеских.`,significance:`Сосредоточение ${own?'нашего':'вражеского'} резерва изменило доступные силы в ${area(i)}. ${foes1>ours1*1.3?'После эпизода противник имел выраженный местный перевес.':ours1>foes1*1.3?'После эпизода местный перевес был на нашей стороне.':'Убедительного перевеса одной стороны по числу оставшихся сил не получилось.'}`,brigadeAction:`Сравнивать ожидаемое прибытие следующей группы в ${area(i)} со временем, которое оборона может удерживать текущий обмен; заранее менять место резерва.`,battalionAction:own?'По прибытии подкрепления собирать его на нужном направлении, не дробить автоматически между прежними позициями.':'До подхода помощи сокращать невыгодные выступы и создавать второй рубеж на направлении наблюдаемого давления.',evidence:[`Прибытие №${a.id}, ${Math.round(a.amount??0)} ед.`,`Силы в кадрах ${clock(before.seconds)} и ${clock(after.seconds)}`]})
  }
 }
 result.sort((a,b)=>b.weight-a.weight||a.seconds-b.seconds)
 const selected:BrigadeTurningPoint[]=[];for(const p of result){if(selected.some(v=>v.sector===p.sector&&v.id.split('-')[0]===p.id.split('-')[0]))continue;selected.push(p);if(selected.length===5)break}return selected
}

export interface OperationResult extends Omit<import('./operations').OperationProgress,'cells'> {sector:number;intent:string;sourceReportId:string|null;timeline:Array<{seconds:number;phase:string;occupied:number;reason:string}>}

/** Shared identity-based AAR, sampled at most once a second, preserving every
 * channel-state boundary and never re-simulating an archived battle. */
export function analyzeBrigadeOperations(r: BrigadeRecording): OperationAnalysis {
  const names = new Map(Object.entries(r.entityIds ?? {}).map(([key, value]) => [value, key.slice(key.indexOf(':') + 1)]))
  const frames: OperationFrame[] = []
  let next = r.startSeconds, lastChannels = '', inheritedChannels: BrigadeFrame['supplyChannels']
  for (const stored of r.frames) {
    inheritedChannels = r.supplyChannelsVersion === 1 ? stored.supplyChannels ?? inheritedChannels : stored.supplyChannels
    const channels = JSON.stringify(inheritedChannels ?? null)
    if (stored.seconds < next && stored !== r.frames.at(-1) && channels === lastChannels) continue
    const f = decodeFrame(stored); next = f.seconds + 1; lastChannels = channels
    f.forces.forEach((forces, sector) => frames.push({ seconds: f.seconds, sector, supplyChannels: inheritedChannels?.[sector],
      units: forces.flatMap((p, index) => {
        const id = f.forceIds?.[sector]?.[index]
        if (id === undefined) return []
        const path = f.paths?.[sector]?.[String(id)], target = path?.at(-1)
        return [{ id: names.get(id) ?? String(id), side: SIDES[p[0]], kind: (['base', 'outpost', 'column'] as const)[p[1]],
          x: u(p[2]), y: u(p[3]), troops: u(p[4]), ...(target ? { target } : {}) }]
      }) }))
  }
  const events: OperationEvent[] = r.events.filter(e => e.kind === 'force' && ['split', 'merge', 'arrival', 'lost', 'loss'].includes(e.action ?? '')).map(e => ({
    id: String(e.id), seconds: e.endSeconds ?? e.seconds, sector: e.sector, side: e.side, kind: e.action as OperationEvent['kind'], entityId: e.entityId, targetId: e.targetId, amount: e.amount, from: e.from, to: e.to,
  }))
  // Commands without a canonical executor ID remain in the command journal.
  // A nearby matching column is not enough to claim that it executed an order.
  const result = analyzeObservedOperations({ frames, events, endSeconds: r.durationSeconds, exactLosses: r.troopEventsVersion === 1 && !r.droppedEvents, incomplete: !!(r.droppedFrames || r.droppedEvents || r.droppedCommands) })
  if (result.operations.length && !r.frames.some(f => f.paths||f.pathCells)) result.limitations.push('В старой записи нет маршрутов; конечные цели части групп не установлены.')
  return result
}

export function operationInsights(analysis: OperationAnalysis, side: Side): BrigadeInsight[] {
  return analysis.operations.filter(p => p.side === side).map(p => ({ id: p.id, seconds: p.startSeconds, sector: p.sector, role: 'battalion', severity: p.outcome === 'lost' ? 'warning' : 'info',
    title: `Отдельная группа · ${p.unitIds.join(', ')} · ${p.outcome === 'reached' ? 'цель перемещения достигнута' : p.outcome === 'lost' || p.outcome === 'stopped' ? 'незавершённая попытка' : 'наблюдаемый манёвр'}`,
    observation: `${p.observation} ${p.consequence}${p.partialEffects.map(e => ` ${e.description}`).join('')}`,
    recommendation: p.partialEffects.length ? 'Разобрать частичный результат отдельно от достижения указанной клетки; проверить совпавшие во времени действия других групп.' : 'Проверить границы эпизода и связанные группы в повторе; не приписывать ему общий размен всего района.',
    evidence: [...p.evidenceEventIds.map(id => `Событие ${id}`), ...p.partialEffects.flatMap(e => e.evidenceRefs), ...p.limitations],
  }))
}
export interface BrigadeDebrief {
  terrainEvidence?: TerrainFact[]
  strategicArtillery?: { shots: number; precision: number; cross: number; effectiveShots: number; troopCasualties: number; gunDamage: number; enemyGunsDestroyed: number; eventIds: number[] }
  operationAnalysis?: OperationAnalysis
  analysisRevision?:number
  reviewSubjectsRevision?:1|2
  reviewSubjects?:ServiceReviewSubject[]
  brigadeInvestigation?:BrigadeInvestigation
  operationResults?:OperationResult[]
  turningPoints?:BrigadeTurningPoint[]
  title: string
  conclusion: string
  termination?: string
  brigadeRecommendations?:string[]
  battalionRecommendations?:string[]
  durationSeconds: number
  live: number
  casualties: number
  reserve: number
  inTransit: number
  insights: BrigadeInsight[]
  sectors: Array<{ sector: number; live: number; casualties: number; received: number; commands: number; artilleryLost: boolean }>
  keyEvents: BrigadeEvent[]
  recordingNote: string
}
/** Assessment deliberately distinguishes recorded observations from suggested alternatives. */
export function buildBrigadeDebrief(r: BrigadeRecording, side: Side, operationAnalysis = analyzeBrigadeOperations(r)): BrigadeDebrief {
  const own = r.sectors[side], insights = analyzeBrigadeBattle(r,side), investigation=investigateBrigadeBattle(r,side), turningPoints=brigadeTurningPoints(r,side,investigation)
  const main=investigation.hypotheses.find(h=>h.id===investigation.mainFactorId)
  const won = r.winner === side, draw = r.winner === 'draw'
  const resultLead = draw ? 'Бой завершился вничью.' : !r.winner ? 'Бой прерван.' : won ? 'Вы победили' : 'Вы потерпели поражение'
  const cause = main?.kind === 'concentrated-maneuver' ? `${main.side === side ? 'ваша ударная группа' : 'ударная группа противника'} создала местный перевес и продвинулась за оборонительный рубеж в ${ro(main.sector + (9 - r.config.count) / 2)}`
    : main?.kind === 'reserve-timing' ? `подкрепление ${main.side === side ? 'вашей стороны' : 'противника'} не успело к решающему эпизоду` : main?.claim.toLowerCase()
  const decisiveAreas=r.winner&&r.lostSectors.length?` Решающий исход записан в ${r.lostSectors.map(sector=>ro(sector+(9-r.config.count)/2)).join(', ')}.`:''
  const conclusion=main?`${resultLead}${r.winner && !draw ? ' потому что' : ''} ${cause}. ${main.mechanism}`:`${resultLead}${r.winner && !draw ? '.' : ''}${decisiveAreas} По сохранившейся записи нельзя надёжно установить причину исхода. Ниже — подтверждённые эпизоды боя.`
  const strikeIds = new Set<string>()
  const strikes = r.events.filter(e => {
    if (!e.strike || e.strike.side !== side || strikeIds.has(e.strike.id)) return false
    strikeIds.add(e.strike.id); return true
  })
  const strategicArtillery = { shots: strikes.length, precision: strikes.filter(e => e.strike!.mode === 'precision').length, cross: strikes.filter(e => e.strike!.mode === 'cross').length,
    effectiveShots: strikes.filter(e => e.strike!.troopCasualties + e.strike!.gunDamage > 0).length,
    troopCasualties: strikes.reduce((n, e) => n + e.strike!.troopCasualties, 0), gunDamage: strikes.reduce((n, e) => n + e.strike!.gunDamage, 0), enemyGunsDestroyed: strikes.reduce((n, e) => n + e.strike!.enemyGunsDestroyed, 0), eventIds: strikes.map(e => e.id) }
  const strikeInsights: BrigadeInsight[] = strikes.map(e => ({ id: `strike-${e.strike!.id}`, seconds: e.seconds, sector: e.sector, role: 'brigade', severity: 'info',
    title: `Бригадная артиллерия · ${e.strike!.mode === 'cross' ? 'крест' : 'точный удар'}`,
    observation: `В ${clock(e.seconds)}: ${e.strike!.cells.map(c => `${String.fromCharCode(65 + c.col)}${c.row + 1}`).join(', ')}. Потери войск противника по результату движка: ${Math.round(e.strike!.troopCasualties * 100) / 100}; урон орудиям: ${Math.round(e.strike!.gunDamage * 100) / 100}; уничтожено орудий: ${e.strike!.enemyGunsDestroyed}. Этот урон уже включён в общие потери, а не добавляется к ним второй раз.`,
    evidence: [`Событие ${e.id}`, `Приказ ${e.strike!.commandId}`, 'Это результат удара, а не доказательство, что он определил весь исход боя.'], eventIds: [e.id] }))
  const keyEvents = r.events.filter(e => e.kind === 'end' || e.kind === 'artillery' || e.side === side && e.kind !== 'force' && e.kind !== 'terrain' && e.kind !== 'decision' && (e.kind !== 'command' || e.actor === 'brigade'))
  return {
    analysisRevision:3,
    operationAnalysis,
    terrainEvidence: terrainFacts(r.events),
    ...(r.config.artilleryRules === 1 || strikes.length ? { strategicArtillery } : {}),
    reviewSubjectsRevision:2,
    reviewSubjects:detectBrigadeServiceReviewSubjects(r, side),
    brigadeInvestigation:investigation,
    operationResults:r.operationResults?.[side]?.map(p=>clone(p)),
    title: draw ? 'НИЧЬЯ' : won ? 'ПОБЕДА' : r.winner ? 'ПОРАЖЕНИЕ' : 'БОЙ ПРЕРВАН',
    turningPoints,
    conclusion:r.endReason==='exhausted'?'Ничья: у обеих сторон исчерпаны все наземные силы и резервы. Артиллерия сохранена.':conclusion,
    termination:r.endReason==='exhausted'?'У обеих сторон исчерпаны наземные силы и резервы; артиллерия сохранена.':r.winner?`Условие завершения: потеря артиллерии в ${r.lostSectors.map(i=>ro(i+(9-r.config.count)/2)).join(', ')}.`:'В записи нет завершённого исхода.',
    brigadeRecommendations:[...new Set([...turningPoints.map(p=>p.brigadeAction),...insights.filter(i=>i.role==='brigade').map(i=>i.recommendation).filter((s):s is string=>!!s)])].slice(0,4),
    battalionRecommendations:[...new Set([...turningPoints.map(p=>p.battalionAction),...insights.filter(i=>i.role==='battalion').map(i=>i.recommendation).filter((s):s is string=>!!s)])].slice(0,4),
    durationSeconds: r.durationSeconds, live: sum(own.map(e => e.live)), casualties: sum(own.map(e => e.casualties)), reserve: r.reserve[side], inTransit: r.inTransit[side], insights: [...insights, ...operationInsights(operationAnalysis, side), ...strikeInsights],
    sectors: own.map((e, sector) => ({ sector, live: e.live, casualties: e.casualties, received: e.received, commands: e.commands, artilleryLost: e.gunLostAt !== null })),
    keyEvents,
    recordingNote: `${r.motionVersion===2?'Полная запись всех районов: 10 кадров/с, приказы без сокращения; плавное движение по записанным маршрутам.':`Старая запись: до ${r.sampleInterval} с между кадрами. Утраченные движения восстановить нельзя.`}${r.startSeconds > .1 ? ` Запись началась с ${clock(r.startSeconds)}.` : ''}${r.droppedCommands || r.droppedEvents ? ' Часть ранних записей журнала сокращена; итоговые счётчики сохранены.' : ''}`,
  }
}

/** Causal review uses recorded chronology; alternatives remain hypotheses, not fabricated outcomes. */
export function analyzeBrigadeBattle(r:BrigadeRecording,side:Side):BrigadeInsight[]{
 const ro=(n:number)=>`РО-${String(n+1+(9-r.config.count)/2).padStart(2,'0')}`
 const insights:BrigadeInsight[]=[],enemy:Side=side==='blue'?'red':'blue',si=side==='blue'?0:1,ei=1-si
 const samples:BrigadeFrame[]=[];let next=r.startSeconds
 for(const f of r.frames)if(f.seconds>=next||f===r.frames.at(-1)){samples.push(decodeFrame(f));next=f.seconds+2}
 const at=(t:number)=>{let candidate=samples[0];for(const f of samples){if(f.seconds>t)break;candidate=f}return candidate}
 const forces=(f:BrigadeFrame|undefined,i:number,s:number)=>f?.forces[i]?.filter(p=>p[0]===s&&p[4]>0)??[]
 const count=(units:BrigadeForceSample[])=>Math.round(units.reduce((n,p)=>n+p[4]/100,0))
 const fmt=(t:number)=>clock(t),cell=(p:BrigadeForceSample)=>`${String.fromCharCode(65+Math.round(p[2]/100))}${Math.round(p[3]/100)+1}`
 const near=(a:BrigadeForceSample,b:BrigadeForceSample)=>Math.max(Math.abs(a[2]-b[2]),Math.abs(a[3]-b[3]))<=210
 const important=[...r.lostSectors,...r.sectors[side].map((_,i)=>i)].filter((i,j,a)=>a.indexOf(i)===j)
 for(const sector of important){
  const events=r.events.filter(e=>e.sector===sector),ownEvents=events.filter(e=>e.side===side),enemyEvents=events.filter(e=>e.side===enemy)
  const lossSide=r.sectors[side][sector].gunLostAt!==null?side:r.sectors[enemy][sector].gunLostAt!==null?enemy:null
  if(lossSide){
   const li=lossSide==='blue'?0:1,wi=1-li,e=r.sectors[lossSide][sector],lostAt=e.gunLostAt!,lostOwn=lossSide===side
   const warning=events.filter(v=>v.side===lossSide&&v.kind==='signal'&&v.action!=='normal'&&v.seconds<=lostAt).at(-1)
   const nearGun=samples.find(f=>f.seconds>=lostAt-30&&f.seconds<=lostAt&&forces(f,sector,wi).some(p=>{const gun=f.guns[sector]?.[li];return gun&&Math.max(Math.abs(p[2]-gun[1]),Math.abs(p[3]-gun[2]))<=350}))
   const gunFrame=at(lostAt),earliest=e.neutralizedBy==='shell'?r.frames.find(f=>f.guns[sector]?.[li]?.[3]<900):nearGun
   const pivot=earliest?.seconds??warning?.seconds??lostAt,frame=at(pivot),gun=frame?.guns[sector]?.[li]
   const attackers=count(forces(frame,sector,wi).filter(p=>gun&&Math.max(Math.abs(p[2]-gun[1]),Math.abs(p[3]-gun[2]))<=400))
   const defenders=count(forces(frame,sector,li).filter(p=>gun&&Math.max(Math.abs(p[2]-gun[1]),Math.abs(p[3]-gun[2]))<=400))
   const movements=events.filter(v=>v.side===lossSide&&(v.action==='art_move'||v.action==='artillery'&&v.label==='Смена позиции артиллерии')&&v.seconds>=pivot&&v.seconds<=lostAt)
   const arrivals=events.filter(v=>v.side===lossSide&&v.kind==='arrival'&&v.seconds>=pivot&&v.seconds<=lostAt)
   const observation=e.neutralizedBy===null?`${ro(sector)}: артиллерия потеряна в ${fmt(lostAt)}, но механизм потери не записан. Нельзя уверенно приписать исход наземному прорыву или огню. Требуется проверить полный эпизод.`:e.neutralizedBy==='shell'
    ?`${ro(sector)}: первое зафиксированное повреждение ${lostOwn?'нашей':'вражеской'} артиллерии — ${fmt(pivot)}; огонь завершил её уничтожение в ${fmt(lostAt)}. За этот отрезок зарегистрировано смен позиций: ${movements.length}. Это эпизод огневого поражения, а не доказательство наземного прорыва.`
    :`${ro(sector)}: к ${fmt(pivot)} на подступах к ${lostOwn?'нашей':'вражеской'} артиллерии было около ${attackers} наступающих против ${defenders} обороняющихся в радиусе четырёх клеток. Через ${Math.max(0,Math.round(lostAt-pivot))} с артиллерия была захвачена. За этот промежуток прибыло ${Math.round(arrivals.reduce((n,v)=>n+(v.amount??0),0))} ед. подкрепления. Локальная обстановка у орудия связывает развитие атаки с исходом района.`
   insights.push({id:`decisive-${sector}`,seconds:Math.max(r.startSeconds,pivot-3),sector,role:lostOwn?'battalion':'outcome',severity:lostOwn?'critical':'info',title:`${ro(sector)} · ${e.neutralizedBy===null?'Причина потери не установлена':e.neutralizedBy==='shell'?'Огневое поражение артиллерии':lostOwn?'Потеря прикрытия тыла':'Развитие атаки до тыла'}`,observation,recommendation:e.neutralizedBy===null?'Сопоставьте последние кадры и журнал. Не меняйте доктрину на основании недоказанной причины.':e.neutralizedBy==='shell'?'Комбату: после первого попадания оценить смену доступной позиции и восстановление наблюдения; комбригу — проверить, не мешали ли собственные ограничения манёвру.':'Комбату: держать отдельное прикрытие подступов к орудию; ударной группе — развивать обнаруженный проход, сохраняя прикрытие. Одного общего превосходства по фронту недостаточно.',eventIds:events.filter(v=>v.seconds>=pivot&&v.seconds<=lostAt&&v.kind!=='command').map(v=>v.id),evidence:[`Время: ${fmt(pivot)}–${fmt(lostAt)}`,`Механизм: ${e.neutralizedBy??'не установлен'}`,`Последний кадр: ${gunFrame?fmt(gunFrame.seconds):'нет'}`]})
  }
  // Each reinforcement episode compares the recorded situation before and after arrival.
  for(const arrival of enemyEvents.filter(e=>e.kind==='arrival'&&(e.amount??0)>=25).slice(-3)){
   const before=at(arrival.seconds-2),after=at(Math.min(r.durationSeconds,arrival.seconds+25))
   const ownBefore=count(forces(before,sector,si)),enemyBefore=count(forces(before,sector,ei)),ownAfter=count(forces(after,sector,si)),enemyAfter=count(forces(after,sector,ei))
   const dispatch=r.events.find(e=>e.side===side&&(e.action==='reinforce'&&(e.targetSector??e.sector)===sector||e.action==='transfer'&&e.targetSector===sector)&&e.seconds>=arrival.seconds-30&&e.seconds<=arrival.seconds+25)
   const response=ownEvents.find(e=>e.kind==='arrival'&&e.seconds>=arrival.seconds&&e.seconds<=arrival.seconds+30)
   const signal=ownEvents.find(e=>e.kind==='signal'&&e.action!=='normal'&&e.seconds>=arrival.seconds-15&&e.seconds<=arrival.seconds+25)
   const reserve=before?sum(before.reserve[si]??[])/100:0
   const losses=before?.casualties&&after?.casualties?Math.max(0,(after.casualties[sector][si]-before.casualties[sector][si])/100):null
   insights.push({id:`enemy-reserve-${arrival.id}`,seconds:Math.max(r.startSeconds,arrival.seconds-5),sector,role:'brigade',severity:enemyAfter>ownAfter*1.3?'warning':'info',title:`${ro(sector)} · Ввод резерва противником`,observation:`В ${fmt(arrival.seconds)} противник ввёл ${Math.round(arrival.amount??0)} ед. Перед вводом соотношение в районе было ${ownBefore}:${enemyBefore}, к ${fmt(after?.seconds??arrival.seconds)} — ${ownAfter}:${enemyAfter}.${losses===null?'':` Наши боевые потери за отрезок: ${Math.round(losses)}.`} ${dispatch?`Наш приказ на подкрепление: ${fmt(dispatch.seconds)}${dispatch.eta?`, расчётное прибытие ${fmt(dispatch.eta)}`:''}.`:`Нового приказа на подкрепление в наблюдаемом окне ${fmt(Math.max(r.startSeconds,arrival.seconds-30))}–${fmt(Math.min(r.durationSeconds,arrival.seconds+25))} не записано.`} ${response?`Наш резерв прибыл в ${fmt(response.seconds)}.`:`За наблюдаемые ${Math.max(0,Math.round(Math.min(30,r.durationSeconds-arrival.seconds)))} с подкрепление не прибыло; в тылу перед эпизодом было ${Math.round(reserve)} ед.`}${signal?` Сигнал опасности: ${fmt(signal.seconds)}.`:''}`,recommendation:r.winner&&dispatch?.eta&&dispatch.eta>r.durationSeconds&&!response&&!ownEvents.some(e=>e.kind==='arrival'&&e.convoyId!==undefined&&e.convoyId===dispatch.convoyId)?'Резерв, отправленный в этот момент, уже не успевал до завершения боя. Переносить решение нужно к более ранним признакам сосредоточения противника.':'Комбригу: сопоставлять разведывательный индикатор с временем маршрута и заранее размещать резерв ближе к вероятному направлению. Комбату: до его подхода готовить глубину обороны и прикрытие базы. Этот вариант требует проверки в следующем бою.',eventIds:[arrival.id,...(dispatch?[dispatch.id]:[]),...(response?[response.id]:[])]})
  }
  const crisis=ownEvents.filter(e=>e.kind==='signal'&&e.action==='critical').at(-1)
  if(crisis){
   const end=ownEvents.find(e=>e.kind==='signal'&&e.action!=='critical'&&e.seconds>crisis.seconds)?.seconds??r.durationSeconds
   const elapsed=Math.max(0,Math.round(end-crisis.seconds)),f=at(crisis.seconds),available=f?sum(f.reserve[si]??[])/100:0
   const incoming=f?.convoys.filter(c=>c[0]===si&&f.convoyInfo?.[String(c[5])]?.to===sector).reduce((n,c)=>n+c[3]/100,0)??0
   const sent=r.events.filter(e=>e.side===side&&(e.action==='reinforce'&&(e.targetSector??e.sector)===sector||e.action==='transfer'&&e.targetSector===sector)&&e.seconds>=crisis.seconds&&e.seconds<=end)
   const commands=ownEvents.filter(e=>e.actor==='battalion'&&e.kind==='command'&&e.seconds>=crisis.seconds&&e.seconds<=end)
   insights.push({id:`reserve-${sector}`,seconds:crisis.seconds,sector,role:'brigade',severity:elapsed<10?'info':'warning',title:`${ro(sector)} · Реакция резерва на критический сигнал`,observation:`На ${fmt(crisis.seconds)} в тылу оставалось ${Math.round(available)} ед.; к району уже направлялось ${Math.round(incoming)} ед. До ${fmt(end)} ${sent.length?`принято новых приказов на подкрепление: ${sent.length}`:'нового приказа на подкрепление не записано'}. Наличие резерва в тылу и его своевременное прибытие — разные факты.`,recommendation:elapsed<10?`От сигнала до конца эпизода лишь ${elapsed} с: времени на маршрут могло не хватить. Проверить более ранние сигналы и предварительное размещение резерва.`:'Сам запас не доказывает возможность успеть. Сравнить расстояние и время доставки с первым признаком угрозы; комбригу — подготовить ближний резерв, комбату — прикрытие до его подхода.',eventIds:[crisis.id,...sent.map(e=>e.id)]})
   insights.push({id:`response-${sector}`,seconds:crisis.seconds,sector,role:'battalion',severity:elapsed<10?'info':commands.length?'info':'warning',title:`${ro(sector)} · Действия комбата в кризисе`,observation:`За ${elapsed} с принято ${commands.length} команд комбата. ${commands.length?'Проверьте их цели и последовательность на повторе.':'В записанном интервале новых действий комбата нет.'} Это число само по себе не измеряет качество обороны.`,recommendation:'Сравнить готовность прикрытия, запас сил и доступные маршруты до критического сигнала. При коротком предупреждении решающей может быть предшествующая подготовка.',eventIds:[crisis.id,...commands.map(e=>e.id)]})
  }
  // Include recovered danger episodes, rather than only the last active critical flag.
  for(const start of ownEvents.filter(e=>e.kind==='signal'&&e.action==='critical')){
   const recovery=ownEvents.find(e=>e.kind==='signal'&&e.action!=='critical'&&e.seconds>start.seconds)
   if(!recovery)continue
   const arrived=ownEvents.filter(e=>e.kind==='arrival'&&e.seconds>=start.seconds&&e.seconds<=recovery.seconds)
   insights.push({id:`recovery-${start.id}`,seconds:start.seconds,sector,role:'brigade',severity:'info',title:`${ro(sector)} · Уровень опасности снизился`,observation:`Критический сигнал ${fmt(start.seconds)} сменился на «${recovery.action==='normal'?'нормально':'опасно'}» в ${fmt(recovery.seconds)}. За ${Math.round(recovery.seconds-start.seconds)} с в район прибыло ${Math.round(arrived.reduce((n,e)=>n+(e.amount??0),0))} ед.; комбат отдал ${ownEvents.filter(e=>e.actor==='battalion'&&e.kind==='command'&&e.seconds>=start.seconds&&e.seconds<=recovery.seconds).length} команд. Совпадение по времени подтверждено; вклад каждой причины отдельно запись не измеряет.`,recommendation:arrived.length?'Сравнить время подхода резервов с перестроением позиций и снижением угрозы. Проверить, какие действия стоит повторить.':'Проверить изменения позиций и действия противника: снижение сигнала само по себе не доказывает восстановление обороны.',eventIds:[start.id,recovery.id,...arrived.map(e=>e.id)]})
  }
  const firstContact=samples.find(f=>forces(f,sector,si).some(a=>forces(f,sector,ei).some(b=>near(a,b))))
  const prepared=firstContact?at(firstContact.seconds-2):samples.at(-1)
  if(prepared){
   const all=forces(prepared,sector,si),posts=all.filter(p=>p[1]===1&&(p[5]&1)),covered=posts.filter(p=>getDirectDamageTakenMultiplier(r.mapIds[sector],Math.round(p[2]/100),Math.round(p[3]/100))<.9)
   const sheltered=count(covered),field=count(posts),moving=count(all.filter(p=>p[1]===2)),onBases=count(all.filter(p=>p[1]===0))
   const exposed=posts.filter(p=>getMapCell(r.mapIds[sector],Math.round(p[2]/100),Math.round(p[3]/100)).layers.cover==='none').sort((a,b)=>b[4]-a[4]).slice(0,3)
   insights.push({id:`preparation-${sector}`,seconds:prepared.seconds,sector,role:'battalion',severity:field>0&&sheltered<field*.3?'warning':'info',title:`${ro(sector)} · Подготовка к ${firstContact?'сближению':'концу наблюдения'}`,observation:`На ${fmt(prepared.seconds)}: ${field} ед. в готовых полевых позициях, из них ${sheltered} в укрытиях; ${moving} в движении, ${onBases} на базах.${exposed.length?` Крупнейшие открытые позиции: ${exposed.map(cell).join(', ')}.`:''}${firstContact?` Первое сближение до двух клеток в записи — ${fmt(firstContact.seconds)}.`:' Сближения до двух клеток в имеющихся кадрах не найдено.'}`,recommendation:field>0&&sheltered<field*.3?'Комбату: сравнить открытые позиции с доступными соседними укрытиями и подступами. Высота улучшает обзор, но не заменяет защиту.':'Комбату: сохранить прикрытие подходов и отдельную группу для усиления. Готовые позиции полезны только на направлении фактической угрозы.',evidence:[`Готовность и численность взяты из кадра ${fmt(prepared.seconds)}`]})
  }
 }
 if(!insights.length)insights.push({id:'insufficient',seconds:r.startSeconds,sector:0,role:'outcome',severity:'info',title:'Недостаточно данных',observation:'В этой записи нет достаточной хронологии сил и приказов для причинного разбора. Формальный исход не объясняет причины.',recommendation:'Сохраните полный повтор нового боя.'})
 return insights
}

function decodeFrame(stored:StoredBrigadeFrame):BrigadeFrame {
 let frame=decodedFrames.get(stored)
 if(!frame){const {packedForces,pathCells,...common}=stored;frame={...common,...(!common.paths&&pathCells?{paths:unpackGridPaths(pathCells)}:{}),forces:packedForces.map(unpackForces)};decodedFrames.set(stored,frame)}
 return frame
}
function routeFraction(route:Array<{x:number;y:number}>,p:{x:number;y:number}):number{
 let traversed=0,best=Infinity,result=0
 for(let i=1;i<route.length;i++){
  const a=route[i-1],b=route[i],dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1))),q={x:a.x+dx*t,y:a.y+dy*t},d=worldDistance(q,p),length=worldDistance(a,b)
  if(d<best){best=d;result=traversed+length*t}traversed+=length
 }
 return result/(routeLength(route)||1)
}
/** Interpolate a stable entity only; discrete arrivals/losses remain at their recorded times. */
const interpolatedFrames=new WeakMap<BrigadeRecording,{seconds:number;left:StoredBrigadeFrame;right:StoredBrigadeFrame|undefined;frame:BrigadeFrame}>()
export function brigadeFrameAt(r:BrigadeRecording,seconds:number):BrigadeFrame|null{
 if(!r.frames.length)return null
 let lo=0,hi=r.frames.length-1
 while(lo<hi){const m=Math.ceil((lo+hi)/2);if(r.frames[m].seconds<=seconds)lo=m;else hi=m-1}
 const previous=interpolatedFrames.get(r),left=r.frames[lo],next=r.frames[lo+1]
 if(previous?.seconds===seconds&&previous.left===left&&previous.right===next)return previous.frame
 const a=decodeFrame(left)
 if(!next||!a.forceIds||seconds<=a.seconds)return a
 const b=decodeFrame(next),t=Math.max(0,Math.min(1,(seconds-a.seconds)/(b.seconds-a.seconds)))
 const mix=(x:number,y:number)=>x+(y-x)*t
 const frame:BrigadeFrame={...a,seconds,forces:a.forces.map((units,sector)=>{
  const indices=new Map((b.forceIds?.[sector]??[]).map((id,i)=>[id,i]))
  return units.map((p,i)=>{const id=a.forceIds![sector][i],j=indices.get(id),target=j===undefined?undefined:b.forces[sector][j]
   if(!target||p[1]!==2)return p
   const result=[...p] as BrigadeForceSample
   // Dense samples on one orthogonal segment do not need a route search.
   if(p[2]===target[2]||p[3]===target[3]){result[2]=mix(p[2],target[2]);result[3]=mix(p[3],target[3]);return result}
   const start={x:p[2]/100,y:p[3]/100},end={x:target[2]/100,y:target[3]/100}
   // Short dense segments normally share a cell. Preserve any crossed route corner.
   const route=a.paths?.[sector]?.[id]??[],points=[start,...route.filter(q=>Math.hypot(q.col-start.x,q.row-start.y)<Math.hypot(end.x-start.x,end.y-start.y)+.01&&Math.hypot(q.col-end.x,q.row-end.y)<Math.hypot(end.x-start.x,end.y-start.y)+.01).map(q=>({x:q.col,y:q.row})),end]
   const lengths=points.slice(1).map((q,k)=>Math.hypot(q.x-points[k].x,q.y-points[k].y));let d=lengths.reduce((v,n)=>v+n,0)*t
   for(let k=0;k<lengths.length;k++){if(d<=lengths[k]||k===lengths.length-1){const f=lengths[k]?d/lengths[k]:0;result[2]=(points[k].x+(points[k+1].x-points[k].x)*f)*100;result[3]=(points[k].y+(points[k+1].y-points[k].y)*f)*100;break}d-=lengths[k]}
   return result
  })
 }),guns:a.guns.map((guns,i)=>guns.map((p,j)=>{const q=b.guns[i]?.[j];return q?[p[0],mix(p[1],q[1]),mix(p[2],q[2]),p[3],p[4]]:p})),convoys:a.convoys.map(p=>{const q=b.convoys.find(q=>q[5]===p[5]);if(!q)return p;const route=a.convoyRoutes?.[String(p[5])];if(!route?.length)return p;const start=routeFraction(route,{x:p[1]/10000,y:p[2]/10000}),end=routeFraction(route,{x:q[1]/10000,y:q[2]/10000}),position=pointAlongRoute(route,mix(start,end));return [p[0],position.x*10000,position.y*10000,p[3],p[4],p[5]]})}
 frame.projectiles=a.projectiles?.map((shots,i)=>shots.map(p=>{const target=b.projectiles?.[i]?.find(q=>q.id===p.id);return target?{...p,x:mix(p.x,target.x),y:mix(p.y,target.y)}:p}))
 interpolatedFrames.set(r,{seconds,left,right:next,frame})
 return frame
}
const decodedFrames=new WeakMap<StoredBrigadeFrame,BrigadeFrame>()

/** Restores an observed field for the ordinary renderer. Never feed it back to live simulation. */
export function restoreBrigadeField(r: BrigadeRecording, sector: number, seconds: number, template: GameState, side: Side): GameState | null {
  const frame = brigadeFrameAt(r, seconds); if (!frame?.forces[sector]) return null
  // Terrain, match and read-only report data are shared; replay entities are rebuilt below.
  // Never serialize the complete template in the animation loop.
  const g = {...template,blueArt:{...template.blueArt},redArt:{...template.redArt}}
  g.time = g.gameTime = frame.seconds; g.tick = Math.floor(frame.seconds / .05); g.mySide = side
  g.phase = 'ended'; g.winner = r.winner; g.blueBases = []; g.redBases = []; g.outposts = []; g.columns = []
  g.projectiles = (frame.projectiles?.[sector]??[]).map(p=>({...p})); g.damageNumbers = (frame.damageNumbers?.[sector]??[]).map(p=>({...p})); g.combatFlashes = (frame.flashes?.[sector]??[]).map(p=>({...p})); g.dragFrom = g.dragTo = null; g.dragPath = null; g.selectedBaseId = null
  frame.forces[sector].forEach((p, index) => {
    const side = SIDES[p[0]], common = { id: String(frame.forceIds?.[sector]?.[index]??`replay:${sector}:${index}`), side, x: u(p[2]), y: u(p[3]), troops: u(p[4]) }
    if (p[1] === 0) (side === 'blue' ? g.blueBases : g.redBases).push({ ...common, lastRegen: frame.seconds, withdrawalLocked: false } satisfies Base)
    else if (p[1] === 1) g.outposts.push({ ...common, level: 1, range: 1, size: 1, ready: !!(p[5] & 1), connected: !!(p[5] & 2), buildTimer: 0, buildDuration: 1, withdrawalLocked: false } satisfies Outpost)
    else g.columns.push({ ...common, tx: common.x, ty: common.y, arrived: false, path: [], pathIndex: 0, terrainExposure: 1, connected: !!(p[5] & 2), engagement: null, disengagingFromContactIds: [] } satisfies Column)
  })
  for (const p of frame.guns[sector]) { const gun = p[0] === 0 ? g.blueArt : g.redArt; gun.x = u(p[1]); gun.y = u(p[2]); gun.hp = u(p[3]); gun.moving = !!(p[4] & 1); gun.suppressed = !!(p[4] & 2); gun.visible = !!(p[4] & 4); gun.targetX = gun.targetY = null; gun.neutralizedBy = gun.hp <= 0 ? r.sectors[gun.side]?.[sector]?.neutralizedBy ?? null : null }
  return g
}

const replayTemplates = new WeakMap<BrigadeRecording, Map<number, GameState>>()
/** Standalone archive replay: does not need an active battle or its final GameState. */
export function brigadeReplayField(r: BrigadeRecording, sector: number, seconds: number, side: Side): GameState | null {
  if (sector < 0 || sector >= r.config.count) return null
  let templates = replayTemplates.get(r)
  if (!templates) { templates = new Map(); replayTemplates.set(r, templates) }
  let template = templates.get(sector)
  if (!template) {
    template = initGameState(side, { match: createMatchConfig(r.mapIds[sector] ?? brigadeMapId(sector, r.config.count), side, (r.config.seed + sector * 104729) >>> 0) })
    templates.set(sector, template)
  }
  return restoreBrigadeField(r, sector, seconds, template, side)
}

export function brigadeReplayOrders(r: BrigadeRecording, sector: number, seconds: number, side: Side): Partial<Record<OrderKind, BrigadeOrder>> {
  const result: Partial<Record<OrderKind, BrigadeOrder>> = {}
  for (const p of brigadeFrameAt(r, seconds)?.orders?.[sector] ?? []) {
    if (SIDES[p[0]] !== side) continue
    const kind = ORDER_KINDS[p[1]]
    result[kind] = { kind, from: { col: p[2], row: p[3] }, to: { col: p[4], row: p[5] }, percent: p[6], ...(p[7] ? { amount: p[7] } : {}), at: u(p[8]), radius: u(p[9]), shape: p[10] ? 'area' : 'line', path: p.slice(11).map(n => ({ col: n % 10, row: Math.floor(n / 10) })) }
  }
  return result
}

function finishRecording(s:RecordedState):BrigadeRecording {
  const r = ensureBrigadeRecording(s)
  recordBrigadeStep(s)
  storeFrame(r, captureBrigadeFrame(s)); enforceBudget(r)
  return r
}

export function finalizeBrigadeRecording(s:RecordedState):BrigadeRecording {return clone(finishRecording(s))}

/** The terminal simulation step already captured the authoritative final frame.
 * Its recording is read-only after the room has confirmed the winning tick. */
export function completedBrigadeRecording(state:RecordedState):BrigadeRecording {
 const recording=state.recording
 if(state.winner&&recording?.winner===state.winner&&recording.frames.at(-1)?.seconds===Math.round(state.time*100)/100)return recording
 return finishRecording(state)
}
