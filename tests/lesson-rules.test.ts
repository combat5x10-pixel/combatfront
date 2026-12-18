import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { LESSON_RULE_IDS, type LessonSnapshot } from '../shared/ai-lessons.mjs'
import { createBotCtx, createDefenseBotCtx, updateBot, type BotCtx } from '../src/core/mechanics/mechanic1/bot'
import { applyLessons, LESSON_RULES } from '../src/core/mechanics/mechanic1/lessons'
import { LESSON_HARD_THRESHOLD, createDoctrineMemory, doctrineKeep, doctrineOrders, guardKeep, guardPolicy, lessonActive, lessonHard, lessonOrderFactor, softLessons, strikeEstimate, validAiIntent, type DoctrineContext, type DoctrineId, type DoctrineMemory } from '../src/core/mechanics/mechanic1/doctrine'
import { hardViolations, lessonEmergency, lessonGate, postThreats, updateExceptionOutcomes } from '../src/core/mechanics/mechanic1/lesson-rules'
import { estimateGunStrike, captureSeconds } from '../src/core/mechanics/mechanic1/finale'
import { canSideObserveCell } from '../src/core/mechanics/mechanic1/update'
import { experimental, reportedTroops } from '../src/core/mechanics/mechanic1/terrain-experiment'
import { createMatchConfig } from '../src/core/match'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { updateGameState } from '../src/core/mechanics/mechanic1/update'
import { aiExceptionsForReport } from '../src/game/doctrine/lessons'
import { aiExceptionsHtml } from '../src/ui/aiLessons'
import type { GameState, Outpost } from '../src/core/mechanics/mechanic1/game-types'
import type { OrderCandidate } from '../src/core/mechanics/mechanic1/tempo'
import type { Side } from '../src/core/types'

// lessonRules:2 (owner decision of 18 December 2026): learned lessons are hard
// constraints on every order; the only exception is an emergency at the own gun.

const battle = (seed = 4242, map: 'flat-v1' | 'valley-v1' = 'flat-v1') => initGameState('blue', { match: { ...createMatchConfig(map, 'blue', seed), battleLimits: 1 } })
const post = (side: Side, id: string, x: number, y: number, troops: number, ready = true): Outpost => ({ id, side, x, y, troops, level: 1, range: 1, size: 1, ready, buildTimer: 0, buildDuration: 0, connected: true, withdrawalLocked: false } as Outpost)
const force = (id: string, x: number, y: number, troops: number) => ({ id, x, y, troops })
const cheb = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))
const fresh = () => { const g = battle(); g.time = 100; g.outposts = []; g.columns = []; for (const b of g.redBases) b.troops = 30; return g }
const L = (s: number, ...rules: string[]) => Object.fromEntries(rules.map(r => [r, s])) as LessonSnapshot
const v2 = (g: GameState, lessons: LessonSnapshot, over: Partial<DoctrineContext> = {}): DoctrineContext =>
  ({ state: g, side: 'red', difficulty: 'exam', enemies: [], sightings: [], race: false, reservesLeft: 300, lessons, lessonRules: 2, lessonHard: LESSON_HARD_THRESHOLD, ...over })
const memoryIn = (phase: DoctrineMemory['phase'], id: DoctrineId = 'active-defense') => { const m = createDoctrineMemory(id, 'red', 0); m.phase = phase; return m }
const deploy = (from: { x: number; y: number }, to: { x: number; y: number }, count: number, merge = false): OrderCandidate => ({ type: 'deploy', side: 'red', from, to, count, merge })
const seen = (...list: ReturnType<typeof force>[]) => ({ sightings: list, enemies: list })

// ---- Strength semantics -------------------------------------------------------------

