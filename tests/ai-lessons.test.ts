import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { LESSON_CONFIG, LESSON_RULE_IDS, normalizeLessonMemory, normalizeLessonSnapshot, updateLessonStrengths, validLessonMemory, worstMarks, type LessonMemory, type LessonSnapshot } from '../shared/ai-lessons.mjs'
import { handleEnemyAdvisor, normalizeEnemySettings, validEnemySettings, defaultEnemySettings } from '../server/enemy-advisor.mjs'
import { createBotCtx, createDefenseBotCtx, updateBot, type BotCtx } from '../src/core/mechanics/mechanic1/bot'
import { applyLessons, LESSON_RULES } from '../src/core/mechanics/mechanic1/lessons'
import { DOCTRINE_CONFIG, LESSON_CONFIG_DOCTRINE, coverSnap, createDoctrineMemory, doctrineOrders, lessonActive, lessonOrderFactor, reserveFloorOf, screenDepthOf, type DoctrineContext, type DoctrineMemory } from '../src/core/mechanics/mechanic1/doctrine'
import { createMatchConfig } from '../src/core/match'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { updateGameState } from '../src/core/mechanics/mechanic1/update'
import { getDirectDamageTakenMultiplier } from '../src/core/maps/terrain'
import { normalizeReplayRecording } from '../src/game/runtimeValidation'
import { captureReplayFrame } from '../src/game/replayFrame'
import { aiLessonsBriefing, aiLessonsForReport, aiLessonsFromMemory, learnFromReview, newerLessonMemory } from '../src/game/doctrine/lessons'
import { aiLessonsAppliedHtml, aiLessonsHtml } from '../src/ui/aiLessons'
import type { GameState, Outpost } from '../src/core/mechanics/mechanic1/game-types'
import type { OrderCandidate, TempoStage } from '../src/core/mechanics/mechanic1/tempo'
import type { DoctrineFinding } from '../src/game/doctrine/detectors'
import type { Side } from '../src/core/types'

// ---- Lesson memory -----------------------------------------------------------------

test('lesson update: costly grows more than ok, complies decays slowly, capped and floored', () => {
  const s1 = updateLessonStrengths({}, { 'P4.1': 'violated-costly', 'P5.1': 'violated-ok' })
  assert.equal(s1['P4.1'], LESSON_CONFIG.gain['violated-costly'])
  assert.equal(s1['P5.1'], LESSON_CONFIG.gain['violated-ok'])
  assert.ok(s1['P4.1']! > s1['P5.1']!)
  const s3 = updateLessonStrengths(updateLessonStrengths(s1, { 'P4.1': 'violated-costly' }), { 'P4.1': 'violated-costly' })
  assert.equal(s3['P4.1'], LESSON_CONFIG.cap, 'capped at 1')
  const kept = updateLessonStrengths(s3, { 'P4.1': 'complies' })
  assert.equal(kept['P4.1'], 1 - LESSON_CONFIG.decay.complies, 'a kept lesson decays slowly')
  assert.equal(updateLessonStrengths(s3, { 'P4.1': 'deviation-worked' })['P4.1'], 1 - LESSON_CONFIG.decay['deviation-worked'])
  // A rule not reviewed this battle keeps its strength; a weak lesson that is kept vanishes.
  assert.equal(updateLessonStrengths(s3, {})['P4.1'], 1)
  assert.equal(updateLessonStrengths({ 'P2.1': .03 }, { 'P2.1': 'complies' })['P2.1'], undefined)
  // The worst mark of a rule counts; unknown rules are ignored.
  assert.deepEqual(worstMarks([{ rule: 'P4.1', mark: 'complies' }, { rule: 'P4.1', mark: 'violated-ok' }, { rule: 'X9', mark: 'violated-costly' }]), { 'P4.1': 'violated-ok' })
  assert.deepEqual(normalizeLessonSnapshot({ 'P4.1': 1.7, 'P5.1': -1, bogus: .5, 'P8.1': .333 }), { 'P4.1': 1, 'P8.1': .33 })
})

