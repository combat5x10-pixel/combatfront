import { observeTerrainEffects } from '../core/mechanics/mechanic1/terrain-events'
import { FIELD_WORKS_CONFIG, fieldWorksActive } from '@core/mechanics/mechanic1/fortification'
import { experimental } from '@core/mechanics/mechanic1/terrain-experiment'
import { observeArtilleryImpacts } from '../core/mechanics/mechanic1/artillery-events'
import {engagementRadius} from '../core/mechanics/mechanic1/terrain-experiment'
import type { MatchWinner, PlayerAction, Side } from '@core/types'
import { CONFIG } from '@core/mechanics/mechanic1/config'
import type { GameState } from '@core/mechanics/mechanic1/game-types'
import type { ReplayEvent, FieldEvidence, ReplayFrame } from '../types'
import { captureReplayFrame } from './replayFrame'

export interface ReplayTracker {
  /** Sparse field evidence (fortification stages, stealth postures); only in modes that have them. */
  fieldEvidence?: FieldEvidence
  events: ReplayEvent[]
  previous: ReplayFrame | null
  contacts: Set<string>
  sequence: number
  ended: boolean
}

export function createReplayTracker(): ReplayTracker {
  return { events: [], previous: null, contacts: new Set(), sequence: 0, ended: false }
}

function nextId(tracker: ReplayTracker, tick: number): string {
  tracker.sequence++
  return `event:${tick}:${tracker.sequence}`
}

function pushEvent(
  tracker: ReplayTracker,
  state: GameState,
  event: Omit<ReplayEvent, 'id' | 'tick' | 'seconds'>,
): void {
  if (event.type === 'terrain-effect' && event.terrain) {
    for (let index = tracker.events.length - 1; index >= 0; index--) {
      const previous = tracker.events[index]
      if (state.gameTime - previous.seconds > 1) break
      if (previous.type !== 'terrain-effect' || previous.entityId !== event.entityId || previous.targetId !== event.targetId
        || !previous.terrain || previous.terrain.kind !== event.terrain.kind
        || previous.from?.col !== event.from?.col || previous.from?.row !== event.from?.row
        || previous.to?.col !== event.to?.col || previous.to?.row !== event.to?.row
        || previous.terrain.cover !== event.terrain.cover || previous.terrain.height !== event.terrain.height
        || previous.terrain.exposure !== event.terrain.exposure
        || previous.terrain.blocker?.col !== event.terrain.blocker?.col || previous.terrain.blocker?.row !== event.terrain.blocker?.row) continue
      previous.terrain.rawDamage += event.terrain.rawDamage
      previous.terrain.adjustedDamage += event.terrain.adjustedDamage
      if (event.terrain.actualDamage !== undefined) previous.terrain.actualDamage = (previous.terrain.actualDamage ?? 0) + event.terrain.actualDamage
      previous.amount = previous.terrain.actualDamage ?? previous.terrain.adjustedDamage
      return
    }
  }
  if (event.type === 'casualties' && event.side) {
    // Opposing casualty events alternate during mutual fire. Search the short
    // time bucket by side instead of looking only at the final global event,
    // otherwise a long contact can create tens of thousands of DOM entries in
    // the debrief. Keep the bucket's first timestamp so ordering stays stable.
    for (let index = tracker.events.length - 1; index >= 0; index--) {
      const previous = tracker.events[index]
      if (state.gameTime - previous.seconds > 1) break
      if (previous.type === 'casualties' && previous.side === event.side) {
        previous.amount = (previous.amount ?? 0) + (event.amount ?? 0)
        return
      }
    }
  }
  tracker.events.push({
    id: nextId(tracker, state.tick),
    seq: tracker.sequence,
    tick: state.tick,
    seconds: state.gameTime,
    ...event,
  })
}

/** Replaces any provisional ending with the result accepted by the room transaction. */
export function canonicalizeReplayTerminalEvent(
  tracker: ReplayTracker,
  state: GameState,
  canonical?: { winner: MatchWinner; tick: number; seconds: number },
): void {
  const winner = canonical?.winner ?? state.winner ?? 'draw'
  const tick = canonical?.tick ?? state.tick
  const seconds = canonical?.seconds ?? state.gameTime
  const terminalIndexes: number[] = []
  for (let index = 0; index < tracker.events.length; index++) {
    if (tracker.events[index].type === 'match-end') terminalIndexes.push(index)
  }
  if (terminalIndexes.length === 0) {
    tracker.ended = true
    pushEvent(tracker, state, {
      type: 'match-end',
      side: winner === 'draw' ? undefined : winner,
    })
    const created = tracker.events.at(-1)
    if (created) {
      created.tick = tick
      created.seconds = seconds
    }
    return
  }

  const terminal = tracker.events[terminalIndexes[0]]
  for (let index = terminalIndexes.length - 1; index >= 0; index--) {
    tracker.events.splice(terminalIndexes[index], 1)
  }
  terminal.tick = tick
  terminal.seconds = seconds
  terminal.side = winner === 'draw' ? undefined : winner
  tracker.events.push(terminal)
  tracker.ended = true
}

