import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initializeApp, deleteApp } from 'firebase/app'
import { getDatabase, connectDatabaseEmulator, goOffline, ref, set, onValue } from 'firebase/database'
import { createFirebaseMatchConfig } from '../src/firebase/terrainConfig'
import { checkpointFirebasePayload } from '../src/firebase/checkpointPayload'
import { parseGameCheckpoint, type GameCheckpoint } from '../src/firebase/syncValidation'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { deployTroops, applyOpponentDeploy, updateGameState } from '../src/core/mechanics/mechanic1/update'
import { createGameSnapshot } from '../src/core/mechanics/mechanic1/snapshot'
import {enableTrainingLimits} from '../src/core/mechanics/mechanic1/battle-limits'
import {hydrateOnlineBattleSnapshot} from '../src/game/onlineBattleLimits'
import {artilleryFirebasePayload} from '../src/game/artilleryStorage'
import type { GameState } from '../src/core/mechanics/mechanic1/game-types'

const checkpoint = (state: GameState): GameCheckpoint => ({
  tick: state.tick, state: createGameSnapshot(state), lastMoveKey: null,
  lastSideSeq: { blue: 0, red: 0 }, updatedAt: Date.now(),
})
const advance = (state: GameState, ticks: number) => {
  for (let i = 0; i < ticks; i++) updateGameState(state, .05)
}

// The real SDK validates and materializes its local cache. This never connects
// to production or any emulator; server auth/rules are a separate live gate.
for (const hostSide of ['blue', 'red'] as const) for (const terrain of [0, 1, 2] as const) {
  test(`guest receives settled units and subsequent orders: host ${hostSide}, terrain ${terrain}`, { timeout: 5000 }, async t => {
    const app = initializeApp({ databaseURL: 'https://kombat-sync-qa.firebaseio.com' }, `sync-${hostSide}-${terrain}`)
    const db = getDatabase(app)
    connectDatabaseEmulator(db, '127.0.0.1', 1)
    goOffline(db)
    t.after(() => deleteApp(app))
    const target = ref(db, 'rooms/ABCD/sync')
    const guestSide = hostSide === 'blue' ? 'red' : 'blue'
    const match = createFirebaseMatchConfig('flat-v1', hostSide, terrain > 0, 17, terrain === 2)
    const host = initGameState(hostSide, { match }), guest = initGameState(guestSide, { match })
    enableTrainingLimits(host);enableTrainingLimits(guest)
    guest.troopPercent = 25
    guest.dragFrom = { col: 4, row: 2 }
    const base = (hostSide === 'blue' ? host.blueBases : host.redBases)[0]
    assert.ok(deployTroops(host, base.x, base.y, base.x - 1, base.y, hostSide, 75))
    advance(host, 100)
    assert.equal(host.outposts.length, 1)
    assert.equal(Object.hasOwn(host.outposts[0], 'assaultMission'), false, 'ordinary settlement omits the optional field')

    // Exact historical regression: TS accepts an absent optional value but set()
    // rejects an explicitly undefined property anywhere in the entire package.
    const old = checkpoint(host)
    ;(old.state as GameState).outposts[0].assaultMission = undefined
    assert.ok(parseGameCheckpoint(old))
    assert.throws(() => set(target, old), /contains undefined.*outposts.0.assaultMission/)

    const receive = async (source: GameCheckpoint, artilleryReady: boolean) => {
      const before = structuredClone(source)
      const payload = checkpointFirebasePayload(source, artilleryReady)
      void set(target, payload).catch(() => {})
      const wire = await new Promise<unknown>(resolve => onValue(target, snap => resolve(snap.val()), { onlyOnce: true }))
      const parsed = parseGameCheckpoint(wire)
      assert.ok(parsed, 'the actual Firebase cache round-trip passes the receiving parser')
      assert.equal(hydrateOnlineBattleSnapshot(guest, parsed.state, guestSide), true)
      assert.equal(guest.tick, host.tick)
      assert.deepEqual(guest.battleBudget!.used,host.battleBudget!.used,'both peers retain identical finite supply')
      assert.deepEqual(guest.columns, host.columns)
      assert.deepEqual(guest.outposts, JSON.parse(JSON.stringify(host.outposts)))
      assert.deepEqual(guest.blueBases, host.blueBases)
      assert.deepEqual(guest.redBases, host.redBases)
      assert.equal(guest.mySide, guestSide)
      assert.equal(guest.troopPercent, 25)
      assert.deepEqual(guest.dragFrom, { col: 4, row: 2 })
      assert.deepEqual(source, before, 'wire normalization does not mutate the checkpoint')
    }
    await receive(old, false)
    await receive(old, true)
    const from = (guestSide === 'blue' ? guest.blueBases : guest.redBases)[0]
    assert.equal(applyOpponentDeploy(host, guestSide, from.x, from.y, from.x - 2, from.y, 50, 'guest-column'), true)
    advance(host, 3)
    assert.ok(host.columns.some(c => c.id === 'guest-column'))
    await receive(checkpoint(host), true)
    const position = guest.columns.find(c => c.id === 'guest-column')!.x
    advance(host, 3)
    await receive(checkpoint(host), false)
    assert.notEqual(guest.columns.find(c => c.id === 'guest-column')!.x, position, 'guest sees movement after settlement')
    advance(host, 100)
    await receive(checkpoint(host), true)
    assert.ok(guest.outposts.some(o => o.id === 'guest-column:outpost'))
  })
}

test('wire cleanup must reject invalid numbers instead of converting them to null', () => {
  const invalid = checkpoint(initGameState('blue'))
  ;(invalid.state as GameState).blueBases[0].troops = NaN
  assert.throws(() => checkpointFirebasePayload(invalid, true), /Некорректная/)
})

test('checkpoint wire optimization preserves legacy bytes and detaches nested state', () => {
  const freeze = (value: unknown): void => {
    if (!value || typeof value !== 'object') return
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  for (const terrain of [0, 1, 2] as const) for (const ready of [false, true]) {
    const state = initGameState('blue', { match: createFirebaseMatchConfig('flat-v1', 'blue', terrain > 0, 17, terrain === 2) })
    enableTrainingLimits(state)
    const base = state.blueBases[0]
    assert.ok(deployTroops(state, base.x, base.y, base.x - 2, base.y, 'blue', 75))
    advance(state, 3)
    const source = checkpoint(state), before = structuredClone(source)
    // Reference the previous, deliberately redundant deep-copy pipeline.
    const legacy = structuredClone(parseGameCheckpoint(source)!)
    const legacyState = legacy.state as GameState
    delete legacyState.match.battleLimits
    delete legacyState.battleBudget
    const expected = JSON.stringify(artilleryFirebasePayload(legacy, ready))
    freeze(source)
    const payload = checkpointFirebasePayload(source, ready)
    assert.equal(JSON.stringify(payload), expected, `terrain ${terrain}, artillery schema ${ready}`)
    const wire = payload.state as GameState
    wire.blueBases[0].troops = 0
    wire.columns[0].path[0].col = 9
    wire.stats.casualties.blue++
    payload.lastSideSeq.blue++
    assert.deepEqual(source, before, 'wire mutations cannot change any nested checkpoint data')
  }
})
