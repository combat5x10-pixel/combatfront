import type { Side } from '../../core/types'
import type { BrigadeEvent, BrigadeRecording } from './debrief'
import type { BrigadeArtilleryEvent } from './artillery'

export const BRIGADE_IMPACT_SECONDS = 1.4
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
const district = (r: BrigadeRecording, sector: number) => `РО ${String(sector + 1 + (9 - r.config.count) / 2).padStart(2, '0')}`
const cell = (col: number, row: number) => `${String.fromCharCode(65 + col)}${row + 1}`

/** A recorded cause, never a diagnosis inferred from a cross on a gun icon. */
export function brigadeEndingText(r: BrigadeRecording, viewer: Side): string {
  if (!r.winner) return ''
  const losses: string[] = []
  for (const sector of r.lostSectors) for (const side of ['blue', 'red'] as const) {
    const evidence = r.sectors[side]?.[sector]
    if (evidence?.gunLostAt == null) continue
    const strike = r.events.find(e => e.strike && e.sector === sector && e.side !== side
      && e.strike.enemyGunsDestroyed > 0 && Math.abs(e.seconds - evidence.gunLostAt!) <= .11)?.strike
    const hit = strike?.cells.find(c => c.enemyGunsDestroyed > 0)
    const cause = evidence.neutralizedBy === 'capture' ? 'захвачена наземной группой'
      : evidence.neutralizedBy === 'shell' ? strike ? 'уничтожена бригадным артиллерийским ударом' : 'уничтожена артиллерийским огнём'
      : 'потеряна; причина в записи не указана'
    losses.push(`${clock(evidence.gunLostAt)} · ${district(r, sector)}: ${side === viewer ? 'ваша' : 'вражеская'} артиллерия ${cause}${hit ? ` (${cell(hit.col, hit.row)})` : ''}`)
  }
  return losses.length ? `${losses.join('. ')}. Бой завершён.` : 'Бой завершён; причина потери артиллерии в записи не указана.'
}

/** Index once when opening an archive. Playback and seeking do not apply damage. */
export function createBrigadeReplayPresentation(r: BrigadeRecording, viewer: Side) {
  const events = r.events.filter(e => e.kind === 'artillery' || e.kind === 'signal' || e.kind === 'arrival'
    || e.kind === 'command' && e.actor === 'brigade').sort((a, b) => a.seconds - b.seconds || a.id - b.id)
  const strikes = r.events.filter((e): e is BrigadeEvent & { strike: BrigadeArtilleryEvent } => !!e.strike)
    .map(e => e.strike).sort((a, b) => a.seconds - b.seconds)
  const ending = brigadeEndingText(r, viewer)
  function recent<T extends { seconds: number }>(list: T[], seconds: number, window: number): T[] {
    let lo = 0, hi = list.length
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (list[mid].seconds <= seconds + 1e-7) lo = mid + 1; else hi = mid }
    const result: T[] = []
    for (let i = lo - 1; i >= 0 && seconds - list[i].seconds <= window; i--) result.push(list[i])
    return result
  }
  return {
    ending,
    strikesAt(seconds: number, sector: number) {
      return recent(strikes, seconds, BRIGADE_IMPACT_SECONDS).filter(s => sector < 0 || s.sector === sector)
    },
    captionAt(seconds: number, sector: number): string {
      if (r.winner && seconds >= r.durationSeconds - 1e-7) return ending
      const candidates = recent(events, seconds, 3).filter(e => sector < 0 || e.sector === sector)
      // A routine command must not hide a hit or a loss in the same instant.
      const event = candidates.find(e => e.action === 'lost') ?? candidates.find(e => e.strike) ?? candidates[0]
      if (!event) return ''
      const prefix = `${clock(event.seconds)} · ${event.sector >= 0 ? district(r, event.sector) + ' · ' : ''}`
      if (event.strike) {
        const strike = event.strike, hit = strike.cells.find(c => c.enemyGunsDestroyed > 0)
        return `${prefix}${strike.side === viewer ? 'Ваша бригадная артиллерия' : 'Бригадная артиллерия противника'}: ${hit ? `орудие уничтожено в ${cell(hit.col, hit.row)}` : `${strike.mode === 'cross' ? `удар по ${strike.cells.length} клеткам` : 'точный удар'} по ${cell(strike.center.col, strike.center.row)}`}.`
      }
      return `${prefix}${event.side ? event.side === viewer ? 'Ваши · ' : 'Противник · ' : ''}${event.label}`
    },
  }
}
