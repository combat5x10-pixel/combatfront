import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import { createMatchConfig, withFieldRules } from '../src/core/match'
import { buildOrderJournal } from '../src/game/orderJournal'
import { normalizeReplayRecording } from '../src/game/runtimeValidation'
import { createBotCtx, updateBot } from '../src/core/mechanics/mechanic1/bot'
import { createReplayTracker, observeReplayState } from '../src/game/replayRecorder'
import { storeReplayFrame } from '../src/game/replayFrame'
import type { BattlePhases } from '../src/game/battlePhases'
import { summarizeTacticalReplay } from '../src/game/tacticalDebrief'
import { reviewDoctrine, doctrineMechanics, DOCTRINE_DETECTORS, type DoctrineFinding } from '../src/game/doctrine/detectors'
import { DOCTRINE_RULES, DOCTRINE_PRINCIPLES } from '../src/game/doctrine/catalog'
import { battlePhasesHtml } from '../src/ui/battleReport'
import { DOCTRINE_VERDICT, decisiveMoments, doctrineEnemyHtml, doctrineLessonHtml, doctrineReviewHtml, doctrineText, doctrineVerdictHtml, exampleFor, exampleTitle, fillDoctrineReview, keyMoments, measuredPart, phaseSpans, type DoctrineLibrary } from '../src/ui/doctrineReview'
import { EXPLAIN } from '../src/game/doctrine/source/explain.mjs'
import { escapeHtml as esc } from '../src/ui/commandUi'
import { registerLocaleCatalog, translate, type GameLocale } from '../src/i18n'
import { translateGeneratedText } from '../src/i18n/messages'
import { doctrineReviewContext } from '../server/doctrine-library.mjs'
import { EXAMPLES } from '../src/game/doctrine/source/examples.mjs'
import { RULES } from '../src/game/doctrine/source/rules.mjs'
import { PRINCIPLES } from '../src/game/doctrine/source/principles.mjs'
import type { BattleRecord, ReplayArtillery, ReplayEvent, ReplayForce, ReplayFrame, ReplayRecording } from '../src/types'

const library: DoctrineLibrary = JSON.parse(readFileSync('src/game/doctrine/library.json', 'utf8'))
const rows: string[][] = readdirSync('src/i18n/catalogs').filter(name => name.endsWith('.json')).flatMap(name => JSON.parse(readFileSync(`src/i18n/catalogs/${name}`, 'utf8')))
for (const [locale, column] of [['uk', 1], ['en', 2]] as const) registerLocaleCatalog(locale, Object.fromEntries(rows.map(row => [row[0], row[column]])))
const localize = (source: string, locale: GameLocale) => translateGeneratedText(source, text => translate(text, locale), true)
const complete = (source: string, locale: 'uk' | 'en') => {
  const result = localize(source, locale)
  assert.doesNotMatch(result, locale === 'en' ? /[Ѐ-ӿ]/u : /[ыэъё]|\bundefined\b/iu, `${locale}: ${source} -> ${result}`)
  assert.doesNotMatch(result, /\{\d+\}|NaN|Infinity|undefined/u, `${locale}: ${result}`)
  return result
}
const TAUTOLOGY = [
  /(бой|матч|наступление)[^.]{0,40}заверш\p{L}*[^.]{0,40}(захват|уничтожени)\p{L}*\s+(\p{L}+\s+)?(орудия|артиллерии)/iu,
  /условием завершения/iu, /это завершило бой/iu, /победил\p{L}* сторон\p{L}*,? (захвативш|уничтоживш)/iu,
  /\b(battle|match|offensive|attack) ended (with|by)[^.]{0,30}(captur|destr)/iu, /\bwon by (capturing|destroying) the (enemy )?(gun|artillery)/iu,
]
const assertNoTautology = (text: string, where: string) => { for (const pattern of TAUTOLOGY) assert.doesNotMatch(text, pattern, `${where}: ${text}`) }

// ---- Library -----------------------------------------------------------------------------------
test('doctrine library: generated files match the source; 14 principles, 40+ rules, sources and examples', () => {
  execFileSync(process.execPath, ['scripts/build-doctrine-library.mjs', '--check'], { stdio: 'pipe' })
  assert.equal(PRINCIPLES.length, 14)
  assert.ok(RULES.length >= 40, `rules: ${RULES.length}`)
  assert.equal(library.principles.length, 14)
  assert.equal(library.rules.length, RULES.length)
  // Owner feedback of 17 December 2026: modern wars first; every rule has a verified 2014–2026
  // example, rules with a detector at least two verified post-1945 ones, the others at least one.
  for (const rule of RULES) {
    const verified = rule.examples.map((x: { id: string }) => x.id).filter((id: string) => EXAMPLES[id].verified)
    assert.ok(verified.some((id: string) => EXAMPLES[id].era === 'modern'), `${rule.id}: needs a verified 2014–2026 example`)
    assert.ok(verified.filter((id: string) => EXAMPLES[id].era !== 'classic').length >= (rule.detector ? 2 : 1), `${rule.id}: post-1945 examples`)
    assert.ok(library.sources[rule.source.key], `${rule.id}: source`)
    const runtime = library.rules.find(r => r.id === rule.id)!
    for (const id of runtime.examples) assert.ok(runtime.links?.[id] && library.examples[id].title, `${rule.id}: link and title for ${id}`)
    // Modern first: the runtime list never puts an older era before a newer one.
    const rank = runtime.examples.map(id => ({ modern: 0, postwar: 1, classic: 2 })[library.examples[id].era])
    assert.deepEqual(rank, [...rank].sort((a, b) => a - b), `${rule.id}: era order`)
    assert.equal(library.examples[exampleFor(library, runtime.examples, 1)!].era, 'modern', `${rule.id}: modern example preferred`)
  }
  for (const p of PRINCIPLES) {
    const ids = [...p.examples, ...RULES.filter((r: { principle: string }) => r.principle === p.id).flatMap((r: { examples: { id: string }[] }) => r.examples.map(x => x.id))].filter((id: string) => EXAMPLES[id].verified)
    assert.ok(ids.some((id: string) => EXAMPLES[id].era === 'modern'), `${p.id}: modern examples`)
  }
  // Rules with a detector are all known to the catalog used by the review.
  for (const id of Object.keys(DOCTRINE_RULES)) assert.ok(DOCTRINE_PRINCIPLES[DOCTRINE_RULES[id].principle])
})