test('strength: every lesson acts (no dice); from the recorded threshold 0.5 it is hard, below it soft', () => {
  const g = fresh()
  for (let seed = 1; seed < 40; seed++) assert.equal(lessonActive({ state: battle(seed), side: 'red', lessons: { 'P4.1': .1 }, lessonRules: 2 }, 'P4.1'), true)
  assert.equal(lessonHard(v2(g, { 'P5.1': .5 }), 'P5.1'), true)
  assert.equal(lessonHard(v2(g, { 'P5.1': .49 }), 'P5.1'), false)
  assert.equal(lessonHard({ ...v2(g, { 'P5.1': 1 }), lessonRules: 1 }, 'P5.1'), false, 'lessonRules:1 has no hard lessons')
  assert.deepEqual(softLessons(v2(g, { 'P5.1': .25, 'P4.1': .75 })), { 'P5.1': .25 })
  // A soft lesson only scales the value of a breaking routine order; a hard one is the gate's.
  const b = g.redBases[0], c = deploy({ x: b.x, y: b.y }, { x: 4, y: 8 }, 6)
  const m = memoryIn('engagement'), ctx = v2(g, L(.25, 'P5.1'), seen(force('e', 4, 10, 10)))
  assert.equal(lessonOrderFactor(m, ctx, c, g, 'routine'), .75)
  assert.deepEqual(hardViolations(m, ctx, c), [])
  // New controllers record the rules and the threshold; a restored controller keeps them.
  const bot = applyLessons(createDefenseBotCtx('exam'), { 'P5.1': .5 })
  assert.equal(bot.lessonRules, LESSON_RULES)
  assert.equal(bot.lessonHard, LESSON_HARD_THRESHOLD)
  const restored = createBotCtx('exam', JSON.parse(JSON.stringify({ ...bot, lessonHard: .7 })))
  assert.deepEqual([restored.lessonRules, restored.lessonHard, restored.lessons], [2, .7, { 'P5.1': .5 }])
})

// ---- П5.1 ------------------------------------------------------------------------------

test('P5.1 hard: no new post within 3 cells of a visible group — a deeper cell, a ready post or the group itself', () => {
  const g = fresh(), b = g.redBases[0], m = memoryIn('engagement'), enemy = force('e', 4, 10, 10)
  const c = deploy({ x: b.x, y: b.y }, { x: 4, y: 8 }, 6), ctx = v2(g, L(1, 'P5.1'), seen(enemy))
  const deeper = lessonGate(m, ctx, c, 'threat')
  assert.deepEqual(deeper.rules, ['P5.1'])
  assert.ok(deeper.allow && deeper.to && cheb(deeper.to, enemy) > 3, `repaired out of reach (${JSON.stringify(deeper.to)})`)
  // A ready own post next to the target takes the troops instead (no new post).
  g.outposts.push(post('red', 'ready', 5, 8, 12))
  const merged = lessonGate(m, ctx, c, 'routine')
  assert.deepEqual(merged.to, { x: 5, y: 8 })
  // A strong group next to the enemy attacks the enemy cell itself (contact deploys it at once).
  g.outposts = []
  const attack = lessonGate(m, ctx, deploy({ x: b.x, y: b.y }, { x: 4, y: 9 }, 20), 'threat')
  assert.deepEqual(attack.to, { x: 4, y: 10 })
  // Enemy bases are not field groups (as in the detector); a merge is not a new post.
  assert.equal(postThreats(v2(g, L(1, 'P5.1'), seen(force('base', g.blueBases[0].x, g.blueBases[0].y, 30))), { x: g.blueBases[0].x, y: g.blueBases[0].y - 2 }).length, 0)
  assert.deepEqual(hardViolations(m, ctx, { ...c, merge: true }), [])
  // Striking a remnant on the cell next to a group is still a new post next to that group.
  const remnant = v2(g, L(1, 'P5.1'), seen(enemy, force('rest', 4, 8, 1)))
  assert.deepEqual(hardViolations(m, remnant, c), ['P5.1'])
  // No compliant alternative: vetoed.
  const boxed = v2(g, L(1, 'P5.1'), seen(...Array.from({ length: 10 }, (_, x) => force(`w${x}`, x, 5, 10))))
  assert.equal(lessonGate(m, boxed, deploy({ x: b.x, y: b.y }, { x: 4, y: 6 }, 6), 'routine').allow, false)
})

