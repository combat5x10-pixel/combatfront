import { scenarioOutcomeText } from './scenarioOutcome'
import type { BattleRecord } from '../types'
import type { BattleHypothesis, BattleInvestigation, InvestigationEpisode } from './battleInvestigation'

export interface BattleVerdict {
  text: string
  confidence: 'direct' | 'assessment' | 'limited'
  factorIds: string[]
  episodeIds: string[]
}

const number = (n: number | undefined) => n == null ? '' : String(Math.round(n))
const lane = (episode?: InvestigationEpisode) => !episode ? 'на выбранном направлении'
  : episode.cell.col <= 2 ? 'на левом фланге' : episode.cell.col >= 7 ? 'на правом фланге' : 'в центре'

/** A judgement in player language. Coordinates and clocks belong in its evidence. */
export function explainBattleFactor(h: BattleHypothesis, inquiry: BattleInvestigation, record: BattleRecord): string {
  const own = h.side === record.side, subject = own ? 'вы' : 'противник'
  const m = h.measurements, position = lane(inquiry.episodes.find(e => e.id === h.episodeId))
  const mass = m?.committed == null ? '' : ` из ${number(m.committed)} бойцов`
  const balance = m?.committed != null && m.defenders != null ? ` (${number(m.contactStrength ?? m.committed)} против ${number(m.defenders)} в окрестности)` : ''
  switch (h.mechanism) {
    case 'concentration': return `${subject} ${own ? 'собрали' : 'собрал'} ударный кулак${mass}, ${own ? 'создали' : 'создал'} местный перевес${balance} и ${own ? 'преодолели' : 'преодолел'} оборону ${position}`
    case 'sector-breakthrough': return `${subject} ${own ? 'сосредоточили' : 'сосредоточил'} силы${mass} ${position}, ${own ? 'создали' : 'создал'} местный перевес${balance} и ${own ? 'нарастили' : 'нарастил'} силы за оборонительным рубежом${m?.forwardAfter != null ? ` до ${number(m.forwardAfter)} бойцов` : ''}`
    case 'uncovered-approach': return `${subject} ${own ? 'использовали' : 'использовал'} слабое прикрытие ${position} и ${own ? 'провели' : 'провёл'} группу${mass} в глубину, пока основные силы ${own ? 'противника' : 'вашей стороны'} находились в стороне от маршрута`
    case 'flanking-manoeuvre': return m?.forwardAfter != null
      ? `${subject} ${own ? 'использовали' : 'использовал'} слабое прикрытие ${position} и ${own ? 'вывели' : 'вывел'} силы в глубину, пока основные силы ${own ? 'противника' : 'вашей стороны'} находились на других направлениях`
      : `${subject} ${own ? 'обошли' : 'обошёл'} основные силы ${own ? 'противника' : 'вашей стороны'} ${position} и ${own ? 'перенесли' : 'перенёс'} угрозу за передний рубеж`
    case 'artillery-preparation': return `${subject} ${own ? 'ослабили' : 'ослабил'} артиллерией защитников на пути наступления${m?.artilleryLosses != null ? `, нанеся им ${number(m.artilleryLosses)} потерь` : ''}, после чего наземная группа прошла за их рубеж`
    case 'artillery-attrition': return `${subject} ${own ? 'добились' : 'добился'} преимущества огнём артиллерии: счёт уничтоженных ею бойцов — ${number(m?.artilleryLosses)}:${number(m?.opposingArtilleryLosses)} ${own ? 'в вашу пользу' : 'в пользу противника'}`
    case 'blocked-concentration': return `${own ? 'ваша' : 'вражеская'} ударная группа${mass} потеряла численность${m?.remaining != null ? ` до ${number(m.remaining)} бойцов` : ''}, не преодолев оборону`
    case 'advancing-disengagement': return `${subject} ${own ? 'вывели' : 'вывел'} основную часть группы из контакта и ${own ? 'продолжили' : 'продолжил'} наступление, оставив часть сил для прикрытия`
    case 'withdrawal': return `${subject} ${own ? 'сохранили' : 'сохранил'} основную группу, отведя её из контакта к своему тылу`
    case 'lateral-disengagement': return `${subject} ${own ? 'перенесли' : 'перенёс'} группу на другое направление после выхода из контакта`
  }
}

