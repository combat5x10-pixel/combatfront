import { replayFrameStateHash } from './replayChunks'
import type { ReplayFrame } from '../types'

/** Compatibility with the existing strict Firebase schema. Applied only to a
 * remote copy; full local simulation, archives and D1 reports keep telemetry. */
export function artilleryFirebasePayload<T>(value: T, schemaReady: boolean): T {
  const hasReplayVersion=(input:unknown):boolean=>{
    if(!input||typeof input!=='object')return false
    if(Array.isArray(input))return input.some(hasReplayVersion)
    const source=input as Record<string,unknown>
    return source.terrainRules===1&&(Array.isArray(source.frames)||Array.isArray(source.forces))
      ||Object.values(source).some(hasReplayVersion)
  }
  if(schemaReady&&!hasReplayVersion(value))return value
  // Terrain V1 recordings have an implicit version in the deployed Firebase schema.
  // New V2 training recordings use the Sites archive and must never enter this adapter.
  function clean(input: unknown): unknown {
    if (Array.isArray(input)) return input
      .filter(item => schemaReady || !item || typeof item !== 'object' || (item as {type?: string}).type !== 'artillery-impact')
      .map(clean)
    if (!input || typeof input !== 'object') return input
    const output: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(input)) {
      if (key === 'terrainRules' && child === 1 && (Array.isArray((input as Record<string,unknown>).frames) || Array.isArray((input as Record<string,unknown>).forces))) continue
      if (!schemaReady && (key === 'artilleryMetrics' || key === 'targetKind')) continue
      if (!schemaReady && key === 'artillery' && child && typeof child === 'object' && !Array.isArray(child)) continue
      output[key] = clean(child)
    }
    // A frame checksum covers its exact payload. Never send a hash belonging
    // to the enriched local frame alongside the smaller cloud frame.
    if (Array.isArray(output.forces) && Array.isArray(output.artillery) && typeof output.tick === 'number' && typeof output.stateHash === 'string') {
      output.stateHash = replayFrameStateHash(output as unknown as ReplayFrame)
    }
    return output
  }
  return clean(value) as T
}
