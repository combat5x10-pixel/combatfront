import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import {
  isOnlineMatchConfig,
  isRoomCode,
  parseOnlineMatchConfig,
  parsePlayerPresence,
  parseRoomResult,
  parseRoomRuntime,
  parseRoomStatus,
  parseWaitingRoom,
} from '../src/firebase/roomValidation'

const NOW = 1_750_000_000_000

test('room codes use the same unambiguous alphabet as database rules', () => {
  assert.equal(isRoomCode('AKM2'), true)
  assert.equal(isRoomCode('ALL2'), false)
  assert.equal(isRoomCode('AIO0'), false)
})

function presence(uid: string, connected = true) {
  return { uid, connected, lastSeen: NOW, nickname: uid }
}

function waitingRoom() {
  return {
    status: 'waiting',
    createdAt: NOW - 1_000,
    createdBy: 'creator-uid',
    nickname: '<img src=x onerror=alert(1)>',
    creatorSide: 'blue',
    mechanic: 'mechanic1',
    config: createMatchConfig('flat-v1', 'blue', 12345),
    players: { blue: presence('creator-uid') },
  }
}

test('a valid waiting room is normalized to the narrow lobby model', () => {
  const parsed = parseWaitingRoom('AB23', waitingRoom(), NOW)
  assert.ok(parsed)
  assert.equal(parsed.code, 'AB23')
  assert.equal(parsed.nickname, '<img src=x onerror=alert(1)>')
  assert.equal(parsed.config.mapId, 'flat-v1')
  assert.equal('players' in parsed, false)
})

test('highlands revision 3 supports online rooms from lobby through battle result', () => {
  const config = createMatchConfig('highlands-v1', 'blue', 12345)
  assert.equal(config.mapRevision, 3)
  assert.deepEqual(parseOnlineMatchConfig(config), config)
  const waiting = { ...waitingRoom(), config }
  assert.deepEqual(parseWaitingRoom('AB23', waiting, NOW)?.config, config)
  const playing = {
    ...waiting,
    status: 'playing',
    players: { ...waiting.players, red: presence('guest-uid') },
  }
  assert.deepEqual(parseRoomRuntime(playing)?.config, config)
  const result = {
    winner: 'blue', reason: 'captured', tick: 240, finishedAt: NOW,
    summary: {
      authoritative: true, mapId: 'highlands-v1', durationSeconds: 12,
      blueLosses: 3, redLosses: 9, blueNickname: 'Blue', redNickname: 'Red',
      replayAvailable: true,
    },
  }
  assert.deepEqual(parseRoomRuntime({ ...playing, status: 'finished', result })?.result, result)
  for (const mapRevision of [2, 4]) {
    const incompatible = { ...config, mapRevision }
    assert.equal(parseOnlineMatchConfig(incompatible), null)
    assert.equal(parseWaitingRoom('AB23', { ...waiting, config: incompatible }, NOW), null)
    assert.equal(parseRoomRuntime({ ...playing, config: incompatible }), null)
  }
})

test('room input rejects unknown or incompatible online map configs', () => {
  const room = waitingRoom()
  assert.equal(isOnlineMatchConfig({ ...room.config, mapId: 'future-training-map' }), false)
  assert.equal(isOnlineMatchConfig({ ...room.config, mapRevision: room.config.mapRevision + 1 }), false)
  assert.equal(parseRoomRuntime({
    ...room,
    config: { ...room.config, mapId: 'future-training-map' },
  }), null)
  assert.equal(isOnlineMatchConfig({ ...room.config, seed: -1 }), false)
  assert.equal(isOnlineMatchConfig({ ...room.config, seed: 0x1_0000_0000 }), false)

  const normalized = parseOnlineMatchConfig({ ...room.config, injectedRule: 'win-now' })
  assert.ok(normalized)
  assert.equal('injectedRule' in normalized, false)
})

test('waiting rooms require a valid creator and no second participant', () => {
  const room = waitingRoom()
  assert.equal(parseWaitingRoom('AB23', {
    ...room,
    createdBy: 'different-uid',
  }, NOW), null)
  assert.equal(parseWaitingRoom('AB23', {
    ...room,
    players: { blue: { ...room.players.blue, connected: 'yes' } },
  }, NOW), null)
  assert.equal(parseWaitingRoom('AB23', {
    ...room,
    players: { ...room.players, red: presence('guest-uid') },
  }, NOW), null)
  assert.equal(parseWaitingRoom('AB23', {
    ...room,
    config: { ...room.config, hostSide: 'red' },
  }, NOW), null)
})

test('stale, disconnected, future-dated and malformed-code rooms stay out of the lobby', () => {
  const room = waitingRoom()
  assert.equal(parseWaitingRoom('AB23', {
    ...room,
    players: { blue: presence('creator-uid', false) },
  }, NOW), null)
  assert.equal(parseWaitingRoom('AB23', {
    ...room,
    createdAt: NOW - 31 * 60 * 1_000,
  }, NOW), null)
  assert.equal(parseWaitingRoom('AB23', {
    ...room,
    createdAt: NOW + 2 * 60 * 1_000,
  }, NOW), null)
  assert.equal(parseWaitingRoom('<b>!', room, NOW), null)
})

