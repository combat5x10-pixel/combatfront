import assert from 'node:assert/strict'
import { test } from 'node:test'
import { replayReadyEventMatches } from '../src/game/replayReady'

function readyEvent(id: unknown, mode: unknown): Event {
  return { detail: { id, mode } } as unknown as Event
}

test('replay readiness is scoped to the exact battle and mode', () => {
  assert.equal(replayReadyEventMatches(readyEvent('ROOM-1', 'online'), 'ROOM-1', 'online'), true)
  assert.equal(replayReadyEventMatches(readyEvent('ROOM-2', 'online'), 'ROOM-1', 'online'), false)
  assert.equal(replayReadyEventMatches(readyEvent('ROOM-1', 'training'), 'ROOM-1', 'online'), false)
  assert.equal(replayReadyEventMatches({} as Event, 'ROOM-1', 'online'), false)
})
