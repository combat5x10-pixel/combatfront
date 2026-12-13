import type { GridCell, Side } from '@core/types'
import { getMapDefinition } from '@core/maps/catalog'
import { getMapCell, getDirectDamageTakenMultiplier } from '@core/maps/terrain'
import type { MapCell, MapEdge } from '@core/maps/types'
import type {
  BattleRecord,
  ReplayArtillery,
  ReplayEvent,
  ReplayForce,
  ReplayFrame,
  ReplayRecording,
} from '../types'

export type TacticalInsightKind = 'success' | 'improvement' | 'neutral'

export interface TacticalInsight {
  id: string
  kind: TacticalInsightKind
  title: string
  detail: string
  seconds: number
  cell?: GridCell
  evidenceEventIds: string[]
}

export interface TacticalReport {
  side: Side
  outcome: BattleRecord['outcome']
  observations: TacticalInsight[]
}

interface LocatedEntity {
  side: Side
  kind: ReplayForce['kind'] | 'artillery'
  cell: GridCell
}

interface TerrainEvidence {
  score: number
  kind: TacticalInsightKind
  title: string
  detail: string
  seconds: number
  cell: GridCell
  eventIds: string[]
}

function otherSide(side: Side): Side {
  return side === 'blue' ? 'red' : 'blue'
}

function safeSeconds(recording: ReplayRecording, seconds: number): number {
  return Math.max(0, Math.min(recording.durationSeconds, Number.isFinite(seconds) ? seconds : 0))
}

function cellOf(entity: ReplayForce | ReplayArtillery): GridCell {
  return { col: Math.round(entity.x), row: Math.round(entity.y) }
}

function sameCell(left: GridCell, right: GridCell): boolean {
  return left.col === right.col && left.row === right.row
}

function frameNear(recording: ReplayRecording, seconds: number): ReplayFrame | null {
  let nearest: ReplayFrame | null = null
  let distance = Number.POSITIVE_INFINITY
  for (const frame of recording.frames) {
    const nextDistance = Math.abs(frame.seconds - seconds)
    if (nextDistance < distance || (nextDistance === distance && frame.seconds <= seconds)) {
      nearest = frame
      distance = nextDistance
    }
  }
  return nearest
}

function locateEntity(recording: ReplayRecording, id: string | undefined, seconds: number): LocatedEntity | null {
  if (!id) return null
  let nearest: { entity: ReplayForce | ReplayArtillery; seconds: number; kind: LocatedEntity['kind'] } | null = null
  for (const frame of recording.frames) {
    const force = frame.forces.find(item => item.id === id)
    const artillery = frame.artillery.find(item => item.id === id)
    const entity = force ?? artillery
    if (!entity) continue
    if (!nearest || Math.abs(frame.seconds - seconds) < Math.abs(nearest.seconds - seconds)) {
      nearest = { entity, seconds: frame.seconds, kind: force?.kind ?? 'artillery' }
    }
  }
  return nearest ? { side: nearest.entity.side, kind: nearest.kind, cell: cellOf(nearest.entity) } : null
}

function sortedEvents(recording: ReplayRecording): ReplayEvent[] {
  return [...(recording.events ?? [])].sort((left, right) => (
    left.seconds - right.seconds
    || left.tick - right.tick
    || (left.seq ?? 0) - (right.seq ?? 0)
    || left.id.localeCompare(right.id)
  ))
}

function activeGroundForces(frame: ReplayFrame | null, side: Side): ReplayForce[] {
  if (!frame) return []
  return frame.forces.filter(force => force.side === side && force.kind !== 'base' && force.troops > 0)
}

function groupCountLabel(count: number): string {
  const modulo100 = count % 100
  const modulo10 = count % 10
  if (modulo100 >= 11 && modulo100 <= 14) return `${count} групп`
  if (modulo10 === 1) return `${count} группа`
  if (modulo10 >= 2 && modulo10 <= 4) return `${count} группы`
  return `${count} групп`
}

