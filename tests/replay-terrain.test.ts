import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import type { Column, Outpost } from '../src/core/mechanics/mechanic1/game-types'
import { deployTroops } from '../src/core/mechanics/mechanic1/update'
import { calcVisibleCells } from '../src/core/mechanics/mechanic1/render'
import { MAP_CATALOG } from '../src/core/maps/catalog'
import {
  getArtilleryDamageTakenMultiplier,
  getCommunicationRangeModifier,
  getConstructionTimeMultiplier,
  getDirectDamageTakenMultiplier,
  getMapCell,
  getTraversalInfo,
} from '../src/core/maps/terrain'
import {
  canonicalizeReplayTerminalEvent,
  createReplayTracker,
  observeReplayState,
  recordReplayCommand,
} from '../src/game/replayRecorder'
import {
  isReplayContentWithinLimits,
  isReplayLoadMetadataWithinLimits,
  joinReplayChunks,
  REPLAY_LOAD_LIMITS,
  replayChecksum,
  replayFrameStateHash,
  splitReplayChunks,
} from '../src/game/replayChunks'
import type { ReplayRecording } from '../src/types'
import { captureReplayFrame, storeReplayFrame } from '../src/game/replayFrame'

function outpost(overrides: Partial<Outpost>): Outpost {
  return {
    id: 'position', side: 'blue', x: 4, y: 10, troops: 50, level: 3, range: 3, size: 3,
    ready: true, buildTimer: 0, buildDuration: 0, connected: true, withdrawalLocked: false,
    ...overrides,
  }
}

test('every released map exposes layered terrain without changing its geometry', () => {
  for (const map of MAP_CATALOG) {
    assert.equal(map.cells.length, 200)
    assert.ok(map.availability === 'all' || map.availability === 'training')
    for (const cell of map.cells) {
      assert.equal(cell.schemaVersion, 2)
      if (cell.road !== undefined) assert.equal(cell.layers.road === 'road', cell.road)
      if (map.revision <= 2) {
        assert.equal(cell.knowledge.movement, map.id === 'flat-v1' ? 'briefing' : 'entered')
      } else {
        assert.ok(['briefing', 'observed', 'entered', 'debrief'].includes(cell.knowledge.movement))
      }
    }
  }
})

test('independent terrain layers combine in the simulation resolver', () => {
  const cell = getMapCell('flat-v1', 1, 0)
  const original = structuredClone(cell)
  try {
    // Exercise the independent-layer fallback separately from compiled mixed-cell effects.
    delete cell.effects
    Object.assign(cell.layers, {
      surface: 'waterlogged', vegetation: 'forest', structures: 'ruins', road: 'none',
      passable: true, cover: 'strong', concealment: 'strong', observation: 'normal',
      communications: 'restricted', water: 'wetland',
    })
    const movement = getTraversalInfo('flat-v1', { col: 0, row: 0 }, { col: 1, row: 0 })
    assert.ok(Math.abs(movement.speedMultiplier - 0.55 * 0.75 * 0.65) < 1e-9)
    assert.equal(getDirectDamageTakenMultiplier('flat-v1', 1, 0), 0.7)
    assert.ok(Math.abs(getArtilleryDamageTakenMultiplier('flat-v1', 1, 0) - 0.75 * 0.9) < 1e-9)
    assert.ok(Math.abs(getConstructionTimeMultiplier('flat-v1', 1, 0) - 1.5 * 1.15) < 1e-9)
    assert.equal(getCommunicationRangeModifier('flat-v1', 1, 0, 0, 0), -1)
    cell.layers.passable = false
    assert.equal(getTraversalInfo('flat-v1', { col: 0, row: 0 }, { col: 1, row: 0 }).passable, false)
  } finally {
    Object.assign(cell, original)
  }
})

test('audited traversal respects visible forest while retaining the central bridge', () => {
  assert.ok(getTraversalInfo('flat-v1', { col: 0, row: 0 }, { col: 1, row: 0 }).speedMultiplier < 1)
  const bridge = getTraversalInfo('valley-v1', { col: 5, row: 8 }, { col: 5, row: 9 })
  assert.equal(bridge.passable, true)
  assert.equal(bridge.crossing, 'bridge')
  assert.equal(bridge.speedMultiplier, 0.85)
  const blocked = getTraversalInfo('valley-v1', { col: 4, row: 8 }, { col: 4, row: 9 })
  assert.equal(blocked.passable, false)
})

