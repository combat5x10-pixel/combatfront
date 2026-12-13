import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { MAP_CATALOG } from '../src/core/maps/catalog'
import { findPath } from '../src/core/maps/pathfinding'
import { findPath as reference } from './pathfinding-baseline'

const full = process.argv.includes('--full')
for (const map of MAP_CATALOG) {
  const cells = Array.from({ length: map.cols * map.rows }, (_, i) => ({ col: i % map.cols, row: Math.floor(i / map.cols) }))
  const count = full ? cells.length ** 2 : 500
  let before = 0, after = 0
  for (let i = 0; i < count; i++) {
    const start = cells[full ? Math.floor(i / cells.length) : i * 37 % cells.length]
    const goal = cells[full ? i % cells.length : (i * 83 + 19) % cells.length]
    const blocked = new Set<string>()
    if (!full && i % 4 === 0) {
      for (let n = 0; n < cells.length; n++) {
        if ((n * 11 + i) % 17 < 2) blocked.add(`${cells[n].col},${cells[n].row}`)
      }
    }
    const begin = performance.now()
    const expected = reference(map.id, start, goal, blocked)
    const middle = performance.now()
    const actual = findPath(map.id, start, goal, blocked)
    const end = performance.now()
    before += middle - begin; after += end - middle
    assert.deepEqual(actual, expected, `${map.id} ${JSON.stringify(start)} → ${JSON.stringify(goal)}`)
  }
  console.log(JSON.stringify({map:map.id,cases:count,beforeMs:Math.round(before),afterMs:Math.round(after),reductionPercent:Math.round(100*(1-after/before))}))
}