function firstContactAndPosture(
  recording: ReplayRecording,
  events: ReplayEvent[],
  side: Side,
): TacticalInsight {
  const contact = events.find(event => event.type === 'contact' && event.note !== 'Контакт завершён')
  if (!contact) {
    const seconds = safeSeconds(recording, recording.durationSeconds)
    const frame = frameNear(recording, seconds)
    const groups = activeGroundForces(frame, side)
    return {
      id: 'contact-posture',
      kind: 'neutral',
      title: 'Наземный контакт не подтверждён',
      detail: recording.revision >= 2
        ? `Самописец не зарегистрировал начала наземного контакта. К последнему кадру вне базы оставалось: ${groupCountLabel(groups.length)}.`
        : 'Запись прежнего формата не содержит журнала контактов, поэтому момент сближения установить нельзя.',
      seconds,
      evidenceEventIds: [],
    }
  }

  const seconds = safeSeconds(recording, contact.seconds)
  const left = locateEntity(recording, contact.entityId, seconds)
  const right = locateEntity(recording, contact.targetId, seconds)
  const ownLocation = left?.side === side ? left : right?.side === side ? right : null
  const frame = frameNear(recording, seconds)
  const groups = activeGroundForces(frame, side)
  const total = groups.reduce((sum, force) => sum + Math.max(0, force.troops), 0)
  const largest = groups.reduce((maximum, force) => Math.max(maximum, force.troops), 0)
  const largestShare = total > 0 ? Math.round(largest / total * 100) : 0
  const posture = groups.length === 0
    ? 'В кадре контакта боевые группы этой стороны вне базы не определены.'
    : `Вне базы действовали ${groupCountLabel(groups.length)}; крупнейшая содержала ${largestShare}% их численности.`
  return {
    id: 'contact-posture',
    kind: 'neutral',
    title: 'Первый контакт · боевой порядок',
    detail: `Начало наземного контакта зарегистрировано самописцем. ${posture}`,
    seconds,
    cell: ownLocation?.cell ?? contact.from ?? contact.to,
    evidenceEventIds: [contact.id],
  }
}

function terrainName(cell: MapCell): string {
  if (cell.label) return cell.label
  if (cell.layers.structures === 'ruins') return 'руины'
  if (cell.layers.vegetation === 'forest') return 'лес'
  if (cell.layers.water === 'wetland' || cell.layers.surface === 'waterlogged') return 'заболоченный участок'
  if (cell.layers.road === 'road') return 'дорога'
  return 'открытый участок'
}

function elevationMedian(recording: ReplayRecording): number {
  const elevations = getMapDefinition(recording.mapId).cells
    .map(cell => cell.elevationM)
    .sort((left, right) => left - right)
  return elevations[Math.floor(elevations.length / 2)] ?? 0
}

function forceVisitAfter(
  recording: ReplayRecording,
  side: Side,
  cell: GridCell,
  seconds: number,
): { frame: ReplayFrame; force: ReplayForce } | null {
  const deadline = Math.min(recording.durationSeconds, seconds + 120)
  for (const frame of recording.frames) {
    if (frame.seconds < seconds || frame.seconds > deadline) continue
    const force = frame.forces.find(item => (
      item.side === side
      && item.kind !== 'base'
      && item.troops > 0
      && sameCell(cellOf(item), cell)
    ))
    if (force) return { frame, force }
  }
  return null
}

function sameEdge(left: GridCell, right: GridCell, edge: MapEdge): boolean {
  return (sameCell(left, edge.a) && sameCell(right, edge.b))
    || (sameCell(left, edge.b) && sameCell(right, edge.a))
}

function crossingEvidence(recording: ReplayRecording, side: Side): TerrainEvidence | null {
  const edges = getMapDefinition(recording.mapId).edges.filter(edge => edge.crossing)
  if (edges.length === 0) return null
  const previousById = new Map<string, { cell: GridCell; seconds: number }>()
  for (const frame of recording.frames) {
    for (const force of frame.forces) {
      if (force.side !== side || force.kind !== 'column' || !force.id || force.troops <= 0) continue
      const current = cellOf(force)
      const previous = previousById.get(force.id)
      if (previous && !sameCell(previous.cell, current)) {
        const edge = edges.find(candidate => sameEdge(previous.cell, current, candidate))
        if (edge?.crossing) {
          const label = edge.crossing === 'bridge' ? 'мост' : 'брод'
          const exposure = edge.crossing === 'bridge' ? '+20%' : '+30%'
          return {
            score: edge.crossing === 'bridge' ? 4 : 3,
            kind: 'neutral',
            title: `Переправа пройдена · ${label}`,
            detail: `Последовательные кадры подтверждают переход движущейся группы через ${label}. На переправе расчёт повышает уязвимость на ${exposure}.`,
            seconds: safeSeconds(recording, frame.seconds),
            cell: current,
            eventIds: [],
          }
        }
      }
      previousById.set(force.id, { cell: current, seconds: frame.seconds })
    }
  }
  return null
}

