import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMap, setTileOverrides, toMapDefinition } from '../src/core/maps/mapWorkshop'
import { MAP_CATALOG, registerWorkshopMap } from '../src/core/maps/catalog'
import { getOperationalBriefing } from '../src/core/maps/operationalBriefing'

test('all five maps have distinct legends, reachable coordinate references and a complete 200-cell inventory',()=>{
  const legends=MAP_CATALOG.map(map=>getOperationalBriefing(map.id))
  assert.equal(new Set(legends.map(x=>x.story)).size,5)
  for(const legend of legends) {
    assert.equal(legend.allPoints.length,200)
    assert.ok(legend.priorities.length>=3)
    assert.ok(legend.priorities.flatMap(p=>p.points).every(p=>p.index>=0&&p.index<200&&p.label.length>0))
  }
})
test('mining briefing separates unprotected tips from the railway and identifies real water blocking',()=>{
  const b=getOperationalBriefing('mining-v1')
  const peak=b.allPoints.find(p=>p.reference==='F8')!
  assert.equal(peak.elevation,194);assert.equal(peak.protection,0);assert.equal(peak.observation,'+1');assert.equal(peak.communications,'+1')
  const railway=b.allPoints.find(p=>p.reference==='F11')!
  assert.equal(railway.observation,'0');assert.equal(railway.communications,'0')
  assert.deepEqual(b.blocked.map(p=>p.reference),['C2'])
})
test('valley brief shows the actual B, F and I crossings with directional modifiers',()=>{
  const b=getOperationalBriefing('valley-v1')
  assert.deepEqual(b.crossings.map(c=>[c.a.reference,c.b.reference,c.forwardSpeed,c.exposure]),[['B9','B10',45,30],['F9','F10',85,20],['I9','I10',45,30]])
  assert.equal(b.closedEdges.length,7)
})
test('mixed water cells remain distinct from wholly blocked cells and artillery flank changes remain visible',()=>{
  const ravines=getOperationalBriefing('ravines-v1'),flood=getOperationalBriefing('floodplain-v1'),flat=getOperationalBriefing('flat-v1')
  assert.deepEqual(ravines.blocked.map(p=>p.reference),['C3'])
  assert.ok(ravines.allPoints.find(p=>p.reference==='I9')!.passable)
  assert.equal(flood.crossings.length,0)
  assert.equal(flood.artilleryFlanks,'E и J')
  assert.ok(flood.allPoints.find(p=>p.reference==='C20')!.passable)
  assert.equal(flat.artilleryFlanks,'A и H')
  assert.equal(Math.max(...flat.allPoints.map(p=>p.elevation))-Math.min(...flat.allPoints.map(p=>p.elevation)),18)
})

test('the regular lobby briefing opens the published revision with its edited cell properties',()=>{
  const map=setTileOverrides(createMap('fields',7),[44],{label:'Сад',elevationM:271,layers:{passable:false}})
  const id=`workshop-map-${'a'.repeat(64)}` as const
  registerWorkshopMap(toMapDefinition(map,id,'Холмы'))
  const briefing=getOperationalBriefing(id)
  assert.equal(briefing.allPoints.length,200)
  const garden=briefing.blocked.find(point=>point.index===44)
  assert.equal(garden?.label,'Сад')
  assert.equal(garden?.elevation,271)
})
