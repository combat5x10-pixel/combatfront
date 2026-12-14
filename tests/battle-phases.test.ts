import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import { createMatchConfig } from '../src/core/match'
import { createBotCtx, updateBot } from '../src/core/mechanics/mechanic1/bot'
import { createReplayTracker, observeReplayState } from '../src/game/replayRecorder'
import { storeReplayFrame } from '../src/game/replayFrame'
import { analyzeBattlePhases, PHASE_RULES, type BattlePhases } from '../src/game/battlePhases'
import { summarizeTacticalReplay } from '../src/game/tacticalDebrief'
import { buildBattleVerdict } from '../src/game/battleVerdict'
import { battlePhasesHtml } from '../src/ui/battleReport'
import { registerLocaleCatalog, translate, type GameLocale } from '../src/i18n'
import { translateGeneratedText } from '../src/i18n/messages'
import type { BattleRecord, ReplayEvent, ReplayForce, ReplayFrame, ReplayRecording } from '../src/types'

const rows: string[][] = readdirSync('src/i18n/catalogs').filter(name => name.endsWith('.json')).flatMap(name => JSON.parse(readFileSync(`src/i18n/catalogs/${name}`, 'utf8')))
for (const [locale, column] of [['uk', 1], ['en', 2]] as const) registerLocaleCatalog(locale, Object.fromEntries(rows.map(row => [row[0], row[column]])))
const localize = (source: string, locale: GameLocale) => translateGeneratedText(source, text => translate(text, locale), true)
const complete = (source: string, locale: 'uk' | 'en') => {
  const result = localize(source, locale)
  assert.doesNotMatch(result, locale === 'en' ? /[Ѐ-ӿ]/u : /[ыэъё]|\bundefined\b/iu, `${locale}: ${result}`)
  assert.doesNotMatch(result, /\{\d+\}|NaN|Infinity|undefined/u, `${locale}: ${result}`)
  return result
}

/** The mandatory end condition restated as a finding, in any report language. */
const TAUTOLOGY = [
  /(бой|матч|наступление)[^.]{0,40}заверш\p{L}*[^.]{0,40}(захват|уничтожени)\p{L}*\s+(\p{L}+\s+)?(орудия|артиллерии)/iu,
  /условием завершения/iu,
  /это завершило бой/iu,
  /победил\p{L}* сторон\p{L}*,? (захвативш|уничтоживш)/iu,
  /выходом к артиллерии противника и её захватом/iu,
  /(бій|матч|наступ)[^.]{0,40}заверш\p{L}*[^.]{0,40}(захопленням|знищенням)/iu,
  /\b(battle|match|offensive|attack) ended (with|by)[^.]{0,30}(captur|destr)/iu,
  /\bended with (the )?(capture|destruction) of the (enemy )?(gun|artillery)/iu,
  /\bwon by (capturing|destroying) the (enemy )?(gun|artillery)/iu,
]
const assertNoTautology = (text: string, where: string) => { for (const pattern of TAUTOLOGY) assert.doesNotMatch(text, pattern, `${where}: ${text}`) }

const flip = (record: BattleRecord): BattleRecord => ({ ...record, side: record.side === 'blue' ? 'red' : 'blue', ownLosses: record.enemyLosses, enemyLosses: record.ownLosses,
  outcome: record.outcome === 'victory' ? 'defeat' : record.outcome === 'defeat' ? 'victory' : record.outcome })
const lines = (p: BattlePhases) => [...p.text.start, ...p.text.opening, ...p.text.turningPoints, ...p.text.finale]

