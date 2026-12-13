import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerLocaleCatalog, setLocale } from '../src/i18n'
import { createTournament, tournamentFixtures, startTournamentBout, tournamentBoutResult, type TournamentBout } from '../src/game/academy/benchmarks'
import { championshipTable } from '../src/game/academy/championship'
import { championshipRecords } from '../src/game/academy/championship-records'
import { academyChampionshipMarkup } from '../src/ui/academyChampionship'
import { COMMANDERS, type TrialMetric } from '../src/game/academy/domain'
import { enemyDefaults } from '../src/core/enemy-ai'
import { createArtilleryCounters } from '../src/core/artilleryMetrics'

const metric = (losses: number, artilleryCasualties?: number): TrialMetric => ({ score: 50, losses, artilleryCasualties, gunHp: 9, actions: 1, errors: 0, won: 0, defeats: 0, gunLost: 0, scenarios: 1 })
const season = (count = 13) => {
  const run = createTournament('exam', 99, 4)
  run.status = 'running'
  run.results = tournamentFixtures(99, 4).slice(0, count).map((fixture, i): TournamentBout => ({
    fixture, seconds: 180 + i, winner: i % 2 ? 'red' : 'blue', matchRules: 'objective-v1', endReason: 'destroyed',
    blue: metric(20 + i), red: metric(40 + i), completedAt: Date.UTC(2026, 9, i < 6 ? 22 : 23, 12, i),
  }))
  run.completed = count
  return run
}
const options = { busy: false, running: true, limit: 10 }

test('results are bounded collapsed rows grouped by day; schedule and full standings remain directly reachable', () => {
  const run = season(), html = academyChampionshipMarkup(run, options)
  assert.equal((html.match(/class="ac-result"/g) ?? []).length, 10)
  assert.equal((html.match(/class="ac-match-day"/g) ?? []).length, 2)
  assert.equal((html.match(/class="ac-fixture-number"/g) ?? []).length, 5)
  assert.equal((html.match(/data-championship-row=/g) ?? []).length, 20)
  assert.doesNotMatch(html, /class="ac-result"[^>]*\bopen\b/)
  assert.ok(html.indexOf('data-disclosure="match-12"') < html.indexOf('data-disclosure="match-11"'))
  assert.doesNotMatch(html, /data-disclosure="match-2"/)
  assert.match(html, /data-more-matches/); assert.match(html, /data-more-fixtures/)
  const sections = ['results', 'fixtures', 'table', 'records'].map(id => html.indexOf(`id="ac-championship-${id}"`))
  assert.ok(sections.every((pos, i) => pos >= 0 && (!i || pos > sections[i - 1])))
  for (const id of ['results', 'fixtures', 'table', 'records']) assert.match(html, new RegExp(`data-championship-jump="${id}"`))
  const resumed = academyChampionshipMarkup(run, { ...options, openDetails: new Set(['match-12']), fixtureLimit: 15 })
  assert.match(resumed, /data-disclosure="match-12" open/)
  assert.doesNotMatch(resumed, /data-disclosure="match-11" open/)
  assert.equal((resumed.match(/class="ac-fixture-number"/g) ?? []).length, 15)
  assert.match(resumed, /data-visual-match="12"/)
  const all = academyChampionshipMarkup(run, { ...options, limit: 30 })
  assert.match(all, /data-disclosure="match-0"/); assert.doesNotMatch(all, /data-more-matches/)
})

test('calendar follows the saved queue, exposes only the known earliest start and stops for an inactive season', () => {
  const run = season(), now = Date.UTC(2026, 9, 23, 12)
  run.nextMatchAt = now + 3600000
  const html = academyChampionshipMarkup(run, { ...options, now })
  const schedule = html.split('id="ac-championship-fixtures"')[1].split('id="ac-championship-table"')[0]
  assert.match(schedule, /title="Матч 14"/); assert.match(schedule, /Не раньше/)
  assert.match(schedule, /После матча 14/); assert.doesNotMatch(schedule, /title="Матч 13"/)
  assert.equal((schedule.match(/Не раньше/g) ?? []).length, 1, 'later hours cannot be promised while a human fixture can delay the queue')
  run.status = 'archived'
  const archived = academyChampionshipMarkup(run, { ...options, now })
  assert.doesNotMatch(archived, /data-player-championship|class="ac-fixture-number"|class="ac-next-match"/)
})

test('missing dates and filtered participants do not invent dates or filter season records', () => {
  const run = season(2); delete run.results[0].completedAt
  const html = academyChampionshipMarkup(run, options)
  assert.match(html, /Дата не сохранена/); assert.doesNotMatch(html, /Invalid Date|1970/)
  const filtered = academyChampionshipMarkup(run, { ...options, commander: run.results[0].fixture.blue })
  assert.match(filtered, /data-disclosure="match-0"/); assert.doesNotMatch(filtered, /data-disclosure="match-1"/)
  assert.equal(filtered.split('id="ac-championship-records"')[1], html.split('id="ac-championship-records"')[1])
})

