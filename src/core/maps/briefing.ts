import { getMapDefinition } from './catalog'
import {
  BRIDGE_EXPOSURE_MULTIPLIER,
  BRIDGE_SPEED_MULTIPLIER,
  DIRECT_COVER,
  FORD_EXPOSURE_MULTIPLIER,
  FORD_SPEED_MULTIPLIER,
  HEIGHT_ADVANTAGE_METRES,
  HEIGHT_ATTACK_MULTIPLIER,
  HEIGHT_OBSERVATION_BONUS,
  ROAD_SPEED_MULTIPLIER,
  TERRAIN_SPEED,
  terrainKindFromLayers,
} from './terrain'
import type { MapId, TerrainKind } from './types'

export interface TerrainBriefingRow {
  kind: TerrainKind | 'road'
  name: string
  movementPercent: number
  directDamagePercent: number
  artilleryDamagePercent: number
  constructionPercent: number
}

export interface MapBriefing {
  elevationMin: number
  elevationMax: number
  terrainCounts: Record<TerrainKind, number>
  terrainRows: TerrainBriefingRow[]
  riverEdges: number
  bridges: number
  fords: number
  blockedCrossings: number
  heightThresholdM: number
  heightFirePercent: number
  heightObservationCells: number
  bridgeSpeedPercent: number
  bridgeExposurePercent: number
  fordSpeedPercent: number
  fordExposurePercent: number
}

const percent = (value: number): number => Math.round(value * 100)

export function getMapBriefing(mapId: MapId): MapBriefing {
  const map = getMapDefinition(mapId)
  const elevations = map.cells.map(cell => cell.elevationM)
  const terrainCounts: Record<TerrainKind, number> = {
    open: 0,
    forest: 0,
    ruins: 0,
    wetland: 0,
  }
  for (const cell of map.cells) terrainCounts[terrainKindFromLayers(cell)]++

  const terrainRows: TerrainBriefingRow[] = [
    {
      kind: 'open', name: 'Открытая местность',
      movementPercent: percent(TERRAIN_SPEED.open),
      directDamagePercent: percent(DIRECT_COVER.open),
      artilleryDamagePercent: 100,
      constructionPercent: 100,
    },
    {
      kind: 'forest', name: 'Лес',
      movementPercent: percent(TERRAIN_SPEED.forest),
      directDamagePercent: percent(DIRECT_COVER.forest),
      artilleryDamagePercent: 90,
      constructionPercent: 100,
    },
    {
      kind: 'ruins', name: 'Руины',
      movementPercent: percent(TERRAIN_SPEED.ruins),
      directDamagePercent: percent(DIRECT_COVER.ruins),
      artilleryDamagePercent: 75,
      constructionPercent: 115,
    },
    {
      kind: 'wetland', name: 'Заболоченность',
      movementPercent: percent(TERRAIN_SPEED.wetland),
      directDamagePercent: percent(DIRECT_COVER.wetland),
      artilleryDamagePercent: 100,
      constructionPercent: 150,
    },
    {
      kind: 'road', name: 'Дорога',
      movementPercent: percent(ROAD_SPEED_MULTIPLIER),
      directDamagePercent: 100,
      artilleryDamagePercent: 100,
      constructionPercent: 100,
    },
  ]
  const riverEdges = map.edges.filter(edge => edge.barrier === 'river')
  const bridges = riverEdges.filter(edge => edge.crossing === 'bridge').length
  const fords = riverEdges.filter(edge => edge.crossing === 'ford').length

  return {
    elevationMin: Math.min(...elevations),
    elevationMax: Math.max(...elevations),
    terrainCounts,
    terrainRows,
    riverEdges: riverEdges.length,
    bridges,
    fords,
    blockedCrossings: riverEdges.filter(edge => edge.crossing === null).length,
    heightThresholdM: HEIGHT_ADVANTAGE_METRES,
    heightFirePercent: percent(HEIGHT_ATTACK_MULTIPLIER),
    heightObservationCells: HEIGHT_OBSERVATION_BONUS,
    bridgeSpeedPercent: percent(BRIDGE_SPEED_MULTIPLIER),
    bridgeExposurePercent: percent(BRIDGE_EXPOSURE_MULTIPLIER),
    fordSpeedPercent: percent(FORD_SPEED_MULTIPLIER),
    fordExposurePercent: percent(FORD_EXPOSURE_MULTIPLIER),
  }
}
