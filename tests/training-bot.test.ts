import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import { createBotCtx, updateBot } from '../src/core/mechanics/mechanic1/bot'
import {enemyDefaults} from '../src/core/enemy-ai'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'
import { canSideObserveCell, isArtilleryRouteClear, isGroundPositionInContact } from '../src/core/mechanics/mechanic1/update'

function position(overrides: Partial<Outpost> = {}): Outpost {
  return {
    id: 'blue-hidden', side: 'blue', x: 9, y: 15, troops: 50, level: 3, range: 3,
    size: 3, ready: true, buildTimer: 0, buildDuration: 0, connected: true,
    withdrawalLocked: false, ...overrides,
  }
}

test('basic training bot is deterministic for the same map seed', () => {
  const match = createMatchConfig('valley-v1', 'blue', 764321)
  const left = mechanic1.init('blue', { match })
  const right = mechanic1.init('blue', { match })
  left.stats.gameStartTime = right.stats.gameStartTime = 0
  const leftBot = createBotCtx()
  const rightBot = createBotCtx()
  for (let tick = 0; tick < 400; tick++) {
    mechanic1.update(left, 0.05)
    mechanic1.update(right, 0.05)
    updateBot(left, leftBot)
    updateBot(right, rightBot)
  }
  assert.deepEqual(mechanic1.createSnapshot!(left), mechanic1.createSnapshot!(right))
  assert.deepEqual(leftBot, rightBot)
})

test('basic bot cannot select a hidden enemy position as an observed artillery target', () => {
  const game = mechanic1.init('blue', {
    match: createMatchConfig('flat-v1', 'blue', 731),
  })
  const hidden = position()
  game.outposts.push(hidden)
  assert.equal(canSideObserveCell(game, 'red', hidden.x, hidden.y), false)
  const bot = createBotCtx()
  bot.lastStrategy = 1_000
  for (let second = 1; second <= 4; second++) {
    game.time = second
    game.tick = second * 20
    updateBot(game, bot)
  }
  assert.equal(
    game.projectiles.some(projectile => projectile.tx === hidden.x && projectile.ty === hidden.y),
    false,
  )
})

test('hidden enemy strength cannot change the bot strategy', () => {
  const match = createMatchConfig('flat-v1', 'blue', 9191)
  const small = mechanic1.init('blue', { match })
  const large = mechanic1.init('blue', { match })
  small.outposts.push(position({ id: 'hidden-small', troops: 1 }))
  large.outposts.push(position({ id: 'hidden-large', troops: 10_000 }))
  assert.equal(canSideObserveCell(small, 'red', 9, 15), false)
  assert.equal(canSideObserveCell(large, 'red', 9, 15), false)
  small.time = large.time = 5
  small.tick = large.tick = 100
  const smallBot = createBotCtx()
  const largeBot = createBotCtx()
  const smallOrders = updateBot(small, smallBot)
  const largeOrders = updateBot(large, largeBot)
  assert.equal(smallBot.strategy, largeBot.strategy)
  assert.deepEqual(smallOrders, largeOrders)
})

test('accepted training-bot orders are returned for the battle recorder', () => {
  const game = mechanic1.init('blue', {
    match: createMatchConfig('flat-v1', 'blue', 4455),
  })
  game.time = 3
  game.tick = 60
  const bot = createBotCtx()
  bot.lastStrategy = 1_000
  const orders = updateBot(game, bot)
  assert.equal(orders.length, 1)
  assert.ok(['deploy', 'artillery', 'art_move'].includes(orders[0].type))
  assert.equal(Number.isFinite(Number(orders[0].payload.toX)), true)
  assert.equal(Number.isFinite(Number(orders[0].payload.toY)), true)
})

