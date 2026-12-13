import type {Side} from './types'
import {isWorkshopMapId, type MapId} from './maps/types'

export interface BattleScenario {
  version: 1
  mapId: MapId
  placements: {side: Side; cell: number; troops: number}[]
  reserves: Record<Side, number>
  objective: 'capture' | 'eliminate' | 'timed'
  timeLimitSeconds?: number
}

// Keep even a fully merged army and the scenario clock representable in a snapshot.
export const SCENARIO_TROOP_MAX = 1_000_000_000
export const SCENARIO_TIME_MAX = 86_400

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}
export function isBattleScenario(s: unknown): s is BattleScenario {
  if (!record(s) || s.version !== 1 || typeof s.mapId !== 'string'
    || !(/^(flat|valley|highlands|ravines|mining|floodplain)-v1$/.test(s.mapId) || /^brigade-[0-8]$/.test(s.mapId) || isWorkshopMapId(s.mapId))
    || Object.keys(s).some(k => !['version','mapId','placements','reserves','objective','timeLimitSeconds'].includes(k))
    || (s.objective !== 'capture' && s.objective !== 'eliminate' && s.objective !== 'timed')
    || (s.objective === 'timed' ? !integer(s.timeLimitSeconds,1,SCENARIO_TIME_MAX) : s.timeLimitSeconds !== undefined)
    || !Array.isArray(s.placements) || s.placements.length > 400
    || !record(s.reserves) || Object.keys(s.reserves).length !== 2
    || !integer(s.reserves.blue,0,SCENARIO_TROOP_MAX) || !integer(s.reserves.red,0,SCENARIO_TROOP_MAX)) return false
  const seen = new Set<string>()
  const totals = {blue:s.reserves.blue, red:s.reserves.red}
  for (const p of s.placements) {
    if (!record(p) || Object.keys(p).length !== 3 || (p.side !== 'blue' && p.side !== 'red')
      || !integer(p.cell,0,199) || !integer(p.troops,1,SCENARIO_TROOP_MAX)) return false
    const key = p.side + p.cell
    if (seen.has(key)) return false
    seen.add(key)
    totals[p.side] += p.troops
  }
  return totals.blue <= SCENARIO_TROOP_MAX && totals.red <= SCENARIO_TROOP_MAX
}
export function sameBattleScenario(a: BattleScenario | undefined, b: BattleScenario | undefined): boolean {
  if (!a || !b) return a === b
  return a.version === b.version && a.mapId === b.mapId && a.objective === b.objective
    && a.timeLimitSeconds === b.timeLimitSeconds && a.reserves.blue === b.reserves.blue && a.reserves.red === b.reserves.red
    && a.placements.length === b.placements.length && a.placements.every((p,i) => {
      const q = b.placements[i]
      return p.side === q.side && p.cell === q.cell && p.troops === q.troops
    })
}
export function scenarioObjectiveLabel(s: BattleScenario): string {
  if (s.objective === 'capture') return 'Захват вражеской артиллерии'
  if (s.objective === 'eliminate') return 'Уничтожение всех наземных сил и исчерпание резервов противника'
  const seconds = s.timeLimitSeconds!
  return 'Победа по численности наземных войск через ' + (seconds % 60 === 0 ? seconds / 60 + ' мин' : seconds + ' с')
}