// ---- П4.1 ------------------------------------------------------------------------------

test('P4.1 hard: a new post that would be the third isolated one takes a cell in a neighbour\'s fire range', () => {
  const g = fresh(), b = g.redBases[0], m = memoryIn('engagement')
  g.outposts.push(post('red', 'l', 0, 7, 5), post('red', 'r', 9, 7, 5))
  const ctx = v2(g, L(1, 'P4.1')), c = deploy({ x: b.x, y: b.y }, { x: 4, y: 7 }, 5)
  const v = lessonGate(m, ctx, c, 'doctrine')
  assert.deepEqual(v.rules, ['P4.1'])
  assert.ok(v.allow && v.to)
  assert.ok(g.outposts.some(p => cheb(p, v.to!) <= 1.05), `the new post stands next to a neighbour (${JSON.stringify(v.to)})`)
  assert.deepEqual(hardViolations(m, ctx, { ...c, to: v.to! }), [])
  // Two isolated posts are fine; a covered one is fine.
  g.outposts.pop()
  assert.deepEqual(hardViolations(m, ctx, c), [])
})

// ---- П6.2 ------------------------------------------------------------------------------

test('P6.2 estimate: capture time by tier, rescuers break a slow capture, no fixed minimum', () => {
  assert.deepEqual([5, 25, 60, 80].map(n => Math.round(captureSeconds(n, 9) * 100) / 100), [27, 15, 11.25, 9], 'capture 27/15/11/9 s by tier at 9 hp')
  const gun = { x: 5, y: 18 }, launch = (count: number) => ({ from: { x: 5, y: 15 }, count })
  const weak = estimateGunStrike({ gun, launch: launch(8), joining: [], defenders: 0, rescuers: [] })
  assert.ok(weak.wins, 'a weak group wins an unguarded race')
  assert.equal(Math.round(weak.finish * 10) / 10, 29.8)
  const rescued = estimateGunStrike({ gun, launch: launch(8), joining: [], defenders: 0, rescuers: [{ troops: 15, eta: 1 }] })
  assert.ok(!rescued.wins && rescued.failAt === 1)
  assert.ok(estimateGunStrike({ gun, launch: launch(60), joining: [], defenders: 0, rescuers: [{ troops: 15, eta: 1 }] }).wins, 'a strong group outlasts a small rescue')
  assert.ok(!estimateGunStrike({ gun, launch: launch(8), joining: [], defenders: 20, rescuers: [] }).wins, 'defenders at the gun')
  assert.ok(estimateGunStrike({ gun, launch: launch(8), joining: [{ troops: 30, eta: 0 }], defenders: 0, rescuers: [{ troops: 15, eta: 1 }] }).wins, 'a second wave joining a capture')
})

test('P6.2 hard: a launch the estimate says will fail is not given — it gathers short of the gun; a winning weak launch goes', () => {
  const g = fresh(), m = memoryIn('finale'), gun = { x: 5, y: 18 }, from = { x: 5, y: 15 }
  g.outposts.push(post('red', 'lead', 5, 15, 8))
  const free = v2(g, L(1, 'P6.2'), { enemyGun: gun })
  assert.ok(strikeEstimate(free, from, 8)?.wins)
  assert.deepEqual(lessonGate(m, free, deploy(from, gun, 8), 'finale').rules, [], 'weak but winning: allowed')
  const rescuer = force('r', 3, 17, 15), held = v2(g, L(1, 'P6.2'), { enemyGun: gun, ...seen(rescuer) })
  const v = lessonGate(m, held, deploy(from, gun, 8), 'finale')
  assert.deepEqual(v.rules, ['P6.2'])
  assert.ok(!v.to || cheb(v.to, gun) >= 3, 'repaired to a gathering cell out of the gun\'s reach')
  // A pinned rescuer does not count: an own group stands in contact with it.
  g.outposts.push(post('red', 'pin', 2, 16, 10))
  assert.deepEqual(hardViolations(m, held, deploy(from, gun, 8)), [])
  // The plan: with the lesson the lead raids only when the estimate wins; otherwise it pins or gathers.
  g.outposts = [post('red', 'lead', 5, 14, 12), post('red', 'friend', 4, 12, 15)]
  m.sector = 1
  assert.ok(doctrineOrders(m, free).some(o => o.kind === 'raid'), 'a winning race is run at once (no minimum of 20–50)')
  const plan = doctrineOrders(m, held).map(o => o.kind)
  assert.ok(!plan.includes('raid') && plan.includes('follow'), `no raid into a known rescue; a second group joins the lead (${plan})`)
})

