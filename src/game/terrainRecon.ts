import { flipWorkshopView } from '../core/maps/workshopOrientation'
import type { Side } from '@core/types'
import type { GameState } from '@core/mechanics/mechanic1/game-types'
import { getMapCell, getCellMovementMultiplier } from '@core/maps/terrain'
import { getMapDefinition } from '@core/maps/catalog'
import type { MapCell, MapId } from '@core/maps/types'
import { RELIEF_NAMES } from '@core/maps/visualAudit'

const CALLSIGNS = [
  'АЛЬФА', 'БРАВО', 'ЧАРЛИ', 'ДЕЛЬТА', 'ЭКО', 'ФОКСТРОТ',
  'ГОЛЬФ', 'ХОТЭЛ', 'ИНДИЯ', 'ДЖУЛЬЕТ', 'КИЛО', 'ЛИМА',
  'МАЙК', 'НОЯБРЬ', 'ОСКАР', 'ПАПА', 'КВЕБЕК', 'РОМЕО',
  'СИЭРРА', 'ТАНГО', 'ЮНИФОРМ', 'ВИКТОР', 'ВИСКИ', 'ЭКС-РЭЙ',
  'ЯНКИ', 'ЗУЛУ',
] as const

interface PendingCell {
  col: number
  row: number
}

export interface TerrainReconSession {
  reported: Set<string>
  pendingByReporter: Map<string, PendingCell[]>
  callsigns: Map<string, string>
  nextCallsign: number
}

export interface TerrainReconReport {
  reporterId: string
  callsign: string
  col: number
  row: number
  text: string
}

export interface TerrainReconSnapshot {
  reported: string[]
  pendingByReporter: Array<[string, PendingCell[]]>
  callsigns: Array<[string, string]>
  nextCallsign: number
}

interface Reporter {
  id: string
  col: number
  row: number
  connected: boolean
}

export function createTerrainReconSession(): TerrainReconSession {
  return {
    reported: new Set(),
    pendingByReporter: new Map(),
    callsigns: new Map(),
    nextCallsign: 0,
  }
}

export function serializeTerrainReconSession(session: TerrainReconSession): TerrainReconSnapshot {
  return {
    reported: [...session.reported].slice(0, 200),
    pendingByReporter: [...session.pendingByReporter.entries()].slice(0, 512).map(([id, cells]) => [
      id,
      cells.slice(0, 200).map(cell => ({ ...cell })),
    ]),
    callsigns: [...session.callsigns.entries()].slice(0, 512),
    nextCallsign: Math.max(0, Math.min(10_000, Math.floor(session.nextCallsign))),
  }
}

function validCell(value: unknown): value is PendingCell {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const cell = value as Partial<PendingCell>
  return Number.isInteger(cell.col) && Number.isInteger(cell.row)
    && (cell.col ?? -1) >= 0 && (cell.col ?? 10) < 10
    && (cell.row ?? -1) >= 0 && (cell.row ?? 20) < 20
}

function validReporterId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 160
}

export function restoreTerrainReconSession(value: unknown): TerrainReconSession {
  const session = createTerrainReconSession()
  if (!value || typeof value !== 'object' || Array.isArray(value)) return session
  const source = value as Partial<TerrainReconSnapshot>
  if (Array.isArray(source.reported)) {
    for (const key of source.reported.slice(0, 200)) {
      if (typeof key === 'string' && key.length <= 32) session.reported.add(key)
    }
  }
  if (Array.isArray(source.pendingByReporter)) {
    for (const entry of source.pendingByReporter.slice(0, 512)) {
      if (!Array.isArray(entry) || !validReporterId(entry[0]) || !Array.isArray(entry[1])) continue
      const cells = entry[1].slice(0, 200).filter(validCell).map(cell => ({ ...cell }))
      if (cells.length > 0) session.pendingByReporter.set(entry[0], cells)
    }
  }
  if (Array.isArray(source.callsigns)) {
    for (const entry of source.callsigns.slice(0, 512)) {
      if (
        !Array.isArray(entry)
        || !validReporterId(entry[0])
        || typeof entry[1] !== 'string'
        || entry[1].length < 1
        || entry[1].length > 32
      ) continue
      session.callsigns.set(entry[0], entry[1])
    }
  }
  session.nextCallsign = Number.isInteger(source.nextCallsign)
    ? Math.max(session.callsigns.size, Math.min(10_000, source.nextCallsign as number))
    : session.callsigns.size
  return session
}

