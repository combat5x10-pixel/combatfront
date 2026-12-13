import { localeTag, t } from '../i18n'
import { escapeHtml as esc } from './commandUi'
import { commanderName, validCommander } from '../game/academy/domain'
import { championshipTable, championshipActivity, type ChampionshipMatch } from '../game/academy/championship'
import { championshipRecords, type ChampionshipRecordHolder } from '../game/academy/championship-records'
import { type AcademyTournament, tournamentRoster, tournamentFixtures, type TournamentParticipantId } from '../game/academy/benchmarks'
import { championshipMatchSummary } from '../game/academy/progress'
import { getMapDefinition } from '../core/maps/catalog'
import { TRAINING_LEVELS } from '../core/training'

// Abbreviations belong to standings columns, not the global one-letter glossary.
const statHeading = (source: string, title: string) => `<th scope="col" title="${title}" data-no-translate>${esc(t(source).split(' — ')[0])}</th>`

const duration = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds) % 60).padStart(2, '0')}`
const instant = (at: number) => new Date(at).toLocaleString(localeTag(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const number = (n: number) => n.toLocaleString(localeTag(), { maximumFractionDigits: 1 })
const validDate = (at?: number) => typeof at === 'number' && Number.isFinite(at) && !Number.isNaN(new Date(at).getTime())
const day = (at?: number) => validDate(at) ? new Date(at!).toLocaleDateString(localeTag(), { day: 'numeric', month: 'long', year: 'numeric' }) : 'Дата не сохранена'
const clock = (at?: number) => validDate(at) ? new Date(at!).toLocaleTimeString(localeTag(), { hour: '2-digit', minute: '2-digit' }) : '—'
const outcome = (m: ChampionshipMatch, side: 'blue' | 'red') => m.reason === 'assessment'
  ? m.winner === 'draw' ? 'Равная оценка' : m.winner === side ? 'Выше оценка' : 'Ниже оценка'
  : m.bout.endReason==='exhausted'?'Ничья':m.winner === side ? 'Победа' : m.winner === 'draw' && m.bout.matchRules !== 'objective-v1' ? 'Без победителя' : 'Поражение'
const casualty = (value: number, measured: number, played: number) => measured
  ? `${number(value)}${measured < played ? `<small>по ${measured} из ${played} боёв</small>` : ''}` : '—'
const fullBattle = (m: ChampionshipMatch) => m.bout.matchRules === 'objective-v1'
const resultTitle = (m: ChampionshipMatch) => !fullBattle(m) ? championshipMatchSummary(m).title
  : m.bout.endReason==='exhausted'?'Ничья · по 0,5 очка':m.winner === 'draw' ? 'Оба участника потерпели поражение'
  : m.bout.fixture[m.winner] === 'player' ? 'Ваша победа' : `Победа — ${commanderName(m.bout.fixture[m.winner])}`

function matchReport(m: ChampionshipMatch, seasonId: string): string {
  const f = m.bout.fixture, summary = championshipMatchSummary(m)
  return `<div class="ac-match-report">
    <div class="ac-match-meta"><span>Матч ${f.index + 1} · тур ${f.round}</span><span>${esc(getMapDefinition(f.mapId).name)} · ${duration(m.bout.seconds)}</span></div>
    <h4>${esc(resultTitle(m))}</h4><p>${esc(fullBattle(m) && m.winner === 'draw' && m.bout.endReason!=='exhausted' ? 'Оба орудия потеряны одновременно. Победных очков нет.' : summary.reason)}</p>
    ${fullBattle(m) ? `<div class="ac-battle-personnel">${(['blue','red'] as const).map(side => { const own = m.bout[side].losses, enemy = m.bout[side === 'blue' ? 'red' : 'blue'].losses; return `<section><h5>${esc(commanderName(f[side]))} · ${outcome(m,side)}</h5><dl><div><dt>Уничтожено противников</dt><dd>${Number.isFinite(enemy) && enemy >= 0 ? number(enemy) : 'Нет данных'}</dd></div><div><dt>Свои потери</dt><dd>${Number.isFinite(own) && own >= 0 ? number(own) : 'Нет данных'}</dd></div><div><dt>Очки за бой</dt><dd>${m.winner === side ? '+1' : '0'}</dd></div></dl></section>` }).join('')}</div>` : `<p>${esc(summary.observation)}</p>`}
    ${m.reason === 'assessment' ? `<p>Архив · по оценке фрагмента</p><div class="ac-match-scores"><span>${esc(summary.blueScore)}</span><span>${esc(summary.redScore)}</span></div>` : ''}
    ${[m.bout.blue, m.bout.red].some(metric => metric.artilleryCasualties !== undefined) ? `<p>Поражено артиллерией: ${esc(commanderName(f.blue))} — ${m.bout.blue.artilleryCasualties === undefined ? 'нет данных' : number(m.bout.blue.artilleryCasualties)}; ${esc(commanderName(f.red))} — ${m.bout.red.artilleryCasualties === undefined ? 'нет данных' : number(m.bout.red.artilleryCasualties)}.</p>` : ''}
    <button type="button" class="ac-button" data-visual-tournament="${esc(seasonId)}" data-visual-match="${f.index}">Смотреть бой на карте →</button>
    <div class="ac-match-actions">${[f.blue, f.red].filter(validCommander).map(id => `<button type="button" class="ac-text-button" data-match-lessons="${id}">Досье: ${esc(commanderName(id))} →</button>`).join('')}</div>
  </div>`
}

export function academyChampionshipMarkup(run: AcademyTournament | undefined, options: {
  busy: boolean; running: boolean; limit: number; fixtureLimit?: number; commander?: TournamentParticipantId; rulesOpen?: boolean; openDetails?: ReadonlySet<string>; now?: number; budget?: { day: number; used: number }
}): string {
  const { standings, matches } = championshipTable(run)
  const filtered = options.commander ? matches.filter(m => m.bout.fixture.blue === options.commander || m.bout.fixture.red === options.commander) : matches
  const recent = filtered.slice(-Math.max(1, options.limit)).reverse()
  const days = new Map<string, ChampionshipMatch[]>()
  for (const m of recent) { const label = day(m.bout.completedAt); days.set(label, [...(days.get(label) ?? []), m]) }
  const activity = run ? championshipActivity(run, options.now ?? Date.now(), options.budget) : undefined
  const active = run && ['queued', 'running'].includes(run.status)
  const next = active ? activity?.next : undefined
  const count = run?.suiteVersion === 4 || !run ? 20 : 18, roster = tournamentRoster(run?.suiteVersion ?? 4)
  const scheduled = activity?.phase === 'scheduled'
  const fixtures = active ? tournamentFixtures(run.seedOffset, run.suiteVersion, run.calendarVersion).slice(run.completed + (activity?.ongoing ? 1 : 0)) : []
  const fixtureLimit = Math.max(1, options.fixtureLimit ?? 5)
  const open = (key: string) => options.openDetails?.has(key) ? 'open' : ''
  const draws = standings.some(row => row.draws > 0)
  const holderContext = (row: ChampionshipRecordHolder) => row.matchIndex !== undefined ? `Матч ${row.matchIndex + 1}` : `${row.measured} из ${row.played} боёв`
  return `<section class="ac-trial ac-championship">
    <div class="ac-trial-heading"><div><h3>${run && run.matchRules !== 'objective-v1' ? 'Архив коротких упражнений' : 'Личный чемпионат комбатов'}</h3><p>${count} участников · каждый с каждым · 1 × 1</p><p>${run && run.difficulty !== 'exam' ? 'Архив прежней подготовки' : 'Максимальная сложность'}</p></div></div>
    ${run ? `<div class="ac-progress-label"><span>${esc(activity!.label)} · ${esc(TRAINING_LEVELS.find(d => d.id === run.difficulty)?.label ?? run.difficulty)}</span><strong>${matches.length} / ${run.total}</strong></div><progress max="${run.total}" value="${matches.length}" aria-label="Матчи чемпионата"></progress>` : '<p class="ac-caption">Новый сезон: у всех 0 очков. Каждая победа приносит одно очко.</p>'}
    <nav class="ac-championship-nav" aria-label="Разделы чемпионата">${[['results', 'Результаты'], ['fixtures', 'Расписание'], ['table', 'Таблица'], ['records', 'Рекорды']].map(([id, label]) => `<button type="button" data-championship-jump="${id}">${label}</button>`).join('')}</nav>
    ${next ? `<div class="ac-next-match"><span>${activity?.phase === 'simulating' ? 'Сейчас рассчитывается бой' : activity?.ongoing ? 'Текущий матч' : 'Следующий матч'} · тур ${next.round}</span><strong>${esc(commanderName(next.blue))} — ${esc(commanderName(next.red))}</strong>${activity?.ongoing ? `<p>Игровое время ${duration(activity.elapsedSeconds)} · бой продолжается</p><button type="button" class="ac-button" data-visual-tournament="${esc(run!.id)}" data-visual-match="${next.index}">Наблюдать сохранённый ход →</button>` : ''}${activity?.phase === 'player' ? `<p>Ваша очередь. Следующие пары ждут завершения этого матча.</p><button type="button" class="ac-button primary" data-player-championship ${options.busy ? 'disabled' : ''}>${run?.playerSessionId ? 'Продолжить мой матч' : 'Играть мой матч'}</button>` : ''}${scheduled ? `<p>Не раньше ${instant(activity.nextAt)}</p>` : activity?.phase === 'waiting' ? '<p>Ожидает ближайшего запуска</p>' : ''}</div>` : ''}
    <section class="ac-league-section" id="ac-championship-results" aria-labelledby="ac-results-title">
      <div class="ac-section-heading"><h3 id="ac-results-title" tabindex="-1">Последние результаты</h3><span>${filtered.length}</span></div>
      <label class="ac-difficulty"><span>Матчи участника</span><select data-match-commander><option value="">Все участники</option>${roster.map(id => `<option value="${id}" ${options.commander === id ? 'selected' : ''}>${esc(commanderName(id))}</option>`).join('')}</select></label>
      <p class="ac-league-note">Победа — 1 очко. Поражение — 0. Нажмите бой, чтобы увидеть потери и запись.</p>
      ${[...days].map(([date, rows]) => `<div class="ac-match-day"><h4>${date}</h4><ol class="ac-result-list">${rows.map(m => {
        const f = m.bout.fixture, key = `match-${f.index}`
        return `<li><details class="ac-result" data-disclosure="${key}" ${open(key)}><summary aria-label="Бой ${f.index + 1}: ${esc(commanderName(f.blue))} — ${esc(commanderName(f.red))}, ${esc(resultTitle(m))}. Открыть отчёт"><time ${validDate(m.bout.completedAt) ? `datetime="${new Date(m.bout.completedAt!).toISOString()}"` : ''}>${clock(m.bout.completedAt)}</time>${(['blue','red'] as const).map(side => `<span class="ac-combatant ${m.winner === side ? 'is-winner' : ''}"><strong>${esc(commanderName(f[side]))}</strong><small>${outcome(m,side)}</small></span>`).join('')}<span class="ac-row-arrow" aria-hidden="true">›</span></summary>${matchReport(m, run!.id)}</details></li>`
      }).join('')}</ol></div>`).join('') || `<p class="ac-league-empty">${options.commander ? 'У этого участника пока нет завершённых матчей.' : 'Первый матч ещё не завершён.'}</p>`}
      ${filtered.length > options.limit ? `<button type="button" class="ac-text-button" data-more-matches>Ещё результаты · осталось ${filtered.length - options.limit}</button>` : ''}
    </section>
    <section class="ac-league-section" id="ac-championship-fixtures" aria-labelledby="ac-fixtures-title">
      <div class="ac-section-heading"><h3 id="ac-fixtures-title" tabindex="-1">Расписание боёв</h3><span>${fixtures.length}</span></div>
      ${fixtures.length ? `<p class="ac-league-note">Новые бои — каждый час, после завершения предыдущего. Матч игрока ждёт вашего участия; следующие даты могут сдвигаться.</p><ol class="ac-fixture-list">${fixtures.slice(0, fixtureLimit).map((f, i) => `<li><span class="ac-fixture-number" title="Матч ${f.index + 1}">${f.index + 1}</span><div><strong>${esc(commanderName(f.blue))} <span>—</span> ${esc(commanderName(f.red))}</strong><small>Тур ${f.round} · ${i === 0 && !activity?.ongoing ? activity?.phase === 'player' ? 'Ваша очередь' : scheduled ? `Не раньше ${instant(activity.nextAt)}` : 'Ближайший запуск' : `После матча ${f.index}`}</small></div>${f.blue === 'player' || f.red === 'player' ? '<span class="ac-player-fixture">Вы</span>' : ''}</li>`).join('')}</ol>${fixtures.length > fixtureLimit ? `<button type="button" class="ac-text-button" data-more-fixtures>Ещё матчи · осталось ${fixtures.length - fixtureLimit}</button>` : ''}` : `<p class="ac-league-empty">${run?.status === 'done' ? 'Все матчи сезона сыграны.' : run ? 'В этом сезоне новых боёв не запланировано.' : 'Расписание появится после начала сезона.'}</p>`}
    </section>
    <section class="ac-league-section" id="ac-championship-table" aria-labelledby="ac-table-title">
      <div class="ac-section-heading"><h3 id="ac-table-title" tabindex="-1">Турнирная таблица</h3><span>${count}</span></div>
      <table class="ac-league-table"><caption>Таблица всех ${count} участников · ${matches.length} завершённых боёв</caption><colgroup><col class="ac-rank-col"><col><col class="ac-stat-col"><col class="ac-stat-col">${draws ? '<col class="ac-stat-col">' : ''}<col class="ac-stat-col"><col class="ac-points-col"></colgroup><thead><tr><th scope="col">№</th><th scope="col">Участник</th>${statHeading('Б — бои','Бои')}${statHeading('В — победы','Победы')}${draws ? statHeading('Н — ничьи','Ничьи') : ''}${statHeading('П — поражения','Поражения')}${statHeading('О — очки','Очки')}</tr></thead><tbody>${standings.map(row => `<tr data-championship-row="${row.commander}" class="ac-standing-main ${row.commander === 'player' ? 'ac-player-row' : ''}"><td>${row.played ? row.place : '—'}</td><th scope="row">${esc(commanderName(row.commander))}</th><td>${row.played}</td><td>${row.wins}</td>${draws ? `<td>${row.draws}</td>` : ''}<td>${row.losses}</td><td><strong>${row.points.toLocaleString(localeTag())}</strong></td></tr><tr class="ac-personnel-row ${row.commander === 'player' ? 'ac-player-row' : ''}"><td colspan="${draws ? 7 : 6}"><div><span>Уничтожено <strong>${casualty(row.opponentsDestroyed,row.destroyedMeasured,row.played)}</strong></span><span>Свои потери <strong>${casualty(row.troopsLost,row.lossesMeasured,row.played)}</strong></span></div></td></tr>`).join('')}</tbody></table>
      <p class="ac-league-note">Б — бои, В — победы, ${draws ? 'Н — ничьи, ' : ''}П — поражения, О — очки. Одна победа — одно очко. При равных очках: больше уничтоженных противников, затем меньше своих потерь. При одинаковых показателях место общее.</p>
      <p class="ac-league-note">Потери считаются по завершённым полным боям. Пропущенные измерения обозначены; если в группе с равными очками данные неполные, участники делят место.</p>
    </section>
    <section class="ac-league-section" id="ac-championship-records" aria-labelledby="ac-records-title">
      <div class="ac-section-heading"><h3 id="ac-records-title" tabindex="-1">Рекорды сезона</h3></div><p class="ac-league-note">Завершённые полные бои всех участников. Общий результат за сезон и лучший результат за один бой учитываются отдельно. Рядом указано число измеренных боёв.</p>
      <table class="ac-records-table"><thead><tr><th scope="col">Показатель</th><th scope="col">Рекорд / участник</th></tr></thead><tbody>${championshipRecords(matches).map(record => {
        const first = record.holders[0]
        return `<tr><th scope="row">${record.title}</th><td>${first ? `<strong>${record.unit === 'seconds' ? duration(first.value) : `${number(first.value)} бойц.`}</strong><span>${esc(commanderName(first.commander))}</span><small>${holderContext(first)}</small>${record.holders.length > 1 ? `<details data-disclosure="record-${record.id}" ${open(`record-${record.id}`)}><summary>Ещё ${record.holders.length - 1} с тем же результатом</summary><ul>${record.holders.slice(1).map(holder => `<li>${esc(commanderName(holder.commander))}<small>${holderContext(holder)}</small></li>`).join('')}</ul></details>` : ''}` : '<span class="ac-record-missing">Нет измерений</span>'}</td></tr>`
      }).join('')}</tbody></table><p class="ac-league-note">В старых отчётах нет отдельной статистики артиллерии. Пропуски не считаются нулём; неполные суммы и средние предварительные. Новые полные измерения пополняют рекорды. Средние потери включают все завершённые бои.</p>
    </section>
    <details class="ac-disclosure" data-disclosure="championship-rules" ${options.rulesOpen?'open':''}><summary>Правила чемпионата</summary><div class="ac-detail-body"><p>Академия проводит новые сезоны на максимальной сложности. В учебном бою против вас уровень можно снизить отдельно; подготовка комбатов от этого не меняется.</p><p>${count===20?'Вы, 18 ИИ-комбатов и ИИ-комбриг играете каждый с каждым: 38 матчей на участника, 380 в сезоне. ИИ-комбриг использует штабной планировщик на одном обычном поле, с теми же силами и одним орудием. Перед вашим матчем очередь ждёт. Закрытие игры сохраняет ход и не засчитывает поражение.':'Архив: 18 комбатов, 34 матча на участника, 306 в сезоне.'}</p><p>За победу — одно очко, за ничью по исчерпанию наземных сил — по 0,5 очка, за поражение — ноль. Уничтоженные противники и свои потери считаются отдельно; это численность личного состава, а не дополнительные очки.</p><p>Матч заканчивается по штатным правилам боя: захват или уничтожение артиллерии. Если артиллерия обеих сторон жива, но наземных сил и доступных пополнений больше нет, объявляется ничья. Ограничения в 60 секунд нет. Если расчёт приостановлен, тот же бой продолжается с сохранёнными позициями и памятью комбатов. За незавершённый бой очки не начисляются. При одновременной потере обоих орудий оба участника получают поражение, победное очко не присуждается. Исходная запись боя сохраняется.</p><p>Место в чемпионате не является доказательством улучшения тактики. В начале матча фиксируются редакции планов обоих участников. После боя Академия сопоставляет условия, приказы и результат по отчёту и повтору. Изменения применяются со следующего матча. Для подтверждения улучшения нужны отдельные испытания.</p><p>Глава Академии развивает тактики учебных боёв и чемпионата. Генштаб отвечает за тактики режима комбрига. Новые матчи запускаются каждый час. Начатый бой продолжается до штатного завершения; ожидание игрока увеличивает срок. Чемпионат не расходует запас учебных проверок. Короткие упражнения прежнего формата сохранены отдельными архивными сезонами.</p></div></details>
    ${run?.error?`<p class="ac-error">${esc(run.error)}</p>`:''}
    ${options.running?'<p class="ac-caption">Сезон продолжается. Результаты появляются только после завершённых и сохранённых матчей.</p>':`<button type="button" class="ac-button ac-season-button" data-tournament ${options.busy?'disabled':''}>${run?'Начать новый сезон':'Начать чемпионат 1 × 1'}</button>`}
  </section>`
}