for (const difficulty of ['basic', 'tactical', 'adaptive', 'exam'] as const) {
  test(`${difficulty}: deterministic play and restored training match uninterrupted play`, () => {
    const match = createMatchConfig('valley-v1', 'blue', 764321)
    const left = mechanic1.init('blue', { match })
    const right = mechanic1.init('blue', { match })
    left.stats.gameStartTime = right.stats.gameStartTime = 0
    const leftBot = createBotCtx(difficulty)
    let rightBot = createBotCtx(difficulty)
    for (let tick = 0; tick < 1_200; tick++) {
      mechanic1.update(left, 0.05)
      mechanic1.update(right, 0.05)
      assert.deepEqual(updateBot(left, leftBot), updateBot(right, rightBot))
      if (tick === 600) rightBot = createBotCtx(difficulty, JSON.parse(JSON.stringify(rightBot)))
    }
    assert.deepEqual(mechanic1.createSnapshot!(left), mechanic1.createSnapshot!(right))
    assert.deepEqual(leftBot, rightBot)
  })

  test(`${difficulty}: reaches and attacks the player on both maps`, () => {
    for (const mapId of ['flat-v1', 'valley-v1'] as const) {
      const game = mechanic1.init('blue', { match: createMatchConfig(mapId, 'blue', 764321) })
      const bot = createBotCtx(difficulty)
      let fieldOrders = 0
      let visible = false
      for (let tick = 0; tick < 2_400 && game.phase === 'playing'; tick++) {
        mechanic1.update(game, 0.05)
        for (const order of updateBot(game, bot)) {
          if (order.type === 'deploy' && Number(order.payload.fromY) > 3) fieldOrders++
        }
        visible ||= game.outposts.some(p => p.side === 'red' && canSideObserveCell(game, 'blue', p.x, p.y))
      }
      assert.ok(fieldOrders > 0, `${mapId}: advances field troops`)
      assert.ok(visible, `${mapId}: player sees the approaching enemy`)
      assert.ok(game.stats.casualties.blue > 0, `${mapId}: attacks player forces`)
    }
  })
}

test('difficulty presets progressively increase the configurable command pace', () => {
  const traces = []
  for (const difficulty of ['basic', 'tactical', 'adaptive', 'exam'] as const) {
    const game = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 4455) })
    const bot = createBotCtx(difficulty)
    const trace: number[] = []
    for (let tick = 0; tick < 200; tick++) {
      mechanic1.update(game, 0.05)
      if (updateBot(game, bot).length) trace.push(game.tick)
    }
    traces.push(trace)
  }
  assert.equal(traces[0][0], 50)
  assert.equal(traces[1][0], 30)
  assert.equal(traces[2][0], 20)
  assert.equal(traces[3][0], 14)
  for (const [index,trace] of traces.entries()) for (let i = 1; i < trace.length; i++) assert.ok(trace[i] - trace[i - 1] >= [50,30,20,14][index])
})

test('legacy bot context adopts the session difficulty and preserves its clock', () => {
  const restored = createBotCtx('exam', { strategy: 'defensive', lastAction: 20, lastStrategy: 18 })
  assert.deepEqual(restored, { difficulty: 'exam', strategy: 'defensive', lastAction: 20, lastStrategy: 18, lastAdvance: 0,
    artillery: { lastHp: null, compromised: [], evacuatedAt: -1, reliefSources: [], targets: [] } })
  const malformed = createBotCtx('tactical', { difficulty: 'exam', strategy: 'wrong', lastAction: NaN, lastStrategy: -1 })
  assert.deepEqual(malformed, { difficulty: 'tactical', strategy: 'balanced', lastAction: 0, lastStrategy: 0, lastAdvance: 0,
    artillery: { lastHp: null, compromised: [], evacuatedAt: -1, reliefSources: [], targets: [] } })
})

test('maximum AI reacts to a visible moving group and fires at its grid cell', () => {
  const game = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
  game.outposts.push(position({ id: 'red-observer', side: 'red', x: 4, y: 10 }))
  game.columns.push({
    id: 'visible-column', side: 'blue', x: 5.2, y: 10, tx: 5, ty: 8, troops: 50,
    arrived: false, path: [{ col: 5, row: 10 }, { col: 5, row: 9 }, { col: 5, row: 8 }],
    pathIndex: 1, terrainExposure: 1, connected: false, engagement: null, disengagingFromContactIds: [],
  })
  const bot = createBotCtx('exam')
  game.time = 1.5
  assert.equal(updateBot(game, bot).some(a=>a.type==='artillery'), false)
  game.time = 2.5
  const actions = updateBot(game, bot)
  assert.equal(actions[0]?.type, 'artillery')
  assert.equal(actions[0].payload.toX, 5)
  assert.equal(actions[0].payload.toY, 10)
})

test('maximum AI reserves an advance even while a vulnerable position asks for support', () => {
  const state=mechanic1.init('blue',{match:createMatchConfig('flat-v1','blue',42)})
  state.outposts.push(position({id:'assault',side:'red',x:1,y:10,troops:60}),
    position({id:'pinned',side:'red',x:5,y:6,troops:8}),
    position({id:'enemy',side:'blue',x:5,y:7,troops:40}))
  state.time=10
  state.tick=200
  const attackBot=createBotCtx('exam');attackBot.tuning={...enemyDefaults('exam'),flankDefense:0,rearDefense:0}
  const orders=updateBot(state,attackBot)
  assert.equal(orders[0]?.type,'deploy')
  assert.equal(orders[0]?.payload.fromY,10)
  assert.ok(Number(orders[0]?.payload.toY)>10)
  assert.equal(orders[0]?.payload.percentage,100)
})