// ---- П14.1 -----------------------------------------------------------------------------

test('P14.1: the guard policy follows the lesson and the doctrine; a hard lesson makes the guard inviolable', () => {
  const g = fresh(), gun = g.redArt
  const guardCell = { x: gun.x === 0 ? 1 : gun.x - 1, y: 1 }
  g.outposts.push(post('red', 'guard', guardCell.x, guardCell.y, 14))
  const policy = (s: number, id: DoctrineId) => guardPolicy(memoryIn('engagement', id), v2(g, L(s, 'P14.1')))
  assert.equal(policy(1, 'offensive'), 'inviolable')
  assert.equal(policy(.3, 'defense-in-depth'), 'inviolable')
  assert.equal(policy(.3, 'offensive'), 'flexible')
  assert.equal(guardPolicy(memoryIn('engagement'), v2(g, {})), undefined, 'no lesson: the doctrine as before')
  // Flexible: an offensive commander may take the guard into the finale strike.
  assert.equal(guardKeep(memoryIn('finale', 'offensive'), v2(g, L(.3, 'P14.1'))), undefined)
  // Inviolable: kept by every branch (sourceKeep) even without replacements.
  const m = memoryIn('finale'), ctx = v2(g, L(1, 'P14.1'), { reservesLeft: 0 })
  assert.equal(doctrineKeep(m, ctx).get('guard'), 8)
  assert.deepEqual(hardViolations(m, ctx, deploy(guardCell, { x: 5, y: 10 }, 14)), ['P14.1'])
  assert.equal(lessonGate(m, ctx, deploy(guardCell, { x: 5, y: 10 }, 14), 'rescue').allow, false)
  assert.deepEqual(hardViolations(m, ctx, deploy(guardCell, { x: 5, y: 10 }, 6)), [], 'troops above the guard may go')
  // No guard and empty bases: troops are taken from a field group elsewhere.
  g.outposts = [post('red', 'field', 4, 6, 30)]
  for (const b of g.redBases) b.troops = 0
  const order = doctrineOrders(m, ctx).find(o => o.kind === 'guard')
  assert.ok(order && order.from === 'field' && cheb(order.to, gun) <= 2, `guard from the field (${JSON.stringify(order)})`)
})

// ---- Emergency exception -------------------------------------------------------------