test('doctrine library: only verified examples reach the runtime library and the AI context', () => {
  const unverified = Object.entries(EXAMPLES).filter(([, e]) => !(e as { verified: boolean }).verified).map(([id]) => id)
  assert.ok(unverified.length >= 1, 'the fixture library keeps an unverified entry out of reports')
  for (const id of unverified) {
    assert.equal(library.examples[id], undefined, id)
    assert.ok(!library.rules.some(r => r.examples.includes(id) || r.deviation?.example === id), id)
    assert.ok(!library.principles.some(p => p.examples.includes(id)), id)
  }
  for (const id of Object.keys(library.examples)) assert.equal(EXAMPLES[id].verified, true, id)
  const review = { revision: 1, findings: RULES.map((r: { id: string; principle: string }) => ({ rule: r.id, principle: r.principle, phase: 'start', side: 'own', mark: 'complies', seconds: 1, impact: 1, text: 'x' })), enemy: { doctrine: null, text: '', mistakes: [], counterRule: null }, lesson: null, task: null }
  const context = doctrineReviewContext(review)!
  for (const id of Object.keys(context.library.examples)) assert.equal(EXAMPLES[id].verified, true, id)
  assert.equal(doctrineReviewContext(undefined), null)
})

test('revision 2 explanations: every template is in the library, translated with measured values, and reaches the AI context', () => {
  const keys = Object.keys(EXPLAIN)
  for (const rule of Object.keys(DOCTRINE_RULES).filter(id => readFileSync('src/game/doctrine/detectors.ts', 'utf8').includes(`rule('${id}'`))) {
    assert.ok(keys.some(k => k.startsWith(`${rule}.w`)) && keys.some(k => k.startsWith(`${rule}.s`)), `${rule}: why and should templates`)
  }
  for (const key of keys) {
    const text = doctrineText(library, [key, '1:05', 'на левом фланге', 7, 'E8', 'E8, F9', 12, 3, 2, '1:20', 20, 'D10'])
    assert.ok(text, key)
    for (const locale of ['uk', 'en'] as const) complete(text!, locale)
  }
  const review = { revision: 2, findings: [{ rule: 'P4.1', principle: 'P4', phase: 'start', side: 'own', mark: 'violated-costly', seconds: 60, impact: 9, text: 'x', why: ['P4.1.wv', 3, 4, 12, 'C14', 'F14', '3,2', 15, 1, '1:00', 50, 'D14'], should: ['P4.1.sv', 3, 4, 12, 'C14', 'F14', '3,2', 15, 1, '1:00', 50, 'D14'] }], enemy: { doctrine: null, text: '', mistakes: [], counterRule: null }, lesson: null, task: null }
  const finding = doctrineReviewContext(review)!.findings[0] as { why?: string; should?: string }
  assert.ok(finding.why?.includes('C14') && finding.should?.includes('C14') && !/\{\d+\}/u.test(finding.why + finding.should), JSON.stringify(finding))
})

test('doctrine library: every text exists in Russian, Ukrainian and English', () => {
  const catalog: string[][] = JSON.parse(readFileSync('src/i18n/catalogs/doctrine-library.json', 'utf8'))
  const known = new Set(catalog.map(r => r[0]))
  const texts = [...library.principles.flatMap(p => [p.name, p.formulation]), ...library.rules.flatMap(r => [r.title, r.formulation, r.counter, r.task, ...(r.deviation ? [r.deviation.text] : [])]),
    ...Object.values(library.examples).flatMap(e => [e.text, e.title!]), ...library.rules.flatMap(r => Object.values(r.links ?? {}))]
  for (const text of texts) {
    assert.ok(known.has(text), `missing translation row: ${text}`)
    for (const locale of ['uk', 'en'] as const) complete(text, locale)
  }
  for (const [ru, uk, en] of catalog) { assert.ok(ru && uk && en); assert.notEqual(ru, en) }
})