test('maximum AI supported by a stronger neighboring group does not automatically retreat', () => {
  const state=mechanic1.init('blue',{match:createMatchConfig('flat-v1','blue',42)})
  state.outposts.push(position({id:'small',side:'red',x:4,y:10,troops:10}),
    position({id:'support',side:'red',x:3,y:10,troops:80}),
    position({id:'enemy',side:'blue',x:5,y:10,troops:25}))
  state.time=3
  const orders=updateBot(state,createBotCtx('exam'))
  assert.equal(orders.some(a=>a.type==='deploy'&&a.payload.fromX===4&&a.payload.fromY===10&&Number(a.payload.toY)<10),false)
})

test('maximum AI develops the attack to a decisive finish against an idle defender on both maps', () => {
  for (const mapId of ['flat-v1','valley-v1'] as const) {
    const state=mechanic1.init('blue',{match:createMatchConfig(mapId,'blue',731)})
    const bot=createBotCtx('exam')
    for(let tick=0;tick<9000&&state.phase==='playing';tick++) {
      mechanic1.update(state,.05)
      updateBot(state,bot)
    }
    assert.equal(state.phase,'ended',mapId)
    assert.equal(state.winner,'red',mapId)
  }
})

test('AI gun escapes along its free flank instead of reversing through a rear raid', () => {
  const state = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
  Object.assign(state.redArt, { x: 7, y: 0 })
  const raider = position({ id: 'rear-raid', x: 4, y: 0, troops: 12 })
  state.outposts.push(raider)
  assert.equal(canSideObserveCell(state, 'red', raider.x, raider.y), true)
  assert.equal(isArtilleryRouteClear(state.redArt, 0, 0, [raider]), false,
    'safe opposite corner cannot be reached through the infantry')
  state.time = 3
  const orders = updateBot(state, createBotCtx('exam'))
  assert.equal(orders[0]?.type, 'art_move')
  assert.equal(orders[0].payload.toX, 7)
  assert.equal(orders[0].payload.toY, 3)
})

test('AI gun does not move when every retreat route is cut off', () => {
  const state = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
  Object.assign(state.redArt, { x: 7, y: 0 })
  state.outposts.push(position({ id: 'left-raid', x: 5, y: 0 }),
    position({ id: 'flank-raid', x: 7, y: 2 }))
  state.time = 3
  const orders = updateBot(state, createBotCtx('exam'))
  assert.equal(orders.some(order => order.type === 'art_move'), false)
  assert.equal(state.redArt.moving, false)
})

test('escape planning checks the U-shaped route, including its first flank segment', () => {
  const state = mechanic1.init('blue')
  Object.assign(state.redArt, { x: 0, y: 3 })
  assert.equal(isArtilleryRouteClear(state.redArt, 9, 3, [{ x: 0, y: 1 }]), false)
  assert.equal(isArtilleryRouteClear(state.redArt, 9, 3, [{ x: 5, y: 0 }]), false)
  assert.equal(isArtilleryRouteClear(state.redArt, 9, 3, [{ x: 5, y: 3 }]), true)
})

function artilleryRaid() {
  const state = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
  Object.assign(state.redArt, { x: 5, y: 0, suppressed: true })
  for (const base of state.redBases) base.troops = 40
  state.outposts.push(position({ id: 'gun-raider', x: 5, y: 1, troops: 100 }))
  state.time = 3
  state.tick = 60
  return state
}

test('maximum AI coordinates nearby bases to save its gun before advancing elsewhere', () => {
  const state = artilleryRaid()
  state.outposts.push(position({ id: 'front-line', side: 'red', x: 1, y: 10, troops: 80 }))
  const bot = createBotCtx('exam')
  const orders = updateBot(state, bot)
  assert.equal(orders.length, 1)
  assert.equal(orders[0].type, 'deploy')
  assert.ok(Number(orders[0].payload.fromY) <= 3 && Number(orders[0].payload.toY) <= 2)
  assert.equal(orders.some(order => order.type === 'art_move'), false)
  assert.equal(state.outposts.find(p => p.id === 'front-line')!.troops, 80)
  state.time += .65
  assert.deepEqual(updateBot(state, bot), [], 'rescue cannot bypass the shared command clock')
  state.time += .05
  const next = updateBot(state, bot)
  assert.equal(next.length, 1)
  assert.equal(next[0].type, 'deploy')
  assert.notDeepEqual([next[0].payload.fromX,next[0].payload.fromY], [orders[0].payload.fromX,orders[0].payload.fromY])
  assert.ok(Number(next[0].payload.fromY) <= 3 && Number(next[0].payload.toY) <= 2,
    'the rescue mission persists while reinforcements are en route')
})

