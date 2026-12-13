import type { BattleRecord } from '../types'

export function scenarioOutcomeText(record: Pick<BattleRecord,'reason'|'outcome'>): string {
  const draw = record.outcome === 'draw'
  const won = record.outcome === 'victory'
  if (record.reason === 'eliminated') {
    if (draw) return 'Ничья. Обе стороны исчерпали наземные силы и резервы.'
    return won ? 'Вы победили. Наземные силы и резервы противника исчерпаны.'
      : 'Поражение. Ваши наземные силы и резервы исчерпаны.'
  }
  if (record.reason === 'time-limit') {
    if (draw) return 'Ничья. К концу времени численность наземных войск сторон оказалась равной.'
    return won ? 'Вы победили. К концу времени у вас осталось больше наземных войск на карте.'
      : 'Поражение. К концу времени у противника осталось больше наземных войск на карте.'
  }
  return ''
}
