import test from 'node:test'
import assert from 'node:assert/strict'
import { createMap, setTileOverrides } from '../src/core/maps/mapWorkshop'
import { applyCellParameters, cellParameterForm } from '../src/ui/mapCellParameters'

test('editing a selection preserves unrelated individual overrides and renders automatic, manual and mixed values',()=>{
  const original=setTileOverrides(createMap('fields',4),[24],{label:'A < B',effects:{movement:.8},layers:{passable:false}})
  const group=[24,25]
  const form=cellParameterForm(original,group)
  assert.match(form,/Разные значения/)
  assert.match(cellParameterForm(original,[24]),/A &lt; B/)
  const next=applyCellParameters(original,group,new Map([['effects-directDamage','0'],['composition-road','20'],['knowledge-cover','entered']]))
  assert.equal(next.cells[24].overrides?.effects?.movement,.8)
  assert.equal(next.cells[24].overrides?.layers?.passable,false)
  assert.equal(next.cells[24].overrides?.effects?.directDamage,0)
  assert.equal(next.cells[25].overrides?.composition?.road,.2)
  assert.equal(next.cells[25].overrides?.knowledge?.cover,'entered')
  assert.equal(next.cells[26].overrides,undefined)
  const partial=applyCellParameters(next,group,new Map([['effects-directDamage',''],['layers-passable','true']]))
  assert.deepEqual(partial.cells[24].overrides?.effects,{movement:.8})
  assert.equal(partial.cells[25].overrides?.effects,undefined)
  assert.equal(partial.cells[24].overrides?.layers?.passable,true)
  assert.equal(applyCellParameters(partial,group,new Map()),partial)
  assert.equal(original.cells[24].overrides?.layers?.passable,false)
})
