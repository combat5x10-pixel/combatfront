export type ServiceReviewState = 'pending' | 'processing' | 'unavailable' | 'error'
export interface ServiceReviewQueueItem { id: string; mode: 'battalion' | 'brigade'; source?: 'enemy' | 'staff'; finishedAt: number; reviewReady?: boolean }
export interface ServiceReviewProgress<T> { report: T; completed: number; total: number; state: 'processing' | 'ready' | 'unavailable' | 'error'; error?: string }
export const serviceReportKey = (report: ServiceReviewQueueItem): string => `${report.source ?? (report.mode === 'brigade' ? 'staff' : 'enemy')}:${report.mode}:${report.id}`

/** Keep transport failures distinct from a completed review with no grounds. */
export function serviceRequestError(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  if (!message || /load failed|failed to fetch|networkerror|network request failed|fetch failed|unexpected token|json/i.test(message)) return 'Не удалось загрузить материалы. Проверьте соединение и повторите попытку.'
  return message
}

/** Upgrade a bounded newest-first batch; leaving the section cancels further work. */
export async function runServiceReviewSync<T extends ServiceReviewQueueItem>(reports: T[], options: {
  signal: AbortSignal; limit?: number; process: (report: T) => Promise<boolean>;
  onProgress: (progress: ServiceReviewProgress<T>) => void;
}): Promise<{ completed: number; total: number; remaining: number }> {
  const pending = [...new Map(reports.filter(report => !report.reviewReady).map(report => [serviceReportKey(report), report])).values()].sort((a, b) => b.finishedAt - a.finishedAt)
  const batch = pending.slice(0, options.limit ?? 6)
  let completed = 0
  for (const report of batch) {
    if (options.signal.aborted) break
    options.onProgress({ report, completed, total: batch.length, state: 'processing' })
    try {
      const ready = await options.process(report)
      if (options.signal.aborted) break
      completed++
      options.onProgress({ report, completed, total: batch.length, state: ready ? 'ready' : 'unavailable' })
    } catch (error) {
      if (options.signal.aborted) break
      completed++
      options.onProgress({ report, completed, total: batch.length, state: 'error', error: serviceRequestError(error) })
    }
  }
  return { completed, total: batch.length, remaining: pending.length - completed }
}