function contactHeightEvidence(
  recording: ReplayRecording,
  events: ReplayEvent[],
  side: Side,
): TerrainEvidence | null {
  for (const event of events) {
    if (event.type !== 'contact' || event.note === 'Контакт завершён') continue
    const left = locateEntity(recording, event.entityId, event.seconds)
    const right = locateEntity(recording, event.targetId, event.seconds)
    if (!left || !right || left.side === right.side) continue
    const own = left.side === side ? left : right.side === side ? right : null
    const enemy = left.side === side ? right : left
    if (!own || enemy.side !== otherSide(side)) continue
    const ownElevation = getMapCell(recording.mapId, own.cell.col, own.cell.row).elevationM
    const enemyElevation = getMapCell(recording.mapId, enemy.cell.col, enemy.cell.row).elevationM
    const delta = ownElevation - enemyElevation
    if (Math.abs(delta) < 20) continue
    const advantaged = delta > 0
    return {
      score: 6,
      kind: advantaged ? 'success' : 'improvement',
      title: advantaged ? 'Контакт принят с высоты' : 'Контакт принят снизу',
      detail: advantaged
        ? `В момент контакта ваша группа находилась на ${Math.round(delta)} м выше противника — порог высотного преимущества подтверждён цифровой картой.`
        : `В момент контакта ваша группа находилась на ${Math.round(Math.abs(delta))} м ниже противника; цифровая карта фиксирует высотное преимущество у другой стороны.`,
      seconds: safeSeconds(recording, event.seconds),
      cell: own.cell,
      eventIds: [event.id],
    }
  }
  return null
}

function orderedTerrainEvidence(
  recording: ReplayRecording,
  events: ReplayEvent[],
  side: Side,
): TerrainEvidence | null {
  const median = elevationMedian(recording)
  const candidates: TerrainEvidence[] = []
  for (const event of events) {
    if (event.type !== 'command' || event.side !== side || event.action !== 'deploy' || !event.to) continue
    const visit = forceVisitAfter(recording, side, event.to, event.seconds)
    if (!visit) continue
    const cell = getMapCell(recording.mapId, event.to.col, event.to.row)
    const elevationDelta = Math.round(cell.elevationM - median)
    if (cell.layers.cover === 'strong' || cell.layers.cover === 'light') {
      const reduction = `${Math.round((1-getDirectDamageTakenMultiplier(recording.mapId,event.to.col,event.to.row))*100)}%`
      candidates.push({
        score: cell.layers.cover === 'strong' ? 5 : 4,
        kind: 'success',
        title: `Занято укрытие · ${terrainName(cell)}`,
        detail: `После приказа на этот квадрат кадр в ${Math.round(visit.frame.seconds)} с подтверждает присутствие вашей группы. Цифровая карта снижает здесь прямой урон на ${reduction}.`,
        seconds: safeSeconds(recording, visit.frame.seconds),
        cell: event.to,
        eventIds: [event.id],
      })
      continue
    }
    if (elevationDelta >= 15) {
      candidates.push({
        score: 4,
        kind: 'success',
        title: 'Занята высокая отметка',
        detail: `После приказа группа зафиксирована на высоте ${cell.elevationM} м — на ${elevationDelta} м выше медианы карты. Преимущество в конкретном огневом обмене этим фактом не доказывается.`,
        seconds: safeSeconds(recording, visit.frame.seconds),
        cell: event.to,
        eventIds: [event.id],
      })
      continue
    }
    if (cell.layers.water === 'wetland' || cell.layers.surface === 'waterlogged') {
      candidates.push({
        score: 3,
        kind: 'improvement',
        title: 'Манёвр вошёл в заболоченный участок',
        detail: `Приказ и последующий кадр подтверждают занятие квадрата. Базовая скорость на таком грунте составляет 55% от открытой местности.`,
        seconds: safeSeconds(recording, visit.frame.seconds),
        cell: event.to,
        eventIds: [event.id],
      })
    }
  }
  return candidates.sort((left, right) => right.score - left.score || left.seconds - right.seconds)[0] ?? null
}

