import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createBrigade, type BrigadeState, type Convoy } from '../src/game/brigade/model'
import { districtIndicators } from '../src/game/brigade/district-panel'
import { reserveIntel } from '../src/game/brigade/reserve-intel'

function make(count: 3 | 5 | 7 | 9 = 9) {
  const s = createBrigade({ count, seed: 3, difficulty: 'basic', officers: 'people' })
  s.reserve.blue.fill(0); s.reserve.red.fill(0)
  return s
}
function entry(s: BrigadeState, sector: number, amount: number, side: 'blue' | 'red' = 'red'): Convoy {
  const y = (sector + (9 - s.config.count) / 2 + .5) / 9
  const x = side === 'red' ? .97 : .57
  return { id: ++s.sequence, side, from: sector, to: sector, amount, kind: 'reinforce',
    elapsed: 0, duration: 1, route: [{ x, y }, { x, y }] }
}

test('all nine possible current districts show exactly the other eight in number order', () => {
  const s = make()
  for (let current = 0; current < 9; current++) {
    const items = districtIndicators(s, 'blue', current)
    assert.equal(items.length, 8)
    assert.deepEqual(items.map(i => i.number), Array.from({ length: 9 }, (_, i) => i).filter(i => i !== current).map(i => String(i + 1).padStart(2, '0')))
    assert.ok(items.every(i => i.signal === 'normal' && i.incoming === 0 && i.size === null))
  }
  assert.deepEqual(districtIndicators(s, 'blue', 4).map(i => i.number), ['01', '02', '03', '04', '06', '07', '08', '09'])
})

test('colors mirror the current side strategic signals without changing order', () => {
  const s = make()
  s.sectors[1].signals = { blue: 'danger', red: 'critical' }
  s.sectors[7].signals = { blue: 'critical', red: 'normal' }
  assert.equal(districtIndicators(s, 'blue', 4).find(i => i.index === 1)!.signal, 'danger')
  assert.equal(districtIndicators(s, 'red', 4).find(i => i.index === 1)!.signal, 'critical')
  assert.equal(districtIndicators(s, 'blue', 4).find(i => i.index === 7)!.signal, 'critical')
  assert.deepEqual(districtIndicators(s, 'blue', 4).map(i => i.index), [0, 1, 2, 3, 5, 6, 7, 8])
})

test('one enemy-entry dot uses exactly the strategic 100 and 250 size thresholds', () => {
  const s = make()
  for (const [amount, size] of [[0, null], [1, 'small'], [99, 'small'], [100, 'medium'], [249, 'medium'], [250, 'large'], [500, 'large']] as const) {
    s.convoys = [entry(s, 2, amount)]
    const item = districtIndicators(s, 'blue', 4).find(i => i.index === 2)!
    assert.equal(item.size, size)
    assert.equal(item.incoming, reserveIntel(s, 2, 'blue').filter(i => i.stage >= 3).reduce((n, i) => n + i.amount, 0))
  }
  s.convoys = [entry(s, 2, 60), entry(s, 2, 70)]
  assert.equal(districtIndicators(s, 'blue', 4).find(i => i.index === 2)!.incoming, 130)
  assert.equal(districtIndicators(s, 'blue', 4).find(i => i.index === 2)!.size, 'medium')
})

test('dot never exposes own inbound groups, future destination or a merely waiting reserve', () => {
  const s = make(), own = entry(s, 2, 500, 'blue'), future = entry(s, 1, 200)
  future.to = 7
  const paused = entry(s, 3, 300); paused.paused = true
  const noPhysicalRoute = entry(s, 5, 400); delete noPhysicalRoute.route
  s.reserve.red[6] = 500; s.convoys = [own, future, paused, noPhysicalRoute]
  assert.ok(districtIndicators(s, 'blue', 4).every(i => i.incoming === 0 && i.size === null))
  assert.equal(districtIndicators(s, 'red', 4).find(i => i.index === 2)!.incoming, 500)
})

test('existing smaller fronts preserve canonical district numbers and exclude only current', () => {
  for (const count of [3, 5, 7] as const) {
    const s = make(count), middle = Math.floor(count / 2)
    const items = districtIndicators(s, 'blue', middle)
    assert.equal(items.length, count - 1)
    assert.ok(items.every(i => i.number !== '05'))
    assert.equal(items[0].number, String((9 - count) / 2 + 1).padStart(2, '0'))
  }
})