// ---- Synthetic recordings -------------------------------------------------------------------------
const base = (side: 'blue' | 'red', x: number, troops: number): ReplayForce => ({ id: `${side}-base-${x}`, side, x, y: side === 'blue' ? 18 : 1, troops, kind: 'base' })
const post = (id: string, side: 'blue' | 'red', x: number, y: number, troops: number, extra: Partial<ReplayForce> = {}): ReplayForce => ({ id, side, x, y, troops, kind: 'outpost', ready: true, ...extra })
const column = (id: string, side: 'blue' | 'red', x: number, y: number, troops: number): ReplayForce => ({ id, side, x, y, troops, kind: 'column' })
const gun = (side: 'blue' | 'red', x: number, hp = 9): ReplayArtillery => ({ id: `${side}-art`, side, x, y: side === 'blue' ? 19 : 0, hp })
const all = (): string[] => Array.from({ length: 200 }, (_, i) => `${i % 10},${Math.floor(i / 10)}`)
const frame = (seconds: number, forces: ReplayForce[], artillery: ReplayArtillery[], extra: Partial<ReplayFrame> = {}): ReplayFrame =>
  ({ tick: seconds * 20, seconds, forces, artillery, visibleCells: { blue: all(), red: all() }, casualties: { blue: 0, red: 0 }, ...extra })
const recording = (frames: ReplayFrame[], events: ReplayEvent[] = [], extra: Partial<ReplayRecording> = {}): ReplayRecording =>
  ({ revision: 2, authoritative: true, mapId: 'mining-v1', tickMs: 50, durationSeconds: frames.at(-1)!.seconds, blueNickname: 'B', redNickname: 'R', frames, events, ...extra })
const record: BattleRecord = { id: 'doctrine-fixture', roomCode: 'SIM', side: 'blue', opponentName: 'ИИ', mapId: 'mining-v1', outcome: 'defeat', reason: 'captured', ownLosses: 30, enemyLosses: 10, durationSeconds: 120, finishedAt: 1, replayAvailable: true, mode: 'training' }
const startSide = { total: 100, field: 50, fieldPercent: 50, lane: null, lanePercent: 0, midfieldAt: null }
const phases = (extra: Partial<BattlePhases> = {}): BattlePhases => ({ revision: 1, side: 'blue', complete: true,
  start: { seconds: 30, contact: true, own: { ...startSide }, enemy: { ...startSide }, advantage: 'even', causes: [] }, opening: null, turningPoints: [], finale: null,
  text: { start: [], opening: [], turningPoints: [], finale: [] }, ...extra })
const event = (seconds: number, type: ReplayEvent['type'], extra: Partial<ReplayEvent> = {}): ReplayEvent => ({ id: `e${seconds}-${type}-${extra.entityId ?? ''}`, tick: seconds * 20, seconds, type, ...extra })
const find = (findings: DoctrineFinding[], rule: string, side: 'own' | 'enemy') => findings.filter(f => f.rule === rule && f.side === side)

test('P3.1 tripwires: an unscreened axis that the enemy used is a costly violation; full screen complies', () => {
  const frames = [frame(0, [base('blue', 3, 30), base('blue', 6, 30), base('red', 3, 30), base('red', 6, 30)], [gun('blue', 4), gun('red', 5)]),
    frame(30, [base('blue', 3, 10), base('blue', 6, 10), post('b1', 'blue', 1, 14, 8), post('b2', 'blue', 5, 14, 8),
      base('red', 3, 10), base('red', 6, 10), post('r1', 'red', 1, 5, 8), post('r2', 'red', 5, 5, 8), post('r3', 'red', 8, 5, 8), column('rc', 'red', 8, 12, 12)], [gun('blue', 4), gun('red', 5)])]
  const review = reviewDoctrine(recording(frames), record, phases(), { all: true })
  const own = find(review.findings, 'P3.1', 'own'), enemy = find(review.findings, 'P3.1', 'enemy')
  assert.equal(own.length, 1); assert.equal(own[0].mark, 'violated-costly'); assert.equal(own[0].phase, 'start')
  assert.equal(own[0].text, 'К первому контакту в 0:30 у вас не было поста впереди баз на правом фланге.')
  assert.equal(enemy[0].mark, 'complies')
  for (const f of [...own, ...enemy]) for (const locale of ['uk', 'en'] as const) complete(f.text, locale)
})

test('P10.1 reserve: share at first contact decides the mark for each side', () => {
  const frames = [frame(0, [base('blue', 3, 30), base('blue', 6, 30), base('red', 3, 30), base('red', 6, 30)], [gun('blue', 4), gun('red', 5)]),
    frame(30, [base('blue', 3, 2), base('blue', 6, 2), post('b1', 'blue', 1, 14, 20), post('b2', 'blue', 5, 14, 20), post('b3', 'blue', 8, 14, 20),
      base('red', 3, 15), base('red', 6, 15), post('r1', 'red', 1, 5, 20), post('r2', 'red', 5, 5, 20), post('r3', 'red', 8, 5, 20)], [gun('blue', 4), gun('red', 5)])]
  const review = reviewDoctrine(recording(frames), record, phases(), { all: true })
  const [own] = find(review.findings, 'P10.1', 'own'), [enemy] = find(review.findings, 'P10.1', 'enemy')
  assert.equal(own.mark, 'violated-ok', 'nothing punished the missing reserve')
  assert.equal(own.text, 'К первому контакту в 0:30 в резерве на базах у вас было 6% сил (4 из 64).')
  assert.equal(enemy.mark, 'complies')
  assert.match(enemy.text, /33% сил \(30 из 90\)/u)
})

