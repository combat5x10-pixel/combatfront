import type { BattleRecord, ReplayForce, ReplayFrame, ReplayRecording } from '../types'
import type { TacticalEpisode } from './tacticalDebrief'
import { battleLocation } from './battleLocation'
import { CONFIG } from '@core/mechanics/mechanic1/config'

export interface BattleLessons { headline: string; recommendations: string[] }
const stamp = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const total = (forces: ReplayForce[]) => Math.round(forces.reduce((n, f) => n + Math.max(0, f.troops), 0))
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
const near = (a: { x: number; y: number }, b: { x: number; y: number }, range: number) =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= range
const family = (id?: string) => id?.replace(/:outpost$/, '')
const cell = (p: { x: number; y: number }) => ({ col: Math.round(p.x), row: Math.round(p.y) })

/** Explain a recorded decision or distribution of forces. The end condition is
 * not an explanation; a final snapshot alone cannot establish a maneuver. */
export function battleLessons(recording: ReplayRecording, record: BattleRecord, episodes: TacticalEpisode[]): BattleLessons {
  const frames = recording.frames.filter(f => f.seconds <= Math.min(recording.durationSeconds, record.durationSeconds))
  const last = frames.at(-1)
  if (frames.length < 2 || !last) return { headline: '', recommendations: [] }
  const own = record.side, enemy = own === 'blue' ? 'red' : 'blue'
  const place = (p: { x: number; y: number }) => battleLocation(cell(p), own)
  const conclusions: string[] = [], recommendations: string[] = []
  const gaps = frames.flatMap((f, i) => i > 0 && f.seconds - frames[i - 1].seconds > 2
    ? [{ start: frames[i - 1].seconds, end: f.seconds }] : [])

  // Trace one identifiable group from its approach through the terminal contact.
  // Merges into unrelated groups, recording gaps and implausible jumps stop it.
  if ((record.outcome === 'victory' || record.outcome === 'defeat') && record.reason === 'captured'
    && recording.recoveredFromSeconds == null && last.seconds >= record.durationSeconds - 1) {
    const won = record.outcome === 'victory'
    const defender = won ? enemy : own, attacker = won ? own : enemy
    const terminalGun = last.artillery.find(a => a.side === defender)
    if (terminalGun && terminalGun.hp <= 0) {
      const raiders = last.forces.filter(p => p.id && p.side === attacker && p.troops > 0 && near(p, terminalGun, 1.05))
        .sort((a, b) => b.troops - a.troops)
      for (const raider of raiders) {
        const samples: { frame: ReplayFrame; group: ReplayForce; gun: typeof terminalGun }[] = []
        for (let i = frames.length - 1; i >= 0; i--) {
          const frame = frames[i]
          if (last.seconds - frame.seconds > 40) break
          const group = frame.forces.find(p => p.side === attacker && family(p.id) === family(raider.id) && p.troops > 0)
          const gun = frame.artillery.find(a => a.side === defender)
          if (!group || !gun) break
          const next = samples.at(-1)
          if (next && (next.frame.seconds - frame.seconds > 2 || distance(group, next.group)
            > CONFIG.troopSpeed * 1.25 * (next.frame.seconds - frame.seconds) + .2)) break
          samples.push({ frame, group, gun })
        }
        samples.reverse()
        let contact = samples.length - 1
        while (contact > 0 && samples[contact - 1].gun.hp > 0 && near(samples[contact - 1].group, samples[contact - 1].gun, 1.05)) contact--
        const touch = samples[contact]
        if (!touch || contact === 0 || last.seconds - touch.frame.seconds < 2) continue
        const approach = samples.slice(0, contact + 1).filter(s => touch.frame.seconds - s.frame.seconds <= 15)
        const start = approach[0]
        if (!start || approach.length < 3 || touch.frame.seconds - start.frame.seconds < 4
          || distance(start.group, start.gun) < 3 || !approach.every(s => s.gun.hp > 0)) continue

        // A delayed reinforcement is a timing finding, not a promise it could
        // have arrived in time. Never criticize a threat before it was visible.
        if (!won) {
          const visibleStart = approach.findIndex(s => s.frame.visibleCells?.[own]?.includes(`${Math.round(s.group.x)},${Math.round(s.group.y)}`))
          const visible = visibleStart < 0 ? [] : approach.slice(visibleStart)
          if (visible.length && visible.every(s => s.frame.visibleCells?.[own]?.includes(`${Math.round(s.group.x)},${Math.round(s.group.y)}`))
            && touch.frame.seconds - visible[0].frame.seconds >= 2) {
            const order = (recording.events ?? []).filter(e => e.type === 'command' && e.side === own && e.action === 'deploy'
              && e.accepted !== false && e.from && e.to && e.seconds >= Math.max(0, visible[0].frame.seconds - 30) && e.seconds <= last.seconds
              && (near({ x: e.to.col, y: e.to.row }, touch.gun, 2)
                || approach.some(s => near({ x: e.to!.col, y: e.to!.row }, s.group, 3)))).sort((a, b) => a.seconds - b.seconds)[0]
            const beforeOrder = order ? frames[frames.findIndex(f => f.seconds >= order.seconds) - 1] : undefined
            const source = order?.from && beforeOrder?.forces.find(p => p.side === own && p.kind === 'base'
              && p.troops >= 20 && near(p, { x: order.from!.col, y: order.from!.row }, .1))
            if (order && order.seconds > touch.frame.seconds && source
              && !beforeOrder!.forces.some(p => p.side === enemy && p.troops > 0 && near(p, source, 1.05))) {
              conclusions.push(`Подкрепление в тыл получило приказ уже после прорыва: противник был виден с ${stamp(visible[0].frame.seconds)}, вышел к орудию в ${stamp(touch.frame.seconds)}, а приказ последовал в ${stamp(order.seconds)}. Между обнаружением и приказом прошло ${Math.round(order.seconds - visible[0].frame.seconds)} с; этот резерв вводился уже для ликвидации прорыва, а не для встречи на подходе.`)
              recommendations.push(`Перенести реакцию резерва из ${place({ x: order.from!.col, y: order.from!.row })} на появление обнаруженной группы на подходе (${stamp(visible[0].frame.seconds)}, ${place(visible[0].group)}). В этом бою приказ был отдан только после её выхода в тыл.`)
            }
          }
        }

        // Count all nearby troops, including moving and unready ones, within
        // the maximum infantry range: this conservatively overestimates cover.
        const cover = approach.map(s => total(s.frame.forces.filter(p => p.side === defender && near(p, s.group, 4))))
        const minRaiders = Math.min(...approach.map(s => s.group.troops))
        const distant = approach.map(s => {
          const field = s.frame.forces.filter(p => p.side === defender && p.kind !== 'base' && p.troops > 0)
          const away = field.filter(p => distance(p, s.gun) >= 6 && distance(p, s.group) >= 6)
          return { all: total(field), away: total(away), forces: away }
        })
        if (!conclusions.length && Math.max(...cover) < minRaiders * .5 && distant.every(s => s.all >= 20 && s.away >= s.all * .65)) {
          const remote = distant[0].forces.reduce((a, b) => a.troops > b.troops ? a : b)
          const remotePlace = place(remote)
          conclusions.push(`Прорыву предшествовал разрыв между основными силами и прикрытием тыла. В ${stamp(start.frame.seconds)}–${stamp(touch.frame.seconds)} группа ${won ? 'ваших' : 'противника'} численностью ${Math.round(start.group.troops)} прошла с участка «${place(start.group)}» к орудию; ближайшее прикрытие на её пути насчитывало не более ${Math.max(...cover)} бойцов. Не менее ${Math.floor(Math.min(...distant.map(s => s.away / s.all)) * 100)}% полевых сил ${won ? 'противника' : 'вашей стороны'} всё это время находилось вдали от подхода. Преимущество возникло в выборе направления и расположении сил; основная группировка не перекрывала этот проход.`)
          recommendations.push(won
            ? `Сохранить выбор направления «${place(start.group)}» как приём для похожей расстановки: сначала разведать проход, затем направить туда отдельную группу, пока основные силы противника остаются на другом участке. В этой записи на её пути было не более ${Math.max(...cover)} бойцов прикрытия.`
            : `При развёртывании части сил на участке «${remotePlace}» выделять отдельное прикрытие подхода «${place(start.group)}». В этой записи удалённая группировка сохранялась весь период прорыва; на этом подходе не оказалось сопоставимой по численности группы.`)
        }
        if (conclusions.length) break
      }
    }
  }

  // Keep actual unit losses separate from the score. Only independent,
  // non-overlapping attacks on the same sector can form a repeated pattern.
  const attacks = episodes.filter(e => e.attack && e.attack.losses >= Math.max(3, e.attack.sent * .2) && e.attack.losses <= e.attack.sent)
    .sort((a, b) => a.seconds - b.seconds)
  let pattern: TacticalEpisode[] = []
  for (const first of attacks) {
    const chain = [first]
    for (const next of attacks) {
      const previous = chain.at(-1)!
      if (next.seconds < previous.attack!.endSeconds || next.seconds - previous.seconds > 45
        || chain.some(e => e.attack!.unitId === next.attack!.unitId)
        || Math.max(Math.abs(next.cell.col - first.cell.col), Math.abs(next.cell.row - first.cell.row)) > 1) continue
      if (frames[0].seconds > previous.seconds + 1 || last.seconds < next.seconds - 1
        || gaps.some(gap => gap.start < next.seconds && gap.end > previous.seconds)) continue
      chain.push(next)
    }
    if (chain.length > pattern.length) pattern = chain
  }
  if (pattern.length >= 2) {
    const losses = pattern.reduce((n, e) => n + e.attack!.losses, 0)
    const first = pattern[0], end = pattern.at(-1)!
    const share = record.ownLosses > 0 ? Math.min(100, Math.round(losses / record.ownLosses * 100)) : 0
    conclusions.push(`На участке «${battleLocation(first.cell, own)}» повторные атаки начинались при численном меньшинстве: ${pattern.map(e => `${stamp(e.seconds)} — ${e.attack!.sent} бойцов против ${e.attack!.defenders} обнаруженных`).join('; ')}. При каждом приказе отправленных сил вместе с ближайшей поддержкой было меньше, чем у противостоящих позиций. Группы потеряли ${losses} бойцов${share ? ` (${share}% ваших потерь за бой)` : ''}; перед следующими атаками не удалось изменить исходное соотношение сил в свою пользу.`)
    recommendations.push(`После потерь первой группы в ${stamp(first.attack!.endSeconds)} изменить порядок усиления перед приказом ${stamp(end.seconds)}: ${first.alternative}`)
  } else if (attacks.length && conclusions.length === 0) {
    const costly = [...attacks].sort((a, b) => b.attack!.losses - a.attack!.losses)[0]
    const a = costly.attack!
    if (a.losses >= Math.max(8, record.ownLosses * .08)) {
      conclusions.push(`На участке «${battleLocation(costly.cell, own)}» наступление началось до накопления поддержки: в ${stamp(costly.seconds)} отправлено ${a.sent} бойцов, рядом было ещё ${a.support}, против обнаруженных ${a.defenders}. К ${stamp(a.endSeconds)} группа потеряла ${a.losses} из ${a.sent}. Слабое место этого решения — соотношение сил в момент ввода: следующую попытку на том же участке стоит начинать после объединения групп или огневой подготовки.`)
      recommendations.push(costly.alternative)
    }
  }
  return { headline: conclusions.slice(0, 2).join(' '), recommendations: recommendations.slice(0, 2) }
}