test('a disconnected outpost sees its own cell and nearby enemies', () => {
  const state = mechanic1.init('blue')
  state.outposts.push(
    outpost({ id: 'blue-scout', x: 4, y: 10, connected: false }),
    outpost({ id: 'red-hidden', side: 'red', x: 5, y: 10 }),
  )
  assert.equal(calcVisibleCells(state, 'blue').has('4,10'), true)
  assert.equal(calcVisibleCells(state, 'blue').has('5,10'), true)
  assert.equal(calcVisibleCells(state, 'blue').has('9,1'), false)
  state.outposts[0].connected = true
  assert.equal(calcVisibleCells(state, 'blue').has('5,10'), true)
})

test('a moving group retains local sight after losing its command link', () => {
  const state = mechanic1.init('blue')
  const scout: Column = {
    id: 'blue-scout-column', side: 'blue', x: 0, y: 5, tx: 0, ty: 4, troops: 25,
    arrived: false, path: [{ col: 0, row: 5 }, { col: 0, row: 4 }], pathIndex: 1,
    terrainExposure: 1, connected: true, engagement: null, disengagingFromContactIds: [],
  }
  state.columns.push(scout)
  mechanic1.update(state, 0.05)
  assert.equal(scout.connected, false)
  assert.equal(calcVisibleCells(state, 'blue').has('0,5'), true)

  state.outposts.push(
    outpost({ id: 'relay-a', x: 4, y: 14 }),
    outpost({ id: 'relay-b', x: 2, y: 11 }),
    outpost({ id: 'relay-c', x: 0, y: 8 }),
  )
  mechanic1.update(state, 0.05)
  assert.equal(scout.connected, true)
  assert.equal(calcVisibleCells(state, 'blue').has('0,5'), true)
})

test('revision-2 recorder stores stable ids, command route and actual movement', () => {
  const state = mechanic1.init('blue')
  const tracker = createReplayTracker()
  observeReplayState(tracker, state)
  const base = state.blueBases[0]
  const result = deployTroops(state, base.x, base.y, 4, 12, 'blue', 25)
  assert.ok(result)
  recordReplayCommand(
    tracker,
    state,
    'blue',
    { type: 'deploy', payload: { fromX: base.x, fromY: base.y, toX: 4, toY: 12, percentage: 25 } },
    { col: base.x, row: base.y },
    { col: 4, row: 12 },
    true,
  )
  mechanic1.update(state, 0.05)
  const frame = observeReplayState(tracker, state)
  const column = frame.forces.find(force => force.kind === 'column')
  assert.ok(column?.id)
  assert.ok(column && column.y < 17)
  assert.ok(tracker.events.some(event => event.type === 'command' && event.from?.col === base.x && event.to?.row === 12))
  assert.ok(tracker.events.some(event => event.type === 'movement-start' && event.from && event.to))
})

test('a forced same-tick replay checkpoint keeps the post-command state', () => {
  const state = mechanic1.init('blue')
  const frames = [captureReplayFrame(state)]
  const base = state.blueBases[0]
  const deployed = deployTroops(state, base.x, base.y, 4, 12, 'blue', 25)
  assert.ok(deployed)
  const postCommand = captureReplayFrame(state)
  assert.equal(postCommand.tick, frames[0].tick)
  assert.ok(postCommand.forces.some(force => force.kind === 'column'))
  storeReplayFrame(frames, postCommand, true)
  assert.equal(frames.length, 1)
  assert.ok(frames[0].forces.some(force => force.kind === 'column'))
})

test('a canonical result replaces a provisional replay ending exactly once', () => {
  const state = mechanic1.init('blue')
  const tracker = createReplayTracker()
  state.phase = 'ended'
  state.winner = 'red'
  state.endReason = 'destroyed'
  observeReplayState(tracker, state)
  const originalId = tracker.events.find(event => event.type === 'match-end')?.id

  state.tick = 40
  state.gameTime = 2
  state.winner = 'blue'
  canonicalizeReplayTerminalEvent(tracker, state)

  const terminal = tracker.events.filter(event => event.type === 'match-end')
  assert.equal(terminal.length, 1)
  assert.equal(terminal[0].id, originalId)
  assert.equal(terminal[0].side, 'blue')
  assert.equal(terminal[0].tick, 40)
})

