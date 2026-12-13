import { scenarioOutcomeText } from './scenarioOutcome'
import type { Side } from '@core/types'
import type { BattleRecord, ReplayFrame, ReplayRecording } from '../types'
import { battleLocation } from './battleLocation'

export interface BattleOverview {
  conclusion: string
  course: string[]
  balance: Array<{ label: string; own: number; enemy: number }>
  recommendations: string[]
}

const stamp = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
function strength(frame: ReplayFrame, side: Side) {
  const forces = frame.forces.filter(p => p.side === side && p.troops > 0)
  const bases = forces.filter(p => p.kind === 'base').reduce((sum, p) => sum + p.troops, 0)
  const field = forces.filter(p => p.kind !== 'base').reduce((sum, p) => sum + p.troops, 0)
  return { total: Math.round(bases + field), bases: Math.round(bases), field: Math.round(field) }
}

/** Whole-battle observations. Loss counters, not disappearing/split groups,
 * measure casualties. Descriptive replay hindsight is separate from advice. */
export function battleOverview(recording: ReplayRecording, record: BattleRecord): BattleOverview {
  const frames = recording.frames.filter(f => f.seconds <= recording.durationSeconds)
  const first = frames[0], last = frames.at(-1)
  if (!first || !last || frames.length < 2) return {
    conclusion: `В итоговой сводке зафиксированы ${Math.round(record.ownLosses)} ваших потерь и ${Math.round(record.enemyLosses)} потерь противника. ${scenarioOutcomeText(record) || (record.reason === 'exhausted' ? 'У обеих сторон исчерпаны наземные силы и пополнения; артиллерия сохранена, объявлена ничья.' : record.reason === 'captured' ? 'Условием завершения стал захват артиллерии.' : record.reason === 'destroyed' ? 'Условием завершения стало уничтожение сил одной из сторон.' : record.reason === 'abandoned' ? 'Бой был прекращён.' : 'Зафиксировано одновременное завершение боя обеими сторонами.')} Размен потерь сам по себе не объясняет результат; точные маршруты без записи перемещений не восстанавливаются.`,
    course: [], balance: [{ label: 'Потери за весь бой', own: Math.round(record.ownLosses), enemy: Math.round(record.enemyLosses) }], recommendations: [],
  }
  const side = record.side, enemy: Side = side === 'blue' ? 'red' : 'blue'
  const ownStart = strength(first, side), enemyStart = strength(first, enemy)
  const ownEnd = strength(last, side), enemyEnd = strength(last, enemy)
  const complete = recording.recoveredFromSeconds == null && first.seconds <= 1
    && last.seconds >= record.durationSeconds - 1
  const endLabel = complete ? 'К завершению' : `В последнем кадре ${stamp(last.seconds)}`
  const balance = [
    { label: first.seconds <= 1 ? 'На старте' : `В ${stamp(first.seconds)}`, own: ownStart.total, enemy: enemyStart.total },
    { label: `${endLabel}: всего`, own: ownEnd.total, enemy: enemyEnd.total },
    { label: 'Из них на базах', own: ownEnd.bases, enemy: enemyEnd.bases },
    { label: 'Из них в поле', own: ownEnd.field, enemy: enemyEnd.field },
    { label: 'Потери за весь бой', own: Math.round(record.ownLosses), enemy: Math.round(record.enemyLosses) },
  ]
  const totalLoss = Math.round(record.ownLosses + record.enemyLosses)
  const difference = Math.round(record.ownLosses - record.enemyLosses)
  const equalStart = Math.abs(ownStart.total - enemyStart.total) <= Math.max(3, ownStart.total * .1)
  const opening = first.seconds <= 1
    ? equalStart ? 'Бой начался при примерно равных силах.'
      : `На старте у вас было ${ownStart.total} бойцов, у противника — ${enemyStart.total}; численное преимущество было ${ownStart.total > enemyStart.total ? 'у вас' : 'у противника'}.`
    : `Начало боя не записано; обзор начинается с ${stamp(first.seconds)}.`
  const attrition = totalLoss < 5 ? 'Заметного размена потерями в итоговой сводке нет.'
    : Math.abs(difference) <= Math.max(3, totalLoss * .05)
      ? 'Потери сторон близки; по одному размену нельзя объяснить результат.'
      : `Размен потерями был ${difference > 0 ? 'в пользу противника' : 'в вашу пользу'}: ${record.ownLosses} ваших против ${record.enemyLosses} его бойцов. Разница — ${Math.abs(difference)}.`
  const ending = record.outcome === 'abandoned'
    ? `Бой прекращён; это не победа одной из сторон на поле. ${endLabel} оставалось ${ownEnd.total} ваших и ${enemyEnd.total} вражеских бойцов.`
    : `${endLabel} оставалось ${ownEnd.total} ваших и ${enemyEnd.total} вражеских бойцов.`
  const course: string[] = []
  const atTime = (seconds: number) => frames.find(f => f.seconds >= seconds) ?? last
  const deployment = atTime(Math.min(first.seconds + 20, first.seconds + (last.seconds - first.seconds) / 3))
  const deployed = strength(deployment, side), deployedEnemy = strength(deployment, enemy)
  course.push(`Развёртывание, ${stamp(deployment.seconds)}. В поле выведено ${deployed.field} ваших бойцов против ${deployedEnemy.field}; на ваших базах осталось ${deployed.bases}.`)

  // A bounded sliding window identifies a material change over a sustained
  // interval, rather than promoting a 2-to-4 troop reinforcement to the headline.
  let startIndex = 0
  let window: { start: ReplayFrame; end: ReplayFrame; own: number; enemy: number; score: number } | null = null
  for (let i = 1; i < frames.length; i++) {
    while (startIndex + 1 < i && frames[i].seconds - frames[startIndex + 1].seconds >= 30) startIndex++
    const a = frames[startIndex], b = frames[i]
    if (!a.casualties || !b.casualties || b.seconds - a.seconds < 8 || b.seconds - a.seconds > 35) continue
    const own = Math.max(0, b.casualties[side] - a.casualties[side])
    const foe = Math.max(0, b.casualties[enemy] - a.casualties[enemy])
    const score = Math.abs(own - foe) + (own + foe) * .1
    if (!window || score > window.score) window = { start: a, end: b, own, enemy: foe, score }
  }
  const recommendations: string[] = []
  if (window && window.own + window.enemy >= Math.max(8, totalLoss * .05)) {
    const own = Math.round(window.own), foe = Math.round(window.enemy)
    const during = strength(window.start, side)
    const enemyDuring = strength(window.start, enemy)
    course.push(`Наиболее заметный размен, ${stamp(window.start.seconds)}–${stamp(window.end.seconds)}. Вы потеряли ${own}, противник — ${foe}. В начале этого периода в поле было ${during.field} ваших против ${enemyDuring.field} вражеских бойцов, на ваших базах — ${during.bases}.`)
    // Army-wide reserves and losses alone cannot establish whether a local
    // reinforcement was necessary, available or useful. Advice belongs to the
    // investigated episode with an observed source, route and decision.
  }

  // Locate sustained troop presence across the replay (troop-seconds), not
  // the position of a single final survivor.
  const sectors = Array<number>(15).fill(0)
  let presence = 0, previous = first
  for (const frame of frames.slice(1)) {
    const elapsed = Math.max(0, frame.seconds - previous.seconds)
    const dt = elapsed <= 2 ? elapsed : 0
    for (const p of previous.forces) {
      if (p.kind === 'base' || p.troops <= 0) continue
      const lane = p.x <= 2 ? 0 : p.x >= 7 ? 2 : 1
      const depth = side === 'blue' ? p.y : 19 - p.y
      const band = depth >= 15 ? 4 : depth >= 11 ? 3 : depth >= 8 ? 2 : depth >= 5 ? 1 : 0
      const weight = p.troops * dt
      sectors[lane * 5 + band] += weight
      presence += weight
    }
    previous = frame
  }
  if (presence > 0) {
    const strongest = sectors.indexOf(Math.max(...sectors))
    const depth = [2, 6, 9, 12, 17][strongest % 5]
    const place = { col: [1, 5, 8][Math.floor(strongest / 5)], row: side === 'blue' ? depth : 19 - depth }
    course.push(`Наибольшее сосредоточение полевых сил в течение записи — ${battleLocation(place, side)}.`)
  }
  const ownGun = last.artillery.find(a => a.side === side)
  const enemyGun = last.artillery.find(a => a.side === enemy)
  const lostGun = ownGun && ownGun.hp <= 0 && first.artillery.some(a => a.side === side && a.hp > 0)
  const enemyLostGun = enemyGun && enemyGun.hp <= 0 && first.artillery.some(a => a.side === enemy && a.hp > 0)
  if (lostGun || enemyLostGun) {
    const loser = lostGun ? side : enemy
    const when = frames.find(f => f.artillery.some(a => a.side === loser && a.hp <= 0))!
    course.push(`В ${stamp(when.seconds)} ${lostGun ? 'ваша артиллерия' : 'артиллерия противника'} была выведена из строя. Это завершило возможность её огневой поддержки${record.reason === 'captured' ? ' и стало условием завершения боя' : ''}.`)
  }
  if (!complete) course.push(`Обзор охватывает только ${stamp(first.seconds)}–${stamp(last.seconds)}. Потери за весь бой взяты из итоговой сводки; пропущенные манёвры не восстанавливались.`)
  else if (frames.some((frame, i) => i > 0 && frame.seconds - frames[i - 1].seconds > 2)) {
    course.push('В записи есть промежутки без кадров. Изменения потерь между ними известны; расположение и манёвры внутри этих промежутков не оценивались.')
  }
  return { conclusion: [scenarioOutcomeText(record),opening,attrition,ending].filter(Boolean).join(' '), course, balance, recommendations }
}
