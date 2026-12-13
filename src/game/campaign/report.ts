import type { BattleRecord } from '../../types'
import { AWARDS, MISSIONS, campaignCareer, nextMission, chapterFor, type MissionId } from './catalog'
import type { CampaignResult } from './progress'

/** Campaign goals, rather than the artillery-only victory rule, define this report. */
export function campaignReport(result: CampaignResult, completed: readonly string[]) {
  const id = result.mission ?? '01'
  const mission = MISSIONS[id]
  const facts: string[] = []
  const recommendations: string[] = []
  if (id === '01') {
    facts.push(`Передовой рубеж: ${result.scoutsRetained ?? 0} из 4 опорников.`, `Резерв второй линии: ${Math.floor(result.rearTroops ?? 0)} бойцов.`)
    if (result.responseSeconds != null) facts.push(`Приказ поддержке отдан через ${result.responseSeconds.toFixed(1)} с после обнаружения атаки.`)
    else facts.push('Приказ поддержке после обнаружения атаки не зафиксирован.')
    if (!result.success && (result.scoutsRetained ?? 0) < 4) recommendations.push('Восстановите четыре малых опорника после контакта; основной состав оставьте за ними.')
    if (result.pursued) recommendations.push('Приказ требовал восстановить оборону. Верните выдвинутые группы за передовой рубеж.')
  } else {
    if ((result.initialCohort ?? 0) > 0) facts.push(`Из исходных групп выведено ${Math.floor(result.evacuated ?? 0)} из ${Math.floor(result.initialCohort!)} бойцов.`)
    if (mission.blueArt) facts.push(`Приказы батарее: ${result.shots ?? 0} на огонь, ${result.moves ?? 0} на перемещение.`)
    if (result.neutralizedBy) facts.push(`Вражеская батарея ${result.neutralizedBy === 'capture' ? 'нейтрализована наземной группой' : 'уничтожена огнём'}.`)
    if (result.earlyContact) facts.push('Разведка обнаружила подход противника до ближнего контакта.')
    if (result.completedStages?.length) facts.push(`Завершено этапов: ${result.completedStages.length}.`)
  }
  if (!result.success) recommendations.push('Откройте повтор у последнего выполненного этапа и сопоставьте приказ, положение групп и время подхода поддержки.')
  if(result.company){const c=result.company;facts.push(`Объединений: ${c.merges}. Наибольшее соединение: ${Math.floor(c.maxMass)} бойцов.`,`Частичных выходов из контакта: ${c.withdrawals}.`,`В прикрытии оставлено: ${Math.floor(c.guardCommitted)}; погибло: ${Math.floor(c.guardLost)}; вернулось: ${Math.floor(c.guardReturned)}.`,`Районов малой разведки: ${c.smallAreas.length}. Огонь по наблюдаемым целям: ${c.observedShots}.`)}
  const reward = result.success && completed.includes(id) && (mission.award||mission.promotion)
    ? mission.award
      ? { kind: 'award' as const, id: mission.award, name: AWARDS[mission.award].name, newlyEarned: result.firstCompletion === true }
      : { kind: 'promotion' as const, name: mission.promotion!, newlyEarned: result.firstCompletion === true }
    : null
  if(id==='c10')facts.push(result.company?.westCovered?'Дополнительная задача: западный подход прикрыт.':'Дополнительная задача: западный подход не был прикрыт.')
  return {
    id, mission, facts, recommendations, reward,
    rank: campaignCareer(completed,chapterFor(id)).rank,
    selectedMission: (result.success ? nextMission(completed,chapterFor(id)) ?? id : id) as MissionId,
  }
}

/** TRAIN- keeps campaign recordings compatible with the existing review archive. */
export function campaignReplayRecord(result: CampaignResult): BattleRecord {
  const mission = MISSIONS[result.mission ?? '01']
  const id = result.replayId ?? `TRAIN-${result.attemptId}`
  return {
    id, roomCode: id, side: 'blue', opponentName: `Миссия ${mission.id.replace(/^c/, '')} · ${mission.title}`,
    mapId: mission.mapId, outcome: result.success ? 'victory' : 'defeat',
    // Campaign interpretation is supplied to ReplayScene; this legacy field is not shown as its objective.
    reason: result.neutralizedBy === 'capture' ? 'captured' : result.neutralizedBy ? 'destroyed' : 'abandoned',
    ownLosses: Math.round(result.losses), enemyLosses: Math.round(result.enemyLosses),
    durationSeconds: result.duration, finishedAt: result.finishedAt,
    replayAvailable: result.replayAvailable === true, mode: 'training', replayRevision: 2,
  }
}
