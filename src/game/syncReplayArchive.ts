/** Read only pending recordings, one at a time, with account checks after I/O. */
export async function syncReplayArchive<T>(options: {
  uid: string
  currentUid(): string | undefined
  canRun(): boolean
  listIds(uid: string): Promise<string[]>
  isSynced(uid: string, id: string): boolean
  load(uid: string, id: string): Promise<T | null>
  eligible(recording: T): boolean
  save(id: string, recording: T): Promise<unknown>
  onError(error: unknown): void
}): Promise<void> {
  const allowed = () => options.currentUid() === options.uid && options.canRun()
  if (!allowed()) return
  for (const id of await options.listIds(options.uid)) {
    if (!allowed()) return
    if (options.isSynced(options.uid, id)) continue
    try {
      const recording = await options.load(options.uid, id)
      if (!allowed()) return
      if (!recording || options.isSynced(options.uid, id) || !options.eligible(recording)) continue
      await options.save(id, recording)
    } catch (error) {
      options.onError(error)
    }
  }
}
