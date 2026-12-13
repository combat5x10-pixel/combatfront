export type SavedReportSource = 'reports' | 'enemy-reports'

export interface SavedReportRequest {
  reportId: string
  reportSource: SavedReportSource
  ownerUid: string
  replaySeconds?: number
  replaySector?: number
}

export class SavedReportRequestError extends Error {
  constructor(readonly reason: 'invalid' | 'owner' | 'stale' | 'mismatch') {
    super(reason)
  }
}

export function savedReportRequest(value: unknown): SavedReportRequest | null {
  if (!value || typeof value !== 'object') return null
  const request = value as Partial<SavedReportRequest>
  if (typeof request.reportId !== 'string' || !request.reportId.trim() || request.reportId.length > 512
    || typeof request.ownerUid !== 'string' || !request.ownerUid.trim()
    || (request.reportSource !== 'reports' && request.reportSource !== 'enemy-reports')) return null
  return { reportId: request.reportId, reportSource: request.reportSource, ownerUid: request.ownerUid,
    ...(typeof request.replaySeconds === 'number' && Number.isFinite(request.replaySeconds) && request.replaySeconds >= 0 ? { replaySeconds: request.replaySeconds } : {}),
    ...(Number.isInteger(request.replaySector) && request.replaySector! >= 0 && request.replaySector! < 9 ? { replaySector: request.replaySector } : {}),
  }
}

interface SavedReportReader<T> {
  currentOwner(): string | undefined
  isActive(): boolean
  reports(owner: string, id: string): Promise<T>
  enemyReports(id: string): Promise<T>
}

/** A link names one report in one authenticated collection. Never substitute
 * the latest battle or retry a different collection when that link fails. */
export async function resolveSavedReport<T extends { id: string }>(
  request: SavedReportRequest,
  reader: SavedReportReader<T>,
): Promise<T> {
  if (!savedReportRequest(request)) throw new SavedReportRequestError('invalid')
  const check = () => {
    if (!reader.isActive()) throw new SavedReportRequestError('stale')
    if (reader.currentOwner() !== request.ownerUid) throw new SavedReportRequestError('owner')
  }
  check()
  let report: T
  try {
    report = await (request.reportSource === 'reports'
      ? reader.reports(request.ownerUid, request.reportId)
      : reader.enemyReports(request.reportId))
  } catch (error) {
    check()
    throw error
  }
  check()
  if (!report || report.id !== request.reportId) throw new SavedReportRequestError('mismatch')
  return report
}

interface ReportIdentity {
  id: string
  title?: string
  count: number
  finishedAt?: number
  battle?: { id: string; roomCode?: string; finishedAt?: number }
}

/** Older messages sometimes stored a technical key as their title. Keep it
 * available to navigation, but never use it as a player-facing battle name. */
export function savedReportTitle(report: ReportIdentity, resolvedMapNames: readonly string[] = []): string {
  const title = report.title?.trim() ?? ''
  if (!title || title === report.id || /\b(?:br-\d|TRAIN-|[\da-f]{8}-[\da-f]{4}-)/i.test(title)
    || /^(?:победа|поражение|ничья|бой прекращ[её]н|бой заверш[её]н)$/iu.test(title)) {
    const names = [...new Set(resolvedMapNames.map(name => name.trim()).filter(Boolean))]
    if (names.length) return report.count === 1 ? names[0]
      : `Фронт: ${names.length === 1 ? names[0] : `${names[0]} — ${names[names.length - 1]}`}`
    return report.count === 1 ? 'Бой комбата' : 'Бой комбрига'
  }
  return title
}

export function savedReportTimestamp(report: ReportIdentity): number | null {
  for (const value of [report.finishedAt, report.battle?.finishedAt]) {
    if (typeof value === 'number' && value > 0 && Number.isFinite(value)
      && Number.isFinite(new Date(value).getTime())) return value
  }
  return null
}

export function savedReportText(value: string | undefined, report: ReportIdentity): string {
  let text = value ?? ''
  const name = `«${savedReportTitle(report)}»`
  for (const id of new Set([report.id, report.battle?.id, report.battle?.roomCode])) {
    if (id && id.length > 8) text = text.split(id).join(name)
  }
  return text.replace(/\b(?:br-\d[\w:-]*|TRAIN-[\w-]+|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\b/gi, name)
}
