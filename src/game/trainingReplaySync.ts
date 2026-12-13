export interface TrainingReplaySyncBridgeOptions {
  currentUid: () => string | undefined
  syncPending: () => Promise<void>
  onError?: (error: unknown) => void
}

/**
 * Bridges the replay uploader's browser event to the training journal queue.
 * Two serialized passes are intentional: the first may be an already-running
 * queue pass, while the second must start after it and observe the new marker.
 */
export function createTrainingReplaySyncHandler(
  options: TrainingReplaySyncBridgeOptions,
): (event: Event) => void {
  return event => {
    const detail = (event as CustomEvent<{ uid?: unknown }>).detail
    if (!detail || typeof detail.uid !== 'string' || detail.uid !== options.currentUid()) return
    void options.syncPending()
      .then(() => options.syncPending())
      .catch(error => options.onError?.(error))
  }
}