for (const difficulty of ['basic', 'tactical', 'adaptive', 'exam'] as const) {
  test(`${difficulty}: a pinned base legally sends 75% to the gun and retains its rear guard`, () => {
    const state = artilleryRaid()
    const source = state.redBases.find(p => p.x === 5 && p.y === 2)!
    for (const base of state.redBases) if (base !== source) base.troops = 0
    assert.equal(isGroundPositionInContact(state, source), true)
    const bot = createBotCtx(difficulty)
    const orders = updateBot(state, bot)
    assert.equal(orders[0]?.type, 'deploy')
    assert.equal(orders[0].payload.percentage, 75)
    assert.equal(source.troops, 10)
    assert.equal(source.withdrawalLocked, true)
    state.time += 3
    updateBot(state, bot)
    assert.equal(source.troops, 10, 'no repeated withdrawal of the rear guard')
    assert.equal(state.redArt.moving, false)
  })
}

test('arrived relief stays in combat while more bases reinforce the gun', () => {
  const state = artilleryRaid()
  const guard = position({ id: 'relief-column:outpost', side: 'red', x: 4, y: 1, troops: 40 })
  state.outposts.push(guard)
  assert.equal(isGroundPositionInContact(state, guard), true)
  const orders = updateBot(state, createBotCtx('exam'))
  assert.ok(orders.some(order => order.type === 'deploy'))
  assert.equal(orders.some(order => order.payload.fromX === 4 && order.payload.fromY === 1), false)
  assert.equal(guard.troops, 40)
  assert.equal(guard.withdrawalLocked, false)
})

test('relief actually breaks a raid and evacuates the surviving gun in the simulation', () => {
  const state = artilleryRaid()
  state.outposts[0].troops = 35
  const bot = createBotCtx('exam')
  let moved = false
  for (let i = 0; i < 500 && state.phase === 'playing'; i++) {
    mechanic1.update(state, .05)
    const orders = updateBot(state, bot)
    moved ||= orders.some(order => order.type === 'art_move')
  }
  assert.ok(state.redArt.hp > 0, 'relief must save the gun, not only issue orders')
  assert.equal(state.outposts.some(p => p.id === 'gun-raider' && p.troops > 0), false)
  assert.equal(moved, true, 'the rescued gun must abandon the compromised cell')
  assert.ok(state.redArt.x !== 5 || state.redArt.y !== 0)
})

test('gun leaves a compromised cell after contact clears and redeployment finishes, including after restore', () => {
  const state = artilleryRaid()
  const bot = createBotCtx('exam')
  updateBot(state, bot)
  state.outposts = []
  mechanic1.update(state, .05)
  assert.equal(state.redArt.suppressed, false)
  assert.ok(state.redArt.redeployTimer > 0)
  const restoredState = structuredClone(state)
  const restoredBot = createBotCtx('exam', JSON.parse(JSON.stringify(bot)))
  let relocated = false
  // Redeployment takes 3 seconds, then movement waits for the shared slot.
  for (let i = 0; i < 120; i++) {
    mechanic1.update(state, .05)
    mechanic1.update(restoredState, .05)
    const orders = updateBot(state, bot)
    assert.deepEqual(updateBot(restoredState, restoredBot), orders)
    if (state.redArt.redeployTimer > 0) assert.equal(state.redArt.moving, false)
    const move = orders.find(order => order.type === 'art_move')
    if (move) {
      assert.ok(move.payload.toX !== 5 || move.payload.toY !== 0)
      relocated = true
      break
    }
  }
  assert.equal(relocated, true)
  assert.deepEqual(restoredState, state)
  assert.deepEqual(restoredBot, bot)
})

test('own shell damage is remembered between decision cycles without a visible enemy', () => {
  const state = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
  const bot = createBotCtx('exam')
  updateBot(state, bot)
  const old = { x: state.redArt.x, y: state.redArt.y }
  state.redArt.hp -= 3
  state.time = .05
  assert.deepEqual(updateBot(state, bot), [])
  state.time = 2.5
  const move = updateBot(state, bot).find(order => order.type === 'art_move')
  assert.ok(move)
  assert.ok(move.payload.toX !== old.x || move.payload.toY !== old.y)
})

