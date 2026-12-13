import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import { createBotCtx, updateBot } from '../src/core/mechanics/mechanic1/bot'
import {enemyDefaults,enemyDecisionSeconds} from '../src/core/enemy-ai'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'

const position = (id: string, side: 'blue' | 'red', x: number, y: number): Outpost => ({
  id, side, x, y, troops: 60, level: 3, range: 3, size: 3, ready: true,
  buildTimer: 0, buildDuration: 0, connected: true, withdrawalLocked: false,
})

for (const mapId of ['flat-v1', 'valley-v1', 'ravines-v1', 'mining-v1', 'floodplain-v1'] as const) {
  for (const difficulty of ['adaptive', 'exam'] as const) {
    test(`${mapId}/${difficulty}: opening uses configured fast decisions, never a burst`, () => {
      const state = mechanic1.init('blue', { match: createMatchConfig(mapId, 'blue', 731) })
      const bot = createBotCtx(difficulty)
      const times: number[] = []
      for (let tick = 1; tick <= 200; tick++) {
        mechanic1.update(state, .05)
        const orders = updateBot(state, bot)
        assert.ok(orders.length <= 1, `multiple commands at ${state.time}`)
        if (orders.length) times.push(state.time)
      }
      const cadence=enemyDecisionSeconds(enemyDefaults(difficulty))
      assert.ok(Math.abs(times[0]-cadence)<1e-8)
      assert.ok(times.filter(t=>t<=5+1e-8).length>=3)
      for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= cadence - 1e-8)
      if (difficulty === 'exam') console.log(JSON.stringify({ mapId, commandSeconds: times.map(t => +t.toFixed(2)) }))
    })
  }
}

// Isolate the shared-clock/aim contract at an explicitly selected 2.5-second pace.
const paced=(restored?:unknown)=>{const bot=createBotCtx('exam',restored);bot.tuning={...enemyDefaults('exam'),decisionMs:2500,flankDefense:0,rearDefense:0};return bot}

test('deployment, artillery fire and gun movement consume the same command clock', () => {
  const state = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
  const bot = paced()
  state.time = 1.5
  assert.deepEqual(updateBot(state, bot), [])
  state.time = 2.5
  assert.equal(updateBot(state, bot)[0]?.type, 'deploy')
  state.outposts.push(position('observer', 'red', 4, 10), position('target', 'blue', 5, 10))
  state.time = 3.3
  assert.deepEqual(updateBot(state, bot), [])
  state.time = 4.95
  assert.deepEqual(updateBot(state, bot), [])
  state.time = 5
  assert.equal(updateBot(state, bot)[0]?.type, 'artillery')
  state.redArt.hp -= 3
  state.time = 5.05
  assert.deepEqual(updateBot(state, bot), [])
  state.time = 7.45
  assert.deepEqual(updateBot(state, bot), [])
  state.time = 7.5
  assert.equal(updateBot(state, bot)[0]?.type, 'art_move')
  assert.deepEqual(updateBot(state, bot), [])
})

for (const targetType of ['infantry', 'artillery'] as const) {
  test(`new ${targetType} target gets no same-tick shot; aim timing survives restore`, () => {
    const state = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
    for (const base of state.redBases) base.troops = 0
    state.outposts.push(position('observer', 'red', 4, 10))
    const bot = paced()
    state.time = 1.5
    updateBot(state, bot)
    if (targetType === 'infantry') state.outposts.push(position('target', 'blue', 5, 10))
    else { state.blueArt.x = 5; state.blueArt.y = 10 }
    state.time = 2.45
    assert.deepEqual(updateBot(state, bot), [])
    state.time = 2.5
    assert.equal(updateBot(state, bot).some(order => order.type === 'artillery'), false)
    assert.equal(state.projectiles.length, 0)
    const restored = structuredClone(state)
    const restoredBot = paced(JSON.parse(JSON.stringify(bot)))
    state.time = restored.time = 5
    const orders = updateBot(state, bot)
    assert.equal(orders[0]?.type, 'artillery')
    assert.deepEqual(updateBot(restored, restoredBot), orders)
    assert.deepEqual(restored, state)
  })
}

test('losing sight clears acquisition; a reappearing target cannot get an instant shot', () => {
  const state = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
  for (const base of state.redBases) base.troops = 0
  state.outposts.push(position('observer', 'red', 4, 10))
  const target = position('target', 'blue', 5, 10)
  const bot = paced()
  state.time = 1.5
  updateBot(state, bot)
  state.outposts.push(target)
  state.time = 2.5
  updateBot(state, bot)
  state.outposts = state.outposts.filter(p => p !== target)
  state.time = 4
  updateBot(state, bot)
  assert.equal(bot.artillery.targets.some(p => p.key === 'force:target'), false)
  state.outposts.push(target)
  state.time = 5
  assert.equal(updateBot(state, bot).some(order => order.type === 'artillery'), false)
  state.time = 7.5
  assert.equal(updateBot(state, bot)[0]?.type, 'artillery')
})

test('a time jump or legacy restored context never accumulates a command backlog', () => {
  const state = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
  const bot = paced({ lastAction: 1.65, lastStrategy: 1.5 })
  state.time = 2
  assert.deepEqual(updateBot(state, bot), [])
  state.time = 4.15
  assert.equal(updateBot(state, bot).length, 1)
  state.time = 100
  assert.equal(updateBot(state, bot).length, 1)
  for (let i = 0; i < 20; i++) assert.deepEqual(updateBot(state, bot), [])
  state.time = 102.45
  assert.deepEqual(updateBot(state, bot), [])
  state.time = 102.5
  assert.ok(updateBot(state, bot).length <= 1)
})