test('P14.1 gun guard and P8.1 gun duel are judged by what the side could see', () => {
  const guns = (hp = 9) => [gun('blue', 4, hp), gun('red', 5)]
  const visible = (blueSees: string[]) => ({ visibleCells: { blue: blueSees, red: all() } })
  const frames = [frame(0, [base('blue', 3, 30), base('red', 3, 30)], guns(), visible(['3,18'])),
    frame(30, [base('blue', 3, 30), base('red', 3, 30)], guns(), visible(['3,18'])),
    frame(60, [base('blue', 3, 30), base('red', 3, 30), column('rc', 'red', 4, 16, 10)], guns(), visible(['3,18', '4,16', '5,0'])),
    frame(90, [base('blue', 3, 30), base('red', 3, 30), column('rc', 'red', 4, 18, 10)], guns(6), visible(['3,18', '4,18', '5,0']))]
  const fires = (to: { col: number; row: number }) => [event(63, 'artillery-fire', { side: 'blue', entityId: 'p1', to }), event(90, 'artillery-fire', { side: 'blue', entityId: 'p2', to })]
  const hit = reviewDoctrine(recording(frames, fires({ col: 5, row: 0 })), record, phases(), { all: true })
  const [guard] = find(hit.findings, 'P14.1', 'own')
  assert.equal(guard.mark, 'violated-costly')
  assert.equal(guard.text, 'В 1:00 группа противника (10) подошла к вашему орудию на 1500 м, а прикрытия на подступах не было.')
  const [duel] = find(hit.findings, 'P8.1', 'own')
  assert.equal(duel.mark, 'complies'); assert.equal(duel.text, 'Орудие противника стало видно в 1:00, и ваше орудие выстрелило по нему через 3 с.')
  const miss = reviewDoctrine(recording(frames, fires({ col: 2, row: 9 })), record, phases(), { all: true })
  assert.equal(find(miss.findings, 'P8.1', 'own')[0].mark, 'violated-ok')
  // Without visibility in the recording the fog-dependent rules are skipped, not guessed.
  const blind = reviewDoctrine(recording(frames.map(({ visibleCells: _, ...f }) => f)), record, phases(), { all: true })
  for (const id of ['P14.1', 'P8.1', 'P8.2', 'P3.2']) assert.ok(blind.skipped.includes(id) && !blind.findings.some(f => f.rule === id), id)
  for (const f of [guard, duel]) for (const locale of ['uk', 'en'] as const) complete(f.text, locale)
})

test('P11.1 feeding a repelled attack is a costly violation when the exchange went against the attacker', () => {
  const forces = [base('blue', 3, 30), base('red', 3, 30)]
  const frames = [frame(0, forces, [gun('blue', 4), gun('red', 5)]), frame(30, forces, [gun('blue', 4), gun('red', 5)]),
    frame(50, forces, [gun('blue', 4), gun('red', 5)], { casualties: { blue: 10, red: 3 } }), frame(100, forces, [gun('blue', 4), gun('red', 5)], { casualties: { blue: 25, red: 5 } })]
  const events = [55, 60, 70].map((t, i) => event(t, 'movement-start', { side: 'blue', entityId: `bc${i}`, from: { col: 3, row: 18 }, to: { col: 1, row: 8 } }))
  const lane = { lane: 0 as const, attacker: 'own' as const, result: 'repelled' as const, ownLosses: 10, enemyLosses: 3, advanceMetres: 0, attackerDropPercent: 40, defenderDropPercent: 10, causes: [] }
  const review = reviewDoctrine(recording(frames, events), record, phases({ opening: { startSeconds: 30, endSeconds: 60, ownLosses: 10, enemyLosses: 3, lanes: [lane] } }), { all: true })
  const [feed] = find(review.findings, 'P11.1', 'own')
  assert.equal(feed.mark, 'violated-costly'); assert.equal(feed.phase, 'opening')
  assert.equal(feed.text, 'После отбитой атаки на левом фланге новых выдвижений туда до 1:40: 3; потери за это время: ваши — 15, противника — 2.')
  complete(feed.text, 'uk'); complete(feed.text, 'en')
})

test('rules of absent mechanics are skipped: classic battles have no fortification or communications rules', () => {
  const frames = [frame(0, [base('blue', 3, 30), base('red', 3, 30)], [gun('blue', 4), gun('red', 5)]), frame(30, [base('blue', 3, 30), base('red', 3, 30)], [gun('blue', 4), gun('red', 5)])]
  const classic = reviewDoctrine(recording(frames), record, phases(), { all: true })
  assert.deepEqual(classic.mechanics, { fortification: false, comms: false })
  for (const id of ['P5.3', 'P13.2', 'P12.1']) assert.ok(classic.skipped.includes(id), id)
  assert.deepEqual(doctrineMechanics({ fieldRules: 'entrench' }), { fortification: true, comms: false })
  assert.deepEqual(doctrineMechanics({}, { fieldRules: 'entrench-links' }), { fortification: true, comms: true })
  assert.deepEqual(doctrineMechanics({}), { fortification: false, comms: false })
})

