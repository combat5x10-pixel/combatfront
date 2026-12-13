import test from 'node:test'
import assert from 'node:assert/strict'
import { applyDoctrineTuning } from '../shared/commander-settings.mjs'
import { DEFAULT_DECISION_MS } from '../shared/operations.mjs'
import { enemyDefaults } from '../src/core/enemy-ai'
import type { Projectile } from '../src/core/mechanics/mechanic1/game-types'
import { canSideObserveCell } from '../src/core/mechanics/mechanic1/update'
import { ACADEMY_RULES, acceptVerification, emptyAcademy, operationalAcademy, proposeLesson, type TrialMetric, type Verification } from '../src/game/academy/domain'
import { lessonPatch } from '../src/game/academy/training'
import { tickBattalion } from '../src/game/brigade/battalion-ai'
import { emptyBriefing } from '../src/game/brigade/briefing'
import { createBrigade } from '../src/game/brigade/model'

test('a published friendly lesson changes actual brigade deployment after reload and preserves exposed-gun escape and explicit doctrine', () => {
  const briefing = emptyBriefing(), state = emptyAcademy()
  const baseline = applyDoctrineTuning(enemyDefaults('basic'), { decisionMs: DEFAULT_DECISION_MS, ...briefing.group })
  const lesson = proposeLesson(state, {
    id: 'friendly-cover', kind: 'flank', summary: 'Проверенное прикрытие фланга и орудия',
    source: { type: 'exercise', id: 'friendly-verification', commander: 'friendly:4' }, evidenceIds: ['completed-trial'], at: 1,
  })
  const candidate = operationalAcademy(state)
  // A completed verifier receipt is the boundary of this execution test. The
  // frozen trials and independent holdout acceptance have their own engine tests.
  const metric = (score: number, scenarios: number): TrialMetric => ({ score, scenarios, losses: 2, gunHp: 9, actions: 20, errors: 0, won: 0, defeats: 0, gunLost: 0 })
  const verification: Verification = {
    defenseRules: 2,
    rulesVersion: ACADEMY_RULES, suiteVersion: 2, metricVersion: 2, pairs: 20,
    training: { before: metric(50, 12), after: metric(60, 12) }, holdout: { before: metric(50, 8), after: metric(60, 8) },
    comparableLosses: { training: { pairs: 12, before: 2, after: 2 }, holdout: { pairs: 8, before: 2, after: 2 } },
    improvement: 20, accepted: true, reason: 'Completed verifier receipt fixture', durationMs: 1,
    seeds: Array.from({ length: 20 }, (_, i) => 1000 + i * 97),
  }
  const patch = lessonPatch('flank', baseline)
  acceptVerification(state, { id: 'friendly-trial', commander: 'friendly:4', difficulty: 'basic', lessonId: lesson.id, state: 'running', at: 1, leaseUntil: 100 }, baseline, patch, verification, 2)
  const published = operationalAcademy(JSON.parse(JSON.stringify(state)))
  assert.equal(published.profiles['friendly:4'].basic?.version, 1, 'the first accepted version must survive persistence')
  assert.equal(published.profiles['enemy:4'].basic, undefined, 'sharing a candidate does not install it for another identity')

  const exercise = (academy: typeof published, explicitFlank?: number) => {
    const profile = { ...emptyBriefing(), academy }
    if (explicitFlank !== undefined) profile.group.flankDefense = explicitFlank
    const brigade = createBrigade({ count: 9, seed: 68, difficulty: 'basic', officers: 'ai', briefings: { blue: profile } })
    const sector = brigade.sectors[4], game = sector.game, gun = game.blueArt
    game.time = .8
    const deployment = tickBattalion(brigade, 4, 'blue')
    const tuning = (sector as any).bots.blue.tuning
    const shell: Projectile = { id: 'visible-incoming', side: 'red', x: gun.x, y: gun.y - 1, tx: gun.x, ty: gun.y, targetType: 'artillery', arrived: false, damage: 3 }
    game.projectiles.push(shell)
    assert.ok(canSideObserveCell(game, 'blue', shell.x, shell.y))
    game.time = .85; tickBattalion(brigade, 4, 'blue')
    shell.y += .1; game.time = .9; tickBattalion(brigade, 4, 'blue')
    game.time = 1.6
    assert.equal(tickBattalion(brigade, 4, 'blue')[0]?.type, 'art_move', 'the friendly commander must execute safety movement before damage')
    assert.equal(gun.hp, 9)
    return { deployment, tuning }
  }
  const unverified = exercise(candidate), learned = exercise(published), overridden = exercise(published, 0)
  assert.equal(unverified.tuning.flankDefense, baseline.flankDefense)
  assert.equal(learned.tuning.flankDefense, patch.flankDefense)
  assert.equal(learned.tuning.rearDefense, patch.rearDefense)
  assert.notDeepEqual(learned.deployment, unverified.deployment, 'the accepted version must change actual orders, not only the Academy display')
  assert.equal(learned.tuning.reservePercent, briefing.group.reservePercent)
  assert.equal(learned.tuning.decisionMs, DEFAULT_DECISION_MS)
  assert.equal(overridden.tuning.flankDefense, 0, 'an explicit changed doctrine invalidates the old baseline instead of being overwritten by learning')
  assert.equal(overridden.tuning.rearDefense, baseline.rearDefense)
})