export function recordReplayCommand(
  tracker: ReplayTracker,
  state: GameState,
  side: Side,
  action: PlayerAction | null,
  from: { col: number; row: number },
  to: { col: number; row: number },
  attemptedDrag: boolean,
  acceptedOverride?: boolean,
): void {
  if (!action && !attemptedDrag) return
  const payload = action?.payload ?? {}
  const accepted = acceptedOverride ?? !!action
  pushEvent(tracker, state, {
    type: accepted ? 'command' : 'command-rejected',
    side,
    action: action?.type as ReplayEvent['action'],
    from,
    to,
    percentage: typeof payload.percentage === 'number' ? payload.percentage : undefined,
    accepted,
    note: accepted ? typeof payload.posture==='string'?`Режим: ${payload.posture==='stealth'?'скрытно':payload.posture==='observe'?'наблюдать':'обычный'}`:undefined : 'Приказ не выполнен правилами текущего состояния',
  })
}

function forceMap(frame: ReplayFrame): Map<string, NonNullable<ReplayFrame['forces']>[number]> {
  return new Map(frame.forces.map((force, index) => [
    force.id ?? `${force.side}:${force.kind}:${index}:${force.x}:${force.y}`,
    force,
  ]))
}

type RecordedForce = ReplayFrame['forces'][number]

function forceCell(force: RecordedForce): { col: number; row: number } {
  return { col: Math.round(force.x), row: Math.round(force.y) }
}

function forceTargetsCell(force: RecordedForce, target: RecordedForce): boolean {
  return force.targetX != null
    && force.targetY != null
    && Math.round(force.targetX) === Math.round(target.x)
    && Math.round(force.targetY) === Math.round(target.y)
}

function contactPair(leftId: string, rightId: string): string {
  return [leftId, rightId].sort().join('|')
}

function contactDistance(
  left: { x: number; y: number },
  right: { x: number; y: number },
): number {
  return Math.max(Math.abs(left.x - right.x), Math.abs(left.y - right.y))
}

function contactPairs(state: GameState): Set<string> {
  const contacts = new Set<string>()
  for (let index = 0; index < state.outposts.length; index++) {
    const left = state.outposts[index]
    if (left.troops <= 0) continue
    for (let otherIndex = index + 1; otherIndex < state.outposts.length; otherIndex++) {
      const right = state.outposts[otherIndex]
      if (right.troops <= 0 || left.side === right.side) continue
      if (contactDistance(left, right) > engagementRadius(state,left,right,1.05)) continue
      contacts.add(contactPair(left.id, right.id))
    }
  }

  // Ground capture of artillery is only active for a completed enemy
  // position inside the same square radius used by updateArtilleryGroundRaid.
  // Detection or artillery fire at longer range is not a ground contact.
  for (const artillery of [state.blueArt, state.redArt]) {
    if (artillery.hp <= 0) continue
    for (const outpost of state.outposts) {
      if (
        outpost.side === artillery.side
        || outpost.troops <= 0
        || !outpost.ready
        || contactDistance(outpost, artillery) > engagementRadius(state,outpost,artillery,CONFIG.artilleryContactRange + 0.05)
      ) continue
      contacts.add(contactPair(outpost.id, artillery.id))
    }
  }

  // A stopped column carries the exact base it intercepted. Requiring both
  // this engagement marker and the contact radius avoids turning defensive
  // fire from rings two and three into a false "first contact" event.
  for (const column of state.columns) {
    if (
      column.troops <= 0
      || column.arrived
      || column.engagement?.type !== 'base'
    ) continue
    const base = [...state.blueBases, ...state.redBases]
      .find(candidate => candidate.id === column.engagement?.baseId)
    if (
      !base
      || base.side === column.side
      || base.troops <= 0
      || contactDistance(column, base) > engagementRadius(state,column,base,CONFIG.baseContactRange + 0.05)
    ) continue
    contacts.add(contactPair(column.id, base.id))
  }

  // Established positions can also fight a base in its first ring. Select the
  // same closest live base used as the exchange origin, rather than logging a
  // pair for every cell of the four-cell base complex.
  for (const outpost of state.outposts) {
    if (outpost.troops <= 0) continue
    const closestBase = (outpost.side === 'blue' ? state.redBases : state.blueBases)
      .filter(base => (
        base.troops > 0
        && contactDistance(outpost, base) <= engagementRadius(state,outpost,base,CONFIG.baseContactRange + 0.05)
      ))
      .sort((left, right) => (
        contactDistance(outpost, left) - contactDistance(outpost, right)
        || left.id.localeCompare(right.id)
      ))[0]
    if (closestBase) {
      contacts.add(contactPair(outpost.id, closestBase.id))
    }
  }
  return contacts
}