let cached: { record: BattleRecord; recording: ReplayRecording } | null = null
/** A complete engine battle between two built-in bots with a fixed match seed. */
function botBattle() {
  if (cached) return cached
  const match = createMatchConfig('mining-v1', 'blue', 913)
  const state = mechanic1.init('blue', { match })
  const bots = { blue: createBotCtx('tactical'), red: createBotCtx('basic') }, tracker = createReplayTracker(), frames: ReplayFrame[] = []
  storeReplayFrame(frames, observeReplayState(tracker, state), true)
  for (let tick = 0; tick < 24000 && state.phase === 'playing'; tick++) {
    mechanic1.update(state, .05)
    updateBot(state, bots.blue, { side: 'blue' }); updateBot(state, bots.red, { side: 'red' })
    const frame = observeReplayState(tracker, state)
    if (tick % 10 === 0 || state.phase === 'ended') storeReplayFrame(frames, frame, true)
  }
  assert.equal(state.phase, 'ended', 'the fixed-seed bot battle reaches the engine end condition')
  const record: BattleRecord = { id: 'phases-913', roomCode: 'SIM', side: 'blue', opponentName: 'ИИ', mapId: match.mapId, outcome: state.winner === 'blue' ? 'victory' : 'defeat', reason: state.endReason!, ownLosses: state.stats.casualties.blue, enemyLosses: state.stats.casualties.red, durationSeconds: state.gameTime, finishedAt: 1, replayAvailable: true, mode: 'training' }
  const recording: ReplayRecording = { revision: 2, authoritative: true, mapId: match.mapId, tickMs: 50, durationSeconds: state.gameTime, blueNickname: 'B', redNickname: 'R', frames, events: tracker.events }
  return cached = { record, recording }
}

test('fixed-seed bot battle yields all four phases with causes for both sides', () => {
  const { record, recording } = botBattle()
  const before = JSON.stringify(recording.frames.at(-1))
  const phases = analyzeBattlePhases(recording, record)!
  assert.deepEqual(analyzeBattlePhases(recording, record), phases, 'the analysis is deterministic')
  assert.equal(JSON.stringify(recording.frames.at(-1)), before, 'the recording is not modified')
  // Start: both sides measured at first contact; the advantage has a cause.
  assert.ok(phases.start.contact && phases.start.seconds > 0)
  assert.ok(phases.start.own.field > 0 && phases.start.enemy.field > 0)
  assert.notEqual(phases.start.advantage, 'even')
  assert.ok(phases.start.causes.length >= 1)
  // Opening: per-lane results, attacks of the player's side, each decided lane explained.
  assert.ok(phases.opening && phases.opening.lanes.length >= 1)
  assert.ok(phases.opening.lanes.some(l => l.result !== 'contested' && l.causes.length))
  // Turning points: measurable events after the opening.
  assert.ok(phases.turningPoints.length >= 1)
  assert.ok(phases.turningPoints.every(tp => tp.startSeconds >= phases.opening!.endSeconds - 2))
  assert.ok(phases.turningPoints.some(tp => tp.favours === 'own') && phases.turningPoints.some(tp => tp.favours === 'enemy'), 'swings for both sides are reported')
  // Finale: position at both guns and the decisive factor.
  assert.ok(phases.finale && phases.finale.winner === (record.outcome === 'victory' ? 'own' : 'enemy'))
  assert.ok(phases.finale.causes.length >= 1)
  assert.ok(phases.finale.seconds < record.durationSeconds)
  for (const section of Object.values(phases.text)) assert.ok(section.length >= 1)
  assert.ok(phases.text.start.some(s => /^Преимущество на старте получили вы благодаря /.test(s)))
  assert.ok(phases.text.opening.some(s => /^(Это удалось|Ваша оборона устояла|Оборона противника устояла) благодаря /.test(s)))
  assert.ok(phases.text.finale.some(s => /^Финал выиграли вы благодаря /.test(s)))
  // The other commander's report mirrors every fact and attributes causes to the other side.
  const mirrored = analyzeBattlePhases(recording, flip(record))!
  assert.equal(mirrored.start.advantage, 'enemy')
  assert.equal(mirrored.finale!.winner, 'enemy')
  assert.deepEqual(mirrored.finale!.causes, phases.finale.causes)
  assert.deepEqual(mirrored.opening!.lanes.map(l => [l.ownLosses, l.enemyLosses]), phases.opening.lanes.map(l => [l.enemyLosses, l.ownLosses]))
  assert.ok(mirrored.text.start.some(s => /^Преимущество на старте получил противник благодаря /.test(s)))
  assert.ok(mirrored.text.finale.some(s => /^Финал выиграл противник благодаря /.test(s)))
  console.log(['Начало', ...phases.text.start, 'Первое столкновение', ...phases.text.opening, 'Переломные моменты', ...phases.text.turningPoints, 'Финал', ...phases.text.finale].join('\n'))
})

