import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import type { GameState, Outpost } from '../src/core/mechanics/mechanic1/game-types'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { clearDrag, onDragMove } from '../src/core/mechanics/mechanic1/input'

function previewState(): GameState {
  return initGameState('blue', { match: createMatchConfig('valley-v1', 'blue', 12345) })
}

function outpostAt(state: GameState, col: number, row: number): Outpost {
  return {
    id: 'preview-source', side: state.mySide, x: col, y: row, troops: 25,
    level: 1, range: 1, size: 1, ready: true, buildTimer: 0,
    buildDuration: 0, connected: true, withdrawalLocked: false,
  }
}

function assertPreviewCleared(state: GameState): void {
  assert.equal(state.dragFrom, null)
  assert.equal(state.dragTo, null)
  assert.equal(state.dragPath, null)
  assert.equal(state.dragPathBlocked, false)
}

for (const side of ['blue', 'red'] as const) {
  test(`${side}: repeated touch samples in one cell reuse the existing route`, () => {
    const state = initGameState(side, { match: createMatchConfig('valley-v1', side, 12345) })
    const base = (side === 'blue' ? state.blueBases : state.redBases)[0]
    const from = { col: base.x, row: base.y }
    const to = { col: 8, row: 10 }
    onDragMove(state, from, to)
    const path = state.dragPath
    assert.ok(path && path.length > 2)
    for (let sample = 0; sample < 60; sample++) {
      onDragMove(state, { ...from }, { ...to })
      assert.equal(state.dragPath, path, 'no new route allocation for unchanged grid endpoints')
    }
    assert.deepEqual(path[0], from)
    assert.deepEqual(path.at(-1), to)
  })
}

test('changing either drag endpoint replaces the route immediately', () => {
  const state = previewState()
  const from = { col: state.blueBases[0].x, row: state.blueBases[0].y }
  const to = { col: 8, row: 10 }
  onDragMove(state, from, to)
  const firstPath = state.dragPath
  const nextTo = { col: 6, row: 12 }
  onDragMove(state, from, nextTo)
  assert.notEqual(state.dragPath, firstPath)
  assert.deepEqual(state.dragPath?.at(-1), nextTo)
  const secondPath = state.dragPath
  const nextFrom = { col: state.blueBases[1].x, row: state.blueBases[1].y }
  onDragMove(state, nextFrom, nextTo)
  assert.notEqual(state.dragPath, secondPath)
  assert.deepEqual(state.dragPath?.[0], nextFrom)
  assert.deepEqual(state.dragPath?.at(-1), nextTo)
})

test('clearing a drag removes its preview and lets the same gesture start afresh', () => {
  const state = previewState()
  const from = { col: state.blueBases[0].x, row: state.blueBases[0].y }
  const to = { col: 8, row: 10 }
  onDragMove(state, from, to)
  const previousPath = state.dragPath
  clearDrag(state)
  assertPreviewCleared(state)
  onDragMove(state, from, to)
  assert.notEqual(state.dragPath, previousPath)
  assert.deepEqual(state.dragPath, previousPath)
})

test('an exhausted source clears its arrow even if the finger stays in the same cell', () => {
  const state = previewState()
  const from = { col: 4, row: 12 }
  const to = { col: 6, row: 10 }
  const source = outpostAt(state, from.col, from.row)
  state.outposts.push(source)
  onDragMove(state, from, to)
  assert.ok(state.dragPath)
  source.troops = 0
  onDragMove(state, from, to)
  assertPreviewCleared(state)
  source.troops = 25
  onDragMove(state, from, to)
  assert.deepEqual(state.dragPath?.[0], from)
  assert.deepEqual(state.dragPath?.at(-1), to)
})

test('artillery moving out of the drag origin clears its old firing vector', () => {
  const state = previewState()
  const from = { col: state.blueArt.x, row: state.blueArt.y }
  const to = { col: 8, row: 10 }
  onDragMove(state, from, to)
  assert.deepEqual(state.dragPath, [from, to])
  state.blueArt.x = (state.blueArt.x + 1) % 10
  onDragMove(state, from, to)
  assertPreviewCleared(state)
})

test('a source switching between artillery and troops replaces its preview at unchanged endpoints', () => {
  const state = previewState()
  const from = { col: state.blueArt.x, row: state.blueArt.y }
  const to = { col: 8, row: 4 }
  onDragMove(state, from, to)
  assert.deepEqual(state.dragPath, [from, to])
  const firingVector = state.dragPath
  state.outposts.push(outpostAt(state, from.col, from.row))
  onDragMove(state, from, to)
  assert.notEqual(state.dragPath, firingVector)
  assert.ok(state.dragPath && state.dragPath.length > 2, 'troops need a terrain route')
  assert.deepEqual(state.dragPath[0], from)
  assert.deepEqual(state.dragPath.at(-1), to)
  state.outposts.length = 0
  onDragMove(state, from, to)
  assert.deepEqual(state.dragPath, [from, to], 'artillery uses a direct firing vector again')
  assert.equal(state.dragPathBlocked, false)
})
