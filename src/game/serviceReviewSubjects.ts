import { findPath } from '@core/maps/pathfinding'
import { getTraversalInfo, hasLineOfSight } from '@core/maps/terrain'
import { CONFIG } from '@core/mechanics/mechanic1/config'
import { fieldPath, fieldTraversal } from '@core/mechanics/mechanic1/terrain-experiment'
import { isArtilleryMoveCell } from '@core/mechanics/mechanic1/update'
import { troopsToTier } from '@core/mechanics/mechanic1/unit-tier'
import type { GridCell, Side } from '@core/types'
import type { ServiceCaseEvidence, ServiceReviewSubject } from '../../shared/service-investigations.mjs'
import type { BattleRecord, ReplayForce, ReplayFrame, ReplayRecording } from '../types'
import { gridReference } from './battleLocation'
import type { TacticalEpisode } from './tacticalDebrief'

const cell = (p: { x: number; y: number }): GridCell => ({ col: Math.round(p.x), row: Math.round(p.y) })
const key = (p: GridCell) => `${p.col},${p.row}`
const at = (p: { x: number; y: number }, c: GridCell) => key(cell(p)) === key(c)
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
const id = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 92)
const integer = (value: number) => Math.round(value)
const stamp = (value: number) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`

/** These are questions about a particular harmful decision, not findings of
 * fault. Successful manoeuvres and generic tactical hypotheses never become
 * service cases. A missing observation is not evidence of inaction. */
export function detectServiceReviewSubjects(
  recording: ReplayRecording,
  record: BattleRecord,
  episodes: readonly TacticalEpisode[] = [],
): ServiceReviewSubject[] {
  const side = record.side, enemy: Side = side === 'blue' ? 'red' : 'blue'
  const limit = Math.min(recording.durationSeconds, recording.recoveredFromSeconds ?? Infinity)
  const frames = recording.frames.filter(f => f.seconds <= limit)
  const events = (recording.events ?? []).filter(e => e.seconds <= limit)
  const commands = events.filter(e => e.side === side && e.type === 'command' && e.accepted !== false)
  const subjects: ServiceReviewSubject[] = []
  if (frames.length < 3) return subjects
  const before = (time: number) => { for (let i = frames.length - 1; i >= 0; i--) if (frames[i].seconds < time - 1e-6) return frames[i]; return undefined }
  const after = (time: number) => frames.find(f => f.seconds >= time - 1e-6)
  const span = (start: number, end: number) => frames.filter(f => f.seconds >= start - 1e-6 && f.seconds <= end + 1e-6)
  function continuous(start: number, end: number): ReplayFrame[] | null {
    const rows = span(start, end)
    return rows.length >= 2 && rows[0].seconds - start <= 1.1 && end - rows.at(-1)!.seconds <= 1.1
      && rows.every((f, i) => !i || f.seconds - rows[i - 1].seconds <= 1.5) ? rows : null
  }
  function known(frame: ReplayFrame): ReplayForce[] {
    const visible = new Set(frame.visibleCells?.[side] ?? [])
    // Modern camouflage is entity-based: a visible ground cell does not reveal
    // every force standing there. Confirmed contact is required in that mode.
    const contacts = frame.intel?.contacts.filter(c => c.side === side && c.confidence === 'confirmed')
    return frame.forces.filter(p => p.side === enemy && p.troops > 0 && visible.has(key(cell(p)))
      && (!contacts || contacts.some(c => c.key === p.id?.replace(/:outpost$/, ''))))
  }
  function firesAt(p: ReplayForce, target: ReplayForce): boolean {
    if (p.kind === 'column' || p.ready === false) return false
    const range = p.kind === 'base' ? CONFIG.baseFireRange : troopsToTier(p.troops)
    return (dist(p, target) <= range || Math.max(Math.abs(p.x - target.x), Math.abs(p.y - target.y)) <= 1)
      && hasLineOfSight(recording.mapId, cell(p), cell(target), recording.terrainRules)
  }
  const proof = (proofId: string, kind: string, start: number, end: number | null, entityIds: string[], eventIds: string[], description: string): ServiceCaseEvidence => ({
    id: proofId, kind, seconds: start, endSeconds: end, entityIds, eventIds, description, scope: 'own-side-episode',
  })
  const issuedFrom = (force: ReplayForce, start: number, end: number) => commands.some(e => e.action === 'deploy'
    && e.from && at(force, e.from) && e.seconds >= start && e.seconds <= end)

  // 1. Shell destruction after a genuine opportunity to leave the struck cell.
  // Explicit redeployment telemetry avoids accusing a gun that was still locked.
  for (const destroyed of frames) {
    const gun = destroyed.artillery.find(a => a.side === side && a.hp <= 0 && a.neutralizedBy === 'shell')
    if (!gun?.id || subjects.some(s => s.kind === 'artillery_loss')) continue
    const hits = events.filter(e => e.type === 'artillery-impact' && e.side === enemy && e.targetKind === 'artillery'
      && e.targetId === gun.id && (e.amount ?? 0) > 0 && e.seconds <= destroyed.seconds)
    if (new Set(hits.map(e => e.entityId ?? e.id)).size < 2) continue
    const terminal = hits.at(-1)!
    // A completed/attempted relocation must not be relabelled as an omitted
    // order by selecting a later hit from the same recorded sequence.
    if (span(hits[0].seconds, destroyed.seconds).some(f => f.artillery.some(a => a.id === gun.id && a.moving === true))
      || events.some(e => e.side === side && e.seconds >= hits[0].seconds && e.seconds <= destroyed.seconds
        && (e.action === 'art_move' || e.type === 'movement-start' && e.entityId === gun.id))) continue
    for (const hit of hits.slice(0, -1)) {
      const first = after(hit.seconds)
      const nextHit = hits.find(e => e.seconds > hit.seconds + .1)
      if (!first || !nextHit || nextHit.seconds - first.seconds < 3) continue
      const startGun = first.artillery.find(a => a.id === gun.id && a.side === side && a.hp > 0)
      if (!startGun || startGun.moving !== false || startGun.suppressed !== false || startGun.redeployTimer !== 0) continue
      const rows = continuous(first.seconds, destroyed.seconds)
      if (!rows || rows.some(f => {
        const a = f.artillery.find(p => p.id === gun.id && p.side === side)
        return !a || a.moving !== false || a.suppressed !== false || (a.hp > 0 && a.redeployTimer !== 0)
          || dist(a, startGun) > .08
      })) continue
      // Attempted or cancelled relocation is not an omitted order.
      if (events.some(e => e.side === side && e.seconds >= hit.seconds && e.seconds <= terminal.seconds
        && (e.action === 'art_move' || e.type === 'movement-start' && e.entityId === gun.id
          || e.type === 'command-rejected' && e.from && at(startGun, e.from)))) continue
      const from = cell(startGun)
      if (dist(startGun, { x: from.col, y: from.row }) > .08) continue
      const destination = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy]) => ({ col: from.col + dx, row: from.row + dy })).find(to => {
        if (!isArtilleryMoveCell(side, to.col, to.row, recording.mapId)) return false
        if (recording.mapId.startsWith('brigade-')) {
          const bases = first.forces.filter(p => p.side === side && p.kind === 'base')
          if (!bases.length || to.col < Math.min(...bases.map(p => p.x)) || to.col > Math.max(...bases.map(p => p.x))) return false
        }
        const travel = first.intel ? fieldTraversal(recording.mapId, from, to, 20, true) : getTraversalInfo(recording.mapId, from, to)
        if (!travel.passable || travel.speedMultiplier <= 0) return false
        const seconds = 1 / (CONFIG.artSpeed * (first.intel ? travel.speedMultiplier : 1))
        if (seconds + 2 > nextHit.seconds - first.seconds) return false
        const escape = rows.filter(f => f.seconds <= first.seconds + seconds + 1)
        return escape.every(f => {
          const visible = new Set(f.visibleCells?.[side] ?? [])
          if (!visible.has(key(from)) || !visible.has(key(to))) return false
          // Even hidden actual blockers disprove feasibility; they are never
          // disclosed in the resulting evidence or used to allege prior knowledge.
          return !f.forces.some(p => p.side === enemy && p.troops > 0 && [from, to].some(c =>
            Math.max(Math.abs(p.x - c.col), Math.abs(p.y - c.row)) <= 1.5))
        })
      })
      if (!destination) continue
      const sid = `artillery-${integer(hit.tick)}`
      subjects.push({
        id: sid, kind: 'artillery_loss', title: 'Потеря артиллерии после повторного обстрела',
        summary: 'После попадания орудие оставалось на прежнем месте и было уничтожено повторным обстрелом. Между ударами было время сменить позицию.',
        action: 'После попадания приказ на смену позиции не поступил.',
        consequence: 'Собственное орудие уничтожено артиллерийским огнём противника.',
        opportunity: `После попадания в ${stamp(hit.seconds)} орудие могло перейти на соседнюю доступную позицию до следующего удара.`,
        question: 'Почему после попадания орудие оставалось на прежней позиции?',
        startSeconds: hit.seconds, endSeconds: destroyed.seconds,
        evidence: [
          proof(`${sid}-hits`, 'shell_impacts', hit.seconds, terminal.seconds, [gun.id], hits.filter(e => e.seconds >= hit.seconds).map(e => e.id), `В ${stamp(hit.seconds)} орудие получило попадание; повторные попадания завершились его уничтожением в ${stamp(terminal.seconds)}.`),
          proof(`${sid}-move`, 'available_relocation', first.seconds, nextHit.seconds, [gun.id], [], `Орудие оставалось на ${gridReference(from)}, не двигалось и не было подавлено или заблокировано развёртыванием. Переход на ${gridReference(destination)} был проходим и занимал меньше времени, чем интервал до следующего удара.`),
        ],
        checks: ['Было ли попадание замечено командиром до повторного обстрела?', 'Оправдывала ли выполняемая огневая задача сохранение этой позиции?', 'Были ли сбои связи или управления, из-за которых приказ не попал в запись?'],
      })
      break
    }
  }

  // 2. A second force lost against the same known resistance after the first
  // failure was already observable. Track only loss with a terminal event and
  // stable identity; merging/splitting cannot manufacture a costly attack.
  function failedAttack(episode: TacticalEpisode) {
    const attack = episode.attack
    if (!attack || attack.losses < Math.max(4, attack.sent * .35)) return null
    const terminal = events.find(e => e.type === 'position-lost' && e.side === side
      && [attack.unitId, `${attack.unitId}:outpost`].includes(e.entityId ?? '')
      && e.seconds > episode.seconds && e.seconds <= attack.endSeconds)
    if (!terminal) return null
    const rows = continuous(episode.seconds, terminal.seconds)
    if (!rows) return null
    const tracked = rows.flatMap(f => f.forces.filter(p => p.side === side
      && [attack.unitId, `${attack.unitId}:outpost`].includes(p.id ?? '')).map(force => ({ frame: f, force })))
    if (tracked.length < 2 || tracked[0].frame.seconds - episode.seconds > 1.1
      || terminal.seconds - tracked.at(-1)!.frame.seconds > 1.1 || tracked[0].force.troops < attack.sent * .8) return null
    if (tracked.some((p, i) => i > 0 && (p.frame.seconds - tracked[i - 1].frame.seconds > 1.5
      || p.force.troops > tracked[i - 1].force.troops + .01
      || p.force.id !== tracked[i - 1].force.id && !events.some(e => e.type === 'arrival' && e.side === side
        && e.entityId === tracked[i - 1].force.id && e.targetId === p.force.id
        && e.seconds >= tracked[i - 1].frame.seconds && e.seconds <= p.frame.seconds)))) return null
    if (events.some(e => e.type === 'merge' && e.seconds >= episode.seconds && e.seconds <= terminal.seconds
      && [attack.unitId, `${attack.unitId}:outpost`].includes(e.entityId ?? ''))) return null
    if (tracked.some(p => issuedFrom(p.force, Math.max(episode.seconds + .001, p.frame.seconds), terminal.seconds))) return null
    // The destination remained enemy-held, rather than being secured by the
    // sacrificial group or by another friendly group in the same interval.
    if (rows.some(f => f.forces.some(p => p.side === side && p.kind === 'outpost' && at(p, episode.cell) && p.troops >= 3))) return null
    const pre = before(episode.seconds), post = after(terminal.seconds)
    if (!pre || !post || (post.casualties?.[side] ?? 0) - (pre.casualties?.[side] ?? 0) < attack.sent * .8) return null
    const threat = known(pre).find(p => firesAt(p, { ...tracked[0].force, x: episode.cell.col, y: episode.cell.row }))
    if (!threat || !known(post).some(p => p.id === threat.id && p.troops > 0)) return null
    return { episode, attack, terminal, threat }
  }
  const failed = episodes.map(failedAttack).filter((a): a is NonNullable<typeof a> => !!a).sort((a, b) => a.episode.seconds - b.episode.seconds)
  const repetitions: { subject: ServiceReviewSubject; losses: number }[] = []
  for (let i = 0; i < failed.length; i++) for (let j = i + 1; j < failed.length; j++) {
    const first = failed[i], next = failed[j]
    if (key(first.episode.cell) !== key(next.episode.cell) || first.threat.id !== next.threat.id
      || next.episode.seconds < first.terminal.seconds + 2 || next.episode.seconds - first.terminal.seconds > 60
      || next.attack.sent + next.attack.support > (first.attack.sent + first.attack.support) * 1.2
      || next.attack.support >= first.attack.support + 5
      || next.attack.defenders < first.attack.defenders * .8
      || !continuous(first.episode.seconds, next.terminal.seconds)) continue
    if (events.some(e => e.side === side && e.type === 'artillery-fire' && e.to
      && e.seconds >= first.terminal.seconds && e.seconds <= next.terminal.seconds
      && Math.hypot(e.to.col - next.episode.cell.col, e.to.row - next.episode.cell.row) <= 2)) continue
    const losses = integer(first.attack.sent + next.attack.sent)
    const sid = `attacks-${id(first.episode.id)}-${integer(next.episode.seconds)}`.slice(0, 100)
    repetitions.push({ losses, subject: {
      id: sid, kind: 'repeated_attacks', title: 'Повторные атаки на удерживаемую противником позицию',
      summary: `После потери первой атакующей группы вы направили следующую на ту же позицию. Обе группы были потеряны; цель оставалась за противником.`,
      action: 'Атака повторена после наблюдаемой потери первой группы без существенного увеличения сил или огневой поддержки.',
      consequence: `Потеряны две атакующие группы — суммарно ${losses} бойцов. Цель атаки не занята.`,
      opportunity: `До повторного приказа было ${integer(next.episode.seconds - first.terminal.seconds)} с после потери первой группы: атаку можно было отложить для изменения плана или подготовки поддержки.`,
      question: 'Что оправдывало повторную атаку после потери первой группы?',
      startSeconds: first.episode.seconds, endSeconds: next.terminal.seconds,
      evidence: [first, next].map((a, n) => proof(`${sid}-${n + 1}`, 'failed_attack', a.episode.seconds, a.terminal.seconds,
        [a.attack.unitId, a.threat.id!], [...a.episode.evidenceEventIds, a.terminal.id],
        `Атака ${n + 1}: направлено ${integer(a.attack.sent)} бойцов на ${gridReference(a.episode.cell)} при ${integer(a.attack.defenders)} обнаруженных противниках и ${integer(a.attack.support)} бойцах поддержки рядом. Группа потеряна в ${stamp(a.terminal.seconds)}; обнаруженная обороняющаяся позиция сохранилась.`)),
      checks: ['Были ли атаки необходимы для отвлечения противника от главного направления?', 'Был ли у атак срок или задача, ради которых командир сознательно принял потери?', 'Была ли согласована поддержка, которая не успела вступить в бой?'],
    } })
  }
  const repetition = repetitions.sort((a, b) => b.losses - a.losses)[0]
  if (repetition) subjects.push(repetition.subject)

  // 3. A lost outpost, not merely damage, with a live reserve and a route that
  // was visible and could deliver reinforcement before the position fell.
  const reserveCases: { subject: ServiceReviewSubject; losses: number }[] = []
  for (const lost of events.filter(e => e.type === 'position-lost' && e.side === side && e.entityId && e.from)) {
    // A destroyed attack group belongs to the attack question, not a second
    // differently worded case about the same loss.
    if (episodes.some(e => e.attack && [e.attack.unitId, `${e.attack.unitId}:outpost`].includes(lost.entityId!))) continue
    const end = after(lost.seconds)
    if (!end || end.seconds - lost.seconds > 1.1 || end.forces.some(p => p.side === side && at(p, lost.from!) && p.troops > 0)) continue
    const candidates = frames.filter(f => f.seconds >= lost.seconds - 20 && f.seconds <= lost.seconds - 6).reverse()
    for (const start of candidates) {
      const group = start.forces.find(p => p.id === lost.entityId && p.side === side && p.kind === 'outpost' && p.troops >= 8)
      if (!group || !known(start).some(p => firesAt(p, group))) continue
      const rows = continuous(start.seconds, end.seconds)
      if (!rows || issuedFrom(group, start.seconds, lost.seconds)) continue
      const tracked = rows.filter(f => f.seconds < lost.seconds).map(f => f.forces.find(p => p.id === group.id && p.side === side))
      if (tracked.some((p, i) => !p || !at(p, cell(group)) || i > 0 && p.troops > tracked[i - 1]!.troops + .01)
        || (end.casualties?.[side] ?? 0) - (start.casualties?.[side] ?? 0) < group.troops * .8) continue
      if (events.some(e => e.type === 'merge' && e.seconds >= start.seconds && e.seconds <= lost.seconds
        && (e.targetId === group.id || e.entityId === group.id))) continue
      const reserves = start.forces.filter(p => p.side === side && p.kind === 'base' && p.troops >= 20 && p.id && dist(p, group) <= 6
        && (side === 'blue' ? group.y < p.y : group.y > p.y)).sort((a, b) => b.troops - a.troops)
      for (const reserve of reserves) {
        if (issuedFrom(reserve, start.seconds, lost.seconds)) continue
        if (rows.some(f => !f.forces.some(p => p.id === reserve.id && p.side === side && p.troops >= 20)
          || f.forces.some(p => p.side === enemy && p.troops > 0 && Math.max(Math.abs(p.x - reserve.x), Math.abs(p.y - reserve.y)) <= 1.5)
          || f.forces.some(p => p.side === side && p.kind === 'column' && p.targetX != null && p.targetY != null
            && Math.hypot(p.targetX - group.x, p.targetY - group.y) <= 1))) continue
        const sent = Math.floor(reserve.troops / 2)
        const blocked = new Set<string>()
        for (const frame of rows) {
          const visible = new Set(frame.visibleCells?.[side] ?? [])
          for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) {
            const c = { col: x, row: y }
            if (!visible.has(key(c)) || frame.forces.some(p => p.side === enemy && p.troops > 0
              && Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) <= 1.05)) blocked.add(key(c))
          }
        }
        blocked.delete(key(cell(reserve))); blocked.delete(key(cell(group)))
        const route = start.intel ? fieldPath(recording.mapId, cell(reserve), cell(group), sent, blocked)
          : findPath(recording.mapId, cell(reserve), cell(group), blocked)
        if (!route || route.length < 2) continue
        const eta = route.slice(1).reduce((sum, to, index) => {
          const from = route[index], traversal = start.intel ? fieldTraversal(recording.mapId, from, to, sent) : getTraversalInfo(recording.mapId, from, to)
          return sum + Math.hypot(to.col - from.col, to.row - from.row) / (CONFIG.troopSpeed * traversal.speedMultiplier) + .05
        }, 0)
        if (!Number.isFinite(eta) || eta + 2 >= lost.seconds - start.seconds) continue
        const sid = `reserve-${id(lost.entityId!)}-${integer(lost.tick)}`.slice(0, 100)
        reserveCases.push({ losses: group.troops, subject: {
          id: sid, kind: 'unused_reserve', title: 'Потеря передовой позиции при неиспользованном резерве',
          summary: `Передовая группа была потеряна, пока на ближайшей базе оставался резерв. Подкрепление могло пройти по доступному маршруту до потери позиции.`,
          action: 'Резерв не был направлен на помощь теряющей людей передовой позиции.',
          consequence: `Передовая позиция потеряна; находившиеся на ней ${integer(group.troops)} бойцов погибли.`,
          opportunity: `С ближайшей базы можно было направить ${sent} бойцов, оставив половину резерва. Расчётное время подхода — ${Math.ceil(eta)} с при ${integer(lost.seconds - start.seconds)} с до потери позиции.`,
          question: 'Почему резерв оставался на базе во время потери передовой позиции и какую другую задачу он выполнял?',
          startSeconds: start.seconds, endSeconds: end.seconds,
          evidence: [
            proof(`${sid}-loss`, 'position_lost', start.seconds, lost.seconds, [group.id!], [lost.id], `Группа из ${integer(group.troops)} бойцов на ${gridReference(cell(group))} находилась под обнаруженным огнём и была потеряна в ${stamp(lost.seconds)}. Приказа на её отход не было.`),
            proof(`${sid}-reserve`, 'available_reserve', start.seconds, lost.seconds, [reserve.id!], [], `На базе ${gridReference(cell(reserve))} оставалось не менее 20 бойцов; в начале окна — ${integer(reserve.troops)}. Приказов на выдвижение не было; подкрепления к позиции не двигались. Разведанный маршрут ${route.map(gridReference).join(' → ')} проходим, расчёт подхода ${Math.ceil(eta)} с.`),
          ],
          checks: ['Выполнял ли резерв другую задачу с более высоким приоритетом?', 'Оправдывали ли огневые риски на маршруте отказ от подкрепления?', 'Было ли удержание этой передовой позиции необходимо для плана боя?', 'Ожидалось ли подкрепление или прикрытие, которое не состоялось?'],
        } })
        break
      }
      if (reserveCases.some(c => c.subject.id === `reserve-${id(lost.entityId!)}-${integer(lost.tick)}`.slice(0, 100))) break
    }
  }
  const reserveCase = reserveCases.sort((a, b) => b.losses - a.losses)[0]
  if (reserveCase) subjects.push(reserveCase.subject)

  // 4. Base garrisons remain in replay frames with zero troops, so they never
  // emit position-lost and were invisible to the outpost checks above. Ask
  // about a recorded absence of response only when a known attack, an actual
  // collapse and a usable deployment window are all observed. This does not
  // establish that leaving the base would have won the battle or saved it.
  if (record.outcome === 'defeat' && recording.authoritative && recording.revision >= 2 && recording.events) {
    const checked = new Set<string>()
    baseLoss: for (const end of frames) for (const depleted of end.forces) {
      if (depleted.side !== side || depleted.kind !== 'base' || !depleted.id || depleted.troops >= 1 || checked.has(depleted.id)) continue
      checked.add(depleted.id)
      const candidates = frames.filter(f => f.seconds >= end.seconds - 60 && f.seconds <= end.seconds - 12).reverse()
      for (const start of candidates) {
        const base = start.forces.find(p => p.id === depleted.id && p.side === side && p.kind === 'base' && p.troops >= 20)
        if (!base) continue
        const threat = known(start).find(p => p.id && firesAt(p, base))
        const rows = continuous(start.seconds, end.seconds)
        if (!threat || !rows || (end.casualties?.[side] ?? 0) - (start.casualties?.[side] ?? 0) < base.troops * .8) continue
        // The absence of player input is meaningful only with an uninterrupted
        // observation and without a prior manoeuvre still being carried out.
        if (events.some(e => e.side === side && e.seconds >= start.seconds && e.seconds <= end.seconds
          && ['command', 'command-rejected', 'movement-start', 'artillery-fire'].includes(e.type))
          || rows.some(f => f.forces.some(p => p.side === side && p.kind === 'column' && p.troops > 0)
            || f.artillery.some(a => a.side === side && a.moving))) continue
        const tracked = rows.map(f => f.forces.find(p => p.id === base.id && p.side === side && p.kind === 'base'))
        if (tracked.some((p, i) => !p || !at(p, cell(base)) || i > 0 && p.troops > tracked[i - 1]!.troops + .01)) continue

        const from = cell(base), sent = Math.floor(base.troops / 2)
        // A source outside ground contact cannot have a withdrawal lock. Hidden
        // actual blockers disprove feasibility but are never cited as knowledge.
        const free = (f: ReplayFrame, c: GridCell) => !f.forces.some(p => p.side === enemy && p.troops > 0
          && Math.max(Math.abs(p.x - c.col), Math.abs(p.y - c.row)) <= 1.5)
          && !f.artillery.some(a => a.side === enemy && a.hp > 0
            && Math.max(Math.abs(a.x - c.col), Math.abs(a.y - c.row)) <= 1.5)
        const destination = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy]) => ({ col: from.col + dx, row: from.row + dy })).find(to => {
          if (to.col < 0 || to.col >= 10 || to.row < 0 || to.row >= 20) return false
          if (start.forces.some(p => p.kind === 'base' && at(p, to))) return false
          const travel = start.intel ? fieldTraversal(recording.mapId, from, to, sent) : getTraversalInfo(recording.mapId, from, to)
          if (!travel.passable || travel.speedMultiplier <= 0) return false
          const eta = 1 / (CONFIG.troopSpeed * travel.speedMultiplier)
          const window = continuous(start.seconds, start.seconds + Math.ceil(eta) + 2)
          return window && window.every(f => {
            const visible = new Set(f.visibleCells?.[side] ?? [])
            return visible.has(key(from)) && visible.has(key(to)) && free(f, from) && free(f, to)
              && known(f).some(p => p.id === threat.id && firesAt(p, base))
          })
        })
        if (!destination) continue
        const sid = `base-response-${id(base.id!)}-${integer(end.tick)}`.slice(0, 100)
        subjects.push({
          id: sid, kind: 'command_response', title: 'Потеря гарнизона базы без зафиксированной реакции',
          summary: 'Видимый противник атаковал базу, численность гарнизона снижалась до его потери. В этом отрезке записи нет приказов или уже выполнявшегося манёвра.',
          action: 'Во время наблюдаемой атаки на базу в записи отсутствуют новые приказы, попытки их отдать и огонь собственной артиллерии.',
          consequence: `Гарнизон базы ${gridReference(from)} сократился с ${integer(base.troops)} бойцов до менее одного; бой завершился поражением.`,
          opportunity: `В ${stamp(start.seconds)} половину гарнизона (${sent} бойцов) можно было направить на разведанную соседнюю клетку ${gridReference(destination)}. До потери гарнизона оставалось ${integer(end.seconds - start.seconds)} с; успешность такого манёвра не установлена.`,
          question: 'Каков был замысел обороны базы и почему во время этой атаки в записи нет реакции командира?',
          startSeconds: start.seconds, endSeconds: end.seconds,
          evidence: [
            proof(`${sid}-loss`, 'base_garrison_loss', start.seconds, end.seconds, [base.id!, threat.id!], [], `В ${stamp(start.seconds)} обнаруженный противник мог вести огонь по базе ${gridReference(from)}. Гарнизон сократился с ${integer(base.troops)} бойцов до менее одного в ${stamp(end.seconds)}; потери подтверждены счётчиком своей стороны.`),
            proof(`${sid}-response`, 'available_deployment', start.seconds, end.seconds, [base.id!], [], `Запись непрерывна. Приказов, отклонённых попыток, движения собственных колонн и огня собственной артиллерии в этом отрезке нет. В начале окна переход на ${gridReference(destination)} был проходим, разведан и не заблокирован наземным контактом.`),
          ],
          checks: ['Были ли проблемы соединения, управления или отображения приказов?', 'Была ли оборона базы без манёвра сознательной частью плана?', 'Какая поддержка ожидалась и почему она не отражена в записи?', 'Мог ли доступный манёвр улучшить положение, учитывая риск потери защиты базы?'],
        })
        break baseLoss
      }
    }
  }
  return subjects
}