const finding = (rule: string, mark: DoctrineFinding['mark'], seconds = 42, side: 'own' | 'enemy' = 'enemy'): DoctrineFinding => ({ rule, principle: rule.split('.')[0], side, mark, seconds, impact: 1, text: `факт ${rule}`, why: [`${rule}.wv`, 1], cells: ['B7'], phase: 'start' } as unknown as DoctrineFinding)

test('learning from a review: AI side only, idempotent per battle, bounded history', () => {
  const review = { findings: [finding('P4.1', 'violated-costly'), finding('P8.1', 'complies'), finding('P2.1', 'violated-costly', 40, 'own')] }
  const first = learnFromReview(undefined, { id: 'b1', at: 1000, review })
  assert.ok(first.learned)
  assert.deepEqual(first.after, { 'P4.1': .5 }, 'the player\'s own findings never teach the AI')
  assert.equal(first.memory.seq, 1)
  assert.equal(first.memory.history.length, 1)
  assert.equal(first.memory.history[0].text, 'факт P4.1')
  const again = learnFromReview(first.memory, { id: 'b1', at: 2000, review })
  assert.equal(again.learned, false, 'a battle is learned once')
  assert.deepEqual(again.memory, first.memory)
  let m: LessonMemory = first.memory
  for (let i = 2; i < 80; i++) m = learnFromReview(m, { id: `b${i}`, at: i, review }).memory
  assert.ok(m.history.length <= LESSON_CONFIG.history && m.battles.length <= LESSON_CONFIG.battles)
  assert.ok(validLessonMemory(m))
  assert.deepEqual(newerLessonMemory(first.memory, m), m, 'the copy with more learned battles wins')
})

test('persistence round trip: JSON, normalization and the D1 enemy profile', async () => {
  const memory = learnFromReview(undefined, { id: 'r1', at: 5, review: { findings: [finding('P14.1', 'violated-costly')] } }).memory
  assert.deepEqual(normalizeLessonMemory(JSON.parse(JSON.stringify(memory))), memory)
  assert.equal(validLessonMemory({ ...memory, strengths: { 'P4.1': 'x' } }), true, 'invalid strengths are normalized away, not fatal')
  assert.equal(validLessonMemory('nope'), false)
  // The D1 enemy profile carries lessons as an optional field; older profiles stay valid.
  const profile = defaultEnemySettings()
  assert.ok(validEnemySettings(profile))
  assert.ok(validEnemySettings({ ...profile, lessons: memory }))
  assert.deepEqual(normalizeEnemySettings({ ...profile, lessons: memory }).lessons, memory)
  assert.equal(normalizeEnemySettings(profile).lessons, undefined)

  const sql = new DatabaseSync(':memory:')
  sql.exec('CREATE TABLE enemy_profiles(uid TEXT PRIMARY KEY,payload TEXT,version INTEGER,updated_at INTEGER)')
  const DB = { prepare: (q: string) => ({ bind: (...v: unknown[]) => ({
    first: async () => sql.prepare(q).get(...(v as never[])) ?? null,
    run: async () => ({ meta: { changes: Number(sql.prepare(q).run(...(v as never[])).changes) } }),
    all: async () => ({ results: sql.prepare(q).all(...(v as never[])) }),
  }) }) }
  const call = (code: string, body: unknown) => handleEnemyAdvisor({ request: { method: 'POST' } as Request, env: { DB }, uid: 'u1', body, code, now: 10 })
  const stored = await call('enemy-lessons', { lessons: memory }) as { stored: boolean; lessons: LessonMemory; version: number }
  assert.equal(stored.stored, true)
  const older = await call('enemy-lessons', { lessons: { ...memory, seq: 0 } }) as { stored: boolean; lessons: LessonMemory }
  assert.equal(older.stored, false, 'an older device copy does not overwrite')
  assert.deepEqual(older.lessons, memory)
  // A chat settings save without lessons keeps the stored lessons.
  const saved = JSON.parse((sql.prepare('SELECT payload FROM enemy_profiles WHERE uid=?').get('u1') as { payload: string }).payload)
  const { lessons: _l, ...settings } = saved
  await call('enemy', { profile: settings, version: stored.version })
  assert.deepEqual(JSON.parse((sql.prepare('SELECT payload FROM enemy_profiles WHERE uid=?').get('u1') as { payload: string }).payload).lessons, memory)
  await assert.rejects(call('enemy-lessons', { lessons: 'x' }))
})

