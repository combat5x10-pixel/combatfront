import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  selectNewestReplayDraft,
  selectNewestReplayDraftWithSource,
} from '../src/game/replayDraftSelection'
import type { ReplayDraft } from '../src/game/replayStore'

function draft(savedAt: number, tick: number): ReplayDraft {
  return {
    revision: 2,
    savedAt,
    frames: [{ tick, seconds: tick / 20, forces: [], artillery: [] }],
    events: [],
  }
}

test('a newer local fallback wins over an older IndexedDB draft', () => {
  const selected = selectNewestReplayDraftWithSource(draft(100, 20), draft(200, 30))
  assert.equal(selected?.source, 'fallback')
  assert.equal(selected?.draft.frames[0].tick, 30)
})

test('a newer IndexedDB draft wins over a stale local fallback', () => {
  const selected = selectNewestReplayDraftWithSource(draft(300, 40), draft(200, 50))
  assert.equal(selected?.source, 'indexed')
  assert.equal(selected?.draft.frames[0].tick, 40)
})

test('the latest observed tick breaks equal timestamp ties', () => {
  assert.equal(selectNewestReplayDraft(draft(100, 10), draft(100, 12))?.frames[0].tick, 12)
})

test('legacy frame arrays are normalized as revision-2 drafts', () => {
  const legacy = [{ tick: 7, seconds: 0.35, forces: [], artillery: [] }]
  const selected = selectNewestReplayDraftWithSource(null, legacy, 55)
  assert.equal(selected?.source, 'fallback')
  assert.equal(selected?.draft.revision, 2)
  assert.equal(selected?.draft.savedAt, 55)
})
