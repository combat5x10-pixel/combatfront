// Compare the live state, without JSON round-tripping it. Previous output
// strings and simulation garbage must not choose a different GC phase for
// each build. Collection is explicit and reported, and checkpointMs gates its
// cost together with stringify. Allocation/GC caused by stringify stays timed.
export function sampleSerialization(state, {
  collect = globalThis.gc,
  now = () => performance.now(),
  heap = () => process.memoryUsage().heapUsed,
} = {}) {
  if (typeof collect !== 'function') throw Error('Serialization benchmark requires --expose-gc')
  const serializationSamples = []
  let json
  for (let i = 0; i < 7; i++) {
    json = undefined
    const gcStart = now()
    collect()
    const gcMs = now() - gcStart
    const liveHeapBytes = heap()
    const start = now()
    json = JSON.stringify(state)
    const serializeMs = now() - start
    serializationSamples.push({serializeMs,gcMs,checkpointMs:gcMs+serializeMs,liveHeapBytes})
  }
  const median = key => serializationSamples.map(sample => sample[key]).sort((a,b) => a-b)[3]
  return {json,serializeMs:median('serializeMs'),checkpointMs:median('checkpointMs'),
    gcMs:median('gcMs'),liveHeapBytes:median('liveHeapBytes'),serializationSamples}
}
