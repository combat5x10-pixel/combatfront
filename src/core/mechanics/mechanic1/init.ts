import { troopsToTier } from './unit-tier'
import { isBattleScenario } from '../../scenario'
import { createArtilleryCounters } from '../../artilleryMetrics'
import { emptyIntel } from './terrain-experiment'
import { emptyFieldWorks, fieldWorksEnabled } from './fortification'
import { GRID } from './config'
import type { GameState, Artillery, Base, Side, Outpost } from './game-types'
import type { GameInitContext } from '../../types'
import { createMatchConfig } from '../../match'
import { deterministicHash } from '../../deterministic'

export function initGameState(mySide: Side, context?: GameInitContext): GameState {
  const match = context?.match ?? createMatchConfig('flat-v1', mySide, 0x51a7c0de)
  const cx = Math.floor(GRID.cols / 2) // = 5, center column

  // Blue artillery: bottom row, random column
  const blueArt: Artillery = {
    id: 'blue-art',
    side: 'blue',
    x: deterministicHash(match.seed, 'blue-art') % GRID.cols,
    y: GRID.rows - 1,
    hp: 9,
    moving: false,
    targetX: null,
    targetY: null,
    visible: false,
    suppressed: false,
    redeployTimer: 0,
    neutralizedBy: null,
  }

  // Red artillery: top row, random column
  const redArt: Artillery = {
    id: 'red-art',
    side: 'red',
    x: deterministicHash(match.seed, 'red-art') % GRID.cols,
    y: 0,
    hp: 9,
    moving: false,
    targetX: null,
    targetY: null,
    visible: false,
    suppressed: false,
    redeployTimer: 0,
    neutralizedBy: null,
  }

  // Blue bases near bottom: 3 in a row at y=13 + 1 above at y=12
  const blueBases: Base[] = [
    { id: 'blue-base-0', side: 'blue', x: cx - 1, y: GRID.rows - 3, troops: 25, lastRegen: 0, withdrawalLocked: false },
    { id: 'blue-base-1', side: 'blue', x: cx,     y: GRID.rows - 3, troops: 25, lastRegen: 0, withdrawalLocked: false },
    { id: 'blue-base-2', side: 'blue', x: cx + 1, y: GRID.rows - 3, troops: 25, lastRegen: 0, withdrawalLocked: false },
    { id: 'blue-base-3', side: 'blue', x: cx,     y: GRID.rows - 4, troops: 25, lastRegen: 0, withdrawalLocked: false },
  ]

  // Red bases near top: 3 in a row at y=2 + 1 below at y=3
  const redBases: Base[] = [
    { id: 'red-base-0', side: 'red', x: cx - 1, y: 2, troops: 25, lastRegen: 0, withdrawalLocked: false },
    { id: 'red-base-1', side: 'red', x: cx,     y: 2, troops: 25, lastRegen: 0, withdrawalLocked: false },
    { id: 'red-base-2', side: 'red', x: cx + 1, y: 2, troops: 25, lastRegen: 0, withdrawalLocked: false },
    { id: 'red-base-3', side: 'red', x: cx,     y: 3, troops: 25, lastRegen: 0, withdrawalLocked: false },
  ]

  // Chosen starting forces (17.12.2026); scenarios place their own troops below.
  if (match.forces && !match.scenario) for (const base of [...blueBases, ...redBases]) base.troops = match.forces.baseTroops

  const outposts: Outpost[] = []
  if (match.scenario) {
    if (!isBattleScenario(match.scenario) || match.scenario.mapId !== match.mapId) throw new Error('Сценарий не соответствует карте или правилам боя.')
    for (const base of [...blueBases, ...redBases]) base.troops = 0
    for (const {side,cell,troops} of match.scenario.placements) {
      const x = cell % GRID.cols, y = Math.floor(cell / GRID.cols)
      const base = (side === 'blue' ? blueBases : redBases).find(b => b.x === x && b.y === y)
      if (base) base.troops = troops
      else {
        const level = troopsToTier(troops)
        outposts.push({id:'scenario-' + side + '-' + cell, side, x, y, troops, level, range:level, size:level,
          ready:true, buildTimer:0, buildDuration:0, connected:true, withdrawalLocked:false})
      }
    }
  }
  return {
    ...(match.battleLimits===1||match.scenario?{battleBudget:{revision:1 as const,used:{blue:0,red:0}}}:{}),
    ...((match.terrainRules === 1 || match.terrainRules === 2) ? {fieldIntel: emptyIntel()} : {}),
    ...(fieldWorksEnabled(match) ? {fieldWorks: emptyFieldWorks()} : {}),
    phase: 'playing',
    time: 0,
    gameTime: 0,
    tick: 0,
    mySide,
    match,
    blueBases,
    redBases,
    blueArt,
    redArt,
    outposts,
    columns: [],
    projectiles: [],
    blueArtReload: 0,
    redArtReload: 0,
    troopPercent: 100,
    stats: {
      artillery: createArtilleryCounters(),
      enemyKilled: 0,
      playerKilled: 0,
      casualties: { blue: 0, red: 0 },
      artShots: 0,
      outpostsBuilt: 0,
      gameStartTime: Date.now(),
    },
    winner: null,
    endReason: null,
    nextEntitySeq: { blue: 0, red: 0 },
    damageNumbers: [],
    combatFlashes: [],
    dragFrom: null,
    dragTo: null,
    dragPath: null,
    dragPathBlocked: false,
    selectedBaseId: null,
    lastTap: null,
  }
}
