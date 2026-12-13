// Relative CPU guard: run before/after on the same host. It is not a claim about
// phone FPS. Floors allow timer/GC noise on tiny workloads; CI uses three runs.
export function comparePerformance(before, after, options = {}) {
  const ratio = options.ratio ?? 1.35
  if (!Number.isFinite(ratio) || ratio < 1) throw Error('Invalid performance ratio')
  const failures = []
  const previous = new Map(before.map(row => [row.name, row]))
  const current = new Map(after.map(row => [row.name, row]))
  for (const [name, old] of previous) {
    const next = current.get(name)
    if (!next) { failures.push(`${name}: workload missing`); continue }
    if (next.sha256 !== old.sha256 || next.ticks !== old.ticks) failures.push(`${name}: simulation or replay changed`)
    const metrics=[['meanMs',1],['p95Ms',2],['serializeMs',5]]
    // Older recorded fixtures have no checkpoint metric. Once either side
    // reports it, both must supply it: moving GC outside stringify cannot hide
    // a regression in the total checkpoint cost.
    if ('checkpointMs' in old || 'checkpointMs' in next) metrics.push(['checkpointMs',5])
    for (const [metric, floor] of metrics) {
      const limit = Math.max(old[metric] * ratio, old[metric] + floor)
      if (!Number.isFinite(old[metric]) || !Number.isFinite(next[metric]) || next[metric] > limit) failures.push(`${name}: ${metric} ${next[metric]} exceeds ${limit}`)
    }
    if (!Number.isFinite(next.bytes) || next.bytes > old.bytes) failures.push(`${name}: saved state grew`)
  }
  for (const name of current.keys()) if (!previous.has(name)) failures.push(`${name}: baseline missing`)
  if (!previous.size) failures.push('No benchmark workloads')
  return failures
}

/** Changed decisions have their own deterministic repeated-run check. Compare
 * their cost against the same physical scenarios under the preserved legacy
 * controller; never substitute these hashes into the historical equivalence
 * gate above. Saves may differ with troop routes, but growth stays bounded by
 * the same 35% budget as CPU. Both sides retain the 1800-tick cap or a real
 * terminal state; a changed victory time is not a CPU optimization. */
export function comparePolicyPerformance(legacy, current) {
  const failures = [], previous = new Map(legacy.map(row => [row.name, row]))
  for (const row of current) {
    const old = previous.get(row.name)
    if (!old) { failures.push(`${row.name}: policy baseline missing`); continue }
    previous.delete(row.name)
    if (!Number.isSafeInteger(row.ticks) || row.ticks < 1 || row.ticks > 1800 || row.ticks < 1800 && row.terminal !== true) failures.push(`${row.name}: policy workload incomplete`)
    if (!/^[a-f0-9]{64}$/.test(row.sha256)) failures.push(`${row.name}: policy state hash missing`)
    const metrics=[['meanMs',1],['p95Ms',2],['serializeMs',5]]
    if ('checkpointMs' in old || 'checkpointMs' in row) metrics.push(['checkpointMs',5])
    for (const [metric, floor] of metrics) {
      const limit = Math.max(old[metric] * 1.35, old[metric] + floor)
      if (!Number.isFinite(old[metric]) || !Number.isFinite(row[metric]) || row[metric] > limit) failures.push(`${row.name}: new policy ${metric} ${row[metric]} exceeds ${limit}`)
    }
    if (!Number.isFinite(old.bytes) || !Number.isFinite(row.bytes) || row.bytes > old.bytes * 1.35) failures.push(`${row.name}: new policy saved state exceeds growth budget`)
  }
  if (previous.size || !current.length) failures.push('New policy workloads missing')
  return failures
}