// ---- Controller config -----------------------------------------------------------------

const battle = (seed = 4242, map: 'flat-v1' | 'valley-v1' = 'flat-v1') => initGameState('blue', { match: { ...createMatchConfig(map, 'blue', seed), battleLimits: 1 } })
function play(g: GameState, bots: Record<Side, BotCtx>, seconds: number) {
  const log: string[] = []
  for (let i = 0; i < Math.round(seconds / .05) && g.phase === 'playing'; i++) {
    updateGameState(g, .05)
    for (const side of ['blue', 'red'] as const) for (const a of updateBot(g, bots[side], { side })) log.push(`${g.tick}:${side}:${JSON.stringify(a)}`)
  }
  return log
}

test('controller config: lessonRules + snapshot are recorded, restored, and only on doctrine controllers', () => {
  const lessons: LessonSnapshot = { 'P4.1': .5, 'P14.1': 1 }
  const bot = applyLessons(createDefenseBotCtx('exam'), lessons)
  assert.equal(bot.lessonRules, LESSON_RULES)
  assert.deepEqual(bot.lessons, lessons)
  const restored = createBotCtx('exam', JSON.parse(JSON.stringify(bot)))
  assert.equal(restored.lessonRules, 2)
  assert.deepEqual(restored.lessons, lessons)
  // A lessonRules:1 controller (battles saved before 18 December) restores as 1.
  const v1 = createBotCtx('exam', JSON.parse(JSON.stringify(applyLessons(createDefenseBotCtx('exam'), lessons, { rules: 1 }))))
  assert.deepEqual([v1.lessonRules, v1.lessonHard], [1, undefined])
  // Without the marker a stray snapshot is not adopted; old controllers never get lessons.
  assert.equal(createBotCtx('exam', { doctrineRules: 1, lessons } as never).lessons, undefined)
  const legacy = applyLessons(createBotCtx('exam', { defenseRules: 2, finaleRules: 1, tempoRules: 1 }), lessons)
  assert.equal(legacy.lessonRules, undefined)
  // The battle recording keeps the snapshot (local only) and validation keeps it intact.
  const g = battle()
  const rec = normalizeReplayRecording({ revision: 2, authoritative: true, mapId: g.match.mapId, tickMs: 50, durationSeconds: 2, blueNickname: 'B', redNickname: 'R', frames: [captureReplayFrame(g, false)],
    aiLessons: { revision: 1, side: 'red', commander: 'training', before: { 'P4.1': .5, bogus: 3 } } })
  assert.deepEqual(rec?.aiLessons, { revision: 1, side: 'red', commander: 'training', before: { 'P4.1': .5 } })
})

test('determinism: an empty snapshot changes nothing; the same snapshot replays identically', () => {
  const plain = play(battle(), { red: createDefenseBotCtx('exam'), blue: createDefenseBotCtx('exam') }, 90)
  const empty = play(battle(), { red: applyLessons(createDefenseBotCtx('exam'), {}), blue: createDefenseBotCtx('exam') }, 90)
  assert.deepEqual(empty, plain, 'no lessons = the doctrine controller of before')
  const lessons = Object.fromEntries(LESSON_RULE_IDS.map(r => [r, .6]))
  const a = play(battle(), { red: applyLessons(createDefenseBotCtx('exam'), lessons), blue: createDefenseBotCtx('exam') }, 90)
  const b = play(battle(), { red: createBotCtx('exam', JSON.parse(JSON.stringify(applyLessons(createDefenseBotCtx('exam'), lessons)))), blue: createDefenseBotCtx('exam') }, 90)
  assert.deepEqual(a, b, 're-simulation from the recorded controller is identical')
  assert.notDeepEqual(a, plain, 'lessons change behaviour')
})

test('lesson gate: strength 1 always acts, 0 never, partial strengths are fixed per battle seat', () => {
  const g = battle()
  assert.equal(lessonActive({ state: g, side: 'red', lessons: { 'P4.1': 1 } }, 'P4.1'), true)
  assert.equal(lessonActive({ state: g, side: 'red', lessons: {} }, 'P4.1'), false)
  const share = Array.from({ length: 200 }, (_, seed) => lessonActive({ state: battle(seed + 1), side: 'red', lessons: { 'P4.1': .5 } }, 'P4.1')).filter(Boolean).length
  assert.ok(share > 60 && share < 140, `about half the battles (${share}/200)`)
})

