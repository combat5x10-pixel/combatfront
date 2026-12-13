import { type AcademyState } from './domain'
import { armyStrength } from '../../core/mechanics/mechanic1/army-strength'
import type { VisualFrame } from './visual-trace'
import {controllerSupervision} from './controller-supervision'
import { isExhaustionBout,tournamentFixtures,tournamentRoster,playerFixture, type AcademyTournament, type TournamentBout,type TournamentParticipantId } from './benchmarks'

/** Match pacing is independent of simulation time; human fixtures block the queue. */
export const CHAMPIONSHIP_INTERVAL_MS = 60 * 60 * 1000
export const nextChampionshipAt=(now:number)=>(Math.floor(now/CHAMPIONSHIP_INTERVAL_MS)+1)*CHAMPIONSHIP_INTERVAL_MS
export const tournamentDue = (run: AcademyTournament, now: number) =>
  ['queued','running'].includes(run.status) && !playerFixture(tournamentFixtures(run.seedOffset,run.suiteVersion,run.calendarVersion)[run.completed]) && (!!run.checkpoint || (run.nextMatchAt ?? 0) <= now)

export function championshipActivity(run: AcademyTournament, now=Date.now(), budget?:AcademyState['computeBudget']) {
  const next=tournamentFixtures(run.seedOffset,run.suiteVersion,run.calendarVersion)[run.completed]
  // Match starts are paced hourly; teaching exhaustion cannot pause the season.
  void budget;const exhausted=false
  const active=run.activeMatch?.index===run.completed&&(run.activeMatch?.leaseUntil??0)>now
  const phase=run.status==='archived'?'archived':run.status==='done'?'done':run.status==='failed'?'failed':playerFixture(next)&&((run.nextMatchAt??0)<=now)?'player':active?'simulating':run.checkpoint?'continuing':exhausted?'budget':(run.nextMatchAt??0)>now?'scheduled':'waiting'
  const nextAt=run.checkpoint?now:exhausted?(Math.floor(now/86400000)+1)*86400000:run.nextMatchAt??now
  return {phase,next,nextAt,battleObservation:championshipBattleObservation(run),elapsedSeconds:run.checkpoint?.game.time??0,ongoing:!!run.checkpoint,lastMatchAt:run.lastMatchAt??run.results.at(-1)?.completedAt??null,
    label:phase==='player'?'Чемпионат ждёт вашего матча':phase==='archived'?'Архив прежнего сезона':phase==='done'?'Сезон завершён':phase==='failed'?'Сезон остановлен':phase==='simulating'?'Сейчас рассчитывается бой':phase==='budget'?'Пауза до нового дневного лимита':phase==='scheduled'?'Перерыв между матчами':phase==='continuing'?'Бой продолжается — ход сохранён':run.completed?'Ожидает запуска следующего матча':'Ожидает первого матча'}
}

/** Public numerical situation and recorded activity, without hidden positions.
 * A quiet recorded window is a reason to diagnose, never proof of intent or guilt.
 * Reads must not advance the simulation or initialize/mutate reserve accounting. */
export function championshipBattleObservation(run: AcademyTournament) {
  const cp=run.checkpoint
  if(!cp||cp.game.phase==='ended')return null
  const game=cp.game,totals={blue:armyStrength(game,'blue').total,red:armyStrength(game,'red').total}
  const leader=totals.blue===totals.red?null:totals.blue>totals.red?'blue':'red'
  const smaller=Math.min(totals.blue,totals.red),larger=Math.max(totals.blue,totals.red)
  const side=(color:'blue'|'red')=>({commander:cp.fixture[color],troops:totals[color],
    reinforcementsRemaining:game.battleBudget?Math.max(0,300-game.battleBudget.used[color]):null,
    ordersIssued:cp.actions[color],lastDecisionCheckAt:cp.bots[color].lastAction,
    latestRecordedOrderAt:cp.visual?.orders.filter(order=>order.side===color).at(-1)?.seconds??null,
    supervision:controllerSupervision(cp.bots[color],game.time)})
  const frames=cp.visual?.frames??[],last=frames.at(-1)
  const fingerprint=(frame:VisualFrame)=>JSON.stringify([frame.units,frame.strength,frame.casualties,frame.shells])
  let unchangedSince=last?.seconds??null
  if(last){const current=fingerprint(last);for(let i=frames.length-2;i>=0;i--){if(fingerprint(frames[i])!==current)break;unchangedSince=frames[i].seconds}}
  return {seconds:game.time,blue:side('blue'),red:side('red'),leader,
    difference:larger-smaller,ratio:smaller>0?Math.round(larger/smaller*100)/100:null,
    advantagePercent:smaller>0?Math.round((larger-smaller)/smaller*100):null,
    recordedWindow:frames.length?{fromSeconds:frames[0].seconds,toSeconds:last!.seconds,
      unchangedSeconds:Math.max(0,last!.seconds-unchangedSince!),sampleCount:frames.length}:null,
    interpretation:'Численное превосходство не доказывает доступность безопасного маршрута. Неизменное поле требует проверки исполнимых приказов и продвижения к цели. Данные окна относятся только к сохранённым кадрам; отсутствие приказа в этом фрагменте не означает отсутствие приказов за весь бой.'}
}

