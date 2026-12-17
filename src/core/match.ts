import { isBattleScenario } from './scenario'
import {
  FIXED_TICK_MS,
  PROTOCOL_REVISION,
  RULES_REVISION,
  DEFAULT_BASE_TROOPS,
  DEFAULT_RESERVE,
  type FieldRulesChoice,
  type MatchConfig,
  type Side,
  isFieldRulesMode,
  isMatchForces,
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
    && (config.fieldRules === undefined || isFieldRulesMode(config.fieldRules))
    // Scenarios set their own placements and reserves; brigade sectors use the brigade model.
    && (config.forces === undefined || isMatchForces(config.forces) && config.scenario === undefined && typeof config.mapId === 'string' && !config.mapId.startsWith('brigade-'))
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

/** Apply the pre-battle rule mode. Classic leaves the config byte-for-byte unchanged. */
export function withFieldRules(config: MatchConfig, choice: FieldRulesChoice | undefined): MatchConfig {
  const {fieldRules:_, ...rest} = config
  return isFieldRulesMode(choice) ? {...rest, fieldRules: choice} : rest
}

/** Mode of a recorded battle: records without the field are classic. */
export function fieldRulesChoice(value: {fieldRules?: unknown} | null | undefined): FieldRulesChoice {
  return isFieldRulesMode(value?.fieldRules) ? value!.fieldRules as FieldRulesChoice : 'classic'
}

/** Effective starting forces of a battle; configs without `forces` use the historical numbers. */
export function matchForces(config: Pick<MatchConfig, 'forces'>): {baseTroops: number; reserve: number} {
  return isMatchForces(config.forces)
    ? {baseTroops: config.forces.baseTroops, reserve: config.forces.reserve}
    : {baseTroops: DEFAULT_BASE_TROOPS, reserve: DEFAULT_RESERVE}
}

/** Apply the chosen starting forces. The default pair (and any scenario battle)
 * leaves the config byte-for-byte unchanged. */
export function withForces(config: MatchConfig, forces: {baseTroops: number; reserve: number} | undefined): MatchConfig {
  const {forces:_, ...rest} = config
  const candidate = forces ? {revision: 1 as const, baseTroops: forces.baseTroops, reserve: forces.reserve} : undefined
  return isMatchForces(candidate) && !rest.scenario ? {...rest, forces: candidate} : rest
}
