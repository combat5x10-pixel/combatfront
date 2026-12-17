import test from 'node:test'
import assert from 'node:assert/strict'
import { createBotCtx, createDefenseBotCtx, updateBot, ENDGAME_RULES, type BotCtx } from '../src/core/mechanics/mechanic1/bot'
import { createMatchConfig } from '../src/core/match'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { updateGameState } from '../src/core/mechanics/mechanic1/update'
import { reinforcementRemaining } from '../src/core/mechanics/mechanic1/battle-limits'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'
import type { Side } from '../src/core/types'

const post = (side: Side, id: string, x: number, y: number, troops: number): Outpost => ({ id, side, x, y, troops, level: 1, range: 1, size: 1, ready: true, buildTimer: 0, buildDuration: 0, connected: true, withdrawalLocked: false } as Outpost)

/** ravines-v1 seed 101 in «Окопы+связь+РЭБ» stalled here: no bases, no
 * replacements, a 5-troop post deep in enemy ground whose rear search picked
 * the very cell it stood on, so it never moved again. */
function remnants() {
  const g = initGameState('blue', { match: { ...createMatchConfig('ravines-v1', 'blue', 101), battleLimits: 1, fieldRules: 'entrench-links' } })
  reinforcementRemaining(g, 'blue')
  g.battleBudget!.used.blue = 1e6; g.battleBudget!.used.red = 1e6
  for (const b of [...g.blueBases, ...g.redBases]) b.troops = 0
  g.outposts = [post('blue', 'blue:last', 0, 3, 5), post('red', 'red:last', 9, 16, 1)]
  g.columns = []
  g.redArt.x = 9; g.redArt.y = 0
  g.time = 600
  return g
}
function run(bot: BotCtx, seconds: number) {
  const g = remnants(), idle = createBotCtx('exam', { defenseRules: 2, finaleRules: 1, tempoRules: 1 })
  const orders: string[] = []
  for (let i = 0; i < seconds / .05 && g.phase === 'playing'; i++) {
    updateGameState(g, .05)
    for (const a of updateBot(g, bot, { side: 'blue' })) orders.push(JSON.stringify(a.payload))
    updateBot(g, idle, { side: 'red' })
  }
  return { g, orders }
}

test('endgameRules:1 — new training controllers carry it; saved controllers keep their own revision', () => {
  assert.equal(createDefenseBotCtx('exam').endgameRules, ENDGAME_RULES)
  assert.equal(createBotCtx('exam', JSON.parse(JSON.stringify(createDefenseBotCtx('exam')))).endgameRules, ENDGAME_RULES)
  assert.equal(createBotCtx('exam', { defenseRules: 2, finaleRules: 1, tempoRules: 1, doctrineRules: 1 }).endgameRules, undefined)
  const saved = createBotCtx('exam', { endgameRules: 1, endgameRecovery: { signature: 's', positions: '[]', lastProgressAt: 1, attempts: 0, acceptedOrders: 0, lastGun: { x: 'bad' } } })
  assert.equal(saved.endgameRecovery?.lastGun, undefined, 'a malformed gun report is dropped')
})

test('remnants without bases or replacements hunt the enemy gun instead of standing still', () => {
  const old = run(createBotCtx('exam', { defenseRules: 2, finaleRules: 1, tempoRules: 1, doctrineRules: 1 }), 90)
  assert.equal(old.orders.length, 0, 'the old controller stalls (kept unchanged for saved battles)')
  const hunt = run(createBotCtx('exam', { defenseRules: 2, finaleRules: 1, tempoRules: 1, doctrineRules: 1, endgameRules: 1 }), 90)
  assert.ok(hunt.orders.length > 0, 'the remnant moves')
  assert.ok(hunt.g.phase !== 'playing' || hunt.g.outposts.concat(hunt.g.columns as never).some(p => p.side === 'blue' && (p.x !== 0 || p.y !== 3)), 'it left the stalled cell')
})