test('exception: only an emergency at the own gun lets an order break a lesson, and it is recorded', () => {
  const g = fresh(), gun = g.redArt, m = memoryIn('engagement'), b = g.redBases[0]
  const at = { x: gun.x, y: gun.y + 1 }
  // 30 troops next to an undamaged gun capture it in 15 s: an emergency.
  const raid = force('raid', at.x, at.y, 30), ctx = v2(g, L(1, 'P5.1'), seen(raid))
  assert.equal(lessonEmergency(ctx)?.situation, 'gun-capture')
  const rescue = deploy({ x: b.x, y: b.y }, { x: Math.min(9, at.x + 1), y: at.y + 1 }, 20)
  const v = lessonGate(m, ctx, rescue, 'rescue')
  assert.ok(v.allow && v.exception && !v.to, 'the rescue goes as ordered')
  v.commit!()
  v.commit!()
  assert.equal(m.intent.exceptions?.length, 1, 'recorded once')
  assert.deepEqual([m.intent.exceptions![0].rule, m.intent.exceptions![0].situation], ['P5.1', 'gun-capture'])
  assert.ok(validAiIntent(m.intent))
  // The same order elsewhere does not serve the emergency: no exception.
  assert.equal(lessonGate(m, ctx, deploy({ x: b.x, y: b.y }, { x: 9, y: 9 }, 6), 'routine').exception, undefined)
  // A small raid (27 s to capture) is not an emergency: the lesson holds.
  const small = v2(g, L(1, 'P5.1'), seen(force('few', at.x, at.y, 6)))
  assert.equal(lessonEmergency(small), undefined)
  assert.ok(!lessonGate(m, small, rescue, 'rescue').exception)
  // Outcome after 20 s; report items and the block of «Выводы ИИ-комбата».
  g.time += 25
  updateExceptionOutcomes(m, ctx)
  assert.equal(m.intent.exceptions![0].outcome, 'held')
  const items = aiExceptionsForReport(m.intent)
  assert.equal(items.length, 1)
  assert.equal(items[0].outcome, 'held')
  assert.match(aiExceptionsHtml(items), /Исключения из уроков/)
  assert.equal(validAiIntent({ ...m.intent, exceptions: [{ t: 1, rule: 'X', situation: 'gun-capture', cells: [] }] }), false)
  assert.equal(validAiIntent({ ...m.intent, exceptions: [{ t: 1, rule: 'P5.1', situation: 'whatever', cells: [] }] }), false)
})

// ---- Whole battles -------------------------------------------------------------------

function occupied(g: GameState, side: Side): Set<string> {
  const cells = new Set<string>()
  for (const b of side === 'red' ? g.redBases : g.blueBases) cells.add(`${b.x},${b.y}`)
  for (const p of g.outposts) if (p.side === side && p.troops > 0) cells.add(`${p.x},${p.y}`)
  for (const c of g.columns) if (c.side === side && !c.arrived) cells.add(`${c.tx},${c.ty}`)
  return cells
}

test('whole battle: hard P5.1 and P14.1 are never broken outside a recorded emergency', () => {
  let checked = 0, guarded = 0
  for (const [map, seed] of [['flat-v1', 4242], ['valley-v1', 101]] as const) {
    const g = battle(seed, map)
    const bots: Record<Side, BotCtx> = { red: applyLessons(createDefenseBotCtx('exam'), L(1, 'P5.1', 'P14.1')), blue: createDefenseBotCtx('exam') }
    for (let i = 0; i < 360 / .05 && g.phase === 'playing'; i++) {
      updateGameState(g, .05)
      for (const side of ['blue', 'red'] as const) {
        if (g.phase !== 'playing') break
        const own = occupied(g, 'red'), gun = g.redArt
        const field = [...g.outposts.filter(p => p.side === 'blue' && p.troops > 0), ...g.columns.filter(c => c.side === 'blue' && !c.arrived && c.troops > 0)]
        // What the commander knows: its own reports in the field-works modes (concealed
        // small groups stay unknown), plain sight otherwise.
        const visible = experimental(g) ? reportedTroops(g, 'red') : field.filter(p => canSideObserveCell(g, 'red', p.x, p.y))
        const guard = g.outposts.filter(p => p.side === 'red' && p.troops >= 3 && gun.hp > 0 && cheb(p, gun) <= 2).sort((a, b) => cheb(a, gun) - cheb(b, gun) || b.troops - a.troops || a.id.localeCompare(b.id))[0]
        const keep = guard ? Math.min(guard.troops, 8) : 0
        const actions = updateBot(g, bots[side], { side })
        if (side !== 'red') continue
        const excepted = (rule: string) => (bots.red.doctrine?.intent.exceptions ?? []).some(e => e.rule === rule && Math.abs(e.t - Math.round(g.time * 10) / 10) < .11)
        for (const a of actions) {
          if (a.type !== 'deploy') continue
          const p = a.payload as { fromX: number; fromY: number; toX: number; toY: number }
          const to = { x: p.toX, y: p.toY }
          const onEnemy = visible.some(e => Math.round(e.x) === to.x && Math.round(e.y) === to.y)
          if (!own.has(`${to.x},${to.y}`) && !onEnemy) {
            checked++
            const threat = visible.find(e => e.troops >= 3 && cheb(e, to) <= 3)
            assert.ok(!threat || excepted('P5.1'), `${map} ${g.time.toFixed(2)}: new post ${to.x},${to.y} next to a visible group at ${threat?.x},${threat?.y}`)
          }
          if (guard && p.fromX === guard.x && p.fromY === guard.y) {
            guarded++
            const left = g.outposts.find(o => o.id === guard.id)?.troops ?? 0
            assert.ok(left >= keep - 1e-6 || excepted('P14.1'), `${map} ${g.time.toFixed(2)}: the guard left ${left} of ${keep}`)
          }
        }
      }
    }
  }
  assert.ok(checked > 10, `new posts checked: ${checked} (guard orders: ${guarded})`)
})

