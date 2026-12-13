import test from 'node:test'
import assert from 'node:assert/strict'
import { planMapComment } from '../src/ui/mapEditorComment'
import { applyTool, createMap } from '../src/core/maps/mapWorkshop'

const selection=Array.from({ length:49 },(_,n)=>(Math.floor(n/7)+2)*10+n%7+1)

test('compound instruction follows the chosen left boundary and puts woods only on the right',()=>{
  const {steps}=planMapComment('Вдоль левого края проведи дорогу, справа добавь лес',selection)
  assert.deepEqual(steps.map(step=>step.id),['road','wood'])
  assert.deepEqual(steps[0].cells,selection.filter(i=>i%10===1))
  assert.deepEqual(steps[1].cells,selection.filter(i=>i%10>4))
  assert.equal(steps[0].region,'слева')
})

test('pond in the centre is smaller than the lasso and settlements respect their natural footprint',()=>{
  const [pond]=planMapComment('пруд в центре',selection).steps
  assert.ok(pond.cells.includes(54));assert.ok(pond.cells.length<selection.length/2)
  const [forest,village]=planMapComment('лес сверху, село снизу',selection,17).steps
  assert.equal(forest.id,'wood');assert.equal(village.id,'village')
  assert.ok(forest.cells.every(i=>i<60));assert.ok(village.cells.every(i=>i>=60))
  assert.ok(village.cells.length<selection.filter(i=>i>=60).length)
  const [one]=planMapComment('большой город в центре',[54],17).steps
  assert.deepEqual(one.cells,[54])
  const original=createMap('steppe',17)
  const edited=applyTool(original,one.id,one.cells,false)
  assert.deepEqual(edited.cells.flatMap((cell,i)=>cell.settlement?[i]:[]),[54])
})

test('all comment targets stay inside an irregular lasso including clipped narrow settlements',()=>{
  const lasso=selection.filter(i=>i%10!==3 && (i%10!==1 || i<60))
  for (const text of ['дорога вдоль левого края','пруд в центре','шоссе горизонтально','внизу большой город','лес по периметру']) {
    const {steps}=planMapComment(text,lasso)
    assert.equal(steps.length,1,text)
    assert.ok(steps[0].cells.every(i=>lasso.includes(i)),text)
  }
  const [road]=planMapComment('дорога вдоль левого края',lasso).steps
  assert.ok(road.cells.includes(62))
})

test('unknown spatial constraints, negation and contradictory same-layer requests offer the manual fallback',()=>{
  for (const text of ['пруд по диагонали','не ставь завод','лес вокруг озера','лес и болото','завод между двумя дорогами','село слева и кухня справа','лес севернее', 'озеро радиусом 3']) {
    const plan=planMapComment(text,selection)
    assert.deepEqual(plan.steps,[],text)
    assert.ok(plan.message,text)
  }
  assert.deepEqual(planMapComment('лес',[]).steps,[])
})

test('settlement in a lowland connects to a tunnel by a continuous road entirely inside the lasso',()=>{
  const lasso=selection.filter(i=>i%10!==3 || i<40)
  const original=createMap('mountains',17)
  const {steps}=planMapComment('Посёлок городского типа в низине с дорогой к туннелю',lasso,17)
  const edited=steps.reduce((map,step)=>applyTool(map,step.id,step.cells,false),original)
  const road=steps.find(step=>step.id==='road')!.cells
  const [endpoint]=steps.find(step=>step.id==='tunnel')!.cells
  assert.ok(road.length>1)
  assert.equal(edited.cells[road[0]].settlement,'township')
  for (const cell of road) {
    assert.equal(edited.cells[cell].infrastructure,'road')
    assert.equal(edited.cells[cell].feature,'basin')
  }
  assert.ok([...road,endpoint].every((cell,i)=>!i || Math.abs(cell%10-road[i-1]%10)+Math.abs(Math.floor(cell/10)-Math.floor(road[i-1]/10))===1))
  assert.equal(edited.cells[endpoint].infrastructure,'tunnel')
  assert.ok(edited.cells.every((tile,i)=>lasso.includes(i)||!Object.keys(tile).length))
})