function terrainInsight(recording: ReplayRecording, events: ReplayEvent[], side: Side): TacticalInsight {
  const evidence = [
    contactHeightEvidence(recording, events, side),
    orderedTerrainEvidence(recording, events, side),
    crossingEvidence(recording, side),
  ].filter((item): item is TerrainEvidence => item !== null)
    .sort((left, right) => right.score - left.score || left.seconds - right.seconds)[0]

  if (evidence) {
    return {
      id: 'terrain',
      kind: evidence.kind,
      title: evidence.title,
      detail: evidence.detail,
      seconds: evidence.seconds,
      cell: evidence.cell,
      evidenceEventIds: evidence.eventIds,
    }
  }
  const firstCell = getMapDefinition(recording.mapId).cells[0]
  const flat = getMapDefinition(recording.mapId).cells.every(cell => cell.elevationM === firstCell.elevationM
    && cell.layers.vegetation === 'none' && cell.layers.structures === 'none' && cell.layers.water === 'none')
  return {
    id: 'terrain',
    kind: 'neutral',
    title: flat ? 'Рельефного преимущества нет' : 'Использование рельефа не доказано',
    detail: flat
      ? 'Все клетки этой учебной равнины имеют одинаковые базовые свойства; запись не может выделить преимущество отдельной позиции.'
      : 'Не найдено сочетания приказа и последующего кадра, которое подтверждало бы занятие высоты, укрытия или прохождение переправы.',
    seconds: 0,
    evidenceEventIds: [],
  }
}

function firstArtilleryDestruction(
  recording: ReplayRecording,
  side: Side,
): { seconds: number; cell: GridCell } | null {
  for (const frame of recording.frames) {
    const artillery = frame.artillery.find(item => item.side === side)
    if (artillery && artillery.hp <= 0) return { seconds: frame.seconds, cell: cellOf(artillery) }
  }
  return null
}

function artilleryInsight(recording: ReplayRecording, events: ReplayEvent[], side: Side): TacticalInsight {
  const enemy = otherSide(side)
  const ownFires = events.filter(event => event.type === 'artillery-fire' && event.side === side)
  const enemyHits = events.filter(event => event.type === 'artillery-hit' && event.side === enemy)
  const ownDestruction = firstArtilleryDestruction(recording, side)
  const enemyDestruction = firstArtilleryDestruction(recording, enemy)
  if (ownDestruction && enemyDestruction) {
    const moment = Math.max(ownDestruction.seconds, enemyDestruction.seconds)
    return {
      id: 'artillery',
      kind: 'neutral',
      title: 'Взаимная потеря главных огневых средств',
      detail: 'Кадры подтверждают уничтожение обеих артиллерийских групп. Это не считается односторонним успехом: после обмена обе стороны лишились главного дальнего огневого ресурса.',
      seconds: safeSeconds(recording, moment),
      cell: ownDestruction.seconds >= enemyDestruction.seconds ? ownDestruction.cell : enemyDestruction.cell,
      evidenceEventIds: events.filter(event => event.type === 'artillery-hit').map(event => event.id),
    }
  }
  if (enemyDestruction) {
    return {
      id: 'artillery',
      kind: 'success',
      title: 'Артиллерия противника выведена из строя',
      detail: `Кадр подтверждает падение её ресурса до 0 HP. До этого ваша сторона произвела выстрелов: ${ownFires.length}; запись не приписывает уничтожение конкретному выстрелу без отдельного события попадания.`,
      seconds: safeSeconds(recording, enemyDestruction.seconds),
      cell: enemyDestruction.cell,
      evidenceEventIds: enemyHits.map(event => event.id),
    }
  }
  if (ownDestruction) {
    return {
      id: 'artillery',
      kind: 'improvement',
      title: 'Потеряно главное огневое средство',
      detail: `Кадр подтверждает 0 HP вашей артиллерии. До её потери сторона успела произвести выстрелов: ${ownFires.length}.`,
      seconds: safeSeconds(recording, ownDestruction.seconds),
      cell: ownDestruction.cell,
      evidenceEventIds: events.filter(event => event.type === 'artillery-hit' && event.side === side).map(event => event.id),
    }
  }
  if (ownFires.length > 0) {
    const first = ownFires[0]
    return {
      id: 'artillery',
      kind: enemyHits.length > 0 ? 'success' : 'neutral',
      title: enemyHits.length > 0 ? 'Артиллерия нанесла подтверждённый урон' : 'Артиллерия введена в бой',
      detail: `Зафиксировано выстрелов: ${ownFires.length}${enemyHits.length > 0 ? `; повреждений артиллерии противника: ${Math.round(enemyHits.reduce((sum, event) => sum + (event.amount ?? 0), 0))} HP` : '. Результат по отдельным целям журнал не доказывает'}.`,
      seconds: safeSeconds(recording, first.seconds),
      cell: first.from ?? first.to,
      evidenceEventIds: [...ownFires, ...enemyHits].map(event => event.id),
    }
  }
  const initiallyAlive = recording.frames.some(frame => frame.artillery.some(item => item.side === side && item.hp > 0))
  return {
    id: 'artillery',
    kind: recording.revision >= 2 && initiallyAlive ? 'improvement' : 'neutral',
    title: recording.revision >= 2 && initiallyAlive ? 'Не зафиксировано применения артиллерии' : 'Применение артиллерии не установлено',
    detail: recording.revision >= 2 && initiallyAlive
      ? 'Артиллерия присутствует в кадрах с положительным HP, но журнал не содержит ни одного её выстрела с вашей стороны. Стоит проверить, были ли доступные цели: сама запись этого не доказывает.'
      : 'Формат записи не позволяет надёжно оценить отданные артиллерийские приказы.',
    seconds: 0,
    evidenceEventIds: [],
  }
}