// ---- Corrective behaviours (strength 1) ---------------------------------------------------

const post = (side: Side, id: string, x: number, y: number, troops: number): Outpost => ({ id, side, x, y, troops, level: 1, range: 1, size: 1, ready: true, buildTimer: 0, buildDuration: 0, connected: true, withdrawalLocked: false } as Outpost)
const context = (g: GameState, over: Partial<DoctrineContext> = {}): DoctrineContext => ({ state: g, side: 'red', difficulty: 'exam', enemies: [], sightings: [], race: false, reservesLeft: 300, ...over })
const memoryIn = (phase: DoctrineMemory['phase'], g: GameState) => { const m = createDoctrineMemory('active-defense', 'red', 0); m.phase = phase; void g; return m }
const kinds = (m: DoctrineMemory, ctx: DoctrineContext) => doctrineOrders(m, ctx).map(o => o.kind)
const fresh = () => { const g = battle(); g.time = 100; g.outposts = []; g.columns = []; for (const b of g.redBases) b.troops = 30; return g }
const L1 = (...rules: string[]) => Object.fromEntries(rules.map(r => [r, 1])) as LessonSnapshot

test('P14.1: the gun gets a guard post', () => {
  const g = fresh(), m = memoryIn('engagement', g)
  assert.ok(!kinds(m, context(g)).includes('guard'))
  const guard = doctrineOrders(m, context(g, { lessons: L1('P14.1') })).find(o => o.kind === 'guard')
  assert.ok(guard && Math.max(Math.abs(guard.to.x - g.redArt.x), Math.abs(guard.to.y - g.redArt.y)) <= 2)
})

test('P4.1: an isolated forward post gets a neighbour in mutual fire range', () => {
  const g = fresh(), m = memoryIn('engagement', g)
  g.outposts.push(post('red', 'lonely', 4, 7, 5))
  assert.ok(!kinds(m, context(g)).includes('support'))
  const s = doctrineOrders(m, context(g, { lessons: L1('P4.1') })).find(o => o.kind === 'support')
  assert.ok(s && Math.max(Math.abs(s.to.x - 4), Math.abs(s.to.y - 7)) <= 1)
})

test('P4.2: posts in one line get a post in depth', () => {
  const g = fresh(), m = memoryIn('engagement', g)
  g.outposts.push(post('red', 'a', 1, 7, 8), post('red', 'b', 4, 7, 8), post('red', 'c', 8, 7, 8))
  assert.ok(!kinds(m, context(g)).includes('depth'))
  const d = doctrineOrders(m, context(g, { lessons: L1('P4.2') })).find(o => o.kind === 'depth')
  assert.ok(d && d.to.y < 7)
})

test('P2.1: posts take adjacent cover; new posts in the open snap to cover', () => {
  const g = fresh(), m = memoryIn('engagement', g), cover = (x: number, y: number) => getDirectDamageTakenMultiplier(g.match.mapId, x, y) <= .85
  let open: { x: number; y: number } | undefined
  for (let y = 4; y <= 8 && !open; y++) for (let x = 0; x < 10 && !open; x++) if (!cover(x, y) && [[0, -1], [1, 0], [-1, 0], [1, -1], [-1, -1]].some(([dx, dy]) => x + dx >= 0 && x + dx < 10 && cover(x + dx, y + dy))) open = { x, y }
  assert.ok(open, 'the map has open cells next to cover')
  g.outposts.push(post('red', 'open', open!.x, open!.y, 10))
  assert.ok(!kinds(m, context(g)).includes('cover'))
  const c = doctrineOrders(m, context(g, { lessons: L1('P2.1') })).find(o => o.kind === 'cover')
  assert.ok(c && cover(c.to.x, c.to.y))
  g.outposts = []
  assert.equal(coverSnap(context(g), open!), undefined)
  const snapped = coverSnap(context(g, { lessons: L1('P2.1') }), open!)
  assert.ok(snapped && cover(snapped.x, snapped.y))
})