test('P5.3 reads recorded field works; P13.2 links; P12.1 postures; P13.1 the order journal', () => {
  const forces = (t: number) => [base('blue', 3, 10), base('red', 3, 10), post('b1', 'blue', 4, 14, 10, { connected: t < 30 }), post('b2', 'blue', 6, 14, 10, { connected: false }),
    post('r1', 'red', 1, 5, 5, { posture: 'stealth' }), post('r2', 'red', 5, 5, 5, { posture: 'stealth' }), post('r3', 'red', 8, 5, 5)]
  // b1 stands on a stage-2 cell of its own side, b2 is unfortified; r1 and r2 went stealthy at 5 s.
  const fieldEvidence = { revision: 1 as const, samples: [{ t: 0, works: [4, 14, 0, 2] }, { t: 5, works: [4, 14, 0, 2], stealth: ['r1', 'r2'] }] }
  const frames = [0, 10, 30, 60].map(t => frame(t, forces(t), [gun('blue', 4), gun('red', 5)]))
  const contacts = [event(30, 'contact', { entityId: 'b1', targetId: 'rc', note: 'Контакт начат' }), event(31, 'contact', { entityId: 'b2', targetId: 'rc2', note: 'Контакт начат' })]
  const rejected = [5, 10, 15].map(t => event(t, 'command-rejected', { side: 'blue', action: 'deploy', from: { col: 4, row: 14 }, to: { col: 4, row: 10 } }))
  const review = reviewDoctrine(recording(frames, [...contacts, ...rejected], { fieldRules: 'entrench-links', terrainRules: 2, fieldEvidence }), record, phases({ start: { ...phases().start, seconds: 30 } }), { all: true })
  const [works53] = find(review.findings, 'P5.3', 'own')
  assert.equal(works53.mark, 'violated-ok'); assert.equal(works53.text, 'Ваши посты, простоявшие до контакта больше 20 с (1), остались без укрепления.'); assert.deepEqual(works53.cells, ['G15'])
  const [links] = find(review.findings, 'P13.2', 'own')
  assert.equal(links.text, 'Без связи с базой вели бой ваши посты: 2.')
  const [hidden] = find(review.findings, 'P12.1', 'enemy')
  assert.equal(hidden.mark, 'complies'); assert.equal(hidden.text, 'К контакту 2 из 3 малых передовых постов противника стояли скрытно.')
  assert.equal(find(review.findings, 'P13.1', 'own')[0].text, 'В фазе «Начало» ваших приказов, отклонённых правилами: 3.')
  // The packed journal of the report takes precedence over the recording's events.
  const journal = buildOrderJournal([], { complete: true })
  assert.ok(!reviewDoctrine(recording(frames, [...contacts, ...rejected], { fieldRules: 'entrench-links' }), record, phases(), { all: true, journal }).findings.some(f => f.rule === 'P13.1'))
  for (const f of [works53, links, hidden]) for (const locale of ['uk', 'en'] as const) complete(f.text, locale)
  // Without the evidence revision the rules stay silent rather than read absent data as «no works».
  const old = reviewDoctrine(recording(frames, [], { fieldRules: 'entrench', terrainRules: 2 }), record, phases(), { all: true })
  assert.ok(old.skipped.includes('P5.3') && old.skipped.includes('P12.1'))
})

test('the enemy design prefers the AI plan (aiIntent) and falls back to the record', () => {
  const frames = [frame(0, [base('blue', 3, 30), base('red', 3, 30)], [gun('blue', 4), gun('red', 5)]), frame(30, [base('blue', 3, 30), base('red', 3, 30)], [gun('blue', 4), gun('red', 5)])]
  const aiIntent = { red: { revision: 1, doctrine: 'defense-in-depth', phases: [{ t: 0, phase: 'start' }, { t: 80, phase: 'engagement' }, { t: 400, phase: 'finale', focus: 'left' }] } }
  const planned = reviewDoctrine(recording(frames, [], { aiIntent } as Partial<ReplayRecording>), record, phases())
  assert.equal(planned.enemy.doctrine, 'deep-defense'); assert.equal(planned.enemy.source, 'plan')
  assert.equal(planned.enemy.text, 'Замысел противника по его плану — оборона в глубину. К столкновению противник перешёл в 1:20. К финальному броску противник перешёл в 6:40.')
  for (const locale of ['uk', 'en'] as const) complete(planned.enemy.text, locale)
  assert.equal(reviewDoctrine(recording(frames), record, phases(), { aiIntent: { blue: aiIntent.red } }).enemy.source, 'record', 'a plan of the player side is not the enemy design')
  assert.equal(reviewDoctrine(recording(frames), record, phases(), { aiIntent: { red: { revision: 2, doctrine: 'offensive' } } }).enemy.source, 'record', 'unknown revisions are ignored')
})