function canonicalReporterId(id: string): string {
  return id.endsWith(':outpost') ? id.slice(0, -':outpost'.length) : id
}

function callsignFor(session: TerrainReconSession, reporterId: string): string {
  const canonical = canonicalReporterId(reporterId)
  const existing = session.callsigns.get(canonical)
  if (existing) return existing
  const index = session.nextCallsign++
  const word = CALLSIGNS[index % CALLSIGNS.length]
  const cycle = Math.floor(index / CALLSIGNS.length) + 1
  const callsign = cycle === 1 ? word : `${word}-${cycle}`
  session.callsigns.set(canonical, callsign)
  return callsign
}

function cellKey(mapId: MapId, col: number, row: number): string {
  return `${mapId}:${col},${row}`
}

function needsEntryReport(cell: MapCell): boolean {
  return Object.values(cell.knowledge).some(stage => stage === 'entered')
}

function elevationLabel(mapId: MapId, elevationM: number): string {
  const elevations = getMapDefinition(mapId).cells.map(cell => cell.elevationM)
  const min = Math.min(...elevations)
  const max = Math.max(...elevations)
  const span = Math.max(1, max - min)
  if (elevationM <= min + span * 0.34) return `низина ${elevationM} м`
  if (elevationM >= min + span * 0.67) return `высота ${elevationM} м`
  return `склон ${elevationM} м`
}

function terrainLabels(cell: MapCell): string[] {
  if (cell.visual && cell.label) return [cell.label]
  const labels: string[] = []
  if (cell.layers.road === 'road') labels.push('дорога')
  if (cell.layers.vegetation === 'forest') labels.push('лес')
  else if (cell.layers.vegetation === 'sparse') labels.push('редкая растительность')
  if (cell.layers.structures === 'ruins') labels.push('руины')
  if (cell.layers.water === 'wetland' || cell.layers.surface === 'waterlogged') labels.push('заболоченный грунт')
  else if (cell.layers.surface === 'soft') labels.push('мягкий грунт')
  if (labels.length === 0) labels.push('открытый твёрдый грунт')
  return labels
}

function coverLabel(cell: MapCell): string {
  if (cell.layers.cover === 'strong') return 'сильное'
  if (cell.layers.cover === 'light') return 'частичное'
  return 'нет'
}

function observationLabel(cell: MapCell): string {
  if (cell.layers.observation === 'extended') return 'расширенный'
  if (cell.layers.observation === 'restricted') return 'ограниченный'
  return 'обычный'
}

function displayCell(mapId:MapId, side: Side, col: number, row: number): string {
  const displayRow = flipWorkshopView(mapId,side) ? 20 - row : row + 1
  return `${String(col + 1).padStart(2, '0')}–${String(displayRow).padStart(2, '0')}`
}

export function formatTerrainReport(
  mapId: MapId,
  side: Side,
  callsign: string,
  col: number,
  row: number,
): string {
  const cell = getMapCell(mapId, col, row)
  const parts = [
    `${callsign} · КВ. ${displayCell(mapId,side, col, row)}`,
    cell.visual ? `${RELIEF_NAMES[cell.visual.relief]} · игровая отметка ${cell.elevationM} м` : elevationLabel(mapId, cell.elevationM),
    terrainLabels(cell).join(' + '),
    cell.layers.passable ? `ход ${Math.round(getCellMovementMultiplier(mapId, col, row) * 100)}%` : 'непроходимо',
    `укрытие: ${coverLabel(cell)}`,
    `обзор: ${observationLabel(cell)}`,
  ]
  return parts.join(' · ')
}