test('replay frames expose only the travelled route prefix, never future waypoints', () => {
  const state = mechanic1.init('blue')
  const column: Column = {
    id: 'route-prefix', side: 'blue', x: 1, y: 17, tx: 3, ty: 15, troops: 25,
    arrived: false,
    path: [
      { col: 1, row: 17 },
      { col: 1, row: 16 },
      { col: 2, row: 16 },
      { col: 3, row: 15 },
    ],
    pathIndex: 2,
    terrainExposure: 1,
    connected: true,
    engagement: null,
    disengagingFromContactIds: [],
  }
  state.columns.push(column)
  const recorded = captureReplayFrame(state).forces.find(force => force.id === column.id)
  assert.deepEqual(recorded?.path, column.path.slice(0, column.pathIndex))
  assert.equal(recorded?.path?.some(cell => cell.col === column.tx && cell.row === column.ty), false)
})

test('continuous losses are aggregated into bounded recorder events', () => {
  const state = mechanic1.init('blue')
  const tracker = createReplayTracker()
  observeReplayState(tracker, state)
  state.stats.casualties.blue += 0.05
  state.gameTime += 0.05
  state.tick++
  observeReplayState(tracker, state)
  state.stats.casualties.blue += 0.05
  state.gameTime += 0.05
  state.tick++
  observeReplayState(tracker, state)
  const losses = tracker.events.filter(event => event.type === 'casualties' && event.side === 'blue')
  assert.equal(losses.length, 1)
  assert.ok(Math.abs((losses[0].amount ?? 0) - 0.1) < 1e-8)
})

test('recorder journals only an active close artillery ground raid', () => {
  const state = mechanic1.init('blue')
  const tracker = createReplayTracker()
  const raider = outpost({
    id: 'blue-artillery-raider',
    x: 4,
    y: 10,
    ready: false,
  })
  state.redArt.x = 5
  state.redArt.y = 10
  state.outposts.push(raider)

  observeReplayState(tracker, state)
  assert.equal(tracker.events.some(event => event.type === 'contact'), false)

  raider.ready = true
  state.tick++
  state.gameTime += 0.05
  observeReplayState(tracker, state)
  const pair = [raider.id, state.redArt.id].sort()
  assert.ok(tracker.events.some(event => (
    event.type === 'contact'
    && event.note === 'Контакт начат'
    && event.entityId === pair[0]
    && event.targetId === pair[1]
  )))

  state.redArt.hp = 0
  state.tick++
  state.gameTime += 0.05
  observeReplayState(tracker, state)
  assert.ok(tracker.events.some(event => (
    event.type === 'contact'
    && event.note === 'Контакт завершён'
    && event.entityId === pair[0]
    && event.targetId === pair[1]
  )))
})

test('recorder journals base contact but not fire from outer defense rings', () => {
  const state = mechanic1.init('blue')
  const tracker = createReplayTracker()
  const base = state.redBases[0]
  const attacker = outpost({
    id: 'blue-base-attacker',
    x: base.x - 2,
    y: base.y,
  })
  state.outposts.push(attacker)

  // Ring two is a real base-fire exchange, but it is not ground contact.
  observeReplayState(tracker, state)
  assert.equal(tracker.events.some(event => (
    event.type === 'contact'
    && (event.entityId === attacker.id || event.targetId === attacker.id)
  )), false)

  attacker.x = base.x - 1
  state.tick++
  state.gameTime += 0.05
  observeReplayState(tracker, state)
  const outpostPair = [attacker.id, base.id].sort()
  assert.ok(tracker.events.some(event => (
    event.type === 'contact'
    && event.note === 'Контакт начат'
    && event.entityId === outpostPair[0]
    && event.targetId === outpostPair[1]
  )))

  const column: Column = {
    id: 'blue-base-column',
    side: 'blue',
    x: base.x + 1,
    y: base.y,
    tx: base.x + 1,
    ty: base.y,
    troops: 20,
    arrived: false,
    path: [{ col: base.x + 1, row: base.y }],
    pathIndex: 0,
    terrainExposure: 1,
    connected: true,
    engagement: { type: 'base', baseId: base.id },
    disengagingFromContactIds: [],
  }
  state.columns.push(column)
  state.tick++
  state.gameTime += 0.05
  observeReplayState(tracker, state)
  const columnPair = [column.id, base.id].sort()
  assert.ok(tracker.events.some(event => (
    event.type === 'contact'
    && event.note === 'Контакт начат'
    && event.entityId === columnPair[0]
    && event.targetId === columnPair[1]
  )))
})