/** Fortification stage of a cell value: 1 at 30, 2 at 60, 3 above the EW threshold. */
export function fieldWorksStage(value: number): number {
  if (value > FIELD_WORKS_CONFIG.jamThreshold) return 3
  let stage = 0
  FIELD_WORKS_CONFIG.stages.forEach((item, index) => { if (value >= item.threshold) stage = index + 1 })
  return stage
}

/** Append a field evidence sample when fortification stages or stealth postures changed. */
export function observeFieldEvidence(tracker: ReplayTracker, state: GameState): void {
  const works = fieldWorksActive(state), postures = experimental(state)
  if (!works && !postures) return
  const cells = works ? (state.fieldWorks?.cells ?? []).map(c => [c.col, c.row, c.side === 'blue' ? 0 : 1, fieldWorksStage(c.value)]).filter(c => c[3] > 0)
    .sort((a, b) => a[1] - b[1] || a[0] - b[0] || a[2] - b[2]).flat() : []
  const stealth = postures ? [...state.outposts.filter(o => o.troops > 0), ...state.columns.filter(c => !c.arrived && c.troops > 0)]
    .filter(f => f.posture === 'stealth').map(f => f.id).sort() : []
  const evidence = tracker.fieldEvidence ??= { revision: 1, samples: [] }
  const last = evidence.samples.at(-1)
  if (last && String(last.works ?? []) === String(cells) && String(last.stealth ?? []) === String(stealth)) return
  evidence.samples.push({ t: Math.round(Math.max(0, state.gameTime) * 100) / 100, ...(cells.length ? { works: cells } : {}), ...(stealth.length ? { stealth } : {}) })
}