test('records use actual casualties, preserve ties, exclude unfinished assessments and disclose incomplete average coverage', () => {
  const run = season(11), first = run.results[0]
  for (const bout of run.results) { bout.blue = metric(100); bout.red = metric(100) }
  first.blue = metric(5, 30); first.red = metric(50)
  // Round two has the same participant on the opposite side in another pairing.
  const second = run.results.find(b => b.fixture.index > 0 && (b.fixture.blue === first.fixture.blue || b.fixture.red === first.fixture.blue))!
  const side = second.fixture.blue === first.fixture.blue ? 'blue' : 'red'
  second[side] = metric(15); second.winner = side
  run.results[1].blue = metric(5, 30); run.results[1].winner = 'blue'
  const records = championshipRecords(championshipTable(run).matches)
  const get = (id: string) => records.find(r => r.id === id)!.holders
  assert.equal(get('artillery').length, 2)
  assert.ok(get('artillery').every(r => r.value === 30))
  assert.equal(get('losses').length, 2)
  const avg = get('artillery-average').find(r => r.commander === first.fixture.blue)!
  assert.deepEqual([avg.value, avg.measured, avg.played], [30, 1, 2], 'missing artillery is excluded, not a zero')
  assert.equal(get('losses-average')[0].value, 5, 'a one-game average remains eligible and exposes its sample')
  run.results[1].blue.losses = 100
  const lossAvg = championshipRecords(championshipTable(run).matches).find(r => r.id === 'losses-average')!.holders[0]
  assert.equal(lossAvg.commander, first.fixture.blue)
  assert.deepEqual([lossAvg.value, lossAvg.measured, lossAvg.played], [10, 2, 2])
  const old = season(1); delete old.matchRules; delete old.results[0].matchRules
  old.results[0].winner = null; old.results[0].blue = metric(0, 9999)
  assert.ok(championshipRecords(championshipTable(old).matches).every(r => r.holders.length === 0))
  const unfinished = season(1); unfinished.results[0].winner = null
  assert.ok(championshipRecords(championshipTable(unfinished).matches).every(r => r.holders.length === 0))
  const missing = season(1); missing.results[0].blue.losses = Number.NaN; missing.results[0].red.losses = -1
  assert.equal(championshipRecords(championshipTable(missing).matches).find(r => r.id === 'losses-average')!.holders.length, 0)
})

test('saved engine results carry artillery for each side only when tracking covers the entire battle', () => {
  const profiles = Object.fromEntries(COMMANDERS.map(c => [c.id, enemyDefaults('exam')]))
  const cp = startTournamentBout(tournamentFixtures(99, 4)[0], profiles, 'exam')
  cp.game.phase = 'ended'; cp.game.winner = 'blue'; cp.game.endReason = 'destroyed'; cp.game.redArt.hp = 0
  cp.game.stats.artillery = createArtilleryCounters()
  cp.game.stats.artillery.blue.troopCasualties = 37
  cp.game.stats.artillery.red.troopCasualties = 19
  cp.game.stats.casualties.red = 110
  const bout = tournamentBoutResult(cp)!
  assert.equal(bout.blue.artilleryCasualties, 37); assert.equal(bout.red.artilleryCasualties, 19)
  assert.equal(bout.red.losses, 110, 'whole-battle losses are separate from artillery casualties')
  cp.game.stats.artillery.blue.partial = true
  cp.game.stats.artillery.red.trackingStartedAtSeconds = 10
  assert.equal(tournamentBoutResult(cp)!.blue.artilleryCasualties, undefined)
  assert.equal(tournamentBoutResult(cp)!.red.artilleryCasualties, undefined)
  delete cp.game.stats.artillery
  assert.equal(tournamentBoutResult(cp)!.blue.artilleryCasualties, undefined)
  assert.equal(cp.game.stats.artillery, undefined, 'reporting cannot initialize a fictional zero measurement')
})


test('standings abbreviations keep their championship meaning in each language', async () => {
  const rows: string[][] = JSON.parse(readFileSync('src/i18n/catalogs/extra-ui.json', 'utf8'))
  registerLocaleCatalog('en', Object.fromEntries(rows.map(([source, , en]) => [source, en])))
  registerLocaleCatalog('uk', Object.fromEntries(rows.map(([source, uk]) => [source, uk])))
  try {
    for (const [locale, expected] of [['en', ['B', 'W', 'L', 'P']], ['uk', ['Б', 'П', 'Пр', 'О']], ['ru', ['Б', 'В', 'П', 'О']]] as const) {
      await setLocale(locale, { persist: false })
      const html = academyChampionshipMarkup(season(), options)
      const heading = html.split('<thead>')[1].split('</thead>')[0]
      assert.deepEqual([...heading.matchAll(/data-no-translate>([^<]+)<\/th>/g)].map(match => match[1]), expected)
    }
  } finally {
    await setLocale('ru', { persist: false })
  }
})