function commandInsight(recording: ReplayRecording, events: ReplayEvent[], side: Side): TacticalInsight {
  const accepted = events.filter(event => event.type === 'command' && event.side === side)
  const rejected = events.filter(event => event.type === 'command-rejected' && event.side === side)
  if (rejected.length > 0) {
    const first = rejected[0]
    return {
      id: 'commands',
      kind: 'improvement',
      title: `Отклонено приказов: ${rejected.length}`,
      detail: `Первый отклонённый приказ: ${first.note ?? 'условия выполнения не соблюдены'}. Принято приказов этой стороны: ${accepted.length}.`,
      seconds: safeSeconds(recording, first.seconds),
      cell: first.to ?? first.from,
      evidenceEventIds: rejected.map(event => event.id),
    }
  }
  if (recording.revision >= 2 && accepted.length > 0) {
    return {
      id: 'commands',
      kind: 'success',
      title: 'Приказы прошли без отклонений',
      detail: `Самописец зарегистрировал ${accepted.length} принятых приказов вашей стороны и ни одного отклонённого. Это оценка исполнимости, а не качества замысла.`,
      seconds: safeSeconds(recording, accepted[accepted.length - 1].seconds),
      cell: accepted[accepted.length - 1].to,
      evidenceEventIds: accepted.map(event => event.id),
    }
  }
  return {
    id: 'commands',
    kind: 'neutral',
    title: 'Недостаточно данных о приказах',
    detail: recording.revision >= 2
      ? 'В журнале нет приказов вашей стороны, поэтому оценивать их исполнимость нельзя.'
      : 'Запись прежнего формата не содержит журнала принятых и отклонённых приказов.',
    seconds: 0,
    evidenceEventIds: [],
  }
}

function lossExchangeInsight(recording: ReplayRecording, record: BattleRecord): TacticalInsight {
  const own = Math.max(0, Math.round(record.ownLosses))
  const enemy = Math.max(0, Math.round(record.enemyLosses))
  const kind: TacticalInsightKind = own < enemy ? 'success' : own > enemy ? 'improvement' : 'neutral'
  const title = own < enemy
    ? 'Размен по потерям в вашу пользу'
    : own > enemy
      ? 'Размен по потерям не в вашу пользу'
      : 'Равный размен по потерям'
  return {
    id: 'loss-exchange',
    kind,
    title,
    detail: `Итог боя: свои потери — ${own}, потери противника — ${enemy}. Это соотношение не объясняет причину результата само по себе.`,
    seconds: safeSeconds(recording, recording.durationSeconds),
    evidenceEventIds: [],
  }
}