test('an entrench-links engine battle records field evidence the review can use', () => {
  // The first 250 s are enough: posts dig in before and during first contact.
  const match = withFieldRules({ ...createMatchConfig('mining-v1', 'blue', 913), terrainRules: 2, logisticsRules: undefined }, 'entrench-links')
  const state = mechanic1.init('blue', { match })
  const bots = { blue: createBotCtx('tactical'), red: createBotCtx('basic') }, tracker = createReplayTracker(), frames: ReplayFrame[] = []
  storeReplayFrame(frames, observeReplayState(tracker, state), true)
  for (let tick = 0; tick < 5000 && state.phase === 'playing'; tick++) {
    mechanic1.update(state, .05)
    updateBot(state, bots.blue, { side: 'blue' }); updateBot(state, bots.red, { side: 'red' })
    const f = observeReplayState(tracker, state)
    if (tick % 10 === 0 || state.phase === 'ended') storeReplayFrame(frames, f, true)
  }
  const evidence = tracker.fieldEvidence!
  assert.ok(evidence.samples.some(x => (x.works?.length ?? 0) >= 4), 'fortified cells are recorded')
  for (const x of evidence.samples) for (let i = 0; i < (x.works?.length ?? 0); i += 4) assert.ok(x.works![i + 3] >= 1 && x.works![i + 3] <= 3)
  assert.ok(evidence.samples.length < frames.length / 2, `sparse: ${evidence.samples.length} samples for ${frames.length} frames`)
  assert.ok(frames.every(f => !('works' in f) && !('fieldEvidence' in f)), 'Firebase frame schema unchanged')
  const rec: BattleRecord = { id: 'works-913', roomCode: 'SIM', side: 'blue', opponentName: 'ИИ', mapId: match.mapId, outcome: 'abandoned', reason: 'abandoned' as BattleRecord['reason'], ownLosses: 0, enemyLosses: 0, durationSeconds: state.gameTime, finishedAt: 1, replayAvailable: true, mode: 'training', fieldRules: 'entrench-links' }
  const tape: ReplayRecording = { revision: 2, authoritative: true, mapId: match.mapId, tickMs: 50, durationSeconds: state.gameTime, blueNickname: 'B', redNickname: 'R', frames, events: tracker.events, fieldRules: 'entrench-links', terrainRules: 2, fieldEvidence: evidence }
  // Validation keeps the evidence, so saved replays still carry it.
  const loaded = normalizeReplayRecording(JSON.parse(JSON.stringify(tape)))!
  assert.deepEqual(loaded.fieldEvidence, evidence)
  const review = summarizeTacticalReplay(tape, rec).doctrine!
  assert.deepEqual(review.mechanics, { fortification: true, comms: true })
  for (const id of ['P5.3', 'P12.1', 'P13.2']) assert.ok(review.evaluated.includes(id), id)
})

// ---- Engine battle ----------------------------------------------------------------------------------
let cached: { record: BattleRecord; recording: ReplayRecording } | null = null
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
  const rec: BattleRecord = { id: 'doctrine-913', roomCode: 'SIM', side: 'blue', opponentName: 'ИИ', mapId: match.mapId, outcome: state.winner === 'blue' ? 'victory' : 'defeat', reason: state.endReason!, ownLosses: state.stats.casualties.blue, enemyLosses: state.stats.casualties.red, durationSeconds: state.gameTime, finishedAt: 1, replayAvailable: true, mode: 'training' }
  return cached = { record: rec, recording: { revision: 2, authoritative: true, mapId: match.mapId, tickMs: 50, durationSeconds: state.gameTime, blueNickname: 'B', redNickname: 'R', frames, events: tracker.events } }
}
const flip = (r: BattleRecord): BattleRecord => ({ ...r, side: r.side === 'blue' ? 'red' : 'blue', ownLosses: r.enemyLosses, enemyLosses: r.ownLosses, outcome: r.outcome === 'victory' ? 'defeat' : r.outcome === 'defeat' ? 'victory' : r.outcome })