test('P6.1: a full base without a threat sends its surplus out', () => {
  const g = fresh(), m = memoryIn('engagement', g)
  g.redBases[0].troops = 45
  assert.ok(!kinds(m, context(g)).includes('drain'))
  const d = doctrineOrders(m, context(g, { lessons: L1('P6.1') })).find(o => o.kind === 'drain')
  assert.ok(d && d.count === 45 - LESSON_CONFIG_DOCTRINE.drainKeep)
})

test('P11.2: a repelled enemy attack is answered on that axis', () => {
  const g = fresh(), m = memoryIn('engagement', g)
  g.outposts.push(post('red', 'holder', 1, 7, 20))
  m.lesson = { ownPeak: [0, 0, 0], repelled: [-1, -1, -1], enemyPeak: [0, 0, 0], counterAt: [g.time - 5, -1, -1] }
  assert.ok(!kinds(m, context(g)).includes('counter'))
  const c = doctrineOrders(m, context(g, { lessons: L1('P11.2') })).find(o => o.kind === 'counter')
  assert.ok(c && c.from === 'holder' && c.to.y >= 9)
})

test('P3.1 / P3.2: screens on all three axes, further forward', () => {
  const g = fresh(), m = memoryIn('start', g)
  g.time = 5
  assert.equal(kinds(m, context(g)).filter(k => k === 'screen').length, 1, 'without the lesson one screen per decision')
  assert.equal(kinds(m, context(g, { lessons: L1('P3.1') })).filter(k => k === 'screen').length, 3)
  assert.equal(screenDepthOf(context(g, { lessons: L1('P3.2') })), DOCTRINE_CONFIG.screenDepth + LESSON_CONFIG_DOCTRINE.warningRows)
  const far = doctrineOrders(m, context(g, { lessons: L1('P3.1', 'P3.2') })).filter(o => o.kind === 'screen')
  const near = doctrineOrders(m, context(g, { lessons: L1('P3.1') })).filter(o => o.kind === 'screen')
  assert.ok(Math.min(...far.map(o => o.to.y)) > Math.min(...near.map(o => o.to.y)))
})

/** Factor of an ordinary order under one lesson at strength 1 vs none. */
function factor(rule: string, g: GameState, c: Omit<OrderCandidate, 'side'>, stage: TempoStage, over: Partial<DoctrineContext> = {}, phase: DoctrineMemory['phase'] = 'engagement') {
  const m = memoryIn(phase, g), cand = { side: 'red' as const, ...c }
  return [lessonOrderFactor(m, context(g, over), cand, g, stage), lessonOrderFactor(m, context(g, { ...over, lessons: L1(rule) }), cand, g, stage)]
}
const force = (id: string, x: number, y: number, troops: number) => ({ id, x, y, troops })

test('P5.1: no new post next to a stronger visible enemy group', () => {
  const g = fresh(), b = g.redBases[0]
  assert.deepEqual(factor('P5.1', g, { type: 'deploy', from: { x: b.x, y: b.y }, to: { x: 4, y: 8 }, count: 6 }, 'routine', { sightings: [force('e', 4, 10, 10)] }), [1, 0])
})

test('P10.2 / P10.1: no packets from the bases; a reserve until contact', () => {
  const g = fresh(), b = g.redBases[0]
  assert.deepEqual(factor('P10.2', g, { type: 'deploy', from: { x: b.x, y: b.y }, to: { x: 4, y: 9 }, count: 4 }, 'routine'), [1, 0])
  for (const base of g.redBases) base.troops = 6
  g.outposts.push(post('red', 'field', 4, 7, 100))
  assert.ok(reserveFloorOf(context(g, { lessons: L1('P10.1') })) > 0)
  assert.deepEqual(factor('P10.1', g, { type: 'deploy', from: { x: b.x, y: b.y }, to: { x: 4, y: 6 }, count: 5 }, 'routine'), [1, 0])
})

