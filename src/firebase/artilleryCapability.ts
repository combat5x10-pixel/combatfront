import { get, ref } from 'firebase/database'
import { db } from './config'
import { createCapabilityCache } from './capabilityCache'
// Like terrainRulesV1: only the matching Firebase rules release enables this
// empty read-only capability. Unknown/unavailable means legacy payloads.
const capability=createCapabilityCache(()=>get(ref(db, '_capabilities/artilleryMetricsV1')))
export const firebaseArtilleryReady=capability.ready
export const firebaseArtilleryAvailableNow=capability.current
