import { test } from 'node:test'
import assert from 'node:assert/strict'
import { beginBrigadeArtilleryAim, tapBrigadeArtilleryAim, interruptBrigadeArtilleryAim,
  resetBrigadeArtillerySubmission } from '../src/game/brigade/artillery-aim'
import { battleCellAt, battleCellCenter } from '../src/core/battleGesture'
import { brigadeArtilleryFootprint } from '../src/game/brigade/artillery'

test('first tap only selects; second deliberate tap confirms exactly once, including clock zero', () => {
  const aim = beginBrigadeArtilleryAim('precision'), cell = { col: 4, row: 10 }
  assert.equal(tapBrigadeArtilleryAim(aim, cell, 0), 'selected')
  assert.equal(aim.pending, false)
  assert.equal(tapBrigadeArtilleryAim(aim, cell, 200), 'confirm')
  assert.equal(aim.pending, true)
  assert.equal(tapBrigadeArtilleryAim(aim, cell, 300), 'ignored')
})

test('changing cell, long interval and non-monotonic clock require a fresh second tap', () => {
  const aim = beginBrigadeArtilleryAim('cross'), a = { col: 3, row: 4 }, b = { col: 4, row: 4 }
  assert.equal(tapBrigadeArtilleryAim(aim, a, 1000), 'selected')
  assert.equal(tapBrigadeArtilleryAim(aim, b, 1100), 'selected')
  assert.equal(tapBrigadeArtilleryAim(aim, b, 1600), 'selected')
  assert.equal(tapBrigadeArtilleryAim(aim, b, 1500), 'selected')
  assert.equal(tapBrigadeArtilleryAim(aim, b, 1700), 'confirm')
})

test('drag, canceled pointer, blur and off-field release disarm the next tap', () => {
  const cell = { col: 4, row: 8 }
  for (const interruption of ['drag', 'cancel', 'off-field'] as const) {
    const aim = beginBrigadeArtilleryAim('precision')
    tapBrigadeArtilleryAim(aim, cell, 100)
    if (interruption === 'cancel') interruptBrigadeArtilleryAim(aim)
    else assert.equal(tapBrigadeArtilleryAim(aim, interruption === 'off-field' ? null : cell, 150, interruption !== 'drag'), 'ignored')
    assert.equal(aim.pending, false)
    assert.deepEqual(aim.cell, cell)
    assert.equal(tapBrigadeArtilleryAim(aim, cell, 200), 'selected')
    assert.equal(tapBrigadeArtilleryAim(aim, cell, 300), 'confirm')
  }
})

test('failed submission requires a new deliberate double tap rather than one accidental retry', () => {
  const aim = beginBrigadeArtilleryAim('cross'), cell = { col: 0, row: 19 }
  tapBrigadeArtilleryAim(aim, cell, 100); tapBrigadeArtilleryAim(aim, cell, 200)
  resetBrigadeArtillerySubmission(aim)
  assert.equal(aim.pending, false)
  assert.equal(tapBrigadeArtilleryAim(aim, cell, 300), 'selected')
  assert.equal(tapBrigadeArtilleryAim(aim, cell, 400), 'confirm')
})

test('preview cells and pointer targeting use the same orientation for both sides', () => {
  for (const side of ['blue', 'red'] as const) {
    const viewport = { x: 0, y: 0, width: 270, height: 540, side }
    for (const cell of brigadeArtilleryFootprint({ col: 3, row: 14 }, 'cross')) {
      const point = battleCellCenter(cell, viewport)
      assert.deepEqual(battleCellAt(point, viewport), cell)
    }
    assert.equal(battleCellAt({ x: -1, y: 10 }, viewport), null)
    assert.equal(battleCellAt({ x: 270, y: 10 }, viewport), null)
  }
})