test('P7.1 / P7.2: at most two axes; fewer merges', () => {
  const g = fresh(), b = g.redBases[0]
  g.outposts.push(post('red', 'l', 1, 12, 10), post('red', 'c', 4, 12, 10))
  assert.deepEqual(factor('P7.1', g, { type: 'deploy', from: { x: 8, y: 8 }, to: { x: 8, y: 12 }, count: 10 }, 'routine'), [1, 0])
  assert.deepEqual(factor('P7.2', g, { type: 'deploy', from: { x: b.x, y: b.y }, to: { x: 1, y: 12 }, count: 3, merge: true }, 'routine'), [1, 0])
})

test('P8.1 / P8.2: the seen enemy gun first; fire only at seen enemies', () => {
  const g = fresh()
  const gun = { x: 5, y: 18 }
  const [plain, lesson] = factor('P8.1', g, { type: 'artillery', to: { x: 2, y: 12 } }, 'fire', { enemyGun: gun, sightings: [force('e', 2, 12, 10)] })
  assert.deepEqual([plain, lesson], [1, 0])
  assert.deepEqual(factor('P8.1', g, { type: 'artillery', to: gun }, 'fire', { enemyGun: gun }), [1, 1], 'fire at the gun is untouched')
  assert.deepEqual(factor('P8.2', g, { type: 'artillery', to: { x: 3, y: 14 } }, 'fire'), [1, 0])
})

test('P9.1 / P11.1: no frontal attack on cover; no feeding a repelled axis', () => {
  const g = fresh()
  let covered: { x: number; y: number } | undefined
  for (let y = 10; y <= 16 && !covered; y++) for (let x = 0; x < 10 && !covered; x++) if (getDirectDamageTakenMultiplier(g.match.mapId, x, y) <= .85) covered = { x, y }
  assert.ok(covered)
  assert.deepEqual(factor('P9.1', g, { type: 'deploy', from: { x: covered!.x, y: covered!.y - 3 }, to: covered!, count: 12 }, 'routine', { enemies: [force('e', covered!.x, covered!.y, 10)] }), [1, 0])
  const m = memoryIn('engagement', g)
  m.lesson = { ownPeak: [0, 0, 0], repelled: [g.time - 10, -1, -1], enemyPeak: [0, 0, 0], counterAt: [-1, -1, -1] }
  const c = { side: 'red' as const, type: 'deploy' as const, from: { x: 1, y: 6 }, to: { x: 1, y: 11 }, count: 8 }
  assert.equal(lessonOrderFactor(m, context(g), c, g, 'routine'), 1)
  assert.equal(lessonOrderFactor(m, context(g, { lessons: L1('P11.1') }), c, g, 'routine'), 0)
})

test('P6.2 / P9.2: no small raid on a defended gun; pin free groups before the rush', () => {
  const g = fresh(), gun = { x: 5, y: 18 }
  assert.deepEqual(factor('P6.2', g, { type: 'deploy', from: { x: 5, y: 15 }, to: gun, count: 8 }, 'finale', { enemyGun: gun, enemies: [force('g', 5, 17, 8)] }), [1, 0])
  const m = memoryIn('finale', g)
  m.sector = 1
  g.outposts.push(post('red', 'lead', 5, 9, 25), post('red', 'fixer', 1, 7, 15))
  const loose = [force('free', 0, 9, 14)], target = { x: 5, y: 12 }
  const ctx = context(g, { enemyGun: target, enemies: loose, sightings: loose })
  const plain = doctrineOrders(m, ctx).map(o => o.kind), lesson = doctrineOrders(m, { ...ctx, lessons: L1('P9.2') }).map(o => o.kind)
  assert.ok(!lesson.includes('raid'), `no raid while a free group stands (${lesson})`)
  assert.ok(lesson.includes("fix"), `pins first (${lesson} | ${plain})`)
  assert.ok(plain.includes("raid"), `without the lesson the raid goes (${plain})`)
})

test('P12.1: small new posts are ordered out concealed (terrain mode)', () => {
  const stealthy = (log: string[]) => log.filter(l => l.includes(':red:') && l.includes('"posture":"stealth"')).length
  const a = play(battle(4242), { red: applyLessons(createDefenseBotCtx('exam'), L1('P12.1')), blue: createDefenseBotCtx('exam') }, 60)
  const b = play(battle(4242), { red: createDefenseBotCtx('exam'), blue: createDefenseBotCtx('exam') }, 60)
  assert.equal(stealthy(b), 0)
  assert.ok(stealthy(a) > 0, 'the lesson orders small posts out with the stealth posture')
})

