import { createLegacyMatchConfig, createMatchConfig } from '../core/match'
import type { MapId, MatchConfig, Side } from '../core/types'

/** A separately deployed V2 capability opts only newly created rooms into V2.
 * V1 readiness alone retains the old schema; existing room configs are immutable. */
export function createFirebaseMatchConfig(mapId: MapId, side: Side, terrainV1Ready: boolean, seed?: number, terrainV2Ready = false): MatchConfig {
  if (terrainV2Ready) return createMatchConfig(mapId, side, seed)
  const config = createLegacyMatchConfig(mapId, side, seed)
  return terrainV1Ready ? { ...config, terrainRules: 1 } : config
}