test('long replay chunks round-trip every frame and event in order', () => {
  const recording: ReplayRecording = {
    revision: 2, authoritative: true, mapId: 'flat-v1', tickMs: 50, durationSeconds: 74,
    blueNickname: 'Blue', redNickname: 'Red',
    frames: Array.from({ length: 250 }, (_, index) => ({
      tick: index * 10, seconds: index * 0.5, forces: [], artillery: [],
    })),
    events: Array.from({ length: 75 }, (_, index) => ({
      id: `event-${String(index).padStart(3, '0')}`,
      tick: index * 20,
      seconds: index,
      type: 'command' as const,
      side: index % 2 ? 'red' as const : 'blue' as const,
      action: 'deploy' as const,
      accepted: true,
    })),
  }
  const chunks = splitReplayChunks(recording)
  assert.equal(chunks.length, 3)
  assert.ok(chunks.every(chunk => chunk.frames.length <= 100))
  const joined = joinReplayChunks(chunks)
  assert.deepEqual(joined.frames, recording.frames)
  assert.deepEqual(joined.events, recording.events)
})

test('same-tick replay events use numeric sequence order after chunk join', () => {
  const recording: ReplayRecording = {
    revision: 2, authoritative: true, mapId: 'flat-v1', tickMs: 50, durationSeconds: 1,
    blueNickname: 'Blue', redNickname: 'Red',
    frames: [{ tick: 0, seconds: 0, forces: [], artillery: [] }],
    events: [
      { id: 'event:7:10', seq: 10, tick: 7, seconds: 0.35, type: 'contact' },
      { id: 'event:7:2', seq: 2, tick: 7, seconds: 0.35, type: 'contact' },
    ],
  }
  const joined = joinReplayChunks(splitReplayChunks(recording))
  assert.deepEqual(joined.events.map(event => event.seq), [2, 10])

  recording.events = recording.events?.map(({ seq: _seq, ...event }) => event)
  const legacyJoined = joinReplayChunks(splitReplayChunks(recording))
  assert.deepEqual(legacyJoined.events.map(event => event.id), ['event:7:2', 'event:7:10'])
})

test('replay checksum ignores object key order and Firebase-omitted empty arrays', () => {
  const ordered = {
    frames: [{ tick: 0, seconds: 0, forces: [], artillery: [] }],
    events: [],
  }
  const reordered = {
    events: [],
    frames: [{ artillery: [], forces: [], seconds: 0, tick: 0 }],
  }
  const firebaseShape = { frames: [{ seconds: 0, tick: 0 }] }
  assert.equal(replayChecksum(ordered), replayChecksum(reordered))
  assert.equal(replayChecksum(ordered), replayChecksum(firebaseShape))
})

test('replay load bounds reject excessive manifests and arrays', () => {
  assert.equal(isReplayLoadMetadataWithinLimits({
    durationSeconds: REPLAY_LOAD_LIMITS.durationSeconds,
    chunkCount: REPLAY_LOAD_LIMITS.chunks,
    frameCount: REPLAY_LOAD_LIMITS.frames,
    eventCount: REPLAY_LOAD_LIMITS.events,
  }, true), true)
  assert.equal(isReplayLoadMetadataWithinLimits({
    durationSeconds: REPLAY_LOAD_LIMITS.durationSeconds + 1,
    chunkCount: 1,
    frameCount: 1,
    eventCount: 0,
  }, true), false)
  assert.equal(isReplayLoadMetadataWithinLimits({
    durationSeconds: 1,
    chunkCount: REPLAY_LOAD_LIMITS.chunks + 1,
    frameCount: REPLAY_LOAD_LIMITS.frames,
    eventCount: 0,
  }, true), false)
  assert.equal(isReplayLoadMetadataWithinLimits({ durationSeconds: 1, chunkCount: 1 }, true), false)
  assert.equal(isReplayContentWithinLimits(new Array(REPLAY_LOAD_LIMITS.frames + 1), []), false)
  assert.equal(isReplayContentWithinLimits([], new Array(REPLAY_LOAD_LIMITS.events + 1)), false)
  assert.equal(isReplayContentWithinLimits(
    new Array(REPLAY_LOAD_LIMITS.framesPerChunk + 1),
    [],
    true,
  ), false)
})

