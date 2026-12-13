import type { ChampionshipMatch } from './championship'
import type { TournamentParticipantId } from './benchmarks'

export interface ChampionshipRecordHolder {
  commander: TournamentParticipantId
  value: number
  matchIndex?: number
  measured: number
  played: number
}
export interface ChampionshipRecord {
  id: string
  title: string
  unit: 'troops' | 'seconds'
  holders: ChampionshipRecordHolder[]
}
const measured = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0

/** Only completed full battles count. Missing historical measurements are not
 * zeroes. Averages use measured games and expose their sample size; equal
 * records retain every holder, irrespective of the result-list filter. */
export function championshipRecords(matches: readonly ChampionshipMatch[]): ChampionshipRecord[] {
  const artillery: ChampionshipRecordHolder[] = [], losses: ChampionshipRecordHolder[] = []
  const victories: ChampionshipRecordHolder[] = [], inflicted: ChampionshipRecordHolder[] = []
  const totals = new Map<TournamentParticipantId, { played: number; losses: number[]; artillery: number[]; inflicted: number[] }>()
  for (const { bout, winner } of matches) {
    if (bout.matchRules !== 'objective-v1' || !bout.winner || !['captured', 'destroyed', 'simultaneous', 'exhausted'].includes(bout.endReason ?? '')) continue
    for (const side of ['blue', 'red'] as const) {
      const commander = bout.fixture[side], metric = bout[side], opponent = bout[side === 'blue' ? 'red' : 'blue']
      const total = totals.get(commander) ?? { played: 0, losses: [], artillery: [], inflicted: [] }
      total.played++; totals.set(commander, total)
      const entry = (value: number): ChampionshipRecordHolder => ({ commander, value, matchIndex: bout.fixture.index, measured: 1, played: 1 })
      if (measured(metric.losses)) {
        total.losses.push(metric.losses)
        if (winner === side) losses.push(entry(metric.losses))
      }
      if (measured(metric.artilleryCasualties)) { total.artillery.push(metric.artilleryCasualties); artillery.push(entry(metric.artilleryCasualties)) }
      if (measured(opponent.losses)) { inflicted.push(entry(opponent.losses)); total.inflicted.push(opponent.losses) }
      if (winner === side && measured(bout.seconds) && bout.seconds > 0) victories.push(entry(bout.seconds))
    }
  }
  const averages = (key: 'losses' | 'artillery'): ChampionshipRecordHolder[] => [...totals].flatMap(([commander, total]) => total[key].length
    ? [{ commander, value: total[key].reduce((a, b) => a + b, 0) / total[key].length, measured: total[key].length, played: total.played }]
    : [])
  const record = (id: string, title: string, candidates: ChampionshipRecordHolder[], lowest = false, unit: ChampionshipRecord['unit'] = 'troops'): ChampionshipRecord => {
    const best = candidates.length ? (lowest ? Math.min : Math.max)(...candidates.map(row => row.value)) : null
    return { id, title, unit, holders: candidates.filter(row => best !== null && Math.abs(row.value - best) < 1e-6) }
  }
  return [
    record('inflicted-total', 'Больше всего уничтожено противников за сезон', [...totals].flatMap(([commander, total]) => total.inflicted.length
      ? [{ commander, value: total.inflicted.reduce((sum,value) => sum+value,0), measured: total.inflicted.length, played: total.played }] : [])),
    record('inflicted', 'Больше всего уничтожено противников за бой', inflicted),
    record('artillery', 'Поражено артиллерией за бой', artillery),
    record('artillery-average', 'Артиллерия: в среднем за бой', averages('artillery')),
    record('losses', 'Минимум потерь в победном бою', losses, true),
    record('losses-average', 'Минимум потерь в среднем за бой', averages('losses'), true),
    record('fastest', 'Самая быстрая победа', victories, true, 'seconds'),
  ]
}
