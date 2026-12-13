import { isBattleScenario } from './scenario'
import {
  FIXED_TICK_MS,
  PROTOCOL_REVISION,
  RULES_REVISION,
  type MatchConfig,
  type Side,
} from './types'
import { getMapDefinition, isMapId } from './maps/catalog'
import type { MapId } from './maps/types'

function randomSeed(): number {
  const values = new Uint32Array(1)
  crypto.getRandomValues(values)
  return values[0] >>> 0
}

export function createMatchConfig(mapId: MapId, hostSide: Side, seed = randomSeed()): MatchConfig {
  return {
    protocolRevision: PROTOCOL_REVISION,
    rulesRevision: RULES_REVISION,
    mapId,
    mapRevision: getMapDefinition(mapId).revision,
    seed: seed >>> 0,
    tickMs: FIXED_TICK_MS,
    hostSide,
    terrainRules: 2,
    logisticsRules: 1,
  }
}

export function isSupportedMatchConfig(value: unknown): value is MatchConfig {
  if (!value || typeof value !== 'object') return false
  const config = value as Partial<MatchConfig>
  return config.protocolRevision === PROTOCOL_REVISION
    && config.rulesRevision === RULES_REVISION
    && (config.terrainRules === undefined || config.terrainRules === 1 || config.terrainRules === 2)
    && (config.battleLimits === undefined || config.battleLimits === 1)
    && (config.logisticsRules === undefined || config.logisticsRules === 1)
    && (config.artilleryMobility === undefined || config.artilleryMobility === 1 && typeof config.mapId === 'string' && config.mapId.startsWith('brigade-'))
    && (config.academyCommanderId === undefined || /^(friendly|enemy):[0-8]$/.test(config.academyCommanderId))
    && (config.scenario === undefined || isBattleScenario(config.scenario) && config.scenario.mapId === config.mapId)
    && isMapId(config.mapId)
    && config.mapRevision === getMapDefinition(config.mapId).revision
    && Number.isInteger(config.seed)
    && typeof config.seed === 'number'
    && config.tickMs === FIXED_TICK_MS
    && (config.hostSide === 'blue' || config.hostSide === 'red')
}

/** Existing Firebase rooms keep their deployed rule schema until its separate migration. */
export function createLegacyMatchConfig(mapId: MapId, hostSide: Side, seed = randomSeed()): MatchConfig {
  const {terrainRules:_,logisticsRules:__,...config}=createMatchConfig(mapId,hostSide,seed)
  return config
}