test('sampled replay checkpoint has a stable verifiable state hash', () => {
  const state = mechanic1.init('blue')
  const frame = observeReplayState(createReplayTracker(), state)
  const checkpoint = { ...frame, stateHash: replayFrameStateHash(frame) }
  assert.equal(checkpoint.stateHash, replayFrameStateHash(checkpoint))
  const changed = structuredClone(checkpoint)
  changed.forces[0].troops++
  assert.notEqual(checkpoint.stateHash, replayFrameStateHash(changed))
})

test('recorder classifies only provable column arrivals and merges', () => {
  const arrivalState = mechanic1.init('blue')
  const arrivalTracker = createReplayTracker()
  observeReplayState(arrivalTracker, arrivalState)
  const arrivalBase = arrivalState.blueBases[0]
  assert.ok(deployTroops(
    arrivalState,
    arrivalBase.x,
    arrivalBase.y,
    arrivalBase.x,
    arrivalBase.y - 1,
    'blue',
    25,
  ))
  const arrivingColumnId = arrivalState.columns[0].id
  for (let step = 0; step < 200 && arrivalState.columns.length > 0; step++) {
    mechanic1.update(arrivalState, 0.05)
    observeReplayState(arrivalTracker, arrivalState)
  }
  assert.equal(arrivalState.columns.length, 0)
  assert.ok(arrivalTracker.events.some(event => (
    event.type === 'arrival'
    && event.entityId === arrivingColumnId
    && event.targetId === `${arrivingColumnId}:outpost`
  )))

  const mergeState = mechanic1.init('blue')
  const mergeBase = mergeState.blueBases[0]
  const mergeTarget = outpost({
    id: 'merge-target',
    x: mergeBase.x,
    y: mergeBase.y - 1,
    troops: 10,
  })
  mergeState.outposts.push(mergeTarget)
  const mergeTracker = createReplayTracker()
  observeReplayState(mergeTracker, mergeState)
  assert.ok(deployTroops(
    mergeState,
    mergeBase.x,
    mergeBase.y,
    mergeTarget.x,
    mergeTarget.y,
    'blue',
    25,
  ))
  const mergingColumnId = mergeState.columns[0].id
  for (let step = 0; step < 200 && mergeState.columns.length > 0; step++) {
    mechanic1.update(mergeState, 0.05)
    observeReplayState(mergeTracker, mergeState)
  }
  assert.equal(mergeState.columns.length, 0)
  assert.ok(mergeTracker.events.some(event => (
    event.type === 'merge'
    && event.entityId === mergingColumnId
    && event.targetId === mergeTarget.id
  )))
})

for (const mapId of ['flat-v1', 'valley-v1'] as const) {
  for (const side of ['blue', 'red'] as const) {
    test(`${mapId}/${side}: detached and deploying troops see cardinal and diagonal contacts`, () => {
      const state = mechanic1.init(side, { match: { ...mechanic1.init(side).match, mapId } })
      const enemySide = side === 'blue' ? 'red' : 'blue'
      state.outposts.push(outpost({ id: 'own', side, x: 4, y: 10, troops: 5, connected: false, ready: false }))
      state.outposts.push(outpost({ id: 'enemy', side: enemySide, x: 5, y: 11, troops: 25 }))
      const cells = calcVisibleCells(state, side)
      for (const cell of ['4,10', '5,10', '5,11']) assert.ok(cells.has(cell), cell)
      assert.equal(cells.has('9,0'), false)
    })
  }
}

for (const side of ['blue', 'red'] as const) {
  test(`${side}: an isolated unconcealed group sees the larger position firing at it`, () => {
    const state = mechanic1.init(side)
    const enemySide = side === 'blue' ? 'red' : 'blue'
    const own = outpost({ id: 'small', side, x: 4, y: 10, troops: 8, level: 1, range: 1, connected: false })
    state.outposts.push(own, outpost({ id: 'shooter', side: enemySide, x: 7, y: 10, troops: 100, level: 4, range: 4 }))
    for (let tick = 0; tick < 20; tick++) mechanic1.update(state, 0.05)
    assert.ok(own.troops < 8)
    assert.ok(calcVisibleCells(state, side).has('7,10'))
    assert.equal(calcVisibleCells(state, side).has('9,0'), false)
  })
}