// ---- Report items ------------------------------------------------------------------------

test('report items: repeated, new and kept lessons with fact, moment and next behaviour', () => {
  const review = { findings: [finding('P4.1', 'violated-costly', 120), finding('P14.1', 'violated-ok', 300), finding('P8.1', 'complies', 200), finding('P2.1', 'complies', 50), finding('P5.1', 'violated-costly', 10, 'own')] }
  const before: LessonSnapshot = { 'P14.1': .5, 'P8.1': .5 }
  const after = updateLessonStrengths(before, worstMarks(review.findings.filter(f => f.side === 'enemy')))
  const items = aiLessonsForReport(review, before, after)
  assert.deepEqual(items.map(i => [i.rule, i.kind]), [['P14.1', 'repeated'], ['P4.1', 'learned'], ['P8.1', 'kept']], 'kept rules without a prior lesson and player findings are omitted')
  const p41 = items.find(i => i.rule === 'P4.1')!
  assert.equal(p41.seconds, 120); assert.equal(p41.fact, 'факт P4.1'); assert.ok(p41.next.startsWith('В следующем бою'))
  assert.deepEqual([p41.before, p41.after], [0, .5])
  const html = aiLessonsHtml(items)
  assert.match(html, /<h2 class="report-heading">Выводы ИИ-комбата<\/h2>/); assert.match(html, /Повторная ошибка — урок усилен/); assert.match(html, /Сила урока: 0% → 50%\./); assert.match(html, /2:00/)
  assert.equal(aiLessonsHtml([]), '')
  assert.match(aiLessonsAppliedHtml(before), /Учебный комбат учёл уроки:/)
  assert.match(aiLessonsBriefing({ 'P14.1': 1, 'P4.1': .1 }) ?? '', /^Учебный комбат учёл уроки: охрана орудия\.$/)
  assert.equal(aiLessonsBriefing({}), null)
  // The stored memory rebuilds the same items for saved reports.
  const learned = learnFromReview({ ...normalizeLessonMemory({}), strengths: before }, { id: 'rep', at: 1, review, before })
  assert.deepEqual(aiLessonsFromMemory(learned.memory, 'rep')!.map(i => [i.rule, i.kind, i.after]), items.map(i => [i.rule, i.kind, i.after]))
})

test('P5.3 / P13.2: posts stay on their works; new posts keep a command link (field rules)', () => {
  const g = initGameState('blue', { match: { ...createMatchConfig('flat-v1', 'blue', 4242), battleLimits: 1, fieldRules: 'entrench-links' } })
  g.time = 100; g.outposts = []; g.columns = []
  assert.ok(g.fieldWorks, 'field works exist in this mode')
  g.outposts.push(post('red', 'dug', 4, 7, 10))
  g.fieldWorks!.cells.push({ col: 4, row: 7, side: 'red', value: 60 })
  assert.deepEqual(factor('P5.3', g, { type: 'deploy', from: { x: 4, y: 7 }, to: { x: 4, y: 9 }, count: 10 }, 'routine'), [1, 0])
  const b = g.redBases[0]
  assert.deepEqual(factor('P13.2', g, { type: 'deploy', from: { x: b.x, y: b.y }, to: { x: 9, y: 13 }, count: 12 }, 'routine'), [1, 0])
})

test('P6.1 respects MatchConfig.forces: bases of a 50-troop battle are not drained at their starting strength', () => {
  const g = initGameState('blue', { match: { ...createMatchConfig('flat-v1', 'blue', 4242), battleLimits: 1, forces: { revision: 1, baseTroops: 50, reserve: 300 } } })
  g.time = 100; g.outposts = []; g.columns = []
  assert.equal(g.redBases[0].troops, 50)
  const m = memoryIn('engagement', g)
  assert.ok(!kinds(m, context(g, { lessons: L1('P6.1') })).includes('drain'))
  g.redBases[0].troops = 80
  const d = doctrineOrders(m, context(g, { lessons: L1('P6.1') })).find(o => o.kind === 'drain')
  assert.ok(d && d.count === 80 - LESSON_CONFIG_DOCTRINE.drainKeep * 2)
})
