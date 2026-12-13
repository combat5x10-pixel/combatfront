import type { Side } from '../../core/types'
import type { ServiceCaseEvidence, ServiceReviewSubject } from '../../../shared/service-investigations.mjs'
import type { BrigadeEvent, BrigadeRecording, StoredBrigadeFrame } from './debrief'

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
const count = (value: number) => Math.round(value)
const EPS = .011

/** A service check asks about an observed harmful episode. It does not establish
 * that the player caused an AI subordinate's loss, knew the hidden battlefield,
 * or had an available way to prevent it. New recordings retain the controller's
 * own gun constraints; absent historical decision facts remain questions. */
export function detectBrigadeServiceReviewSubjects(r: BrigadeRecording, side: Side): ServiceReviewSubject[] {
  const result: ServiceReviewSubject[] = [], si = side === 'blue' ? 0 : 1
  const frames = r.frames.filter(f => Number.isFinite(f.seconds) && f.seconds >= r.startSeconds && f.seconds <= r.durationSeconds + EPS)
  // An abandoned/partial recording is not a completed battle. Missing commands
  // cannot support a claim about the recorded response to a critical warning.
  if (!r.winner || frames.length < 3 || r.droppedCommands || r.droppedEvents || r.droppedFrames) return result
  const events = r.events.filter(e => e.seconds >= r.startSeconds && e.seconds <= r.durationSeconds + EPS)
  const area = (sector: number) => `РО-${String(sector + 1 + (9 - r.config.count) / 2).padStart(2, '0')}`
  const gun = (f: StoredBrigadeFrame, sector: number) => f.guns[sector]?.find(g => g[0] === si)
  const reserve = (f: StoredBrigadeFrame) => (f.reserve[si] ?? []).reduce((a, n) => a + n, 0) / 100
  const evidence = (id: string, kind: string, start: number, end: number, entities: string[], refs: BrigadeEvent[], description: string): ServiceCaseEvidence => ({
    id, kind, seconds: start, endSeconds: end, entityIds: entities, eventIds: refs.map(e => String(e.id)), description, scope: 'own-side-episode',
  })
  const window = (start: number, end: number): StoredBrigadeFrame[] | null => {
    const rows = frames.filter(f => f.seconds >= start - EPS && f.seconds <= end + EPS)
    return rows.length >= 3 && rows[0].seconds - start <= 1.1 && end - rows.at(-1)!.seconds <= 1.1
      && rows.every((f, i) => !i || f.seconds > rows[i - 1].seconds && f.seconds - rows[i - 1].seconds <= 1.5) ? rows : null
  }
  const isMove = (e: BrigadeEvent) => e.action === 'art_move' || e.action === 'artillery' && e.label === 'Смена позиции артиллерии'
  const ownCommands = (sector: number, start: number, end: number) => events.filter(e => e.side === side && e.kind === 'command'
    && (e.sector === sector || e.targetSector === sector) && e.seconds >= start && e.seconds <= end)
  const decisions = (sector:number,start:number,end:number):ServiceCaseEvidence[] => events.filter(e=>e.kind==='decision'&&e.side===side&&e.sector===sector&&e.controllerDecision&&e.seconds>=start&&e.seconds<=end).slice(-20).map(e=>({
    ...evidence(`controller-decision-${e.id}`,'controller_artillery_decision',e.seconds,e.seconds,[`brigade-${sector}-${side}-artillery`],[e],`${clock(e.seconds)}: ${e.label}. Состояние орудия: ${e.controllerDecision!.hp}/9; подавление ${e.controllerDecision!.suppressed?'есть':'нет'}; развёртывание ${Math.ceil(e.controllerDecision!.redeploySeconds)} с.`),
    controllerDecision:{...e.controllerDecision!},
  }))
  const checks = [
    'Какие сведения о ситуации были доступны комбригу в этот момент?',
    'Какие задачи комбат выполнял самостоятельно, а какие — по распоряжению комбрига?',
    'Были ли доступны нужные маршруты, время и управление для изменения задачи или усиления?',
    'Могли ли связь, подавление, занятость других сил или выполняемая задача объяснить принятые решения?',
  ]

  for (let sector = 0; sector < r.sectors[side].length; sector++) {
    const own = r.sectors[side][sector], label = area(sector)
    const ownEvents = events.filter(e => e.side === side && e.sector === sector)
    const loss = ownEvents.find(e => e.kind === 'artillery' && e.action === 'lost' && own.gunLostAt !== null && Math.abs(e.seconds - own.gunLostAt) <= .11)
    const gunEntity = `brigade-${sector}-${side}-artillery`

    // Consecutive recorded damage and the terminal loss establish an episode,
    // even when the recorder cannot prove that relocation was feasible.
    if (loss && own.neutralizedBy === 'shell') {
      const throughLoss = frames.filter(f => f.seconds <= loss.seconds + EPS)
      const hits = throughLoss.filter((f, i) => i > 0 && gun(f, sector) && gun(throughLoss[i - 1], sector)
        && gun(f, sector)![3] < gun(throughLoss[i - 1], sector)![3] - EPS)
      const first = hits[0], last = hits.at(-1)
      const rows = first && last && last.seconds - first.seconds >= 4 ? window(first.seconds, loss.seconds) : null
      if (hits.length >= 2 && rows && gun(rows.at(-1)!, sector)?.[3] === 0 && rows.every(f => !!gun(f, sector))) {
        const id = `brigade-artillery-${sector}-${loss.id}`
        const commands = ownCommands(sector, first.seconds, loss.seconds)
        const movements = commands.filter(isMove)
        const movingFrames = rows.filter(f => !!(gun(f, sector)![4] & 1)).length
        const positions = new Set(rows.map(f => `${gun(f, sector)![1]},${gun(f, sector)![2]}`)).size
        const brigade = commands.filter(e => e.actor === 'brigade'), battalion = commands.filter(e => e.actor === 'battalion')
        result.push({
          id, kind: 'artillery_loss', title: `${label}: потеря артиллерии после повторного обстрела`,
          summary: `С ${clock(first.seconds)} до ${clock(loss.seconds)} записаны повторные повреждения собственного орудия; в конце оно уничтожено огнём. Требуется разобрать реакцию на обстрел.`,
          action: `За этот отрезок принято распоряжений комбрига в районе: ${brigade.length}; команд комбата: ${battalion.length}, из них на смену позиции орудия: ${movements.length}. Действия комбата отдельно от решений комбрига.`,
          consequence: `В ${clock(loss.seconds)} собственная артиллерия в ${label} уничтожена артиллерийским огнём${r.lostSectors.includes(sector) ? '; район указан среди решающих для завершения боя' : ''}.`,
          opportunity: `Между первым записанным повреждением и потерей прошло ${count(loss.seconds - first.seconds)} с. Возможность сменить позицию, изменить огневую задачу или усилить прикрытие должна быть проверена по обстоятельствам; запись не доказывает, что потерю можно было предотвратить.`,
          question: `Какие решения приняли комбат и комбриг после первых повреждений артиллерии в ${label}, и что ограничивало ответ на обстрел?`,
          startSeconds: first.seconds, endSeconds: loss.seconds,
          evidence: [
            evidence(`${id}-damage`, 'artillery_damage_sequence', first.seconds, loss.seconds, [gunEntity], [loss],
              `Здоровье орудия по кадрам: ${hits.slice(0, 8).map(f => `${clock(f.seconds)} — ${gun(f, sector)![3] / 100}`).join('; ')}. Событие №${loss.id} подтверждает потерю; в записи указан механизм «shell».`),
            evidence(`${id}-response`, 'recorded_command_response', first.seconds, loss.seconds, [gunEntity], commands.slice(0, 60),
              `Распоряжений комбрига: ${brigade.length}; команд комбата: ${battalion.length}; приказов смены позиции: ${movements.length}. ${movingFrames || positions > 1 ? 'В кадрах зафиксировано движение или изменение позиции орудия; это не является эпизодом доказанного бездействия.' : 'В кадрах орудие оставалось на одной позиции. Доступность перемещения и причина сохранения позиции не установлены.'}`),
            ...decisions(sector,first.seconds,loss.seconds),
          ],
          checks: [...checks, 'Не препятствовали ли смене позиции подавление, развёртывание орудия или фактическая блокировка выхода?'],
        })
        continue
      }
    }

    // A critical warning becomes a specific subject only when the same episode
    // has a recorded harmful consequence. A defeat or a reserve balance alone
    // never creates one. Warning recovery ends the observation window.
    for (const warning of ownEvents.filter(e => e.kind === 'signal' && e.action === 'critical')) {
      const recovery = ownEvents.find(e => e.kind === 'signal' && e.action !== 'critical' && e.seconds > warning.seconds)
      const terminalLoss = loss && loss.seconds >= warning.seconds && loss.seconds <= (recovery?.seconds ?? Infinity)
      const end = terminalLoss ? loss.seconds : Math.min(recovery?.seconds ?? r.durationSeconds, warning.seconds + 60, r.durationSeconds)
      if (end - warning.seconds < 12) continue
      const rows = window(warning.seconds, end)
      if (!rows) continue
      const first = rows[0], last = rows.at(-1)!
      const hasCasualties = rows.every(f => Number.isFinite(f.casualties?.[sector]?.[si]))
      const casualties = hasCasualties ? (last.casualties![sector][si] - first.casualties![sector][si]) / 100 : null
      const artilleryLost = !!loss && Math.abs(loss.seconds - end) <= EPS && (gun(first, sector)?.[3] ?? 0) > 0 && gun(last, sector)?.[3] === 0
      const severeLosses = casualties !== null && casualties >= Math.max(25, own.start * .4)
      if (!artilleryLost && !severeLosses) continue
      const id = `brigade-response-${sector}-${warning.id}`
      const commands = ownCommands(sector, warning.seconds, end)
      const brigade = commands.filter(e => e.actor === 'brigade'), battalion = commands.filter(e => e.actor === 'battalion')
      const reinforcements = commands.filter(e => (e.action === 'reinforce' || e.action === 'transfer') && (e.targetSector ?? e.sector) === sector)
      const arrivals = ownEvents.filter(e => e.kind === 'arrival' && e.seconds >= warning.seconds && e.seconds <= end)
      const reserveKnown = rows.every(f => Array.isArray(f.reserve[si]) && f.reserve[si].length === r.config.count && f.reserve[si].every(Number.isFinite))
      const remaining = reserveKnown ? Math.min(...rows.map(reserve)) : null
      const harm = artilleryLost ? `В ${clock(end)} собственная артиллерия ${own.neutralizedBy === 'capture' ? 'захвачена' : own.neutralizedBy === 'shell' ? 'уничтожена огнём' : 'потеряна'}.` : `За ${count(end - warning.seconds)} с боевые потери района выросли на ${count(casualties!)} ед.`
      const proof = [
        evidence(`${id}-warning`, 'critical_signal', warning.seconds, warning.seconds, [], [warning], `${clock(warning.seconds)}: комбат передал критический сигнал из ${label}; до конца наблюдаемого эпизода — ${count(end - warning.seconds)} с.`),
        evidence(`${id}-consequence`, artilleryLost ? 'artillery_loss' : 'casualty_change', warning.seconds, end, [artilleryLost ? gunEntity : `brigade-${sector}-${side}-forces`], artilleryLost ? [loss!] : [],
          `${harm}${casualties !== null && artilleryLost ? ` Боевые потери района за этот же интервал выросли на ${count(casualties)} ед.` : ''} Это потери района; они не приписываются автоматически отдельному приказу или лично комбригу.`),
        evidence(`${id}-response`, 'recorded_command_response', warning.seconds, end, [`brigade-${sector}-${side}-command`], commands.slice(0, 60),
          `Принято распоряжений комбрига: ${brigade.length}; команд комбата: ${battalion.length}; новых направлений подкрепления в район: ${reinforcements.length}. Прибыло ${count(arrivals.reduce((n, e) => n + (e.amount ?? 0), 0))} ед. подкрепления. Приказы до сигнала и фактическую возможность их исполнения необходимо учитывать отдельно.`),
      ]
      if (remaining !== null && remaining >= 25) proof.push(evidence(`${id}-reserve`, 'recorded_rear_reserve', warning.seconds, end, [`brigade-reserve-${side}`], [],
        `Во всех кадрах интервала в резерве бригады оставалось не менее ${count(remaining)} ед.; в начале — ${count(reserve(first))}, в конце — ${count(reserve(last))}. Наличие резерва не доказывает возможность доставить его в этот район вовремя.`))
      proof.push(...decisions(sector,warning.seconds,end))
      result.push({
        id, kind: 'command_response', title: `${label}: реакция на критический сигнал`,
        summary: `После критического сигнала в ${clock(warning.seconds)} обстановка ухудшилась: ${harm.charAt(0).toLowerCase() + harm.slice(1)} Проверяется конкретный отрезок ${clock(warning.seconds)}–${clock(end)}.`,
        action: `За этот отрезок принято распоряжений комбрига: ${brigade.length}; команд комбата: ${battalion.length}. Приказы и действия разных уровней командования оцениваются раздельно.`,
        consequence: `${label}: ${harm}${artilleryLost && r.lostSectors.includes(sector) ? ' Потеря района связана с завершением боя.' : ''}`,
        opportunity: `От сигнала до последствия прошло ${count(end - warning.seconds)} с.${remaining !== null && remaining >= 25 ? ` В резерве всё это время оставалось не менее ${count(remaining)} ед.` : ''} Проверке подлежат доступные в тот момент варианты: изменение задачи, прикрытие, отход или подкрепление с учётом времени маршрута; их осуществимость не предполагается заранее.`,
        question: `Какой ответ на критический сигнал из ${label} был выбран, как он исполнялся и какие обстоятельства помешали остановить ухудшение?`,
        startSeconds: warning.seconds, endSeconds: end, evidence: proof, checks,
      })
      break
    }
  }
  return result
}