test('the battalion report carries the phases and states no end-condition tautology in RU, UK or EN', () => {
  const { record, recording } = botBattle()
  for (const perspective of [record, flip(record)]) {
    const report = summarizeTacticalReplay(recording, perspective)
    assert.ok(report.phases, 'new reports include the phase review')
    const texts = [report.conclusion, report.summary, ...report.overview.course, report.overview.conclusion, ...lines(report.phases!),
      ...report.episodes.flatMap(e => [e.title, e.decision, e.consequence, e.assessment ?? '', e.alternative])].filter(Boolean)
    for (const text of texts) {
      assertNoTautology(text, 'ru')
      for (const locale of ['uk', 'en'] as const) assertNoTautology(localize(text, locale), locale)
    }
    for (const text of lines(report.phases!)) for (const locale of ['uk', 'en'] as const) complete(text, locale)
    const html = battlePhasesHtml(report.phases)
    assert.match(html, /<section data-i18n-system data-i18n-report class="battle-phases">/)
    for (const heading of ['Ход боя по фазам', 'Начало', 'Первое столкновение', 'Переломные моменты', 'Финал']) {
      assert.ok(html.includes(heading)); complete(heading, 'uk'); complete(heading, 'en')
    }
  }
  // Saved reports without a phase review keep their layout.
  assert.equal(battlePhasesHtml(undefined), '')
})

test('verdicts for decided battles explain the cause without restating gun capture', () => {
  const { record, recording } = botBattle()
  const report = summarizeTacticalReplay(recording, record)
  for (const outcome of ['victory', 'defeat'] as const) for (const reason of ['captured', 'destroyed'] as const) {
    const text = buildBattleVerdict(report.investigation, { ...record, outcome, reason }).text
    assertNoTautology(text, `${outcome}/${reason}`)
    assert.doesNotMatch(text, /захват(ом|ил)/u)
  }
})

