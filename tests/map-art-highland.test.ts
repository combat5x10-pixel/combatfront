import assert from 'node:assert/strict'
import test from 'node:test'
import {applyTool,createMap} from '../src/core/maps/mapWorkshop'
import {mapArtSpatialAnchors} from '../src/ui/mapArtSpatialAnchors'
import {describeMapLandscape} from '../src/ui/mapArtGuide'
import {buildMapSemanticPlan} from '../server/map-art-semantic-plan.mjs'

// Sanitized geometry regression: steppe base, a painted hill across the lower
// seven rows, two lakes above two cliff sections. No account data or notes.
function paintedHighland(){
  let map=createMap('steppe',61123)
  map=applyTool(map,'hill',Array.from({length:70},(_,i)=>130+i))
  map=applyTool(map,'lake',[101,102,103,104,106,107,108])
  map=applyTool(map,'cliff',[121,122,123,124,126,127,128])
  return map
}

test('a broad explicitly painted hill on a steppe base is a required southern landmass',()=>{
  const anchors=mapArtSpatialAnchors(paintedHighland())
  const highlands=anchors.regions.filter(r=>r.kind==='elevated-landmass')
  assert.equal(highlands.length,1)
  const landmass=highlands[0]
  assert.deepEqual(landmass.bounds,[0,.65,1,1])
  assert.deepEqual(landmass.center,[.5,.825])
  assert.equal(landmass.areaFraction,.35)
  assert.equal(landmass.mustBeVisible,true)
  for(const n of[1,2])assert.ok(anchors.northToSouth.some(r=>r.north==='cliff-barrier-'+n&&r.south===landmass.id))
})

test('legacy source backfill preserves the real southern hill in screen orientation and elevation relations',()=>{
  const source=JSON.parse(describeMapLandscape(paintedHighland()))
  const authoredHighland=source.spatialAnchors.regions.find((r:any)=>r.kind==='elevated-landmass')
  source.spatialAnchors.regions=source.spatialAnchors.regions.filter((r:any)=>r.kind!=='elevated-landmass')
  source.spatialAnchors.northToSouth=source.spatialAnchors.northToSouth.filter((r:any)=>!r.south.startsWith('elevated-landmass'))
  source.spatialAnchors.elevationOrder=source.spatialAnchors.elevationOrder.filter((r:any)=>!r.higher.startsWith('elevated-landmass'))
  const before=JSON.stringify(source),plan=buildMapSemanticPlan(source)
  const highlands=plan.regions.filter((r:any)=>r.kind==='elevated-landmass')
  assert.equal(highlands.length,1)
  const landmass=highlands[0],screen=plan.screenOrientationContract
  assert.equal(landmass.scale,'broad landscape region')
  assert.equal(landmass.required,true)
  assert.equal(landmass.neighborhood,'southern middle part')
  assert.equal(landmass.extent,'spans much of the landscape from west to east')
  assert.deepEqual(landmass.elevationMetres,authoredHighland.elevationMetres)
  const anchor=screen.regionAnchors.find((r:any)=>r.region===landmass.id)
  assert.equal(anchor.horizontal,'central column')
  assert.equal(anchor.vertical,'near bottom')
  assert.equal(anchor.extent,'extends broadly from left toward right in its stated top/bottom part')
  assert.ok(screen.leftToRight.some((r:any)=>r.left==='lake-1'&&r.right==='lake-2'&&r.arrangement.includes('side-by-side')))
  for(const n of[1,2]){
    assert.ok(screen.topToBottom.some((r:any)=>r.top==='cliff-barrier-'+n&&r.bottom===landmass.id))
    assert.ok(plan.relativeOrder.northToSouth.some((r:any)=>r.north==='cliff-barrier-'+n&&r.south===landmass.id))
  }
  assert.ok(plan.relativeOrder.elevationOrder.some((r:any)=>r.lower==='lake-1'&&r.higher===landmass.id))
  assert.equal(JSON.stringify(source),before,'legacy stored source is never rewritten by compilation')
})

test('new highland anchors and existing plateau coverage are not duplicated; procedural ridges are not painted mountains',()=>{
  const source=JSON.parse(describeMapLandscape(paintedHighland()))
  assert.equal(buildMapSemanticPlan(source).regions.filter((r:any)=>r.kind==='elevated-landmass').length,1)
  const highland=source.spatialAnchors.regions.find((r:any)=>r.kind==='elevated-landmass')
  highland.id='plateau-1';highland.kind='plateau'
  assert.equal(buildMapSemanticPlan(source).regions.filter((r:any)=>r.kind==='elevated-landmass').length,0)
  const untouched=createMap('mountains',61123)
  assert.equal(mapArtSpatialAnchors(untouched).regions.filter(r=>r.kind==='elevated-landmass').length,0)
  assert.equal(buildMapSemanticPlan(describeMapLandscape(untouched)).regions.filter((r:any)=>r.kind==='elevated-landmass').length,0)
  delete source.elevationSamplesMetres
  source.spatialAnchors.regions=[]
  assert.ok(!('elevationMetres' in buildMapSemanticPlan(source).regions.find((r:any)=>r.kind==='elevated-landmass')),'missing absolute heights remain unspecified without losing the authored landmass')
})
