import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTrainingReplaySyncHandler } from '../src/game/trainingReplaySync'

function replaySyncEvent(uid: string): Event {
  return { detail: { uid } } as unknown as Event
}

test('training replay sync ignores events belonging to another account', async () => {
  let calls = 0
  const handler = createTrainingReplaySyncHandler({
    currentUid: () => 'current-user',
    syncPending: async () => { calls++ },
  })

  handler(replaySyncEvent('other-user'))
  await Promise.resolve()
  assert.equal(calls, 0)
})

test('training replay sync runs a follow-up queue pass after an in-flight pass', async () => {
  let calls = 0
  let releaseFirst!: () => void
  const firstPass = new Promise<void>(resolve => { releaseFirst = resolve })
  const handler = createTrainingReplaySyncHandler({
    currentUid: () => 'current-user',
    syncPending: () => {
      calls++
      return calls === 1 ? firstPass : Promise.resolve()
    },
  })

  handler(replaySyncEvent('current-user'))
  assert.equal(calls, 1)
  releaseFirst()
  await firstPass
  await Promise.resolve()
  assert.equal(calls, 2)
})