test('playing room runtime requires two distinct, well-formed participants', () => {
  const room = waitingRoom()
  const playing = {
    ...room,
    status: 'playing',
    players: { ...room.players, red: presence('guest-uid') },
  }
  assert.ok(parseRoomRuntime(playing))
  assert.equal(parseRoomRuntime({ ...playing, players: room.players }), null)
  assert.equal(parseRoomRuntime({
    ...playing,
    players: { ...room.players, red: presence('creator-uid') },
  }), null)
})

test('status and player listeners receive narrow validated values', () => {
  assert.equal(parseRoomStatus('playing'), 'playing')
  assert.equal(parseRoomStatus('paused'), null)
  assert.equal(parseRoomStatus({ status: 'playing' }), null)

  const parsed = parsePlayerPresence({
    ...presence('guest-uid'),
    elevatedRole: 'admin',
  })
  assert.deepEqual(parsed, presence('guest-uid'))
  assert.equal(parsePlayerPresence({ ...presence('guest-uid'), connected: 1 }), null)
  assert.equal(parsePlayerPresence({ ...presence('guest-uid'), lastSeen: Number.NaN }), null)
  assert.equal(parsePlayerPresence({ ...presence('guest-uid'), nickname: 'x'.repeat(81) }), null)
})

test('finished room result and summary are whitelisted before session reconciliation', () => {
  const waiting = waitingRoom()
  const finished = {
    ...waiting,
    status: 'finished',
    players: { ...waiting.players, red: presence('guest-uid') },
    injectedRoomAdmin: true,
    result: {
      winner: 'blue',
      reason: 'destroyed',
      tick: 240,
      finishedAt: NOW,
      injectedResultAdmin: true,
      summary: {
        authoritative: true,
        mapId: 'flat-v1',
        durationSeconds: 12,
        blueLosses: 3,
        redLosses: 9,
        blueNickname: 'Blue',
        redNickname: 'Red',
        replayAvailable: true,
        injectedSummaryAdmin: true,
      },
    },
  }
  const parsed = parseRoomRuntime(finished)
  assert.ok(parsed?.result?.summary)
  assert.equal('injectedRoomAdmin' in parsed, false)
  assert.equal('injectedResultAdmin' in parsed.result, false)
  assert.equal('injectedSummaryAdmin' in parsed.result.summary, false)

  const invalid = parseRoomRuntime({
    ...finished,
    result: {
      ...finished.result,
      summary: { ...finished.result.summary, redLosses: Number.POSITIVE_INFINITY },
    },
  })
  assert.ok(invalid)
  assert.equal(invalid.result, undefined)
})

test('invalid result enums, times, maps and nickname lengths are discarded', () => {
  const waiting = waitingRoom()
  const base = {
    ...waiting,
    status: 'finished',
    players: { ...waiting.players, red: presence('guest-uid') },
    result: {
      winner: 'blue', reason: 'captured', tick: 20, finishedAt: NOW,
      summary: {
        authoritative: true, mapId: 'flat-v1', durationSeconds: 10,
        blueLosses: 1, redLosses: 2, blueNickname: 'Blue', redNickname: 'Red',
        replayAvailable: false,
      },
    },
  }
  const invalidResults = [
    { ...base.result, winner: 'spectator' },
    { ...base.result, reason: 'timeout' },
    { ...base.result, tick: Number.NaN },
    { ...base.result, finishedAt: waiting.createdAt - 1 },
    { ...base.result, summary: { ...base.result.summary, mapId: 'future-map' } },
    { ...base.result, summary: { ...base.result.summary, blueNickname: 'x'.repeat(81) } },
    { ...base.result, summary: { ...base.result.summary, replayAvailable: 1 } },
  ]
  for (const result of invalidResults) {
    assert.equal(parseRoomRuntime({ ...base, result })?.result, undefined)
  }
})

test('standalone room-result listeners validate and whitelist their payload', () => {
  const parsed = parseRoomResult({
    winner: 'red',
    reason: 'destroyed',
    tick: 42,
    finishedAt: NOW,
    injectedResultAdmin: true,
    summary: {
      authoritative: true,
      mapId: 'valley-v1',
      durationSeconds: 20,
      blueLosses: 5,
      redLosses: 2,
      blueNickname: 'Blue',
      redNickname: 'Red',
      replayAvailable: false,
      injectedSummaryAdmin: true,
    },
  })
  assert.ok(parsed?.summary)
  assert.equal('injectedResultAdmin' in parsed, false)
  assert.equal('injectedSummaryAdmin' in parsed.summary, false)
  assert.equal(parseRoomResult({ ...parsed, winner: 'attacker' }), null)
  assert.equal(parseRoomResult({
    ...parsed,
    summary: { ...parsed.summary, mapId: 'future-map' },
  }), null)
  assert.equal(parseRoomResult(parsed, 'flat-v1'), null)
})