function reportersFor(state: GameState, side: Side): Reporter[] {
  const columns = state.columns
    .filter(column => column.side === side && column.troops > 0 && !column.arrived)
    .flatMap(column => {
      const col = Math.round(column.x)
      const row = Math.round(column.y)
      const origin = column.path[0]
      if (origin && origin.col === col && origin.row === row) return []
      return [{ id: canonicalReporterId(column.id), col, row, connected: column.connected }]
    })
  const outposts = state.outposts
    .filter(outpost => outpost.side === side && outpost.troops > 0 && outpost.ready)
    .map(outpost => ({
      id: canonicalReporterId(outpost.id),
      col: Math.round(outpost.x),
      row: Math.round(outpost.y),
      connected: outpost.connected,
    }))
  return [...columns, ...outposts]
}

function pendingHasCell(pending: PendingCell[], col: number, row: number): boolean {
  return pending.some(cell => cell.col === col && cell.row === row)
}

export function collectTerrainReports(
  state: GameState,
  side: Side,
  session: TerrainReconSession,
): TerrainReconReport[] {
  const mapId = state.match.mapId
  const reports: TerrainReconReport[] = []
  const reporters = reportersFor(state, side)
  const activeReporterIds = new Set(reporters.map(reporter => canonicalReporterId(reporter.id)))
  // A disconnected column can merge into an existing friendly position. Its
  // queued reconnaissance then belongs to the position occupying that exact
  // final cell; transfer it instead of orphaning the report under a vanished id.
  for (const [orphanId, pending] of [...session.pendingByReporter.entries()]) {
    if (activeReporterIds.has(orphanId) || pending.length === 0) continue
    const finalCell = pending[pending.length - 1]
    const recipient = reporters.find(reporter => reporter.col === finalCell.col && reporter.row === finalCell.row)
    if (!recipient) continue
    const recipientId = canonicalReporterId(recipient.id)
    const merged = session.pendingByReporter.get(recipientId) ?? []
    for (const cell of pending) {
      if (!pendingHasCell(merged, cell.col, cell.row)) merged.push(cell)
    }
    session.pendingByReporter.set(recipientId, merged)
    session.pendingByReporter.delete(orphanId)
    const orphanCallsign = session.callsigns.get(orphanId)
    if (orphanCallsign && !session.callsigns.has(recipientId)) session.callsigns.set(recipientId, orphanCallsign)
  }

  for (const reporter of reporters) {
    const id = canonicalReporterId(reporter.id)
    const pending = session.pendingByReporter.get(id) ?? []
    const current = { col: reporter.col, row: reporter.row }
    const currentCell = getMapCell(mapId, current.col, current.row)
    const currentKey = cellKey(mapId, current.col, current.row)

    if (!reporter.connected) {
      if (
        needsEntryReport(currentCell)
        && !session.reported.has(currentKey)
        && !pendingHasCell(pending, current.col, current.row)
      ) {
        pending.push(current)
        session.pendingByReporter.set(id, pending)
      }
      continue
    }

    const deliver = [...pending]
    session.pendingByReporter.delete(id)
    if (
      needsEntryReport(currentCell)
      && !pendingHasCell(deliver, current.col, current.row)
    ) deliver.push(current)

    for (const cell of deliver) {
      const key = cellKey(mapId, cell.col, cell.row)
      if (session.reported.has(key)) continue
      const terrain = getMapCell(mapId, cell.col, cell.row)
      if (!needsEntryReport(terrain)) continue
      const callsign = callsignFor(session, id)
      session.reported.add(key)
      reports.push({
        reporterId: id,
        callsign,
        col: cell.col,
        row: cell.row,
        text: formatTerrainReport(mapId, side, callsign, cell.col, cell.row),
      })
    }
  }
  return reports
}