export interface ChampionshipStanding {
  commander: TournamentParticipantId; played: number; wins: number; draws: number; losses: number
  points: number; rating: number; lastChange: number; combatWins: number; assessedWins: number
  place: number; opponentsDestroyed: number; troopsLost: number
  destroyedMeasured: number; lossesMeasured: number; fullBattles: number
}
export interface ChampionshipMatch {
  bout: TournamentBout; winner: 'blue' | 'red' | 'draw'; reason: 'combat' | 'assessment' | 'draw'
  blueBefore: number; redBefore: number; blueAfter: number; redAfter: number
}

/** One victory is one point; casualties come only from complete battle evidence.
 * Legacy Elo receipts are retained for compatibility, never used for standings.
 * Rebuild exclusively from durable
 * match evidence in schedule order, so refresh/retry cannot award points twice.
 * Modern matches count only a terminal engine event. Older assessment records
 * remain a separate, explicitly historical view of the original exercise. */
export function championshipTable(run?: AcademyTournament): { standings: ChampionshipStanding[]; matches: ChampionshipMatch[] } {
  const rows = Object.fromEntries(tournamentRoster(run?.suiteVersion??4).map(id => [id, { commander:id,
    played: 0, wins: 0, draws: 0, losses: 0, points: 0, rating: 1000,
    lastChange: 0, combatWins: 0, assessedWins: 0, place: 0, opponentsDestroyed: 0,
    troopsLost: 0, destroyedMeasured: 0, lossesMeasured: 0, fullBattles: 0 }])) as Record<TournamentParticipantId, ChampionshipStanding>
  const matches: ChampionshipMatch[] = []
  if (run && [3,4].includes(run.suiteVersion)) for (const bout of run.results) {
    const blue = rows[bout.fixture.blue], red = rows[bout.fixture.red]
    // Fail closed on a malformed or duplicated evidence prefix.
    if (!blue || !red || blue === red || bout.fixture.index !== matches.length
      || !Number.isFinite(bout.blue.score) || !Number.isFinite(bout.red.score)) break
    if (run.matchRules === 'objective-v1' && (bout.matchRules !== 'objective-v1' || !bout.winner || !['captured','destroyed','simultaneous','exhausted'].includes(bout.endReason ?? ''))) break
    if(bout.endReason==='exhausted'&&!isExhaustionBout(bout))break
    const scoreBlue = Math.round(bout.blue.score * 10), scoreRed = Math.round(bout.red.score * 10)
    const winner = bout.winner ?? (scoreBlue === scoreRed ? 'draw' : scoreBlue > scoreRed ? 'blue' : 'red')
    const reason = bout.winner === 'blue' || bout.winner === 'red' ? 'combat' : bout.winner === 'draw' ? 'draw' : 'assessment'
    const blueBefore = blue.rating, redBefore = red.rating
    const actual = winner === 'blue' ? 1 : winner === 'red' ? 0 : .5
    const delta = Math.round(24 * (actual - 1 / (1 + 10 ** ((redBefore - blueBefore) / 400))))
    blue.rating += delta; red.rating -= delta
    blue.lastChange = delta; red.lastChange = -delta
    for (const [side, row] of [['blue', blue], ['red', red]] as const) {
      row.played++
      // Simultaneous loss of both guns is no victory for either participant.
      // Keep the raw saved engine outcome, but award neither a point nor a draw.
      if (winner === 'draw') { if(isExhaustionBout(bout)){row.draws++;row.points+=.5} else if (bout.matchRules === 'objective-v1') row.losses++; else row.draws++ }
      else if (winner === side) {
        row.wins++; row.points++
        if (reason === 'combat') row.combatWins++; else row.assessedWins++
      } else row.losses++
      if (bout.matchRules === 'objective-v1' && bout.winner && ['captured','destroyed','simultaneous','exhausted'].includes(bout.endReason ?? '')) {
        row.fullBattles++
        const own = bout[side].losses, enemy = bout[side === 'blue' ? 'red' : 'blue'].losses
        if (Number.isFinite(own) && own >= 0) { row.troopsLost += own; row.lossesMeasured++ }
        if (Number.isFinite(enemy) && enemy >= 0) { row.opponentsDestroyed += enemy; row.destroyedMeasured++ }
      }
    }
    matches.push({ bout, winner, reason, blueBefore, redBefore, blueAfter: blue.rating, redAfter: red.rating })
  }
  const standings: ChampionshipStanding[] = []
  for (const points of [...new Set(Object.values(rows).map(row => row.points))].sort((a,b) => b-a)) {
    const group = Object.values(rows).filter(row => row.points === points)
    // A missing historical measurement cannot masquerade as zero losses or
    // decide a tie. Compare casualties only when the whole tied group is covered.
    const covered = group.every(row => row.fullBattles === row.played && row.lossesMeasured === row.played && row.destroyedMeasured === row.played)
    const displayed = (value: number) => Math.round(value*10)
    const compare = (a: ChampionshipStanding, b: ChampionshipStanding) => covered
      ? displayed(b.opponentsDestroyed)-displayed(a.opponentsDestroyed) || displayed(a.troopsLost)-displayed(b.troopsLost) : 0
    group.sort((a,b) => compare(a,b) || a.commander.localeCompare(b.commander))
    const offset = standings.length
    group.forEach((row, index) => { row.place = index && compare(group[index-1],row) === 0 ? group[index-1].place : offset+index+1 })
    standings.push(...group)
  }
  return { standings, matches }
}