test('report generators contain no end-condition tautology templates', () => {
  for (const file of ['src/game/battlePhases.ts', 'src/game/battleVerdict.ts', 'src/game/battleOverview.ts', 'src/game/battleStaffAnalysis.ts', 'src/game/tacticalDebrief.ts', 'src/game/battleLessons.ts', 'src/game/battleInvestigation.ts', 'src/ui/battleReport.ts']) {
    const source = readFileSync(file, 'utf8')
    for (const literal of source.match(/(['`])(?:(?!\1)[^\\]|\\.)*\1/gu) ?? []) assertNoTautology(literal, file)
  }
  // New report rows of the catalog: none restates the end condition in any language.
  const reportRows: string[][] = JSON.parse(readFileSync('src/i18n/catalogs/report-localization.json', 'utf8'))
  const phaseRows = reportRows.slice(reportRows.findIndex(row => row[0] === 'Ход боя по фазам'))
  assert.ok(phaseRows.length > 50)
  for (const row of phaseRows) for (const text of row) assertNoTautology(text, 'catalog')
  // Model prompts forbid the tautology and require the four phases.
  const prompt = readFileSync('server/ai-context.mjs', 'utf8')
  assert.match(prompt, /по четырём фазам/)
  assert.match(prompt, /обязательное условие завершения каждого решённого боя: не называй его выводом или причиной/)
  assert.match(prompt, /report\.battlePhases/)
})

// ---- Synthetic recordings for threshold tests --------------------------------
interface Shape { blueBase: number; redBase: number; field: ReplayForce[]; cas: { blue: number; red: number } }
function synthetic(duration: number, shape: (t: number) => Shape, events: ReplayEvent[] = []): { recording: ReplayRecording; record: BattleRecord } {
  const frames: ReplayFrame[] = []
  for (let t = 0; t <= duration; t++) {
    const s = shape(t)
    frames.push({ seconds: t, tick: t * 20, casualties: { ...s.cas }, artillery: [{ side: 'blue', x: 5, y: 19, hp: 9 }, { side: 'red', x: 5, y: 0, hp: 9 }],
      forces: [{ id: 'bb', side: 'blue', kind: 'base', x: 5, y: 18, troops: s.blueBase }, { id: 'rb', side: 'red', kind: 'base', x: 5, y: 1, troops: s.redBase }, ...s.field] })
  }
  const record: BattleRecord = { id: 'synthetic', roomCode: 'TEST', side: 'blue', opponentName: 'ИИ', mapId: 'flat-v1', outcome: 'draw', reason: 'exhausted', ownLosses: 0, enemyLosses: 0, durationSeconds: duration, finishedAt: 1, replayAvailable: true }
  return { record, recording: { revision: 2, authoritative: true, mapId: 'flat-v1', tickMs: 50, durationSeconds: duration, blueNickname: 'B', redNickname: 'R', frames, events } }
}
const group = (id: string, side: 'blue' | 'red', x: number, y: number, troops: number): ReplayForce => ({ id, side, kind: 'outpost', x, y, troops })
// Contact at 10 s; the opening lasts until 100 s, turning points are searched afterwards.
const contactLoss = (t: number) => t >= 10 ? 1 : 0
const ramp = (t: number, from: number, to: number, amount: number) => t <= from ? 0 : t >= to ? amount : amount * (t - from) / (to - from)

test('force-ratio swing is a turning point only above the share and exchange thresholds', () => {
  const run = (redLoss: number, redTransfer = 0) => {
    const { record, recording } = synthetic(240, t => {
      const r = ramp(t, 120, 140, redLoss), moved = ramp(t, 120, 140, redTransfer)
      return { blueBase: 50, redBase: 50 - moved, cas: { blue: contactLoss(t), red: contactLoss(t) + r },
        field: [group('bf', 'blue', 5, 11, 50), group('rf', 'red', 5, 9, 50 - r)] }
    })
    return analyzeBattlePhases(recording, record)!.turningPoints.filter(tp => tp.kind === 'swing')
  }
  // 100 / (100 + 66) = 60.2%: a 10-point swing with a 34-troop exchange.
  const above = run(34)
  assert.equal(above.length, 1)
  assert.equal(above[0].favours, 'own')
  assert.ok(above[0].shareAfter! - above[0].shareBefore! >= PHASE_RULES.swingShare * 100)
  assert.equal(above[0].leadChange, true)
  // 100 / 174 = 57.5%: 7.5 points, below the 8-point threshold.
  assert.equal(run(26).length, 0)
  // The same 10-point swing without a won loss exchange (troops withdrawn from
  // the enemy bases, 7 casualties) is not a turning point.
  assert.equal(run(PHASE_RULES.swingMinExchange - 1, 27).length, 0)
  assert.equal(above[0].startSeconds, 120)
  // Mirror: the enemy gains.
  const reverse = (() => {
    const { record, recording } = synthetic(240, t => ({ blueBase: 50, redBase: 50, cas: { blue: contactLoss(t) + ramp(t, 120, 140, 34), red: contactLoss(t) },
      field: [group('bf', 'blue', 5, 11, 50 - ramp(t, 120, 140, 34)), group('rf', 'red', 5, 9, 50)] }))
    return analyzeBattlePhases(recording, record)!
  })()
  const swing = reverse.turningPoints.find(tp => tp.kind === 'swing')!
  assert.equal(swing.favours, 'enemy')
  assert.ok(reverse.text.turningPoints.some(s => /^В \d+:\d+–\d+:\d+ соотношение сил изменилось в пользу противника/.test(s)))
  assert.ok(reverse.text.turningPoints.includes('Перевес в общей численности перешёл к противнику.'))
})

test('lane control changes hands only when the new holder keeps it for the persistence window', () => {
  const run = (hold: number) => {
    const { record, recording } = synthetic(260, t => {
      const swapped = t >= 150 && t < 150 + hold
      return { blueBase: 50, redBase: 50, cas: { blue: contactLoss(t), red: contactLoss(t) },
        field: swapped
          ? [group('bl', 'blue', 1, 11, 5), group('br', 'blue', 8, 11, 20), group('rl', 'red', 1, 9, 25), group('rr', 'red', 8, 9, 5)]
          : [group('bl', 'blue', 1, 11, 20), group('br', 'blue', 8, 11, 5), group('rl', 'red', 1, 9, 5), group('rr', 'red', 8, 9, 25)] }
    })
    return analyzeBattlePhases(recording, record)!.turningPoints.filter(tp => tp.kind === 'sector')
  }
  const lasting = run(200)
  assert.deepEqual(lasting.map(tp => [tp.lane, tp.favours, tp.endSeconds]).sort(), [[0, 'enemy', 150], [2, 'own', 150]])
  assert.equal(run(PHASE_RULES.persistSeconds - 10).length, 0)
})

test('artillery and reserve turning points use their troop thresholds', () => {
  const artillery = (amount: number) => {
    const events: ReplayEvent[] = [0, 1, 2].map(i => ({ id: `impact-${i}`, type: 'artillery-impact', side: 'blue', targetKind: 'troops', amount: amount / 3, tick: (130 + i * 5) * 20, seconds: 130 + i * 5, to: { col: 5, row: 9 } }))
    const { record, recording } = synthetic(240, t => {
      const hit = events.filter(e => e.seconds <= t).reduce((n, e) => n + e.amount!, 0)
      return { blueBase: 50, redBase: 50, cas: { blue: contactLoss(t), red: contactLoss(t) + hit }, field: [group('bf', 'blue', 5, 11, 50), group('rf', 'red', 5, 9, 50 - hit)] }
    }, events)
    return analyzeBattlePhases(recording, record)!.turningPoints.filter(tp => tp.kind === 'artillery')
  }
  const fire = artillery(PHASE_RULES.artilleryTroops)
  assert.equal(fire.length, 1)
  assert.equal(fire[0].favours, 'own')
  assert.equal(fire[0].troops, PHASE_RULES.artilleryTroops)
  assert.equal(artillery(PHASE_RULES.artilleryTroops - 1).length, 0)

  const reserve = (moved: number) => {
    const { record, recording } = synthetic(240, t => {
      const out = ramp(t, 120, 125, moved), redLoss = ramp(t, 150, 170, 6)
      return { blueBase: 50 - out, redBase: 50, cas: { blue: contactLoss(t), red: contactLoss(t) + redLoss },
        field: [group('bf', 'blue', 5, 11, 50), group('bx', 'blue', 6, 12, out), group('rf', 'red', 5, 9, 50 - redLoss)] }
    })
    return analyzeBattlePhases(recording, record)!.turningPoints.filter(tp => tp.kind === 'reserve')
  }
  const committed = reserve(PHASE_RULES.reserveTroops)
  assert.equal(committed.length, 1)
  assert.equal(committed[0].favours, 'own')
  assert.equal(reserve(PHASE_RULES.reserveTroops - 1).length, 0)
})

test('a battle without turning points says so with the measured threshold', () => {
  const { record, recording } = synthetic(240, t => ({ blueBase: 50, redBase: 50, cas: { blue: contactLoss(t), red: contactLoss(t) }, field: [group('bf', 'blue', 5, 11, 50), group('rf', 'red', 5, 9, 50)] }))
  const phases = analyzeBattlePhases(recording, record)!
  assert.deepEqual(phases.turningPoints, [])
  assert.match(phases.text.turningPoints[0], /^Существенных переломов не зафиксировано: соотношение сил не менялось на 8 пунктов/)
  for (const text of lines(phases)) { complete(text, 'uk'); complete(text, 'en') }
})
