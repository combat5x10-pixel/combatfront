import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PROTOCOL_REVISION } from '../src/core/types'
import { parseGameMove } from '../src/firebase/moveValidation'

function move(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    side: 'red',
    type: 'deploy',
    payload: { fromX: 1, fromY: 2, toX: 8, toY: 17, percentage: 75 },
    sideSeq: 1,
    issuedTick: 20,
    protocolRevision: PROTOCOL_REVISION,
    timestamp: 1_750_000_000_000,
    ...overrides,
  }
}

test('network moves are rebuilt from whitelisted protocol fields', () => {
  const parsed = parseGameMove(move({
    id: 'attacker-selected-id',
    injectedAdmin: true,
    payload: {
      fromX: 1, fromY: 2, toX: 8, toY: 17, percentage: 75,
      injectedDamage: 1_000_000,
    },
  }), '-firebase-push-key')

  assert.deepEqual(parsed, {
    id: '-firebase-push-key',
    side: 'red',
    type: 'deploy',
    payload: { fromX: 1, fromY: 2, toX: 8, toY: 17, percentage: 75 },
    sideSeq: 1,
    issuedTick: 20,
    protocolRevision: PROTOCOL_REVISION,
    timestamp: 1_750_000_000_000,
  })
  assert.equal('injectedAdmin' in (parsed as unknown as Record<string, unknown>), false)
})

test('all supported command payloads are normalized', () => {
  assert.deepEqual(parseGameMove(move({
    type: 'artillery',
    payload: { fromX: 0, fromY: 19, toX: 9, toY: 0, ignored: true },
  }))?.payload, { fromX: 0, fromY: 19, toX: 9, toY: 0 })
  assert.deepEqual(parseGameMove(move({
    type: 'art_move',
    payload: { toX: 9, toY: 19, ignored: true },
  }))?.payload, { toX: 9, toY: 19 })
  assert.deepEqual(parseGameMove(move({
    type: 'upgrade',
    payload: { outpostId: 'red:outpost:12', ignored: true },
  }))?.payload, { outpostId: 'red:outpost:12' })
})

test('invalid move identity, protocol and ordering metadata are rejected', () => {
  const invalidMoves = [
    move({ side: 'spectator' }),
    move({ type: 'delete_room' }),
    move({ protocolRevision: PROTOCOL_REVISION + 1 }),
    move({ sideSeq: 0 }),
    move({ sideSeq: 1.5 }),
    move({ sideSeq: Number.POSITIVE_INFINITY }),
    move({ sideSeq: 10_000_001 }),
    move({ issuedTick: -1 }),
    move({ issuedTick: 2.5 }),
    move({ timestamp: Number.NaN }),
    move({ timestamp: Number.MAX_SAFE_INTEGER }),
  ]
  for (const value of invalidMoves) assert.equal(parseGameMove(value), null)
  assert.equal(parseGameMove(move(), 'x'.repeat(129)), null)
  assert.equal(parseGameMove(move(), '__proto__'), null)
})

test('deploy commands require grid cells and an allowed percentage', () => {
  const basePayload = { fromX: 1, fromY: 2, toX: 8, toY: 17, percentage: 25 }
  const invalidPayloads = [
    null,
    [],
    { ...basePayload, fromX: -1 },
    { ...basePayload, fromY: 20 },
    { ...basePayload, toX: 10 },
    { ...basePayload, toY: 1.5 },
    { ...basePayload, percentage: 20 },
    { ...basePayload, percentage: '25' },
  ]
  for (const payload of invalidPayloads) {
    assert.equal(parseGameMove(move({ payload })), null)
  }
  for (const percentage of [25, 50, 75, 100]) {
    assert.equal(parseGameMove(move({ payload: { ...basePayload, percentage } }))?.type, 'deploy')
  }
})

test('artillery and movement coordinates and upgrade ids are bounded', () => {
  assert.equal(parseGameMove(move({
    type: 'artillery', payload: { fromX: 0, fromY: 19, toX: 10, toY: 0 },
  })), null)
  assert.equal(parseGameMove(move({
    type: 'art_move', payload: { toX: 9, toY: Number.POSITIVE_INFINITY },
  })), null)
  assert.equal(parseGameMove(move({
    type: 'upgrade', payload: { outpostId: '' },
  })), null)
  assert.equal(parseGameMove(move({
    type: 'upgrade', payload: { outpostId: 'x'.repeat(129) },
  })), null)
  assert.equal(parseGameMove(move({
    type: 'upgrade', payload: { outpostId: 'outpost\u0000admin' },
  })), null)
})