test('engine battle: a bounded, prioritized, translated review with lesson, task and the enemy design', () => {
  const { record: rec, recording: tape } = botBattle()
  for (const perspective of [rec, flip(rec)]) {
    const report = summarizeTacticalReplay(tape, perspective)
    const review = report.doctrine!
    assert.ok(review && review.revision === 2 && review.library === 1)
    assert.ok(review.findings.length >= 6 && review.findings.length <= DOCTRINE_DETECTORS.maxTotal, `findings: ${review.findings.length}`)
    for (const phase of ['start', 'opening', 'turning', 'finale']) assert.ok(review.findings.filter(f => f.phase === phase).length <= 3, phase)
    assert.equal(new Set(review.findings.map(f => `${f.rule}:${f.side}`)).size, review.findings.length, 'no rule repeated for a side')
    // The winner sees an own mistake; the loser an own sound decision (TC 25-20 style balance).
    const won = perspective.outcome === 'victory'
    assert.ok(review.findings.some(f => f.side === 'own' && (won ? f.mark.startsWith('violated') : f.mark === 'complies' || f.mark === 'deviation-worked')))
    assert.ok(review.lesson && review.task && DOCTRINE_RULES[review.lesson.rule])
    for (const text of [...review.findings.map(f => f.text), ...(review.enemy.doctrine ? [review.enemy.text] : [])]) {
      assert.match(text, /\d/u, `evidence carries numbers or time: ${text}`)
      assertNoTautology(text, 'ru')
      for (const locale of ['uk', 'en'] as const) assertNoTautology(complete(text, locale), locale)
    }
    assert.deepEqual(reviewDoctrine(tape, perspective, report.phases!), review, 'deterministic')
    // Revision 2: every point explains why and what should have been done, in RU/UK/EN, and focuses the replay.
    for (const f of review.findings) {
      assert.ok(f.window && f.window[0] <= f.seconds + 1e-6 && f.window[1] >= f.window[0], `${f.rule} window`)
      for (const line of [f.why!, f.should!]) {
        const text = doctrineText(library, line)
        assert.ok(text && !/\{\d+\}|undefined|NaN/u.test(text), `${line[0]}: ${text}`)
        complete(text!, 'uk'); complete(text!, 'en')
      }
      for (const o of f.overlay ?? []) for (const c of o.kind === 'zone' ? o.cells : o.kind === 'arrow' ? [o.from, o.to] : [o.cell]) assert.match(c, /^[A-J](?:[1-9]|1\d|20)$/u, `${f.rule} overlay ${c}`)
    }
    // Rendering (report v3): key moments by phase with links, the decisive moments, enemy design, AI slot, lesson and task; all strings translated.
    const html = doctrineVerdictHtml(review, { side: perspective.side }) + doctrineEnemyHtml(review) + doctrineReviewHtml(review, '', { side: perspective.side, phases: report.phases, duration: perspective.durationSeconds, losses: () => [12, 7] }) + doctrineLessonHtml(review)
    for (const [i, f] of review.findings.entries()) { assert.ok(html.includes(esc(f.text)), f.rule); assert.ok(html.includes(`data-doctrine-focus="${i}"`)); assert.ok(html.includes(`id="doctrine-point-${i}"`)) }
    for (const heading of ['Бой решили', 'Ключевые моменты боя', 'Главный урок', 'Задание на следующий бой', ...(review.enemy.doctrine ? ['Замысел противника'] : [])]) { assert.ok(html.includes(heading), heading); complete(heading, 'uk'); complete(heading, 'en') }
    assert.match(html, /<div data-ai-lessons><\/div>/u, 'empty slot for the AI lessons')
    for (const label of ['Почему', 'Почему сработало', 'Как надо было', 'Как использовать', 'Исторический пример:', 'Связь с этим боем:', 'Источник ↗', 'Завязка', 'Переломы', 'Повтор и ход боя', 'Слои и обозначения', 'Численность, все бойцы стороны', 'Замеров численности нет', 'Смотреть этот момент', 'Смотреть момент 1:05', 'Все наблюдения по доктрине (3)', 'Потери за 0:20–1:55: ваши — 12, противника — 7.', `Потери: ваши ${Math.round(perspective.ownLosses)}, противника ${Math.round(perspective.enemyLosses)}.`, 'Назад на 10 с', 'Вперёд на 10 с', 'Слои разбора', '← к пункту разбора', 'Ход боя, ключевые моменты и численность',
      ...Object.values(DOCTRINE_VERDICT).flatMap(Object.values).flatMap((v: string) => [v, v.toLocaleLowerCase('ru')])]) { complete(label, 'uk'); complete(label, 'en') }
    // Key moments: at most two per phase, every finding shown once (moments or «all observations»); 2–3 decisive moments with both sides when both acted.
    const { key, rest } = keyMoments(review)
    assert.deepEqual([...key, ...rest].sort((a, b) => a - b), review.findings.map((_, i) => i))
    for (const phase of ['start', 'opening', 'turning', 'finale']) assert.ok(key.filter(i => review.findings[i].phase === phase).length <= 2, phase)
    const decisive = decisiveMoments(review)
    assert.ok(decisive.length >= 1 && decisive.length <= 3)
    if (new Set(review.findings.filter(f => f.mark !== 'violated-ok').map(f => f.side)).size === 2) assert.equal(new Set(decisive.map(i => review.findings[i].side)).size, 2)
    const spans = phaseSpans(report.phases, perspective.durationSeconds)
    for (const [i, s] of spans.entries()) { assert.ok(s.end > s.start); if (i) assert.ok(s.start >= spans[i - 1].end - 1e-6) }
    for (const f of review.findings) for (const text of [DOCTRINE_PRINCIPLES[f.principle], library.rules.find(r => r.id === f.rule)!.title]) { complete(text, 'uk'); complete(text, 'en') }
  }
})

test('library placeholders are filled with verified texts only', () => {
  const { record: rec, recording: tape } = botBattle()
  const review = summarizeTacticalReplay(tape, rec).doctrine!
  const html = doctrineReviewHtml(review) + doctrineLessonHtml(review)
  type Fake = { dataset: Record<string, string>; innerHTML: string; textContent: string; hidden: boolean }
  const elements: Fake[] = []
  for (const m of html.matchAll(/data-doctrine-(ref|counter|task|lesson|title)="([^"]+)"(?: data-doctrine-mark="([^"]+)" data-doctrine-index="(\d+)")?/g)) {
    const key = { ref: 'doctrineRef', counter: 'doctrineCounter', task: 'doctrineTask', lesson: 'doctrineLesson', title: 'doctrineTitle' }[m[1]]!
    elements.push({ dataset: { [key]: m[2], ...(m[3] ? { doctrineMark: m[3], doctrineIndex: m[4] } : {}) }, innerHTML: '', textContent: '', hidden: true })
  }
  const root = { querySelectorAll: (selector: string) => elements.filter(e => Object.keys(e.dataset).some(k => selector.includes(k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)))) }
  fillDoctrineReview(root as unknown as ParentNode, library)
  const filled = elements.map(e => e.innerHTML + e.textContent).join('\n')
  assert.ok(elements.some(e => e.dataset.doctrineLesson) && elements.find(e => e.dataset.doctrineLesson)!.innerHTML.length > 20)
  const refs = elements.filter(e => e.dataset.doctrineRef)
  assert.ok(refs.length && refs.every(e => !e.hidden && e.innerHTML.includes('Исторический пример:') && e.innerHTML.includes('Связь с этим боем:')), 'history under a toggle with its relation line')
  // The relation line is the library's own link for the shown example, and the title is the example's own «place, year».
  for (const e of refs.filter(e => e.dataset.doctrineMark !== 'deviation-worked')) {
    const rule = library.rules.find(r => r.id === e.dataset.doctrineRef)!
    const id = e.innerHTML.match(/data-doctrine-example="([^"]+)"/)![1]
    if (rule.links?.[id]) assert.ok(e.innerHTML.includes(esc(rule.links[id])), rule.id)
    if (library.examples[id].title) assert.ok(e.innerHTML.includes(esc(library.examples[id].title!)), rule.id)
  }
  assert.ok(elements.find(e => e.dataset.doctrineTask)!.textContent.length > 20)
  for (const e of elements.filter(e => e.dataset.doctrineTitle)) assert.equal(e.textContent, library.rules.find(r => r.id === e.dataset.doctrineTitle)!.title)
  for (const [id, e] of Object.entries(EXAMPLES)) if (!(e as { verified: boolean }).verified) assert.ok(!filled.includes(esc((e as { text: string[] }).text[0])), id)
  for (const text of filled.match(/<span>([^<]+)<\/span>/g) ?? []) complete(text.replace(/<\/?span>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'), 'en')
})