test('hidden enemy vision cannot reveal to the bot that its own gun was spotted', () => {
  const near = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
  Object.assign(near.redArt, { x: 0, y: 0 })
  for (const base of near.redBases) base.troops = 0
  near.outposts.push(position({ id: 'hidden-observer', x: 0, y: 4, range: 3 }))
  const far = structuredClone(near)
  far.outposts[0].y = 5
  mechanic1.update(near, .05)
  mechanic1.update(far, .05)
  assert.equal(canSideObserveCell(near, 'red', 0, 4), false)
  assert.equal(canSideObserveCell(far, 'red', 0, 5), false)
  assert.equal(near.redArt.visible, true)
  assert.equal(far.redArt.visible, false)
  near.time = far.time = 3
  const nearBot = createBotCtx('exam'), farBot = createBotCtx('exam')
  assert.deepEqual(updateBot(near, nearBot), updateBot(far, farBot))
  assert.deepEqual(nearBot, farBot)
  assert.equal(nearBot.artillery.compromised.length, 0)
})

test('a gun can still escape a moving column before actual ground contact', () => {
  const state = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
  Object.assign(state.redArt, { x: 5, y: 0 })
  state.columns.push({
    id: 'approaching-raider', side: 'blue', x: 6.45, y: 0, tx: 5, ty: 0, troops: 35,
    arrived: false, path: [{ col: 7, row: 0 }, { col: 6, row: 0 }, { col: 5, row: 0 }],
    pathIndex: 1, terrainExposure: 1, connected: false, engagement: null, disengagingFromContactIds: [],
  })
  assert.equal(canSideObserveCell(state, 'red', 6.45, 0), true)
  state.time = 3
  const orders = updateBot(state, createBotCtx('exam'))
  assert.equal(orders[0]?.type, 'art_move')
  assert.equal(state.redArt.moving, true)
  assert.equal(state.redArt.suppressed, false)
})

test('maximum AI can reinforce a rear position from bases farther forward', () => {
  const state = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
  Object.assign(state.redArt, { x: 2, y: 0 })
  state.redArtReload = 8
  state.outposts.push(position({ id: 'rear-guard', side: 'red', x: 8, y: 1, troops: 4 }),
    position({ id: 'rear-threat', x: 8, y: 4, troops: 40 }))
  state.time = 3
  const orders = updateBot(state, createBotCtx('exam'))
  assert.equal(orders[0]?.type, 'deploy')
  assert.equal(orders[0].payload.toX, 8)
  assert.ok(Number(orders[0].payload.toY)<=3, 'intercept between the raider and the gun')
  assert.ok(Number(orders[0].payload.fromY)>=2)
})

test('a damaged gun in a legacy saved battle also abandons its exposed position', () => {
  const state = mechanic1.init('blue', { match: createMatchConfig('flat-v1', 'blue', 42) })
  state.redArt.hp = 6
  state.time = 20.5
  const bot = createBotCtx('exam', { lastAction: 18, lastStrategy: 18 })
  assert.ok(updateBot(state, bot).some(order => order.type === 'art_move'))
})


test('decision audit reports real move and redeployment blockers without changing bot commands',()=>{
 const state=mechanic1.init('blue',{match:createMatchConfig('flat-v1','blue',42)})
 state.time=4;state.tick=80;state.redArt.hp=5;state.redArt.redeployTimer=2
 const bot=createBotCtx('exam'),plain=structuredClone(state),plainBot=createBotCtx('exam')
 const decisions:any[]=[]
 assert.deepEqual(updateBot(state,bot,{onArtilleryDecision:d=>decisions.push(d)}),updateBot(plain,plainBot))
 assert.equal(decisions[0].reason,'redeploying');assert.equal(decisions[0].redeploySeconds,2)
 assert.deepEqual(state,plain)
 state.redArt.redeployTimer=0;state.time+=1;state.tick+=20
 const actions=updateBot(state,bot,{onArtilleryDecision:d=>decisions.push(d)})
 assert.ok(actions.some(a=>a.type==='art_move'))
 const last=decisions.at(-1);assert.equal(last.decision,'move');assert.equal(last.reason,'evacuate_exposed')
 assert.equal(last.moving,true);assert.ok(last.attemptedCount>0);assert.ok(last.candidateCount>=last.attemptedCount)
 assert.ok(!('enemyPositions' in last),'audit contains no omniscient enemy locations')
})