// ---- Old controllers --------------------------------------------------------------------

test('lessonRules:1 controllers (saved battles, checkpoints) play exactly as before 18 December', () => {
  // Fingerprints of 240 s of the 17 December controller (lessons .6/1), taken before lessonRules:2.
  const expected: Record<string, string> = { 'flat-v1:4242': '9793309291d55555', 'valley-v1:101': '10bf2e9144ab439b' }
  for (const [map, seed] of [['flat-v1', 4242], ['valley-v1', 101]] as const) {
    const g = battle(seed, map)
    const v1 = { ...createDefenseBotCtx('exam'), lessonRules: 1, lessons: Object.fromEntries(LESSON_RULE_IDS.map((r, i) => [r, i % 3 ? .6 : 1])) }
    const bots: Record<Side, BotCtx> = { red: createBotCtx('exam', JSON.parse(JSON.stringify(v1))), blue: createDefenseBotCtx('exam') }
    assert.equal(bots.red.lessonRules, 1)
    const h = createHash('sha256')
    for (let i = 0; i < 240 / .05 && g.phase === 'playing'; i++) { updateGameState(g, .05); for (const side of ['blue', 'red'] as const) for (const a of updateBot(g, bots[side], { side })) h.update(`${g.tick}:${side}:${JSON.stringify(a)}`) }
    assert.equal(h.digest('hex').slice(0, 16), expected[`${map}:${seed}`])
  }
})

test('lessonRules:2 determinism: the recorded controller replays identically; no lessons = the doctrine controller', () => {
  const run = (red: BotCtx, seconds = 120) => {
    const g = battle(77), log: string[] = [], bots: Record<Side, BotCtx> = { red, blue: createDefenseBotCtx('exam') }
    for (let i = 0; i < seconds / .05 && g.phase === 'playing'; i++) { updateGameState(g, .05); for (const side of ['blue', 'red'] as const) for (const a of updateBot(g, bots[side], { side })) log.push(`${g.tick}:${side}:${JSON.stringify(a)}`) }
    return log
  }
  const lessons = Object.fromEntries(LESSON_RULE_IDS.map((r, i) => [r, i % 2 ? .3 : .8]))
  const a = run(applyLessons(createDefenseBotCtx('exam'), lessons))
  const b = run(createBotCtx('exam', JSON.parse(JSON.stringify(applyLessons(createDefenseBotCtx('exam'), lessons)))))
  assert.deepEqual(a, b)
  assert.deepEqual(run(applyLessons(createDefenseBotCtx('exam'), {})), run(createDefenseBotCtx('exam')))
})