test('report v3: measured half of a why line and example titles in every language; title and link fields are used when present', () => {
  const catalog: string[][] = JSON.parse(readFileSync('src/i18n/catalogs/doctrine-library.json', 'utf8'))
  for (const [ru, uk, en] of catalog.filter(row => row[0].startsWith('Правило'))) {
    for (const text of [ru, uk, en]) { const part = measuredPart(text); assert.ok(part.length < text.length && /^(Измерено|Виміряно|Measured)/u.test(part), text) }
  }
  const texts = new Map(catalog.map(row => [row[0], row]))
  for (const [id, example] of Object.entries(library.examples)) for (const text of texts.get(example.text) ?? [example.text]) { const [title, body] = exampleTitle(text); assert.ok(title && body, `${id}: ${text}`) }
  const rule = library.rules.find(r => r.examples.some(id => library.examples[id]))!
  const id = rule.examples.find(x => library.examples[x])!
  const enriched: DoctrineLibrary = { ...library, examples: Object.fromEntries(Object.entries(library.examples).map(([key, e]) => [key, { ...e, title: 'Заголовок примера', link: 'https://example.org/x' }])) }
  const el = { dataset: { doctrineRef: rule.id, doctrineMark: 'complies', doctrineIndex: '0' } as Record<string, string>, innerHTML: '', hidden: true }
  fillDoctrineReview({ querySelectorAll: (selector: string) => selector === '[data-doctrine-ref]' ? [el] : [] } as unknown as ParentNode, enriched)
  const shown = el.innerHTML.match(/data-doctrine-example="([^"]+)"/)![1]
  assert.ok(el.innerHTML.includes('Заголовок примера') && el.innerHTML.includes('href="https://example.org/x"') && el.innerHTML.includes(esc(rule.links?.[shown] ?? rule.comply)), el.innerHTML)
  assert.ok(library.examples[id])
})

test('old saved reports without a doctrinal review render exactly as before', () => {
  const { record: rec, recording: tape } = botBattle()
  const report = summarizeTacticalReplay(tape, rec)
  // The renderer as it was before the doctrinal review (14 December 2026, phase review).
  const before = (phases: BattlePhases | undefined, level: 2 | 3 = 3, className = '') => {
    if (!phases?.text) return ''
    const heading = `h${level + 1}`
    const part = (title: string, lines: string[]) => lines.length ? `<section class="battle-phase"><${heading}>${esc(title)}</${heading}>${lines.map(text => `<p>${esc(text)}</p>`).join('')}</section>` : ''
    return `<section data-i18n-system data-i18n-report class="battle-phases${className ? ` ${className}` : ''}"><h${level}>Ход боя по фазам</h${level}>
    ${part('Начало', phases.text.start)}${part('Первое столкновение', phases.text.opening)}${part('Переломные моменты', phases.text.turningPoints)}${part('Финал', phases.text.finale)}
  </section>`
  }
  const saved = JSON.parse(JSON.stringify({ ...report, doctrine: undefined }))
  assert.equal(battlePhasesHtml(saved.phases, 2, 'command-card saved-report-phases'), before(saved.phases, 2, 'command-card saved-report-phases'))
  assert.equal(doctrineReviewHtml(saved.doctrine), '')
  assert.equal(battlePhasesHtml(report.phases), before(report.phases))
  // An unknown future revision is ignored rather than misread.
  assert.equal(doctrineReviewHtml({ ...report.doctrine!, revision: 3 } as unknown as typeof report.doctrine), '')
  // Revision 1 reviews saved before the explanations keep rendering: points without why/should lines.
  const old = { ...report.doctrine!, revision: 1 as const, findings: report.doctrine!.findings.map(({ why, should, window, overlay, ...f }) => f) }
  const html = doctrineReviewHtml(old)
  for (const f of old.findings) assert.ok(html.includes(esc(f.text)))
  assert.doesNotMatch(html, /data-doctrine-line/)
})

test('doctrine generators contain no end-condition tautology', () => {
  for (const file of ['src/game/doctrine/detectors.ts', 'src/ui/doctrineReview.ts', 'src/game/doctrine/library.json', 'src/i18n/catalogs/doctrine-library.json']) {
    const source = readFileSync(file, 'utf8')
    for (const literal of source.match(/(['`"])(?:(?!\1)[^\\]|\\.)*\1/gu) ?? []) assertNoTautology(literal, file)
  }
})
