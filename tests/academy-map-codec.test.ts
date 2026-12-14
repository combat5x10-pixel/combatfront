import test from 'node:test'
import assert from 'node:assert/strict'
import { packAcademyMap, unpackAcademyCells } from '../src/core/maps/academy-map-codec'
import { ACADEMY_MAP_TIERS, getMapDefinition } from '../src/core/maps/catalog'

test('academy maps round-trip through palette packing with the original cell layout', () => {
  for (const { id } of ACADEMY_MAP_TIERS) {
    const map = getMapDefinition(id) as any
    const cells = map.cells.map(({ knowledge, ...cell }: any) => cell)
    const packed = packAcademyMap({ tier: 'training', terrain: 'mixed', map: { ...map, cells } })
    assert.ok(packed.palette.length < cells.length / 4, `${id} palette should be small`)
    assert.equal(JSON.stringify(unpackAcademyCells(packed)), JSON.stringify(cells))
    cells.forEach((cell: any, i: number) => { assert.equal(cell.visual.col, i % map.cols); assert.equal(cell.visual.row, Math.floor(i / map.cols)) })
  }
})

test('packing rejects cells out of grid order', () => {
  const cell = (col: number, row: number) => ({ schemaVersion: 2, label: 'x', elevationM: 1, layers: {}, visual: { col, row } })
  assert.throws(() => packAcademyMap({ tier: 'training', terrain: 'x', map: { id: 'm', cols: 2, rows: 1, cells: [cell(1, 0), cell(0, 0)] as any } }), /out of grid order/)
})