/** Select complementary explanations, not multiple labels for the same movement.
 * A successful local action on the losing side must never explain its defeat.
 * Counts alone cannot establish base suppression, encirclement or enemy intent. */
export function buildBattleVerdict(inquiry: BattleInvestigation, record: BattleRecord): BattleVerdict {
  const won = record.outcome === 'victory', lost = record.outcome === 'defeat'
  const empty = (text: string): BattleVerdict => ({ text, confidence: 'limited', factorIds: [], episodeIds: [] })
  const scenarioEnding = scenarioOutcomeText(record)
  if (scenarioEnding) return {text:scenarioEnding, confidence:'direct', factorIds:[], episodeIds:[]}
  if (record.outcome === 'draw' && record.reason === 'exhausted') return empty('Бой завершился вничью: у обеих сторон исчерпаны наземные силы и пополнения, артиллерия сохранена.')
  if (!won && !lost) return empty(record.outcome === 'draw' ? 'Бой завершился вничью. Ни одна сторона не добилась победы.' : 'Бой был прекращён. Итог не означает, что тактический замысел был доведён до результата.')
  // Disconnects and exits are outcomes, not retrospective evidence of tactical superiority.
  if (record.reason !== 'captured' && record.reason !== 'destroyed') return empty(`${won ? 'Вы победили' : 'Вы потерпели поражение'}: бой завершился досрочно. Ниже — оценка решений до его прекращения.`)
  const winner = won ? record.side : record.side === 'blue' ? 'red' : 'blue'
  const supported = inquiry.hypotheses.filter(h => h.status === 'supported')
  const candidates = supported.filter(h => h.side === winner && h.mechanism !== 'blocked-concentration'
    && ['direct', 'likely'].includes(h.outcomeConfidence ?? ''))
    .sort((a, b) => Number(b.id === inquiry.mainHypothesisId) - Number(a.id === inquiry.mainHypothesisId) || b.impact - a.impact)
  const factors: BattleHypothesis[] = []
  const family = (h: BattleHypothesis) => ['concentration', 'sector-breakthrough'].includes(h.mechanism) ? 'mass'
    : ['flanking-manoeuvre', 'uncovered-approach'].includes(h.mechanism) ? 'flank'
      : ['artillery-preparation', 'artillery-attrition'].includes(h.mechanism) ? 'artillery' : h.mechanism
  for (const h of candidates) {
    if (factors.some(p => family(p) === family(h))) continue
    factors.push(h)
    if (factors.length === 3) break
  }
  if (!factors.length) {
    // Give the best observed judgement without laundering a local action into a cause of victory.
    const local = supported.sort((a, b) => b.impact - a.impact)[0]
    const result = empty(`${won ? 'Вы победили.' : 'Вы потерпели поражение.'}${local ? ` В записанном эпизоде ${explainBattleFactor(local, inquiry, record)}. Полный вклад этого эпизода в исход по сохранившейся записи не установлен.` : ' В записи нет достаточных сведений о действиях сторон, чтобы объяснить причину исхода.'}`)
    if (local?.episodeId) result.episodeIds = [local.episodeId]
    return result
  }
  let text = `${won ? 'Вы победили' : 'Вы потерпели поражение'} потому что ${explainBattleFactor(factors[0], inquiry, record)}.`
  for (const h of factors.slice(1)) {
    const phrase = explainBattleFactor(h, inquiry, record)
    text += ` ${phrase[0].toUpperCase()}${phrase.slice(1)}.`
  }
  // The terminal episode stays as evidence. Reaching and taking the gun is the
  // mandatory end condition of every decided battle, not an explanation; the
  // phase review describes how the finale was won.
  const terminal = supported.find(h => h.side === winner && h.outcomeLinked)
  const ids = [...new Set([...factors, ...(terminal ? [terminal] : [])].map(h => h.episodeId).filter((id): id is string => !!id))]
  return { text, confidence: factors.every(h => h.outcomeLinked) ? 'direct' : 'assessment', factorIds: factors.map(h => h.id), episodeIds: ids }
}