function turningPointInsight(
  recording: ReplayRecording,
  record: BattleRecord,
  events: ReplayEvent[],
): TacticalInsight {
  const side = record.side
  const enemy = otherSide(side)
  const totalLosses = Math.max(0, record.ownLosses) + Math.max(0, record.enemyLosses)
  const lossGapThreshold = Math.max(3, Math.ceil(totalLosses * 0.12))
  let ownCumulative = 0
  let enemyCumulative = 0
  let selected: ReplayEvent | null = null
  let selectedLosses: { own: number; enemy: number } | null = null
  for (const event of events) {
    if (event.type === 'casualties') {
      if (event.side === side) ownCumulative += Math.max(0, event.amount ?? 0)
      if (event.side === enemy) enemyCumulative += Math.max(0, event.amount ?? 0)
      if (Math.abs(ownCumulative - enemyCumulative) >= lossGapThreshold) {
        selected = event
        selectedLosses = { own: ownCumulative, enemy: enemyCumulative }
        break
      }
      continue
    }
    if (event.type === 'position-lost' || event.type === 'artillery-hit') {
      selected = event
      break
    }
  }

  if (!selected) {
    return {
      id: 'turning-point',
      kind: 'neutral',
      title: 'Один переломный эпизод не выделяется',
      detail: 'Журнал не содержит потери позиции, поражения артиллерии или момента, когда накопленный разрыв потерь достиг расчётного порога. Причину исхода нельзя свести к одному событию.',
      seconds: safeSeconds(recording, recording.durationSeconds),
      evidenceEventIds: [],
    }
  }

  const affectedSide = selected.side
  const kind: TacticalInsightKind = affectedSide === side
    ? 'improvement'
    : affectedSide === enemy
      ? 'success'
      : 'neutral'
  if (selected.type === 'position-lost') {
    return {
      id: 'turning-point',
      kind,
      title: 'Первый переломный эпизод · потеря позиции',
      detail: affectedSide === side
        ? 'Это первая зафиксированная необратимая потеря вашей позиции; запись не доказывает, что она одна решила исход боя.'
        : 'Это первая зафиксированная необратимая потеря позиции противника; запись не доказывает, что она одна решила исход боя.',
      seconds: safeSeconds(recording, selected.seconds),
      cell: selected.from ?? selected.to,
      evidenceEventIds: [selected.id],
    }
  }
  if (selected.type === 'artillery-hit') {
    return {
      id: 'turning-point',
      kind,
      title: 'Первый переломный эпизод · удар по артиллерии',
      detail: `Первым критическим изменением стал урон ${Math.max(0, Math.round(selected.amount ?? 0))} HP по ${affectedSide === side ? 'вашей' : affectedSide === enemy ? 'вражеской' : 'неустановленной'} артиллерии. Дальнейший эффект оценивается отдельно по кадрам.`,
      seconds: safeSeconds(recording, selected.seconds),
      cell: selected.to ?? selected.from,
      evidenceEventIds: [selected.id],
    }
  }

  return {
    id: 'turning-point',
    kind,
    title: 'Первый переломный эпизод · разрыв потерь',
    detail: `Здесь накопленный разрыв впервые достиг порога ${lossGapThreshold}: свои потери — ${Math.round(selectedLosses?.own ?? 0)}, потери противника — ${Math.round(selectedLosses?.enemy ?? 0)}. Это маркер динамики, а не доказательство единственной причины.`,
    seconds: safeSeconds(recording, selected.seconds),
    evidenceEventIds: [selected.id],
  }
}

/**
 * Deterministic local debrief. Every statement is derived from the validated
 * replay, the player's battle record and the released digital map. It does not
 * call a model and deliberately avoids causal claims unsupported by the log.
 */
export function analyzeTacticalReplay(
  recording: ReplayRecording,
  record: BattleRecord,
): TacticalReport {
  const events = sortedEvents(recording)
  const side = record.side
  return {
    side,
    outcome: record.outcome,
    observations: [
      firstContactAndPosture(recording, events, side),
      terrainInsight(recording, events, side),
      artilleryInsight(recording, events, side),
      commandInsight(recording, events, side),
      lossExchangeInsight(recording, record),
      turningPointInsight(recording, record, events),
    ],
  }
}