/** Observe one canonical simulation tick and append only meaningful changes. */
export function observeReplayState(tracker: ReplayTracker, state: GameState, includeVisibility = true): ReplayFrame {
  observeFieldEvidence(tracker, state)
  observeTerrainEffects(state, effect => pushEvent(tracker,state,{
    type:'terrain-effect',side:effect.side,entityId:effect.sourceId,targetId:effect.targetId,
    ...(effect.from?{from:effect.from}:{}),to:effect.to,terrain:{...effect.terrain},
    amount:effect.terrain.actualDamage??effect.terrain.adjustedDamage,
    note:effect.terrain.kind==='blocked'?'Прямой огонь недоступен: промежуточная клетка закрывает линию видимости.'
      :effect.terrain.kind==='artillery'?'Артиллерийский удар: записано влияние укрытия на расчётный и фактический урон.'
      :'Прямой огонь: записаны отдельные множители местности, высоты и уязвимости на переходе.',
  }))
  observeArtilleryImpacts(state, impact => pushEvent(tracker, state, {
    type: 'artillery-impact', side: impact.side, entityId: impact.projectileId,
    targetId: impact.targetId, targetKind: impact.targetKind, amount: impact.amount,
    to: {col: impact.col, row: impact.row},
  }))
  const frame = captureReplayFrame(state, includeVisibility)
  const previous = tracker.previous
  if (previous) {
    const beforeForces = forceMap(previous)
    const afterForces = forceMap(frame)
    const resolvedColumns = new Set<string>()
    for (const [id, force] of afterForces) {
      if (beforeForces.has(id)) continue
      if (force.kind === 'outpost' && id.endsWith(':outpost')) {
        const columnId = id.slice(0, -':outpost'.length)
        const source = beforeForces.get(columnId)
        // createOutpost derives this exact id from the arriving column. The id
        // relation is therefore stronger evidence than position heuristics.
        if (source?.kind === 'column' && source.side === force.side) {
          resolvedColumns.add(columnId)
          pushEvent(tracker, state, {
            type: 'arrival',
            side: force.side,
            entityId: columnId,
            targetId: id,
            from: forceCell(source),
            to: forceCell(force),
          })
          continue
        }
      }
      pushEvent(tracker, state, {
        type: force.kind === 'column' ? 'movement-start' : 'arrival',
        side: force.side,
        entityId: id,
        from: { col: Math.round(force.x), row: Math.round(force.y) },
        to: {
          col: Math.round(force.targetX ?? force.x),
          row: Math.round(force.targetY ?? force.y),
        },
      })
    }

    const mergeCandidates = new Map<string, Array<{ id: string; force: RecordedForce }>>()
    for (const [id, force] of beforeForces) {
      if (force.kind !== 'column' || afterForces.has(id) || resolvedColumns.has(id)) continue
      const target = [...afterForces.values()].find(candidate => (
        candidate.kind === 'outpost'
        && candidate.side === force.side
        && forceTargetsCell(force, candidate)
      ))
      if (!target?.id) continue
      const previousTarget = beforeForces.get(target.id)
      if (previousTarget?.kind !== 'outpost' || previousTarget.side !== force.side) continue
      const candidates = mergeCandidates.get(target.id) ?? []
      candidates.push({ id, force })
      mergeCandidates.set(target.id, candidates)
    }
    for (const [targetId, candidates] of mergeCandidates) {
      const beforeTarget = beforeForces.get(targetId)
      const afterTarget = afterForces.get(targetId)
      if (!beforeTarget || !afterTarget) continue
      const troopIncrease = afterTarget.troops - beforeTarget.troops
      const arrivingTroops = candidates.reduce((sum, candidate) => sum + candidate.force.troops, 0)
      // Outposts do not regenerate. Exact troop conservation makes this a
      // reliable merge; combat in the same tick deliberately leaves it
      // unclassified instead of inventing an event.
      if (Math.abs(troopIncrease - arrivingTroops) > 1e-6) continue
      for (const candidate of candidates) {
        resolvedColumns.add(candidate.id)
        pushEvent(tracker, state, {
          type: 'merge',
          side: candidate.force.side,
          entityId: candidate.id,
          targetId,
          from: forceCell(candidate.force),
          to: forceCell(afterTarget),
          amount: candidate.force.troops,
        })
      }
    }

    for (const [id, force] of beforeForces) {
      if (afterForces.has(id) || force.kind === 'column' || resolvedColumns.has(id)) continue
      pushEvent(tracker, state, {
        type: 'position-lost',
        side: force.side,
        entityId: id,
        from: { col: Math.round(force.x), row: Math.round(force.y) },
      })
    }

    const previousProjectiles = new Set((previous.projectiles ?? []).map(projectile => projectile.id))
    for (const projectile of frame.projectiles ?? []) {
      if (previousProjectiles.has(projectile.id)) continue
      pushEvent(tracker, state, {
        type: 'artillery-fire',
        note: state.projectiles.find(p=>p.id===projectile.id)?.evidence,
        side: projectile.side,
        entityId: projectile.id,
        from: { col: Math.round(projectile.x), row: Math.round(projectile.y) },
        to: { col: projectile.tx, row: projectile.ty },
      })
    }

    for (const art of frame.artillery) {
      const old = previous.artillery.find(item => item.side === art.side)
      if (!old || art.hp >= old.hp) continue
      pushEvent(tracker, state, {
        type: 'artillery-hit',
        side: art.side,
        entityId: art.id,
        amount: old.hp - art.hp,
        to: { col: Math.round(art.x), row: Math.round(art.y) },
      })
    }

    for (const art of frame.artillery) {
      const old = previous.artillery.find(item => item.side === art.side)
      if (!old || old.moving || !art.moving || art.targetX == null || art.targetY == null) continue
      pushEvent(tracker, state, {
        type: 'movement-start',
        side: art.side,
        entityId: art.id,
        from: { col: Math.round(old.x), row: Math.round(old.y) },
        to: { col: Math.round(art.targetX), row: Math.round(art.targetY) },
        note: 'Перемещение артиллерии',
      })
    }

    const oldCasualties = previous.casualties ?? { blue: 0, red: 0 }
    const newCasualties = frame.casualties ?? { blue: 0, red: 0 }
    for (const side of ['blue', 'red'] as const) {
      const amount = (newCasualties[side] ?? 0) - (oldCasualties[side] ?? 0)
      if (amount > 0.001) pushEvent(tracker, state, { type: 'casualties', side, amount })
    }
  }

  const nextContacts = contactPairs(state)
  for (const pair of nextContacts) {
    if (tracker.contacts.has(pair)) continue
    const [entityId, targetId] = pair.split('|')
    pushEvent(tracker, state, { type: 'contact', entityId, targetId, note: 'Контакт начат' })
  }
  for (const pair of tracker.contacts) {
    if (nextContacts.has(pair)) continue
    const [entityId, targetId] = pair.split('|')
    pushEvent(tracker, state, { type: 'contact', entityId, targetId, note: 'Контакт завершён' })
  }
  tracker.contacts = nextContacts

  if (state.phase === 'ended') canonicalizeReplayTerminalEvent(tracker, state)
  tracker.previous = frame
  return frame
}
